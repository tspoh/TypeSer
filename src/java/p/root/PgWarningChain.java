package p.root;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Unwired warning transport primitive. The injected decoder owns recognition and validation;
 * this class defines no production journal envelope or transaction outcome policy.
 * Use each JDBC source exclusively and drain before an operation that can discard warnings.
 * This primitive neither operates on rows/resources nor orders or deduplicates different sources.
 * Events reaching the sink are not evidence of a database commit.
 */
public final class PgWarningChain<E> {
    @FunctionalInterface
    public interface Decoder<E> {
        /** Empty means foreign warning; a recognized malformed envelope must throw. */
        Optional<E> decode(SQLWarning warning) throws Exception;
    }

    @FunctionalInterface
    public interface Sink<E> {
        void accept(E event) throws Exception;
    }

    @FunctionalInterface
    public interface SqlCall<T> {
        /** Finish reading results here, without closing or reusing the statement. */
        T run(Statement statement) throws SQLException;
    }

    @FunctionalInterface
    public interface JdbcCall<S, T> {
        /** Finish the intended call without closing or reusing its warning source. */
        T run(S source) throws SQLException;
    }

    @FunctionalInterface
    public interface Diagnostics {
        /**
         * Receives the entire validated chain, including foreign warnings, before delivery/clear.
         * The list is unmodifiable; its original SQLWarning objects must not be mutated.
         * This is an explicit diagnostic callback, not a deep-immutable warning receipt.
         */
        void accept(List<SQLWarning> warnings) throws Exception;
    }

    private interface WarningSource {
        SQLWarning read() throws SQLException;
        void clear() throws SQLException;
    }

    @FunctionalInterface
    private interface Operation<T> { T run() throws SQLException; }

    private final Decoder<E> decoder;
    private final Sink<E> sink;
    private final Diagnostics diagnostics;

    /** Retains the original filtering/clear semantics; no diagnostic receipt is promised. */
    public PgWarningChain(Decoder<E> decoder, Sink<E> sink) {
        this(decoder, sink, warnings -> {});
    }

    public PgWarningChain(Decoder<E> decoder, Sink<E> sink, Diagnostics diagnostics) {
        this.decoder = Objects.requireNonNull(decoder);
        this.sink = Objects.requireNonNull(sink);
        this.diagnostics = Objects.requireNonNull(diagnostics);
    }

    /** Post-call drain, retaining the original API. Pre-drain before destructive calls is the owner's job. */
    public <T> T execute(Statement statement, SqlCall<T> call) throws SQLException {
        return execute(source(statement), () -> call.run(statement));
    }

    /** Post-call drain only. The caller must pre-drain before row advance or implicit clear. */
    public <T> T execute(ResultSet result, JdbcCall<ResultSet, T> call) throws SQLException {
        return execute(source(result), () -> call.run(result));
    }

    /** Does not commit, roll back, close, or infer a transaction outcome. */
    public <T> T execute(Connection connection, JdbcCall<Connection, T> call) throws SQLException {
        return execute(source(connection), () -> call.run(connection));
    }

    private <T> T execute(WarningSource source, Operation<T> call) throws SQLException {
        T result;
        try {
            result = call.run();
        } catch (SQLException | RuntimeException | Error primary) {
            try {
                drain(source);
            } catch (SQLException | RuntimeException | Error secondary) {
                if (secondary != primary) primary.addSuppressed(secondary);
            }
            throw primary;
        }
        drain(source);
        return result;
    }

    /**
     * Snapshots and validates the complete chain before delivery, including warnings after
     * foreign messages. Clears only after all deliveries succeed. A failed sink or cleanup
     * can leave an already observed prefix; diagnostics can also fail. Retry/deduplication belongs to the owner.
     * This method neither retries nor clears evidence after failure.
     */
    public void drain(Statement statement) throws SQLException {
        drain(source(statement));
    }

    /** Pre-drain before next/row advance: JDBC may discard the current row's warnings. */
    public void drain(ResultSet result) throws SQLException {
        drain(source(result));
    }

    public void drain(Connection connection) throws SQLException {
        drain(source(connection));
    }

    private void drain(WarningSource source) throws SQLException {
        var warnings = new ArrayList<SQLWarning>();
        var seen = Collections.newSetFromMap(new IdentityHashMap<SQLWarning, Boolean>());
        SQLException current = source.read();
        while (current != null) {
            if (!(current instanceof SQLWarning warning)) {
                throw new SQLException("Non-warning exception in JDBC warning chain", current);
            }
            if (!seen.add(warning)) throw new SQLException("Cyclic JDBC warning chain");
            warnings.add(warning);
            current = warning.getNextException();
        }

        var events = new ArrayList<E>();
        try {
            for (var warning : warnings) {
                Objects.requireNonNull(decoder.decode(warning), "Decoder returned null").ifPresent(events::add);
            }
            diagnostics.accept(List.copyOf(warnings));
            for (var event : events) sink.accept(event);
        } catch (Exception failure) {
            throw new SQLException("JDBC warning handling failed", failure);
        }
        source.clear();
    }

    private WarningSource source(Statement statement) {
        Objects.requireNonNull(statement);
        return new WarningSource() {
            @Override public SQLWarning read() throws SQLException { return statement.getWarnings(); }
            @Override public void clear() throws SQLException { statement.clearWarnings(); }
        };
    }

    private WarningSource source(ResultSet result) {
        Objects.requireNonNull(result);
        return new WarningSource() {
            @Override public SQLWarning read() throws SQLException { return result.getWarnings(); }
            @Override public void clear() throws SQLException { result.clearWarnings(); }
        };
    }

    private WarningSource source(Connection connection) {
        Objects.requireNonNull(connection);
        return new WarningSource() {
            @Override public SQLWarning read() throws SQLException { return connection.getWarnings(); }
            @Override public void clear() throws SQLException { connection.clearWarnings(); }
        };
    }
}
