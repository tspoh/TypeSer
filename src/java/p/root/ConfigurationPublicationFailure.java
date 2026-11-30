package p.root;

import java.util.ArrayDeque;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Map;

/** Outcome evidence attached to the original failure; never changes or hides its cause. */
public final class ConfigurationPublicationFailure extends RuntimeException {
    private final String outcome;

    private ConfigurationPublicationFailure(String outcome) {
        super("Configuration publication outcome: " + outcome, null, false, false);
        this.outcome = outcome;
    }

    static void attach(Throwable original, String outcome) {
        original.addSuppressed(new ConfigurationPublicationFailure(outcome));
    }

    public static ConfigurationPublicationFailure find(Throwable error) {
        var pending = new ArrayDeque<Throwable>();
        var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
        pending.add(error);
        while (!pending.isEmpty()) {
            var current = pending.remove();
            if (!seen.add(current)) continue;
            if (current instanceof ConfigurationPublicationFailure marker) return marker;
            if (current.getCause() != null) pending.add(current.getCause());
            Collections.addAll(pending, current.getSuppressed());
        }
        return null;
    }

    public Map<String, Object> response() {
        return Map.of("ok", 0, "code", "configuration_publication_failed", "publication_outcome", outcome,
                "er", "Configuration publication outcome: " + outcome + ". Do not automatically repeat publication; reconcile the database and snapshot evidence.");
    }
}
