package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.stream.Stream;
import static org.junit.jupiter.api.Assertions.*;

class PgHookProtocolTests {
    static String request() {
        return """
            {"$pg_hook":{"version":1,"kind":"hook","hook_name":"http_request",
            "hook_id":"6c5e8d2a-43bb-4e15-9840-2652e39f771b","operation_id":"2d755dac-5b5f-45e7-8c9b-20acebb8b4df",
            "payload":{"method":"POST","url":"https://api.example.test/action","headers":[{"name":"Content-Type","value":"application/json"}],
            "body":{"encoding":"utf8","value":"{}"},"secret_bindings":[],"timeout_ms":30000,"max_response_bytes":65536}}}
            """;
    }
    @Test void strictRecordAndExplicitAtomicRefusal() {
        var mapper = new ObjectMapper();
        var hook = assertInstanceOf(PgHookProtocol.HttpHook.class, PgHookProtocol.decode(mapper, request()));
        assertEquals(PgHookProtocol.Method.POST, hook.payload().method());
        assertThrows(IllegalStateException.class, () -> PgResponse.read(mapper, request()));
    }
    static Stream<String> malformed() {
        String source = request();
        return Stream.of(source.replace("\"version\":1", "\"version\":2"), source.replace("\"version\":1", "\"version\":\"1\""),
            source.replace("\"version\":1", "\"version\":1.0"), source.replace("\"version\":1", "\"version\":null"),
            source.replace("http_request", "java_class"), source.replace("\"kind\":\"hook\"", "\"kind\":\"final\""),
            source.replace("\"method\":\"POST\"", "\"method\":\"TRACE\""), source.replace("\"timeout_ms\":30000", "\"timeout_ms\":true"),
            source.replace("\"timeout_ms\":30000", "\"timeout_ms\":30001"), source.replace("\"max_response_bytes\":65536", "\"max_response_bytes\":0"),
            source.replace("\"body\":{", "\"body\":{\"extra\":1,"), source.replace("\"headers\":[", "\"headers\":null,\"removed\":["),
            source.replace("6c5e8d2a-43bb-4e15-9840-2652e39f771b", "1-1-1-1-1"),
            source.replace("6c5e8d2a-43bb-4e15-9840-2652e39f771b", "00000000-0000-0000-0000-000000000000"),
            source.replace("\"version\":1", "\"version\":1,\"version\":1"), source.replace("\"version\":1", "\"version\":1,\"extra\":1"),
            source.replace("{\"$pg_hook\":", "{\"ok\":1,\"$pg_hook\":"), source.replace("\"encoding\":\"utf8\"", "\"encoding\":\"gzip\""),
            source.replace("https://api.example.test/action", "/relative"), source.replace("\"secret_bindings\":[]", "\"secret_bindings\":[{\"alias\":\"external_api\",\"target\":\"environment\",\"name\":\"Authorization\",\"prefix\":\"Bearer \"}]"));
    }
    @ParameterizedTest @MethodSource("malformed") void rejectsBeforeExecution(String json) {
        assertThrows(Exception.class, () -> PgHookProtocol.decode(new ObjectMapper(), json));
    }
    @Test void completeTerminalAndNestedLookalikeRemainData() {
        var json = "{\"ok\":1.000000000000000000001,\"data\":{" + request().strip().substring(1, request().strip().length()-1) + "},\"future\":[null,true]}";
        var response = PgResponse.read(new ObjectMapper(), json);
        assertEquals(new BigDecimal("1.000000000000000000001"), response.get("ok"));
        assertFalse(PgResponse.successful(response)); assertTrue(response.containsKey("future"));
    }
}
