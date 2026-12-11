package p.root;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.Environment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.SystemEnvironmentPropertySource;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

/** The deployment manifest is host infrastructure; it never defines configuration metadata. */
public record ApplicationRegistry(int version, Map<String, DeploymentEnvironment> environments,
        Map<String, Schema> schemas, Map<String, Asset> assets, Map<String, Application> applications) {
    public record DeploymentEnvironment(String database, String authoringProfile, int authoringPort,
            String runtimeProfile, Integer runtimePort, String rootOrigin) {}
    public record Schema(String name, String sourcePath, int localNumber, Map<String, SchemaTarget> targets, String primaryApplication, boolean declareStorage) {
        public Schema(String name,String sourcePath,int localNumber,Map<String,SchemaTarget> targets,String primaryApplication){this(name,sourcePath,localNumber,targets,primaryApplication,false);}
        public Schema(String name,String sourcePath,int localNumber,Map<String,SchemaTarget> targets){this(name,sourcePath,localNumber,targets,null);}
        public String primary(String schema){return primaryApplication == null ? schema + ".app" : primaryApplication;}
        String storageDeclarationsSql() {
            return ".".equals(sourcePath) ? "sql/0100-storage.sql" : sourcePath + "/sql/0100-storage.sql";
        }
    }
    public record SchemaTarget(String authOrigin) {}
    public record Asset(String application, Map<String, String> access) {}
    public record Application(String name, String schema, String sourcePath, int siteId, String requestMode,
            Authoring authoring, List<String> actions, List<String> groups, List<String> prepare,
            ApplicationAssets assets, Map<String, Target> targets, Boolean mcp) {
        public Application(String name, String schema, String sourcePath, int siteId, String requestMode,
                Authoring authoring, List<String> actions, List<String> groups, List<String> prepare,
                ApplicationAssets assets, Map<String, Target> targets) {
            this(name, schema, sourcePath, siteId, requestMode, authoring, actions, groups, prepare, assets, targets, null);
        }
    }
    public record Authoring(Boolean start, Boolean publish) {}
    public record ApplicationAssets(String publicDir, String shared) {}
    public record Target(int entryPointId, String origin, List<String> profiles) {}
    public record Selection(String environment, String profile, DeploymentEnvironment deployment, boolean authoring) {
        public int port() { return authoring ? deployment.authoringPort() : deployment.runtimePort(); }
    }

    /** Explicit physical application root for authoring, including a source checkout. */
    public static Path projectRoot() {
        var configured = System.getProperty("typeser.project-root");
        if (configured == null || configured.isBlank()) throw new IllegalStateException("Set -Dtypeser.project-root to the TypeSer project directory");
        if (!Path.of(configured).isAbsolute()) throw new IllegalStateException("typeser.project-root must be absolute");
        return physicalProjectRoot(Path.of(configured));
    }

    public static boolean usesInstalledPlatform() {
        return System.getProperty("typeser.platform-root") != null;
    }

    /** Package resources and writable application files have separate owners. */
    public static Path platformRoot(Path project) throws IOException {
        var configured = System.getProperty("typeser.platform-root");
        if (configured == null) return project;
        var root = Path.of(configured).normalize();
        if (!root.isAbsolute() || !root.equals(root.toRealPath())
                || !Files.isRegularFile(root.resolve("package.json"))
                || !Files.isDirectory(root.resolve("src/sql/runtime")))
            throw new IOException("Invalid TypeSer platform package directory");
        var manifest = new ObjectMapper().readTree(root.resolve("package.json").toFile());
        try (var stamp = ApplicationRegistry.class.getResourceAsStream("/META-INF/typeser-package.version")) {
            if (!"typeser".equals(manifest.path("name").asText()) || stamp == null ||
                    !manifest.path("typeserHost").isTextual() || manifest.path("typeserHost").asText().isBlank() ||
                    !manifest.path("typeserHost").asText().equals(new String(stamp.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8).trim()))
                throw new IOException("TypeSer package and Java host versions differ; restart with the matching host");
        }
        return root;
    }

    /** Validate one specified location; never search parents or another checkout. */
    static Path physicalProjectRoot(Path configured) {
        var root = configured.toAbsolutePath().normalize();
        try {
            if (!root.toRealPath().equals(root)) throw new IOException("Expected a physical project directory");
            if (usesInstalledPlatform()) {
                ApplicationCatalog.applicationManifest(root);
                platformRoot(root);
            } else {
                if (!Files.isRegularFile(root.resolve("pom.xml"), java.nio.file.LinkOption.NOFOLLOW_LINKS)) throw new IOException("Not a physical TypeSer source checkout");
                ApplicationCatalog.bundledManifest(root);
            }
            return root;
        } catch (IOException error) { throw new IllegalStateException("Invalid TypeSer project root", error); }
    }

    public static ApplicationRegistry parse(String json) throws IOException {
        var registry = readDeclaration(json);
        registry.validate();
        return registry;
    }

    static ApplicationRegistry readDeclaration(String json) throws IOException {
        var mapper = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .enable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        var registry = mapper.readValue(json, ApplicationRegistry.class);
        require(registry != null && registry.version == 1 && registry.environments != null && !registry.environments.isEmpty()
                && registry.schemas != null && !registry.schemas.isEmpty() && registry.assets != null
                && registry.applications != null && !registry.applications.isEmpty(), "Invalid registry structure/version");
        return registry;
    }

    static Path explicitManifest(Environment environment) {
        var value = environment.getProperty("r1.apps.file");
        return value == null || value.isBlank() ? null : Path.of(value).toAbsolutePath().normalize();
    }

    public static ApplicationRegistry load(Environment environment) {
        try {
            var file = explicitManifest(environment);
            if (file != null) {
                if (System.getProperty("typeser.project-root") != null) {
                    var catalog = new ApplicationCatalog(projectRoot());
                    if (catalog.manifestFiles().contains(file)) return catalog.combined().registry();
                }
                return parse(Files.readString(file));
            }
            if (System.getProperty("typeser.project-root") != null || environment.containsProperty("typeser.solution"))
                return source(projectRoot(), environment).registry();
            try (var input = ApplicationRegistry.class.getResourceAsStream("/typeser-demo-apps.json")) {
                if (input == null) throw new IllegalStateException("Packaged typeser-demo-apps.json is missing");
                var packaged = parse(new String(input.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
                // The manifest itself identifies local authoring profiles. Runtime uses the packaged copy.
                return packaged.select(environment).authoring()
                        ? source(projectRoot(), environment).registry() : packaged;
            }
        } catch (IOException error) {
            throw new IllegalStateException("Cannot read application registry", error);
        }
    }

    public static ApplicationCatalog.Source source(Path root, Environment environment) throws IOException {
        return new ApplicationCatalog(root).active(environment);
    }

    public Selection select(Environment environment) {
        var selected = new ArrayList<Selection>();
        for (var profile : environment.getActiveProfiles()) {
            for (var entry : environments.entrySet()) {
                var deployment = entry.getValue();
                if (profile.equals(deployment.authoringProfile())) selected.add(new Selection(entry.getKey(), profile, deployment, true));
                if (profile.equals(deployment.runtimeProfile())) selected.add(new Selection(entry.getKey(), profile, deployment, false));
            }
        }
        if (selected.size() != 1) throw new IllegalStateException("Select exactly one deployment profile from typeser-demo-apps.json; active=" + Arrays.toString(environment.getActiveProfiles()));
        return selected.getFirst();
    }

    // Initialize each physical connection once. A login on an English server needs no extra grants.
    static final String MESSAGE_LOCALE_SQL = """
            DO $locale$
            BEGIN
                IF lower(current_setting('lc_messages')) !~ '^(c|posix)([.]|$)|^en' THEN
                    IF NOT has_parameter_privilege(current_user,'lc_messages','SET') THEN
                        RAISE EXCEPTION 'Configure lc_messages=C for the TypeSer database login';
                    END IF;
                    PERFORM set_config('lc_messages','C',false);
                END IF;
            END $locale$
            """.strip();

    private static boolean parseStrictBoolean(String name, String raw) {
        var normalized = raw.trim().toLowerCase(Locale.ROOT);
        if ("true".equals(normalized)) return true;
        if ("false".equals(normalized)) return false;
        throw new IllegalStateException("Expected boolean " + name + ", got: " + raw);
    }

    public static boolean mcpEnabled(Path root) {
        var envValue = System.getenv("TYPESER_MCP_ENABLED");
        if (envValue != null && !envValue.isBlank()) {
            return parseStrictBoolean("TYPESER_MCP_ENABLED", envValue);
        }
        var projectSetting = readProjectMcpSetting(root);
        return projectSetting == null || projectSetting;
    }

    public static boolean mcpEnabled(Environment environment) {
        var configuredRoot = System.getProperty("typeser.project-root");
        var root = configuredRoot != null && !configuredRoot.isBlank()
                ? Path.of(configuredRoot) : Path.of("").toAbsolutePath();
        return mcpEnabled(environment, root);
    }

    public static boolean mcpEnabled(Environment environment, Path root) {
        String higherThanEnv = null;
        String fromEnv = null;
        String lowerThanEnv = null;
        if (environment instanceof ConfigurableEnvironment configurable) {
            boolean seenEnvSource = false;
            for (var source : configurable.getPropertySources()) {
                boolean isEnvSource = "systemEnvironment".equals(source.getName())
                        || source instanceof SystemEnvironmentPropertySource;
                var value = source.getProperty("typeser.mcp.enabled");
                String raw = value == null ? null : String.valueOf(value);
                if (raw != null && raw.isBlank()) raw = null;
                if (raw != null) {
                    raw = environment.resolvePlaceholders(raw);
                }
                if (isEnvSource) {
                    seenEnvSource = true;
                    if (raw != null && fromEnv == null) fromEnv = raw;
                } else if (raw != null) {
                    if (!seenEnvSource) {
                        if (higherThanEnv == null) higherThanEnv = raw;
                    } else {
                        if (lowerThanEnv == null) lowerThanEnv = raw;
                    }
                }
            }
        } else {
            var raw = environment.getProperty("typeser.mcp.enabled");
            if (raw != null && !raw.isBlank()) lowerThanEnv = raw;
        }
        if (fromEnv != null) {
            var envBool = parseStrictBoolean("TYPESER_MCP_ENABLED", fromEnv);
            if (higherThanEnv != null) {
                var higherBool = parseStrictBoolean("typeser.mcp.enabled", higherThanEnv);
                if (higherBool != envBool) {
                    throw new IllegalStateException("Conflicting MCP setting: Spring property typeser.mcp.enabled="
                            + higherBool + " conflicts with TYPESER_MCP_ENABLED=" + envBool
                            + ". Set TYPESER_MCP_ENABLED for both host and build.");
                }
            }
            return envBool;
        }
        var springRaw = higherThanEnv != null ? higherThanEnv : lowerThanEnv;
        var projectSetting = readProjectMcpSetting(root);
        if (springRaw != null) {
            var springBool = parseStrictBoolean("typeser.mcp.enabled", springRaw);
            if (projectSetting != null && projectSetting != springBool) {
                throw new IllegalStateException("Conflicting MCP setting: Spring property typeser.mcp.enabled="
                        + springBool + " differs from project manifest typeser.mcp=" + projectSetting
                        + ". Set TYPESER_MCP_ENABLED for both host and build, or align package.json and Spring configuration.");
            }
            return springBool;
        }
        return projectSetting == null || projectSetting;
    }

    public boolean isMcpApplication(String key) {
        var app = applications.get(key);
        if (app == null) return false;
        if (app.mcp() != null) return app.mcp();
        return isBundledMcpApplication(key, app);
    }

    private static boolean isBundledMcpApplication(String key, Application app) {
        try {
            ApplicationRegistry defaults = null;
            var configuredPlatform = System.getProperty("typeser.platform-root");
            if (configuredPlatform != null && !configuredPlatform.isBlank()) {
                var file = Path.of(configuredPlatform).resolve("common-resources/typeser-demo-apps.json").normalize();
                if (Files.isRegularFile(file, java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
                    defaults = readDeclaration(Files.readString(file));
                }
            }
            if (defaults == null) {
                try (var input = ApplicationRegistry.class.getResourceAsStream("/typeser-demo-apps.json")) {
                    if (input != null) {
                        defaults = readDeclaration(new String(input.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
                    }
                }
            }
            if (defaults == null) return false;
            var bundled = defaults.applications().get(key);
            return bundled != null && Boolean.TRUE.equals(bundled.mcp())
                    && Objects.equals(bundled.schema(), app.schema())
                    && bundled.siteId() == app.siteId()
                    && Objects.equals(bundled.requestMode(), app.requestMode());
        } catch (IOException error) {
            return false;
        }
    }

    public Set<Integer> mcpEntryPointIds(Selection selection) {
        var ids = new HashSet<Integer>();
        for (var entry : applications.entrySet()) {
            if (!isMcpApplication(entry.getKey())) continue;
            var target = entry.getValue().targets().get(selection.environment());
            if (target != null && target.profiles().contains(selection.profile())) {
                ids.add(target.entryPointId());
            }
        }
        return Set.copyOf(ids);
    }

    public static Set<Integer> disabledMcpEntryPointIds(Environment environment) {
        if (mcpEnabled(environment)) return Set.of();
        var registry = load(environment);
        return registry.mcpEntryPointIds(registry.select(environment));
    }

    static Boolean readProjectMcpSetting(Path root) {
        try {
            var normalizedRoot = root.toAbsolutePath().normalize();
            if (!Files.isDirectory(normalizedRoot, java.nio.file.LinkOption.NOFOLLOW_LINKS)) return null;
            var realRoot = normalizedRoot.toRealPath();
            var mapper = new ObjectMapper();
            var manifest = realRoot.resolve("package.json");
            if (Files.isRegularFile(manifest, java.nio.file.LinkOption.NOFOLLOW_LINKS) && manifest.equals(manifest.toRealPath())) {
                var mcp = mapper.readTree(manifest.toFile()).path("typeser").path("mcp");
                if (!mcp.isMissingNode() && !mcp.isNull()) {
                    if (!mcp.isBoolean()) throw new IllegalStateException("Expected boolean typeser.mcp in package.json");
                    return mcp.booleanValue();
                }
            }
            var plan = realRoot.resolve(".local/create-typeser.json");
            if (Files.isRegularFile(plan, java.nio.file.LinkOption.NOFOLLOW_LINKS) && plan.equals(plan.toRealPath())) {
                var withMcp = mapper.readTree(plan.toFile()).path("with-mcp");
                if (!withMcp.isMissingNode() && !withMcp.isNull()) {
                    if (!withMcp.isBoolean()) throw new IllegalStateException("Expected boolean with-mcp in .local/create-typeser.json");
                    return withMcp.booleanValue();
                }
            }
            return null;
        } catch (IOException error) {
            throw new IllegalStateException("Cannot read project MCP setting", error);
        }
    }

    public static void configureEnvironment(ConfigurableEnvironment environment) {
        var selection = load(environment).select(environment);
        configureServerPort(environment, selection);
        var sources = environment.getPropertySources();
        sources.remove("typeser-jdbc-session");
        var initProperty = "spring.datasource.hikari.connection-init-sql";
        var configuredSql = environment.getProperty(initProperty, "");
        var setEnvironment = "SET typeser.environment = '" + selection.environment() + "'";
        var setMcp = "SET typeser.mcp_enabled = '" + mcpEnabled(environment) + "'";
        var sessionSql = setEnvironment + ";\n" + setMcp + ";\n" + MESSAGE_LOCALE_SQL;
        var initSql = configuredSql.isBlank() ? sessionSql : configuredSql + "\n;\n" + sessionSql;
        sources.addFirst(new MapPropertySource("typeser-jdbc-session", Map.of(initProperty, initSql)));
    }

    static void configureServerPort(ConfigurableEnvironment environment, Selection selection) {
        environment.getPropertySources().addFirst(new MapPropertySource("r1-apps", Map.of("server.port", selection.port())));
    }

    public List<EntityRootEntryPoint> selectRoutes(Selection selection, List<EntityRootEntryPoint> points) {
        return points.stream().filter(point -> point.getId() == 0 || applications.values().stream().anyMatch(app -> {
            var target = app.targets().get(selection.environment());
            return target != null && target.entryPointId() == point.getId() && target.profiles().contains(selection.profile());
        })).toList();
    }

    public Map<String, Object> deploymentIdentity(Selection selection, EntityRootEntryPoint point) {
        for (var entry : applications.entrySet()) {
            var app = entry.getValue();
            var target = app.targets().get(selection.environment());
            if (target == null || target.entryPointId() != point.getId()) continue;
            if (!target.profiles().contains(selection.profile()) || !Boolean.FALSE.equals(point.getDeleted()) || !app.schema().equals(point.getSchema().getId())
                    || app.siteId() != point.getSiteId() || !app.requestMode().equals(point.getRequestMode().name())
                    || !Objects.equals(target.origin(), point.getOrigin())) {
                throw new IllegalStateException("Deployment registration differs from the selected application manifest: " + entry.getKey());
            }
            return Map.of("environment", selection.environment(), "database", selection.deployment().database(),
                    "application", entry.getKey(), "entry_point_id", point.getId(), "schema", app.schema(),
                    "site_id", app.siteId(), "request_mode", app.requestMode());
        }
        throw new IllegalStateException("Entry point is absent from the selected application manifest: " + point.getId());
    }

    public void validate() {
        validate(this);
    }

    void validate(ApplicationRegistry links) {
        require(version == 1 && environments != null && !environments.isEmpty() && schemas != null && !schemas.isEmpty()
                && assets != null && applications != null && !applications.isEmpty(), "Invalid registry structure/version");
        var ports = new HashMap<Integer, String>();
        var profiles = new HashSet<String>();
        for (var entry : environments.entrySet()) {
            var name = entry.getKey(); var env = entry.getValue();
            require(key(name) && env != null && key(env.database()) && key(env.authoringProfile()), "Invalid environment " + name);
            require(profiles.add(env.authoringProfile()), "Duplicate profile " + env.authoringProfile());
            reserve(ports, env.authoringPort(), name + " authoring ROOT");
            require((env.runtimeProfile() == null) == (env.runtimePort() == null), "Runtime profile/port must be paired");
            if (env.runtimeProfile() != null) {
                require(key(env.runtimeProfile()) && profiles.add(env.runtimeProfile()), "Invalid/duplicate runtime profile");
                reserve(ports, env.runtimePort(), name + " runtime ROOT");
            }
            origin(env.rootOrigin());
            var numbers = new HashSet<Integer>();
            var origins = new HashSet<String>();
            if (env.rootOrigin() != null) origins.add(env.rootOrigin());
            for (var schema : schemas.entrySet()) {
                var definition = schema.getValue();
                require(definition != null && definition.targets() != null, "Invalid schema " + schema.getKey());
                if (!definition.targets().containsKey(name)) continue;
                var identity = new EntitySchema(); identity.setId(schema.getKey()); identity.setLocalNumber(definition.localNumber()); identity.validateIdentity();
                require(numbers.add(definition.localNumber()), "Duplicate schema localNumber in " + name);
                require(definition.name() != null && !definition.name().isBlank(), "Missing schema name");
                if (!(usesInstalledPlatform() && ".".equals(definition.sourcePath()))) sourcePath(definition.sourcePath());
                origin(definition.targets().get(name).authOrigin());
                if (definition.declareStorage()) require(definition.sourcePath().matches("solutions(?:\\.demo)?/[a-z0-9][a-z0-9_-]*")
                        || usesInstalledPlatform() && ".".equals(definition.sourcePath()), "Invalid solution storage declaration root");
                if (definition.primaryApplication() != null) {
                    var primary = applications.get(definition.primaryApplication());
                    require(primary != null && primary.targets().containsKey(name) && primary.schema().equals(schema.getKey())
                            && primary.actions().contains("start") && !List.of("dba","auth").contains(primary.requestMode()), "Invalid primaryApplication");
                }
                var authOrigin = definition.targets().get(name).authOrigin();
                require(authOrigin == null || links.applications.values().stream().anyMatch(app -> {
                    var target = app.targets().get(name);
                    return "auth".equals(app.requestMode()) && target != null && (authOrigin.equals(target.origin())
                            || authOrigin.equals("http://localhost:" + (target.entryPointId() + 1))
                            || authOrigin.equals("http://localhost:" + (target.entryPointId() + 2)));
                }), "authOrigin does not resolve to a declared auth application: " + schema.getKey());
            }
            for (var application : applications.entrySet()) {
                var id = application.getKey(); var app = application.getValue();
                require(key(id) && app != null && app.targets() != null, "Invalid application " + id);
                var target = app.targets().get(name);
                if (target == null) continue;
                require(schemas.containsKey(app.schema()) && schemas.get(app.schema()).targets().containsKey(name), "Application schema is absent: " + id);
                require(app.name() != null && !app.name().isBlank() && app.authoring() != null
                        && app.authoring().start() != null && app.authoring().publish() != null, "Missing application name/authoring flags");
                sourcePath(app.sourcePath());
                require(app.assets() != null, "Missing assets declaration: " + id); sourcePath(app.assets().publicDir());
                require(app.siteId() >= 1 && app.siteId() <= 7, "Invalid site: " + id);
                require(Set.of("www", "auth", "dba", "dev", "corp").contains(app.requestMode()), "Invalid requestMode: " + id);
                require(!Set.of("auth", "dba").contains(app.requestMode()) || app.siteId() == 1, "DBA/auth requires site 1");
                require(target.entryPointId() % 10 == 0 && target.entryPointId() <= 65530, "Entry point must be its base port");
                require(target.profiles() != null && target.profiles().contains(env.authoringProfile())
                    && target.profiles().size() == new HashSet<>(target.profiles()).size()
                    && target.profiles().stream().allMatch(profile -> profile.equals(env.authoringProfile()) || profile.equals(env.runtimeProfile())), "Invalid application profiles: " + id);
                require(app.actions() != null && app.actions().stream().allMatch(action -> Set.of("start", "publish").contains(action)), "Invalid application actions");
                require(app.groups() != null && app.groups().stream().allMatch(ApplicationRegistry::key), "Invalid groups");
                require(app.prepare() != null && app.prepare().isEmpty(), "No preparation tools are registered");
                if (app.requestMode().equals("dba")) require(target.profiles().size() == 1 && !app.actions().contains("publish"), "DBA is authoring-only");
                reserve(ports, target.entryPointId(), id + "/" + name);
                reserve(ports, target.entryPointId() + 1, id + "/" + name);
                if (!app.requestMode().equals("dba")) reserve(ports, target.entryPointId() + 2, id + "/" + name);
                origin(target.origin());
                if (target.origin() != null) require(origins.add(target.origin()), "Duplicate origin in " + name);
                if (app.assets().shared() != null) links.assetOrigin(name, app.assets().shared());
            }
        }
        schemas.forEach((name, schema) -> targets(name, schema.targets().keySet()));
        applications.forEach((name, app) -> targets(name, app.targets().keySet()));
        assets.forEach((name, asset) -> {
            require(key(name) && asset != null && asset.access() != null, "Invalid assets source");
            asset.access().keySet().forEach(environment -> {require(environments.containsKey(environment), "Unknown assets environment"); links.assetOrigin(environment, name);});
        });
    }

    private void targets(String key, Set<String> targets) {
        require(!targets.isEmpty() && environments.keySet().containsAll(targets), "Unknown/missing environment for " + key);
    }

    public String assetOrigin(String environment, String key) {
        var asset = assets.get(key);
        require(asset != null && asset.access() != null, "Unknown assets source " + key);
        var app = applications.get(asset.application());
        require(app != null && app.requestMode().equals("www"), "Assets requires a WWW application");
        var target = app.targets().get(environment); var access = asset.access().get(environment);
        require(target != null && access != null, "Missing assets target " + key + "/" + environment);
        return switch (access) {
            case "origin" -> { require(target.origin() != null, "Missing assets origin"); yield target.origin(); }
            case "proxy" -> "http://localhost:" + (target.entryPointId() + 1);
            case "bundle" -> "http://localhost:" + (target.entryPointId() + 2);
            default -> throw new IllegalStateException("Unknown assets access " + access);
        };
    }

    private static boolean key(String value) { return value != null && value.matches("[a-z][a-z0-9_.-]*"); }
    private static void sourcePath(String value) {
        require(value != null && !value.isBlank() && !value.contains("\\") && !value.contains(":") && !Path.of(value).isAbsolute()
            && Arrays.stream(value.split("/")).noneMatch(part -> part.equals("..") || part.equals(".")), "Invalid repository-relative path");
    }
    private static void origin(String value) { if (value != null) require(value.equals(HttpOrigin.normalize(value)), "Origin must be normalized: " + value); }
    private static void reserve(Map<Integer, String> ports, int port, String owner) {
        require(port >= 1024 && port <= 65535, "Invalid port " + port);
        var previous = ports.putIfAbsent(port, owner);
        require(previous == null, "Duplicate port " + port + ": " + previous + " / " + owner);
    }
    private static void require(boolean condition, String message) { if (!condition) throw new IllegalStateException(message); }
}
