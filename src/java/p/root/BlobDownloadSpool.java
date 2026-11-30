package p.root;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.*;
import java.util.concurrent.Semaphore;

/** Disposable authorized response bodies, never a persistent blob cache. */
@Component
public final class BlobDownloadSpool implements AutoCloseable {
    private final Path directory;
    private final FileChannel lockChannel;
    private final FileLock directoryLock;
    private final Semaphore preparations;
    private final Semaphore transfers;
    private final long byteLimit;
    private long reservedBytes;

    @org.springframework.beans.factory.annotation.Autowired
    public BlobDownloadSpool(@Value("${server.port}") int port,
                             @Value("${TYPESER_LOCAL_DIR}") String localDirectory,
                             @Value("${blob.download.preparations:2}") int preparations,
                             @Value("${blob.download.transfers:8}") int transfers,
                             @Value("${blob.download.spool-bytes:268435456}") long bytes) throws IOException {
        this(Path.of(localDirectory, "blob-downloads-" + port), preparations, transfers, bytes);
    }

    BlobDownloadSpool(Path directory, int preparations, int transfers, long bytes) throws IOException {
        if (preparations < 1 || transfers < preparations || bytes < 1) throw new IllegalArgumentException("Invalid blob download limits");
        this.directory = directory;
        this.preparations = new Semaphore(preparations);
        this.transfers = new Semaphore(transfers);
        this.byteLimit = bytes;
        Files.createDirectories(directory);
        if (Files.isSymbolicLink(directory) || !directory.toRealPath().equals(directory.toAbsolutePath().normalize())) {
            throw new IOException("Blob spool directory must be physical");
        }
        lockChannel = FileChannel.open(directory.resolve("owner.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
        FileLock acquired;
        try { acquired = lockChannel.tryLock(); }
        catch (Throwable error) { lockChannel.close(); throw error; }
        if (acquired == null) { lockChannel.close(); throw new IOException("Blob spool already owned by another process"); }
        directoryLock = acquired;
        try (var files = Files.newDirectoryStream(directory, "body-*.tmp")) {
            // Exclusive ownership makes leftover bodies from an earlier crash disposable.
            for (Path file : files) {
                if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Unexpected blob spool entry");
                Files.delete(file);
            }
        } catch (Throwable error) { close(); throw error; }
    }

    public Lease tryAcquire() {
        if (!transfers.tryAcquire()) return null;
        if (!preparations.tryAcquire()) { transfers.release(); return null; }
        return new Lease();
    }

    public final class Lease implements AutoCloseable {
        private Path file;
        private long bytes;
        private boolean preparing = true;
        private boolean closed;

        public OutputStream prepare(long size) throws IOException {
            if (file != null || size < 0) throw new IllegalStateException("Invalid spool preparation");
            synchronized (BlobDownloadSpool.this) {
                if (size > byteLimit - reservedBytes) return null;
                reservedBytes += size;
                bytes = size;
            }
            file = Files.createTempFile(directory, "body-", ".tmp");
            return Files.newOutputStream(file, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
        }

        public void prepared() {
            if (preparing) { preparing = false; preparations.release(); }
        }

        public void send(OutputStream destination) throws IOException {
            if (preparing || file == null) throw new IllegalStateException("Response body was not prepared");
            try (var input = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) { input.transferTo(destination); }
        }

        @Override public void close() throws IOException {
            if (closed) return;
            closed = true;
            boolean removed = false;
            try { if (file != null) Files.deleteIfExists(file); removed = true; }
            finally {
                // A failed unlink still consumes disk. Keep its reservation until startup cleanup,
                // rather than admitting more bodies over the aggregate storage limit.
                if (removed) synchronized (BlobDownloadSpool.this) { reservedBytes -= bytes; }
                prepared();
                transfers.release();
            }
        }
    }

    @PreDestroy @Override public void close() throws IOException {
        try { directoryLock.release(); } finally { lockChannel.close(); }
    }
}
