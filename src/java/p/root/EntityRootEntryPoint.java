package p.root;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.util.List;
import java.util.UUID;

@Entity
@Getter
@Setter
@Table(schema = "app")
public final class EntityRootEntryPoint {
    @Id
    private Integer id;

    @Column(name = "site_id", nullable = false)
    private Byte siteId;

    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "schema", referencedColumnName = "id")
    private EntitySchema schema;

    @Enumerated(EnumType.STRING)
    private Enums.RequestMode requestMode;

    @Column(nullable = false)
    private Boolean deleted;

    private UUID secret;

    @Column(length = 2048)
    private String origin;

    public void validate() {
        if (id == null) throw new IllegalStateException("Missing entry-point id");
        if (id == 0) {
            if (schema != null || requestMode != null) throw new IllegalStateException("Invalid ROOT entry point");
            return;
        }
        if (id < 1024 || id > 65530 || id % 10 != 0) {
            throw new IllegalStateException("Entry-point id must be its assigned port base (multiple of 10): " + id);
        }
        if (schema == null || siteId == null || siteId < 1 || siteId > 7 || requestMode == null) {
            throw new IllegalStateException("Invalid entry-point schema, site (1..7) or mode: " + id);
        }
        if ((requestMode == Enums.RequestMode.dba || requestMode == Enums.RequestMode.auth) && siteId != 1) {
            throw new IllegalStateException("DBA/auth entry point must use site 1: " + id);
        }
        schema.validateIdentity();
    }

    public List<Integer> javaPorts() {
        validate();
        // ROOT uses the host's independently configured server.port.
        if (id == 0) return List.of();
        if (requestMode == Enums.RequestMode.dba) return List.of(id + 1);
        return List.of(id + 1, id + 2);
    }

    public Integer proxyPort(int port) {
        return id != 0 && port == id + 1 ? id : null;
    }

    public boolean acceptsAuthenticationOrigin(String origin) {
        // One external application origin; localhost proxy/bundle origins follow the port contract.
        if (schema == null || requestMode == Enums.RequestMode.auth) return false;
        var normalized = HttpOrigin.normalize(origin);
        return javaPorts().stream().anyMatch(port -> normalized.equals("http://localhost:" + port))
                || this.origin != null && normalized.equals(HttpOrigin.normalize(this.origin));
    }

}
