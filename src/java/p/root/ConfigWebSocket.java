package p.root;

import java.util.Objects;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.ServletWebSocketHandlerRegistry;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration(proxyBeanMethods = false)
@EnableWebSocket
public class ConfigWebSocket implements WebSocketConfigurer {
    private final RuntimeWebSocket handler;
    private final Environment environment;

    public ConfigWebSocket(RuntimeWebSocket handler, Environment environment) {
        this.handler = handler;
        this.environment = environment;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        // The exact upgrade route precedes the generic /api/runtime/{procedure} HTTP adapter.
        ((ServletWebSocketHandlerRegistry) registry).setOrder(-1);
        // The TLS proxy forwards HTTP to Java. Spring needs the external HTTPS origins here;
        // the request filter independently checks the exact origin of the routed entry point.
        var apps = ApplicationRegistry.load(environment);
        var selected = apps.select(environment);
        var origins = apps.applications().values().stream()
                .filter(app -> "www".equals(app.requestMode()) || "corp".equals(app.requestMode()) || "dev".equals(app.requestMode()))
                .map(app -> app.targets().get(selected.environment())).filter(Objects::nonNull)
                .filter(target -> target.profiles().contains(selected.profile()))
                .map(ApplicationRegistry.Target::origin).filter(Objects::nonNull)
                .map(HttpOrigin::normalize).distinct().toArray(String[]::new);
        registry.addHandler(handler, "/api/runtime/web_socket").addInterceptors(handler).setAllowedOrigins(origins);
    }
}
