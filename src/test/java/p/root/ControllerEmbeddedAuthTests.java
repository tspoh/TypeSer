package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ControllerEmbeddedAuthTests {
    @Test void startRoutePassesOnlyNonceAndVerifiedOriginToPgAndDoesNotIssueCookie() throws Exception {
        var controller = new ControllerAuth();
        controller.browserSessions = mock(BrowserSessionService.class);
        controller.pgAuth = mock(CServicePgAuth.class);
        var point = new EntityRootEntryPoint();
        when(controller.browserSessions.requireTrustedOrigin(any(), eq(point)))
                .thenReturn("https://qa-open-ai.fixture.example.test");
        when(controller.pgAuth.call(any(), eq(point))).thenAnswer(call -> {
            PgRequest input = call.getArgument(0);
            assertEquals("embedded_auth_begin", input.proc());
            assertEquals(Map.of("nonce", "00000000-0000-0000-0000-000000000123",
                    "browser_origin", "https://qa-open-ai.fixture.example.test"), input.data());
            return Map.of("ok", 1, "request_id", "public-selector", "session_id", "public-session-selector");
        });
        MockMvcBuilders.standaloneSetup(controller).build().perform(post("/api/auth/embedded/start")
                .requestAttr("entryPoint", point).contentType(MediaType.APPLICATION_JSON)
                .content("{\"nonce\":\"00000000-0000-0000-0000-000000000123\",\"browser_origin\":\"https://evil.example\",\"site_id\":1}"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().doesNotExist("Set-Cookie"))
                .andExpect(jsonPath("$.ok").value(1));
        verify(controller.pgAuth).call(any(), eq(point));
        verify(controller.browserSessions, never()).newCookie();
    }

    @Test void foreignOriginIsRejectedBeforePg() throws Exception {
        var controller = new ControllerAuth();
        controller.browserSessions = new BrowserSessionService(null, org.mockito.Mockito.mock(p.root.EventJournal.class));
        controller.pgAuth = mock(CServicePgAuth.class);
        var point = new EntityRootEntryPoint(); point.setOrigin("https://qa-open-ai.fixture.example.test");
        MockMvcBuilders.standaloneSetup(controller).build().perform(post("/api/auth/embedded/start")
                .requestAttr("entryPoint", point).header("Origin", "https://evil.example")
                .contentType(MediaType.APPLICATION_JSON).content("{\"nonce\":\"ignored\"}"))
                .andExpect(status().isForbidden()).andExpect(header().doesNotExist("Set-Cookie"));
        verifyNoInteractions(controller.pgAuth);
    }
}
