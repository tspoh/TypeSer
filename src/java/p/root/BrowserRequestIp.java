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
        return literal(address);
    }

    private static String literal(String address) {
        if (address == null || address.isEmpty() || address.length() > 45)
            throw new IllegalArgumentException("Expected an IP literal");
        byte[] bytes;
        if (address.indexOf(':') < 0) {
            bytes = ipv4(address);
        } else {
            if (address.indexOf('.') >= 0) {
                int start = address.lastIndexOf(':') + 1;
                byte[] tail = ipv4(address.substring(start));
                var hex = java.util.HexFormat.of();
                address = address.substring(0, start) + hex.formatHex(tail, 0, 2) + ":" + hex.formatHex(tail, 2, 4);
            }
            String[] sides = address.split("::", -1);
            String[] left = groups(sides[0]);
            String[] right = sides.length == 2 ? groups(sides[1]) : new String[0];
            int count = left.length + right.length;
            if (sides.length > 2 || (sides.length == 1 ? count != 8 : count >= 8))
                throw new IllegalArgumentException("Invalid IPv6 literal");
            bytes = new byte[16];
            putGroups(bytes, 0, left);
            putGroups(bytes, 16 - right.length * 2, right);
        }
        try { return InetAddress.getByAddress(bytes).getHostAddress(); }
        catch (java.net.UnknownHostException impossible) { throw new AssertionError(impossible); }
    }

    private static String[] groups(String part) {
        return part.isEmpty() ? new String[0] : part.split(":", -1);
    }

    private static void putGroups(byte[] bytes, int offset, String[] groups) {
        for (String group : groups) {
            if (!group.matches("[0-9a-fA-F]{1,4}")) throw new IllegalArgumentException("Invalid IPv6 group");
            int value = Integer.parseInt(group, 16);
            bytes[offset++] = (byte) (value >>> 8);
            bytes[offset++] = (byte) value;
        }
    }

    private static byte[] ipv4(String address) {
        String[] parts = address.split("\\.", -1);
        if (parts.length != 4) throw new IllegalArgumentException("Invalid IPv4 literal");
        byte[] bytes = new byte[4];
        for (int i = 0; i < bytes.length; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) throw new IllegalArgumentException("Invalid IPv4 octet");
            int value = Integer.parseInt(parts[i]);
            if (value > 255) throw new IllegalArgumentException("Invalid IPv4 octet");
            bytes[i] = (byte) value;
        }
        return bytes;
    }
}
