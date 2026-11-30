package p.dev;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import p.root.*;
import java.util.Map;

@RestController
@Profile("dev")
@ConditionalOnProperty(name = "typeser.launcher.managed", havingValue = "true")
public class ControllerDevFirstStart {
    private final LauncherLifecycle lifecycle;
    private final FirstPublicationEvidence evidence;
    private final CServicePgDba pgDba;
    @Value("${auth.deploy-secret:}") String deploySecret;
    @org.springframework.beans.factory.annotation.Autowired p.App.AppCtx appCtx;
    @org.springframework.beans.factory.annotation.Autowired PgPublicationSnapshots snapshots;
    @org.springframework.beans.factory.annotation.Autowired ControllerDevFileReplacement files;

    public ControllerDevFirstStart(LauncherLifecycle lifecycle, FirstPublicationEvidence evidence, CServicePgDba pgDba) {
        this.lifecycle = lifecycle; this.evidence = evidence; this.pgDba = pgDba;
    }
    public record PreparationRequest(String runId,Map<String,Object> payload) {}

    private Map admission(EntityRootEntryPoint point,String cookie,String origin,String token,String run){
        DeployToken.require(null,token,deploySecret);
        if(run==null||!run.equals(lifecycle.runId())||!lifecycle.accepting()||point.getSchema()==null||point.getRequestMode()!=Enums.RequestMode.dba
                ||appCtx.root().entryPoints().stream().noneMatch(selected->selected.getId().equals(point.getId())&&selected.getSchema()!=null&&selected.getSchema().getId().equals(point.getSchema().getId())&&selected.getRequestMode()==Enums.RequestMode.dba))
            return Map.of("ok",0,"code","managed_run_mismatch");
        var result=pgDba.call(new PgRequest("init",Map.of(),false,null,null,cookie,origin),point);
        return result==null||!result.containsKey("ok")?Map.of("ok",0,"code","dba_admission_unconfirmed"):result;
    }
    @PostMapping("/api/dba/first-start/status")
    public Map preparation(@RequestAttribute EntityRootEntryPoint entryPoint,@RequestAttribute String browserCookieHash,
                           @RequestAttribute String browserOrigin,@RequestHeader(value="X-Deploy-Token",required=false)String token,
                           @RequestBody PreparationRequest request)throws Exception {
        var admitted=admission(entryPoint,browserCookieHash,browserOrigin,token,request.runId());
        if(!Integer.valueOf(1).equals(admitted.get("ok")))return admitted;
        return observePreparation(entryPoint,request.runId(),request.payload());
    }
    private Map<String,Object> observePreparation(EntityRootEntryPoint point,String run,Object payload)throws Exception {
        var observation=evidence.observation(point,run);
        var publication=pgDba.publicationReadiness(point,payload,run);
        return observedPreparation(point,observation,publication);
    }
    private Map<String,Object> observeRootPreparation(EntityRootEntryPoint point,String run)throws Exception {
        var observation=evidence.observation(point,run);
        return switch(pgDba.observePublicationReadiness(point,null,run)) {
            case PgPublicationSnapshots.InspectionBusy<?> busy -> Map.of("ok",1,"runId",run,"schema",point.getSchema().getId(),"code","observation_busy");
            case PgPublicationSnapshots.Inspected<PublicationReadiness.Check> current -> observedPreparation(point,observation,current.value());
        };
    }
    private Map<String,Object> observedPreparation(EntityRootEntryPoint point,FirstPublicationEvidence.Observation observation,
                                                   PublicationReadiness.Check publication)throws Exception {
        var sources=snapshots.configurationSources(point);
        return switch(evidence.preparation(observation,sources,publication)){
            case FirstPublicationEvidence.ObservationChanged changed->Map.of("ok",1,"runId",changed.runId(),"schema",changed.schema(),"code",changed.code());
            case FirstPublicationEvidence.Observed current->Map.of("ok",1,"runId",current.runId(),"schema",current.schema(),"preparation",current.preparation(),"publication",current.publication());
        };
    }
    @PostMapping("/api/dba/first-start/ts")
    public Map firstTs(@RequestAttribute EntityRootEntryPoint entryPoint,@RequestAttribute String browserCookieHash,
                       @RequestAttribute String browserOrigin,@RequestHeader(value="X-Deploy-Token",required=false)String token,
                       @RequestBody ControllerDevFileReplacement.FirstTsRequest request)throws Exception {
        var admitted=admission(entryPoint,browserCookieHash,browserOrigin,token,request.runId());
        if(!Integer.valueOf(1).equals(admitted.get("ok")))return admitted;
        var publication=pgDba.publicationReadiness(entryPoint,null,request.runId());
        if(!"0".equals(publication.database().revision()))return Map.of("ok",0,"code","first_preparation_requires_unpublished_target");
        return files.firstTs(request,new ControllerDevFileReplacement.FirstSourceRun(request.runId(),entryPoint,publication.database(),snapshots,evidence,lifecycle),token);
    }
    @PostMapping("/api/dba/first-start/sites")
    public Map firstSites(@RequestAttribute EntityRootEntryPoint entryPoint,@RequestAttribute String browserCookieHash,
                          @RequestAttribute String browserOrigin,@RequestHeader(value="X-Deploy-Token",required=false)String token,
                          @RequestBody ControllerDevFileReplacement.FirstSitesRequest request)throws Exception {
        var admitted=admission(entryPoint,browserCookieHash,browserOrigin,token,request.runId());
        if(!Integer.valueOf(1).equals(admitted.get("ok")))return admitted;
        var publication=pgDba.publicationReadiness(entryPoint,null,request.runId());
        return files.firstSites(request,new ControllerDevFileReplacement.FirstSourceRun(request.runId(),entryPoint,publication.database(),snapshots,evidence,lifecycle),token);
    }

    /** Keep the old publication-only status contract; this route adds owned preparation facts. */
    @GetMapping("/api/root/first-preparation-status")
    public Map preparationStatus(@RequestAttribute EntityRootEntryPoint entryPoint,
                                 @RequestHeader(value="X-Deploy-Token",required=false)String token,@RequestParam("run_id")String run,
                                 jakarta.servlet.http.HttpServletRequest request)throws Exception {
        if(!rootAdmitted(entryPoint,token,run,request))return Map.of("ok",0,"code","managed_run_mismatch");
        var results=new java.util.TreeMap<String,Map<String,Object>>();
        for(var point:appCtx.root().entryPoints())if(point.getRequestMode()==Enums.RequestMode.dba)
            if(results.put(point.getSchema().getId(),observeRootPreparation(point,run))!=null)throw new IllegalStateException("Ambiguous configurator in first-start registry");
        return Map.of("ok",1,"runId",run,"configurations",results);
    }
    @PostMapping("/api/dba/first-start")
    public Map claim(@RequestAttribute EntityRootEntryPoint entryPoint, @RequestAttribute String browserCookieHash,
                     @RequestAttribute String browserOrigin, @RequestHeader(value="X-Deploy-Token", required=false) String token,
                     @RequestBody Map<String,Object> input) throws java.io.IOException {
        DeployToken.require(null,token,deploySecret);
        if (input.size()!=2 || !(input.get("payload") instanceof Map<?,?> payload) || !entryPoint.getSchema().getId().equals(payload.get("schema_name"))
                || !lifecycle.runId().equals(input.get("runId")) || !lifecycle.accepting()) return Map.of("ok",0,"code","managed_run_mismatch");
        var admission=pgDba.call(new PgRequest("init",Map.of(),false,null,null,browserCookieHash,browserOrigin),entryPoint);
        if (!Integer.valueOf(1).equals(admission.get("ok"))) return admission;
        var check=pgDba.publicationReadiness(entryPoint,input.get("payload"),lifecycle.runId());
        if (check.confirmed()) {
            evidence.observed(entryPoint.getSchema().getId(),lifecycle.runId(),check.evidenceId());
            return Map.of("ok",1,"action","reuse","publication_outcome","already_confirmed");
        }
        if (!check.database().revision().equals("0")) return Map.of("ok",0,"code",check.code(),"publication_outcome","reconcile_required");
        var claim=evidence.claim(entryPoint.getSchema().getId(),lifecycle.runId(),"0");
        if (!Integer.valueOf(1).equals(claim.get("ok"))) return claim;
        return Map.of("ok",1,"action","publish","claim","created_once");
    }

    @PostMapping("/api/dba/first-start/source")
    public Map source(@RequestAttribute EntityRootEntryPoint entryPoint,@RequestAttribute String browserCookieHash,
                      @RequestAttribute String browserOrigin,@RequestHeader(value="X-Deploy-Token",required=false) String token,
                      @RequestBody Map<String,Object> input) throws java.io.IOException {
        DeployToken.require(null,token,deploySecret);
        if(input.size()!=3 || !(input.get("evidenceId") instanceof String) || !(input.get("outcome") instanceof String)
                || !lifecycle.runId().equals(input.get("runId")) || !lifecycle.accepting()) return Map.of("ok",0,"code","managed_run_mismatch");
        var admission=pgDba.call(new PgRequest("init",Map.of(),false,null,null,browserCookieHash,browserOrigin),entryPoint);
        if(!Integer.valueOf(1).equals(admission.get("ok")))return admission;
        var check=pgDba.publicationReadiness(entryPoint,null,lifecycle.runId());
        if(!java.util.Objects.equals(check.evidenceId(),input.get("evidenceId")) || !(check.code().equals("confirmed_current") || check.code().startsWith("source_"))) return Map.of("ok",0,"code","publication_observation_changed");
        evidence.source(entryPoint.getSchema().getId(),lifecycle.runId(),(String)input.get("evidenceId"),(String)input.get("outcome"));
        return Map.of("ok",1);
    }

    @GetMapping("/api/root/first-start-status")
    public Map status(@RequestAttribute EntityRootEntryPoint entryPoint,
                      @RequestHeader(value="X-Deploy-Token",required=false) String token,@RequestParam("run_id") String run,
                      jakarta.servlet.http.HttpServletRequest request) {
        if(!rootAdmitted(entryPoint,token,run,request))return Map.of("ok",0,"code","managed_run_mismatch");
        var results=new java.util.TreeMap<String,PublicationReadiness.Check>();
        for(var point:appCtx.root().entryPoints()) if(point.getRequestMode()==Enums.RequestMode.dba) {
            var schema=point.getSchema().getId();
            if(results.put(schema,pgDba.publicationReadiness(point,null,run))!=null)throw new IllegalStateException("Ambiguous configurator in first-start registry");
        }
        return Map.of("ok",1,"runId",run,"configurations",results);
    }
    private boolean rootAdmitted(EntityRootEntryPoint point,String token,String run,jakarta.servlet.http.HttpServletRequest request){
        DeployToken.require(null,token,deploySecret);
        return point.getId()==0&&java.util.Set.of("127.0.0.1","::1","0:0:0:0:0:0:0:1").contains(request.getRemoteAddr())
                &&run.equals(lifecycle.runId())&&lifecycle.accepting();
    }
}
