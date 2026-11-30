package p.dev;

import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;

/** Independent real-JVM control fixture with a deliberately failing mock journal. No app or JDBC starts. */
public final class LauncherLifecycleProbe {
    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Expected fixture run ID");
        if (!Path.of(System.getProperty("user.home")).toAbsolutePath().normalize()
                .equals(Path.of("").toAbsolutePath().resolve(".local/toolchains/.home").normalize())) {
            throw new IllegalStateException("Fixture JVM home must belong to its own checkout");
        }
        var admission = new LauncherAdmission();
        var work = admission.enter();
        var stopping = new CountDownLatch(1);
        var worker = Thread.ofPlatform().start(() -> {
            try {
                stopping.await();
                Thread.sleep(350);
                work.close();
            } catch (InterruptedException error) { throw new AssertionError("Admitted work must not be cancelled", error); }
        });
        var output = new PrintWriter(System.out, true, StandardCharsets.UTF_8) {
            @Override public void println(String value) {
                super.println(value);
                if (value.contains("\"event\":\"admission_closed\"")) stopping.countDown();
            }
        };
        var journal = org.mockito.Mockito.mock(p.root.EventJournal.class);
        org.mockito.Mockito.doThrow(new java.sql.SQLException("Controlled incomplete journal")).when(journal).close();
        try {
            new LauncherLifecycle(Path.of("").toAbsolutePath().toString(), args[0], admission, journal, org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class))
                    .control(new InputStreamReader(System.in, StandardCharsets.UTF_8), output);
        } finally { stopping.countDown(); }
        worker.join();
    }
}
