package p.root;

import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;

/** Transport metadata, never authority for authentication or business permissions. */
final class BrowserRequestIp {
    private BrowserRequestIp() {}

    static String address(HttpServletRequest request) {
        String address;
        if (Boolean.TRUE.equals(request.getAttribute("trustedCloudFront"))) {
            // ConfigRoot sets this attribute only after X-Secret validation. Current ingress is
            // CloudFront -> TCP forwarding -> Java; CloudFront appends the viewer IP last.
            var forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded == null || forwarded.isBlank()) return null;
            address = forwarded.substring(forwarded.lastIndexOf(',') + 1).strip();
        } else {
            address = request.getRemoteAddr();
        }
        // Literal-only parsing: never resolve a supplied hostname through DNS.
        return InetAddress.ofLiteral(address).getHostAddress();
    }
}
