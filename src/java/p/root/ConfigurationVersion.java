package p.root;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

final class ConfigurationVersion {
    private ConfigurationVersion() {}

    // PostgreSQL bigint counters use decimal strings on the wire.
    record State(String pgVersion, String deployVersion, String deployedPgVersion, UUID bundleId, boolean enforced) {
        boolean ready() { return !"0".equals(pgVersion) && !"0".equals(deployVersion) && pgVersion.equals(deployedPgVersion) && bundleId != null; }
        boolean accepts(String pg, String deploy) { return !enforced || ready() && pgVersion.equals(pg) && deployVersion.equals(deploy); }
        Map<String, Object> json() { return Map.of("pg_version", pgVersion, "deploy_version", deployVersion, "ready", ready(), "enforced", enforced); }
        String header() { return "{\"pg_version\":\"" + pgVersion + "\",\"deploy_version\":\"" + deployVersion + "\",\"ready\":" + ready() + ",\"enforced\":" + enforced + "}"; }
        Map<String, Object> withVersion(Map<?, ?> body) {
            var result = new LinkedHashMap<String, Object>();
            body.forEach((key, value) -> result.put(String.valueOf(key), value));
            result.put("configuration_version", json());
            return result;
        }
        Map<String, Object> refusal() {
            return withVersion(Map.of("ok", 0, "code", ready() ? "configuration_changed" : "configuration_updating",
                    "er", ready() ? "The configuration was updated. Restart the application to continue." : "The configuration is being updated. Please try again later."));
        }
    }

    // Session scope also covers CustomTrigger procedures that commit internally.
    static void lock(Connection connection, String schema) throws SQLException {
        try (var statement = connection.prepareStatement("SELECT pg_advisory_lock_shared(hashtext(current_database()), hashtext(?))")) {
            statement.setString(1, schema);
            statement.execute();
        }
    }

    // One exchange selects only an existing validated schema, pins publication
    // and checks its infrastructure. No configuration data is cached in Java.
    static boolean selectAndLock(Connection connection, EntitySchema schema) throws SQLException {
        schema.validateIdentity();
        try (var statement = connection.prepareStatement("""
                WITH selected AS MATERIALIZED (
                    SELECT nspname, pg_catalog.set_config('search_path', quote_ident(nspname) || ', pg_temp', false)
                    FROM pg_catalog.pg_namespace WHERE nspname = ?
                ), locked AS MATERIALIZED (
                    SELECT nspname, pg_catalog.pg_advisory_lock_shared(
                        pg_catalog.hashtext(current_database()), pg_catalog.hashtext(nspname)) FROM selected
                )
                SELECT to_regclass(quote_ident(nspname) || '.a_runtime_publication') IS NOT NULL
                    AND to_regclass(quote_ident(nspname) || '.a_runtime_site_publication') IS NOT NULL
                FROM locked
                """)) {
            statement.setString(1, schema.getId());
            try (var result = statement.executeQuery()) {
                if (!result.next()) throw new IllegalStateException("Configuration schema does not exist: " + schema.getId());
                return result.getBoolean(1);
            }
        } catch (SQLException error) {
            // A response/close failure may occur after the server acquired the
            // session lock. Never return that lock to the connection pool.
            try { unlock(connection, schema.getId()); }
            catch (SQLException cleanup) { error.addSuppressed(cleanup); }
            throw error;
        }
    }

    static void unlock(Connection connection, String schema) throws SQLException {
        try (var statement = connection.prepareStatement("SELECT pg_advisory_unlock_shared(hashtext(current_database()), hashtext(?))")) {
            statement.setString(1, schema);
            statement.execute();
        }
    }

    static void lockPublication(Connection connection, String schema) throws SQLException {
        if (connection.getAutoCommit()) throw new IllegalStateException("Publication requires a transaction");
        try (var statement = connection.prepareStatement("SELECT pg_advisory_xact_lock(hashtext(current_database()), hashtext(?))")) {
            statement.setString(1, schema);
            statement.execute();
        }
    }

    static State read(Connection connection, int entryPointId, boolean enforced) throws SQLException {
        try (var statement = connection.createStatement(); var result = statement.executeQuery("SELECT to_regclass('a_runtime_publication'), to_regclass('a_runtime_site_publication')")) {
            result.next();
            if (result.getObject(1) == null || result.getObject(2) == null) return new State("0", "0", "0", null, enforced);
        }
        return readSelected(connection, entryPointId, enforced, true);
    }

    static State readSelected(Connection connection, int entryPointId, boolean enforced, boolean relationsPresent) throws SQLException {
        if (!relationsPresent) return new State("0", "0", "0", null, enforced);
        try (var statement = connection.prepareStatement("""
                SELECT p.pg_version::text, coalesce(s.deploy_version, 0)::text,
                       coalesce(s.deployed_pg_version, 0)::text, s.bundle_id
                FROM a_runtime_publication p
                LEFT JOIN a_runtime_site_publication s ON s.entry_point_id = ?
                WHERE p.singleton
                """)) {
            statement.setInt(1, entryPointId);
            try (var result = statement.executeQuery()) {
                return result.next() ? new State(result.getString(1), result.getString(2), result.getString(3), result.getObject(4, UUID.class), enforced)
                        : new State("0", "0", "0", null, enforced);
            }
        }
    }
}
