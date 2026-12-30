package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.*;

// Invoked explicitly by the guarded PostgreSQL suite. No application context,
// persistent registry, managed launcher, HTTP session or deployment snapshot.
final class ExchangeUpgradeIT {
    record Target(String name,long oid,String label,boolean shared,Map<String,Object> payload) {}
    record Fixture(String host,int port,String cluster,String database,long databaseOid,String user,String run,
                   boolean upgraded,List<Target> targets) {}

    @Test
    void upgrade(@TempDir Path directory) throws Exception {
        runFixture(directory, false);
    }

    static void runFixture(Path directory, boolean accounting) throws Exception {
        var mapper = new ObjectMapper();
        var file = Path.of(System.getenv("TYPESER_EXCHANGE_FIXTURE")).toRealPath();
        var root = ApplicationRegistry.projectRoot().toRealPath();
        assertTrue(file.startsWith(root.resolve(".local")));
        var fixture = mapper.readValue(file.toFile(), Fixture.class);
        var standFile = System.getenv("TYPESER_UPGRADE_STAND");
        var source = standFile == null ? root.resolve(".local/exchange-test.json") : Path.of(standFile).toRealPath();
        assertTrue(source.startsWith(root.resolve(".local")));
        var stand = mapper.readTree(source.toFile());
        if (standFile != null) {
            assertEquals("accounting_test", fixture.database());
            assertEquals("upgrade_" + fixture.run().replace("-", ""), fixture.cluster());
        }
        assertEquals("127.0.0.1", fixture.host());
        assertEquals(stand.get("host").asString(), fixture.host());
        assertEquals(stand.get("pgport").asInt(), fixture.port());
        assertEquals(stand.get("database").asString(), fixture.database());
        assertEquals(stand.get("user").asString(), fixture.user());
        assertEquals(stand.get("cluster").asString(), fixture.cluster());
        assertEquals(stand.get("run").asString(), fixture.run());
        assertTrue(fixture.database().matches("[a-z][a-z0-9_]+"));
        assertEquals(List.of(false,true), fixture.targets().stream().map(Target::shared).toList());
        var properties = new Properties();
        properties.setProperty("user", fixture.user());
        properties.setProperty("connectTimeout", "5");
        if (standFile != null) properties.setProperty("password", System.getenv("PGPASSWORD"));
        var url = "jdbc:postgresql://" + fixture.host() + ":" + fixture.port() + "/" + fixture.database();
        try (var journal = new EventJournal(directory.toString())) {
            for (var target : fixture.targets()) {
                try (var connection = DriverManager.getConnection(url, properties)) {
                    exercise(connection, fixture, target, mapper, journal, accounting);
                }
            }
        }
    }

    private static void exercise(Connection connection, Fixture fixture, Target target, ObjectMapper mapper,
                          EventJournal journal, boolean accounting) throws Exception {
        assertTrue(target.name().matches("exchange_test_[a-f0-9]{32}"));
        assertTrue(target.label().startsWith("exchange/" + fixture.run() + "/"));
        var jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
        assertEquals(1, jdbc.queryForObject("""
            SELECT count(*) FROM pg_catalog.pg_namespace n, pg_catalog.pg_database d
            WHERE n.nspname=? AND n.oid=? AND n.nspowner=current_user::regrole
              AND obj_description(n.oid,'pg_namespace')=? AND current_user=session_user AND current_user=?
              AND d.datname=current_database() AND d.datname=? AND d.oid=? AND d.datdba=current_user::regrole
              AND current_setting('cluster_name')=? AND current_setting('server_version_num')::int/10000=18
              AND NOT pg_is_in_recovery() AND current_setting('transaction_read_only')='off'
              AND inet_server_addr()=?::inet AND inet_server_port()=?
            """, Integer.class, target.name(), target.oid(), target.label(), fixture.user(), fixture.database(),
            fixture.databaseOid(), fixture.cluster(), fixture.host(), fixture.port()));
        var schema = new EntitySchema();
        schema.setId(target.name());
        schema.setLocalNumber(1);
        schema.select(connection);
        jdbc.execute("SET typeser.environment='dev'");
        jdbc.execute("SET lock_timeout='5s'");
        assertEquals(target.name(), jdbc.queryForObject("SELECT current_schema()", String.class));
        boolean ready = accounting && fixture.upgraded();
        int standardLabels = accounting ? (ready ? 21 : 19) : (fixture.upgraded() ? 19 : 18);
        inspect(connection, target, ready, standardLabels);
        connection.setAutoCommit(false);
        try {
            RuntimeCompatibility.requireInstallTransition(connection);
        } finally {
            connection.rollback();
            connection.setAutoCommit(true);
        }
        if (target.shared()) {
            assertNull(target.payload());
            specialInstaller(connection, ready);
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM a_solution_scalar", Integer.class));
        } else {
            var point = new EntityRootEntryPoint();
            point.setSchema(schema);
            point.setRequestMode(Enums.RequestMode.dba);
            point.setSiteId((byte)1);
            point.setId(1);
            assertEquals(target.name(), target.payload().get("schema_name"));
            var cookie = jdbc.queryForObject("""
                SELECT encode(s.token_hash,'hex') FROM a_auth_session s JOIN a_auth_user u ON s.owner=u.id
                WHERE s.site_id=1 AND u.email='1@localhost' AND u.dba
                """, String.class);
            var service = new CServicePgDba(jdbc, mapper, Optional.empty(), journal);
            var input = new PgRequest("conf-save", target.payload(), false, null, null, cookie, "http://localhost");
            if (!ready) {
                var failure = assertThrows(Exception.class, () -> service.call(input, point));
                refused(failure);
                var marker = ConfigurationPublicationFailure.find(failure);
                assertNotNull(marker);
                assertEquals("rolled_back", marker.response().get("publication_outcome"));
            } else {
                var result = service.call(input, point);
                assertTrue(PgResponse.successful(result));
                assertEquals("committed", result.get("publication_outcome"));
                assertNotNull(result.get("configuration_version"));
            }
            assertEquals(ready ? 2 : 1,
                jdbc.queryForObject("SELECT pg_version FROM a_runtime_publication", Integer.class));
        }
        assertTrue(connection.getAutoCommit());
        inspect(connection, target, ready, standardLabels);
        System.out.println("JDBC tested " + target.oid() + (target.shared() ? " initializer" : " conf-save")
            + (ready ? " committed" : " refused 0400 rolled_back"));
    }

    private static void inspect(Connection connection, Target target, boolean upgraded, int standardLabels) throws SQLException {
        assertEquals(standardLabels + (target.shared() ? 1 : 0), new JdbcTemplate(new SingleConnectionDataSource(connection, true))
            .queryForObject("SELECT count(*) FROM pg_enum WHERE enumtypid='a_type_typ'::regtype", Integer.class));
        var result = RuntimeCompatibility.collect(connection,
            List.of(new RuntimeCompatibility.Namespace(target.name(),target.oid())),
            new ExistingDatabasePreflight.ObservationBudget(System::nanoTime, true));
        String status;
        if (upgraded && !target.shared()) {
            assertInstanceOf(RuntimeCompatibility.Matched.class, result);
            status = "matched";
        } else {
            status = assertInstanceOf(RuntimeCompatibility.Rejected.class, result).code();
            assertEquals(upgraded ? "observation_limit_exceeded" : "runtime_shape_incompatible", status);
        }
        System.out.println("JDBC diagnostics " + target.oid() + " " + status);
    }

    private static void specialInstaller(Connection connection, boolean upgraded) throws Exception {
        var initializer = new PgRuntimeInstaller.SqlScript("optional.sql", """
            INSERT INTO a_solution_scalar(type_id,domain_name,empty_value,wire_pattern)
            VALUES('1fffe','test_optional_scalar','','.*') ON CONFLICT(type_id) DO NOTHING;
            """);
        var sql = PgRuntimeInstaller.withInitializer(
            PgRuntimeInstaller.readScripts(ApplicationRegistry.projectRoot()), initializer);
        connection.setAutoCommit(false);
        try {
            if (upgraded) {
                PgRuntimeInstaller.install(connection, sql);
                connection.commit();
                try (var st = connection.createStatement(); var result = st.executeQuery(
                        "SELECT count(*) FROM a_accounting_register_binding")) {
                    assertTrue(result.next());
                    assertEquals(0, result.getInt(1));
                }
            } else {
                refused(assertThrows(SQLException.class, () -> PgRuntimeInstaller.install(connection, sql)));
            }
        } finally {
            connection.rollback();
            connection.setAutoCommit(true);
        }
    }

    private static void refused(Exception failure) {
        for (Throwable e = failure; e != null; e = e.getCause()) {
            if (e instanceof SQLException && e.getMessage().contains(
                    "Runtime enum a_type_typ is incompatible")) return;
        }
        fail("Expected the original 0400 enum refusal, got " + failure.getClass().getSimpleName());
    }
}
