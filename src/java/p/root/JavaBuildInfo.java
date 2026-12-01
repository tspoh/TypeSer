package p.root;

import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import p.build.JavaBuildVersion;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Path;

@Component
public class JavaBuildInfo {
    private final JavaBuildVersion build;

    public JavaBuildInfo(Environment environment) throws IOException, URISyntaxException {
        var selection = ApplicationRegistry.load(environment).select(environment);
        var location = JavaBuildVersion.class.getProtectionDomain().getCodeSource().getLocation();
        // This bean is recreated on each DevTools restart. It never writes into the classpath.
        build = selection.authoring() && location.getProtocol().equals("file")
                && java.nio.file.Files.isDirectory(Path.of(location.toURI()))
                ? JavaBuildVersion.recordBuild(Path.of(location.toURI()), ApplicationRegistry.projectRoot().resolve(
                        ApplicationRegistry.usesInstalledPlatform() ? ".local/java-host/version.properties" : ".local/runtime/java-build/version.properties"))
                : JavaBuildVersion.readPackaged(JavaBuildVersion.class.getResourceAsStream("/META-INF/r1-java-build.properties"));
        System.getLogger(JavaBuildInfo.class.getName()).log(System.Logger.Level.INFO, "Java build version: " + build.version());
    }

    public String version() { return Long.toString(build.version()); }
}
