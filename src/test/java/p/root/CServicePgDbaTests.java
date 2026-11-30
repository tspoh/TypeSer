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

    @SuppressWarnings({"rawtypes", "unchecked"})
    @ParameterizedTest @org.junit.jupiter.params.provider.CsvSource({"false,false","true,false","false,true","true,true"})
    void snapshotIndexAndFinalJournalFollowCommitWithoutRollingBackPg(boolean failIndex, boolean failJournal) throws Exception {
        var jdbc = mock(JdbcTemplate.class); var connection = mock(Connection.class);
        var call = mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true); when(connection.getCatalog()).thenReturn("dev");
        when(connection.prepareCall(anyString())).thenReturn(call);
        when(call.getObject(9)).thenReturn("{\"ok\":1}"); when(call.getObject(3)).thenReturn("{\"ok\":1}");
        when(connection.prepareStatement(anyString())).thenReturn(mock(java.sql.PreparedStatement.class));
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
        try (var installer = mockStatic(PgRuntimeInstaller.class); var version = mockStatic(ConfigurationVersion.class)) {
            version.when(() -> ConfigurationVersion.read(connection, 5200, false)).thenReturn(new ConfigurationVersion.State("15", "0", "0", null, false));
            var response = new CServicePgDba(jdbc, new ObjectMapper(), Optional.of(store), journal).call(
                    new PgRequest("conf-save", payload, false, null, null, "cookie", "http://localhost:5201"), point);
            assertThat(response.get("ok")).isEqualTo(1);
            assertThat(response.get("publication_outcome")).isEqualTo(failIndex ? "committed_snapshot_failed" : "committed");
            if (failIndex) {
                assertThat(response.get("pg_snapshot_saved")).isEqualTo(false);
                assertThat(response.get("msg").toString()).contains("Configuration saved to PostgreSQL, but PG snapshot index");
            }
            installer.verify(() -> PgRuntimeInstaller.install(connection, scripts));
            var order = inOrder(connection, prepared, journal);
            order.verify(prepared).committing(); order.verify(connection).commit(); order.verify(prepared).committed(); order.verify(prepared).close();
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
