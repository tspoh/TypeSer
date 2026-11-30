package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;
import p.App;
import p.dev.LauncherLifecycle;

import java.io.*;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.Connection;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Reuses the unchanged independent C3 JDBC fixture; no source runner, host, pool or real connection. */
class SelectedTargetProbeTests {
    @TempDir Path temporary;

    Object call(Object value,String name,Class<?>[] types,Object...args)throws Exception {
        Method method=value.getClass().getDeclaredMethod(name,types);method.setAccessible(true);return method.invoke(value,args);
    }
    final class Fixture {
        final Object scenario,peer;
        final Path root,frameFile;
        final SelectedRuntimeScope scope;
        final ExistingDatabasePreflight.Connector connector;
        final String probe="44444444-4444-4444-8444-444444444444",build="33333333-3333-4333-8333-333333333333";
        final ObjectNode frame;
        Fixture()throws Exception {
            var owner=new ExistingDatabasePreflightTests();owner.temporary=temporary;
            var type=Class.forName("p.root.ExistingDatabasePreflightTests$Scenario");
            var ctor=type.getDeclaredConstructor();ctor.setAccessible(true);scenario=ctor.newInstance();
            ReflectionTestUtils.setField(scenario,"compatibility",new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template")));
            peer=call(owner,"contextFixture",new Class<?>[]{type},scenario);
            root=(Path)ReflectionTestUtils.getField(peer,"root");
            scope=(SelectedRuntimeScope)ReflectionTestUtils.getField(peer,"scope");
            connector=(ExistingDatabasePreflight.Connector)call(peer,"connector",new Class<?>[]{});
            var artifact=".local/launcher/runs/"+build+"/java-output/typeser-host.jar";
            var receipt=".local/launcher/runs/"+build+"/selected-build-receipt.json";
            Files.createDirectories(root.resolve(artifact).getParent());
            Files.writeString(root.resolve(artifact),"synthetic artifact, never executable\r\n");
            Files.writeString(root.resolve(receipt),"{\"format\":3,\"synthetic\":true}\n");
            Files.createDirectories(root.resolve("src/platform"));
            Files.createDirectories(root.resolve("solutions.demo/empty_template"));
            Files.writeString(root.resolve("src/platform/fixture.ts"),"export const synthetic = 1;\r\n");
            Files.writeString(root.resolve("solutions.demo/empty_template/model.ts"),"synthetic mutable");
            var mapper=new ObjectMapper();frame=mapper.createObjectNode();
            frame.put("format",1).put("kind","selected-target-probe").put("root",root.toString())
                .put("runtimeRunId",scope.request().run().runId()).put("probeRequestId",probe).put("nonce","a".repeat(32));
            frame.set("startRequest",mapper.valueToTree(scope.request()));
            frame.putObject("build").put("receiptPath",receipt).put("receiptSha256",hash(Files.readAllBytes(root.resolve(receipt)))).put("buildRunId",build);
            frame.put("providerIdentity","b".repeat(64)).put("pinsetSha256","c".repeat(64));
            frame.putObject("artifact").put("path",artifact).put("sha256",hash(Files.readAllBytes(root.resolve(artifact))));
            var inputs=frame.putObject("fullInputs");
            for(var p:List.of("pom.xml","common-resources/typeser-demo-apps.json","src/platform/fixture.ts","solutions.demo/empty_template/model.ts"))
                inputs.put(p,hash(Files.readAllBytes(root.resolve(p))));
            frame.put("settingsSha256",LocalDevSettings.readSnapshot(root).sha256());
            frameFile=root.resolve(".local/launcher/runs/"+scope.request().run().runId()+"/selected-probe-"+probe+".json");
            Files.createDirectories(frameFile.getParent());save();
        }
        void save()throws Exception{Files.write(frameFile,new ObjectMapper().writeValueAsBytes(frame));}
        String header(byte[] raw)throws Exception {
            return "CHECK2\t"+scope.request().run().runId()+"\t"+"d".repeat(64)+"\t"+root.relativize(frameFile).toString().replace('\\','/')
                    +"\t"+hash(raw)+"\t"+"a".repeat(32)+"\n";
        }
        SelectedProcessInput.Dispatch dispatch(){return new SelectedProcessInput.Dispatch(root,scope.request().run().runId());}
        SelectedProcessInput.Input input()throws Exception{return read(header(Files.readAllBytes(frameFile)));}
        SelectedProcessInput.Input read(String line){return SelectedProcessInput.read(dispatch(),new ByteArrayInputStream(line.getBytes(StandardCharsets.UTF_8)));}
        SelectedTargetProbe.Result inspect()throws Exception{return SelectedTargetProbe.inspect(input(),connector);}
        int opens(){return (int)ReflectionTestUtils.getField(peer,"opens");}
        Properties properties(){
            var p=new Properties();p.setProperty("typeser.launcher.entry","target-check2");p.setProperty("typeser.launcher.managed","true");
            p.setProperty("typeser.launcher.run-id",scope.request().run().runId());p.setProperty("typeser.project-root",root.toString());
            p.setProperty("user.dir",root.toString());p.setProperty("spring.devtools.restart.enabled","false");return p;
        }
    }
    String hash(byte[] b)throws Exception{return SelectedProcessInput.digest(b);}
    void blocked(SelectedTargetProbe.Result r,String code)throws Exception {
        assertThat(r.status()).isEqualTo("blocked");assertThat(r.code()).isEqualTo(code);assertThat(r.target()).isNull();
        assertThat(r.quickStartReady()).isFalse();
        assertThat(new ObjectMapper().writeValueAsString(r)).doesNotContain("SYNTHETIC-SECRET","password","jdbc:","d".repeat(64));
    }

    @Test void realDispatchSelectsOnlyExactDiagnosticBeforeSpringAndPreservesAbsentSelector()throws Exception {
        var f=new Fixture();var calls=new AtomicInteger();
        assertThat(App.targetCheckEntry(new String[]{"--spring.profiles.active=dev"},f.properties(),f.root,System.in,System.out,
                (dispatch,input,output)->{assertThat(dispatch).isEqualTo(f.dispatch());calls.incrementAndGet();})).isTrue();
        assertThat(calls).hasValue(1);
        assertThat(App.targetCheckEntry(new String[]{},new Properties(),f.root,System.in,System.out,(a,b,c)->{throw new AssertionError();})).isFalse();
        var original=System.getProperties();var props=new Properties();props.putAll(original);props.putAll(f.properties());
        try(var spring=mockConstruction(SpringApplication.class);var probe=mockStatic(SelectedTargetProbe.class)) {
            System.setProperties(props);App.main(new String[]{"--spring.profiles.active=dev"});
            assertThat(spring.constructed()).isEmpty();probe.verify(()->SelectedTargetProbe.run(any(),same(System.in),same(System.out)));
        }finally{System.setProperties(original);}
    }
    @ParameterizedTest @ValueSource(strings={"mode","blank","managed","run","root","cwd","profile","config","override","args","hikari","server","auth"})
    void dispatchRefusesAllInternalOverridesBeforeRunner(String kind)throws Exception {
        var f=new Fixture();var props=f.properties();var args=new String[]{"--spring.profiles.active=dev"};var cwd=f.root;
        switch(kind){
            case "mode"->props.setProperty("typeser.launcher.entry","START2");
            case "blank"->props.setProperty("typeser.launcher.entry","");
            case "managed"->props.setProperty("typeser.launcher.managed","false");
            case "run"->props.setProperty("typeser.launcher.run-id","SYNTHETIC-SECRET");
            case "root"->props.setProperty("typeser.project-root",temporary.toString());
            case "cwd"->cwd=temporary;
            case "profile"->props.setProperty("spring.profiles.active","qa");
            case "config"->props.setProperty("spring.config.location","SYNTHETIC-SECRET");
            case "override"->props.setProperty("typeser.launcher.other","SYNTHETIC-SECRET");
            case "args"->args=new String[]{"--spring.profiles.active=dev","--spring.datasource.password=SYNTHETIC-SECRET"};
            case "hikari"->props.setProperty("com.zaxxer.hikari.configurationFile","SYNTHETIC-SECRET");
            case "server"->props.setProperty("server.port","9999");
            case "auth"->props.setProperty("auth.deploy-secret","SYNTHETIC-SECRET");
        }
        var selectedArgs=args;var selectedCwd=cwd;
        assertThatThrownBy(()->App.targetCheckEntry(selectedArgs,props,selectedCwd,System.in,System.out,(a,b,c)->{throw new AssertionError("Runner forbidden");}))
                .hasMessage("target_probe_input_refused").hasNoCause();
        assertThat(f.opens()).isZero();
    }
    @Test void directMainStillUsesOriginalSpringAndManagedInputRefusalRemains() {
        var original=System.getProperties();var props=new Properties();props.putAll(original);props.remove("typeser.launcher.entry");
        var context=mock(ConfigurableApplicationContext.class);
        try(var spring=mockConstruction(SpringApplication.class,(value,ctx)->when(value.run(any(String[].class))).thenReturn(context));
            var lifecycle=mockStatic(LauncherLifecycle.class)) {
            System.setProperties(props);App.main(new String[]{});
            assertThat(spring.constructed()).hasSize(1);lifecycle.verify(()->LauncherLifecycle.startIfManaged(context));
            var env=new org.springframework.mock.env.MockEnvironment().withProperty("typeser.launcher.managed","true");
            assertThatThrownBy(()->App.requireDirectEntry(env)).hasMessage("selected_startup_input_required");
        }finally{System.setProperties(original);}
    }
    @Test void parserAndActualCapturedC3ProduceOnlyIdentityAfterAllCleanup()throws Exception {
        var f=new Fixture();var input=f.input();var r=SelectedTargetProbe.inspect(input,f.connector);
        assertThat(r.status()).isEqualTo("observed");assertThat(r.target()).isEqualTo(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"));
        assertThat(r.settingsSha256()).isEqualTo(LocalDevSettings.readSnapshot(f.root).sha256());
        assertThat(r.frameSha256()).isEqualTo(hash(Files.readAllBytes(f.frameFile)));
        assertThat(r.diagnosticReadOnly()).isTrue();assertThat(r.compatibilityObserved()).isTrue();assertThat(r.cleanup()).isEqualTo("confirmed");
        assertThat(r.quickStartReady()).isFalse();assertThat(f.opens()).isEqualTo(1);
        call(f.peer,"closed",new Class<?>[]{boolean.class},true);call(f.peer,"resourcesClosed",new Class<?>[]{});
        verify((Connection)ReflectionTestUtils.getField(f.peer,"connection"),never()).commit();
        var wire=new ObjectMapper().writeValueAsString(r);
        assertThat(wire).doesNotContain("SYNTHETIC-SECRET","password","jdbc:","fullInputs","schemas","entries");
        assertThat(input.toString()).isEqualTo("SelectedProcessInput.Input[redacted]");
    }
    @ParameterizedTest @ValueSource(strings={"role","infrastructure","registration","namespace","compatibility","database"})
    void existingC3RefusalsCannotYieldTarget(String kind)throws Exception {
        var f=new Fixture();
        switch(kind) {
            case "role"->ReflectionTestUtils.setField(f.scenario,"roleMissing",true);
            case "infrastructure"->ReflectionTestUtils.setField(f.scenario,"appMissing",true);
            case "registration"->ReflectionTestUtils.setField(f.scenario,"unselectedMismatch",true);
            case "namespace"->ReflectionTestUtils.setField(f.scenario,"selectedNamespaceMissing",true);
            case "compatibility"->((RuntimeCompatibilityTests.CatalogFixture)ReflectionTestUtils.getField(f.scenario,"compatibility")).administrator=new UUID(0,0);
            case "database"->ReflectionTestUtils.setField(f.scenario,"actualDatabase","foreign");
        }
        blocked(f.inspect(),"target_observation_refused");assertThat(f.opens()).isEqualTo(1);
        call(f.peer,"closed",new Class<?>[]{boolean.class},true);
    }
    @ParameterizedTest @ValueSource(strings={"rollback","close"})
    void cleanupFailureHasPriorityEvenWhenSourceChanges(String kind)throws Exception {
        var f=new Fixture();ReflectionTestUtils.setField(f.scenario,kind+"Failure",true);
        ReflectionTestUtils.setField(f.scenario,"closed",(Runnable)()->{try{Files.writeString(f.root.resolve("src/platform/fixture.ts"),"changed");}catch(Exception e){throw new AssertionError(e);}});
        var r=f.inspect();blocked(r,"cleanup_unconfirmed");assertThat(r.cleanup()).isEqualTo("unconfirmed");
    }
    @ParameterizedTest @ValueSource(strings={"settings-before","source-before","settings-after","source-after","registry-after"})
    void inputDriftBeforeAndAfterRealObservationRefusesIdentity(String kind)throws Exception {
        var f=new Fixture();var input=f.input();
        var target=kind.startsWith("settings")?f.root.resolve("secrets/dev-secrets.json"):
                kind.startsWith("registry")?f.root.resolve("common-resources/typeser-demo-apps.json"):f.root.resolve("src/platform/fixture.ts");
        Runnable change=()->{try{Files.writeString(target," ",StandardOpenOption.APPEND);}catch(Exception e){throw new AssertionError(e);}};
        if(kind.endsWith("before"))change.run();else ReflectionTestUtils.setField(f.scenario,"closed",change);
        var r=SelectedTargetProbe.inspect(input,f.connector);
        assertThat(r.status()).isEqualTo("blocked");assertThat(r.target()).isNull();
        assertThat(f.opens()).isEqualTo(kind.endsWith("before")?0:1);
    }
    @Test void selectedConfigurationEditsAfterCaptureRemainMutableWithoutChangingExpectedIdentity()throws Exception {
        var f=new Fixture();var input=f.input();
        ReflectionTestUtils.setField(f.scenario,"closed",(Runnable)()->{try {
            Files.writeString(f.root.resolve("solutions.demo/empty_template/model.ts"),"new materialized fixture");
        }catch(Exception error){throw new AssertionError(error);}});
        assertThat(SelectedTargetProbe.inspect(input,f.connector).status()).isEqualTo("observed");
    }
    @Test void selectedConfigurationDriftBeforeInitialReceiptCaptureRefusesBeforeConnection()throws Exception {
        var f=new Fixture();var input=f.input();Files.writeString(f.root.resolve("solutions.demo/empty_template/model.ts"),"before capture");
        blocked(SelectedTargetProbe.inspect(input,f.connector),"target_observation_refused");assertThat(f.opens()).isZero();
    }
    @ParameterizedTest @ValueSource(strings={"unknown","duplicate","trailing","format","nonce","path","hash","artifact","receipt","input-private","input-escape","input-count","utf8","oversize"})
    void malformedFrameIsRefusedBeforeSettingsOrJdbcAndNeverEchoed(String kind)throws Exception {
        var f=new Fixture();String text=new ObjectMapper().writeValueAsString(f.frame);
        switch(kind) {
            case "unknown"->f.frame.put("SYNTHETIC-SECRET","value");
            case "format"->f.frame.put("format","1");
            case "nonce"->f.frame.put("nonce","e".repeat(32));
            case "artifact"->((ObjectNode)f.frame.get("artifact")).put("path","secrets/dev-secrets.json");
            case "receipt"->((ObjectNode)f.frame.get("build")).put("receiptSha256","e".repeat(64));
            case "input-private"->((ObjectNode)f.frame.get("fullInputs")).put("src/secrets/SYNTHETIC-SECRET.ts","e".repeat(64));
            case "input-escape"->((ObjectNode)f.frame.get("fullInputs")).put("../SYNTHETIC-SECRET","e".repeat(64));
            case "input-count"->{var m=(ObjectNode)f.frame.get("fullInputs");for(int i=0;i<4097;i++)m.put("src/fixture"+i+".ts","e".repeat(64));}
        }
        f.save();
        switch(kind) {
            case "duplicate"->Files.writeString(f.frameFile,text.replaceFirst("\\{","{\"kind\":\"SYNTHETIC-SECRET\","));
            case "trailing"->Files.writeString(f.frameFile,text+" {}");
            case "utf8"->Files.write(f.frameFile,new byte[]{(byte)0xc3});
            case "oversize"->Files.write(f.frameFile,new byte[4194305]);
        }
        var line=f.header(Files.readAllBytes(f.frameFile));
        if(kind.equals("path"))line=line.replace("selected-probe-","../.private-SYNTHETIC-SECRET/selected-probe-");
        if(kind.equals("hash"))line=line.replace(hash(Files.readAllBytes(f.frameFile)),"0".repeat(64));
        var actual=line;
        assertThatThrownBy(()->f.read(actual)).hasMessage("target_probe_input_refused").hasNoCause();
        var output=new ByteArrayOutputStream();
        assertThatThrownBy(()->SelectedTargetProbe.run(f.dispatch(),new ByteArrayInputStream(actual.getBytes(StandardCharsets.UTF_8)),output))
                .hasMessage("target_probe_failed").hasNoCause();
        assertThat(output.toString(StandardCharsets.UTF_8)).isEmpty();assertThat(f.opens()).isZero();
    }
    @ParameterizedTest @ValueSource(strings={"empty_template","no-newline","long","non-ascii","start2","capability","wrong-run","cr","tail"})
    void finiteStdinRefusesMalformedPreamble(String kind)throws Exception {
        var f=new Fixture();String line=f.header(Files.readAllBytes(f.frameFile));
        line=switch(kind) {
            case "empty_template"->"";case "no-newline"->line.stripTrailing();case "long"->"X".repeat(513)+"\n";
            case "non-ascii"->"é\n";case "start2"->line.replace("CHECK2","START2");
            case "capability"->line.replace("d".repeat(64),"SYNTHETIC-SECRET");
            case "wrong-run"->line.replace(f.scope.request().run().runId(),"55555555-5555-4555-8555-555555555555");
            case "cr"->line.replace("\n","\r\n");case "tail"->line+"SYNTHETIC-SECRET\n";default->throw new AssertionError();
        };
        var actual=line;assertThatThrownBy(()->f.read(actual)).hasMessage("target_probe_input_refused").hasNoCause();
        assertThat(f.opens()).isZero();
    }
}
