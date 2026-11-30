package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.util.PSQLWarning;
import org.postgresql.util.ServerErrorMessage;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.SQLWarning;
import java.time.OffsetDateTime;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

class JournalProtocolTests {
    private final JournalProtocol protocol = new JournalProtocol();
    private final JournalProtocol.Context context = new JournalProtocol.Context("fixture");

    @Test void ownNoticeReadsOnlyPrimaryMessageAndKeepsEventData() throws Exception {
        var event = event("Строка\nnext");
        var notice = warning("NOTICE", "T2L01", protocol.encode(event), "not JSON; must not be parsed");
        assertThat(protocol.decode(notice, context)).contains(event);
        assertThat(protocol.parse(protocol.encode(event), context)).isEqualTo(event);
        assertThat(event.comment()).isEqualTo("Строка\nnext");
        assertThat(event.dataPresentationBefore()).isNull();
    }

    @Test void ordinaryWarningsAreForeignEvenWhenTheirTextLooksLikeAnEvent() throws Exception {
        var json = protocol.encode(event(""));
        assertThat(protocol.decode(new SQLWarning(json, "T2L01"), context)).isEmpty();
        assertThat(protocol.decode(warning("NOTICE", "00000", json, ""), context)).isEmpty();
        assertThat(protocol.decode(warning("NOTICE", "00000", "ordinary", json), context)).isEmpty();
    }

    @ParameterizedTest @ValueSource(strings = {"NOTICE", "ЗАМЕЧАНИЕ", "HINWEIS", ""})
    void recognitionDoesNotDependOnLocalizedSeverity(String severity) throws Exception {
        var event = event("");
        assertThat(protocol.decode(warning(severity, "T2L01", protocol.encode(event), ""), context)).contains(event);
    }

    @Test void oneFlatEventHasNoTransactionFinalizationFields() throws Exception {
        var event = event("");
        assertThat(protocol.parse(protocol.encode(event), context)).isEqualTo(event);
        assertThat(protocol.encode(event)).doesNotContain("kind", "transaction_mode", "transaction_id",
                "transaction_status", "succeeded", "candidate", "outcome", "lease_id", "call_id");
    }

    @Test void objectUserAndRequestReferencesAreDataWithoutReinterpretation() throws Exception {
        var object = new UUID(0, 0);
        var user = UUID.randomUUID(); var request = UUID.randomUUID(); var session = UUID.randomUUID(); var site = UUID.randomUUID();
        var event = new JournalProtocol.Event(context, UUID.randomUUID(), OffsetDateTime.parse("2026-11-03T12:00:00-05:00"),
                "fixture.registration", 2, user, user, "real", "current", object, "after", "", "comment",
                request, session, "dev", site, "write");
        assertThat(protocol.parse(protocol.encode(event), context)).isEqualTo(event);
        assertThat(protocol.parse(protocol.encode(event), context).objectRef()).isEqualTo(object);
        assertThat(protocol.parse(protocol.encode(event), context).dataPresentationBefore()).isEmpty();
    }

    @Test void javaCallErrorUsesTheSameEventWithoutAnotherPgCall() throws Exception {
        var error = new JournalProtocol.Event(context, UUID.randomUUID(), OffsetDateTime.parse("2026-11-03T12:00:00Z"),
                "_$PerformError$_", 4, null, null, "", "", null, "", null, "PG call failed",
                null, null, "dev", null, "entrypoint");
        assertThat(protocol.parse(protocol.encode(error), context)).isEqualTo(error);
        assertThat(protocol.encode(error)).doesNotContain("sql_parameters", "request_body", "transaction_status");
    }

    @ParameterizedTest @ValueSource(strings = {"wrong_schema", "old_call_id", "nil_event", "uppercase_uuid",
            "wrong_version", "wrong_protocol", "fraction", "overflow", "blank_event", "missing_nullable",
            "coerced_number", "coerced_boolean", "extra", "missing", "bad_timestamp", "object_type", "before_type",
            "old_candidate", "old_outcome", "null_root"})
    void rejectsMalformedRecognizedEventsWithoutCoercion(String defect) throws Exception {
        var mapper = new ObjectMapper();
        var node = (ObjectNode) mapper.readTree(protocol.encode(event("")));
        switch (defect) {
            case "wrong_schema" -> node.put("schema", "foreign");
            case "old_call_id" -> node.put("call_id", UUID.randomUUID().toString());
            case "nil_event" -> node.put("event_id", new UUID(0, 0).toString());
            case "uppercase_uuid" -> node.put("event_id", UUID.fromString("abcd1234-1234-4234-8234-abcd12345678").toString().toUpperCase());
            case "wrong_version" -> node.put("version", 2);
            case "wrong_protocol" -> node.put("protocol", "foreign");
            case "fraction" -> node.put("level", 1.0);
            case "overflow" -> node.put("level", 4_294_967_299L);
            case "blank_event" -> node.put("event", " \t");
            case "missing_nullable" -> node.remove("session_id");
            case "coerced_number" -> node.put("level", "3");
            case "coerced_boolean" -> node.put("level", true);
            case "extra" -> node.put("transaction_status", 2);
            case "missing" -> node.remove("event");
            case "bad_timestamp" -> node.put("occurred_at", "2026-11-03");
            case "object_type" -> node.put("object_ref", 1);
            case "before_type" -> node.put("data_presentation_before", false);
            case "old_candidate" -> { node.put("kind", "finish_candidate"); node.put("succeeded", true); }
            case "old_outcome" -> node.put("evidence", "old outcome");
            case "null_root" -> { assertThatThrownBy(() -> protocol.parse("null", context)).isInstanceOf(IOException.class); return; }
            default -> throw new AssertionError();
        }
        assertThatThrownBy(() -> protocol.decode(warning("NOTICE", "T2L01", mapper.writeValueAsString(node), ""), context))
                .isInstanceOf(IOException.class).hasMessage("Invalid journal event or trusted context").hasNoCause();
    }

    @Test void duplicateKeysTrailingJsonAndMissingMessageAreNotAccepted() throws Exception {
        var json = protocol.encode(event(""));
        assertThatThrownBy(() -> protocol.parse(json.substring(0, json.length() - 1) + ",\"level\":3}", context))
                .isInstanceOf(IOException.class);
        assertThatThrownBy(() -> protocol.parse(json + " {}", context)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> protocol.parse(null, context)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> protocol.parse("{\"private\":\"sensitive fixture text\"", context))
                .hasMessageNotContaining("sensitive").hasNoCause();
    }

    @Test void utf8BoundAppliesToReadAndDirectEventEncodingIncludingMetadata() throws Exception {
        assertThatThrownBy(() -> protocol.parse("я".repeat(8_388_609), context)).isInstanceOf(IOException.class);
        int room = 16_777_216 - protocol.encode(event("")).getBytes(StandardCharsets.UTF_8).length;
        var maximum = event("x".repeat(room));
        String json = protocol.encode(maximum);
        assertThat(json.getBytes(StandardCharsets.UTF_8)).hasSize(16_777_216);
        assertThat(protocol.parse(json, context)).isEqualTo(maximum);
        assertThatThrownBy(() -> protocol.encode(event("x".repeat(room + 1)))).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> protocol.parse(json + " ", context)).isInstanceOf(IOException.class);
    }

    @Test void unicodeEscapesRoundTripWithoutNormalizingOrChangingText() throws Exception {
        var event = event("я 🌍 \"quoted\" \\ slash \u0001\nnext");
        assertThat(protocol.parse(protocol.encode(event), context)).isEqualTo(event);
        var json = protocol.encode(event(""));
        assertThatThrownBy(() -> protocol.parse(json.replace("value", "\\ud800"), context)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> protocol.parse(json.replace("value", "\\u0000"), context)).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> event("\ud800")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> event("\u0000")).isInstanceOf(IllegalArgumentException.class);
    }

    private JournalProtocol.Event event(String comment) {
        return new JournalProtocol.Event(context, UUID.fromString("abcd1234-1234-4234-8234-abcd12345678"),
                OffsetDateTime.parse("2026-11-03T12:00:00-05:00"), "_$Data$_.Update", 3,
                null, null, "", "", null, "value", null, comment, null, null, "dev", null, "save_obj");
    }

    private PSQLWarning warning(String severity, String state, String primary, String detail) {
        return new PSQLWarning(new ServerErrorMessage("S" + severity + '\0' + "VNOTICE" + '\0' + "C" + state + '\0'
                + "M" + primary + '\0' + "D" + detail + '\0' + '\0'));
    }
}
