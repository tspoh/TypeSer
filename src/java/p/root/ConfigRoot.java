package p.root;

import jakarta.servlet.FilterChain;
import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.apache.catalina.connector.Connector;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ValveBase;
import org.apache.tomcat.util.http.parser.Host;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ConnectionCallback;
import p.App;
import p.dev.LauncherAdmission;
import p.dev.LauncherLifecycle;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;
import java.sql.Connection;
import java.sql.SQLException;

@Configuration
@Slf4j
@Order(0)
public class ConfigRoot implements jakarta.servlet.Filter {
    @Value("${server.port}")
    int serverPort;

    @Value("${auth.aws-secret:}")
    String authSecret;

    @Autowired
    App.AppCtx appCtx;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Autowired
    DeployedFileCache fileCache;

    @Autowired
    BrowserSessionService browserSessions;

    @Autowired
    Environment environment;

    @Autowired(required = false)
    LauncherLifecycle launcherLifecycle;

    static final String MCP_DISABLED_HTML =
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>MCP disabled</title></head>"
                    + "<body><main><p role=\"alert\">MCP is disabled for this project.</p></main></body></html>\n";

    private volatile java.util.Set<Integer> disabledMcpEntryPoints;

    private boolean isDisabledMcpEntryPoint(EntityRootEntryPoint entryPoint) {
        if (environment == null || entryPoint == null || entryPoint.getId() == null || entryPoint.getId() == 0) return false;
        var ids = disabledMcpEntryPoints;
        if (ids == null) {
            ids = ApplicationRegistry.disabledMcpEntryPointIds(environment);
            disabledMcpEntryPoints = ids;
        }
        return ids.contains(entryPoint.getId());
    }

    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> tomcatCustomizer() {

        return factory -> {
            if (serverPort < 1 || serverPort > 65535) throw new IllegalStateException("Invalid ROOT port");
            factory.addEngineValves(invalidHostValve());
            if (!authSecret.isBlank()) return;
            var usedPorts = new HashSet<Integer>();
            var allPorts = new HashSet<Integer>();
            allPorts.add(serverPort);
            for (var point : appCtx.root().entryPoints()) {
                if (point.getId() != 0 && !allPorts.add(point.getId())) throw new IllegalStateException("Duplicate local port " + point.getId());
                for (var port : point.javaPorts()) {
                    if (!allPorts.add(port)) throw new IllegalStateException("Duplicate local port " + port);
                    usedPorts.add(port);
                }
            }
            var address = environment.getProperty("server.address");
            usedPorts.forEach(port -> {
                Connector connector = new Connector(factory.getProtocol());
                connector.setPort(port);
                // Boot applies server.address only to its main connector; mirror the same setting explicitly.
                if (address != null && !connector.setProperty("address", address)) {
                    throw new IllegalStateException("Cannot set application connector address " + address);
                }
                factory.addAdditionalConnectors(connector);
            });
        };
    }

    ValveBase invalidHostValve() {
        return new ValveBase(true) {
            @Override
            public void invoke(Request request, Response response) throws IOException, ServletException {
                // The connector has already rejected Host before the servlet/filter pipeline.
                if (response.getStatus() == HttpServletResponse.SC_BAD_REQUEST
                        && request.getAttribute(RequestDispatcher.ERROR_EXCEPTION) instanceof IllegalArgumentException error
                        && Arrays.stream(error.getStackTrace()).anyMatch(frame ->
                        frame.getClassName().equals(Host.class.getName()) && frame.getMethodName().equals("parse"))) {
                    response.setStatus(HttpServletResponse.SC_NOT_FOUND);
                    response.setErrorReported();
                    response.setContentType("text/plain; charset=UTF-8");
                    response.getWriter().write("404/3");
                    log.info("404/3 - INVALID HOST: port {} host {} {}", request.getLocalPort(),
                            request.getHeader("Host"), request.getRequestURI());
                    return;
                }
                getNext().invoke(request, response);
            }
        };
    }

    @Override
    public void doFilter(ServletRequest servletRequest, ServletResponse servletResponse, FilterChain filterChain) throws IOException, ServletException {
        if (launcherLifecycle == null) {
            doAdmittedFilter(servletRequest, servletResponse, filterChain);
            return;
        }
        LauncherAdmission.Lease work;
        try { work = launcherLifecycle.enter(); }
        catch (LauncherAdmission.Closed closed) {
            ((HttpServletResponse) servletResponse).sendError(HttpServletResponse.SC_SERVICE_UNAVAILABLE, "Managed host is stopping");
            return;
        }
        try { doAdmittedFilter(servletRequest, servletResponse, filterChain); }
        finally {
            try {
                if (servletRequest.isAsyncStarted()) launcherLifecycle.holdAsync(servletRequest.getAsyncContext(), work);
                else work.close();
            } catch (IllegalStateException completed) { work.close(); }
        }
    }

    private void doAdmittedFilter(ServletRequest servletRequest, ServletResponse servletResponse, FilterChain filterChain) throws IOException, ServletException {
        if (servletRequest instanceof HttpServletRequest req && servletResponse instanceof HttpServletResponse res) {
            // The exact read-only health route is public even on the container connector.
            if ((req.getRequestURI().equals("/api/health-status")
                    || req.getRequestURI().equals("/api/pg-status")
                    && environment.acceptsProfiles(Profiles.of("!prod & !qa & (dev | local_prod | local_qa)")))
                    && (req.getMethod().equals("GET") || req.getMethod().equals("HEAD"))) {
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("Access-Control-Allow-Origin", "*");
                filterChain.doFilter(req, res);
                return;
            }
            var protectedOrigin = !authSecret.isBlank();
            if (protectedOrigin && !authSecret.equals(req.getHeader("X-Secret"))) {
                res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                res.setContentType("text/html; charset=UTF-8");
                res.getWriter().write("401/1");
                log.info("401/1 - MISSING SECRET");
                return;
            }
            var port = req.getLocalPort();
            req.setAttribute("trustedCloudFront", protectedOrigin);
            // Protected mode trusts X-R1-Origin only after X-Secret has passed. Local mode preserves port routing.
            var entryPoint = EntryPointRouting.resolve(appCtx.root().entryPoints(), protectedOrigin, port,
                    req.getHeader("X-R1-Origin"), serverPort);

            var requestURI = req.getRequestURI();
            if (entryPoint == null) {
                res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                res.setContentType("text/html; charset=UTF-8");
                res.getWriter().write("401/2");
                log.info("401/2 - MISSING ENTRY POINT: port {} origin {} {}", port,
                        protectedOrigin ? req.getHeader("X-R1-Origin") : "<port-routing>", requestURI);
                return;
            }
            var proxyPort = protectedOrigin ? null : entryPoint.proxyPort(port);
            var productionRuntime = proxyPort == null && entryPoint.getId() != 0
                    && entryPoint.getRequestMode() != Enums.RequestMode.dba && entryPoint.getRequestMode() != Enums.RequestMode.auth;
            req.setAttribute("productionRuntime", productionRuntime);

            var pathSegments = requestURI.split("/");
            var seg1 = pathSegments.length < 2 ? "" : pathSegments[1];
            if ("actuator".equals(seg1) && protectedOrigin) {
                res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                return;
            }
            if ("api".equals(seg1) || "actuator".equals(seg1) || ".well-known".equals(seg1)) {
                req.setAttribute("entryPoint", entryPoint);
                var serverSecure = protectedOrigin || req.isSecure();
                req.setAttribute("isServerSecure", serverSecure);
                try {
                    if (requestURI.startsWith("/api/runtime/") || requestURI.startsWith("/api/dba/")
                            || requestURI.equals("/api/auth/init") || requestURI.equals("/api/auth/logout")) {
                        if (requestURI.startsWith("/api/auth/")) res.setHeader("Cache-Control", "no-store");
                        var browserOrigin = browserSessions.requireTrustedOrigin(req, entryPoint);
                        req.setAttribute("browserOrigin", browserOrigin);
                        req.setAttribute("browserCookieHash", browserSessions.cookieHash(
                                req, entryPoint, serverSecure, browserOrigin));
                    } else if (requestURI.startsWith("/api/blob/")) {
                        var browserOrigin = browserSessions.requestOrigin(req, entryPoint, protectedOrigin);
                        req.setAttribute("browserOrigin", browserOrigin);
                        req.setAttribute("browserCookieHash", browserSessions.cookieHash(
                                req, entryPoint, serverSecure, browserOrigin));
                    } else if (requestURI.startsWith("/api/dev/") && req.getHeader("Origin") != null) {
                        var browserOrigin = browserSessions.requireTrustedOrigin(req, entryPoint);
                        var cookieHash = browserSessions.cookieHash(req, entryPoint, serverSecure, browserOrigin);
                        if (browserSessions.authenticate(entryPoint, cookieHash, browserOrigin) == null) {
                            res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                            res.setHeader("Cache-Control", "no-store");
                            return;
                        }
                    }
                } catch (Errors.ErrorCritical error) {
                    if (error.errorCode != Errors.ErrorCode.WRONG_CORE_SITE_API) throw error;
                    res.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    res.setHeader("Cache-Control", "no-store");
                    return;
                }
                filterChain.doFilter(servletRequest, servletResponse);
                return;
            }
            if (entryPoint.getId() == 0) {
                req.setAttribute("entryPoint", entryPoint);
                filterChain.doFilter(servletRequest, servletResponse);
                return;
            }
            if (!req.getMethod().equals("GET") && !req.getMethod().equals("HEAD")) {
                res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                res.setContentType("text/html; charset=UTF-8");
                res.getWriter().write("401/3");
                log.info("401/3 - port {} {}", port, requestURI);
                return;
            }
            if (isDisabledMcpEntryPoint(entryPoint)) {
                res.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
                res.setHeader("Cache-Control", "no-store");
                res.setContentType("text/html; charset=UTF-8");
                if (!"HEAD".equalsIgnoreCase(req.getMethod())) {
                    res.getWriter().write(MCP_DISABLED_HTML);
                }
                return;
            }
            if (proxyPort != null) {
                String targetUrl = "http://localhost:" + proxyPort + requestURI;
                if (req.getQueryString() != null) {
                    targetUrl += "?" + req.getQueryString();
                }
                HttpURLConnection conn = openLocalProxyConnection(new URL(targetUrl));
                conn.setConnectTimeout(10_000);
                conn.setReadTimeout(30_000);
                conn.setRequestMethod(req.getMethod());
                req.getHeaderNames().asIterator().forEachRemaining(name -> {
                    conn.setRequestProperty(name, req.getHeader(name));
                });
                int upstreamStatus = conn.getResponseCode();
                res.setStatus(upstreamStatus);
                var rewriteViteClient = requestURI.equals("/@vite/client") && upstreamStatus < 400;
                conn.getHeaderFields().forEach((key, values) -> {
                    if (key != null && !(rewriteViteClient && (key.equalsIgnoreCase("Content-Length")
                            || key.equalsIgnoreCase("Transfer-Encoding")))) {
                        values.forEach(value -> res.addHeader(key, value));
                    }
                });
                InputStream upstreamStream = upstreamStatus >= 400
                        ? conn.getErrorStream()
                        : conn.getInputStream();
                if (upstreamStream == null) return;
                try (InputStream is = upstreamStream) {
                    if (rewriteViteClient) {
                        var content = new String(is.readAllBytes(), StandardCharsets.UTF_8);
                        content = content.replace("const hmrPort = null;", "const hmrPort = " + proxyPort + ";");
                        var bytes = content.getBytes(StandardCharsets.UTF_8);
                        res.setCharacterEncoding(StandardCharsets.UTF_8);
                        res.setContentLength(bytes.length);
                        res.getOutputStream().write(bytes);
                    } else {
                        try (OutputStream os = res.getOutputStream()) {
                            is.transferTo(os);
                        }
                    }
                }

                return;
            }
            // The existing SPA fallback supplies index.html for sites without a static front page.
            var mode = entryPoint.getRequestMode();
            var staticHome = (mode == Enums.RequestMode.corp || mode == Enums.RequestMode.www)
                    && requestURI.equals("/") && isLandingQuery(req.getQueryString());
            if (!serveDeployedFile(entryPoint, staticHome ? "/landing.html" : requestURI, req, res, protectedOrigin)) {
                res.setStatus(HttpServletResponse.SC_NOT_FOUND);
                res.setContentType("text/html; charset=UTF-8");
                res.getWriter().write("404/1");
                log.info("404/1 - port {} origin {} {}", port,
                        protectedOrigin ? req.getHeader("X-R1-Origin") : "http://localhost:" + port, requestURI);
            }


        } else {
            throw new RuntimeException("HttpServletRequest expected");
        }


    }

    HttpURLConnection openLocalProxyConnection(URL target) throws IOException {
        return (HttpURLConnection) target.openConnection();
    }

    private static boolean isLandingQuery(String query) {
        if (query == null || query.isEmpty()) return true;
        // Leave any application parameter (including mixed links) to the SPA.
        for (String parameter : query.split("&")) {
            if (parameter.isEmpty()) continue;
            int separator = parameter.indexOf('=');
            String name = separator < 0 ? parameter : parameter.substring(0, separator);
            if (!name.startsWith("utm_") && !name.equals("ref") && !name.equals("gclid")
                    && !name.equals("fbclid") && !name.equals("msclkid")) return false;
        }
        return true;
    }

    private boolean serveDeployedFile(EntityRootEntryPoint entryPoint, String requestedPath,
                                      HttpServletRequest req, HttpServletResponse res,
                                      boolean protectedOrigin) throws IOException {
        // SPA routes cannot contain a dot in their last nonempty path segment.
        var routePath = req.getServletPath().replaceAll("/+$", "");
        var allowSpaFallback = !routePath.substring(routePath.lastIndexOf('/') + 1).contains(".");
        var cached = new DeployedFileCache.Lease[1];
        var selectedRange = new ByteRange[1];
        try {
            var found = jdbcTemplate.execute((ConnectionCallback<Boolean>) connection -> {
                entryPoint.getSchema().select(connection);
                ConfigurationVersion.lock(connection, entryPoint.getSchema().getId());
                try {
                    var publication = ConfigurationVersion.read(connection, entryPoint.getId(), Boolean.TRUE.equals(req.getAttribute("productionRuntime")));
                    res.setHeader("X-Configuration-Version", publication.header());
                    if (requestedPath.equals("/-main.mjs") && !publication.accepts(req.getParameter("pg_version"), req.getParameter("deploy_version"))) {
                        res.setStatus(HttpServletResponse.SC_CONFLICT);
                        res.setHeader("Cache-Control", "no-store");
                        return true;
                    }
                    try (var statement = connection.prepareStatement("""
                            select f.name, f.secret, f.size, p.secret, f.sha256
                            from app.entity_root_entry_point p
                            join app.entity_root_entry_point_file f on f.entry_point_id = p.id and f.bundle_id = p.secret
                            where p.id = ? and (f.name = ? or (? and f.name = '/index.html'))
                            order by case when f.name = ? then 0 else 1 end
                            limit 1
                            """)) {
                        statement.setInt(1, entryPoint.getId());
                        statement.setString(2, requestedPath);
                        statement.setBoolean(3, allowSpaFallback);
                        statement.setString(4, requestedPath);
                        try (var result = statement.executeQuery()) {
                            if (!result.next()) return false;
                            var bundleId = result.getObject(4, UUID.class);
                            fileCache.observeBundle(entryPoint.getId(), bundleId);
                            var storedPath = result.getString(1);
                            var isSecret = result.getBoolean(2);
                            if (isSecret) {
                                var serverSecure = protectedOrigin || req.isSecure();
                                var browserOrigin = browserSessions.requestOrigin(req, entryPoint, protectedOrigin);
                                var cookieHash = browserSessions.cookieHash(
                                        req, entryPoint, serverSecure, browserOrigin);
                                if (browserSessions.authenticate(connection, entryPoint, cookieHash, browserOrigin) == null) {
                                    res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                                    res.setHeader("Cache-Control", "no-store");
                                    return true;
                                }
                            }
                            if (isSecret && "/-main.mjs".equals(storedPath) && !Objects.equals(req.getParameter("uid"), bundleId.toString())) {
                                res.setStatus(HttpServletResponse.SC_NOT_FOUND);
                                res.setContentType("text/html; charset=UTF-8");
                                try {
                                    res.getWriter().write("404/2");
                                } catch (IOException error) {
                                    throw new UncheckedIOException(error);
                                }
                                log.info("404/2 - port {} {}", req.getLocalPort(), storedPath);
                                return true;
                            }

                            // Public www files are already accessible without a session. Allow other sites
                            // to fetch data assets from their shared origin without exposing credentials.
                            if (!isSecret && entryPoint.getRequestMode() == Enums.RequestMode.www) {
                                res.setHeader("Access-Control-Allow-Origin", "*");
                            }

                            var dotLastIndex = storedPath.lastIndexOf('.');
                            var fileExt = dotLastIndex < 0 ? null : storedPath.substring(dotLastIndex + 1);
                            var isHtml = "html".equals(fileExt);
                            var isJs = "js".equals(fileExt) || "mjs".equals(fileExt);
                            var isCss = "css".equals(fileExt);
                            var mediaType = "webmanifest".equals(fileExt) ? MediaType.parseMediaType("application/manifest+json") : MediaTypeFactory
                                    .getMediaType("1." + fileExt)
                                    .orElse(MediaType.APPLICATION_OCTET_STREAM);
                            if (isSecret) {
                                res.setHeader("Cache-Control", "private, no-cache");
                            } else if (isHtml) {
                                res.setHeader("Cache-Control", "private, no-cache");
                            } else {
                                res.setHeader("Cache-Control", "public, max-age=2592000");
                            }
                            var size = result.getLong(3);
                            var etag = "\"" + result.getString(5) + "\"";
                            res.setHeader("ETag", etag);
                            res.setHeader("Accept-Ranges", "bytes");
                            if (isJs) res.setHeader("X-Content-Type-Options", "nosniff");
                            if (isJs || isHtml || isCss) {
                                // AI: Contract with src/vite-config.ts: JS/HTML/CSS bytes are gzipped during deploy.
                                res.setHeader("Content-Encoding", "gzip");
                                res.setHeader("Vary", "Accept-Encoding");
                            }
                            res.setContentType(mediaType.toString());
                            res.setCharacterEncoding(StandardCharsets.UTF_8);
                            long start = 0;
                            long end = size - 1;
                            var rangeHeader = req.getHeader("Range");
                            var ifRange = req.getHeader("If-Range");
                            if ("GET".equals(req.getMethod()) && rangeHeader != null
                                    && (ifRange == null || etag.equals(ifRange))) {
                                try {
                                    var range = parseRange(rangeHeader, size);
                                    start = range.start();
                                    end = range.end();
                                    res.setStatus(HttpServletResponse.SC_PARTIAL_CONTENT);
                                    res.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
                                } catch (IllegalArgumentException error) {
                                    res.setStatus(HttpServletResponse.SC_REQUESTED_RANGE_NOT_SATISFIABLE);
                                    res.setHeader("Cache-Control", "no-store");
                                    res.setHeader("Content-Range", "bytes */" + size);
                                    return true;
                                }
                            } else {
                                res.setStatus(HttpServletResponse.SC_OK);
                            }
                            var responseLength = end - start + 1;
                            res.setContentLengthLong(responseLength);
                            if ("HEAD".equals(req.getMethod())) return true;
                            selectedRange[0] = new ByteRange(start, end);
                            cached[0] = fileCache.acquire(entryPoint.getId(), bundleId, storedPath, size, result.getString(5),
                                    output -> writeDeployedBytes(connection, entryPoint.getId(), bundleId, storedPath, 0, size, output));
                            if (cached[0] == null) {
                                // Disk unavailable/full: preserve the original direct-DB path, with bounded bytea reads.
                                try {
                                    writeDeployedBytes(connection, entryPoint.getId(), bundleId, storedPath,
                                            start, responseLength, res.getOutputStream());
                                } catch (IOException error) { throw new UncheckedIOException(error); }
                            }
                            return true;
                        }
                    }
                } finally { ConfigurationVersion.unlock(connection, entryPoint.getSchema().getId()); }
            });
            // JDBC connection and publication lock have been released before a cached response is streamed.
            if (cached[0] != null) cached[0].transferTo(res.getOutputStream(),
                    selectedRange[0].start(), selectedRange[0].end() - selectedRange[0].start() + 1);
            return Boolean.TRUE.equals(found);
        } catch (UncheckedIOException error) {
            throw error.getCause();
        } finally {
            if (cached[0] != null) cached[0].close();
        }
    }

    private static void writeDeployedBytes(Connection connection, int entryPointId, UUID bundleId, String name,
                                           long start, long length, OutputStream output) throws SQLException, IOException {
        // pgJDBC materializes a selected bytea; substring bounds heap use even for a large video.
        try (var statement = connection.prepareStatement("""
                select substring(data from ? for ?) from app.entity_root_entry_point_file
                where entry_point_id = ? and bundle_id = ? and name = ?
                """)) {
            statement.setInt(3, entryPointId);
            statement.setObject(4, bundleId);
            statement.setString(5, name);
            for (long offset = start, remaining = length; remaining > 0;) {
                var count = (int) Math.min(262144, remaining);
                statement.setInt(1, Math.toIntExact(offset + 1));
                statement.setInt(2, count);
                try (var result = statement.executeQuery()) {
                    if (!result.next()) throw new SQLException("Deployed file disappeared during a locked read");
                    var bytes = result.getBytes(1);
                    if (bytes == null || bytes.length != count) throw new SQLException("Incomplete deployed file range");
                    output.write(bytes);
                }
                offset += count;
                remaining -= count;
            }
        }
    }

    static ByteRange parseRange(String header, long size) {
        if (size <= 0 || header == null || !header.matches("bytes=[0-9]*-[0-9]*")) {
            throw new IllegalArgumentException("Invalid byte range");
        }
        var bounds = header.substring(6).split("-", -1);
        long start;
        long end = size - 1;
        if (bounds[0].isEmpty()) {
            if (bounds[1].isEmpty()) throw new IllegalArgumentException("Empty byte range");
            var suffix = Long.parseLong(bounds[1]);
            if (suffix <= 0) throw new IllegalArgumentException("Invalid byte range suffix");
            start = Math.max(0L, size - suffix);
        } else {
            start = Long.parseLong(bounds[0]);
            if (!bounds[1].isEmpty()) end = Math.min(end, Long.parseLong(bounds[1]));
        }
        if (start > end || start >= size) throw new IllegalArgumentException("Unsatisfiable byte range");
        return new ByteRange(start, end);
    }

    record ByteRange(long start, long end) {}

}
