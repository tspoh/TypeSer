package p.root;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import p.App;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class ControllerHealthStatus {
    private final JavaBuildInfo javaBuild;
    private final App.AppCtx appCtx;
    private final JdbcTemplate jdbcTemplate;

    public ControllerHealthStatus(JavaBuildInfo javaBuild, App.AppCtx appCtx, JdbcTemplate jdbcTemplate) {
        this.javaBuild = javaBuild;
        this.appCtx = appCtx;
        this.jdbcTemplate = jdbcTemplate;
    }

    public record AppVersion(String js, String pg, String jsPg, Boolean ready, String publishedAt, String gitSha, String solutionGitSha) {}
    public record HealthStatus(String java, Map<Integer, AppVersion> apps) {}

    @GetMapping("/api/health")
    public String statusOk() {
        return "ok+";
    }

    @GetMapping("/api/health-status")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public ResponseEntity<HealthStatus> status() {
        // Publication versions are hosting infrastructure; no application data or authentication tokens leave this endpoint.
        var points = appCtx.root().entryPoints();
        var apps = jdbcTemplate.execute((ConnectionCallback<Map<Integer, AppVersion>>) connection -> {
            var versions = new LinkedHashMap<Integer, AppVersion>();
            for (var point : points) {
                if (point.getId() == 0) continue;
                point.getSchema().select(connection);
                var version = ConfigurationVersion.read(connection, point.getId(), false);
                var hasBundleGate = point.getRequestMode() != Enums.RequestMode.dba && point.getRequestMode() != Enums.RequestMode.auth;
                String publishedAt = null;
                String gitSha = null;
                String solutionGitSha = null;
                if (hasBundleGate && !"0".equals(version.deployVersion())) {
                    try (var statement = connection.prepareStatement("""
                            SELECT p.published_at, p.git_sha, encode(f.data, 'escape')
                            FROM a_runtime_site_publication p LEFT JOIN app.entity_root_entry_point_file f
                              ON f.entry_point_id = p.entry_point_id AND f.bundle_id = p.bundle_id
                             AND f.name = '/.well-known/typeser-source-revision' AND f.size BETWEEN 81 AND 129
                            WHERE p.entry_point_id = ?
                            """)) {
                        statement.setInt(1, point.getId());
                        try (var publication = statement.executeQuery()) {
                            if (publication.next()) {
                                var instant = publication.getObject(1, java.time.OffsetDateTime.class);
                                publishedAt = instant == null ? null : instant.toInstant().toString();
                                gitSha = publication.getString(2);
                                var revision = publication.getString(3);
                                if (revision != null && gitSha != null && revision.startsWith(gitSha + "+")) {
                                    var solution = revision.substring(gitSha.length() + 1);
                                    if (solution.matches("([0-9a-f]{40}|[0-9a-f]{64})")) solutionGitSha = solution;
                                }
                            }
                        }
                    }
                }
                versions.put(point.getId(), new AppVersion(
                        hasBundleGate ? version.deployVersion() : null, version.pgVersion(),
                        hasBundleGate ? version.deployedPgVersion() : null, hasBundleGate ? version.ready() : null, publishedAt, gitSha, solutionGitSha));
            }
            return versions;
        });
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new HealthStatus(javaBuild.version(), apps));
    }
}
