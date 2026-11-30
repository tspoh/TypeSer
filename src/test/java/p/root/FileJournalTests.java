package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.util.PSQLWarning;
import org.postgresql.util.ServerErrorMessage;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class FileJournalTests {
    @TempDir Path root;
    private final FileJournal.Source source = new FileJournal.Source("1234567890", "16384", "fixture");
    private final JournalProtocol.Context context = new JournalProtocol.Context("fixture");

    @Test void independentEventsAppendReadAndRestartWithoutFinalization() throws Exception {
        List<FileJournal.Receipt> expected;
        try (var journal = new FileJournal(root, source)) {
            var first = event(1, "Пример\nnext");
            var second = event(2, "another event");
            assertThat(journal.append(first).sequence()).isEqualTo(1);
            assertThat(journal.append(second).sequence()).isEqualTo(2);
            expected = journal.read();
            assertThat(expected).extracting(FileJournal.Receipt::event).containsExactly(first, second);
            assertThat(journal.read()).isEqualTo(expected);
            assertThatThrownBy(() -> expected.clear()).isInstanceOf(UnsupportedOperationException.class);
            journal.flush();
        }
        try (var journal = new FileJournal(root, source)) {
            assertThat(journal.read()).isEqualTo(expected);
            assertThat(journal.append(event(3, "later")).sequence()).isEqualTo(3);
            assertThat(journal.read()).hasSize(3);
        }
    }

    @Test void repeatedMessagesRemainSeparateAppendRecords() throws Exception {
        var event = event(1, "emitted twice");
        try (var journal = new FileJournal(root, source)) {
            journal.append(event); journal.append(event);
            assertThat(journal.read()).extracting(FileJournal.Receipt::sequence).containsExactly(1L, 2L);
            assertThat(journal.read()).extracting(FileJournal.Receipt::event).containsExactly(event, event);
        }
        try (var journal = new FileJournal(root, source)) { assertThat(journal.read()).hasSize(2); }
    }

    @Test void foreignSchemaAndOversizedRecordAreRefusedBeforeWriting() throws Exception {
        try (var journal = new FileJournal(root, source, 1024)) {
            var file = directory().resolve("events-000001.jsonl");
            byte[] before = Files.readAllBytes(file);
            var foreign = new JournalProtocol.Event(new JournalProtocol.Context("foreign"),
                    UUID.randomUUID(), OffsetDateTime.parse("2026-11-03T12:00:00Z"), "notice", 3,
                    null, null, "", "", null, "", null, "", null, null, "dev", null, "");
            assertThatThrownBy(() -> journal.append(foreign)).isInstanceOf(IOException.class).hasMessageContaining("identity");
            assertThatThrownBy(() -> journal.append(event(1, "x".repeat(1024)))).isInstanceOf(IOException.class);
            assertThat(Files.readAllBytes(file)).isEqualTo(before);
            assertThat(journal.read()).isEmpty();
            assertThat(journal.append(event(2, "")).sequence()).isEqualTo(1);
        }
    }

    @Test void rotatesOnlyWholeRecordsAndReadsEverySegmentInOrder() throws Exception {
        List<FileJournal.Receipt> expected;
        try (var journal = new FileJournal(root, source, 2048)) {
            for (int i = 1; i <= 7; i++) journal.append(event(i, "value".repeat(40)));
            expected = journal.read();
            assertThat(journal.read()).isEqualTo(expected);
        }
        try (var paths = Files.list(directory())) {
            assertThat(paths.filter(p -> p.toString().endsWith(".jsonl")).toList()).hasSizeGreaterThan(1)
                    .allSatisfy(p -> assertThat(p.toFile().length()).isLessThanOrEqualTo(2048));
        }
        try (var journal = new FileJournal(root, source, 2048)) { assertThat(journal.read()).isEqualTo(expected); }
    }

    @Test void readReflectsLaterAppendsAndKeepsEarlierReturnedListDetached() throws Exception {
        try (var journal = new FileJournal(root, source)) {
            journal.append(event(1, "first"));
            var earlier = journal.read();
            journal.append(event(2, "second"));
            assertThat(earlier).hasSize(1);
            assertThat(journal.read()).hasSize(2);
            assertThat(journal.read()).isEqualTo(journal.read());
        }
    }

    @Test void eachReadChecksFilesInsteadOfReturningCachedEvents() throws Exception {
        var journal = new FileJournal(root, source);
        journal.append(event(1, "first"));
        assertThat(journal.read()).hasSize(1);
        Files.writeString(directory().resolve("events-000001.jsonl"), "{", StandardOpenOption.APPEND);
        assertThatThrownBy(journal::read).isInstanceOf(IOException.class);
        assertThat(journal.failure()).isPresent();
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).hasMessageContaining("incomplete");
    }

    @Test void excludesASecondWriterAndReleasesTheLockAfterClose() throws Exception {
        try (var journal = new FileJournal(root, source)) {
            assertThatThrownBy(() -> new FileJournal(root, source)).isInstanceOf(IOException.class).hasMessageContaining("writer");
            journal.append(event(1, ""));
            assertThatThrownBy(() -> new FileJournal(root, source)).isInstanceOf(IOException.class).hasMessageContaining("writer");
        }
        try (var journal = new FileJournal(root, source)) { assertThat(journal.read()).hasSize(1); }
    }

    @ParameterizedTest @ValueSource(strings = {"partial", "sequence", "identity", "format", "utf8", "duplicate_key",
            "gap", "schema", "timestamp", "extra", "legacy_header", "legacy_record"})
    void corruptOrForeignHistoryIsRefusedWithoutRepair(String defect) throws Exception {
        try (var journal = new FileJournal(root, source)) { journal.append(event(1, "original")); }
        var file = directory().resolve("events-000001.jsonl");
        String contents = Files.readString(file);
        switch (defect) {
            case "partial" -> Files.writeString(file, "{", StandardOpenOption.APPEND);
            case "sequence" -> Files.writeString(file, contents.replace("\"sequence\":1", "\"sequence\":2"));
            case "identity" -> Files.writeString(file, contents.replace("1234567890", "1234567891"));
            case "format" -> Files.writeString(file, contents.replace("typeser.event-journal/1", "typeser.event-journal/2"));
            case "utf8" -> Files.write(file, new byte[]{(byte) 0xc3, 0x28, '\n'}, StandardOpenOption.APPEND);
            case "duplicate_key" -> Files.writeString(file, contents.replace("\"sequence\":1", "\"sequence\":1,\"sequence\":1"));
            case "gap" -> Files.move(file, directory().resolve("events-000002.jsonl"));
            case "schema" -> {
                var lines = contents.lines().toList();
                Files.writeString(file, lines.getFirst() + "\n" + lines.getLast().replace("\"schema\":\"fixture\"", "\"schema\":\"foreign\"") + "\n");
            }
            case "timestamp" -> Files.writeString(file, contents.replace("\"recorded_at\":\"", "\"recorded_at\":\"invalid"));
            case "extra" -> Files.writeString(file, contents.replace("\"sequence\":1", "\"sequence\":1,\"status\":2"));
            case "legacy_header" -> Files.writeString(file, contents.replace("\"format\":\"typeser.event-journal/1\"", "\"format\":1,\"kind\":\"header\""));
            case "legacy_record" -> Files.writeString(file, contents.replace("\"sequence\":1", "\"format\":1,\"kind\":\"outcome\",\"sequence\":1"));
            default -> throw new AssertionError();
        }
        var actual = defect.equals("gap") ? directory().resolve("events-000002.jsonl") : file;
        byte[] before = Files.readAllBytes(actual);
        assertThatThrownBy(() -> new FileJournal(root, source)).isInstanceOf(IOException.class);
        assertThat(Files.readAllBytes(actual)).isEqualTo(before);
    }

    @Test void selectedSourcesAndSchemasHaveSeparateFilesWithoutForeignHeaderAdoption() throws Exception {
        try (var journal = new FileJournal(root, source)) { journal.append(event(1, "")); }
        var otherDatabase = new FileJournal.Source("1234567890", "16385", "fixture");
        var otherSchema = new FileJournal.Source("1234567890", "16384", "other");
        try (var journal = new FileJournal(root, otherDatabase)) { assertThat(journal.read()).isEmpty(); }
        try (var journal = new FileJournal(root, otherSchema)) { assertThat(journal.read()).isEmpty(); }
        var otherDirectory = root.resolve(".local/journal/1234567890/16385/fixture");
        Files.copy(directory().resolve("events-000001.jsonl"), otherDirectory.resolve("events-000001.jsonl"),
                java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        assertThatThrownBy(() -> new FileJournal(root, otherDatabase)).isInstanceOf(IOException.class);
    }

    @ParameterizedTest @ValueSource(ints = {0, 1})
    void replayUsesTheWholeLineBudgetIncludingLf(int excess) throws Exception {
        var event = event(1, "bounded record");
        try (var journal = new FileJournal(root, source)) { journal.append(event); }
        var file = directory().resolve("events-000001.jsonl");
        var lines = Files.readAllLines(file);
        String body = lines.getLast();
        int padding = 16_778_239 + excess - body.getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
        Files.writeString(file, lines.getFirst() + "\n" + body + " ".repeat(padding) + "\n");
        if (excess == 0) {
            try (var journal = new FileJournal(root, source)) {
                assertThat(journal.read()).extracting(FileJournal.Receipt::event).containsExactly(event);
                assertThat(journal.append(event(2, "next")).sequence()).isEqualTo(2);
                assertThat(journal.read()).hasSize(2);
            }
        } else {
            byte[] before = Files.readAllBytes(file);
            assertThatThrownBy(() -> new FileJournal(root, source)).isInstanceOf(IOException.class).hasMessageContaining("bound");
            assertThat(Files.readAllBytes(file)).isEqualTo(before);
        }
    }

    @ParameterizedTest @ValueSource(strings = {"append", "after_write", "force", "close"})
    void ioFailuresAreStickyVisibleAndNeverRetriedOrReportedAsACompleteClose(String boundary) throws Exception {
        var armed = new AtomicBoolean(); var expected = new IOException("injected " + boundary);
        var journal = new FileJournal(root, source, 4096, at -> { if (armed.get() && at.equals(boundary)) throw expected; });
        if (boundary.equals("force") || boundary.equals("close")) journal.append(event(1, ""));
        armed.set(true);
        if (boundary.equals("append") || boundary.equals("after_write")) assertThatThrownBy(() -> journal.append(event(1, ""))).isSameAs(expected);
        else if (boundary.equals("force")) assertThatThrownBy(journal::flush).isSameAs(expected);
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).isNotSameAs(expected).hasMessageContaining("incomplete");
        assertThat(journal.failure()).contains(expected);
        assertThatThrownBy(journal::read).isSameAs(expected);
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).isNotSameAs(expected).hasMessageContaining("incomplete");
        try (var reopened = new FileJournal(root, source)) { assertThat(reopened.read()).hasSize(boundary.equals("append") ? 0 : 1); }
    }

    @Test void closeWaitsForSynchronousAppendAndRefusesLaterWrites() throws Exception {
        var entered = new CountDownLatch(1); var release = new CountDownLatch(1); var armed = new AtomicBoolean();
        var closeEntered = new CountDownLatch(1);
        var journal = new FileJournal(root, source, 4096, at -> {
            if (armed.get() && at.equals("append")) {
                entered.countDown();
                try { if (!release.await(10, TimeUnit.SECONDS)) throw new IOException("fixture timeout"); }
                catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new IOException(interrupted); }
            }
        });
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            armed.set(true);
            var append = workers.submit(() -> journal.append(event(1, "")));
            assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
            var closing = workers.submit(() -> { closeEntered.countDown(); journal.close(); return true; });
            assertThat(closeEntered.await(5, TimeUnit.SECONDS)).isTrue();
            assertThat(closing.isDone()).isFalse();
            release.countDown();
            assertThat(append.get(5, TimeUnit.SECONDS).sequence()).isEqualTo(1);
            assertThat(closing.get(5, TimeUnit.SECONDS)).isTrue();
        } finally { release.countDown(); journal.close(); }
        assertThatThrownBy(() -> journal.append(event(2, ""))).isInstanceOf(IOException.class).hasMessageContaining("closed");
        try (var reopened = new FileJournal(root, source)) { assertThat(reopened.read()).hasSize(1); }
    }

    @Test void concurrentAppendsHaveOneLocalSequenceAndRestartRead() throws Exception {
        try (var journal = new FileJournal(root, source, 2048); var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var tasks = new java.util.ArrayList<java.util.concurrent.Future<FileJournal.Receipt>>();
            for (int i = 1; i <= 16; i++) { int id = i; tasks.add(workers.submit(() -> journal.append(event(id, "")))); }
            var sequences = new java.util.ArrayList<Long>();
            for (var task : tasks) sequences.add(task.get(5, TimeUnit.SECONDS).sequence());
            assertThat(sequences).containsExactlyInAnyOrderElementsOf(java.util.stream.LongStream.rangeClosed(1, 16).boxed().toList());
            assertThat(journal.read()).hasSize(16);
        }
        try (var journal = new FileJournal(root, source, 2048)) { assertThat(journal.read()).hasSize(16); }
    }

    @Test void forceFailureDoesNotEraseAlreadyWrittenEvents() throws Exception {
        var armed = new AtomicBoolean(); var expected = new IOException("force unavailable");
        var journal = new FileJournal(root, source, 4096, at -> { if (armed.get() && at.equals("force")) throw expected; });
        journal.append(event(1, "action message")); journal.append(event(2, "call error"));
        armed.set(true);
        assertThatThrownBy(journal::flush).isSameAs(expected);
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).isNotSameAs(expected).hasMessageContaining("incomplete");
        try (var reopened = new FileJournal(root, source)) {
            assertThat(reopened.read()).extracting(receipt -> receipt.event().comment()).containsExactly("action message", "call error");
        }
    }

    @ParameterizedTest @ValueSource(strings = {"append", "force"})
    void tryWithResourcesKeepsTheOriginalOperationErrorAndReportsDistinctCleanupFailure(String boundary) throws Exception {
        var armed = new AtomicBoolean();
        var primary = new IOException("original operation failure");
        var cleanup = new IOException("independent close failure");
        var journal = new FileJournal(root, source, 4096, at -> {
            if (armed.get() && at.equals(boundary)) throw primary;
            if (armed.get() && at.equals("close")) throw cleanup;
        });
        if (boundary.equals("force")) journal.append(event(1, ""));
        Throwable observed = catchThrowable(() -> {
            try (journal) {
                armed.set(true);
                if (boundary.equals("append")) journal.append(event(1, ""));
                else journal.flush();
            }
        });
        assertThat(observed).isSameAs(primary);
        assertThat(observed.getSuppressed()).hasSize(1);
        assertThat(observed.getSuppressed()[0]).isInstanceOf(IOException.class).isNotSameAs(primary)
                .hasMessageContaining("incomplete").hasCause(cleanup);
        assertThat(journal.failure()).contains(primary);
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).isNotSameAs(primary).hasMessageContaining("incomplete");
        try (var reopened = new FileJournal(root, source)) { assertThat(reopened.read()).hasSize(boundary.equals("append") ? 0 : 1); }
    }

    @Test void ownNoticesAndForeignDiagnosticsSurviveASuccessfulCall() throws Exception {
        var protocol = new JournalProtocol();
        var first = event(1, "one"); var second = event(2, "two");
        var head = notice(protocol.encode(first));
        var foreign = new SQLWarning("ordinary server diagnostic", "01000");
        head.setNextWarning(foreign); foreign.setNextWarning(notice(protocol.encode(second)));
        var statement = mock(Statement.class);
        when(statement.getWarnings()).thenReturn(head);
        var diagnostics = new AtomicReference<List<SQLWarning>>();
        try (var journal = new FileJournal(root, source)) {
            var transport = new PgWarningChain<JournalProtocol.Event>(warning -> protocol.decode(warning, context), journal::append, diagnostics::set);
            String result = transport.execute(statement, call -> "ok");
            assertThat(result).isEqualTo("ok");
            assertThat(journal.read()).extracting(FileJournal.Receipt::event).containsExactly(first, second);
            assertThat(diagnostics.get()).hasSize(3).contains(foreign);
        }
        verify(statement).clearWarnings();
        verify(statement, never()).close();
    }

    @Test void failedPgCallKeepsReceivedNoticesAndAnOrdinaryJavaErrorEvent() throws Exception {
        var protocol = new JournalProtocol(); var emitted = event(1, "producer message");
        var statement = mock(Statement.class); when(statement.getWarnings()).thenReturn(notice(protocol.encode(emitted)));
        var cause = new IOException("fixture cause"); var primary = new SQLException("call failed", "XX001", 9, cause);
        var next = new SQLException("next"); primary.setNextException(next);
        var error = new JournalProtocol.Event(context, UUID.randomUUID(), OffsetDateTime.parse("2026-11-03T12:00:00Z"),
                "_$PerformError$_", 4, null, null, "", "", null, "", null, "PG call failed",
                null, null, "dev", null, "entrypoint");
        try (var journal = new FileJournal(root, source)) {
            var transport = new PgWarningChain<JournalProtocol.Event>(warning -> protocol.decode(warning, context), journal::append);
            try {
                transport.execute(statement, call -> { throw primary; });
                fail("PG error was hidden");
            } catch (SQLException actual) {
                assertThat((Throwable) actual).isSameAs(primary).hasCause(cause);
                assertThat(actual.getSQLState()).isEqualTo("XX001");
                assertThat(actual.getErrorCode()).isEqualTo(9);
                assertThat((Throwable) actual.getNextException()).isSameAs(next);
                journal.append(error); // Ordinary catch logging; no second PG invocation.
            }
            assertThat(journal.read()).extracting(FileJournal.Receipt::event).containsExactlyInAnyOrder(emitted, error);
        }
        verify(statement).clearWarnings();
        verify(statement, never()).close();
    }

    @Test void pgExceptionRemainsPrimaryWhenNoticeFileAppendFails() throws Exception {
        var protocol = new JournalProtocol(); var statement = mock(Statement.class);
        when(statement.getWarnings()).thenReturn(notice(protocol.encode(event(1, ""))));
        var primary = new SQLException("call failed", "XX001", 9);
        var ioFailure = new IOException("file append unavailable"); var attempts = new AtomicInteger();
        var journal = new FileJournal(root, source, 4096, at -> { if (at.equals("append")) throw ioFailure; });
        var transport = new PgWarningChain<JournalProtocol.Event>(warning -> protocol.decode(warning, context), journal::append);
        assertThatThrownBy(() -> transport.execute(statement, call -> { attempts.incrementAndGet(); throw primary; })).isSameAs(primary);
        assertThat(primary.getSuppressed()).hasSize(1);
        assertThat(primary.getSuppressed()[0]).isInstanceOf(SQLException.class).hasCause(ioFailure);
        assertThat(attempts).hasValue(1);
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).hasMessageContaining("incomplete");
        verify(statement, never()).clearWarnings();
        verify(statement, never()).close();
        try (var reopened = new FileJournal(root, source)) { assertThat(reopened.read()).isEmpty(); }
    }

    @Test void userResultMessagesStayInTheResponseAndAreNotJournalEvents() throws Exception {
        var protocol = new JournalProtocol(); var statement = mock(Statement.class);
        var userNotice = new PSQLWarning(new ServerErrorMessage("SNOTICE\0VNOTICE\0C00000\0M{\"msg\":[\"user message\"]}\0\0"));
        when(statement.getWarnings()).thenReturn(userNotice);
        var response = java.util.Map.of("msg", List.of("normal response message"));
        var diagnostics = new AtomicReference<List<SQLWarning>>();
        try (var journal = new FileJournal(root, source)) {
            var transport = new PgWarningChain<JournalProtocol.Event>(warning -> protocol.decode(warning, context), journal::append, diagnostics::set);
            Object result = transport.execute(statement, call -> response);
            assertThat(result).isSameAs(response);
            assertThat(journal.read()).isEmpty();
            assertThat(diagnostics.get()).containsExactly(userNotice);
        }
        verify(statement).clearWarnings();
    }

    @Test void successfulCallIsNotRetriedWhenNoticeFileAppendFails() throws Exception {
        var protocol = new JournalProtocol(); var statement = mock(Statement.class);
        when(statement.getWarnings()).thenReturn(notice(protocol.encode(event(1, ""))));
        var ioFailure = new IOException("file append unavailable"); var calls = new AtomicInteger();
        var journal = new FileJournal(root, source, 4096, at -> { if (at.equals("append")) throw ioFailure; });
        var transport = new PgWarningChain<JournalProtocol.Event>(warning -> protocol.decode(warning, context), journal::append);
        assertThatThrownBy(() -> transport.execute(statement, call -> { calls.incrementAndGet(); return "completed"; }))
                .isInstanceOf(SQLException.class).hasCause(ioFailure);
        assertThat(calls).hasValue(1);
        assertThatThrownBy(journal::close).isInstanceOf(IOException.class).hasMessageContaining("incomplete");
        verify(statement, never()).clearWarnings();
    }

    @Test void rejectsLinkedDirectoryBoundaries() throws Exception {
        var destination = Files.createDirectory(root.resolve("linked-destination")); var link = root.resolve(".local");
        if (System.getProperty("os.name").startsWith("Windows")) {
            var process = new ProcessBuilder("cmd.exe", "/c", "mklink", "/J", link.toString(), destination.toString())
                    .redirectErrorStream(true).start();
            assertThat(process.waitFor(10, TimeUnit.SECONDS)).isTrue();
            assertThat(process.exitValue()).as(new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)).isZero();
        } else Files.createSymbolicLink(link, destination);
        assertThatThrownBy(() -> new FileJournal(root, source)).isInstanceOf(IOException.class).hasMessageContaining("physical");
        try (var files = Files.list(destination)) { assertThat(files.toList()).isEmpty(); }
    }

    @Test void rejectsInvalidIdentityAndNonDirectoryBoundariesWithoutEscapingTheRoot() throws Exception {
        assertThatThrownBy(() -> new FileJournal.Source("0", "1", "fixture")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new FileJournal.Source("1", "1", "../foreign")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new FileJournal.Source("1", "4294967296", "fixture")).isInstanceOf(IllegalArgumentException.class);
        Files.writeString(root.resolve(".local"), "occupied");
        assertThatThrownBy(() -> new FileJournal(root, source)).isInstanceOf(IOException.class);
        assertThat(Files.readString(root.resolve(".local"))).isEqualTo("occupied");
    }

    private Path directory() { return root.resolve(".local/journal/1234567890/16384/fixture"); }
    private JournalProtocol.Event event(int number, String comment) {
        return new JournalProtocol.Event(context, UUID.fromString("00000000-0000-4000-8000-" + String.format(java.util.Locale.ROOT, "%012x", number)),
                OffsetDateTime.parse("2026-11-03T12:00:00Z"), "_$Data$_.Update", 3,
                null, null, "", "", null, "", null, comment, null, null, "dev", null, "save_obj");
    }
    private PSQLWarning notice(String primary) {
        return new PSQLWarning(new ServerErrorMessage("SNOTICE\0VNOTICE\0CT2L01\0M" + primary + "\0\0"));
    }
}
