package p.root;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Canonical external HTTP origin used for trusted request routing and stored entry-point values. */
public final class HttpOrigin {
    private HttpOrigin() {
    }

    public static String normalize(String value) {
        if (value == null || value.isBlank() || !value.equals(value.trim())) {
            throw new IllegalArgumentException("Origin must not be blank or surrounded by whitespace");
        }
        final URI uri;
        try {
            uri = new URI(value);
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("Invalid origin: " + value, error);
        }
        var scheme = uri.getScheme() == null ? null : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!("http".equals(scheme) || "https".equals(scheme))) {
            throw new IllegalArgumentException("Origin scheme must be http or https: " + value);
        }
        var host = uri.getHost();
        if (host == null || host.isBlank() || uri.getRawUserInfo() != null
                || uri.getRawQuery() != null || uri.getRawFragment() != null
                || !(uri.getRawPath() == null || uri.getRawPath().isEmpty() || "/".equals(uri.getRawPath()))) {
            throw new IllegalArgumentException("Origin must have the form scheme://host[:port]: " + value);
        }
        host = host.toLowerCase(Locale.ROOT);
        var port = uri.getPort();
        if (port == 0 || port < -1 || port > 65535) {
            throw new IllegalArgumentException("Invalid origin port: " + value);
        }
        if (("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443)) port = -1;
        try {
            return new URI(scheme, null, host, port, null, null, null).toASCIIString();
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("Invalid origin: " + value, error);
        }
    }
}
