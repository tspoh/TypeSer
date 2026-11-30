package p.dev;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.HtmlUtils;
import p.root.ApplicationRegistry;

import java.io.IOException;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;

/** Local hosting orchestration only; database publication is not part of redeploy. */
@RestController
@Profile("dev & !local_prod & !local_qa & !prod & !qa")
public class ControllerDevJavaDeployment {
    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.core.env.Environment hostEnvironment = new org.springframework.core.env.StandardEnvironment();

    @GetMapping("/api/root/deployment-host")
    @CrossOrigin(origins = "${typeser.deployment.dashboard-origin:http://localhost:15121}")
    public ResponseEntity<Map<String, String>> host(HttpServletRequest request) throws IOException {
        ControllerDevPublish.requireLocalRoot(request,hostEnvironment);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("name", InetAddress.getLocalHost().getHostName()));
    }

    @GetMapping(value = "/api/root/redeploy-java", produces = "text/html;charset=UTF-8")
    public String page(HttpServletRequest request, HttpServletResponse response,
                       @RequestParam MultiValueMap<String, String> parameters) throws IOException {
        ControllerDevPublish.requireLocalRoot(request,hostEnvironment);
        var builder = command(p.root.ApplicationRegistry.projectRoot(), parameters,hostEnvironment);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
        return """
                <!doctype html><html lang="en"><head><meta charset="utf-8"><title>Java redeployment</title>
                <style>html{color-scheme:light dark}body{font:15px system-ui;margin:20px}pre{white-space:pre-wrap}button{font:inherit;padding:8px 18px}iframe{display:block;width:100%%;height:65vh;margin-top:16px;border:1px solid #888}</style>
                </head><body><h1>Java redeployment</h1><p>Environment: <strong>%s</strong>.</p>
                <p>Click Redeploy to package the already compiled Java classes with their existing version, then replace the selected Docker container. No compilation or tests are run. There will be a brief interruption while the container restarts. JS bundles and PostgreSQL configurations are preserved.</p>
                <p>Tests + Redeploy first compiles and runs the Java tests against the existing application classes. Deployment proceeds only if all tests pass. Application classes are not recompiled and their version is preserved.</p>
                <p>The complete log will appear below. Only one Java deployment can run at a time.</p>
                <pre>%s</pre><form method="post" action="/api/root/redeploy-java" target="deployment-log">
                <input type="hidden" name="environment" value="%s"><button type="submit">Redeploy</button>
                <button type="submit" name="action" value="tests-redeploy">Tests + Redeploy</button></form>
                <iframe name="deployment-log" title="Deployment log"></iframe></body></html>
                """.formatted(HtmlUtils.htmlEscape(parameters.getFirst("environment")),
                HtmlUtils.htmlEscape(String.join(" ", builder.command())),
                HtmlUtils.htmlEscape(parameters.getFirst("environment")));
    }

    @PostMapping(value = "/api/root/redeploy-java", produces = "text/html;charset=UTF-8")
    public void deploy(HttpServletRequest request, HttpServletResponse response,
                       @RequestParam MultiValueMap<String, String> parameters) throws IOException {
        ControllerDevPublish.requireLocalRoot(request,hostEnvironment);
        if (!("http://localhost:" + request.getLocalPort()).equals(request.getHeader("Origin"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Redeploy must be submitted from its local confirmation tab");
        }
        var builder = command(p.root.ApplicationRegistry.projectRoot(), parameters,hostEnvironment);
        var process = start(builder);
        try {
            ControllerDevPublish.stream(process, response, String.join(" ", builder.command()), "Java deployment log");
        } finally {
            if (process.isAlive()) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
            }
        }
    }

    static ProcessBuilder command(Path root, MultiValueMap<String, String> parameters) throws IOException {
        return command(root,parameters,new org.springframework.core.env.StandardEnvironment());
    }

    private static ProcessBuilder command(Path root, MultiValueMap<String, String> parameters,org.springframework.core.env.Environment hostEnvironment) throws IOException {
        if (!(parameters.keySet().equals(Set.of("environment")) || parameters.keySet().equals(Set.of("environment", "action")))
                || parameters.get("environment").size() != 1
                || !("qa".equals(parameters.getFirst("environment")) || "prod".equals(parameters.getFirst("environment")))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Supply exactly one environment: qa or prod");
        }
        if (parameters.containsKey("action") && (parameters.get("action").size() != 1
                || !"tests-redeploy".equals(parameters.getFirst("action")))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported deployment action");
        }
        var environment = parameters.getFirst("environment");
        var registry = ControllerDevPublish.deploymentSource(root,environment,hostEnvironment).registry();
        var target = registry.environments().get(environment);
        if (target == null || !environment.equals(target.runtimeProfile()) || target.runtimePort() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No container target in typeser-demo-apps.json");
        }
        if (!hostEnvironment.getProperty("typeser.java-deployment.enabled", Boolean.class, false)) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Java deployment is disabled in this TypeSer source transfer");
        var script = hostEnvironment.getProperty("typeser.java-deployment.script");
        if (script == null || script.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "No TypeSer deployment script configured");
        var deploymentScript = root.resolve(script).normalize();
        if (!deploymentScript.startsWith(root) || !deploymentScript.toRealPath().startsWith(root.toRealPath())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Deployment script must stay inside the project");
        var builder = new ProcessBuilder("pwsh", "-NoProfile", "-NonInteractive", "-File", deploymentScript.toString(), environment)
                .directory(root.toFile()).redirectErrorStream(true);
        if (parameters.containsKey("action")) builder.command().add("tests-redeploy");
        builder.environment().remove("TYPESER_APPS_FILE");
        builder.environment().put("NO_COLOR", "1");
        return builder;
    }

    Process start(ProcessBuilder builder) throws IOException { return builder.start(); }
}
