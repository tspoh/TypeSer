package p.root;

import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.sql.Types;
import java.util.Map;

/** Generic HTTP/CustomTrigger phases; identity and protocol semantics belong to PG. */
@Service
public final class CServicePgSiteApi {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final PgHookRunner hooks;
    private final EventJournal journal;

    public CServicePgSiteApi(JdbcTemplate jdbc, ObjectMapper mapper, PgHookRunner hooks, EventJournal journal) {
        this.jdbc = jdbc; this.mapper = mapper; this.hooks = hooks;
        this.journal = java.util.Objects.requireNonNull(journal);
    }

    public boolean accepts(EntityRootEntryPoint entry) {
        return entry != null && entry.getSchema() != null && Boolean.FALSE.equals(entry.getDeleted())
                && entry.getSiteId() != null && entry.getSiteId() >= 1 && entry.getSiteId() <= 7
                && (entry.getRequestMode() == Enums.RequestMode.www || entry.getRequestMode() == Enums.RequestMode.corp
                    || entry.getRequestMode() == Enums.RequestMode.dev || entry.getRequestMode() == Enums.RequestMode.auth);
    }

    public Map<String, Object> exchange(EntityRootEntryPoint entry, String trigger, Map<String, Object> request) {
        if (!accepts(entry)) throw new IllegalArgumentException("Site API entry point is unavailable");
        var encoded = mapper.writeValueAsString(request);
        return hooks.run(phase(entry, trigger, encoded, null, null, false),
                new PgHookRunner.Authority(entry.getSchema().getId(), entry.getId(), entry.getSiteId(), entry.getRequestMode().toString()),
                new PgHookRunner.Continuation() {
                    private java.util.UUID receiptToken;
                    public PgHookProtocol.Terminal claim(PgHookProtocol.HttpHook hook) {
                        var result = phase(entry, trigger, encoded, hook, null, true);
                        if (!(result instanceof PgHookProtocol.Terminal terminal)) throw new IllegalStateException("Claim cannot yield");
                        receiptToken = PgHookReceipt.claimToken(terminal.value());
                        return terminal;
                    }
                    public PgHookProtocol.Phase complete(PgHookProtocol.HttpHook hook, PgHookProtocol.HttpResult result) {
                        try {
                            if (!PgHookReceipt.record(jdbc, mapper, entry.getSchema(), hook, receiptToken, result)) {
                                throw new PgHookReceipt.UncertainContinuation(null);
                            }
                            return phase(entry, trigger, encoded, hook, result, false);
                        } catch (PgHookReceipt.UncertainContinuation error) {
                            throw error;
                        } catch (Exception error) {
                            throw new PgHookReceipt.UncertainContinuation(error);
                        }
                    }
                });
    }

    private PgHookProtocol.Phase phase(EntityRootEntryPoint entry, String trigger, String request,
                                       PgHookProtocol.HttpHook hook, PgHookProtocol.HttpResult result, boolean claim) {
        return jdbc.execute((ConnectionCallback<PgHookProtocol.Phase>) connection -> {
            if (!connection.getAutoCommit()) throw new IllegalStateException("Site API requires a committed top-level phase");
            var journalSource = journal.prepare(connection, entry.getSchema().getId());
            try {
                boolean present = ConfigurationVersion.selectAndLock(connection, entry.getSchema());
                try {
                    var publication = ConfigurationVersion.readSelected(connection, entry.getId(), false, present);
                    // Bearer API admission requires PG publication independently of the optional UI bundle.
                    if ("0".equals(publication.pgVersion())) return new PgHookProtocol.Terminal(Map.of("status", 503, "headers", Map.of("Cache-Control", "no-store"), "body",
                            "DBA1 must initialize the system with Save to PG before other users can sign in."));
                    try (var statement = connection.prepareCall("CALL a_call_site_api(?::smallint,?, ?, ?::jsonb, ?, ?::jsonb, ?, ?)")) {
                        Throwable journalPrimary = null;
                        try {
                            statement.setByte(1, entry.getSiteId()); statement.setString(2, entry.getRequestMode().toString());
                            statement.setString(3, trigger); statement.setString(4, request);
                            statement.setObject(5, hook == null ? null : hook.hookId());
                            statement.setString(6, result == null ? null : mapper.writeValueAsString(result));
                            statement.setBoolean(7, claim); statement.registerOutParameter(8, Types.OTHER);
                            statement.execute();
                            return PgHookProtocol.decode(mapper, statement.getObject(8).toString());
                        } catch (java.sql.SQLException | RuntimeException | Error error) {
                            journalPrimary = error;
                            throw error;
                        } finally {
                            journal.drain(journalSource, statement, journalPrimary);
                        }
                    }
                } finally { ConfigurationVersion.unlock(connection, entry.getSchema().getId()); }
            } catch (java.sql.SQLException | RuntimeException | Error primary) {
                journal.callFailed(journalSource, entry.getRequestMode().toString(), trigger, "site-api", primary);
                throw primary;
            }
        });
    }
}
