package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;

import javax.sql.DataSource;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Atomic, additive materialization of hosting registrations; never migrates existing records. */
public final class ApplicationRegistryInstaller {
    private ApplicationRegistryInstaller() {}
    record SchemaRow(String id, int localNumber, String authOrigin) {}
    record EntryRow(int id, int siteId, String schema, String requestMode, String origin) {}
    /** One host/SQL protocol. Full expected rows are never replaced by a selected subset. */
    record Input(int format, String database, List<SchemaRow> expectedSchemas, List<EntryRow> expectedEntries,
                 List<String> requiredSchemaIds, List<Integer> requiredEntryIds,
                 List<String> permittedInsertSchemaIds, List<Integer> permittedInsertEntryIds) {
        Input {
            if (format != 1 || database == null || database.isBlank()
                    || expectedSchemas == null || expectedEntries == null) throw new IllegalArgumentException("registration_input_invalid");
            var schemaIds = new HashSet<String>();
            var numbers = new HashSet<Integer>();
            for (var row : expectedSchemas) {
                if (row == null || row.id() == null || row.id().isBlank()
                        || row.localNumber() < 1 || row.localNumber() > EntitySchema.maxLocalNumber()
                        || !schemaIds.add(row.id()) || !numbers.add(row.localNumber())) throw new IllegalArgumentException("registration_input_invalid");
            }
            var entryIds = new HashSet<Integer>();
            for (var row : expectedEntries) {
                if (row == null || !entryIds.add(row.id()) || row.id() < 0
                        || (row.id() == 0 ? row.siteId() != 1 || row.schema() != null || row.requestMode() != null
                        : !schemaIds.contains(row.schema()) || row.requestMode() == null)) throw new IllegalArgumentException("registration_input_invalid");
            }
            if (!entryIds.contains(0)) throw new IllegalArgumentException("registration_root_required");
            expectedSchemas = expectedSchemas.stream().sorted(Comparator.comparing(SchemaRow::id)).toList();
            expectedEntries = expectedEntries.stream().sorted(Comparator.comparingInt(EntryRow::id)).toList();
            requiredSchemaIds = subset(requiredSchemaIds, schemaIds);
            requiredEntryIds = subset(requiredEntryIds, entryIds);
            permittedInsertSchemaIds = subset(permittedInsertSchemaIds, schemaIds);
            permittedInsertEntryIds = subset(permittedInsertEntryIds, entryIds);
            if (!requiredEntryIds.contains(0)) throw new IllegalArgumentException("registration_root_required");
            if (!requiredSchemaIds.containsAll(permittedInsertSchemaIds)
                    || !requiredEntryIds.containsAll(permittedInsertEntryIds)) throw new IllegalArgumentException("registration_insert_not_required");
            for (var row : expectedEntries) if (requiredEntryIds.contains(row.id()) && row.schema() != null
                    && !requiredSchemaIds.contains(row.schema())) throw new IllegalArgumentException("registration_entry_schema_not_required");
        }
    }

    private static <T extends Comparable<? super T>> List<T> subset(List<T> values, Set<T> expected) {
        if (values == null || values.stream().anyMatch(value -> value == null || !expected.contains(value))
                || new HashSet<>(values).size() != values.size()) throw new IllegalArgumentException("registration_subset_invalid");
        return values.stream().sorted().toList();
    }

    static Input input(ApplicationRegistry registry, ApplicationRegistry.Selection selection) {
        var schemas = new ArrayList<SchemaRow>();
        registry.schemas().forEach((name, schema) -> {
            var target = schema.targets().get(selection.environment());
            if (target != null) schemas.add(new SchemaRow(name, schema.localNumber(), target.authOrigin()));
        });
        var entries = new ArrayList<EntryRow>();
        entries.add(new EntryRow(0, 1, null, null, selection.deployment().rootOrigin()));
        registry.applications().forEach((name, app) -> {
            var target = app.targets().get(selection.environment());
            if (target != null) entries.add(new EntryRow(target.entryPointId(), app.siteId(), app.schema(), app.requestMode(), target.origin()));
        });
        var schemaIds = schemas.stream().map(SchemaRow::id).toList();
        var entryIds = entries.stream().map(EntryRow::id).toList();
        return new Input(1, selection.deployment().database(), schemas, entries, schemaIds, entryIds,
                selection.authoring() ? schemaIds : List.of(), selection.authoring() ? entryIds : List.of());
    }

    public static void synchronize(DataSource source, Environment environment) {
        var registry = ApplicationRegistry.load(environment);
        var selection = registry.select(environment);
        synchronize(source, registry, selection);
    }

    static void synchronize(DataSource source, ApplicationRegistry registry, ApplicationRegistry.Selection selection) {
        synchronize(source, input(registry, selection));
    }

    static java.io.InputStream registrationSql() throws java.io.IOException {
        var resource = "sql/bootstrap/0200-register-applications.sql";
        if (ApplicationRegistry.usesInstalledPlatform()) {
            var file = ApplicationRegistry.platformRoot(ApplicationRegistry.projectRoot()).resolve("src").resolve(resource);
            if (!java.nio.file.Files.isRegularFile(file, java.nio.file.LinkOption.NOFOLLOW_LINKS) || !file.equals(file.toRealPath())) throw new java.io.IOException("Expected physical registration SQL: " + file);
            return java.nio.file.Files.newInputStream(file);
        }
        return ApplicationRegistryInstaller.class.getResourceAsStream("/" + resource);
    }

    private static void synchronize(DataSource source, Input registrations) {
        try (var resource = registrationSql()) {
            if (resource == null) throw new IllegalStateException("Packaged registration SQL is missing");
            var sql = new String(resource.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
            var json = new ObjectMapper().writeValueAsString(registrations);
            try (var connection = source.getConnection()) {
                if (!connection.getAutoCommit()) throw new IllegalStateException("Registry bootstrap requires a fresh connection");
                connection.setAutoCommit(false);
                try {
                    try (var statement = connection.createStatement()) {
                        statement.execute("CREATE TEMP TABLE r1_registration_input(payload jsonb NOT NULL) ON COMMIT DROP");
                    }
                    try (var statement = connection.prepareStatement("INSERT INTO pg_temp.r1_registration_input VALUES (?::jsonb)")) {
                        statement.setString(1, json); statement.executeUpdate();
                    }
                    try (var statement = connection.createStatement()) { statement.execute(sql); }
                    connection.commit();
                } catch (Exception error) {
                    try { connection.rollback(); } catch (Exception rollback) { error.addSuppressed(rollback); }
                    throw error;
                } finally { connection.setAutoCommit(true); }
            }
        } catch (Exception error) {
            throw new IllegalStateException("Application registry initialization failed: " + error.getMessage(), error);
        }
    }

    /** Selected caller supplies the full validated input and a mandatory current-source guard. */
    static void synchronize(DataSource source,Input input,Runnable current)throws Exception {
        java.util.Objects.requireNonNull(source);java.util.Objects.requireNonNull(input);java.util.Objects.requireNonNull(current);
        current.run();
        try(var resource=registrationSql()){
            if(resource==null)throw new IllegalStateException("registration_sql_missing");
            var sql=new String(resource.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
            var json=new ObjectMapper().writeValueAsString(input);
            java.sql.Connection connection=null;Exception failure=null;boolean transaction=false;
            try {
                connection=source.getConnection();
                if(!connection.getAutoCommit())throw new IllegalStateException("registration_fresh_connection_required");
                connection.setAutoCommit(false);transaction=true;
                try(var statement=connection.createStatement()){
                    statement.execute("CREATE TEMP TABLE r1_registration_input(payload jsonb NOT NULL) ON COMMIT DROP");
                }
                try(var statement=connection.prepareStatement("INSERT INTO pg_temp.r1_registration_input VALUES (?::jsonb)")){
                    statement.setString(1,json);statement.executeUpdate();
                }
                try(var statement=connection.createStatement()){statement.execute(sql);}
                current.run();connection.commit();
            }catch(Exception error){
                failure=error;
                if(connection!=null&&transaction)try{connection.rollback();}catch(Exception cleanup){failure=new ExistingDatabasePreflight.Refusal("cleanup_unconfirmed");}
            }finally{
                if(connection!=null)try{connection.close();}catch(Exception cleanup){failure=new ExistingDatabasePreflight.Refusal("cleanup_unconfirmed");}
            }
            // This fresh, nonpooled connection is closed; never change autoCommit after an uncertain rollback.
            if(failure!=null)throw failure;
        }
    }

}

