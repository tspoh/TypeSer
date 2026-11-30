package p.root;

import lombok.SneakyThrows;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.sql.CallableStatement;
import java.sql.Types;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
@Slf4j
public class CServicePgAuth {
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;
    private final EventJournal journal;

    public CServicePgAuth(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper, EventJournal journal) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
        this.journal = java.util.Objects.requireNonNull(journal);
    }

    @SneakyThrows
    public Map call(PgRequest input, EntityRootEntryPoint targetEntryPoint) {
        var schema = targetEntryPoint.getSchema();
        if (schema == null) {
            log.warn("no schema defined for site {}", targetEntryPoint.getSiteId());
            return Map.of("ok", 0, "er", "no schema defined for site " + targetEntryPoint.getSiteId());
        }
        if (!(input.data() instanceof Map<?, ?> source)) {
            throw new IllegalArgumentException("Auth request data must be an object");
        }
        var data = new LinkedHashMap<String, Object>();
        for (var row : source.entrySet()) data.put(String.valueOf(row.getKey()), row.getValue());
        data.put("entry_point_id", targetEntryPoint.getId());
        data.put("request_mode", targetEntryPoint.getRequestMode().toString());
        data.put("site_id", targetEntryPoint.getSiteId());
        String inputJson = objectMapper.writeValueAsString(data);
        String responseJson = jdbcTemplate.execute((ConnectionCallback<String>) connection -> {
            if (!connection.getAutoCommit()) {
                throw new IllegalStateException("a_call_auth requires a top-level JDBC call with autoCommit=true");
            }
            schema.select(connection);
            var journalSource = journal.prepare(connection, schema.getId());
            try (CallableStatement statement = connection.prepareCall(
                    "CALL a_call_auth(?, ?, ?, ?)")) {
                Throwable journalPrimary = null;
                try {
                    statement.setByte(1, targetEntryPoint.getSiteId());
                    statement.setString(2, input.proc());
                    statement.setString(3, inputJson);
                    statement.registerOutParameter(4, Types.OTHER);
                    statement.execute();
                    Object out = statement.getObject(4);
                    return out == null ? null : out.toString();
                } catch (java.sql.SQLException | RuntimeException | Error error) {
                    journalPrimary = error;
                    throw error;
                } finally {
                    journal.drain(journalSource, statement, journalPrimary);
                }
            } catch (java.sql.SQLException | RuntimeException | Error primary) {
                journal.callFailed(journalSource, "auth", input.proc(), "auth", primary);
                throw primary;
            }
        });
        return responseJson != null
                ? PgResponse.read(objectMapper, responseJson)
                : Map.of("ok", 0, "er", "Error while auth DB call");
    }
}
