package p.root;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.core.StreamReadFeature;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Infrastructure wire protocol. An opaque HTTP body is never an executable application map. */
public final class PgHookProtocol {
    private PgHookProtocol() {}
    public sealed interface Phase permits Terminal, HttpHook {}
    public record Terminal(Map<String, Object> value) implements Phase {}
    public enum Method { GET, POST, PUT, PATCH, DELETE, HEAD }
    public enum Encoding { UTF8, BASE64 }
    public enum Outcome { RESPONSE, NOT_SENT, UNKNOWN }
    public record Header(String name, String value) {}
    public record Body(Encoding encoding, String value) {}
    public record SecretBinding(String alias, String name, String prefix) {}
    public record HttpRequest(Method method, URI url, List<Header> headers, Body body,
                              List<SecretBinding> secretBindings, int timeoutMs, int maxResponseBytes) {}
    public record HttpHook(UUID hookId, UUID operationId, HttpRequest payload) implements Phase {}
    public record HttpResult(String outcome, Integer status, List<Header> headers, String body_base64,
                             long elapsed_ms) {
        public static HttpResult failed(Outcome outcome, long elapsed) {
            return new HttpResult(outcome.name().toLowerCase(java.util.Locale.ROOT), null, List.of(), "", elapsed);
        }
    }

    public static Phase decode(ObjectMapper mapper, String json) {
        JsonNode root = mapper.reader().with(StreamReadFeature.STRICT_DUPLICATE_DETECTION).readTree(json);
        if (!root.isObject()) throw new IllegalArgumentException("PG response must be an object");
        if (!root.has("$pg_hook")) return new Terminal(mapper.readerFor(Map.class)
                .with(tools.jackson.databind.DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readValue(json));
        exact(root, "$pg_hook");
        JsonNode hook = root.get("$pg_hook");
        exact(hook, "version", "kind", "hook_name", "hook_id", "operation_id", "payload");
        if (integer(hook, "version", 1, 1) != 1 || !text(hook, "kind").equals("hook")
                || !text(hook, "hook_name").equals("http_request")) throw new IllegalArgumentException("Unknown PG hook protocol");
        UUID id = uuid(hook, "hook_id"), operation = uuid(hook, "operation_id");
        JsonNode payload = hook.get("payload");
        exact(payload, "method", "url", "headers", "body", "secret_bindings", "timeout_ms", "max_response_bytes");
        Method method = Method.valueOf(text(payload, "method"));
        URI url = URI.create(text(payload, "url"));
        if (!url.isAbsolute() || url.getHost() == null || url.getUserInfo() != null || url.getFragment() != null)
            throw new IllegalArgumentException("Invalid hook URL");
        var headers = new ArrayList<Header>();
        for (JsonNode header : array(payload, "headers", 32)) {
            exact(header, "name", "value");
            String name = text(header, "name"), value = text(header, "value");
            if (!name.matches("[A-Za-z0-9-]{1,64}") || value.length() > 4096 || value.contains("\r") || value.contains("\n"))
                throw new IllegalArgumentException("Invalid hook header");
            headers.add(new Header(name, value));
        }
        JsonNode body = payload.get("body");
        exact(body, "encoding", "value");
        Encoding encoding = switch (text(body, "encoding")) {
            case "utf8" -> Encoding.UTF8;
            case "base64" -> Encoding.BASE64;
            default -> throw new IllegalArgumentException("Unknown HTTP body encoding");
        };
        String value = text(body, "value");
        if (value.length() > 65536) throw new IllegalArgumentException("Hook body exceeds its bound");
        var secrets = new ArrayList<SecretBinding>();
        for (JsonNode binding : array(payload, "secret_bindings", 4)) {
            exact(binding, "alias", "target", "name", "prefix");
            String alias = text(binding, "alias"), name = text(binding, "name"), prefix = text(binding, "prefix");
            if (!text(binding, "target").equals("header") || !alias.matches("[a-z][a-z0-9_]{0,63}")
                    || !name.matches("[A-Za-z0-9-]{1,64}") || prefix.length() > 64 || prefix.contains("\r") || prefix.contains("\n"))
                throw new IllegalArgumentException("Invalid hook secret binding");
            secrets.add(new SecretBinding(alias, name, prefix));
        }
        return new HttpHook(id, operation, new HttpRequest(method, url, List.copyOf(headers), new Body(encoding, value),
                List.copyOf(secrets), integer(payload, "timeout_ms", 1, 30000), integer(payload, "max_response_bytes", 1, 65536)));
    }

    private static void exact(JsonNode node, String... fields) {
        if (node == null || !node.isObject() || node.size() != fields.length
                || !Set.of(fields).equals(node.propertyNames())) throw new IllegalArgumentException("Missing or unknown hook fields");
    }
    private static String text(JsonNode node, String key) {
        JsonNode value = node.get(key);
        if (value == null || !value.isString()) throw new IllegalArgumentException("Hook field must be a string: " + key);
        return value.stringValue();
    }
    private static int integer(JsonNode node, String key, int min, int max) {
        JsonNode value = node.get(key);
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()
                || value.intValue() < min || value.intValue() > max) throw new IllegalArgumentException("Invalid hook integer: " + key);
        return value.intValue();
    }
    private static UUID uuid(JsonNode node, String key) {
        String value = text(node, key);
        if (!value.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))
            throw new IllegalArgumentException("Invalid hook UUID");
        UUID id = UUID.fromString(value);
        if (id.equals(new UUID(0, 0))) throw new IllegalArgumentException("Empty hook UUID");
        return id;
    }
    private static JsonNode array(JsonNode node, String key, int max) {
        JsonNode value = node.get(key);
        if (value == null || !value.isArray() || value.size() > max) throw new IllegalArgumentException("Invalid hook collection: " + key);
        return value;
    }
}
