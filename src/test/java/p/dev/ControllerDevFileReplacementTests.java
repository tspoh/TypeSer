package p.dev;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.server.ResponseStatusException;
import p.App;
import p.root.EntityRootEntryPoint;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class ControllerDevFileReplacementTests {
    @Test void missingSecretAndConflictingTokensDenyBeforeFileAccess() {
        var controller = new ControllerDevFileReplacement();
        for (String secret : java.util.Arrays.asList(null, "", " \t")) {
            controller.deploySecret = secret;
            assertThrows(ResponseStatusException.class, () -> controller.createIfAbsent(List.of(), "", null));
            assertThrows(ResponseStatusException.class, () -> controller.createIfAbsent(List.of(), null, ""));
        }
        controller.deploySecret = "secret";
        assertThrows(ResponseStatusException.class, () -> controller.createIfAbsent(List.of(), "wrong", "secret"));
        assertThrows(ResponseStatusException.class, () -> controller.createIfAbsent(List.of(), "secret", "wrong"));
    }

    @TempDir
    Path projectDirectory;

    @Test
    void javaRefreshRequiresRootAndTheViteDeploySecret() {
        var controller = new ControllerDevFileReplacement();
        controller.deploySecret = "secret";
        controller.appCtx = mock(App.AppCtx.class);
        var root = new EntityRootEntryPoint();
        root.setId(0);
        var application = new EntityRootEntryPoint();
        application.setId(5310);

        assertThrows(ResponseStatusException.class, () -> controller.refreshJava(root, "wrong"));
        assertThrows(ResponseStatusException.class, () -> controller.refreshJava(application, "secret"));
        verifyNoInteractions(controller.appCtx);

        when(controller.appCtx.initializeMissingSchemasAndReload()).thenReturn(4);
        assertEquals(Map.of("ok", 1, "entry_points", 4), controller.refreshJava(root, "secret"));
        verify(controller.appCtx).initializeMissingSchemasAndReload();
    }

    @Test
    void localSchemaDeletionRejectsOtherProfilesAndAppBeforeDatabaseAccess() {
        var controller = new ControllerDevFileReplacement();
        controller.deploySecret = "secret";
        controller.dataSource = mock(javax.sql.DataSource.class);
        controller.environment = new MockEnvironment().withProperty("spring.profiles.active", "local_prod");
        var root = new EntityRootEntryPoint();
        root.setId(0);
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "fixture_c", "secret"));
        verifyNoInteractions(controller.dataSource);

        controller.environment = new MockEnvironment();
        ((MockEnvironment) controller.environment).setActiveProfiles("local_qa");
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "app", "secret"));
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "", "secret"));
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "fixture_a", "wrong"));
        verifyNoInteractions(controller.dataSource);

        controller.environment = new MockEnvironment().withProperty("spring.profiles.active", "dev");
        assertThrows(ResponseStatusException.class, () -> controller.deleteQaSchema(root, "fixture_a", "secret"));
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "fixture_c", "wrong"));
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "app", "secret"));
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, "", "secret"));
        assertThrows(ResponseStatusException.class, () -> controller.deleteLocalSchema(root, null, "secret"));
        verifyNoInteractions(controller.dataSource);
    }

    @Test
    void controlledSaveValidatesTheWholeBatchAndReleasesReloadAfterCompletion() throws Exception {
        String previousUserDirectory = System.getProperty("typeser.project-root");
        System.setProperty("typeser.project-root", p.root.ApplicationRegistryTests.prepareSourceRoot(projectDirectory).toString());
        try {
            var controller = new ControllerDevFileReplacement();
            controller.deploySecret = "secret";
            Files.writeString(projectDirectory.resolve("first.ts"), "before\n/*<<MD*/\nold\n/*MD>>*/\nafter\n");
            Files.writeString(projectDirectory.resolve("invalid.ts"), "no managed block\n");

            var first = request("first.ts", "new");
            var invalid = request("invalid.ts", "unreachable");
            Map<String, Object> rejected = controller.saveFiles(List.of(first, invalid), null, "secret");
            assertEquals(0, rejected.get("ok"));
            assertTrue(Files.readString(projectDirectory.resolve("first.ts")).contains("old"));

            var created = request("created.ts", "created content");
            created.setCreateIfAbsent(true);
            var recreated = request("recreated.ts", "recreated managed content");
            recreated.setReplacementFallback("before\n/*<<MD*/\ninitial managed content\n/*MD>>*/\nafter\n");
            Map<String, Object> saved = controller.saveFiles(List.of(first, created, recreated), null, "secret");
            assertEquals(1, saved.get("ok"));
            assertEquals(3, saved.get("written"));
            assertTrue(Files.readString(projectDirectory.resolve("first.ts")).contains("new"));
            assertEquals("created content", Files.readString(projectDirectory.resolve("created.ts")));
            assertTrue(Files.readString(projectDirectory.resolve("recreated.ts")).contains("recreated managed content"));

            Path marker = projectDirectory.resolve(".local/vite-cache/save-to-ts.marker");
            List<String> activeMarker = Files.readAllLines(marker);
            assertEquals("active", activeMarker.get(2));
            var completion = new ControllerDevFileReplacement.Req();
            completion.setSaveId((String) saved.get("save_id"));
            Map<String, Object> completed = controller.completeSaveFiles(completion, null, "secret");
            assertEquals(1, completed.get("ok"));
            assertEquals("done", Files.readAllLines(marker).get(2));
        } finally {
            System.setProperty("typeser.project-root", previousUserDirectory);
        }
    }

    @Test void qaResetRejectsProductionDatabaseBeforeAnyDrop() throws Exception {
        var controller = new ControllerDevFileReplacement();
        controller.deploySecret = "secret";
        var environment = new MockEnvironment().withProperty("r1.apps.file", p.root.ApplicationRegistryTests.fixturePath().toString()); environment.setActiveProfiles("local_qa");
        controller.environment = environment;
        controller.dataSource = mock(javax.sql.DataSource.class);
        var connection = mock(java.sql.Connection.class);
        var statement = mock(java.sql.Statement.class);
        var database = mock(java.sql.ResultSet.class);
        when(controller.dataSource.getConnection()).thenReturn(connection);
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.createStatement()).thenReturn(statement);
        when(statement.executeQuery("SELECT current_database()")).thenReturn(database);
        when(database.next()).thenReturn(true);
        when(database.getString(1)).thenReturn("fixture_prod");
        var root = new EntityRootEntryPoint(); root.setId(0);
        assertThrows(IllegalStateException.class, () -> controller.deleteLocalSchema(root, "fixture_a", "secret"));
        verify(connection).rollback();
        verify(connection, never()).prepareStatement(anyString());
        verify(statement, never()).execute(anyString());
    }

    @Test void linksCannotEscapeAnySourceOperationOrControlledMarker() throws Exception {
        Path project = projectDirectory.resolve("project"), outside = projectDirectory.resolve("outside");
        Files.createDirectories(project); Files.createDirectories(outside);
        Files.writeString(outside.resolve("source.ts"), "/*<<MD*/old/*MD>>*/");
        Path link = project.resolve("link");
        if (System.getProperty("os.name").toLowerCase().contains("win")) {
            var process = new ProcessBuilder("cmd", "/c", "mklink", "/J", link.toString(), outside.toString()).redirectErrorStream(true).start();
            String output = new String(process.getInputStream().readAllBytes());
            assertEquals(0, process.waitFor(), output);
        } else Files.createSymbolicLink(link, outside);
        String previous = System.getProperty("typeser.project-root"); System.setProperty("typeser.project-root", p.root.ApplicationRegistryTests.prepareSourceRoot(project).toString());
        try {
            var controller = new ControllerDevFileReplacement(); controller.deploySecret = "secret";
            assertEquals(0, controller.getMD(request("link/source.ts", ""), null, "secret").get("ok"));
            assertEquals(0, controller.replaceMD(request("link/source.ts", "new"), null, "secret").get("ok"));
            assertEquals(0, controller.createIfAbsent(List.of(request("link/created.ts", "new")), null, "secret").get("ok"));
            var batch = request("link/nested/created.ts", "new"); batch.setCreateIfAbsent(true);
            assertEquals(0, controller.saveFiles(List.of(batch), null, "secret").get("ok"));
            Files.writeString(project.resolve("inside.ts"), "/*<<MD*/old/*MD>>*/");
            var rename = request("inside.ts", "new"); rename.setNewFilePath("link/renamed.ts");
            assertEquals(0, controller.saveFiles(List.of(rename), null, "secret").get("ok"));
            var copy = new ControllerDevFileReplacement.RecreateFromMdReq();
            copy.setSourceFilePath("inside.ts"); copy.setTargetFilePath("link/copied.ts"); copy.setReplacements(List.of("new"));
            assertEquals(0, controller.recreateFromMD(copy, null, "secret").get("ok"));
            assertEquals("/*<<MD*/old/*MD>>*/", Files.readString(outside.resolve("source.ts")));
            try (var files = Files.list(outside)) { assertEquals(1, files.count()); }
            assertEquals("/*<<MD*/old/*MD>>*/", Files.readString(project.resolve("inside.ts")));
            Files.createDirectories(project.resolve(".local"));
            Files.move(link, project.resolve(".local/vite-cache"));
            assertEquals(0, controller.saveFiles(List.of(request("inside.ts", "new")), null, "secret").get("ok"));
            assertFalse(Files.exists(outside.resolve("save-to-ts.marker")));
        } finally {
            System.setProperty("typeser.project-root", previous);
            Files.deleteIfExists(link); Files.deleteIfExists(project.resolve(".local/vite-cache"));
        }
    }

    @Test void installedFormTemplateProjectsIntoTheFlatApplication() throws Exception {
        var app = projectDirectory.toRealPath();
        var platform = p.root.ApplicationRegistryTests.preparePackageRoot(app);
        var source = "src/platform/forms/template.tsx";
        var baseline = "/*<<MD*/base/*MD>>*/";
        Files.createDirectories(platform.resolve(source).getParent());
        Files.writeString(platform.resolve(source), baseline);
        Files.writeString(app.resolve("md.tsx"), "application metadata");
        var projectBefore = System.setProperty("typeser.project-root", app.toString());
        var platformBefore = System.setProperty("typeser.platform-root", platform.toString());
        try {
            var controller = new ControllerDevFileReplacement();
            controller.deploySecret = "fixture";
            controller.environment = new MockEnvironment();
            assertEquals(baseline, controller.getMD(request(source, ""), null, "fixture").get("content"));
            var copy = new ControllerDevFileReplacement.RecreateFromMdReq();
            copy.setSourceFilePath(source);
            copy.setTargetFilePath("sites/app$/forms/test.tsx");
            copy.setReplacements(List.of("projected"));
            assertEquals(1, controller.recreateFromMD(copy, null, "fixture").get("ok"));
            assertTrue(Files.readString(app.resolve(copy.getTargetFilePath())).contains("projected"));
            var form = "import './guide.css';\n/*<<MD*/class Form {}/*MD>>*/\nconst example = '/*<<MD*/';";
            Files.writeString(platform.resolve(source), form);
            copy.setReplacementContent(form.replace("./guide.css", "../../../guide.css"));
            copy.setExpectedContent(baseline);
            assertEquals(0, controller.recreateFromMD(copy, null, "fixture").get("ok"));
            assertTrue(Files.readString(app.resolve(copy.getTargetFilePath())).contains("projected"));
            copy.setExpectedContent(form);
            var target = app.resolve(copy.getTargetFilePath());
            var before = Files.readString(target);
            // Retain the old file identity without holding an open Windows handle that would deny replacement.
            var previous = Files.createLink(app.resolve("previous.tsx"), target);
            assertEquals(1, controller.recreateFromMD(copy, null, "fixture").get("ok"));
            assertEquals(before, Files.readString(previous));
            assertEquals(copy.getReplacementContent(), Files.readString(target));
            // A failed move must preserve the directory and leave no staging file.
            copy.setTargetFilePath("sites/app$/forms");
            assertEquals(0, controller.recreateFromMD(copy, null, "fixture").get("ok"));
            assertEquals(copy.getReplacementContent(), Files.readString(target));
            try (var files = Files.list(target.getParent().getParent())) {
                assertEquals(List.of(target.getParent()), files.toList());
            }
            try (var files = Files.list(target.getParent())) {
                assertEquals(List.of(target), files.toList());
            }
            copy.setTargetFilePath("node_modules/typeser/" + source);
            assertEquals(0, controller.recreateFromMD(copy, null, "fixture").get("ok"));
            assertEquals(form, Files.readString(platform.resolve(source)));
            var clear = new ControllerDevFileReplacement.ClearSiteFormsReq();
            clear.setSourceFilePath("md.tsx");
            clear.setSiteNames(List.of("app$"));
            assertEquals(1, controller.clearSiteForms(clear, null, "fixture").get("ok"));
            assertFalse(Files.exists(app.resolve("sites/app$/forms/test.tsx")));
        } finally {
            if (platformBefore == null) System.clearProperty("typeser.platform-root");
            else System.setProperty("typeser.platform-root", platformBefore);
            if (projectBefore == null) System.clearProperty("typeser.project-root");
            else System.setProperty("typeser.project-root", projectBefore);
        }
    }

    @Test void wholeSourceSaveRejectsStaleBaselineBeforeWritingAnyFile() throws Exception {
        String previous = System.getProperty("typeser.project-root"); System.setProperty("typeser.project-root", p.root.ApplicationRegistryTests.prepareSourceRoot(projectDirectory).toString());
        try {
            var controller = new ControllerDevFileReplacement(); controller.deploySecret = "secret";
            Files.writeString(projectDirectory.resolve("source.ts"), "current");
            var req = request("source.ts", "normalized"); req.setWholeFile(true); req.setExpectedContent("stale");
            assertEquals(0, controller.saveFiles(List.of(req), null, "secret").get("ok"));
            assertEquals("current", Files.readString(projectDirectory.resolve("source.ts")));
            assertFalse(Files.exists(projectDirectory.resolve(".local/vite-cache/save-to-ts.marker")));
            req.setExpectedContent("current");
            assertEquals(1, controller.saveFiles(List.of(req), null, "secret").get("ok"));
            assertEquals("normalized", Files.readString(projectDirectory.resolve("source.ts")));
        } finally { System.setProperty("typeser.project-root", previous); }
    }

    @Test void clearSiteFormsRequiresCatalogMembershipForBothLaunchModes() throws Exception {
        Path project = p.root.ApplicationRegistryTests.prepareSourceRoot(projectDirectory.resolve("proj"));
        Path standaloneManifest = projectDirectory.resolve("standalone-apps.json");
        Files.writeString(standaloneManifest,
                p.root.ApplicationRegistryTests.registryFixture().replace("\"src/test/fixtures/source\"", "\"solutions/sol_acc\""));
        Files.createDirectories(project.resolve("solutions/sol_acc/sites/site1$/forms"));
        Files.writeString(project.resolve("solutions/sol_acc/md.tsx"), "export class md {}");
        Path staleForm = project.resolve("solutions/sol_acc/sites/site1$/forms/stale.tsx");
        Files.writeString(staleForm, "stale");
        String previous = System.setProperty("typeser.project-root", project.toString());
        try {
            var controller = new ControllerDevFileReplacement();
            controller.deploySecret = "secret";
            var managedEnv = new MockEnvironment()
                    .withProperty("r1.apps.file", standaloneManifest.toString())
                    .withProperty("typeser.launcher.managed", "true");
            managedEnv.setActiveProfiles("dev");
            controller.environment = managedEnv;
            var clear = new ControllerDevFileReplacement.ClearSiteFormsReq();
            clear.setSourceFilePath("solutions/sol_acc/md.tsx");
            clear.setSiteNames(List.of("site1$"));
            assertThrows(IllegalStateException.class, () -> controller.clearSiteForms(clear, null, "secret"));
            assertTrue(Files.exists(staleForm));

            var unmanagedEnv = new MockEnvironment().withProperty("r1.apps.file", standaloneManifest.toString());
            unmanagedEnv.setActiveProfiles("dev");
            controller.environment = unmanagedEnv;
            assertThrows(IllegalStateException.class, () -> controller.clearSiteForms(clear, null, "secret"));
            assertEquals("stale", Files.readString(staleForm));

            Path registered = project.resolve("common-resources/typeser-demo-apps.json");
            Files.writeString(registered, Files.readString(standaloneManifest));
            controller.environment = new MockEnvironment().withProperty("r1.apps.file", registered.toString());
            assertEquals(1, controller.clearSiteForms(clear, null, "secret").get("ok"));
            assertFalse(Files.exists(staleForm));
        } finally {
            if (previous == null) System.clearProperty("typeser.project-root");
            else System.setProperty("typeser.project-root", previous);
        }
    }

    private ControllerDevFileReplacement.Req request(String filePath, String replacement) {
        var request = new ControllerDevFileReplacement.Req();
        request.setFilePath(filePath);
        request.setReplacement(replacement);
        return request;
    }
}
