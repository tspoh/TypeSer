package example.shipping;

import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.beans.factory.config.BeanFactoryPostProcessor;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.env.Environment;
import p.root.ApplicationRegistry;

/** A separately compiled application extension. End this test JVM before any data source starts. */
@AutoConfiguration
public class PackageProbe {
    @Bean
    static BeanFactoryPostProcessor packageProbe(Environment environment) {
        return factory -> {
            try {
                var project = ApplicationRegistry.projectRoot();
                var platform = Path.of(System.getProperty("typeser.platform-root"));
                if (!project.equals(Path.of("").toRealPath()) || !platform.equals(project.resolve("node_modules/typeser"))
                        || !Files.isRegularFile(platform.resolve("src/sql/bootstrap/0300-configuration.sql"))
                        || !ApplicationRegistry.load(environment).schemas().keySet().equals(java.util.Set.of("cli_fixture")))
                    throw new IllegalStateException("Installed package or application registry mismatch");
                System.out.println("TYPESER_MODULE_OK " + CarrierSdk.label());
                System.exit(0);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        };
    }
}
