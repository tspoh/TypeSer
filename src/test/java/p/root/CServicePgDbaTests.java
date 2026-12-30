package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Map;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class CServicePgDbaTests {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path root;

    @ParameterizedTest
    @ValueSource(strings = {"success", "failure", "superseded", "drained", "snapshot_failure"})
    void indexCompletionNeverRetriesOrRollsBackThePublication(String scenario) throws Exception {
        var connection = mock(Connection.class);
        var batch = mock(java.sql.PreparedStatement.class);
        var rows = mock(java.sql.ResultSet.class);
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.prepareStatement("SELECT a_build_representation_index_batch(?)")).thenReturn(batch);
        when(rows.next()).thenReturn(true);
        when(rows.getInt(1)).thenReturn(32, switch (scenario) {
            case "superseded" -> -1;
            case "drained" -> 0;
            default -> 7;
        });
        var calls = when(batch.executeQuery()).thenReturn(rows);
        boolean failure = scenario.endsWith("failure");
        if (failure) calls.thenThrow(new SQLException("second batch failed"));
        var result = new java.util.HashMap<String, Object>();
        result.put("ok", 1);
        result.put("msg", List.of("w: original message"));
        result.put("publication_outcome", scenario.equals("snapshot_failure") ? "committed_snapshot_failed" : "committed");
        CServicePgDba.finishIndexes(connection, 5, 39, result);
        assertThat(result.get("ok")).isEqualTo(1);
        assertThat(result.get("publication_outcome")).isEqualTo(switch (scenario) {
            case "failure" -> "committed_indexes_pending";
            case "snapshot_failure" -> "committed_snapshot_failed";
            case "superseded" -> "committed_superseded";
            default -> "committed";
        });
        assertThat(result.get("msg").toString()).contains("original message");
        if (failure) assertThat(result.get("msg").toString()).contains("a_build_representation_index_batch(5)", "Do not repeat");
        verify(batch).setLong(1, 5);
        verify(batch, times(2)).executeQuery();
        verify(connection, never()).commit();
        verify(connection, never()).rollback();
        verify(connection, never()).setAutoCommit(anyBoolean());
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    @ParameterizedTest @org.junit.jupiter.params.provider.CsvSource({"false,false,false","true,false,false","false,true,false","true,true,false",
            "false,false,true","true,false,true"})
    void snapshotIndexAndFinalJournalFollowCommitWithoutRollingBackPg(boolean failIndex, boolean failJournal, boolean queued) throws Exception {
        var jdbc = mock(JdbcTemplate.class); var connection = mock(Connection.class);
        var call = mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true); when(connection.getCatalog()).thenReturn("dev");
        when(connection.prepareCall(anyString())).thenReturn(call);
        when(call.getObject(9)).thenReturn("{\"ok\":1}"); when(call.getObject(3)).thenReturn("{\"ok\":1}");
        when(connection.prepareStatement(anyString())).thenReturn(mock(java.sql.PreparedStatement.class));
        var batch = mock(java.sql.PreparedStatement.class);
        if (queued) {
            when(call.getObject(9)).thenReturn("{\"ok\":1}", "{\"ok\":1,\"pending_representation_indexes\":33}");
            when(connection.prepareStatement("SELECT a_build_representation_index_batch(?)")).thenReturn(batch);
            var counts = mock(java.sql.ResultSet.class);
            when(batch.executeQuery()).thenReturn(counts);
            when(counts.next()).thenReturn(true);
            when(counts.getInt(1)).thenReturn(32, 1);
        }
        doAnswer(i -> ((ConnectionCallback) i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var schema = mock(EntitySchema.class); when(schema.getId()).thenReturn("fixture_b");
        var point = new EntityRootEntryPoint(); point.setId(5200); point.setSiteId((byte) 1); point.setSchema(schema); point.setRequestMode(Enums.RequestMode.dba);
        var store = mock(PgPublicationSnapshots.class); var prepared = mock(PgPublicationSnapshots.Prepared.class);
        var payload = Map.of("schema_name", "fixture_b", "configuration_saved", List.of());
        var scripts = List.of(new PgRuntimeInstaller.SqlScript("test.sql", "SELECT 1;"));
        when(store.prepare(point, "dev", payload)).thenReturn(prepared); when(prepared.scripts()).thenReturn(scripts);
        if (failIndex) doThrow(new java.io.IOException("disk full")).when(prepared).committed();
        var identity=mock(Connection.class);var identityStatement=mock(java.sql.Statement.class);var identityRow=mock(java.sql.ResultSet.class);
        when(identity.createStatement()).thenReturn(identityStatement);when(identityStatement.executeQuery(anyString())).thenReturn(identityRow);
        when(identityRow.next()).thenReturn(true,false);when(identityRow.getLong(1)).thenReturn(8L);when(identityRow.getString(2)).thenReturn("42");
        var realJournal=new EventJournal(root);var source=realJournal.prepare(identity,"fixture_b");var journal=spy(realJournal);
        doReturn(source).when(journal).prepare(connection,"fixture_b");
        if(failJournal) {
            var writers=(Map<FileJournal.Source,FileJournal>)org.springframework.test.util.ReflectionTestUtils.getField(journal,"writers");
            writers.get(source).close(); // A real final append will fail after the existing commit.
        }
        try (var installer = mockStatic(PgRuntimeInstaller.class); var version = mockStatic(ConfigurationVersion.class);
             var readiness = mockStatic(PublicationReadiness.class)) {
            version.when(() -> ConfigurationVersion.read(connection, 5200, false)).thenReturn(new ConfigurationVersion.State("15", "0", "0", null, false));
            var service = new CServicePgDba(jdbc, new ObjectMapper(), Optional.of(store), journal);
            if (queued) {
                // A first-start evidence file can still exist when updating a published schema.
                var evidence = mock(p.dev.FirstPublicationEvidence.class);
                var lifecycle = mock(p.dev.LauncherLifecycle.class);
                when(evidence.hasClaim("fixture_b")).thenReturn(true);
                when(lifecycle.runId()).thenReturn("evidence_run");
                org.springframework.test.util.ReflectionTestUtils.setField(service, "firstStartEvidence", evidence);
                org.springframework.test.util.ReflectionTestUtils.setField(service, "managedLifecycle", lifecycle);
                readiness.when(() -> PublicationReadiness.read(connection)).thenReturn(
                        new PublicationReadiness.Facts("1", "2", "fixture_b", "15", "user", "user", 1));
            }
            var response = service.call(
                    new PgRequest("conf-save", payload, false, null, null, "cookie", "http://localhost:5201"), point);
            assertThat(response.get("ok")).isEqualTo(1);
            assertThat(response.get("publication_outcome")).isEqualTo(failIndex ? "committed_snapshot_failed" : "committed");
            if (failIndex) {
                assertThat(response.get("pg_snapshot_saved")).isEqualTo(false);
                assertThat(response.get("msg").toString()).contains("Configuration saved to PostgreSQL, but PG snapshot index");
            }
            installer.verify(() -> PgRuntimeInstaller.install(connection, scripts));
            var order = inOrder(connection, prepared, batch, journal);
            order.verify(prepared).committing(); order.verify(connection).commit(); order.verify(prepared).committed(); order.verify(prepared).close();
            if (queued) {
                order.verify(batch).setLong(1, 15L);
                order.verify(batch, times(2)).executeQuery();
                assertThat(response).doesNotContainKey("pending_representation_indexes");
                if (!failIndex) assertThat(response.get("publication_run_id")).isEqualTo("evidence_run");
            }
            order.verify(journal).outcome(source,"dba","conf-save","_$InfoBase$_.DBConfigUpdate","conf-save",true,null);
            verify(connection, never()).rollback();
            verify(connection,times(1)).commit();
            verify(connection,never()).prepareStatement("SELECT a_event_log_dba_result(?, ?, ?, ?::smallint, ?)");
        }
        if(failJournal) {
            org.assertj.core.api.Assertions.assertThatThrownBy(journal::close).isInstanceOf(SQLException.class).hasMessage("Event journal close incomplete");
        } else {
            journal.close();try(var file=new FileJournal(root,source)){assertThat(file.read()).hasSize(1);}
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    @Test void lostConnectionDuringPublicationPreservesOriginalError() throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var connection = mock(Connection.class);
        var admission = mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true, false);
        when(connection.prepareCall(anyString())).thenReturn(admission);
        when(connection.prepareStatement(anyString())).thenReturn(mock(java.sql.PreparedStatement.class));
        when(admission.getObject(9)).thenReturn("{\"ok\":1}");
        doAnswer(invocation -> ((ConnectionCallback) invocation.getArgument(0)).doInConnection(connection))
                .when(jdbc).execute(any(ConnectionCallback.class));

        var schema = mock(EntitySchema.class);
        when(schema.getId()).thenReturn("fixture_b");
        var entryPoint = new EntityRootEntryPoint();
        entryPoint.setId(5200);
        entryPoint.setSiteId((byte) 1);
        entryPoint.setRequestMode(Enums.RequestMode.dba);
        entryPoint.setSchema(schema);
        var service = new CServicePgDba(jdbc, new ObjectMapper(), java.util.Optional.empty(), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var original = new SQLException("Connection lost during SQL installation", "08006");
        var rollbackError = new SQLException("Connection is closed: rollback");
        var auditError = new SQLException("Connection is closed: audit");
        var resetError = new SQLException("Connection is closed: reset");
        doThrow(rollbackError).when(connection).rollback();
        doThrow(auditError).doThrow(resetError).when(connection).setAutoCommit(true);

        try (var installer = mockStatic(PgRuntimeInstaller.class)) {
            installer.when(() -> PgRuntimeInstaller.install(connection)).thenThrow(original);
            var thrown = catchThrowable(() -> service.call(
                    new PgRequest("conf-save", Map.of("schema_name", "fixture_b"), false, null, null,
                            "cookie-hash", "http://localhost:5201"), entryPoint));
            assertThat(thrown).isSameAs(original);
            assertThat(thrown.getSuppressed()).hasSize(4).startsWith(rollbackError, auditError, resetError);
            assertThat(ConfigurationPublicationFailure.find(thrown).response().get("publication_outcome")).isEqualTo("rollback_unconfirmed");
            verify(connection, never()).createStatement();
            verify(connection, never()).commit();
        }
    }
}
