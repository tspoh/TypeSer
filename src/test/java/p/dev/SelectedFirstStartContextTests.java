package p.dev;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import p.AppCtxSelectionTests.Fixture;
import p.root.*;

import java.nio.file.Path;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual selected AppCtx with mocked admission/PG/publication owners, never a running launcher. */
class SelectedFirstStartContextTests {
    @TempDir Path temporary;

    private ControllerDevFirstStart controller(Fixture f) {
        var lifecycle=mock(LauncherLifecycle.class);when(lifecycle.runId()).thenReturn(f.runId());when(lifecycle.accepting()).thenReturn(true);
        var evidence=mock(FirstPublicationEvidence.class);var pg=mock(CServicePgDba.class);
        var controller=new ControllerDevFirstStart(lifecycle,evidence,pg);controller.appCtx=f.app;controller.deploySecret="synthetic-token";
        return controller;
    }
    private MockHttpServletRequest loopback() {var request=new MockHttpServletRequest();request.setRemoteAddr("127.0.0.1");return request;}
    private PublicationReadiness.Check check(String schema,String revision) {
        return new PublicationReadiness.Check(false,"not_observed","not_observed","not_observed",new PublicationReadiness.Facts("synthetic-system","synthetic-oid",schema,revision,null,null,0),null,false);
    }
    private <T> T field(ControllerDevFirstStart controller,String name,Class<T> type) {
        return type.cast(org.springframework.test.util.ReflectionTestUtils.getField(controller,name));
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void statusUsesOnlyActualSelectedDbaEntriesAndRetainsNoReadinessClaim(String choice) throws Exception {
        var f=new Fixture(temporary,choice);f.initialize();var controller=controller(f);var pg=field(controller,"pgDba",CServicePgDba.class);
        when(pg.publicationReadiness(any(),isNull(),eq(f.runId()))).thenAnswer(call->check(((EntityRootEntryPoint)call.getArgument(0)).getSchema().getId(),"0"));
        var result=controller.status(f.row(0),"synthetic-token",f.runId(),loopback());
        assertThat(result.get("ok")).isEqualTo(1);assertThat(((Map<?,?>)result.get("configurations")).keySet().stream().map(Object::toString).toList()).containsExactlyInAnyOrderElementsOf(f.configurations);
        var points=org.mockito.ArgumentCaptor.forClass(EntityRootEntryPoint.class);verify(pg,times(f.configurations.size())).publicationReadiness(points.capture(),isNull(),eq(f.runId()));
        assertThat(points.getAllValues()).allMatch(point->point.getRequestMode()==Enums.RequestMode.dba);
        assertThat(points.getAllValues()).extracting(point->point.getSchema().getId()).containsExactlyInAnyOrderElementsOf(f.configurations);
        verifyNoMoreInteractions(pg);verifyNoInteractions(field(controller,"evidence",FirstPublicationEvidence.class));verify(f.source).read(same(f.scope));
    }

    @ParameterizedTest @ValueSource(strings={"token","entry","remote","run","closed"})
    void statusRefusesBeforePgForEveryExistingAdmissionGate(String changed) throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var controller=controller(f);var request=loopback();
        var lifecycle=field(controller,"lifecycle",LauncherLifecycle.class);
        if(changed.equals("remote"))request.setRemoteAddr("192.0.2.1");if(changed.equals("closed"))when(lifecycle.accepting()).thenReturn(false);
        if(changed.equals("token"))assertThatThrownBy(()->controller.status(f.row(0),"incorrect",f.runId(),request)).isInstanceOf(ResponseStatusException.class);
        else {var result=controller.status(f.row(changed.equals("entry")?15200:0),"synthetic-token",changed.equals("run")?"other-run":f.runId(),request);assertThat(result.get("code")).isEqualTo("managed_run_mismatch");}
        verifyNoInteractions(field(controller,"pgDba",CServicePgDba.class),field(controller,"evidence",FirstPublicationEvidence.class));
    }

    @Test void knownSelectedRefusalCannotBeBypassedByStatusOrInventedRootRecovery() throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var controller=controller(f);f.namespaces.remove("empty_template");
        assertThatThrownBy(f.app::reloadCtx).hasMessage("context_namespace_missing");
        assertThatThrownBy(()->controller.status(f.row(0),"synthetic-token",f.runId(),loopback())).hasMessage("context_namespace_missing");
        verifyNoInteractions(field(controller,"pgDba",CServicePgDba.class));
        // No endpoint bypass or claim that HTTP can call method-level recovery after routing refuses.
    }

    @Test void selectedClaimStillRequiresRealDbaInitOwnerBeforeReadinessOrEvidenceClaim() throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var controller=controller(f);var pg=field(controller,"pgDba",CServicePgDba.class);var point=f.app.root().entryPoints().stream().filter(row->row.getId()==15200).findFirst().orElseThrow();
        when(pg.call(any(),same(point))).thenReturn(Map.of("ok",0,"code","dba1_admission_required"));
        var result=controller.claim(point,"real-cookie-fixture","http://localhost:15201","synthetic-token",Map.of("runId",f.runId(),"payload",Map.of("schema_name","empty_template")));
        assertThat(result.get("code")).isEqualTo("dba1_admission_required");
        verify(pg).call(argThat(input->input.proc().equals("init")&&input.browserCookieHash().equals("real-cookie-fixture")&&input.browserOrigin().equals("http://localhost:15201")),same(point));
        verifyNoMoreInteractions(pg);verifyNoInteractions(field(controller,"evidence",FirstPublicationEvidence.class));
    }

    @Test void allowedDbaClaimUsesExistingReadinessAndClaimOwnerWithoutPerformingSave() throws Exception {
        var f=new Fixture(temporary,"demo_typeser");f.initialize();var controller=controller(f);var pg=field(controller,"pgDba",CServicePgDba.class);var evidence=field(controller,"evidence",FirstPublicationEvidence.class);var point=f.app.root().entryPoints().stream().filter(row->row.getId()==15300).findFirst().orElseThrow();
        var payload=Map.of("schema_name","demo_typeser");when(pg.call(any(),same(point))).thenReturn(Map.of("ok",1));when(pg.publicationReadiness(point,payload,f.runId())).thenReturn(check("demo_typeser","0"));when(evidence.claim("demo_typeser",f.runId(),"0")).thenReturn(Map.of("ok",1));
        var result=controller.claim(point,"fixture-cookie","http://localhost:15301","synthetic-token",Map.of("runId",f.runId(),"payload",payload));assertThat(result.get("action")).isEqualTo("publish");
        var order=inOrder(pg,evidence);order.verify(pg).call(any(),same(point));order.verify(pg).publicationReadiness(point,payload,f.runId());order.verify(evidence).claim("demo_typeser",f.runId(),"0");verifyNoMoreInteractions(pg,evidence);
    }
}
