package p.root;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseCookie;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Checked, fixed-purpose PG cookie commands; arbitrary Set-Cookie headers remain forbidden. */
public final class HttpCookieCommands {
    private HttpCookieCommands() {}

    private static String intentName(UUID binding, boolean secure) {
        return (secure ? "__Host-R1_AUTH_" : "R1_AUTH_") + binding.toString().replace("-", "");
    }

    public static String intentHash(HttpServletRequest request, String binding, boolean secure) {
        if (binding == null || binding.isEmpty()) return "";
        final UUID id;
        try { id = UUID.fromString(binding); }
        catch (IllegalArgumentException error) { throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid auth request binding"); }
        if (!id.toString().equals(binding)) throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid auth request binding");
        String value = null;
        if (request.getCookies() != null) for (var cookie : request.getCookies()) {
            if (!cookie.getName().equals(intentName(id, secure))) continue;
            if (value != null || !cookie.getValue().matches("[0-9a-f]{64}"))
                throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid auth intent cookie");
            value = cookie.getValue();
        }
        if (value == null) return "";
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }

    public static List<String> render(Object commands, EntityRootEntryPoint entry, boolean secure) {
        if (!(commands instanceof List<?> list) || list.size() > 8) throw new IllegalStateException("Invalid typed cookie commands");
        var result = new ArrayList<String>();
        var names = new java.util.HashSet<String>();
        for (var command : list) {
            if (!(command instanceof Map<?, ?> fields) || !fields.keySet().equals(Set.of("purpose","action","binding","value","max_age"))
                    || !"auth_intent".equals(fields.get("purpose")) || entry.getRequestMode() != Enums.RequestMode.auth
                    || !(fields.get("binding") instanceof String binding) || !(fields.get("value") instanceof String value)
                    || !(fields.get("max_age") instanceof Number age) || age.doubleValue() != age.intValue())
                throw new IllegalStateException("Invalid typed cookie command");
            final UUID id;
            try { id = UUID.fromString(binding); }
            catch (IllegalArgumentException error) { throw new IllegalStateException("Invalid cookie binding"); }
            if (!id.toString().equals(binding)) throw new IllegalStateException("Invalid cookie binding");
            var name = intentName(id, secure);
            if (!names.add(name)) throw new IllegalStateException("Duplicate cookie command");
            if ("set".equals(fields.get("action"))) {
                if (!value.matches("[0-9a-f]{64}") || age.intValue() < 1 || age.intValue() > 600)
                    throw new IllegalStateException("Invalid auth cookie value or lifetime");
            } else if (!"clear".equals(fields.get("action")) || !value.isEmpty() || age.intValue() != 0)
                throw new IllegalStateException("Invalid cookie action");
            result.add(ResponseCookie.from(name,value).httpOnly(true).secure(secure).sameSite("Lax")
                    .path("/").maxAge(Duration.ofSeconds(age.intValue())).build().toString());
        }
        return List.copyOf(result);
    }
}
