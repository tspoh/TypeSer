package p.root;

import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ExceptionHandler;

import java.util.Map;

@RestController
public class ControllerDbaApi {
    private final CServicePgDba pgDba;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private p.dev.FirstPublicationEvidence firstStartEvidence;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private p.dev.LauncherLifecycle lifecycle;

    public ControllerDbaApi(CServicePgDba pgDba) {
        this.pgDba = pgDba;
    }

    @PostMapping("/api/dba/{procedure}")
    @lombok.SneakyThrows
    Object call(@RequestAttribute EntityRootEntryPoint entryPoint,
                @RequestBody Map<String, Object> body,
                @PathVariable String procedure,
                @RequestAttribute String browserCookieHash,
                @RequestAttribute String browserOrigin,
                HttpServletRequest servletRequest) {
        var byUser = servletRequest.getParameter("by_user");
        if (byUser != null && !byUser.isEmpty()) {
            return Map.of("ok", 0, "msg", java.util.List.of("e:User substitution is unavailable in dba mode."));
        }
        var firstOnly = servletRequest.getParameter("first_publication_only");
        if (firstOnly != null && (!firstOnly.equals("1") || !procedure.equals("conf-save"))) {
            return Map.of("ok", 0, "code", "invalid_first_publication_flag", "publication_outcome", "not_started");
        }
        var input = new PgRequest(procedure, body, false, null, null, browserCookieHash, browserOrigin);
        if (firstOnly != null) {
            var run = servletRequest.getParameter("first_start_run");
            if(run==null&&firstStartEvidence!=null)firstStartEvidence.requireManualPublicationAvailable(entryPoint);
            if (run != null && (lifecycle == null || firstStartEvidence == null || !lifecycle.runId().equals(run))) return Map.of("ok",0,"code","managed_run_mismatch","publication_outcome","not_started");
            if(run!=null){
                var admission=pgDba.call(new PgRequest("init",Map.of(),false,null,null,browserCookieHash,browserOrigin),entryPoint);
                if(admission==null||!admission.containsKey("ok"))return Map.of("ok",0,"code","dba_admission_unconfirmed","publication_outcome","not_started");
                if(!Integer.valueOf(1).equals(admission.get("ok")))return admission;
                if(!lifecycle.accepting()||!lifecycle.runId().equals(run))return Map.of("ok",0,"code","managed_run_mismatch","publication_outcome","not_started");
                var current=pgDba.publicationReadiness(entryPoint,null,run);
                firstStartEvidence.reservePg(entryPoint,run,current.database());
            }
            Map result;
            try { result = pgDba.call(input, entryPoint, true); }
            catch (Exception error) {
                var failure = ConfigurationPublicationFailure.find(error);
                if (run != null && failure != null) recordOutcome(entryPoint,run,(String)failure.response().get("publication_outcome"),error);
                else if(run!=null)firstStartEvidence.pgUnconfirmed(entryPoint,run);
                throw error;
            }
            if (run != null && result.get("publication_outcome") instanceof String outcome) recordOutcome(entryPoint,run,outcome,null);
            else if(run!=null)firstStartEvidence.pgUnconfirmed(entryPoint,run);
            return result;
        }
        if(procedure.equals("conf-save")&&firstStartEvidence!=null)firstStartEvidence.requireManualPublicationAvailable(entryPoint);
        return pgDba.call(input, entryPoint);
    }

    private void recordOutcome(EntityRootEntryPoint point, String run, String outcome, Exception original) {
        try { firstStartEvidence.outcome(point.getSchema().getId(),run,outcome); }
        catch (Exception evidenceError) {
            if (original != null) original.addSuppressed(evidenceError);
            else {
                ConfigurationPublicationFailure.attach(evidenceError, outcome.startsWith("committed") ? "committed_snapshot_failed" : outcome);
                throw new IllegalStateException("First-publication evidence write failed",evidenceError);
            }
        }
    }

    @ExceptionHandler(Exception.class)
    Object publicationFailure(Exception error) throws Exception {
        var outcome = ConfigurationPublicationFailure.find(error);
        if (outcome == null) throw error;
        return outcome.response();
    }
}
