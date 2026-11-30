package p.root;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.FileTime;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.SQLException;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.UUID;

/** Disposable per-process file bytes. Database admission must precede every acquire. */
@Component
final class DeployedFileCache implements AutoCloseable {
    private final Path root;
    private final long maxBytes;
    private final HashMap<Path, Entry> entries = new HashMap<>();
    private FileChannel lockChannel;
    private FileLock directoryLock;
    private boolean available;

    DeployedFileCache(@Value("${file-cache.directory:.file-cache}") String directory,
                      @Value("${server.port}") int serverPort,
                      @Value("${file-cache.max-bytes:1073741824}") long maxBytes) {
        if (serverPort < 1 || serverPort > 65535 || maxBytes < 1)
            throw new IllegalArgumentException("Invalid file cache port or byte limit");
        this.root = Path.of(directory).toAbsolutePath().normalize().resolve(Integer.toString(serverPort));
        this.maxBytes = maxBytes;
        try {
            safeDirectories(root);
            lockChannel = FileChannel.open(root.resolve(".lock"), StandardOpenOption.CREATE,
                    StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
            directoryLock = lockChannel.tryLock();
            if (directoryLock == null) throw new IOException("Cache directory is already in use");
            // Do not follow symlinks or inspect/delete files outside this server-port directory.
            try (var paths = Files.walk(root)) {
                for (var path : paths.filter(p -> Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS)).toList()) {
                    var relative = root.relativize(path);
                    if (relative.getNameCount() != 3 || !relative.getName(0).toString().matches("[1-9][0-9]*")
                            || !relative.getName(1).toString().matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) continue;
                    var name = path.getFileName().toString();
                    if (name.matches("[0-9a-f]{64}\\.cache\\..*\\.part")) Files.delete(path);
                    else if (name.matches("[0-9a-f]{64}\\.cache"))
                        entries.put(path, new Entry(path, Files.size(path), Files.getLastModifiedTime(path).toMillis()));
                }
            }
            available = true;
            evict(0);
            System.getLogger(DeployedFileCache.class.getName()).log(System.Logger.Level.INFO,
                    "Deployed file cache ready at " + root + " (limit " + maxBytes + " bytes)");
        } catch (IOException | java.nio.channels.OverlappingFileLockException error) {
            warn(error);
            close();
        }
    }

    @FunctionalInterface
    interface Loader { void writeTo(OutputStream output) throws IOException, SQLException; }

    /** Called while the database publication lock is held, including on HEAD and cache misses. */
    synchronized void observeBundle(int entryPoint, UUID bundle) {
        if (!available) return;
        for (var entry : entries.values().toArray(Entry[]::new)) {
            var relative = root.relativize(entry.path);
            if (relative.getName(0).toString().equals(Integer.toString(entryPoint))
                    && !relative.getName(1).toString().equals(bundle.toString())) {
                entry.obsolete = true;
                if (entry.readers == 0) remove(entry);
            }
        }
    }

    Lease acquire(int entryPoint, UUID bundle, String name, long size, String sha256, Loader loader)
            throws SQLException {
        if (entryPoint <= 0 || bundle == null || size < 0 || !sha256.matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException("Invalid deployed file metadata");
        // Hash the complete stored name: safe on Windows/Linux, including case-sensitive URL names.
        var filename = HexFormat.of().formatHex(digest().digest(name.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        var path = root.resolve(Integer.toString(entryPoint)).resolve(bundle.toString()).resolve(filename + ".cache");
        Entry entry;
        synchronized (this) {
            if (!available) return null;
            if (size > maxBytes) {
                warn(new IOException("File exceeds the cache byte limit; serving directly from RDS"));
                return null;
            }
            entry = entries.get(path);
            if (entry != null && entry.size != size) {
                remove(entry);
                if (entries.containsKey(path)) {
                    warn(new IOException("Corrupt cache file cannot be removed; serving directly from RDS"));
                    return null;
                }
                entry = null;
            }
            if (entry == null) {
                evict(size);
                if (usedBytes() + size > maxBytes) {
                    warn(new IOException("Cache is full with pinned/undeletable files; serving directly from RDS"));
                    return null;
                }
                entry = new Entry(path, size, System.currentTimeMillis());
                entries.put(path, entry); // Reserve space before any concurrent writer can allocate it.
            }
            entry.readers++;
        }
        try {
            synchronized (entry) {
                safeDirectories(path.getParent());
                if (entry.size != size) throw new SQLException("Cache reservation disagrees with immutable bundle metadata");
                if (!entry.verified && Files.exists(path, LinkOption.NOFOLLOW_LINKS)) {
                    if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Unsafe cache file");
                    var hash = digest();
                    try (var input = Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS)) {
                        var buffer = new byte[262144];
                        for (int count; (count = input.read(buffer)) >= 0;) hash.update(buffer, 0, count);
                    }
                    if (Files.size(path) != size || !HexFormat.of().formatHex(hash.digest()).equals(sha256)) Files.delete(path);
                    else entry.verified = true;
                }
                if (!Files.exists(path, LinkOption.NOFOLLOW_LINKS)) {
                    var temp = Files.createTempFile(path.getParent(), path.getFileName() + ".", ".part");
                    try {
                        var hash = digest();
                        try (var output = new DigestOutputStream(Files.newOutputStream(temp), hash)) { loader.writeTo(output); }
                        if (Files.size(temp) != size || !HexFormat.of().formatHex(hash.digest()).equals(sha256))
                            throw new SQLException("Deployed file content does not match its manifest");
                        Files.move(temp, path, StandardCopyOption.ATOMIC_MOVE);
                        entry.verified = true;
                    } finally { Files.deleteIfExists(temp); }
                }
                var channel = FileChannel.open(path, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS);
                return new Lease(entry, channel);
            }
        } catch (IOException error) {
            warn(error);
            release(entry);
            return null;
        } catch (SQLException | RuntimeException error) {
            release(entry);
            throw error;
        }
    }

    final class Lease implements AutoCloseable {
        private final Entry entry;
        private final FileChannel channel;
        private boolean closed;

        private Lease(Entry entry, FileChannel channel) { this.entry = entry; this.channel = channel; }

        void transferTo(OutputStream output, long start, long length) throws IOException {
            channel.position(start);
            var buffer = ByteBuffer.allocate(262144);
            while (length > 0) {
                buffer.clear().limit((int) Math.min(buffer.capacity(), length));
                var count = channel.read(buffer);
                if (count < 0) throw new IOException("Incomplete cached file range");
                output.write(buffer.array(), 0, count);
                length -= count;
            }
        }

        @Override public void close() throws IOException {
            if (closed) return;
            closed = true;
            try { channel.close(); } finally { release(entry); }
        }
    }

    private synchronized void release(Entry entry) {
        entry.readers--;
        entry.lastAccess = System.currentTimeMillis();
        if (entry.readers == 0 && (entry.obsolete || !Files.exists(entry.path, LinkOption.NOFOLLOW_LINKS))) remove(entry);
        else if (Files.isRegularFile(entry.path, LinkOption.NOFOLLOW_LINKS)) {
            try { Files.setLastModifiedTime(entry.path, FileTime.fromMillis(entry.lastAccess)); }
            catch (IOException error) { warn(error); }
        }
    }

    private long usedBytes() { return entries.values().stream().mapToLong(entry -> entry.size).sum(); }

    private void evict(long incoming) {
        for (var entry : entries.values().stream().sorted(Comparator.comparingLong(e -> e.lastAccess)).toList()) {
            if (usedBytes() + incoming <= maxBytes) break;
            if (entry.readers == 0) remove(entry);
        }
    }

    private void remove(Entry entry) {
        try {
            safeDirectories(entry.path.getParent());
            Files.deleteIfExists(entry.path);
            entries.remove(entry.path);
            // Only remove these two known empty directories; never recurse through an arbitrary path.
            for (var directory = entry.path.getParent(); !directory.equals(root); directory = directory.getParent()) {
                try { Files.delete(directory); }
                catch (java.nio.file.DirectoryNotEmptyException ignored) { break; }
                catch (java.nio.file.NoSuchFileException ignored) { /* Already removed. */ }
            }
        } catch (IOException error) { warn(error); }
    }

    private void safeDirectories(Path directory) throws IOException {
        var current = directory.getRoot();
        for (var segment : directory) {
            current = current.resolve(segment);
            if (!Files.exists(current, LinkOption.NOFOLLOW_LINKS)) {
                try { Files.createDirectory(current); }
                catch (java.nio.file.FileAlreadyExistsException ignored) { /* A concurrent loader created it. */ }
            }
            if (!Files.isDirectory(current, LinkOption.NOFOLLOW_LINKS) || Files.isSymbolicLink(current))
                throw new IOException("Cache path contains a non-directory or link: " + current);
        }
    }

    private static MessageDigest digest() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }

    private void warn(Exception error) {
        System.getLogger(DeployedFileCache.class.getName()).log(System.Logger.Level.WARNING,
                "File cache unavailable or cleanup failed at " + root + ": "
                        + error.getClass().getSimpleName() + ": " + error.getMessage());
    }

    @PreDestroy
    @Override public synchronized void close() {
        available = false;
        try { if (directoryLock != null) directoryLock.release(); }
        catch (IOException error) { warn(error); }
        try { if (lockChannel != null) lockChannel.close(); }
        catch (IOException error) { warn(error); }
    }

    private static final class Entry {
        private final Path path;
        private final long size;
        private long lastAccess;
        private int readers;
        private boolean obsolete;
        private boolean verified;
        private Entry(Path path, long size, long lastAccess) { this.path = path; this.size = size; this.lastAccess = lastAccess; }
    }
}
