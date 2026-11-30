package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import tools.jackson.databind.ObjectMapper;
import java.sql.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class ControllerFirstPublicationTests {
    class Fixture implements AutoCloseable {
        final List<String> order = new ArrayList<>();
        final JdbcTemplate jdbc = mock(JdbcTemplate.class);
        final Connection connection = mock(Connection.class);
        final CallableStatement call = mock(CallableStatement.class);
        final Statement guard = mock(Statement.class);
        final ResultSet rows = mock(ResultSet.class);
        final PgPublicationSnapshots snapshots = mock(PgPublicationSnapshots.class);
        final PgPublicationSnapshots.Prepared prepared = mock(PgPublicationSnapshots.Prepared.class);
        final EntityRootEntryPoint point = new EntityRootEntryPoint();
        final Map<String,Object> payload = Map.of("schema_name","fixture_b","configuration_saved",List.of());
        final List<PgRuntimeInstaller.SqlScript> scripts = List.of(new PgRuntimeInstaller.SqlScript("fixture.sql","SELECT 1;"));
        final org.mockito.MockedStatic<PgRuntimeInstaller> installer = mockStatic(PgRuntimeInstaller.class);
        final org.mockito.MockedStatic<ConfigurationVersion> version = mockStatic(ConfigurationVersion.class);
        final CServicePgDba service;
        @SuppressWarnings({"rawtypes","unchecked"}) Fixture() throws Exception {
            when(connection.getAutoCommit()).thenReturn(true); when(connection.getCatalog()).thenReturn("fixture_db");
            when(connection.prepareCall(anyString())).thenReturn(call); when(call.getObject(9)).thenReturn("{\"ok\":1}"); when(call.getObject(3)).thenReturn("{\"ok\":1}");
            when(connection.prepareStatement(anyString())).thenReturn(mock(PreparedStatement.class));
            when(connection.createStatement()).thenReturn(guard); when(guard.executeQuery(anyString())).thenAnswer(i -> {order.add("PG0");return rows;});
            when(rows.next()).thenReturn(true); when(rows.getString(1)).thenReturn("0");
            doAnswer(i -> ((ConnectionCallback)i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
            var schema=mock(EntitySchema.class); when(schema.getId()).thenReturn("fixture_b"); point.setSchema(schema);point.setId(5200);point.setSiteId((byte)1);point.setRequestMode(Enums.RequestMode.dba);
            when(snapshots.prepare(point,"fixture_db",payload)).thenAnswer(i -> {order.add("snapshot");return prepared;});when(prepared.scripts()).thenReturn(scripts);
            doAnswer(i -> {order.add("transaction");return null;}).when(connection).setAutoCommit(false);
            version.when(() -> ConfigurationVersion.lockPublication(connection,"fixture_b")).thenAnswer(i -> {order.add("lock");return null;});
            installer.when(() -> PgRuntimeInstaller.install(connection,scripts)).thenAnswer(i -> {order.add("DDL");return null;});
            version.when(() -> ConfigurationVersion.read(connection,5200,false)).thenReturn(new ConfigurationVersion.State("1","0","0",null,false));
            service=new CServicePgDba(jdbc,new ObjectMapper(),Optional.of(snapshots), org.mockito.Mockito.mock(p.root.EventJournal.class));
        }
        Map save(boolean first) { return service.call(new PgRequest("conf-save",payload,false,null,null,"real-cookie","http://localhost:5201"),point,first); }
        public void close() {version.close();installer.close();}
    }

    @Test void firstOnlyLocksSnapshotThenTransactionThenPublicationBeforePg0AndDdl() throws Exception {
        try(var f=new Fixture()) {
            assertThat(f.save(true)).containsEntry("ok",1).containsEntry("publication_outcome","committed");
            assertThat(f.order).containsExactly("snapshot","transaction","lock","PG0","DDL");
            var order=inOrder(f.call,f.snapshots);order.verify(f.call).execute();order.verify(f.snapshots).prepare(f.point,"fixture_db",f.payload);
            verify(f.connection).commit(); verify(f.connection,never()).rollback();
        }
    }
    @Test void ordinarySaveSharesLockOrderWithoutFirstOnlyPrecondition() throws Exception {
        try(var f=new Fixture()) {f.save(false);assertThat(f.order).containsExactly("snapshot","transaction","lock","DDL");verify(f.connection,never()).createStatement();}
    }
    @Test void publishedFirstOnlyRollsBackAndClosesPreparedSnapshotBeforeDdl() throws Exception {
        try(var f=new Fixture()) {
            when(f.rows.getString(1)).thenReturn("1");
            assertThat(f.save(true)).containsEntry("ok",0).containsEntry("code","first_publication_not_zero");
            assertThat(f.order).containsExactly("snapshot","transaction","lock","PG0");
            f.installer.verifyNoInteractions();verify(f.connection).rollback();verify(f.connection,never()).commit();verify(f.prepared).rolledBack();verify(f.prepared).close();
        }
    }
    @Test void missingPublicationInfrastructureFailsRatherThanPretendingPg0() throws Exception {
        try(var f=new Fixture()) {
            when(f.guard.executeQuery(anyString())).thenThrow(new SQLException("missing publication table","42P01"));
            var error=catchThrowable(() -> f.save(true));assertThat(error).isInstanceOf(SQLException.class);
            assertThat(ConfigurationPublicationFailure.find(error).response()).containsEntry("publication_outcome","rolled_back");f.installer.verifyNoInteractions();
        }
    }
    @Test void deniedDbaAdmissionNeverPreparesSnapshotOrDdl() throws Exception {
        try(var f=new Fixture()) {when(f.call.getObject(9)).thenReturn("{\"ok\":0}");assertThat(f.save(true)).containsEntry("ok",0);verifyNoInteractions(f.snapshots);f.installer.verifyNoInteractions();assertThat(f.order).isEmpty();}
    }
    @Test void failedCommitRemainsUnknownEvenWhenSubsequentRollbackReturns() throws Exception {
        try(var f=new Fixture()) {
            var original=new SQLException("commit response lost","08006");doThrow(original).when(f.connection).commit();
            var error=catchThrowable(() -> f.save(true));assertThat(error).isSameAs(original);
            assertThat(ConfigurationPublicationFailure.find(error).response()).containsEntry("publication_outcome","commit_unknown");verify(f.prepared).committing();verify(f.prepared,never()).committed();verify(f.prepared).close();
        }
    }
    @Test void initializerRefusalRollsBackWithoutPublicationCommit() throws Exception {
        try(var f=new Fixture()) {when(f.call.getObject(3)).thenReturn("{\"ok\":0,\"msg\":[\"e:initializer refused\"]}");assertThat(f.save(true)).containsEntry("ok",0).containsEntry("publication_outcome","rolled_back");verify(f.connection).rollback();verify(f.connection,never()).commit();verify(f.prepared,never()).committing();}
    }
    @Test void cleanupAfterSuccessfulCommitCannotBeReportedAsRollback() throws Exception {
        try(var f=new Fixture()) {
            doThrow(new SQLException("reset failed")).when(f.connection).setAutoCommit(true);
            var error=catchThrowable(() -> f.save(true));assertThat(ConfigurationPublicationFailure.find(error).response()).containsEntry("publication_outcome","committed_cleanup_failed");verify(f.connection).commit();verify(f.connection,never()).rollback();
        }
    }
    @Test void transportFlagIsNotAddedToCanonicalPayloadAndInvalidValuesAreRefused() throws Exception {
        var service=mock(CServicePgDba.class);var controller=new ControllerDbaApi(service);var point=new EntityRootEntryPoint();
        var payload=Map.<String,Object>of("schema_name","fixture_b");var request=new MockHttpServletRequest();request.setParameter("first_publication_only","1");
        when(service.call(any(),same(point),eq(true))).thenReturn(Map.of("ok",1,"publication_outcome","committed"));
        controller.call(point,payload,"conf-save","cookie","http://localhost:5201",request);
        var capture=org.mockito.ArgumentCaptor.forClass(PgRequest.class);verify(service).call(capture.capture(),same(point),eq(true));assertThat(capture.getValue().data()).isSameAs(payload);assertThat(payload).doesNotContainKey("first_publication_only");
        clearInvocations(service);request.setParameter("first_publication_only","true");assertThat((Map)controller.call(point,payload,"conf-save","cookie","origin",request)).containsEntry("code","invalid_first_publication_flag");verifyNoInteractions(service);
    }
    @Test void commitWitnessUsesSameTransactionAndConfirmedSnapshotBeforePersisting() throws Exception {
        try(var f=new Fixture();var observations=mockStatic(PublicationReadiness.class)) {
            var evidence=mock(p.dev.FirstPublicationEvidence.class);var lifecycle=mock(p.dev.LauncherLifecycle.class);
            when(lifecycle.runId()).thenReturn("00000000-0000-0000-0000-000000000001");when(evidence.hasClaim("fixture_b")).thenReturn(true);
            org.springframework.test.util.ReflectionTestUtils.setField(f.service,"firstStartEvidence",evidence);org.springframework.test.util.ReflectionTestUtils.setField(f.service,"managedLifecycle",lifecycle);
            var facts=new PublicationReadiness.Facts("100","200","fixture_b","1","real-admin","real-admin",1);
            observations.when(()->PublicationReadiness.read(f.connection)).thenAnswer(i->{f.order.add("facts");return facts;});
            var canonical=new PgPublicationSnapshots.CanonicalSnapshot("dev",2,5201,"save-fixture","a".repeat(64),"b".repeat(64),"c".repeat(64));
            when(f.prepared.evidence()).thenReturn(canonical);when(f.snapshots.configurationSources(f.point)).thenReturn(Map.of("src/fixture/md.tsx","d".repeat(64)));
            doAnswer(i->{f.order.add("commit");return null;}).when(f.connection).commit();doAnswer(i->{f.order.add("index");return null;}).when(f.prepared).committed();
            doAnswer(i->{f.order.add("confirmed");return null;}).when(evidence).confirmed(anyString(),anyString(),any());
            var response=f.save(true);
            assertThat(f.order).containsSubsequence("facts","commit","index","confirmed");
            var managedRun=lifecycle.runId();var capture=org.mockito.ArgumentCaptor.forClass(PublicationReadiness.Witness.class);verify(evidence).confirmed(eq("fixture_b"),eq(managedRun),capture.capture());
            assertThat(capture.getValue().database()).isSameAs(facts);assertThat(capture.getValue().snapshot()).isSameAs(canonical);
            assertThat(response).containsEntry("publication_evidence_id",capture.getValue().id()).containsEntry("publication_run_id",lifecycle.runId());
        }
    }
    @Test void deniedAdmissionWithoutPublicationOutcomeCannotChangeLocalWitness() throws Exception {
        var service=mock(CServicePgDba.class);var evidence=mock(p.dev.FirstPublicationEvidence.class);var lifecycle=mock(p.dev.LauncherLifecycle.class);
        var run="00000000-0000-0000-0000-000000000001";when(lifecycle.runId()).thenReturn(run);
        var controller=new ControllerDbaApi(service);org.springframework.test.util.ReflectionTestUtils.setField(controller,"firstStartEvidence",evidence);org.springframework.test.util.ReflectionTestUtils.setField(controller,"lifecycle",lifecycle);
        var point=new EntityRootEntryPoint();var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("fixture_b");point.setSchema(schema);
        when(service.call(any(),same(point),eq(true))).thenReturn(Map.of("ok",0,"er","not authenticated"));
        var request=new MockHttpServletRequest();request.setParameter("first_publication_only","1");request.setParameter("first_start_run",run);
        assertThat((Map)controller.call(point,Map.of("schema_name","fixture_b"),"conf-save","missing-cookie","http://localhost:5201",request)).containsEntry("ok",0);
        verifyNoInteractions(evidence);
    }
    @org.junit.jupiter.params.ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(booleans={false,true})
    void unknownCommitOrSnapshotFailureNeverCreatesConfirmedWitness(boolean indexFailure) throws Exception {
        try(var f=new Fixture();var observations=mockStatic(PublicationReadiness.class)) {
            var evidence=mock(p.dev.FirstPublicationEvidence.class);var lifecycle=mock(p.dev.LauncherLifecycle.class);when(lifecycle.runId()).thenReturn("00000000-0000-0000-0000-000000000001");when(evidence.hasClaim("fixture_b")).thenReturn(true);
            org.springframework.test.util.ReflectionTestUtils.setField(f.service,"firstStartEvidence",evidence);org.springframework.test.util.ReflectionTestUtils.setField(f.service,"managedLifecycle",lifecycle);
            observations.when(()->PublicationReadiness.read(f.connection)).thenReturn(new PublicationReadiness.Facts("100","200","fixture_b","1","admin","admin",1));
            if(indexFailure){doThrow(new java.io.IOException("index unavailable")).when(f.prepared).committed();assertThat(f.save(true)).containsEntry("publication_outcome","committed_snapshot_failed");}
            else {doThrow(new SQLException("commit reply lost","08006")).when(f.connection).commit();assertThat(ConfigurationPublicationFailure.find(catchThrowable(()->f.save(true))).response()).containsEntry("publication_outcome","commit_unknown");}
            verify(evidence,never()).confirmed(anyString(),anyString(),any());
        }
    }
}
