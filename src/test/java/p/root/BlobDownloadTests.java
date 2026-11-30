package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BlobDownloadTests {
    @TempDir Path directory;

    @ParameterizedTest @ValueSource(strings = {"GET", "RANGE", "SUFFIX", "HEAD", "304", "416", "401", "403", "409", "404", "DISCONNECT"})
    @SuppressWarnings({"rawtypes", "unchecked"})
    void p1ReadFinishesSnapshotBeforeHttpBodyAndReclaimsSpool(String scenario) throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var connection = mock(Connection.class);
        var statement = mock(PreparedStatement.class);
        var context = mock(CallableStatement.class);
        var sessions = mock(BrowserSessionService.class);
        var entry = new EntityRootEntryPoint();
        entry.setId(5110); entry.setSiteId((byte) 1); entry.setRequestMode(Enums.RequestMode.dev);
        entry.setSchema(mock(EntitySchema.class));
        when(entry.getSchema().getId()).thenReturn("public");
        var auto = new AtomicBoolean(true);
        var inJdbc = new AtomicBoolean();
        var unlocked = new AtomicBoolean();
        when(connection.getAutoCommit()).thenAnswer(call -> auto.get());
        doAnswer(call -> { auto.set(call.getArgument(0)); return null; }).when(connection).setAutoCommit(anyBoolean());
        when(connection.prepareCall(anyString())).thenReturn(context);
        when(context.getBoolean(5)).thenReturn(!scenario.equals("403"));
        when(sessions.authenticate(any(), any(), any(), any())).thenReturn(scenario.equals("401") ? null : UUID.randomUUID());
        when(connection.prepareStatement(anyString())).thenReturn(statement);
        var offset = new AtomicInteger(); var length = new AtomicInteger(); var reads = new AtomicInteger();
        doAnswer(call -> { if ((int) call.getArgument(0) == 5) offset.set(call.getArgument(1));
            if ((int) call.getArgument(0) == 6) length.set(call.getArgument(1)); return null; }).when(statement).setInt(anyInt(), anyInt());
        byte[] source = new byte[600_000]; for (int index = 0; index < source.length; index++) source[index] = (byte) index;
        when(statement.executeQuery()).thenAnswer(call -> {
            reads.incrementAndGet(); var rows = mock(ResultSet.class);
            when(rows.next()).thenReturn(!scenario.equals("404"));
            when(rows.getInt("size")).thenReturn(source.length);
            when(rows.getString("content_type")).thenReturn("application/octet-stream");
            when(rows.getBytes("data")).thenReturn(java.util.Arrays.copyOfRange(source, offset.get(), offset.get() + length.get()));
            return rows;
        });
        doAnswer(call -> { inJdbc.set(true); try { return ((ConnectionCallback) call.getArgument(0)).doInConnection(connection); }
            finally { inJdbc.set(false); } }).when(jdbc).execute(any(ConnectionCallback.class));
        var request = new MockHttpServletRequest(scenario.equals("HEAD") ? "HEAD" : "GET", "/api/blob");
        var owner = UUID.randomUUID().toString();
        if (scenario.equals("RANGE")) request.addHeader("Range", "bytes=10-29");
        if (scenario.equals("SUFFIX")) request.addHeader("Range", "bytes=-20");
        if (scenario.equals("416")) request.addHeader("Range", "bytes=900000-");
        if (scenario.equals("304")) request.addHeader("If-None-Match", "\"" + owner + ":5:1\"");
        var bytes = new java.io.ByteArrayOutputStream();
        var response = new MockHttpServletResponse() {
            @Override public ServletOutputStream getOutputStream() {
                assertFalse(inJdbc.get(), "HTTP body must start after JDBC connection release");
                assertTrue(unlocked.get(), "publication lock must be released before HTTP body");
                return new ServletOutputStream() {
                    public boolean isReady() { return true; }
                    public void setWriteListener(WriteListener listener) {}
                    public void write(int value) throws IOException {
                        if (scenario.equals("DISCONNECT")) throw new IOException("client disconnected");
                        bytes.write(value);
                    }
                };
            }
        };
        try (var spool = new BlobDownloadSpool(directory.resolve("spool"), 1, 2, 1_000_000);
             var versions = mockStatic(ConfigurationVersion.class)) {
            versions.when(() -> ConfigurationVersion.read(connection, 5110, false)).thenReturn(
                    new ConfigurationVersion.State("1", "2", "1", UUID.randomUUID(), scenario.equals("409")));
            versions.when(() -> ConfigurationVersion.unlock(connection, "public")).thenAnswer(call -> { unlocked.set(true); return null; });
            var service = new CServicePgRuntime(jdbc, new ObjectMapper(), sessions, new BlobImageProcessor(), spool, org.mockito.Mockito.mock(p.root.EventJournal.class));
            Runnable read = () -> service.readBlob(entry, "cookie", "http://localhost:5111", null, owner, 5, 1, request, response);
            if (scenario.equals("DISCONNECT")) assertThrows(java.io.UncheckedIOException.class, read::run); else read.run();
            if (scenario.equals("GET")) assertArrayEquals(source, bytes.toByteArray());
            if (scenario.equals("RANGE")) { assertEquals(206, response.getStatus()); assertArrayEquals(java.util.Arrays.copyOfRange(source, 10, 30), bytes.toByteArray()); }
            if (scenario.equals("SUFFIX")) assertArrayEquals(java.util.Arrays.copyOfRange(source, source.length - 20, source.length), bytes.toByteArray());
            if (scenario.matches("[0-9]+")) assertEquals(Integer.parseInt(scenario), response.getStatus());
            if (scenario.equals("HEAD") || scenario.matches("[0-9]+")) assertEquals(0, bytes.size());
            if (scenario.equals("HEAD") || scenario.equals("304") || scenario.equals("416") || scenario.equals("404")) assertEquals(1, reads.get());
            if (scenario.equals("401") || scenario.equals("403") || scenario.equals("409")) assertEquals(0, reads.get());
            try (var files = Files.newDirectoryStream(directory.resolve("spool"), "body-*.tmp")) { assertFalse(files.iterator().hasNext()); }
            try (var next = spool.tryAcquire()) { assertNotNull(next, "admission released after every response"); }
        }
    }

    @Test void failedBodyDeletionRetainsDiskReservation() throws Exception {
        Path root = directory.resolve("failed-cleanup");
        Path body;
        try (var spool = new BlobDownloadSpool(root, 1, 2, 10)) {
            var first = spool.tryAcquire();
            try (var output = first.prepare(8)) { assertNotNull(output); output.write(new byte[8]); }
            first.prepared();
            try (var files = Files.newDirectoryStream(root, "body-*.tmp")) { body = files.iterator().next(); }
            // A nonempty directory makes deletion fail on both Windows and POSIX, including as root.
            Path savedBody = Files.move(body, root.resolve("saved-body"));
            Files.createDirectory(body);
            Path blocker = Files.createFile(body.resolve("in-use"));
            try {
                assertThrows(IOException.class, first::close);
                try (var next = spool.tryAcquire()) {
                    assertNotNull(next, "failed cleanup still releases transfer admission");
                    assertNull(next.prepare(3), "unremoved bytes still count toward disk budget");
                }
            } finally {
                Files.delete(blocker);
                Files.delete(body);
                Files.move(savedBody, body);
            }
        }
        try (var spool = new BlobDownloadSpool(root, 1, 2, 10); var lease = spool.tryAcquire(); var output = lease.prepare(10)) {
            assertFalse(Files.exists(body), "next exclusive owner removes the orphan"); assertNotNull(output);
        }
    }

    @Test void capacityIsBoundedAndCrashBodiesAreRemovedOnlyUnderExclusiveOwnership() throws Exception {
        Path root = directory.resolve("spool"); Files.createDirectories(root);
        Files.writeString(root.resolve("body-crash.tmp"), "orphan"); Files.writeString(root.resolve("unrelated"), "keep");
        try (var spool = new BlobDownloadSpool(root, 1, 2, 10); var first = spool.tryAcquire()) {
            assertFalse(Files.exists(root.resolve("body-crash.tmp"))); assertEquals("keep", Files.readString(root.resolve("unrelated")));
            assertNull(spool.tryAcquire()); // Preparation gate precedes DB acquisition.
            try (var body = first.prepare(8)) { assertNotNull(body); body.write(new byte[8]); }
            first.prepared();
            try (var second = spool.tryAcquire()) {
                assertNotNull(second); assertNull(second.prepare(3));
                assertThrows(java.nio.channels.OverlappingFileLockException.class, () -> new BlobDownloadSpool(root, 1, 2, 10));
            }
            var blocked = new java.io.OutputStream() { public void write(int value) throws IOException { throw new IOException("disconnect"); } };
            assertThrows(IOException.class, () -> first.send(blocked));
        }
        try (var spool = new BlobDownloadSpool(root, 1, 2, 10); var lease = spool.tryAcquire(); var body = lease.prepare(10)) { assertNotNull(body); }
    }
}
