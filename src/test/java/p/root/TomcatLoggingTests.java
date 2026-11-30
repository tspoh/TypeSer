package p.root;

import org.apache.logging.log4j.Level;
import org.apache.logging.log4j.core.LoggerContext;
import org.apache.logging.log4j.core.config.ConfigurationSource;
import org.apache.logging.log4j.core.config.composite.CompositeConfiguration;
import org.apache.logging.log4j.core.config.AbstractConfiguration;
import org.apache.logging.log4j.core.config.xml.XmlConfiguration;
import org.apache.logging.log4j.core.impl.Log4jLogEvent;
import org.apache.logging.log4j.message.SimpleMessage;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

import static org.assertj.core.api.Assertions.assertThat;

class TomcatLoggingTests {
    @Test
    void tlsOnHttpPortKeepsOneShortLineWhileOtherExceptionsKeepTheirTrace() throws Exception {
        try (var context = new LoggerContext("tomcat-logging-test")) {
            var configurations = new ArrayList<AbstractConfiguration>();
            for (var path : new String[]{"/org/springframework/boot/logging/log4j2/log4j2.xml",
                    "/log4j2-tomcat.xml"}) {
                try (var resource = getClass().getResourceAsStream(path)) {
                    assertThat(resource).isNotNull();
                    var xml = new String(resource.readAllBytes(), StandardCharsets.UTF_8)
                            .replace("${sys:CONSOLE_LOG_PATTERN}", "%p %c : %m%n%ex")
                            .replace("${sys:CONSOLE_LOG_CHARSET}", "UTF-8");
                    configurations.add(new XmlConfiguration(context, new ConfigurationSource(
                            new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8)))));
                }
            }
            var configuration = new CompositeConfiguration(configurations);
            context.start(configuration);
            var logger = configuration.getLoggerConfig("org.apache.coyote.http11.Http11Processor");
            assertThat(logger.getLevel()).isEqualTo(Level.INFO);
            assertThat(logger.isAdditive()).isFalse();
            assertThat(configuration.getRootLogger().getAppenders()).containsOnlyKeys("Console");
            assertThat(logger.getAppenders()).containsKey("TomcatConsole");
            var layout = logger.getAppenders().get("TomcatConsole").getLayout();
            var tls = new IllegalArgumentException("Invalid character found in method name "
                    + "[0x160x030x010x050xba]. HTTP method names must be tokens");
            var event = Log4jLogEvent.newBuilder()
                    .setLoggerName("org.apache.coyote.http11.Http11Processor")
                    .setLevel(Level.INFO)
                    .setMessage(new SimpleMessage("Error parsing HTTP request header\n"
                            + " Note: further occurrences of HTTP request parsing errors will be logged at DEBUG level."))
                    .setThrown(tls).build();
            var rendered = new String(layout.toByteArray(event), StandardCharsets.UTF_8);
            assertThat(rendered).isEqualTo("INFO org.apache.coyote.http11.Http11Processor : "
                    + "HTTPS received on HTTP port; request rejected\n");

            for (var error : new Throwable[]{
                    new IllegalArgumentException("Invalid character found in method name [G@T]"),
                    new IllegalStateException("Unexpected parser failure")}) {
                var other = new Log4jLogEvent.Builder(event).setThrown(error).build();
                var unchanged = new String(layout.toByteArray(other), StandardCharsets.UTF_8);
                assertThat(unchanged).contains("Error parsing HTTP request header", error.toString(),
                        "at p.root.TomcatLoggingTests.");
            }
        }
    }
}
