package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Finite check-only owner. No Spring, pool, runtime admission or installation. */
public final class SelectedDatabaseDoctor {
    private SelectedDatabaseDoctor() {}

    public record Result(String event,int version,String root,String runId,String requestId,
                         String runScopeId,String scopeId,String registrySha256,String frameSha256,String nonce,
                         String buildRunId,String receiptSha256,String artifactSha256,String providerIdentity,String pinsetSha256,
                         String settingsSha256,SelectedRuntimeScope.Database endpoint,String status,String code,String phase,
                         String message,String nextAction,String sqlState,ExistingDatabasePreflight.TargetIdentity target,
                         boolean diagnosticReadOnly,boolean fullRegistrationSnapshotChecked,boolean fullDdlSemanticsAttested,
                         boolean quickStartReady,String cleanup) {
        @Override public String toString(){return "SelectedDatabaseDoctor.Result[redacted]";}
    }

    public static void run(SelectedDoctorInput.Dispatch dispatch,InputStream input,OutputStream output) {
        try {
            var request=SelectedDoctorInput.read(dispatch,input);
            write(inspect(request,source->source.getConnection()),output);
        } catch(Exception failure){throw new IllegalStateException("database_doctor_failed");}
    }

    /** Encode and bound the entire line before the first output write. */
    static void write(Result result,OutputStream output) {
        try {
            var json=new ObjectMapper().writeValueAsString(result);
            ByteBuffer bytes=StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).encode(CharBuffer.wrap("TYPESER_CONTROL "+json+"\n"));
            if(bytes.remaining()>8192)throw SelectedDoctorInput.refused();
            var line=new byte[bytes.remaining()];bytes.get(line);
            output.write(line);output.flush();
        } catch(Exception failure){throw new IllegalStateException("database_doctor_failed");}
    }

    static Result inspect(SelectedDoctorInput.Input input,ExistingDatabasePreflight.Connector connector) {
        var phase="action";
        ExistingDatabasePreflight.Result checked;
        try {
            if(!input.scope().request().actions().equals(List.of("check")))
                return blocked(input,"doctor_check_required",phase,"confirmed");
            phase="sources";checkSources(input);
            phase="settings";var snapshot=input.scope().settings();
            if(!snapshot.sha256().equals(input.settingsSha256()))
                return blocked(input,"settings_changed",phase,"confirmed");
            phase="target";var transport=ExistingDatabasePreflight.capture(input.scope(),snapshot);
            // Rereads inside preflight are guards; only this captured tuple creates the JDBC source.
            checked=ExistingDatabasePreflight.check(input.scope(),transport,connector);
        } catch(ExistingDatabasePreflight.Refusal failure) {
            return blocked(input,failure.code,phase,"confirmed");
        } catch(IllegalStateException failure) {
            return blocked(input,phase.equals("settings")?"settings_required":"build_inputs_changed",phase,"confirmed");
        } catch(RuntimeException failure) {
            return blocked(input,"doctor_result_refused",phase,"confirmed");
        }
        boolean unconfirmed=checked instanceof ExistingDatabasePreflight.Blocked b
                && b.status().code().equals("cleanup_unconfirmed");
        try {
            phase="sources";checkSources(input);
            phase="settings";
            if(!input.scope().settings().sha256().equals(input.settingsSha256()))
                throw SelectedDoctorInput.refused();
        } catch(RuntimeException failure) {
            if(!unconfirmed)return blocked(input,phase.equals("settings")?"settings_changed":"build_inputs_changed","completion","confirmed");
        }
        if(unconfirmed)return result(input,checked.status(),null,null,"unconfirmed");
        if(checked instanceof ExistingDatabasePreflight.Blocked b)
            return result(input,b.status(),b.sqlState(),null,"confirmed");
        if(checked instanceof ExistingDatabasePreflight.Observed observed
                && observed.status().ok() && observed.diagnosticReadOnly() && observed.fullRegistrationSnapshotChecked()
                && !observed.fullDdlSemanticsAttested() && !observed.quickStartReady()
                && observed.settingsSha256().equals(input.settingsSha256())
                && observed.target().database().equals(input.scope().request().run().database().name()))
            return result(input,observed.status(),null,observed.target(),"confirmed");
        return blocked(input,"doctor_result_refused","completion","confirmed");
    }

    private static void checkSources(SelectedDoctorInput.Input input) {
        input.scope().assertCurrent();
        SelectedDoctorInput.checkFiles(input);
        // The constructor checks ALL supplied build inputs, including configuration authoring roots.
        new SelectedSourceInputs(input.scope(),input.fullInputs(),
                new SelectedSourceInputs.Artifact(input.artifact().path(),input.artifact().sha256()));
    }

    private static Result blocked(SelectedDoctorInput.Input input,String code,String phase,String cleanup) {
        return result(input,ExistingDatabasePreflight.status(false,code,phase),null,null,cleanup);
    }

    private static Result result(SelectedDoctorInput.Input input,ExistingDatabasePreflight.Status status,String sqlState,
                                 ExistingDatabasePreflight.TargetIdentity target,String cleanup) {
        var request=input.scope().request();var run=request.run();boolean observed=target!=null;
        return new Result("doctor_result1",1,input.dispatch().root().toString(),input.dispatch().runId(),input.requestId(),
                run.runScopeId(),run.scope().scopeId(),run.scope().registrySha256(),input.frameSha256(),input.nonce(),
                input.build().buildRunId(),input.build().receiptSha256(),input.artifact().sha256(),input.providerIdentity(),input.pinsetSha256(),
                input.settingsSha256(),run.database(),observed?"observed":"blocked",status.code(),status.phase(),
                status.message(),status.nextAction(),sqlState,target,observed,observed,false,false,cleanup);
    }
}

