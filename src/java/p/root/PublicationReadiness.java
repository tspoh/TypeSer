package p.root;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.Map;

/** Observations tied to one acknowledged COMMIT, never inferred from a publication counter. */
public final class PublicationReadiness {
    private PublicationReadiness() {}
    public record Facts(String systemIdentifier, String databaseOid, String schema, String revision,
                        String dbaRef, String appUserRef, long appUsers) {
        public boolean initialized() { return !revision.equals("0") && dbaRef != null && dbaRef.equals(appUserRef) && appUsers >= 1; }
    }
    public record Witness(String id, Facts database, PgPublicationSnapshots.CanonicalSnapshot snapshot,
                          Map<String,String> configurationSources) {}
    public record Check(boolean confirmed, String code, String serverOutcome, String sourceOutcome,
                        Facts database, String evidenceId, boolean observedInRun) {}

    static Facts read(Connection connection) throws SQLException {
        String system, oid, schema, revision;
        try (var statement = connection.createStatement(); var result = statement.executeQuery("""
                SELECT system_identifier::text, (SELECT oid::text FROM pg_database WHERE datname=current_database()),
                       current_schema(), COALESCE((SELECT pg_version::text FROM a_runtime_publication WHERE singleton),'0')
                FROM pg_control_system()
                """)) {
            if (!result.next()) throw new SQLException("Publication identity observation returned no row");
            system=result.getString(1);oid=result.getString(2);schema=result.getString(3);revision=result.getString(4);
        }
        if (revision.equals("0")) return new Facts(system,oid,schema,revision,null,null,0);
        try (var statement = connection.createStatement(); var result = statement.executeQuery("""
                SELECT a.id::text, u.ref$::text, (SELECT count(*) FROM app_user)
                FROM a_auth_user a LEFT JOIN app_user u ON u.ref$::uuid=a.id::uuid
                WHERE a.email='1@localhost' AND a.dba IS TRUE
                """)) {
            if (!result.next()) throw new SQLException("The real DBA1 observation is missing");
            var facts=new Facts(system,oid,schema,revision,result.getString(1),result.getString(2),result.getLong(3));
            if (result.next()) throw new SQLException("The real DBA1 observation is ambiguous");
            return facts;
        }
    }
    public static boolean matches(Witness witness, Facts current) {
        if (witness==null || !current.initialized()) return false;
        var known=witness.database();
        return known.systemIdentifier().equals(current.systemIdentifier()) && known.databaseOid().equals(current.databaseOid())
                && known.schema().equals(current.schema()) && known.revision().equals(current.revision())
                && java.util.Objects.equals(known.dbaRef(),current.dbaRef()) && java.util.Objects.equals(known.appUserRef(),current.appUserRef());
    }
}
