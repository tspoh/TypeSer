package p.root;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.StreamReadConstraints;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.postgresql.util.PSQLWarning;

import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.sql.SQLWarning;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/** Unwired codec for ordinary registration events, including Java call-error events. */
public final class JournalProtocol {
    private final ObjectMapper mapper = new ObjectMapper(JsonFactory.builder()
            .streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(4)
                    .maxStringLength(16_777_216).maxNumberLength(30).build()).build())
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    public record Context(String schema) {
        public Context { requireSchema(schema); }
    }

    /** Callers supply event data, not credentials, SQL parameters or a raw request body. */
    public record Event(Context context, UUID eventId, OffsetDateTime occurredAt, String event, int level,
                        UUID realUserRef, UUID currentUserRef, String realUserPresentation,
                        String currentUserPresentation, UUID objectRef, String dataPresentation,
                        String dataPresentationBefore, String comment, UUID requestId, UUID sessionId,
                        String application, UUID site, String operation) {
        public Event {
            Objects.requireNonNull(context); requireId(eventId); Objects.requireNonNull(occurredAt);
            requireText(event, false);
            if (event.isBlank() || level < 1 || level > 4) throw new IllegalArgumentException("Invalid journal event");
            requireText(realUserPresentation, false); requireText(currentUserPresentation, false);
            requireText(dataPresentation, false); requireText(dataPresentationBefore, true);
            requireText(comment, false); requireText(application, false); requireText(operation, false);
        }
    }

    public Optional<Event> decode(SQLWarning warning, Context expected) throws IOException {
        Objects.requireNonNull(expected);
        if (!(warning instanceof PSQLWarning pg)) return Optional.empty();
        var server = pg.getServerErrorMessage();
        if (!"T2L01".equals(server.getSQLState())) return Optional.empty();
        // The producer uses NOTICE. Localized severity is not a recognition marker.
        return Optional.of(parse(server.getMessage(), expected));
    }

    public Event parse(String primaryMessage, Context expected) throws IOException {
        Objects.requireNonNull(expected);
        if (primaryMessage == null || primaryMessage.length() > 16_777_216
                || primaryMessage.getBytes(StandardCharsets.UTF_8).length > 16_777_216)
            throw new IOException("Journal event exceeds its bound or is missing");
        try {
            var node = mapper.readTree(primaryMessage);
            keys(node, Set.of("protocol", "version", "schema", "event_id", "occurred_at", "event", "level",
                    "real_user_ref", "current_user_ref", "real_user_presentation", "current_user_presentation",
                    "object_ref", "data_presentation", "data_presentation_before", "comment", "request_id", "session_id",
                    "application", "site", "operation"));
            if (!"typeser.event-log".equals(text(node, "protocol", false)) || integer(node, "version") != 1)
                throw new IllegalArgumentException();
            var context = new Context(text(node, "schema", false));
            if (!expected.equals(context)) throw new IllegalArgumentException();
            return new Event(context, uuid(node, "event_id", false), OffsetDateTime.parse(text(node, "occurred_at", false)),
                    text(node, "event", false), integer(node, "level"), uuid(node, "real_user_ref", true),
                    uuid(node, "current_user_ref", true), text(node, "real_user_presentation", false),
                    text(node, "current_user_presentation", false), uuid(node, "object_ref", true),
                    text(node, "data_presentation", false), text(node, "data_presentation_before", true),
                    text(node, "comment", false), uuid(node, "request_id", true), uuid(node, "session_id", true),
                    text(node, "application", false), uuid(node, "site", true), text(node, "operation", false));
        } catch (IOException | RuntimeException invalid) {
            // Parser diagnostics can contain event data; expose neither input nor parser cause.
            throw new IOException("Invalid journal event or trusted context");
        }
    }

    public String encode(Event event) throws IOException {
        Objects.requireNonNull(event);
        var value = new LinkedHashMap<String, Object>();
        value.put("protocol", "typeser.event-log"); value.put("version", 1);
        value.put("schema", event.context().schema());
        value.put("event_id", event.eventId().toString()); value.put("occurred_at", event.occurredAt().toString());
        value.put("event", event.event()); value.put("level", event.level());
        value.put("real_user_ref", event.realUserRef()); value.put("current_user_ref", event.currentUserRef());
        value.put("real_user_presentation", event.realUserPresentation()); value.put("current_user_presentation", event.currentUserPresentation());
        value.put("object_ref", event.objectRef()); value.put("data_presentation", event.dataPresentation());
        value.put("data_presentation_before", event.dataPresentationBefore()); value.put("comment", event.comment());
        value.put("request_id", event.requestId()); value.put("session_id", event.sessionId());
        value.put("application", event.application()); value.put("site", event.site()); value.put("operation", event.operation());
        var json = mapper.writeValueAsString(value);
        if (json.getBytes(StandardCharsets.UTF_8).length > 16_777_216) throw new IOException("Journal event exceeds its bound");
        return json;
    }

    static void requireSchema(String value) {
        if (value == null || !value.matches("[a-z][a-z0-9_]{0,62}") || value.equals("app")
                || value.equals("information_schema") || value.startsWith("pg_"))
            throw new IllegalArgumentException("Invalid journal schema");
    }

    static void requireId(UUID value) {
        if (value == null || value.equals(new UUID(0, 0))) throw new IllegalArgumentException("Journal identity is required");
    }

    static void unsigned(String value, int bits) {
        if (value == null || !value.matches("0|[1-9][0-9]{0,19}") || new BigInteger(value).bitLength() > bits)
            throw new IllegalArgumentException("Invalid journal unsigned identity");
    }

    static void keys(JsonNode node, Set<String> expected) {
        if (node == null || !node.isObject() || node.size() != expected.size()) throw new IllegalArgumentException();
        node.fieldNames().forEachRemaining(name -> { if (!expected.contains(name)) throw new IllegalArgumentException(); });
    }

    static String text(JsonNode node, String key, boolean nullable) {
        var field = node.get(key);
        if (nullable && field != null && field.isNull()) return null;
        if (field == null || !field.isTextual()) throw new IllegalArgumentException();
        return requireText(field.textValue(), false);
    }

    static String requireText(String value, boolean nullable) {
        if (value == null) {
            if (nullable) return null;
            throw new IllegalArgumentException("Journal text is required");
        }
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == 0 || Character.isLowSurrogate(c)) throw new IllegalArgumentException("Invalid journal Unicode text");
            if (Character.isHighSurrogate(c) && (++i >= value.length() || !Character.isLowSurrogate(value.charAt(i))))
                throw new IllegalArgumentException("Invalid journal Unicode text");
        }
        return value;
    }

    static UUID uuid(JsonNode node, String key, boolean nullable) {
        var value = text(node, key, nullable);
        if (value == null) return null;
        var parsed = UUID.fromString(value);
        if (!parsed.toString().equals(value)) throw new IllegalArgumentException();
        return parsed;
    }

    static int integer(JsonNode node, String key) {
        var value = node.get(key);
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()) throw new IllegalArgumentException();
        return value.intValue();
    }
}
