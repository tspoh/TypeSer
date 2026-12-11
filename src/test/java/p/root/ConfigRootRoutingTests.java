package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.context.ConfigurableApplicationContext;
import p.App;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;

class ConfigRootRoutingTests {
    @Test
    void localProxySetsTimeoutsBeforeIoAndPreservesGetHeadQueryAndHeaders() throws Exception {
        for (var method : List.of("GET", "HEAD")) {
            var connection = mock(java.net.HttpURLConnection.class);
            var bytes = method.equals("GET") ? "Ответ € →".getBytes(java.nio.charset.StandardCharsets.UTF_8) : new byte[0];
            var body = org.mockito.Mockito.spy(new java.io.ByteArrayInputStream(bytes));
            when(connection.getResponseCode()).thenReturn(206);
            when(connection.getHeaderFields()).thenReturn(java.util.Map.of("Content-Type", List.of("text/plain; charset=UTF-8"),
                    "X-Upstream", List.of("one", "two")));
            when(connection.getInputStream()).thenReturn(body);
            var filter = localProxy(connection);
            var request = new MockHttpServletRequest(method, "/src/entry.ts");
            request.setLocalPort(5211);
            request.setQueryString("word=%D0%AF&raw=a%2Bb&empty=");
            request.addHeader("X-Probe", "preserved");
            var response = new MockHttpServletResponse();
            var chain = new MockFilterChain();

            filter.doFilter(request, response, chain);

            var target = org.mockito.ArgumentCaptor.forClass(java.net.URL.class);
            org.mockito.Mockito.verify(filter).openLocalProxyConnection(target.capture());
            assertThat(target.getValue().toExternalForm()).isEqualTo("http://localhost:5210/src/entry.ts?word=%D0%AF&raw=a%2Bb&empty=");
            var order = org.mockito.Mockito.inOrder(connection, body);
            order.verify(connection).setConnectTimeout(10_000);
            order.verify(connection).setReadTimeout(30_000);
            order.verify(connection).setRequestMethod(method);
            order.verify(connection).setRequestProperty("X-Probe", "preserved");
            order.verify(connection).getResponseCode();
            order.verify(connection).getInputStream();
            order.verify(body).transferTo(any(java.io.OutputStream.class));
            org.mockito.Mockito.verify(body).close();
            org.mockito.Mockito.verify(connection, org.mockito.Mockito.never()).getErrorStream();
            assertThat(response.getStatus()).isEqualTo(206);
            assertThat(response.getHeaders("X-Upstream")).containsExactly("one", "two");
            assertThat(response.getContentAsByteArray()).isEqualTo(bytes);
            assertThat(chain.getRequest()).isNull();
        }
    }

    @Test
    void localProxyPreservesUpstreamErrorStatusHeadersAndErrorBody() throws Exception {
        var connection = mock(java.net.HttpURLConnection.class);
        var bytes = "Ошибка upstream".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var body = org.mockito.Mockito.spy(new java.io.ByteArrayInputStream(bytes));
        when(connection.getResponseCode()).thenReturn(503);
        when(connection.getHeaderFields()).thenReturn(java.util.Map.of("Retry-After", List.of("7")));
        when(connection.getErrorStream()).thenReturn(body);
        var filter = localProxy(connection);
        var request = new MockHttpServletRequest("GET", "/module.js");
        request.setLocalPort(5211);
        var response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        var order = org.mockito.Mockito.inOrder(connection, body);
        order.verify(connection).setConnectTimeout(10_000);
        order.verify(connection).setReadTimeout(30_000);
        order.verify(connection).getResponseCode();
        order.verify(connection).getErrorStream();
        order.verify(body).transferTo(any(java.io.OutputStream.class));
        org.mockito.Mockito.verify(body).close();
        org.mockito.Mockito.verify(connection, org.mockito.Mockito.never()).getInputStream();
        org.mockito.Mockito.verify(filter).openLocalProxyConnection(any(java.net.URL.class));
        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getHeader("Retry-After")).isEqualTo("7");
        assertThat(response.getContentAsByteArray()).isEqualTo(bytes);
    }

    @Test
    void localProxyMockPreservesUtf8AndHmrRewriteWithFixedOrChunkedHeaders() throws Exception {
        for (var lengthHeader : List.of("Content-Length", "Transfer-Encoding")) {
            var connection = mock(java.net.HttpURLConnection.class);
            var content = "// Кириллица, € and →\nconst hmrPort = null;\n";
            var body = org.mockito.Mockito.spy(new java.io.ByteArrayInputStream(content.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
            var headers = new java.util.LinkedHashMap<String, List<String>>();
            headers.put(null, List.of("HTTP/1.1 200 OK"));
            headers.put("Content-Type", List.of("text/javascript"));
            headers.put(lengthHeader, List.of(lengthHeader.equals("Content-Length") ? "999" : "chunked"));
            when(connection.getResponseCode()).thenReturn(200);
            when(connection.getHeaderFields()).thenReturn(headers);
            when(connection.getInputStream()).thenReturn(body);
            var filter = localProxy(connection);
            var request = new MockHttpServletRequest("GET", "/@vite/client");
            request.setLocalPort(5211);
            var response = new MockHttpServletResponse();

            filter.doFilter(request, response, new MockFilterChain());

            var expected = content.replace("const hmrPort = null;", "const hmrPort = 5210;")
                    .getBytes(java.nio.charset.StandardCharsets.UTF_8);
            var order = org.mockito.Mockito.inOrder(connection, body);
            order.verify(connection).setConnectTimeout(10_000);
            order.verify(connection).setReadTimeout(30_000);
            order.verify(connection).getResponseCode();
            order.verify(connection).getInputStream();
            order.verify(body).readAllBytes();
            org.mockito.Mockito.verify(body).close();
            assertThat(response.getStatus()).isEqualTo(200);
            assertThat(response.getCharacterEncoding()).isEqualTo("UTF-8");
            assertThat(response.getContentAsByteArray()).isEqualTo(expected);
            assertThat(response.getHeader("Content-Type")).isEqualTo("text/javascript;charset=UTF-8");
            assertThat(response.getHeader("Content-Length")).isEqualTo(Integer.toString(expected.length));
            assertThat(response.getHeader("Transfer-Encoding")).isNull();
        }
    }

    @Test
    void localProxyDoesNotInventBodyWhenUpstreamErrorStreamIsAbsent() throws Exception {
        var connection = mock(java.net.HttpURLConnection.class);
        when(connection.getResponseCode()).thenReturn(404);
        when(connection.getHeaderFields()).thenReturn(java.util.Map.of());
        var filter = localProxy(connection);
        var request = new MockHttpServletRequest("HEAD", "/missing.js");
        request.setLocalPort(5211);
        var response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(404);
        assertThat(response.getContentAsByteArray()).isEmpty();
        org.mockito.Mockito.verify(connection).getErrorStream();
        org.mockito.Mockito.verify(connection, org.mockito.Mockito.never()).getInputStream();
        org.mockito.Mockito.verify(filter).openLocalProxyConnection(any(java.net.URL.class));
    }

    @Test
    void localProxyPropagatesConnectAndResponseTimeoutFailuresWithoutRetry() throws Exception {
        for (var failure : List.of(new java.net.ConnectException("fixture connect failed"),
                new java.net.SocketTimeoutException("fixture response wait timed out"))) {
            var connection = mock(java.net.HttpURLConnection.class);
            when(connection.getResponseCode()).thenThrow(failure);
            var filter = localProxy(connection);
            var request = new MockHttpServletRequest("GET", "/module.js");
            request.setLocalPort(5211);

            assertThatThrownBy(() -> filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain()))
                    .isSameAs(failure);

            var order = org.mockito.Mockito.inOrder(connection);
            order.verify(connection).setConnectTimeout(10_000);
            order.verify(connection).setReadTimeout(30_000);
            order.verify(connection).getResponseCode();
            org.mockito.Mockito.verify(filter).openLocalProxyConnection(any(java.net.URL.class));
            org.mockito.Mockito.verify(connection).getResponseCode();
            org.mockito.Mockito.verify(connection, org.mockito.Mockito.never()).getInputStream();
            org.mockito.Mockito.verify(connection, org.mockito.Mockito.never()).getErrorStream();
        }
    }

    @Test
    void localProxyPropagatesBodyReadFailuresAndClosesStreamWithoutRetry() throws Exception {
        for (var path : List.of("/module.js", "/@vite/client", "/upstream-error.js")) {
            var connection = mock(java.net.HttpURLConnection.class);
            var body = mock(java.io.InputStream.class);
            var failure = new java.net.SocketTimeoutException("fixture body read timed out");
            boolean error = path.equals("/upstream-error.js");
            when(connection.getResponseCode()).thenReturn(error ? 502 : 200);
            when(connection.getHeaderFields()).thenReturn(java.util.Map.of());
            if (error) when(connection.getErrorStream()).thenReturn(body);
            else when(connection.getInputStream()).thenReturn(body);
            if (path.equals("/@vite/client")) when(body.readAllBytes()).thenThrow(failure);
            else when(body.transferTo(any(java.io.OutputStream.class))).thenThrow(failure);
            var filter = localProxy(connection);
            var request = new MockHttpServletRequest("GET", path);
            request.setLocalPort(5211);

            assertThatThrownBy(() -> filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain()))
                    .isSameAs(failure);

            var order = org.mockito.Mockito.inOrder(connection, body);
            order.verify(connection).setConnectTimeout(10_000);
            order.verify(connection).setReadTimeout(30_000);
            order.verify(connection).getResponseCode();
            if (error) order.verify(connection).getErrorStream();
            else order.verify(connection).getInputStream();
            if (path.equals("/@vite/client")) order.verify(body).readAllBytes();
            else order.verify(body).transferTo(any(java.io.OutputStream.class));
            org.mockito.Mockito.verify(body).close();
            org.mockito.Mockito.verify(filter).openLocalProxyConnection(any(java.net.URL.class));
            org.mockito.Mockito.verify(connection).getResponseCode();
        }
    }

    @Test
    void localProxyPropagatesConnectionOpeningFailureWithoutRetry() throws Exception {
        var connection = mock(java.net.HttpURLConnection.class);
        var filter = localProxy(connection);
        var failure = new java.io.IOException("fixture connection opener failed");
        org.mockito.Mockito.doThrow(failure).when(filter).openLocalProxyConnection(any(java.net.URL.class));
        var request = new MockHttpServletRequest("GET", "/module.js");
        request.setLocalPort(5211);

        assertThatThrownBy(() -> filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain()))
                .isSameAs(failure);

        org.mockito.Mockito.verify(filter).openLocalProxyConnection(any(java.net.URL.class));
        org.mockito.Mockito.verifyNoInteractions(connection);
    }

    private static ConfigRoot localProxy(java.net.HttpURLConnection connection) throws Exception {
        var filter = org.mockito.Mockito.spy(filter("", List.of(point(5210, null))));
        org.mockito.Mockito.doReturn(connection).when(filter).openLocalProxyConnection(any(java.net.URL.class));
        return filter;
    }

    @Test
    void viteClientProxyPreservesUtf8AndRecomputesLengthAfterHmrRewrite() throws Exception {
        var upstream = com.sun.net.httpserver.HttpServer.create(
                new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        var content = "// Кириллица, € and →\nconst hmrPort = null;\n";
        var originalBytes = content.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        upstream.createContext("/@vite/client", exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "text/javascript");
            var chunked = exchange.getRequestURI().getQuery() != null;
            exchange.sendResponseHeaders(200, chunked ? 0 : originalBytes.length);
            try (var body = exchange.getResponseBody()) {
                body.write(originalBytes);
            }
        });
        upstream.start();
        try {
            var port = upstream.getAddress().getPort();
            var point = mock(EntityRootEntryPoint.class);
            when(point.getId()).thenReturn(5110);
            when(point.javaPorts()).thenReturn(List.of(5111));
            when(point.proxyPort(5111)).thenReturn(port);
            when(point.getRequestMode()).thenReturn(Enums.RequestMode.www);
            var filter = filter("", List.of(point));
            for (var query : new String[]{null, "chunked"}) {
                var request = new MockHttpServletRequest("GET", "/@vite/client");
                request.setLocalPort(5111);
                request.setQueryString(query);
                var response = new MockHttpServletResponse();
                filter.doFilter(request, response, new MockFilterChain());
                var expected = content.replace("const hmrPort = null;", "const hmrPort = " + port + ";")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8);
                assertThat(response.getStatus()).isEqualTo(200);
                assertThat(response.getCharacterEncoding()).isEqualTo("UTF-8");
                assertThat(response.getContentAsByteArray()).isEqualTo(expected);
                assertThat(response.getHeader("Content-Length")).isEqualTo(Integer.toString(expected.length));
                assertThat(response.getHeader("Transfer-Encoding")).isNull();
            }
        } finally {
            upstream.stop(0);
        }
    }

    @Test
    void onlyExactHealthReadsBypassAllSecretsAndOriginRouting() throws Exception {
        var filter = filter("transport-secret", List.of());
        for (var method : new String[]{"GET", "HEAD"}) {
            var request = new MockHttpServletRequest(method, "/api/health-status");
            var response = new MockHttpServletResponse();
            var chain = new MockFilterChain();
            filter.doFilter(request, response, chain);
            assertThat(chain.getRequest()).isSameAs(request);
            assertThat(request.getAttribute("entryPoint")).isNull();
            assertThat(response.getHeader("Access-Control-Allow-Origin")).isEqualTo("*");
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
        }
        for (var path : new String[]{"/api/health-status/", "/api/health-status/other", "/api/root/deploy-js"}) {
            var response = new MockHttpServletResponse();
            var chain = new MockFilterChain();
            filter.doFilter(new MockHttpServletRequest("GET", path), response, chain);
            assertThat(response.getStatus()).isEqualTo(401);
            assertThat(chain.getRequest()).isNull();
        }
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();
        filter.doFilter(new MockHttpServletRequest("POST", "/api/health-status"), response, chain);
        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(chain.getRequest()).isNull();
        org.mockito.Mockito.verifyNoInteractions(filter.browserSessions);
    }

    @Test
    void mcpRoutesUseConfigurationTransportWithoutBrowserCookiesOnAnOrdinarySite() throws Exception {
        var point = point(4430, "https://qa-open-ai.fixture.example.test");
        point.setRequestMode(Enums.RequestMode.www); point.setSiteId((byte) 2);
        var filter = filter("transport-secret", List.of(point));
        for (var path : new String[]{"/api/runtime-mcp/open-ai", "/api/runtime-mcp/another_trigger", "/.well-known/any_configuration_metadata"}) {
            var request = request("transport-secret",point.getOrigin(),5020); request.setRequestURI(path);
            var response = new MockHttpServletResponse(); var chain = new MockFilterChain();
            filter.doFilter(request,response,chain);
            assertThat(chain.getRequest()).isSameAs(request);
            assertThat(request.getAttribute("entryPoint")).isSameAs(point);
            assertThat(request.getAttribute("productionRuntime")).isEqualTo(true);
            assertThat(request.getAttribute("browserCookieHash")).isNull();
        }
        org.mockito.Mockito.verifyNoInteractions(filter.browserSessions);
        for (var path : new String[]{"/api/runtime/view", "/api/runtime/custom_trigger", "/api/runtime/save_obj_with_blobs"}) {
            var request = request("transport-secret",point.getOrigin(),5020); request.setRequestURI(path);
            var response = new MockHttpServletResponse(); var chain = new MockFilterChain();
            filter.doFilter(request,response,chain);
            assertThat(chain.getRequest()).isSameAs(request);
            assertThat(request.getAttribute("browserCookieHash")).isEqualTo("cookie-hash");
            assertThat(request.getAttribute("browserOrigin")).isEqualTo("https://fixture.example.test");
        }
    }
    @Test
    void protectedHostCreatesNoApplicationConnectors() {
        var filter = filter("transport-secret", List.of(point(4210, "https://fixture-b.fixture.example.test")));
        filter.serverPort = 5000;
        var factory = mock(org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory.class);
        filter.tomcatCustomizer().customize(factory);
        org.mockito.Mockito.verify(factory).addEngineValves(any(org.apache.catalina.Valve.class));
        org.mockito.Mockito.verifyNoMoreInteractions(factory);
    }

    @Test
    void localHostUsesAssignedPortsAndConfiguredAddressAndRejectsRootCollision() throws Exception {
        var point = point(5210, null);
        var filter = filter("", List.of(point));
        filter.serverPort = 5001;
        for (var address : List.of("127.0.0.1", "127.0.0.2", "::1")) {
            filter.environment = new org.springframework.mock.env.MockEnvironment().withProperty("server.address", address);
            var factory = org.mockito.Mockito.spy(new org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory());
            filter.tomcatCustomizer().customize(factory);
            // The result must not depend on Boot's main-address customization running before this customizer.
            factory.setAddress(java.net.InetAddress.getByName(address));
            var connectors = org.mockito.ArgumentCaptor.forClass(org.apache.catalina.connector.Connector.class);
            org.mockito.Mockito.verify(factory, org.mockito.Mockito.times(2)).addAdditionalConnectors(connectors.capture());
            assertThat(connectors.getAllValues()).extracting(org.apache.catalina.connector.Connector::getPort)
                    .containsExactlyInAnyOrder(5211, 5212);
            for (var connector : connectors.getAllValues()) {
                assertThat(((org.apache.coyote.AbstractProtocol<?>) connector.getProtocolHandler()).getAddress())
                        .isEqualTo(factory.getAddress());
            }
        }
        filter.serverPort = 5210;
        assertThatThrownBy(() -> filter.tomcatCustomizer().customize(new org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory()))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Duplicate local port");
        point.setRequestMode(Enums.RequestMode.dba);
        assertThat(point.javaPorts()).containsExactly(5211);
    }

    @Test
    void parsesSingleDeployedFileByteRanges() {
        assertThat(ConfigRoot.parseRange("bytes=0-", 16_917_749))
                .isEqualTo(new ConfigRoot.ByteRange(0, 16_917_748));
        assertThat(ConfigRoot.parseRange("bytes=100-199", 1_000))
                .isEqualTo(new ConfigRoot.ByteRange(100, 199));
        assertThat(ConfigRoot.parseRange("bytes=-250", 1_000))
                .isEqualTo(new ConfigRoot.ByteRange(750, 999));
        assertThat(ConfigRoot.parseRange("bytes=900-2000", 1_000))
                .isEqualTo(new ConfigRoot.ByteRange(900, 999));
    }

    @Test
    void rejectsInvalidOrUnsatisfiableDeployedFileByteRanges() {
        for (var range : new String[]{"bytes=-", "bytes=100-99", "bytes=1000-", "bytes=0-1,3-4"}) {
            assertThatThrownBy(() -> ConfigRoot.parseRange(range, 1_000))
                    .isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> ConfigRoot.parseRange("bytes=0-", 0))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void protectedModeRejectsSecretBeforeLookingAtOrigin() throws Exception {
        var filter = filter("transport-secret", List.of(point(4110, "https://fixture.example.test")));
        var request = request("wrong", "https://fixture.example.test", 5000);
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).isEqualTo("401/1");
        assertThat(chain.getRequest()).isNull();
        assertThat(request.getAttribute("trustedCloudFront")).isNull();
    }

    @Test
    void protectedModeRoutesKnownOriginOnTheSinglePhysicalPort() throws Exception {
        var point = point(4110, "https://fixture.example.test");
        var filter = filter("transport-secret", List.of(point));
        var request = request("transport-secret", "HTTPS://FIXTURE.EXAMPLE.TEST/", 5000);
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).isSameAs(request);
        assertThat(request.getAttribute("entryPoint")).isSameAs(point);
        assertThat(request.getAttribute("productionRuntime")).isEqualTo(true);
        assertThat(request.getAttribute("trustedCloudFront")).isEqualTo(true);
    }

    @Test
    void protectedModeFailsClosedForMissingOrUnknownOrigin() throws Exception {
        var filter = filter("transport-secret", List.of(point(4110, "https://fixture.example.test")));
        for (var origin : new String[]{null, "https://unknown.example"}) {
            var request = request("transport-secret", origin, 4112);
            var response = new MockHttpServletResponse();
            filter.doFilter(request, response, new MockFilterChain());
            assertThat(response.getStatus()).isEqualTo(401);
            assertThat(response.getContentAsString()).isEqualTo("401/2");
        }
    }

    @Test
    void browserApiRejectsMissingMalformedOrUntrustedOriginAsForbidden() throws Exception {
        var point = point(4110, "https://fixture.example.test");
        var filter = filter("", List.of(point));
        filter.browserSessions = new BrowserSessionService(mock(org.springframework.jdbc.core.JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));

        for (var origin : new String[]{null, "not-an-origin", "http://localhost:4999"}) {
            var request = new MockHttpServletRequest("POST", "/api/runtime/test");
            request.setLocalPort(4111);
            if (origin != null) request.addHeader("Origin", origin);
            var response = new MockHttpServletResponse();
            var chain = new MockFilterChain();

            filter.doFilter(request, response, chain);

            assertThat(response.getStatus()).isEqualTo(403);
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
            assertThat(chain.getRequest()).isNull();
        }
    }

    @Test
    void invalidHostReturnsUniqueNotFoundCodeBeforeApplicationDispatch(
            @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var tomcat = new org.apache.catalina.startup.Tomcat();
        tomcat.setBaseDir(directory.toString());
        tomcat.setPort(0);
        tomcat.getConnector().setProperty("address", "127.0.0.1");
        tomcat.getEngine().getPipeline().addValve(new ConfigRoot().invalidHostValve());
        var context = tomcat.addContext("", directory.toString());
        var dispatched = new java.util.concurrent.atomic.AtomicInteger();
        org.apache.catalina.startup.Tomcat.addServlet(context, "probe", new jakarta.servlet.http.HttpServlet() {
            @Override
            protected void doGet(jakarta.servlet.http.HttpServletRequest request,
                                 jakarta.servlet.http.HttpServletResponse response) throws java.io.IOException {
                dispatched.incrementAndGet();
                response.getWriter().write("application");
            }
        });
        context.addServletMappingDecoded("/*", "probe");
        try {
            tomcat.start();
            var port = tomcat.getConnector().getLocalPort();
            var rejected = rawHttp(port, "GET /sitemap_index.xml HTTP/1.1\r\nHost: *.fixture.example.test\r\nConnection: close\r\n\r\n");
            assertThat(rejected).startsWith("HTTP/1.1 404 ").endsWith("404/3");
            assertThat(dispatched.get()).isZero();

            var valid = rawHttp(port, "GET /probe HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
            assertThat(valid).startsWith("HTTP/1.1 200 ").contains("application");
            assertThat(dispatched.get()).isEqualTo(1);

            var duplicateHost = rawHttp(port, "GET /probe HTTP/1.1\r\nHost: localhost\r\nHost: localhost\r\nConnection: close\r\n\r\n");
            assertThat(duplicateHost).startsWith("HTTP/1.1 400 ").doesNotContain("404/3");
            assertThat(dispatched.get()).isEqualTo(1);
        } finally {
            tomcat.stop();
            tomcat.destroy();
        }
    }

    private static String rawHttp(int port, String request) throws java.io.IOException {
        try (var socket = new java.net.Socket("127.0.0.1", port)) {
            socket.setSoTimeout(5_000);
            socket.getOutputStream().write(request.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            socket.getOutputStream().flush();
            return new String(socket.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    @Test
    void disabledMcpEntryPointReturns503BeforeStaticLandingOrPublishedFiles() throws Exception {
        var point = point(15330, null);
        point.setSiteId((byte) 3);
        point.getSchema().setId("demo_typeser");
        var filter = filter("", List.of(point));
        var env = new org.springframework.mock.env.MockEnvironment()
                .withProperty("r1.apps.file", java.nio.file.Path.of("common-resources/typeser-demo-apps.json").toAbsolutePath().toString())
                .withProperty("typeser.mcp.enabled", "false");
        env.setActiveProfiles("dev");
        filter.environment = env;

        for (var path : List.of("/", "/landing.html", "/requests")) {
            var request = new MockHttpServletRequest("GET", path);
            request.setLocalPort(15332);
            var response = new MockHttpServletResponse();
            filter.doFilter(request, response, new MockFilterChain());
            assertThat(response.getStatus()).isEqualTo(503);
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
            assertThat(response.getContentAsString()).contains("MCP is disabled for this project.");
        }
    }

    private static ConfigRoot filter(String secret, List<EntityRootEntryPoint> points) {
        var repo = mock(EntityRootEntryPointRepo.class);
        when(repo.findAllByDeletedFalseOrderById()).thenReturn(points);
        var context = mock(ConfigurableApplicationContext.class);
        when(context.getBean(EntityRootEntryPointRepo.class)).thenReturn(repo);
        var root = new App.RootAppCtxVO(points);
        var appCtx = mock(App.AppCtx.class);
        when(appCtx.root()).thenReturn(root);
        var filter = new ConfigRoot();
        filter.authSecret = secret;
        filter.appCtx = appCtx;
        filter.browserSessions = mock(BrowserSessionService.class);
        when(filter.browserSessions.requireTrustedOrigin(any(), any())).thenReturn("https://fixture.example.test");
        when(filter.browserSessions.cookieHash(any(), any(), anyBoolean(), anyString())).thenReturn("cookie-hash");
        return filter;
    }

    private static MockHttpServletRequest request(String secret, String origin, int port) {
        var request = new MockHttpServletRequest("POST", "/api/runtime/test");
        request.setLocalPort(port);
        if (secret != null) request.addHeader("X-Secret", secret);
        if (origin != null) request.addHeader("X-R1-Origin", origin);
        return request;
    }

    private static EntityRootEntryPoint point(int id, String origin) {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        schema.setAuthOrigin("https://auth.fixture.example.test");
        var point = new EntityRootEntryPoint();
        point.setId(id);
        point.setSiteId((byte) 1);
        point.setSchema(schema);
        point.setRequestMode(Enums.RequestMode.www);
        point.setDeleted(false);
        point.setOrigin(origin);
        return point;
    }
}
