package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ControllerAuthInitializationTests {
    @Test void sourceAuthoringRequiresJavaDevAndNonProductionRuntime() throws Exception {
        var expression = ControllerAuth.class.getDeclaredField("sourceAuthoringAllowed")
                .getAnnotation(org.springframework.beans.factory.annotation.Value.class).value();
        for (var profile : List.of("dev", "local_qa", "local_prod", "qa", "prod", "default")) {
            var environment = new org.springframework.mock.env.MockEnvironment();
            environment.setActiveProfiles(profile);
            var beans = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
            beans.registerSingleton("environment", environment);
            var allowed = (Boolean) new org.springframework.context.expression.StandardBeanExpressionResolver()
                    .evaluate(expression, new org.springframework.beans.factory.config.BeanExpressionContext(beans, null));
            assertEquals("dev".equals(profile), allowed, profile);
            for (var productionRuntime : List.of(false, true)) {
                var point = point(Enums.RequestMode.dba);
                var controller = controller(point, Map.of("ok", 1));
                controller.sourceAuthoringAllowed = allowed;
                var output = (Map<?, ?>) controller.applicationInit(point, productionRuntime, true, Map.of(),
                        secureRequest(), new MockHttpServletResponse());
                assertEquals("dev".equals(profile) && !productionRuntime,
                        output.get("source_authoring_allowed"), profile + "/" + productionRuntime);
            }
        }
    }

    @Test void runtimeInitCarriesServerIpOutsideTheBrowserBody() {
        var point = point(Enums.RequestMode.www); var controller = controller(point, Map.of("ok", 1));
        var request = secureRequest(); request.setRemoteAddr("192.0.2.10");
        request.setAttribute("trustedCloudFront", true);
        request.addHeader("X-Forwarded-For", "spoofed, 198.51.100.42");
        controller.applicationInit(point, true, true, Map.of("client_ip", "203.0.113.99"), request, new MockHttpServletResponse());
        verify(controller.pgRuntime).call(argThat(input -> input.applicationInit()
                && "198.51.100.42".equals(input.clientIp()) && !((Map<?, ?>) input.data()).containsKey("client_ip")), eq(point));
    }

    @Test void ordinaryBootstrapKeepsItsCookiePathWithoutEmbeddedResponseMarker() {
        for (var mode : List.of(Enums.RequestMode.dba, Enums.RequestMode.www, Enums.RequestMode.dev)) {
            var point = point(mode);
            var controller = controller(point, Map.of("ok", 1, "email", "1@localhost"));
            var output = (Map<?, ?>) controller.applicationInit(point, true, true, Map.of("bootstrap", "one-use-proof"),
                secureRequest(), new MockHttpServletResponse());
            assertEquals(1, output.get("ok"));
            verify(controller.browserSessions).setCookie(any(), eq(point), eq(true), eq("https://qa-www.fixture.example.test"), eq("cookie-secret"));
            verify(controller.browserSessions, never()).setCookie(any(), any(), anyBoolean(), anyString(), anyString(), anyString());
        }
    }

    @Test void embeddedBootstrapRequiresItsVerifiedMarkerAndUsesOnlyEmbeddedCookie() {
        var point = point(Enums.RequestMode.www);
        var controller = controller(point, Map.of("ok", 1, "browser_session_kind", "embedded"));
        var request = secureRequest(); request.addHeader("X-R1-Session-Kind", "embedded");
        controller.applicationInit(point, true, true, Map.of("bootstrap", "one-use-proof"), request, new MockHttpServletResponse());
        verify(controller.browserSessions).setCookie(any(), eq(point), eq(true), anyString(), eq("cookie-secret"), eq("embedded"));
        verify(controller.browserSessions, never()).setCookie(any(), any(), anyBoolean(), anyString(), anyString());
    }

    @Test void embeddedBootstrapRefusesMissingAndWrongMarkersWithoutAnyCookie() {
        for (var response : List.of(Map.<String, Object>of("ok", 1), Map.<String, Object>of("ok", 1, "browser_session_kind", "browser"))) {
            var point = point(Enums.RequestMode.www); var controller = controller(point, response);
            var request = secureRequest(); request.addHeader("X-R1-Session-Kind", "embedded");
            assertThrows(IllegalStateException.class, () -> controller.applicationInit(point, true, true,
                Map.of("bootstrap", "one-use-proof"), request, new MockHttpServletResponse()));
            verify(controller.browserSessions, never()).setCookie(any(), any(), anyBoolean(), anyString(), anyString());
            verify(controller.browserSessions, never()).setCookie(any(), any(), anyBoolean(), anyString(), anyString(), anyString());
        }
    }

    private EntityRootEntryPoint point(Enums.RequestMode mode) {
        var schema = new EntitySchema(); schema.setId("fixture_a"); schema.setLocalNumber(4); schema.setAuthOrigin("https://qa-auth.fixture.example.test");
        var point = new EntityRootEntryPoint(); point.setSchema(schema); point.setSiteId((byte) 1); point.setRequestMode(mode);
        point.setId(5110); point.setDeleted(false); point.setOrigin("https://qa-www.fixture.example.test");
        return point;
    }

    private ControllerAuth controller(EntityRootEntryPoint point, Map<String, Object> response) {
        var controller = new ControllerAuth();
        controller.browserSessions = mock(BrowserSessionService.class);
        controller.pgRuntime = mock(CServicePgRuntime.class); controller.pgDba = mock(CServicePgDba.class);
        controller.devAuthResolver = mock(ObjectProvider.class);
        controller.appCtx = mock(p.App.AppCtx.class);
        when(controller.appCtx.root()).thenReturn(new p.App.RootAppCtxVO(List.of(point)));
        when(controller.browserSessions.requireTrustedOrigin(any(), eq(point))).thenReturn("https://qa-www.fixture.example.test");
        when(controller.browserSessions.cookieHash(any(), eq(point), anyBoolean(), anyString())).thenReturn("");
        when(controller.browserSessions.newCookie()).thenReturn(new BrowserSessionService.NewCookie("cookie-secret", "cookie-hash"));
        when(controller.pgRuntime.call(any(), eq(point))).thenReturn(response);
        when(controller.pgDba.call(any(), eq(point))).thenReturn(response);
        return controller;
    }

    private MockHttpServletRequest secureRequest() {
        var request = new MockHttpServletRequest(); request.setLocalPort(5000); request.setAttribute("isServerSecure", true); return request;
    }

    @Test void publicHomeResolvesOnlyAUniquePublicSiteInTheCurrentDeliveryChannel() {
        var current = point(Enums.RequestMode.corp);
        var portal = point(Enums.RequestMode.www);
        portal.setId(5210); portal.setSiteId((byte) 4); portal.setOrigin("https://portal.example");
        var controller = controller(current, Map.of());
        when(controller.appCtx.root()).thenReturn(new p.App.RootAppCtxVO(List.of(current, portal)));
        var request = secureRequest();
        var redirect = controller.publicHome(current, 4, request);
        assertEquals(302, redirect.getStatusCode().value());
        assertEquals("https://portal.example/home", redirect.getHeaders().getLocation().toString());
        assertEquals(404, controller.publicHome(current, 1, request).getStatusCode().value());
        assertEquals(404, controller.publicHome(current, 5, request).getStatusCode().value());
    }

    @Test void successfulInitAddsOnlySelectedTopologyWithoutUsingBrowserSuppliedDestinations() {
        var point = point(Enums.RequestMode.www); var controller = controller(point, Map.of("ok", 1));
        var neighbor = point(Enums.RequestMode.corp); neighbor.setId(5210); neighbor.setSiteId((byte) 2); neighbor.setOrigin("https://neighbor.example");
        when(controller.appCtx.root()).thenReturn(new p.App.RootAppCtxVO(List.of(neighbor, point)));
        var request = secureRequest(); request.addHeader("Host", "attacker.example"); request.addHeader("Forwarded", "host=attacker.example");
        var response = new MockHttpServletResponse();
        var output = (Map<?, ?>) controller.applicationInit(point, true, true,
                Map.of("application_sites", List.of(Map.of("site_id", 2, "request_mode", "corp", "url", "https://attacker.example/"))), request, response);
        assertEquals(List.of(new EntryPointRouting.ApplicationSite(1, Enums.RequestMode.www, "https://qa-www.fixture.example.test/"),
                new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "https://neighbor.example/")), output.get("application_sites"));
        assertNull(response.getHeader("Set-Cookie"));
        verify(controller.pgRuntime).call(argThat(input -> input.applicationInit() && input.data().equals(Map.of("permission", "js"))), eq(point));
        verifyNoInteractions(controller.pgDba);
    }

    @Test void topologyRequiresExactSuccessfulEnvelopeAndDoesNotEnrichRefusals() {
        for (var ok : List.of(1, 0, 1.9, new java.math.BigDecimal("1.000000000000000000001"))) {
            var point = point(Enums.RequestMode.www); var controller = controller(point, Map.of("ok", ok));
            var output = (Map<?, ?>) controller.applicationInit(point, true, true, Map.of(), secureRequest(), new MockHttpServletResponse());
            assertEquals(ok, output.get("ok")); assertEquals(PgResponse.successful(Map.of("ok", ok)), output.containsKey("application_sites"));
            if (!PgResponse.successful(Map.of("ok", ok))) verifyNoInteractions(controller.appCtx);
        }
    }

    @Test void successfulLocalOnlyInitDoesNotRequireAnExternalOrigin() {
        var point = point(Enums.RequestMode.www); point.setOrigin(null); var controller = controller(point, Map.of("ok", 1));
        var request = new MockHttpServletRequest(); request.setLocalPort(5112); request.setAttribute("isServerSecure", false);
        when(controller.browserSessions.requireTrustedOrigin(request, point)).thenReturn("http://localhost:5112");
        var output = (Map<?, ?>) controller.applicationInit(point, true, false, Map.of(), request, new MockHttpServletResponse());
        assertEquals(List.of(new EntryPointRouting.ApplicationSite(1, Enums.RequestMode.www, "http://localhost:5112/")), output.get("application_sites"));
    }

    @Test void devBootstrapRefusalPreservesInitializationMessageWithoutCookieOrRuntimeCall() {
        var schema = new EntitySchema();
        schema.setId("fixture_a"); schema.setLocalNumber((short) 4); schema.setAuthOrigin("http://localhost:5192");
        var point = new EntityRootEntryPoint();
        point.setId(5420); point.setSchema(schema); point.setSiteId((byte) 1); point.setRequestMode(Enums.RequestMode.www);
        var controller = new ControllerAuth();
        controller.browserSessions = mock(BrowserSessionService.class);
        controller.pgRuntime = mock(CServicePgRuntime.class); controller.pgDba = mock(CServicePgDba.class);
        controller.devAuthResolver = mock(ObjectProvider.class);
        var resolver = mock(DevAuthResolver.class);
        when(controller.devAuthResolver.getIfAvailable()).thenReturn(resolver);
        when(controller.browserSessions.requireTrustedOrigin(any(), eq(point))).thenReturn("http://localhost:5421");
        when(controller.browserSessions.cookieHash(any(), eq(point), eq(false), anyString())).thenReturn("");
        var message = "e:DBA1 must initialize the system with Save to PG before other users can sign in.";
        when(resolver.resolve(eq(point), eq("2"), eq(""), eq("http://localhost:5421")))
            .thenReturn(new DevAuthResolver.Resolution("", false, Map.of("ok", 0, "msg", List.of(message))));
        var response = new MockHttpServletResponse();
        var output = (Map<?, ?>) controller.applicationInit(point, false, false, Map.of("devUser", "2"),
            new MockHttpServletRequest(), response);
        assertEquals(0, output.get("ok")); assertEquals(List.of(message), output.get("msg"));
        assertFalse(output.containsKey("application_sites"));
        assertEquals("http://localhost:5192", output.get("authOrigin"));
        assertNull(response.getHeader("Set-Cookie"));
        verify(controller.browserSessions, never()).newCookie();
        verifyNoInteractions(controller.pgRuntime, controller.pgDba);
    }

    @Test void stalePublicBrowserCookieIsClearedWhenInitFallsBackToVisitor() {
        var point = point(Enums.RequestMode.www);
        var controller = controller(point, Map.of("ok", 1, "email", "<undefined>",
                "real_user_ref", "00000000-0000-0000-0001-000000000001"));
        when(controller.browserSessions.cookieHash(any(), eq(point), eq(true), anyString())).thenReturn("stale-cookie-hash");
        var response = new MockHttpServletResponse();
        var output = (Map<?, ?>) controller.applicationInit(point, true, true, Map.of(), secureRequest(), response);
        assertEquals(1, output.get("ok"));
        verify(controller.browserSessions).clearCookie(response, point, true, "https://qa-www.fixture.example.test");
    }

    @Test void staleCookieClearingSkipsMissingCookieRealSessionEmbeddedAndRefusals() {
        var visitorRef = "00000000-0000-0000-0001-000000000001";
        var realRef = "00000000-0000-0000-0000-000000000001";
        // Missing cookie on www.
        var publicPoint = point(Enums.RequestMode.www);
        var noCookie = controller(publicPoint, Map.of("ok", 1, "real_user_ref", visitorRef));
        noCookie.applicationInit(publicPoint, true, true, Map.of(), secureRequest(), new MockHttpServletResponse());
        verify(noCookie.browserSessions, never()).clearCookie(any(), any(), anyBoolean(), anyString());

        // Real session (even when substituting <undefined>) keeps its cookie.
        var realSession = controller(publicPoint, Map.of("ok", 1, "email", "<undefined>", "real_user_ref", realRef));
        when(realSession.browserSessions.cookieHash(any(), eq(publicPoint), eq(true), anyString())).thenReturn("valid-cookie-hash");
        realSession.applicationInit(publicPoint, true, true, Map.of(), secureRequest(), new MockHttpServletResponse());
        verify(realSession.browserSessions, never()).clearCookie(any(), any(), anyBoolean(), anyString());

        // Embedded session header never clears the ordinary browser cookie.
        var embedded = controller(publicPoint, Map.of("ok", 1, "real_user_ref", visitorRef));
        when(embedded.browserSessions.cookieHash(any(), eq(publicPoint), eq(true), anyString())).thenReturn("stale-embedded-hash");
        var embeddedRequest = secureRequest(); embeddedRequest.addHeader("X-R1-Session-Kind", "embedded");
        embedded.applicationInit(publicPoint, true, true, Map.of(), embeddedRequest, new MockHttpServletResponse());
        verify(embedded.browserSessions, never()).clearCookie(any(), any(), anyBoolean(), anyString());

        // Refusal never clears the cookie.
        var refused = controller(publicPoint, Map.of("ok", 0, "real_user_ref", visitorRef));
        when(refused.browserSessions.cookieHash(any(), eq(publicPoint), eq(true), anyString())).thenReturn("stale-cookie-hash");
        refused.applicationInit(publicPoint, true, true, Map.of(), secureRequest(), new MockHttpServletResponse());
        verify(refused.browserSessions, never()).clearCookie(any(), any(), anyBoolean(), anyString());

        // Non-www entry never uses the public-visitor fallback cookie clear.
        var corpPoint = point(Enums.RequestMode.corp);
        var corp = controller(corpPoint, Map.of("ok", 1, "real_user_ref", visitorRef));
        when(corp.browserSessions.cookieHash(any(), eq(corpPoint), eq(true), anyString())).thenReturn("stale-cookie-hash");
        corp.applicationInit(corpPoint, true, true, Map.of(), secureRequest(), new MockHttpServletResponse());
        verify(corp.browserSessions, never()).clearCookie(any(), any(), anyBoolean(), anyString());
    }

    @Test void dbaByUserCannotExchangeBootstrap() {
        var point = point(Enums.RequestMode.dba); var controller = controller(point, Map.of("ok", 1));
        var request = new MockHttpServletRequest(); request.setParameter("by_user", "1@localhost");
        var output = (Map<?, ?>) controller.applicationInit(point, false, false,
                Map.of("devUser", "1", "bootstrap", "must-not-be-consumed"), request, new MockHttpServletResponse());
        assertEquals(0, output.get("ok"));
        assertEquals(List.of("e:User substitution is unavailable in dba mode."), output.get("msg"));
        verifyNoInteractions(controller.browserSessions, controller.devAuthResolver, controller.pgRuntime, controller.pgDba);
    }
}
