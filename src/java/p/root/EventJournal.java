package p.root;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Synchronous journal ownership. It observes calls and never owns their transactions. */
@Component
public final class EventJournal implements AutoCloseable {
    private final Path root;
    private final boolean useProjectLayout;
    private final JournalProtocol protocol = new JournalProtocol();
    private final Map<FileJournal.Source, FileJournal> writers = new LinkedHashMap<>();
    private SQLException failure;
    private boolean closed;

    @Autowired
    public EventJournal(@Value("${event-journal.directory:}") String directory) {
        useProjectLayout = directory.isEmpty();
        root = useProjectLayout ? ApplicationRegistry.projectRoot() : Path.of(directory);
        if (!root.isAbsolute()) throw new IllegalArgumentException("event-journal.directory must be absolute");
    }

    public EventJournal() { this(""); }

    EventJournal(Path root) { this.root = root; useProjectLayout = true; }

    /** Prepare on the actual phase connection, before business starts, never from an error handler. */
    public FileJournal.Source prepare(Connection connection, String schema) throws SQLException {
        try {
            synchronized (this) { requireAvailable(); }
            new JournalProtocol.Context(schema);
            FileJournal.Source source;
            try (var statement = connection.createStatement(); var result = statement.executeQuery(
                    "SELECT system_identifier, (SELECT oid::text FROM pg_catalog.pg_database "
                            + "WHERE datname=pg_catalog.current_database()) FROM pg_catalog.pg_control_system()")) {
                if (!result.next()) throw new SQLException("Journal source identity is unavailable");
                long system = result.getLong(1);
                if (result.wasNull()) throw new SQLException("Journal source identity is unavailable");
                source = new FileJournal.Source(Long.toUnsignedString(system), result.getString(2), schema);
                if (result.next()) throw new SQLException("Journal source identity is ambiguous");
            }
            synchronized (this) {
                requireAvailable();
                if (!writers.containsKey(source)) writers.put(source, useProjectLayout
                        ? new FileJournal(root, source) : FileJournal.inDirectory(root, source));
            }
            return source;
        } catch (SQLException | IOException | RuntimeException | Error error) {
            failed("prepare", error, null);
            throw new SQLException("Event journal preparation failed", sqlState(error));
        }
    }

    public void drain(FileJournal.Source source, Statement statement, Throwable primary) {
        try { transport(source).drain(statement); }
        catch (SQLException | RuntimeException | Error error) { failed("statement-drain", error, primary); }
    }

    public void drain(FileJournal.Source source, ResultSet result, Throwable primary) {
        try { transport(source).drain(result); }
        catch (SQLException | RuntimeException | Error error) { failed("result-drain", error, primary); }
    }

    public void drain(FileJournal.Source source, Connection connection, Throwable primary) {
        try { transport(source).drain(connection); }
        catch (SQLException | RuntimeException | Error error) { failed("connection-drain", error, primary); }
    }

    private PgWarningChain<JournalProtocol.Event> transport(FileJournal.Source source) throws SQLException {
        synchronized (this) { requireAvailable(); requireWriter(source); }
        return new PgWarningChain<>(warning -> protocol.decode(warning, new JournalProtocol.Context(source.schema())),
                event -> append(source, event), warnings -> {
                    for (var warning : warnings) {
                        if (!(warning instanceof org.postgresql.util.PSQLWarning) || !"T2L01".equals(warning.getSQLState())) {
                            System.getLogger(getClass().getName()).log(System.Logger.Level.WARNING,
                                    "Foreign JDBC diagnostic type={0} sqlstate={1}", warning.getClass().getName(), sqlState(warning));
                        }
                    }
                });
    }

    public void callFailed(FileJournal.Source source, String application, String operation, String stage, Throwable primary) {
        outcome(source, application, operation, "_$PerformError$_", stage, false, primary);
    }

    /** Final-only operations call this after their existing commit/rollback decision, outside its catch. */
    public void outcome(FileJournal.Source source, String application, String operation, String event,
                        String stage, boolean success, Throwable primary) {
        try {
            var random = UUID.randomUUID();
            var id = new UUID(random.getMostSignificantBits(), (random.getLeastSignificantBits() & ~0xffffL) | 0xf830L);
            var comment = "stage=" + label(stage) + " outcome=" + (success ? "success" : "failure")
                    + (primary == null ? "" : " type=" + primary.getClass().getName() + " sqlstate=" + sqlState(primary));
            append(source, new JournalProtocol.Event(new JournalProtocol.Context(source.schema()), id,
                    OffsetDateTime.now(ZoneOffset.UTC), event, success ? 3 : 1,
                    null, null, "", "", null, "", null, comment, null, null,
                    label(application), null, label(operation)));
        } catch (SQLException | IOException | RuntimeException | Error error) { failed("append-outcome", error, primary); }
    }

    private synchronized void append(FileJournal.Source source, JournalProtocol.Event event) throws SQLException, IOException {
        requireAvailable();
        requireWriter(source).append(event);
    }

    private FileJournal requireWriter(FileJournal.Source source) throws SQLException {
        var writer = writers.get(source);
        if (writer == null) throw new SQLException("Journal source was not prepared");
        return writer;
    }

    private void requireAvailable() throws SQLException {
        if (closed) throw new SQLException("Event journal is closed");
        if (failure != null) throw new SQLException("Event journal is unavailable", failure);
    }

    private synchronized void failed(String stage, Throwable error, Throwable primary) {
        // This state also covers codec/getWarnings/clear failures before FileJournal ever sees an event.
        if (failure == null) failure = new SQLException("Journal failure stage=" + label(stage)
                + " type=" + error.getClass().getName() + " sqlstate=" + sqlState(error));
        if (primary != null && primary != error) primary.addSuppressed(error);
        diagnostic(stage, error);
    }

    private void diagnostic(String stage, Throwable error) {
        // Never pass Throwable/message, SQL, request data, credentials or cookie values to the logger.
        System.getLogger(getClass().getName()).log(System.Logger.Level.ERROR,
                "Event journal stage={0} type={1} sqlstate={2}", label(stage), error.getClass().getName(), sqlState(error));
    }

    private String label(String value) {
        return value != null && value.matches("[A-Za-z_][A-Za-z0-9_.-]{0,63}") ? value : "unknown";
    }

    private String sqlState(Throwable error) {
        var value = error instanceof SQLException sql ? sql.getSQLState() : null;
        return value != null && value.matches("[A-Z0-9]{5}") ? value : "none";
    }

    @Override
    @PreDestroy
    public synchronized void close() throws SQLException {
        if (!closed) {
            closed = true;
            for (var writer : writers.values()) {
                try { writer.close(); }
                catch (IOException | RuntimeException | Error error) { failed("close", error, null); }
            }
        }
        if (failure != null) throw new SQLException("Event journal close incomplete", failure);
    }
}
