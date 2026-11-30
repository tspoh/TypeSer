package p;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;
import p.root.*;

import javax.sql.DataSource;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual AppCtx with synthetic observations. No application scan, server, JDBC or admission. */
public class AppCtxSelectionTests {
    @TempDir Path temporary;

    /** Independent typed fixture shared only by the three selected-context suites. */
    public static final class Fixture {
        public final Path root;
        public final List<String> configurations;
        public final MockEnvironment environment = new MockEnvironment();
        public final List<EntitySchema> schemas = new ArrayList<>();
        public final List<EntityRootEntryPoint> entries = new ArrayList<>();
        public final Set<String> namespaces = new HashSet<>();
        public final SelectedRuntimeContext.DataIdentity identity = new SelectedRuntimeContext.DataIdentity(
                new ExistingDatabasePreflight.TargetIdentity("typeser_dev", "synthetic-oid", "synthetic-system"), "synthetic-settings-data");
        public final App.ObservationSource source = mock(App.ObservationSource.class);
        public final ConfigurableApplicationContext spring = mock(ConfigurableApplicationContext.class);
        public final SelectedRuntimeScope scope;
        public final App.SelectedInstallation installation;
        public final App.AppCtx app;

        public Fixture(Path temporary, String choice) throws Exception {
            configurations = choice.equals("both") ? List.of("demo_typeser", "empty_template") : List.of(choice);
            root = Files.createDirectory(temporary.resolve("selected-" + UUID.randomUUID()));
            Files.writeString(root.resolve("pom.xml"), "<project/>");
            Files.createDirectories(root.resolve("common-resources"));
            Files.copy(Path.of(System.getProperty("typeser.project-root")).resolve("common-resources/typeser-demo-apps.json"), root.resolve("common-resources/typeser-demo-apps.json"));
            environment.setActiveProfiles("dev");
            environment.setProperty("server.port", "15002");
            environment.setProperty("server.address", "127.0.0.1");
            environment.setProperty("typeser.launcher.managed", "true");
            environment.setProperty("typeser.launcher.run-id", runId());
            var registry = registry();
            for (var item : registry.schemas().entrySet()) {
                var schema = new EntitySchema();schema.setId(item.getKey());schema.setLocalNumber(item.getValue().localNumber());
                schema.setAuthOrigin(item.getValue().targets().get("dev").authOrigin());schemas.add(schema);namespaces.add(schema.getId());
            }
            var rootPoint = new EntityRootEntryPoint();rootPoint.setId(0);rootPoint.setSiteId((byte) 1);rootPoint.setDeleted(false);entries.add(rootPoint);
            for (var item : registry.applications().values()) {
                var target = item.targets().get("dev");var point = new EntityRootEntryPoint();point.setId(target.entryPointId());
                point.setSiteId((byte) item.siteId());point.setDeleted(false);point.setOrigin(target.origin());
                point.setSchema(schemas.stream().filter(row -> row.getId().equals(item.schema())).findFirst().orElseThrow());
                point.setRequestMode(Enums.RequestMode.valueOf(item.requestMode()));entries.add(point);
            }
            entries.sort(Comparator.comparingInt(EntityRootEntryPoint::getId));
            scope = scope("start");
            when(source.read(any())).thenAnswer(call -> observation());
            when(spring.getEnvironment()).thenReturn(environment);
            installation = new App.SelectedInstallation(scope, identity, source, () -> {});
            app = new App.AppCtx(environment, provider(installation));
        }
        public String runId() { return "11111111-1111-4111-8111-111111111111"; }
        public ApplicationRegistry registry() throws Exception { return ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json"))); }
        private String digest(Object value) throws Exception {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value instanceof byte[] bytes ? bytes : new ObjectMapper().writeValueAsBytes(value)));
        }
        public SelectedRuntimeScope scope(String action) throws Exception {
            var registry=registry();var apps=registry.applications().entrySet().stream().filter(item->configurations.contains(item.getValue().schema())).map(Map.Entry::getKey).sorted().toList();
            var selected=new LinkedHashMap<String,Object>();selected.put("format",1);selected.put("root",root.toString());selected.put("environment","dev");selected.put("registrySha256",digest(Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"))));selected.put("configurations",configurations);selected.put("applications",apps);selected.put("scopeId",digest(selected));
            var target=new LinkedHashMap<String,Object>();target.put("host","localhost");target.put("port",5432);target.put("name","typeser_dev");
            var run=new LinkedHashMap<String,Object>();run.put("format",1);run.put("kind","selected-runtime-scope");run.put("runId",runId());run.put("scope",selected);run.put("database",target);run.put("runScopeId",digest(run));
            var request=new LinkedHashMap<String,Object>();request.put("format",1);request.put("kind","selected-runtime-action");request.put("requestId","22222222-2222-4222-8222-222222222222");request.put("runScopeId",run.get("runScopeId"));request.put("actions",List.of(action));
            var wire=new LinkedHashMap<String,Object>();wire.put("format",1);wire.put("kind","selected-runtime-action");wire.put("requestId",request.get("requestId"));wire.put("run",run);wire.put("actions",List.of(action));wire.put("actionId",digest(request));
            return SelectedRuntimeScope.read(root,runId(),new ObjectMapper().writeValueAsString(wire));
        }
        public SelectedRuntimeContext.Observation observation() { return new SelectedRuntimeContext.Observation(schemas,entries,namespaces,identity); }
        public void initialize() { app.setApplicationContext(spring); }
        public EntityRootEntryPoint row(int id) { return entries.stream().filter(point->point.getId()==id).findFirst().orElseThrow(); }
        public SelectedRuntimeContext selected() {
            return (SelectedRuntimeContext) ReflectionTestUtils.getField(Objects.requireNonNull(ReflectionTestUtils.getField(app,"state")),"selected");
        }
    }

    public static ObjectProvider<App.SelectedInstallation> provider(App.SelectedInstallation... supplied) {
        var factory=new DefaultListableBeanFactory();
        for(int index=0;index<supplied.length;index++)factory.registerSingleton("installation"+index,supplied[index]);
        return factory.getBeanProvider(App.SelectedInstallation.class);
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void actualInitialRefreshAndReloadUseOneBindingAndNoCreators(String choice) throws Exception {
        var f=new Fixture(temporary,choice);
        try(var registrations=mockStatic(ApplicationRegistryInstaller.class,call->call.getMethod().getName().equals("synchronize")?null:call.callRealMethod());var schemas=mockStatic(PgRuntimeInstaller.class)) {
            f.initialize();var first=f.selected();var before=f.app.root();
            assertThat(before.entryPoints().stream().filter(point->point.getSchema()!=null).map(point->point.getSchema().getId()).distinct()).containsExactlyInAnyOrderElementsOf(f.configurations);
            assertThat(before.entryPoints()).hasSize(choice.equals("empty_template")?4:choice.equals("demo_typeser")?7:10);
            var changed=f.entries.stream().filter(point->point.getSchema()!=null&&f.configurations.contains(point.getSchema().getId())).findFirst().orElseThrow();
            var uid=UUID.randomUUID();changed.setSecret(uid);
            assertThat(f.app.initializeMissingSchemasAndReload()).isEqualTo(before.entryPoints().size());
            assertThat(f.selected().binding()).isSameAs(first.binding());assertThat(f.selected().snapshot()).isNotSameAs(first.snapshot());
            assertThat(before.entryPoints()).extracting(EntityRootEntryPoint::getSecret).containsOnlyNulls();
            f.app.reloadCtx();assertThat(f.selected().binding()).isSameAs(first.binding());
            assertThat(f.app.root().entryPoints().stream().filter(point->point.getId().equals(changed.getId())).findFirst().orElseThrow().getSecret()).isEqualTo(uid);
            verify(f.source,times(3)).read(same(f.scope));registrations.verify(()->ApplicationRegistryInstaller.synchronize(any(),any()),never());schemas.verifyNoInteractions();
            verify(f.spring).getEnvironment();verifyNoMoreInteractions(f.spring);
        }
    }

    @Test void controlledSpringRegistrationInjectsBeforeActualAppCtxCallbackWithoutScanningApp() throws Exception {
        var f=new Fixture(temporary,"empty_template");
        try(var context=new GenericApplicationContext()) {
            context.setEnvironment(f.environment);
            context.registerBean(App.SelectedInstallation.class,()->f.installation);
            new AnnotatedBeanDefinitionReader(context).register(App.AppCtx.class);
            context.refresh();var actual=context.getBean(App.AppCtx.class);
            assertThat(actual.getSpringContext()).isSameAs(context);assertThat(actual.root().entryPoints()).hasSize(4);
            assertThat(context.getBeansOfType(DataSource.class)).isEmpty();verify(f.source).read(same(f.scope));
        }
    }

    @Test void managedMissingOrMultipleInstallationRefusesBeforeSourceAndContextCreators() throws Exception {
        var f=new Fixture(temporary,"empty_template");
        assertThatThrownBy(()->new App.AppCtx(f.environment,provider())).hasMessage("selected_installation_required");
        assertThatThrownBy(()->new App.AppCtx(f.environment,provider(f.installation,f.installation))).hasMessage("selected_installation_required");
        f.environment.setProperty("typeser.launcher.run-id","33333333-3333-4333-8333-333333333333");
        assertThatThrownBy(()->new App.AppCtx(f.environment,provider(f.installation))).hasMessage("context_managed_run_mismatch");
        f.environment.setProperty("typeser.launcher.managed","false");
        assertThatThrownBy(()->new App.AppCtx(f.environment,provider(f.installation))).hasMessage("selected_installation_without_managed_run");
        assertThatThrownBy(()->new App.SelectedInstallation(f.scope,f.identity,null,()->{})).isInstanceOf(NullPointerException.class);
        assertThatThrownBy(()->new App.SelectedInstallation(f.scope("bootstrap"),f.identity,f.source,()->{})).hasMessage("context_start_request_required");
        verifyNoInteractions(f.source);verifyNoInteractions(f.spring);
    }

    @ParameterizedTest @ValueSource(strings={"schema","entry","namespace"})
    void initialMissingSelectedStateRefusesWithoutBootstrap(String missing) throws Exception {
        var f=new Fixture(temporary,"empty_template");
        if(missing.equals("schema")){f.schemas.removeIf(row->row.getId().equals("empty_template"));f.entries.removeIf(row->row.getSchema()!=null&&row.getSchema().getId().equals("empty_template"));}
        if(missing.equals("entry"))f.entries.removeIf(row->row.getId()==15220);
        if(missing.equals("namespace"))f.namespaces.remove("empty_template");
        try(var registrations=mockStatic(ApplicationRegistryInstaller.class,call->call.getMethod().getName().equals("synchronize")?null:call.callRealMethod());var schemas=mockStatic(PgRuntimeInstaller.class)) {
            var expected=missing.equals("namespace")?"context_namespace_missing":"selected_registration_missing";
            assertThatThrownBy(f::initialize).hasMessage(expected);assertThatThrownBy(f.app::root).hasMessage(expected);
            registrations.verify(()->ApplicationRegistryInstaller.synchronize(any(),any()),never());schemas.verifyNoInteractions();verify(f.spring).getEnvironment();verifyNoMoreInteractions(f.spring);
        }
    }

    @ParameterizedTest @ValueSource(strings={"deleted","mismatch","unknown"})
    void fullUnselectedRowsAreCheckedAndKnownRefusalBlocksStaleRoot(String changed) throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var binding=f.selected().binding();var old=f.app.root();
        var row=f.row(15320);
        if(changed.equals("deleted"))row.setDeleted(true);
        if(changed.equals("mismatch"))row.setOrigin("https://changed.example.test");
        EntityRootEntryPoint extra=null;
        if(changed.equals("unknown")){extra=new EntityRootEntryPoint();extra.setId(20000);extra.setDeleted(false);extra.setSchema(row.getSchema());extra.setRequestMode(Enums.RequestMode.corp);extra.setSiteId((byte)2);f.entries.add(extra);}
        var expected=changed.equals("deleted")?"declared_entry_deleted":"entry_registration_mismatch";
        assertThatThrownBy(f.app::reloadCtx).hasMessage(expected);assertThatThrownBy(f.app::root).hasMessage(expected);
        assertThat(old.entryPoints()).hasSize(4);assertThat(f.selected().binding()).isSameAs(binding);
        row.setDeleted(false);row.setOrigin(null);if(extra!=null)extra.setDeleted(true);
        // Direct method invocation proves only the same-binding transition, not user-visible HTTP recovery.
        assertThat(f.app.initializeMissingSchemasAndReload()).isEqualTo(4);assertThat(f.selected().binding()).isSameAs(binding);
    }

    @Test void observationFailureDoesNotPublishPartialStateAndRequiresExplicitMethodTransition() throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var original=f.selected();var old=f.app.root();
        doThrow(new java.io.IOException("synthetic observation unavailable")).when(f.source).read(any());
        assertThatThrownBy(f.app::reloadCtx).hasMessage("selected_context_observation_failed").hasCauseInstanceOf(java.io.IOException.class);
        assertThatThrownBy(f.app::root).hasMessage("selected_context_observation_failed");
        assertThat(f.selected()).isSameAs(original);assertThat(old.entryPoints()).hasSize(4);
        doAnswer(call->f.observation()).when(f.source).read(any());f.app.reloadCtx();
        assertThat(f.selected().binding()).isSameAs(original.binding());verify(f.source,times(3)).read(same(f.scope));
    }

    @ParameterizedTest @ValueSource(strings={"registry","profile","ingress","run","root"})
    void currentGuardsRefuseBeforeAnotherObservationAndNeverRebind(String changed) throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var original=f.selected();
        switch(changed) {
            case "registry" -> Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json"),Files.readString(f.root.resolve("common-resources/typeser-demo-apps.json"))+"\n");
            case "profile" -> f.environment.setActiveProfiles("local_prod");
            case "ingress" -> f.environment.setProperty("server.address","127.0.0.2");
            case "run" -> f.environment.setProperty("typeser.launcher.run-id","33333333-3333-4333-8333-333333333333");
            case "root" -> Files.move(f.root.resolve("pom.xml"),f.root.resolve("pom.moved"));
        }
        assertThatThrownBy(f.app::root).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(f.app::reloadCtx).isInstanceOf(IllegalStateException.class);
        assertThat(f.selected()).isSameAs(original);verify(f.source).read(same(f.scope));
    }

    @Test void changeDuringObservationCannotPublishAndDetachedViewsCannotMutateAnySnapshot() throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var original=f.selected();var old=f.app.root();
        var exposed=old.entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow();
        exposed.setDeleted(true);exposed.getSchema().setLocalNumber(9);
        assertThat(f.app.root().entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow().getDeleted()).isFalse();
        when(f.source.read(any())).thenAnswer(call->{var result=f.observation();f.environment.setProperty("server.address","127.0.0.2");return result;});
        assertThatThrownBy(f.app::reloadCtx).hasMessage("context_ingress_changed");assertThat(f.selected()).isSameAs(original);
        assertThat(old.entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow().getSchema().getLocalNumber()).isEqualTo(2);
    }

    @ParameterizedTest @ValueSource(strings={"registry","managed","profile","ingress"})
    void readSideGuardRefusalStaysLatchedAfterValuesRestoreUntilExplicitReload(String changed) throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var original=f.selected();var registry=Files.readString(f.root.resolve("common-resources/typeser-demo-apps.json"));
        switch(changed) {
            case "registry" -> Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json"),registry+"\n");
            case "managed" -> f.environment.setProperty("typeser.launcher.managed","false");
            case "profile" -> f.environment.setActiveProfiles("local_prod");
            case "ingress" -> f.environment.setProperty("server.address","127.0.0.2");
        }
        var refusal=catchThrowable(f.app::root);assertThat(refusal).isInstanceOf(IllegalStateException.class);
        Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json"),registry);f.environment.setProperty("typeser.launcher.managed","true");f.environment.setActiveProfiles("dev");f.environment.setProperty("server.address","127.0.0.1");
        assertThatThrownBy(f.app::root).isSameAs(refusal);verify(f.source).read(same(f.scope));assertThat(f.selected()).isSameAs(original);
        // Explicit method recovery only; routing may refuse the HTTP refresh endpoint in this state.
        f.app.reloadCtx();assertThat(f.selected().binding()).isSameAs(original.binding());assertThat(f.selected().snapshot()).isNotSameAs(original.snapshot());assertThat(f.app.root().entryPoints()).hasSize(4);
        verify(f.source,times(2)).read(same(f.scope));
    }

    @Test void refreshAndDeploymentReloadSerializeBeforeOneAtomicPublication() throws Exception {
        var f=new Fixture(temporary,"both");f.initialize();var binding=f.selected().binding();var originalRoot=f.app.root();
        var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var secondStarted=new CountDownLatch(1);
        var reads=new AtomicInteger();var active=new AtomicInteger();var maximum=new AtomicInteger();
        when(f.source.read(any())).thenAnswer(call->{int simultaneous=active.incrementAndGet();maximum.accumulateAndGet(simultaneous,Math::max);
            try{if(reads.incrementAndGet()==1){entered.countDown();if(!release.await(5,TimeUnit.SECONDS))throw new IllegalStateException("fixture wait expired");}return f.observation();}finally{active.decrementAndGet();}});
        try(var workers=Executors.newFixedThreadPool(2)) {
            var refresh=workers.submit(f.app::initializeMissingSchemasAndReload);assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();
            var reload=workers.submit(()->{secondStarted.countDown();f.app.reloadCtx();});assertThat(secondStarted.await(5,TimeUnit.SECONDS)).isTrue();
            assertThat(reads.get()).isEqualTo(1);assertThat(originalRoot.entryPoints()).hasSize(f.entries.size());release.countDown();
            assertThat(refresh.get(5,TimeUnit.SECONDS)).isEqualTo(f.entries.size());reload.get(5,TimeUnit.SECONDS);
        } finally {release.countDown();}
        assertThat(reads.get()).isEqualTo(2);assertThat(maximum.get()).isEqualTo(1);assertThat(f.selected().binding()).isSameAs(binding);
    }

    @Test void directIdeKeepsLegacyCreatorCallsAndReferencesAndIgnoresLastSelection() throws Exception {
        var f=new Fixture(temporary,"empty_template");f.environment.setProperty("typeser.launcher.managed","false");
        f.environment.setProperty("r1.apps.file", f.root.resolve("common-resources/typeser-demo-apps.json").toString());
        Files.createDirectories(f.root.resolve(".local/launcher"));var retained=f.root.resolve(".local/launcher/last-selection.json");Files.writeString(retained,"unread synthetic marker");
        var source=mock(DataSource.class);var schemaRepo=mock(EntitySchemaRepo.class);var entries=mock(EntityRootEntryPointRepo.class);
        when(f.spring.getBean(DataSource.class)).thenReturn(source);when(f.spring.getBean(EntitySchemaRepo.class)).thenReturn(schemaRepo);when(schemaRepo.findAllById(List.of("demo_typeser","empty_template"))).thenReturn(f.schemas);
        when(f.spring.getBean(EntityRootEntryPointRepo.class)).thenReturn(entries);when(entries.findAllByDeletedFalseOrderById()).thenReturn(f.entries);
        var direct=new App.AppCtx(f.environment,provider());
        try(var registrations=mockStatic(ApplicationRegistryInstaller.class);var schemas=mockStatic(PgRuntimeInstaller.class)) {
            direct.setApplicationContext(f.spring);var point=direct.root().entryPoints().getFirst();assertThat(point).isSameAs(f.entries.getFirst());
            assertThat(direct.initializeMissingSchemasAndReload()).isEqualTo(f.entries.size());direct.reloadCtx();
            registrations.verify(()->ApplicationRegistryInstaller.synchronize(source,f.environment),times(2));
            schemas.verify(()->PgRuntimeInstaller.initializeMissingSchemas(source,f.schemas,f.environment),times(2));
            verifyNoInteractions(source);verifyNoInteractions(f.source);assertThat(Files.readString(retained)).isEqualTo("unread synthetic marker");
        }
    }
}
