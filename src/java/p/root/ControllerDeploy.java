package p.root;

import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import p.App;
import tools.jackson.databind.ObjectMapper;

import java.io.DataInputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

@RestController
@Profile("!prod & !qa & (dev | local_prod | local_qa)")
@Slf4j
public class ControllerDeploy {
    record BundleManifest(int version, String pg_version, String git_sha, List<BundleFile> files) {}
    record BundleFile(String name, boolean secret, long size, String sha256) {}

    @Autowired EntityRootEntryPointRepo entryPointRepository;
    @Autowired JdbcTemplate jdbcTemplate;
    @Autowired ObjectMapper objectMapper;
    @Autowired App.AppCtx appCtx;
    @Value("${auth.deploy-secret:}") String deploySecret;

    @GetMapping("/api/root/environment")
    Object environment(@RequestAttribute EntityRootEntryPoint entryPoint,
                       @RequestHeader("X-Deploy-Token") String token) {
        if (!Objects.equals(entryPoint.getId(), 0)) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        DeployToken.require(null, token, deploySecret);
        var environment = appCtx.getSpringContext().getEnvironment();
        var registry = ApplicationRegistry.load(environment);
        var selection = registry.select(environment);
        return Map.of("environment", selection.environment(), "database", jdbcTemplate.queryForObject("select current_database()", String.class),
                "profile", selection.profile(), "port", selection.port());
    }

    // Read before compiling: activation must never stamp an older build with a newer PG revision.
    @GetMapping("/api/root/deploy-state")
    Object deploymentState(@RequestAttribute EntityRootEntryPoint entryPoint, @RequestParam Integer id,
                           @RequestHeader("X-Deploy-Token") String token) {
        if (!Objects.equals(entryPoint.getId(), 0))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        DeployToken.require(null, token, deploySecret);
        var target = entryPointRepository.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        target.validate();
        if (target.getRequestMode() == Enums.RequestMode.dba
                || target.getId() == 0) badRequest("This entry point does not accept bundles");
        var environment = appCtx.getSpringContext().getEnvironment();
        var registry = ApplicationRegistry.load(environment);
        var identity = new java.util.HashMap<>(registry.deploymentIdentity(registry.select(environment), target));
        identity.put("database", jdbcTemplate.queryForObject("select current_database()", String.class));
        if (target.getRequestMode() == Enums.RequestMode.auth) {
            identity.put("pg_version", "0");
            identity.put("public_main", false);
            return identity;
        }
        return jdbcTemplate.execute((ConnectionCallback<Map<String, Object>>) connection -> {
            target.getSchema().select(connection);
            ConfigurationVersion.lock(connection, target.getSchema().getId());
            try {
                var state = ConfigurationVersion.read(connection, target.getId(), true);
                if (state.pgVersion().equals("0")) throw new ResponseStatusException(HttpStatus.CONFLICT, "Save the configuration to PostgreSQL before building a site");
                identity.put("pg_version", state.pgVersion());
                identity.put("public_main", target.getRequestMode() == Enums.RequestMode.www);
                return identity;
            } finally { ConfigurationVersion.unlock(connection, target.getSchema().getId()); }
        });
    }

    @PostMapping(value = "/api/root/deploy-js", consumes = "application/octet-stream")
    @Transactional(rollbackFor = Exception.class)
    Object deployJS(HttpServletRequest request,
                    @RequestAttribute EntityRootEntryPoint entryPoint,
                    @RequestParam Integer id,
                    @RequestHeader("X-Deploy-Token") String token,
                    @RequestParam UUID uid) throws Exception {
        if (!Objects.equals(entryPoint.getId(), 0)) {
            log.error("ROOT entry point expected");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "401/10");
        }
        DeployToken.require(null, token, deploySecret);
        var target = entryPointRepository.findById(id).orElseThrow(() -> {
            log.error("entrypoint ID `{}` not found", id);
            return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "401/12");
        });
        if (target.getRequestMode() == Enums.RequestMode.dba || target.getId() == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This entry point does not accept bundles");
        }
        target.validate();
        var environment = appCtx.getSpringContext().getEnvironment();
        var registry = ApplicationRegistry.load(environment);
        registry.deploymentIdentity(registry.select(environment), target);
        jdbcTemplate.execute((ConnectionCallback<Void>) connection -> {
            target.getSchema().select(connection);
            ConfigurationVersion.lockPublication(connection, target.getSchema().getId());
            return null;
        });
        var activeUid = jdbcTemplate.queryForObject("select secret from app.entity_root_entry_point where id = ? for update", UUID.class, id);
        if (uid.equals(activeUid)) badRequest("The active bundle UID is immutable; publish with a new UID");

        var input = new DataInputStream(request.getInputStream());
        if (!Objects.deepEquals(readExactly(input, 4, "header"), new byte[]{'R', '1', 'B', '1'})) badRequest("Invalid bundle magic");
        int manifestLength;
        try {
            manifestLength = input.readInt();
        } catch (IOException error) {
            badRequest("Unexpected end of bundle while reading manifest length");
            return null;
        }
        if (manifestLength < 1 || manifestLength > 1_000_000) badRequest("Invalid bundle manifest length");
        BundleManifest manifest;
        try {
            manifest = objectMapper.readValue(readExactly(input, manifestLength, "manifest"), BundleManifest.class);
        } catch (Exception error) {
            badRequest("Invalid bundle manifest");
            return null;
        }
        if (manifest.version() != 3 || manifest.git_sha() == null || !manifest.git_sha().matches("([0-9a-f]{40}|[0-9a-f]{64})")
                || manifest.files() == null || manifest.files().isEmpty() || manifest.files().size() > 10_000) {
            badRequest("Invalid bundle manifest");
        }
        if (target.getRequestMode() != Enums.RequestMode.auth) {
            var state = jdbcTemplate.execute((ConnectionCallback<ConfigurationVersion.State>) connection ->
                    ConfigurationVersion.read(connection, target.getId(), true));
            if (state.pgVersion().equals("0") || !state.pgVersion().equals(manifest.pg_version()))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "PostgreSQL changed since this build started; build the site again");
        }

        var names = new HashSet<String>();
        long totalSize = 0;
        for (var file : manifest.files()) {
            validateFile(file, names);
            totalSize = Math.addExact(totalSize, file.size());
            if (totalSize > 1_000_000_000L) badRequest("Bundle exceeds 1000000000 bytes");
        }
        if (!names.contains("/index.html")) badRequest("Bundle has no /index.html");
        validateBundlePolicy(target.getRequestMode(), manifest.files());

        jdbcTemplate.update("delete from app.entity_root_entry_point_file where entry_point_id = ? and bundle_id = ?", target.getId(), uid);
        for (var file : manifest.files()) {
            var data = readExactly(input, Math.toIntExact(file.size()), file.name());
            var actualHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
            if (!actualHash.equals(file.sha256())) badRequest("Checksum mismatch for " + file.name());
            jdbcTemplate.update("""
                    insert into app.entity_root_entry_point_file
                        (entry_point_id, bundle_id, name, secret, size, sha256, data)
                    values (?, ?, ?, ?, ?, ?, ?)
                    """, target.getId(), uid, file.name(), file.secret(), file.size(), file.sha256(), data);
        }
        if (input.read() != -1) badRequest("Unexpected data after the last bundle file");

        target.setSecret(uid);
        entryPointRepository.saveAndFlush(target);
        if (target.getRequestMode() != Enums.RequestMode.auth) {
            jdbcTemplate.update("""
                    INSERT INTO a_runtime_site_publication(entry_point_id, deploy_version, deployed_pg_version, bundle_id, published_at, git_sha)
                    VALUES (?, 1, ?::bigint, ?, clock_timestamp(), ?)
                    ON CONFLICT(entry_point_id) DO UPDATE
                    SET deploy_version = a_runtime_site_publication.deploy_version + 1,
                        deployed_pg_version = excluded.deployed_pg_version, bundle_id = excluded.bundle_id,
                        published_at = excluded.published_at, git_sha = excluded.git_sha
                    """, target.getId(), manifest.pg_version(), uid, manifest.git_sha());
        }
        jdbcTemplate.update("delete from app.entity_root_entry_point_file where entry_point_id = ? and bundle_id <> ?", target.getId(), uid);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                appCtx.reloadCtx();
            }
        });
        return "Ok";
    }

    private static byte[] readExactly(DataInputStream input, int length, String label) throws IOException {
        var data = input.readNBytes(length);
        if (data.length != length) badRequest("Unexpected end of bundle while reading " + label);
        return data;
    }

    private static void validateFile(BundleFile file, HashSet<String> names) {
        if (file.name() == null || file.name().length() > 2048 || !file.name().startsWith("/") ||
                file.name().contains("\\") || file.name().contains("\0") || file.name().contains("//")) {
            badRequest("Invalid bundle file name");
        }
        for (var part : file.name().split("/")) {
            if (part.equals(".") || part.equals("..")) badRequest("Invalid bundle file name " + file.name());
        }
        if (!names.add(file.name())) badRequest("Duplicate bundle file " + file.name());
        if (file.size() < 0 || file.size() > 200_000_000L) badRequest("Invalid size for " + file.name());
        if (file.sha256() == null || !file.sha256().matches("[0-9a-f]{64}")) badRequest("Invalid checksum for " + file.name());
    }

    static void validateBundlePolicy(Enums.RequestMode requestMode, List<BundleFile> files) {
        var secretFiles = files.stream().filter(BundleFile::secret).toList();
        if (requestMode == Enums.RequestMode.auth) {
            if (!secretFiles.isEmpty()) badRequest("Auth bundle files must be public");
        } else if (requestMode == Enums.RequestMode.www) {
            if (!secretFiles.isEmpty()) badRequest("Public " + requestMode + " bundle files must be public");
            var publicMainCount = files.stream()
                    .filter(file -> file.name().matches("/main-[^/]+\\.mjs"))
                    .count();
            var hasLauncher = files.stream()
                    .anyMatch(file -> file.name().matches("/launcher-[^/]+\\.m?js"));
            if (publicMainCount != 1 || hasLauncher || files.stream().anyMatch(file -> file.name().equals("/-main.mjs"))) {
                badRequest("Public " + requestMode + " bundle must contain one public main-*.mjs and no launcher or /-main.mjs");
            }
        } else if (secretFiles.stream().noneMatch(file -> file.name().equals("/-main.mjs"))
                || secretFiles.stream().anyMatch(file -> !file.name().equals("/-main.mjs")
                    && !file.name().matches("/[^/]+-[A-Za-z0-9_-]{8,}\\.(?:m?js|css)"))
                || files.stream().anyMatch(file -> file.name().matches("/main-[^/]+\\.mjs"))) {
            badRequest("Authenticated bundle must contain one secret /-main.mjs");
        }
    }

    private static void badRequest(String message) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
