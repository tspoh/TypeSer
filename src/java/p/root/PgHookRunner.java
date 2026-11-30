package p.root;

import org.springframework.stereotype.Service;
import java.util.HashSet;
import java.util.Map;
import java.util.UUID;

/** Runs between committed database phases. No JDBC connection may escape a phase. */
@Service
public final class PgHookRunner {
    public interface Continuation {
        PgHookProtocol.Terminal claim(PgHookProtocol.HttpHook hook);
        PgHookProtocol.Phase complete(PgHookProtocol.HttpHook hook, PgHookProtocol.HttpResult result);
    }
    public record Authority(String configuration, int entryPoint, byte site, String mode) {}
    private final PgHttpHookExecutor http;
    private final java.util.function.LongSupplier clock;
    @org.springframework.beans.factory.annotation.Autowired
    public PgHookRunner(PgHttpHookExecutor http) { this(http, System::nanoTime); }
    PgHookRunner(PgHttpHookExecutor http, java.util.function.LongSupplier clock) { this.http = http; this.clock = clock; }

    public Map<String, Object> run(PgHookProtocol.Phase initial, Authority authority, Continuation continuation) {
        long started = clock.getAsLong();
        var seen = new HashSet<UUID>();
        UUID operation = null;
        int received = 0;
        PgHookProtocol.Phase phase = initial;
        while (phase instanceof PgHookProtocol.HttpHook hook) {
            if (seen.size() >= 4 || (clock.getAsLong() - started) / 1_000_000 >= 90000 || !seen.add(hook.hookId())
                    || operation != null && !operation.equals(hook.operationId())) throw new IllegalStateException("Hook chain bound or correlation violated");
            operation = hook.operationId();
            var claim = continuation.claim(hook);
            if (PgHookReceipt.claimToken(claim.value()) == null) return claim.value();
            int remaining = (int)(90000 - (clock.getAsLong() - started) / 1_000_000);
            if (remaining < 1) throw new IllegalStateException("Hook deadline passed during claim; no external send");
            var payload = hook.payload();
            if (payload.timeoutMs() > remaining) payload = new PgHookProtocol.HttpRequest(payload.method(),payload.url(),payload.headers(),
                    payload.body(),payload.secretBindings(),remaining,payload.maxResponseBytes());
            var result = http.execute(payload, authority);
            received += result.body_base64().length();
            if (received > 350000) throw new IllegalStateException("Hook chain exceeds its byte bound");
            phase = continuation.complete(hook, result);
        }
        return ((PgHookProtocol.Terminal) phase).value();
    }
}
