package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import p.App;

import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ControllerGoogleAuthTests {
    @Test void popupTargetResolvesFromSingleOriginAndLocalPortsButExcludesRootAndAuth() {
        var target = point(4420, "fixture_a", 4, Enums.RequestMode.www, "HTTPS://FIXTURE.EXAMPLE.TEST:443/");
        var auth = point(4190, "fixture_a", 4, Enums.RequestMode.auth, "https://auth.fixture.example.test");
        target.getSchema().setAuthOrigin(auth.getOrigin());
        var root = new EntityRootEntryPoint();
        root.setId(0);
        root.setOrigin("https://deploy.fixture.example.test");
        var repo = mock(EntityRootEntryPointRepo.class);
        when(repo.findAllByDeletedFalseOrderById()).thenReturn(List.of(root, auth, target));
        var context = mock(ConfigurableApplicationContext.class);
        when(context.getBean(EntityRootEntryPointRepo.class)).thenReturn(repo);
        var rootContext = new App.RootAppCtxVO(List.of(root, auth, target));
        var controller = controller();
        controller.appCtx = mock(App.AppCtx.class);
        when(controller.appCtx.root()).thenReturn(rootContext);

        for (var origin : new String[]{"https://fixture.example.test", "http://localhost:4421", "http://localhost:4422"}) {
            assertSame(target, controller.getEntryPointByOrigin(mode(origin), auth, true));
        }
        for (var origin : new String[]{"https://other.example", "https://auth.fixture.example.test",
                "https://deploy.fixture.example.test", "http://localhost:4191", "http://localhost:4192"}) {
            assertNull(controller.getEntryPointByOrigin(mode(origin), auth, true));
        }
        target.getSchema().setAuthOrigin("https://another-portal.example.test");
        assertNull(controller.getEntryPointByOrigin(mode(), auth, true));
        verifyNoInteractions(controller.googleOAuth, controller.pgAuth);
    }

    @Test void googleEndpointsRejectMissingOrUntrustedAuthOriginBeforeCookiesOrProviderCalls() {
        var controller = controller();
        var auth = point(4190, "fixture_a", 4, Enums.RequestMode.auth, "https://auth.fixture.example.test");
        for (var origin : new String[]{"", "https://fixture.example.test", "https://other.example"}) {
            var request = new MockHttpServletRequest();
            if (!origin.isEmpty()) request.addHeader("Origin", origin);
            var start = new MockHttpServletResponse();
            assertThrows(Errors.ErrorCritical.class,
                    () -> controller.apiGoogleStart(true, auth, mode(), request, start));
            var finish = new MockHttpServletResponse();
            assertThrows(Errors.ErrorCritical.class,
                    () -> controller.apiGoogleAuth(true, auth, "code", "state", "state", mode(), request, finish));
            assertEquals("no-store", start.getHeader("Cache-Control"));
            assertEquals("no-store", finish.getHeader("Cache-Control"));
            assertNull(start.getHeader("Set-Cookie"));
            assertNull(finish.getHeader("Set-Cookie"));
        }
        verifyNoInteractions(controller.googleOAuth, controller.pgAuth);
    }

    @Test void googleUsesTargetSchemaAndExactCallbackAndPreservesPublicDatabaseFailure() {
        var target = point(4420, "fixture_a", 4, Enums.RequestMode.www, "https://fixture.example.test");
        var controller = new ControllerAuth() {
            @Override EntityRootEntryPoint getEntryPointByOrigin(String mode, EntityRootEntryPoint portal, boolean secure) { return target; }
            @Override ApplicationRegistry applicationRegistry() {
                var environment = new org.springframework.mock.env.MockEnvironment().withProperty("r1.apps.file", ApplicationRegistryTests.fixturePath().toString());
                environment.setActiveProfiles("prod");
                return ApplicationRegistry.load(environment);
            }
        };
        controller.googleOAuth = mock(GoogleOAuthService.class);
        controller.pgAuth = mock(CServicePgAuth.class);
        var auth = point(4190, "fixture_a", 4, Enums.RequestMode.auth, "https://auth.fixture.example.test");
        var request = new MockHttpServletRequest();
        request.addHeader("Origin", "https://auth.fixture.example.test");
        var redirect = "https://auth.fixture.example.test/" + mode() + "/google";
        when(controller.pgAuth.call(argThat(value -> value != null && "auth_context".equals(value.proc())),eq(target)))
                .thenReturn(Map.of("ok",1,"delivery","browser","provider_intent",""));
        when(controller.googleOAuth.begin(target.getSchema(), redirect,""))
                .thenReturn(new GoogleOAuthService.Authorization("https://accounts.google.com/example", "test-state"));
        var start = new MockHttpServletResponse();
        assertEquals(Map.of("ok", 1, "authorization_url", "https://accounts.google.com/example"),
                controller.apiGoogleStart(true, auth, mode(), request, start));
        assertEquals("no-store", start.getHeader("Cache-Control"));
        var cookie = start.getHeader("Set-Cookie");
        assertNotNull(cookie);
        assertTrue(cookie.startsWith("__Host-R1_GOOGLE_OAUTH_STATE=") && cookie.contains("Secure") && cookie.contains("HttpOnly") && cookie.contains("SameSite=Lax"));
        when(controller.googleOAuth.complete(target.getSchema(), "code", "test-state", "test-state", redirect))
                .thenReturn(new GoogleOAuthService.Completion(new GoogleOAuthService.Identity("https://accounts.google.com", "subject", "user@gmail.com",
                        true, true, "Example User", "", "test-refresh"),""));
        var failure = Map.of("ok", 0, "msg", List.of("e:Account is unavailable"));
        when(controller.pgAuth.call(any(), eq(target))).thenReturn(failure);
        var finish = new MockHttpServletResponse();
        assertEquals(failure, controller.apiGoogleAuth(true, auth, "code", "test-state", "test-state", mode(), request, finish));
        assertEquals("no-store", finish.getHeader("Cache-Control"));
        assertTrue(finish.getHeader("Set-Cookie").contains("Max-Age=0"));
        verify(controller.pgAuth).call(argThat(value -> value.data() instanceof Map<?, ?> data
                && "https://fixture.example.test".equals(data.get("browser_origin"))
                && "subject".equals(data.get("subject"))), eq(target));
    }

    private ControllerAuth controller() {
        var result = new ControllerAuth();
        result.googleOAuth = mock(GoogleOAuthService.class);
        result.pgAuth = mock(CServicePgAuth.class);
        return result;
    }

    private String mode() {
        return mode("https://fixture.example.test");
    }

    private String mode(String origin) {
        return Base64.getEncoder().encodeToString(origin.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    private EntityRootEntryPoint point(int id, String schemaName, int localNumber, Enums.RequestMode mode, String origin) {
        var schema = new EntitySchema();
        schema.setId(schemaName);
        schema.setLocalNumber(localNumber);
        var point = new EntityRootEntryPoint();
        point.setId(id);
        point.setSiteId((byte) 1);
        point.setSchema(schema);
        point.setRequestMode(mode);
        point.setOrigin(origin);
        return point;
    }
}
