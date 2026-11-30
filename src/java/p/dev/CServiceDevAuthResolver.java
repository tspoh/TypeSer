package p.dev;

import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import p.root.CServicePgAuth;
import p.root.DevAuthResolver;
import p.root.EntityRootEntryPoint;
import p.root.Errors;
import p.root.PgRequest;
import p.root.PgResponse;

import java.util.Map;

@Service
@Profile({"dev", "local_prod", "local_qa"})
public class CServiceDevAuthResolver implements DevAuthResolver {
    private final JdbcTemplate jdbcTemplate;
    private final CServicePgAuth pgAuth;

    public CServiceDevAuthResolver(JdbcTemplate jdbcTemplate, CServicePgAuth pgAuth) {
        this.jdbcTemplate = jdbcTemplate;
        this.pgAuth = pgAuth;
    }

    @Override
    public Resolution resolve(EntityRootEntryPoint entryPoint, String requestedUser,
                              String browserCookieHash, String browserOrigin) {
        if (entryPoint.getSchema() == null) {
            throw new Errors.ErrorCritical(
                    Errors.ErrorCode.WRONG_CORE_SITE_API,
                    "Dev user authentication requires a configuration schema"
            );
        }
        if (!requestedUser.matches("[1-9][0-9]{0,8}")) {
            throw new Errors.ErrorCritical(
                    Errors.ErrorCode.WRONG_PROTOCOL,
                    "Dev user must be a positive integer"
            );
        }

        var email = requestedUser + "@localhost";
        Boolean existingCookie = jdbcTemplate.execute((ConnectionCallback<Boolean>) connection -> {
            if (!connection.getAutoCommit()) {
                throw new IllegalStateException("Dev authentication lookup requires autoCommit=true");
            }
            entryPoint.getSchema().select(connection);
            try (var statement = connection.prepareStatement("""
                    SELECT EXISTS (
                        SELECT 1
                        FROM a_auth_user u
                        WHERE u.id = a_browser_session_user(?, ?, ?, ?, ?)
                          AND u.email = ?
                    )
                    """)) {
                statement.setString(1, browserCookieHash);
                statement.setInt(2, entryPoint.getId());
                statement.setString(3, browserOrigin);
                statement.setByte(4, entryPoint.getSiteId());
                statement.setString(5, entryPoint.getRequestMode().toString());
                statement.setString(6, email);
                try (var result = statement.executeQuery()) {
                    return result.next() && result.getBoolean(1);
                }
            }
        });
        if (Boolean.TRUE.equals(existingCookie)) return new Resolution("", true);

        var response = pgAuth.call(new PgRequest("new_auth", Map.of(
                "vendor", "debug",
                "issuer", "urn:r1:debug:localhost",
                "subject", requestedUser,
                "email", email,
                "email_authoritative", false,
                "name", "name - " + requestedUser,
                "picture", "",
                "email_verified", true,
                "refresh_token", "-",
                "browser_origin", browserOrigin
        )), entryPoint);
        if (!PgResponse.successful(response)) return new Resolution("", false, response);
        if (!(response.get("session_id") instanceof String sessionId)
                || !(response.get("secret") instanceof String secret)) {
            throw new Errors.ErrorCritical(
                    Errors.ErrorCode.WRONG_PROTOCOL,
                    "Cannot create a session for dev user " + requestedUser
            );
        }
        return new Resolution(sessionId + ":" + secret, false);
    }
}
