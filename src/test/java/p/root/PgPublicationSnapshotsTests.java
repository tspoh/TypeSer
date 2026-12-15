package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.*;

class PgPublicationSnapshotsTests {
    @TempDir Path root;

    @BeforeEach void sources() throws Exception {
        Files.createDirectories(root.resolve("common-resources"));
        Files.writeString(root.resolve("common-resources/typeser-demo-apps.json"), ApplicationRegistryTests.registryFixture());
        for (var source : PgSnapshotText.generatorSources()) {
            assertThat(Path.of(source)).isRegularFile();
            var file = root.resolve(source);
            Files.createDirectories(file.getParent());
            Files.writeString(file, "test generator source: " + source);
        }
        sql("SELECT 'platform one';\n");
    }

    @Test void legacyPublicationIndexIsReadUntilTheNextSuccessfulWrite() throws Exception {
        publish("dev", "fixture_b", "legacy");
        var current = root.resolve(".local/pg-publications.json");
        var legacy = root.resolve(".local/r1-pg.json");
        Files.move(current, legacy);
        var oldContents = Files.readString(legacy);
        publish("dev", "fixture_a", "next");
        assertThat(new ObjectMapper().readTree(Files.readString(current)).at("/publications/dev").size()).isEqualTo(2);
        assertThat(Files.readString(legacy)).isEqualTo(oldContents);
        Files.writeString(legacy, "invalid legacy content that must be ignored");
        publish("dev", "fixture_b", "after-upgrade");
    }

    @Test void installedVersionOwnsRuntimeSqlAndGeneratorWhileTheApplicationOwnsStorage() throws Exception {
        var platform = ApplicationRegistryTests.preparePackageRoot(root);
        var runtime = platform.resolve("src/sql/runtime");
        Files.writeString(runtime.resolve("0200-second.sql"), "second");
        Files.writeString(runtime.resolve("0100-first.sql"), "first");
        for (var source : PgSnapshotText.generatorSources()) {
            var target = platform.resolve(source);
            Files.createDirectories(target.getParent());
            Files.copy(root.resolve(source), target);
        }
        var expectedHash = PgSnapshotText.generatorHash(root);
        var applicationSource = root.resolve(PgSnapshotText.generatorSources().getFirst());
        Files.writeString(applicationSource, "user copy with different contents");
        var previous = System.setProperty("typeser.platform-root", platform.toString());
        try {
            assertThat(PgRuntimeInstaller.readScripts(root)).extracting(PgRuntimeInstaller.SqlScript::sql)
                    .containsExactly("first", "second");
            assertThat(PgSnapshotText.generatorHash(root)).isEqualTo(expectedHash);
            var registrationSql = platform.resolve("src/sql/bootstrap/0200-register-applications.sql");
            Files.createDirectories(registrationSql.getParent());
            Files.writeString(registrationSql, "select 'npm SQL patch'");
            // Installed SQL follows the platform package even when the host version stays fixed.
            var priorRoot = System.setProperty("typeser.project-root", root.toString());
            try (var input = ApplicationRegistryInstaller.registrationSql()) {
                assertThat(new String(input.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)).isEqualTo("select 'npm SQL patch'");
            } finally {
                if (priorRoot == null) System.clearProperty("typeser.project-root");
                else System.setProperty("typeser.project-root", priorRoot);
            }
            var schema = new ApplicationCatalog(root).combined().registry().schemas().get("fixture_b");
            assertThat(schema.declareStorage()).isTrue();
            var storage = root.resolve(schema.storageDeclarationsSql());
            Files.createDirectories(root.resolve("sql"));
            Files.writeString(root.resolve("sql/0100-storage.sql"), "application SQL");
            assertThat(storage).isEqualTo(storage.toRealPath());
            assertThat(Files.readString(storage)).isEqualTo("application SQL");
            Files.writeString(platform.resolve("package.json"), "{\"name\":\"typeser\",\"version\":\"99.0.0\",\"typeserHost\":\"0.0.1\"}");
            assertThatThrownBy(() -> PgRuntimeInstaller.readScripts(root)).hasMessageContaining("versions differ");
        } finally {
            if (previous == null) System.clearProperty("typeser.platform-root");
            else System.setProperty("typeser.platform-root", previous);
        }
    }

    @Test void canonicalTextSortsKeysButPreservesSqlAndOrderedCommands() throws Exception {
        var left = new LinkedHashMap<String, Object>();
        left.put("z", 12); left.put("sql", "-- comment\nSELECT 'quoted';\n"); left.put("commands", List.of(2, 1));
        var right = new LinkedHashMap<String, Object>();
        right.put("commands", List.of(2, 1)); right.put("sql", left.get("sql")); right.put("z", 12);
        var text = PgSnapshotText.configuration(left);
        assertThat(text).isEqualTo(PgSnapshotText.configuration(right)).contains("-- comment\nSELECT 'quoted';\n");
        right.put("commands", List.of(1, 2));
        assertThat(PgSnapshotText.configuration(right)).isNotEqualTo(text);
        right.put("commands", List.of(2, 1)); right.put("sql", "SELECT 'quoted';\n");
        assertThat(PgSnapshotText.configuration(right)).isNotEqualTo(text);
    }

    @Test void statusAloneDoesNotInventAPublication() throws Exception {
        var state = store("dev").status().configurations().get(2).get("dev");
        assertThat(state.available()).isFalse();
        assertThat(state.platformDiffers()).isNull();
        assertThat(root.resolve(".local/pg-publications.json")).doesNotExist();
    }
    @Test void readOnlyReconciliationChecksCanonicalPayloadSourcesAndPendingWithoutInvalidatingFiles() throws Exception {
        var store=store("dev");var point=point("dev","fixture_b");var source=root.resolve("src/fixture/fixture_b/md.tsx");Files.createDirectories(source.getParent());Files.writeString(source,"fixture metadata source");
        var payload=Map.of("schema_name","fixture_b","value","first");PgPublicationSnapshots.CanonicalSnapshot canonical;
        var manifest=store.configurationSources(point);
        try(var prepared=store.prepare(point,"fixture_dev",payload)){canonical=prepared.evidence();prepared.committing();prepared.committed();}
        var witness=new PublicationReadiness.Witness("id",new PublicationReadiness.Facts("100","200","fixture_b","1","admin","admin",1),canonical,manifest);
        var before=savedFiles(5201);var index=Files.readString(root.resolve(".local/pg-publications.json"));
        assertThat(store.<Boolean>inspect(witness,point,payload,match->match)).isTrue();
        assertThat(store.<Boolean>inspect(witness,point,Map.of("schema_name","fixture_b","value","changed"),match->match)).isFalse();
        Files.writeString(source,"edited metadata");assertThat(store.<Boolean>inspect(witness,point,payload,match->match)).isFalse();Files.writeString(source,"fixture metadata source");
        Files.writeString(root.resolve(PgSnapshotText.generatorSources().getFirst()),"edited generator");assertThat(store.<Boolean>inspect(witness,point,payload,match->match)).isFalse();
        assertThat(savedFiles(5201)).isEqualTo(before);assertThat(Files.readString(root.resolve(".local/pg-publications.json"))).isEqualTo(index);
    }

    @Test void typedQueryAndPublicationOwnersInvalidateGeneratorEvidence() throws Exception {
        var styles = root.resolve("src/platform/configurator/root-layout.module.css");
        Files.writeString(styles, ".root { display: grid; }");
        var beforeStyleEdit = PgSnapshotText.generatorHash(root);
        Files.writeString(styles, ".root { display: block; }");
        assertThat(PgSnapshotText.generatorHash(root)).isEqualTo(beforeStyleEdit);

        for (var source : List.of("src/platform/query/query-metadata.tsx", "src/java/p/root/CServicePgDba.java",
                "src/platform/configurator/site-policy.ts", "src/platform/core/format.ts",
                "src/platform/core/utils.ts", "src/platform/query/dynamic-view.ts",
                "src/platform/query/dynamic-view-settings-context.ts")) {
            assertThat(PgSnapshotText.generatorSources()).contains(source);
            var before = PgSnapshotText.generatorHash(root);
            Files.writeString(root.resolve(source), "changed owning source: " + source);
            assertThat(PgSnapshotText.generatorHash(root)).isNotEqualTo(before);
        }
    }

    @Test void rollbackDoesNotPublishAndCapturedScriptsMatchSnapshot() throws Exception {
        var store = store("dev");
        try (var prepared = prepare(store, "dev", "fixture_b", "first")) {
            sql("SELECT 'edited while saving';\n");
            assertThat(prepared.scripts().getFirst().sql()).isEqualTo("SELECT 'platform one';\n");
            prepared.rolledBack();
        }
        assertThat(root.resolve(".local/pg-publications.json")).doesNotExist();
        assertThat(store.status().configurations().get(2).get("dev").available()).isFalse();
        try (var files = Files.list(root.resolve(".local/build/5201-pg"))) { assertThat(files.toList()).isEmpty(); }
    }

    @Test void comparesPlatformGloballyAndConfigurationOnlyWithinSameIdentity() throws Exception {
        publish("dev", "fixture_b", "first"); publish("dev", "fixture_a", "different config");
        publish("qa", "fixture_b", "first"); publish("prod", "fixture_b", "changed config");
        var state = store("dev").status();
        assertThat(state.configurations().get(2).get("qa").configurationDiffers()).isFalse();
        assertThat(state.configurations().get(2).get("prod").configurationDiffers()).isTrue();
        assertThat(state.configurations().get(2).get("prod").platformDiffers()).isFalse();
        sql("SELECT 'platform two';\n");
        publish("dev", "fixture_a", "different config");
        state = store("dev").status();
        assertThat(state.configurations().get(2).get("dev").platformDiffers()).isTrue();
        assertThat(state.configurations().get(4).get("dev").platformDiffers()).isFalse();
        assertThat(state.configurations().get(4).get("dev").platformChangedFromFirstDev()).isTrue();
        assertThat(state.configurations().get(2).get("qa").platformDiffers()).isTrue();
        assertThat(state.configurations().get(2).get("qa").configurationDiffers()).isFalse();
        var persisted = new ObjectMapper().readTree(Files.readString(root.resolve(".local/pg-publications.json")));
        assertThat(persisted.at("/comparisons/configurations/2/qa/platformDiffers").booleanValue()).isTrue();
    }

    @Test void generatorEditDeletesAllDevHistoryButPreservesQaAndProdBytes() throws Exception {
        publish("dev", "fixture_b", "first"); publish("dev", "fixture_b", "second"); publish("dev", "fixture_a", "first");
        publish("qa", "fixture_b", "first"); publish("prod", "fixture_b", "second");
        var qa = savedFiles(6201); var prod = savedFiles(4201);
        Files.writeString(root.resolve("src/platform/core/format.ts"), "changed SQL number format");
        var state = store("dev").status();
        assertThat(state.configurations().get(2).get("dev").generatorInvalidated()).isTrue();
        assertThat(state.configurations().get(2).get("qa").available()).isTrue();
        assertThat(state.configurations().get(2).get("qa").platformDiffers()).isNull();
        assertThat(savedFiles(5201)).isEmpty(); assertThat(savedFiles(5401)).isEmpty();
        assertThat(savedFiles(6201)).isEqualTo(qa); assertThat(savedFiles(4201)).isEqualTo(prod);
        publish("dev", "fixture_b", "first");
        state = store("dev").status();
        assertThat(state.configurations().get(2).get("qa").configurationDiffers()).isFalse();
        assertThat(state.configurations().get(2).get("dev").platformChangedFromFirstDev()).isFalse();
    }

    @Test void unknownCommitStaysUnavailableAcrossFailedRetryAndSuccessfulSaveRepairsIt() throws Exception {
        publish("dev", "fixture_b", "first");
        var store = store("dev");
        try (var prepared = prepare(store, "dev", "fixture_b", "unknown")) {
            prepared.committing(); prepared.rolledBack(); // Rollback cannot resolve an already attempted COMMIT.
        }
        var marker = Files.readString(root.resolve(".local/build/5201-pg/pending.json"));
        try (var prepared = prepare(store, "dev", "fixture_b", "failed retry")) { prepared.rolledBack(); }
        assertThat(Files.readString(root.resolve(".local/build/5201-pg/pending.json"))).isEqualTo(marker);
        assertThat(store.status().configurations().get(2).get("dev").publicationPending()).isTrue();
        assertThat(store.status().configurations().get(2).get("dev").available()).isFalse();
        publish("dev", "fixture_b", "resolved");
        assertThat(store.status().configurations().get(2).get("dev").available()).isTrue();
    }

    @Test void indexWriteFailureKeepsCommittedEvidenceAndPendingMarker() throws Exception {
        var store = store("dev");
        try (var prepared = prepare(store, "dev", "fixture_b", "first")) {
            prepared.committing();
            Files.createDirectory(root.resolve(".local/pg-publications.json"));
            Files.writeString(root.resolve(".local/pg-publications.json/block"), "cannot replace nonempty directory");
            assertThatThrownBy(prepared::committed).isInstanceOf(java.io.IOException.class);
        }
        assertThat(root.resolve(".local/build/5201-pg/pending.json")).isRegularFile();
        assertThat(savedFiles(5201)).hasSize(3);
    }

    @ParameterizedTest @ValueSource(ints={7,10,99})
    void standaloneAuthoringUsesDeploymentIdsAndKeepsCheckoutEvidenceSeparate(int number) throws Exception {
        publish("dev", "fixture_b", "original");
        var devEvidence = savedFiles(5201);
        var manifest = root.resolve("deployment.json");
        var json = new ObjectMapper().readTree(ApplicationRegistryTests.registryFixture());
        json.withObject("/schemas/fixture_b").put("localNumber", number);
        Files.writeString(manifest, json.toString());
        var env = new MockEnvironment().withProperty("r1.apps.file", manifest.toString());
        env.setActiveProfiles("local_qa");
        var store = new PgPublicationSnapshots(root, env);
        var point = point("qa", "fixture_b");
        var db = registry().environments().get("qa").database();
        assertThatThrownBy(() -> store.prepare(point, "other", Map.of())).hasMessageContaining("database/profile mismatch");
        try (var prepared = store.prepare(point, db, Map.of("value","published"))) {
            assertThat(prepared.evidence().configurationId()).isEqualTo(number);
            assertThat(prepared.evidence().port()).isEqualTo(6201);
            prepared.committing();
            prepared.committed();
        }
        assertThat(new PgPublicationSnapshots(root, env).status().configurations().get(number).get("qa").available()).isTrue();
        assertThat(store("dev").status().configurations().get(2).get("qa").available()).isFalse();
        assertThat(savedFiles(5201)).isEqualTo(devEvidence);
    }

    @Test void wrongDatabaseCannotStageOrPublish() throws Exception {
        assertThatThrownBy(() -> store("dev").prepare(point("dev", "fixture_b"), "fixture_qa", Map.of()))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("database/profile mismatch");
        assertThat(root.resolve(".local/build")).doesNotExist();
    }

    @Test void editedSnapshotIsAnErrorRatherThanFalseEquality() throws Exception {
        publish("dev", "fixture_b", "first");
        try (var paths = Files.walk(root.resolve(".local/build/5201-pg"))) {
            Files.writeString(paths.filter(p -> p.getFileName().toString().equals("platform.sql")).findFirst().orElseThrow(), "tampered");
        }
        assertThatThrownBy(() -> store("dev").status()).hasMessageContaining("contents changed");
    }

    @Test void managedUseCannotConstructAnUnboundLegacySnapshotOwner(){
        var environment=new MockEnvironment().withProperty("typeser.launcher.managed","true");environment.setActiveProfiles("dev");
        assertThatThrownBy(()->new PgPublicationSnapshots(root,environment)).hasMessage("selected_source_admission_required");
        assertThat(root.resolve(".local/runtime")).doesNotExist();
    }

    @Test void directLegacyScriptNameAndExactCrLfRemainUnchanged()throws Exception{
        sql("SELECT 'direct';\r\n");try(var prepared=prepare(store("dev"),"dev","fixture_b","direct")){
            assertThat(prepared.scripts()).containsExactly(new PgRuntimeInstaller.SqlScript("1-test.sql","SELECT 'direct';\r\n"));
        }
    }

    @Test void oneHostPublishesBothManifestsAndKeepsTheirExistingEvidence() throws Exception {
        var mapper = new ObjectMapper();
        var fixture = (com.fasterxml.jackson.databind.node.ObjectNode)mapper.readTree(root.resolve("common-resources/typeser-demo-apps.json").toFile());
        var fragment = mapper.createObjectNode();
        fragment.put("version",1);
        fragment.set("environments",fixture.get("environments").deepCopy());
        var schema = fragment.putObject("schemas").putObject("custom_b");
        schema.put("name","Private example").put("sourcePath","solutions/example").put("localNumber",7);
        var schemaTargets = schema.putObject("targets");
        fragment.putObject("assets");
        var app = (com.fasterxml.jackson.databind.node.ObjectNode)fixture.at("/applications/fixture_b.dba").deepCopy();
        app.put("schema","custom_b");
        var appTargets = app.putObject("targets");
        var ports = Map.of("dev",25400,"qa",26400,"prod",27400);
        for (var entry : ports.entrySet()) {
            var name = entry.getKey();
            schemaTargets.putObject(name).putNull("authOrigin");
            appTargets.putObject(name).put("entryPointId",entry.getValue()).putNull("origin").putArray("profiles")
                    .add(fixture.at("/environments/" + name + "/authoringProfile").asText());
        }
        schemaTargets.withObject("/dev").put("authOrigin", "http://localhost:5291");
        ((com.fasterxml.jackson.databind.node.ObjectNode)app.get("assets")).put("shared","fixture");
        fragment.putObject("applications").set("custom_b.dba",app);
        var privateFile = root.resolve("solutions/example/typeser-apps.json");
        Files.createDirectories(privateFile.getParent());
        Files.writeString(privateFile, fragment.toString());
        Files.writeString(root.resolve("common-resources/typeser-apps.json"), "{\"include\":[\"solutions/example/typeser-apps.json\"]}");
        var env = new MockEnvironment();
        env.setActiveProfiles("dev");
        var source = ApplicationRegistry.source(root,env);
        assertThat(source.registry().schemas()).containsKeys("fixture_b","custom_b");
        assertThat(source.registry().assetOrigin("dev","fixture")).isEqualTo("http://localhost:5272");
        assertThatThrownBy(() -> ApplicationRegistry.parse(fragment.toString())).hasMessageContaining("declared auth application");
        for (var profile : List.of("dev","local_qa","qa","local_prod","prod")) {
            var environment = new MockEnvironment();
            environment.setActiveProfiles(profile);
            var selected = source.registry().select(environment);
            var input = ApplicationRegistryInstaller.input(source.registry(),selected);
            assertThat(input.database()).isEqualTo(fixture.at("/environments/" + selected.environment() + "/database").asText());
            assertThat(input.requiredSchemaIds()).contains("fixture_b","custom_b");
            assertThat(input.requiredEntryIds()).contains(ports.get(selected.environment()));
        }
        var point = point("dev","fixture_b"); point.getSchema().setId("custom_b"); point.setId(25400);
        var database = source.registry().select(env).deployment().database();
        var payload = Map.of("schema_name","custom_b","value","private");
        var store = new PgPublicationSnapshots(root,env);
        assertThatThrownBy(()->store.prepare(point,"wrong_database",payload)).hasMessageContaining("database/profile mismatch");
        try (var prepared=store.prepare(point,database,payload)) {prepared.committing();prepared.committed();}
        assertThat(root.resolve(".local/solutions/solution-example/pg-publications.json")).isRegularFile();
        assertThat(root.resolve(".local/solutions/solution-example/build/25401-pg")).isDirectory();
        assertThat(root.resolve(".local/pg-publications.json")).doesNotExist();
        publish("dev","fixture_b","public");
        assertThat(root.resolve(".local/pg-publications.json")).isRegularFile();
        assertThat(store.status().configurations().get(7).get("dev").available()).isTrue();
        fragment.withObject("/environments/dev").put("database","another_database");
        Files.writeString(privateFile, fragment.toString());
        assertThatThrownBy(() -> new ApplicationCatalog(root)).hasMessageContaining("Conflicting environment dev");
    }

    private PgPublicationSnapshots store(String env) { return new PgPublicationSnapshots(root, new MockEnvironment().withProperty("spring.profiles.active", env.equals("dev") ? "dev" : "local_" + env)); }
    private ApplicationRegistry registry() throws Exception { return ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json"))); }
    private EntityRootEntryPoint point(String env, String schemaName) throws Exception {
        var app = registry().applications().values().stream().filter(a -> a.schema().equals(schemaName) && a.requestMode().equals("dba")).findFirst().orElseThrow();
        var schema = new EntitySchema(); schema.setId(schemaName);
        var point = new EntityRootEntryPoint(); point.setSchema(schema); point.setId(app.targets().get(env).entryPointId());
        point.setSiteId((byte) app.siteId()); point.setRequestMode(Enums.RequestMode.dba); point.setDeleted(false); point.setOrigin(app.targets().get(env).origin());
        return point;
    }
    private PgPublicationSnapshots.Prepared prepare(PgPublicationSnapshots store, String env, String schema, String value) throws Exception {
        return store.prepare(point(env, schema), registry().environments().get(env).database(), Map.of("schema_name", schema, "value", value));
    }
    private void publish(String env, String schema, String value) throws Exception {
        try (var prepared = prepare(store(env), env, schema, value)) { prepared.committing(); prepared.committed(); }
    }
    private void sql(String sql) throws Exception { var path = root.resolve("src/sql/runtime/1-test.sql"); Files.createDirectories(path.getParent()); Files.writeString(path, sql); }
    private Map<String, String> savedFiles(int port) throws Exception {
        var result = new java.util.TreeMap<String, String>(); var directory = root.resolve(".local/build/" + port + "-pg");
        try (var paths = Files.walk(directory)) { for (var path : paths.filter(Files::isRegularFile).toList()) result.put(directory.relativize(path).toString(), Files.readString(path)); }
        return result;
    }
}
