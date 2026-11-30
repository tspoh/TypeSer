package p.root;
import org.junit.jupiter.api.Test;
import java.util.Map;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class PublicationReadinessTests {
    @Test void allDatabaseIdentityAndRealReferenceDimensionsMustMatch() {
        var known=new PublicationReadiness.Facts("100","200","fixture_b","1","admin","admin",1);
        var witness=new PublicationReadiness.Witness("id",known,new PgPublicationSnapshots.CanonicalSnapshot("dev",2,5201,"save-fixture","p","c","g"),Map.of());
        assertThat(PublicationReadiness.matches(witness,known)).isTrue();
        for(var changed:java.util.List.of(
                new PublicationReadiness.Facts("101","200","fixture_b","1","admin","admin",1),
                new PublicationReadiness.Facts("100","201","fixture_b","1","admin","admin",1),
                new PublicationReadiness.Facts("100","200","other","1","admin","admin",1),
                new PublicationReadiness.Facts("100","200","fixture_b","2","admin","admin",1),
                new PublicationReadiness.Facts("100","200","fixture_b","1","admin","other",1))) assertThat(PublicationReadiness.matches(witness,changed)).isFalse();
        assertThat(PublicationReadiness.matches(null,known)).isFalse();
        assertThat(PublicationReadiness.matches(witness,new PublicationReadiness.Facts("100","200","fixture_b","1","admin","admin",5))).isTrue();
    }
    @Test void pg0ObservationDoesNotQueryAnUnmaterializedApplicationTableOrRunDdl() throws Exception {
        var c=mock(java.sql.Connection.class);var statement=mock(java.sql.Statement.class);var result=mock(java.sql.ResultSet.class);
        when(c.createStatement()).thenReturn(statement);when(statement.executeQuery(anyString())).thenReturn(result);when(result.next()).thenReturn(true);
        when(result.getString(1)).thenReturn("100");when(result.getString(2)).thenReturn("200");when(result.getString(3)).thenReturn("fixture_b");when(result.getString(4)).thenReturn("0");
        assertThat(PublicationReadiness.read(c).initialized()).isFalse();verify(c,times(1)).createStatement();
        var query=org.mockito.ArgumentCaptor.forClass(String.class);verify(statement).executeQuery(query.capture());assertThat(query.getValue()).startsWith("SELECT").doesNotContain("CREATE ","INSERT ","app_user");
        verify(c,never()).commit();verify(c,never()).setAutoCommit(false);
    }
    @Test void registeredReuseRequiresAuthoringCapabilityAndNormalDbaInitAndDoesNotSave() throws Exception {
        var lifecycle=mock(p.dev.LauncherLifecycle.class);var evidence=mock(p.dev.FirstPublicationEvidence.class);var service=mock(CServicePgDba.class);
        var run="00000000-0000-0000-0000-000000000001";when(lifecycle.runId()).thenReturn(run);when(lifecycle.accepting()).thenReturn(true);
        var controller=new p.dev.ControllerDevFirstStart(lifecycle,evidence,service);org.springframework.test.util.ReflectionTestUtils.setField(controller,"deploySecret","private-fixture");
        var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("fixture_b");var point=new EntityRootEntryPoint();point.setSchema(schema);
        var payload=Map.of("schema_name","fixture_b");var input=Map.<String,Object>of("runId",run,"payload",payload);
        assertThatThrownBy(()->controller.claim(point,"cookie","http://localhost:5201","wrong",input)).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);verifyNoInteractions(service,evidence);
        when(service.call(any(),same(point))).thenReturn(Map.of("ok",1));
        var facts=new PublicationReadiness.Facts("100","200","fixture_b","1","admin","admin",1);
        when(service.publicationReadiness(point,payload,run)).thenReturn(new PublicationReadiness.Check(true,"confirmed_current","committed","not_required",facts,"known",false));
        assertThat(controller.claim(point,"cookie","http://localhost:5201","private-fixture",input)).containsEntry("action","reuse");verify(evidence).observed("fixture_b",run,"known");
        var auth=org.mockito.ArgumentCaptor.forClass(PgRequest.class);verify(service).call(auth.capture(),same(point));assertThat(auth.getValue().proc()).isEqualTo("init");assertThat(auth.getValue().browserCookieHash()).isEqualTo("cookie");
        verify(service,never()).call(any(),any(),eq(true));
    }
    @org.junit.jupiter.params.ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(strings={"strict","observer"})
    void reconciliationTakesSnapshotGuardBeforeSharedPgLockAndOnlyReads(String route) throws Exception {
        var jdbc=mock(org.springframework.jdbc.core.JdbcTemplate.class);var connection=mock(java.sql.Connection.class);var snapshots=mock(PgPublicationSnapshots.class);var evidence=mock(p.dev.FirstPublicationEvidence.class);
        var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("fixture_b");var point=new EntityRootEntryPoint();point.setSchema(schema);
        var events=new java.util.ArrayList<String>();var run="run";var facts=new PublicationReadiness.Facts("100","200","fixture_b","1","admin","admin",1);
        var witness=new PublicationReadiness.Witness("known",facts,null,Map.of());var state=new p.dev.FirstPublicationEvidence.State(2,"root",run,"fixture_b","publication_confirmed","committed","not_required",run,witness);
        when(evidence.state("fixture_b")).thenReturn(state);var expected=new PublicationReadiness.Check(true,"confirmed_current","committed","not_required",facts,"known",true);
        when(evidence.compare(state,facts,true,run)).thenReturn(expected);
        doAnswer(i->((org.springframework.jdbc.core.ConnectionCallback<?>)i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(org.springframework.jdbc.core.ConnectionCallback.class));
        doAnswer(i->{events.add("file");return ((PgPublicationSnapshots.Inspection<?>)i.getArgument(3)).read(true);}).when(snapshots).inspect(same(witness),same(point),isNull(),any());
        doAnswer(i->{events.add("file");return new PgPublicationSnapshots.Inspected<>(((PgPublicationSnapshots.Inspection<?>)i.getArgument(3)).read(true));}).when(snapshots).inspectForObservation(same(witness),same(point),isNull(),any());
        var service=new CServicePgDba(jdbc,new tools.jackson.databind.ObjectMapper(),java.util.Optional.of(snapshots), org.mockito.Mockito.mock(p.root.EventJournal.class));org.springframework.test.util.ReflectionTestUtils.setField(service,"firstStartEvidence",evidence);
        try(var version=mockStatic(ConfigurationVersion.class);var observations=mockStatic(PublicationReadiness.class)) {
            version.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenAnswer(i->{events.add("shared");return true;});
            observations.when(()->PublicationReadiness.read(connection)).thenAnswer(i->{events.add("facts");return facts;});
            version.when(()->ConfigurationVersion.unlock(connection,"fixture_b")).thenAnswer(i->{events.add("unlock");return null;});
            if(route.equals("strict"))assertThat(service.publicationReadiness(point,null,run)).isSameAs(expected);
            else assertThat(service.observePublicationReadiness(point,null,run)).isEqualTo(new PgPublicationSnapshots.Inspected<>(expected));
            assertThat(events).containsExactly("file","shared","facts","unlock");
            verify(connection,never()).commit();verify(connection,never()).setAutoCommit(false);
        }
    }

    @Test void busyObservationDoesNotOpenJdbcReadFactsOrChangeFirstPublicationEvidence() throws Exception {
        var jdbc=mock(org.springframework.jdbc.core.JdbcTemplate.class);var snapshots=mock(PgPublicationSnapshots.class);var evidence=mock(p.dev.FirstPublicationEvidence.class);
        var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("fixture_b");var point=new EntityRootEntryPoint();point.setSchema(schema);
        when(snapshots.inspectForObservation(isNull(),same(point),isNull(),any())).thenReturn(new PgPublicationSnapshots.InspectionBusy<>());
        var service=new CServicePgDba(jdbc,new tools.jackson.databind.ObjectMapper(),java.util.Optional.of(snapshots),mock(EventJournal.class));org.springframework.test.util.ReflectionTestUtils.setField(service,"firstStartEvidence",evidence);
        assertThat(service.observePublicationReadiness(point,null,"run")).isEqualTo(new PgPublicationSnapshots.InspectionBusy<>());
        verifyNoInteractions(jdbc);verify(evidence).state("fixture_b");verifyNoMoreInteractions(evidence);
        verify(snapshots).inspectForObservation(isNull(),same(point),isNull(),any());verifyNoMoreInteractions(snapshots);
    }
}
