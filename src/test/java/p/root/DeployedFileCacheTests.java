package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.SQLException;
import java.util.HexFormat;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.*;

class DeployedFileCacheTests {
    @TempDir Path directory;

    @Test void loadsOnceAndStreamsRangesFromDisk() throws Exception {
        var data = "0123456789".getBytes();
        var id = UUID.randomUUID();
        var calls = new AtomicInteger();
        try (var cache = cache(5001, 100)) {
            for (int i = 0; i < 2; i++) {
                try (var lease = cache.acquire(5210, id, "/video.mp4", data.length, hash(data), out -> {
                    calls.incrementAndGet(); out.write(data);
                })) {
                    var output = new ByteArrayOutputStream();
                    lease.transferTo(output, 3, 4);
                    assertThat(output.toString()).isEqualTo("3456");
                }
            }
            assertThat(calls).hasValue(1);
            assertThat(files(5001)).hasSize(1);
        }
    }

    @Test void evictsOldBundleOnlyAfterLastReaderAndLeavesOtherPortAlone() throws Exception {
        var oldId = UUID.randomUUID();
        var newId = UUID.randomUUID();
        try (var dev = cache(5001, 100); var prod = cache(5000, 100)) {
            try (var old = acquire(dev, oldId, "/index.html", "old");
                 var other = acquire(prod, oldId, "/index.html", "prod")) {
                dev.observeBundle(5210, newId);
                assertThat(files(5001)).hasSize(1);
                try (var fresh = acquire(dev, newId, "/index.html", "new")) {
                    assertThat(read(old)).isEqualTo("old");
                    assertThat(read(fresh)).isEqualTo("new");
                    assertThat(read(other, 4)).isEqualTo("prod");
                }
            }
            assertThat(files(5001)).hasSize(1).allMatch(path -> path.toString().contains(newId.toString()));
            assertThat(Files.exists(directory.resolve("5001/5210/" + oldId))).isFalse();
            assertThat(files(5000)).hasSize(1);
        }
    }

    @Test void coalescesConcurrentLoadsOfTheSameFile() throws Exception {
        var id = UUID.randomUUID();
        var loading = new CountDownLatch(1);
        var finish = new CountDownLatch(1);
        var requested = new CountDownLatch(2);
        var calls = new AtomicInteger();
        try (var cache = cache(5001, 100); var executor = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<String> request = () -> {
                requested.countDown();
                try (var lease = cache.acquire(5210, id, "/index.html", 3, hash("one".getBytes()), out -> {
                    calls.incrementAndGet(); loading.countDown();
                    try { if (!finish.await(5, TimeUnit.SECONDS)) throw new IOException("Timed out"); }
                    catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IOException(e); }
                    out.write("one".getBytes());
                })) { return read(lease); }
            };
            var first = executor.submit(request);
            assertThat(loading.await(5, TimeUnit.SECONDS)).isTrue();
            var second = executor.submit(request);
            assertThat(requested.await(5, TimeUnit.SECONDS)).isTrue();
            finish.countDown();
            assertThat(first.get(5, TimeUnit.SECONDS)).isEqualTo("one");
            assertThat(second.get(5, TimeUnit.SECONDS)).isEqualTo("one");
            assertThat(calls).hasValue(1);
        } finally { finish.countDown(); }
    }

    @Test void byteLimitEvictsLeastRecentlyUsedAndProtectsPinnedFiles() throws Exception {
        var id = UUID.randomUUID();
        try (var cache = cache(5001, 6)) {
            try (var first = acquire(cache, id, "/a", "aaa")) { assertThat(read(first)).isEqualTo("aaa"); }
            try (var second = acquire(cache, id, "/b", "bbb");
                 var third = acquire(cache, id, "/c", "ccc")) {
                assertThat(files(5001)).hasSize(2);
                assertThat(acquire(cache, id, "/d", "ddd")).isNull();
                assertThat(read(second)).isEqualTo("bbb");
                assertThat(read(third)).isEqualTo("ccc");
            }
            assertThat(files(5001)).hasSize(2);
        }
    }

    @Test void oversizedFileDoesNotCallLoader() throws Exception {
        try (var cache = cache(5001, 1)) {
            assertThat(cache.acquire(5210, UUID.randomUUID(), "/large", 2, hash("xx".getBytes()),
                    out -> fail("Oversized file must bypass cache"))).isNull();
        }
    }

    @Test void restartReusesVerifiedBytesAndRemovesOnlyOwnPartialFiles() throws Exception {
        var id = UUID.randomUUID();
        try (var cache = cache(5001, 100); var lease = acquire(cache, id, "/index.html", "one")) {
            assertThat(read(lease)).isEqualTo("one");
        }
        var file = files(5001).getFirst();
        var partial = file.resolveSibling(file.getFileName() + ".incomplete.part");
        Files.writeString(partial, "partial");
        try (var cache = cache(5001, 100);
             var lease = cache.acquire(5210, id, "/index.html", 3, hash("one".getBytes()),
                     out -> fail("Restart should reuse complete file"))) {
            assertThat(read(lease)).isEqualTo("one");
            assertThat(Files.exists(partial)).isFalse();
        }
    }

    @Test void corruptPersistedBytesOfAnySizeAreReloaded() throws Exception {
        var id = UUID.randomUUID();
        try (var cache = cache(5001, 100); var lease = acquire(cache, id, "/index.html", "one")) {}
        Files.writeString(files(5001).getFirst(), "bad");
        try (var cache = cache(5001, 100); var lease = acquire(cache, id, "/index.html", "one")) {
            assertThat(read(lease)).isEqualTo("one");
        }
        Files.writeString(files(5001).getFirst(), "bad-size");
        try (var cache = cache(5001, 100); var lease = acquire(cache, id, "/index.html", "one")) {
            assertThat(read(lease)).isEqualTo("one");
        }
    }

    @Test void failedWritesAndChecksumsNeverPublishPartialFiles() throws Exception {
        try (var cache = cache(5001, 100)) {
            assertThat(cache.acquire(5210, UUID.randomUUID(), "/a", 3, hash("one".getBytes()), out -> {
                out.write(1); throw new IOException("Simulated full disk");
            })).isNull();
            assertThatThrownBy(() -> cache.acquire(5210, UUID.randomUUID(), "/b", 3,
                    hash("one".getBytes()), out -> out.write("bad".getBytes())))
                    .isInstanceOf(SQLException.class).hasMessageContaining("manifest");
            assertThatThrownBy(() -> cache.acquire(5210, UUID.randomUUID(), "/c", 3,
                    hash("one".getBytes()), out -> { throw new SQLException("RDS unavailable"); }))
                    .isInstanceOf(SQLException.class).hasMessageContaining("RDS unavailable");
            assertThat(files(5001)).isEmpty();
            try (var paths = Files.walk(directory)) { assertThat(paths.noneMatch(p -> p.toString().endsWith(".part"))).isTrue(); }
        }
    }

    @Test void unsafeDirectoryAndSecondOwnerDisableCache() throws Exception {
        Files.writeString(directory.resolve("5000"), "not a directory");
        try (var invalid = cache(5000, 100)) { assertThat(acquire(invalid, UUID.randomUUID(), "/a", "one")).isNull(); }
        try (var first = cache(5001, 100); var second = cache(5001, 100)) {
            assertThat(acquire(second, UUID.randomUUID(), "/a", "one")).isNull();
            try (var lease = acquire(first, UUID.randomUUID(), "/a", "one")) { assertThat(read(lease)).isEqualTo("one"); }
        }
    }

    @Test void caseAndTraversalLikeNamesCannotCollideOrEscapeCache() throws Exception {
        var id = UUID.randomUUID();
        try (var cache = cache(5001, 100);
             var lower = acquire(cache, id, "/a", "one");
             var upper = acquire(cache, id, "/A", "two");
             var unusual = acquire(cache, id, "/../../5000/C:\\file", "tri")) {
            assertThat(read(lower)).isEqualTo("one");
            assertThat(read(upper)).isEqualTo("two");
            assertThat(read(unusual)).isEqualTo("tri");
            assertThat(files(5001)).hasSize(3);
            assertThat(Files.exists(directory.resolve("5000"))).isFalse();
        }
    }

    private DeployedFileCache cache(int port, long max) { return new DeployedFileCache(directory.toString(), port, max); }
    private DeployedFileCache.Lease acquire(DeployedFileCache cache, UUID id, String path, String content) throws Exception {
        var bytes = content.getBytes();
        return cache.acquire(5210, id, path, bytes.length, hash(bytes), out -> out.write(bytes));
    }
    private String read(DeployedFileCache.Lease lease) throws IOException {
        return read(lease, 3);
    }
    private String read(DeployedFileCache.Lease lease, long length) throws IOException {
        assertThat(lease).isNotNull();
        var output = new ByteArrayOutputStream();
        lease.transferTo(output, 0, length);
        return output.toString();
    }
    private String hash(byte[] bytes) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
    private java.util.List<Path> files(int port) throws IOException {
        try (var paths = Files.walk(directory.resolve(Integer.toString(port)))) {
            return paths.filter(p -> p.toString().endsWith(".cache")).toList();
        }
    }
}
