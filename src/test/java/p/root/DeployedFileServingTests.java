package p.root;

import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import p.App;

import javax.sql.DataSource;
import java.io.IOException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DeployedFileServingTests {
    @TempDir Path directory;

    @Test void publicDiscoveryFilesHaveTheirBrowserMediaTypes() throws Exception {
        for (var file : List.of(new String[]{"/robots.txt", "text/plain"},
                new String[]{"/sitemap.xml", "application/xml"}, new String[]{"/site.webmanifest", "application/manifest+json"})) {
            try (var f = new Fixture(directory, 100)) {
                f.name = file[0];
                var response = f.request("GET", f.name, null, null, true);
                assertThat(response.getStatus()).isEqualTo(200);
                assertThat(response.getContentType()).startsWith(file[1]);
            }
        }
    }

    @Test void repeatedGetReadsMetadataButNotBytesAndReleasesDbBeforeWriting() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            for (int i = 0; i < 2; i++) {
                var response = f.request("GET", "/video.mp4", null, null, true);
                assertThat(response.getStatus()).isEqualTo(200);
                assertThat(response.getContentAsString()).isEqualTo("0123456789");
                assertThat(response.getHeader("ETag")).isEqualTo("\"" + f.hash() + "\"");
            }
            assertThat(f.metadataReads).isEqualTo(2);
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void headAndInvalidRangeReadNoBytePayload() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            var head = f.request("HEAD", "/video.mp4", null, null, true);
            assertThat(head.getStatus()).isEqualTo(200);
            assertThat(head.getHeader("Content-Length")).isEqualTo("10");
            assertThat(head.getContentAsByteArray()).isEmpty();
            var invalid = f.request("GET", "/video.mp4", "bytes=11-", null, true);
            assertThat(invalid.getStatus()).isEqualTo(416);
            assertThat(f.byteReads).isZero();
        }
    }

    @Test void servesRangesAndHonorsIfRangeWithoutRepeatedRdsPayloadReads() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            var partial = f.request("GET", "/video.mp4", "bytes=2-5", null, true);
            assertThat(partial.getStatus()).isEqualTo(206);
            assertThat(partial.getHeader("Content-Range")).isEqualTo("bytes 2-5/10");
            assertThat(partial.getContentAsString()).isEqualTo("2345");
            var full = f.request("GET", "/video.mp4", "bytes=2-5", "\"old\"", true);
            assertThat(full.getStatus()).isEqualTo(200);
            assertThat(full.getContentAsString()).isEqualTo("0123456789");
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void warmSecretFileStillChecksUidAndPublicationVersion() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.name = "/-main.mjs";
            f.secret = true;
            var valid = f.request("GET", "/-main.mjs", null, null, true);
            assertThat(valid.getStatus()).isEqualTo(200);
            assertThat(valid.getHeader("Content-Encoding")).isEqualTo("gzip");
            f.requestUid = UUID.randomUUID().toString();
            var wrongUid = f.request("GET", "/-main.mjs", null, null, true);
            assertThat(wrongUid.getStatus()).isEqualTo(404);
            assertThat(wrongUid.getContentAsString()).isEqualTo("404/2");
            f.requestUid = f.bundle.toString();
            f.requestPgVersion = "0";
            assertThat(f.request("GET", "/-main.mjs", null, null, true).getStatus()).isEqualTo(409);
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void lazyChunkUsesTheCookieWithoutTheEntryUid() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.name = "/preview-aBcd1234.js";
            f.secret = true;
            f.requestUid = null;
            var ok = f.request("GET", f.name, null, null, true);
            assertThat(ok.getStatus()).isEqualTo(200);
            assertThat(ok.getHeader("Cache-Control")).isEqualTo("private, no-cache");
            when(f.filter.browserSessions.authenticate(any(Connection.class), eq(f.point), anyString(), anyString())).thenReturn(null);
            assertThat(f.request("GET", f.name, null, null, true).getStatus()).isEqualTo(401);
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void publicMainIsServedWithoutBrowserSession() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.name = "/main-build.mjs";
            f.secret = false;
            when(f.filter.browserSessions.authenticate(any(Connection.class), eq(f.point), anyString(), anyString()))
                    .thenReturn(null);

            var response = f.request("GET", "/main-build.mjs", null, null, true);

            assertThat(response.getStatus()).isEqualTo(200);
            assertThat(response.getContentAsString()).isEqualTo("0123456789");
            verify(f.filter.browserSessions, never()).authenticate(any(Connection.class), any(), anyString(), anyString());
        }
    }

    @Test void publicWwwFilesAllowCrossOriginReadsButProtectedFilesDoNot() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.name = "/fixture_c/planning-districts.geojson";
            var get = f.request("GET", f.name, null, null, true);
            assertThat(get.getStatus()).isEqualTo(200);
            assertThat(get.getHeader("Access-Control-Allow-Origin")).isEqualTo("*");
            var head = f.request("HEAD", f.name, null, null, true);
            assertThat(head.getStatus()).isEqualTo(200);
            assertThat(head.getHeader("Access-Control-Allow-Origin")).isEqualTo("*");

            f.point.setRequestMode(Enums.RequestMode.corp);
            assertThat(f.request("GET", f.name, null, null, true)
                    .getHeader("Access-Control-Allow-Origin")).isNull();
            f.point.setRequestMode(Enums.RequestMode.www);
            f.secret = true;
            assertThat(f.request("GET", f.name, null, null, true)
                    .getHeader("Access-Control-Allow-Origin")).isNull();
        }
    }

    @Test void authenticatedMainStillRequiresBrowserSession() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.point.setRequestMode(Enums.RequestMode.corp);
            f.name = "/-main.mjs";
            f.secret = true;
            when(f.filter.browserSessions.authenticate(any(Connection.class), eq(f.point), anyString(), anyString()))
                    .thenReturn(null);

            var response = f.request("GET", "/-main.mjs", null, null, true);

            assertThat(response.getStatus()).isEqualTo(401);
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
            assertThat(f.byteReads).isZero();
        }
    }

    @Test void deploymentManifestSeparatesPublicAndAuthenticatedMainPolicies() {
        var hash = "0".repeat(64);
        var index = new ControllerDeploy.BundleFile("/index.html", false, 1, hash);
        var protectedFiles = List.of(index, new ControllerDeploy.BundleFile("/-main.mjs", true, 1, hash),
                new ControllerDeploy.BundleFile("/preview-aBcd1234.js", true, 1, hash),
                new ControllerDeploy.BundleFile("/preview-aBcd1234.css", true, 1, hash));
        ControllerDeploy.validateBundlePolicy(Enums.RequestMode.corp, protectedFiles);
        assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(Enums.RequestMode.www, protectedFiles))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);

        var publicMain = new ControllerDeploy.BundleFile("/main-build.mjs", false, 1, hash);
        var publicProtectedPath = new ControllerDeploy.BundleFile("/-main.mjs", false, 1, hash);
        var publicLauncher = new ControllerDeploy.BundleFile("/launcher-build.js", false, 1, hash);
        var protectedMain = new ControllerDeploy.BundleFile("/-main.mjs", true, 1, hash);
        assertThatCode(() -> ControllerDeploy.validateBundlePolicy(Enums.RequestMode.www, List.of(index, publicMain)))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(Enums.RequestMode.www, List.of(index, protectedMain)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class).hasMessageContaining("Public www bundle files must be public");
        for (var invalid : List.of(List.of(index, publicProtectedPath), List.of(index, publicMain, publicLauncher),
                List.of(index, publicMain, new ControllerDeploy.BundleFile("/main-other.mjs", false, 1, hash)))) {
            assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(Enums.RequestMode.www, invalid))
                    .isInstanceOf(org.springframework.web.server.ResponseStatusException.class).hasMessageContaining("one public main-*.mjs");
        }

        assertThatCode(() -> ControllerDeploy.validateBundlePolicy(
                Enums.RequestMode.www, List.of(index, publicMain))).doesNotThrowAnyException();
        assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(
                Enums.RequestMode.www, List.of(index, protectedMain)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class)
                .hasMessageContaining("Public www bundle files must be public");
        assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(
                Enums.RequestMode.www, List.of(index, publicProtectedPath)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class)
                .hasMessageContaining("one public main-*.mjs and no launcher or /-main.mjs");
        assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(
                Enums.RequestMode.www, List.of(index, publicMain, publicLauncher)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class)
                .hasMessageContaining("one public main-*.mjs and no launcher or /-main.mjs");
        assertThatCode(() -> ControllerDeploy.validateBundlePolicy(
                Enums.RequestMode.corp, List.of(index, protectedMain))).doesNotThrowAnyException();
        assertThatThrownBy(() -> ControllerDeploy.validateBundlePolicy(
                Enums.RequestMode.corp, List.of(index, publicMain)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class)
                .hasMessageContaining("Authenticated bundle must contain one secret /-main.mjs");
    }

    @Test void deploymentThroughAnotherProcessChangesSameNamedFileWithoutNotification() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            assertThat(f.request("GET", "/video.mp4", null, null, true).getContentAsString()).isEqualTo("0123456789");
            f.bundle = UUID.randomUUID();
            f.bytes = "new-content".getBytes();
            var fresh = f.request("GET", "/video.mp4", null, null, true);
            assertThat(fresh.getContentAsString()).isEqualTo("new-content");
            assertThat(f.byteReads).isEqualTo(2);
            try (var paths = java.nio.file.Files.walk(directory.resolve("5000/4210"))) {
                assertThat(paths.filter(p -> p.toString().endsWith(".cache")).toList())
                        .hasSize(1).allMatch(p -> p.toString().contains(f.bundle.toString()));
            }
        }
    }

    @Test void unavailableRdsNeverFallsBackToWarmCache() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.request("GET", "/video.mp4", null, null, true);
            when(f.dataSource.getConnection()).thenThrow(new SQLException("RDS unavailable"));
            assertThatThrownBy(() -> f.request("GET", "/video.mp4", null, null, true)).isInstanceOf(DataAccessException.class);
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void missingActiveFileNeverFallsBackToWarmCache() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.request("GET", "/video.mp4", null, null, true);
            f.exists = false;
            var response = f.request("GET", "/video.mp4", null, null, true);
            assertThat(response.getStatus()).isEqualTo(404);
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void insufficientCacheSpaceUsesDirectDatabaseRange() throws Exception {
        try (var f = new Fixture(directory, 1)) {
            var response = f.request("GET", "/video.mp4", "bytes=2-5", null, false);
            assertThat(response.getStatus()).isEqualTo(206);
            assertThat(response.getContentAsString()).isEqualTo("2345");
            assertThat(f.byteReads).isEqualTo(1);
            assertThat(f.lastChunkLength).isEqualTo(4);
        }
    }

    @Test void spaFallbackAndAuthHtmlKeepTheirExistingHeaders() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.name = "/index.html";
            f.point.setRequestMode(Enums.RequestMode.auth);
            var response = f.request("GET", "/home", null, null, true);
            assertThat(response.getStatus()).isEqualTo(200);
            assertThat(response.getHeader("Cache-Control")).isEqualTo("private, no-cache");
            assertThat(response.getHeader("Content-Encoding")).isEqualTo("gzip");
            assertThat(f.byteReads).isEqualTo(1);
        }
    }

    @Test void bareApplicationRootPrefersTheOptionalLandingPageAndKeepsSpaFallback() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            f.name = "/landing.html";
            for (var mode : List.of(Enums.RequestMode.corp, Enums.RequestMode.www)) {
                f.point.setRequestMode(mode);
                assertThat(f.request("GET", "/", null, null, true).getStatus()).isEqualTo(200);
                assertThat(f.candidatePath).isEqualTo("/landing.html");
                assertThat(f.allowSpaFallback).isTrue();
            }
            f.name = "/index.html";
            f.request("GET", "/home", null, null, true);
            assertThat(f.candidatePath).isEqualTo("/home");
            f.queryString = "token=1";
            f.request("GET", "/", null, null, true);
            assertThat(f.candidatePath).isEqualTo("/");
            f.queryString = null;
            f.point.setRequestMode(Enums.RequestMode.dba);
            f.request("HEAD", "/", null, null, true);
            assertThat(f.candidatePath).isEqualTo("/");
        }
    }

    @Test void onlyAttributionParametersKeepTheLandingPage() throws Exception {
        try (var f = new Fixture(directory, 100)) {
            for (var mode : List.of(Enums.RequestMode.corp, Enums.RequestMode.www)) {
                f.point.setRequestMode(mode);
                for (var query : List.of("ref=devhunt", "utm_source=mail&utm_medium=email",
                        "ref=a%26b&utm_campaign=launch&gclid=abc", "fbclid=x&msclkid=y")) {
                    f.queryString = query;
                    f.request("GET", "/", null, null, true);
                    assertThat(f.candidatePath).as(query).isEqualTo("/landing.html");
                    assertThat(f.allowSpaFallback).isTrue();
                }
            }
            for (var query : List.of("ref=devhunt&token=1", "mode=md&utm_source=mail",
                    "ref=x&by_user=a", "other=utm_source", "referrer=abc", "ref=x&custom")) {
                f.queryString = query;
                f.request("GET", "/", null, null, true);
                assertThat(f.candidatePath).as(query).isEqualTo("/");
            }
            f.queryString = "ref=devhunt";
            f.request("GET", "/home", null, null, true);
            assertThat(f.candidatePath).isEqualTo("/home");
            f.point.setRequestMode(Enums.RequestMode.dba);
            f.request("GET", "/", null, null, true);
            assertThat(f.candidatePath).isEqualTo("/");
        }
    }

    @Test void coldLargeFileUsesBoundedByteaChunks() throws Exception {
        try (var f = new Fixture(directory, 1_000_000)) {
            f.bytes = new byte[600_000];
            Arrays.fill(f.bytes, (byte) 42);
            assertThat(f.request("GET", "/video.mp4", null, null, true).getContentAsByteArray()).isEqualTo(f.bytes);
            assertThat(f.byteReads).isEqualTo(3);
            assertThat(f.lastChunkLength).isEqualTo(600_000 - 2 * 262144);
        }
    }

    private static final class Fixture implements AutoCloseable {
        final DeployedFileCache cache;
        final ConfigRoot filter = new ConfigRoot();
        final EntityRootEntryPoint point = new EntityRootEntryPoint();
        final DataSource dataSource = mock(DataSource.class);
        final Connection connection = mock(Connection.class);
        final MockedStatic<ConfigurationVersion> versions;
        UUID bundle = UUID.randomUUID();
        String requestUid = bundle.toString();
        String requestPgVersion = "1";
        String name = "/video.mp4";
        String candidatePath;
        boolean allowSpaFallback;
        String queryString;
        byte[] bytes = "0123456789".getBytes();
        boolean secret;
        boolean exists = true;
        boolean released;
        boolean unlocked;
        int metadataReads;
        int byteReads;
        int lastChunkLength;

        Fixture(Path directory, long limit) throws Exception {
            cache = new DeployedFileCache(directory.toString(), 5000, limit);
            var schema = mock(EntitySchema.class);
            when(schema.getId()).thenReturn("fixture_b");
            point.setId(4210);
            point.setSiteId((byte) 1);
            point.setDeleted(false);
            point.setSchema(schema);
            point.setRequestMode(Enums.RequestMode.www);
            point.setOrigin("https://fixture-b.example");
            var repo = mock(EntityRootEntryPointRepo.class);
            when(repo.findAllByDeletedFalseOrderById()).thenReturn(List.of(point));
            var context = mock(ConfigurableApplicationContext.class);
            when(context.getBean(EntityRootEntryPointRepo.class)).thenReturn(repo);
            var root = new App.RootAppCtxVO(List.of(point));
            filter.appCtx = mock(App.AppCtx.class);
            when(filter.appCtx.root()).thenReturn(root);
            filter.serverPort = 5000;
            filter.authSecret = "transport";
            filter.fileCache = cache;
            filter.jdbcTemplate = new JdbcTemplate(dataSource);
            filter.browserSessions = mock(BrowserSessionService.class);
            when(filter.browserSessions.requestOrigin(any(), eq(point), anyBoolean())).thenReturn("https://fixture-b.example");
            when(filter.browserSessions.cookieHash(any(), eq(point), anyBoolean(), anyString())).thenReturn("cookie-hash");
            when(filter.browserSessions.authenticate(any(Connection.class), eq(point), eq("cookie-hash"), eq("https://fixture-b.example")))
                    .thenReturn(UUID.randomUUID());
            when(dataSource.getConnection()).thenAnswer(invocation -> { released = false; unlocked = false; return connection; });
            doAnswer(invocation -> { released = true; return null; }).when(connection).close();
            versions = mockStatic(ConfigurationVersion.class);
            // JdbcTemplate supplies a close-suppressing Connection proxy to its callback.
            versions.when(() -> ConfigurationVersion.read(any(Connection.class), eq(4210), anyBoolean()))
                    .thenAnswer(invocation -> new ConfigurationVersion.State("1", "1", "1", bundle, invocation.getArgument(2)));
            versions.when(() -> ConfigurationVersion.unlock(any(Connection.class), eq("fixture_b")))
                    .thenAnswer(invocation -> { unlocked = true; return null; });
            when(connection.prepareStatement(anyString())).thenAnswer(invocation -> {
                String sql = invocation.getArgument(0);
                var statement = mock(PreparedStatement.class);
                var parameters = new HashMap<Integer, Object>();
                doAnswer(call -> { parameters.put(call.getArgument(0), call.getArgument(1)); return null; }).when(statement).setInt(anyInt(), anyInt());
                doAnswer(call -> { parameters.put(call.getArgument(0), call.getArgument(1)); return null; }).when(statement).setString(anyInt(), anyString());
                doAnswer(call -> { parameters.put(call.getArgument(0), call.getArgument(1)); return null; }).when(statement).setBoolean(anyInt(), anyBoolean());
                when(statement.executeQuery()).thenAnswer(call -> {
                    var result = mock(ResultSet.class);
                    if (sql.contains("select f.name")) {
                        candidatePath = (String) parameters.get(2);
                        allowSpaFallback = Boolean.TRUE.equals(parameters.get(3));
                        assertThat(sql).doesNotContain("f.data");
                        metadataReads++;
                        when(result.next()).thenReturn(exists, false);
                        when(result.getString(1)).thenReturn(name);
                        when(result.getBoolean(2)).thenReturn(secret);
                        when(result.getLong(3)).thenReturn((long) bytes.length);
                        when(result.getObject(4, UUID.class)).thenReturn(bundle);
                        when(result.getString(5)).thenReturn(hash());
                    } else {
                        assertThat(sql).contains("substring(data from ? for ?)");
                        byteReads++;
                        int offset = (Integer) parameters.get(1) - 1;
                        lastChunkLength = (Integer) parameters.get(2);
                        assertThat(lastChunkLength).isLessThanOrEqualTo(262144);
                        when(result.next()).thenReturn(true, false);
                        when(result.getBytes(1)).thenReturn(Arrays.copyOfRange(bytes, offset, offset + lastChunkLength));
                    }
                    return result;
                });
                return statement;
            });
        }

        String hash() throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }

        MockHttpServletResponse request(String method, String path, String range, String ifRange, boolean expectReleased) throws Exception {
            var request = new MockHttpServletRequest(method, path);
            request.setServletPath(path);
            request.setQueryString(queryString);
            request.setLocalPort(5000);
            request.addHeader("X-Secret", "transport");
            request.addHeader("X-R1-Origin", "https://fixture-b.example");
            if (requestUid != null) request.setParameter("uid", requestUid);
            request.setParameter("pg_version", requestPgVersion);
            request.setParameter("deploy_version", "1");
            if (range != null) request.addHeader("Range", range);
            if (ifRange != null) request.addHeader("If-Range", ifRange);
            var response = new MockHttpServletResponse() {
                @Override public ServletOutputStream getOutputStream() {
                    var output = super.getOutputStream();
                    return new ServletOutputStream() {
                        @Override public boolean isReady() { return true; }
                        @Override public void setWriteListener(WriteListener listener) {}
                        @Override public void write(int value) throws IOException {
                            assertThat(released).isEqualTo(expectReleased);
                            assertThat(unlocked).isEqualTo(expectReleased);
                            output.write(value);
                        }
                        @Override public void write(byte[] bytes, int offset, int length) throws IOException {
                            assertThat(released).isEqualTo(expectReleased);
                            assertThat(unlocked).isEqualTo(expectReleased);
                            output.write(bytes, offset, length);
                        }
                    };
                }
            };
            filter.doFilter(request, response, new MockFilterChain());
            return response;
        }

        @Override public void close() { versions.close(); cache.close(); }
    }
}
