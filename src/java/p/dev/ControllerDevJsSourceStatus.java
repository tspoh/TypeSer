package p.dev;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import p.root.ApplicationRegistry;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** Git is local hosting infrastructure; the public health API never runs Git. */
@RestController
@Profile("dev & !local_prod & !local_qa & !prod & !qa")
public class ControllerDevJsSourceStatus {
    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.core.env.Environment hostEnvironment = new org.springframework.core.env.StandardEnvironment();

    @GetMapping("/api/root/js-source-status")
    @org.springframework.web.bind.annotation.CrossOrigin(origins = "${typeser.deployment.dashboard-origin:http://localhost:15121}")
    public ResponseEntity<Map<String, Object>> status(HttpServletRequest request,
            @RequestParam String environment, @RequestParam List<String> publication) throws IOException {
        ControllerDevPublish.requireLocalRoot(request,hostEnvironment);
        var registry = ControllerDevPublish.deploymentSource(ApplicationRegistry.projectRoot(),environment,hostEnvironment).registry();
        if (!registry.environments().containsKey(environment) || publication.size() > registry.applications().size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid publication selection");
        }
        var selected = new LinkedHashMap<String, String>();
        for (var item : publication) {
            if (!item.matches("[1-9][0-9]{3,4}:(([0-9a-f]{40}|[0-9a-f]{64})([+]([0-9a-f]{40}|[0-9a-f]{64}))?)?")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid publication identity or Git SHA");
            }
            var parts = item.split(":", -1);
            var id = Integer.parseInt(parts[0]);
            var known = registry.applications().values().stream().anyMatch(app -> {
                var target = app.targets().get(environment);
                return target != null && target.entryPointId() == id && !List.of("dba", "auth").contains(app.requestMode());
            });
            if (!known || selected.containsKey(parts[0])) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown or duplicate publication");
            selected.put(parts[0], parts[1].isEmpty() ? null : parts[1]);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(compare(environment, selected));
    }

    Map<String, Object> compare(String environment, Map<String, String> selected) throws IOException {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var builder = new ProcessBuilder("node", "src/tooling/js-source-status.mjs", environment)
                .directory(ApplicationRegistry.projectRoot().toFile()).redirectError(ProcessBuilder.Redirect.DISCARD);
        builder.environment().remove("TYPESER_APPS_FILE");
        if (ControllerDevPublish.deploymentSetting(hostEnvironment, environment, "manifest") != null) {
            builder.environment().put("TYPESER_APPS_FILE", ControllerDevPublish.deploymentSource(
                    ApplicationRegistry.projectRoot(), environment, hostEnvironment).file().toString());
        }
        var process=builder.start();
        try {
            try (var input = process.getOutputStream()) { input.write(mapper.writeValueAsBytes(selected)); }
            var output = CompletableFuture.supplyAsync(() -> {
                try { return process.getInputStream().readNBytes(128_000); }
                catch (IOException error) { throw new java.io.UncheckedIOException(error); }
            });
            if (!process.waitFor(7, TimeUnit.SECONDS)) throw new IOException("Git source comparison timed out");
            if (process.exitValue() != 0) throw new IOException("Git source comparison failed");
            var bytes = output.get(1, TimeUnit.SECONDS);
            if (bytes.length == 128_000) throw new IOException("Git source comparison response is too large");
            return mapper.readValue(new String(bytes, StandardCharsets.UTF_8), new com.fasterxml.jackson.core.type.TypeReference<>() {});
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IOException("Git source comparison interrupted", error);
        } catch (java.util.concurrent.ExecutionException | java.util.concurrent.TimeoutException error) {
            throw new IOException("Git source comparison failed", error);
        } finally {
            if (process.isAlive()) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
            }
        }
    }
}
