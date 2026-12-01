package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.junit.jupiter.api.Assertions.*;

class BrowserRequestIpTests {
    @Test void acceptsOnlyUnscopedAddressLiterals() {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("::ffff:192.0.2.1");
        assertEquals("192.0.2.1", BrowserRequestIp.address(request));
        for (var invalid : new String[]{"", "localhost", "01.2.3.4", "256.0.0.1", "[::1]", "::1%1", "a::b::c", ":::1", "1:2"}) {
            request.setRemoteAddr(invalid);
            assertThrows(IllegalArgumentException.class, () -> BrowserRequestIp.address(request), invalid);
        }
    }

    @Test void directConnectionIgnoresAllViewerHeaders() {
        var request = new MockHttpServletRequest(); request.setRemoteAddr("192.0.2.10");
        request.addHeader("X-Forwarded-For", "203.0.113.99");
        request.addHeader("Forwarded", "for=203.0.113.98");
        request.addHeader("trustedCloudFront", "true");
        assertEquals("192.0.2.10", BrowserRequestIp.address(request));
    }

    @Test void validatedCloudFrontUsesAppendedViewerAddressNotSpoofedPrefix() {
        var request = new MockHttpServletRequest(); request.setRemoteAddr("192.0.2.10");
        request.setAttribute("trustedCloudFront", true);
        request.addHeader("X-Forwarded-For", "not-an-ip, 203.0.113.99, 198.51.100.42");
        assertEquals("198.51.100.42", BrowserRequestIp.address(request));
        request.removeHeader("X-Forwarded-For");
        request.addHeader("X-Forwarded-For", "spoofed, 2001:db8::42");
        assertEquals("2001:db8:0:0:0:0:0:42", BrowserRequestIp.address(request));
    }

    @Test void unavailableViewerAddressIsNotReplacedWithProxyAddress() {
        var request = new MockHttpServletRequest(); request.setAttribute("trustedCloudFront", true);
        assertNull(BrowserRequestIp.address(request));
        request.addHeader("X-Forwarded-For", "example.com");
        assertThrows(IllegalArgumentException.class, () -> BrowserRequestIp.address(request));
    }
}
