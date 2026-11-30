package p.root;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.ServletWebSocketHandlerRegistry;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistration;
import org.springframework.web.socket.server.support.OriginHandshakeInterceptor;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RuntimeWebSocketTests {
    @Test
    void registeredHttpsSiteCanUpgradeThroughAnHttpProxy() throws Exception {
        var environment = new MockEnvironment().withProperty("r1.apps.file", ApplicationRegistryTests.fixturePath().toString());
        environment.setActiveProfiles("qa");
        var handler = new RuntimeWebSocket(mock(CServicePgRuntime.class), new ObjectMapper());
        var registry = mock(ServletWebSocketHandlerRegistry.class);
        var registration = mock(WebSocketHandlerRegistration.class, RETURNS_SELF);
        when(registry.addHandler(handler, "/api/runtime/web_socket")).thenReturn(registration);
        new ConfigWebSocket(handler, environment).registerWebSocketHandlers(registry);

        var origins = ArgumentCaptor.forClass(String[].class);
        verify(registration).setAllowedOrigins(origins.capture());
        assertThat(origins.getValue()).contains("https://qa-admin.fixture-b.example.test")
                .doesNotContain("*", "https://qa-auth.fixture-b.example.test", "https://admin.fixture-b.example.test");
        var originCheck = new OriginHandshakeInterceptor(List.of(origins.getValue()));
        var request = new MockHttpServletRequest("GET", "/api/runtime/web_socket");
        request.setServerName("internal");
        request.addHeader("Origin", "https://qa-admin.fixture-b.example.test");
        assertThat(originCheck.beforeHandshake(new ServletServerHttpRequest(request),
                new ServletServerHttpResponse(new MockHttpServletResponse()), handler, new HashMap<>())).isTrue();

        request.removeHeader("Origin");
        request.addHeader("Origin", "https://unregistered.example.test");
        var denied = new MockHttpServletResponse();
        assertThat(originCheck.beforeHandshake(new ServletServerHttpRequest(request),
                new ServletServerHttpResponse(denied), handler, new HashMap<>())).isFalse();
        assertThat(denied.getStatus()).isEqualTo(403);
    }

    private RuntimeWebSocket.Channel channel() {
        return new RuntimeWebSocket.Channel(new EntityRootEntryPoint(), new PgRequest("web_socket", Map.of()), "10909", 1000);
    }

    private Map<String,Object> batch() {
        return Map.of("ok", 1, "type_id", "10909", "relation", "123", "batch", List.of(
                Map.of("record", Map.of("2", "one", "3", "hello"), "receipt", Map.of("tid", "(0,1)", "xmin", "42")),
                Map.of("record", Map.of("2", "two", "3", "world"), "receipt", Map.of("tid", "(0,2)", "xmin", "42"))));
    }

    @Test
    void closingBrowserLetsAnActivePollDrainBeforeTheWorkerExits() throws Exception {
        var entered = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var drained = new java.util.concurrent.CountDownLatch(1);
        var runtime = mock(CServicePgRuntime.class);
        when(runtime.webSocketPhase(any(), any())).thenAnswer(call -> {
            entered.countDown();
            if (release.await(5, java.util.concurrent.TimeUnit.SECONDS)) drained.countDown();
            return Map.of("ok", 1, "type_id", "10909", "batch", List.of());
        });
        var socket = mock(WebSocketSession.class);
        var attributes = new java.util.concurrent.ConcurrentHashMap<String,Object>();
        attributes.put("channel", channel());
        when(socket.getAttributes()).thenReturn(attributes);
        when(socket.isOpen()).thenReturn(true);
        var handler = new RuntimeWebSocket(runtime, new ObjectMapper());
        handler.afterConnectionEstablished(socket);
        assertThat(entered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        handler.afterConnectionClosed(socket, org.springframework.web.socket.CloseStatus.NORMAL);
        release.countDown();
        var worker = (Thread) attributes.get("worker");
        worker.join(5000);
        assertThat(worker.isAlive()).isFalse();
        assertThat(drained.getCount()).isZero();
        verify(runtime, times(1)).webSocketPhase(any(), any());
    }

    @Test
    void sendsOneArrayWithoutPrivateReceiptsThenCompletesExactBatch() throws Exception {
        var runtime = mock(CServicePgRuntime.class);
        when(runtime.webSocketPhase(any(), any())).thenReturn(Map.of("ok", 1, "cleared", 2));
        var socket = mock(WebSocketSession.class);
        when(socket.isOpen()).thenReturn(true);
        var mapper = new ObjectMapper();
        var handler = new RuntimeWebSocket(runtime, mapper);
        handler.deliver(socket, channel(), batch());
        var sent = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
        var request = org.mockito.ArgumentCaptor.forClass(PgRequest.class);
        var order = inOrder(socket, runtime);
        order.verify(socket).isOpen();
        order.verify(socket).sendMessage(sent.capture());
        order.verify(runtime).webSocketPhase(request.capture(), any());
        var wire = mapper.readTree(sent.getValue().getPayload());
        assertThat(wire.get("records").size()).isEqualTo(2);
        assertThat(wire.has("receipt")).isFalse();
        assertThat(sent.getValue().getPayload()).doesNotContain("xmin", "tid", "relation");
        assertThat(request.getValue().data()).isEqualTo(Map.of("phase", "complete", "relation", "123",
                "receipts", List.of(Map.of("tid", "(0,1)", "xmin", "42"), Map.of("tid", "(0,2)", "xmin", "42"))));
    }

    @Test
    void failedSendNeverClearsOrRetries() throws Exception {
        var runtime = mock(CServicePgRuntime.class);
        var socket = mock(WebSocketSession.class);
        when(socket.isOpen()).thenReturn(true);
        doThrow(new IOException("disconnected")).when(socket).sendMessage(any());
        var handler = new RuntimeWebSocket(runtime, new ObjectMapper());
        assertThatThrownBy(() -> handler.deliver(socket, channel(), batch())).isInstanceOf(IOException.class);
        verifyNoInteractions(runtime);
        verify(socket, times(1)).sendMessage(any());
    }

    @Test
    void closedSocketAndEmptyBatchDoNotClear() throws Exception {
        var runtime = mock(CServicePgRuntime.class);
        var socket = mock(WebSocketSession.class);
        var handler = new RuntimeWebSocket(runtime, new ObjectMapper());
        handler.deliver(socket, channel(), batch());
        when(socket.isOpen()).thenReturn(true);
        handler.deliver(socket, channel(), Map.of("ok",1,"type_id","10909","batch",List.of()));
        verify(socket, never()).sendMessage(any());
        verifyNoInteractions(runtime);
    }

    @Test
    void admissionFailureAndTypeChangeStopBeforeSend() throws Exception {
        var runtime = mock(CServicePgRuntime.class);
        var socket = mock(WebSocketSession.class);
        var handler = new RuntimeWebSocket(runtime, new ObjectMapper());
        assertThatThrownBy(() -> handler.deliver(socket, channel(), Map.of("ok",0))).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> handler.deliver(socket, channel(), Map.of("ok",1,"type_id","10910"))).isInstanceOf(IllegalStateException.class);
        verifyNoInteractions(socket, runtime);
    }
}
