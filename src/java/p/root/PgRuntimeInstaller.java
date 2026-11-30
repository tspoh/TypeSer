package p.root;

import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

import javax.sql.DataSource;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Comparator;
import java.util.List;

/** Shared SQL installation for first startup and authenticated configuration publication. */
public final class PgRuntimeInstaller {
    private PgRuntimeInstaller() {}

    public static void initializeMissingSchemas(DataSource dataSource, List<EntitySchema> schemas, Environment environment) {
        // Validate the complete registration set before creating any schema.
        for (var schema : schemas) {
            schema.validateIdentity();
            schema.authenticationOrigin();
        }
        validateServer(dataSource);
        // Configuration provisioning remains explicit outside authoring profiles.
        if (!environment.acceptsProfiles(Profiles.of("dev", "local_prod", "local_qa"))) return;
        for (var schema : schemas.stream().sorted(Comparator.comparingInt(EntitySchema::getLocalNumber)).toList()) {
            initializeMissingSchema(dataSource, schema.getId(), environment);
        }
    }

    // Supported-version and writable-primary requirements are independent of journal transport.
    record ServerFacts(int version, boolean recovery, boolean transactionReadOnly) {
        void requireWritablePrimary() {
            if (version < 180000 || recovery || transactionReadOnly) {
                throw new IllegalStateException("TypeSer requires writable primary PostgreSQL 18+");
            }
        }
    }

    /** Facts only: a diagnostic READ ONLY transaction must not be mistaken for target configuration. */
    static ServerFacts readServerFacts(Connection connection, int queryTimeoutSeconds) throws SQLException {
        if (queryTimeoutSeconds < 1 || queryTimeoutSeconds > 30) throw new IllegalArgumentException("Bounded query timeout required");
        try (var statement = connection.createStatement()) {
            statement.setQueryTimeout(queryTimeoutSeconds);
            try (var result = statement.executeQuery(
                    "SELECT pg_catalog.current_setting('server_version_num')::integer, pg_catalog.pg_is_in_recovery(), "
                            + "pg_catalog.current_setting('transaction_read_only')::boolean")) {
                if (!result.next()) throw new IllegalStateException("TypeSer requires writable primary PostgreSQL 18+");
                return new ServerFacts(result.getInt(1), result.getBoolean(2), result.getBoolean(3));
            }
        }
    }

    static void validateServer(DataSource dataSource) {
        try (var connection = dataSource.getConnection()) {
            if (!connection.getAutoCommit()) throw new IllegalStateException("Server validation requires a fresh auto-commit connection");
            readServerFacts(connection, 5).requireWritablePrimary();
        } catch (SQLException error) {
            throw new IllegalStateException("PostgreSQL prerequisite validation failed", error);
        }
    }

    private static void initializeMissingSchema(DataSource dataSource, String schema, Environment environment) {
        var log = System.getLogger(PgRuntimeInstaller.class.getName());
        try (var connection = dataSource.getConnection()) {
            if (!connection.getAutoCommit()) {
                throw new IllegalStateException("Schema bootstrap requires a fresh auto-commit connection");
            }
            connection.setAutoCommit(false);
            try {
                // Same lock as Save to PG; acquire before checking existence, including concurrent startups.
                try (var statement = connection.prepareStatement(
                        "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(current_database()), pg_catalog.hashtext(?))")) {
                    statement.setString(1, schema);
                    statement.execute();
                }
                try (var statement = connection.prepareStatement(
                        "SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = ?")) {
                    statement.setString(1, schema);
                    try (var result = statement.executeQuery()) {
                        if (result.next()) {
                            connection.commit();
                            connection.setAutoCommit(true);
                            log.log(System.Logger.Level.INFO, "Configuration schema already exists, startup leaves it unchanged: " + schema);
                            return;
                        }
                    }
                }
                log.log(System.Logger.Level.INFO, "Initializing new configuration schema: " + schema);
                var definition = ApplicationRegistry.load(environment).schemas().get(schema);
                SqlScript initializer = null;
                if (definition != null && definition.declareStorage()) {
                    var script = ApplicationRegistry.projectRoot().resolve(definition.storageDeclarationsSql());
                    if (!Files.isRegularFile(script, java.nio.file.LinkOption.NOFOLLOW_LINKS) || !script.equals(script.toRealPath()))
                        throw new IOException("Expected physical solution storage declarations " + definition.storageDeclarationsSql());
                    initializer = new SqlScript(definition.storageDeclarationsSql(), Files.readString(script));
                }
                // The bootstrap SQL reads the validated name, then selects the new schema with pg_temp last.
                // Both search_path changes are transaction-local, so pooled connections retain no bootstrap state.
                try (var statement = connection.prepareStatement(
                        "SELECT pg_catalog.set_config('search_path', ?, true)")) {
                    statement.setString(1, schema);
                    statement.execute();
                }
                var project = ApplicationRegistry.projectRoot();
                var bootstrap = ApplicationRegistry.platformRoot(project).resolve("src/sql/bootstrap");
                executeScript(connection, bootstrap.resolve("0300-configuration.sql"));
                install(connection, withInitializer(readScripts(project), initializer));
                // The UUID allocator exists only after runtime installation. Seed the
                // local administrator in the same new-schema transaction, once.
                executeScript(connection, bootstrap.resolve("0400-configuration-admin.sql"));
                connection.commit();
                connection.setAutoCommit(true);
                log.log(System.Logger.Level.INFO, "Configuration schema and SQL runtime initialized: " + schema);
            } catch (Throwable error) {
                try {
                    connection.rollback();
                    connection.setAutoCommit(true);
                } catch (Throwable rollbackError) {
                    error.addSuppressed(rollbackError);
                }
                throw new IllegalStateException("Configuration schema bootstrap failed: " + schema, error);
            }
        } catch (SQLException error) {
            throw new IllegalStateException("Configuration schema bootstrap connection failed: " + schema, error);
        }
    }

    public static void install(Connection connection) throws IOException, SQLException {
        install(connection, readScripts(p.root.ApplicationRegistry.projectRoot()));
    }

    record SqlScript(String name, String sql) {}

    static List<SqlScript> readScripts(Path repository) throws IOException {
        var directory = ApplicationRegistry.platformRoot(repository).resolve("src/sql/runtime");
        try (var paths = java.nio.file.Files.list(directory)) {
            var files = paths.filter(java.nio.file.Files::isRegularFile)
                    .filter(path -> path.getFileName().toString().endsWith(".sql"))
                    .sorted(java.util.Comparator.comparing(path -> path.getFileName().toString())).toList();
            if (files.isEmpty()) throw new IllegalStateException("Runtime SQL scripts are missing");
            var scripts = new java.util.ArrayList<SqlScript>();
            for (var file : files) scripts.add(new SqlScript(file.getFileName().toString(), Files.readString(file)));
            return List.copyOf(scripts);
        }
    }

    static List<SqlScript> withInitializer(List<SqlScript> runtime, SqlScript initializer) {
        if (initializer == null) return runtime;
        if (runtime.isEmpty() || !runtime.getFirst().name().equals("0100-solution-storage.sql"))
            throw new IllegalStateException("Solution initialization requires the solution storage definitions");
        var scripts = new java.util.ArrayList<>(runtime);
        scripts.add(1, initializer);
        return List.copyOf(scripts);
    }

    static void install(Connection connection, List<SqlScript> scripts) throws IOException, SQLException {
        if (connection.getAutoCommit()) throw new IllegalStateException("Runtime installation requires an explicit transaction");
        if (scripts.isEmpty()) throw new IllegalStateException("Runtime SQL scripts are missing");
        try (var statement = connection.createStatement()) {
            statement.execute("SELECT pg_advisory_xact_lock(hashtext(current_database()), hashtext(current_schema()))");
            RuntimeCompatibility.requireInstallTransition(connection);
            statement.execute("""
                    DO $routines$
                    DECLARE routine record;
                    BEGIN
                        IF current_schema() IS NULL OR current_schema() IN ('app', 'information_schema')
                           OR left(current_schema(), 3) = 'pg_' THEN
                            RAISE EXCEPTION 'Configuration schema required';
                        END IF;
                        FOR routine IN
                            SELECT p.oid, p.prokind, format('%I.%I(%s)', n.nspname, p.proname,
                                pg_get_function_identity_arguments(p.oid)) AS signature
                            FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                            WHERE n.nspname = current_schema() AND p.prokind IN ('f', 'p')
                              AND NOT EXISTS (
                                  SELECT 1 FROM pg_depend d
                                  WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                                    AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
                              )
                        LOOP
                            IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = routine.oid) THEN
                                EXECUTE format('DROP %s %s CASCADE',
                                    CASE WHEN routine.prokind = 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END,
                                    routine.signature);
                            END IF;
                        END LOOP;
                    END;
                    $routines$;
                    """);
        }
        for (var script : scripts) {
            try (var statement = connection.createStatement()) {
                statement.execute(script.sql());
            } catch (SQLException error) {
                throw new SQLException("SQL installation failed in " + script.name() + ": " + error.getMessage(),
                        error.getSQLState(), error);
            }
        }
    }

    private static void executeScript(Connection connection, Path script) throws IOException, SQLException {
        try (var statement = connection.createStatement()) {
            statement.execute(Files.readString(script));
        } catch (SQLException error) {
            throw new SQLException("SQL installation failed in " + script.getFileName() + ": " + error.getMessage(),
                    error.getSQLState(), error);
        }
    }

    /** Immutable selected inputs; strings are the verified bytes captured by the finite entry. */
    record CapturedScripts(SqlScript bootstrap,List<SqlScript> runtime,SqlScript administrator,java.util.Map<String,SqlScript> solutionInitializers) {
        CapturedScripts(SqlScript bootstrap,List<SqlScript> runtime,SqlScript administrator) {
            this(bootstrap,runtime,administrator,java.util.Map.of());
        }
        CapturedScripts {
            solutionInitializers=java.util.Map.copyOf(solutionInitializers);
            java.util.Objects.requireNonNull(bootstrap);java.util.Objects.requireNonNull(administrator);
            if(!bootstrap.name().equals("0300-configuration.sql")||!administrator.name().equals("0400-configuration-admin.sql"))
                throw new IllegalArgumentException("bootstrap_sql_inputs_invalid");
            java.util.Objects.requireNonNull(bootstrap.sql());java.util.Objects.requireNonNull(administrator.sql());
            runtime=List.copyOf(runtime);if(runtime.isEmpty())throw new IllegalArgumentException("bootstrap_sql_inputs_invalid");
            int previous=0;
            for(var script:runtime){
                if(script==null||script.name()==null||script.sql()==null||!script.name().matches("[0-9]{4}-.+\\.sql")
                    ||script.name().contains("/")||script.name().contains("\\"))throw new IllegalArgumentException("bootstrap_sql_inputs_invalid");
                int number=Integer.parseInt(script.name().substring(0,4));
                if(number<100||number%100!=0||previous!=0&&number!=previous+100)throw new IllegalArgumentException("bootstrap_sql_order_invalid");
                previous=number;
            }
        }
    }

    /** Only observation-missing schemas are passed here; the old direct/profile path is unchanged. */
    static void initializeSelectedMissingSchemas(DataSource source,List<EntitySchema> missing,CapturedScripts scripts,Runnable current)throws Exception {
        java.util.Objects.requireNonNull(source);java.util.Objects.requireNonNull(scripts);java.util.Objects.requireNonNull(current);
        var names=new java.util.HashSet<String>();
        for(var schema:missing){
            schema.validateIdentity();schema.authenticationOrigin();
            if(!names.add(schema.getId()))throw new IllegalArgumentException("bootstrap_schema_input_invalid");
        }
        for(var schema:missing.stream().sorted(Comparator.comparingInt(EntitySchema::getLocalNumber)).toList()){
            current.run();initializeSelectedMissingSchema(source,schema.getId(),scripts,current);current.run();
        }
    }

    private static void initializeSelectedMissingSchema(DataSource source,String schema,CapturedScripts scripts,Runnable current)throws Exception {
        Connection connection=null;Exception failure=null;boolean transaction=false;
        try {
            connection=source.getConnection();
            if(!connection.getAutoCommit())throw new IllegalStateException("schema_fresh_connection_required");
            connection.setAutoCommit(false);transaction=true;
            try(var statement=connection.prepareStatement(
                    "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(current_database()), pg_catalog.hashtext(?))")){
                statement.setString(1,schema);statement.execute();
            }
            try(var statement=connection.prepareStatement("SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = ?")){
                statement.setString(1,schema);
                try(var result=statement.executeQuery()){
                    if(result.next())throw new ExistingDatabasePreflight.Refusal("schema_changed");
                }
            }
            try(var statement=connection.prepareStatement("SELECT pg_catalog.set_config('search_path', ?, true)")){
                statement.setString(1,schema);statement.execute();
            }
            executeCapturedScript(connection,scripts.bootstrap());
            install(connection,withInitializer(scripts.runtime(),scripts.solutionInitializers().get(schema)));
            executeCapturedScript(connection,scripts.administrator());
            current.run();connection.commit();
        }catch(Exception error){
            failure=error;
            if(connection!=null&&transaction)try{connection.rollback();}catch(Exception cleanup){failure=new ExistingDatabasePreflight.Refusal("cleanup_unconfirmed");}
        }finally{
            if(connection!=null)try{connection.close();}catch(Exception cleanup){failure=new ExistingDatabasePreflight.Refusal("cleanup_unconfirmed");}
        }
        if(failure!=null)throw failure;
    }

    private static void executeCapturedScript(Connection connection,SqlScript script)throws SQLException {
        try(var statement=connection.createStatement()){statement.execute(script.sql());}
    }

}

