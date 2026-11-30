package p.dev;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.HtmlUtils;
import p.root.ApplicationRegistry;
import p.root.EntityRootEntryPoint;

import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.Files;
import org.springframework.core.env.Environment;
import java.util.Set;
import java.util.List;

/** Local build orchestration; publication itself retains the normal r1.mjs/Vite checks. */
@RestController
@Profile("dev & !local_prod & !local_qa & !prod & !qa")
public class ControllerDevPublish {
    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.core.env.Environment hostEnvironment = new org.springframework.core.env.StandardEnvironment();

    @GetMapping(value = "/api/root/publish-js", produces = "text/html;charset=UTF-8")
    public String page(HttpServletRequest request, HttpServletResponse response,
                       @RequestParam MultiValueMap<String, String> parameters) throws IOException {
        requireLocalRoot(request,hostEnvironment);
        var builder = command(p.root.ApplicationRegistry.projectRoot(), parameters,hostEnvironment);
        var configuration = builder.command().contains("--configuration");
        var applications = configuration
                ? configurationApplications(deploymentSource(ApplicationRegistry.projectRoot(), parameters.getFirst("environment"), hostEnvironment).registry(),
                    parameters.getFirst("environment"), builder.command().getLast())
                : List.of(parameters.getFirst("application"));
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
        response.setHeader("X-Content-Type-Options", "nosniff");
        return """
                <!doctype html><html lang="en"><head><meta charset="utf-8"><title>JS publication</title>
                <style>html{color-scheme:light dark}body{font:15px system-ui;margin:20px}pre{white-space:pre-wrap}button{font:inherit;padding:8px 18px}iframe{display:block;width:100%%;height:65vh;margin-top:16px;border:1px solid #888}</style>
                </head><body><h1>JS publication</h1><p>Application: <strong>%s</strong>. Environment: <strong>%s</strong>.</p>
                <p>%s The complete log will appear below.</p><ul>%s</ul>
                <pre>%s</pre><form method="post" action="/api/root/publish-js" target="publish-log">
                <input type="hidden" name="environment" value="%s"><input type="hidden" name="application" value="%s">
                <button type="submit">Publish</button></form>
                <iframe name="publish-log" title="Publication log"></iframe></body></html>
                """.formatted(HtmlUtils.htmlEscape(parameters.getFirst("application")),
                HtmlUtils.htmlEscape(parameters.getFirst("environment")),
                configuration ? "Click Publish to build and publish all listed sites sequentially. Assets and authentication are excluded. Publication stops on the first error."
                    : "Click Publish to build and publish this application to the selected environment.",
                applications.stream().map(key -> "<li>" + HtmlUtils.htmlEscape(key) + "</li>").collect(java.util.stream.Collectors.joining()),
                HtmlUtils.htmlEscape(String.join(" ", builder.command())),
                HtmlUtils.htmlEscape(parameters.getFirst("environment")), HtmlUtils.htmlEscape(parameters.getFirst("application")));
    }

    @PostMapping(value = "/api/root/publish-js", produces = MediaType.TEXT_HTML_VALUE)
    public void publish(HttpServletRequest request, HttpServletResponse response,
                        @RequestParam MultiValueMap<String, String> parameters) throws IOException {
        requireLocalRoot(request,hostEnvironment);
        if (!("http://localhost:" + request.getLocalPort()).equals(request.getHeader("Origin"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Publish must be submitted from its local confirmation window");
        }
        var builder = command(p.root.ApplicationRegistry.projectRoot(), parameters,hostEnvironment);
        // Start before committing HTTP 200 so an unavailable Node executable is a real HTTP failure.
        var process = start(builder);
        try {
            stream(process, response, String.join(" ", builder.command()));
        } finally {
            if (process.isAlive()) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
            }
        }
    }

    static void requireLocalRoot(HttpServletRequest request,org.springframework.core.env.Environment hostEnvironment) throws IOException {
        var deployment=ApplicationRegistry.source(ApplicationRegistry.projectRoot(),hostEnvironment).registry().environments().get("dev");
        if (deployment == null || request.getLocalPort() != deployment.authoringPort() || !"localhost".equals(request.getServerName())
                || !Set.of("127.0.0.1", "::1", "0:0:0:0:0:0:0:1").contains(request.getRemoteAddr())
                || !(request.getAttribute("entryPoint") instanceof EntityRootEntryPoint point) || point.getId() != 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "JS publish requires the selected localhost dev ROOT");
        }
        // No token/cookie is required; this tool is local and must not be embedded by unrelated websites.
        var fetchSite = request.getHeader("Sec-Fetch-Site");
        if (fetchSite != null && !Set.of("none", "same-site", "same-origin").contains(fetchSite)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cross-site publish is not allowed");
        }
        var purpose = request.getHeader("Sec-Purpose");
        if (purpose != null && purpose.contains("prefetch") || "prefetch".equals(request.getHeader("Purpose"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Prefetch cannot publish");
        }
    }

    static Path projectFile(Path root, String name) throws IOException {
        var file = root.resolve(name).toRealPath();
        if (!file.startsWith(root.toRealPath()) || !Files.isRegularFile(file))
            throw new IOException("Deployment file must be inside the checkout");
        return file;
    }

    static String deploymentSetting(Environment host, String target, String setting) {
        if (!"qa".equals(target) && !"prod".equals(target)) return null;
        return host.getProperty("typeser.deployment." + target + "." + setting);
    }

    static p.root.ApplicationCatalog.Source deploymentSource(Path root, String target, Environment host) throws IOException {
        var manifest = deploymentSetting(host, target, "manifest");
        if (manifest != null) {
            var file = projectFile(root, manifest);
            return new p.root.ApplicationCatalog.Source(file, ApplicationRegistry.parse(Files.readString(file)), "");
        }
        return ApplicationRegistry.source(root, host);
    }

    static ProcessBuilder command(Path root, MultiValueMap<String, String> parameters) throws IOException {
        return command(root,parameters,new org.springframework.core.env.StandardEnvironment());
    }

    private static ProcessBuilder command(Path root, MultiValueMap<String, String> parameters,org.springframework.core.env.Environment hostEnvironment) throws IOException {
        if (!parameters.keySet().equals(Set.of("environment", "application"))
                || parameters.values().stream().anyMatch(values -> values.size() != 1 || values.getFirst() == null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Supply exactly environment and application");
        }
        var environment = parameters.getFirst("environment");
        var application = parameters.getFirst("application");
        var source = deploymentSource(root, environment, hostEnvironment);
        var registry = source.registry();
        var deployment = registry.environments().get(environment);
        var app = registry.applications().get(application);
        var target = app == null ? null : app.targets().get(environment);
        if (deployment == null || target == null
                || !target.profiles().contains(deployment.authoringProfile())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Publish target is not available in typeser-demo-apps.json");
        }
        var configuration = app.requestMode().equals("dba");
        if (configuration ? configurationApplications(registry, environment, app.schema()).isEmpty() : !app.actions().contains("publish")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No publishable sites for this target");
        }
        // Separate argv values, never a shell command; neither script, action nor extra flags come from HTTP.
        var publisher = deploymentSetting(hostEnvironment, environment, "publisher");
        var script = publisher == null ? "scripts/typeser.mjs" : projectFile(root, publisher).toString();
        var arguments = configuration
                ? List.of("node", script, "publish", environment, "--configuration", app.schema())
                : List.of("node", script, "publish", environment, application);
        var builder = new ProcessBuilder(arguments)
                .directory(root.toFile()).redirectErrorStream(true);
        builder.environment().put("TYPESER_APPS_FILE", (deploymentSetting(hostEnvironment, environment, "manifest") != null
                ? source.file() : new p.root.ApplicationCatalog(root).applicationOwner(application).file()).toString());
        builder.environment().put("NO_COLOR", "1");
        return builder;
    }

    static List<String> configurationApplications(ApplicationRegistry registry, String environment, String schema) {
        var deployment = registry.environments().get(environment);
        return registry.applications().entrySet().stream().filter(entry -> {
            var app = entry.getValue();
            var target = app.targets().get(environment);
            return app.schema().equals(schema) && !Set.of("dba", "auth").contains(app.requestMode())
                    && registry.assets().values().stream().noneMatch(asset -> asset.application().equals(entry.getKey()))
                    && app.actions().contains("publish") && target != null
                    && target.profiles().contains(deployment.authoringProfile())
                    && (deployment.runtimeProfile() == null || target.profiles().contains(deployment.runtimeProfile()));
        }).map(java.util.Map.Entry::getKey).toList();
    }

    Process start(ProcessBuilder builder) throws IOException {
        return builder.start();
    }

    static void stream(Process process, HttpServletResponse response, String command) throws IOException {
        stream(process, response, command, "JS publish log");
    }

    static void stream(Process process, HttpServletResponse response, String command, String title) throws IOException {
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.TEXT_HTML_VALUE);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        var nonce = java.util.UUID.randomUUID().toString();
        response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'nonce-" + nonce
                + "'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'");
        var output = response.getWriter();
        output.print("""
                <!doctype html><html lang="en"><head><meta charset="utf-8"><title>%s</title>
                <style>html{color-scheme:light dark}body{font:14px monospace;margin:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}.ok{color:light-dark(#176b28,#83df91)}.error{color:light-dark(#c62828,#ff6b6b)}</style>
                <script nonce="%s">(() => {
                    const observer = new MutationObserver(() => window.scrollTo(0, document.documentElement.scrollHeight));
                    observer.observe(document.documentElement, {childList: true, subtree: true, characterData: true});
                })();</script>
                </head><body><pre>
                """.formatted(HtmlUtils.htmlEscape(title), nonce));
        output.println(HtmlUtils.htmlEscape(command));
        output.println();
        output.flush();
        // Keep draining the child if the window closes: disconnecting must not interrupt publication midway.
        try (var input = new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8)) {
            var buffer = new char[4096];
            int count;
            while ((count = input.read(buffer)) != -1) {
                output.print(HtmlUtils.htmlEscape(new String(buffer, 0, count)));
                output.flush();
            }
            var exit = process.waitFor();
            output.print("</pre><h2 class=\"" + (exit == 0 ? "ok" : "error") + "\">Exit code: " + exit + "</h2></body></html>");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            output.print("</pre><h2 class=\"error\">Publication interrupted</h2></body></html>");
        } finally {
            output.flush();
        }
    }
}
