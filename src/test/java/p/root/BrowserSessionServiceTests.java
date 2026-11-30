package p.root;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

class BrowserSessionServiceTests {
    @Test
    void pooledSessionLookupReturnsAStableUuidAcrossSchemas() throws Exception {
        var connection = mock(java.sql.Connection.class);
        var statement = mock(java.sql.PreparedStatement.class);
        var rows = mock(java.sql.ResultSet.class);
        var user = java.util.UUID.randomUUID();
        when(connection.prepareStatement("SELECT a_browser_session_user(?, ?, ?, ?, ?)::pg_catalog.uuid"))
                .thenReturn(statement);
        when(statement.executeQuery()).thenReturn(rows);
        when(rows.next()).thenReturn(true);
        when(rows.getObject(1, java.util.UUID.class)).thenReturn(user);

        var service = new BrowserSessionService(mock(JdbcTemplate.class), mock(EventJournal.class));
        assertThat(service.authenticate(connection, point(), "test-cookie-hash", "http://localhost")).isEqualTo(user);
    }

    @Test
    void pooledMimeLookupReturnsAStableUuidAcrossSchemas() throws Exception {
        var connection = mock(java.sql.Connection.class);
        var statement = mock(java.sql.PreparedStatement.class);
        var rows = mock(java.sql.ResultSet.class);
        var ref = java.util.UUID.randomUUID();
        when(connection.prepareStatement("SELECT \"ref$\"::pg_catalog.uuid FROM sys_mime_type WHERE \"content_type$\" = ?")).thenReturn(statement);
        when(statement.executeQuery()).thenReturn(rows);
        when(rows.next()).thenReturn(true);
        when(rows.getObject(1, java.util.UUID.class)).thenReturn(ref);
        assertThat(CServicePgRuntime.mimeReference(connection, "image/png")).isEqualTo(ref);
        verify(statement).setString(1, "image/png");
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="TYPESER_TEST_MIME_SCHEMAS", matches="1")
    void mimePreparedStatementSurvivesSchemaSwitchOnOnePhysicalConnection() throws Exception {
        var url = "jdbc:postgresql://" + System.getenv("PGHOST") + ":" + System.getenv("PGPORT") + "/" + System.getenv("PGDATABASE");
        var properties = new java.util.Properties();
        properties.setProperty("user", System.getenv("PGUSER"));
        properties.setProperty("password", System.getenv("PGPASSWORD"));
        properties.setProperty("prepareThreshold", "1");
        try (var connection = java.sql.DriverManager.getConnection(url, properties); var sql = connection.createStatement()) {
            connection.setAutoCommit(false);
            try {
                for (var schema : java.util.List.of("mime_first_fixture", "mime_second_fixture")) {
                    sql.execute("CREATE SCHEMA " + schema);
                    sql.execute("SELECT pg_catalog.set_config('search_path', '" + schema + "', true)");
                    sql.execute("CREATE DOMAIN \"sys_mime_type$_ref\" AS uuid");
                    sql.execute("CREATE TABLE sys_mime_type (\"ref$\" \"sys_mime_type$_ref\", \"content_type$\" text)");
                    var ref = java.util.UUID.randomUUID();
                    try (var insert = connection.prepareStatement("INSERT INTO sys_mime_type VALUES (?, 'image/png')")) {
                        insert.setObject(1, ref);
                        insert.executeUpdate();
                    }
                    assertThat(CServicePgRuntime.mimeReference(connection, "image/png")).isEqualTo(ref);
                }
                try (var prepared = sql.executeQuery("SELECT count(*) FROM pg_prepared_statements WHERE statement LIKE 'SELECT \"ref$\"::pg_catalog.uuid FROM sys_mime_type%' AND cardinality(parameter_types)=1")) {
                    assertThat(prepared.next()).isTrue();
                    assertThat(prepared.getInt(1)).isEqualTo(1);
                }
            } finally {
                connection.rollback();
            }
        }
    }

    @org.junit.jupiter.params.ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(ints={0,1})
    @SuppressWarnings({"rawtypes","unchecked"})
    void logoutKeepsItsCountAndDrainsBothResourcesBeforeClosing(int removed) throws Exception {
        var connection=mock(java.sql.Connection.class);var statement=mock(java.sql.PreparedStatement.class);var row=mock(java.sql.ResultSet.class);
        when(connection.prepareStatement(anyString())).thenReturn(statement);when(statement.executeQuery()).thenReturn(row);
        when(row.next()).thenReturn(true);when(row.getInt(1)).thenReturn(removed);
        var jdbc=mock(JdbcTemplate.class);doAnswer(i->((org.springframework.jdbc.core.ConnectionCallback)i.getArgument(0)).doInConnection(connection))
                .when(jdbc).execute(any(org.springframework.jdbc.core.ConnectionCallback.class));
        var journal=mock(EventJournal.class);var source=new FileJournal.Source("8","42","empty");
        when(journal.prepare(connection,"empty")).thenReturn(source);
        var point=point();var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("empty");point.setSchema(schema);
        var service=new BrowserSessionService(jdbc,journal);
        assertThat(service.revoke(point,"a".repeat(64),"https://app.example")).isEqualTo(removed==1);
        var order=inOrder(journal,row,statement);order.verify(journal).prepare(connection,"empty");order.verify(statement).executeQuery();
        order.verify(journal).drain(source,row,null);order.verify(row).next();order.verify(row).getInt(1);
        order.verify(journal).drain(source,row,null);order.verify(row).close();
        order.verify(journal).drain(source,statement,null);order.verify(statement).close();
        verify(connection,times(1)).prepareStatement(anyString());verify(connection,never()).commit();verify(connection,never()).rollback();
        var primary=new java.sql.SQLException("controlled row failure","XX000");when(row.getInt(1)).thenThrow(primary);
        org.assertj.core.api.Assertions.assertThat(catchLogoutFailure(service,point)).isSameAs(primary);
        verify(journal).drain(source,row,primary);verify(journal).drain(source,statement,primary);
        verify(journal,times(1)).callFailed(source,"dba","logout","logout",primary);
    }

    private Throwable catchLogoutFailure(BrowserSessionService service, EntityRootEntryPoint point) {
        return org.assertj.core.api.Assertions.catchThrowable(()->service.revoke(point,"a".repeat(64),"https://app.example"));
    }
    @Test void webSocketQuerySelectsOnlyTheExplicitEmbeddedCookie() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var application = point(); application.setRequestMode(Enums.RequestMode.www);
        var request = new MockHttpServletRequest();
        request.setRequestURI("/api/runtime/web_socket");
        request.setParameter("session_kind", "embedded");
        request.setCookies(new Cookie(service.cookieName(application,true,"https://app.example"),"ordinary-secret"));
        assertThat(service.cookieHash(request,application,true,"https://app.example")).isEmpty();
        request.setCookies(new Cookie(service.embeddedCookieName(application,true,"https://app.example"),"embedded-secret"));
        assertThat(service.cookieHash(request,application,true,"https://app.example")).isEqualTo(service.hash("embedded-secret"));
        request.setParameter("session_kind", "invalid");
        assertThatThrownBy(() -> service.cookieHash(request,application,true,"https://app.example")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void embeddedCookiesArePartitionedAndNeverReplaceOrdinaryCookies() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var application = point(); application.setRequestMode(Enums.RequestMode.www);
        var response = new MockHttpServletResponse();
        service.setCookie(response,application,true,"https://app.example","embedded-secret","embedded");
        assertThat(response.getHeader("Set-Cookie")).startsWith("__Host-R1_EMBEDDED_")
                .contains("SameSite=None").contains("Partitioned").contains("Secure").contains("HttpOnly").contains("Max-Age=2592000")
                .doesNotContain("Domain=");
        var request = new MockHttpServletRequest(); request.addHeader("X-R1-Session-Kind","embedded");
        request.setCookies(new Cookie(service.cookieName(application,true,"https://app.example"),"ordinary-secret"));
        assertThat(service.cookieHash(request,application,true,"https://app.example")).isEmpty();
        request.setCookies(new Cookie(service.embeddedCookieName(application,true,"https://app.example"),"embedded-secret"));
        assertThat(service.cookieHash(request,application,true,"https://app.example")).isEqualTo(service.hash("embedded-secret"));
        assertThatThrownBy(() -> service.cookieHash(request,application,false,"https://app.example"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test void secureCookieUsesHostPrefixAndRequiredAttributes() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var response = new MockHttpServletResponse();
        var origin = "https://app.example";
        service.setCookie(response, point(), true, origin, "opaque-secret");

        assertThat(response.getHeader("Set-Cookie"))
                .startsWith("__Host-R1_SESSION_public_5100_" + service.hash(origin) + "=opaque-secret;")
                .contains("Path=/")
                .contains("Secure")
                .contains("HttpOnly")
                .contains("SameSite=Lax")
                .doesNotContain("Domain=");
    }

    @Test void localCookieNameSeparatesOriginsOfTheSameApplicationEntryPoint() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var application = point();
        application.setId(5110);
        application.setRequestMode(Enums.RequestMode.dev);

        var proxy = service.cookieName(application, false, "http://localhost:5111");
        var bundle = service.cookieName(application, false, "http://localhost:5112");
        assertThat(proxy).startsWith("R1_SESSION_public_5110_");
        assertThat(bundle).startsWith("R1_SESSION_public_5110_");
        assertThat(proxy).isNotEqualTo(bundle);

        var request = new MockHttpServletRequest();
        request.setCookies(new Cookie(proxy, "proxy-secret"), new Cookie(bundle, "bundle-secret"));
        assertThat(service.cookieHash(request, application, false, "http://localhost:5111"))
                .isEqualTo(service.hash("proxy-secret"));
        assertThat(service.cookieHash(request, application, false, "http://localhost:5112"))
                .isEqualTo(service.hash("bundle-secret"));
    }

    @Test void originMustBelongToTheApplicationEntryPoint() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var request = new MockHttpServletRequest();
        request.addHeader("Origin", "https://other.example");

        assertThatThrownBy(() -> service.requireTrustedOrigin(request, point()))
                .isInstanceOf(Errors.ErrorCritical.class)
                .hasMessageContaining("does not match");
    }

    @Test void browserApiAcceptsCanonicalExternalOriginAndRegisteredLocalPorts() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var application = point();
        application.setId(5110);
        application.setRequestMode(Enums.RequestMode.dev);
        application.setOrigin("HTTPS://APP.EXAMPLE:443/");
        for (var origin : new String[]{"https://app.example", "http://localhost:5111", "http://localhost:5112"}) {
            var request = new MockHttpServletRequest();
            request.addHeader("Origin", origin);
            assertThat(service.requireTrustedOrigin(request, application)).isEqualTo(origin);
        }
    }

    @Test void browserApiRejectsMissingMalformedAndDifferentExternalOrigins() {
        var service = new BrowserSessionService(mock(JdbcTemplate.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
        for (var origin : new String[]{null, "not-an-origin", "https://app.example/path",
                "https://app.example:8443", "http://app.example"}) {
            var request = new MockHttpServletRequest();
            if (origin != null) request.addHeader("Origin", origin);
            assertThatThrownBy(() -> service.requireTrustedOrigin(request, point()))
                    .isInstanceOf(Errors.ErrorCritical.class);
        }
    }

    private EntityRootEntryPoint point() {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        var point = new EntityRootEntryPoint();
        point.setId(5100);
        point.setSiteId((byte) 1);
        point.setSchema(schema);
        point.setRequestMode(Enums.RequestMode.dba);
        point.setDeleted(false);
        point.setOrigin("https://app.example");
        return point;
    }
}
