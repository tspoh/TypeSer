package p.build;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JavaBuildVersionTests {
    @TempDir Path directory;

    @Test
    void restartKeepsVersionButRebuildOfTheSameBytesIncrementsIt() throws Exception {
        var classes = classes("classes");
        var state = directory.resolve("state/version.properties");
        var first = JavaBuildVersion.recordBuild(classes, state);
        assertThat(first.version()).isEqualTo(1);
        assertThat(JavaBuildVersion.recordBuild(classes, state)).isEqualTo(first);
        Files.setLastModifiedTime(classes.resolve("App.class"), FileTime.from(Instant.now().plusSeconds(5)));
        assertThat(JavaBuildVersion.recordBuild(classes, state).version()).isEqualTo(2);
        Files.writeString(classes.resolve("App.class"), "changed bytecode");
        assertThat(JavaBuildVersion.recordBuild(classes, state).version()).isEqualTo(3);
    }

    @Test
    void devToolsClassloaderReplacementUsesThePersistentCounter() throws Exception {
        var classes = classes("classes");
        var state = directory.resolve("state/version.properties");
        var classpath = JavaBuildVersion.class.getProtectionDomain().getCodeSource().getLocation();
        for (var expected = 1; expected <= 2; expected++) {
            Files.writeString(classes.resolve("App.class"), "bytecode " + expected);
            try (var loader = new URLClassLoader(new java.net.URL[]{classpath}, ClassLoader.getPlatformClassLoader())) {
                var type = loader.loadClass(JavaBuildVersion.class.getName());
                var version = type.getMethod("recordBuild", Path.class, Path.class).invoke(null, classes, state);
                assertThat(type.getMethod("version").invoke(version)).isEqualTo((long) expected);
            }
        }
        assertThat(JavaBuildVersion.recordBuild(classes, state).version()).isEqualTo(2);
    }

    @Test
    void mavenStampIsImmutableAcrossRestartsAndDoesNotTriggerItsOwnVersionChange() throws Exception {
        var classes = classes("classes");
        var state = directory.resolve("state/version.properties");
        var args = new String[]{classes.toString(), state.toString()};
        JavaBuildVersion.main(args);
        var stamp = classes.resolve("META-INF/r1-java-build.properties");
        var first = JavaBuildVersion.readPackaged(Files.newInputStream(stamp));
        JavaBuildVersion.main(args);
        assertThat(JavaBuildVersion.readPackaged(Files.newInputStream(stamp))).isEqualTo(first);
        JavaBuildVersion.recordBuild(classes("other-output"), state);
        assertThat(JavaBuildVersion.readPackaged(Files.newInputStream(stamp))).isEqualTo(first);
        assertThat(JavaBuildVersion.recordBuild(classes, state)).isEqualTo(first);
    }

    @Test
    void packagingUsesDevToolsVersionWithoutChangingTheCounter() throws Exception {
        var classes = classes("classes");
        var state = directory.resolve("state/version.properties");
        JavaBuildVersion.main(new String[]{classes.toString(), state.toString()});
        Files.writeString(classes.resolve("App.class"), "new IDE bytecode");
        var current = JavaBuildVersion.recordBuild(classes, state);
        // Another output's newer version must not replace this output's recorded version.
        JavaBuildVersion.recordBuild(classes("other"), state);
        var counter = Files.readAllBytes(state);
        var args = new String[]{classes.toString(), state.toString(), "--package-existing"};
        JavaBuildVersion.main(args);
        var stamp = classes.resolve("META-INF/r1-java-build.properties");
        assertThat(JavaBuildVersion.readPackaged(Files.newInputStream(stamp))).isEqualTo(current);
        var stampedAt = Files.getLastModifiedTime(stamp);
        JavaBuildVersion.main(args);
        assertThat(Files.getLastModifiedTime(stamp)).isEqualTo(stampedAt);
        assertThat(Files.readAllBytes(state)).isEqualTo(counter);
    }

    @Test
    void packagingRejectsUnregisteredClassesWithoutAllocatingAVersion() throws Exception {
        var classes = classes("classes");
        var state = directory.resolve("state/version.properties");
        JavaBuildVersion.main(new String[]{classes.toString(), state.toString()});
        var counter = Files.readAllBytes(state);
        var stamp = classes.resolve("META-INF/r1-java-build.properties");
        var stamped = Files.readAllBytes(stamp);
        Files.writeString(classes.resolve("App.class"), "not yet registered by DevTools");
        assertThatThrownBy(() -> JavaBuildVersion.main(
                new String[]{classes.toString(), state.toString(), "--package-existing"}))
                .hasMessageContaining("no matching registered build");
        assertThat(Files.readAllBytes(state)).isEqualTo(counter);
        assertThat(Files.readAllBytes(stamp)).isEqualTo(stamped);
    }

    @Test
    void separateBuildProcessesShareOneCounter() throws Exception {
        var state = directory.resolve("state/version.properties");
        var javaExecutable = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        var classpath = Path.of(JavaBuildVersion.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toString();
        var firstClasses = classes("first");
        var secondClasses = classes("second");
        var first = new ProcessBuilder(javaExecutable, "-cp", classpath, JavaBuildVersion.class.getName(), firstClasses.toString(), state.toString()).start();
        var second = new ProcessBuilder(javaExecutable, "-cp", classpath, JavaBuildVersion.class.getName(), secondClasses.toString(), state.toString()).start();
        assertThat(first.waitFor()).isZero();
        assertThat(second.waitFor()).isZero();
        assertThat(java.util.List.of(JavaBuildVersion.recordBuild(firstClasses, state).version(),
                JavaBuildVersion.recordBuild(secondClasses, state).version())).containsExactlyInAnyOrder(1L, 2L);
    }

    @Test
    void missingOrCorruptVersionFailsInsteadOfResettingTheCounter() throws Exception {
        assertThatThrownBy(() -> JavaBuildVersion.readPackaged(null)).hasMessageContaining("metadata is missing");
        assertThatThrownBy(() -> JavaBuildVersion.readPackaged(new ByteArrayInputStream(
                "version=0\nbuiltAt=2026-10-18T00:00:00Z".getBytes(StandardCharsets.UTF_8))))
                .hasMessageContaining("must be positive");
        var state = directory.resolve("version.properties");
        Files.writeString(state, "broken=value");
        var classes = classes("classes");
        assertThatThrownBy(() -> JavaBuildVersion.recordBuild(classes, state)).isInstanceOf(NumberFormatException.class);
        assertThat(Files.readString(state)).isEqualTo("broken=value");
        Files.writeString(state, "");
        assertThatThrownBy(() -> JavaBuildVersion.recordBuild(classes, state)).isInstanceOf(NumberFormatException.class);
        assertThat(Files.readString(state)).isEmpty();
    }

    private Path classes(String name) throws Exception {
        var classes = Files.createDirectory(directory.resolve(name));
        Files.writeString(classes.resolve("App.class"), "fixture bytecode");
        return classes;
    }
}
