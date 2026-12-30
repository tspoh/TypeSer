package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import javax.sql.DataSource;
import java.nio.file.*;
import java.security.MessageDigest;
import java.sql.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual publication/ownership code with controlled JDBC transport, never a PostgreSQL server. */
class SelectedPublicationIdentityTests {
    @TempDir Path temporary;
    private String previousRoot;
    @BeforeEach void remember(){previousRoot=System.getProperty("typeser.project-root");}
    @AfterEach void restore(){if(previousRoot==null)System.clearProperty("typeser.project-root");else System.setProperty("typeser.project-root",previousRoot);}

    private static String hash(byte[] bytes)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
    private static String digest(Object value)throws Exception{return hash(new ObjectMapper().writeValueAsBytes(value));}
    private static String runId(){return "11111111-1111-4111-8111-111111111111";}
    private static SelectedRuntimeScope scope(Path root,List<String> configurations,String database)throws Exception{
        var registry=ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));
        var apps=registry.applications().entrySet().stream().filter(item->configurations.contains(item.getValue().schema())).map(Map.Entry::getKey).sorted().toList();
        var selected=new LinkedHashMap<String,Object>();selected.put("format",1);selected.put("root",root.toString());selected.put("environment","dev");
        selected.put("registrySha256",hash(Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"))));selected.put("configurations",configurations);selected.put("applications",apps);selected.put("scopeId",digest(selected));
        var target=new LinkedHashMap<String,Object>();target.put("host","localhost");target.put("port",5432);target.put("name",database);
        var run=new LinkedHashMap<String,Object>();run.put("format",1);run.put("kind","selected-runtime-scope");run.put("runId",runId());run.put("scope",selected);run.put("database",target);run.put("runScopeId",digest(run));
        var action=new LinkedHashMap<String,Object>();action.put("format",1);action.put("kind","selected-runtime-action");action.put("requestId","22222222-2222-4222-8222-222222222222");action.put("runScopeId",run.get("runScopeId"));action.put("actions",List.of("start"));
        var wire=new LinkedHashMap<String,Object>();wire.put("format",1);wire.put("kind","selected-runtime-action");wire.put("requestId",action.get("requestId"));wire.put("run",run);wire.put("actions",List.of("start"));wire.put("actionId",digest(action));
        return SelectedRuntimeScope.read(root,runId(),new ObjectMapper().writeValueAsString(wire));
    }

    /** Each borrow calls the real SelectedRuntimeDataSource physical boundary; no logical shortcut. */
    static final class Pool implements SelectedRuntimeDataSource.Pool {
        DataSource physical;
        int configured,borrows,closes;
        public void configure(DataSource source){physical=source;configured++;}
        public Connection borrow()throws SQLException{borrows++;return physical.getConnection();}
        public SelectedRuntimeDataSource.CloseOutcome shutdown(){closes++;return SelectedRuntimeDataSource.CloseOutcome.CLOSED;}
    }

    static final class Transport {
        final Connection connection=mock(Connection.class);
        final List<String> trace=new ArrayList<>(),executed=new ArrayList<>();
        final List<Statement> factsStatements=new ArrayList<>();
        final List<PreparedStatement> identityStatements=new ArrayList<>();
        final List<ResultSet> identityResults=new ArrayList<>();
        String database,catalog,oid="42",system="123456789",schema;
        int version=180000,opens,closed,identities,initCalls,confCalls,commits,rollbacks;
        boolean autoCommit=true,recovery,readOnly,identityMissing,identityAmbiguous,admitted=true;
        org.postgresql.ds.PGSimpleDataSource supplied;
        Transport(String database,String schema)throws Exception{
            this.database=database;this.catalog=database;this.schema=schema;
            when(connection.getAutoCommit()).thenAnswer(call->autoCommit);
            when(connection.getCatalog()).thenAnswer(call->{trace.add("actual-catalog");return catalog;});
            doAnswer(call->{autoCommit=call.getArgument(0);trace.add("autoCommit="+autoCommit);return null;}).when(connection).setAutoCommit(anyBoolean());
            doAnswer(call->{commits++;trace.add("commit");return null;}).when(connection).commit();
            doAnswer(call->{rollbacks++;trace.add("rollback");return null;}).when(connection).rollback();
            doAnswer(call->{closed++;trace.add("connection-close");return null;}).when(connection).close();
            when(connection.createStatement()).thenAnswer(call->statement());
            when(connection.prepareStatement(anyString())).thenAnswer(call->prepared(call.getArgument(0)));
            when(connection.prepareCall(anyString())).thenAnswer(call->call(call.getArgument(0)));
        }
        Connection open(org.postgresql.ds.PGSimpleDataSource source){opens++;supplied=source;trace.add("physical-open");return connection;}
        ResultSet rows(int count)throws SQLException{var rows=mock(ResultSet.class);var index=new AtomicInteger();when(rows.next()).thenAnswer(call->index.getAndIncrement()<count);return rows;}
        Statement statement()throws Exception{
            var statement=mock(Statement.class);
            when(statement.execute(anyString())).thenAnswer(call->{String sql=call.getArgument(0);executed.add(sql);trace.add("execute:"+sql);return false;});
            when(statement.executeUpdate(startsWith("UPDATE a_runtime_installation SET published_version="))).thenAnswer(call->{
                assertThat(autoCommit).isFalse();
                assertThat(executed).anyMatch(s->s.startsWith("INSERT INTO a_runtime_publication("));
                trace.add("seal");
                return 1;
            });
            when(statement.executeQuery(anyString())).thenAnswer(call->{
                String sql=call.getArgument(0);
                if(sql.startsWith("SELECT pg_catalog.current_setting('server_version_num')")){
                    trace.add("server-facts");factsStatements.add(statement);var rows=rows(1);
                    when(rows.getInt(1)).thenAnswer(c->version);when(rows.getBoolean(2)).thenAnswer(c->recovery);when(rows.getBoolean(3)).thenAnswer(c->readOnly);return rows;
                }
                if(sql.startsWith("SELECT system_identifier, (SELECT oid::text")){
                    trace.add("journal-source");var rows=rows(1);when(rows.getLong(1)).thenReturn(123456789L);when(rows.getString(2)).thenReturn("42");return rows;
                }
                if(sql.equals("SELECT to_regclass('a_runtime_publication'), to_regclass('a_runtime_site_publication')")){
                    var rows=rows(1);when(rows.getObject(1)).thenReturn("a_runtime_publication");when(rows.getObject(2)).thenReturn("a_runtime_site_publication");return rows;
                }
                throw new AssertionError("Unexpected synthetic Statement query: "+sql);
            });return statement;
        }
        PreparedStatement prepared(String sql)throws Exception{
            var statement=mock(PreparedStatement.class);
            if(sql.startsWith("SELECT pg_catalog.current_database(),d.oid::text,c.system_identifier::text")){
                identityStatements.add(statement);
                when(statement.executeQuery()).thenAnswer(call->{
                    identities++;trace.add("physical-identity");var rows=rows(identityMissing?0:identityAmbiguous?2:1);identityResults.add(rows);
                    when(rows.getString(1)).thenAnswer(c->database);when(rows.getString(2)).thenAnswer(c->oid);when(rows.getString(3)).thenAnswer(c->system);return rows;
                });return statement;
            }
            if(sql.equals("SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname = ?"))when(statement.executeQuery()).thenAnswer(call->rows(1));
            else if(sql.startsWith("SELECT n.nspname,n.oid::bigint,"))when(statement.executeQuery()).thenAnswer(call->{
                var rows=rows(1);when(rows.getString(1)).thenAnswer(c->schema);var missing=new AtomicReference<Boolean>(false);
                when(rows.getLong(anyInt())).thenAnswer(c->{int column=c.getArgument(0);missing.set(column==4);return column==2?42L:0L;});when(rows.wasNull()).thenAnswer(c->missing.get());return rows;
            });
            else if(sql.stripLeading().startsWith("SELECT p.pg_version::text,"))when(statement.executeQuery()).thenAnswer(call->{
                var rows=rows(1);when(rows.getString(1)).thenReturn("1");when(rows.getString(2)).thenReturn("0");when(rows.getString(3)).thenReturn("0");return rows;
            });
            else if(sql.equals("SET LOCAL typeser.batch_indexes = 'on'"))assertThat(autoCommit).isFalse();
            else if(!sql.startsWith("SELECT pg_catalog.set_config('search_path'")&&!sql.startsWith("SELECT pg_advisory_xact_lock(")&&!sql.startsWith("INSERT INTO a_runtime_publication("))throw new AssertionError("Unexpected synthetic PreparedStatement: "+sql);
            when(statement.execute()).thenAnswer(call->{executed.add(sql);trace.add("execute:"+sql);return false;});
            when(statement.executeUpdate()).thenAnswer(call->{executed.add(sql);trace.add("execute:"+sql);return 1;});return statement;
        }
        CallableStatement call(String sql)throws Exception{
            var statement=mock(CallableStatement.class);var proc=new AtomicReference<String>();
            if(sql.startsWith("CALL a_call_dba(")){
                doAnswer(call->{proc.set(call.getArgument(1));return null;}).when(statement).setString(eq(7),anyString());
                when(statement.execute()).thenAnswer(call->{if("init".equals(proc.get()))initCalls++;else if("conf-save".equals(proc.get()))confCalls++;else throw new AssertionError("Unexpected synthetic DBA procedure");trace.add("dba:"+proc.get());return false;});
                when(statement.getObject(9)).thenAnswer(call->"init".equals(proc.get())&&!admitted?"{\"ok\":0}":"{\"ok\":1}");
            }else if(sql.equals("CALL a_call_dba_conf_save_finalize(?, ?, ?)")){
                when(statement.execute()).thenAnswer(call->{trace.add("dba:finalize");return false;});when(statement.getObject(3)).thenReturn("{\"ok\":1}");
            }else throw new AssertionError("Unexpected synthetic CallableStatement: "+sql);
            return statement;
        }
        void physicalAdmissionObserved()throws Exception{
            assertThat(opens).isEqualTo(1);assertThat(identities).isEqualTo(1);assertThat(factsStatements).hasSize(1);assertThat(identityStatements).hasSize(1);assertThat(identityResults).hasSize(1);
            verify(factsStatements.getFirst()).setQueryTimeout(5);verify(factsStatements.getFirst()).close();verify(identityStatements.getFirst()).setQueryTimeout(5);verify(identityStatements.getFirst()).setMaxRows(2);verify(identityStatements.getFirst()).close();verify(identityResults.getFirst()).close();
        }
    }

    final class Fixture implements AutoCloseable {
        final Path root;
        final List<String> configurations;
        final MockEnvironment environment=new MockEnvironment();
        final List<EntitySchema> schemas=new ArrayList<>();
        final List<EntityRootEntryPoint> entries=new ArrayList<>();
        final Set<String> namespaces=new HashSet<>();
        final SelectedRuntimeScope selected;
        final SelectedRuntimeContext.DataIdentity identity;
        final SelectedStartup.Input input;
        final SelectedStartup startup;
        final GenericApplicationContext context;
        final SelectedRuntimeDataSource source;
        final PgPublicationSnapshots store;
        final EntityRootEntryPoint point;
        final Pool pool=new Pool();
        final Transport transport;
        final EventJournal journal;
        int factories;
        Fixture(String database)throws Exception{this(database,"empty_template");}
        Fixture(String database,String choice)throws Exception{
            configurations=choice.equals("both")?List.of("demo_typeser","empty_template"):List.of(choice);
            root=Files.createTempDirectory(temporary,"publication-");Files.writeString(root.resolve("pom.xml"),"<project/>");
            Files.createDirectories(root.resolve("common-resources"));
            Files.copy(Path.of(previousRoot).resolve("common-resources/typeser-demo-apps.json"),root.resolve("common-resources/typeser-demo-apps.json"));System.setProperty("typeser.project-root",root.toString());
            environment.setActiveProfiles("dev");environment.setProperty("server.port","15002");environment.setProperty("server.address","127.0.0.1");
            environment.setProperty("typeser.launcher.managed","true");environment.setProperty("typeser.launcher.run-id",runId());environment.setProperty("spring.devtools.restart.enabled","false");
            var registry=ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));
            for(var item:registry.schemas().entrySet()){
                var schema=new EntitySchema();schema.setId(item.getKey());schema.setLocalNumber(item.getValue().localNumber());schema.setAuthOrigin(item.getValue().targets().get("dev").authOrigin());schemas.add(schema);namespaces.add(schema.getId());
            }
            var rootPoint=new EntityRootEntryPoint();rootPoint.setId(0);rootPoint.setSiteId((byte)1);rootPoint.setDeleted(false);entries.add(rootPoint);
            for(var app:registry.applications().values()){
                var target=app.targets().get("dev");var entry=new EntityRootEntryPoint();entry.setId(target.entryPointId());entry.setSiteId((byte)app.siteId());entry.setDeleted(false);entry.setOrigin(target.origin());
                entry.setSchema(schemas.stream().filter(schema->schema.getId().equals(app.schema())).findFirst().orElseThrow());entry.setRequestMode(Enums.RequestMode.valueOf(app.requestMode()));entries.add(entry);
            }
            entries.sort(Comparator.comparingInt(EntityRootEntryPoint::getId));point=point(configurations.getFirst(),Enums.RequestMode.dba);selected=scope(root,configurations,database);
            Files.createDirectories(root.resolve("secrets"));Files.writeString(root.resolve("secrets/dev-secrets.json"),new ObjectMapper().writeValueAsString(Map.of(
                "TYPESER_DATABASE_URL","jdbc:postgresql://localhost:5432/"+database,"TYPESER_DATABASE_USER","fixture-user","TYPESER_DATABASE_PASSWORD","SYNTHETIC-PRIVATE-password","TYPESER_DEPLOY_TOKEN","SYNTHETIC-PRIVATE-token")));
            var settings=LocalDevSettings.readSnapshot(root);identity=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity(database,"42","123456789"),settings.sha256());
            var inputs=new LinkedHashMap<String,String>();
            for(var relative:List.of("src/platform/fixture.ts","src/auth/fixture.ts","solutions.demo/empty_template/md.tsx","solutions.demo/demo_typeser/md.tsx"))write(relative,"synthetic "+relative);
            write("src/sql/runtime/0100-fixture.sql","SELECT 'SYNTHETIC-C2';\r\n");
            for(var relative:PgSnapshotText.generatorSources())write(relative,"synthetic generator "+relative);
            for(var relative:List.of("pom.xml","common-resources/typeser-demo-apps.json","src/platform/fixture.ts","src/auth/fixture.ts","solutions.demo/empty_template/md.tsx","solutions.demo/demo_typeser/md.tsx","src/sql/runtime/0100-fixture.sql"))inputs.put(relative,hash(Files.readAllBytes(root.resolve(relative))));
            for(var relative:PgSnapshotText.generatorSources())inputs.put(relative,hash(Files.readAllBytes(root.resolve(relative))));
            var artifact=".local/synthetic-artifact.jar";write(artifact,"synthetic artifact, not executable");input=new SelectedStartup.Input(selected,identity,artifact,hash(Files.readAllBytes(root.resolve(artifact))),inputs);
            transport=new Transport(database,point.getSchema().getId());
            startup=new SelectedStartup(input,(s,t,c)->observed(),()->{factories++;return pool;},transport::open);
            context=new GenericApplicationContext();context.setEnvironment(environment);startup.initialize(context);new AnnotatedBeanDefinitionReader(context).register(PgPublicationSnapshots.class);context.refresh();
            source=context.getBean(SelectedRuntimeDataSource.class);store=context.getBean(PgPublicationSnapshots.class);journal=new EventJournal(root);
        }
        void write(String relative,String text)throws Exception{var file=root.resolve(relative);Files.createDirectories(file.getParent());Files.writeString(file,text);}
        ExistingDatabasePreflight.Result observed(){
            var observation=new SelectedRuntimeContext.Observation(schemas,entries,namespaces,identity);
            var core=new ExistingDatabasePreflight.Observed(new ExistingDatabasePreflight.Status(true,"core_snapshot_observed","complete","synthetic","synthetic"),null,identity.settingsSha256(),identity.target(),new PgRuntimeInstaller.ServerFacts(180000,false,false),true,configurations,true,false,false);
            return new ExistingDatabasePreflight.CompatibleContextObserved(core,observation,new RuntimeCompatibility.Report(List.of()));
        }
        EntityRootEntryPoint point(String schema,Enums.RequestMode mode){return entries.stream().filter(entry->entry.getSchema()!=null&&entry.getSchema().getId().equals(schema)&&entry.getRequestMode()==mode).findFirst().orElseThrow();}
        Map<String,Object> payload(EntityRootEntryPoint entry){return Map.of("schema_name",entry.getSchema().getId(),"configuration_saved",List.of());}
        Map call(){return new CServicePgDba(new JdbcTemplate(source),new tools.jackson.databind.ObjectMapper(),Optional.of(store),journal).call(new PgRequest("conf-save",payload(point),false,null,null,"cookie","http://localhost:"+(point.getId()+1)),point);}
        Path pending(){return root.resolve(".local/build/"+(point.getId()+1)+"-pg/pending.json");}
        void noPublication(){assertThat(root.resolve(".local/build")).doesNotExist();assertThat(root.resolve(".local/pg-publications.json")).doesNotExist();assertThat(transport.confCalls).isZero();assertThat(transport.commits).isZero();assertThat(transport.executed).noneMatch(sql->sql.contains("DO $routines$")||sql.contains("SYNTHETIC-C2")||sql.startsWith("INSERT INTO a_runtime_publication"));}
        @Override public void close()throws Exception{try{journal.close();}finally{context.close();}}
    }

    @Test void nondefaultDatabasePublishesThroughOwnedPhysicalConnectionAndUnchangedService()throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            try{
                var result=f.call();assertThat(result.get("ok")).isEqualTo(1);assertThat(result.get("publication_outcome")).isEqualTo("committed");
                assertThat(f.transport.supplied.getDatabaseName()).isEqualTo("fixture_selected_db");assertThat(f.transport.catalog).isEqualTo("fixture_selected_db");
                assertThat(ApplicationRegistry.parse(Files.readString(f.root.resolve("common-resources/typeser-demo-apps.json"))).environments().get("dev").database()).isEqualTo("typeser");
                assertThat(f.transport.confCalls).isEqualTo(1);assertThat(f.transport.commits).isEqualTo(1);assertThat(f.transport.rollbacks).isZero();
                assertThat(f.transport.executed).contains("SELECT 'SYNTHETIC-C2';\r\n");assertThat(f.pending()).doesNotExist();assertThat(f.root.resolve(".local/pg-publications.json")).isRegularFile();
                assertThat(f.transport.trace).containsSubsequence("physical-open","server-facts","physical-identity","dba:init","actual-catalog","autoCommit=false","execute:SET LOCAL typeser.batch_indexes = 'on'","dba:conf-save","dba:finalize","seal","commit","connection-close");
            }finally{f.transport.physicalAdmissionObserved();assertThat(f.transport.initCalls).isEqualTo(1);}
        }
    }

    @ParameterizedTest @ValueSource(strings={"demo_typeser","both"})
    void otherSelectedConfigurationsUseTheSameActualPublicationChain(String choice)throws Exception{
        try(var f=new Fixture("fixture_selected_db",choice)){
            assertThat(f.call().get("publication_outcome")).isEqualTo("committed");f.transport.physicalAdmissionObserved();
            assertThat(f.transport.initCalls).isEqualTo(1);assertThat(f.transport.confCalls).isEqualTo(1);assertThat(f.transport.commits).isEqualTo(1);
            assertThat(f.pending()).doesNotExist();assertThat(f.root.resolve(".local/pg-publications.json")).isRegularFile();
        }
    }

    @ParameterizedTest @NullSource @ValueSource(strings={"other_database","typeser"})
    void wrongActualCatalogRefusesAfterPhysicalAdmissionBeforeStagingOrTransaction(String catalog)throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            f.transport.catalog=catalog;
            assertThatThrownBy(f::call).isInstanceOf(IllegalStateException.class).hasMessage("publication_target_mismatch");
            f.transport.physicalAdmissionObserved();assertThat(f.transport.initCalls).isEqualTo(1);
            assertThat(f.transport.trace).containsSubsequence("physical-identity","dba:init","actual-catalog");
            verify(f.transport.connection,never()).setAutoCommit(anyBoolean());verify(f.transport.connection,never()).commit();verify(f.transport.connection,never()).rollback();f.noPublication();
        }
    }

    @ParameterizedTest @ValueSource(strings={"name","oid","system","missing","ambiguous","version","recovery","readOnly","autoCommit"})
    void actualPhysicalVerifierRefusesWrongIdentityOrServerWithoutPublicationOrRetry(String mismatch)throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            switch(mismatch){
                case "name"->f.transport.database="other_database";
                case "oid"->f.transport.oid="43";
                case "system"->f.transport.system="123456790";
                case "missing"->f.transport.identityMissing=true;
                case "ambiguous"->f.transport.identityAmbiguous=true;
                case "version"->f.transport.version=170000;
                case "recovery"->f.transport.recovery=true;
                case "readOnly"->f.transport.readOnly=true;
                case "autoCommit"->f.transport.autoCommit=false;
            }
            assertThatThrownBy(f::call).isInstanceOf(org.springframework.jdbc.CannotGetJdbcConnectionException.class);
            assertThat(f.transport.opens).isEqualTo(1);assertThat(f.transport.closed).isEqualTo(1);assertThat(f.transport.initCalls).isZero();
            assertThat(f.transport.identities).isEqualTo(List.of("version","recovery","readOnly","autoCommit").contains(mismatch)?0:1);
            for(var statement:f.transport.identityStatements){verify(statement).setQueryTimeout(5);verify(statement).setMaxRows(2);verify(statement).close();}
            for(var result:f.transport.identityResults)verify(result).close();
            assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);assertThat(f.transport.opens).isEqualTo(1);
            verify(f.transport.connection,never()).setAutoCommit(anyBoolean());verify(f.transport.connection,never()).commit();verify(f.transport.connection,never()).rollback();f.noPublication();
        }
    }

    @Test void failedOrdinaryDbaInitCannotReachSelectedTargetCheckOrPublication()throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            f.transport.admitted=false;assertThat(f.call().get("ok")).isEqualTo(0);f.transport.physicalAdmissionObserved();
            assertThat(f.transport.initCalls).isEqualTo(1);assertThat(f.transport.trace).doesNotContain("actual-catalog");
            verify(f.transport.connection,never()).setAutoCommit(anyBoolean());f.noPublication();
        }
    }

    @Test void purePrepareUsesSelectedTargetWithoutCreatingPoolOrClaimingJdbcVerification()throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            f.store.requireOwner(f.source);
            try(var prepared=f.store.prepare(f.point,"fixture_selected_db",f.payload(f.point))){
                assertThat(prepared.scripts()).containsExactly(new PgRuntimeInstaller.SqlScript("0100-fixture.sql","SELECT 'SYNTHETIC-C2';\r\n"));assertThat(f.pending()).isRegularFile();
            }
            assertThat(f.pending()).doesNotExist();assertThat(f.factories).isZero();assertThat(f.pool.configured).isZero();assertThat(f.transport.opens).isZero();verifyNoInteractions(f.transport.connection);
        }
    }

    @Test void ordinaryAuthoringStillRequiresTheRegistryDatabase()throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            var ordinary=new MockEnvironment();ordinary.setActiveProfiles("dev");var store=new PgPublicationSnapshots(f.root,ordinary);
            assertThatThrownBy(()->store.prepare(f.point,"fixture_selected_db",f.payload(f.point))).isInstanceOf(IllegalStateException.class).hasMessage("PG snapshot database/profile mismatch");f.noPublication();
            try(var prepared=store.prepare(f.point,"typeser",f.payload(f.point))){assertThat(prepared.evidence().environment()).isEqualTo("dev");}
            assertThat(f.pending()).doesNotExist();assertThat(f.transport.opens).isZero();
        }
    }

    @ParameterizedTest @ValueSource(strings={"settings","run","root","profile","closed","source","sql"})
    void ownerDriftRefusesBeforeStagingAndDoesNotOpenPool(String drift)throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            switch(drift){
                case "settings"->Files.writeString(f.root.resolve("secrets/dev-secrets.json"),Files.readString(f.root.resolve("secrets/dev-secrets.json"))+"\n");
                case "run"->f.environment.setProperty("typeser.launcher.run-id","33333333-3333-4333-8333-333333333333");
                case "root"->System.setProperty("typeser.project-root",temporary.toString());
                case "profile"->f.environment.setActiveProfiles("qa");
                case "closed"->f.startup.close();
                case "source"->f.write("src/platform/fixture.ts","changed immutable input");
                case "sql"->f.write("src/sql/runtime/0100-fixture.sql","SELECT 'changed';");
            }
            assertThatThrownBy(()->f.store.prepare(f.point,"fixture_selected_db",f.payload(f.point))).isInstanceOf(IllegalStateException.class);
            f.noPublication();assertThat(f.factories).isZero();assertThat(f.transport.opens).isZero();
        }
    }

    @ParameterizedTest @ValueSource(strings={"schema","entry"})
    void aRegisteredButUnselectedSchemaOrEntryCannotStage(String mismatch)throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            var other=f.point("demo_typeser",Enums.RequestMode.dba);var point=mismatch.equals("schema")?other:f.point;
            if(mismatch.equals("entry"))point.setId(other.getId());
            assertThatThrownBy(()->f.store.prepare(point,"fixture_selected_db",f.payload(point))).isInstanceOf(IllegalStateException.class).hasMessage("publication_selection_mismatch");f.noPublication();
        }
    }

    @ParameterizedTest @ValueSource(strings={"site","origin","deleted","mode"})
    void selectedTargetDoesNotBypassFullRegistryLeafChecks(String mismatch)throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            switch(mismatch){case "site"->f.point.setSiteId((byte)(f.point.getSiteId()+1));case "origin"->f.point.setOrigin("http://localhost:19991");case "deleted"->f.point.setDeleted(true);case "mode"->f.point.setRequestMode(Enums.RequestMode.corp);}
            assertThatThrownBy(()->f.store.prepare(f.point,"fixture_selected_db",f.payload(f.point))).isInstanceOf(IllegalStateException.class).hasMessageContaining("Deployment registration differs");f.noPublication();
        }
    }

    @Test void aRegisteredSelectedApplicationStillCannotPublishWithoutDbaMode()throws Exception{
        try(var f=new Fixture("fixture_selected_db")){
            var point=f.point("empty_template",Enums.RequestMode.corp);
            assertThatThrownBy(()->f.store.prepare(point,"fixture_selected_db",f.payload(point))).isInstanceOf(IllegalStateException.class).hasMessage("PG snapshot requires DBA");f.noPublication();
        }
    }

    @Test void anotherStartupWithIdenticalInputsCannotSupplyThePublicationSource()throws Exception{
        try(var f=new Fixture("fixture_selected_db");var other=new GenericApplicationContext()){
            other.setEnvironment(f.environment);
            var startup=new SelectedStartup(f.input,(s,t,c)->f.observed(),()->{throw new AssertionError("Foreign pool must remain unused");},s->{throw new AssertionError("Foreign transport must remain unused");});
            startup.initialize(other);other.refresh();var foreign=other.getBean(SelectedRuntimeDataSource.class);
            assertThat(foreign).isNotSameAs(f.source);
            assertThatThrownBy(()->f.store.requireOwner(foreign)).isInstanceOf(IllegalStateException.class).hasMessage("publication_source_owner_mismatch");f.noPublication();assertThat(f.factories).isZero();
        }
    }
}
