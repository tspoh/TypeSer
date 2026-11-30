package p.root;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ControllerExternalAuthTests {
    @Test void providerScopeFollowsRegistryForAnArbitraryConfigurationName() throws Exception {
        var target = point("independent_scope", Enums.RequestMode.www, "https://fixture.example.test");
        var registry = ApplicationRegistry.parse(ApplicationRegistryTests.registryFixture().replace("fixture_a", "independent_scope"));
        var controller = new ControllerAuth() {
            @Override EntityRootEntryPoint getEntryPointByOrigin(String mode, EntityRootEntryPoint portal, boolean secure) { return target; }
            @Override ApplicationRegistry applicationRegistry() { return registry; }
        };
        controller.microsoftSignInEnabled = true;
        controller.externalOAuth = mock(ExternalOAuthService.class);
        controller.googleOAuth = mock(GoogleOAuthService.class);
        controller.pgAuth = mock(CServicePgAuth.class);
        var auth = point("independent_scope", Enums.RequestMode.auth, "https://auth.fixture.example.test");
        var request = new MockHttpServletRequest(); request.addHeader("Origin", auth.getOrigin());
        when(controller.pgAuth.call(argThat(value -> value != null && "auth_context".equals(value.proc())), eq(target)))
                .thenReturn(Map.of("ok", 1, "delivery", "browser", "provider_intent", ""));
        when(controller.externalOAuth.begin(eq(target.getSchema()), eq("microsoft"), anyString(), eq("")))
                .thenReturn(new ExternalOAuthService.Authorization("https://login.microsoftonline.com/fixture", "state", "verifier"));
        var response = new MockHttpServletResponse();
        assertEquals(Map.of("ok", 1, "authorization_url", "https://login.microsoftonline.com/fixture"),
                controller.apiExternalStart(true, auth, mode(), "microsoft", request, response));
        assertEquals(2, response.getHeaders("Set-Cookie").size());
        verify(controller.externalOAuth).begin(target.getSchema(), "microsoft", auth.getOrigin() + "/" + mode() + "/microsoft", "");
    }

    @Test void authRefusalDiagnosticsKeep403AndExposeOnlyFixedSafeMessages() {
        var controller = new ControllerAuth();
        for (var message : List.of("Invalid Microsoft OAuth state", "Microsoft did not verify the email domain owner",
                "Microsoft token exchange failed", "Microsoft signing key retrieval failed")) {
            var response = new MockHttpServletResponse();
            controller.rejectAuthRequest(new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, message), response);
            assertEquals(403, response.getStatus());
            assertEquals("no-store", response.getHeader("Cache-Control"));
            assertEquals(message, response.getHeader("X-R1-Auth-Error"));
            assertNull(response.getHeader("Set-Cookie"));
        }
        var privateError = new MockHttpServletResponse();
        controller.rejectAuthRequest(new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API,
                "private-token\r\nInjected: provider-code@example.test"), privateError);
        assertEquals("Authentication request refused", privateError.getHeader("X-R1-Auth-Error"));
        var unrelated = new Errors.ErrorCritical(Errors.ErrorCode.WRONG_PROTOCOL, "protocol failure");
        assertSame(unrelated, assertThrows(Errors.ErrorCritical.class,
                () -> controller.rejectAuthRequest(unrelated, new MockHttpServletResponse())));
    }
    @Test void bothProvidersRequireTrustedSecureAuthOriginBeforeProviderOrCookieAccess() {
        var controller = controller(point("fixture_a", Enums.RequestMode.www, "https://fixture.example.test"));
        var entry = point("fixture_a", Enums.RequestMode.auth, "https://auth.fixture.example.test");
        for (var provider : List.of("apple", "microsoft")) for (var origin : List.of("", "https://evil.example.test")) {
            var request = new MockHttpServletRequest();
            if (!origin.isEmpty()) request.addHeader("Origin", origin);
            var response = new MockHttpServletResponse();
            assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalStart(true, entry, mode(), provider, request, response));
            assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalAuth(true, entry, mode(), provider, "code", "state", request, response));
            assertEquals("no-store", response.getHeader("Cache-Control"));
            assertNull(response.getHeader("Set-Cookie"));
        }
        verifyNoInteractions(controller.externalOAuth, controller.pgAuth);
    }

    @Test void microsoftKeepsTargetSchemaExactCallbackProviderIntentAndDatabaseRefusal() {
        var target = point("fixture_a", Enums.RequestMode.www, "https://fixture.example.test");
        var controller = controller(target);
        controller.microsoftSignInEnabled = true;
        var auth = point("fixture_a", Enums.RequestMode.auth, "https://auth.fixture.example.test");
        var request = new MockHttpServletRequest();
        request.addHeader("Origin", "https://auth.fixture.example.test");
        var redirect = "https://auth.fixture.example.test/" + mode() + "/microsoft";
        when(controller.pgAuth.call(argThat(value -> value != null && "auth_context".equals(value.proc())), eq(target)))
                .thenReturn(Map.of("ok", 1, "delivery", "browser", "provider_intent", ""));
        when(controller.externalOAuth.begin(target.getSchema(), "microsoft", redirect, ""))
                .thenReturn(new ExternalOAuthService.Authorization("https://login.microsoftonline.com/example", "test-state", "test-verifier"));
        var start = new MockHttpServletResponse();
        assertEquals(Map.of("ok", 1, "authorization_url", "https://login.microsoftonline.com/example"),
                controller.apiExternalStart(true, auth, mode(), "microsoft", request, start));
        assertEquals(2, start.getHeaders("Set-Cookie").size());
        for (var cookie : start.getHeaders("Set-Cookie")) assertTrue(cookie.contains("Secure") && cookie.contains("HttpOnly") && cookie.contains("SameSite=Lax"));
        request.setCookies(new Cookie("__Host-R1_MICROSOFT_STATE", "test-state"), new Cookie("__Host-R1_MICROSOFT_PKCE", "test-verifier"));
        when(controller.externalOAuth.complete(target.getSchema(), "microsoft", "code", "test-state", "test-state", "test-verifier", redirect))
                .thenReturn(new ExternalOAuthService.Completion(new ExternalOAuthService.Identity(
                        "https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0", "tenant:subject",
                        "person@example.test", true, true, "Test User", "", "test-refresh"), ""));
        var failure = Map.of("ok", 0, "msg", List.of("e:Account is unavailable"));
        when(controller.pgAuth.call(argThat(value -> value != null && "new_auth".equals(value.proc())), eq(target))).thenReturn(failure);
        var finish = new MockHttpServletResponse();
        assertEquals(failure, controller.apiExternalAuth(true, auth, mode(), "microsoft", "code", "test-state", request, finish));
        assertEquals(2, finish.getHeaders("Set-Cookie").size());
        for (var cookie : finish.getHeaders("Set-Cookie")) assertTrue(cookie.contains("Max-Age=0"));
        verify(controller.pgAuth).call(argThat(value -> value.proc().equals("new_auth") && value.data() instanceof Map<?, ?> data
                && data.get("vendor").equals("microsoft") && data.get("subject").equals("tenant:subject")
                && data.get("email_authoritative").equals(true) && data.get("provider_intent").equals("")), eq(target));
    }

    @Test void appleFormPostOnlyBouncesCodeAndStateNeverCreatesASession() {
        var controller = controller(point("fixture_a", Enums.RequestMode.www, "https://fixture.example.test"));
        controller.appleSignInEnabled = true;
        controller.externalOAuth = new ExternalOAuthService(new org.springframework.mock.env.MockEnvironment());
        var auth = point("fixture_a", Enums.RequestMode.auth, "https://auth.fixture.example.test");
        var request = new MockHttpServletRequest();
        request.addHeader("Origin", "https://appleid.apple.com");
        request.setParameter("code", "apple-code");
        request.setParameter("state", "a".repeat(43) + ".");
        request.setParameter("user", "ignored-untrusted-profile");
        var response = new MockHttpServletResponse();
        controller.appleReturn(true, auth, mode(), request, response);
        assertEquals(303, response.getStatus());
        assertTrue(response.getHeader("Location").startsWith("https://auth.fixture.example.test/" + mode() + "/apple?"));
        assertFalse(response.getHeader("Location").contains("user="));
        assertEquals("no-store", response.getHeader("Cache-Control"));
        assertEquals("no-referrer", response.getHeader("Referrer-Policy"));
        verifyNoInteractions(controller.pgAuth);
        request.setParameter("state", "one", "two");
        assertThrows(Errors.ErrorCritical.class, () -> controller.appleReturn(true, auth, mode(), request, new MockHttpServletResponse()));
    }

    @Test void duplicateProviderStateCookiesAreRefusedBeforeExchange() {
        var controller = controller(point("fixture_a", Enums.RequestMode.www, "https://fixture.example.test"));
        controller.appleSignInEnabled = true;
        var request = new MockHttpServletRequest();
        request.addHeader("Origin", "https://auth.fixture.example.test");
        request.setCookies(new Cookie("__Host-R1_APPLE_STATE", "one"), new Cookie("__Host-R1_APPLE_STATE", "two"));
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalAuth(true,
                point("fixture_a", Enums.RequestMode.auth, "https://auth.fixture.example.test"), mode(), "apple", "code", "state", request, new MockHttpServletResponse()));
        verifyNoInteractions(controller.externalOAuth, controller.pgAuth);
    }

    @Test void excludedConfigurationsAndMismatchedQaTargetsCannotUseExternalProviders() {
        for (var provider : List.of("apple", "microsoft")) for (var configuration : List.of("fixture_b", "fixture_c", "public", "fixture_a")) {
            var controller = controller(point(configuration, Enums.RequestMode.www, "https://fixture.example.test"));
            controller.microsoftSignInEnabled = true;
            controller.appleSignInEnabled = true;
            var authOrigin = configuration.equals("fixture_a") ? "https://qa-auth.fixture.example.test" : "https://auth.fixture.example.test";
            var auth = point(configuration, Enums.RequestMode.auth, authOrigin);
            var request = new MockHttpServletRequest(); request.addHeader("Origin", authOrigin);
            assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalStart(true, auth, mode(), provider, request, new MockHttpServletResponse()));
            assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalAuth(true, auth, mode(), provider, "code", "state", request, new MockHttpServletResponse()));
            verifyNoInteractions(controller.externalOAuth, controller.pgAuth);
        }
    }

    @Test void qaMicrosoftUsesOnlyItsRegisteredPublicTargetAndExactCallback() {
        var target = point("fixture_a", Enums.RequestMode.www, "https://qa-www.fixture.example.test");
        var controller = controller(target); controller.microsoftSignInEnabled = true;
        var auth = point("fixture_a", Enums.RequestMode.auth, "https://qa-auth.fixture.example.test");
        var authMode = Base64.getEncoder().encodeToString("https://qa-www.fixture.example.test".getBytes(StandardCharsets.UTF_8));
        var redirect = "https://qa-auth.fixture.example.test/" + authMode + "/microsoft";
        var request = new MockHttpServletRequest(); request.addHeader("Origin", "https://qa-auth.fixture.example.test");
        when(controller.pgAuth.call(argThat(value -> value != null && "auth_context".equals(value.proc())), eq(target)))
                .thenReturn(Map.of("ok", 1, "delivery", "browser", "provider_intent", ""));
        when(controller.externalOAuth.begin(target.getSchema(), "microsoft", redirect, ""))
                .thenReturn(new ExternalOAuthService.Authorization("https://login.microsoftonline.com/example", "qa-state", "qa-verifier"));
        var response = new MockHttpServletResponse();
        assertEquals(Map.of("ok", 1, "authorization_url", "https://login.microsoftonline.com/example"),
                controller.apiExternalStart(true, auth, authMode, "microsoft", request, response));
        assertEquals(2, response.getHeaders("Set-Cookie").size());
        var context = (Map<?, ?>) controller.authContext(true, auth, authMode, request, new MockHttpServletResponse());
        assertEquals(true, context.get("microsoft_sign_in_enabled"));
        assertEquals(false, context.get("apple_sign_in_enabled"));
    }

    @Test void qaCannotEnableAppleEvenWhenItsProfileFlagIsTrue() {
        var controller = controller(point("fixture_a", Enums.RequestMode.www, "https://qa-www.fixture.example.test"));
        controller.appleSignInEnabled = true;
        var auth = point("fixture_a", Enums.RequestMode.auth, "https://qa-auth.fixture.example.test");
        var authMode = Base64.getEncoder().encodeToString("https://qa-www.fixture.example.test".getBytes(StandardCharsets.UTF_8));
        var request = new MockHttpServletRequest(); request.addHeader("Origin", "https://qa-auth.fixture.example.test");
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalStart(true, auth, authMode, "apple", request, new MockHttpServletResponse()));
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalAuth(true, auth, authMode, "apple", "code", "state", request, new MockHttpServletResponse()));
        var posted = new MockHttpServletRequest(); posted.addHeader("Origin", "https://appleid.apple.com");
        assertThrows(Errors.ErrorCritical.class, () -> controller.appleReturn(true, auth, authMode, posted, new MockHttpServletResponse()));
        verifyNoInteractions(controller.externalOAuth, controller.pgAuth);
    }

    @Test void disabledAppleRejectsStartCompletionAndFormPostBeforeProviderOrDatabaseAccess() {
        var controller = controller(point("fixture_a", Enums.RequestMode.www, "https://fixture.example.test"));
        var auth = point("fixture_a", Enums.RequestMode.auth, "https://auth.fixture.example.test");
        var request = new MockHttpServletRequest(); request.addHeader("Origin", "https://auth.fixture.example.test");
        var start = new MockHttpServletResponse();
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalStart(true, auth, mode(), "apple", request, start));
        assertNull(start.getHeader("Set-Cookie"));
        var finish = new MockHttpServletResponse();
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalAuth(true, auth, mode(), "apple", "code", "state", request, finish));
        assertNull(finish.getHeader("Set-Cookie"));
        var posted = new MockHttpServletRequest(); posted.addHeader("Origin", "https://appleid.apple.com");
        posted.setParameter("code", "apple-code"); posted.setParameter("state", "a".repeat(43) + ".");
        var returned = new MockHttpServletResponse();
        assertThrows(Errors.ErrorCritical.class, () -> controller.appleReturn(true, auth, mode(), posted, returned));
        assertNull(returned.getHeader("Location"));
        verifyNoInteractions(controller.externalOAuth, controller.pgAuth);
    }

    @Test void disabledMicrosoftRejectsStartAndCompletionBeforeProviderDatabaseOrCookieAccess() {
        var controller = controller(point("fixture_a", Enums.RequestMode.www, "https://fixture.example.test"));
        var auth = point("fixture_a", Enums.RequestMode.auth, "https://auth.fixture.example.test");
        var request = new MockHttpServletRequest(); request.addHeader("Origin", "https://auth.fixture.example.test");
        var start = new MockHttpServletResponse();
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalStart(true, auth, mode(), "microsoft", request, start));
        assertNull(start.getHeader("Set-Cookie"));
        var finish = new MockHttpServletResponse();
        assertThrows(Errors.ErrorCritical.class, () -> controller.apiExternalAuth(true, auth, mode(), "microsoft", "code", "state", request, finish));
        assertNull(finish.getHeader("Set-Cookie"));
        verifyNoInteractions(controller.externalOAuth, controller.pgAuth);
    }

    private ControllerAuth controller(EntityRootEntryPoint target) {
        var controller = new ControllerAuth() {
            @Override EntityRootEntryPoint getEntryPointByOrigin(String mode, EntityRootEntryPoint portal, boolean secure) { return target; }
            @Override ApplicationRegistry applicationRegistry() {
                var environment = new org.springframework.mock.env.MockEnvironment().withProperty("r1.apps.file", ApplicationRegistryTests.fixturePath().toString());
                environment.setActiveProfiles("prod");
                return ApplicationRegistry.load(environment);
            }
        };
        controller.externalOAuth = mock(ExternalOAuthService.class);
        controller.googleOAuth = mock(GoogleOAuthService.class);
        controller.pgAuth = mock(CServicePgAuth.class);
        return controller;
    }
    private String mode() { return Base64.getEncoder().encodeToString("https://fixture.example.test".getBytes(StandardCharsets.UTF_8)); }
    private EntityRootEntryPoint point(String name, Enums.RequestMode mode, String origin) {
        var schema = new EntitySchema(); schema.setId(name); schema.setLocalNumber(4);
        var point = new EntityRootEntryPoint(); point.setId(mode == Enums.RequestMode.auth ? 4190 : 4420);
        point.setSiteId((byte) 1); point.setSchema(schema); point.setRequestMode(mode); point.setOrigin(origin); return point;
    }
}
