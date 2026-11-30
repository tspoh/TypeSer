package p.root;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.core5.http.ClassicHttpRequest;
import org.apache.hc.core5.http.io.support.ClassicRequestBuilder;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PgHttpHookExecutorTests {
    PgHookProtocol.HttpRequest payload(URI url, int timeout, int size, List<PgHookProtocol.SecretBinding> secrets) {
        return new PgHookProtocol.HttpRequest(PgHookProtocol.Method.POST,url,List.of(new PgHookProtocol.Header("Content-Type","application/json")),
                new PgHookProtocol.Body(PgHookProtocol.Encoding.UTF8,"{\"input\":\"fixture\"}"),secrets,timeout,size);
    }
    MockEnvironment environment() {
        return new MockEnvironment().withProperty("r1.hooks.http.destinations","api.example.test")
                .withProperty("r1.hooks.http.secrets.fixture.destinations","api.example.test")
                .withProperty("r1.hooks.http.secrets.fixture.configurations","independent_fixture")
                .withProperty("r1.hooks.http.secrets.fixture.header","Authorization")
                .withProperty("r1.hooks.http.secrets.fixture.prefix","Bearer ")
                .withProperty("r1.hooks.http.secrets.fixture.value","synthetic-secret");
    }
    CloseableHttpClient localClient() {
        return HttpClients.custom().disableAutomaticRetries().disableRedirectHandling().disableContentCompression()
                .disableCookieManagement().disableAuthCaching().build();
    }
    @Test void localStubRetainsBinaryNon2xxHeadersAndInjection() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var auth = new AtomicReference<String>(); var body = new AtomicReference<byte[]>(); var calls = new AtomicInteger();
        byte[] bytes = new byte[]{0,-1,13,10,65};
        server.createContext("/operation",exchange -> {
            calls.incrementAndGet(); auth.set(exchange.getRequestHeaders().getFirst("Authorization")); body.set(exchange.getRequestBody().readAllBytes());
            exchange.getResponseHeaders().add("X-Fixture","raw-response"); exchange.sendResponseHeaders(429,bytes.length);
            exchange.getResponseBody().write(bytes); exchange.close();
        });
        server.start();
        try (var localClient = localClient()) {
            var transport = mock(CloseableHttpClient.class);
            when(transport.executeOpen(any(),any(),any())).thenAnswer(invocation -> {
                ClassicHttpRequest outgoing = invocation.getArgument(1);
                var redirected = ClassicRequestBuilder.create(outgoing.getMethod()).setUri("http://127.0.0.1:"+server.getAddress().getPort()+"/operation")
                        .setHeaders(outgoing.getHeaders()).setEntity(outgoing.getEntity()).build();
                return localClient.executeOpen(null,redirected,null);
            });
            var executor = new PgHttpHookExecutor(environment(),host -> new InetAddress[]{InetAddress.getByAddress(new byte[]{8,8,8,8})},timeout -> transport);
            var request = payload(URI.create("https://api.example.test/operation"),3000,65536,List.of(new PgHookProtocol.SecretBinding("fixture","Authorization","Bearer ")));
            var result = executor.execute(request,new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp"));
            assertEquals("response",result.outcome()); assertEquals(429,result.status());
            assertArrayEquals(bytes,Base64.getDecoder().decode(result.body_base64()));
            assertTrue(result.headers().stream().anyMatch(header -> header.name().equalsIgnoreCase("x-fixture") && header.value().equals("raw-response")));
            assertEquals("Bearer synthetic-secret",auth.get()); assertEquals(1,calls.get());
            assertEquals("{\"input\":\"fixture\"}",new String(body.get(),java.nio.charset.StandardCharsets.UTF_8));
            assertFalse(request.toString().contains("synthetic-secret")); assertFalse(result.toString().contains("synthetic-secret"));
        } finally { server.stop(0); }
    }
    @Test void destinationAddressBindingAndScopeFailBeforeSend() throws Exception {
        var client = mock(CloseableHttpClient.class); var publicAddress = InetAddress.getByAddress(new byte[]{8,8,8,8});
        var executor = new PgHttpHookExecutor(environment(),host -> new InetAddress[]{publicAddress},timeout -> client);
        var authority = new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp");
        for (String destination : List.of("http://api.example.test/action","https://api.example.test:444/action","https://other.test/action","https://169.254.169.254/latest")) {
            assertEquals("not_sent",executor.execute(payload(URI.create(destination),100,500,List.of()),authority).outcome());
        }
        assertEquals("not_sent",executor.execute(payload(URI.create("https://api.example.test/action"),100,500,
                List.of(new PgHookProtocol.SecretBinding("unknown","Authorization","Bearer "))),authority).outcome());
        assertEquals("not_sent",executor.execute(payload(URI.create("https://api.example.test/action"),100,500,
                List.of(new PgHookProtocol.SecretBinding("fixture","Authorization","Bearer "))),new PgHookRunner.Authority("other",1,(byte)1,"corp")).outcome());
        var privateResolver = new PgHttpHookExecutor(environment(),host -> new InetAddress[]{InetAddress.getByAddress(new byte[]{127,0,0,1})},timeout -> client);
        assertEquals("not_sent",privateResolver.execute(payload(URI.create("https://api.example.test/action"),100,500,List.of()),authority).outcome());
        verifyNoInteractions(client);
    }
    @Test void possibleSendFailureIsUnknownWithoutRetry() throws Exception {
        var client = mock(CloseableHttpClient.class);
        when(client.executeOpen(any(),any(),any())).thenThrow(new IllegalStateException("fixture transport failure"));
        var executor = new PgHttpHookExecutor(environment(),host -> new InetAddress[]{InetAddress.getByAddress(new byte[]{8,8,8,8})},timeout -> client);
        var result = executor.execute(payload(URI.create("https://api.example.test/action"),100,500,List.of()),new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp"));
        assertEquals("unknown",result.outcome()); verify(client,times(1)).executeOpen(any(),any(),any());
    }

    @Test void rebindToPrivateAddressIsRejectedAtConnectionResolution() throws Exception {
        var resolutions = new AtomicInteger();
        var executor = new PgHttpHookExecutor(environment(),host -> new InetAddress[]{InetAddress.getByAddress(
                resolutions.incrementAndGet() == 1 ? new byte[]{8,8,8,8} : new byte[]{127,0,0,1})},null);
        var result = executor.execute(payload(URI.create("https://api.example.test/action"),1000,500,List.of()),
                new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp"));
        assertEquals("unknown",result.outcome()); assertEquals(2,resolutions.get());
    }

    @Test void redirectAndRetryStatusStayRawAndOversizeStopsWithUnknown() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var calls = new AtomicInteger(); var followed = new AtomicInteger();
        server.createContext("/operation",exchange -> {
            exchange.getRequestBody().readAllBytes(); int attempt = calls.incrementAndGet();
            exchange.getResponseHeaders().add("Location","/followed"); exchange.getResponseHeaders().add("Retry-After","0");
            int code = attempt == 1 ? 302 : 503;
            exchange.sendResponseHeaders(code,6); exchange.getResponseBody().write(new byte[]{0,1,2,3,4,5}); exchange.close();
        });
        server.createContext("/followed",exchange -> { followed.incrementAndGet(); exchange.sendResponseHeaders(200,-1); exchange.close(); });
        server.start();
        try (var localClient = localClient()) {
            var transport = mock(CloseableHttpClient.class);
            when(transport.executeOpen(any(),any(),any())).thenAnswer(invocation -> {
                ClassicHttpRequest outgoing = invocation.getArgument(1);
                return localClient.executeOpen(null,ClassicRequestBuilder.create(outgoing.getMethod())
                        .setUri("http://127.0.0.1:"+server.getAddress().getPort()+"/operation")
                        .setHeaders(outgoing.getHeaders()).setEntity(outgoing.getEntity()).build(),null);
            });
            var executor = new PgHttpHookExecutor(environment(),host -> new InetAddress[]{InetAddress.getByAddress(new byte[]{8,8,8,8})},timeout -> transport);
            var authority = new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp");
            var uri = URI.create("https://api.example.test/operation");
            assertEquals(302,executor.execute(payload(uri,3000,100,List.of()),authority).status());
            assertEquals(503,executor.execute(payload(uri,3000,100,List.of()),authority).status());
            assertEquals("unknown",executor.execute(payload(uri,3000,5,List.of()),authority).outcome());
            assertEquals(3,calls.get()); assertEquals(0,followed.get());
        } finally { server.stop(0); }
    }

    @Test void missingSecretAndRequestBoundsFailBeforeClientCreation() throws Exception {
        var creates = new AtomicInteger();
        var executor = new PgHttpHookExecutor(environment().withProperty("r1.hooks.http.secrets.fixture.value",""),
                host -> new InetAddress[]{InetAddress.getByAddress(new byte[]{8,8,8,8})},timeout -> { creates.incrementAndGet(); return mock(CloseableHttpClient.class); });
        var authority = new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp");
        var uri = URI.create("https://api.example.test/operation");
        assertEquals("not_sent",executor.execute(payload(uri,100,500,List.of(new PgHookProtocol.SecretBinding("fixture","Authorization","Bearer "))),authority).outcome());
        assertEquals("not_sent",executor.execute(payload(uri,30001,500,List.of()),authority).outcome());
        assertEquals("not_sent",executor.execute(payload(uri,100,65537,List.of()),authority).outcome());
        assertEquals(0,creates.get());
    }
}
