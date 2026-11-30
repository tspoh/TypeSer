package p.root;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;

import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** Raw HTTP delivery to a predefined, site-admitted configuration CustomTrigger. */
@RestController
public final class ControllerSiteApi {
    private final CServicePgSiteApi runtime;
    private final ObjectMapper mapper;

    public ControllerSiteApi(CServicePgSiteApi runtime, ObjectMapper mapper) {
        this.runtime = runtime;
        this.mapper = mapper;
    }

    @RequestMapping({"/api/oauth/{operation}", "/.well-known/{*resource}"})
    ResponseEntity<String> exchange(@RequestAttribute EntityRootEntryPoint entryPoint, HttpServletRequest request) throws Exception {
        // Discovery and authorization paths are resolved by the configuration's PG route policy.
        return exchange(entryPoint, request, "");
    }

    @RequestMapping("/api/runtime-mcp/{procedure}")
    ResponseEntity<String> configurationRequest(@RequestAttribute EntityRootEntryPoint entryPoint,
            @PathVariable String procedure,
            HttpServletRequest request) throws Exception {
        return exchange(entryPoint, request, procedure);
    }

    ResponseEntity<String> exchange(EntityRootEntryPoint entryPoint, HttpServletRequest request, String procedure) throws Exception {
        if (!runtime.accepts(entryPoint)) return ResponseEntity.notFound().build();
        var bytes = request.getInputStream().readNBytes(32769);
        if (bytes.length > 32768) return ResponseEntity.status(413).build();
        final String body;
        try {
            body = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
        } catch (java.nio.charset.CharacterCodingException error) { return ResponseEntity.badRequest().build(); }
        var headers = new LinkedHashMap<String, String>();
        for (var name : Collections.list(request.getHeaderNames())) {
            // Browser cookies and trusted ingress credentials never enter application HTTP state.
            if (name.equalsIgnoreCase("cookie") || name.equalsIgnoreCase("x-secret")
                    || name.equalsIgnoreCase("x-r1-origin") || name.equalsIgnoreCase("proxy-authorization")) continue;
            var values = Collections.list(request.getHeaders(name));
            if (values.size() != 1 || headers.size() >= 64) return ResponseEntity.badRequest().build();
            headers.put(name.toLowerCase(java.util.Locale.ROOT), values.getFirst());
        }
        var encodedHeaders = mapper.writeValueAsString(headers);
        if (encodedHeaders.getBytes(StandardCharsets.UTF_8).length > 16384) return ResponseEntity.status(431).build();
        var input = new LinkedHashMap<String, Object>();
        input.put("method", request.getMethod()); input.put("path", request.getRequestURI());
        input.put("query", request.getQueryString() == null ? "" : request.getQueryString());
        input.put("origin", EntryPointRouting.requestOrigin(entryPoint, request));
        input.put("headers", encodedHeaders); input.put("body", body);
        final Map<String, Object> output;
        try {
            output = runtime.exchange(entryPoint, procedure, input);
        } catch (PgHookReceipt.UncertainContinuation error) {
            return ResponseEntity.status(409).header("Cache-Control", "no-store")
                    .header("Content-Type", "application/json")
                    .body(mapper.writeValueAsString(Map.of("code", "hook_uncertain", "er", error.getMessage())));
        }
        var status = output.get("status");
        if (!(status instanceof Number code) || code.doubleValue() != code.intValue() || code.intValue() < 100 || code.intValue() > 599
                || !(output.get("headers") instanceof Map<?, ?> responseHeaders)
                || !(output.get("body") instanceof String responseBody) || responseBody.getBytes(StandardCharsets.UTF_8).length > 65536
                || responseHeaders.size() > 64)
            throw new IllegalStateException("Invalid configuration HTTP response");
        var response = ResponseEntity.status(code.intValue());
        for (var header : responseHeaders.entrySet()) {
            if (!(header.getKey() instanceof String name) || !name.matches("[!#$%&'*+.^_`|~0-9A-Za-z-]+")
                    || !(header.getValue() instanceof String value) || value.length() > 4096 || value.contains("\r") || value.contains("\n")
                    || name.equalsIgnoreCase("content-length") || name.equalsIgnoreCase("transfer-encoding")
                    || name.equalsIgnoreCase("connection") || name.equalsIgnoreCase("set-cookie"))
                throw new IllegalStateException("Invalid configuration HTTP response header");
            response.header(name, value);
        }
        if (output.containsKey("cookies")) {
            if (!(request.getAttribute("isServerSecure") instanceof Boolean secure))
                throw new IllegalStateException("Trusted cookie transport security is required");
            for (var cookie : HttpCookieCommands.render(output.get("cookies"),entryPoint,secure)) response.header("Set-Cookie",cookie);
        }
        return response.body(responseBody);
    }
}
