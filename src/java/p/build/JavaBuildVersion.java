package p.build;

import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Properties;

/** Build infrastructure shared by Maven and an exploded IDE/DevTools launch. */
public record JavaBuildVersion(long version, String builtAt) {
    public JavaBuildVersion {
        if (version < 1) throw new IllegalArgumentException("Java build version must be positive");
        Instant.parse(builtAt);
    }

    public static JavaBuildVersion recordBuild(Path classes, Path state) throws IOException {
        classes = classes.toRealPath();
        state = state.toAbsolutePath().normalize();
        Files.createDirectories(state.getParent());
        // The lock survives DevTools classloader replacement and coordinates separate Java processes.
        try (var channel = FileChannel.open(state.resolveSibling(state.getFileName() + ".lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE); var lock = channel.lock()) {
            var properties = new Properties();
            var existing = Files.exists(state);
            if (existing) try (var input = Files.newInputStream(state)) { properties.load(input); }
            var previous = existing ? Long.parseLong(properties.getProperty("version")) : 0;
            if (existing && previous < 1) throw new IllegalStateException("Invalid Java build counter");
            var key = "output." + digest(classes.toString().getBytes(StandardCharsets.UTF_8));
            var fingerprint = fingerprint(classes);
            if (fingerprint.equals(properties.getProperty(key + ".fingerprint"))) {
                var recorded = new JavaBuildVersion(Long.parseLong(properties.getProperty(key + ".version")),
                        properties.getProperty(key + ".builtAt"));
                if (recorded.version > previous) throw new IllegalStateException("Java build counter is behind its recorded output");
                return recorded;
            }
            var result = new JavaBuildVersion(Math.incrementExact(previous), Instant.now().toString());
            properties.setProperty("version", Long.toString(result.version));
            properties.setProperty(key + ".fingerprint", fingerprint);
            properties.setProperty(key + ".version", Long.toString(result.version));
            properties.setProperty(key + ".builtAt", result.builtAt);
            writeProperties(state, properties);
            return result;
        }
    }

    public static JavaBuildVersion readPackaged(InputStream input) throws IOException {
        if (input == null) throw new IllegalStateException("Java build metadata is missing; rebuild Java with Maven");
        try (input) {
            var properties = new Properties();
            properties.load(input);
            return new JavaBuildVersion(Long.parseLong(properties.getProperty("version")), properties.getProperty("builtAt"));
        }
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 2 && !(args.length == 3 && args[2].equals("--package-existing")))
            throw new IllegalArgumentException("Expected classes directory, persistent counter file and optional --package-existing");
        var classes = Path.of(args[0]);
        var version = args.length == 3 ? readRecordedBuild(classes, Path.of(args[1]))
                : recordBuild(classes, Path.of(args[1]));
        var properties = new Properties();
        properties.setProperty("version", Long.toString(version.version));
        properties.setProperty("builtAt", version.builtAt);
        var output = classes.resolve("META-INF/r1-java-build.properties");
        if (Files.exists(output) && version.equals(readPackaged(Files.newInputStream(output)))) return;
        Files.createDirectories(output.getParent());
        writeProperties(output, properties);
        System.out.println("Java build version: " + version.version);
    }

    /** Packaging uses the version already assigned by Maven compilation or DevTools. */
    private static JavaBuildVersion readRecordedBuild(Path classes, Path state) throws IOException {
        classes = classes.toRealPath();
        state = state.toAbsolutePath().normalize();
        // Open the existing lock: packaging must not initialize or repair build state.
        try (var channel = FileChannel.open(state.resolveSibling(state.getFileName() + ".lock"),
                StandardOpenOption.WRITE); var lock = channel.lock()) {
            var properties = new Properties();
            try (var input = Files.newInputStream(state)) { properties.load(input); }
            var key = "output." + digest(classes.toString().getBytes(StandardCharsets.UTF_8));
            if (!fingerprint(classes).equals(properties.getProperty(key + ".fingerprint")))
                throw new IllegalStateException("target/classes has no matching registered build; complete compilation and the DevTools restart before deployment");
            var recorded = new JavaBuildVersion(Long.parseLong(properties.getProperty(key + ".version")),
                    properties.getProperty(key + ".builtAt"));
            if (recorded.version > Long.parseLong(properties.getProperty("version")))
                throw new IllegalStateException("Java build counter is behind its recorded output");
            return recorded;
        }
    }

    private static String fingerprint(Path classes) throws IOException {
        var hash = sha256();
        var classCount = 0;
        try (var paths = Files.walk(classes)) {
            for (var file : paths.filter(Files::isRegularFile).sorted().toList()) {
                var relative = classes.relativize(file).toString().replace('\\', '/');
                // Only application bytecode and the public resources declared in pom.xml participate.
                if (!relative.endsWith(".class") && !relative.equals("application.yml")
                        && !relative.equals("typeser-demo-apps.json") && !relative.equals("sql/bootstrap/0200-register-applications.sql")
                        && !relative.equals("sql/runtime/0100-event-log-queue.sql")) continue;
                if (relative.endsWith(".class")) classCount++;
                hash.update(relative.getBytes(StandardCharsets.UTF_8));
                hash.update((byte) 0);
                // A clean rebuild of identical source is still a new build; a plain restart is not.
                hash.update(Files.getLastModifiedTime(file).toString().getBytes(StandardCharsets.UTF_8));
                hash.update((byte) 0);
                hash.update(sha256().digest(Files.readAllBytes(file)));
            }
        }
        if (classCount == 0) throw new IllegalStateException("No compiled Java classes in " + classes);
        return HexFormat.of().formatHex(hash.digest());
    }

    private static String digest(byte[] value) { return HexFormat.of().formatHex(sha256().digest(value)); }

    private static MessageDigest sha256() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }

    private static void writeProperties(Path file, Properties properties) throws IOException {
        var temporary = Files.createTempFile(file.getParent(), "java-build-", ".tmp");
        try {
            try (var output = Files.newOutputStream(temporary)) { properties.store(output, "R1 Java build version"); }
            Files.move(temporary, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temporary); }
    }
}
