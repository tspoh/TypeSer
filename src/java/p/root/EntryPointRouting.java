package p.root;

import jakarta.servlet.http.HttpServletRequest;

import java.util.List;
import java.util.HashMap;
import java.util.ArrayList;
import java.util.Comparator;

public final class EntryPointRouting {
    private EntryPointRouting() {
    }

    static EntityRootEntryPoint resolve(List<EntityRootEntryPoint> entryPoints, boolean protectedMode,
                                        int localPort, String trustedOrigin, int rootPort) {
        if (!protectedMode) {
            return entryPoints.stream()
                    .filter(point -> point.getId() == 0 ? localPort == rootPort : point.javaPorts().contains(localPort))
                    .findFirst().orElse(null);
        }
        if (trustedOrigin == null) return null;
        final String normalized;
        try {
            normalized = HttpOrigin.normalize(trustedOrigin);
        } catch (IllegalArgumentException error) {
            return null;
        }
        return entryPoints.stream()
                .filter(point -> point.getOrigin() != null
                        && HttpOrigin.normalize(point.getOrigin()).equals(normalized))
                .findFirst().orElse(null);
    }

    public static void validateOrigins(List<EntityRootEntryPoint> entryPoints) {
        var origins = new HashMap<String, Integer>();
        for (var point : entryPoints) {
            if (point.getOrigin() == null) continue;
            var normalized = HttpOrigin.normalize(point.getOrigin());
            var previous = origins.putIfAbsent(normalized, point.getId());
            if (previous != null) {
                throw new IllegalStateException("Duplicate active entry-point origin " + normalized
                        + " for ids " + previous + " and " + point.getId());
            }
        }
    }

    static String requestOrigin(EntityRootEntryPoint entry, HttpServletRequest request) {
        // ConfigRoot has already resolved this entry through trusted ingress or local port routing.
        // Host, Forwarded and the caller's Origin never select the resource authority here.
        if (entry == null || entry.getId() == null || entry.getId() == 0)
            throw new IllegalArgumentException("An application entry point is required");
        if (Boolean.TRUE.equals(request.getAttribute("isServerSecure")))
            return HttpOrigin.normalize(entry.getOrigin());
        if (!entry.javaPorts().contains(request.getLocalPort()))
            throw new IllegalArgumentException("Request port does not match the entry point");
        return "http://localhost:" + request.getLocalPort();
    }

    public record ApplicationSite(int site_id, Enums.RequestMode request_mode, String url) {
    }

    static List<ApplicationSite> applicationSites(EntityRootEntryPoint current, HttpServletRequest request,
                                                List<EntityRootEntryPoint> selectedEntries) {
        requestOrigin(current, request);
        current.validate();
        var external = Boolean.TRUE.equals(request.getAttribute("isServerSecure"));
        var proxy = !external && current.proxyPort(request.getLocalPort()) != null;
        var destinations = new ArrayList<ApplicationSite>();
        var targets = selectedEntries.stream()
                .filter(point -> Boolean.FALSE.equals(point.getDeleted()) && point.getSchema() != null
                        && current.getSchema().getId().equals(point.getSchema().getId())
                        && (point.getRequestMode() == Enums.RequestMode.corp || point.getRequestMode() == Enums.RequestMode.www))
                .sorted(Comparator.comparingInt((EntityRootEntryPoint point) -> point.getSiteId())
                        .thenComparing(point -> point.getRequestMode().name()).thenComparingInt(EntityRootEntryPoint::getId))
                .toList();
        for (var target : targets) {
            target.validate();
            final String url;
            if (external) {
                if (target.getOrigin() == null) continue;
                url = HttpOrigin.normalize(target.getOrigin()) + "/";
            } else {
                var ports = target.javaPorts().stream()
                        .filter(port -> (target.proxyPort(port) != null) == proxy).toList();
                if (ports.size() != 1 || ports.getFirst() < 1 || ports.getFirst() > 65535)
                    throw new IllegalStateException("Ambiguous or invalid application-site delivery channel: " + target.getId());
                url = "http://localhost:" + ports.getFirst() + "/";
            }
            destinations.add(new ApplicationSite(target.getSiteId(), target.getRequestMode(), url));
        }
        return List.copyOf(destinations);
    }
}
