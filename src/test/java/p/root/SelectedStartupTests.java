package p.root;

import p.App;
import p.AppCtxSelectionTests;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.beans.factory.support.RootBeanDefinition;
import javax.sql.DataSource;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class SelectedStartupTests {
    @TempDir Path temporary;
    private String previousRoot;
    @BeforeEach void remember(){previousRoot=System.getProperty("typeser.project-root");}
    @AfterEach void restore(){if(previousRoot==null)System.clearProperty("typeser.project-root");else System.setProperty("typeser.project-root",previousRoot);}

    static String hash(byte[] bytes)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
    static final class Pool implements SelectedRuntimeDataSource.Pool {
        DataSource physical;int configured,borrows,closes;
        public void configure(DataSource physical){this.physical=physical;configured++;}
        public java.sql.Connection borrow(){borrows++;return mock(java.sql.Connection.class);}
        public SelectedRuntimeDataSource.CloseOutcome shutdown(){closes++;return SelectedRuntimeDataSource.CloseOutcome.CLOSED;}
    }
    static final class Fixture {
        final AppCtxSelectionTests.Fixture base;
        final Path root;
        final LocalDevSettings.Snapshot settings;
        final SelectedRuntimeContext.DataIdentity identity;
        final Map<String,String> inputs=new LinkedHashMap<>();
        final String artifact=".local/synthetic-artifact.jar";
        final Pool pool=new Pool();
        final AtomicInteger probes=new AtomicInteger(),factories=new AtomicInteger(),opens=new AtomicInteger();
        SelectedStartup.Probe probe;
        final SelectedStartup.Input input;
        Fixture(Path temp,String choice)throws Exception{
            base=new AppCtxSelectionTests.Fixture(temp,choice);root=base.root;
            System.setProperty("typeser.project-root",root.toString());
            Files.createDirectories(root.resolve("secrets"));
            Files.writeString(root.resolve("secrets/dev-secrets.json"),new ObjectMapper().writeValueAsString(Map.of(
                "TYPESER_DATABASE_URL","jdbc:postgresql://localhost:5432/typeser_dev","TYPESER_DATABASE_USER","fixture-user",
                "TYPESER_DATABASE_PASSWORD","SYNTHETIC-PRIVATE-password","TYPESER_DEPLOY_TOKEN","SYNTHETIC-PRIVATE-token")));
            settings=LocalDevSettings.readSnapshot(root);
            identity=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","42","123456789"),settings.sha256());
            for(var name:List.of("src/platform/fixture.ts","src/auth/fixture.ts","solutions.demo/empty_template/dba/form.ts","solutions.demo/demo_typeser/app/meta.ts")){
                Files.createDirectories(root.resolve(name).getParent());Files.writeString(root.resolve(name),"synthetic "+name);
            }
            for(var name:List.of("pom.xml","common-resources/typeser-demo-apps.json","src/platform/fixture.ts","src/auth/fixture.ts","solutions.demo/empty_template/dba/form.ts","solutions.demo/demo_typeser/app/meta.ts"))inputs.put(name,hash(Files.readAllBytes(root.resolve(name))));
            Files.createDirectories(root.resolve(".local"));Files.writeString(root.resolve(artifact),"synthetic artifact, not executable");
            input=new SelectedStartup.Input(base.scope,identity,artifact,hash(Files.readAllBytes(root.resolve(artifact))),inputs);
            base.environment.setProperty("spring.devtools.restart.enabled","false");
            probe=(scope,transport,connector)->{probes.incrementAndGet();return compatible();};
        }
        ExistingDatabasePreflight.Result compatible(){
            var observation=new SelectedRuntimeContext.Observation(base.schemas,base.entries,base.namespaces,identity);
            var core=new ExistingDatabasePreflight.Observed(new ExistingDatabasePreflight.Status(true,"core_snapshot_observed","complete","synthetic","synthetic"),null,identity.settingsSha256(),identity.target(),new PgRuntimeInstaller.ServerFacts(180000,false,false),true,base.configurations,true,false,false);
            return new ExistingDatabasePreflight.CompatibleContextObserved(core,observation,new RuntimeCompatibility.Report(List.of()));
        }
        ExistingDatabasePreflight.Result blocked(String code){return new ExistingDatabasePreflight.Blocked(new ExistingDatabasePreflight.Status(false,code,"synthetic","synthetic","synthetic"),null,null);}
        SelectedStartup startup(){return new SelectedStartup(input,(scope,transport,connector)->probe.observe(scope,transport,connector),()->{factories.incrementAndGet();return pool;},source->{opens.incrementAndGet();throw new AssertionError("No JDBC transport in startup fixture");});}
        GenericApplicationContext initialized(SelectedStartup startup){
            var context=new GenericApplicationContext();context.setEnvironment(base.environment);startup.initialize(context);return context;
        }
    }

    @Test void actualInitializerRegistersBeforeConsumerAndBootBacksOffWithOwnedDisposal()throws Exception{
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        new ApplicationContextRunner().withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class))
            .withInitializer(context->{context.setEnvironment(f.base.environment);startup.initialize(context);})
            .withBean(App.AppCtx.class).run(context->{
                assertThat(context.getStartupFailure()).isNull();
                assertThat(context.getBeansOfType(DataSource.class)).hasSize(1);
                assertThat(context.getBeansOfType(App.SelectedInstallation.class)).hasSize(1);
                assertThat(context.getBean(DataSource.class)).isInstanceOf(SelectedRuntimeDataSource.class);
                assertThat(f.probes).hasValue(1);assertThat(f.factories).hasValue(0);
                assertThat(context.getBean(App.AppCtx.class).root().entryPoints()).hasSize(4);
                try(var logical=context.getBean(DataSource.class).getConnection()){assertThat(logical).isNotNull();}
                assertThat(f.factories).hasValue(1);assertThat(f.pool.configured).isEqualTo(1);assertThat(f.pool.borrows).isEqualTo(1);
                assertThat(f.opens).hasValue(0);
            });
        assertThat(f.pool.closes).isEqualTo(1);assertThatThrownBy(startup::checkCurrent).hasMessage("startup_closed");
    }

    @ParameterizedTest @ValueSource(strings={"jndi","hikari","ddl","sql","devtools","registry","profile","run","action","missingRoot","root"})
    void policyRefusesBeforeProbeOrPool(String choice)throws Exception{
        var f=new Fixture(temporary,"empty_template");
        switch(choice){
            case "jndi"->f.base.environment.setProperty("spring.datasource.jndi-name","file-do-not-read");
            case "hikari"->f.base.environment.setProperty("spring.datasource.hikari.jdbc-url","SYNTHETIC-PRIVATE-url");
            case "ddl"->f.base.environment.setProperty("spring.jpa.hibernate.ddl-auto","update");
            case "sql"->f.base.environment.setProperty("spring.sql.init.mode","always");
            case "devtools"->f.base.environment.setProperty("spring.devtools.restart.enabled","true");
            case "registry"->f.base.environment.setProperty("r1.apps.file","file-do-not-read");
            case "profile"->f.base.environment.setActiveProfiles("dev","prod");
            case "run"->f.base.environment.setProperty("typeser.launcher.run-id",UUID.randomUUID().toString());
            case "missingRoot"->System.clearProperty("typeser.project-root");
            case "root"->System.setProperty("typeser.project-root",temporary.resolve("missing").toString());
            case "action"->{var input=new SelectedStartup.Input(f.base.scope("bootstrap"),f.identity,f.artifact,f.input.artifactSha256(),f.inputs);try(var context=new GenericApplicationContext()){context.setEnvironment(f.base.environment);assertThatThrownBy(()->new SelectedStartup(input).initialize(context)).hasMessage("startup_selected_dev_required");}return;}
        }
        try(var context=new GenericApplicationContext()){context.setEnvironment(f.base.environment);assertThatThrownBy(()->f.startup().initialize(context)).isInstanceOf(IllegalStateException.class);assertThat(context.getBeanFactory().getBeanNamesForType(DataSource.class,true,false)).isEmpty();}
        assertThat(f.probes).hasValue(0);assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);
    }

    @ParameterizedTest @ValueSource(strings={"hikaricp.configurationFile","com.zaxxer.hikari.minimumLoginTimeoutSecs","com.zaxxer.hikari.legacy.supportUserPassDataSourceOverride"})
    void hikariSystemOverridesRefuseBeforeAffectedConstructor(String key)throws Exception{
        var f=new Fixture(temporary,"empty_template");var previous=System.getProperty(key);
        try{System.setProperty(key,"SYNTHETIC-PRIVATE-do-not-read");try(var context=new GenericApplicationContext()){context.setEnvironment(f.base.environment);assertThatThrownBy(()->f.startup().initialize(context)).hasMessage("startup_hikari_override_unsupported");}assertThat(f.probes).hasValue(0);assertThat(f.factories).hasValue(0);}
        finally{if(previous==null)System.clearProperty(key);else System.setProperty(key,previous);}
    }

    @Test void settingsS0WinsOverAmbientButPostProbeChangeRefusesBeforeDefinitions()throws Exception{
        var f=new Fixture(temporary,"empty_template");f.base.environment.setProperty("spring.datasource.url","jdbc:invalid:stale");f.base.environment.setProperty("TYPESER_DATABASE_PASSWORD","stale");
        var original=f.probe;f.probe=(scope,transport,connector)->{assertThat(f.base.environment.getProperty("spring.datasource.password")).isEqualTo("SYNTHETIC-PRIVATE-password");var result=original.observe(scope,transport,connector);try{Files.writeString(f.root.resolve("secrets/dev-secrets.json"),Files.readString(f.root.resolve("secrets/dev-secrets.json"))+"\n");}catch(Exception error){throw new AssertionError(error);}return result;};
        try(var context=new GenericApplicationContext()){context.setEnvironment(f.base.environment);assertThatThrownBy(()->f.startup().initialize(context)).hasMessage("startup_inputs_changed");assertThat(context.containsBeanDefinition("dataSource")).isFalse();}
        assertThat(f.factories).hasValue(0);
    }

    @ParameterizedTest @ValueSource(strings={"blocked","cleanup","target","source"})
    void refusedProbeOrPostProbeDriftDoesNotPublishInstallation(String kind)throws Exception{
        var f=new Fixture(temporary,"empty_template");var original=f.probe;
        f.probe=(scope,transport,connector)->{
            if(kind.equals("blocked")||kind.equals("cleanup"))return f.blocked(kind.equals("cleanup")?"cleanup_unconfirmed":"database_query_failed");
            if(kind.equals("target")){var result=(ExistingDatabasePreflight.CompatibleContextObserved)f.compatible();var core=result.core();return new ExistingDatabasePreflight.CompatibleContextObserved(new ExistingDatabasePreflight.Observed(core.status(),null,core.settingsSha256(),new ExistingDatabasePreflight.TargetIdentity("typeser_dev","43","123456789"),core.originalTargetFacts(),true,core.selectedSchemas(),true,false,false),result.observation(),result.compatibility());}
            try{Files.writeString(f.root.resolve("src/platform/fixture.ts"),"changed");}catch(Exception error){throw new AssertionError(error);}return original.observe(scope,transport,connector);
        };
        try(var context=new GenericApplicationContext()){context.setEnvironment(f.base.environment);assertThatThrownBy(()->f.startup().initialize(context)).isInstanceOf(IllegalStateException.class);assertThat(context.containsBeanDefinition("selectedInstallation")).isFalse();}
        assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);
    }

    @Test void oneInitialHandoffFreshReloadAndTemporaryFailureRecoverSameBinding()throws Exception{
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        try(var context=f.initialized(startup)){
            new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);context.refresh();var app=context.getBean(App.AppCtx.class);
            assertThat(f.probes).hasValue(1);app.reloadCtx();assertThat(f.probes).hasValue(2);
            f.probe=(scope,transport,connector)->f.blocked("database_query_failed");assertThatThrownBy(app::reloadCtx).hasMessage("startup_observation_refused");assertThatThrownBy(app::root).hasMessage("startup_observation_refused");
            f.probe=(scope,transport,connector)->{f.probes.incrementAndGet();return f.compatible();};app.reloadCtx();assertThat(app.root().entryPoints()).hasSize(4);
            var row=f.base.entries.stream().filter(e->e.getId()==15220).findFirst().orElseThrow();var secret=UUID.randomUUID();row.setSecret(secret);app.reloadCtx();assertThat(app.root().entryPoints().stream().filter(e->e.getId()==15220).findFirst().orElseThrow().getSecret()).isEqualTo(secret);
            Files.writeString(f.root.resolve("src/platform/fixture.ts"),"known drift");assertThatThrownBy(app::reloadCtx).hasMessage("startup_source_inputs_changed");Files.writeString(f.root.resolve("src/platform/fixture.ts"),"synthetic src/platform/fixture.ts");assertThatThrownBy(app::reloadCtx).hasMessage("startup_source_inputs_changed");
        }
    }

    @Test void appCtxRootUsesRequiredSettingsGuardWithoutAnotherObservation()throws Exception{
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        try(var context=f.initialized(startup)){new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);context.refresh();var app=context.getBean(App.AppCtx.class);assertThat(f.probes).hasValue(1);Files.writeString(f.root.resolve("secrets/dev-secrets.json"),"invalid synthetic settings");assertThatThrownBy(app::root).hasMessage("startup_inputs_changed");assertThat(f.probes).hasValue(1);}
        assertThatThrownBy(()->new App.SelectedInstallation(f.base.scope,f.identity,f.base.source,null)).isInstanceOf(NullPointerException.class);
    }

    @ParameterizedTest @ValueSource(strings={"before","after"})
    void duplicateDefinitionsRefuseWithoutEagerDatasourceInstantiation(String when)throws Exception{
        var f=new Fixture(temporary,"empty_template");var calls=new AtomicInteger();
        try(var context=new GenericApplicationContext()){
            context.setEnvironment(f.base.environment);
            var duplicate=new RootBeanDefinition(DataSource.class);duplicate.setInstanceSupplier(()->{calls.incrementAndGet();return mock(DataSource.class);});
            if(when.equals("before")){context.registerBeanDefinition("other",duplicate);assertThatThrownBy(()->f.startup().initialize(context)).hasMessage("startup_duplicate_definition");assertThat(f.probes).hasValue(0);}
            else{f.startup().initialize(context);context.registerBeanDefinition("other",duplicate);assertThatThrownBy(context::refresh).hasMessageContaining("startup_duplicate_definition");}
            assertThat(calls).hasValue(0);assertThat(f.factories).hasValue(0);
        }
    }

    @Test void refreshFailureDestroysPreviouslyInstantiatedOwnedDatasource()throws Exception{
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();SelectedRuntimeDataSource[] owned={null};
        try(var context=f.initialized(startup)){
            context.registerBean("consumerFailure",Object.class,()->{try{owned[0]=context.getBean(SelectedRuntimeDataSource.class);owned[0].getConnection().close();}catch(Exception error){throw new AssertionError(error);}throw new IllegalStateException("synthetic consumer failure");});
            assertThatThrownBy(context::refresh).hasRootCauseMessage("synthetic consumer failure");assertThat(f.pool.closes).isEqualTo(1);assertThat(owned[0].closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
        }
        assertThat(f.pool.closes).isEqualTo(1);
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","both"})
    void selectedSchemaAuthoringAllowsChangesAdditionsDeletionsButKeepsSharedAuthImmutable(String choice)throws Exception{
        var f=new Fixture(temporary,choice);var guard=new SelectedSourceInputs(f.base.scope,f.inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()));
        assertThat(f.base.scope.authoringRoots()).contains("solutions.demo/empty_template").doesNotContain("src/auth","solutions.demo/empty_template/dba");
        Files.writeString(f.root.resolve("solutions.demo/empty_template/dba/form.ts"),"caption changed by controlled Save TS");guard.check();
        Files.writeString(f.root.resolve("solutions.demo/empty_template/generated-sites.ts"),"synthetic Sites generation");guard.check();
        Files.writeString(f.root.resolve("solutions.demo/empty_template/dynamic-view.ts"),"synthetic authorised PG-to-TS sync");guard.check();
        Files.delete(f.root.resolve("solutions.demo/empty_template/dba/form.ts"));guard.check();
        Files.writeString(f.root.resolve("src/auth/fixture.ts"),"shared auth executable changed");assertThatThrownBy(guard::check).hasMessage("startup_source_inputs_changed");
    }

    @ParameterizedTest @ValueSource(strings={"platform","unselected","artifact","malformed","escape","overlap"})
    void immutableInputsAndInvalidPartitionsRefuse(String kind)throws Exception{
        var f=new Fixture(temporary,"empty_template");var guard=new SelectedSourceInputs(f.base.scope,f.inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()));
        if(kind.equals("malformed")||kind.equals("escape")){var inputs=new LinkedHashMap<>(f.inputs);inputs.put(kind.equals("escape")?"../outside":"pom.xml",kind.equals("escape")?f.inputs.get("pom.xml"):"invalid");assertThatThrownBy(()->new SelectedSourceInputs(f.base.scope,inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()))).hasMessage("startup_source_inputs_changed");return;}
        if(kind.equals("overlap")){var text=Files.readString(f.root.resolve("common-resources/typeser-demo-apps.json")).replace("solutions.demo/empty_template\"","src/auth\"");Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json"),text);var scope=f.base.scope("start");assertThatThrownBy(()->new SelectedSourceInputs(scope,f.inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()))).hasMessage("startup_source_inputs_changed");return;}
        var file=kind.equals("platform")?"src/platform/fixture.ts":kind.equals("unselected")?"solutions.demo/demo_typeser/app/meta.ts":f.artifact;Files.writeString(f.root.resolve(file),"drift");assertThatThrownBy(guard::check).hasMessage("startup_source_inputs_changed");
    }

    @Test void directEntryRefusesManagedBeforeSettingsAndTypedFactoryDoesNotRun()throws Exception{
        var f=new Fixture(temporary,"empty_template");assertThatThrownBy(()->App.requireDirectEntry(f.base.environment)).hasMessage("selected_startup_input_required");f.base.environment.setProperty("typeser.launcher.managed","false");App.requireDirectEntry(f.base.environment);assertThat(App.selectedApplication(f.input)).isNotNull();assertThat(f.probes).hasValue(0);assertThat(f.opens).hasValue(0);
    }

    @Test void physicalLinkRefusalUsesActualGuardWithoutWindowsLinkPrivileges()throws Exception{
        var f=new Fixture(temporary,"empty_template");var guard=new SelectedSourceInputs(f.base.scope,f.inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()));
        var link=f.root.resolve("src/platform/fixture.ts");
        try(var files=mockStatic(Files.class,call->call.callRealMethod())){
            files.when(()->Files.isSymbolicLink(link)).thenReturn(true);
            assertThatThrownBy(guard::check).hasMessage("startup_source_inputs_changed");
        }
    }

    private SelectedSourceInputs sourceGuardWithSql(Fixture f)throws Exception{
        for(var name:List.of("0100-first.sql","0200-next.sql")){
            var relative="src/sql/runtime/"+name;var file=f.root.resolve(relative);
            Files.createDirectories(file.getParent());Files.writeString(file,"SELECT '"+name+"';\r\n");
            f.inputs.put(relative,hash(Files.readAllBytes(file)));
        }
        return new SelectedSourceInputs(f.base.scope,f.inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()));
    }

    @ParameterizedTest @ValueSource(strings={"check","inventory"})
    void ancestorObservationsDoNotSurviveAnotherValidationPass(String operation)throws Exception{
        var f=new Fixture(temporary,"empty_template");var guard=sourceGuardWithSql(f);
        if(operation.equals("check"))guard.check();else guard.checkSqlInventory();
        try(var files=mockStatic(Files.class,call->call.callRealMethod())){
            files.when(()->Files.isSymbolicLink(f.root.resolve("src"))).thenReturn(true);
            assertThatThrownBy(()->{if(operation.equals("check"))guard.check();else guard.checkSqlInventory();}).hasMessage("startup_source_inputs_changed");
        }
    }

    @ParameterizedTest @ValueSource(strings={"immutable","artifact","sql-check","sql-inventory"})
    void equalSizeBytesWithRestoredMtimeStillRefuse(String kind)throws Exception{
        var f=new Fixture(temporary,"empty_template");var guard=sourceGuardWithSql(f);
        var file=f.root.resolve(kind.equals("immutable")?"src/platform/fixture.ts":kind.equals("artifact")?f.artifact:"src/sql/runtime/0100-first.sql");
        var modified=Files.getLastModifiedTime(file);var bytes=Files.readAllBytes(file);long size=bytes.length;
        bytes[0]^=1;Files.write(file,bytes);Files.setLastModifiedTime(file,modified);
        assertThat(Files.size(file)).isEqualTo(size);assertThat(Files.getLastModifiedTime(file)).isEqualTo(modified);
        assertThatThrownBy(()->{if(kind.equals("sql-inventory"))guard.checkSqlInventory();else guard.check();}).hasMessage("startup_source_inputs_changed");
    }

    @Test void inventoryTerminalIsRecheckedBeforeContentEvenWhenAlreadyVisited()throws Exception{
        var f=new Fixture(temporary,"empty_template");var guard=sourceGuardWithSql(f);
        var leaf=f.root.resolve("src/sql/runtime/0100-first.sql");var terminals=new AtomicInteger();var reads=new AtomicInteger();
        try(var files=mockStatic(Files.class,call->{
            if(call.getMethod().getName().equals("isSymbolicLink")&&leaf.equals(call.getArgument(0)))return terminals.incrementAndGet()>1;
            if(call.getMethod().getName().equals("newInputStream")&&leaf.equals(call.getArgument(0)))reads.incrementAndGet();
            return call.callRealMethod();
        })){
            assertThatThrownBy(guard::checkSqlInventory).hasMessage("startup_source_inputs_changed");
        }
        assertThat(terminals).hasValue(2);assertThat(reads).hasValue(0);
    }

    private void boundedDirectoryLink(Path link,Path target)throws Exception{
        var boundary=temporary.toRealPath();var absolute=link.toAbsolutePath().normalize();var actual=target.toRealPath();
        assertThat(absolute.startsWith(boundary)).isTrue();assertThat(actual.startsWith(boundary)).isTrue();
        assertThat(absolute.getParent().toRealPath().resolve(absolute.getFileName())).isEqualTo(absolute);
        assertThat(Files.exists(absolute,LinkOption.NOFOLLOW_LINKS)).isFalse();
        if(System.getProperty("os.name").startsWith("Windows")){
            var shell=Path.of(System.getenv("SystemRoot"),"System32/WindowsPowerShell/v1.0/powershell.exe");
            var script="$ErrorActionPreference='Stop'\nNew-Item -ItemType Junction -Path '"+absolute.toString().replace("'","''")+"' -Target '"+actual.toString().replace("'","''")+"' | Out-Null";
            var process=new ProcessBuilder(shell.toString(),"-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",
                    Base64.getEncoder().encodeToString(script.getBytes(java.nio.charset.StandardCharsets.UTF_16LE))).redirectErrorStream(true).start();
            try{
                assertThat(process.waitFor(15,java.util.concurrent.TimeUnit.SECONDS)).as("bounded native junction creation").isTrue();
                var diagnostic=new String(process.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
                assertThat(process.exitValue()).as(diagnostic).isZero();
            }finally{
                // Keep a timeout as failure, but close this original helper before fixture cleanup.
                boolean interrupted=Thread.interrupted();
                try{
                    if(process.isAlive())process.destroyForcibly();
                    for(;;)try{process.waitFor();break;}catch(InterruptedException error){interrupted=true;}
                }finally{if(interrupted)Thread.currentThread().interrupt();}
            }
        }else Files.createSymbolicLink(absolute,actual);
        assertThat(absolute.toRealPath()).isEqualTo(actual);
    }

    @ParameterizedTest @ValueSource(strings={"check","inventory"})
    void nativeAncestorSwapWithMatchingBytesRefusesBeforeEscapedLeafRead(String operation)throws Exception{
        var f=new Fixture(temporary,"empty_template");var guard=sourceGuardWithSql(f);
        var shared=f.root.resolve("src/sql/runtime");var outside=temporary.resolve("outside-sql");var backup=temporary.resolve("original-sql");
        Files.createDirectory(outside);
        for(var name:List.of("0100-first.sql","0200-next.sql")){
            Files.copy(shared.resolve(name),outside.resolve(name));
            assertThat(Files.readAllBytes(shared.resolve(name))).isEqualTo(Files.readAllBytes(outside.resolve(name)));
        }
        var first=new java.util.concurrent.atomic.AtomicBoolean();var moved=new java.util.concurrent.atomic.AtomicBoolean();
        var swapped=new java.util.concurrent.atomic.AtomicBoolean();var escapedReads=new AtomicInteger();
        try{
            try(var files=mockStatic(Files.class,call->{
                if(call.getMethod().getName().equals("newInputStream")&&call.getArgument(0) instanceof Path file&&file.startsWith(shared)){
                    if(swapped.get()){escapedReads.incrementAndGet();throw new AssertionError("Escaped leaf content must not be opened");}
                    var stream=(java.io.InputStream)call.callRealMethod();
                    if(first.compareAndSet(false,true))return new java.io.FilterInputStream(stream){
                        @Override public void close()throws java.io.IOException{
                            super.close();
                            try{
                                assertThat(shared.toRealPath().startsWith(temporary.toRealPath())).isTrue();
                                assertThat(backup.toAbsolutePath().normalize().startsWith(temporary.toRealPath())).isTrue();
                                Files.move(shared,backup);moved.set(true);boundedDirectoryLink(shared,outside);swapped.set(true);
                            }catch(java.io.IOException error){throw error;}
                            catch(Exception error){throw new java.io.IOException(error);}
                        }
                    };
                    return stream;
                }
                return call.callRealMethod();
            })){
                assertThatThrownBy(()->{if(operation.equals("check"))guard.check();else guard.checkSqlInventory();}).hasMessage("startup_source_inputs_changed");
            }
            assertThat(swapped).as("real native directory replacement occurred").isTrue();assertThat(escapedReads).hasValue(0);
        }finally{
            if(moved.get()){
                if(Files.exists(shared,LinkOption.NOFOLLOW_LINKS)){
                    assertThat(shared.toRealPath()).isEqualTo(outside.toRealPath());
                    assertThat(shared.toRealPath()).isNotEqualTo(shared.toAbsolutePath().normalize());
                    assertThat(shared.toAbsolutePath().normalize().startsWith(temporary.toRealPath())).isTrue();
                    assertThat(shared.getParent().toRealPath().resolve(shared.getFileName())).isEqualTo(shared);
                    Files.delete(shared);
                }
                assertThat(backup.toRealPath().startsWith(temporary.toRealPath())).isTrue();
                assertThat(Files.exists(shared,LinkOption.NOFOLLOW_LINKS)).isFalse();Files.move(backup,shared);
            }
        }
    }

    @Test void nonBuiltinSchemaSourceBasenameIsAcceptedAndDefensiveInputMapIsNotMutable()throws Exception{
        var f=new Fixture(temporary,"empty_template");
        var registry=Files.readString(f.root.resolve("common-resources/typeser-demo-apps.json")).replace("solutions.demo/empty_template","src/custom_workspace");Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json"),registry);
        var scope=f.base.scope("start");var inputs=new LinkedHashMap<>(f.inputs);inputs.put("common-resources/typeser-demo-apps.json",hash(Files.readAllBytes(f.root.resolve("common-resources/typeser-demo-apps.json"))));inputs.remove("solutions.demo/empty_template/dba/form.ts");
        Files.createDirectories(f.root.resolve("src/custom_workspace/dba"));var source=f.root.resolve("src/custom_workspace/dba/form.ts");Files.writeString(source,"custom configuration");inputs.put("src/custom_workspace/dba/form.ts",hash(Files.readAllBytes(source)));
        var guard=new SelectedSourceInputs(scope,inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()));inputs.clear();Files.writeString(source,"custom caption changed");guard.check();
        assertThat(scope.authoringRoots()).containsExactly("src/custom_workspace");
    }

    @Test void boundedInputRejectsOversizedFrameWithoutInventoryTraversal()throws Exception{
        var f=new Fixture(temporary,"empty_template");var inputs=new LinkedHashMap<String,String>();for(int i=0;i<4097;i++)inputs.put("src/file"+i,f.input.artifactSha256());
        assertThatThrownBy(()->new SelectedSourceInputs(f.base.scope,inputs,new SelectedSourceInputs.Artifact(f.artifact,f.input.artifactSha256()))).hasMessage("startup_source_inputs_changed");
    }

    @Test void capturedConfigureKeepsValidatedCwdDefaultInIndependentTestJvm()throws Exception{
        var f=new Fixture(temporary,"empty_template");
        var process=new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","java").toString(),"-cp",System.getProperty("java.class.path"),CapturedDevProbe.class.getName())
            .directory(f.root.toFile()).redirectErrorStream(true).start();
        assertThat(process.waitFor(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        var text=new String(process.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
        assertThat(process.exitValue()).as(text).isZero();assertThat(text).contains("CAPTURED_CWD_OK");
    }
    /** Real Startup/AppCtx/owned DataSource, with the existing JDBC/pool doubles only. */
    private final class OwnedRun implements AutoCloseable {
        final Fixture f;
        final SelectedRuntimeDataSourceTests.Physical raw=new SelectedRuntimeDataSourceTests.Physical();
        final SelectedRuntimeDataSourceTests.Pool pool=new SelectedRuntimeDataSourceTests.Pool();
        final SelectedStartup startup;
        final GenericApplicationContext context;
        final App.AppCtx app;
        final SelectedRuntimeDataSource source;
        OwnedRun()throws Exception{
            f=new Fixture(temporary,"empty_template");
            startup=new SelectedStartup(f.input,(scope,transport,connector)->f.probe.observe(scope,transport,connector),
                ()->{f.factories.incrementAndGet();return pool;},configured->{f.opens.incrementAndGet();return raw.connection;});
            context=f.initialized(startup);new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);context.refresh();
            app=context.getBean(App.AppCtx.class);source=context.getBean(SelectedRuntimeDataSource.class);
        }
        @Override public void close(){context.close();}
    }

    @Test void physicalTargetRefusalBlocksCurrentAppCtx()throws Exception{
        try(var run=new OwnedRun()){
            var prior=run.app.root();assertThat(prior.entryPoints()).hasSize(4);assertThat(run.f.probes).hasValue(1);assertThat(run.f.factories).hasValue(0);
            run.raw.oid="43";
            assertThatThrownBy(run.source::getConnection).isInstanceOf(java.sql.SQLException.class).hasNoCause();assertThat(run.raw.closed).hasValue(1);
            assertThatThrownBy(run.app::root).hasMessage("runtime_datasource_refused");
            assertThatThrownBy(run.app::reloadCtx).hasMessage("runtime_datasource_refused");
            assertThatThrownBy(run.app::initializeMissingSchemasAndReload).hasMessage("runtime_datasource_refused");
            run.raw.oid="42";
            assertThatThrownBy(run.app::reloadCtx).hasMessage("runtime_datasource_refused");assertThatThrownBy(run.app::root).hasMessage("runtime_datasource_refused");
            assertThat(run.f.probes).hasValue(1);assertThat(run.f.factories).hasValue(1);assertThat(run.f.opens).hasValue(1);
        }
    }

    @Test void physicalCleanupUncertaintyReachesAppCtxWithoutSettingsRelabelOrDriverCause()throws Exception{
        var run=new OwnedRun();
        try(run){
            assertThat(run.app.root().entryPoints()).hasSize(4);run.raw.oid="43";run.raw.closeFailure=true;
            var connectionFailure=catchThrowable(run.source::getConnection);
            assertThat(connectionFailure).isInstanceOf(java.sql.SQLException.class).hasMessage("cleanup_unconfirmed").hasNoCause();
            var currentFailure=catchThrowable(run.app::root);
            assertThat(currentFailure).isInstanceOf(IllegalStateException.class).hasMessage("cleanup_unconfirmed").hasNoCause();
            assertThat(currentFailure.toString()).doesNotContain("SYNTHETIC-PRIVATE","settings_changed");
            assertThatThrownBy(run.app::reloadCtx).hasMessage("cleanup_unconfirmed");
            assertThatThrownBy(run.app::initializeMissingSchemasAndReload).hasMessage("cleanup_unconfirmed");
            assertThat(run.f.probes).hasValue(1);assertThat(run.f.factories).hasValue(1);assertThat(run.f.opens).hasValue(1);assertThat(run.raw.closed).hasValue(1);
        }
        assertThat(run.source.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
    }

    @Test void healthyOwnedSourceAndPreSupplierCurrentGuardDoNotCreateOrRecurseIntoPool()throws Exception{
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        try(var context=f.initialized(startup)){
            assertThat(context.getBeanFactory().containsSingleton("dataSource")).isFalse();startup.checkCurrent();
            assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);assertThat(f.probes).hasValue(1);
            new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);context.refresh();
            var source=context.getBean(SelectedRuntimeDataSource.class);source.assertAdmission();startup.checkCurrent();
            var app=context.getBean(App.AppCtx.class);assertThat(app.root().entryPoints()).hasSize(4);
            assertThat(f.factories).hasValue(0);try(var connection=source.getConnection()){assertThat(connection).isNotNull();}
            source.assertAdmission();app.reloadCtx();assertThat(app.root().entryPoints()).hasSize(4);
            assertThat(f.factories).hasValue(1);assertThat(f.opens).hasValue(0);assertThat(f.probes).hasValue(2);
        }
    }

    @Test void closedOwnedSourceRejectsSelectedReadsWithoutPoolCreationOrProbe()throws Exception{
        try(var run=new OwnedRun()){
            assertThat(run.app.root().entryPoints()).hasSize(4);run.source.close();
            assertThatThrownBy(run.startup::checkCurrent).hasMessage("runtime_datasource_refused");
            assertThatThrownBy(run.app::root).hasMessage("runtime_datasource_refused");
            assertThatThrownBy(run.app::reloadCtx).hasMessage("runtime_datasource_refused");
            assertThat(run.f.probes).hasValue(1);assertThat(run.f.factories).hasValue(0);assertThat(run.f.opens).hasValue(0);
        }
    }

    @Test void temporaryPhysicalSqlErrorDoesNotBecomePermanentRunRefusal()throws Exception{
        try(var run=new OwnedRun()){
            when(run.raw.identity.executeQuery()).thenThrow(new java.sql.SQLException("SYNTHETIC-PRIVATE temporary query failure","57014"));
            assertThatThrownBy(run.source::getConnection).isInstanceOf(java.sql.SQLException.class).hasNoCause();assertThat(run.raw.closed).hasValue(1);
            run.source.assertAdmission();run.startup.checkCurrent();assertThat(run.app.root().entryPoints()).hasSize(4);
            run.app.reloadCtx();assertThat(run.app.root().entryPoints()).hasSize(4);
            assertThat(run.f.probes).hasValue(2);assertThat(run.f.factories).hasValue(1);assertThat(run.f.opens).hasValue(1);
        }
    }

    @Test void concurrentPhysicalRefusalAndCurrentAppCtxReadHaveNoInverseLockDeadlock()throws Exception{
        try(var run=new OwnedRun();var workers=java.util.concurrent.Executors.newFixedThreadPool(2)){
            var gate=new SelectedRuntimeDataSourceTests.Barrier();run.raw.oid="43";run.raw.onIdentity=gate::block;
            try{
                var physical=workers.submit(()->catchThrowable(run.source::getConnection));gate.await();
                // The identity delegate is blocked; state-only admission must not wait on it.
                var read=workers.submit(()->run.app.root().entryPoints().size());assertThat(read.get(3,java.util.concurrent.TimeUnit.SECONDS)).isEqualTo(4);
                gate.release.countDown();assertThat(physical.get(5,java.util.concurrent.TimeUnit.SECONDS)).isInstanceOf(java.sql.SQLException.class);
                assertThatThrownBy(run.app::root).hasMessage("runtime_datasource_refused");
                assertThatThrownBy(run.app::reloadCtx).hasMessage("runtime_datasource_refused");
                assertThat(run.f.probes).hasValue(1);assertThat(run.f.factories).hasValue(1);assertThat(run.f.opens).hasValue(1);
            }finally{gate.release.countDown();}
        }
    }

    @Test void lateCleanupUncertaintyUpgradesEarlierRunRefusalBeforeSelectedRead()throws Exception{
        try(var run=new OwnedRun();var workers=java.util.concurrent.Executors.newSingleThreadExecutor()){
            var gate=new SelectedRuntimeDataSourceTests.Barrier();run.raw.oid="43";
            doAnswer(call->{run.raw.closed.incrementAndGet();gate.block();throw new java.sql.SQLException("SYNTHETIC-PRIVATE late close");}).when(run.raw.connection).close();
            try{
                var physical=workers.submit(()->catchThrowable(run.source::getConnection));gate.await();
                assertThatThrownBy(run.startup::checkCurrent).hasMessage("runtime_datasource_refused");
                gate.release.countDown();assertThat(physical.get(5,java.util.concurrent.TimeUnit.SECONDS)).hasMessage("cleanup_unconfirmed").hasNoCause();
                assertThatThrownBy(run.startup::checkCurrent).hasMessage("cleanup_unconfirmed");
                assertThatThrownBy(run.app::root).hasMessage("cleanup_unconfirmed");
                assertThatThrownBy(run.app::reloadCtx).hasMessage("cleanup_unconfirmed");
                assertThat(run.f.probes).hasValue(1);assertThat(run.f.factories).hasValue(1);assertThat(run.f.opens).hasValue(1);assertThat(run.raw.closed).hasValue(1);
            }finally{gate.release.countDown();}
        }
    }

    @Test void sourceAdmissionDefinitionIsTypedUniqueAndDoesNotCreatePool()throws Exception{
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        try(var context=f.initialized(startup)){
            assertThat(context.getBeanFactory().getBeanNamesForType(PgPublicationSnapshots.SourceAdmission.class,true,false)).containsExactly("selectedSourceAdmission");
            assertThat(context.getBeanFactory().containsSingleton("dataSource")).isFalse();context.refresh();
            assertThat(context.getBeansOfType(PgPublicationSnapshots.SourceAdmission.class)).hasSize(1);
            assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);assertThat(f.probes).hasValue(1);
        }
    }

    @ParameterizedTest @ValueSource(strings={"name","type","after"})
    void sourceAdmissionCollisionRefusesWithoutInstantiatingForeignGuard(String kind)throws Exception{
        var f=new Fixture(temporary,"empty_template");
        try(var context=new GenericApplicationContext()){
            context.setEnvironment(f.base.environment);
            var definition=new RootBeanDefinition(kind.equals("name")?Object.class:PgPublicationSnapshots.SourceAdmission.class);
            definition.setInstanceSupplier(()->{throw new AssertionError("foreign guard must not instantiate");});
            if(kind.equals("after")){f.startup().initialize(context);context.registerBeanDefinition("foreignGuard",definition);assertThatThrownBy(context::refresh).hasMessageContaining("startup_duplicate_definition");}
            else{context.registerBeanDefinition(kind.equals("name")?"selectedSourceAdmission":"foreignGuard",definition);assertThatThrownBy(()->f.startup().initialize(context)).hasMessage("startup_duplicate_definition");assertThat(f.probes).hasValue(0);}
            assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);
        }
    }

    public static class CapturedDevProbe {
        public static void main(String[] args){
            if(System.getProperty("typeser.project-root")!=null)throw new IllegalStateException("test root must be absent");
            var root=LocalDevSettings.launchRoot();var snapshot=LocalDevSettings.readSnapshot(root);
            var environment=new org.springframework.mock.env.MockEnvironment();environment.setActiveProfiles("dev");
            LocalDevSettings.configure(environment,root,snapshot);
            if(!ApplicationRegistry.projectRoot().equals(root)||!environment.getProperty("TYPESER_DATABASE_PASSWORD").equals(snapshot.values().get("TYPESER_DATABASE_PASSWORD")))throw new IllegalStateException("captured cwd contract");
            System.out.println("CAPTURED_CWD_OK");
        }
    }

    @Test void startupCloseOutcomeNeverResolvesAnUncreatedSourceOrPool()throws Exception {
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.OPEN);
        startup.close();startup.close();
        assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
        assertThat(f.probes).hasValue(0);assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);
        var second=f.startup();
        try(var context=f.initialized(second)){
            assertThat(context.getBeanFactory().containsSingleton("dataSource")).isFalse();
            second.close();second.close();
            assertThat(context.getBeanFactory().containsSingleton("dataSource")).isFalse();
            assertThat(second.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
            assertThat(f.factories).hasValue(0);
        }
    }

    @ParameterizedTest @ValueSource(strings={"compatible","cleanup"})
    void closeDuringInitialObservationIsStickyUnconfirmedAndLateCleanupCannotBecomeStartupClosed(String result)throws Exception {
        var f=new Fixture(temporary,"empty_template");var gate=new SelectedRuntimeDataSourceTests.Barrier();
        f.probe=(scope,transport,connector)->{gate.block();return result.equals("cleanup")?f.blocked("cleanup_unconfirmed"):f.compatible();};
        var startup=f.startup();
        try(var context=new GenericApplicationContext();var workers=java.util.concurrent.Executors.newSingleThreadExecutor()){
            context.setEnvironment(f.base.environment);
            try{
                var initialize=workers.submit(()->catchThrowable(()->startup.initialize(context)));gate.await();
                startup.close();
                assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
                assertThatThrownBy(startup::checkCurrent).hasMessage("startup_cleanup_unconfirmed");
                gate.release.countDown();
                assertThat(initialize.get(5,java.util.concurrent.TimeUnit.SECONDS)).hasMessage("startup_cleanup_unconfirmed").hasNoCause();
                assertThat(context.containsBeanDefinition("dataSource")).isFalse();startup.close();
                assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
                assertThatThrownBy(startup::checkCurrent).hasMessage("startup_cleanup_unconfirmed");
                assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);
            }finally{gate.release.countDown();}
        }
    }

    @Test void closeDuringFreshObservationDoesNotWaitOnProbeOrHideItsCleanupFailure()throws Exception {
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();var gate=new SelectedRuntimeDataSourceTests.Barrier();
        try(var context=f.initialized(startup);var workers=java.util.concurrent.Executors.newSingleThreadExecutor()){
            new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);context.refresh();var app=context.getBean(App.AppCtx.class);
            f.probe=(scope,transport,connector)->{gate.block();return f.blocked("cleanup_unconfirmed");};
            try{
                var reload=workers.submit(()->catchThrowable(app::reloadCtx));gate.await();
                startup.close();
                assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
                gate.release.countDown();
                assertThat(reload.get(5,java.util.concurrent.TimeUnit.SECONDS)).hasMessage("startup_cleanup_unconfirmed");
                assertThatThrownBy(startup::checkCurrent).hasMessage("startup_cleanup_unconfirmed");
                startup.close();assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
                assertThat(f.factories).hasValue(0);
            }finally{gate.release.countDown();}
        }
    }

    @Test void latePhysicalCleanupAfterStartupCloseStillOutranksClosedAndNeverUpgrades()throws Exception {
        try(var run=new OwnedRun();var workers=java.util.concurrent.Executors.newSingleThreadExecutor()){
            var gate=new SelectedRuntimeDataSourceTests.Barrier();run.raw.oid="43";
            doAnswer(call->{run.raw.closed.incrementAndGet();gate.block();throw new java.sql.SQLException("PRIVATE-SENTINEL late cleanup");}).when(run.raw.connection).close();
            try{
                var borrow=workers.submit(()->catchThrowable(run.source::getConnection));gate.await();
                run.startup.close();
                assertThat(run.startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
                gate.release.countDown();
                assertThat(borrow.get(5,java.util.concurrent.TimeUnit.SECONDS)).hasMessage("cleanup_unconfirmed");
                assertThatThrownBy(run.startup::checkCurrent).hasMessage("cleanup_unconfirmed").hasNoCause();
                run.startup.close();assertThat(run.startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
                assertThat(run.raw.closed).hasValue(1);
            }finally{gate.release.countDown();}
        }
    }

    @Test void interruptedStartupCloseCannotClaimClosedEvenWithoutAPool()throws Exception {
        var f=new Fixture(temporary,"empty_template");var startup=f.startup();
        try{Thread.currentThread().interrupt();startup.close();}
        finally{Thread.interrupted();}
        assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
        startup.close();assertThat(startup.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
        assertThat(f.factories).hasValue(0);assertThat(f.probes).hasValue(0);
    }
}
