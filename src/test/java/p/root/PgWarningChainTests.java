package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.sql.Connection;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PgWarningChainTests {
    // Deliberately test-only: neither this marker nor the payload defines a production wire format.
    record Event(int id) {}

    Optional<Event> decode(SQLWarning warning) {
        if (!"fixture-journal".equals(warning.getSQLState())) return Optional.empty();
        String message = warning.getMessage();
        if (message == null || !message.startsWith("event:")) throw new IllegalArgumentException("Malformed fixture envelope");
        int id = Integer.parseInt(message.substring(6));
        if (id <= 0) throw new IllegalArgumentException("Invalid fixture event id");
        return Optional.of(new Event(id));
    }

    SQLWarning event(int id) { return new SQLWarning("event:" + id, "fixture-journal", id); }

    Statement statement(SQLWarning warning) throws SQLException {
        var statement = mock(Statement.class);
        var pending = new SQLWarning[] { warning };
        when(statement.getWarnings()).thenAnswer(invocation -> pending[0]);
        doAnswer(invocation -> { pending[0] = null; return null; }).when(statement).clearWarnings();
        return statement;
    }

    SQLWarning chain(SQLWarning... warnings) {
        for (int i = 1; i < warnings.length; i++) warnings[i - 1].setNextWarning(warnings[i]);
        return warnings[0];
    }

    @Test void successDrainsWholeChainInOrderBeforeCloseAndDoesNotRedeliver() throws Exception {
        var foreign = new SQLWarning("event:999", "foreign", 99);
        var statement = statement(chain(foreign, event(1), new SQLWarning("unrelated"), event(2)));
        var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, value -> {
            verify(statement, never()).close();
            delivered.add(value);
        });
        try (statement) {
            assertEquals("result", handler.execute(statement, sql -> {
                assertSame(statement, sql);
                assertTrue(delivered.isEmpty());
                return "result";
            }));
            assertEquals(List.of(new Event(1), new Event(2)), delivered);
            handler.drain(statement);
            assertEquals(2, delivered.size());
            verify(statement, times(2)).clearWarnings();
            verify(statement, never()).close();
        }
        verify(statement).close();
    }

    @Test void sqlFailureDrainsCompleteChainAndPreservesAllPrimaryDiagnostics() throws Exception {
        var statement = statement(chain(event(1), new SQLWarning("foreign"), event(2)));
        var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, delivered::add);
        var primary = new SQLException("original", "40001", 17, new IOException("original cause"));
        var next = new SQLException("server detail", "XX001", 18);
        primary.setNextException(next);
        var prior = new IOException("prior suppressed");
        primary.addSuppressed(prior);
        var thrown = assertThrows(SQLException.class, () -> handler.execute(statement, sql -> { throw primary; }));
        assertSame(primary, thrown);
        assertEquals("original", thrown.getMessage());
        assertEquals("40001", thrown.getSQLState());
        assertEquals(17, thrown.getErrorCode());
        assertEquals("original cause", thrown.getCause().getMessage());
        assertSame(next, thrown.getNextException());
        assertArrayEquals(new Throwable[] { prior }, thrown.getSuppressed());
        assertEquals(List.of(new Event(1), new Event(2)), delivered);
        verify(statement).clearWarnings();
        handler.drain(statement);
        assertEquals(2, delivered.size());
    }

    @Test void foreignOnlyAndEmptyChainsNeverReachSink() throws Exception {
        var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, delivered::add);
        var foreign = statement(chain(new SQLWarning((String) null), new SQLWarning("event:1", "other")));
        handler.drain(foreign);
        handler.drain(statement(null));
        assertTrue(delivered.isEmpty());
        verify(foreign).clearWarnings();
    }

    @Test void recognizedMalformedEnvelopePreventsDeliveryAndKeepsWarnings() throws Exception {
        for (String message : new String[] { null, "garbage", "event:", "event:NaN", "event:0", "event:-1" }) {
            var malformed = new SQLWarning(message, "fixture-journal");
            var statement = statement(chain(event(1), malformed, event(2)));
            var delivered = new ArrayList<Event>();
            var handler = new PgWarningChain<Event>(this::decode, delivered::add);
            var failure = assertThrows(SQLException.class, () -> handler.drain(statement));
            assertInstanceOf(IllegalArgumentException.class, failure.getCause());
            assertTrue(delivered.isEmpty());
            assertNotNull(statement.getWarnings());
            verify(statement, never()).clearWarnings();
        }
    }

    @Test void sinkFailureOnSuccessIsVisibleAndDoesNotClearOrRetry() throws Exception {
        var statement = statement(chain(event(1), event(2), event(3)));
        var attempted = new ArrayList<Event>();
        var io = new IOException("fake sink unavailable");
        var handler = new PgWarningChain<Event>(this::decode, value -> {
            attempted.add(value);
            if (value.id() == 2) throw io;
        });
        var failure = assertThrows(SQLException.class, () -> handler.execute(statement, sql -> "ok"));
        assertSame(io, failure.getCause());
        assertEquals(List.of(new Event(1), new Event(2)), attempted);
        verify(statement, never()).clearWarnings();
        verify(statement, times(1)).getWarnings();
    }

    @Test void sinkFailureIsSuppressedOnOriginalSqlException() throws Exception {
        var statement = statement(event(1));
        var io = new IOException("fake sink unavailable");
        var handler = new PgWarningChain<Event>(this::decode, value -> { throw io; });
        var cause = new IOException("original cause");
        var primary = new SQLException("original", "23505", 42, cause);
        var next = new SQLException("detail");
        primary.setNextException(next);
        var prior = new IOException("earlier diagnostic");
        primary.addSuppressed(prior);
        assertSame(primary, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> { throw primary; })));
        assertEquals("original", primary.getMessage());
        assertEquals("23505", primary.getSQLState());
        assertEquals(42, primary.getErrorCode());
        assertSame(cause, primary.getCause());
        assertSame(next, primary.getNextException());
        assertSame(prior, primary.getSuppressed()[0]);
        assertSame(io, primary.getSuppressed()[1].getCause());
        assertEquals(2, primary.getSuppressed().length);
        verify(statement, never()).clearWarnings();
    }

    @Test void warningReadFailureIsVisibleOrSecondaryAndNeverClears() throws Exception {
        var statement = mock(Statement.class);
        var readFailure = new SQLException("cannot read warnings");
        when(statement.getWarnings()).thenThrow(readFailure);
        var handler = new PgWarningChain<Event>(this::decode, value -> fail("No delivery"));
        assertSame(readFailure, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> 1)));
        var primary = new SQLException("call failed");
        assertSame(primary, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> { throw primary; })));
        assertArrayEquals(new Throwable[] { readFailure }, primary.getSuppressed());
        verify(statement, never()).clearWarnings();
    }

    @Test void cleanupFailureIsVisibleOrSecondaryWithoutRetryingDelivery() throws Exception {
        var statement = statement(event(1));
        var cleanup = new SQLException("cannot clear warnings");
        doThrow(cleanup).when(statement).clearWarnings();
        var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, delivered::add);
        assertSame(cleanup, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> 1)));
        assertEquals(List.of(new Event(1)), delivered);
        var primary = new SQLException("call failed");
        assertSame(primary, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> { throw primary; })));
        assertArrayEquals(new Throwable[] { cleanup }, primary.getSuppressed());
        assertEquals(List.of(new Event(1), new Event(1)), delivered); // Explicit retry can duplicate; no exactly-once claim.
        verify(statement, times(2)).getWarnings();
    }

    @Test void brokenAndCyclicChainsFailBeforeDelivery() throws Exception {
        var broken = event(1);
        var unexpected = new SQLException("not a warning");
        broken.setNextException(unexpected);
        var cyclic = event(2);
        cyclic.setNextWarning(cyclic);
        for (var head : List.of(broken, cyclic)) {
            var statement = statement(head);
            var handler = new PgWarningChain<Event>(this::decode, value -> fail("No delivery"));
            var failure = assertThrows(SQLException.class, () -> handler.drain(statement));
            if (head == broken) assertSame(unexpected, failure.getCause());
            else assertEquals("Cyclic JDBC warning chain", failure.getMessage());
            verify(statement, never()).clearWarnings();
        }
    }

    @Test void reuseDrainsNewWarningsWithoutKeepingStateAcrossStatements() throws Exception {
        var first = mock(Statement.class);
        when(first.getWarnings()).thenReturn(event(1), event(2), null);
        var second = statement(event(3));
        var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, delivered::add);
        int firstResult = handler.execute(first, sql -> 10);
        int secondResult = handler.execute(first, sql -> 20);
        assertEquals(10, firstResult);
        assertEquals(20, secondResult);
        handler.drain(first);
        handler.drain(second);
        assertEquals(List.of(new Event(1), new Event(2), new Event(3)), delivered);
        var order = inOrder(first);
        order.verify(first).getWarnings(); order.verify(first).clearWarnings();
        order.verify(first).getWarnings(); order.verify(first).clearWarnings();
        order.verify(first).getWarnings(); order.verify(first).clearWarnings();
    }

    @Test void runtimeCallFailureAlsoRetainsSecondaryDiagnostics() throws Exception {
        var statement = statement(event(1));
        var primary = new IllegalStateException("call failed");
        var io = new IOException("sink failed");
        var handler = new PgWarningChain<Event>(this::decode, value -> { throw io; });
        assertSame(primary, assertThrows(IllegalStateException.class, () -> handler.execute(statement, sql -> { throw primary; })));
        assertSame(io, primary.getSuppressed()[0].getCause());
    }

    @Test void malformedEnvelopeIsSecondaryToOriginalSqlFailure() throws Exception {
        var statement = statement(new SQLWarning("broken", "fixture-journal"));
        var handler = new PgWarningChain<Event>(this::decode, value -> fail("No delivery"));
        var primary = new SQLException("original", "40001", 42);
        assertSame(primary, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> { throw primary; })));
        assertInstanceOf(IllegalArgumentException.class, primary.getSuppressed()[0].getCause());
        verify(statement, never()).clearWarnings();
    }

    @Test void decoderContractViolationDoesNotSilentlyDropWarning() throws Exception {
        var statement = statement(event(1));
        var handler = new PgWarningChain<Event>(warning -> null, value -> fail("No delivery"));
        var failure = assertThrows(SQLException.class, () -> handler.drain(statement));
        assertInstanceOf(NullPointerException.class, failure.getCause());
        verify(statement, never()).clearWarnings();
    }

    @Test void sinkErrorDoesNotReplacePrimarySqlFailure() throws Exception {
        var statement = statement(event(1));
        var sinkError = new AssertionError("fake sink error");
        var handler = new PgWarningChain<Event>(this::decode, value -> { throw sinkError; });
        var primary = new SQLException("original");
        assertSame(primary, assertThrows(SQLException.class, () -> handler.execute(statement, sql -> { throw primary; })));
        assertArrayEquals(new Throwable[] { sinkError }, primary.getSuppressed());
        verify(statement, never()).clearWarnings();
    }

    @ParameterizedTest @ValueSource(strings = {"statement", "result", "connection"})
    void typedSourcesShareFullValidationDiagnosticsDeliveryAndClearOrder(String kind) throws Exception {
        var first = event(1); var foreign = new SQLWarning("ordinary", "01000", 9); var last = event(2);
        var probe = new SourceProbe(kind, chain(first, foreign, last));
        var delivered = new ArrayList<Event>();
        var snapshots = new ArrayList<List<SQLWarning>>();
        var handler = new PgWarningChain<Event>(warning -> {
            probe.trace.add("decode:" + warning.getMessage()); return decode(warning);
        }, value -> {
            probe.trace.add("event:" + value.id()); delivered.add(value);
        }, warnings -> {
            probe.trace.add("diagnostics"); snapshots.add(warnings);
            assertEquals(List.of(first, foreign, last), warnings);
            assertThrows(UnsupportedOperationException.class, () -> warnings.add(event(3)));
            assertSame(first, probe.pending);
        });
        assertEquals("answer", probe.execute(handler, () -> { probe.trace.add("call"); return "answer"; }));
        assertEquals(List.of("call", "read", "decode:event:1", "decode:ordinary", "decode:event:2",
                "diagnostics", "event:1", "event:2", "clear"), probe.trace);
        assertEquals(List.of(new Event(1), new Event(2)), delivered);
        assertNull(probe.pending);
        assertEquals(List.of(first, foreign, last), snapshots.getFirst()); // References survive clear, not an immutable Throwable graph.
        assertEquals("01000", snapshots.getFirst().get(1).getSQLState());
        assertEquals(9, snapshots.getFirst().get(1).getErrorCode());
        probe.assertNoLifecycleOperations();
    }

    @ParameterizedTest @ValueSource(strings = {"statement", "result", "connection"})
    void explicitDiagnosticsSeeForeignOnlyAndEmptySnapshots(String kind) throws Exception {
        var foreign = new SQLWarning((String) null, "foreign", 13);
        var probe = new SourceProbe(kind, foreign);
        var snapshots = new ArrayList<List<SQLWarning>>();
        var handler = new PgWarningChain<Event>(this::decode, value -> fail("Foreign warning is not an event"), snapshots::add);
        probe.drain(handler); probe.drain(handler);
        assertEquals(List.of(List.of(foreign), List.of()), snapshots);
        assertNull(snapshots.getFirst().getFirst().getMessage());
        assertEquals(List.of("read", "clear", "read", "clear"), probe.trace);
        probe.assertNoLifecycleOperations();
    }

    static Stream<Arguments> sourcesFailuresAndPrimary() {
        return Stream.of("statement", "result", "connection").flatMap(kind ->
                Stream.of("read", "decode", "diagnostic", "sink", "clear").flatMap(stage ->
                        Stream.of(false, true).map(primary -> Arguments.of(kind, stage, primary))));
    }

    @ParameterizedTest @MethodSource("sourcesFailuresAndPrimary")
    void failuresDoNotClearRetryOrReplaceTheOriginalSqlThrowable(String kind, String stage, boolean hasPrimary) throws Exception {
        var probe = new SourceProbe(kind, chain(event(1), event(2)));
        var secondary = new SQLException("injected " + stage, "58000", 71);
        if (stage.equals("read")) probe.readFailure = secondary;
        if (stage.equals("clear")) probe.clearFailure = secondary;
        var attempted = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(warning -> {
            probe.trace.add("decode");
            if (stage.equals("decode")) throw secondary;
            return decode(warning);
        }, value -> {
            probe.trace.add("event"); attempted.add(value);
            if (stage.equals("sink")) throw secondary;
        }, warnings -> {
            probe.trace.add("diagnostic");
            if (stage.equals("diagnostic")) throw secondary;
        });
        var primary = new SQLException("original", "40001", 42, new IOException("original cause"));
        var next = new SQLException("original next", "XX000", 17); primary.setNextException(next);
        var earlier = new IOException("earlier"); primary.addSuppressed(earlier);
        var thrown = assertThrows(SQLException.class, () -> probe.execute(handler, () -> {
            probe.trace.add("call"); if (hasPrimary) throw primary; return 1;
        }));
        Throwable handling;
        if (hasPrimary) {
            assertSame(primary, thrown); assertEquals("40001", thrown.getSQLState()); assertEquals(42, thrown.getErrorCode());
            assertEquals("original cause", thrown.getCause().getMessage()); assertSame(next, thrown.getNextException());
            assertSame(earlier, thrown.getSuppressed()[0]); assertEquals(2, thrown.getSuppressed().length);
            handling = thrown.getSuppressed()[1];
        } else handling = thrown;
        if (stage.equals("read") || stage.equals("clear")) assertSame(secondary, handling);
        else assertSame(secondary, handling.getCause());
        assertEquals(1, probe.trace.stream().filter("read"::equals).count());
        assertEquals(1, probe.trace.stream().filter("call"::equals).count());
        assertEquals(stage.equals("clear") ? 1 : 0, probe.trace.stream().filter("clear"::equals).count());
        assertNotNull(probe.pending);
        assertEquals(stage.equals("sink") ? 1 : stage.equals("clear") ? 2 : 0, attempted.size());
        probe.assertNoLifecycleOperations();
    }

    static Stream<Arguments> sourcesAndPrimaryTypes() {
        return Stream.of("statement", "result", "connection").flatMap(kind ->
                Stream.of("sql", "runtime", "error").map(type -> Arguments.of(kind, type)));
    }

    @ParameterizedTest @MethodSource("sourcesAndPrimaryTypes")
    void primaryIdentitySurvivesAnErrorDuringDiagnostics(String kind, String type) throws Exception {
        var probe = new SourceProbe(kind, event(1));
        Throwable primary = primary(type);
        var prior = new IOException("prior"); primary.addSuppressed(prior);
        var secondary = new AssertionError("diagnostic failure");
        var handler = new PgWarningChain<Event>(this::decode, value -> fail("No delivery after diagnostic error"),
                warnings -> { throw secondary; });
        var observed = assertThrows(Throwable.class, () -> probe.execute(handler, () -> { throwPrimary(primary); return null; }));
        assertSame(primary, observed);
        assertArrayEquals(new Throwable[]{prior, secondary}, primary.getSuppressed());
        assertEquals(List.of("read"), probe.trace);
        assertNotNull(probe.pending);
    }

    @ParameterizedTest @MethodSource("sourcesAndPrimaryTypes")
    void identicalReadAndPrimaryFailuresNeverSelfSuppress(String kind, String type) throws Exception {
        var probe = new SourceProbe(kind, event(1));
        Throwable primary = primary(type); probe.readFailure = primary;
        var handler = new PgWarningChain<Event>(this::decode, value -> fail("No delivery"));
        assertSame(primary, assertThrows(Throwable.class, () -> probe.execute(handler, () -> { throwPrimary(primary); return null; })));
        assertEquals(0, primary.getSuppressed().length);
        assertEquals(List.of("read"), probe.trace);
    }

    @ParameterizedTest @ValueSource(strings = {"statement", "result", "connection"})
    void invalidEntireChainsNeverReachDiagnosticOrEventSinks(String kind) throws Exception {
        var cyclic = event(2); cyclic.setNextWarning(cyclic);
        var broken = event(2); broken.setNextException(new SQLException("not SQLWarning"));
        for (var head : List.of(chain(event(1), new SQLWarning("bad", "fixture-journal")), cyclic, broken)) {
            var probe = new SourceProbe(kind, head);
            var handler = new PgWarningChain<Event>(this::decode, value -> fail("No event prefix before validation"),
                    warnings -> fail("No diagnostic receipt before validation"));
            assertThrows(SQLException.class, () -> probe.drain(handler));
            assertSame(head, probe.pending);
            assertEquals(List.of("read"), probe.trace);
        }
    }

    @ParameterizedTest @ValueSource(strings = {"statement", "result", "connection"})
    void nullDecoderAndMidChainReadFailureRetainEvidence(String kind) throws Exception {
        var nullProbe = new SourceProbe(kind, event(1));
        var nullHandler = new PgWarningChain<Event>(warning -> null, value -> fail("No delivery"));
        assertInstanceOf(NullPointerException.class, assertThrows(SQLException.class, () -> nullProbe.drain(nullHandler)).getCause());
        assertEquals(List.of("read"), nullProbe.trace);
        var head = mock(SQLWarning.class); var brokenRead = new IllegalStateException("tail read failed");
        when(head.getNextException()).thenThrow(brokenRead);
        var probe = new SourceProbe(kind, head);
        var handler = new PgWarningChain<Event>(warning -> { fail("Snapshot must finish first"); return Optional.empty(); },
                value -> fail("No delivery"), warnings -> fail("No diagnostics"));
        assertSame(brokenRead, assertThrows(IllegalStateException.class, () -> probe.drain(handler)));
        assertEquals(List.of("read"), probe.trace);
    }

    @Test void resultRowAdvanceRequiresExplicitPreDrainAndThenCapturesNewTail() throws Exception {
        var probe = new SourceProbe("result", event(1)); var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, value -> { probe.trace.add("event:" + value.id()); delivered.add(value); });
        when(probe.result.next()).thenAnswer(invocation -> { probe.trace.add("advance"); probe.pending = event(2); return true; });
        probe.drain(handler); // The owner pre-drains before the mock next discards the current row's warnings.
        boolean advanced = handler.execute(probe.result, ResultSet::next);
        assertTrue(advanced);
        assertEquals(List.of("read", "event:1", "clear", "advance", "read", "event:2", "clear"), probe.trace);
        assertEquals(List.of(new Event(1), new Event(2)), delivered);
    }

    @Test void statementReexecutionRequiresExplicitPreDrainBeforeItsImplicitClear() throws Exception {
        var probe = new SourceProbe("statement", event(1)); var delivered = new ArrayList<Event>();
        var handler = new PgWarningChain<Event>(this::decode, value -> { probe.trace.add("event:" + value.id()); delivered.add(value); });
        when(probe.statement.execute("fixture")).thenAnswer(invocation -> { probe.trace.add("reexecute"); probe.pending = event(2); return true; });
        probe.drain(handler);
        boolean executed = handler.execute(probe.statement, statement -> statement.execute("fixture"));
        assertTrue(executed);
        assertEquals(List.of("read", "event:1", "clear", "reexecute", "read", "event:2", "clear"), probe.trace);
        assertEquals(List.of(new Event(1), new Event(2)), delivered);
    }

    @Test void callerClearIsExplicitAndDoesNotMakeDifferentSourcesACombinedWireOrder() throws Exception {
        var connection = new SourceProbe("connection", event(3));
        var result = new SourceProbe("result", event(1));
        var statement = new SourceProbe("statement", event(2));
        var delivered = new ArrayList<Event>(); var diagnostics = new ArrayList<List<SQLWarning>>();
        var handler = new PgWarningChain<Event>(this::decode, delivered::add, diagnostics::add);
        connection.drain(handler); connection.connection.clearWarnings();
        statement.drain(handler); result.drain(handler);
        assertEquals(List.of(new Event(3), new Event(2), new Event(1)), delivered); // Invocation order, not a claim about wire order.
        assertEquals(3, diagnostics.size());
        assertEquals(List.of("read", "clear", "clear"), connection.trace);
        result.pending = event(4); result.drain(handler);
        assertEquals(List.of(new Event(3), new Event(2), new Event(1), new Event(4)), delivered);
        assertEquals(4, diagnostics.size());
    }

    private Throwable primary(String type) {
        return switch (type) {
            case "sql" -> new SQLException("original", "40001", 23, new IOException("cause"));
            case "runtime" -> new IllegalStateException("original", new IOException("cause"));
            case "error" -> new AssertionError("original");
            default -> throw new IllegalArgumentException(type);
        };
    }

    private void throwPrimary(Throwable primary) throws SQLException {
        if (primary instanceof SQLException sql) throw sql;
        if (primary instanceof RuntimeException runtime) throw runtime;
        if (primary instanceof Error error) throw error;
        throw new AssertionError(primary);
    }

    @FunctionalInterface
    private interface Action<T> { T run() throws SQLException; }

    private final class SourceProbe {
        private final String kind;
        private final Statement statement = mock(Statement.class);
        private final ResultSet result = mock(ResultSet.class);
        private final Connection connection = mock(Connection.class);
        private final List<String> trace = new ArrayList<>();
        private SQLWarning pending;
        private Throwable readFailure;
        private Throwable clearFailure;

        private SourceProbe(String kind, SQLWarning head) throws SQLException {
            this.kind = kind; this.pending = head;
            switch (kind) {
                case "statement" -> {
                    when(statement.getWarnings()).thenAnswer(invocation -> read());
                    doAnswer(invocation -> { clear(); return null; }).when(statement).clearWarnings();
                }
                case "result" -> {
                    when(result.getWarnings()).thenAnswer(invocation -> read());
                    doAnswer(invocation -> { clear(); return null; }).when(result).clearWarnings();
                }
                case "connection" -> {
                    when(connection.getWarnings()).thenAnswer(invocation -> read());
                    doAnswer(invocation -> { clear(); return null; }).when(connection).clearWarnings();
                }
                default -> throw new IllegalArgumentException(kind);
            }
        }

        private SQLWarning read() throws Throwable {
            trace.add("read"); if (readFailure != null) throw readFailure; return pending;
        }

        private void clear() throws Throwable {
            trace.add("clear"); if (clearFailure != null) throw clearFailure; pending = null;
        }

        private void drain(PgWarningChain<Event> handler) throws SQLException {
            switch (kind) {
                case "statement" -> handler.drain(statement);
                case "result" -> handler.drain(result);
                case "connection" -> handler.drain(connection);
                default -> throw new IllegalArgumentException(kind);
            }
        }

        private <T> T execute(PgWarningChain<Event> handler, Action<T> action) throws SQLException {
            return switch (kind) {
                case "statement" -> handler.execute(statement, value -> { assertSame(statement, value); return action.run(); });
                case "result" -> handler.execute(result, value -> { assertSame(result, value); return action.run(); });
                case "connection" -> handler.execute(connection, value -> { assertSame(connection, value); return action.run(); });
                default -> throw new IllegalArgumentException(kind);
            };
        }

        private void assertNoLifecycleOperations() throws SQLException {
            verify(statement, never()).close(); verify(result, never()).close(); verify(result, never()).next();
            verify(connection, never()).close(); verify(connection, never()).commit(); verify(connection, never()).rollback();
        }
    }
}
