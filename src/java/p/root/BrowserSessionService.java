package p.root;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

@Service
public class BrowserSessionService {
    private final JdbcTemplate jdbcTemplate;
    private final SecureRandom secureRandom;
    private final EventJournal journal;

    @Autowired
    public BrowserSessionService(JdbcTemplate jdbcTemplate, EventJournal journal) {
        this(jdbcTemplate, new SecureRandom(), journal);
    }

    BrowserSessionService(JdbcTemplate jdbcTemplate, SecureRandom secureRandom, EventJournal journal) {
        this.jdbcTemplate = jdbcTemplate;
        this.secureRandom = secureRandom;
        this.journal = java.util.Objects.requireNonNull(journal);
    }

    public record NewCookie(String secret, String hash) {}

    public NewCookie newCookie() {
        var bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        var secret = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        return new NewCookie(secret, hash(secret));
    }

    public String cookieHash(HttpServletRequest request, EntityRootEntryPoint entryPoint,
                             boolean secure, String browserOrigin) {
        var selector = request.getHeader("X-R1-Session-Kind");
        if (selector == null && "/api/runtime/web_socket".equals(request.getRequestURI())) {
            selector = request.getParameter("session_kind");
        }
        if (selector != null && !selector.equals("embedded")) throw new IllegalArgumentException("Unknown browser session selector");
        var name = selector == null ? cookieName(entryPoint,secure,browserOrigin) : embeddedCookieName(entryPoint,secure,browserOrigin);
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return "";
        for (var cookie : cookies) {
            if (name.equals(cookie.getName()) && !cookie.getValue().isBlank()) return hash(cookie.getValue());
        }
        return "";
    }

    public void setCookie(HttpServletResponse response, EntityRootEntryPoint entryPoint,
                          boolean secure, String browserOrigin, String secret) {
        setCookie(response,entryPoint,secure,browserOrigin,secret,"browser");
    }

    public void setCookie(HttpServletResponse response, EntityRootEntryPoint entryPoint,
                          boolean secure, String browserOrigin, String secret, String kind) {
        if (kind.equals("embedded")) {
            response.addHeader("Set-Cookie",ResponseCookie.from(embeddedCookieName(entryPoint,secure,browserOrigin),secret)
                    .httpOnly(true).secure(true).sameSite("None").partitioned(true).path("/")
                    .maxAge(Duration.ofDays(30)).build().toString());
            return;
        }
        if (!kind.equals("browser")) throw new IllegalArgumentException("Unknown verified session cookie kind");
        response.addHeader("Set-Cookie", ResponseCookie.from(cookieName(entryPoint, secure, browserOrigin), secret)
                .httpOnly(true)
                .secure(secure)
                .sameSite("Lax")
                .path("/")
                .maxAge(Duration.ofDays(30))
                .build().toString());
    }

    public void clearCookie(HttpServletResponse response, EntityRootEntryPoint entryPoint,
                            boolean secure, String browserOrigin) {
        response.addHeader("Set-Cookie", ResponseCookie.from(cookieName(entryPoint, secure, browserOrigin), "")
                .httpOnly(true)
                .secure(secure)
                .sameSite("Lax")
                .path("/")
                .maxAge(Duration.ZERO)
                .build().toString());
    }

    public boolean revoke(EntityRootEntryPoint entryPoint, String cookieHash, String browserOrigin) {
        if (cookieHash == null || !cookieHash.matches("[0-9a-f]{64}") || entryPoint.getSchema() == null) return false;
        var removed = jdbcTemplate.execute((ConnectionCallback<Integer>) connection -> {
            entryPoint.getSchema().select(connection);
            var journalSource = journal.prepare(connection, entryPoint.getSchema().getId());
            try (var statement = connection.prepareStatement("SELECT a_event_log_logout(?, ?, ?, ?::smallint, ?)")) {
                Throwable journalPrimary = null;
                try {
                    statement.setString(1, cookieHash);
                    statement.setInt(2, entryPoint.getId());
                    statement.setString(3, browserOrigin);
                    statement.setByte(4, entryPoint.getSiteId());
                    statement.setString(5, entryPoint.getRequestMode().toString());
                    try (var result = statement.executeQuery()) {
                        Throwable rowPrimary = null;
                        try {
                            journal.drain(journalSource, result, null);
                            if (!result.next()) throw new SQLException("Logout returned no result");
                            return result.getInt(1);
                        } catch (SQLException | RuntimeException | Error error) {
                            rowPrimary = error;
                            throw error;
                        } finally { journal.drain(journalSource, result, rowPrimary); }
                    }
                } catch (SQLException | RuntimeException | Error error) {
                    journalPrimary = error;
                    throw error;
                } finally {
                    journal.drain(journalSource, statement, journalPrimary);
                }
            } catch (SQLException | RuntimeException | Error primary) {
                journal.callFailed(journalSource, entryPoint.getRequestMode().toString(), "logout", "logout", primary);
                throw primary;
            }
        });
        return removed != null && removed == 1;
    }

    public String requireTrustedOrigin(HttpServletRequest request, EntityRootEntryPoint entryPoint) {
        var header = request.getHeader("Origin");
        final String origin;
        try {
            origin = HttpOrigin.normalize(header);
        } catch (IllegalArgumentException error) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Trusted application Origin is required");
        }
        if (!entryPoint.acceptsAuthenticationOrigin(origin)) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Application Origin does not match the entry point");
        }
        return origin;
    }

    public String requestOrigin(HttpServletRequest request, EntityRootEntryPoint entryPoint, boolean protectedOrigin) {
        var header = request.getHeader("Origin");
        if (header != null && !header.isBlank()) return requireTrustedOrigin(request, entryPoint);
        if (protectedOrigin && entryPoint.getOrigin() != null) return HttpOrigin.normalize(entryPoint.getOrigin());
        var scheme = request.isSecure() ? "https" : "http";
        var host = request.getServerName();
        var port = request.getLocalPort();
        var defaultPort = ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
        return HttpOrigin.normalize(scheme + "://" + host + (defaultPort ? "" : ":" + port));
    }

    public UUID authenticate(EntityRootEntryPoint entryPoint, String cookieHash, String browserOrigin) {
        if (cookieHash == null || cookieHash.isBlank() || entryPoint.getSchema() == null) return null;
        return jdbcTemplate.execute((ConnectionCallback<UUID>) connection -> {
            entryPoint.getSchema().select(connection);
            return authenticate(connection, entryPoint, cookieHash, browserOrigin);
        });
    }

    public UUID authenticate(Connection connection, EntityRootEntryPoint entryPoint,
                             String cookieHash, String browserOrigin) throws SQLException {
        if (cookieHash == null || cookieHash.isBlank()) return null;
        // Pooled connections can alternate schemas with distinct a_auth_user_uuid domain OIDs.
        try (var statement = connection.prepareStatement(
                "SELECT a_browser_session_user(?, ?, ?, ?, ?)::pg_catalog.uuid")) {
            statement.setString(1, cookieHash);
            statement.setInt(2, entryPoint.getId());
            statement.setString(3, browserOrigin);
            statement.setByte(4, entryPoint.getSiteId());
            statement.setString(5, entryPoint.getRequestMode().toString());
            try (var result = statement.executeQuery()) {
                return result.next() ? result.getObject(1, UUID.class) : null;
            }
        }
    }

    String cookieName(EntityRootEntryPoint entryPoint, boolean secure, String browserOrigin) {
        entryPoint.validate();
        var suffix = entryPoint.getSchema().getId() + "_" + entryPoint.getId() + "_"
                + hash(HttpOrigin.normalize(browserOrigin));
        return secure ? "__Host-R1_SESSION_" + suffix : "R1_SESSION_" + suffix;
    }

    String embeddedCookieName(EntityRootEntryPoint entryPoint, boolean secure, String browserOrigin) {
        if (!secure || entryPoint.getRequestMode() != Enums.RequestMode.www)
            throw new IllegalArgumentException("Embedded session cookies require a secure WWW entry");
        return cookieName(entryPoint,true,browserOrigin).replace("__Host-R1_SESSION_","__Host-R1_EMBEDDED_");
    }

    String hash(String secret) {
        try {
            var digest = MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 is unavailable", error);
        }
    }
}
