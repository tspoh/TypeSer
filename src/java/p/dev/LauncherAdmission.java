package p.dev;

import java.time.Duration;

/** Per-host work admission. Closing admission never cancels an admitted JDBC operation. */
public final class LauncherAdmission {
    private boolean accepting = true;
    private int active;

    public synchronized Lease enter() {
        if (!accepting) throw new Closed();
        active++;
        return new Lease();
    }

    public synchronized boolean accepting() { return accepting; }

    public synchronized void close() { accepting = false; }

    public synchronized boolean closeAndAwait(Duration timeout) throws InterruptedException {
        close();
        var remaining = timeout.toNanos();
        var deadline = System.nanoTime() + remaining;
        while (active != 0) {
            if (remaining <= 0) return false;
            wait(remaining / 1_000_000, (int) (remaining % 1_000_000));
            remaining = deadline - System.nanoTime();
        }
        return true;
    }

    public final class Lease implements AutoCloseable {
        private boolean released;
        private Lease() {}
        @Override public void close() {
            synchronized (LauncherAdmission.this) {
                if (released) return;
                released = true;
                active--;
                LauncherAdmission.this.notifyAll();
            }
        }
    }

    public static final class Closed extends IllegalStateException {
        public Closed() { super("Managed host is no longer admitting work"); }
    }
}
