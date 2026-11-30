package p.root;

import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import java.net.InetAddress;
import java.net.URI;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.classic.methods.HttpUriRequestBase;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.ManagedHttpClientConnectionFactory;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.config.Http1Config;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.util.Timeout;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Executors;

@Service
public final class PgHttpHookExecutor {
    private final Environment environment;
    interface AddressResolver { InetAddress[] resolve(String host) throws java.net.UnknownHostException; }
    interface ClientFactory { CloseableHttpClient create(int timeout); }
    private final AddressResolver addresses;
    private final ClientFactory clients;
    @org.springframework.beans.factory.annotation.Autowired
    public PgHttpHookExecutor(Environment environment) {
        this(environment, InetAddress::getAllByName, null);
    }
    PgHttpHookExecutor(Environment environment, AddressResolver addresses, ClientFactory clients) {
        this.environment = environment; this.addresses = addresses; this.clients = clients == null ? this::newClient : clients;
    }

    private CloseableHttpClient newClient(int timeout) {
        var connections = PoolingHttpClientConnectionManagerBuilder.create()
                .setDnsResolver(new DnsResolver() {
                    public InetAddress[] resolve(String host) throws java.net.UnknownHostException { return publicAddresses(host); }
                    public String resolveCanonicalHostname(String host) { return host; }
                })
                .setConnectionFactory(ManagedHttpClientConnectionFactory.builder().http1Config(Http1Config.custom()
                        .setMaxHeaderCount(128).setMaxLineLength(16384).build()).build())
                .setDefaultConnectionConfig(ConnectionConfig.custom().setConnectTimeout(Timeout.ofMilliseconds(Math.min(10000, timeout)))
                        .setSocketTimeout(Timeout.ofMilliseconds(timeout)).build()).setMaxConnTotal(1).setMaxConnPerRoute(1).build();
        return HttpClients.custom().setConnectionManager(connections).disableAutomaticRetries().disableRedirectHandling()
                .disableCookieManagement().disableAuthCaching().disableContentCompression()
                .setDefaultRequestConfig(RequestConfig.custom().setAuthenticationEnabled(false)
                        .setConnectionRequestTimeout(Timeout.ofMilliseconds(timeout)).setResponseTimeout(Timeout.ofMilliseconds(timeout)).build()).build();
    }

    private InetAddress[] publicAddresses(String host) throws java.net.UnknownHostException {
        InetAddress[] resolved = addresses.resolve(host);
        if (resolved.length == 0) throw new IllegalArgumentException("Hook destination has no addresses");
        for (InetAddress address : resolved) {
            byte[] bytes = address.getAddress();
            if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                    || address.isSiteLocalAddress() || address.isMulticastAddress()
                    || bytes.length == 4 && ((bytes[0] & 255) == 0 || (bytes[0] & 255) >= 224
                    || (bytes[0] & 255) == 100 && (bytes[1] & 255) >= 64 && (bytes[1] & 255) <= 127)
                    || bytes.length == 16 && (bytes[0] & 254) == 252) throw new IllegalArgumentException("Hook address is not public");
        }
        return resolved;
    }

    public void validate(PgHookProtocol.HttpRequest request, PgHookRunner.Authority authority) {
        URI url = request.url();
        if (!"https".equals(url.getScheme()) || url.getPort() != -1 && url.getPort() != 443
                || !configured("r1.hooks.http.destinations", url.getHost())) throw new IllegalArgumentException("Hook destination is not permitted");
        try {
            publicAddresses(url.getHost());
        } catch (java.net.UnknownHostException failure) { throw new IllegalArgumentException("Hook destination cannot be resolved"); }
        byte[] body = body(request);
        if (body.length > 32768 || request.timeoutMs() < 1 || request.timeoutMs() > 30000
                || request.maxResponseBytes() < 1 || request.maxResponseBytes() > 65536) throw new IllegalArgumentException("Hook transport bound exceeded");
        var names = new HashSet<String>();
        for (var header : request.headers()) {
            String name = header.name().toLowerCase(java.util.Locale.ROOT);
            if (!names.add(name) || List.of("authorization", "proxy-authorization", "cookie", "host", "content-length", "connection", "upgrade", "expect").contains(name))
                throw new IllegalArgumentException("Hook header is forbidden or duplicated");
        }
        for (var binding : request.secretBindings()) {
            if (!names.add(binding.name().toLowerCase(java.util.Locale.ROOT))) throw new IllegalArgumentException("Duplicate secret header");
            resolve(binding, authority, url);
        }
    }

    private boolean configured(String key, String value) {
        return java.util.Arrays.stream(environment.getProperty(key, "").split(",")).map(String::trim).anyMatch(value::equals);
    }
    private String resolve(PgHookProtocol.SecretBinding binding, PgHookRunner.Authority authority, URI url) {
        String path = "r1.hooks.http.secrets." + binding.alias() + ".";
        if (!configured(path + "destinations", url.getHost()) || !configured(path + "configurations", authority.configuration())
                || !binding.name().equalsIgnoreCase(environment.getProperty(path + "header", ""))
                || !binding.prefix().equals(environment.getProperty(path + "prefix", ""))) throw new IllegalArgumentException("Hook secret binding is not permitted");
        String value = environment.getProperty(path + "value", "");
        if (value.isBlank() || value.length() > 4096 || value.contains("\r") || value.contains("\n")) throw new IllegalArgumentException("Hook secret is unavailable");
        return binding.prefix() + value;
    }
    private byte[] body(PgHookProtocol.HttpRequest request) {
        return request.body().encoding() == PgHookProtocol.Encoding.UTF8 ? request.body().value().getBytes(StandardCharsets.UTF_8)
                : Base64.getDecoder().decode(request.body().value());
    }
    public PgHookProtocol.HttpResult execute(PgHookProtocol.HttpRequest payload, PgHookRunner.Authority authority) {
        long start = System.nanoTime();
        final HttpUriRequestBase request;
        try {
            validate(payload, authority);
            request = new HttpUriRequestBase(payload.method().name(), payload.url());
            for (var header : payload.headers()) request.addHeader(header.name(), header.value());
            for (var binding : payload.secretBindings()) request.addHeader(binding.name(), resolve(binding, authority, payload.url()));
            request.setEntity(new ByteArrayEntity(body(payload), null));
        } catch (IllegalArgumentException failure) { return PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.NOT_SENT, elapsed(start)); }
        try (var client = clients.create(payload.timeoutMs()); var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var pending = executor.submit(() -> {
                try (var response = client.executeOpen(null, request, null)) {
                    var headers = new ArrayList<PgHookProtocol.Header>();
                    for (var header : response.getHeaders()) headers.add(new PgHookProtocol.Header(header.getName(), header.getValue()));
                    int headerBytes = headers.stream().mapToInt(h -> h.name().length() + h.value().length()).sum();
                    if (headers.size() > 128 || headerBytes > 16384) throw new java.io.IOException("Hook response headers exceeded limit");
                    byte[] bytes = response.getEntity() == null ? new byte[0] : response.getEntity().getContent().readNBytes(payload.maxResponseBytes() + 1);
                    if (bytes.length > payload.maxResponseBytes()) throw new java.io.IOException("Hook response body exceeded limit");
                    return new PgHookProtocol.HttpResult("response", response.getCode(), List.copyOf(headers), Base64.getEncoder().encodeToString(bytes), elapsed(start));
                }
            });
            try {
                return pending.get(payload.timeoutMs(), TimeUnit.MILLISECONDS);
            } catch (Exception failure) {
                request.cancel(); client.close(CloseMode.IMMEDIATE); pending.cancel(true);
                if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
                return PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN, elapsed(start));
            }
        } catch (Exception failure) { return PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN, elapsed(start)); }
    }
    private long elapsed(long start) { return (System.nanoTime() - start) / 1_000_000; }
}
