package p.root;

import org.postgresql.ds.PGSimpleDataSource;
import java.net.URI;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.*;
import java.util.*;

/** Staged internal JDBC owner. No main, Spring bean, CLI/job, bootstrap or default transport is wired. */
public final class ExistingDatabasePreflight {
    private ExistingDatabasePreflight() {}
    @FunctionalInterface public interface Connector { Connection open(PGSimpleDataSource configuredSource) throws SQLException; }
    public record Status(boolean ok,String code,String phase,String message,String nextAction) {}
    public record Correlation(String requestId,String runtimeRunId,String runScopeId,String scopeId,String registrySha256) {}
    public record TargetIdentity(String database,String databaseOid,String systemIdentifier) {}
    public sealed interface Result permits NotRequired,Blocked,Observed,ContextObserved,CompatibleContextObserved { Status status(); }
    public record NotRequired(Status status,Correlation correlation) implements Result {}
    public record Blocked(Status status,Correlation correlation,String sqlState) implements Result {}
    public record Observed(Status status,Correlation correlation,String settingsSha256,TargetIdentity target,
        PgRuntimeInstaller.ServerFacts originalTargetFacts,boolean diagnosticReadOnly,List<String> selectedSchemas,
        boolean fullRegistrationSnapshotChecked,boolean fullDdlSemanticsAttested,boolean quickStartReady) implements Result {
        public Observed { selectedSchemas=List.copyOf(selectedSchemas);Objects.requireNonNull(target);Objects.requireNonNull(originalTargetFacts); }
    }
    /** Data only: no admission, compatibility attestation or production observation provider. */
    public record ContextObserved(Observed core,SelectedRuntimeContext.Observation observation) implements Result {
        public ContextObserved {Objects.requireNonNull(core);Objects.requireNonNull(observation);}
        public Status status(){return core.status();}
    }
    /** Narrow catalog facts, not startup admission or full DDL attestation. */
    public record CompatibleContextObserved(Observed core,SelectedRuntimeContext.Observation observation,
                                            RuntimeCompatibility.Report compatibility) implements Result {
        public CompatibleContextObserved {Objects.requireNonNull(core);Objects.requireNonNull(observation);Objects.requireNonNull(compatibility);}
        public Status status(){return core.status();}
    }
    private record Limits(int schemas,int entries,int namespaces,long bytes,int fetch) {}
    private static Limits limits(){return new Limits(EntitySchema.maxLocalNumber(),4096,EntitySchema.maxLocalNumber(),4194304L,64);}
    private static final class Capture {
        private final ObservationBudget budget;
        Capture(ObservationBudget budget){this.budget=budget;}
        void row(){budget.row();}
        String text(String value,int points,int octets,boolean required){return budget.text(value,points,octets,required);}
    }
    /** Checked arithmetic shared by the bounded collector; no mutable/static capacity state. */
    static long observationBytes(long current,long addition,long maximum){
        if(current<0||addition<0||maximum<0)throw new Refusal("observation_limit_exceeded");
        long next;try{next=Math.addExact(current,addition);}catch(ArithmeticException error){throw new Refusal("observation_limit_exceeded");}
        if(next>maximum)throw new Refusal("observation_limit_exceeded");return next;
    }
    static int utf8Bytes(String value,int points,int octets,boolean required){
        if(value==null){if(required)throw new Refusal("registrations_mismatch");return 0;}
        if(value.codePointCount(0,value.length())>points)throw new Refusal("observation_limit_exceeded");
        try{var size=StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).encode(CharBuffer.wrap(value)).remaining();
            if(size>octets)throw new Refusal("observation_limit_exceeded");return size;
        }catch(CharacterCodingException error){throw new Refusal("registrations_mismatch");}
    }
    private record Column(int oid,int modifier,boolean notNull,String defaultExpression) {}
    static final class Refusal extends RuntimeException {
        final String code;
        Refusal(String code){super(code);this.code=code;}
    }
    static final class ObservationBudget {
        private final java.util.function.LongSupplier clock;
        private final long began;
        private final boolean compatible;
        private long bytes,compatibilityBegan=-1;
        private int statements,compatibilitySchemas;
        ObservationBudget(java.util.function.LongSupplier clock,boolean compatible){this.clock=clock;this.began=clock.getAsLong();this.compatible=compatible;}
        int querySeconds(){var remaining=60000L-(clock.getAsLong()-began)/1_000_000L;if(remaining<=0)throw new Refusal("check_timeout");return (int)Math.min(5,(remaining+999)/1000);}
        int beginQuery(){
            int seconds=querySeconds();
            // 11 preflight queries, 6 shared catalog queries, then publication and possibly DBA1 per schema.
            if(compatible && statements>=17+2*compatibilitySchemas)throw new Refusal("observation_limit_exceeded");
            statements=Math.addExact(statements,1);return seconds;
        }
        int statements(){return statements;}
        long chargedBytes(){return bytes;}
        void beginCompatibility(int schemas){
            if(!compatible||compatibilityBegan>=0)throw new IllegalStateException("compatibility_section_invalid");
            if(schemas<1||schemas>EntitySchema.maxLocalNumber())throw new Refusal("observation_limit_exceeded");
            compatibilitySchemas=schemas;
            compatibilityBegan=bytes;
        }
        private void charge(long count){
            bytes=observationBytes(bytes,count,4194304L);
            // Allow 16 KiB per schema for large selections within the same overall 4 MiB limit.
            if(compatibilityBegan>=0 && bytes-compatibilityBegan>Math.max(524288L,16384L*compatibilitySchemas))
                throw new Refusal("observation_limit_exceeded");
        }
        void row(){charge(64);}
        String text(String value,int points,int octets,boolean required){charge(utf8Bytes(value,points,octets,required));return value;}
    }

    /** Caller supplies the one JDBC transport boundary; future artifact/admission integration is outside B2. */
    public static Result check(SelectedRuntimeScope selected,Connector connector) {
        return check(selected,connector,System::nanoTime);
    }

    static Result check(SelectedRuntimeScope selected,Connector connector,java.util.function.LongSupplier clock) {
        return read(selected,connector,clock,false,false);
    }

    public static Result observeContext(SelectedRuntimeScope selected,Connector connector){return observeContext(selected,connector,System::nanoTime);}
    static Result observeContext(SelectedRuntimeScope selected,Connector connector,java.util.function.LongSupplier clock){return read(selected,connector,clock,true,false);}
    public static Result observeCompatibleContext(SelectedRuntimeScope selected,Connector connector){return observeCompatibleContext(selected,connector,System::nanoTime);}
    static Result observeCompatibleContext(SelectedRuntimeScope selected,Connector connector,java.util.function.LongSupplier clock){return read(selected,connector,clock,true,true);}

    /** One validated transport tuple. No mutable driver/configuration object escapes it. */
    static final class CapturedTransport {
        private final SelectedRuntimeScope selected;
        private final String host,database,user,password,settingsSha;
        private final int port;
        private final boolean mcpEnabled;
        private CapturedTransport(SelectedRuntimeScope selected,LocalDevSettings.Snapshot snapshot,PGSimpleDataSource source,boolean mcpEnabled){
            this.selected=selected;host=source.getServerNames()[0];port=source.getPortNumbers()[0];
            database=source.getDatabaseName();user=source.getUser();password=source.getPassword();settingsSha=snapshot.sha256();
            this.mcpEnabled=mcpEnabled;
        }
        PGSimpleDataSource diagnosticSource(){return configuredSource(host,port,database,user,password,false);}
        PGSimpleDataSource runtimeSource(){
            var source = configuredSource(host,port,database,user,password,true);
            source.setOptions("-c typeser.environment=" + selected.request().run().scope().environment()
                    + " -c typeser.mcp_enabled=" + mcpEnabled);
            return source;
        }
        String settingsSha(){return settingsSha;}
        @Override public String toString(){return "CapturedTransport[redacted]";}
    }

    static CapturedTransport capture(SelectedRuntimeScope selected,LocalDevSettings.Snapshot snapshot){
        return capture(selected,snapshot,ApplicationRegistry.mcpEnabled(Path.of(selected.request().run().scope().root())));
    }

    static CapturedTransport capture(SelectedRuntimeScope selected,LocalDevSettings.Snapshot snapshot,boolean mcpEnabled){
        return new CapturedTransport(selected,snapshot,connectionSource(selected,snapshot.values()),mcpEnabled);
    }

    static Result observeCompatibleContext(SelectedRuntimeScope selected,CapturedTransport captured,Connector connector){
        return read(selected,connector,System::nanoTime,true,true,Objects.requireNonNull(captured));
    }

    /** Finite doctor uses exactly the captured transport; file rereads below are drift guards only. */
    static Result check(SelectedRuntimeScope selected,CapturedTransport captured,Connector connector){
        return read(selected,connector,System::nanoTime,false,false,Objects.requireNonNull(captured));
    }


    /** Read-only bootstrap facts only; not a start context or runtime admission. */
    record BootstrapObservation(TargetIdentity target,PgRuntimeInstaller.ServerFacts originalTargetFacts,
                                boolean appMissing,List<String> existingSchemas,List<String> missingSchemas,
                                SelectedRuntimeScope.Readiness registrationReadiness,String settingsSha256) {
        BootstrapObservation {
            Objects.requireNonNull(target);Objects.requireNonNull(originalTargetFacts);Objects.requireNonNull(registrationReadiness);
            existingSchemas=List.copyOf(existingSchemas);missingSchemas=List.copyOf(missingSchemas);Objects.requireNonNull(settingsSha256);
        }
    }

    static BootstrapObservation inspectBootstrap(SelectedRuntimeScope selected,CapturedTransport captured,Connector connector,Runnable current) {
        return inspectBootstrap(selected,captured,connector,current,System::nanoTime);
    }
    static BootstrapObservation inspectBootstrap(SelectedRuntimeScope selected,CapturedTransport captured,Connector connector,Runnable current,
                                                 java.util.function.LongSupplier clock) {
        Objects.requireNonNull(selected);Objects.requireNonNull(captured);Objects.requireNonNull(connector);Objects.requireNonNull(current);
        if(!selected.request().actions().equals(List.of("bootstrap")))throw new Refusal("bootstrap_action_required");
        if(captured.selected!=selected)throw new Refusal("scope_changed");
        Connection connection=null;boolean transaction=false;Refusal failure=null;BootstrapObservation observed=null;String phase="scope";
        var budget=new ObservationBudget(clock,true);
        try {
            current.run();assertInputsCurrent(selected,captured.settingsSha);budget.querySeconds();
            phase="connect";connection=connector.open(captured.diagnosticSource());if(connection==null)throw new Refusal("connection_unavailable");
            budget.querySeconds();current.run();assertInputsCurrent(selected,captured.settingsSha);
            if(!connection.getAutoCommit())throw new Refusal("fresh_connection_required");
            phase="target";var facts=PgRuntimeInstaller.readServerFacts(connection,budget.beginQuery());
            if(facts.version()<180000)throw new Refusal("postgresql_18_required");
            if(facts.recovery())throw new Refusal("primary_required");if(facts.transactionReadOnly())throw new Refusal("writable_target_required");
            phase="read_only";connection.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);transaction=true;connection.setAutoCommit(false);
            try(var statement=connection.createStatement()){statement.setQueryTimeout(budget.beginQuery());statement.execute("SET TRANSACTION READ ONLY");}
            if(!PgRuntimeInstaller.readServerFacts(connection,budget.beginQuery()).transactionReadOnly())throw new Refusal("diagnostic_read_only_required");
            phase="identity";var target=identity(connection,budget);
            if(!target.database().equals(selected.request().run().database().name()))throw new Refusal("database_target_mismatch");
            phase="role";role(connection,budget);
            phase="infrastructure";boolean present=infrastructurePresent(connection,budget);
            SelectedRuntimeScope.Readiness readiness;
            if(present){
                phase="registrations";var snapshot=registrationSnapshot(connection,budget,selected,limits());
                try{readiness=selected.validateExisting(snapshot);}catch(IllegalStateException error){throw new Refusal("registrations_mismatch");}
            }else{
                var plan=selected.registrationPlan();readiness=new SelectedRuntimeScope.Readiness(plan.requiredSchemaIds(),plan.requiredEntryIds());
            }
            phase="schemas";var namespaces=selectedSchemas(connection,budget,selected,limits(),true);
            var configured=selected.request().run().scope().configurations();
            if(new HashSet<>(namespaces.names()).size()!=namespaces.names().size()||!configured.containsAll(namespaces.names()))throw new Refusal("bootstrap_state_incompatible");
            if(!present&&!namespaces.names().isEmpty())throw new Refusal("bootstrap_state_incompatible");
            if(present)for(var name:namespaces.names())if(readiness.missingSchemaIds().contains(name))
                throw new Refusal("bootstrap_schema_unregistered");
            if(!namespaces.names().isEmpty()){
                phase="compatibility";budget.beginCompatibility(namespaces.bindings().size());var compatible=RuntimeCompatibility.collect(connection,namespaces.bindings(),budget);
                if(compatible instanceof RuntimeCompatibility.Rejected rejected)throw new Refusal(rejected.code());
            }
            var missing=configured.stream().filter(name->!namespaces.names().contains(name)).toList();
            observed=new BootstrapObservation(target,facts,!present,namespaces.names(),missing,readiness,captured.settingsSha);
        }catch(Refusal error){failure=error;}
        catch(SQLException error){
            var state=safeSqlState(error);failure=new Refusal("57014".equals(state)?"query_timeout":"28P01".equals(state)?"database_authentication_failed":
                    "42501".equals(state)?"database_permission_required":"3D000".equals(state)&&phase.equals("connect")?"database_missing":
                    phase.equals("connect")?"database_connection_failed":"database_query_failed");
        }catch(RuntimeException error){failure=new Refusal("bootstrap_observation_refused");}
        finally{
            boolean clean=true;
            if(connection!=null){
                if(transaction)try{connection.rollback();}catch(SQLException|RuntimeException error){clean=false;}
                try{connection.close();}catch(SQLException|RuntimeException error){clean=false;}
            }
            if(!clean)failure=new Refusal("cleanup_unconfirmed");
        }
        if(failure!=null&&failure.code.equals("cleanup_unconfirmed"))throw failure;
        try{current.run();assertInputsCurrent(selected,captured.settingsSha);budget.querySeconds();}
        catch(Refusal error){failure=error;}
        catch(RuntimeException error){failure=new Refusal("bootstrap_inputs_changed");}
        if(failure!=null)throw failure;
        return Objects.requireNonNull(observed);
    }

    /** Fresh write connections retain captured runtimeSource policy; guards alone use bounded SELECTs. */
    static void verifyBootstrapConnection(SelectedRuntimeScope selected,CapturedTransport captured,Connection connection,
                                          TargetIdentity expected,Runnable current)throws SQLException {
        Objects.requireNonNull(current);Objects.requireNonNull(expected);
        if(!selected.request().actions().equals(List.of("bootstrap")))throw new Refusal("bootstrap_action_required");
        if(captured.selected!=selected)throw new Refusal("scope_changed");
        current.run();assertInputsCurrent(selected,captured.settingsSha);
        if(!connection.getAutoCommit())throw new Refusal("fresh_connection_required");
        var facts=PgRuntimeInstaller.readServerFacts(connection,5);
        if(facts.version()<180000)throw new Refusal("postgresql_18_required");
        if(facts.recovery())throw new Refusal("primary_required");if(facts.transactionReadOnly())throw new Refusal("writable_target_required");
        if(!expected.database().equals(selected.request().run().database().name())||!expected.equals(identity(connection,5)))throw new Refusal("database_target_mismatch");
        role(connection,new ObservationBudget(System::nanoTime,false));
        current.run();assertInputsCurrent(selected,captured.settingsSha);
    }

    private static Result read(SelectedRuntimeScope selected,Connector connector,java.util.function.LongSupplier clock,boolean context,boolean compatible) {
        return read(selected,connector,clock,context,compatible,null);
    }

    private static Result read(SelectedRuntimeScope selected,Connector connector,java.util.function.LongSupplier clock,boolean context,boolean compatible,CapturedTransport captured) {
        Objects.requireNonNull(selected);Objects.requireNonNull(connector);
        var request=selected.request();var run=request.run();var scope=run.scope();
        var correlation=new Correlation(request.requestId(),run.runId(),run.runScopeId(),scope.scopeId(),scope.registrySha256());
        if(context&&!request.actions().equals(List.of("start")))return new Blocked(status(false,"context_start_request_required","action"),correlation,null);
        if(request.actions().stream().noneMatch(action->List.of("check","bootstrap","start","first-publication").contains(action)))
            return new NotRequired(status(true,"not_required","action"),correlation);
        var root=Path.of(scope.root());var phase="scope";
        try {
            selected.assertCurrent();
            phase="settings";
            var snapshot=captured==null?selected.settings():null;
            var settingsSha=captured==null?snapshot.sha256():captured.settingsSha;
            if(captured!=null&&captured.selected!=selected)throw new Refusal("scope_changed");
            phase="target";
            var limits=limits();var source=captured==null?connectionSource(selected,snapshot.values(),limits):captured.diagnosticSource();
            if(!selected.settings().sha256().equals(settingsSha))throw new Refusal("settings_changed");
            phase="scope";selected.assertCurrent();
            return inspect(selected,connector,source,settingsSha,correlation,new ObservationBudget(clock,compatible),limits,context,compatible);
        }catch(Refusal error){return new Blocked(status(false,error.code,phase),correlation,null);}
        catch(IllegalStateException error){return new Blocked(status(false,phase.equals("scope")?"scope_changed":"settings_required",phase),correlation,null);}
        catch(RuntimeException error){return new Blocked(status(false,"check_failed",phase),correlation,null);}
    }

    static PGSimpleDataSource connectionSource(SelectedRuntimeScope selected,Map<String,String> settings) {
        return connectionSource(selected,settings,limits());
    }
    private static PGSimpleDataSource connectionSource(SelectedRuntimeScope selected,Map<String,String> settings,Limits limits) {
        var declared=selected.request().run().database();if(declared==null)throw new Refusal("database_selection_required");
        String expectedDatabase;
        ApplicationRegistryInstaller.Input plan;
        try {plan=selected.registrationPlan();expectedDatabase=plan.database();}
        catch(IllegalStateException error) { throw new Refusal("scope_changed"); }
        if(plan.expectedSchemas().size()>limits.schemas()||plan.expectedEntries().size()>limits.entries())throw new Refusal("observation_limit_exceeded");
        if(!declared.name().equals(expectedDatabase))throw new Refusal("database_target_mismatch");
        var raw=settings.get("TYPESER_DATABASE_URL");
        if(raw==null||!raw.startsWith("jdbc:postgresql://")||raw.indexOf('?')>=0||raw.indexOf('#')>=0||raw.indexOf('%')>=0||raw.indexOf('\\')>=0||raw.chars().anyMatch(ch->ch<=32))throw new Refusal("jdbc_url_unsupported");
        URI uri;try{uri=URI.create(raw.substring(5));}catch(RuntimeException error){throw new Refusal("jdbc_url_unsupported");}
        var host=uri.getHost();if(host!=null&&host.startsWith("[")&&host.endsWith("]"))host=host.substring(1,host.length()-1);
        if(!"postgresql".equals(uri.getScheme())||uri.getRawUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null
            ||host==null||!List.of("localhost","127.0.0.1","::1").contains(host)||uri.getPort()<1||uri.getPort()>65535
            ||!Objects.equals(uri.getRawPath(),"/"+declared.name()))throw new Refusal("jdbc_url_unsupported");
        if(!declared.host().equals(host)||declared.port()!=uri.getPort())throw new Refusal("database_target_mismatch");
        return configuredSource(host.equals("localhost")?"127.0.0.1":host,declared.port(),declared.name(),settings.get("TYPESER_DATABASE_USER"),settings.get("TYPESER_DATABASE_PASSWORD"),false);
    }

    private static PGSimpleDataSource configuredSource(String host,int port,String database,String user,String password,boolean runtime){
        var source=new PGSimpleDataSource();source.setServerNames(new String[]{host});source.setPortNumbers(new int[]{port});
        source.setDatabaseName(database);source.setUser(user);source.setPassword(password);
        source.setLoginTimeout(10);source.setConnectTimeout(10);source.setSocketTimeout(10);source.setQueryTimeout(5);source.setCancelSignalTimeout(5);
        source.setSslResponseTimeout(5000);source.setGssResponseTimeout(5000);source.setTargetServerType("any");source.setLoadBalanceHosts(false);
        source.setSslMode("prefer");source.setSslCert("");source.setSslKey("");source.setSslRootCert("");
        source.setGssEncMode("disable");source.setGssLib("gssapi");source.setJaasLogin(false);source.setGssUseDefaultCreds(false);
        source.setLogServerErrorDetail(false);source.setLogUnclosedConnections(false);source.setPreparedStatementCacheQueries(0);
        source.setAutosave(org.postgresql.jdbc.AutoSave.NEVER);
        if(runtime){source.setLoginTimeout(30);source.setSocketTimeout(0);source.setQueryTimeout(0);source.setPreparedStatementCacheQueries(256);source.setPreparedStatementCacheSizeMiB(5);source.setPrepareThreshold(5);}
        return source;
    }

    private static Result inspect(SelectedRuntimeScope selected,Connector connector,PGSimpleDataSource source,String settingsSha,
                                  Correlation correlation,ObservationBudget budget,Limits limits,boolean context,boolean compatible) {
        Connection connection=null;boolean transactionRequested=false;String phase="connect";Result result=new Blocked(status(false,"check_failed",phase),correlation,null);
        try {
            budget.querySeconds();connection=connector.open(source);if(connection==null)throw new Refusal("connection_unavailable");budget.querySeconds();
            assertInputsCurrent(selected,settingsSha);
            if(!connection.getAutoCommit())throw new Refusal("fresh_connection_required");
            phase="target";var original=PgRuntimeInstaller.readServerFacts(connection,budget.beginQuery());
            if(original.version()<180000)throw new Refusal("postgresql_18_required");if(original.recovery())throw new Refusal("primary_required");if(original.transactionReadOnly())throw new Refusal("writable_target_required");
            original.requireWritablePrimary();
            phase="read_only";connection.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);transactionRequested=true;connection.setAutoCommit(false);
            {int seconds=budget.beginQuery();try(var statement=connection.createStatement()){statement.setQueryTimeout(seconds);statement.execute("SET TRANSACTION READ ONLY");}}
            var protectedFacts=PgRuntimeInstaller.readServerFacts(connection,budget.beginQuery());if(!protectedFacts.transactionReadOnly())throw new Refusal("diagnostic_read_only_required");
            phase="identity";var identity=identity(connection,budget);if(!identity.database().equals(selected.request().run().database().name()))throw new Refusal("database_target_mismatch");
            phase="role";role(connection,budget);
            phase="infrastructure";infrastructure(connection,budget);
            phase="registrations";var registrations=registrations(connection,budget,selected,limits);
            phase="schemas";if(compatible)budget.beginCompatibility(selected.request().run().scope().configurations().size());var namespaces=selectedSchemas(connection,budget,selected,limits,compatible);var present=namespaces.names();if(!present.equals(selected.request().run().scope().configurations()))throw new Refusal("selected_bootstrap_required");
            RuntimeCompatibility.Report compatibility=null;
            if(compatible){phase="compatibility";var collected=RuntimeCompatibility.collect(connection,namespaces.bindings(),budget);if(collected instanceof RuntimeCompatibility.Rejected rejected)throw new Refusal(rejected.code());compatibility=((RuntimeCompatibility.Matched)collected).report();}
            phase="identity_recheck";assertInputsCurrent(selected,settingsSha);
            var core=new Observed(status(true,"core_snapshot_observed","complete"),correlation,settingsSha,identity,original,true,present,true,false,false);
            phase="observation";
            if(context){var observation=new SelectedRuntimeContext.Observation(registrations,new HashSet<>(present),new SelectedRuntimeContext.DataIdentity(identity,settingsSha));result=compatible?new CompatibleContextObserved(core,observation,compatibility):new ContextObserved(core,observation);}else result=core;
        }catch(Refusal error){result=new Blocked(status(false,error.code,phase),correlation,null);}
        catch(SQLException error){var state=safeSqlState(error);var code="57014".equals(state)?"query_timeout":"28P01".equals(state)?"database_authentication_failed":"42501".equals(state)?"database_permission_required":"3D000".equals(state)&&phase.equals("connect")?"database_missing":phase.equals("connect")?"database_connection_failed":"database_query_failed";result=new Blocked(status(false,code,phase),correlation,state);}
        catch(RuntimeException error){result=new Blocked(status(false,"runtime_scope_drift".equals(error.getMessage())?"scope_changed":"check_failed",phase),correlation,null);}
        finally {
            boolean clean=true;
            if(connection!=null){if(transactionRequested)try{connection.rollback();}catch(SQLException|RuntimeException error){clean=false;}
                try{connection.close();}catch(SQLException|RuntimeException error){clean=false;}}
            if(!clean)result=new Blocked(status(false,"cleanup_unconfirmed","cleanup"),correlation,null);
        }
        if(result instanceof Observed||result instanceof ContextObserved||result instanceof CompatibleContextObserved)try{assertInputsCurrent(selected,settingsSha);budget.querySeconds();}
        catch(Refusal error){result=new Blocked(status(false,error.code,"completion"),correlation,null);}
        return result;
    }

    private static void assertInputsCurrent(SelectedRuntimeScope selected,String settingsSha){
        try{selected.assertCurrent();}catch(IllegalStateException error){throw new Refusal("scope_changed");}
        try{if(!selected.settings().sha256().equals(settingsSha))throw new Refusal("settings_changed");}
        catch(IllegalStateException error){throw new Refusal("settings_changed");}
    }

    private static PreparedStatement query(Connection connection,ObservationBudget budget,String sql,int rows)throws SQLException {
        int seconds=budget.beginQuery();
        var statement=connection.prepareStatement(sql);
        try{statement.setQueryTimeout(seconds);statement.setMaxRows(rows);return statement;}
        catch(SQLException|RuntimeException error){statement.close();throw error;}
    }
    static PreparedStatement compatibleQuery(Connection connection,ObservationBudget budget,String sql,int rows)throws SQLException {
        // The largest catalog query reads every expected enum label plus one overflow sentinel.
        if(rows<1||rows>RuntimeCompatibility.enumRowLimit(EntitySchema.maxLocalNumber()))throw new IllegalArgumentException("Bounded row limit required");
        var statement=query(connection,budget,sql,rows);
        try{statement.setFetchSize(64);return statement;}catch(SQLException|RuntimeException error){statement.close();throw error;}
    }
    private static TargetIdentity identity(Connection connection,ObservationBudget budget)throws SQLException {
        return identity(connection,budget.beginQuery());
    }
    private static TargetIdentity identity(Connection connection,int seconds)throws SQLException {
        try(var statement=connection.prepareStatement("SELECT pg_catalog.current_database(),d.oid::text,c.system_identifier::text FROM pg_catalog.pg_database d CROSS JOIN pg_catalog.pg_control_system() c WHERE d.datname=pg_catalog.current_database()")){
            statement.setQueryTimeout(seconds);statement.setMaxRows(2);
            try(var rows=statement.executeQuery()){
            if(!rows.next())throw new Refusal("database_identity_unavailable");var result=new TargetIdentity(rows.getString(1),rows.getString(2),rows.getString(3));
            if(result.database()==null||result.databaseOid()==null||!result.databaseOid().matches("[0-9]+")||result.systemIdentifier()==null||!result.systemIdentifier().matches("[0-9]+")||rows.next())throw new Refusal("database_identity_unavailable");return result;
            }
        }
    }

    /** Runtime admission only: never changes isolation, autoCommit or business transaction state. */
    static void verifyRuntimeConnection(Connection connection,TargetIdentity expected,Runnable current)throws SQLException {
        if(!connection.getAutoCommit())throw new Refusal("fresh_connection_required");
        current.run();var facts=PgRuntimeInstaller.readServerFacts(connection,5);current.run();
        if(facts.version()<180000)throw new Refusal("postgresql_18_required");
        if(facts.recovery())throw new Refusal("primary_required");
        if(facts.transactionReadOnly())throw new Refusal("writable_target_required");
        var actual=identity(connection,5);current.run();
        if(!expected.equals(actual))throw new Refusal("database_target_mismatch");
    }
    private static void role(Connection connection,ObservationBudget budget)throws SQLException {
        try(var statement=query(connection,budget,"SELECT r.rolsuper,r.rolinherit,r.rolcreaterole,r.rolcreatedb,r.rolcanlogin,r.rolreplication,r.rolbypassrls,pg_catalog.pg_has_role(CURRENT_USER,r.oid,'SET') FROM pg_catalog.pg_roles r WHERE r.rolname='r1_runtime'",2);var rows=statement.executeQuery()){
            if(!rows.next())throw new Refusal("runtime_role_required");for(int index=1;index<=7;index++){var value=rows.getBoolean(index);if(rows.wasNull()||value)throw new Refusal("runtime_role_unsafe");}
            var allowed=rows.getBoolean(8);if(rows.wasNull()||!allowed)throw new Refusal("runtime_set_permission_required");if(rows.next())throw new Refusal("runtime_role_unsafe");
        }
    }
    private static Map<String,Map<String,Column>> expectedColumns(){
        var result=new LinkedHashMap<String,Map<String,Column>>();
        result.put("entity_schema",Map.of("id",new Column(1043,67,true,null),"local_number",new Column(23,-1,true,null),"auth_origin",new Column(1043,2052,false,null)));
        result.put("entity_root_entry_point",Map.of("id",new Column(23,-1,true,null),"site_id",new Column(21,-1,true,null),"schema",new Column(1043,67,false,null),"request_mode",new Column(1043,259,false,null),"deleted",new Column(16,-1,true,"false"),"secret",new Column(2950,-1,false,null),"origin",new Column(1043,2052,false,null)));
        result.put("entity_root_entry_point_file",Map.of("entry_point_id",new Column(23,-1,true,null),"bundle_id",new Column(2950,-1,true,null),"name",new Column(1043,2052,true,null),"secret",new Column(16,-1,true,null),"size",new Column(20,-1,true,null),"sha256",new Column(1042,68,true,null),"data",new Column(17,-1,true,null)));return result;
    }
    private static void infrastructure(Connection connection,ObservationBudget budget)throws SQLException {
        if(!infrastructurePresent(connection,budget))throw new Refusal("infrastructure_missing");
    }
    private static boolean infrastructurePresent(Connection connection,ObservationBudget budget)throws SQLException {
        try(var statement=query(connection,budget,"SELECT pg_catalog.has_schema_privilege(CURRENT_USER,n.oid,'USAGE') FROM pg_catalog.pg_namespace n WHERE n.nspname='app'",2);var rows=statement.executeQuery()){
            if(!rows.next())return false;if(!rows.getBoolean(1)||rows.wasNull())throw new Refusal("database_permission_required");if(rows.next())throw new Refusal("infrastructure_incompatible");
        }
        var actual=new LinkedHashMap<String,Map<String,Column>>();
        try(var statement=query(connection,budget,"SELECT c.relname,a.attname,a.atttypid::integer,a.atttypmod,a.attnotnull,c.relkind::text,c.relrowsecurity,c.relforcerowsecurity,a.attgenerated::text,a.attidentity::text,pg_catalog.has_table_privilege(CURRENT_USER,c.oid,'SELECT'),pg_catalog.pg_get_expr(d.adbin,d.adrelid) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE n.nspname='app' AND c.relname IN ('entity_schema','entity_root_entry_point','entity_root_entry_point_file') ORDER BY c.relname,a.attnum",32);var rows=statement.executeQuery()){
            while(rows.next()){
                if(!"r".equals(rows.getString(6))||rows.getBoolean(7)||rows.getBoolean(8)||!"".equals(rows.getString(9))||!"".equals(rows.getString(10)))throw new Refusal("infrastructure_incompatible");
                if(!rows.getBoolean(11)||rows.wasNull())throw new Refusal("database_permission_required");
                var columns=actual.computeIfAbsent(rows.getString(1),key->new LinkedHashMap<>());var name=rows.getString(2);if(name==null||columns.put(name,new Column(rows.getInt(3),rows.getInt(4),rows.getBoolean(5),rows.getString(12)))!=null)throw new Refusal("infrastructure_incompatible");
            }
        }
        var expected=expectedColumns();if(!actual.keySet().containsAll(expected.keySet()))throw new Refusal("infrastructure_partial");if(!actual.equals(expected))throw new Refusal("infrastructure_incompatible");
        var constraints=new HashSet<String>();
        try(var statement=query(connection,budget,"SELECT t.relname,k.contype::text,(SELECT pg_catalog.string_agg(a.attname,',' ORDER BY x.ord) FROM pg_catalog.unnest(k.conkey) WITH ORDINALITY x(num,ord) JOIN pg_catalog.pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.num),COALESCE(rn.nspname,''),COALESCE(rt.relname,''),COALESCE((SELECT pg_catalog.string_agg(a.attname,',' ORDER BY x.ord) FROM pg_catalog.unnest(k.confkey) WITH ORDINALITY x(num,ord) JOIN pg_catalog.pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=x.num),''),CASE WHEN k.contype='f' THEN k.confdeltype::text ELSE '' END,k.convalidated,k.condeferrable,k.condeferred FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class t ON t.oid=k.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_catalog.pg_class rt ON rt.oid=k.confrelid LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid=rt.relnamespace WHERE n.nspname='app' AND t.relname IN ('entity_schema','entity_root_entry_point','entity_root_entry_point_file') AND k.contype IN ('p','u','f')",32);var rows=statement.executeQuery()){
            while(rows.next()){
                if(!rows.getBoolean(8)||rows.getBoolean(9)||rows.getBoolean(10))throw new Refusal("infrastructure_incompatible");
                var signature=String.join("|",rows.getString(1),rows.getString(2),rows.getString(3),rows.getString(4),rows.getString(5),rows.getString(6),rows.getString(7));if(!constraints.add(signature))throw new Refusal("infrastructure_incompatible");
            }
        }
        if(!constraints.equals(Set.of("entity_schema|p|id||||","entity_schema|u|local_number||||","entity_root_entry_point|p|id||||",
            "entity_root_entry_point|f|schema|app|entity_schema|id|a","entity_root_entry_point_file|p|entry_point_id,bundle_id,name||||",
            "entity_root_entry_point_file|f|entry_point_id|app|entity_root_entry_point|id|c")))throw new Refusal("infrastructure_incompatible");
        return true;
    }
    private static SelectedRuntimeScope.RegistrationSnapshot registrations(Connection connection,ObservationBudget budget,SelectedRuntimeScope selected,Limits limits)throws SQLException {
        var snapshot=registrationSnapshot(connection,budget,selected,limits);
        try{if(!selected.validateExisting(snapshot).ready())throw new Refusal("selected_bootstrap_required");}
        catch(IllegalStateException error){if("runtime_scope_drift".equals(error.getMessage()))throw error;if("selected_registration_missing".equals(error.getMessage()))throw new Refusal("selected_bootstrap_required");throw new Refusal("registrations_mismatch");}
        return snapshot;
    }
    private static SelectedRuntimeScope.RegistrationSnapshot registrationSnapshot(Connection connection,ObservationBudget budget,SelectedRuntimeScope selected,Limits limits)throws SQLException {
        selected.registrationPlan();var capture=new Capture(budget);var schemas=new ArrayList<SelectedRuntimeScope.SchemaRow>();var entries=new ArrayList<SelectedRuntimeScope.EntryRow>();
        try(var statement=query(connection,budget,"SELECT id,local_number,auth_origin FROM ONLY app.entity_schema ORDER BY id LIMIT ?",limits.schemas()+1)){
            statement.setInt(1,limits.schemas()+1);statement.setFetchSize(limits.fetch());
            try(var rows=statement.executeQuery()){while(rows.next()){
                if(schemas.size()==limits.schemas())throw new Refusal("observation_limit_exceeded");capture.row();
                var id=capture.text(rows.getString(1),63,252,true);var number=rows.getInt(2);if(rows.wasNull())throw new Refusal("registrations_mismatch");
                schemas.add(new SelectedRuntimeScope.SchemaRow(id,number,capture.text(rows.getString(3),2048,8192,false)));
            }}
        }
        var identities=new HashMap<String,SelectedRuntimeScope.SchemaRow>();for(var row:schemas)identities.putIfAbsent(row.id(),row);
        try(var statement=query(connection,budget,"SELECT id,site_id,schema,request_mode,deleted,secret,origin FROM ONLY app.entity_root_entry_point ORDER BY id LIMIT ?",limits.entries()+1)){
            statement.setInt(1,limits.entries()+1);statement.setFetchSize(limits.fetch());
            try(var rows=statement.executeQuery()){while(rows.next()){
                if(entries.size()==limits.entries())throw new Refusal("observation_limit_exceeded");capture.row();
                var id=rows.getInt(1);if(rows.wasNull())throw new Refusal("registrations_mismatch");var site=rows.getShort(2);if(rows.wasNull())throw new Refusal("registrations_mismatch");
                var schema=capture.text(rows.getString(3),63,252,false);var mode=capture.text(rows.getString(4),255,1020,false);var deleted=rows.getBoolean(5);if(rows.wasNull())throw new Refusal("registrations_mismatch");
                var bundle=rows.getObject(6,UUID.class);var origin=capture.text(rows.getString(7),2048,8192,false);var linked=schema==null?null:identities.get(schema);
                if(schema!=null&&linked==null)throw new Refusal("registrations_mismatch");entries.add(new SelectedRuntimeScope.EntryRow(id,site,schema,mode,deleted,bundle,origin,linked));
            }}
        }
        return new SelectedRuntimeScope.RegistrationSnapshot(schemas,entries);
    }
    private record ProvidedNamespaces(List<String> names,List<RuntimeCompatibility.Namespace> bindings) {}
    private static ProvidedNamespaces selectedSchemas(Connection connection,ObservationBudget budget,SelectedRuntimeScope selected,Limits limits,boolean compatible)throws SQLException {
        var names=selected.request().run().scope().configurations();var result=new ArrayList<String>();var bindings=new ArrayList<RuntimeCompatibility.Namespace>();
        var sql=compatible?"SELECT nspname,oid::bigint FROM pg_catalog.pg_namespace WHERE nspname=ANY(?::text[]) ORDER BY nspname LIMIT ?":"SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname=ANY(?::text[]) ORDER BY nspname LIMIT ?";
        try(var statement=query(connection,budget,sql,limits.namespaces()+1)){
            statement.setString(1,"{"+String.join(",",names)+"}");statement.setInt(2,limits.namespaces()+1);statement.setFetchSize(limits.fetch());
            try(var rows=statement.executeQuery()){while(rows.next()){
                if(result.size()==limits.namespaces())throw new Refusal("observation_limit_exceeded");var name=rows.getString(1);if(name==null)throw new Refusal("selected_bootstrap_required");utf8Bytes(name,63,252,true);result.add(name);
                if(compatible){budget.row();budget.text(name,63,252,true);long oid=rows.getLong(2);if(rows.wasNull()||oid<1||oid>4294967295L)throw new Refusal("runtime_shape_incompatible");bindings.add(new RuntimeCompatibility.Namespace(name,oid));}
            }}
        }return new ProvidedNamespaces(List.copyOf(result),List.copyOf(bindings));
    }
    private static String safeSqlState(SQLException error){var value=error.getSQLState();return value!=null&&List.of("08001","08006","28P01","42501","57014","42P01","25006","3D000").contains(value)?value:null;}
    static Status status(boolean ok,String code,String phase){
        var message=switch(code){
            case "not_required"->"This action does not require a database connection.";
            case "doctor_check_required"->"The database doctor requires exactly the check action.";
            case "build_inputs_changed"->"Build inputs changed during the check; review the sources and build explicitly.";
            case "doctor_result_refused"->"The database doctor did not produce a valid check result.";
            case "core_snapshot_observed"->"Connection and core metadata checks completed; runtime readiness is not verified.";
            case "runtime_contract_missing"->"The selected runtime contract is missing.";
            case "runtime_contract_incompatible"->"The selected runtime contract is incompatible.";
            case "runtime_shape_incompatible"->"A required runtime catalog shape is incompatible.";
            case "runtime_compatibility_unknown"->"Runtime compatibility could not be established.";
            case "unpublished_dba1_required"->"An unpublished configuration requires its real DBA1.";
            case "context_start_request_required"->"A context observation requires exactly the start action.";
            case "observation_limit_exceeded"->"Read-only observation exceeds supported limits; explicit capacity review is required.";
            case "settings_required"->"Prepare valid local settings with the settings action.";
            case "database_selection_required"->"Select the existing local database.";
            case "database_target_mismatch"->"The selected database differs from local settings or the connected target.";
            case "jdbc_url_unsupported"->"This local JDBC URL form or its options are not supported.";
            case "database_authentication_failed"->"Database authentication failed; review local settings.";
            case "database_missing"->"The selected database does not exist; select an existing database or create it separately before checking again.";
            case "database_connection_failed"->"Could not connect to the selected local PostgreSQL endpoint; review its availability and local settings.";
            case "database_permission_required"->"The configured database user lacks a required diagnostic permission; review existing access explicitly.";
            case "infrastructure_missing","selected_bootstrap_required"->"Selected infrastructure is missing; bootstrap is a separate explicit action.";
            case "infrastructure_partial","infrastructure_incompatible","registrations_mismatch"->"Existing infrastructure differs; explicit reconciliation is required.";
            case "runtime_role_required"->"The required pre-existing r1_runtime role is missing; review this prerequisite explicitly.";
            case "runtime_role_unsafe"->"The pre-existing r1_runtime role has unsupported privileges; review its attributes explicitly.";
            case "runtime_set_permission_required"->"The configured database user cannot SET the pre-existing r1_runtime role; review existing membership explicitly.";
            case "postgresql_18_required","primary_required","writable_target_required"->"The selected target must be writable primary PostgreSQL 18 or newer.";
            case "diagnostic_read_only_required"->"Read-only diagnostic protection could not be confirmed.";
            case "cleanup_unconfirmed"->"Connection cleanup could not be confirmed.";
            case "settings_changed","scope_changed"->"Local inputs changed during the check; review the selected action.";
            default->"The selected database check could not complete.";
        };
        var next=switch(code){case "settings_required","jdbc_url_unsupported","database_target_mismatch","database_authentication_failed"->"settings";case "build_inputs_changed"->"build";case "infrastructure_missing","selected_bootstrap_required"->"bootstrap";case "database_missing","cleanup_unconfirmed","infrastructure_partial","infrastructure_incompatible","registrations_mismatch","observation_limit_exceeded","context_start_request_required"->null;default->ok?null:"check";};
        return new Status(ok,code,phase,message,next);
    }
}

