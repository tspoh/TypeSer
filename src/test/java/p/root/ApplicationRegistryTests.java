package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import javax.sql.DataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.List;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

public class ApplicationRegistryTests {
    /** Synthetic topology only; no customer source, connection or credential is loaded. */
    public static String registryFixture() {
        return """
            {"version":1,"environments":{"dev":{"database":"fixture_dev","authoringProfile":"dev","authoringPort":5002,"runtimeProfile":null,"runtimePort":null,"rootOrigin":null},"prod":{"database":"fixture_prod","authoringProfile":"local_prod","authoringPort":5012,"runtimeProfile":"prod","runtimePort":5010,"rootOrigin":null},"qa":{"database":"fixture_qa","authoringProfile":"local_qa","authoringPort":5022,"runtimeProfile":"qa","runtimePort":5020,"rootOrigin":null}},"schemas":{"fixture_local":{"name":"Regression laboratory","sourcePath":"src/test/fixtures/source","localNumber":1,"targets":{"dev":{"authOrigin":"http://localhost:15111"}}},"fixture_a":{"name":"Synthetic topology fixture","sourcePath":"src/fixture/fixture_a","localNumber":4,"targets":{"dev":{"authOrigin":null},"prod":{"authOrigin":null},"qa":{"authOrigin":null}}},"fixture_b":{"name":"Synthetic topology fixture","sourcePath":"src/fixture/fixture_b","localNumber":2,"targets":{"dev":{"authOrigin":null},"prod":{"authOrigin":null},"qa":{"authOrigin":null}}}},"assets":{"fixture":{"application":"fixture_b.assets","access":{"dev":"bundle","prod":"origin","qa":"origin"}}},"applications":{"fixture_local.dba":{"name":"TypeSer dba","schema":"fixture_local","sourcePath":"src/test/fixtures/source/dba","siteId":1,"requestMode":"dba","authoring":{"start":true,"publish":false},"actions":["start"],"groups":["lab"],"prepare":[],"assets":{"publicDir":"src/test/fixtures/source/dba","shared":null},"targets":{"dev":{"entryPointId":15100,"origin":null,"profiles":["dev"]}}},"fixture_local.auth":{"name":"TypeSer auth","schema":"fixture_local","sourcePath":"src/auth","siteId":1,"requestMode":"auth","authoring":{"start":false,"publish":true},"actions":["start","publish"],"groups":["lab"],"prepare":[],"assets":{"publicDir":"src/auth","shared":null},"targets":{"dev":{"entryPointId":15110,"origin":null,"profiles":["dev"]}}},"fixture_local.test":{"name":"TypeSer test","schema":"fixture_local","sourcePath":"src/test/fixtures/source/runtime","siteId":1,"requestMode":"dev","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":["lab"],"prepare":[],"assets":{"publicDir":"src/test/fixtures/source/runtime","shared":null},"targets":{"dev":{"entryPointId":15120,"origin":null,"profiles":["dev"]}}},"fixture_local.site2":{"name":"TypeSer site2","schema":"fixture_local","sourcePath":"src/test/fixtures/source/secondary","siteId":2,"requestMode":"www","authoring":{"start":false,"publish":false},"actions":["start","publish"],"groups":["lab"],"prepare":[],"assets":{"publicDir":"src/test/fixtures/source/secondary","shared":null},"targets":{"dev":{"entryPointId":15130,"origin":null,"profiles":["dev"]}}},"fixture_a.dba":{"name":"Synthetic topology fixture","schema":"fixture_a","sourcePath":"src/fixture/fixture_a/dba","siteId":1,"requestMode":"dba","authoring":{"start":true,"publish":false},"actions":["start"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_a/dba","shared":null},"targets":{"dev":{"entryPointId":5400,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4400,"origin":null,"profiles":["local_prod"]},"qa":{"entryPointId":6400,"origin":null,"profiles":["local_qa"]}}},"fixture_a.api":{"name":"Synthetic topology fixture","schema":"fixture_a","sourcePath":"src/fixture/fixture_a/api","siteId":2,"requestMode":"corp","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_a/api","shared":null},"targets":{"dev":{"entryPointId":5430,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4430,"origin":"https://api.fixture-a.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6430,"origin":"https://qa-api.fixture-a.example.test","profiles":["local_qa","qa"]}}},"fixture_a.public":{"name":"Synthetic topology fixture","schema":"fixture_a","sourcePath":"src/fixture/fixture_a/public","siteId":1,"requestMode":"www","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_a/public","shared":null},"targets":{"dev":{"entryPointId":5420,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4420,"origin":"https://fixture.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6420,"origin":"https://qa-www.fixture.example.test","profiles":["local_qa","qa"]}}},"fixture_a.auth":{"name":"Synthetic topology fixture","schema":"fixture_a","sourcePath":"src/fixture/fixture_a/auth","siteId":1,"requestMode":"auth","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_a/auth","shared":null},"targets":{"dev":{"entryPointId":5490,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4490,"origin":"https://auth.fixture.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6490,"origin":"https://qa-auth.fixture.example.test","profiles":["local_qa","qa"]}}},"fixture_b.dba":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/dba","siteId":1,"requestMode":"dba","authoring":{"start":true,"publish":false},"actions":["start"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/dba","shared":"fixture"},"targets":{"dev":{"entryPointId":5200,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4200,"origin":null,"profiles":["local_prod"]},"qa":{"entryPointId":6200,"origin":null,"profiles":["local_qa"]}}},"fixture_b.operations":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/operations","siteId":2,"requestMode":"corp","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/operations","shared":"fixture"},"targets":{"dev":{"entryPointId":5210,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4210,"origin":"https://operations.fixture-b.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6210,"origin":"https://qa-operations.fixture-b.example.test","profiles":["local_qa","qa"]}}},"fixture_b.driver":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/driver","siteId":3,"requestMode":"corp","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/driver","shared":"fixture"},"targets":{"dev":{"entryPointId":5220,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4220,"origin":"https://driver.fixture-b.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6220,"origin":"https://qa-driver.fixture-b.example.test","profiles":["local_qa","qa"]}}},"fixture_b.admin":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/admin","siteId":4,"requestMode":"corp","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/admin","shared":"fixture"},"targets":{"dev":{"entryPointId":5230,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4230,"origin":"https://admin.fixture-b.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6230,"origin":"https://qa-admin.fixture-b.example.test","profiles":["local_qa","qa"]}}},"fixture_b.assets":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/assets","siteId":5,"requestMode":"www","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/assets","shared":null},"targets":{"dev":{"entryPointId":5270,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4270,"origin":"https://assets.fixture-b.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6270,"origin":"https://qa-assets.fixture-b.example.test","profiles":["local_qa","qa"]}}},"fixture_b.auth":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/auth","siteId":1,"requestMode":"auth","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/auth","shared":"fixture"},"targets":{"dev":{"entryPointId":5290,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4290,"origin":"https://auth.fixture-b.example.test","profiles":["local_prod","prod"]},"qa":{"entryPointId":6290,"origin":"https://qa-auth.fixture-b.example.test","profiles":["local_qa","qa"]}}},"fixture_b.audit":{"name":"Synthetic topology fixture","schema":"fixture_b","sourcePath":"src/fixture/fixture_b/audit","siteId":6,"requestMode":"corp","authoring":{"start":true,"publish":false},"actions":["start","publish"],"groups":[],"prepare":[],"assets":{"publicDir":"src/fixture/fixture_b/admin","shared":"fixture"},"targets":{"dev":{"entryPointId":5240,"origin":null,"profiles":["dev"]},"prod":{"entryPointId":4240,"origin":null,"profiles":["local_prod","prod"]},"qa":{"entryPointId":6240,"origin":null,"profiles":["local_qa","qa"]}}}}}
            """;
    }

    public static Path prepareSourceRoot(Path directory) throws java.io.IOException {
        Files.createDirectories(directory.resolve("common-resources"));
        Files.writeString(directory.resolve("pom.xml"), "<project/>");
        Files.writeString(directory.resolve("common-resources/typeser-demo-apps.json"), registryFixture());
        return directory.toRealPath();
    }

    /** A version-matched npm dependency and a separate, flat application under a test-owned directory. */
    public static Path preparePackageRoot(Path application) throws Exception {
        var platform = application.resolve("node_modules/typeser");
        Files.createDirectories(platform.resolve("src/sql/runtime"));
        try (var stamp = ApplicationRegistry.class.getResourceAsStream("/META-INF/typeser-package.version")) {
            if (stamp == null) throw new IllegalStateException("Missing Java package version");
            var version = new String(stamp.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8).trim();
            Files.writeString(platform.resolve("package.json"), new ObjectMapper().writeValueAsString(
                    java.util.Map.of("name", "typeser", "version", "99.0.0", "typeserHost", version)));
        }
        var registry = (ObjectNode) new ObjectMapper().readTree(registryFixture());
        registry.withObject("/schemas/fixture_b").put("sourcePath", ".").put("declareStorage", true);
        Files.writeString(application.resolve("typeser-apps.json"), registry.toString());
        return platform.toRealPath();
    }

    public static Path fixturePath() {
        try {
            var directory = Path.of(System.getProperty("typeser.project-root")).resolve(".local/java-registry-fixture");
            Files.createDirectories(directory);
            var file = directory.resolve("typeser-demo-apps.json");
            Files.writeString(file, registryFixture());
            return file;
        } catch (java.io.IOException error) { throw new java.io.UncheckedIOException(error); }
    }

    @Test void packagesTheBundledRegistryAtTheClasspathRoot() throws Exception {
        var source = ApplicationCatalog.bundledManifest(ApplicationRegistry.projectRoot());
        assertThat(ApplicationRegistry.class.getResource("/typeser-apps.json")).isNull();
        try (var resource = ApplicationRegistry.class.getResourceAsStream("/typeser-demo-apps.json")) {
            assertThat(resource).isNotNull();
            assertThat(resource.readAllBytes()).isEqualTo(Files.readAllBytes(source));
        }
    }

    private ApplicationRegistry registry() throws Exception {
        return ApplicationRegistry.parse(registryFixture());
    }

    private MockEnvironment environment(String... profiles) {
        var environment = new MockEnvironment().withProperty("r1.apps.file", fixturePath().toString());
        environment.setActiveProfiles(profiles);
        return environment;
    }

    private void rejects(Consumer<ObjectNode> change, String message) throws Exception {
        var tree = (ObjectNode) new ObjectMapper().readTree(registryFixture());
        change.accept(tree);
        assertThatThrownBy(() -> ApplicationRegistry.parse(tree.toString())).hasMessageContaining(message);
    }

    @Test void schemaNumbersCoverTwoDigitsAndRemainUniquePerEnvironment() throws Exception {
        var tree = (ObjectNode) new ObjectMapper().readTree(registryFixture());
        for (int number : List.of(9, 10, 99)) {
            tree.withObject("/schemas/fixture_a").put("localNumber", number);
            var parsed = ApplicationRegistry.parse(tree.toString());
            assertThat(parsed.schemas().get("fixture_a").localNumber()).isEqualTo(number);
            assertThat(parsed.applications().get("fixture_a.public").targets().get("dev").entryPointId()).isEqualTo(5420);
        }
        for (int number : List.of(0, 100)) {
            rejects(json -> json.withObject("/schemas/fixture_a").put("localNumber", number), "Schema local_number must be in 1..99");
        }
        rejects(json -> json.withObject("/schemas/fixture_a").put("localNumber", 2), "Duplicate schema localNumber");
    }

    @Test void selectsDistinctRootPortsAndRejectsMixedOrMissingDeploymentProfiles() throws Exception {
        var registry = registry();
        for (var expected : java.util.Map.of("dev",5002,"local_prod",5012,"local_qa",5022,"prod",5010,"qa",5020).entrySet()) {
            var environment = environment(expected.getKey());
            assertThat(registry.select(environment).port()).isEqualTo(expected.getValue());
            environment.setProperty("server.port", "9999");
            ApplicationRegistry.configureEnvironment(environment);
            assertThat(environment.getProperty("server.port", Integer.class)).isEqualTo(expected.getValue());
            var initProperty = "spring.datasource.hikari.connection-init-sql";
            var setEnvironment = "SET typeser.environment = '" + expected.getKey().replace("local_", "") + "';\nSET typeser.mcp_enabled = 'true';\n" + ApplicationRegistry.MESSAGE_LOCALE_SQL;
            assertThat(environment.getProperty(initProperty)).isEqualTo(setEnvironment);
            environment.setProperty(initProperty, "SET statement_timeout = 9000 -- existing setting");
            ApplicationRegistry.configureEnvironment(environment);
            assertThat(environment.getProperty(initProperty)).isEqualTo("SET statement_timeout = 9000 -- existing setting\n;\n" + setEnvironment);
            environment.setProperty("typeser.mcp.enabled", "false");
            ApplicationRegistry.configureEnvironment(environment);
            var setDisabled = "SET typeser.environment = '" + expected.getKey().replace("local_", "") + "';\nSET typeser.mcp_enabled = 'false';\n" + ApplicationRegistry.MESSAGE_LOCALE_SQL;
            assertThat(environment.getProperty(initProperty)).isEqualTo("SET statement_timeout = 9000 -- existing setting\n;\n" + setDisabled);
        }
        assertThatThrownBy(() -> registry.select(environment())).hasMessageContaining("exactly one");
        assertThatThrownBy(() -> registry.select(environment("local_prod", "local_qa"))).hasMessageContaining("exactly one");
        assertThat(registry.select(environment("local_qa", "metrics")).environment()).isEqualTo("qa");
    }

    @Test void resolvesMcpSettingFromSpringPropertyOrProjectManifestAndPreservesApplicationPropertiesInitSql() throws Exception {
        var root = Files.createTempDirectory("typeser-mcp-java-");
        var previousRoot = System.getProperty("typeser.project-root");
        try {
            prepareSourceRoot(root);
            Files.writeString(root.resolve("package.json"), "{\"name\":\"fixture\",\"typeser\":{\"mcp\":false}}\n");
            System.setProperty("typeser.project-root", root.toString());

            var env = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("spring.datasource.hikari.connection-init-sql", "SET application_name = 'operator_custom'");
            env.setActiveProfiles("dev");
            ApplicationRegistry.configureEnvironment(env);
            assertThat(ApplicationRegistry.mcpEnabled(env)).isFalse();
            assertThat(env.getProperty("spring.datasource.hikari.connection-init-sql")).isEqualTo(
                    "SET application_name = 'operator_custom'\n;\nSET typeser.environment = 'dev';\nSET typeser.mcp_enabled = 'false';\n"
                            + ApplicationRegistry.MESSAGE_LOCALE_SQL);

            // Matching Spring property agrees with package.json (MCP-R14).
            env.setProperty("typeser.mcp.enabled", "false");
            ApplicationRegistry.configureEnvironment(env);
            assertThat(ApplicationRegistry.mcpEnabled(env)).isFalse();

            // Conflicting Spring property without TYPESER_MCP_ENABLED fails fast (MCP-R14).
            env.setProperty("typeser.mcp.enabled", "true");
            assertThatThrownBy(() -> ApplicationRegistry.configureEnvironment(env))
                    .hasMessageContaining("Conflicting MCP setting")
                    .hasMessageContaining("TYPESER_MCP_ENABLED");

            // Shared TYPESER_MCP_ENABLED env var overrides both application.properties and package.json (MCP-R14).
            var sharedEnv = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("spring.datasource.hikari.connection-init-sql", "SET application_name = 'operator_custom'")
                    .withProperty("typeser.mcp.enabled", "false");
            sharedEnv.getPropertySources().addFirst(
                    new org.springframework.core.env.SystemEnvironmentPropertySource("systemEnvironment",
                            java.util.Map.of("TYPESER_MCP_ENABLED", "true")));
            sharedEnv.setActiveProfiles("dev");
            ApplicationRegistry.configureEnvironment(sharedEnv);
            assertThat(ApplicationRegistry.mcpEnabled(sharedEnv)).isTrue();
            assertThat(sharedEnv.getProperty("spring.datasource.hikari.connection-init-sql")).isEqualTo(
                    "SET application_name = 'operator_custom'\n;\nSET typeser.environment = 'dev';\nSET typeser.mcp_enabled = 'true';\n"
                            + ApplicationRegistry.MESSAGE_LOCALE_SQL);

            // Standalone deployment without package.json typeser.mcp accepts Spring typeser.mcp.enabled.
            Files.writeString(root.resolve("package.json"), "{\"name\":\"fixture\"}\n");
            var standalone = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("typeser.mcp.enabled", "false");
            standalone.setActiveProfiles("dev");
            ApplicationRegistry.configureEnvironment(standalone);
            assertThat(ApplicationRegistry.mcpEnabled(standalone)).isFalse();

            // Invalid boolean fails fast.
            standalone.setProperty("typeser.mcp.enabled", "maybe");
            assertThatThrownBy(() -> ApplicationRegistry.configureEnvironment(standalone)).hasMessageContaining("typeser.mcp.enabled");

            // MCP-R16: Spring placeholders with defaults, explicit env overrides, and invalid resolved values.
            Files.writeString(root.resolve("package.json"), "{\"name\":\"fixture\",\"typeser\":{\"mcp\":true}}\n");
            var placeholderDefault = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("typeser.mcp.enabled", "${REVIEW_OWNED_MCP_FLAG:true}");
            placeholderDefault.setActiveProfiles("dev");
            ApplicationRegistry.configureEnvironment(placeholderDefault);
            assertThat(ApplicationRegistry.mcpEnabled(placeholderDefault)).isTrue();

            var placeholderConflict = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("typeser.mcp.enabled", "${REVIEW_OWNED_MCP_FLAG:true}");
            placeholderConflict.getPropertySources().addFirst(
                    new org.springframework.core.env.SystemEnvironmentPropertySource("systemEnvironment",
                            java.util.Map.of("REVIEW_OWNED_MCP_FLAG", "false")));
            placeholderConflict.setActiveProfiles("dev");
            assertThatThrownBy(() -> ApplicationRegistry.configureEnvironment(placeholderConflict))
                    .hasMessageContaining("Conflicting MCP setting");

            var placeholderInvalid = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("typeser.mcp.enabled", "${REVIEW_OWNED_MCP_FLAG:not-a-bool}");
            placeholderInvalid.setActiveProfiles("dev");
            assertThatThrownBy(() -> ApplicationRegistry.configureEnvironment(placeholderInvalid))
                    .hasMessageContaining("Expected boolean typeser.mcp.enabled");

            var placeholderUnresolved = new MockEnvironment()
                    .withProperty("r1.apps.file", root.resolve("common-resources/typeser-demo-apps.json").toString())
                    .withProperty("typeser.mcp.enabled", "${REVIEW_MISSING_MCP_FLAG}");
            placeholderUnresolved.setActiveProfiles("dev");
            assertThatThrownBy(() -> ApplicationRegistry.configureEnvironment(placeholderUnresolved))
                    .hasMessageContaining("Expected boolean typeser.mcp.enabled");

            // Registry application mcp flag parses explicit true/null and recognizes upgraded 2.0.7 demo_typeser.integration (MCP-R12).
            var bundledJson = Files.readString(ApplicationCatalog.bundledManifest(Path.of(previousRoot)));
            var parsed = ApplicationRegistry.parse(bundledJson);
            assertThat(parsed.applications().get("demo_typeser.integration").mcp()).isTrue();
            assertThat(parsed.isMcpApplication("demo_typeser.integration")).isTrue();
            assertThat(parsed.isMcpApplication("demo_typeser.app")).isFalse();

            var legacyTree = (ObjectNode) new ObjectMapper().readTree(bundledJson);
            ((ObjectNode) legacyTree.at("/applications/demo_typeser.integration")).remove("mcp");
            var legacyParsed = ApplicationRegistry.parse(legacyTree.toString());
            assertThat(legacyParsed.applications().get("demo_typeser.integration").mcp()).isNull();
            assertThat(legacyParsed.isMcpApplication("demo_typeser.integration")).isTrue();

            ((ObjectNode) legacyTree.at("/applications/demo_typeser.integration")).put("mcp", false);
            var explicitOff = ApplicationRegistry.parse(legacyTree.toString());
            assertThat(explicitOff.isMcpApplication("demo_typeser.integration")).isFalse();
        } finally {
            if (previousRoot == null) System.clearProperty("typeser.project-root");
            else System.setProperty("typeser.project-root", previousRoot);
            try (var walk = Files.walk(root)) {
                walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
            }
        }
    }

    @Test void refusesCollisionsInvalidProfilesAndAmbiguousOrigins() throws Exception {
        rejects(tree -> ((ObjectNode) tree.at("/environments/qa")).put("authoringPort",5012), "Duplicate port");
        rejects(tree -> ((ObjectNode) tree.at("/applications/fixture_a.public/targets/qa")).put("entryPointId",4420), "Duplicate port");
        rejects(tree -> ((ObjectNode) tree.at("/environments/qa")).put("authoringProfile","local_prod"), "Duplicate profile");
        rejects(tree -> ((ObjectNode) tree.at("/applications/fixture_a.public/targets/qa")).putArray("profiles").add("local_prod"), "Invalid application profiles");
        rejects(tree -> ((ObjectNode) tree.at("/applications/fixture_a.dba/targets/qa")).putArray("profiles").add("local_qa").add("qa"), "DBA is authoring-only");
        rejects(tree -> ((ObjectNode) tree.at("/applications/fixture_a.api/targets/qa")).put("origin","https://qa-www.fixture.example.test"), "Duplicate origin");
        rejects(tree -> ((ObjectNode) tree.at("/applications/fixture_a.public")).put("sourcePath","../outside"), "repository-relative");
        rejects(tree -> ((ObjectNode) tree.at("/applications/fixture_b.assets/targets/qa")).putNull("origin"), "Missing assets origin");
        rejects(tree -> ((ObjectNode) tree.at("/schemas/fixture_a/targets/qa")).put("authOrigin","https://unknown.example"), "declared auth application");
        assertThatThrownBy(() -> ApplicationRegistry.parse("{\"version\":1,\"version\":1}")).hasMessageContaining("Duplicate field");
    }

    @Test void authoringRegistersAllEnvironmentEntriesButRuntimeDoesNotExposeDba() throws Exception {
        var registry = registry();
        var authoring = registry.select(environment("local_qa"));
        var runtime = registry.select(environment("qa"));
        var input = ApplicationRegistryInstaller.input(registry, authoring);
        assertThat(input.database()).isEqualTo("fixture_qa");
        assertThat(input.permittedInsertSchemaIds()).containsExactlyElementsOf(input.requiredSchemaIds());
        assertThat(input.permittedInsertEntryIds()).containsExactlyElementsOf(input.requiredEntryIds());
        assertThat(input.expectedEntries()).extracting(ApplicationRegistryInstaller.EntryRow::id).contains(0,6400,6420,6430).doesNotContain(4400,4420,4430);
        assertThat(ApplicationRegistryInstaller.input(registry, runtime).permittedInsertSchemaIds()).isEmpty();
        assertThat(ApplicationRegistryInstaller.input(registry, runtime).permittedInsertEntryIds()).isEmpty();
        var dba = point(registry, "fixture_a.dba", "qa");
        var site = point(registry, "fixture_a.public", "qa");
        assertThat(registry.selectRoutes(authoring,List.of(dba,site))).containsExactly(dba,site);
        assertThat(registry.selectRoutes(runtime,List.of(dba,site))).containsExactly(site);
        assertThat(registry.deploymentIdentity(authoring,site)).containsEntry("database","fixture_qa").containsEntry("application","fixture_a.public");
        site.setSiteId((byte)2);
        assertThatThrownBy(() -> registry.deploymentIdentity(authoring,site)).hasMessageContaining("differs");
        site.setSiteId((byte)1); site.setOrigin("https://wrong.example");
        assertThatThrownBy(() -> registry.deploymentIdentity(authoring,site)).hasMessageContaining("differs");
        site.setOrigin(registry.applications().get("fixture_a.public").targets().get("qa").origin()); site.setDeleted(true);
        assertThatThrownBy(() -> registry.deploymentIdentity(authoring,site)).hasMessageContaining("differs");
    }

    @Test void registryTransactionRollsBackIfPostgresRejectsExistingRegistration() throws Exception {
        var registry = registry();
        var source = mock(DataSource.class); var connection = mock(Connection.class);
        var statement = mock(Statement.class); var parameter = mock(PreparedStatement.class);
        when(source.getConnection()).thenReturn(connection); when(connection.getAutoCommit()).thenReturn(true);
        when(connection.createStatement()).thenReturn(statement); when(connection.prepareStatement(anyString())).thenReturn(parameter);
        when(statement.execute(startsWith("-- Input"))).thenThrow(new java.sql.SQLException("Registry database mismatch"));
        assertThatThrownBy(() -> ApplicationRegistryInstaller.synchronize(source,registry,registry.select(environment("local_qa"))))
                .hasMessageContaining("Registry database mismatch");
        verify(connection).rollback(); verify(connection,never()).commit();
        verify(parameter).setString(eq(1),contains("\"database\":\"fixture_qa\""));
        verify(connection).setAutoCommit(true);
    }

    @Test void registryCommitsOnlyAfterValidationSqlCompletes() throws Exception {
        var registry = registry();
        var source = mock(DataSource.class); var connection = mock(Connection.class);
        var statement = mock(Statement.class); var parameter = mock(PreparedStatement.class);
        when(source.getConnection()).thenReturn(connection); when(connection.getAutoCommit()).thenReturn(true);
        when(connection.createStatement()).thenReturn(statement); when(connection.prepareStatement(anyString())).thenReturn(parameter);
        ApplicationRegistryInstaller.synchronize(source,registry,registry.select(environment("dev")));
        var sequence = inOrder(connection,statement,parameter);
        sequence.verify(connection).setAutoCommit(false);
        sequence.verify(statement).execute(startsWith("CREATE TEMP TABLE"));
        sequence.verify(parameter).executeUpdate();
        sequence.verify(statement).execute(startsWith("-- Input"));
        sequence.verify(connection).commit();
        verify(connection,never()).rollback();
    }

    @Test void deploymentEndpointsExposeActualDatabaseAndRegisteredIdentityOnlyAfterTokenCheck() throws Exception {
        var controller = new ControllerDeploy();
        controller.deploySecret = "registry-test-token";
        controller.jdbcTemplate = mock(org.springframework.jdbc.core.JdbcTemplate.class);
        controller.entryPointRepository = mock(EntityRootEntryPointRepo.class);
        controller.appCtx = mock(p.App.AppCtx.class);
        var context = mock(org.springframework.context.ConfigurableApplicationContext.class);
        when(controller.appCtx.getSpringContext()).thenReturn(context);
        when(context.getEnvironment()).thenReturn(environment("dev"));
        when(controller.jdbcTemplate.queryForObject("select current_database()", String.class)).thenReturn("actual_database");
        var root = new EntityRootEntryPoint(); root.setId(0);
        assertThatThrownBy(() -> controller.environment(root,"wrong-token")).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        verifyNoInteractions(controller.jdbcTemplate,controller.entryPointRepository);
        var host = (java.util.Map<?,?>) controller.environment(root,"registry-test-token");
        assertThat(host.get("environment")).isEqualTo("dev");
        assertThat(host.get("database")).isEqualTo("actual_database");
        assertThat(host.get("profile")).isEqualTo("dev");
        assertThat(host.get("port")).isEqualTo(5002);
        var auth = point(registry(),"fixture_local.auth","dev");
        when(controller.entryPointRepository.findById(auth.getId())).thenReturn(java.util.Optional.of(auth));
        var state = (java.util.Map<?,?>) controller.deploymentState(root,auth.getId(),"registry-test-token");
        assertThat(state.get("application")).isEqualTo("fixture_local.auth");
        assertThat(state.get("database")).isEqualTo("actual_database");
        assertThat(state.get("request_mode")).isEqualTo("auth");
        assertThat(state.get("pg_version")).isEqualTo("0");
        assertThat(state.get("public_main")).isEqualTo(false);
    }

    private EntityRootEntryPoint point(ApplicationRegistry registry, String key, String environment) {
        var app = registry.applications().get(key); var target = app.targets().get(environment);
        var schema = new EntitySchema(); schema.setId(app.schema()); schema.setLocalNumber(registry.schemas().get(app.schema()).localNumber());
        var point = new EntityRootEntryPoint(); point.setId(target.entryPointId()); point.setSchema(schema); point.setDeleted(false);
        point.setSiteId((byte)app.siteId()); point.setRequestMode(Enums.RequestMode.valueOf(app.requestMode())); point.setOrigin(target.origin());
        return point;
    }

    @Test void selectedRegistryUsesFullExpectedInputAndOnlyThePermittedInsertSubset()throws Exception{
        var registry=registry();var all=ApplicationRegistryInstaller.input(registry,registry.select(environment("dev")));
        var ids=all.expectedEntries().stream().filter(row->row.id()==0||"fixture_a".equals(row.schema())).map(ApplicationRegistryInstaller.EntryRow::id).toList();
        var selected=new ApplicationRegistryInstaller.Input(1,"custom_selected",all.expectedSchemas(),all.expectedEntries(),List.of("fixture_a"),ids,List.of("fixture_a"),ids);
        var source=mock(DataSource.class);var connection=mock(Connection.class);var statement=mock(Statement.class);var parameter=mock(PreparedStatement.class);
        when(source.getConnection()).thenReturn(connection);when(connection.getAutoCommit()).thenReturn(true);when(connection.createStatement()).thenReturn(statement);when(connection.prepareStatement(anyString())).thenReturn(parameter);
        var guards=new java.util.concurrent.atomic.AtomicInteger();
        ApplicationRegistryInstaller.synchronize(source,selected,guards::incrementAndGet);
        var payload=org.mockito.ArgumentCaptor.forClass(String.class);verify(parameter).setString(eq(1),payload.capture());
        var tree=new ObjectMapper().readTree(payload.getValue());
        assertThat(tree.get("database").textValue()).isEqualTo("custom_selected");
        assertThat(tree.get("expectedSchemas").size()).isEqualTo(all.expectedSchemas().size());assertThat(tree.get("expectedEntries").size()).isEqualTo(all.expectedEntries().size());
        assertThat(tree.get("permittedInsertSchemaIds").toString()).isEqualTo("[\"fixture_a\"]");
        assertThat(tree.get("requiredSchemaIds").toString()).isEqualTo("[\"fixture_a\"]");
        assertThat(guards).hasValue(2);var order=inOrder(connection,statement,parameter);
        order.verify(connection).setAutoCommit(false);order.verify(statement).execute(startsWith("CREATE TEMP TABLE"));
        order.verify(parameter).executeUpdate();order.verify(statement).execute(startsWith("-- Input"));order.verify(connection).commit();order.verify(connection).close();
        verify(connection,never()).rollback();verify(connection,never()).setAutoCommit(true);verify(source,times(1)).getConnection();
    }
    @Test void selectedRegistryStopsAfterAnyUnconfirmedOwnerOrCleanupFailureWithoutRetry()throws Exception{
        for(var kind:List.of("sql","guard","commit","rollback","close")){
            var registry=registry();var input=ApplicationRegistryInstaller.input(registry,registry.select(environment("dev")));
            var source=mock(DataSource.class);var connection=mock(Connection.class);var statement=mock(Statement.class);var parameter=mock(PreparedStatement.class);
            when(source.getConnection()).thenReturn(connection);when(connection.getAutoCommit()).thenReturn(true);when(connection.createStatement()).thenReturn(statement);when(connection.prepareStatement(anyString())).thenReturn(parameter);
            var checks=new java.util.concurrent.atomic.AtomicInteger();
            if(List.of("sql","rollback").contains(kind))when(statement.execute(startsWith("-- Input"))).thenThrow(new java.sql.SQLException("SYNTHETIC-SECRET","08006"));
            if(kind.equals("commit"))doThrow(new java.sql.SQLException("SYNTHETIC-SECRET","08006")).when(connection).commit();
            if(kind.equals("rollback"))doThrow(new java.sql.SQLException("SYNTHETIC-SECRET","08006")).when(connection).rollback();
            if(kind.equals("close"))doThrow(new java.sql.SQLException("SYNTHETIC-SECRET","08006")).when(connection).close();
            Runnable guard=()->{if(checks.incrementAndGet()==2&&kind.equals("guard"))throw new ExistingDatabasePreflight.Refusal("bootstrap_inputs_changed");};
            var failure=catchThrowable(()->ApplicationRegistryInstaller.synchronize(source,input,guard));
            assertThat(failure).isNotNull();if(List.of("rollback","close").contains(kind))assertThat(failure).hasMessage("cleanup_unconfirmed").hasNoCause();
            verify(source,times(1)).getConnection();verify(connection,times(1)).close();verify(connection,never()).setAutoCommit(true);
            verify(connection,atMostOnce()).commit();if(!kind.equals("close"))verify(connection).rollback();
        }
    }
    @Test void selectedRegistryRequiresItsSourceGuardBeforeAnyConnection()throws Exception{
        var registry=registry();var input=ApplicationRegistryInstaller.input(registry,registry.select(environment("dev")));var source=mock(DataSource.class);
        assertThatThrownBy(()->ApplicationRegistryInstaller.synchronize(source,input,null)).isInstanceOf(NullPointerException.class);verifyNoInteractions(source);
        assertThatThrownBy(()->ApplicationRegistryInstaller.synchronize(source,input,()->{throw new ExistingDatabasePreflight.Refusal("bootstrap_inputs_changed");})).hasMessage("bootstrap_inputs_changed");verifyNoInteractions(source);
    }

    @Test void mcpResolveEntryEvaluatesRealSpringConfigDataForProfile() throws Exception {
        var root = Files.createTempDirectory("typeser-mcp-resolve-entry");
        try {
            // MCP-R24: spring.profiles.include=common must be ordered before active dev.
            Files.writeString(root.resolve("package.json"), "{\"name\":\"resolve\",\"typeser\":{\"mcp\":true}}\n");
            Files.writeString(root.resolve("application.properties"), "spring.profiles.include=common\n");
            Files.writeString(root.resolve("application-common.properties"), "typeser.mcp.enabled=false\n");
            Files.writeString(root.resolve("application-dev.properties"), "typeser.mcp.enabled=true\n");
            var props = new java.util.Properties();
            props.setProperty("typeser.project-root", root.toString());
            props.setProperty("spring.profiles.active", "dev");
            var buf = new java.io.ByteArrayOutputStream();
            int code = McpResolveEntry.run(props, root, new java.io.PrintStream(buf, true, java.nio.charset.StandardCharsets.UTF_8));
            assertThat(code).isEqualTo(0);
            assertThat(buf.toString(java.nio.charset.StandardCharsets.UTF_8))
                    .contains(McpResolveEntry.PREFIX + "{\"ok\":true,\"mcpEnabled\":true}");

            // MCP-R25: profile-specific variant of explicitly imported shared.properties overrides base shared.properties.
            Files.delete(root.resolve("application-common.properties"));
            Files.delete(root.resolve("application-dev.properties"));
            Files.writeString(root.resolve("application.properties"),
                    "spring.config.import=shared.properties\ntypeser.mcp.enabled=${review.feature.mcp}\n");
            Files.writeString(root.resolve("shared.properties"), "review.feature.mcp=false\n");
            Files.writeString(root.resolve("shared-dev.properties"), "review.feature.mcp=true\n");
            var buf2 = new java.io.ByteArrayOutputStream();
            int code2 = McpResolveEntry.run(props, root, new java.io.PrintStream(buf2, true, java.nio.charset.StandardCharsets.UTF_8));
            assertThat(code2).isEqualTo(0);
            assertThat(buf2.toString(java.nio.charset.StandardCharsets.UTF_8))
                    .contains(McpResolveEntry.PREFIX + "{\"ok\":true,\"mcpEnabled\":true}");

            // Active qa without shared-qa.properties uses base shared.properties=false -> conflict with manifest true.
            props.setProperty("spring.profiles.active", "qa");
            var buf3 = new java.io.ByteArrayOutputStream();
            int code3 = McpResolveEntry.run(props, root, new java.io.PrintStream(buf3, true, java.nio.charset.StandardCharsets.UTF_8));
            assertThat(code3).isEqualTo(1);
            assertThat(buf3.toString(java.nio.charset.StandardCharsets.UTF_8))
                    .contains(McpResolveEntry.PREFIX + "{\"ok\":false,\"error\":")
                    .contains("Conflicting MCP setting");
        } finally {
            try (var walk = Files.walk(root)) {
                walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
            }
        }
    }

}

