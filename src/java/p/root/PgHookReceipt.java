package p.root;

import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;
import java.sql.Types;
import java.util.Map;
import java.util.UUID;

/** A claim capability records transport evidence; it never authorizes application dispatch. */
final class PgHookReceipt {
    private PgHookReceipt() {}

    static UUID claimToken(Map<String, Object> output) {
        if (!PgResponse.successful(output) || !Boolean.TRUE.equals(output.get("claimed"))) return null;
        if (!(output.get("receipt_token") instanceof String token)
                || !token.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
                || token.equals("00000000-0000-0000-0000-000000000000")) {
            throw new IllegalArgumentException("Claim omitted its receipt capability");
        }
        return UUID.fromString(token);
    }

    static boolean record(JdbcTemplate jdbc, ObjectMapper mapper, EntitySchema schema,
                       PgHookProtocol.HttpHook hook, UUID token, PgHookProtocol.HttpResult result) {
        if (token == null) throw new IllegalStateException("An admitted claim is required to record a receipt");
        Boolean firstReceipt = jdbc.execute((ConnectionCallback<Boolean>) connection -> {
            if (!connection.getAutoCommit()) throw new IllegalStateException("Receipt requires a committed phase");
            ConfigurationVersion.selectAndLock(connection, schema);
            try (var statement = connection.prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)")) {
                statement.setObject(1, hook.hookId()); statement.setObject(2, token);
                statement.setString(3, mapper.writeValueAsString(result));
                statement.registerOutParameter(4, Types.OTHER); statement.execute();
                var output = PgResponse.read(mapper, statement.getObject(4).toString());
                if (!PgResponse.successful(output)) throw new IllegalStateException("Transport receipt was not recorded");
                if (!(output.get("first_receipt") instanceof Boolean recordedFirst)) {
                    throw new IllegalStateException("Transport receipt omitted its strict first_receipt boolean");
                }
                return recordedFirst;
            } finally { ConfigurationVersion.unlock(connection, schema.getId()); }
        });
        if (firstReceipt == null) throw new IllegalStateException("Receipt callback omitted its result");
        return firstReceipt;
    }

    static final class UncertainContinuation extends RuntimeException {
        UncertainContinuation(Throwable cause) {
            super("The operation outcome could not be confirmed. Changes may have been saved. Automatic retry is disabled.", cause);
        }
    }
}
