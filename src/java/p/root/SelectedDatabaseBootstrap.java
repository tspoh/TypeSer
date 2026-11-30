package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.datasource.AbstractDataSource;
import javax.sql.DataSource;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.CharBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLFeatureNotSupportedException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** Explicit finite adapter to existing SQL owners. No Spring runtime, pooling or runtime admission. */
public final class SelectedDatabaseBootstrap {
    private SelectedDatabaseBootstrap() {}

    public record Result(String event,int version,String root,String runId,String requestId,String runScopeId,String scopeId,
                         String registrySha256,String frameSha256,String nonce,String buildRunId,String receiptSha256,
                         String artifactSha256,String providerIdentity,String pinsetSha256,String settingsSha256,
                         SelectedRuntimeScope.Database endpoint,ExistingDatabasePreflight.TargetIdentity target,
                         String status,String code,String phase,String message,List<String> confirmedStages,String cleanup,
                         boolean runtimeStarted,boolean quickStartReady) {
        public Result { confirmedStages=List.copyOf(confirmedStages); }
        @Override public String toString(){return "SelectedDatabaseBootstrap.Result[redacted]";}
    }
    private record Scripts(PgRuntimeInstaller.SqlScript app,PgRuntimeInstaller.CapturedScripts configuration) {}

    public static void run(SelectedBootstrapInput.Dispatch dispatch,InputStream input,OutputStream output) {
        try {
            var request=SelectedBootstrapInput.read(dispatch,input);
            write(inspect(request,source->source.getConnection()),output);
        }catch(Exception failure){throw new IllegalStateException("database_bootstrap_failed");}
    }

    static void write(Result result,OutputStream output) {
        try {
            var json=new ObjectMapper().writeValueAsString(result);
            var bytes=StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).encode(CharBuffer.wrap("TYPESER_CONTROL "+json+"\n"));
            if(bytes.remaining()>8192)throw SelectedBootstrapInput.refused();
            var line=new byte[bytes.remaining()];bytes.get(line);output.write(line);output.flush();
        }catch(Exception failure){throw new IllegalStateException("database_bootstrap_failed");}
    }

    private static void current(SelectedBootstrapInput.Input input) {
        try {
            if(!input.scope().request().actions().equals(List.of("bootstrap")))
                throw new ExistingDatabasePreflight.Refusal("bootstrap_action_required");
            input.scope().assertCurrent();SelectedBootstrapInput.checkFiles(input);
            // Bootstrap has no controlled authoring: every supplied input, including config roots, is immutable.
            new SelectedSourceInputs(input.scope(),input.fullInputs(),
                    new SelectedSourceInputs.Artifact(input.artifact().path(),input.artifact().sha256()));
        }catch(ExistingDatabasePreflight.Refusal failure){throw failure;}
        catch(RuntimeException failure){throw new ExistingDatabasePreflight.Refusal("bootstrap_inputs_changed");}
        try {
            if(!input.scope().settings().sha256().equals(input.settingsSha256()))
                throw new ExistingDatabasePreflight.Refusal("settings_changed");
        }catch(ExistingDatabasePreflight.Refusal failure){throw failure;}
        catch(RuntimeException failure){throw new ExistingDatabasePreflight.Refusal("settings_changed");}
    }

    private static Scripts captureScripts(SelectedBootstrapInput.Input input) {
        var sources=new SelectedSourceInputs(input.scope(),input.fullInputs(),
                new SelectedSourceInputs.Artifact(input.artifact().path(),input.artifact().sha256()));
        sources.checkSqlInventory();
        var app=SelectedBootstrapInput.captureSql(input,"src/sql/bootstrap/0100-app.sql");
        var bootstrap=SelectedBootstrapInput.captureSql(input,"src/sql/bootstrap/0300-configuration.sql");
        var administrator=SelectedBootstrapInput.captureSql(input,"src/sql/bootstrap/0400-configuration-admin.sql");
        var runtime=input.fullInputs().keySet().stream()
                .filter(name->name.startsWith("src/sql/runtime/")&&name.endsWith(".sql")).sorted()
                .map(name->SelectedBootstrapInput.captureSql(input,name)).toList();
        sources.checkLoadedSql(runtime);
        var initializers=new java.util.LinkedHashMap<String,PgRuntimeInstaller.SqlScript>();
        for(var name:input.scope().request().run().scope().configurations()){
            var definition=input.scope().source().registry().schemas().get(name);
            if(definition.declareStorage())
                initializers.put(name,SelectedBootstrapInput.captureSql(input,definition.storageDeclarationsSql()));
        }
        return new Scripts(app,new PgRuntimeInstaller.CapturedScripts(bootstrap,runtime,administrator,initializers));
    }

    /** Factory only; every returned fresh connection is validated against the one observed identity. */
    static DataSource writeSource(SelectedBootstrapInput.Input input,ExistingDatabasePreflight.CapturedTransport transport,
                                  ExistingDatabasePreflight.TargetIdentity target,ExistingDatabasePreflight.Connector connector,
                                  Runnable current) {
        Objects.requireNonNull(input);Objects.requireNonNull(transport);Objects.requireNonNull(target);
        Objects.requireNonNull(connector);Objects.requireNonNull(current);
        return new AbstractDataSource() {
            @Override public Connection getConnection()throws SQLException {
                current.run();Connection connection=connector.open(transport.runtimeSource());
                if(connection==null)throw new ExistingDatabasePreflight.Refusal("connection_unavailable");
                try {
                    ExistingDatabasePreflight.verifyBootstrapConnection(input.scope(),transport,connection,target,current);
                    return connection;
                }catch(SQLException|RuntimeException failure){
                    try{connection.close();}catch(SQLException|RuntimeException cleanup){throw new ExistingDatabasePreflight.Refusal("cleanup_unconfirmed");}
                    throw failure;
                }
            }
            @Override public Connection getConnection(String user,String password)throws SQLException {
                throw new SQLFeatureNotSupportedException("bootstrap_credentials_override_refused");
            }
        };
    }

    /** 0100 owns its BEGIN/COMMIT. This adapter never wraps or repeats it. */
    private static void initializeApp(DataSource source,PgRuntimeInstaller.SqlScript app,Runnable current)throws Exception {
        Connection connection=null;Exception failure=null;
        try {
            current.run();connection=source.getConnection();
            if(!connection.getAutoCommit())throw new ExistingDatabasePreflight.Refusal("fresh_connection_required");
            current.run();
            try(var statement=connection.createStatement()){statement.execute(app.sql());}
        }catch(Exception error){failure=error;}
        finally{if(connection!=null)try{connection.close();}catch(Exception cleanup){failure=new ExistingDatabasePreflight.Refusal("cleanup_unconfirmed");}}
        if(failure!=null)throw failure;
        current.run();
    }

    static Result inspect(SelectedBootstrapInput.Input input,ExistingDatabasePreflight.Connector connector) {
        var phase="inputs";var confirmed=new ArrayList<String>();
        ExistingDatabasePreflight.TargetIdentity target=null;
        try {
            if(!input.scope().request().actions().equals(List.of("bootstrap")))
                return result(input,null,"not_ok","bootstrap_action_required",phase,confirmed,"confirmed");
            // Capture/verify source SQL before any settings/connection IO.
            var scripts=captureScripts(input);
            phase="settings";var snapshot=input.scope().settings();
            if(!snapshot.sha256().equals(input.settingsSha256()))
                return result(input,null,"not_ok","settings_changed",phase,confirmed,"confirmed");
            var transport=ExistingDatabasePreflight.capture(input.scope(),snapshot);
            Runnable current=()->current(input);
            current.run();phase="observation";
            var before=ExistingDatabasePreflight.inspectBootstrap(input.scope(),transport,connector,current);
            target=before.target();
            var source=writeSource(input,transport,target,connector,current);
            phase="app";
            if(before.appMissing()){initializeApp(source,scripts.app(),current);confirmed.add("app_created");}
            else confirmed.add("app_existing");
            current.run();phase="registrations";
            if(!before.registrationReadiness().ready()){
                ApplicationRegistryInstaller.synchronize(source,input.scope().registrationPlan(),current);
                confirmed.add("registrations_completed");
            }else confirmed.add("registrations_existing");
            current.run();phase="schemas";
            var missing=new ArrayList<EntitySchema>();
            for(var row:input.scope().registrationPlan().expectedSchemas())if(before.missingSchemas().contains(row.id())){
                var schema=new EntitySchema();schema.setId(row.id());schema.setLocalNumber(row.localNumber());schema.setAuthOrigin(row.authOrigin());
                missing.add(schema);
            }
            if(missing.size()!=before.missingSchemas().size())throw new ExistingDatabasePreflight.Refusal("bootstrap_inputs_changed");
            PgRuntimeInstaller.initializeSelectedMissingSchemas(source,missing,scripts.configuration(),current);
            confirmed.add(missing.isEmpty()?"schemas_existing":"schemas_completed");
            current.run();phase="verification";
            var after=ExistingDatabasePreflight.inspectBootstrap(input.scope(),transport,connector,current);
            if(!target.equals(after.target())||after.appMissing()||!after.missingSchemas().isEmpty()||!after.registrationReadiness().ready())
                throw new ExistingDatabasePreflight.Refusal("bootstrap_result_unconfirmed");
            current.run();
            return result(input,target,"ok","bootstrap_completed","complete",confirmed,"confirmed");
        }catch(ExistingDatabasePreflight.Refusal failure) {
            return result(input,target,"not_ok",failure.code,phase,confirmed,failure.code.equals("cleanup_unconfirmed")?"unconfirmed":"confirmed");
        }catch(Exception failure) {
            return result(input,target,"not_ok",phase.equals("settings")?"settings_required":
                    phase.equals("inputs")?"bootstrap_inputs_changed":"bootstrap_stage_unconfirmed",phase,confirmed,"confirmed");
        }
    }

    private static Result result(SelectedBootstrapInput.Input input,ExistingDatabasePreflight.TargetIdentity target,String status,
                                 String code,String phase,List<String> confirmed,String cleanup) {
        var request=input.scope().request();var run=request.run();
        var message=code.equals("bootstrap_completed")?"Selected bootstrap completed; runtime readiness is not verified.":
                code.equals("cleanup_unconfirmed")?"Bootstrap cleanup could not be confirmed; continuation stopped without automatic retry.":
                code.equals("schema_changed")?"An observation-missing schema appeared before creation; continuation stopped without adoption or retry.":
                "The selected bootstrap stage was not confirmed; continuation stopped without automatic retry.";
        return new Result("bootstrap_result1",1,input.dispatch().root().toString(),input.dispatch().runId(),input.requestId(),
                run.runScopeId(),run.scope().scopeId(),run.scope().registrySha256(),input.frameSha256(),input.nonce(),
                input.build().buildRunId(),input.build().receiptSha256(),input.artifact().sha256(),input.providerIdentity(),input.pinsetSha256(),
                input.settingsSha256(),run.database(),target,status,code,phase,message,confirmed,cleanup,false,false);
    }
}

