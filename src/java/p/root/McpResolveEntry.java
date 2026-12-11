package p.root;

import org.springframework.boot.Banner;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.annotation.Configuration;

import java.io.PrintStream;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Properties;

/**
 * Finite non-web Spring Boot Config Data entry point that resolves the effective
 * typeser.mcp.enabled flag for a project and profile using the real Spring Environment.
 */
public final class McpResolveEntry {

    public static final String PREFIX = "TYPESER_MCP_RESOLVE:";

    @Configuration
    static class EmptyConfig {}

    private McpResolveEntry() {}

    public static int run(Properties properties, Path workingDirectory, PrintStream out) {
        try {
            var configuredRoot = properties.getProperty("typeser.project-root");
            var root = (configuredRoot != null && !configuredRoot.isBlank()
                    ? Path.of(configuredRoot) : workingDirectory).toAbsolutePath().normalize();
            var builder = new SpringApplicationBuilder(EmptyConfig.class)
                    .web(WebApplicationType.NONE)
                    .bannerMode(Banner.Mode.OFF)
                    .logStartupInfo(false)
                    .registerShutdownHook(false)
                    .properties("logging.level.root=OFF", "spring.main.banner-mode=off");
            var actualCwd = Path.of("").toAbsolutePath().normalize();
            if (!actualCwd.equals(root)) {
                var rootSlash = root.toString().replace('\\', '/');
                builder.properties(
                        "spring.config.additional-location=optional:file:" + rootSlash + "/,optional:file:" + rootSlash + "/config/");
            }
            var runArgs = new ArrayList<String>();
            var profileProp = properties.getProperty("spring.profiles.active");
            if (profileProp != null && !profileProp.isBlank()) {
                runArgs.add("--spring.profiles.active=" + profileProp.trim());
            }
            try (var ctx = builder.run(runArgs.toArray(String[]::new))) {
                boolean enabled = ApplicationRegistry.mcpEnabled(ctx.getEnvironment(), root);
                out.println(PREFIX + "{\"ok\":true,\"mcpEnabled\":" + enabled + "}");
                return 0;
            }
        } catch (Throwable error) {
            Throwable rootCause = unwrapMessage(error);
            var message = rootCause.getMessage();
            if (message == null || message.isBlank()) message = rootCause.getClass().getSimpleName();
            out.println(PREFIX + "{\"ok\":false,\"error\":" + quoteJson(message) + "}");
            return 1;
        }
    }

    private static Throwable unwrapMessage(Throwable error) {
        var cur = error;
        while (cur.getCause() != null && cur.getCause() != cur
                && (cur.getMessage() == null || cur.getMessage().isBlank())) {
            cur = cur.getCause();
        }
        return cur;
    }

    private static String quoteJson(String text) {
        var sb = new StringBuilder(text.length() + 2);
        sb.append('"');
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            switch (ch) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (ch < 0x20) sb.append(String.format("\\u%04x", (int) ch));
                    else sb.append(ch);
                }
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
