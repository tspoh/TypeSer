package p.root;

import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class PgResponseTests {
    @Test void successRequiresExactlyNumericOne() {
        for (Object ok : new Object[]{1, 1L, 1.0, new BigDecimal("1.000"), BigInteger.ONE})
            assertTrue(PgResponse.successful(Map.of("ok", ok)), ok.toString());
        for (Object ok : new Object[]{0, -1, 1.9, 4294967297L, new BigInteger("18446744073709551617"),
                new BigDecimal("1.000000000000000000001"), "1", true, Double.NaN, Double.POSITIVE_INFINITY})
            assertFalse(PgResponse.successful(Map.of("ok", ok)), ok.toString());
        assertFalse(PgResponse.successful(Map.of()));
    }

    @Test
    void wireFractionMustNotBecomeSuccessAfterDoubleRounding() {
        var mapper = new tools.jackson.databind.ObjectMapper();
        var wire = "{\"ok\":1.000000000000000000001}";
        assertEquals(1.0, mapper.readValue(wire, Map.class).get("ok"), "Default Map decoding loses the distinction");
        var response = PgResponse.read(mapper, wire);
        assertEquals(new BigDecimal("1.000000000000000000001"), response.get("ok"));
        assertFalse(PgResponse.successful(response), "D09: non-one wire number must not become successful during JSON decoding");
        for (var ok : new String[]{"1", "1.000", "1e0"})
            assertTrue(PgResponse.successful(PgResponse.read(mapper, "{\"ok\":" + ok + "}")), ok);
        for (var ok : new String[]{"1.9", "4294967297", "18446744073709551617", "1e400", "\"1\"", "true", "null"})
            assertFalse(PgResponse.successful(PgResponse.read(mapper, "{\"ok\":" + ok + "}")), ok);
        assertEquals(0.29, mapper.readValue("{\"value\":0.29}", Map.class).get("value"), "Shared mapper settings stay unchanged");
    }

    @Test
    void authInitMustNotPublishCookieForFractionalSuccess() {
        checkCookiePublication(Map.of("ok", 1.9), false);
        checkCookiePublication(PgResponse.read(new tools.jackson.databind.ObjectMapper(), "{\"ok\":1.000000000000000000001}"), false);
        checkCookiePublication(Map.of("ok", 1), true);
        checkCookiePublication(Map.of("ok", new BigDecimal("1.000")), true);
    }

    private void checkCookiePublication(Map<String, Object> envelope, boolean successful) {
        var schema = new EntitySchema(); schema.setId("public"); schema.setLocalNumber(1);
        var entry = new EntityRootEntryPoint(); entry.setId(5110); entry.setSiteId((byte) 1);
        entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.dev);
        entry.setDeleted(false);
        var controller = new ControllerAuth();
        controller.pgRuntime = org.mockito.Mockito.mock(CServicePgRuntime.class);
        controller.browserSessions = org.mockito.Mockito.mock(BrowserSessionService.class);
        var beans = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        controller.devAuthResolver = beans.getBeanProvider(DevAuthResolver.class);
        controller.appCtx = org.mockito.Mockito.mock(p.App.AppCtx.class);
        org.mockito.Mockito.when(controller.appCtx.root()).thenReturn(new p.App.RootAppCtxVO(java.util.List.of(entry)));
        var request = new org.springframework.mock.web.MockHttpServletRequest();
        request.setLocalPort(5111); request.setAttribute("isServerSecure", false);
        var response = new org.springframework.mock.web.MockHttpServletResponse();
        var origin = "http://localhost:5111";
        org.mockito.Mockito.when(controller.browserSessions.requireTrustedOrigin(request, entry)).thenReturn(origin);
        org.mockito.Mockito.when(controller.browserSessions.newCookie())
                .thenReturn(new BrowserSessionService.NewCookie("fixture-secret", "fixture-hash"));
        org.mockito.Mockito.when(controller.pgRuntime.call(org.mockito.ArgumentMatchers.any(PgRequest.class), org.mockito.ArgumentMatchers.eq(entry)))
                .thenReturn(envelope);
        var output = (Map<?, ?>) controller.applicationInit(entry, false, false, Map.of("bootstrap", "fixture-bootstrap"), request, response);
        assertEquals(successful, output.containsKey("application_sites"));
        org.mockito.Mockito.verify(controller.browserSessions, org.mockito.Mockito.times(successful ? 1 : 0))
                .setCookie(response, entry, false, origin, "fixture-secret");
    }

    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void allPgResponseServicesRetainWirePrecision() throws Exception {
        for (var mode : new Enums.RequestMode[]{Enums.RequestMode.dev, Enums.RequestMode.dba, Enums.RequestMode.auth}) {
            var jdbc = org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class);
            var connection = org.mockito.Mockito.mock(java.sql.Connection.class);
            var dispatch = org.mockito.Mockito.mock(java.sql.CallableStatement.class);
            org.mockito.Mockito.when(connection.getAutoCommit()).thenReturn(true);
            org.mockito.Mockito.when(connection.prepareCall(org.mockito.ArgumentMatchers.anyString())).thenReturn(dispatch);
            org.mockito.Mockito.when(dispatch.getObject(org.mockito.ArgumentMatchers.anyInt()))
                    .thenReturn("{\"ok\":1.000000000000000000001}");
            org.mockito.Mockito.doAnswer(invocation -> ((org.springframework.jdbc.core.ConnectionCallback) invocation.getArgument(0)).doInConnection(connection))
                    .when(jdbc).execute(org.mockito.ArgumentMatchers.any(org.springframework.jdbc.core.ConnectionCallback.class));
            var entry = new EntityRootEntryPoint(); entry.setId(5110); entry.setSiteId((byte) 1);
            entry.setRequestMode(mode); entry.setSchema(org.mockito.Mockito.mock(EntitySchema.class));
            var mapper = new tools.jackson.databind.ObjectMapper();
            var input = new PgRequest("init", Map.of(), false, null, null, true, "", "", "http://localhost:5111", "");
            try (var versions = org.mockito.Mockito.mockStatic(ConfigurationVersion.class)) {
                var publication = new ConfigurationVersion.State("1", "1", "1", java.util.UUID.randomUUID(), true);
                versions.when(() -> ConfigurationVersion.read(connection, entry.getId(), false))
                        .thenReturn(publication);
                versions.when(() -> ConfigurationVersion.selectAndLock(connection, entry.getSchema())).thenReturn(true);
                versions.when(() -> ConfigurationVersion.readSelected(connection, entry.getId(), false, true)).thenReturn(publication);
                Map response = switch (mode) {
                    case dba -> new CServicePgDba(jdbc, mapper, java.util.Optional.empty(), org.mockito.Mockito.mock(p.root.EventJournal.class)).call(input, entry);
                    case auth -> new CServicePgAuth(jdbc, mapper, org.mockito.Mockito.mock(p.root.EventJournal.class)).call(input, entry);
                    default -> new CServicePgRuntime(jdbc, mapper, org.mockito.Mockito.mock(BrowserSessionService.class), new BlobImageProcessor(), null, org.mockito.Mockito.mock(p.root.EventJournal.class)).call(input, entry);
                };
                assertEquals(new BigDecimal("1.000000000000000000001"), response.get("ok"), mode.toString());
                assertFalse(PgResponse.successful(response), mode.toString());
                assertFalse(response.containsKey("jsUid"), "A rejected runtime init cannot expose the bundle id");
            }
        }
    }

    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void devResolverRejectsNonOneSessionEnvelope() throws Exception {
        var jdbc = org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class);
        var connection = org.mockito.Mockito.mock(java.sql.Connection.class);
        var lookup = org.mockito.Mockito.mock(java.sql.PreparedStatement.class);
        var rows = org.mockito.Mockito.mock(java.sql.ResultSet.class);
        org.mockito.Mockito.when(connection.getAutoCommit()).thenReturn(true);
        org.mockito.Mockito.when(connection.prepareStatement(org.mockito.ArgumentMatchers.anyString())).thenReturn(lookup);
        org.mockito.Mockito.when(lookup.executeQuery()).thenReturn(rows);
        org.mockito.Mockito.when(rows.next()).thenReturn(true);
        org.mockito.Mockito.doAnswer(invocation -> ((org.springframework.jdbc.core.ConnectionCallback) invocation.getArgument(0)).doInConnection(connection))
                .when(jdbc).execute(org.mockito.ArgumentMatchers.any(org.springframework.jdbc.core.ConnectionCallback.class));
        var entry = new EntityRootEntryPoint(); entry.setId(5110); entry.setSiteId((byte) 1);
        entry.setRequestMode(Enums.RequestMode.dev); entry.setSchema(org.mockito.Mockito.mock(EntitySchema.class));
        var auth = org.mockito.Mockito.mock(CServicePgAuth.class);
        var resolver = new p.dev.CServiceDevAuthResolver(jdbc, auth);
        for (var ok : new Object[]{1.9, new BigDecimal("1.000000000000000000001"), 1}) {
            org.mockito.Mockito.when(auth.call(org.mockito.ArgumentMatchers.any(PgRequest.class), org.mockito.ArgumentMatchers.eq(entry)))
                    .thenReturn(Map.of("ok", ok, "session_id", "fixture-session", "secret", "fixture-secret"));
            if (ok.equals(1)) assertEquals("fixture-session:fixture-secret", resolver.resolve(entry, "1", "", "http://localhost:5111").bootstrap());
            else {
                var refused = resolver.resolve(entry, "1", "", "http://localhost:5111");
                assertEquals("", refused.bootstrap(), "A rejected envelope cannot supply a session bootstrap");
                assertFalse(refused.existingCookie());
                assertEquals(ok, refused.refusal().get("ok"), "Refusal must preserve the exact non-one value");
                assertFalse(PgResponse.successful(refused.refusal()));
            }
        }
    }
}
