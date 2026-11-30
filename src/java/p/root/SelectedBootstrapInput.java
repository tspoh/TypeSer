package p.root;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

/** Finite private BOOTSTRAP1 input only. It neither starts Spring nor grants runtime admission. */
public final class SelectedBootstrapInput {
    private SelectedBootstrapInput() {}

    public record Dispatch(Path root, String runId) {}
    public record Build(String receiptPath, String receiptSha256, String buildRunId) {}
    public record Artifact(String path, String sha256) {}
    public record Input(Dispatch dispatch, String requestId, String nonce, String framePath, String frameSha256,
                        SelectedRuntimeScope scope, Build build, String providerIdentity, String pinsetSha256,
                        Artifact artifact, Map<String,String> fullInputs, String settingsSha256) {
        public Input { fullInputs=Map.copyOf(fullInputs); }
        @Override public String toString(){return "SelectedBootstrapInput.Input[redacted]";}
    }

    public static Dispatch dispatch(String[] args, Properties properties, Path workingDirectory) {
        try {
            if (!"database-bootstrap1".equals(properties.getProperty("typeser.launcher.entry"))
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
            if(fields.length!=6 || !fields[0].equals("BOOTSTRAP1") || !fields[1].equals(dispatch.runId()))throw refused();
            uuid(fields[2]);hash(fields[4]);nonce(fields[5]);
            var start=".local/launcher/runs/"+dispatch.runId()+"/selected-bootstrap-";
            if(!fields[3].startsWith(start) || !fields[3].endsWith(".json"))throw refused();
            var request=uuid(fields[3].substring(start.length(),fields[3].length()-5));
            var frame=physical(dispatch.root(),fields[3]);
            var raw=limited(frame,4194304);
            if(!digest(raw).equals(fields[4]))throw refused();
            var mapper=new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
            var tree=mapper.readTree(decode(raw));
            object(tree,"format","kind","root","runId","requestId","nonce","bootstrapRequest","build",
                    "providerIdentity","pinsetSha256","artifact","fullInputs","settingsSha256");
            one(tree.get("format"));
            if(!string(tree,"kind").equals("selected-database-bootstrap") || !string(tree,"root").equals(dispatch.root().toString())
                    || !string(tree,"runId").equals(dispatch.runId()) || !string(tree,"requestId").equals(request) || !request.equals(fields[2])
                    || !string(tree,"nonce").equals(fields[5]))throw refused();
            text(string(tree,"root"),4096);
            var scope=SelectedRuntimeScope.read(dispatch.root(),dispatch.runId(),mapper.writeValueAsString(tree.get("bootstrapRequest")));
            if(!scope.request().actions().equals(List.of("bootstrap")) || scope.request().run().database()==null
                    || !scope.request().requestId().equals(request))throw refused();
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
                for(var part:entry.getKey().split("/"))if(List.of(".local",".planning").contains(part.toLowerCase(Locale.ROOT)))throw refused();
                if(!entry.getValue().isTextual())throw refused();
                captured.put(entry.getKey(),hash(entry.getValue().textValue()));
            });
            return new Input(dispatch,request,fields[5],fields[3],fields[4],scope,new Build(receiptPath,receiptSha,buildRun),
                    hash(string(tree,"providerIdentity")),hash(string(tree,"pinsetSha256")),artifact,captured,hash(string(tree,"settingsSha256")));
        } catch(Exception failure){throw refused();}
    }

    /** Recheck the same bounded private frame and receipt; this creates no new authority. */
    static void checkFiles(Input input) {
        try {
            if(!digest(limited(physical(input.dispatch().root(),input.framePath()),4194304)).equals(input.frameSha256())
                    || !digest(limited(physical(input.dispatch().root(),input.build().receiptPath()),4194304)).equals(input.build().receiptSha256()))
                throw refused();
        } catch(Exception failure){throw refused();}
    }

    /** Only these verified bytes may be handed to a selected SQL owner. */
    static PgRuntimeInstaller.SqlScript captureSql(Input input,String relative) {
        try {
            var expected=input.fullInputs().get(relative);
            if(expected==null)throw refused();
            hash(expected);var file=physical(input.dispatch().root(),relative);
            byte[] bytes;
            try(var stream=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS)){
                bytes=stream.readNBytes(67108865);
            }
            if(bytes.length>67108864||!digest(bytes).equals(expected))throw refused();
            physical(input.dispatch().root(),relative);
            return new PgRuntimeInstaller.SqlScript(file.getFileName().toString(),decode(bytes));
        } catch(Exception failure){throw refused();}
    }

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
                ||List.of("secrets",".git","node_modules","target","dist").contains(part.toLowerCase(Locale.ROOT))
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
    static IllegalStateException refused(){return new IllegalStateException("database_bootstrap_input_refused");}
}

