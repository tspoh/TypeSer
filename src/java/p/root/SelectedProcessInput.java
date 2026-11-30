package p.root;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.InputStream;
import java.io.Reader;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

/** Finite private CHECK2 input only. It neither starts Spring nor grants runtime admission. */
public final class SelectedProcessInput {
    private SelectedProcessInput() {}

    public record Dispatch(Path root, String runId) {}
    public record Build(String receiptPath, String receiptSha256, String buildRunId) {}
    public record Artifact(String path, String sha256) {}
    public record Input(Dispatch dispatch, String probeRequestId, String nonce, String framePath, String frameSha256,
                        SelectedRuntimeScope scope, Build build, String providerIdentity, String pinsetSha256,
                        Artifact artifact, Map<String,String> fullInputs, String settingsSha256) {
        public Input { fullInputs=Map.copyOf(fullInputs); }
        @Override public String toString(){return "SelectedProcessInput.Input[redacted]";}
    }

    public static Dispatch dispatch(String[] args, Properties properties, Path workingDirectory) {
        try {
            if (!"target-check2".equals(properties.getProperty("typeser.launcher.entry"))
                    || !Arrays.equals(args,new String[]{"--spring.profiles.active=dev"})
                    || !"true".equals(properties.getProperty("typeser.launcher.managed"))
                    || !"false".equals(properties.getProperty("spring.devtools.restart.enabled"))) throw refused();
            var run=uuid(properties.getProperty("typeser.launcher.run-id"));
            for(var key:properties.stringPropertyNames()) {
                if(key.startsWith("spring.") && !(key.equals("spring.devtools.restart.enabled")
                        || key.equals("spring.profiles.active") && "dev".equals(properties.getProperty(key)))) throw refused();
                if(key.startsWith("typeser.") && !List.of("typeser.launcher.entry","typeser.launcher.managed",
                        "typeser.launcher.run-id","typeser.project-root").contains(key)) throw refused();
                if(key.startsWith("TYPESER_") || key.startsWith("hikaricp.") || key.startsWith("com.zaxxer.hikari.")) throw refused();
                if(List.of("server.","auth.","file-cache.","pg-gateway.","logging.").stream().anyMatch(key::startsWith))throw refused();
            }
            var specified=text(properties.getProperty("typeser.project-root"),4096);
            var root=Path.of(specified);
            if(!root.isAbsolute() || !root.normalize().equals(root) || !root.equals(workingDirectory.toAbsolutePath().normalize())
                    || !root.equals(Path.of(properties.getProperty("user.dir")).toAbsolutePath().normalize())) throw refused();
            if(!ApplicationRegistry.physicalProjectRoot(root).equals(root))throw refused();
            return new Dispatch(root,run);
        } catch(Exception failure){throw refused();}
    }

    public static Input read(Dispatch dispatch, InputStream stream) {
        try {
            var line=new StringBuilder();
            while(true) {
                int c=stream.read();
                if(c==-1 || c>127 || c=='\r' || line.length()>=512) throw refused();
                if(c=='\n')break;
                if(c<32 && c!='\t')throw refused();
                line.append((char)c);
            }
            var fields=line.toString().split("\\t",-1);
            if(stream.read()!=-1)throw refused();
            if(fields.length!=6 || !fields[0].equals("CHECK2") || !fields[1].equals(dispatch.runId()))throw refused();
            hash(fields[2]);hash(fields[4]);nonce(fields[5]);
            var start=".local/launcher/runs/"+dispatch.runId()+"/selected-probe-";
            if(!fields[3].startsWith(start) || !fields[3].endsWith(".json"))throw refused();
            var probe=uuid(fields[3].substring(start.length(),fields[3].length()-5));
            var frame=physical(dispatch.root(),fields[3]);
            var raw=limited(frame,4194304);
            if(!digest(raw).equals(fields[4]))throw refused();
            var mapper=new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
            var tree=mapper.readTree(decode(raw));
            object(tree,"format","kind","root","runtimeRunId","probeRequestId","nonce","startRequest","build",
                    "providerIdentity","pinsetSha256","artifact","fullInputs","settingsSha256");
            one(tree.get("format"));
            if(!string(tree,"kind").equals("selected-target-probe") || !string(tree,"root").equals(dispatch.root().toString())
                    || !string(tree,"runtimeRunId").equals(dispatch.runId()) || !string(tree,"probeRequestId").equals(probe)
                    || !string(tree,"nonce").equals(fields[5]))throw refused();
            text(string(tree,"root"),4096);
            var scope=SelectedRuntimeScope.read(dispatch.root(),dispatch.runId(),mapper.writeValueAsString(tree.get("startRequest")));
            if(!scope.request().actions().equals(List.of("start")) || scope.request().run().database()==null
                    || scope.request().requestId().equals(probe))throw refused();
            var b=tree.get("build");object(b,"receiptPath","receiptSha256","buildRunId");
            var buildRun=uuid(string(b,"buildRunId"));
            if(buildRun.equals(dispatch.runId()))throw refused();
            var receiptPath=string(b,"receiptPath");
            if(!receiptPath.equals(".local/launcher/runs/"+buildRun+"/selected-build-receipt.json"))throw refused();
            var receiptSha=hash(string(b,"receiptSha256"));
            if(!digest(limited(physical(dispatch.root(),receiptPath),4194304)).equals(receiptSha))throw refused();
            var a=tree.get("artifact");object(a,"path","sha256");
            var artifactPath=string(a,"path");
            if(!artifactPath.equals(".local/launcher/runs/"+buildRun+"/java-output/typeser-host.jar"))throw refused();
            var artifact=new Artifact(artifactPath,hash(string(a,"sha256")));
            var inputs=tree.get("fullInputs");
            if(inputs==null || !inputs.isObject() || inputs.isEmpty() || inputs.size()>4096)throw refused();
            var captured=new LinkedHashMap<String,String>();
            inputs.fields().forEachRemaining(entry->{
                relative(entry.getKey());
                if(!entry.getValue().isTextual())throw refused();
                captured.put(entry.getKey(),hash(entry.getValue().textValue()));
            });
            return new Input(dispatch,probe,fields[5],fields[3],fields[4],scope,new Build(receiptPath,receiptSha,buildRun),
                    hash(string(tree,"providerIdentity")),hash(string(tree,"pinsetSha256")),artifact,captured,hash(string(tree,"settingsSha256")));
        } catch(Exception failure){throw refused();}
    }


    public record StartDispatch(Path root, String runId) {}
    public record StartControl(Path root, String runId, String startRequestId, String nonce, String capability) {
        @Override public String toString(){return "SelectedProcessInput.StartControl[redacted]";}
    }
    public record TargetObservation(String probeRequestId,String frameSha256,String nonce,String evidencePath,String evidenceSha256) {}
    public record StartInput(StartDispatch dispatch,String startRequestId,String nonce,String framePath,String frameSha256,
                             SelectedRuntimeScope scope,Build build,String providerIdentity,String pinsetSha256,
                             Artifact artifact,Map<String,String> fullInputs,SelectedRuntimeContext.DataIdentity expectedData,
                             TargetObservation observation,StartControl control) {
        public StartInput {fullInputs=Map.copyOf(fullInputs);}
        public SelectedStartup.Input startup(){return new SelectedStartup.Input(scope,expectedData,artifact.path(),artifact.sha256(),fullInputs);}
        @Override public String toString(){return "SelectedProcessInput.StartInput[redacted]";}
    }

    public static StartDispatch dispatchStart(String[] args,Properties properties,Path workingDirectory) {
        try {
            if(!"selected2".equals(properties.getProperty("typeser.launcher.entry")))throw startRefused();
            var checked=new Properties();checked.putAll(properties);checked.setProperty("typeser.launcher.entry","target-check2");
            var dispatch=dispatch(args,checked,workingDirectory);
            return new StartDispatch(dispatch.root(),dispatch.runId());
        }catch(Exception error){throw startRefused();}
    }

    /** The caller retains this exact Reader for STOP2. No EOF read belongs to a live START2 channel. */
    public static StartInput readStart(StartDispatch dispatch,Reader reader) {
        try {
            var fields=startLine(reader).split("\\t",-1);
            if(fields.length!=6||!fields[0].equals("START2")||!fields[1].equals(dispatch.runId()))throw startRefused();
            var capability=hash(fields[2]);hash(fields[4]);nonce(fields[5]);
            var prefix=".local/launcher/runs/"+dispatch.runId()+"/selected-start-";
            if(!fields[3].startsWith(prefix)||!fields[3].endsWith(".json"))throw startRefused();
            var requestId=uuid(fields[3].substring(prefix.length(),fields[3].length()-5));
            var raw=limited(physical(dispatch.root(),fields[3]),4194304);
            if(!digest(raw).equals(fields[4]))throw startRefused();
            var mapper=new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
            var tree=mapper.readTree(decode(raw));
            object(tree,"format","kind","root","runtimeRunId","startRequestId","nonce","startRequest","build",
                    "providerIdentity","pinsetSha256","artifact","fullInputs","expectedData","targetObservation");
            integer(tree.get("format"),1);
            if(!string(tree,"kind").equals("selected-start-input")||!string(tree,"root").equals(dispatch.root().toString())
                    ||!string(tree,"runtimeRunId").equals(dispatch.runId())||!string(tree,"startRequestId").equals(requestId)
                    ||!string(tree,"nonce").equals(fields[5]))throw startRefused();
            text(string(tree,"root"),4096);
            var scope=SelectedRuntimeScope.read(dispatch.root(),dispatch.runId(),mapper.writeValueAsString(tree.get("startRequest")));
            if(!scope.request().actions().equals(List.of("start"))||scope.request().run().database()==null
                    ||!scope.request().requestId().equals(requestId))throw startRefused();
            var b=tree.get("build");object(b,"receiptPath","receiptSha256","buildRunId");
            var buildRun=uuid(string(b,"buildRunId"));
            if(buildRun.equals(dispatch.runId())||buildRun.equals(requestId))throw startRefused();
            var receiptPath=string(b,"receiptPath");
            if(!receiptPath.equals(".local/launcher/runs/"+buildRun+"/selected-build-receipt.json"))throw startRefused();
            var build=new Build(receiptPath,hash(string(b,"receiptSha256")),buildRun);
            var receiptBytes=limited(physical(dispatch.root(),receiptPath),4194304);
            if(!digest(receiptBytes).equals(build.receiptSha256()))throw startRefused();
            var receipt=mapper.readTree(decode(receiptBytes));
            object(receipt,"format","root","runId","inputs","tools","dependencyPaths","npmUserConfig","npmGlobalConfig",
                    "mavenSettings","mavenRepository","javascriptBuilds","outputDirectory","testClasses","artifact","artifactSha256",
                    "publication","database","kind","scope","providerIdentity","pinsetSha256","quickStartReady","buildSettings");
            integer(receipt.get("format"),3);
            var a=tree.get("artifact");object(a,"path","sha256");
            var artifact=new Artifact(string(a,"path"),hash(string(a,"sha256")));
            if(!artifact.path().equals(".local/launcher/runs/"+buildRun+"/java-output/typeser-host.jar"))throw startRefused();
            var provider=hash(string(tree,"providerIdentity"));var pinset=hash(string(tree,"pinsetSha256"));
            // Provider provenance and complete inventory remain Node-owned. These are same-byte binding checks.
            if(!string(receipt,"kind").equals("selected-build")||!string(receipt,"root").equals(dispatch.root().toString())
                    ||!string(receipt,"runId").equals(buildRun)||!string(receipt,"artifactSha256").equals(artifact.sha256())
                    ||!Path.of(string(receipt,"artifact")).equals(dispatch.root().resolve(artifact.path()))
                    ||!string(receipt,"providerIdentity").equals(provider)||!string(receipt,"pinsetSha256").equals(pinset)
                    ||!receipt.get("inputs").equals(tree.get("fullInputs"))||!receipt.get("scope").equals(mapper.valueToTree(scope.request().run().scope()))
                    ||!string(receipt,"publication").equals("not_performed")||!string(receipt,"database").equals("not_connected")
                    ||!receipt.get("quickStartReady").isBoolean()||receipt.get("quickStartReady").booleanValue())throw startRefused();
            var inputs=tree.get("fullInputs");
            if(!inputs.isObject()||inputs.isEmpty()||inputs.size()>4096)throw startRefused();
            var captured=new LinkedHashMap<String,String>();
            inputs.fields().forEachRemaining(entry->{relative(entry.getKey());if(!entry.getValue().isTextual())throw startRefused();captured.put(entry.getKey(),hash(entry.getValue().textValue()));});
            var expected=tree.get("expectedData");object(expected,"target","settingsSha256");
            var target=expected.get("target");object(target,"database","databaseOid","systemIdentifier");
            var identity=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity(
                    string(target,"database"),decimal(string(target,"databaseOid")),decimal(string(target,"systemIdentifier"))),hash(string(expected,"settingsSha256")));
            if(!identity.target().database().equals(scope.request().run().database().name()))throw startRefused();
            var observation=tree.get("targetObservation");object(observation,"correlation","evidence");
            var correlation=observation.get("correlation");object(correlation,"root","runId","startRequestId","probeRequestId","frameSha256","nonce");
            var probe=uuid(string(correlation,"probeRequestId"));
            if(probe.equals(requestId)||probe.equals(dispatch.runId())||probe.equals(buildRun)
                    ||!string(correlation,"root").equals(dispatch.root().toString())||!string(correlation,"runId").equals(dispatch.runId())
                    ||!string(correlation,"startRequestId").equals(requestId))throw startRefused();
            var probeFrameSha=hash(string(correlation,"frameSha256"));var probeNonce=nonce(string(correlation,"nonce"));
            var evidence=observation.get("evidence");object(evidence,"path","sha256");
            var evidencePath=string(evidence,"path");var evidenceSha=hash(string(evidence,"sha256"));
            if(!evidencePath.equals(".local/launcher/runs/"+dispatch.runId()+"/target-observation-"+probe+".json"))throw startRefused();
            var evidenceBytes=limited(physical(dispatch.root(),evidencePath),8192);
            if(!digest(evidenceBytes).equals(evidenceSha))throw startRefused();
            var observed=mapper.readTree(decode(evidenceBytes));
            object(observed,"event","version","root","runId","startRequestId","probeRequestId","runScopeId","scopeId","registrySha256",
                    "frameSha256","nonce","buildRunId","receiptSha256","artifactSha256","providerIdentity","pinsetSha256",
                    "status","code","settingsSha256","endpoint","target","diagnosticReadOnly","compatibilityObserved","cleanup","quickStartReady");
            integer(observed.get("version"),2);
            if(!string(observed,"event").equals("target_result2")||!string(observed,"root").equals(dispatch.root().toString())
                    ||!string(observed,"runId").equals(dispatch.runId())||!string(observed,"startRequestId").equals(requestId)
                    ||!string(observed,"probeRequestId").equals(probe)||!string(observed,"frameSha256").equals(probeFrameSha)
                    ||!string(observed,"nonce").equals(probeNonce)||!string(observed,"runScopeId").equals(scope.request().run().runScopeId())
                    ||!string(observed,"scopeId").equals(scope.request().run().scope().scopeId())
                    ||!string(observed,"registrySha256").equals(scope.request().run().scope().registrySha256())
                    ||!string(observed,"buildRunId").equals(buildRun)||!string(observed,"receiptSha256").equals(build.receiptSha256())
                    ||!string(observed,"artifactSha256").equals(artifact.sha256())||!string(observed,"providerIdentity").equals(provider)
                    ||!string(observed,"pinsetSha256").equals(pinset)||!string(observed,"settingsSha256").equals(identity.settingsSha256())
                    ||!observed.get("target").equals(target)||!observed.get("endpoint").equals(mapper.valueToTree(scope.request().run().database()))
                    ||!string(observed,"status").equals("observed")||!string(observed,"code").equals("target_identity_observed")
                    ||!string(observed,"cleanup").equals("confirmed"))throw startRefused();
            bool(observed.get("diagnosticReadOnly"),true);bool(observed.get("compatibilityObserved"),true);bool(observed.get("quickStartReady"),false);
            new SelectedSourceInputs(scope,captured,new SelectedSourceInputs.Artifact(artifact.path(),artifact.sha256()));
            if(!scope.settings().sha256().equals(identity.settingsSha256()))throw startRefused();
            return new StartInput(dispatch,requestId,fields[5],fields[3],fields[4],scope,build,provider,pinset,artifact,captured,identity,
                    new TargetObservation(probe,probeFrameSha,probeNonce,evidencePath,evidenceSha),
                    new StartControl(dispatch.root(),dispatch.runId(),requestId,fields[5],capability));
        }catch(Exception error){throw startRefused();}
    }

    /** ASCII is a subset of the strict UTF-8 channel; partial EOF/CR/control characters are never commands. */
    public static String startLine(Reader input)throws IOException {
        var line=new StringBuilder();
        while(true){
            int c=input.read();
            if(c==-1){if(line.isEmpty())return null;throw new IOException("selected_control_input_refused");}
            if(c>127||c=='\r'||line.length()>=512||c<32&&c!='\t'&&c!='\n')throw new IOException("selected_control_input_refused");
            if(c=='\n')return line.toString();
            line.append((char)c);
        }
    }
    private static void integer(JsonNode n,int value){if(n==null||!n.isIntegralNumber()||!n.canConvertToInt()||n.intValue()!=value)throw startRefused();}
    private static void bool(JsonNode n,boolean value){if(n==null||!n.isBoolean()||n.booleanValue()!=value)throw startRefused();}
    private static String decimal(String value){if(!value.matches("[1-9][0-9]{0,19}"))throw startRefused();return value;}
    static IllegalStateException startRefused(){return new IllegalStateException("selected_start_input_refused");}

    private static Path physical(Path root,String relative) throws Exception {
        relative(relative);
        var file=root.resolve(relative).normalize();
        if(!file.startsWith(root) || !ApplicationRegistry.physicalProjectRoot(root).equals(root))throw refused();
        var current=root;
        for(var part:root.relativize(file)) {
            current=current.resolve(part);
            if(Files.isSymbolicLink(current) || !current.toRealPath().equals(current))throw refused();
        }
        if(!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS))throw refused();
        return file;
    }
    private static void relative(String value) {
        text(value,512);
        if(value.contains("\\") || Path.of(value).isAbsolute())throw refused();
        for(var part:value.split("/",-1))if(part.isEmpty()||part.equals(".")||part.equals("..")
                ||List.of("secrets",".git").contains(part.toLowerCase(Locale.ROOT))
                ||!part.equals(part.stripTrailing())||part.endsWith(".")||part.matches(".*[\\x00-\\x1f:<>\"|?*].*"))throw refused();
    }
    private static byte[] limited(Path file,int maximum)throws Exception {
        try(var in=Files.newInputStream(file)) {
            var b=in.readNBytes(maximum+1);
            if(b.length>maximum)throw refused();
            return b;
        }
    }
    private static String decode(byte[] bytes)throws Exception{return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
    private static String text(String value,int maximum) {
        try {
            if(value==null||value.isEmpty()||StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).encode(java.nio.CharBuffer.wrap(value)).remaining()>maximum)throw refused();
            return value;
        }catch(Exception e){throw refused();}
    }
    private static String string(JsonNode node,String key){var n=node.get(key);if(n==null||!n.isTextual())throw refused();return text(n.textValue(),4096);}
    private static String hash(String s){if(s==null||!s.matches("[a-f0-9]{64}"))throw refused();return s;}
    private static String nonce(String s){if(s==null||!s.matches("[a-f0-9]{32}"))throw refused();return s;}
    private static String uuid(String s){if(s==null||!s.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))throw refused();return s;}
    private static void object(JsonNode n,String...keys){if(n==null||!n.isObject()||n.size()!=keys.length)throw refused();for(var k:keys)if(!n.has(k))throw refused();}
    private static void one(JsonNode n){if(n==null||!n.isNumber()||n.doubleValue()!=1)throw refused();}
    static String digest(byte[] b)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));}
    static IllegalStateException refused(){return new IllegalStateException("target_probe_input_refused");}
}
