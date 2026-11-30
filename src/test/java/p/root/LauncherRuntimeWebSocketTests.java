package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.WebSocketSession;
import p.dev.LauncherAdmission;
import p.dev.LauncherLifecycle;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class LauncherRuntimeWebSocketTests {
    @Test void closesAdmissionBetweenBatchesAndWaitsForAlreadyAdmittedPollSendAndCompletion() throws Exception {
        var lifecycle = new LauncherLifecycle(new MockEnvironment().withProperty("typeser.launcher.run-id", UUID.randomUUID().toString()), org.mockito.Mockito.mock(p.root.EventJournal.class), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class));
        var admission = (LauncherAdmission) ReflectionTestUtils.getField(lifecycle, "admission");
        var pollEntered = new CountDownLatch(1); var releasePoll = new CountDownLatch(1);
        var completionEntered = new CountDownLatch(1); var releaseCompletion = new CountDownLatch(1);
        var completionFinished = new CountDownLatch(1);
        var runtime = mock(CServicePgRuntime.class);
        when(runtime.webSocketPhase(any(), any())).thenAnswer(call -> {
            var request = (PgRequest) call.getArgument(0);
            if (((Map<?, ?>) request.data()).get("phase").equals("poll")) {
                pollEntered.countDown(); assertThat(releasePoll.await(5, TimeUnit.SECONDS)).isTrue();
                assertThat(Thread.currentThread().isInterrupted()).isFalse();
                return Map.of("ok", 1, "type_id", "10909", "relation", "123", "batch", List.of(
                        Map.of("record", Map.of("2", "one"), "receipt", Map.of("tid", "(0,1)", "xmin", "42"))));
            }
            completionEntered.countDown(); assertThat(releaseCompletion.await(5, TimeUnit.SECONDS)).isTrue();
            assertThat(Thread.currentThread().isInterrupted()).isFalse();
            completionFinished.countDown();
            return Map.of("ok", 1);
        });
        var handler = new RuntimeWebSocket(runtime, new ObjectMapper());
        ReflectionTestUtils.setField(handler, "launcherLifecycle", lifecycle);
        var socket = mock(WebSocketSession.class); var open = new AtomicBoolean(true);
        when(socket.isOpen()).thenAnswer(call -> open.get());
        var attributes = new ConcurrentHashMap<String, Object>();
        attributes.put("channel", new RuntimeWebSocket.Channel(new EntityRootEntryPoint(), new PgRequest("web_socket", Map.of()), "10909", 100));
        when(socket.getAttributes()).thenReturn(attributes);
        doAnswer(call -> { open.set(false); return null; }).when(socket).close(any());
        handler.afterConnectionEstablished(socket);
        assertThat(pollEntered.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(admission.closeAndAwait(Duration.ofMillis(20))).isFalse();
        releasePoll.countDown();
        assertThat(completionEntered.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(admission.closeAndAwait(Duration.ZERO)).isFalse();
        releaseCompletion.countDown();
        assertThat(admission.closeAndAwait(Duration.ofSeconds(5))).isTrue();
        assertThat(completionFinished.await(5, TimeUnit.SECONDS)).isTrue();
        var worker = (Thread) attributes.get("worker"); worker.join(5000);
        assertThat(worker.isAlive()).isFalse();
        verify(runtime, times(2)).webSocketPhase(any(), any());
        verify(socket, times(2)).sendMessage(any());
        assertThat(open).isFalse();
    }
}
