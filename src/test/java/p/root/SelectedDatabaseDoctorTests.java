package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.SpringApplication;
import org.springframework.test.util.ReflectionTestUtils;
import p.App;

import java.io.*;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.Connection;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Synthetic files and the independent preflight JDBC fixture only; no executable JAR or live connection. */
class SelectedDatabaseDoctorTests {
    @TempDir Path temporary;

    Object call(Object value,String name,Class<?>[] types,Object...args)throws Exception {
        Method method=value.getClass().getDeclaredMethod(name,types);method.setAccessible(true);return method.invoke(value,args);
    }
    final class Fixture {
        final Object scenario,peer;
        final Path root,frameFile;
        final SelectedRuntimeScope scope;
        final ExistingDatabasePreflight.Connector connector;
        final String request="22222222-2222-4222-8222-222222222222",build="33333333-3333-4333-8333-333333333333";
        final ObjectNode frame;
        Fixture()throws Exception {this(List.of("empty_template"));}
        Fixture(List<String> configurations)throws Exception {
            var owner=new ExistingDatabasePreflightTests();owner.temporary=temporary;
            var type=Class.forName("p.root.ExistingDatabasePreflightTests$Scenario");
            var ctor=type.getDeclaredConstructor();ctor.setAccessible(true);scenario=ctor.newInstance();
            peer=call(owner,"fixture",new Class<?>[]{type,List.class,String.class,String.class,int.class,String.class,List.class},
                    scenario,List.of("check"),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev",configurations);
            root=(Path)ReflectionTestUtils.getField(peer,"root");scope=(SelectedRuntimeScope)ReflectionTestUtils.getField(peer,"scope");
            connector=(ExistingDatabasePreflight.Connector)call(peer,"connector",new Class<?>[]{});
            var artifact=".local/launcher/runs/"+build+"/java-output/typeser-host.jar";
            var receipt=".local/launcher/runs/"+build+"/selected-build-receipt.json";
            Files.createDirectories(root.resolve(artifact).getParent());
            Files.writeString(root.resolve(artifact),"synthetic artifact, never executable\r\n");
            Files.writeString(root.resolve(receipt),"{\"format\":3,\"synthetic\":true}\n");
            Files.createDirectories(root.resolve("src/platform"));Files.writeString(root.resolve("src/platform/fixture.ts"),"synthetic platform\r\n");
            for(var configuration:configurations){Files.createDirectories(root.resolve("solutions.demo/"+configuration));
                Files.writeString(root.resolve("solutions.demo/"+configuration+"/model.ts"),"synthetic "+configuration);}
            var mapper=new ObjectMapper();frame=mapper.createObjectNode();
            frame.put("format",1).put("kind","selected-database-doctor").put("root",root.toString())
                    .put("runId",scope.request().run().runId()).put("requestId",request).put("nonce","a".repeat(32));
            frame.set("checkRequest",mapper.valueToTree(scope.request()));
            frame.putObject("build").put("receiptPath",receipt).put("receiptSha256",hash(Files.readAllBytes(root.resolve(receipt)))).put("buildRunId",build);
            frame.put("providerIdentity","b".repeat(64)).put("pinsetSha256","c".repeat(64));
            frame.putObject("artifact").put("path",artifact).put("sha256",hash(Files.readAllBytes(root.resolve(artifact))));
            var inputs=frame.putObject("fullInputs");
            for(var p:List.of("pom.xml","common-resources/typeser-demo-apps.json","src/platform/fixture.ts"))inputs.put(p,hash(Files.readAllBytes(root.resolve(p))));
            for(var configuration:configurations){var p="solutions.demo/"+configuration+"/model.ts";inputs.put(p,hash(Files.readAllBytes(root.resolve(p))));}
            frame.put("settingsSha256",LocalDevSettings.readSnapshot(root).sha256());
            frameFile=root.resolve(".local/launcher/runs/"+scope.request().run().runId()+"/selected-doctor-"+request+".json");
            Files.createDirectories(frameFile.getParent());save();
        }
        void save()throws Exception{Files.write(frameFile,new ObjectMapper().writeValueAsBytes(frame));}
        String header(byte[] raw)throws Exception {
            return "DOCTOR1\t"+scope.request().run().runId()+"\t"+request+"\t"+root.relativize(frameFile).toString().replace('\\','/')
                    +"\t"+hash(raw)+"\t"+"a".repeat(32)+"\n";
        }
        SelectedDoctorInput.Dispatch dispatch(){return new SelectedDoctorInput.Dispatch(root,scope.request().run().runId());}
        SelectedDoctorInput.Input input()throws Exception{return read(header(Files.readAllBytes(frameFile)));}
        SelectedDoctorInput.Input read(String line){return SelectedDoctorInput.read(dispatch(),new ByteArrayInputStream(line.getBytes(StandardCharsets.UTF_8)));}
        SelectedDatabaseDoctor.Result inspect()throws Exception{return SelectedDatabaseDoctor.inspect(input(),connector);}
        int opens(){return (int)ReflectionTestUtils.getField(peer,"opens");}
        void closed(boolean transaction)throws Exception{call(peer,"closed",new Class<?>[]{boolean.class},transaction);call(peer,"resourcesClosed",new Class<?>[]{});}
        void set(String name,Object value){ReflectionTestUtils.setField(scenario,name,value);}
        void change(Path file){try{Files.writeString(file," ",StandardOpenOption.APPEND);}catch(Exception error){throw new AssertionError(error);}}
        Properties properties(){
            var p=new Properties();p.setProperty("typeser.launcher.entry","database-doctor1");p.setProperty("typeser.launcher.managed","true");
            p.setProperty("typeser.launcher.run-id",scope.request().run().runId());p.setProperty("typeser.project-root",root.toString());
            p.setProperty("user.dir",root.toString());p.setProperty("spring.devtools.restart.enabled","false");return p;
        }
        void actions(List<String> actions)throws Exception{
            var request=(ObjectNode)frame.get("checkRequest");request.set("actions",new ObjectMapper().valueToTree(actions));
            var identity=new LinkedHashMap<String,Object>();identity.put("format",1);identity.put("kind","selected-runtime-action");
            identity.put("requestId",request.get("requestId").textValue());identity.put("runScopeId",request.get("run").get("runScopeId").textValue());identity.put("actions",actions);
            request.put("actionId",hash(new ObjectMapper().writeValueAsBytes(identity)));save();
        }
    }
    String hash(byte[] bytes)throws Exception{return SelectedDoctorInput.digest(bytes);}
    void positive(Fixture f)throws Exception {
        var input=f.input();assertThat(input.scope().request().actions()).containsExactly("check");
        assertThat(input.requestId()).isEqualTo(f.request);assertThat(input.settingsSha256()).isEqualTo(f.frame.get("settingsSha256").textValue());
        assertThat(input.toString()).isEqualTo("SelectedDoctorInput.Input[redacted]");assertThat(f.opens()).isZero();
    }
    void blocked(SelectedDatabaseDoctor.Result result,String code)throws Exception {
        assertThat(result.status()).isEqualTo("blocked");assertThat(result.code()).isEqualTo(code);assertThat(result.target()).isNull();
        assertThat(result.quickStartReady()).isFalse();assertThat(result.fullDdlSemanticsAttested()).isFalse();
        assertThat(result.diagnosticReadOnly()).isFalse();assertThat(result.fullRegistrationSnapshotChecked()).isFalse();
        if(code.equals("build_inputs_changed"))assertThat(result.nextAction()).isEqualTo("build");
        assertThat(new ObjectMapper().writeValueAsString(result)).doesNotContain("SYNTHETIC-SECRET","password","jdbc:","fullInputs");
        assertThat(result.toString()).isEqualTo("SelectedDatabaseDoctor.Result[redacted]");
    }
    void refused(Fixture f,String line)throws Exception {
        try(var settings=mockStatic(LocalDevSettings.class,invocation->{throw new AssertionError("Settings must not be read");})) {
            assertThatThrownBy(()->f.read(line)).hasMessage("database_doctor_input_refused").hasNoCause();
            var output=new ByteArrayOutputStream();
            assertThatThrownBy(()->SelectedDatabaseDoctor.run(f.dispatch(),new ByteArrayInputStream(line.getBytes(StandardCharsets.UTF_8)),output))
                    .hasMessage("database_doctor_failed").hasNoCause();
            assertThat(output.size()).isZero();settings.verifyNoInteractions();
        }
        assertThat(f.opens()).isZero();
    }

    @Test void exactDispatchPrecedesSpringAndDoesNotInvokeTargetProbe()throws Exception {
        var f=new Fixture();positive(f);var calls=new AtomicInteger();
        assertThat(App.databaseDoctorEntry(new String[]{"--spring.profiles.active=dev"},f.properties(),f.root,System.in,System.out,
                (dispatch,input,output)->{assertThat(dispatch).isEqualTo(f.dispatch());calls.incrementAndGet();})).isTrue();
        assertThat(calls).hasValue(1);
        assertThat(App.databaseDoctorEntry(new String[]{},new Properties(),f.root,System.in,System.out,(a,b,c)->{throw new AssertionError();})).isFalse();
        var original=System.getProperties();var props=new Properties();props.putAll(original);props.putAll(f.properties());
        try(var spring=mockConstruction(SpringApplication.class);var doctor=mockStatic(SelectedDatabaseDoctor.class);var target=mockStatic(SelectedTargetProbe.class)) {
            System.setProperties(props);App.main(new String[]{"--spring.profiles.active=dev"});
            assertThat(spring.constructed()).isEmpty();target.verifyNoInteractions();
            doctor.verify(()->SelectedDatabaseDoctor.run(any(),same(System.in),same(System.out)));
        }finally{System.setProperties(original);}
    }
    @ParameterizedTest @ValueSource(strings={"managed","run","root","cwd","user-dir","profile","config","override","args","hikari","server","auth","environment"})
    void doctorOverridesFailBeforeRunner(String kind)throws Exception {
        var f=new Fixture();positive(f);var props=f.properties();var args=new String[]{"--spring.profiles.active=dev"};var cwd=f.root;
        switch(kind){
            case "managed"->props.setProperty("typeser.launcher.managed","false");case "run"->props.setProperty("typeser.launcher.run-id","SYNTHETIC-SECRET");
            case "root"->props.setProperty("typeser.project-root",temporary.toString());case "cwd"->cwd=temporary;
            case "user-dir"->props.setProperty("user.dir",temporary.toString());case "profile"->props.setProperty("spring.profiles.active","qa");
            case "config"->props.setProperty("spring.config.location","SYNTHETIC-SECRET");case "override"->props.setProperty("typeser.launcher.other","SYNTHETIC-SECRET");
            case "args"->args=new String[]{"--spring.profiles.active=dev","--spring.datasource.password=SYNTHETIC-SECRET"};
            case "hikari"->props.setProperty("com.zaxxer.hikari.configurationFile","SYNTHETIC-SECRET");case "server"->props.setProperty("server.port","9999");
            case "auth"->props.setProperty("auth.deploy-secret","SYNTHETIC-SECRET");case "environment"->props.setProperty("TYPESER_DATABASE_PASSWORD","SYNTHETIC-SECRET");
        }
        var selectedArgs=args;var selectedCwd=cwd;
        assertThatThrownBy(()->App.databaseDoctorEntry(selectedArgs,props,selectedCwd,System.in,System.out,(a,b,c)->{throw new AssertionError("Runner forbidden");}))
                .hasMessage("database_doctor_input_refused").hasNoCause();assertThat(f.opens()).isZero();
    }
    @ParameterizedTest @ValueSource(strings={"unknown","START2","blank"})
    void unknownSelectorStillFailsBeforeEitherRunnerOrSpring(String kind)throws Exception {
        var f=new Fixture();positive(f);var original=System.getProperties();var props=new Properties();props.putAll(original);props.putAll(f.properties());
        props.setProperty("typeser.launcher.entry",kind.equals("blank")?"":kind);
        try(var spring=mockConstruction(SpringApplication.class);var doctor=mockStatic(SelectedDatabaseDoctor.class);var target=mockStatic(SelectedTargetProbe.class)) {
            System.setProperties(props);
            assertThatThrownBy(()->App.main(new String[]{"--spring.profiles.active=dev"})).hasMessage("target_probe_input_refused").hasNoCause();
            assertThat(spring.constructed()).isEmpty();doctor.verifyNoInteractions();target.verifyNoInteractions();
        }finally{System.setProperties(original);}
    }
    @Test void oneCapturedTransportReturnsOnlyOrdinaryObservedAfterCompleteCleanup()throws Exception {
        var f=new Fixture();positive(f);var result=f.inspect();
        assertThat(result.status()).isEqualTo("observed");assertThat(result.code()).isEqualTo("core_snapshot_observed");
        assertThat(result.target()).isEqualTo(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"));
        assertThat(result.diagnosticReadOnly()).isTrue();assertThat(result.fullRegistrationSnapshotChecked()).isTrue();
        assertThat(result.fullDdlSemanticsAttested()).isFalse();assertThat(result.quickStartReady()).isFalse();assertThat(result.cleanup()).isEqualTo("confirmed");
        assertThat(result.event()).isEqualTo("doctor_result1");assertThat(result.version()).isEqualTo(1);
        assertThat(result.root()).isEqualTo(f.root.toString());assertThat(result.runId()).isEqualTo(f.dispatch().runId());
        assertThat(result.requestId()).isEqualTo(f.request);assertThat(result.runScopeId()).isEqualTo(f.scope.request().run().runScopeId());
        assertThat(result.scopeId()).isEqualTo(f.scope.request().run().scope().scopeId());assertThat(result.registrySha256()).isEqualTo(f.scope.request().run().scope().registrySha256());
        assertThat(result.frameSha256()).isEqualTo(hash(Files.readAllBytes(f.frameFile)));assertThat(result.nonce()).isEqualTo("a".repeat(32));
        assertThat(result.buildRunId()).isEqualTo(f.build);assertThat(result.receiptSha256()).isEqualTo(f.frame.get("build").get("receiptSha256").textValue());
        assertThat(result.artifactSha256()).isEqualTo(f.frame.get("artifact").get("sha256").textValue());
        assertThat(result.providerIdentity()).isEqualTo("b".repeat(64));assertThat(result.pinsetSha256()).isEqualTo("c".repeat(64));
        assertThat(result.settingsSha256()).isEqualTo(LocalDevSettings.readSnapshot(f.root).sha256());assertThat(result.endpoint()).isEqualTo(f.scope.request().run().database());
        var source=(org.postgresql.ds.PGSimpleDataSource)ReflectionTestUtils.getField(f.peer,"supplied");
        assertThat(source.getUser()).isEqualTo("synthetic-user");assertThat(source.getPassword()).isEqualTo("SYNTHETIC-SECRET-password");
        f.closed(true);verify((Connection)ReflectionTestUtils.getField(f.peer,"connection"),never()).commit();
    }
    @Test void capturedSettingsCannotBeReplacedByAnotherTransportEvenForBlockedConnection()throws Exception {
        var f=new Fixture();positive(f);var input=f.input();var first=LocalDevSettings.readSnapshot(f.root);
        var changed=new LinkedHashMap<>(first.values());changed.put("TYPESER_DATABASE_USER","other-user");changed.put("TYPESER_DATABASE_PASSWORD","other-secret");
        var second=new LocalDevSettings.Snapshot(changed,"f".repeat(64));f.set("throwPhase","connect");f.set("sqlState","28P01");
        // The former outer-A / plain-check-B / completion-A path would connect with B.
        try(var settings=mockStatic(LocalDevSettings.class)) {
            settings.when(()->LocalDevSettings.readSnapshot(f.root)).thenReturn(first,second,second,first);
            blocked(SelectedDatabaseDoctor.inspect(input,f.connector),"settings_changed");assertThat(f.opens()).isZero();
        }
    }
    @Test void wrongExpectedSettingsHashRefusesBeforeTransport()throws Exception {
        var f=new Fixture();positive(f);f.frame.put("settingsSha256","e".repeat(64));f.save();
        blocked(f.inspect(),"settings_changed");assertThat(f.opens()).isZero();
    }
    @ParameterizedTest @ValueSource(strings={"platform","empty_template","demo_typeser","registry","settings","artifact","receipt","frame"})
    void allBuildInputsAndSettingsAreRecheckedAfterJdbcIncludingSelectedRoots(String kind)throws Exception {
        var f=new Fixture(List.of("empty_template","demo_typeser"));positive(f);var input=f.input();
        Path changed=switch(kind){case "platform"->f.root.resolve("src/platform/fixture.ts");case "empty_template","demo_typeser"->f.root.resolve("solutions.demo/"+kind+"/model.ts");
            case "registry"->f.root.resolve("common-resources/typeser-demo-apps.json");case "settings"->f.root.resolve("secrets/dev-secrets.json");
            case "artifact"->f.root.resolve(input.artifact().path());case "receipt"->f.root.resolve(input.build().receiptPath());case "frame"->f.frameFile;default->throw new AssertionError();};
        f.set("closed",(Runnable)()->f.change(changed));
        blocked(SelectedDatabaseDoctor.inspect(input,f.connector),kind.equals("settings")?"settings_changed":"build_inputs_changed");f.closed(true);
    }
    @ParameterizedTest @ValueSource(strings={"platform","configuration","settings","artifact","receipt","frame"})
    void driftBeforeConnectionRefusesWithoutJdbc(String kind)throws Exception {
        var f=new Fixture();positive(f);var input=f.input();
        Path changed=switch(kind){case "platform"->f.root.resolve("src/platform/fixture.ts");case "configuration"->f.root.resolve("solutions.demo/empty_template/model.ts");
            case "settings"->f.root.resolve("secrets/dev-secrets.json");case "artifact"->f.root.resolve(input.artifact().path());
            case "receipt"->f.root.resolve(input.build().receiptPath());case "frame"->f.frameFile;default->throw new AssertionError();};
        f.change(changed);blocked(SelectedDatabaseDoctor.inspect(input,f.connector),kind.equals("settings")?"settings_changed":"build_inputs_changed");assertThat(f.opens()).isZero();
    }
    @ParameterizedTest @ValueSource(strings={"rollback","close"})
    void cleanupFailureOverridesConfigurationAndSettingsDrift(String kind)throws Exception {
        var f=new Fixture();positive(f);f.set(kind+"Failure",true);
        f.set("closed",(Runnable)()->{f.change(f.root.resolve("solutions.demo/empty_template/model.ts"));f.change(f.root.resolve("secrets/dev-secrets.json"));});
        var result=f.inspect();blocked(result,"cleanup_unconfirmed");assertThat(result.cleanup()).isEqualTo("unconfirmed");f.closed(true);
    }
    @Test void blockedObservationStillChecksCompletionInputsAndPreservesCleanupPriority()throws Exception {
        var f=new Fixture();positive(f);f.set("roleMissing",true);f.set("closed",(Runnable)()->f.change(f.root.resolve("solutions.demo/empty_template/model.ts")));
        blocked(f.inspect(),"build_inputs_changed");f.closed(true);
    }
    @ParameterizedTest @ValueSource(strings={"connect","identity"})
    void missingDatabaseSqlStateIsSpecificOnlyAtConnect(String phase)throws Exception {
        var f=new Fixture();positive(f);f.set("throwPhase",phase);f.set("sqlState","3D000");
        var result=f.inspect();blocked(result,phase.equals("connect")?"database_missing":"database_query_failed");
        assertThat(result.sqlState()).isEqualTo("3D000");assertThat(result.phase()).isEqualTo(phase);
        if(phase.equals("connect"))assertThat(result.nextAction()).isNull();else f.closed(true);
    }
    @ParameterizedTest @ValueSource(strings={"role","unsafe","set","auth","permission","connect","settings","infrastructure","namespace"})
    void safeSpecificPrerequisiteOutcomesNeverRepairOrClaimReadiness(String kind)throws Exception {
        var f=new Fixture();positive(f);
        switch(kind){case "role"->f.set("roleMissing",true);case "unsafe"->f.set("unsafeRoleIndex",1);case "set"->f.set("setAllowed",false);
            case "auth","permission","connect"->{f.set("throwPhase","connect");f.set("sqlState",kind.equals("auth")?"28P01":kind.equals("permission")?"42501":"08001");}
            case "settings"->Files.writeString(f.root.resolve("secrets/dev-secrets.json"),"SYNTHETIC-SECRET invalid");
            case "infrastructure"->f.set("appMissing",true);case "namespace"->f.set("selectedNamespaceMissing",true);}
        var result=f.inspect();var code=switch(kind){case "role"->"runtime_role_required";case "unsafe"->"runtime_role_unsafe";case "set"->"runtime_set_permission_required";
            case "auth"->"database_authentication_failed";case "permission"->"database_permission_required";case "connect"->"database_connection_failed";
            case "settings"->"settings_required";case "infrastructure"->"infrastructure_missing";case "namespace"->"selected_bootstrap_required";default->throw new AssertionError();};
        blocked(result,code);assertThat(result.message()).isEqualTo(ExistingDatabasePreflight.status(false,code,result.phase()).message());
        if(List.of("role","unsafe","set").contains(kind))assertThat(result.message()).contains("r1_runtime");
        if(kind.equals("set"))assertThat(result.message()).contains("cannot SET");
        if(kind.equals("settings"))assertThat(f.opens()).isZero();else if(!List.of("auth","permission","connect").contains(kind))f.closed(true);
    }
    @ParameterizedTest @ValueSource(strings={"not-required","context","compatible","ready","ddl"})
    void otherResultVariantsAndAuthorityFlagsAreNeverOrdinaryObserved(String kind)throws Exception {
        var f=new Fixture();positive(f);var input=f.input();var core=(ExistingDatabasePreflight.Observed)ExistingDatabasePreflight.check(input.scope(),f.connector);
        ExistingDatabasePreflight.Result replacement=switch(kind){
            case "not-required"->new ExistingDatabasePreflight.NotRequired(core.status(),core.correlation());
            case "context"->new ExistingDatabasePreflight.ContextObserved(core,mock(SelectedRuntimeContext.Observation.class));
            case "compatible"->new ExistingDatabasePreflight.CompatibleContextObserved(core,mock(SelectedRuntimeContext.Observation.class),mock(RuntimeCompatibility.Report.class));
            case "ready","ddl"->new ExistingDatabasePreflight.Observed(core.status(),core.correlation(),core.settingsSha256(),core.target(),core.originalTargetFacts(),true,core.selectedSchemas(),true,kind.equals("ddl"),kind.equals("ready"));
            default->throw new AssertionError();};
        var calls=new AtomicInteger();
        try(var preflight=mockStatic(ExistingDatabasePreflight.class,invocation->{
            if(invocation.getMethod().getName().equals("check") && invocation.getMethod().getParameterTypes()[1]==ExistingDatabasePreflight.CapturedTransport.class){
                assertThat(invocation.getArgument(0,Object.class)).isSameAs(input.scope());assertThat(invocation.getArgument(2,Object.class)).isSameAs(f.connector);
                calls.incrementAndGet();return replacement;
            }
            return invocation.callRealMethod();
        })){
            blocked(SelectedDatabaseDoctor.inspect(input,f.connector),"doctor_result_refused");
        }
        assertThat(calls).hasValue(1);
    }
    @ParameterizedTest @ValueSource(strings={"build","start","bootstrap","first-publication","mixed"})
    void onlyCheckActionParsesAndRefusesBeforeSettings(String kind)throws Exception {
        var f=new Fixture();positive(f);f.actions(kind.equals("mixed")?List.of("check","build"):List.of(kind));
        refused(f,f.header(Files.readAllBytes(f.frameFile)));
    }
    @ParameterizedTest @ValueSource(strings={"1","1.0","1e0"})
    void formatKeepsTheExistingJsonNumberSemantics(String number)throws Exception {
        var f=new Fixture();positive(f);var json=new ObjectMapper().writeValueAsString(f.frame);
        Files.writeString(f.frameFile,json.replaceFirst("\\\"format\\\":1,","\\\"format\\\":"+number+","));
        positive(f);
    }
    @ParameterizedTest @ValueSource(strings={"unknown","duplicate","trailing","format","fraction-format","nonce","root","run","request","request-scope","path","hash","artifact","receipt","provider","input-private","input-escape","input-local","input-count","input-surrogate","utf8","oversize"})
    void malformedBoundedFrameRefusesBeforeSettingsAndNeverEchoes(String kind)throws Exception {
        var f=new Fixture();positive(f);String original=new ObjectMapper().writeValueAsString(f.frame);
        switch(kind){
            case "unknown"->f.frame.put("SYNTHETIC-SECRET","value");case "format"->f.frame.put("format","1");case "fraction-format"->f.frame.put("format",1.5);
            case "nonce"->f.frame.put("nonce","e".repeat(32));case "root"->f.frame.put("root",temporary.toString());
            case "run"->f.frame.put("runId","55555555-5555-4555-8555-555555555555");case "request"->f.frame.put("requestId","55555555-5555-4555-8555-555555555555");
            case "request-scope"->{((ObjectNode)f.frame.get("checkRequest")).put("requestId","55555555-5555-4555-8555-555555555555");f.actions(List.of("check"));}
            case "artifact"->((ObjectNode)f.frame.get("artifact")).put("path","secrets/dev-secrets.json");
            case "receipt"->((ObjectNode)f.frame.get("build")).put("receiptSha256","e".repeat(64));
            case "provider"->f.frame.put("providerIdentity","SYNTHETIC-SECRET");
            case "input-private"->((ObjectNode)f.frame.get("fullInputs")).put("src/secrets/SYNTHETIC-SECRET.ts","e".repeat(64));
            case "input-escape"->((ObjectNode)f.frame.get("fullInputs")).put("../SYNTHETIC-SECRET","e".repeat(64));
            case "input-local"->((ObjectNode)f.frame.get("fullInputs")).put(".local/fixture.ts","e".repeat(64));
            case "input-count"->{var inputs=(ObjectNode)f.frame.get("fullInputs");for(int i=0;i<4097;i++)inputs.put("src/fixture"+i+".ts","e".repeat(64));}
            case "input-surrogate"->((ObjectNode)f.frame.get("fullInputs")).put("src/"+'\ud800'+"/fixture.ts","e".repeat(64));
        }
        f.save();
        switch(kind){case "duplicate"->Files.writeString(f.frameFile,original.replaceFirst("\\{","{\"kind\":\"SYNTHETIC-SECRET\","));
            case "trailing"->Files.writeString(f.frameFile,original+" {}");case "utf8"->Files.write(f.frameFile,new byte[]{(byte)0xc3});
            case "oversize"->Files.write(f.frameFile,new byte[4194305]);}
        var line=f.header(Files.readAllBytes(f.frameFile));
        if(kind.equals("path"))line=line.replace("selected-doctor-","../.private-SYNTHETIC-SECRET/selected-doctor-");
        if(kind.equals("hash"))line=line.replace(hash(Files.readAllBytes(f.frameFile)),"0".repeat(64));
        refused(f,line);
    }
    @ParameterizedTest @ValueSource(strings={"empty_template","no-newline","long","non-ascii","check2","request","wrong-run","cr","tail","extra-field","control"})
    void finiteStdinRequiresExactHeaderAndEof(String kind)throws Exception {
        var f=new Fixture();positive(f);var line=f.header(Files.readAllBytes(f.frameFile));
        line=switch(kind){case "empty_template"->"";case "no-newline"->line.stripTrailing();case "long"->"X".repeat(513)+"\n";case "non-ascii"->"é\n";
            case "check2"->line.replace("DOCTOR1","CHECK2");case "request"->line.replace(f.request,"SYNTHETIC-SECRET");
            case "wrong-run"->line.replace(f.dispatch().runId(),"55555555-5555-4555-8555-555555555555");
            case "cr"->line.replace("\n","\r\n");case "tail"->line+"SYNTHETIC-SECRET\n";case "extra-field"->line.replace("\n","\textra\n");
            case "control"->line.replace("DOCTOR1","DOCTOR\u00011");default->throw new AssertionError();};
        refused(f,line);
    }
    @Test void linkedFrameIsRejectedBeforeReadingItsBytesOrSettings()throws Exception {
        var f=new Fixture();positive(f);var line=f.header(Files.readAllBytes(f.frameFile));
        try(var files=mockStatic(Files.class,CALLS_REAL_METHODS)){
            files.when(()->Files.isSymbolicLink(f.frameFile)).thenReturn(true);refused(f,line);
        }
    }
    @Test void parserAcceptsTheExactFrameAndInputCountLimitsWithoutReadingSettings()throws Exception {
        var f=new Fixture();positive(f);var inputs=(ObjectNode)f.frame.get("fullInputs");
        for(int i=inputs.size();i<4096;i++)inputs.put("src/synthetic-"+i+".ts","e".repeat(64));f.save();
        var bytes=Files.readAllBytes(f.frameFile);var padded=Arrays.copyOf(bytes,4194304);Arrays.fill(padded,bytes.length,padded.length,(byte)' ');
        Files.write(f.frameFile,padded);
        try(var settings=mockStatic(LocalDevSettings.class,invocation->{throw new AssertionError("Settings must not be read");})){
            assertThat(f.input().fullInputs()).hasSize(4096);settings.verifyNoInteractions();
        }
        assertThat(f.opens()).isZero();
    }
    @Test void finiteEntryParsesAndWritesTheCapturedDoctorResultThroughOneAdapter()throws Exception {
        var f=new Fixture();positive(f);var result=f.inspect();var output=new ByteArrayOutputStream();
        var input=new ByteArrayInputStream(f.header(Files.readAllBytes(f.frameFile)).getBytes(StandardCharsets.UTF_8));var calls=new AtomicInteger();
        try(var doctor=mockStatic(SelectedDatabaseDoctor.class,invocation->{
            if(invocation.getMethod().getName().equals("inspect")){
                var captured=invocation.getArgument(0,SelectedDoctorInput.Input.class);assertThat(captured.requestId()).isEqualTo(f.request);
                assertThat(captured.frameSha256()).isEqualTo(result.frameSha256());calls.incrementAndGet();return result;
            }
            return invocation.callRealMethod();
        })){
            SelectedDatabaseDoctor.run(f.dispatch(),input,output);
        }
        assertThat(calls).hasValue(1);assertThat(input.available()).isZero();
        var tree=new ObjectMapper().readTree(output.toString(StandardCharsets.UTF_8).substring("TYPESER_CONTROL ".length()));
        assertThat(tree.get("event").textValue()).isEqualTo("doctor_result1");assertThat(tree.get("status").textValue()).isEqualTo("observed");
    }
    @Test void strictWireIsBoundedBeforeWritingAndCarriesOneSafeResult()throws Exception {
        var f=new Fixture();positive(f);var result=f.inspect();var output=new ByteArrayOutputStream();
        SelectedDatabaseDoctor.write(result,output);var bytes=output.toByteArray();assertThat(bytes.length).isLessThanOrEqualTo(8192);
        var line=new String(bytes,StandardCharsets.UTF_8);assertThat(line).startsWith("TYPESER_CONTROL ").endsWith("\n");
        assertThat(line.chars().filter(c->c=='\n').count()).isEqualTo(1);
        var tree=new ObjectMapper().readTree(line.substring("TYPESER_CONTROL ".length()));
        assertThat(tree.get("event").textValue()).isEqualTo("doctor_result1");assertThat(tree.get("quickStartReady").booleanValue()).isFalse();
        assertThat(line).doesNotContain("SYNTHETIC-SECRET","password","jdbc:","fullInputs");
        for(var root:List.of("X".repeat(8192),String.valueOf('\ud800'))){
            var invalid=new ObjectMapper().valueToTree(result);((ObjectNode)invalid).put("root",root);
            var bad=new ObjectMapper().treeToValue(invalid,SelectedDatabaseDoctor.Result.class);var empty=new ByteArrayOutputStream();
            assertThatThrownBy(()->SelectedDatabaseDoctor.write(bad,empty)).hasMessage("database_doctor_failed").hasNoCause();assertThat(empty.size()).isZero();
        }
        assertThatThrownBy(()->SelectedDatabaseDoctor.write(result,new OutputStream(){public void write(int b)throws IOException{throw new IOException("SYNTHETIC-SECRET");}}))
                .hasMessage("database_doctor_failed").hasNoCause();
    }
}

