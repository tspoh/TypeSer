package p.root;

import java.io.Serializable;

public record PgRequest(String proc, Object data, boolean production, String pgVersion, String deployVersion,
                        boolean applicationInit, String bootstrap, String browserCookieHash,
                        String browserOrigin, String newCookieHash, String byUser, String clientIp) implements Serializable {
    public PgRequest(String proc, Object data, boolean production, String pgVersion, String deployVersion,
                     boolean applicationInit, String bootstrap, String browserCookieHash,
                     String browserOrigin, String newCookieHash, String byUser) {
        this(proc, data, production, pgVersion, deployVersion, applicationInit, bootstrap,
                browserCookieHash, browserOrigin, newCookieHash, byUser, null);
    }

    public PgRequest(String proc, Object data) {
        this(proc, data, false, null, null, false, "", "", "", "", "");
    }

    public PgRequest(String proc, Object data, boolean production, String pgVersion, String deployVersion,
                     String browserCookieHash, String browserOrigin) {
        this(proc, data, production, pgVersion, deployVersion, false, "", browserCookieHash, browserOrigin, "", "");
    }

    public PgRequest(String proc, Object data, boolean production, String pgVersion, String deployVersion,
                     boolean applicationInit, String bootstrap, String browserCookieHash,
                     String browserOrigin, String newCookieHash) {
        this(proc, data, production, pgVersion, deployVersion, applicationInit, bootstrap,
                browserCookieHash, browserOrigin, newCookieHash, "");
    }
}
