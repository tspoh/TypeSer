package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.io.OutputStream;

/** Headless captured C3 owner. No Spring application, Hikari pool or runtime installation. */
public final class SelectedTargetProbe {
    private SelectedTargetProbe() {}
    public record Result(String event,int version,String root,String runId,String startRequestId,String probeRequestId,
                         String runScopeId,String scopeId,String registrySha256,String frameSha256,String nonce,
                         String buildRunId,String receiptSha256,String artifactSha256,String providerIdentity,String pinsetSha256,
                         String status,String code,String settingsSha256,SelectedRuntimeScope.Database endpoint,
                         ExistingDatabasePreflight.TargetIdentity target,boolean diagnosticReadOnly,boolean compatibilityObserved,
                         String cleanup,boolean quickStartReady) {
        @Override public String toString(){return "SelectedTargetProbe.Result[redacted]";}
    }

    public static void run(SelectedProcessInput.Dispatch dispatch,InputStream input,OutputStream output) {
        try {
            var request=SelectedProcessInput.read(dispatch,input);
            var result=inspect(request,source->source.getConnection());
            var json=new ObjectMapper().writeValueAsBytes(result);
            var prefix="TYPESER_CONTROL ".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
            if(prefix.length+json.length+1>8192)throw SelectedProcessInput.refused();
            output.write(prefix);output.write(json);output.write('\n');output.flush();
        }catch(Exception failure){throw new IllegalStateException("target_probe_failed");}
    }

    static Result inspect(SelectedProcessInput.Input input,ExistingDatabasePreflight.Connector connector) {
        try {
            var scope=input.scope();
            var sources=new SelectedSourceInputs(scope,input.fullInputs(),new SelectedSourceInputs.Artifact(input.artifact().path(),input.artifact().sha256()));
            scope.assertCurrent();sources.check();
            var settings=input.scope().settings();
            if(!settings.sha256().equals(input.settingsSha256()))return result(input,null,"target_inputs_changed",false);
            var transport=ExistingDatabasePreflight.capture(scope,settings);
            var observed=ExistingDatabasePreflight.observeCompatibleContext(scope,transport,connector);
            boolean unconfirmed=observed instanceof ExistingDatabasePreflight.Blocked b&&b.status().code().equals("cleanup_unconfirmed");
            try {
                scope.assertCurrent();sources.check();
                if(!input.scope().settings().sha256().equals(input.settingsSha256()))throw SelectedProcessInput.refused();
            }catch(Exception failure){return result(input,null,unconfirmed?"cleanup_unconfirmed":"target_inputs_changed",unconfirmed);}
            if(unconfirmed)return result(input,null,"cleanup_unconfirmed",true);
            if(!(observed instanceof ExistingDatabasePreflight.CompatibleContextObserved compatible))
                return result(input,null,"target_observation_refused",false);
            var core=compatible.core();
            var target=core.target();
            if(!core.settingsSha256().equals(input.settingsSha256()) || !target.database().equals(scope.request().run().database().name())
                    || !decimal(target.databaseOid()) || !decimal(target.systemIdentifier()))
                return result(input,null,"target_observation_refused",false);
            return result(input,target,"target_identity_observed",false);
        }catch(Exception failure){return result(input,null,"target_observation_refused",false);}
    }
    private static boolean decimal(String s){return s!=null&&s.matches("[1-9][0-9]{0,19}");}
    private static Result result(SelectedProcessInput.Input i,ExistingDatabasePreflight.TargetIdentity target,String code,boolean unconfirmed) {
        var r=i.scope().request();var run=r.run();boolean ok=target!=null;
        return new Result("target_result2",2,i.dispatch().root().toString(),run.runId(),r.requestId(),i.probeRequestId(),
                run.runScopeId(),run.scope().scopeId(),run.scope().registrySha256(),i.frameSha256(),i.nonce(),
                i.build().buildRunId(),i.build().receiptSha256(),i.artifact().sha256(),i.providerIdentity(),i.pinsetSha256(),
                ok?"observed":"blocked",code,i.settingsSha256(),run.database(),target,ok,ok,unconfirmed?"unconfirmed":"confirmed",false);
    }
}
