package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.env.MockEnvironment;
import javax.sql.DataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class PgRuntimeInstallerTests {
    @ParameterizedTest
    @CsvSource({"true,true,0","false,false,1","true,false,2"})
    void repeatSaveChecksTheInstalledCatalogAgainAfterHandlerCleanup(
            boolean initial, boolean afterCleanup, int fullPass) throws Exception {
        var catalog = new RuntimeCompatibilityTests.CatalogFixture(List.of("empty"));
        var connection = catalog.connection();
        var ddl = mock(Statement.class);
        when(connection.createStatement()).thenReturn(ddl);
        var tables = mock(ResultSet.class);
        when(ddl.executeQuery(contains("count(*)=3"))).thenReturn(tables);
        when(tables.next()).thenReturn(true);
        when(tables.getBoolean(1)).thenReturn(true);
        var check = mock(java.sql.PreparedStatement.class);
        var evidence = mock(ResultSet.class);
        doReturn(check).when(connection).prepareStatement(contains("i.scripts_hash=?"));
        when(check.executeQuery()).thenReturn(evidence);
        when(evidence.next()).thenReturn(true);
        when(evidence.getBoolean(1)).thenReturn(initial, afterCleanup);
        var record = mock(java.sql.PreparedStatement.class);
        doReturn(record).when(connection).prepareStatement(contains("INSERT INTO a_runtime_installation"));
        var scripts = List.of(new PgRuntimeInstaller.SqlScript("0400-storage-types.sql", "SELECT 9876"));
        var hash = PgSnapshotText.hash(PgSnapshotText.platform(scripts));

        PgRuntimeInstaller.install(connection, scripts);

        verify(check,times(initial ? 2 : 1)).setString(1,hash);
        verify(ddl,times(initial ? 1 : 0)).execute(contains("a_presentation_cache"));
        verify(ddl,times(Math.max(fullPass,1))).execute(contains("DO $routines$"));
        verify(ddl,times(fullPass == 0 ? 0 : 1)).execute("SELECT 9876");
        verify(record,times(fullPass == 0 ? 0 : 1)).setString(1,hash);
        verify(ddl,times(fullPass == 0 ? 1 : 0)).execute("CALL a_reset_publication_bindings()");
        verify(ddl,times(fullPass == 0 ? 1 : 0)).execute("CALL a_reset_capability_hooks()");
        verify(connection,never()).commit();
        verify(connection,never()).rollback();
        catalog.closed();
    }

    @Test void publicationCannotCommitWithoutItsInventory() throws Exception {
        var connection = mock(Connection.class);
        var statement = mock(Statement.class);
        when(connection.createStatement()).thenReturn(statement);
        when(statement.executeUpdate(contains("UPDATE a_runtime_installation"))).thenReturn(0);
        assertThatThrownBy(() -> PgRuntimeInstaller.sealPublication(connection))
                .isInstanceOf(SQLException.class).hasMessageContaining("inventory");
        verify(statement).close();
        verify(connection,never()).commit();
    }

    @Test void solutionInitializerRunsOnceAfterItsStorageAndBeforeRuntimeTypes() throws Exception {
        var runtime = PgRuntimeInstaller.readScripts(Path.of("."));
        var solution = new PgRuntimeInstaller.SqlScript("solution-init.sql", "SELECT 1");
        var bootstrap = PgRuntimeInstaller.withInitializer(runtime, solution);
        assertThat(bootstrap.subList(0, 3)).containsExactly(runtime.getFirst(), solution, runtime.get(1));
        assertThat(bootstrap).hasSize(runtime.size() + 1);
        assertThat(PgRuntimeInstaller.withInitializer(runtime, null)).isSameAs(runtime).doesNotContain(solution);
        assertThatThrownBy(() -> PgRuntimeInstaller.withInitializer(runtime.subList(1, runtime.size()), solution))
                .isInstanceOf(IllegalStateException.class);
    }
    @Test void freshInstallCreatesTypeMapsBeforeCharacteristicSqlFunctions() throws Exception {
        var scripts = PgRuntimeInstaller.readScripts(Path.of("."));
        var refresh = scripts.stream().filter(script -> script.name().endsWith("-finalize.sql")).findFirst().orElseThrow();
        var consumer = scripts.stream().filter(script -> script.sql().contains(
                "CREATE OR REPLACE FUNCTION a_characteristic_type_at_site(")).findFirst().orElseThrow();
        assertThat(refresh.sql()).contains("CALL a_call_conf_refresh_type_map();");
        assertThat(scripts).containsSubsequence(refresh, consumer);
    }

    @ParameterizedTest @ValueSource(strings={"missing","matching","foreign","invalid","duplicate","no_namespace"})
    void runtimeReplacementChecksExistingMarkerAfterLockBeforeDroppingAnything(String marker)throws Exception{
        var catalog=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty"));catalog.guard=marker;
        var connection=catalog.connection();var statement=mock(Statement.class);when(connection.createStatement()).thenReturn(statement);
        var scripts=List.of(new PgRuntimeInstaller.SqlScript("test.sql","SELECT 1"));
        boolean allowed=List.of("missing","matching").contains(marker);
        if(allowed)PgRuntimeInstaller.install(connection,scripts);
        else assertThatThrownBy(()->PgRuntimeInstaller.install(connection,scripts)).hasMessage("runtime_contract_transition_refused");
        var guard=catalog.statements.getFirst();var order=inOrder(statement,connection,guard);
        order.verify(statement).execute("SELECT pg_advisory_xact_lock(hashtext(current_database()), hashtext(current_schema()))");
        order.verify(connection).prepareStatement(contains("LEFT JOIN pg_catalog.pg_proc p"));order.verify(guard).executeQuery();
        if(allowed){order.verify(statement).execute(contains("DO $routines$"));order.verify(statement).execute("SELECT 1");}
        else {verify(statement,never()).execute(contains("DROP"));verify(statement,never()).execute("SELECT 1");}
        catalog.closed();verify(connection,never()).commit();verify(connection,never()).rollback();verify(connection,never()).close();verify(connection,never()).setAutoCommit(anyBoolean());
    }
    @Test void guardQueryOrResourceFailureCannotBeFollowedByRoutineDrop()throws Exception{
        for(String failure:List.of("query","statement","result")){
            var catalog=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty"));
            if(failure.equals("query"))catalog.failExecute="guard";if(failure.equals("statement"))catalog.failStatementClose="guard";if(failure.equals("result"))catalog.failResultClose="guard";
            var connection=catalog.connection();var statement=mock(Statement.class);when(connection.createStatement()).thenReturn(statement);
            assertThatThrownBy(()->PgRuntimeInstaller.install(connection,List.of(new PgRuntimeInstaller.SqlScript("test.sql","SELECT 1")))).isInstanceOf(SQLException.class);
            verify(statement,never()).execute(contains("DROP"));verify(statement,never()).execute("SELECT 1");verify(connection,never()).commit();verify(connection,never()).rollback();catalog.closed();
        }
    }
    private record Fixture(DataSource source, Connection connection, Statement statement, ResultSet row) {}
    private Fixture primary() throws Exception {
        var source=mock(DataSource.class);var connection=mock(Connection.class);var statement=mock(Statement.class);var row=mock(ResultSet.class);
        when(source.getConnection()).thenReturn(connection);when(connection.getAutoCommit()).thenReturn(true);
        when(connection.createStatement()).thenReturn(statement);when(statement.executeQuery(anyString())).thenReturn(row);
        when(row.next()).thenReturn(true);when(row.getInt(1)).thenReturn(180000);
        return new Fixture(source,connection,statement,row);
    }
    @Test void infrastructureBootstrapValidatesExistingRoleWithoutClusterRoleChanges() throws Exception {
        var sql = Files.readString(Path.of("src/sql/bootstrap/0100-app.sql"));
        assertThat(sql).doesNotContainPattern("(?im)^\\s*(CREATE|ALTER|DROP)\\s+ROLE\\b")
                .doesNotContainPattern("(?im)^\\s*GRANT\\s+r1_runtime\\s+TO\\b");
        assertThat(sql).contains("Existing r1_runtime role is required", "pg_has_role(current_user, 'r1_runtime', 'SET')",
                "runtime_role.rolsuper OR runtime_role.rolinherit", "runtime_role.rolcreaterole", "runtime_role.rolcreatedb",
                "runtime_role.rolcanlogin", "runtime_role.rolreplication", "runtime_role.rolbypassrls",
                "CREATE SCHEMA app", "BEGIN;", "COMMIT;");
    }
    @Test void bootstrapAndRegistrationUseTheSameLocalNumberRangeAsTheHost() throws Exception {
        var bootstrap=Files.readString(Path.of("src/sql/bootstrap/0100-app.sql"));
        assertThat(bootstrap).contains("local_number integer NOT NULL UNIQUE CHECK (local_number BETWEEN 1 AND "+EntitySchema.maxLocalNumber()+")");
        var registration=Files.readString(Path.of("src/sql/bootstrap/0200-register-applications.sql"));
        assertThat(registration).contains("(item->>'localNumber') !~ '^[1-9][0-9]?$'");
    }
    @Test void prerequisitesRunWithoutConfigurationsWithoutWalBootstrapOrTransactionMutation() throws Exception {
        var f=primary();PgRuntimeInstaller.initializeMissingSchemas(f.source,List.of(),new MockEnvironment());
        verify(f.statement).executeQuery("SELECT pg_catalog.current_setting('server_version_num')::integer, pg_catalog.pg_is_in_recovery(), pg_catalog.current_setting('transaction_read_only')::boolean");
        verify(f.statement,never()).execute(anyString());
        verify(f.connection,never()).setAutoCommit(anyBoolean());verify(f.connection,never()).commit();verify(f.connection,never()).rollback();
        verify(f.source,times(1)).getConnection();verify(f.row).close();verify(f.statement).close();verify(f.connection).close();
        assertThat(Files.exists(Path.of("src/sql/runtime/0100-event-log-queue.sql"))).isFalse();
        assertThat(new org.springframework.core.io.ClassPathResource("sql/runtime/0100-event-log-queue.sql").exists()).isFalse();
    }
    @ParameterizedTest @ValueSource(ints={170000,179999})
    void olderPostgresRemainsUnsupportedBeforeConfigurationInitialization(int version) throws Exception {
        var f=primary();when(f.row.getInt(1)).thenReturn(version);
        var schema=new EntitySchema();schema.setId("public");schema.setLocalNumber(1);
        var environment=new MockEnvironment();environment.setActiveProfiles("dev");
        assertThatThrownBy(()->PgRuntimeInstaller.initializeMissingSchemas(f.source,List.of(schema),environment))
                .isInstanceOf(IllegalStateException.class).hasMessage("TypeSer requires writable primary PostgreSQL 18+");
        verify(f.source,times(1)).getConnection();verify(f.connection,never()).setAutoCommit(anyBoolean());
    }
    @Test void sharedReaderReturnsDiagnosticReadOnlyFactsWithoutRequiringAnotherConnection() throws Exception {
        var f=primary();when(f.connection.getAutoCommit()).thenReturn(false);when(f.row.getBoolean(3)).thenReturn(true);
        var facts=PgRuntimeInstaller.readServerFacts(f.connection,5);
        assertThat(facts.version()).isEqualTo(180000);assertThat(facts.recovery()).isFalse();assertThat(facts.transactionReadOnly()).isTrue();
        assertThatThrownBy(facts::requireWritablePrimary).hasMessage("TypeSer requires writable primary PostgreSQL 18+");
        verify(f.statement).setQueryTimeout(5);verifyNoInteractions(f.source);verify(f.connection,never()).setAutoCommit(anyBoolean());
    }
    @Test void sharedReaderRejectsUnboundedTimeoutBeforeSql() {
        var connection=mock(Connection.class);
        for(var seconds:List.of(-1,0,31))assertThatThrownBy(()->PgRuntimeInstaller.readServerFacts(connection,seconds)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(connection);
    }
    @ParameterizedTest @CsvSource({"true,false","false,true","true,true"})
    void standbyOrReadOnlyTargetIsRefusedWithoutServerChanges(boolean recovery, boolean readOnly) throws Exception {
        var f=primary();when(f.row.getBoolean(2)).thenReturn(recovery);when(f.row.getBoolean(3)).thenReturn(readOnly);
        assertThatThrownBy(()->PgRuntimeInstaller.initializeMissingSchemas(f.source,List.of(),new MockEnvironment()))
                .isInstanceOf(IllegalStateException.class).hasMessage("TypeSer requires writable primary PostgreSQL 18+");
        verify(f.statement,never()).execute(anyString());verify(f.connection,never()).commit();verify(f.connection,never()).rollback();verify(f.connection).close();
    }
    @Test void missingServerResultAndNonAutoCommitConnectionFailExplicitly() throws Exception {
        var missing=primary();when(missing.row.next()).thenReturn(false);
        assertThatThrownBy(()->PgRuntimeInstaller.validateServer(missing.source)).isInstanceOf(IllegalStateException.class);
        var transaction=primary();when(transaction.connection.getAutoCommit()).thenReturn(false);
        assertThatThrownBy(()->PgRuntimeInstaller.validateServer(transaction.source)).isInstanceOf(IllegalStateException.class).hasMessageContaining("fresh auto-commit");
        verify(transaction.connection,never()).createStatement();verify(transaction.connection,never()).setAutoCommit(anyBoolean());
    }
    @Test void prerequisiteSqlFailureRetainsCauseAndPreventsConfigurationInitialization() throws Exception {
        var f=primary();var failure=new SQLException("Unavailable target","08006");when(f.statement.executeQuery(anyString())).thenThrow(failure);
        assertThatThrownBy(()->PgRuntimeInstaller.initializeMissingSchemas(f.source,List.of(),new MockEnvironment()))
                .isInstanceOf(IllegalStateException.class).hasCause(failure);
        verify(f.source,times(1)).getConnection();verify(f.connection,never()).setAutoCommit(anyBoolean());verify(f.connection).close();
    }
    @Test void invalidRegistrationIsRejectedBeforeAnyInfrastructureChange() {
        var source=mock(DataSource.class);var schema=new EntitySchema();schema.setId("app");schema.setLocalNumber(1);
        assertThatThrownBy(()->PgRuntimeInstaller.initializeMissingSchemas(source,List.of(schema),new MockEnvironment())).isInstanceOf(IllegalStateException.class);verifyNoInteractions(source);
    }
    @ParameterizedTest @ValueSource(strings={"","default","prod","qa"})
    void nonAuthoringProfilesOnlyValidatePrerequisites(String profile) throws Exception {
        var f=primary();var schema=new EntitySchema();schema.setId("public");schema.setLocalNumber(1);
        var environment=new MockEnvironment();if(!profile.isEmpty())environment.setActiveProfiles(profile);
        PgRuntimeInstaller.initializeMissingSchemas(f.source,List.of(schema),environment);
        verify(f.source,times(1)).getConnection();verify(f.connection,never()).prepareStatement(anyString());verify(f.connection,never()).setAutoCommit(anyBoolean());
    }
    @ParameterizedTest @ValueSource(strings={"dev","local_prod","local_qa"})
    void localProfilesStillAttemptConfigurationBootstrapAfterPrerequisites(String profile) throws Exception {
        var f=primary();var schema=new EntitySchema();schema.setId("public");schema.setLocalNumber(1);
        var environment=new MockEnvironment();environment.setActiveProfiles(profile);var failure=new SQLException("configuration connection unavailable");
        when(f.source.getConnection()).thenReturn(f.connection).thenThrow(failure);
        assertThatThrownBy(()->PgRuntimeInstaller.initializeMissingSchemas(f.source,List.of(schema),environment)).isInstanceOf(IllegalStateException.class).hasCause(failure);
        verify(f.source,times(2)).getConnection();verify(f.connection,never()).commit();
    }

    private record SelectedFixture(DataSource source,Connection connection,List<String> events,List<Statement> statements,
                                   List<java.sql.PreparedStatement> prepared,RuntimeCompatibilityTests.CatalogFixture catalog) {}
    private SelectedFixture selectedFixture(boolean exists,String failure)throws Exception{
        var catalog=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty"));var connection=catalog.connection();var source=mock(DataSource.class);
        var events=new java.util.ArrayList<String>();var statements=new java.util.ArrayList<Statement>();var prepared=new java.util.ArrayList<java.sql.PreparedStatement>();
        var auto=new java.util.concurrent.atomic.AtomicBoolean(true);when(source.getConnection()).thenReturn(connection);
        when(connection.getAutoCommit()).thenAnswer(call->auto.get());
        doAnswer(call->{auto.set(call.getArgument(0));events.add("auto:"+call.getArgument(0));return null;}).when(connection).setAutoCommit(anyBoolean());
        doAnswer(call->{events.add("commit");if(failure.equals("commit"))throw new SQLException("SYNTHETIC-SECRET","08006");return null;}).when(connection).commit();
        doAnswer(call->{events.add("rollback");if(failure.equals("rollback"))throw new SQLException("SYNTHETIC-SECRET","08006");return null;}).when(connection).rollback();
        doAnswer(call->{events.add("close");if(failure.equals("close"))throw new SQLException("SYNTHETIC-SECRET","08006");return null;}).when(connection).close();
        when(connection.createStatement()).thenAnswer(call->{
            var statement=mock(Statement.class);statements.add(statement);
            when(statement.execute(anyString())).thenAnswer(invocation->{var sql=invocation.getArgument(0,String.class);events.add(sql);
                if((failure.equals("sql")||failure.equals("rollback"))&&sql.equals("SELECT captured-runtime"))throw new SQLException("SYNTHETIC-SECRET","08006");return false;});
            return statement;
        });
        doAnswer(call->{
            var sql=call.getArgument(0,String.class);if(catalog.handles(sql))return catalog.prepare(sql);
            var statement=mock(java.sql.PreparedStatement.class);prepared.add(statement);
            doAnswer(value->{events.add(sql+":"+value.getArgument(1));return null;}).when(statement).setString(anyInt(),anyString());
            when(statement.execute()).thenReturn(false);var row=mock(ResultSet.class);when(row.next()).thenReturn(exists);when(statement.executeQuery()).thenReturn(row);
            return statement;
        }).when(connection).prepareStatement(anyString());
        return new SelectedFixture(source,connection,events,statements,prepared,catalog);
    }
    private PgRuntimeInstaller.CapturedScripts capturedScripts(){
        return new PgRuntimeInstaller.CapturedScripts(new PgRuntimeInstaller.SqlScript("0300-configuration.sql","SELECT captured-bootstrap"),
                List.of(new PgRuntimeInstaller.SqlScript("0200-captured.sql","SELECT captured-runtime")),
                new PgRuntimeInstaller.SqlScript("0400-configuration-admin.sql","SELECT captured-administrator"));
    }
    private EntitySchema selectedSchema(String name,int number){var schema=new EntitySchema();schema.setId(name);schema.setLocalNumber(number);return schema;}
    @Test void observationMissingSchemaAppearingUnderTheExistingLockIsRefusedWithoutAdoption()throws Exception{
        var f=selectedFixture(true,"");var checks=new java.util.concurrent.atomic.AtomicInteger();
        assertThatThrownBy(()->PgRuntimeInstaller.initializeSelectedMissingSchemas(f.source(),List.of(selectedSchema("empty",1)),capturedScripts(),checks::incrementAndGet))
                .hasMessage("schema_changed").hasNoCause();
        assertThat(f.events().getFirst()).isEqualTo("auto:false");assertThat(f.events()).anyMatch(value->value.startsWith("SELECT pg_catalog.pg_advisory_xact_lock"));
        assertThat(f.events()).noneMatch(value->value.startsWith("SELECT captured"));verify(f.connection(),never()).commit();verify(f.connection()).rollback();verify(f.connection()).close();
        verify(f.connection(),never()).setAutoCommit(true);assertThat(checks).hasValue(1);
    }
    @Test void selectedSchemaExecutesCapturedBytesAndKeepsItsOwnTransactionAndSeedOrder()throws Exception{
        var f=selectedFixture(false,"");var checks=new java.util.concurrent.atomic.AtomicInteger();
        try(var files=mockStatic(Files.class,CALLS_REAL_METHODS)){
            files.when(()->Files.readString(any(Path.class))).thenThrow(new AssertionError("selected scripts must not be reread"));
            PgRuntimeInstaller.initializeSelectedMissingSchemas(f.source(),List.of(selectedSchema("empty",1)),capturedScripts(),checks::incrementAndGet);
        }
        assertThat(f.events().indexOf("SELECT captured-bootstrap")).isLessThan(f.events().indexOf("SELECT captured-runtime"));
        assertThat(f.events().indexOf("SELECT captured-runtime")).isLessThan(f.events().indexOf("SELECT captured-administrator"));
        assertThat(f.events().indexOf("SELECT captured-administrator")).isLessThan(f.events().indexOf("commit"));
        verify(f.connection()).commit();verify(f.connection(),never()).rollback();verify(f.connection()).close();verify(f.connection(),never()).setAutoCommit(true);
        assertThat(checks).hasValue(3);f.catalog().closed();for(var statement:f.statements())verify(statement).close();
    }
    @Test void selectedSchemasUseFreshSeparateConnectionsInLocalNumberOrder()throws Exception{
        var first=selectedFixture(false,"");var second=selectedFixture(false,"");var source=mock(DataSource.class);
        when(source.getConnection()).thenReturn(first.connection(),second.connection());
        PgRuntimeInstaller.initializeSelectedMissingSchemas(source,List.of(selectedSchema("demo",2),selectedSchema("empty",1)),capturedScripts(),()->{});
        assertThat(first.events()).anyMatch(value->value.startsWith("SELECT pg_catalog.set_config")&&value.endsWith(":empty"));
        assertThat(second.events()).anyMatch(value->value.startsWith("SELECT pg_catalog.set_config")&&value.endsWith(":demo"));
        verify(first.connection()).commit();verify(second.connection()).commit();verify(source,times(2)).getConnection();
    }
    @Test void selectedSchemaFailureStopsBeforeAnotherSchemaAndDoesNotResetUncertainAutoCommit()throws Exception{
        for(var kind:List.of("sql","guard","commit","rollback","close")){
            var f=selectedFixture(false,kind);var checks=new java.util.concurrent.atomic.AtomicInteger();
            Runnable guard=()->{if(checks.incrementAndGet()==2&&kind.equals("guard"))throw new ExistingDatabasePreflight.Refusal("bootstrap_inputs_changed");};
            var failure=catchThrowable(()->PgRuntimeInstaller.initializeSelectedMissingSchemas(f.source(),List.of(selectedSchema("empty",1),selectedSchema("demo",2)),capturedScripts(),guard));
            assertThat(failure).isNotNull();if(List.of("rollback","close").contains(kind))assertThat(failure).hasMessage("cleanup_unconfirmed").hasNoCause();
            verify(f.source(),times(1)).getConnection();verify(f.connection()).close();verify(f.connection(),never()).setAutoCommit(true);verify(f.connection(),atMostOnce()).commit();
            if(!kind.equals("close"))verify(f.connection()).rollback();
        }
    }
    @Test void selectedSchemaRequiresGuardAndRejectsInvalidCapturedScriptOrderBeforeConnections()throws Exception{
        var source=mock(DataSource.class);
        assertThatThrownBy(()->PgRuntimeInstaller.initializeSelectedMissingSchemas(source,List.of(),capturedScripts(),null)).isInstanceOf(NullPointerException.class);
        assertThatThrownBy(()->new PgRuntimeInstaller.CapturedScripts(capturedScripts().bootstrap(),
                List.of(new PgRuntimeInstaller.SqlScript("0200-a.sql","A"),new PgRuntimeInstaller.SqlScript("0400-b.sql","B")),capturedScripts().administrator()))
                .hasMessage("bootstrap_sql_order_invalid");
        verifyNoInteractions(source);
    }

    @Test void realRuntimeScriptsUseStrictHundredStepOrderAndSelectedSourceInputsAcceptsThem() throws Exception {
        var runtime = PgRuntimeInstaller.readScripts(Path.of("."));
        assertThat(runtime).isNotEmpty();
        assertThat(runtime.stream().map(PgRuntimeInstaller.SqlScript::name)).endsWith(
                "4300-exchange-plan.sql", "4400-accounting-register.sql", "4500-accounting-document.sql", "4600-accounting-integrity.sql",
                "4700-skd-runtime.sql", "4800-skd-balance.sql", "4900-skd-describe.sql");
        int previous = 0;
        for (var script : runtime) {
            int number = Integer.parseInt(script.name().substring(0, 4));
            assertThat(number).isGreaterThanOrEqualTo(100);
            assertThat(number % 100).isZero();
            if (previous != 0) assertThat(number).isEqualTo(previous + 100);
            previous = number;
        }
        var captured = new PgRuntimeInstaller.CapturedScripts(
                new PgRuntimeInstaller.SqlScript("0300-configuration.sql", "SELECT 1"),
                runtime,
                new PgRuntimeInstaller.SqlScript("0400-configuration-admin.sql", "SELECT 2"));
        assertThat(captured.runtime()).hasSameSizeAs(runtime);
    }

}

