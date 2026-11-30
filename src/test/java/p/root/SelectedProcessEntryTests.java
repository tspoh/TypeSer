package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.web.server.WebServer;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.context.support.GenericApplicationContext;
import p.App;
import p.dev.LauncherLifecycle;

import java.io.*;
import java.nio.charset.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Independent physical sources + real S1/AppCtx/admission owners; no service, SQL execution or runtime host. */
class SelectedProcessEntryTests {
    @TempDir Path temporary;
    private Properties original;
    @BeforeEach void remember(){original=(Properties)System.getProperties().clone();}
    @AfterEach void restore(){System.setProperties(original);}

    static final class HostContext extends GenericApplicationContext implements WebServerApplicationContext {
        final WebServer server=mock(WebServer.class);
        @Override public WebServer getWebServer(){return server;}
        @Override public String getServerNamespace(){return null;}
    }
    final class Fixture {
        final SelectedStartupTests.Fixture base;
        final Path root,frameFile,evidenceFile,receiptFile;
        final String build="33333333-3333-4333-8333-333333333333",probe="44444444-4444-4444-8444-444444444444";
        final ObjectMapper mapper=new ObjectMapper();
        final ObjectNode frame,receipt,observed;
        final String artifact,receiptPath,evidencePath;
        final EventJournal journal=mock(EventJournal.class);
        Fixture()throws Exception {
            base=new SelectedStartupTests.Fixture(temporary,"empty_template");root=base.root;
            var scope=base.base.scope;var run=scope.request().run();var request=scope.request().requestId();
            artifact=".local/launcher/runs/"+build+"/java-output/typeser-host.jar";
            receiptPath=".local/launcher/runs/"+build+"/selected-build-receipt.json";
            evidencePath=".local/launcher/runs/"+run.runId()+"/target-observation-"+probe+".json";
            receiptFile=root.resolve(receiptPath);evidenceFile=root.resolve(evidencePath);
            frameFile=root.resolve(".local/launcher/runs/"+run.runId()+"/selected-start-"+request+".json");
            Files.createDirectories(root.resolve(artifact).getParent());Files.createDirectories(frameFile.getParent());
            Files.writeString(root.resolve(artifact),"synthetic never-executed artifact");
            Files.createDirectories(root.resolve("src/sql/runtime"));Files.writeString(root.resolve("src/sql/runtime/0200-fixture.sql"),"SELECT 1;");
            base.inputs.put("src/sql/runtime/0200-fixture.sql",hash(Files.readAllBytes(root.resolve("src/sql/runtime/0200-fixture.sql"))));
            frame=mapper.createObjectNode().put("format",1).put("kind","selected-start-input").put("root",root.toString())
                    .put("runtimeRunId",run.runId()).put("startRequestId",request).put("nonce","a".repeat(32));
            frame.set("startRequest",mapper.valueToTree(scope.request()));
            frame.putObject("build").put("receiptPath",receiptPath).put("receiptSha256","0".repeat(64)).put("buildRunId",build);
            frame.put("providerIdentity","b".repeat(64)).put("pinsetSha256","c".repeat(64));
            frame.putObject("artifact").put("path",artifact).put("sha256",hash(Files.readAllBytes(root.resolve(artifact))));
            frame.set("fullInputs",mapper.valueToTree(base.inputs));
            frame.set("expectedData",mapper.valueToTree(base.identity));
            var reference=frame.putObject("targetObservation");
            reference.putObject("correlation").put("root",root.toString()).put("runId",run.runId()).put("startRequestId",request)
                    .put("probeRequestId",probe).put("frameSha256","e".repeat(64)).put("nonce","f".repeat(32));
            reference.putObject("evidence").put("path",evidencePath).put("sha256","0".repeat(64));
            receipt=mapper.createObjectNode().put("format",3).put("root",root.toString()).put("runId",build);
            receipt.set("inputs",frame.get("fullInputs").deepCopy());receipt.putObject("tools");receipt.putObject("dependencyPaths");
            for(var key:List.of("npmUserConfig","npmGlobalConfig","mavenSettings","mavenRepository"))receipt.put(key,root.resolve(".local/synthetic-"+key).toString());
            receipt.putArray("javascriptBuilds").add("empty_template.dba");
            receipt.put("outputDirectory",root.resolve(artifact).getParent().toString()).put("testClasses",root.resolve(artifact).getParent().resolve("test-classes").toString())
                    .put("artifact",root.resolve(artifact).toString()).put("artifactSha256",frame.get("artifact").get("sha256").textValue())
                    .put("publication","not_performed").put("database","not_connected").put("kind","selected-build")
                    .put("providerIdentity","b".repeat(64)).put("pinsetSha256","c".repeat(64)).put("quickStartReady",false);
            receipt.set("scope",mapper.valueToTree(run.scope()));receipt.putObject("buildSettings");
            observed=mapper.valueToTree(new SelectedTargetProbe.Result("target_result2",2,root.toString(),run.runId(),request,probe,
                    run.runScopeId(),run.scope().scopeId(),run.scope().registrySha256(),"e".repeat(64),"f".repeat(32),build,"0".repeat(64),
                    frame.get("artifact").get("sha256").textValue(),"b".repeat(64),"c".repeat(64),"observed","target_identity_observed",
                    base.identity.settingsSha256(),run.database(),base.identity.target(),true,true,"confirmed",false));
            saveReceipt();saveEvidence();save();
        }
        void saveReceipt()throws Exception {
            Files.write(receiptFile,mapper.writeValueAsBytes(receipt));var sha=hash(Files.readAllBytes(receiptFile));
            ((ObjectNode)frame.get("build")).put("receiptSha256",sha);observed.put("receiptSha256",sha);
        }
        void saveEvidence()throws Exception {
            Files.write(evidenceFile,mapper.writeValueAsBytes(observed));
            ((ObjectNode)frame.get("targetObservation").get("evidence")).put("sha256",hash(Files.readAllBytes(evidenceFile)));
        }
        void save()throws Exception {Files.write(frameFile,mapper.writeValueAsBytes(frame));}
        SelectedProcessInput.StartDispatch dispatch(){return new SelectedProcessInput.StartDispatch(root,base.base.scope.request().run().runId());}
        String header()throws Exception {
            return "START2\t"+dispatch().runId()+"\t"+"d".repeat(64)+"\t"+root.relativize(frameFile).toString().replace('\\','/')
                    +"\t"+hash(Files.readAllBytes(frameFile))+"\t"+"a".repeat(32)+"\n";
        }
        SelectedProcessInput.StartInput input()throws Exception {return SelectedProcessInput.readStart(dispatch(),new StringReader(header()));}
        SelectedStartup owner(SelectedProcessInput.StartInput input){
            return new SelectedStartup(input.startup(),(scope,transport,connector)->{base.probes.incrementAndGet();return base.probe.observe(scope,transport,connector);},
                    ()->{base.factories.incrementAndGet();return base.pool;},source->{throw new AssertionError("No JDBC");});
        }
        HostContext host(SelectedStartup owner) {
            var context=new HostContext();context.setEnvironment(base.base.environment);
            owner.initialize(context);
            when(context.server.getPort()).thenReturn(context.getEnvironment().getRequiredProperty("server.port",Integer.class));
            new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);
            context.registerBean(EventJournal.class,()->journal);
            context.registerBean(LauncherLifecycle.class,()->new LauncherLifecycle(context.getEnvironment(),journal,context));
            context.refresh();return context;
        }
        Properties properties(){
            var p=new Properties();p.setProperty("typeser.launcher.entry","selected2");p.setProperty("typeser.launcher.managed","true");
            p.setProperty("typeser.launcher.run-id",dispatch().runId());p.setProperty("typeser.project-root",root.toString());
            p.setProperty("user.dir",root.toString());p.setProperty("spring.devtools.restart.enabled","false");return p;
        }
    }
    String hash(byte[] bytes)throws Exception{return SelectedProcessInput.digest(bytes);}
    List<com.fasterxml.jackson.databind.JsonNode> events(String text)throws Exception {
        var values=new ArrayList<com.fasterxml.jackson.databind.JsonNode>();
        for(var line:text.lines().toList())if(line.startsWith("TYPESER_CONTROL "))values.add(new ObjectMapper().readTree(line.substring(16)));
        return values;
    }

    @Test void actualMainDispatchesSelectedBeforeTheExistingCheckCatchAllWithoutConstructingSpring()throws Exception {
        var f=new Fixture();var properties=new Properties();properties.putAll(original);properties.putAll(f.properties());System.setProperties(properties);
        try(var spring=mockConstruction(SpringApplication.class);var entry=mockStatic(SelectedProcessEntry.class)){
            App.main(new String[]{"--spring.profiles.active=dev"});
            assertThat(spring.constructed()).isEmpty();
            entry.verify(()->SelectedProcessEntry.run(eq(f.dispatch()),any(InputStreamReader.class),any(PrintWriter.class)));
        }
        assertThat(App.selectedEntry(new String[]{},new Properties(),f.root,System.in,System.out,(a,b,c)->{throw new AssertionError();})).isFalse();
        for(var selector:List.of("target-check2","database-doctor1","database-bootstrap1","unknown")){
            var props=f.properties();props.setProperty("typeser.launcher.entry",selector);
            assertThat(App.selectedEntry(new String[]{},props,f.root,System.in,System.out,(a,b,c)->{throw new AssertionError();})).isFalse();
        }
    }

    @ParameterizedTest @ValueSource(strings={"managed","run","root","cwd","profile","config","hikari","server","auth","args"})
    void dispatchRefusesBeforeReaderRunnerSpringOrSettings(String kind)throws Exception {
        var f=new Fixture();var props=f.properties();var args=new String[]{"--spring.profiles.active=dev"};var cwd=f.root;
        switch(kind){
            case "managed"->props.setProperty("typeser.launcher.managed","false");
            case "run"->props.setProperty("typeser.launcher.run-id","PRIVATE-SENTINEL");
            case "root"->props.setProperty("typeser.project-root",temporary.toString());
            case "cwd"->cwd=temporary;
            case "profile"->props.setProperty("spring.profiles.active","prod");
            case "config"->props.setProperty("spring.config.additional-location","PRIVATE-SENTINEL");
            case "hikari"->props.setProperty("com.zaxxer.hikari.configurationFile","PRIVATE-SENTINEL");
            case "server"->props.setProperty("server.port","1");
            case "auth"->props.setProperty("auth.aws-secret","PRIVATE-SENTINEL");
            case "args"->args=new String[]{"--spring.profiles.active=dev","--password=PRIVATE-SENTINEL"};
        }
        var selectedArgs=args;var directory=cwd;
        assertThatThrownBy(()->App.selectedEntry(selectedArgs,props,directory,System.in,System.out,(a,b,c)->{throw new AssertionError();}))
                .hasMessage("selected_start_input_refused").hasNoCause();
        assertThat(baseCalls(f)).isZero();
    }
    int baseCalls(Fixture f){return f.base.probes.get()+f.base.factories.get()+f.base.opens.get();}

    @Test void retainedObservationWithConsumedProbeDeletedAndIndependentNoncesBindsTypedStartupWithoutConnection()throws Exception {
        var f=new Fixture();
        // The actual parent removes the consumed probe frame, retaining the observation receipt.
        var consumed=f.root.resolve(".local/launcher/runs/"+f.dispatch().runId()+"/selected-probe-"+f.probe+".json");
        Files.writeString(consumed,"synthetic consumed frame");Files.delete(consumed);
        var input=f.input();
        assertThat(input.expectedData()).isEqualTo(f.base.identity);
        assertThat(input.observation().nonce()).isEqualTo("f".repeat(32)).isNotEqualTo(input.nonce());
        assertThat(input.control().nonce()).isEqualTo(input.nonce());
        assertThat(input.startup().fullReceiptInputs()).isEqualTo(f.base.inputs);
        assertThat(input.toString()+input.control()).doesNotContain("d".repeat(64),"PRIVATE","password");
        assertThat(baseCalls(f)).isZero();
    }

    @Test void oneStrictDecoderKeepsPrefetchedStopFromCoalescedInputAndRealSelectedOwnersCloseInOrder()throws Exception {
        var f=new Fixture();var stop=UUID.randomUUID().toString();
        var bytes=(f.header()+"STOP2\t"+"d".repeat(64)+"\t"+stop+"\t"+"a".repeat(32)+"\n").getBytes(StandardCharsets.UTF_8);
        var raw=new ByteArrayInputStream(bytes);
        var reader=new InputStreamReader(raw,StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT));
        var input=SelectedProcessInput.readStart(f.dispatch(),reader);
        assertThat(raw.available()).isZero(); // STOP2 is already in this exact decoder, not the underlying stream.
        var startup=f.owner(input);var output=new StringWriter();var drains=new AtomicInteger();
        doAnswer(call->{
            if(drains.incrementAndGet()==1)assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.OPEN);
            else assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
            return null;
        }).when(f.journal).close();
        new SelectedProcessEntry(input,reader,new PrintWriter(output),startup).execute(f::host);
        var values=events(output.toString());
        assertThat(values.stream().map(n->n.get("event").textValue())).containsExactly("inputs_consumed2","ready2","admission_closed2","admission_drained2","stop_result2");
        var consumed=values.getFirst();assertThat(consumed.get("frameSha256").textValue()).isEqualTo(input.frameSha256());
        var ready=values.get(1);assertThat(ready.get("quickStartReady").booleanValue()).isFalse();
        var result=values.getLast();
        assertThat(result.get("requestId").textValue()).isEqualTo(stop);assertThat(result.get("nonce").textValue()).isEqualTo("a".repeat(32));
        assertThat(result.get("phase").textValue()).isEqualTo("awaiting_process_exit");assertThat(result.get("complete").booleanValue()).isFalse();
        assertThat(result.get("journalComplete").booleanValue()).isTrue();assertThat(result.get("contextCloseReturned").booleanValue()).isTrue();
        assertThat(result.get("poolComponent").textValue()).isEqualTo("closed");
        assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);assertThat(f.base.factories).hasValue(0);
        // The explicit drain precedes source close; Spring destroy calls the same idempotent journal again.
        verify(f.journal,times(2)).close();
        assertThat(output.toString()).doesNotContain("d".repeat(64),"password","SYNTHETIC-PRIVATE");
    }

    @ParameterizedTest @ValueSource(strings={"duplicate","trailing","unknown","fraction","malformedUtf8","oversized","capability","run","nonce","cr","partial","nonascii"})
    void strictFrameAndChannelFailuresAreFixedAndDoNotEcho(String kind)throws Exception {
        var f=new Fixture();var raw=Files.readAllBytes(f.frameFile);var header=f.header();
        switch(kind){
            case "duplicate"->{var text=new String(raw,StandardCharsets.UTF_8).replaceFirst("\\{","{\"format\":1,");raw=text.getBytes(StandardCharsets.UTF_8);}
            case "trailing"->raw=(new String(raw,StandardCharsets.UTF_8)+" {}").getBytes(StandardCharsets.UTF_8);
            case "unknown"->{f.frame.put("PRIVATE-SENTINEL","password");raw=f.mapper.writeValueAsBytes(f.frame);}
            case "fraction"->{f.frame.put("format",1.0);raw=f.mapper.writeValueAsBytes(f.frame);}
            case "malformedUtf8"->raw=new byte[]{(byte)0xc3,0x28};
            case "oversized"->raw=new byte[4194305];
            case "capability"->header=header.replace("d".repeat(64),"PRIVATE-SENTINEL");
            case "run"->header=header.replace(f.dispatch().runId(),UUID.randomUUID().toString());
            case "nonce"->header=header.replace("a".repeat(32),"b".repeat(32));
            case "cr"->header=header.replace("\n","\r\n");
            case "partial"->header=header.stripTrailing();
            case "nonascii"->header=header.replace("START2","STARTé");
        }
        if(!Arrays.equals(raw,Files.readAllBytes(f.frameFile))){Files.write(f.frameFile,raw);header=f.header();}
        var line=header;
        assertThatThrownBy(()->SelectedProcessInput.readStart(f.dispatch(),new StringReader(line)))
                .hasMessage("selected_start_input_refused").hasNoCause();
        assertThat(baseCalls(f)).isZero();
    }

    @ParameterizedTest @ValueSource(strings={"settings","source","mutable","artifact","receipt","receipt-provider","receipt-inputs","receipt-scope",
            "evidence-bytes","evidence-target","evidence-nonce","evidence-frame","evidence-endpoint","evidence-cleanup","evidence-status",
            "evidence-readonly","evidence-compatibility","evidence-build","evidence-provider","evidence-pinset","evidence-settings",
            "evidence-root","evidence-run","evidence-start","evidence-probe","evidence-scope","evidence-registry","evidence-unknown",
            "oid","system","missingExpected","extraExpected","path","escape","privatePath"})
    void startRequiresEveryOriginalBindingBeforeAnyContextOrConnection(String kind)throws Exception {
        var f=new Fixture();
        switch(kind){
            case "settings"->Files.writeString(f.root.resolve("secrets/dev-secrets.json")," ",StandardOpenOption.APPEND);
            case "source"->Files.writeString(f.root.resolve("src/platform/fixture.ts"),"changed");
            case "mutable"->Files.writeString(f.root.resolve("solutions.demo/empty_template/dba/form.ts"),"changed before admission");
            case "artifact"->Files.writeString(f.root.resolve(f.artifact),"changed");
            case "receipt"->Files.writeString(f.receiptFile," ",StandardOpenOption.APPEND);
            case "receipt-provider"->{f.receipt.put("providerIdentity","9".repeat(64));f.saveReceipt();f.saveEvidence();}
            case "receipt-inputs"->{((ObjectNode)f.receipt.get("inputs")).remove("pom.xml");f.saveReceipt();f.saveEvidence();}
            case "receipt-scope"->{((ObjectNode)f.receipt.get("scope")).put("scopeId","9".repeat(64));f.saveReceipt();f.saveEvidence();}
            case "evidence-bytes"->Files.writeString(f.evidenceFile," ",StandardOpenOption.APPEND);
            case "evidence-target"->((ObjectNode)f.observed.get("target")).put("databaseOid","43");
            case "evidence-nonce"->f.observed.put("nonce","9".repeat(32));
            case "evidence-frame"->f.observed.put("frameSha256","9".repeat(64));
            case "evidence-endpoint"->((ObjectNode)f.observed.get("endpoint")).put("port",6543);
            case "evidence-cleanup"->f.observed.put("cleanup","unconfirmed");
            case "evidence-status"->f.observed.put("status","blocked");
            case "evidence-readonly"->f.observed.put("diagnosticReadOnly",false);
            case "evidence-compatibility"->f.observed.put("compatibilityObserved",false);
            case "evidence-build"->f.observed.put("buildRunId",UUID.randomUUID().toString());
            case "evidence-provider"->f.observed.put("providerIdentity","9".repeat(64));
            case "evidence-pinset"->f.observed.put("pinsetSha256","9".repeat(64));
            case "evidence-settings"->f.observed.put("settingsSha256","9".repeat(64));
            case "evidence-root"->f.observed.put("root",temporary.toString());
            case "evidence-run"->f.observed.put("runId",UUID.randomUUID().toString());
            case "evidence-start"->f.observed.put("startRequestId",UUID.randomUUID().toString());
            case "evidence-probe"->f.observed.put("probeRequestId",UUID.randomUUID().toString());
            case "evidence-scope"->f.observed.put("scopeId","9".repeat(64));
            case "evidence-registry"->f.observed.put("registrySha256","9".repeat(64));
            case "evidence-unknown"->f.observed.put("PRIVATE-SENTINEL","password");
            case "oid"->((ObjectNode)f.frame.get("expectedData").get("target")).put("databaseOid","0");
            case "system"->((ObjectNode)f.frame.get("expectedData").get("target")).put("systemIdentifier",0);
            case "missingExpected"->f.frame.remove("expectedData");
            case "extraExpected"->((ObjectNode)f.frame.get("expectedData")).put("password","PRIVATE-SENTINEL");
            case "path"->((ObjectNode)f.frame.get("artifact")).put("path","src/platform/fixture.ts");
            case "escape"->((ObjectNode)f.frame.get("targetObservation").get("evidence")).put("path","../PRIVATE-SENTINEL");
            case "privatePath"->((ObjectNode)f.frame.get("fullInputs")).put("secrets/secret","0".repeat(64));
        }
        if(kind.startsWith("evidence-")&&!kind.equals("evidence-bytes"))f.saveEvidence();
        f.save();
        assertThatThrownBy(f::input).hasMessage("selected_start_input_refused").hasNoCause();
        assertThat(baseCalls(f)).isZero();
    }

    @Test void malformedUtf8InTheActualAppChannelRefusesWithoutReplacingTheDecoder()throws Exception {
        var f=new Fixture();var bytes=f.header().getBytes(StandardCharsets.UTF_8);bytes[0]=(byte)0xff;
        assertThatThrownBy(()->App.selectedEntry(new String[]{"--spring.profiles.active=dev"},f.properties(),f.root,new ByteArrayInputStream(bytes),new ByteArrayOutputStream(),
                (dispatch,reader,output)->SelectedProcessInput.readStart(dispatch,reader))).hasMessage("selected_start_input_refused").hasNoCause();
    }

    @ParameterizedTest @ValueSource(strings={"inactive","ingress","sources","admission"})
    void consumedDescriptorAloneNeverProducesReadyAndFailureClosesOnlyTheOwnedContext(String kind)throws Exception {
        var f=new Fixture();var input=f.input();var startup=f.owner(input);var output=new StringWriter();
        var entry=new SelectedProcessEntry(input,new StringReader(""),new PrintWriter(output),startup);
        HostContext[] host={null};
        assertThatThrownBy(()->entry.execute(owner->{
            host[0]=f.host(owner);
            switch(kind){
                case "inactive"->host[0].close();
                case "ingress"->when(host[0].server.getPort()).thenReturn(1);
                case "sources"->{try{Files.writeString(f.root.resolve("src/platform/fixture.ts"),"changed after context");}catch(IOException error){throw new AssertionError(error);}}
                case "admission"->{var lifecycle=host[0].getBean(LauncherLifecycle.class);try{lifecycle.enter().close();}catch(Exception error){throw new AssertionError(error);}
                    org.springframework.test.util.ReflectionTestUtils.invokeMethod(org.springframework.test.util.ReflectionTestUtils.getField(lifecycle,"admission"),"close");}
            }
            return host[0];
        })).hasMessage("selected_start_failed").hasNoCause();
        assertThat(output.toString()).contains("inputs_consumed2").doesNotContain("ready2","awaiting_process_exit");
        assertThat(host[0].isActive()).isFalse();assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
        assertThat(f.base.factories).hasValue(0);
    }

    @Test void startOutputFailureDoesNotConstructAContextOrClaimConsumption()throws Exception {
        var f=new Fixture();var input=f.input();var startup=f.owner(input);var calls=new AtomicInteger();
        var writer=new PrintWriter(new Writer(){public void write(char[] c,int o,int n)throws IOException{throw new IOException("PRIVATE-SENTINEL");}public void flush(){}public void close(){}});
        assertThatThrownBy(()->new SelectedProcessEntry(input,new StringReader(""),writer,startup).execute(owner->{calls.incrementAndGet();return f.host(owner);}))
                .hasMessage("selected_start_failed").hasNoCause();
        assertThat(calls).hasValue(0);assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);assertThat(baseCalls(f)).isZero();
    }

    @Test void authoringAfterTheInitialFrameAdmissionUsesTheExistingMutablePartition()throws Exception {
        var f=new Fixture();var input=f.input();var startup=f.owner(input);
        try(var context=f.host(startup)){
            var entry=new SelectedProcessEntry(input,new StringReader(""),new PrintWriter(new StringWriter()),startup);
            Files.writeString(f.root.resolve("solutions.demo/empty_template/dba/form.ts"),"controlled authoring");
            entry.requireReady(context);
            Files.writeString(f.root.resolve("src/platform/fixture.ts"),"immutable drift");
            assertThatThrownBy(()->entry.requireReady(context)).hasMessage("startup_source_inputs_changed");
        }
    }

    @ParameterizedTest @ValueSource(strings={"header","inputCount","pathLength","receiptDuplicate","receiptTrailing","receiptUnknown","evidenceDuplicate","evidenceTrailing","frameHash"})
    void boundedAndSameBytesParsingRefusesBeforeStartingAnyOwner(String kind)throws Exception {
        var f=new Fixture();var line=f.header();
        switch(kind){
            case "header"->line="x".repeat(513)+"\n";
            case "inputCount"->{var values=(ObjectNode)f.frame.get("fullInputs");for(int i=0;i<4097;i++)values.put("src/synthetic-"+i,"0".repeat(64));f.receipt.set("inputs",values.deepCopy());f.saveReceipt();f.saveEvidence();f.save();line=f.header();}
            case "pathLength"->{((ObjectNode)f.frame.get("fullInputs")).put("src/"+"x".repeat(513),"0".repeat(64));f.receipt.set("inputs",f.frame.get("fullInputs").deepCopy());f.saveReceipt();f.saveEvidence();f.save();line=f.header();}
            case "receiptDuplicate","receiptTrailing","receiptUnknown"->{
                var text=Files.readString(f.receiptFile);
                if(kind.equals("receiptDuplicate"))text=text.replaceFirst("\\{","{\"format\":3,");
                else if(kind.equals("receiptTrailing"))text+=" {}";
                else text=text.replaceFirst("\\{","{\"PRIVATE-SENTINEL\":true,");
                Files.writeString(f.receiptFile,text);var sha=hash(Files.readAllBytes(f.receiptFile));
                ((ObjectNode)f.frame.get("build")).put("receiptSha256",sha);f.observed.put("receiptSha256",sha);
                f.saveEvidence();f.save();line=f.header();
            }
            case "evidenceDuplicate","evidenceTrailing"->{
                var text=Files.readString(f.evidenceFile);
                text=kind.equals("evidenceDuplicate")?text.replaceFirst("\\{","{\"version\":2,"):text+" {}";
                Files.writeString(f.evidenceFile,text);
                ((ObjectNode)f.frame.get("targetObservation").get("evidence")).put("sha256",hash(Files.readAllBytes(f.evidenceFile)));
                f.save();line=f.header();
            }
            case "frameHash"->Files.writeString(f.frameFile," ",StandardOpenOption.APPEND);
        }
        var header=line;
        assertThatThrownBy(()->SelectedProcessInput.readStart(f.dispatch(),new StringReader(header))).hasMessage("selected_start_input_refused").hasNoCause();
        assertThat(baseCalls(f)).isZero();
    }

    @ParameterizedTest @ValueSource(strings={"databaseOid","systemIdentifier"})
    void boundObservationIsDataToReobserveAndNeverAnAdoptedFirstRuntimeIdentity(String field)throws Exception {
        var f=new Fixture();((ObjectNode)f.frame.get("expectedData").get("target")).put(field,"43");
        ((ObjectNode)f.observed.get("target")).put(field,"43");f.saveEvidence();f.save();
        var input=f.input();var startup=f.owner(input);var output=new StringWriter();
        assertThatThrownBy(()->new SelectedProcessEntry(input,new StringReader(""),new PrintWriter(output),startup).execute(f::host))
                .hasMessage("selected_start_failed").hasNoCause();
        assertThat(output.toString()).contains("inputs_consumed2").doesNotContain("ready2");
        assertThat(f.base.probes.get()).isPositive();assertThat(f.base.factories).hasValue(0);
        assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
    }

    @Test void startLineDoesNotReadAnEofAfterItsFinalLf()throws Exception {
        var f=new Fixture();var header=f.header();var at=new AtomicInteger();
        var reader=new Reader(){
            public int read(){int index=at.getAndIncrement();if(index>=header.length())throw new AssertionError("START2 must not read EOF");return header.charAt(index);}
            public int read(char[] c,int o,int n){throw new AssertionError("No independent buffering wrapper");}
            public void close(){throw new AssertionError("The same channel must remain open");}
        };
        assertThat(SelectedProcessInput.readStart(f.dispatch(),reader).startRequestId()).isEqualTo(f.base.base.scope.request().requestId());
        assertThat(at).hasValue(header.length());
    }

    @Test void readyRefusalWaitsForAlreadyAdmittedWorkBeforeJournalSourceOrContextClose()throws Exception {
        var f=new Fixture();var input=f.input();var startup=f.owner(input);var output=new StringWriter();
        var attempted=new java.util.concurrent.CountDownLatch(1);HostContext[] host={null};
        p.dev.LauncherAdmission.Lease[] lease={null};
        var writer=new PrintWriter(output){@Override public void println(String line){super.println(line);if(line.contains("admission_closed2"))attempted.countDown();}};
        var reader=new Reader(){public int read(char[] c,int o,int n){throw new AssertionError("Startup abort must not read a STOP command");}public void close(){}};
        try(var workers=java.util.concurrent.Executors.newSingleThreadExecutor()){
            try{
                var failed=workers.submit(()->catchThrowable(()->new SelectedProcessEntry(input,reader,writer,startup).execute(owner->{
                    host[0]=f.host(owner);lease[0]=host[0].getBean(LauncherLifecycle.class).enter();
                    host[0].addApplicationListener(event->{if(event instanceof org.springframework.context.event.ContextClosedEvent)attempted.countDown();});
                    when(host[0].server.getPort()).thenReturn(1);return host[0];
                })));
                assertThat(attempted.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                assertThat(host[0].isActive()).isTrue();
                assertThat(host[0].getBean(LauncherLifecycle.class).accepting()).isFalse();
                assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.OPEN);assertThat(failed.isDone()).isFalse();
                verify(f.journal,never()).close();assertThat(output.toString()).doesNotContain("ready2");
                lease[0].close();
                assertThat(failed.get(5,java.util.concurrent.TimeUnit.SECONDS)).hasMessage("selected_start_failed").hasNoCause();
                assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);assertThat(host[0].isActive()).isFalse();
                var values=events(output.toString());
                assertThat(values.stream().map(n->n.get("event").textValue())).containsExactly("inputs_consumed2","admission_closed2","admission_drained2","stop_result2");
                var result=values.getLast();assertThat(result.get("requestId").isNull()).isTrue();assertThat(result.get("phase").textValue()).isEqualTo("incomplete");
                assertThat(result.get("reason").textValue()).isEqualTo("startup_refused");assertThat(result.get("complete").booleanValue()).isFalse();
                verify(f.journal,times(2)).close();assertThat(f.base.factories).hasValue(0);
            }finally{if(lease[0]!=null)lease[0].close();if(host[0]!=null)host[0].close();}
        }
    }

    @Test void readyAbortJournalFailureKeepsTheActiveSourceOwnedAndNeverReplaysOuterCleanup()throws Exception {
        var f=new Fixture();var input=f.input();var startup=f.owner(input);var output=new StringWriter();HostContext[] host={null};
        doThrow(new java.sql.SQLException("PRIVATE-SENTINEL")).when(f.journal).close();
        var reader=new Reader(){public int read(char[] c,int o,int n){throw new AssertionError("Abort must not consume STOP");}public void close(){}};
        try{
            assertThatThrownBy(()->new SelectedProcessEntry(input,reader,new PrintWriter(output),startup).execute(owner->{
                host[0]=f.host(owner);when(host[0].server.getPort()).thenReturn(1);return host[0];
            })).hasMessage("selected_start_cleanup_unconfirmed").hasNoCause();
            assertThat(host[0].isActive()).isTrue();assertThat(host[0].getBean(LauncherLifecycle.class).accepting()).isFalse();
            assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.OPEN);
            verify(f.journal,times(1)).close();
            assertThat(output.toString()).contains("journal_drain_unavailable","\"phase\":\"incomplete\"").doesNotContain("ready2","awaiting_process_exit","PRIVATE-SENTINEL");
            assertThatThrownBy(()->LauncherLifecycle.abortSelected(host[0],input.control(),new PrintWriter(output),startup))
                    .hasMessage("selected_control_owner_mismatch");
            verify(f.journal,times(1)).close();assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.OPEN);
        }finally{
            // Fixture disposal after assertions, with no HTTP/PG transport or real journal.
            doNothing().when(f.journal).close();if(host[0]!=null)host[0].close();
        }
    }

    @Test void interruptedReadyAbortLeavesAcceptedWorkAndSourceOpenWithAnIncompleteResult()throws Exception {
        var f=new Fixture();var input=f.input();var startup=f.owner(input);var output=new StringWriter();HostContext[] host={null};
        p.dev.LauncherAdmission.Lease[] lease={null};
        try{
            var error=catchThrowable(()->new SelectedProcessEntry(input,new StringReader(""),new PrintWriter(output),startup).execute(owner->{
                host[0]=f.host(owner);lease[0]=host[0].getBean(LauncherLifecycle.class).enter();
                when(host[0].server.getPort()).thenReturn(1);Thread.currentThread().interrupt();return host[0];
            }));
            assertThat(Thread.currentThread().isInterrupted()).isTrue();Thread.interrupted();
            assertThat(error).hasMessage("selected_start_cleanup_unconfirmed").hasNoCause();
            assertThat(host[0].isActive()).isTrue();assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.OPEN);
            assertThat(host[0].getBean(LauncherLifecycle.class).accepting()).isFalse();verify(f.journal,never()).close();
            assertThat(output.toString()).contains("admission_wait_interrupted","\"phase\":\"incomplete\"").doesNotContain("ready2","awaiting_process_exit");
        }finally{Thread.interrupted();if(lease[0]!=null)lease[0].close();if(host[0]!=null)host[0].close();}
    }
}
