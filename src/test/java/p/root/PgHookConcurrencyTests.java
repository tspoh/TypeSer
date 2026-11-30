package p.root;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.ObjectMapper;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.core5.http.ClassicHttpRequest;
import org.apache.hc.core5.http.io.support.ClassicRequestBuilder;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PgHookConcurrencyTests {
    @Test void parallelRunnerClaimsOnceWhileSlowHttpReleasesItsPhaseLease() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var arrived = new CountDownLatch(1); var release = new CountDownLatch(1);
        var executions = new AtomicInteger(); var completions = new AtomicInteger();
        byte[] bytes = {0,-1,10};
        server.createContext("/operation", exchange -> {
            executions.incrementAndGet(); exchange.getRequestBody().readAllBytes(); arrived.countDown();
            try {
                if (!release.await(5,TimeUnit.SECONDS)) throw new java.io.IOException("Fixture release timed out");
                exchange.sendResponseHeaders(429,bytes.length); exchange.getResponseBody().write(bytes);
            } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            finally { exchange.close(); }
        });
        server.start();
        try (var client = HttpClients.custom().disableAutomaticRetries().disableRedirectHandling()
                .disableContentCompression().disableCookieManagement().disableAuthCaching().build();
             var workers = Executors.newFixedThreadPool(2)) {
            var transport = mock(CloseableHttpClient.class);
            when(transport.executeOpen(any(),any(),any())).thenAnswer(invocation -> {
                ClassicHttpRequest request = invocation.getArgument(1);
                return client.executeOpen(null,ClassicRequestBuilder.create(request.getMethod())
                        .setUri("http://127.0.0.1:"+server.getAddress().getPort()+"/operation")
                        .setHeaders(request.getHeaders()).setEntity(request.getEntity()).build(),null);
            });
            var http = new PgHttpHookExecutor(new MockEnvironment().withProperty("r1.hooks.http.destinations","api.example.test"),
                    host -> new InetAddress[]{InetAddress.getByAddress(new byte[]{8,8,8,8})}, timeout -> transport);
            var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
            var phaseLease = new Semaphore(1); var claimed = new AtomicBoolean();
            var continuation = new PgHookRunner.Continuation() {
                public PgHookProtocol.Terminal claim(PgHookProtocol.HttpHook issued) {
                    assertTrue(phaseLease.tryAcquire());
                    try {
                        return new PgHookProtocol.Terminal(claimed.compareAndSet(false,true)
                            ? Map.of("ok",1,"claimed",true,"receipt_token","bfae4e45-af0d-4e08-8a63-fab4b00823b7")
                            : Map.of("ok",0,"claimed",false,"code","hook_uncertain","er","No automatic retry is permitted."));
                    } finally { phaseLease.release(); }
                }
                public PgHookProtocol.Phase complete(PgHookProtocol.HttpHook issued,PgHookProtocol.HttpResult raw) {
                    assertTrue(phaseLease.tryAcquire());
                    try {
                        completions.incrementAndGet(); assertEquals(429,raw.status());
                        assertArrayEquals(bytes,Base64.getDecoder().decode(raw.body_base64()));
                        return new PgHookProtocol.Terminal(Map.of("ok",1));
                    } finally { phaseLease.release(); }
                }
            };
            var runner = new PgHookRunner(http); var authority = new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp");
            var first = workers.submit(() -> runner.run(hook,authority,continuation));
            assertTrue(arrived.await(5,TimeUnit.SECONDS),"The deterministic HTTP must still be pending");
            assertTrue(phaseLease.tryAcquire(),"An unrelated phase can acquire the released lease during HTTP");
            phaseLease.release();
            var second = workers.submit(() -> runner.run(hook,authority,continuation));
            var refusal = second.get(5,TimeUnit.SECONDS);
            assertEquals(0,refusal.get("ok")); assertEquals("hook_uncertain",refusal.get("code"));
            assertFalse(refusal.containsKey("receipt_token"));
            assertEquals(1,executions.get()); assertEquals(0,completions.get());
            release.countDown();
            assertEquals(1,first.get(5,TimeUnit.SECONDS).get("ok"));
            assertEquals(1,executions.get()); assertEquals(1,completions.get());
        } finally { release.countDown(); server.stop(0); }
    }
}
