package p.root;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import java.util.LinkedHashMap;
import java.util.Map;
import tools.jackson.databind.ObjectMapper;

@ControllerAdvice
public class ConfigurationVersionAdvice implements ResponseBodyAdvice<Object> {
    private final JdbcTemplate jdbcTemplate;
    private final HttpServletRequest request;
    private final ObjectMapper objectMapper;

    public ConfigurationVersionAdvice(JdbcTemplate jdbcTemplate, HttpServletRequest request, ObjectMapper objectMapper) {
        this.jdbcTemplate = jdbcTemplate;
        this.request = request;
        this.objectMapper = objectMapper;
    }

    @Override
    public boolean supports(MethodParameter method, Class<? extends HttpMessageConverter<?>> converter) {
        return method.getContainingClass() != ControllerSiteApi.class;
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter method, MediaType mediaType,
                                  Class<? extends HttpMessageConverter<?>> converter,
                                  ServerHttpRequest input, ServerHttpResponse output) {
        if (!(request.getAttribute("entryPoint") instanceof EntityRootEntryPoint point) || point.getSchema() == null) return body;
        Map<?, ?> version = body instanceof Map<?, ?> values && values.get("configuration_version") instanceof Map<?, ?> value ? value : null;
        if (version == null) {
            version = jdbcTemplate.execute((ConnectionCallback<Map<?, ?>>) connection -> {
                point.getSchema().select(connection);
                return ConfigurationVersion.read(connection, point.getId(), Boolean.TRUE.equals(request.getAttribute("productionRuntime"))).json();
            });
        }
        if (version == null) return body;
        output.getHeaders().set("X-Configuration-Version", objectMapper.writeValueAsString(version));
        if (body instanceof Map<?, ?> values && !values.containsKey("configuration_version")) {
            var result = new LinkedHashMap<Object, Object>(values);
            result.put("configuration_version", version);
            return result;
        }
        return body;
    }
}
