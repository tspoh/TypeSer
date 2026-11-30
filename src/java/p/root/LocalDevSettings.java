package p.root;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.Profiles;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Private dev inputs, shared with Node; never used by QA or production profiles. */
public final class LocalDevSettings {
    private LocalDevSettings() {}

    public static void configure(ConfigurableEnvironment environment) {
        if (!environment.acceptsProfiles(Profiles.of("dev"))) return;
        var explicit = System.getProperty("typeser.project-root");
        var root = launchRoot();
        configure(environment, root);
        // Existing authoring APIs share this validated root for this dev JVM.
        if (explicit == null) System.setProperty("typeser.project-root", root.toString());
    }

    static Path launchRoot() {
        return System.getProperty("typeser.project-root") == null
                ? ApplicationRegistry.physicalProjectRoot(Path.of("").toAbsolutePath())
                : ApplicationRegistry.projectRoot();
    }

    static void configure(ConfigurableEnvironment environment, Path root) {
        configure(environment, root, null);
    }

    /** Captured values configure the same validated dev root; rereads are guards only. */
    static void configure(ConfigurableEnvironment environment, Path root, Snapshot captured) {
        if (!environment.acceptsProfiles(Profiles.of("dev"))) return;
        if (environment.acceptsProfiles(Profiles.of("prod", "qa", "local_prod", "local_qa"))) {
            throw new IllegalStateException("The dev secrets file cannot be combined with QA/production profiles");
        }
        if (captured != null) root = ApplicationRegistry.physicalProjectRoot(root);
        var explicit = System.getProperty("typeser.project-root");
        if (captured != null && !launchRoot().equals(root)) {
            throw new IllegalStateException("startup_root_mismatch");
        }
        var loaded = captured == null ? read(root) : captured.values();
        var values = new LinkedHashMap<String,Object>(loaded);
        try {
            for (var relative : new String[]{".local", ".local/tmp", ".local/tmp/tomcat", ".local/tmp/uploads"}) {
                var directory = root.resolve(relative).toAbsolutePath().normalize();
                if (!Files.exists(directory, LinkOption.NOFOLLOW_LINKS)) Files.createDirectory(directory);
                if (!Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS) || !directory.toRealPath().equals(directory)) {
                    throw new IOException("A dev temporary directory must be physical");
                }
            }
        } catch (IOException error) {
            throw new IllegalStateException("Cannot prepare physical dev temporary directories under .local/tmp", error);
        }
        values.put("TYPESER_LOCAL_DIR", root.resolve(".local").toString());
        values.put("spring.datasource.url", values.get("TYPESER_DATABASE_URL"));
        values.put("spring.datasource.username", values.get("TYPESER_DATABASE_USER"));
        values.put("spring.datasource.password", values.get("TYPESER_DATABASE_PASSWORD"));
        values.put("auth.deploy-secret", values.get("TYPESER_DEPLOY_TOKEN"));
        values.put("file-cache.directory", root.resolve(".local/file-cache").toString());
        values.put("server.tomcat.basedir", root.resolve(".local/tmp/tomcat").toString());
        values.put("spring.servlet.multipart.location", root.resolve(".local/tmp/uploads").toString());
        // One authoritative file: stale IDE/system environment inputs cannot override it.
        environment.getPropertySources().addFirst(new MapPropertySource("typeserLocalDevSettings", values));
        // Reuse the existing validated dev launch-root contract; no second root/cache.
        if (captured != null && explicit == null) System.setProperty("typeser.project-root", root.toString());
    }

    record Snapshot(Map<String,String> values,String sha256) {
        Snapshot { values=Map.copyOf(values); }
        @Override public String toString() { return "LocalDevSettings.Snapshot[redacted]"; }
    }

    static Map<String, String> read(Path projectRoot) { return readSnapshot(projectRoot).values(); }

    /** Values and identity come from the same bytes, using the single existing parser. */
    static Snapshot readSnapshot(Path projectRoot) {
        try {
            var root = projectRoot.toAbsolutePath().normalize();
            var directory = root.resolve("secrets");
            var file = directory.resolve("dev-secrets.json");
            if (!root.toRealPath().equals(root) || !directory.toRealPath().equals(directory)
                    || !Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) || !file.toRealPath().equals(file)) {
                throw new IOException();
            }
            var bytes=Files.readAllBytes(file);
            var text=java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString();
            var json = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .readTree(text);
            var keys = Set.of("TYPESER_DATABASE_URL", "TYPESER_DATABASE_USER",
                    "TYPESER_DATABASE_PASSWORD", "TYPESER_DEPLOY_TOKEN");
            if (json == null || !json.isObject() || json.size() != keys.size()) throw new IOException();
            var result = new LinkedHashMap<String, String>();
            for (var key : keys) {
                var value = json.get(key);
                if (value == null || !value.isTextual() || value.textValue().isBlank()
                        || value.textValue().matches("<[^>]+>")) throw new IOException();
                result.put(key, value.textValue());
            }
            String identity;
            try { identity=java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes)); }
            catch(java.security.NoSuchAlgorithmException error) { throw new IllegalStateException("SHA-256 is required"); }
            return new Snapshot(result,identity);
        } catch (IOException error) {
            // Parser exceptions can contain secret text; do not attach them to diagnostics.
            throw new IllegalStateException("Create a valid physical secrets/dev-secrets.json from dev-secrets.example.json (four nonblank string values)");
        }
    }
}
