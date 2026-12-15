package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.io.TempDir;
import org.postgresql.ds.PGSimpleDataSource;
import java.nio.file.*;
import java.sql.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Complete owner with synthetic settings and JDBC doubles only. No call to DataSource.getConnection. */
class ExistingDatabasePreflightTests {
    @TempDir Path temporary;
    private static final class Scenario {
        boolean autoCommit=true,recovery,originalReadOnly,protectedReadOnly=true,roleMissing,appMissing,appPartial,appIncompatible;
        boolean setAllowed=true,omitUnselected,unselectedMismatch,unselectedDeleted,selectedNamespaceMissing,rollbackFailure,closeFailure;
        int version=180000,unsafeRoleIndex;
        String actualDatabase="typeser_dev",throwPhase,sqlState="08006";
        Runnable opened=()->{},rolledBack=()->{},closed=()->{};
        java.util.function.Consumer<String> queried=key->{};
        java.util.function.UnaryOperator<List<Object[]>> schemaRows=values->values,entryRows=values->values,namespaceRows=values->values;
        boolean uuidFailure;
        RuntimeCompatibilityTests.CatalogFixture compatibility;
    }
    private final class Fixture {
        final Path root;
        final SelectedRuntimeScope scope;
        final Scenario scenario;
        final List<String> events=new ArrayList<>();
        final Map<String,String> parameters=new HashMap<>();
        final List<Statement> statements=new ArrayList<>();
        final List<ResultSet> resultSets=new ArrayList<>();
        final Connection connection=mock(Connection.class);
        PGSimpleDataSource supplied;
        int opens;
        Fixture(Path root,SelectedRuntimeScope scope,Scenario scenario)throws Exception{
            this.root=root;this.scope=scope;this.scenario=scenario;
            when(connection.getAutoCommit()).thenAnswer(call->scenario.autoCommit);
            doAnswer(call->{assertThat(call.getArgument(0,Integer.class)).isEqualTo(Connection.TRANSACTION_REPEATABLE_READ);events.add("isolation");return null;}).when(connection).setTransactionIsolation(anyInt());
            doAnswer(call->{assertThat(call.getArgument(0,Boolean.class)).isFalse();scenario.autoCommit=false;events.add("autoCommit:false");return null;}).when(connection).setAutoCommit(anyBoolean());
            doAnswer(call->{throw new AssertionError("COMMIT forbidden");}).when(connection).commit();
            doAnswer(call->{events.add("rollback");scenario.rolledBack.run();if(scenario.rollbackFailure)throw new SQLException("SYNTHETIC-SECRET rollback","08006");return null;}).when(connection).rollback();
            doAnswer(call->{events.add("close");scenario.closed.run();if(scenario.closeFailure)throw new SQLException("SYNTHETIC-SECRET close","08006");return null;}).when(connection).close();
            when(connection.createStatement()).thenAnswer(call->{
                var statement=mock(Statement.class);statements.add(statement);
                doAnswer(value->{int seconds=value.getArgument(0);assertThat(seconds).isBetween(1,5);events.add("timeout:"+seconds);return null;}).when(statement).setQueryTimeout(anyInt());
                when(statement.executeQuery(anyString())).thenAnswer(value->{
                    assertThat(value.getArgument(0,String.class)).isEqualTo("SELECT pg_catalog.current_setting('server_version_num')::integer, pg_catalog.pg_is_in_recovery(), pg_catalog.current_setting('transaction_read_only')::boolean");
                    var diagnostic=!scenario.autoCommit;events.add(diagnostic?"facts:diagnostic":"facts:original");fault(diagnostic?"read_only":"target");
                    return trackedRows(List.<Object[]>of(new Object[]{scenario.version,scenario.recovery,diagnostic?scenario.protectedReadOnly:scenario.originalReadOnly}));
                });
                when(statement.execute(anyString())).thenAnswer(value->{assertThat(value.getArgument(0,String.class)).isEqualTo("SET TRANSACTION READ ONLY");events.add("set-read-only");return false;});return statement;
            });
            when(connection.prepareStatement(anyString())).thenAnswer(call->{
                var sql=call.getArgument(0,String.class);assertThat(sql).startsWith("SELECT ");
                assertThat(sql).doesNotContainPattern("(?i)\\b(CREATE|INSERT|UPDATE|DELETE|GRANT|LOCK|COMMIT|SET\\s+ROLE)\\b");
                if(scenario.compatibility!=null&&scenario.compatibility.handles(sql)){var statement=scenario.compatibility.prepare(sql);statements.add(statement);return statement;}
                String key;if(sql.contains("pg_control_system"))key="identity";else if(sql.contains("pg_roles"))key="role";else if(sql.contains("has_schema_privilege"))key="app";
                else if(sql.contains("pg_constraint"))key="constraints";else if(sql.contains("pg_attribute"))key="columns";else if(sql.startsWith("SELECT id,local_number"))key="schemas";else if(sql.startsWith("SELECT id,site_id"))key="entries";else if(sql.startsWith("SELECT nspname"))key="namespaces";else throw new AssertionError("Unexpected query");
                events.add("prepare:"+key);var statement=mock(PreparedStatement.class);statements.add(statement);
                if(key.equals("schemas"))assertThat(sql).isEqualTo("SELECT id,local_number,auth_origin FROM ONLY app.entity_schema ORDER BY id LIMIT ?");
                if(key.equals("entries"))assertThat(sql).isEqualTo("SELECT id,site_id,schema,request_mode,deleted,secret,origin FROM ONLY app.entity_root_entry_point ORDER BY id LIMIT ?");
                if(key.equals("namespaces"))assertThat(sql).isEqualTo(scenario.compatibility==null?"SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname=ANY(?::text[]) ORDER BY nspname LIMIT ?":"SELECT nspname,oid::bigint FROM pg_catalog.pg_namespace WHERE nspname=ANY(?::text[]) ORDER BY nspname LIMIT ?");
                doAnswer(value->{assertThat(value.getArgument(0,Integer.class)).isBetween(1,5);return null;}).when(statement).setQueryTimeout(anyInt());
                doAnswer(value->{var expected=switch(key){case "identity","role","app"->2;case "columns","constraints"->32;case "schemas","namespaces"->100;case "entries"->4097;default->throw new AssertionError(key);};assertThat(value.getArgument(0,Integer.class)).isEqualTo(expected);parameters.put(key+":maxRows",Integer.toString(expected));return null;}).when(statement).setMaxRows(anyInt());
                doAnswer(value->{assertThat(key).isIn("schemas","entries","namespaces");assertThat(value.getArgument(0,Integer.class)).isEqualTo(64);parameters.put(key+":fetchSize","64");return null;}).when(statement).setFetchSize(anyInt());
                doAnswer(value->{parameters.put(key+":"+value.getArgument(0),value.getArgument(1));return null;}).when(statement).setString(anyInt(),anyString());
                doAnswer(value->{parameters.put(key+":"+value.getArgument(0),Integer.toString(value.getArgument(1,Integer.class)));return null;}).when(statement).setInt(anyInt(),anyInt());
                when(statement.executeQuery()).thenAnswer(value->{events.add("query:"+key);fault(key);var values=data(key);scenario.queried.accept(key);return trackedRows(values);});return statement;
            });
        }
        void fault(String phase)throws SQLException{if(phase.equals(scenario.throwPhase))throw new SQLException("SYNTHETIC-SECRET jdbc:postgresql://private.example/secret password=hidden",scenario.sqlState);}
        ExistingDatabasePreflight.Connector connector(){return source->{opens++;events.add("connect");supplied=source;fault("connect");scenario.opened.run();return connection;};}
        ExistingDatabasePreflight.Result check(){return ExistingDatabasePreflight.check(scope,connector());}
        ExistingDatabasePreflight.Result observe(){return ExistingDatabasePreflight.observeContext(scope,connector());}
        ExistingDatabasePreflight.Result compatible(){return ExistingDatabasePreflight.observeCompatibleContext(scope,connector());}
        ResultSet trackedRows(List<Object[]> values)throws SQLException{var result=rows(values,scenario.uuidFailure);resultSets.add(result);return result;}
        List<Object[]> data(String key)throws Exception{
            return switch(key){
                case "identity"->List.<Object[]>of(new Object[]{scenario.actualDatabase,"42","123456789"});
                case "role"->{if(scenario.roleMissing)yield List.of();var row=new Object[]{false,false,false,false,false,false,false,scenario.setAllowed};if(scenario.unsafeRoleIndex>0)row[scenario.unsafeRoleIndex-1]=true;yield List.<Object[]>of(row);}
                case "app"->scenario.appMissing?List.of():List.<Object[]>of(new Object[]{true});
                case "columns"->columns(scenario);
                case "constraints"->List.of(new Object[]{"entity_schema","p","id","","","","",true,false,false},new Object[]{"entity_schema","u","local_number","","","","",true,false,false},
                    new Object[]{"entity_root_entry_point","p","id","","","","",true,false,false},new Object[]{"entity_root_entry_point","f","schema","app","entity_schema","id","a",true,false,false},
                    new Object[]{"entity_root_entry_point_file","p","entry_point_id,bundle_id,name","","","","",true,false,false},new Object[]{"entity_root_entry_point_file","f","entry_point_id","app","entity_root_entry_point","id","c",true,false,false});
                case "schemas"->{var result=new ArrayList<Object[]>();for(var row:scope.registrationPlan().expectedSchemas()){if(scenario.omitUnselected&&row.id().equals("demo_typeser"))continue;result.add(new Object[]{row.id(),scenario.unselectedMismatch&&row.id().equals("demo_typeser")?9:row.localNumber(),row.authOrigin()});}yield scenario.schemaRows.apply(result);}
                case "entries"->{var result=new ArrayList<Object[]>();for(var row:scope.registrationPlan().expectedEntries()){if(scenario.omitUnselected&&"demo_typeser".equals(row.schema()))continue;result.add(new Object[]{row.id(),(short)row.siteId(),row.schema(),row.requestMode(),scenario.unselectedDeleted&&row.id()==15320,null,row.origin()});}yield scenario.entryRows.apply(result);}
                case "namespaces"->scenario.namespaceRows.apply(scenario.selectedNamespaceMissing?List.of():scope.request().run().scope().configurations().stream().map(name->scenario.compatibility==null?new Object[]{name}:new Object[]{name,scenario.compatibility.namespace(name)}).toList());
                default->throw new AssertionError("Unexpected fixture key");
            };
        }
        void closed(boolean transaction){assertThat(opens).isEqualTo(1);assertThat(events.getLast()).isEqualTo("close");assertThat(events.contains("rollback")).isEqualTo(transaction);}
        void resourcesClosed()throws SQLException{for(var statement:statements)verify(statement).close();for(var result:resultSets)verify(result).close();}
    }
    private ResultSet rows(List<Object[]> values)throws SQLException{
        return rows(values,false);
    }
    private ResultSet rows(List<Object[]> values,boolean uuidFailure)throws SQLException{
        var cursor=new int[]{-1};var last=new Object[]{null};var result=mock(ResultSet.class);
        when(result.next()).thenAnswer(call->++cursor[0]<values.size());
        when(result.wasNull()).thenAnswer(call->last[0]==null);
        when(result.getString(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?null:last[0].toString();});
        when(result.getInt(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?0:((Number)last[0]).intValue();});
        when(result.getLong(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?0L:((Number)last[0]).longValue();});
        when(result.getShort(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?(short)0:((Number)last[0]).shortValue();});
        when(result.getBoolean(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]!=null&&(Boolean)last[0];});
        when(result.getObject(anyInt(),eq(UUID.class))).thenAnswer(call->{assertThat(call.getArgument(0,Integer.class)).isEqualTo(6);if(uuidFailure)throw new SQLException("SYNTHETIC-SECRET invalid UUID","22018");last[0]=values.get(cursor[0])[5];return last[0];});return result;
    }
    private List<Object[]> columns(Scenario scenario){
        // Independent catalog fixture for the columns declared by bootstrap/0100-app.sql.
        var definitions=List.of("entity_schema|id|1043|67|true","entity_schema|local_number|23|-1|true","entity_schema|auth_origin|1043|2052|false",
            "entity_root_entry_point|id|23|-1|true","entity_root_entry_point|site_id|21|-1|true","entity_root_entry_point|schema|1043|67|false","entity_root_entry_point|request_mode|1043|259|false","entity_root_entry_point|deleted|16|-1|true|false","entity_root_entry_point|secret|2950|-1|false","entity_root_entry_point|origin|1043|2052|false",
            "entity_root_entry_point_file|entry_point_id|23|-1|true","entity_root_entry_point_file|bundle_id|2950|-1|true","entity_root_entry_point_file|name|1043|2052|true","entity_root_entry_point_file|secret|16|-1|true","entity_root_entry_point_file|size|20|-1|true","entity_root_entry_point_file|sha256|1042|68|true","entity_root_entry_point_file|data|17|-1|true");
        var result=new ArrayList<Object[]>();for(var definition:definitions){var item=definition.split("\\|");if(scenario.appPartial&&item[0].equals("entity_root_entry_point_file"))continue;
            result.add(new Object[]{item[0],item[1],Integer.parseInt(item[2])+(scenario.appIncompatible&&item[1].equals("id")?1:0),Integer.parseInt(item[3]),Boolean.parseBoolean(item[4]),"r",false,false,"","",true,item.length==6?item[5]:null});}return result;
    }
    private String digest(Object value)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value instanceof byte[] bytes?bytes:new ObjectMapper().writeValueAsBytes(value)));}
    private Fixture fixture(Scenario scenario,List<String> actions,String url,String declaredHost,int declaredPort,String declaredName)throws Exception{
        return fixture(scenario,actions,url,declaredHost,declaredPort,declaredName,List.of("empty_template"));
    }
    private Fixture fixture(Scenario scenario,List<String> actions,String url,String declaredHost,int declaredPort,String declaredName,List<String> selectedConfigurations)throws Exception{
        var root=temporary.resolve("case-"+UUID.randomUUID());Files.createDirectory(root);Files.writeString(root.resolve("pom.xml"),"<project/>");
        Files.createDirectories(root.resolve("common-resources"));
        Files.copy(Path.of(System.getProperty("typeser.project-root")).resolve("common-resources/typeser-demo-apps.json"),root.resolve("common-resources/typeser-demo-apps.json"));Files.createDirectory(root.resolve("secrets"));
        var settings=Map.of("TYPESER_DATABASE_URL",url,"TYPESER_DATABASE_USER","synthetic-user","TYPESER_DATABASE_PASSWORD","SYNTHETIC-SECRET-password","TYPESER_DEPLOY_TOKEN","SYNTHETIC-SECRET-token");Files.writeString(root.resolve("secrets/dev-secrets.json"),new ObjectMapper().writeValueAsString(settings));
        var registry=ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));var configs=selectedConfigurations.stream().sorted().toList();
        var apps=registry.applications().entrySet().stream().filter(entry->configs.contains(entry.getValue().schema())).map(Map.Entry::getKey).sorted().toList();
        var scope=new LinkedHashMap<String,Object>();scope.put("format",1);scope.put("root",root.toString());scope.put("environment","dev");scope.put("registrySha256",digest(Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"))));scope.put("configurations",configs);scope.put("applications",apps);scope.put("scopeId",digest(scope));
        var run=new LinkedHashMap<String,Object>();run.put("format",1);run.put("kind","selected-runtime-scope");run.put("runId","11111111-1111-4111-8111-111111111111");run.put("scope",scope);
        if(declaredHost==null)run.put("database",null);else{var target=new LinkedHashMap<String,Object>();target.put("host",declaredHost);target.put("port",declaredPort);target.put("name",declaredName);run.put("database",target);}run.put("runScopeId",digest(run));
        var order=List.of("check","settings","build","bootstrap","start","first-publication");var selected=order.stream().filter(actions::contains).toList();
        var hashInput=new LinkedHashMap<String,Object>();hashInput.put("format",1);hashInput.put("kind","selected-runtime-action");hashInput.put("requestId","22222222-2222-4222-8222-222222222222");hashInput.put("runScopeId",run.get("runScopeId"));hashInput.put("actions",selected);
        var wire=new LinkedHashMap<String,Object>();wire.put("format",1);wire.put("kind","selected-runtime-action");wire.put("requestId",hashInput.get("requestId"));wire.put("run",run);wire.put("actions",selected);wire.put("actionId",digest(hashInput));
        return new Fixture(root,SelectedRuntimeScope.read(root,(String)run.get("runId"),new ObjectMapper().writeValueAsString(wire)),scenario);
    }
    private Fixture fixture(Scenario scenario)throws Exception{return fixture(scenario,List.of("check"),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev");}
    private Fixture contextFixture(Scenario scenario)throws Exception{return fixture(scenario,List.of("start"),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev");}
    private SelectedRuntimeContext bind(Fixture fixture,ExistingDatabasePreflight.ContextObserved observed)throws Exception{
        var environment=new org.springframework.mock.env.MockEnvironment();environment.setActiveProfiles("dev");var registry=ApplicationRegistry.parse(Files.readString(fixture.root.resolve("common-resources/typeser-demo-apps.json")));
        return SelectedRuntimeContext.bind(fixture.scope,environment,new SelectedRuntimeContext.Ingress(registry.select(environment).port(),"127.0.0.1",false),new SelectedRuntimeContext.DataIdentity(observed.core().target(),observed.core().settingsSha256()),observed.observation());
    }

    @Test void explicitDatabaseNameAgreesAcrossSelectedPlanJdbcAndObservedIdentity()throws Exception{
        for(var database:List.of("typeser","custom_name"))for(var configs:List.of(List.of("empty_template"),List.of("demo_typeser"),List.of("empty_template","demo_typeser"))){
            var scenario=new Scenario();scenario.actualDatabase=database;
            var f=fixture(scenario,List.of("check"),"jdbc:postgresql://localhost:5432/"+database,"localhost",5432,database,configs);
            var registryBefore=Files.readAllBytes(f.root.resolve("common-resources/typeser-demo-apps.json"));var result=f.check();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Observed.class);var observed=(ExistingDatabasePreflight.Observed)result;
            assertThat(f.scope.registrationPlan().database()).isEqualTo(database);assertThat(f.supplied.getDatabaseName()).isEqualTo(database);assertThat(observed.target()).isEqualTo(new ExistingDatabasePreflight.TargetIdentity(database,"42","123456789"));
            assertThat(observed.selectedSchemas()).containsExactlyElementsOf(configs.stream().sorted().toList());assertThat(f.scope.registrationPlan().expectedSchemas()).hasSize(2);assertThat(f.scope.registrationPlan().expectedEntries()).hasSize(10);
            assertThat(observed.diagnosticReadOnly()).isTrue();assertThat(observed.fullDdlSemanticsAttested()).isFalse();assertThat(observed.quickStartReady()).isFalse();assertThat(Files.readAllBytes(f.root.resolve("common-resources/typeser-demo-apps.json"))).isEqualTo(registryBefore);f.closed(true);f.resourcesClosed();
        }
    }

    @Test void customDatabaseStillRequiresMatchingUrlAndConnectedIdentity()throws Exception{
        var wrongUrl=fixture(new Scenario(),List.of("check"),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"custom_name");
        assertThat(wrongUrl.check().status().code()).isEqualTo("jdbc_url_unsupported");assertThat(wrongUrl.opens).isZero();verifyNoInteractions(wrongUrl.connection);
        var mismatch=new Scenario();var wrongIdentity=fixture(mismatch,List.of("check"),"jdbc:postgresql://localhost:5432/custom_name","localhost",5432,"custom_name");
        assertThat(wrongIdentity.check().status().code()).isEqualTo("database_target_mismatch");assertThat(wrongIdentity.events).doesNotContain("query:role");wrongIdentity.closed(true);
    }

    @Test void finiteCheck2AcceptsOnlyStartWhileDoctorRemainsASeparateAction()throws Exception{
        for(var action:List.of("start","check")){
            var f=fixture(new Scenario(),List.of(action),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev");
            var run=f.scope.request().run().runId();var probe="44444444-4444-4444-8444-444444444444";var build="33333333-3333-4333-8333-333333333333";var nonce="e".repeat(32);
            var buildDirectory=".local/launcher/runs/"+build;Files.createDirectories(f.root.resolve(buildDirectory+"/java-output"));
            var receiptPath=buildDirectory+"/selected-build-receipt.json";var artifactPath=buildDirectory+"/java-output/typeser-host.jar";
            // Parser-boundary fixtures only; no executable artifact or runtime admission is supplied.
            Files.writeString(f.root.resolve(receiptPath),"{}");Files.writeString(f.root.resolve(artifactPath),"synthetic artifact");
            var frame=new LinkedHashMap<String,Object>();frame.put("format",1);frame.put("kind","selected-target-probe");frame.put("root",f.root.toString());frame.put("runtimeRunId",run);frame.put("probeRequestId",probe);frame.put("nonce",nonce);frame.put("startRequest",f.scope.request());
            frame.put("build",Map.of("receiptPath",receiptPath,"receiptSha256",digest(Files.readAllBytes(f.root.resolve(receiptPath))),"buildRunId",build));frame.put("providerIdentity","a".repeat(64));frame.put("pinsetSha256","b".repeat(64));
            frame.put("artifact",Map.of("path",artifactPath,"sha256",digest(Files.readAllBytes(f.root.resolve(artifactPath)))));frame.put("fullInputs",Map.of("pom.xml",digest(Files.readAllBytes(f.root.resolve("pom.xml")))));frame.put("settingsSha256",LocalDevSettings.readSnapshot(f.root).sha256());
            var framePath=".local/launcher/runs/"+run+"/selected-probe-"+probe+".json";Files.createDirectories(f.root.resolve(framePath).getParent());var bytes=new ObjectMapper().writeValueAsBytes(frame);Files.write(f.root.resolve(framePath),bytes);
            var line="CHECK2\t"+run+"\t"+"d".repeat(64)+"\t"+framePath+"\t"+digest(bytes)+"\t"+nonce+"\n";
            var dispatch=new SelectedProcessInput.Dispatch(f.root,run);
            if(action.equals("start"))assertThat(SelectedProcessInput.read(dispatch,new java.io.ByteArrayInputStream(line.getBytes(java.nio.charset.StandardCharsets.UTF_8))).scope().request().actions()).containsExactly("start");
            else assertThatThrownBy(()->SelectedProcessInput.read(dispatch,new java.io.ByteArrayInputStream(line.getBytes(java.nio.charset.StandardCharsets.UTF_8)))).hasMessage("target_probe_input_refused").hasNoCause();
            assertThat(f.opens).isZero();verifyNoInteractions(f.connection);
        }
    }
    private List<Object[]> tombstones(List<Object[]> original,int count){
        var values=new ArrayList<>(original);while(values.size()<count)values.add(new Object[]{100000+values.size(),(short)128,null,"legacy-mode",true,null,null});return values;
    }
    private long logicalBytes(List<Object[]> values,boolean schemas){
        long bytes=0;for(var row:values){bytes+=64;for(var index:schemas?new int[]{0,2}:new int[]{2,3,6})if(row[index]!=null)bytes+=((String)row[index]).getBytes(java.nio.charset.StandardCharsets.UTF_8).length;}return bytes;
    }

    @Test void compatibleEntryUsesActualCoreSnapshotAndCleanupWithoutSecondConnection()throws Exception{
        var scenario=new Scenario();var f=contextFixture(scenario);scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));
        var result=f.compatible();assertThat(result).isInstanceOf(ExistingDatabasePreflight.CompatibleContextObserved.class);
        var observed=(ExistingDatabasePreflight.CompatibleContextObserved)result;
        assertThat(observed.compatibility().schemas()).hasSize(1);assertThat(observed.compatibility().schemas().getFirst().publication()).isEqualTo(new RuntimeCompatibility.Unpublished(scenario.compatibility.administrator));
        assertThat(observed.observation().registrations().entries()).hasSize(f.scope.registrationPlan().expectedEntries().size());
        assertThat(observed.core().fullDdlSemanticsAttested()).isFalse();assertThat(observed.core().quickStartReady()).isFalse();
        f.closed(true);f.resourcesClosed();scenario.compatibility.closed();assertThat(scenario.compatibility.executed).hasSize(8);assertThat(f.statements).hasSize(19);
        verify(f.connection,never()).commit();assertThat(f.events.indexOf("facts:original")).isLessThan(f.events.indexOf("set-read-only"));
    }
    @ParameterizedTest @ValueSource(strings={"rollback","close"})
    void compatibleCleanupFailureOverridesSemanticAndSuccessCandidates(String phase)throws Exception{
        for(boolean invalid:List.of(false,true)){
            var scenario=new Scenario();var f=contextFixture(scenario);scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));
            if(invalid)scenario.compatibility.administrator=new UUID(0,0);scenario.rollbackFailure=phase.equals("rollback");scenario.closeFailure=phase.equals("close");
            assertThat(f.compatible()).isInstanceOf(ExistingDatabasePreflight.Blocked.class).extracting(value->value.status().code()).isEqualTo("cleanup_unconfirmed");f.closed(true);
        }
    }
    @ParameterizedTest @ValueSource(strings={"settings","scope","time"})
    void compatibleCompletionRejectsChangesAfterItsLastQueryAndCleanup(String changed)throws Exception{
        var scenario=new Scenario();var f=contextFixture(scenario);scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));var clock=new AtomicLong();
        scenario.closed=()->{try{switch(changed){case "settings"->Files.writeString(f.root.resolve("secrets/dev-secrets.json")," ",StandardOpenOption.APPEND);case "scope"->Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json")," ",StandardOpenOption.APPEND);case "time"->clock.set(60_000_000_000L);default->throw new AssertionError(changed);}}catch(Exception error){throw new RuntimeException(error);}};
        var result=ExistingDatabasePreflight.observeCompatibleContext(f.scope,f.connector(),clock::get);assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);
        assertThat(result.status().code()).isEqualTo(switch(changed){case "settings"->"settings_changed";case "scope"->"scope_changed";default->"check_timeout";});f.closed(true);
    }
    @Test void compatibleWrongActionAndSqlFailureNeverAdmitOrExposeObservedDefinitions()throws Exception{
        var wrong=fixture(new Scenario());assertThat(ExistingDatabasePreflight.observeCompatibleContext(wrong.scope,wrong.connector()).status().code()).isEqualTo("context_start_request_required");assertThat(wrong.opens).isZero();
        var scenario=new Scenario();var f=contextFixture(scenario);scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));scenario.compatibility.failExecute="routines";
        var result=f.compatible();assertThat(result.status().code()).isEqualTo("database_query_failed");assertThat(result.toString()).doesNotContain("SYNTHETIC-PRIVATE");f.closed(true);
    }
    @Test void oneConnectionChecksOriginalTargetBeforeProtectedDiagnosticsAndAlwaysRollsBack()throws Exception{
        var f=fixture(new Scenario());var bytes=Files.readAllBytes(f.root.resolve("secrets/dev-secrets.json"));var result=f.check();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Observed.class);var observed=(ExistingDatabasePreflight.Observed)result;
        assertThat(observed.target()).isEqualTo(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"));assertThat(observed.originalTargetFacts().transactionReadOnly()).isFalse();assertThat(observed.diagnosticReadOnly()).isTrue();assertThat(observed.fullRegistrationSnapshotChecked()).isTrue();assertThat(observed.quickStartReady()).isFalse();assertThat(observed.fullDdlSemanticsAttested()).isFalse();
        assertThat(f.events.indexOf("facts:original")).isLessThan(f.events.indexOf("autoCommit:false"));assertThat(f.events.indexOf("set-read-only")).isLessThan(f.events.indexOf("facts:diagnostic"));assertThat(f.events.indexOf("facts:diagnostic")).isLessThan(f.events.indexOf("query:identity"));f.closed(true);
        assertThat(f.parameters.get("entries:1")).isEqualTo("4097");assertThat(f.parameters.get("schemas:1")).isEqualTo("100");assertThat(f.parameters.get("namespaces:2")).isEqualTo("100");
        for(var key:List.of("schemas","entries","namespaces"))assertThat(f.parameters.get(key+":fetchSize")).isEqualTo("64");
        assertThat(Files.readAllBytes(f.root.resolve("secrets/dev-secrets.json"))).isEqualTo(bytes);assertThat(Files.exists(f.root.resolve(".local"))).isFalse();
    }
    @Test void configuredDriverBoundaryHasOnePinnedPeerExplicitCredentialsAndTimeoutsWithoutOpeningIt()throws Exception{
        var f=fixture(new Scenario());assertThat(f.check().status().ok()).isTrue();var source=f.supplied;
        assertThat(source.getServerNames()).containsExactly("127.0.0.1");assertThat(source.getPortNumbers()).containsExactly(5432);assertThat(source.getDatabaseName()).isEqualTo("typeser_dev");
        assertThat(source.getLoginTimeout()).isEqualTo(10);assertThat(source.getConnectTimeout()).isEqualTo(10);assertThat(source.getSocketTimeout()).isEqualTo(10);assertThat(source.getQueryTimeout()).isEqualTo(5);assertThat(source.getCancelSignalTimeout()).isEqualTo(5);
        // The 42.7.10 legacy boolean getter tests presence, not the stored effective value.
        assertThat(source.getProperty(org.postgresql.PGProperty.LOAD_BALANCE_HOSTS)).isEqualTo("false");
        assertThat(source.getSslMode()).isEqualTo("prefer");assertThat(source.getSslCert()).isEmpty();assertThat(source.getSslKey()).isEmpty();assertThat(source.getJaasLogin()).as("jaasLogin must be explicitly false").isFalse();assertThat(source.getGssUseDefaultCreds()).as("gssUseDefaultCreds must be explicitly false").isFalse();assertThat(source.getGssEncMode()).isEqualTo("disable");
    }
    @ParameterizedTest @ValueSource(strings={"settings","build"}) void independentActionsReadNoSettingsAndOpenNoConnection(String action)throws Exception{
        var f=fixture(new Scenario(),List.of(action),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev");Files.writeString(f.root.resolve("secrets/dev-secrets.json"),"invalid SYNTHETIC-SECRET");
        assertThat(f.check()).isInstanceOf(ExistingDatabasePreflight.NotRequired.class);assertThat(f.opens).isZero();verifyNoInteractions(f.connection);
    }
    @ParameterizedTest @ValueSource(strings={"jdbc:postgresql://localhost/typeser_dev","jdbc:postgresql://localhost:5432/typeser_dev?user=other","jdbc:postgresql://localhost:5432/typeser_dev?socketTimeout=0","jdbc:postgresql://localhost:5432/typeser_dev?service=hidden","jdbc:postgresql://localhost:5432/typeser_dev?sslmode=require","jdbc:postgresql://user:password@localhost:5432/typeser_dev","jdbc:postgresql://localhost:5432,127.0.0.1:5433/typeser_dev","jdbc:postgresql://localhost:5432/%74ypeser_dev","jdbc:postgresql://remote.example:5432/typeser_dev","jdbc:postgresql://localhost:5432/typeser_dev#hidden"})
    void unsupportedEndpointCredentialsAndOptionsRefuseBeforeConnection(String url)throws Exception{
        var f=fixture(new Scenario(),List.of("check"),url,"localhost",5432,"typeser_dev");assertThat(f.check().status().code()).isEqualTo("jdbc_url_unsupported");assertThat(f.opens).isZero();verifyNoInteractions(f.connection);
    }
    @Test void targetSelectionAndJdbcMustAgreeBeforeAnyConnection()throws Exception{
        for(var value:List.of("host","port","database","missing")){
            var f=fixture(new Scenario(),List.of("check"),"jdbc:postgresql://localhost:5432/typeser_dev",value.equals("missing")?null:value.equals("host")?"127.0.0.1":"localhost",value.equals("port")?5433:5432,value.equals("database")?"other_dev":"typeser_dev");
            assertThat(f.check().status().code()).isEqualTo(value.equals("missing")?"database_selection_required":value.equals("database")?"jdbc_url_unsupported":"database_target_mismatch");assertThat(f.opens).isZero();verifyNoInteractions(f.connection);
        }
    }
    @ParameterizedTest @ValueSource(strings={"malformed","semantic"})
    void targetPhaseUsesTheScopeOwnerAndClassifiesRegistryDriftBeforeConnecting(String kind)throws Exception{
        var f=fixture(new Scenario());var settings=LocalDevSettings.readSnapshot(f.root).values();f.scope.assertCurrent();
        var registry=f.root.resolve("common-resources/typeser-demo-apps.json");
        if(kind.equals("malformed"))Files.writeString(registry,"{invalid");
        else{var document=(ObjectNode)new ObjectMapper().readTree(Files.readString(registry));((ObjectNode)document.get("environments").get("dev")).put("database","drifted_dev");Files.writeString(registry,new ObjectMapper().writeValueAsString(document));}
        // Invoke the pure target seam after the initial guard, without a production race hook.
        assertThatThrownBy(()->ExistingDatabasePreflight.connectionSource(f.scope,settings)).hasMessage("scope_changed");
        assertThat(f.check().status().code()).isEqualTo("scope_changed");assertThat(f.opens).isZero();verifyNoInteractions(f.connection);
    }
    @Test void literalIpv6IsExplicitAndNeverAFallback()throws Exception{
        var f=fixture(new Scenario(),List.of("check"),"jdbc:postgresql://[::1]:5432/typeser_dev","::1",5432,"typeser_dev");assertThat(f.check().status().ok()).isTrue();assertThat(f.supplied.getServerNames()).containsExactly("::1");
    }
    @Test void actualConnectedDatabaseMustMatchTheDeclaredTarget()throws Exception{
        var scenario=new Scenario();scenario.actualDatabase="other_dev";var f=fixture(scenario);assertThat(f.check().status().code()).isEqualTo("database_target_mismatch");assertThat(f.events).doesNotContain("query:role");f.closed(true);
    }
    @Test void freshConnectionGuardIsBeforeSqlAndTransactionMutation()throws Exception{
        var scenario=new Scenario();scenario.autoCommit=false;var f=fixture(scenario);assertThat(f.check().status().code()).isEqualTo("fresh_connection_required");assertThat(f.events).containsExactly("connect","close");f.closed(false);
    }
    @Test void originalReadonlyRecoveryAndVersionAreRefusedBeforeProtection()throws Exception{
        for(var kind:List.of("readonly","recovery","version")){
            var scenario=new Scenario();scenario.originalReadOnly=kind.equals("readonly");scenario.recovery=kind.equals("recovery");if(kind.equals("version"))scenario.version=179999;
            var f=fixture(scenario);assertThat(f.check().status().code()).isEqualTo(kind.equals("readonly")?"writable_target_required":kind.equals("recovery")?"primary_required":"postgresql_18_required");assertThat(f.events).doesNotContain("set-read-only","autoCommit:false","query:identity");f.closed(false);
        }
    }
    @Test void diagnosticReadonlyIsRequiredInsteadOfAssumedFromAJdbcHint()throws Exception{
        var scenario=new Scenario();scenario.protectedReadOnly=false;var f=fixture(scenario);assertThat(f.check().status().code()).isEqualTo("diagnostic_read_only_required");assertThat(f.events).doesNotContain("query:identity");f.closed(true);
    }
    @Test void missingUnsafeRoleAndSetPermissionAreBlockersWithoutRepair()throws Exception{
        for(int index=0;index<=8;index++){
            var scenario=new Scenario();scenario.roleMissing=index==0;scenario.unsafeRoleIndex=index<=7?index:0;scenario.setAllowed=index!=8;var f=fixture(scenario);
            assertThat(f.check().status().code()).isEqualTo(index==0?"runtime_role_required":index==8?"runtime_set_permission_required":"runtime_role_unsafe");assertThat(f.events).doesNotContain("query:app");f.closed(true);
        }
    }
    @Test void missingInfrastructureDiffersFromPartialOrIncompatibleExistingApp()throws Exception{
        for(var kind:List.of("missing","partial","incompatible")){
            var scenario=new Scenario();scenario.appMissing=kind.equals("missing");scenario.appPartial=kind.equals("partial");scenario.appIncompatible=kind.equals("incompatible");var f=fixture(scenario);var result=f.check();
            assertThat(result.status().code()).isEqualTo("infrastructure_"+kind);assertThat(result.status().nextAction()).isEqualTo(kind.equals("missing")?"bootstrap":null);assertThat(f.events).doesNotContain("query:schemas");f.closed(true);
        }
    }
    @Test void fullRegistrationSnapshotKeepsUnselectedMismatchAndDeletedChecks()throws Exception{
        for(var kind:List.of("mismatch","deleted")){
            var scenario=new Scenario();scenario.unselectedMismatch=kind.equals("mismatch");scenario.unselectedDeleted=kind.equals("deleted");var f=fixture(scenario);assertThat(f.check().status().code()).isEqualTo("registrations_mismatch");f.closed(true);
        }
        var scenario=new Scenario();scenario.omitUnselected=true;var f=fixture(scenario);assertThat(f.check().status().ok()).isTrue();f.closed(true);
    }
    @Test void missingSelectedSchemaSuggestsBootstrapButPerformsNone()throws Exception{
        var scenario=new Scenario();scenario.selectedNamespaceMissing=true;var f=fixture(scenario);var result=f.check();assertThat(result.status().code()).isEqualTo("selected_bootstrap_required");assertThat(result.status().nextAction()).isEqualTo("bootstrap");f.closed(true);
    }
    @ParameterizedTest @ValueSource(strings={"connect","target","read_only","identity","role","app","columns","constraints","schemas","entries","namespaces"})
    void driverFailuresAreSanitizedAndNeverRetried(String phase)throws Exception{
        var scenario=new Scenario();scenario.throwPhase=phase;var f=fixture(scenario);var result=f.check();var text=new ObjectMapper().writeValueAsString(result);
        assertThat(result.status().ok()).isFalse();assertThat(f.opens).isEqualTo(1);assertThat(text).doesNotContain("SYNTHETIC-SECRET","jdbc:","password=","private.example");assertThat(f.events.getLast()).isEqualTo(phase.equals("connect")?"connect":"close");
    }
    @Test void unknownAndNullSqlStateCannotEscapeOrCauseAPrivateMessage()throws Exception{
        for(var state:new String[]{null,"SYNTHETIC-SECRET","28P01","42501","57014"}){
            var scenario=new Scenario();scenario.throwPhase="identity";scenario.sqlState=state;var f=fixture(scenario);var result=f.check();assertThat(result.status().ok()).isFalse();assertThat(new ObjectMapper().writeValueAsString(result)).doesNotContain("SYNTHETIC-SECRET","jdbc:");f.closed(true);
        }
    }
    @Test void cleanupFailureCannotBeReportedAsASuccess()throws Exception{
        for(var kind:List.of("rollback","close")){
            var scenario=new Scenario();scenario.rollbackFailure=kind.equals("rollback");scenario.closeFailure=kind.equals("close");var f=fixture(scenario);assertThat(f.check().status().code()).isEqualTo("cleanup_unconfirmed");assertThat(f.events).contains("rollback","close");
        }
    }
    @Test void elapsedBudgetStopsDependentSqlWithoutSleepOrRetry()throws Exception{
        var time=new AtomicLong();var scenario=new Scenario();scenario.opened=()->time.set(60_000_000_001L);var f=fixture(scenario);
        var result=ExistingDatabasePreflight.check(f.scope,f.connector(),time::get);assertThat(result.status().code()).isEqualTo("check_timeout");assertThat(f.events).containsExactly("connect","close");
    }
    @ParameterizedTest @ValueSource(strings={"namespaces","rollback","close"})
    void completionBudgetIncludesTheLastQueryAndAllCleanup(String phase)throws Exception{
        var time=new AtomicLong();var scenario=new Scenario();Runnable expire=()->time.set(60_000_000_000L);
        scenario.queried=key->{if(phase.equals("namespaces")&&key.equals("namespaces"))expire.run();};
        if(phase.equals("rollback"))scenario.rolledBack=expire;if(phase.equals("close"))scenario.closed=expire;
        var f=fixture(scenario);var result=ExistingDatabasePreflight.check(f.scope,f.connector(),time::get);
        assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(result.status().code()).isEqualTo("check_timeout");assertThat(result.status().phase()).isEqualTo("completion");
        assertThat(f.events).contains("query:namespaces");f.closed(true);verify(f.connection).rollback();verify(f.connection).close();
    }
    @ParameterizedTest @ValueSource(strings={"rollback","close"})
    void cleanupFailureKeepsPrecedenceOverAnExpiredCompletionBudget(String phase)throws Exception{
        var time=new AtomicLong();var scenario=new Scenario();Runnable expire=()->time.set(60_000_000_000L);
        scenario.rollbackFailure=phase.equals("rollback");scenario.closeFailure=phase.equals("close");
        if(phase.equals("rollback"))scenario.rolledBack=expire;else scenario.closed=expire;
        var f=fixture(scenario);var result=ExistingDatabasePreflight.check(f.scope,f.connector(),time::get);
        assertThat(result.status().code()).isEqualTo("cleanup_unconfirmed");assertThat(result.status().phase()).isEqualTo("cleanup");
        f.closed(true);verify(f.connection).rollback();verify(f.connection).close();
    }
    @Test void settingsAndRegistryDriftAfterConnectionRefuseTheObservation()throws Exception{
        for(var kind:List.of("settings","scope")){
            var scenario=new Scenario();var f=fixture(scenario);scenario.opened=()->{try{var file=f.root.resolve(kind.equals("settings")?"secrets/dev-secrets.json":"common-resources/typeser-demo-apps.json");Files.writeString(file,Files.readString(file)+"\n");}catch(Exception error){throw new AssertionError(error);}};
            assertThat(f.check().status().code()).isEqualTo(kind.equals("settings")?"settings_changed":"scope_changed");f.closed(false);assertThat(f.events).containsExactly("connect","close");
        }
    }
    @Test void registryDriftDuringCatalogReadsPreservesTheAcceptedB1GuardClassification()throws Exception{
        var scenario=new Scenario();var f=fixture(scenario);
        scenario.queried=key->{if(key.equals("columns"))try{var file=f.root.resolve("common-resources/typeser-demo-apps.json");Files.writeString(file,Files.readString(file)+"\n");}catch(Exception error){throw new AssertionError(error);}};
        assertThat(f.check().status().code()).isEqualTo("scope_changed");assertThat(f.events).doesNotContain("query:schemas");f.closed(true);
    }
    @Test void registryDriftAfterEntriesReadReportsScopeChange()throws Exception{
        for(var cleanup:List.of("none","rollback","close")){
            var scenario=new Scenario();scenario.rollbackFailure=cleanup.equals("rollback");scenario.closeFailure=cleanup.equals("close");var f=fixture(scenario);
            scenario.queried=key->{if(key.equals("entries"))try{var file=f.root.resolve("common-resources/typeser-demo-apps.json");Files.writeString(file,Files.readString(file)+"\n");}catch(Exception error){throw new AssertionError(error);}};
            var result=f.check();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(result.status().ok()).isFalse();
            assertThat(result.status().code()).isEqualTo(cleanup.equals("none")?"scope_changed":"cleanup_unconfirmed");assertThat(result.status().phase()).isEqualTo(cleanup.equals("none")?"registrations":"cleanup");
            assertThat(f.events).contains("query:entries").doesNotContain("query:namespaces");f.closed(true);verify(f.connection).rollback();verify(f.connection).close();
        }
    }
    @Test void contextSuccessCapturesAllRowsUuidAndRealAProjectionAfterCleanup()throws Exception{
        var scenario=new Scenario();var bundle=UUID.randomUUID();scenario.entryRows=values->{var result=tombstones(values,values.size()+1);for(var row:result)if(row[0].equals(15220))row[5]=bundle;return result;};
        var f=contextFixture(scenario);var result=f.observe();assertThat(result).isInstanceOf(ExistingDatabasePreflight.ContextObserved.class);var observed=(ExistingDatabasePreflight.ContextObserved)result;
        assertThat(observed.core().status().ok()).isTrue();assertThat(observed.core().fullRegistrationSnapshotChecked()).isTrue();assertThat(observed.core().fullDdlSemanticsAttested()).isFalse();assertThat(observed.core().quickStartReady()).isFalse();
        assertThat(observed.core().target()).isEqualTo(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"));assertThat(observed.core().originalTargetFacts().transactionReadOnly()).isFalse();
        var raw=observed.observation().registrations();assertThat(raw.schemas()).hasSize(2);assertThat(raw.entries()).hasSize(11);assertThat(raw.entries().getLast().modeText()).isEqualTo("legacy-mode");assertThat(raw.entries().getLast().siteId()).isEqualTo((short)128);
        var context=bind(f,observed);assertThat(context.snapshot().entryPoints()).extracting(EntityRootEntryPoint::getId).containsExactly(0,15200,15210,15220);assertThat(context.registrations()).isEqualTo(raw);
        assertThat(context.snapshot().entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow().getSecret()).isEqualTo(bundle);assertThat(raw.entries().stream().filter(row->row.id()!=15220).map(SelectedRuntimeScope.EntryRow::bundle)).containsOnlyNulls();
        assertThat(f.events.indexOf("facts:original")).isLessThan(f.events.indexOf("autoCommit:false"));assertThat(f.events.indexOf("query:entries")).isLessThan(f.events.indexOf("query:namespaces"));assertThat(f.events.indexOf("rollback")).isLessThan(f.events.indexOf("close"));f.closed(true);f.resourcesClosed();
        var coreFixture=contextFixture(new Scenario());assertThat(coreFixture.check()).isInstanceOf(ExistingDatabasePreflight.Observed.class);coreFixture.closed(true);coreFixture.resourcesClosed();
        assertThatThrownBy(()->new ExistingDatabasePreflight.ContextObserved(observed.core(),null)).isInstanceOf(NullPointerException.class);
    }
    @ParameterizedTest @ValueSource(strings={"check","settings","build","bootstrap","first-publication"})
    void contextWrongActionRefusesBeforePrivateSettingsOrConnection(String action)throws Exception{
        var f=fixture(new Scenario(),List.of(action),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev");Files.writeString(f.root.resolve("secrets/dev-secrets.json"),"invalid SYNTHETIC-SECRET");
        var result=f.observe();assertThat(result.status().code()).isEqualTo("context_start_request_required");assertThat(result.status().phase()).isEqualTo("action");assertThat(f.opens).isZero();verifyNoInteractions(f.connection);
    }
    @ParameterizedTest @ValueSource(ints={64,65,99,100})
    void schemaCollectorDistinguishesUnknownRegistrationsFromOverflow(int count)throws Exception{
        var scenario=new Scenario();scenario.schemaRows=values->{var result=new ArrayList<>(values);while(result.size()<count)result.add(new Object[]{"extra_"+result.size(),result.size()+1,null});return result;};var f=contextFixture(scenario);var result=f.observe();
        assertThat(result.status().code()).isEqualTo(count<=99?"registrations_mismatch":"observation_limit_exceeded");assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(f.events).doesNotContain("query:namespaces");f.closed(true);f.resourcesClosed();
    }
    @ParameterizedTest @ValueSource(ints={4096,4097})
    void fullEntryCapIncludesUnknownDeletedRowsAndNeverTruncatesToSuccess(int count)throws Exception{
        var scenario=new Scenario();scenario.entryRows=values->tombstones(values,count);var f=contextFixture(scenario);var result=f.observe();
        if(count==4096){assertThat(result).isInstanceOf(ExistingDatabasePreflight.ContextObserved.class);var observed=(ExistingDatabasePreflight.ContextObserved)result;assertThat(observed.observation().registrations().entries()).hasSize(4096);assertThat(bind(f,observed).snapshot().entryPoints()).hasSize(4);}
        else{assertThat(result.status().code()).isEqualTo("observation_limit_exceeded");assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);}
        f.closed(true);f.resourcesClosed();
    }
    @ParameterizedTest @ValueSource(ints={9,10,99,100})
    void namespaceBoundaryIsSeparateFromSelectedNamespaceValidity(int count)throws Exception{
        var scenario=new Scenario();scenario.namespaceRows=values->{var result=new ArrayList<Object[]>();for(int i=0;i<count;i++)result.add(new Object[]{"extra_"+i});return result;};var f=contextFixture(scenario);
        assertThat(f.observe().status().code()).isEqualTo(count<=99?"selected_bootstrap_required":"observation_limit_exceeded");f.closed(true);f.resourcesClosed();
    }
    @ParameterizedTest @ValueSource(strings={"mode","origin"})
    void utf8CodePointFieldLimitsPreserveRawUnicodeAtTheBoundary(String field)throws Exception{
        for(var overflow:List.of(false,true)){
            var maximum=field.equals("mode")?255:2048;var text="😀".repeat(maximum+(overflow?1:0));var scenario=new Scenario();scenario.entryRows=values->{var rows=tombstones(values,values.size()+1);rows.getLast()[field.equals("mode")?3:6]=text;return rows;};var f=contextFixture(scenario);var result=f.observe();
            if(overflow)assertThat(result.status().code()).isEqualTo("observation_limit_exceeded");
            else{assertThat(result).isInstanceOf(ExistingDatabasePreflight.ContextObserved.class);var row=((ExistingDatabasePreflight.ContextObserved)result).observation().registrations().entries().getLast();assertThat(field.equals("mode")?row.modeText():row.origin()).isEqualTo(text);}
            f.closed(true);f.resourcesClosed();
        }
    }
    @Test void schemaAndFkFieldBoundaryIsNotRegistrationSuccess()throws Exception{
        for(var length:List.of(63,64))for(var field:List.of("schema","fk")){
            var text="x".repeat(length);var scenario=new Scenario();
            if(field.equals("schema"))scenario.schemaRows=values->List.<Object[]>of(new Object[]{text,1,null});
            else scenario.entryRows=values->{var rows=tombstones(values,values.size()+1);rows.getLast()[2]=text;return rows;};
            var f=contextFixture(scenario);assertThat(f.observe().status().code()).isEqualTo(length==63?"registrations_mismatch":"observation_limit_exceeded");f.closed(true);f.resourcesClosed();
        }
    }
    @Test void rawNullAndEmptyStringsRemainDifferentAndMalformedUtf16IsNotReplaced()throws Exception{
        for(var text:new String[]{null,""}){var scenario=new Scenario();scenario.entryRows=values->{var rows=tombstones(values,values.size()+1);rows.getLast()[3]=text;rows.getLast()[6]=text;return rows;};var f=contextFixture(scenario);var result=f.observe();assertThat(result).isInstanceOf(ExistingDatabasePreflight.ContextObserved.class);var row=((ExistingDatabasePreflight.ContextObserved)result).observation().registrations().entries().getLast();assertThat(row.modeText()).isEqualTo(text);assertThat(row.origin()).isEqualTo(text);f.closed(true);f.resourcesClosed();}
        var scenario=new Scenario();scenario.entryRows=values->{var rows=tombstones(values,values.size()+1);rows.getLast()[3]="\uD800";return rows;};var f=contextFixture(scenario);assertThat(f.observe().status().code()).isEqualTo("registrations_mismatch");f.closed(true);f.resourcesClosed();
    }
    @Test void logicalPayloadExactBoundaryAndOneByteOverflowUseSemanticallyValidTombstones()throws Exception{
        for(var overflow:List.of(false,true)){
            var scenario=new Scenario();var f=contextFixture(scenario);var schemasBytes=logicalBytes(f.data("schemas"),true);var target=4194304L+(overflow?1:0);
            scenario.entryRows=values->{var rows=tombstones(values,values.size()+2048);long remaining=target-schemasBytes-logicalBytes(rows,false);assertThat(remaining).isPositive();for(int i=values.size();i<rows.size();i++){var size=(int)Math.min(2048,remaining);rows.get(i)[6]="x".repeat(size);remaining-=size;}assertThat(remaining).isZero();return rows;};
            var result=f.observe();if(overflow)assertThat(result.status().code()).isEqualTo("observation_limit_exceeded");else{assertThat(result).isInstanceOf(ExistingDatabasePreflight.ContextObserved.class);assertThat(bind(f,(ExistingDatabasePreflight.ContextObserved)result).snapshot().entryPoints()).hasSize(4);}
            f.closed(true);f.resourcesClosed();
        }
        assertThat(ExistingDatabasePreflight.observationBytes(4194303,1,4194304)).isEqualTo(4194304);
        assertThatThrownBy(()->ExistingDatabasePreflight.observationBytes(Long.MAX_VALUE,1,Long.MAX_VALUE)).hasMessage("observation_limit_exceeded");
        assertThatThrownBy(()->ExistingDatabasePreflight.observationBytes(4194304,1,4194304)).hasMessage("observation_limit_exceeded");
    }
    @ParameterizedTest @ValueSource(strings={"schema-id","schema-number","entry-id","entry-site","entry-deleted","fk"})
    void jdbcMandatoryNullAndBrokenFkRefuseWithoutLegacyDefaults(String field)throws Exception{
        var scenario=new Scenario();
        if(field.startsWith("schema"))scenario.schemaRows=values->{var rows=new ArrayList<Object[]>();for(var value:values)rows.add(value.clone());rows.getFirst()[field.equals("schema-id")?0:1]=null;return rows;};
        else scenario.entryRows=values->{List<Object[]> rows=new ArrayList<>();for(var value:values)rows.add(value.clone());if(field.equals("fk")){rows=tombstones(rows,rows.size()+1);rows.getLast()[2]="missing";}else rows.getFirst()[field.equals("entry-id")?0:field.equals("entry-site")?1:4]=null;return rows;};
        var f=contextFixture(scenario);assertThat(f.observe().status().code()).isEqualTo("registrations_mismatch");assertThat(f.events).doesNotContain("query:namespaces");f.closed(true);f.resourcesClosed();
    }
    @Test void typedUuidDriverFailureIsSanitizedWithoutChangingItsMapping()throws Exception{
        var scenario=new Scenario();scenario.uuidFailure=true;var f=contextFixture(scenario);var result=f.observe();assertThat(result.status().code()).isEqualTo("database_query_failed");assertThat(new ObjectMapper().writeValueAsString(result)).doesNotContain("SYNTHETIC-SECRET");f.closed(true);f.resourcesClosed();
    }
    @Test void postCleanupInputGuardsApplyToBothSuccessVariants()throws Exception{
        for(var context:List.of(false,true))for(var kind:List.of("scope","settings")){
            var scenario=new Scenario();var f=contextFixture(scenario);scenario.closed=()->{try{var file=f.root.resolve(kind.equals("scope")?"common-resources/typeser-demo-apps.json":"secrets/dev-secrets.json");Files.writeString(file,Files.readString(file)+"\n");}catch(Exception error){throw new AssertionError(error);}};
            var result=context?f.observe():f.check();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(result.status().code()).isEqualTo(kind.equals("scope")?"scope_changed":"settings_changed");assertThat(result.status().phase()).isEqualTo("completion");f.closed(true);f.resourcesClosed();
        }
    }
    @Test void completionBudgetAndCleanupPriorityCoverBothSuccessVariants()throws Exception{
        for(var context:List.of(false,true))for(var cleanup:List.of("none","rollback","close")){
            var clock=new AtomicLong();var scenario=new Scenario();scenario.closed=()->clock.set(60000000000L);scenario.rollbackFailure=cleanup.equals("rollback");scenario.closeFailure=cleanup.equals("close");var f=contextFixture(scenario);
            var result=context?ExistingDatabasePreflight.observeContext(f.scope,f.connector(),clock::get):ExistingDatabasePreflight.check(f.scope,f.connector(),clock::get);
            assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(result.status().code()).isEqualTo(cleanup.equals("none")?"check_timeout":"cleanup_unconfirmed");assertThat(result.status().phase()).isEqualTo(cleanup.equals("none")?"completion":"cleanup");f.closed(true);f.resourcesClosed();
        }
    }
    @Test void contextEntriesDriftPreservesP004AndEveryCleanupSubcase()throws Exception{
        for(var cleanup:List.of("none","rollback","close")){
            var scenario=new Scenario();scenario.rollbackFailure=cleanup.equals("rollback");scenario.closeFailure=cleanup.equals("close");var f=contextFixture(scenario);
            scenario.queried=key->{if(key.equals("entries"))try{var file=f.root.resolve("common-resources/typeser-demo-apps.json");Files.writeString(file,Files.readString(file)+"\n");}catch(Exception error){throw new AssertionError(error);}};
            var result=f.observe();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(result.status().code()).isEqualTo(cleanup.equals("none")?"scope_changed":"cleanup_unconfirmed");assertThat(f.events).doesNotContain("query:namespaces");f.closed(true);f.resourcesClosed();
        }
    }
    @ParameterizedTest @ValueSource(strings={"connect","target","read_only","identity","role","app","columns","constraints","schemas","entries","namespaces"})
    void contextSqlFailuresNeverReturnCandidateOrRetry(String phase)throws Exception{
        var scenario=new Scenario();scenario.throwPhase=phase;var f=contextFixture(scenario);var result=f.observe();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);assertThat(result.status().ok()).isFalse();assertThat(f.opens).isEqualTo(1);assertThat(new ObjectMapper().writeValueAsString(result)).doesNotContain("SYNTHETIC-SECRET");if(!phase.equals("connect")){f.closed(!phase.equals("target"));f.resourcesClosed();}
    }

    @ParameterizedTest @ValueSource(strings={"connect","target","read_only","identity","role","app","columns","constraints","schemas","entries","namespaces"})
    void missingDatabaseSqlStateIsConnectOnlyAndQueryCodesRemainExact(String phase)throws Exception{
        var scenario=new Scenario();scenario.throwPhase=phase;scenario.sqlState="3D000";var f=fixture(scenario);
        var result=f.check();assertThat(result).isInstanceOf(ExistingDatabasePreflight.Blocked.class);
        var blocked=(ExistingDatabasePreflight.Blocked)result;
        assertThat(blocked.status().code()).isEqualTo(phase.equals("connect")?"database_missing":"database_query_failed");
        assertThat(blocked.sqlState()).isEqualTo("3D000");
        assertThat(new ObjectMapper().writeValueAsString(blocked)).doesNotContain("SYNTHETIC-SECRET","jdbc:","password");
        assertThat(f.opens).isEqualTo(1);
        if(phase.equals("connect"))assertThat(blocked.status().nextAction()).isNull();
        else{f.closed(!phase.equals("target"));f.resourcesClosed();}
    }
    @Test void capturedCheckUsesTheOneSnapshotAndRejectsDriftBeforeConnection()throws Exception{
        var f=fixture(new Scenario());var snapshot=LocalDevSettings.readSnapshot(f.root);
        var captured=ExistingDatabasePreflight.capture(f.scope,snapshot);
        var observed=ExistingDatabasePreflight.check(f.scope,captured,f.connector());
        assertThat(observed).isInstanceOf(ExistingDatabasePreflight.Observed.class);
        assertThat(((ExistingDatabasePreflight.Observed)observed).settingsSha256()).isEqualTo(snapshot.sha256());
        assertThat(f.supplied.getUser()).isEqualTo(snapshot.values().get("TYPESER_DATABASE_USER"));
        assertThat(f.supplied.getPassword()).isEqualTo(snapshot.values().get("TYPESER_DATABASE_PASSWORD"));f.closed(true);f.resourcesClosed();
        var other=fixture(new Scenario());var prior=LocalDevSettings.readSnapshot(other.root);
        var transport=ExistingDatabasePreflight.capture(other.scope,prior);
        var changed=new LinkedHashMap<>(prior.values());changed.put("TYPESER_DATABASE_USER","other-user");changed.put("TYPESER_DATABASE_PASSWORD","other-secret");
        Files.writeString(other.root.resolve("secrets/dev-secrets.json"),new ObjectMapper().writeValueAsString(changed));
        var refused=ExistingDatabasePreflight.check(other.scope,transport,other.connector());
        assertThat(refused.status().code()).isEqualTo("settings_changed");assertThat(other.opens).isZero();verifyNoInteractions(other.connection);
    }
    @Test void capturedTransportCannotCrossSelectedScope()throws Exception{
        var first=fixture(new Scenario());var second=fixture(new Scenario());
        var captured=ExistingDatabasePreflight.capture(first.scope,LocalDevSettings.readSnapshot(first.root));
        assertThat(ExistingDatabasePreflight.check(second.scope,captured,second.connector()).status().code()).isEqualTo("scope_changed");
        assertThat(first.opens).isZero();assertThat(second.opens).isZero();verifyNoInteractions(first.connection,second.connection);
    }

    private Fixture bootstrapFixture(Scenario scenario,List<String> configurations)throws Exception{
        if(scenario.compatibility==null)scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(configurations.stream().sorted().toList());
        return fixture(scenario,List.of("bootstrap"),"jdbc:postgresql://localhost:5432/typeser_dev","localhost",5432,"typeser_dev",configurations);
    }
    private ExistingDatabasePreflight.BootstrapObservation bootstrap(Fixture fixture){
        var transport=ExistingDatabasePreflight.capture(fixture.scope,LocalDevSettings.readSnapshot(fixture.root));
        return ExistingDatabasePreflight.inspectBootstrap(fixture.scope,transport,fixture.connector(),()->{});
    }
    @Test void bootstrapObservationMissingAppIsDataAndReadOnlyWithoutRuntimeAdmission()throws Exception{
        var scenario=new Scenario();scenario.appMissing=true;scenario.selectedNamespaceMissing=true;
        var f=bootstrapFixture(scenario,List.of("empty_template","demo_typeser"));var observed=bootstrap(f);
        assertThat(observed.appMissing()).isTrue();assertThat(observed.existingSchemas()).isEmpty();
        assertThat(observed.missingSchemas()).containsExactly("demo_typeser","empty_template");assertThat(observed.registrationReadiness().ready()).isFalse();
        assertThat(observed.target()).isEqualTo(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"));
        assertThat(observed).isNotInstanceOf(ExistingDatabasePreflight.Result.class);
        assertThat(f.events).doesNotContain("query:schemas","query:entries");verify(f.connection,never()).commit();f.closed(true);f.resourcesClosed();
    }
    @Test void bootstrapExistingRegisteredCompatibleSchemaCanAddOnlyMissingEntries()throws Exception{
        var scenario=new Scenario();scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));
        scenario.entryRows=rows->rows.stream().filter(row->!"empty_template".equals(row[2])).toList();
        var f=bootstrapFixture(scenario,List.of("empty_template"));var observed=bootstrap(f);
        assertThat(observed.appMissing()).isFalse();assertThat(observed.existingSchemas()).containsExactly("empty_template");assertThat(observed.missingSchemas()).isEmpty();
        assertThat(observed.registrationReadiness().missingSchemaIds()).isEmpty();assertThat(observed.registrationReadiness().missingEntryIds()).isNotEmpty();
        verify(f.connection,never()).commit();f.closed(true);f.resourcesClosed();
    }
    @Test void compatibleExistingNamespaceWithoutItsSchemaRegistrationIsNotAdopted()throws Exception{
        // Positive control: the same independently defined runtime catalog is compatible when registered.
        var positiveScenario=new Scenario();positiveScenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));
        var positive=bootstrapFixture(positiveScenario,List.of("empty_template"));assertThat(bootstrap(positive).existingSchemas()).containsExactly("empty_template");positive.closed(true);
        var scenario=new Scenario();scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));
        scenario.schemaRows=rows->rows.stream().filter(row->!"empty_template".equals(row[0])).toList();
        scenario.entryRows=rows->rows.stream().filter(row->!"empty_template".equals(row[2])).toList();
        var f=bootstrapFixture(scenario,List.of("empty_template"));
        assertThatThrownBy(()->bootstrap(f)).hasMessage("bootstrap_schema_unregistered").hasNoCause();
        verify(f.connection,never()).commit();f.closed(true);f.resourcesClosed();
    }
    @Test void registeredSchemaWithMissingNamespaceRemainsAnAllowedBootstrapContinuation()throws Exception{
        var scenario=new Scenario();scenario.selectedNamespaceMissing=true;
        var f=bootstrapFixture(scenario,List.of("empty_template"));var observed=bootstrap(f);
        assertThat(observed.appMissing()).isFalse();assertThat(observed.registrationReadiness().ready()).isTrue();
        assertThat(observed.existingSchemas()).isEmpty();assertThat(observed.missingSchemas()).containsExactly("empty_template");f.closed(true);f.resourcesClosed();
    }
    @ParameterizedTest @ValueSource(strings={"partial","incompatible","unselected","namespace-without-app","runtime"})
    void bootstrapRefusesExistingIncompatibleStateBeforeAnyWrite(String kind)throws Exception{
        var scenario=new Scenario();scenario.selectedNamespaceMissing=true;
        switch(kind){
            case "partial"->scenario.appPartial=true;case "incompatible"->scenario.appIncompatible=true;
            case "unselected"->scenario.unselectedMismatch=true;
            case "namespace-without-app"->{scenario.appMissing=true;scenario.selectedNamespaceMissing=false;scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));}
            case "runtime"->{scenario.selectedNamespaceMissing=false;scenario.compatibility=new RuntimeCompatibilityTests.CatalogFixture(List.of("empty_template"));scenario.compatibility.administrator=new java.util.UUID(0,0);}
        }
        var f=bootstrapFixture(scenario,List.of("empty_template"));
        assertThatThrownBy(()->bootstrap(f)).isInstanceOf(ExistingDatabasePreflight.Refusal.class);
        verify(f.connection,never()).commit();f.closed(true);f.resourcesClosed();
    }
    @ParameterizedTest @ValueSource(strings={"rollback","close"})
    void bootstrapObservationCleanupFailureHasPriorityOverCompletionSourceDrift(String kind)throws Exception{
        var scenario=new Scenario();scenario.appMissing=true;scenario.selectedNamespaceMissing=true;
        scenario.rollbackFailure=kind.equals("rollback");scenario.closeFailure=kind.equals("close");var f=bootstrapFixture(scenario,List.of("empty_template"));
        scenario.closed=()->{try{Files.writeString(f.root.resolve("secrets/dev-secrets.json")," ");}catch(Exception error){throw new AssertionError(error);}};
        assertThatThrownBy(()->bootstrap(f)).hasMessage("cleanup_unconfirmed").hasNoCause();f.closed(true);
    }
    @Test void bootstrapTransportIdentityAndActionChecksDoNotBroadenOldReaders()throws Exception{
        var wrong=fixture(new Scenario());var captured=ExistingDatabasePreflight.capture(wrong.scope,LocalDevSettings.readSnapshot(wrong.root));
        assertThatThrownBy(()->ExistingDatabasePreflight.inspectBootstrap(wrong.scope,captured,wrong.connector(),()->{})).hasMessage("bootstrap_action_required");
        assertThat(wrong.opens).isZero();
        var first=bootstrapFixture(new Scenario(),List.of("empty_template"));var second=bootstrapFixture(new Scenario(),List.of("empty_template"));
        var transport=ExistingDatabasePreflight.capture(first.scope,LocalDevSettings.readSnapshot(first.root));
        assertThatThrownBy(()->ExistingDatabasePreflight.inspectBootstrap(second.scope,transport,second.connector(),()->{})).hasMessage("scope_changed");
        assertThat(second.opens).isZero();
    }
    @Test void bootstrapWriteGuardUsesFreshWritableIdentityWithoutTransactionMutation()throws Exception{
        var f=bootstrapFixture(new Scenario(),List.of("empty_template"));var snapshot=LocalDevSettings.readSnapshot(f.root);
        var transport=ExistingDatabasePreflight.capture(f.scope,snapshot);
        var source=transport.runtimeSource();assertThat(source.getLoginTimeout()).isEqualTo(30);assertThat(source.getSocketTimeout()).isZero();assertThat(source.getQueryTimeout()).isZero();
        assertThat(source.getOptions()).isEqualTo("-c typeser.environment=dev -c typeser.mcp_enabled=true");
        assertThat(transport.diagnosticSource().getOptions()).isNull();
        Files.writeString(f.root.resolve("package.json"), "{\"name\":\"fixture\",\"typeser\":{\"mcp\":false}}\n");
        var disabledTransport=ExistingDatabasePreflight.capture(f.scope,snapshot);
        assertThat(disabledTransport.runtimeSource().getOptions()).isEqualTo("-c typeser.environment=dev -c typeser.mcp_enabled=false");
        assertThat(ExistingDatabasePreflight.capture(f.scope,snapshot,true).runtimeSource().getOptions()).isEqualTo("-c typeser.environment=dev -c typeser.mcp_enabled=true");
        assertThat(transport.diagnosticSource().getSocketTimeout()).isEqualTo(10);assertThat(transport.diagnosticSource().getQueryTimeout()).isEqualTo(5);
        ExistingDatabasePreflight.verifyBootstrapConnection(f.scope,transport,f.connection,
                new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"),()->{});
        verify(f.connection,never()).setAutoCommit(anyBoolean());verify(f.connection,never()).commit();verify(f.connection,never()).rollback();verify(f.connection,never()).close();
    }
    @Test void owningReaderProvidesOneByteSnapshotWithoutChangingItsContract()throws Exception{
        var f=fixture(new Scenario());var snapshot=LocalDevSettings.readSnapshot(f.root);assertThat(snapshot.values()).isEqualTo(LocalDevSettings.read(f.root));assertThat(snapshot.sha256()).isEqualTo(digest(Files.readAllBytes(f.root.resolve("secrets/dev-secrets.json"))));
        assertThat(snapshot.toString()).isEqualTo("LocalDevSettings.Snapshot[redacted]");assertThatThrownBy(()->snapshot.values().put("extra","value")).isInstanceOf(UnsupportedOperationException.class);
        assertThat(Arrays.stream(ExistingDatabasePreflight.class.getDeclaredFields()).anyMatch(field->java.lang.reflect.Modifier.isStatic(field.getModifiers()))).isFalse();
    }
}
