package p.root;

import java.net.URI;

/** Debug identities require a local authoring profile and registered localhost origins. */
final class DebugAuthPolicy {
    static String normalizeAccount(String input) {
        var account = input.trim();
        if (account.endsWith("@localhost")) account = account.substring(0, account.length() - 10);
        if (!account.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,63}"))
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_PROTOCOL, "Invalid local development account");
        return account;
    }

    static boolean permits(boolean localProfile, boolean secure, EntityRootEntryPoint target, String origin) {
        if (!localProfile || secure || target == null || target.getSchema() == null
                || target.getRequestMode() == Enums.RequestMode.auth
                || target.getId() == null) return false;
        var uri = URI.create(origin);
        return "http".equals(uri.getScheme()) && "localhost".equals(uri.getHost())
                && target.javaPorts().contains(uri.getPort());
    }

    static boolean permitsAuthOrigin(EntityRootEntryPoint auth, String origin) {
        var uri = URI.create(origin);
        return auth.getRequestMode() == Enums.RequestMode.auth && "http".equals(uri.getScheme())
                && "localhost".equals(uri.getHost()) && auth.javaPorts().contains(uri.getPort());
    }
}
