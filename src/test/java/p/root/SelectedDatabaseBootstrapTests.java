package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.boot.SpringApplication;
import org.springframework.test.util.ReflectionTestUtils;
import p.App;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Independent synthetic files and JDBC/owner doubles only. Never opens a real connection. */
class SelectedDatabaseBootstrapTests {
    @TempDir Path temporary;
    final class Fixture {
        final SelectedDatabaseDoctorTests owner;
        final SelectedDatabaseDoctorTests.Fixture peer;
        final Path root,frameFile;
        final ObjectNode frame;
        Fixture()throws Exception{this(List.of("empty_template"));}
        Fixture(List<String> configurations)throws Exception{
            owner=new SelectedDatabaseDoctorTests();owner.temporary=temporary;peer=owner.new Fixture(configurations);root=peer.root;
            peer.actions(List.of("bootstrap"));frame=peer.frame.deepCopy();
            frame.put("kind","selected-database-bootstrap");frame.set("bootstrapRequest",frame.remove("checkRequest"));
            frameFile=root.resolve(".local/launcher/runs/"+peer.scope.request().run().runId()+"/selected-bootstrap-"+peer.request+".json");
            sql("src/sql/bootstrap/0100-app.sql","BEGIN;\nSELECT synthetic-app;\nCOMMIT;\n");
            sql("src/sql/bootstrap/0300-configuration.sql","SELECT synthetic-bootstrap");
            sql("src/sql/runtime/0200-synthetic.sql","SELECT synthetic-runtime");
            sql("src/sql/bootstrap/0400-configuration-admin.sql","SELECT synthetic-administrator");
            save();
        }
        void sql(String path,String value)throws Exception{
            Files.createDirectories(root.resolve(path).getParent());Files.writeString(root.resolve(path),value);
            ((ObjectNode)frame.get("fullInputs")).put(path,hash(Files.readAllBytes(root.resolve(path))));
        }
        void save()throws Exception{Files.write(frameFile,new ObjectMapper().writeValueAsBytes(frame));}
        String header()throws Exception{return "BOOTSTRAP1\t"+peer.scope.request().run().runId()+"\t"+peer.request+"\t"+
                root.relativize(frameFile).toString().replace('\\','/')+"\t"+hash(Files.readAllBytes(frameFile))+"\t"+"a".repeat(32)+"\n";}
        SelectedBootstrapInput.Dispatch dispatch(){return new SelectedBootstrapInput.Dispatch(root,peer.scope.request().run().runId());}
        SelectedBootstrapInput.Input read(String header){return SelectedBootstrapInput.read(dispatch(),new ByteArrayInputStream(header.getBytes(StandardCharsets.UTF_8)));}
        SelectedBootstrapInput.Input input()throws Exception{return read(header());}
        Properties properties(){var props=peer.properties();props.setProperty("typeser.launcher.entry","database-bootstrap1");return props;}
        void actions(List<String> actions)throws Exception{
            var request=(ObjectNode)frame.get("bootstrapRequest");request.set("actions",new ObjectMapper().valueToTree(actions));
            var identity=new LinkedHashMap<String,Object>();identity.put("format",1);identity.put("kind","selected-runtime-action");
            identity.put("requestId",request.get("requestId").textValue());identity.put("runScopeId",request.get("run").get("runScopeId").textValue());identity.put("actions",actions);
            request.put("actionId",hash(new ObjectMapper().writeValueAsBytes(identity)));save();
        }
    }
    String hash(byte[] bytes)throws Exception{return SelectedBootstrapInput.digest(bytes);}
    void positive(Fixture f)throws Exception{assertThat(f.input().scope().request().actions()).containsExactly("bootstrap");}
    ResultSet rows(List<Object[]> values)throws Exception{
        var result=mock(ResultSet.class);var index=new int[]{-1};var last=new Object[]{null};
        when(result.next()).thenAnswer(call->++index[0]<values.size());when(result.wasNull()).thenAnswer(call->last[0]==null);
        when(result.getString(anyInt())).thenAnswer(call->{last[0]=values.get(index[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?null:last[0].toString();});
        when(result.getInt(anyInt())).thenAnswer(call->{last[0]=values.get(index[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?0:((Number)last[0]).intValue();});
        when(result.getBoolean(anyInt())).thenAnswer(call->{last[0]=values.get(index[0])[call.getArgument(0,Integer.class)-1];return last[0]!=null&&(Boolean)last[0];});
        return result;
    }
    final class Writes {
        final List<String> events=new ArrayList<>(),payloads=new ArrayList<>();
        final List<PGSimpleDataSource> supplied=new ArrayList<>();
        final List<Connection> connections=new ArrayList<>();
        String fail="",race="";Runnable appExecuted=()->{};
        Connection open(PGSimpleDataSource source)throws SQLException{
            try{
                assertThat(source.getLoginTimeout()).isEqualTo(30);assertThat(source.getSocketTimeout()).isZero();assertThat(source.getQueryTimeout()).isZero();
                supplied.add(source);var connection=mock(Connection.class);connections.add(connection);var auto=new boolean[]{true};var schema=new String[]{null};var registration=new boolean[]{false};
                when(connection.getAutoCommit()).thenAnswer(call->auto[0]);doAnswer(call->{auto[0]=call.getArgument(0);events.add("auto:"+auto[0]);return null;}).when(connection).setAutoCommit(anyBoolean());
                doAnswer(call->{events.add("commit:"+(schema[0]==null?registration[0]?"registrations":"app":schema[0]));if(fail.equals("commit"))throw new SQLException("SYNTHETIC-SECRET","08006");return null;}).when(connection).commit();
                doAnswer(call->{events.add("rollback");return null;}).when(connection).rollback();
                doAnswer(call->{events.add("close");if(fail.equals("close"))throw new SQLException("SYNTHETIC-SECRET","08006");return null;}).when(connection).close();
                when(connection.createStatement()).thenAnswer(call->{
                    var statement=mock(Statement.class);
                    when(statement.executeQuery(anyString())).thenAnswer(value->rows(List.<Object[]>of(new Object[]{180000,false,false})));
                    when(statement.execute(anyString())).thenAnswer(value->{
                        var sql=value.getArgument(0,String.class);events.add(sql);
                        if(sql.contains("synthetic-app")){assertThat(auto[0]).isTrue();appExecuted.run();if(fail.equals("app"))throw new SQLException("SYNTHETIC-SECRET","08006");}
                        if(sql.startsWith("-- Input")){registration[0]=true;if(fail.equals("registrations"))throw new SQLException("SYNTHETIC-SECRET","08006");}
                        if(sql.equals("SELECT synthetic-bootstrap")&&fail.equals("schemas"))throw new SQLException("SYNTHETIC-SECRET","08006");
                        return false;
                    });return statement;
                });
                when(connection.prepareStatement(anyString())).thenAnswer(call->{
                    var sql=call.getArgument(0,String.class);var statement=mock(PreparedStatement.class);var parameter=new String[]{null};
                    doAnswer(value->{parameter[0]=value.getArgument(1);if(sql.startsWith("INSERT INTO"))payloads.add(parameter[0]);return null;}).when(statement).setString(anyInt(),anyString());
                    when(statement.execute()).thenAnswer(value->{events.add(sql);if(sql.contains("set_config"))schema[0]=parameter[0];return false;});
                    when(statement.executeQuery()).thenAnswer(value->{
                        if(sql.contains("pg_control_system"))return rows(List.<Object[]>of(new Object[]{"typeser_dev","42","123456789"}));
                        if(sql.contains("pg_roles"))return rows(List.<Object[]>of(new Object[]{false,false,false,false,false,false,false,true}));
                        if(sql.equals("SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = ?"))return rows(parameter[0].equals(race)?List.<Object[]>of(new Object[]{1}):List.of());
                        throw new AssertionError("Unexpected selected write query");
                    });return statement;
                });
                return connection;
            }catch(SQLException error){throw error;}catch(Exception error){throw new SQLException("synthetic_fixture_failed");}
        }
    }
    ExistingDatabasePreflight.BootstrapObservation observation(SelectedBootstrapInput.Input input,boolean existing){
        var scope=input.scope();var configs=scope.request().run().scope().configurations();var plan=scope.registrationPlan();
        return new ExistingDatabasePreflight.BootstrapObservation(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"),
                new PgRuntimeInstaller.ServerFacts(180000,false,false),!existing,existing?configs:List.of(),existing?List.of():configs,
                new SelectedRuntimeScope.Readiness(existing?List.of():plan.requiredSchemaIds(),existing?List.of():plan.requiredEntryIds()),input.settingsSha256());
    }
    SelectedDatabaseBootstrap.Result execute(Fixture f,SelectedBootstrapInput.Input input,Writes writes,boolean existing)throws Exception{
        var count=new AtomicInteger();
        try(var preflight=mockStatic(ExistingDatabasePreflight.class,invocation->{
            if(invocation.getMethod().getName().equals("inspectBootstrap")&&invocation.getArguments().length==4){
                assertThat(invocation.getArgument(0,Object.class)).isSameAs(input.scope());count.incrementAndGet();
                return observation(input,existing||count.get()>1);
            }return invocation.callRealMethod();
        });var runtime=mockStatic(PgRuntimeInstaller.class,invocation->{
            if(invocation.getMethod().getName().equals("install")&&invocation.getArguments().length==2){
                var connection=invocation.getArgument(0,Connection.class);
                @SuppressWarnings("unchecked") var scripts=(List<PgRuntimeInstaller.SqlScript>)invocation.getArgument(1);
                for(var script:scripts)try(var statement=connection.createStatement()){statement.execute(script.sql());}
                return null;
            }return invocation.callRealMethod();
        })){
            return SelectedDatabaseBootstrap.inspect(input,writes::open);
        }
    }
    void noReady(SelectedDatabaseBootstrap.Result result)throws Exception{
        assertThat(result.runtimeStarted()).isFalse();assertThat(result.quickStartReady()).isFalse();
        assertThat(new ObjectMapper().writeValueAsString(result)).doesNotContain("SYNTHETIC-SECRET","password","jdbc:","fullInputs");
        assertThat(result.toString()).isEqualTo("SelectedDatabaseBootstrap.Result[redacted]");
    }

    @Test void exactBootstrapDispatchRunsBeforeSpringAndLeavesOtherEntriesAlone()throws Exception{
        var f=new Fixture();positive(f);var calls=new AtomicInteger();
        assertThat(App.databaseBootstrapEntry(new String[]{"--spring.profiles.active=dev"},f.properties(),f.root,System.in,System.out,
                (dispatch,input,output)->{assertThat(dispatch).isEqualTo(f.dispatch());calls.incrementAndGet();})).isTrue();assertThat(calls).hasValue(1);
        assertThat(App.databaseBootstrapEntry(new String[]{},new Properties(),f.root,System.in,System.out,(a,b,c)->{throw new AssertionError();})).isFalse();
        var original=System.getProperties();var props=new Properties();props.putAll(original);props.putAll(f.properties());
        try(var spring=mockConstruction(SpringApplication.class);var bootstrap=mockStatic(SelectedDatabaseBootstrap.class);
            var doctor=mockStatic(SelectedDatabaseDoctor.class);var target=mockStatic(SelectedTargetProbe.class)){
            System.setProperties(props);App.main(new String[]{"--spring.profiles.active=dev"});
            assertThat(spring.constructed()).isEmpty();bootstrap.verify(()->SelectedDatabaseBootstrap.run(any(),same(System.in),same(System.out)));
            doctor.verifyNoInteractions();target.verifyNoInteractions();
        }finally{System.setProperties(original);}
    }
    @ParameterizedTest @ValueSource(strings={"args","root","profile","override","managed","hikari","server"})
    void bootstrapDispatchRejectsOverridesBeforeRunner(String kind)throws Exception{
        var f=new Fixture();positive(f);var props=f.properties();var args=new String[]{"--spring.profiles.active=dev"};
        switch(kind){
            case "args"->args=new String[]{"--spring.profiles.active=dev","--server.port=9999"};
            case "root"->props.setProperty("typeser.project-root",temporary.toString());
            case "profile"->props.setProperty("spring.profiles.active","prod");case "override"->props.setProperty("typeser.launcher.other","SYNTHETIC-SECRET");
            case "managed"->props.setProperty("typeser.launcher.managed","false");case "hikari"->props.setProperty("hikaricp.configurationFile","SYNTHETIC-SECRET");
            case "server"->props.setProperty("server.port","9999");
        }
        var actual=args;assertThatThrownBy(()->App.databaseBootstrapEntry(actual,props,f.root,System.in,System.out,(a,b,c)->{throw new AssertionError();}))
                .hasMessage("database_bootstrap_input_refused").hasNoCause();
    }
    @Test void freshBootstrapUsesExistingOwnersFullInputAndIndependentTransactionsForSelectedSets()throws Exception{
        for(var configurations:List.of(List.of("empty_template"),List.of("demo_typeser"),List.of("empty_template","demo_typeser"))){
            var f=new Fixture(configurations);positive(f);var input=f.input();var writes=new Writes();var result=execute(f,input,writes,false);noReady(result);
            assertThat(result.status()).isEqualTo("ok");assertThat(result.code()).isEqualTo("bootstrap_completed");assertThat(result.confirmedStages()).containsExactly("app_created","registrations_completed","schemas_completed");
            assertThat(writes.connections).hasSize(2+configurations.size());assertThat(writes.events.stream().filter(sql->sql.contains("SELECT synthetic-app")).count()).isEqualTo(1);
            assertThat(writes.events.stream().filter(sql->sql.equals("SELECT synthetic-administrator")).count()).isEqualTo(configurations.size());
            assertThat(writes.events.indexOf("SELECT synthetic-bootstrap")).isLessThan(writes.events.indexOf("SELECT synthetic-runtime"));
            assertThat(writes.events.indexOf("SELECT synthetic-runtime")).isLessThan(writes.events.indexOf("SELECT synthetic-administrator"));
            verify(writes.connections.getFirst(),never()).setAutoCommit(anyBoolean());verify(writes.connections.getFirst(),never()).commit();verify(writes.connections.getFirst(),never()).rollback();
            for(var connection:writes.connections)verify(connection).close();
            assertThat(writes.payloads).hasSize(1);var payload=new ObjectMapper().readTree(writes.payloads.getFirst());
            assertThat(payload.get("expectedSchemas").size()).isEqualTo(2);assertThat(payload.get("requiredSchemaIds").size()).isEqualTo(configurations.size());
            assertThat(payload.get("permittedInsertSchemaIds").size()).isEqualTo(configurations.size());
        }
    }
    @Test void compatibleExistingBootstrapDoesNotReinstallSeedOrOpenWriteConnections()throws Exception{
        var f=new Fixture();positive(f);var writes=new Writes();var result=execute(f,f.input(),writes,true);
        assertThat(result.status()).isEqualTo("ok");assertThat(result.confirmedStages()).containsExactly("app_existing","registrations_existing","schemas_existing");
        assertThat(writes.connections).isEmpty();assertThat(writes.payloads).isEmpty();noReady(result);
    }
    @Test void writeFactoryRetainsCapturedCredentialsAndRefusesLaterSettingsBeforeOpening()throws Exception{
        var f=new Fixture();positive(f);var input=f.input();var original=Files.readAllBytes(f.root.resolve("secrets/dev-secrets.json"));
        var captured=ExistingDatabasePreflight.capture(input.scope(),LocalDevSettings.readSnapshot(f.root));var writes=new Writes();
        Runnable current=()->ReflectionTestUtils.invokeMethod(SelectedDatabaseBootstrap.class,"current",input);
        var source=SelectedDatabaseBootstrap.writeSource(input,captured,observation(input,false).target(),writes::open,current);
        try(var first=source.getConnection()){assertThat(first).isSameAs(writes.connections.getFirst());}
        var changed=new LinkedHashMap<>(LocalDevSettings.readSnapshot(f.root).values());
        changed.put("TYPESER_DATABASE_USER","synthetic-user-B");changed.put("TYPESER_DATABASE_PASSWORD","SYNTHETIC-SECRET-B");
        Files.write(f.root.resolve("secrets/dev-secrets.json"),new ObjectMapper().writeValueAsBytes(changed));
        assertThatThrownBy(source::getConnection).hasMessage("settings_changed").hasNoCause();assertThat(writes.connections).hasSize(1);
        Files.write(f.root.resolve("secrets/dev-secrets.json"),original);
        try(var second=source.getConnection()){assertThat(second).isNotSameAs(writes.connections.getFirst());}
        assertThat(writes.supplied).hasSize(2);for(var supplied:writes.supplied){
            assertThat(supplied.getUser()).isEqualTo("synthetic-user");assertThat(supplied.getPassword()).isEqualTo("SYNTHETIC-SECRET-password");
        }
        assertThatThrownBy(()->source.getConnection("synthetic-user-B","SYNTHETIC-SECRET-B"))
                .isInstanceOf(SQLFeatureNotSupportedException.class).hasMessage("bootstrap_credentials_override_refused");
        assertThat(writes.connections).hasSize(2);
    }
    @ParameterizedTest @ValueSource(strings={"version","recovery","read-only","fresh","database","oid","system","role","privilege","set","settings","source","cleanup"})
    void everyFreshWriteConnectionIsGuardedAndClosedBeforeAnyOwnerOnRefusal(String kind)throws Exception{
        var f=new Fixture();positive(f);var input=f.input();var captured=ExistingDatabasePreflight.capture(input.scope(),LocalDevSettings.readSnapshot(f.root));
        var expected=observation(input,false).target();var code="database_target_mismatch";var currentCalls=new AtomicInteger();
        switch(kind){
            case "version"->{f.peer.set("version",170000);code="postgresql_18_required";}
            case "recovery"->{f.peer.set("recovery",true);code="primary_required";}
            case "read-only"->{f.peer.set("originalReadOnly",true);code="writable_target_required";}
            case "fresh"->{f.peer.set("autoCommit",false);code="fresh_connection_required";}
            case "database"->f.peer.set("actualDatabase","different_database");
            case "oid"->expected=new ExistingDatabasePreflight.TargetIdentity("typeser_dev","43","123456789");
            case "system"->expected=new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","987654321");
            case "role"->{f.peer.set("roleMissing",true);code="runtime_role_required";}
            case "privilege"->{f.peer.set("unsafeRoleIndex",1);code="runtime_role_unsafe";}
            case "set"->{f.peer.set("setAllowed",false);code="runtime_set_permission_required";}
            case "settings"->{f.peer.set("opened",(Runnable)()->f.peer.change(f.root.resolve("secrets/dev-secrets.json")));code="settings_changed";}
            case "source"->code="bootstrap_inputs_changed";
            case "cleanup"->{f.peer.set("actualDatabase","different_database");f.peer.set("closeFailure",true);code="cleanup_unconfirmed";}
        }
        Runnable current=()->{if(currentCalls.incrementAndGet()==2&&kind.equals("source"))throw new ExistingDatabasePreflight.Refusal("bootstrap_inputs_changed");};
        var source=SelectedDatabaseBootstrap.writeSource(input,captured,expected,f.peer.connector,current);
        assertThatThrownBy(source::getConnection).hasMessage(code).hasNoCause();assertThat(f.peer.opens()).isEqualTo(1);f.peer.closed(false);
        assertThat(currentCalls.get()).isGreaterThanOrEqualTo(2);
    }
    @ParameterizedTest @ValueSource(strings={"app","registrations","schemas","commit","close"})
    void ownerFailureStopsTheNextOwnerWithoutRetryOrClaimingWholeRollback(String kind)throws Exception{
        var f=new Fixture();positive(f);var writes=new Writes();writes.fail=kind;var result=execute(f,f.input(),writes,false);
        assertThat(result.status()).isEqualTo("not_ok");noReady(result);
        if(kind.equals("app")||kind.equals("close"))assertThat(writes.connections).hasSize(1);
        else assertThat(result.confirmedStages()).contains("app_created");
        assertThat(writes.events.stream().filter(sql->sql.contains("SELECT synthetic-app")).count()).isEqualTo(1);
        if(kind.equals("app")||kind.equals("close"))assertThat(writes.payloads).isEmpty();
        if(kind.equals("close"))assertThat(result.cleanup()).isEqualTo("unconfirmed");
    }
    @Test void observationMissingSchemaRaceIsARefusalNotAnAdoptedExistingSuccess()throws Exception{
        var f=new Fixture();positive(f);var writes=new Writes();writes.race="empty_template";var result=execute(f,f.input(),writes,false);
        assertThat(result.status()).isEqualTo("not_ok");assertThat(result.code()).isEqualTo("schema_changed");assertThat(result.phase()).isEqualTo("schemas");
        assertThat(result.confirmedStages()).containsExactly("app_created","registrations_completed");
        assertThat(writes.events).doesNotContain("SELECT synthetic-bootstrap","SELECT synthetic-runtime","SELECT synthetic-administrator");noReady(result);
    }
    @Test void sourceDriftAfterAppStopsBeforeRegistryEvenWhenThePriorSqlMightHaveCommitted()throws Exception{
        var f=new Fixture();positive(f);var writes=new Writes();
        writes.appExecuted=()->{try{Files.writeString(f.root.resolve("solutions.demo/empty_template/model.ts"),"changed");}catch(Exception error){throw new AssertionError(error);}};
        var result=execute(f,f.input(),writes,false);assertThat(result.status()).isEqualTo("not_ok");assertThat(result.code()).isEqualTo("bootstrap_inputs_changed");
        assertThat(writes.connections).hasSize(1);assertThat(writes.payloads).isEmpty();noReady(result);
    }
    @Test void capturedSqlRequiresFrameHashAndNoFollowOpenAndIsNotRereadBySelectedOwners()throws Exception{
        var f=new Fixture();positive(f);var input=f.input();var path=f.root.resolve("src/sql/bootstrap/0100-app.sql");var followed=new AtomicInteger();
        try(var files=mockStatic(Files.class,invocation->{
            if(invocation.getMethod().getName().equals("newInputStream")&&invocation.getArgument(0).equals(path)){
                var options=(java.nio.file.OpenOption[])invocation.getRawArguments()[1];assertThat(options).contains(LinkOption.NOFOLLOW_LINKS);followed.incrementAndGet();
            }return invocation.callRealMethod();
        })){
            assertThat(SelectedBootstrapInput.captureSql(input,"src/sql/bootstrap/0100-app.sql").sql()).isEqualTo("BEGIN;\nSELECT synthetic-app;\nCOMMIT;\n");
        }
        assertThat(followed).hasValue(1);Files.writeString(path,"changed");
        assertThatThrownBy(()->SelectedBootstrapInput.captureSql(input,"src/sql/bootstrap/0100-app.sql")).hasMessage("database_bootstrap_input_refused").hasNoCause();
    }
    @ParameterizedTest @ValueSource(strings={"sql","configuration","artifact","frame","receipt","settings"})
    void inputDriftBeforeObservationPreventsAllConnections(String kind)throws Exception{
        var f=new Fixture();positive(f);var input=f.input();
        var changed=switch(kind){case "sql"->f.root.resolve("src/sql/runtime/0200-synthetic.sql");case "configuration"->f.root.resolve("solutions.demo/empty_template/model.ts");
            case "artifact"->f.root.resolve(input.artifact().path());case "frame"->f.frameFile;case "receipt"->f.root.resolve(input.build().receiptPath());case "settings"->f.root.resolve("secrets/dev-secrets.json");default->throw new AssertionError();};
        Files.writeString(changed," ",StandardOpenOption.APPEND);
        var opened=new AtomicInteger();var result=SelectedDatabaseBootstrap.inspect(input,source->{opened.incrementAndGet();throw new AssertionError("connection forbidden");});
        assertThat(result.status()).isEqualTo("not_ok");assertThat(opened).hasValue(0);noReady(result);
    }
    @ParameterizedTest @ValueSource(strings={"check","start","mixed","unknown","duplicate","trailing","hash","utf8","oversize","tail","no-newline"})
    void finiteBootstrapParserRejectsMalformedFramesBeforeAnySettingsOrJdbc(String kind)throws Exception{
        var f=new Fixture();positive(f);
        if(kind.equals("check")||kind.equals("start"))f.actions(List.of(kind));if(kind.equals("mixed"))f.actions(List.of("check","bootstrap"));
        var original=new ObjectMapper().writeValueAsString(f.frame);
        if(kind.equals("unknown")){f.frame.put("SYNTHETIC-SECRET","value");f.save();}
        if(kind.equals("duplicate"))Files.writeString(f.frameFile,original.replaceFirst("\\{","{\"kind\":\"SYNTHETIC-SECRET\","));
        if(kind.equals("trailing"))Files.writeString(f.frameFile,original+" {}");
        if(kind.equals("utf8"))Files.write(f.frameFile,new byte[]{(byte)0xc3});
        if(kind.equals("oversize"))Files.write(f.frameFile,new byte[4194305]);
        var line=f.header();if(kind.equals("hash"))line=line.replace(hash(Files.readAllBytes(f.frameFile)),"0".repeat(64));
        if(kind.equals("tail"))line+="SYNTHETIC-SECRET";if(kind.equals("no-newline"))line=line.stripTrailing();var actual=line;
        try(var settings=mockStatic(LocalDevSettings.class,invocation->{throw new AssertionError("settings forbidden");})){
            assertThatThrownBy(()->f.read(actual)).hasMessage("database_bootstrap_input_refused").hasNoCause();
            var output=new ByteArrayOutputStream();assertThatThrownBy(()->SelectedDatabaseBootstrap.run(f.dispatch(),new ByteArrayInputStream(actual.getBytes(StandardCharsets.UTF_8)),output)).hasMessage("database_bootstrap_failed").hasNoCause();
            assertThat(output.size()).isZero();settings.verifyNoInteractions();
        }
    }
    @Test void finiteBootstrapResultIsOneBoundedSafeLineAndNeverRuntimeAdmission()throws Exception{
        var f=new Fixture();positive(f);var result=execute(f,f.input(),new Writes(),false);var output=new ByteArrayOutputStream();
        SelectedDatabaseBootstrap.write(result,output);var bytes=output.toByteArray();assertThat(bytes.length).isLessThanOrEqualTo(8192);
        var line=output.toString(StandardCharsets.UTF_8);assertThat(line).startsWith("TYPESER_CONTROL ").endsWith("\n");assertThat(line.chars().filter(c->c=='\n').count()).isEqualTo(1);
        noReady(result);var tree=(ObjectNode)new ObjectMapper().valueToTree(result);tree.put("root","X".repeat(8192));
        var tooLong=new ObjectMapper().treeToValue(tree,SelectedDatabaseBootstrap.Result.class);var none=new ByteArrayOutputStream();
        assertThatThrownBy(()->SelectedDatabaseBootstrap.write(tooLong,none)).hasMessage("database_bootstrap_failed").hasNoCause();assertThat(none.size()).isZero();
    }
}

