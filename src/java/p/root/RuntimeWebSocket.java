package p.root;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Autowired;
import p.dev.LauncherAdmission;
import p.dev.LauncherLifecycle;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Socket lifecycle only. PG owns admission, record selection and completion. */
@Component
public final class RuntimeWebSocket extends TextWebSocketHandler implements HandshakeInterceptor {
    private final CServicePgRuntime runtime;
    private final ObjectMapper mapper;
    private final Set<WebSocketSession> sessions = ConcurrentHashMap.newKeySet();

    @Autowired(required = false)
    private LauncherLifecycle launcherLifecycle;

    record Channel(EntityRootEntryPoint entry, PgRequest request, String type, long pollMillis) {}

    public RuntimeWebSocket(CServicePgRuntime runtime, ObjectMapper mapper) {
        this.runtime = runtime;
        this.mapper = mapper;
    }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   org.springframework.web.socket.WebSocketHandler handler,
                                   Map<String, Object> attributes) {
        if (!(request instanceof ServletServerHttpRequest servlet)) return false;
        var http = servlet.getServletRequest();
        var entry = (EntityRootEntryPoint) http.getAttribute("entryPoint");
        var cookie = (String) http.getAttribute("browserCookieHash");
        var origin = (String) http.getAttribute("browserOrigin");
        if (entry == null || cookie == null || origin == null) {
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }
        var input = new PgRequest("web_socket", Map.of("phase", "open"),
                Boolean.TRUE.equals(http.getAttribute("productionRuntime")), http.getParameter("pg_version"),
                http.getParameter("deploy_version"), false, "", cookie, origin, "", http.getParameter("by_user"));
        var opened = runtime.webSocketPhase(input, entry);
        if (!PgResponse.successful(opened)) {
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }
        var type = (String) opened.get("type_id");
        var interval = ((Number) opened.get("poll_ms")).longValue();
        if (type == null || interval < 100 || interval > 60000) throw new IllegalStateException("Invalid PG WebSocket admission");
        attributes.put("channel", new Channel(entry, input, type, interval));
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                org.springframework.web.socket.WebSocketHandler handler, Exception exception) {}

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        var channel = (Channel) session.getAttributes().get("channel");
        sessions.add(session);
        session.sendMessage(new TextMessage(mapper.writeValueAsString(Map.of("ready", true, "type_id", channel.type()))));
        var disconnected = new CountDownLatch(1);
        session.getAttributes().put("disconnected", disconnected);
        var worker = Thread.ofVirtual().unstarted(() -> pump(session, channel, disconnected));
        session.getAttributes().put("worker", worker);
        worker.start();
    }

    private Map<String, Object> phase(Channel channel, Map<String, Object> data) {
        var base = channel.request();
        return runtime.webSocketPhase(new PgRequest("web_socket", data, base.production(), base.pgVersion(),
                base.deployVersion(), false, "", base.browserCookieHash(), base.browserOrigin(), "", base.byUser()), channel.entry());
    }

    @SuppressWarnings("unchecked")
    void deliver(WebSocketSession session, Channel channel, Map<String, Object> selected) throws Exception {
        if (!PgResponse.successful(selected) || !channel.type().equals(selected.get("type_id"))) {
            throw new IllegalStateException("WebSocket polling admission changed");
        }
        var batch = (List<Map<String, Object>>) selected.get("batch");
        if (batch.isEmpty() || !session.isOpen()) return;
        var records = batch.stream().map(row -> row.get("record")).toList();
        var receipts = batch.stream().map(row -> row.get("receipt")).toList();
        // The JDBC call/publication lock has ended before any network I/O.
        session.sendMessage(new TextMessage(mapper.writeValueAsString(Map.of("type_id", channel.type(), "records", records))));
        var completed = phase(channel, Map.of("phase", "complete", "relation", selected.get("relation"), "receipts", receipts));
        if (!PgResponse.successful(completed)) throw new IllegalStateException("WebSocket completion rejected");
    }

    private void pump(WebSocketSession session, Channel channel, CountDownLatch disconnected) {
        try {
            while (session.isOpen() && disconnected.getCount() != 0 && !Thread.currentThread().isInterrupted()
                    && (launcherLifecycle == null || launcherLifecycle.accepting())) {
                try (var work = launcherLifecycle == null ? null : launcherLifecycle.enter()) {
                    deliver(session, channel, phase(channel, Map.of("phase", "poll")));
                }
                if (disconnected.await(channel.pollMillis(), TimeUnit.MILLISECONDS)) break;
            }
        } catch (LauncherAdmission.Closed closing) {
            // Admission closed between the loop check and enter; no PG phase was started.
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (Exception failure) {
            // Do not retry an uncertain send/completion or discard pending records.
            org.slf4j.LoggerFactory.getLogger(RuntimeWebSocket.class).warn("WebSocket transport stopped", failure);
        } finally {
            try { session.close(CloseStatus.SERVER_ERROR); } catch (Exception ignored) { /* Transport is already closed. */ }
            sessions.remove(session);
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        session.close(CloseStatus.NOT_ACCEPTABLE);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        sessions.remove(session);
        // Wake an idle poller. An active JDBC phase must finish draining its journal.
        if (session.getAttributes().get("disconnected") instanceof CountDownLatch signal) signal.countDown();
    }

    @PreDestroy
    void stop() throws Exception {
        for (var session : sessions) session.close(CloseStatus.GOING_AWAY);
    }
}
