package p.dev;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import p.App;
import p.root.*;
import javax.sql.DataSource;
import java.lang.reflect.Proxy;
import java.nio.file.*;
import java.security.MessageDigest;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual phase/file/service owners; supplied initial Probe, pass-through Pool and JDBC results only. */
class FirstStartSourceChainTests {
    @TempDir Path temporary;
    private String previousRoot;
    @BeforeEach void remember(){previousRoot=System.getProperty("typeser.project-root");}
    @AfterEach void restore(){if(previousRoot==null)System.clearProperty("typeser.project-root");else System.setProperty("typeser.project-root",previousRoot);}
    private static String hash(String value)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8)));}
    private static Object adapter(Class<?> type,java.lang.reflect.InvocationHandler handler){return Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},handler);}

    final class Fixture implements AutoCloseable {
        final p.AppCtxSelectionTests.Fixture base;
        final Path root;
        final GenericApplicationContext context;
        final PgPublicationSnapshots snapshots;
        final DataSource source;
        final App.AppCtx app;
        final FirstPublicationEvidence evidence;
        final LauncherAdmission admission=new LauncherAdmission();
        final LauncherLifecycle lifecycle;
        final ControllerDevFileReplacement files=new ControllerDevFileReplacement();
        final ControllerDevFirstStart controller;
        final ControllerDbaApi api;
        final CServicePgDba service;
        final EventJournal journal;
        final Map<String,Integer> revisions=new ConcurrentHashMap<>();
        final AtomicInteger opens=new AtomicInteger(),identities=new AtomicInteger(),commits=new AtomicInteger(),confSaves=new AtomicInteger(),initCalls=new AtomicInteger();
        final List<String> trace=Collections.synchronizedList(new ArrayList<>());
        DataSource physical;
        boolean authorized=true;
        Runnable beforeConfirmation=()->{},afterSitesReservation=()->{},onInit=()->{},onTransaction=()->{};
        Fixture()throws Exception{this("empty_template");}
        Fixture(String choice)throws Exception{
            base=new p.AppCtxSelectionTests.Fixture(temporary,choice);root=base.root;System.setProperty("typeser.project-root",root.toString());
            base.environment.setProperty("spring.devtools.restart.enabled","false");
            write("secrets/dev-secrets.json",new ObjectMapper().writeValueAsString(Map.of("TYPESER_DATABASE_URL","jdbc:postgresql://localhost:5432/typeser_dev","TYPESER_DATABASE_USER","fixture-user","TYPESER_DATABASE_PASSWORD","SYNTHETIC-PRIVATE-password","TYPESER_DEPLOY_TOKEN","fixture-token")));
            Object settings=ReflectionTestUtils.invokeMethod(LocalDevSettings.class,"readSnapshot",root);String settingsSha=ReflectionTestUtils.invokeMethod(settings,"sha256");var identity=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"),settingsSha);
            for(var name:List.of("src/platform/fixture.ts","src/auth/fixture.ts","solutions.demo/empty_template/md.tsx","solutions.demo/empty_template/md-forms.tsx","solutions.demo/demo_typeser/md.tsx","solutions.demo/demo_typeser/md-forms.tsx"))write(name,"/*<<MD*/\nold\n/*MD>>*/\n");
            write("src/sql/runtime/0100-fixture.sql","SELECT 'synthetic';\n");
            var generator=Class.forName("p.root.PgSnapshotText").getDeclaredMethod("generatorSources");generator.setAccessible(true);
            var names=(List<String>)generator.invoke(null);for(var name:names)write(name,"synthetic generator "+name);
            var inputs=new LinkedHashMap<String,String>();
            for(var name:List.of("pom.xml","common-resources/typeser-demo-apps.json","src/platform/fixture.ts","src/auth/fixture.ts","solutions.demo/empty_template/md.tsx","solutions.demo/demo_typeser/md.tsx","src/sql/runtime/0100-fixture.sql"))inputs.put(name,hash(Files.readString(root.resolve(name))));
            for(var name:names)inputs.put(name,hash(Files.readString(root.resolve(name))));
            write(".local/fixture.jar","synthetic artifact, not executable");
            var input=new SelectedStartup.Input(base.scope,identity,".local/fixture.jar",hash("synthetic artifact, not executable"),inputs);
            var observation=new SelectedRuntimeContext.Observation(base.schemas,base.entries,base.namespaces,identity);
            var factsConstructor=Class.forName("p.root.PgRuntimeInstaller$ServerFacts").getDeclaredConstructor(int.class,boolean.class,boolean.class);factsConstructor.setAccessible(true);var facts=factsConstructor.newInstance(180000,false,false);
            var core=(ExistingDatabasePreflight.Observed)ExistingDatabasePreflight.Observed.class.getConstructors()[0].newInstance(new ExistingDatabasePreflight.Status(true,"core_snapshot_observed","complete","synthetic","synthetic"),null,settingsSha,identity.target(),facts,true,base.configurations,true,false,false);
            var compatible=new ExistingDatabasePreflight.CompatibleContextObserved(core,observation,new RuntimeCompatibility.Report(List.of()));
            var constructor=Arrays.stream(SelectedStartup.class.getDeclaredConstructors()).filter(value->value.getParameterCount()==4).findFirst().orElseThrow();constructor.setAccessible(true);var types=constructor.getParameterTypes();
            var probe=adapter(types[1],(proxy,method,args)->compatible);
            var pools=adapter(types[2],(proxy,method,args)->adapter(method.getReturnType(),(pool,operation,values)->switch(operation.getName()){
                case "configure"->{physical=(DataSource)values[0];yield null;}
                case "borrow"->physical.getConnection();
                case "shutdown"->Arrays.stream(operation.getReturnType().getEnumConstants()).filter(value->value.toString().equals("CLOSED")).findFirst().orElseThrow();
                default->throw new AssertionError("Unexpected pool adapter method "+operation);
            }));
            var connector=adapter(types[3],(proxy,method,args)->connection());
            var startup=(SelectedStartup)constructor.newInstance(input,probe,pools,connector);
            context=new GenericApplicationContext();context.setEnvironment(base.environment);startup.initialize(context);new AnnotatedBeanDefinitionReader(context).register(PgPublicationSnapshots.class,App.AppCtx.class);context.refresh();
            snapshots=context.getBean(PgPublicationSnapshots.class);source=context.getBean(DataSource.class);app=context.getBean(App.AppCtx.class);journal=new EventJournal();
            evidence=new FirstPublicationEvidence(root){
                @Override public void sourcesDone(Attempt attempt,Map<String,String> actual,String save){beforeConfirmation.run();super.sourcesDone(attempt,actual,save);}
                @Override public Attempt beginSites(EntityRootEntryPoint point,String run,PublicationReadiness.Facts facts,Map<String,String> current){var attempt=super.beginSites(point,run,facts,current);afterSitesReservation.run();return attempt;}
            };
            lifecycle=new LauncherLifecycle(root.toString(),base.runId(),admission,journal,context);
            service=new CServicePgDba(new JdbcTemplate(source),new tools.jackson.databind.ObjectMapper(),Optional.of(snapshots),journal);
            ReflectionTestUtils.setField(service,"firstStartEvidence",evidence);ReflectionTestUtils.setField(service,"managedLifecycle",lifecycle);
            files.deploySecret="fixture-token";files.appCtx=app;files.environment=base.environment;files.dataSource=source;
            controller=new ControllerDevFirstStart(lifecycle,evidence,service);controller.appCtx=app;controller.deploySecret="fixture-token";controller.snapshots=snapshots;controller.files=files;
            api=new ControllerDbaApi(service);ReflectionTestUtils.setField(api,"firstStartEvidence",evidence);ReflectionTestUtils.setField(api,"lifecycle",lifecycle);
        }
        void write(String relative,String content)throws Exception{var file=root.resolve(relative);Files.createDirectories(file.getParent());Files.writeString(file,content);}
        EntityRootEntryPoint point(String schema){return app.root().entryPoints().stream().filter(point->point.getSchema()!=null&&point.getSchema().getId().equals(schema)&&point.getRequestMode()==Enums.RequestMode.dba).findFirst().orElseThrow();}
        String origin(EntityRootEntryPoint point){return "http://localhost:"+(point.getId()+1);}
        Map<String,Object> payload(EntityRootEntryPoint point){return Map.of("schema_name",point.getSchema().getId(),"configuration_saved",List.of());}
        FirstPublicationEvidence.Preparation status(String schema)throws Exception{var point=point(schema);var result=controller.preparation(point,"cookie",origin(point),"fixture-token",new ControllerDevFirstStart.PreparationRequest(base.runId(),payload(point)));return (FirstPublicationEvidence.Preparation)result.get("preparation");}
        String phase(String schema)throws Exception{var point=point(schema);var observation=evidence.observation(point,base.runId());var facts=new PublicationReadiness.Facts("123456789","42",schema,String.valueOf(revisions.getOrDefault(schema,0)),null,null,0);return ((FirstPublicationEvidence.Observed)evidence.preparation(observation,snapshots.configurationSources(point),new PublicationReadiness.Check(false,"fixture","pending","pending",facts,null,false))).preparation().phase();}
        ControllerDevFileReplacement.FirstTsRequest ts(String schema,boolean change)throws Exception{
            var relative="solutions.demo/"+schema+"/md.tsx";var file=new ControllerDevFileReplacement.Req();file.filePath=relative;file.wholeFile=true;file.expectedContent=Files.readString(root.resolve(relative));file.replacement=change?"/*<<MD*/\nchanged\n/*MD>>*/\n":file.expectedContent;
            return new ControllerDevFileReplacement.FirstTsRequest(base.runId(),List.of(file));
        }
        Map saveTs(String schema,boolean change)throws Exception{var point=point(schema);return controller.firstTs(point,"cookie",origin(point),"fixture-token",ts(schema,change));}
        ControllerDevFileReplacement.FirstSitesRequest sites(String schema)throws Exception{
            var sites=schema.equals("demo_typeser")?List.of(new ControllerDevFileReplacement.FirstSite(2,"app$"),new ControllerDevFileReplacement.FirstSite(3,"integration$"),new ControllerDevFileReplacement.FirstSite(4,"warehouse$")):List.of(new ControllerDevFileReplacement.FirstSite(2,"app$"));
            var plans=new ArrayList<ControllerDevFileReplacement.RecreateFromMdReq>();var prefix="solutions.demo/"+schema;
            for(var site:sites)for(var name:List.of("md.tsx","md-forms.tsx")){
                var request=new ControllerDevFileReplacement.RecreateFromMdReq();request.sourceFilePath=prefix+"/"+name;request.targetFilePath=prefix+"/sites/"+site.name()+"/"+name;request.replacements=List.of("projected "+site.name());plans.add(request);
            }
            return new ControllerDevFileReplacement.FirstSitesRequest(base.runId(),prefix+"/md.tsx",sites,plans);
        }
        Map saveSites(String schema)throws Exception{var point=point(schema);return controller.firstSites(point,"cookie",origin(point),"fixture-token",sites(schema));}
        Object publish(String schema,String cookie)throws Exception{
            var point=point(schema);var request=new MockHttpServletRequest();request.setParameter("first_publication_only","1");request.setParameter("first_start_run",base.runId());
            return ReflectionTestUtils.invokeMethod(api,"call",point,payload(point),"conf-save",cookie,origin(point),request);
        }
        ResultSet rows(int count)throws SQLException{var rows=mock(ResultSet.class);var index=new AtomicInteger();when(rows.next()).thenAnswer(call->index.getAndIncrement()<count);return rows;}
        Connection connection()throws Exception{
            opens.incrementAndGet();var connection=mock(Connection.class);var auto=new AtomicBoolean(true);var schema=new AtomicReference<>("empty_template");var pending=new AtomicBoolean();var pendingVersion=new AtomicInteger();
            when(connection.getAutoCommit()).thenAnswer(call->auto.get());when(connection.getCatalog()).thenReturn("typeser_dev");
            doAnswer(call->{auto.set(call.getArgument(0));if(!auto.get()){trace.add("transaction");onTransaction.run();}return null;}).when(connection).setAutoCommit(anyBoolean());
            doAnswer(call->{commits.incrementAndGet();trace.add("commit");if(pending.get())revisions.put(schema.get(),pendingVersion.get());return null;}).when(connection).commit();
            when(connection.createStatement()).thenAnswer(call->{var statement=mock(Statement.class);when(statement.execute(anyString())).thenAnswer(q->{trace.add("sql:"+q.getArgument(0));return false;});
                when(statement.executeUpdate(startsWith("UPDATE a_runtime_installation SET published_version="))).thenAnswer(q->{
                    assertThat(auto.get()).isFalse();
                    assertThat(pending.get()).isTrue();
                    trace.add("seal");
                    return 1;
                });
                when(statement.executeQuery(anyString())).thenAnswer(q->{String sql=q.getArgument(0);var rows=rows(1);
                    if(sql.startsWith("SELECT pg_catalog.current_setting")){when(rows.getInt(1)).thenReturn(180000);return rows;}
                    if(sql.startsWith("SELECT system_identifier, (SELECT oid::text")){when(rows.getLong(1)).thenReturn(123456789L);when(rows.getString(2)).thenReturn("42");return rows;}
                    if(sql.contains("COALESCE((SELECT pg_version::text")){when(rows.getString(1)).thenReturn("123456789");when(rows.getString(2)).thenReturn("42");when(rows.getString(3)).thenAnswer(c->schema.get());when(rows.getString(4)).thenAnswer(c->String.valueOf(pending.get()?pendingVersion.get():revisions.getOrDefault(schema.get(),0)));return rows;}
                    if(sql.contains("FROM a_auth_user a LEFT JOIN app_user")){when(rows.getString(1)).thenReturn("00000000-0000-4000-8000-000000000001");when(rows.getString(2)).thenReturn("00000000-0000-4000-8000-000000000001");when(rows.getLong(3)).thenReturn(1L);return rows;}
                    if(sql.equals("SELECT to_regclass('a_runtime_publication'), to_regclass('a_runtime_site_publication')")){when(rows.getObject(1)).thenReturn("a_runtime_publication");when(rows.getObject(2)).thenReturn("a_runtime_site_publication");return rows;}
                    if(sql.contains("SELECT COALESCE((SELECT pg_version")){when(rows.getString(1)).thenAnswer(c->String.valueOf(revisions.getOrDefault(schema.get(),0)));return rows;}
                    throw new AssertionError("Unexpected statement query "+sql);
                });return statement;});
            when(connection.prepareStatement(anyString())).thenAnswer(call->{String sql=call.getArgument(0);var statement=mock(PreparedStatement.class);
                if(sql.startsWith("SELECT pg_catalog.current_database(),d.oid::text")){when(statement.executeQuery()).thenAnswer(q->{identities.incrementAndGet();var rows=rows(1);when(rows.getString(1)).thenReturn("typeser_dev");when(rows.getString(2)).thenReturn("42");when(rows.getString(3)).thenReturn("123456789");return rows;});return statement;}
                if(sql.stripLeading().startsWith("WITH selected AS MATERIALIZED")){doAnswer(q->{schema.set(q.getArgument(1));return null;}).when(statement).setString(eq(1),anyString());when(statement.executeQuery()).thenAnswer(q->{var rows=rows(1);when(rows.getBoolean(1)).thenReturn(true);return rows;});}
                else if(sql.startsWith("SELECT nspname FROM"))when(statement.executeQuery()).thenAnswer(q->rows(1));
                else if(sql.startsWith("SELECT pg_catalog.set_config")){doAnswer(q->{schema.set(q.getArgument(1,String.class).split("\"")[1]);return null;}).when(statement).setString(eq(1),anyString());}
                else if(sql.startsWith("SELECT n.nspname,n.oid::bigint,"))when(statement.executeQuery()).thenAnswer(q->{var rows=rows(1);var missing=new AtomicBoolean();when(rows.getString(1)).thenAnswer(c->schema.get());when(rows.getLong(anyInt())).thenAnswer(c->{int column=c.getArgument(0);missing.set(column==4);return column==2?42L:0L;});when(rows.wasNull()).thenAnswer(c->missing.get());return rows;});
                else if(sql.stripLeading().startsWith("SELECT p.pg_version::text"))when(statement.executeQuery()).thenAnswer(q->{var rows=rows(1);when(rows.getString(1)).thenAnswer(c->String.valueOf(pending.get()?pendingVersion.get():revisions.getOrDefault(schema.get(),0)));when(rows.getString(2)).thenReturn("0");when(rows.getString(3)).thenReturn("0");return rows;});
                else if(!sql.startsWith("SELECT pg_advisory_")&&!sql.startsWith("INSERT INTO a_runtime_publication"))throw new AssertionError("Unexpected prepared query "+sql);
                when(statement.execute()).thenReturn(false);when(statement.executeUpdate()).thenAnswer(q->{pending.set(true);pendingVersion.set(revisions.getOrDefault(schema.get(),0)+1);return 1;});return statement;});
            when(connection.prepareCall(anyString())).thenAnswer(call->{String sql=call.getArgument(0);var statement=mock(CallableStatement.class);var strings=new HashMap<Integer,String>();var entry=new AtomicInteger();
                doAnswer(q->{entry.set(q.getArgument(1));return null;}).when(statement).setInt(eq(2),anyInt());
                doAnswer(q->{strings.put(q.getArgument(0),q.getArgument(1));return null;}).when(statement).setString(anyInt(),nullable(String.class));
                when(statement.execute()).thenAnswer(q->{if(sql.startsWith("CALL a_call_dba(")){if("init".equals(strings.get(7))){initCalls.incrementAndGet();trace.add("init:"+strings.get(4)+":"+strings.get(3));onInit.run();}else if("conf-save".equals(strings.get(7))){confSaves.incrementAndGet();trace.add("conf-save");}}return false;});
                when(statement.getObject(9)).thenAnswer(q->authorized&&"cookie".equals(strings.get(4))&&("http://localhost:"+(entry.get()+1)).equals(strings.get(3))?"{\"ok\":1,\"dynamic_views\":[]}":"{\"ok\":0,\"code\":\"dba1_admission_required\"}");when(statement.getObject(3)).thenReturn("{\"ok\":1}");return statement;});
            return connection;
        }
        @Override public void close()throws Exception{try{journal.close();}finally{context.close();}}
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void actualOwnersConfirmSourcesBeforeReloadAndPublishEachSelectedSchemaOnce(String choice)throws Exception{
        try(var f=new Fixture(choice)){
            for(var schema:f.base.configurations){
                assertThat(f.saveTs(schema,true).get("ok")).isEqualTo(1);assertThat(f.status(schema).phase()).isEqualTo("ts_done");
                assertThat(Files.readAllLines(f.root.resolve(".local/vite-cache/save-to-ts.marker")).get(2)).isEqualTo("done");
                assertThat(f.saveSites(schema).get("ok")).isEqualTo(1);assertThat(f.status(schema).phase()).isEqualTo("sites_done");
                int before=f.confSaves.get();assertThat(((Map<?,?>)f.publish(schema,"cookie")).get("ok")).isEqualTo(1);assertThat(f.confSaves).hasValue(before+1);assertThat(f.status(schema).phase()).isEqualTo("pg_done");
                var point=f.point(schema);var check=f.service.publicationReadiness(point,null,f.base.runId());
                assertThat(f.controller.source(point,"cookie",f.origin(point),"fixture-token",Map.of("runId",f.base.runId(),"evidenceId",check.evidenceId(),"outcome","not_required")).get("ok")).isEqualTo(1);
                assertThat(f.status(schema).phase()).isEqualTo("complete");assertThatThrownBy(()->f.publish(schema,"cookie")).hasMessageContaining("first_preparation_step_unavailable");assertThat(f.confSaves).hasValue(before+1);
            }
            assertThat(f.identities.get()).isEqualTo(f.opens.get());assertThat(f.commits).hasValue(f.base.configurations.size());
        }
    }

    @Test void expiredPgRequestCannotReserveOrChangeTheConfirmedSitesPhase()throws Exception{
        try(var f=new Fixture()){
            f.saveTs("empty_template",false);f.saveSites("empty_template");int calls=f.confSaves.get();
            assertThat(((Map<?,?>)f.publish("empty_template","expired-cookie")).get("ok")).isEqualTo(0);
            assertThat(f.status("empty_template").phase()).isEqualTo("sites_done");assertThat(f.confSaves).hasValue(calls);assertThat(f.commits).hasValue(0);
        }
    }

    @Test void thisPgRequestAuthenticatesBeforeReservationAndTheServiceAuthenticatesAgain()throws Exception{
        try(var f=new Fixture()){
            f.saveTs("empty_template",false);f.saveSites("empty_template");f.trace.clear();
            f.onInit=()->{try{f.trace.add("phase_at_init:"+f.phase("empty_template"));}catch(Exception error){throw new AssertionError(error);}};
            f.onTransaction=()->{try{assertThat(f.phase("empty_template")).isEqualTo("pg_running");}catch(Exception error){throw new AssertionError(error);}};
            f.publish("empty_template","cookie");
            assertThat(f.trace).containsSubsequence("init:cookie:http://localhost:15201","phase_at_init:sites_done","init:cookie:http://localhost:15201","phase_at_init:pg_running","transaction","conf-save","seal","commit");
        }
    }

    @Test void noContentChangeAndDuplicateSourceRequestsNeverRepeatWrites()throws Exception{
        try(var f=new Fixture()){
            var request=f.ts("empty_template",false);assertThat(f.saveTs("empty_template",false).get("ok")).isEqualTo(1);var before=Files.readString(f.root.resolve("solutions.demo/empty_template/md.tsx"));
            var point=f.point("empty_template");assertThatThrownBy(()->f.controller.firstTs(point,"cookie",f.origin(point),"fixture-token",request)).hasMessageContaining("already_started");
            assertThat(Files.readString(f.root.resolve("solutions.demo/empty_template/md.tsx"))).isEqualTo(before);assertThat(f.status("empty_template").phase()).isEqualTo("ts_done");
            f.saveSites("empty_template");assertThatThrownBy(()->f.saveSites("empty_template")).hasMessageContaining("step_unavailable");assertThat(f.status("empty_template").phase()).isEqualTo("sites_done");
        }
    }

    @Test void foreignActiveManualMarkerIsNeverStolenEvenWhenExpired()throws Exception{
        try(var f=new Fixture()){
            f.write(".local/vite-cache/save-to-ts.marker","R1_CONTROLLED_SAVE_V1\nmanual-save\nactive\n1\n");
            assertThatThrownBy(()->f.saveTs("empty_template",false)).hasMessageContaining("unresolved");assertThat(f.evidence.hasClaim("empty_template")).isFalse();
            assertThat(Files.readString(f.root.resolve(".local/vite-cache/save-to-ts.marker"))).contains("manual-save\nactive");assertThat(f.confSaves).hasValue(0);
        }
    }

    @ParameterizedTest @ValueSource(strings={"missing-core","missing-site","escaping-target","target-ancestor"})
    void incompleteOrEscapingSitesPlanCannotClearOrConfirm(String invalid)throws Exception{
        try(var f=new Fixture("demo_typeser")){
            f.write("solutions.demo/demo_typeser/sites/app$/forms/old.tsx","old");f.saveTs("demo_typeser",false);var request=f.sites("demo_typeser");var plans=new ArrayList<>(request.files());var sites=request.sites();
            if(invalid.equals("missing-core"))plans.removeLast();if(invalid.equals("missing-site"))sites=sites.subList(0,1);if(invalid.equals("escaping-target"))plans.getFirst().targetFilePath="src/platform/illegal.tsx";
            if(invalid.equals("target-ancestor")){var a=new ControllerDevFileReplacement.RecreateFromMdReq();a.sourceFilePath=request.sourceFilePath();a.targetFilePath="solutions.demo/demo_typeser/sites/app$/forms/parent.tsx";a.replacements=List.of("parent");var b=new ControllerDevFileReplacement.RecreateFromMdReq();b.sourceFilePath=a.sourceFilePath;b.targetFilePath=a.targetFilePath+"/child.tsx";b.replacements=List.of("child");plans.add(a);plans.add(b);}
            var bad=new ControllerDevFileReplacement.FirstSitesRequest(request.runId(),request.sourceFilePath(),sites,plans);var point=f.point("demo_typeser");
            assertThatThrownBy(()->f.controller.firstSites(point,"cookie",f.origin(point),"fixture-token",bad)).isInstanceOf(Exception.class);
            assertThat(Files.readString(f.root.resolve("solutions.demo/demo_typeser/sites/app$/forms/old.tsx"))).isEqualTo("old");assertThat(f.status("demo_typeser").phase()).isEqualTo("ts_done");assertThat(f.confSaves).hasValue(0);
        }
    }

    @Test void manualSourceDriftAfterConfirmationBlocksPgWithoutAReplay()throws Exception{
        try(var f=new Fixture()){
            f.saveTs("empty_template",false);f.saveSites("empty_template");f.write("solutions.demo/empty_template/md.tsx","manual edit");
            assertThatThrownBy(()->f.publish("empty_template","cookie")).hasMessageContaining("inputs_changed");assertThat(f.confSaves).hasValue(0);assertThat(f.commits).hasValue(0);
        }
    }

    @Test void aNewEvidenceInstanceCannotReconstructAnUnresolvedAttempt()throws Exception{
        try(var f=new Fixture()){
            f.saveTs("empty_template",false);var restarted=new FirstPublicationEvidence(f.root);var point=f.point("empty_template");var observation=restarted.observation(point,f.base.runId());var check=f.service.publicationReadiness(point,null,f.base.runId());
            assertThat(((FirstPublicationEvidence.Observed)restarted.preparation(observation,f.snapshots.configurationSources(point),check)).preparation().phase()).isEqualTo("attention");
            assertThatThrownBy(()->restarted.beginTs(point,f.base.runId(),check.database(),f.snapshots,f.snapshots.configurationSources(point))).hasMessageContaining("reconciliation_required");
        }
    }

    @ParameterizedTest @ValueSource(strings={"cookie","origin","non-dba","run","token"})
    void sourceAdmissionRefusalDoesNotCreateAnAttemptOrWrite(String invalid)throws Exception{
        try(var f=new Fixture()){
            var point=invalid.equals("non-dba")?f.app.root().entryPoints().stream().filter(p->p.getRequestMode()==Enums.RequestMode.corp).findFirst().orElseThrow():f.point("empty_template");
            var request=f.ts("empty_template",true);if(invalid.equals("run"))request=new ControllerDevFileReplacement.FirstTsRequest("other-run",request.files());
            final var input=request;
            if(invalid.equals("token"))assertThatThrownBy(()->f.controller.firstTs(point,"cookie",f.origin(point),"wrong-token",input)).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
            else assertThat(f.controller.firstTs(point,invalid.equals("cookie")?"expired":"cookie",invalid.equals("origin")?"http://localhost:19999":f.origin(point),"fixture-token",input).get("ok")).isEqualTo(0);
            assertThat(f.evidence.hasClaim("empty_template")).isFalse();assertThat(Files.readString(f.root.resolve("solutions.demo/empty_template/md.tsx"))).contains("old");assertThat(f.confSaves).hasValue(0);
        }
    }

    @Test void actualPartialSitesFailureBecomesAttentionAndNeverPublishes()throws Exception{
        try(var f=new Fixture()){
            f.write("solutions.demo/empty_template/sites/app$/forms/old.tsx","old");f.saveTs("empty_template",false);
            f.afterSitesReservation=()->{try{Files.createDirectories(f.root.resolve("solutions.demo/empty_template/sites/app$/md-forms.tsx"));}catch(Exception error){throw new AssertionError(error);}};
            assertThatThrownBy(()->f.saveSites("empty_template")).isInstanceOf(Exception.class);
            assertThat(Files.exists(f.root.resolve("solutions.demo/empty_template/sites/app$/md.tsx"))).isTrue();assertThat(Files.exists(f.root.resolve("solutions.demo/empty_template/sites/app$/forms/old.tsx"))).isFalse();
            assertThat(f.status("empty_template").phase()).isEqualTo("attention");assertThatThrownBy(()->f.publish("empty_template","cookie")).hasMessageContaining("step_unavailable");assertThat(f.confSaves).hasValue(0);
        }
    }

    @Test void aManualWriteAtTheCompletionBoundaryIsDetectedBeforeTheNextStep()throws Exception{
        try(var f=new Fixture()){
            f.beforeConfirmation=()->{try{f.write("solutions.demo/empty_template/md.tsx","manual overlapping write");}catch(Exception error){throw new AssertionError(error);}};
            f.saveTs("empty_template",false);assertThatThrownBy(()->f.status("empty_template")).hasMessageContaining("inputs_changed");assertThat(f.status("empty_template").phase()).isEqualTo("attention");assertThat(f.confSaves).hasValue(0);
        }
    }

    @Test void aManualPublicationCannotAdvanceAnActiveAutomaticAttempt()throws Exception{
        try(var f=new Fixture()){
            f.saveTs("empty_template",false);f.saveSites("empty_template");var point=f.point("empty_template");
            assertThatThrownBy(()->ReflectionTestUtils.invokeMethod(f.api,"call",point,f.payload(point),"conf-save","cookie",f.origin(point),new MockHttpServletRequest())).hasMessageContaining("in_progress");
            var legacyFirstOnly=new MockHttpServletRequest();legacyFirstOnly.setParameter("first_publication_only","1");
            assertThatThrownBy(()->ReflectionTestUtils.invokeMethod(f.api,"call",point,f.payload(point),"conf-save","cookie",f.origin(point),legacyFirstOnly)).hasMessageContaining("in_progress");
            assertThat(f.status("empty_template").phase()).isEqualTo("sites_done");assertThat(f.confSaves).hasValue(0);
        }
    }

    @Test void stopDrainsAcceptedSourceWorkAndDoesNotStartTheNextStep()throws Exception{
        try(var f=new Fixture()){
            var entered=new CountDownLatch(1);var release=new CountDownLatch(1);f.beforeConfirmation=()->{entered.countDown();try{assertThat(release.await(5,TimeUnit.SECONDS)).isTrue();}catch(InterruptedException error){throw new AssertionError(error);}};
            var lease=f.lifecycle.enter();var task=new FutureTask<Map>(() -> {try{return f.saveTs("empty_template",false);}finally{lease.close();}});Thread.ofPlatform().start(task);
            assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();f.admission.close();assertThat(f.admission.closeAndAwait(Duration.ofMillis(1))).isFalse();release.countDown();assertThat(task.get(5,TimeUnit.SECONDS).get("ok")).isEqualTo(1);
            assertThat(f.admission.closeAndAwait(Duration.ofSeconds(1))).isTrue();var point=f.point("empty_template");assertThat(f.controller.firstSites(point,"cookie",f.origin(point),"fixture-token",f.sites("empty_template")).get("code")).isEqualTo("managed_run_mismatch");assertThat(f.confSaves).hasValue(0);
        }
    }

    private Map observe(Fixture f,String route,String schema)throws Exception {
        if(route.equals("dba")){var point=f.point(schema);return f.controller.preparation(point,"cookie",f.origin(point),"fixture-token",new ControllerDevFirstStart.PreparationRequest(f.base.runId(),f.payload(point)));}
        var request=new MockHttpServletRequest();request.setRemoteAddr("127.0.0.1");
        var root=f.app.root().entryPoints().stream().filter(point->point.getId()==0).findFirst().orElseThrow();
        return f.controller.preparationStatus(root,"fixture-token",f.base.runId(),request);
    }
    private Map observationFor(Map result,String route,String schema) {
        return route.equals("root")?(Map)((Map)result.get("configurations")).get(schema):result;
    }

    @ParameterizedTest @ValueSource(strings={"dba","legacy-root"})
    void actualRootDefersBothSchemasWhileOtherSchemaPreparedOwnsGuardAndStrictRoutesStillWait(String strictRoute)throws Exception {
        try(var f=new Fixture("both");var workers=Executors.newFixedThreadPool(2)){
            var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
            var owner=workers.submit(()->{try(var prepared=(AutoCloseable)ReflectionTestUtils.invokeMethod(f.snapshots,"prepare",f.point("demo_typeser"),"typeser_dev",f.payload(f.point("demo_typeser")))){
                entered.countDown();assertThat(release.await(15,TimeUnit.SECONDS)).isTrue();
            }return true;});
            Future<Map> strict=null;
            try{
                assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();
                var observer=workers.submit(()->observe(f,"root","empty_template"));var result=observer.get(5,TimeUnit.SECONDS);
                assertThat(((Map)result.get("configurations")).keySet()).containsExactlyInAnyOrder("empty_template","demo_typeser");
                for(var schema:List.of("empty_template","demo_typeser"))assertThat(observationFor(result,"root",schema)).containsExactlyInAnyOrderEntriesOf(
                        Map.of("ok",1,"runId",f.base.runId(),"schema",schema,"code","observation_busy"));
                assertThat(owner.isDone()).isFalse();assertThat(f.opens).hasValue(0);assertThat(f.identities).hasValue(0);
                assertThat(f.evidence.hasClaim("empty_template")).isFalse();assertThat(f.evidence.hasClaim("demo_typeser")).isFalse();
                var lock=(java.util.concurrent.locks.ReentrantLock)ReflectionTestUtils.getField(f.snapshots,"processLock");var thread=new AtomicReference<Thread>();
                strict=workers.submit(()->{
                    thread.set(Thread.currentThread());
                    if(strictRoute.equals("dba"))return observe(f,"dba","empty_template");
                    var request=new MockHttpServletRequest();request.setRemoteAddr("127.0.0.1");
                    return f.controller.status(f.app.root().entryPoints().stream().filter(point->point.getId()==0).findFirst().orElseThrow(),"fixture-token",f.base.runId(),request);
                });
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                while((thread.get()==null||!lock.hasQueuedThread(thread.get()))&&System.nanoTime()<deadline)java.util.concurrent.locks.LockSupport.parkNanos(1000000);
                assertThat(thread.get()).isNotNull();assertThat(lock.hasQueuedThread(thread.get())).isTrue();
                var waiting=strict;assertThatThrownBy(()->waiting.get(75,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            }finally{release.countDown();assertThat(owner.get(5,TimeUnit.SECONDS)).isTrue();if(strict!=null)assertThat(strict.get(5,TimeUnit.SECONDS).get("ok")).isEqualTo(1);}
            var later=observe(f,"root","empty_template");
            for(var schema:List.of("empty_template","demo_typeser")){
                var current=observationFor(later,"root",schema);assertThat(current).containsOnlyKeys("ok","runId","schema","preparation","publication");
                assertThat(((PublicationReadiness.Check)current.get("publication")).database().schema()).isEqualTo(schema);
                assertThat(((FirstPublicationEvidence.Preparation)current.get("preparation")).phase()).isEqualTo("not_attempted");
                assertThat(f.evidence.hasClaim(schema)).isFalse();
            }
            assertThat(f.opens.get()).isPositive();assertThat(f.identities.get()).isEqualTo(f.opens.get());assertThat(f.confSaves).hasValue(0);assertThat(f.commits).hasValue(0);
        }
    }

    @Test void actualRootDefersNativeSameJvmFileLockOverlapWithoutFactsAndLaterReadsNormally()throws Exception {
        try(var f=new Fixture("both")){
            f.snapshots.status();
            try(var channel=java.nio.channels.FileChannel.open(f.root.resolve(".local/runtime/pg-snapshots.lock"),StandardOpenOption.WRITE);var held=channel.lock()){
                var result=observe(f,"root","empty_template");
                for(var schema:List.of("empty_template","demo_typeser")){
                    assertThat(observationFor(result,"root",schema)).containsExactlyInAnyOrderEntriesOf(Map.of("ok",1,"runId",f.base.runId(),"schema",schema,"code","observation_busy"));
                    assertThat(f.evidence.hasClaim(schema)).isFalse();
                }
                assertThat(held.isValid()).isTrue();assertThat(channel.isOpen()).isTrue();assertThat(f.opens).hasValue(0);assertThat(f.identities).hasValue(0);
            }
            var later=observe(f,"root","empty_template");
            for(var schema:List.of("empty_template","demo_typeser"))assertThat(observationFor(later,"root",schema)).containsOnlyKeys("ok","runId","schema","preparation","publication");
            assertThat(f.opens).hasValue(2);assertThat(f.identities).hasValue(2);assertThat(f.confSaves).hasValue(0);assertThat(f.commits).hasValue(0);
        }
    }

    @ParameterizedTest
    @CsvSource({"dba,ts,empty_template","dba,ts,demo_typeser","root,ts,empty_template","root,ts,demo_typeser",
                "dba,sites,empty_template","dba,sites,demo_typeser","root,sites,empty_template","root,sites,demo_typeser"})
    void supersededSourceObservationNeverPoisonsSuccessfulOwner(String route,String step,String schema)throws Exception {
        try(var f=new Fixture("both")){
            var other=schema.equals("empty_template")?"demo_typeser":"empty_template";
            assertThat(f.saveTs(other,true).get("ok")).isEqualTo(1);
            if(step.equals("sites"))assertThat(f.saveTs(schema,true).get("ok")).isEqualTo(1);
            var point=f.point(schema);var read=new CountDownLatch(1);var release=new CountDownLatch(1);var armed=new AtomicBoolean(true);
            var captured=new AtomicReference<Map<String,String>>();var snapshots=spy(f.snapshots);
            doAnswer(invocation->{
                EntityRootEntryPoint requested=invocation.getArgument(0);var actual=f.snapshots.configurationSources(requested);
                if(requested.getSchema().getId().equals(schema)&&armed.compareAndSet(true,false)){
                    captured.set(actual);read.countDown();assertThat(release.await(15,TimeUnit.SECONDS)).isTrue();
                }
                return actual;
            }).when(snapshots).configurationSources(any(EntityRootEntryPoint.class));
            f.controller.snapshots=snapshots;var executor=Executors.newSingleThreadExecutor();
            try{
                var observer=executor.submit(()->observe(f,route,schema));assertThat(read.await(15,TimeUnit.SECONDS)).isTrue();
                assertThat(captured.get()).isEqualTo(f.snapshots.configurationSources(point));
                assertThat((step.equals("ts")?f.saveTs(schema,true):f.saveSites(schema)).get("ok")).isEqualTo(1);
                var actual=f.snapshots.configurationSources(point);assertThat(actual).isNotEqualTo(captured.get());
                assertThat(f.phase(schema)).isEqualTo(step+"_done");
                assertThat(Files.readAllLines(f.root.resolve(".local/vite-cache/save-to-ts.marker")).get(2)).isEqualTo("done");
                release.countDown();var result=observer.get(15,TimeUnit.SECONDS);var pending=observationFor(result,route,schema);
                assertThat(pending).containsExactlyInAnyOrderEntriesOf(Map.of("ok",1,"runId",f.base.runId(),"schema",schema,"code","observation_changed"));
                assertThat(f.phase(schema)).isEqualTo(step+"_done");assertThat(f.snapshots.configurationSources(point)).isEqualTo(actual);
                if(route.equals("root")){
                    assertThat(((Map)result.get("configurations")).keySet()).containsExactlyInAnyOrder("empty_template","demo_typeser");
                    var stable=observationFor(result,route,other);assertThat(stable.get("code")).isNull();
                    assertThat(((FirstPublicationEvidence.Preparation)stable.get("preparation")).phase()).isEqualTo("ts_done");
                    assertThat(((PublicationReadiness.Check)stable.get("publication")).database().schema()).isEqualTo(other);
                }
                var stable=observationFor(observe(f,route,schema),route,schema);
                assertThat(((FirstPublicationEvidence.Preparation)stable.get("preparation")).phase()).isEqualTo(step+"_done");
                assertThat(stable.get("code")).isNull();assertThat(f.confSaves).hasValue(0);assertThat(f.commits).hasValue(0);
            }finally{release.countDown();executor.shutdownNow();assertThat(executor.awaitTermination(15,TimeUnit.SECONDS)).isTrue();}
        }
    }

    @ParameterizedTest @ValueSource(strings={"dba","root"})
    void fencePrecedesTheActualPublicationReadAsWellAsTheSourceRead(String route)throws Exception {
        try(var f=new Fixture("both")){
            assertThat(f.saveTs("empty_template",true).get("ok")).isEqualTo(1);
            var read=new CountDownLatch(1);var release=new CountDownLatch(1);var armed=new AtomicBoolean(true);var service=spy(f.service);
            org.mockito.stubbing.Answer<Object> afterRead=invocation->{
                EntityRootEntryPoint point=invocation.getArgument(0);
                Object actual=route.equals("root")?f.service.observePublicationReadiness(point,invocation.getArgument(1),invocation.getArgument(2))
                        :f.service.publicationReadiness(point,invocation.getArgument(1),invocation.getArgument(2));
                if(point.getSchema().getId().equals("empty_template")&&armed.compareAndSet(true,false)){
                    read.countDown();assertThat(release.await(15,TimeUnit.SECONDS)).isTrue();
                }
                return actual;
            };
            if(route.equals("root"))doAnswer(afterRead).when(service).observePublicationReadiness(any(EntityRootEntryPoint.class),any(),anyString());
            else doAnswer(afterRead).when(service).publicationReadiness(any(EntityRootEntryPoint.class),any(),anyString());
            ReflectionTestUtils.setField(f.controller,"pgDba",service);var executor=Executors.newSingleThreadExecutor();
            try{
                var observer=executor.submit(()->observe(f,route,"empty_template"));assertThat(read.await(15,TimeUnit.SECONDS)).isTrue();
                assertThat(f.saveSites("empty_template").get("ok")).isEqualTo(1);release.countDown();
                assertThat(observationFor(observer.get(15,TimeUnit.SECONDS),route,"empty_template").get("code")).isEqualTo("observation_changed");
                assertThat(f.status("empty_template").phase()).isEqualTo("sites_done");assertThat(f.confSaves).hasValue(0);
            }finally{release.countDown();executor.shutdownNow();assertThat(executor.awaitTermination(15,TimeUnit.SECONDS)).isTrue();}
        }
    }

    @ParameterizedTest @CsvSource({"dba,ts","root,ts","dba,sites","root,sites"})
    void unchangedObservationStillRefusesRealSourceDrift(String route,String step)throws Exception {
        try(var f=new Fixture("both")){
            assertThat(f.saveTs("empty_template",true).get("ok")).isEqualTo(1);
            if(step.equals("sites"))assertThat(f.saveSites("empty_template").get("ok")).isEqualTo(1);
            f.write("solutions.demo/empty_template/md.tsx","real manual drift");
            assertThatThrownBy(()->observe(f,route,"empty_template")).hasMessage("first_preparation_inputs_changed");
            assertThat(f.status("empty_template").phase()).isEqualTo("attention");assertThat(f.confSaves).hasValue(0);assertThat(f.commits).hasValue(0);
        }
    }

    @ParameterizedTest @ValueSource(strings={"token","entry","remote","run","closed"})
    void rootPreparationAdmissionPrecedesAnyObservationOrPublicationRead(String invalid)throws Exception {
        try(var f=new Fixture("both")){
            var service=spy(f.service);var evidence=spy(f.evidence);var snapshots=spy(f.snapshots);
            ReflectionTestUtils.setField(f.controller,"pgDba",service);ReflectionTestUtils.setField(f.controller,"evidence",evidence);f.controller.snapshots=snapshots;
            var request=new MockHttpServletRequest();request.setRemoteAddr(invalid.equals("remote")?"192.0.2.1":"127.0.0.1");
            if(invalid.equals("closed"))f.admission.close();
            var point=invalid.equals("entry")?f.point("empty_template"):f.app.root().entryPoints().stream().filter(entry->entry.getId()==0).findFirst().orElseThrow();
            if(invalid.equals("token"))assertThatThrownBy(()->f.controller.preparationStatus(point,"wrong-token",f.base.runId(),request)).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
            else assertThat(f.controller.preparationStatus(point,"fixture-token",invalid.equals("run")?"other-run":f.base.runId(),request).get("code")).isEqualTo("managed_run_mismatch");
            verifyNoInteractions(service,evidence,snapshots);assertThat(f.evidence.hasClaim("empty_template")).isFalse();assertThat(f.evidence.hasClaim("demo_typeser")).isFalse();
        }
    }

    @ParameterizedTest @ValueSource(strings={"cookie","origin","non-dba","run","token","closed"})
    void dbaStatusAdmissionPrecedesTheFenceAndSourceRead(String invalid)throws Exception {
        try(var f=new Fixture()){
            var evidence=spy(f.evidence);var snapshots=spy(f.snapshots);
            ReflectionTestUtils.setField(f.controller,"evidence",evidence);f.controller.snapshots=snapshots;
            if(invalid.equals("closed"))f.admission.close();
            var point=invalid.equals("non-dba")?f.app.root().entryPoints().stream().filter(entry->entry.getRequestMode()==Enums.RequestMode.corp).findFirst().orElseThrow():f.point("empty_template");
            var input=new ControllerDevFirstStart.PreparationRequest(invalid.equals("run")?"other-run":f.base.runId(),f.payload(point));
            if(invalid.equals("token"))assertThatThrownBy(()->f.controller.preparation(point,"cookie",f.origin(point),"wrong-token",input)).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
            else assertThat(f.controller.preparation(point,invalid.equals("cookie")?"wrong":"cookie",invalid.equals("origin")?"http://localhost:19999":f.origin(point),"fixture-token",input).get("ok")).isEqualTo(0);
            verifyNoInteractions(evidence,snapshots);assertThat(f.evidence.hasClaim("empty_template")).isFalse();assertThat(f.confSaves).hasValue(0);
        }
    }

    @Test void aGenuineSourceReadFailureIsNotConvertedToPending()throws Exception {
        try(var f=new Fixture()){
            assertThat(f.saveTs("empty_template",true).get("ok")).isEqualTo(1);
            var source=f.root.resolve("solutions.demo/empty_template/md.tsx");var actual=Files.readAllBytes(source);
            Files.write(source,new byte[]{(byte)0xc3,(byte)0x28});
            assertThatThrownBy(()->observe(f,"dba","empty_template")).isInstanceOf(java.nio.charset.MalformedInputException.class);
            Files.write(source,actual);assertThat(f.status("empty_template").phase()).isEqualTo("ts_done");assertThat(f.confSaves).hasValue(0);
        }
    }
}
