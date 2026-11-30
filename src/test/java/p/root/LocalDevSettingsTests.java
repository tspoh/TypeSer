package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.env.MapPropertySource;
import org.springframework.mock.env.MockEnvironment;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class LocalDevSettingsTests {
    @TempDir Path root;

    private Map<String, String> fixture() {
        return Map.of("TYPESER_DATABASE_URL", "jdbc:postgresql://fixture.invalid/test?x=1&y=2",
                "TYPESER_DATABASE_USER", "fixture", "TYPESER_DATABASE_PASSWORD", "  pa\\ss\"word=#! \u0416  ",
                "TYPESER_DEPLOY_TOKEN", "fixture-token");
    }

    private Path write(Object values) throws Exception {
        Files.createDirectories(root.resolve("secrets"));
        var file = root.resolve("secrets/dev-secrets.json");
        Files.writeString(file, new ObjectMapper().writeValueAsString(values));
        return file;
    }

    @Test void readsExactStringsAndFileWinsOverStaleIdeProperties() throws Exception {
        write(fixture());
        var environment = new MockEnvironment();
        environment.setActiveProfiles("dev", "dev-local");
        environment.getPropertySources().addFirst(new MapPropertySource("old-ide-values", Map.of(
                "TYPESER_DATABASE_PASSWORD", "stale", "TYPESER_LOCAL_DIR", "wrong-directory",
                "spring.datasource.password", "stale-password", "auth.deploy-secret", "stale-token")));
        LocalDevSettings.configure(environment, root);
        fixture().forEach((key, value) -> assertEquals(value, environment.getRequiredProperty(key)));
        assertEquals(root.resolve(".local").toString(), environment.getRequiredProperty("TYPESER_LOCAL_DIR"));
        assertEquals(fixture().get("TYPESER_DATABASE_PASSWORD"), environment.getRequiredProperty("spring.datasource.password"));
        assertEquals(fixture().get("TYPESER_DEPLOY_TOKEN"), environment.getRequiredProperty("auth.deploy-secret"));
        for (var relative : new String[]{"tomcat", "uploads"}) {
            assertTrue(Files.isDirectory(root.resolve(".local/tmp").resolve(relative)));
        }
        assertEquals(root.resolve(".local/tmp/tomcat").toString(), environment.getRequiredProperty("server.tomcat.basedir"));
        assertEquals(root.resolve(".local/tmp/uploads").toString(), environment.getRequiredProperty("spring.servlet.multipart.location"));
        assertNull(environment.getProperty("r1.event-log.spool-directory"));
        assertFalse(Files.exists(root.resolve(".local/tmp/event-log")));
    }

    @Test void missingFileFailsWithoutEnvironmentFallback() {
        var environment = new MockEnvironment().withProperty("TYPESER_DEPLOY_TOKEN", "stale");
        environment.setActiveProfiles("dev");
        assertThrows(IllegalStateException.class, () -> LocalDevSettings.configure(environment, root));
    }

    @Test void malformedJsonDoesNotLeakParserInputOrCause() throws Exception {
        var file = write(fixture());
        Files.writeString(file, "{\"TYPESER_DATABASE_PASSWORD\": secret-that-must-not-appear}");
        var error = assertThrows(IllegalStateException.class, () -> LocalDevSettings.read(root));
        assertFalse(error.toString().contains("secret-that-must-not-appear"));
        assertNull(error.getCause());
    }

    @Test void rejectsWrongShapeMissingUnknownBlankAndPlaceholderValues() throws Exception {
        for (var invalid : new Object[]{null, java.util.List.of(), Map.of(), "private-text"}) {
            write(invalid);
            assertThrows(IllegalStateException.class, () -> LocalDevSettings.read(root));
        }
        for (var key : fixture().keySet()) {
            for (var invalid : new Object[]{"", "  ", "<replace-me>", 12, false}) {
                var values = new LinkedHashMap<String, Object>(fixture());
                values.put(key, invalid);
                write(values);
                assertThrows(IllegalStateException.class, () -> LocalDevSettings.read(root));
            }
        }
        var values = new LinkedHashMap<>(fixture());
        values.put("unknown", "private-text");
        write(values);
        assertThrows(IllegalStateException.class, () -> LocalDevSettings.read(root));
        Files.writeString(root.resolve("secrets/dev-secrets.json"), new ObjectMapper().writeValueAsString(fixture()) + " {}");
        assertThrows(IllegalStateException.class, () -> LocalDevSettings.read(root));
    }

    @Test void otherProfilesDoNotReadDevFileOrChangeTheirInputs() {
        for (var profile : new String[]{"prod", "qa", "local_prod", "local_qa", "default"}) {
            var environment = new MockEnvironment().withProperty("TYPESER_DEPLOY_TOKEN", "existing");
            environment.setActiveProfiles(profile);
            LocalDevSettings.configure(environment, root.resolve("missing"));
            assertEquals("existing", environment.getRequiredProperty("TYPESER_DEPLOY_TOKEN"));
        }
    }

    @Test void mixedDevAndProductionProfilesAreRejected() throws Exception {
        write(fixture());
        for (var profile : new String[]{"prod", "qa", "local_prod", "local_qa"}) {
            var environment = new MockEnvironment();
            environment.setActiveProfiles("dev", profile);
            assertThrows(IllegalStateException.class, () -> LocalDevSettings.configure(environment, root));
        }
    }

    @Test void spoolReceivesLocalDirectoryThroughSpringInsteadOfSystemEnvironment() throws Exception {
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            var environment = context.getEnvironment();
            environment.getPropertySources().addFirst(new MapPropertySource("fixture", Map.of(
                    "server.port", "12345", "TYPESER_LOCAL_DIR", root.toString())));
            context.register(BlobDownloadSpool.class);
            context.refresh();
            assertNotNull(context.getBean(BlobDownloadSpool.class));
            assertTrue(Files.isRegularFile(root.resolve("blob-downloads-12345/owner.lock")));
        }
    }

    @Test void publicConfigurationResolvesFileInputsWithoutPackagingPrivateProfiles() throws Exception {
        write(fixture());
        new org.springframework.boot.test.context.runner.ApplicationContextRunner()
                .withInitializer(new org.springframework.boot.test.context.ConfigDataApplicationContextInitializer())
                .withInitializer(context -> LocalDevSettings.configure(context.getEnvironment(), root))
                .withPropertyValues("spring.profiles.active=dev", "spring.config.location=classpath:/application.yml")
                .run(context -> {
                    assertNull(context.getStartupFailure());
                    var environment = context.getEnvironment();
                    assertEquals(fixture().get("TYPESER_DATABASE_PASSWORD"), environment.getRequiredProperty("spring.datasource.password"));
                    assertEquals(fixture().get("TYPESER_DEPLOY_TOKEN"), environment.getRequiredProperty("auth.deploy-secret"));
                    assertEquals(root.resolve(".local/file-cache").toString().replace('\\', '/'),
                            environment.getRequiredProperty("file-cache.directory").replace('\\', '/'));
                    assertNull(environment.getProperty("r1.event-log.enabled"));
                    assertFalse(new org.springframework.core.io.ClassPathResource("secrets/dev-secrets.json").exists());
                });
    }

    @Test void defaultDevStartupUsesOnlyItsWorkingDirectoryWithoutVmOptions() throws Exception {
        var checkout = ApplicationRegistryTests.prepareSourceRoot(root.resolve("checkout with spaces"));
        Files.createDirectories(checkout.resolve("secrets"));
        Files.writeString(checkout.resolve("secrets/dev-secrets.json"), new ObjectMapper().writeValueAsString(fixture()));
        var result = probe(checkout);
        assertEquals(0, result.getKey(), result.getValue());
        assertTrue(result.getValue().contains("DEV_DEFAULTS_OK"));
    }

    @Test void defaultDevStartupDoesNotSearchParentCheckout() throws Exception {
        ApplicationRegistryTests.prepareSourceRoot(root);
        write(fixture());
        var nested = Files.createDirectory(root.resolve("nested"));
        var result = probe(nested);
        assertNotEquals(0, result.getKey());
        assertTrue(result.getValue().contains("Invalid TypeSer project root"));
        assertFalse(Files.exists(nested.resolve(".local")));
    }

    @Test void obstructedLocalDirectoryFailsBeforeWritingOutsideItsOwnedPaths() throws Exception {
        write(fixture());
        Files.writeString(root.resolve(".local"), "fixture obstruction");
        var environment = new MockEnvironment();
        environment.setActiveProfiles("dev");
        assertThrows(IllegalStateException.class, () -> LocalDevSettings.configure(environment, root));
        assertEquals("fixture obstruction", Files.readString(root.resolve(".local")));
    }

    private Map.Entry<Integer, String> probe(Path directory) throws Exception {
        var process = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                "-cp", System.getProperty("java.class.path"), DevStartupProbe.class.getName())
                .directory(directory.toFile()).redirectErrorStream(true).start();
        var output = new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        return Map.entry(process.waitFor(), output);
    }

    /** Minimal child JVM: exercises the same two initializers as App, with no Spring beans or database. */
    public static class DevStartupProbe {
        public static void main(String[] args) throws Exception {
            if (System.getProperty("typeser.project-root") != null) throw new IllegalStateException("Probe must have no root VM option");
            // Prove owned temp locations do not depend on changing the JDK's cached default temp directory.
            Class.forName("java.nio.file.TempFileHelper");
            var before = System.getProperty("java.io.tmpdir");
            var environment = new MockEnvironment();
            environment.setActiveProfiles("dev");
            LocalDevSettings.configure(environment);
            ApplicationRegistry.configureEnvironment(environment);
            if (!ApplicationRegistry.projectRoot().equals(Path.of("").toAbsolutePath().normalize())) throw new IllegalStateException("Wrong dev root");
            if (!before.equals(System.getProperty("java.io.tmpdir"))) throw new IllegalStateException("Global JVM temp directory changed");
            if (!Files.isDirectory(Path.of(environment.getRequiredProperty("spring.servlet.multipart.location")))) throw new IllegalStateException("Missing upload directory");
            System.out.println("DEV_DEFAULTS_OK");
        }
    }
}
