package p.root;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.*;

/** Source manifests contribute schemas and applications to one host per environment. */
public final class ApplicationCatalog {
    public record Source(Path file, ApplicationRegistry registry, String namespace) {}
    private final Map<String,Source> configurations = new LinkedHashMap<>();
    private final Map<String,Source> applications = new LinkedHashMap<>();
    private final List<Source> sources = new ArrayList<>();
    private final Map<Path,byte[]> manifests = new LinkedHashMap<>();
    private final Path root;
    private final Source combined;

    public ApplicationCatalog(Path root) throws IOException {
        this.root = root.toAbsolutePath().normalize();
        if (ApplicationRegistry.usesInstalledPlatform()) {
            add(applicationManifest(this.root), "");
        } else {
            add(bundledManifest(this.root), "");
            var index = localIndex();
            if (!Files.notExists(index, LinkOption.NOFOLLOW_LINKS)) addLocal(physical(index));
        }
        combined = combine();
    }

    static Path bundledManifest(Path root) throws IOException {
        return physical(root.resolve("common-resources/typeser-demo-apps.json"));
    }

    static Path applicationManifest(Path root) throws IOException {
        return physical(root.resolve("typeser-apps.json"));
    }

    private Path localIndex() {
        return root.resolve("common-resources/typeser-apps.json");
    }

    private void addLocal(Path local) throws IOException {
        var bytes = Files.readAllBytes(local);
        manifests.put(local, bytes);
        var json = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .enable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(bytes);
        if (json == null || !json.isObject()) throw new IOException("Invalid typeser-apps.json");
        if (!json.has("include")) { add(local, "local"); return; }
        if (json.size() != 1 || !json.get("include").isArray()) throw new IOException("Invalid typeser-apps.json include list");
        for (var item : json.get("include")) {
            if (!item.isTextual() || !item.textValue().matches("solutions/[a-z0-9][a-z0-9_-]*/typeser-apps\\.json"))
                throw new IOException("Expected solutions/<name>/typeser-apps.json in the include list");
            add(physical(root.resolve(item.textValue())), "solution-" + item.textValue().split("/")[1]);
        }
    }

    private Source combine() throws IOException {
        if (sources.size() == 1) {
            var only = sources.getFirst();
            only.registry().validate();
            return only;
        }
        var environments = new LinkedHashMap<String, ApplicationRegistry.DeploymentEnvironment>();
        var schemas = new LinkedHashMap<String, ApplicationRegistry.Schema>();
        var assets = new LinkedHashMap<String, ApplicationRegistry.Asset>();
        var apps = new LinkedHashMap<String, ApplicationRegistry.Application>();
        for (var source : sources) {
            var registry = source.registry();
            for (var entry : registry.environments().entrySet()) {
                var previous = environments.putIfAbsent(entry.getKey(), entry.getValue());
                if (previous != null && !previous.equals(entry.getValue())) throw new IOException("Conflicting environment " + entry.getKey() + " in " + source.file() + ": configurations must share one database and Java host");
            }
            for (var entry : registry.assets().entrySet()) {
                if (assets.putIfAbsent(entry.getKey(), entry.getValue()) != null) throw new IOException("Duplicate asset " + entry.getKey());
            }
            schemas.putAll(registry.schemas());
            apps.putAll(registry.applications());
        }
        var registry = new ApplicationRegistry(1, environments, schemas, assets, apps);
        registry.validate();
        for (var source : sources) source.registry().validate(registry);
        return new Source(sources.getFirst().file(), registry, "");
    }

    public Source combined() { return combined; }
    public List<Source> sources() { return List.copyOf(sources); }
    public Source applicationOwner(String key) { return applications.get(key); }
    Set<Path> manifestFiles() { return Collections.unmodifiableSet(manifests.keySet()); }

    String digest() {
        if (manifests.size() == 1) return sha256(manifests.values().iterator().next());
        var files = new TreeMap<String, String>();
        manifests.forEach((file, bytes) -> files.put(root.relativize(file).toString().replace('\\', '/'), sha256(bytes)));
        var input = new StringBuilder();
        files.forEach((name, hash) -> input.append(name).append('\n').append(hash).append('\n'));
        return sha256(input.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    private static String sha256(byte[] bytes) {
        try { return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }

    private static Path physical(Path path) throws IOException {
        var file = path.toAbsolutePath().normalize();
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) || !file.equals(file.toRealPath()))
            throw new IOException("Expected physical application manifest " + path);
        return file;
    }

    private void add(Path file, String namespace) throws IOException {
        var bytes = manifests.get(file);
        if (bytes == null) {
            bytes = Files.readAllBytes(file);
            manifests.put(file, bytes);
        }
        var source = new Source(file, ApplicationRegistry.readDeclaration(new String(bytes, java.nio.charset.StandardCharsets.UTF_8)), namespace);
        index(configurations, source.registry().schemas().keySet(), source);
        index(applications, source.registry().applications().keySet(), source);
        sources.add(source);
    }

    void assertCurrent() throws IOException {
        var index = localIndex();
        if (!ApplicationRegistry.usesInstalledPlatform() && !manifests.containsKey(index) && !Files.notExists(index, LinkOption.NOFOLLOW_LINKS))
            throw new IOException("Application catalog changed");
        for (var file : manifests.entrySet()) {
            if (!file.getKey().equals(file.getKey().toRealPath()) || !Arrays.equals(file.getValue(), Files.readAllBytes(file.getKey())))
                throw new IOException("Application manifest changed: " + file.getKey());
        }
    }

    private static void index(Map<String,Source> owners, Set<String> names, Source source) throws IOException {
        for (var name : names) {
            var previous = owners.putIfAbsent(name, source);
            if (previous != null) throw new IOException("Duplicate identifier " + name + " in " + previous.file() + " and " + source.file());
        }
    }

    Source selected(List<String> names) {
        if (names == null || names.isEmpty() || !configurations.keySet().containsAll(names))
            throw new IllegalStateException("selected_configuration_invalid");
        return combined;
    }

    public Source active(Environment environment) {
        var solution = environment.getProperty("typeser.solution");
        var explicit = environment.getProperty("r1.apps.file");
        var source = sources.getFirst();
        if (solution != null && !solution.isBlank()) {
            source = configurations.get(solution);
            var included = sources.stream().filter(item -> item.namespace().equals("solution-" + solution)).findFirst().orElse(null);
            if (source != null && included != null && source != included) throw new IllegalStateException("Ambiguous solution " + solution + " in " + source.file() + " and " + included.file());
            if (source == null) source = included;
            if (source == null) throw new IllegalStateException("Unknown registered solution " + solution);
        }
        if (explicit != null && !explicit.isBlank()) {
            var file = Path.of(explicit).toAbsolutePath().normalize();
            var declared = sources.stream().filter(item -> item.file().equals(file)).findFirst()
                    .orElseThrow(() -> new IllegalStateException("Application manifest is absent from this checkout's catalog"));
            if (solution != null && !solution.isBlank() && declared != source) throw new IllegalStateException("Conflicting selected manifests");
        }
        return combined;
    }
}
