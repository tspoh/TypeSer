package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class QuickLoginTests {
    @Test void failedBootstrapDoesNotSetCookie() {
        var resolver = mock(DevAuthResolver.class);
        var controller = controller(resolver);
        var point = point();
        when(resolver.resolve(point, "1", "old-hash", "http://localhost:5101"))
                .thenReturn(new DevAuthResolver.Resolution("session:secret", false));
        when(controller.browserSessions.newCookie())
                .thenReturn(new BrowserSessionService.NewCookie("cookie-secret", "new-hash"));
        when(controller.pgDba.call(any(PgRequest.class), eq(point)))
                .thenReturn(Map.of("ok", 0, "msg", "Permission denied"));

        var response = call(controller, point, false, Map.of("devUser", "1"));

        verify(controller.pgDba).call(argThat(request -> request.bootstrap().equals("session:secret")
                && request.newCookieHash().equals("new-hash") && request.applicationInit()), eq(point));
        verify(controller.browserSessions, never()).setCookie(any(), any(), anyBoolean(), anyString(), anyString());
        assertThat(response.get("ok")).isEqualTo(0);
    }

    @Test void successfulBootstrapSetsOpaqueCookie() {
        var resolver = mock(DevAuthResolver.class);
        var controller = controller(resolver);
        var point = point();
        when(resolver.resolve(point, "1", "old-hash", "http://localhost:5101"))
                .thenReturn(new DevAuthResolver.Resolution("session:secret", false));
        when(controller.browserSessions.newCookie())
                .thenReturn(new BrowserSessionService.NewCookie("cookie-secret", "new-hash"));
        when(controller.pgDba.call(any(PgRequest.class), eq(point))).thenReturn(Map.of("ok", 1));
        var servletResponse = new MockHttpServletResponse();

        selectEntry(controller, point);
        controller.applicationInit(point, false, false, Map.of("devUser", "1"), request(), servletResponse);

        verify(controller.browserSessions).setCookie(servletResponse, point, false,
                "http://localhost:5101", "cookie-secret");
    }

    @Test void existingMatchingDevCookieIsNotRotated() {
        var resolver = mock(DevAuthResolver.class);
        var controller = controller(resolver);
        var point = point();
        when(resolver.resolve(point, "1", "old-hash", "http://localhost:5101"))
                .thenReturn(new DevAuthResolver.Resolution("", true));
        when(controller.pgDba.call(any(PgRequest.class), eq(point))).thenReturn(Map.of("ok", 1));

        call(controller, point, false, Map.of("devUser", "1"));

        verify(controller.pgDba).call(argThat(request -> request.bootstrap().isEmpty()
                && request.browserCookieHash().equals("old-hash") && request.newCookieHash().isEmpty()), eq(point));
        verify(controller.browserSessions, never()).newCookie();
    }

    @Test void productionRuntimeNeverUsesQuickLogin() {
        var resolver = mock(DevAuthResolver.class);
        var controller = controller(resolver);
        var point = point();
        point.setRequestMode(Enums.RequestMode.www);
        when(controller.pgRuntime.call(any(PgRequest.class), eq(point))).thenReturn(Map.of("ok", 0));

        controller.applicationInit(point, true, true, Map.of("devUser", "1"), request(), new MockHttpServletResponse());

        verifyNoInteractions(resolver);
        verify(controller.pgRuntime).call(argThat(request -> request.bootstrap().isEmpty()
                && request.production()), eq(point));
    }

    private Map<?, ?> call(ControllerAuth controller, EntityRootEntryPoint point,
                           boolean production, Map<String, Object> body) {
        selectEntry(controller, point);
        return (Map<?, ?>) controller.applicationInit(point, production, false, body,
                request(), new MockHttpServletResponse());
    }

    private MockHttpServletRequest request() {
        var request = new MockHttpServletRequest(); request.setLocalPort(5101); request.setAttribute("isServerSecure", false); return request;
    }

    private void selectEntry(ControllerAuth controller, EntityRootEntryPoint point) {
        controller.appCtx = mock(p.App.AppCtx.class);
        when(controller.appCtx.root()).thenReturn(new p.App.RootAppCtxVO(List.of(point)));
    }

    private ControllerAuth controller(DevAuthResolver resolver) {
        var controller = new ControllerAuth();
        var factory = new StaticListableBeanFactory();
        factory.addBean("resolver", resolver);
        controller.devAuthResolver = factory.getBeanProvider(DevAuthResolver.class);
        controller.pgDba = mock(CServicePgDba.class);
        controller.pgRuntime = mock(CServicePgRuntime.class);
        controller.browserSessions = mock(BrowserSessionService.class);
        when(controller.browserSessions.requireTrustedOrigin(any(), any())).thenReturn("http://localhost:5101");
        when(controller.browserSessions.cookieHash(any(), any(), anyBoolean(), anyString())).thenReturn("old-hash");
        return controller;
    }

    private EntityRootEntryPoint point() {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        var point = new EntityRootEntryPoint();
        point.setId(5100);
        point.setSchema(schema);
        point.setSiteId((byte) 1);
        point.setRequestMode(Enums.RequestMode.dba);
        point.setDeleted(false);
        return point;
    }
}
