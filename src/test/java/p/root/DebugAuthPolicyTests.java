package p.root;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class DebugAuthPolicyTests {
    private EntityRootEntryPoint entry(int id, Enums.RequestMode mode) {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        var entry = new EntityRootEntryPoint();
        entry.setId(id);
        entry.setSiteId((byte) 1);
        entry.setSchema(schema);
        entry.setRequestMode(mode);
        entry.setDeleted(false);
        return entry;
    }

    @Test void applicationInitKeepsConfiguredAuthOriginForProxyAndStoredCopy() {
        var target = entry(5420, Enums.RequestMode.www);
        target.getSchema().setAuthOrigin("http://localhost:5192");
        var controller = new ControllerAuth();
        controller.pgRuntime = org.mockito.Mockito.mock(CServicePgRuntime.class);
        controller.browserSessions = org.mockito.Mockito.mock(BrowserSessionService.class);
        var resolver = org.mockito.Mockito.mock(DevAuthResolver.class);
        var beans = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        beans.registerSingleton("resolver", resolver);
        controller.devAuthResolver = beans.getBeanProvider(DevAuthResolver.class);
        controller.appCtx = org.mockito.Mockito.mock(p.App.AppCtx.class);
        org.mockito.Mockito.when(controller.appCtx.root()).thenReturn(new p.App.RootAppCtxVO(java.util.List.of(target)));
        org.mockito.Mockito.when(controller.pgRuntime.call(org.mockito.ArgumentMatchers.any(PgRequest.class),
                org.mockito.ArgumentMatchers.eq(target))).thenReturn(java.util.Map.of("ok", 1));
        for (var port : new int[]{5421, 5422}) {
            var origin = "http://localhost:" + port;
            var request = new org.springframework.mock.web.MockHttpServletRequest();
            request.setLocalPort(port); request.setAttribute("isServerSecure", false);
            var response = new org.springframework.mock.web.MockHttpServletResponse();
            org.mockito.Mockito.when(controller.browserSessions.requireTrustedOrigin(request, target)).thenReturn(origin);
            var result = (java.util.Map<?, ?>) controller.applicationInit(target, port == 5422, false,
                    port == 5422 ? java.util.Map.of("devUser", "1") : java.util.Map.of(), request, response);
            assertThat(result.get("authOrigin")).isEqualTo("http://localhost:5192");
            assertThat(result.get("debug_auth_allowed")).isEqualTo(true);
        }
        org.mockito.Mockito.verifyNoInteractions(resolver);
    }
    @Test void normalizesOnlyLocalIdentifiers() {
        assertThat(DebugAuthPolicy.normalizeAccount(" 4@localhost ")).isEqualTo("4");
        assertThat(DebugAuthPolicy.normalizeAccount("john.doe")).isEqualTo("john.doe");
        for (var input : new String[]{"", " ", "a@example.com", "4@localhost@localhost", "a/b", "a b"})
            assertThatThrownBy(() -> DebugAuthPolicy.normalizeAccount(input)).isInstanceOf(Errors.ErrorCritical.class);
    }

    @Test void requiresLocalProfileAndRegisteredApplicationOrigin() {
        var target = entry(5420, Enums.RequestMode.www);
        assertThat(DebugAuthPolicy.permits(true, false, target, "http://localhost:5421")).isTrue();
        assertThat(DebugAuthPolicy.permits(true, false, target, "http://localhost:5422")).isTrue();
        assertThat(DebugAuthPolicy.permits(false, false, target, "http://localhost:5421")).isFalse();
        assertThat(DebugAuthPolicy.permits(false, false, target, "http://localhost:5422")).isFalse();
        assertThat(DebugAuthPolicy.permits(true, true, target, "http://localhost:5421")).isFalse();
        for (var origin : new String[]{"http://localhost:5423", "https://localhost:5421", "http://example.com:5421", "http://example.com:5422"})
            assertThat(DebugAuthPolicy.permits(true, false, target, origin)).isFalse();
        assertThat(DebugAuthPolicy.permits(true, false, entry(5400, Enums.RequestMode.dba), "http://localhost:5402")).isFalse();
        assertThat(DebugAuthPolicy.permits(true, false, entry(5430, Enums.RequestMode.www), "http://localhost:5431")).isTrue();
    }

    @Test void registeredLocalAuthTransportsAreEligibleButExternalTransportIsNot() {
        var auth = entry(5190, Enums.RequestMode.auth);
        assertThat(DebugAuthPolicy.permitsAuthOrigin(auth, "http://localhost:5191")).isTrue();
        assertThat(DebugAuthPolicy.permitsAuthOrigin(auth, "http://localhost:5192")).isTrue();
        assertThat(DebugAuthPolicy.permitsAuthOrigin(auth, "http://localhost:5193")).isFalse();
        assertThat(DebugAuthPolicy.permitsAuthOrigin(auth, "https://example.com")).isFalse();
    }

    @Test void authContextValidatesItsOwnOriginAndKeepsExternalDebugDisabled() {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        var auth = new EntityRootEntryPoint();
        auth.setId(5190);
        auth.setSiteId((byte) 1);
        auth.setSchema(schema);
        auth.setRequestMode(Enums.RequestMode.auth);
        auth.setOrigin("https://auth.example");
        var target = new EntityRootEntryPoint();
        target.setId(5420);
        target.setSiteId((byte) 1);
        target.setSchema(schema);
        target.setRequestMode(Enums.RequestMode.www);
        var controller = new ControllerAuth() {
            @Override EntityRootEntryPoint getEntryPointByOrigin(String authMode, EntityRootEntryPoint portal, boolean secure) { return target; }
            @Override String originFromAuthMode(String authMode) { return "http://localhost:5421"; }
            @Override ApplicationRegistry applicationRegistry() {
                var environment = new org.springframework.mock.env.MockEnvironment()
                        .withProperty("r1.apps.file", ApplicationRegistryTests.fixturePath().toString());
                environment.setActiveProfiles("prod");
                return ApplicationRegistry.load(environment);
            }
        };
        var beans = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        beans.registerSingleton("resolver", org.mockito.Mockito.mock(DevAuthResolver.class));
        controller.devAuthResolver = beans.getBeanProvider(DevAuthResolver.class);
        controller.googleOAuth = org.mockito.Mockito.mock(GoogleOAuthService.class);
        controller.pgAuth=org.mockito.Mockito.mock(CServicePgAuth.class);
        org.mockito.Mockito.when(controller.pgAuth.call(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.eq(target)))
                .thenReturn(java.util.Map.of("ok",1,"delivery","browser","provider_intent",""));
        var request = new org.springframework.mock.web.MockHttpServletRequest();
        var response = new org.springframework.mock.web.MockHttpServletResponse();
        request.addHeader("Origin", "http://localhost:5191");
        assertThat(controller.authContext(false, auth, "unused", request, response))
                .isEqualTo(java.util.Map.of("ok", 1, "opener_origin", "http://localhost:5421", "debug_allowed", true,
                        "delivery", "browser", "provider_intent", "", "external_providers_allowed", false,
                        "google_sign_in_enabled", false, "apple_sign_in_enabled", false, "microsoft_sign_in_enabled", false));
        assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
        request.removeHeader("Origin");
        request.addHeader("Origin", "http://localhost:5192");
        assertThat(controller.authContext(false, auth, "unused", request, response))
                .isEqualTo(java.util.Map.of("ok", 1, "opener_origin", "http://localhost:5421", "debug_allowed", true,
                        "delivery", "browser", "provider_intent", "", "external_providers_allowed", false,
                        "google_sign_in_enabled", false, "apple_sign_in_enabled", false, "microsoft_sign_in_enabled", false));
        request.removeHeader("Origin");
        request.addHeader("Origin", "https://auth.example");
        assertThat(controller.authContext(true, auth, "unused", request, response))
                .isEqualTo(java.util.Map.of("ok", 1, "opener_origin", "http://localhost:5421", "debug_allowed", false,
                        "delivery", "browser", "provider_intent", "", "external_providers_allowed", false,
                        "google_sign_in_enabled", false, "apple_sign_in_enabled", false, "microsoft_sign_in_enabled", false));
        request.removeHeader("Origin");
        request.addHeader("Origin", "https://other.example");
        assertThatThrownBy(() -> controller.authContext(true, auth, "unused", request, response))
                .isInstanceOf(Errors.ErrorCritical.class).hasMessage("Trusted auth Origin is required");
        request.removeHeader("Origin");
        assertThatThrownBy(() -> controller.authContext(false, auth, "unused", request, response))
                .isInstanceOf(Errors.ErrorCritical.class).hasMessage("Trusted auth Origin is required");
    }
}
