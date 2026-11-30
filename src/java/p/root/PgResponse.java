package p.root;

import java.math.BigDecimal;
import java.util.Map;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectMapper;

/** Exact numeric envelope discriminator; narrowing conversions are forbidden. */
public final class PgResponse {
    private PgResponse() {}

    /** Keep decimal wire values exact before the success discriminator sees them. */
    public static Map<String, Object> read(ObjectMapper mapper, String json) {
        var phase = PgHookProtocol.decode(mapper, json);
        if (phase instanceof PgHookProtocol.Terminal terminal) return terminal.value();
        throw new IllegalStateException("PG hook is not allowed at this atomic or administrative boundary");
    }

    public static boolean successful(Map<?, ?> response) {
        if (!(response.get("ok") instanceof Number ok)) return false;
        try {
            return new BigDecimal(ok.toString()).compareTo(BigDecimal.ONE) == 0;
        } catch (NumberFormatException invalid) {
            return false;
        }
    }
}
