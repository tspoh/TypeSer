package p.root;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
@Table(schema = "app")
public final class EntitySchema {
    @Id
    private String id;

    @Column(name = "local_number", nullable = false, unique = true)
    private int localNumber;

    @Column(name = "auth_origin", length = 2048)
    private String authOrigin;

    public String authenticationOrigin() {
        if (authOrigin == null || authOrigin.isBlank()) return null;
        var origin = java.net.URI.create(authOrigin);
        if (!("http".equals(origin.getScheme()) || "https".equals(origin.getScheme()))
                || origin.getHost() == null || origin.getRawUserInfo() != null
                || origin.getRawQuery() != null || origin.getRawFragment() != null
                || !(origin.getRawPath().isEmpty() || origin.getRawPath().equals("/"))
                || origin.getPort() == 0 || origin.getPort() > 65535) {
            throw new IllegalStateException("Invalid auth_origin for schema " + id);
        }
        int port = origin.getPort();
        boolean defaultPort = port == -1 || port == (origin.getScheme().equals("https") ? 443 : 80);
        return origin.getScheme() + "://" + origin.getHost().toLowerCase(java.util.Locale.ROOT)
                + (defaultPort ? "" : ":" + port);
    }

    static int maxLocalNumber() {
        return 99;
    }

    public int localNumber() {
        if (localNumber < 1 || localNumber > maxLocalNumber()) {
            throw new IllegalStateException("Schema local_number must be in 1.." + maxLocalNumber() + ": " + id);
        }
        return localNumber;
    }

    public void validateIdentity() {
        localNumber();
        if (id == null || !id.matches("[a-z][a-z0-9_]{0,62}")
                || id.equals("app") || id.equals("information_schema") || id.startsWith("pg_")) {
            throw new IllegalStateException("Invalid configuration schema: " + id);
        }
    }

    public void select(java.sql.Connection connection) throws java.sql.SQLException {
        validateIdentity();
        try (var statement = connection.prepareStatement("SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname = ?")) {
            statement.setString(1, id);
            try (var result = statement.executeQuery()) {
                if (!result.next()) throw new IllegalStateException("Configuration schema does not exist: " + id);
            }
        }
        // Explicit pg_temp last; no fallback to public or the Java infrastructure schema.
        try (var statement = connection.prepareStatement("SELECT pg_catalog.set_config('search_path', ?, false)")) {
            statement.setString(1, "\"" + id + "\", pg_temp");
            statement.execute();
        }
    }

}
