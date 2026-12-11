package p;

import lombok.Getter;
import org.jspecify.annotations.NonNull;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ApplicationContextAware;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.stereotype.Component;
import org.springframework.core.env.Environment;
import p.root.EntityRootEntryPoint;
import p.root.EntityRootEntryPointRepo;
import p.root.EntitySchemaRepo;
import p.root.EntryPointRouting;
import p.root.PgRuntimeInstaller;
import p.root.ApplicationRegistry;
import p.root.ApplicationRegistryInstaller;
import p.root.LocalDevSettings;
import p.root.SelectedRuntimeContext;
import p.root.SelectedRuntimeScope;
import p.root.SelectedStartup;
import p.dev.LauncherLifecycle;

import javax.sql.DataSource;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.function.Supplier;

@SpringBootApplication
public class App {

    /** Required injected read boundary; no production probe or admission is supplied here. */
    public interface ObservationSource {
        SelectedRuntimeContext.Observation read(SelectedRuntimeScope expectedRun) throws Exception;
    }

    @FunctionalInterface public interface CurrentRunGuard { void check(); }

    public record SelectedInstallation(SelectedRuntimeScope initialStart,
                                       SelectedRuntimeContext.DataIdentity expectedData,
                                       ObservationSource observations, CurrentRunGuard currentRun) {
        public SelectedInstallation {
            Objects.requireNonNull(initialStart);
            Objects.requireNonNull(expectedData);
            Objects.requireNonNull(observations);
            Objects.requireNonNull(currentRun);
            initialStart.assertCurrent();
            if (!initialStart.request().actions().equals(List.of("start"))) {
                throw new IllegalStateException("context_start_request_required");
            }
        }
    }

    public static void main(String[] args) {
        if ("true".equals(System.getProperty("typeser.mcp.resolve"))) {
            int code = p.root.McpResolveEntry.run(System.getProperties(), java.nio.file.Path.of(System.getProperty("user.dir")), System.out);
            if (code != 0) System.exit(code);
            return;
        }
        if (databaseBootstrapEntry(args, System.getProperties(), java.nio.file.Path.of(System.getProperty("user.dir")),
                System.in, System.out, p.root.SelectedDatabaseBootstrap::run)) return;
        if (databaseDoctorEntry(args, System.getProperties(), java.nio.file.Path.of(System.getProperty("user.dir")),
                System.in, System.out, p.root.SelectedDatabaseDoctor::run)) return;
        if (selectedEntry(args, System.getProperties(), java.nio.file.Path.of(System.getProperty("user.dir")),
                System.in, System.out, p.root.SelectedProcessEntry::run)) return;
        if (targetCheckEntry(args, System.getProperties(), java.nio.file.Path.of(System.getProperty("user.dir")),
                System.in, System.out, p.root.SelectedTargetProbe::run)) return;
        var application = new SpringApplication(App.class);
        application.addInitializers(context -> {
            requireDirectEntry(context.getEnvironment());
            LocalDevSettings.configure(context.getEnvironment());
            ApplicationRegistry.configureEnvironment(context.getEnvironment());
        });
        var context = application.run(args);
        LauncherLifecycle.startIfManaged(context);

    }

    /** Finite explicit bootstrap; no Spring application or runtime admission is created. */
    @FunctionalInterface public interface DatabaseBootstrapRunner {
        void run(p.root.SelectedBootstrapInput.Dispatch dispatch, java.io.InputStream input, java.io.OutputStream output);
    }

    public static boolean databaseBootstrapEntry(String[] args, java.util.Properties properties, java.nio.file.Path workingDirectory,
                                                java.io.InputStream input, java.io.OutputStream output, DatabaseBootstrapRunner runner) {
        if (!"database-bootstrap1".equals(properties.getProperty("typeser.launcher.entry"))) return false;
        var dispatch = p.root.SelectedBootstrapInput.dispatch(args, properties, workingDirectory);
        runner.run(dispatch, input, output);
        return true;
    }

    /** Separate finite check entry. Other selectors still pass through the strict existing dispatcher. */
    @FunctionalInterface public interface DatabaseDoctorRunner {
        void run(p.root.SelectedDoctorInput.Dispatch dispatch, java.io.InputStream input, java.io.OutputStream output);
    }

    public static boolean databaseDoctorEntry(String[] args, java.util.Properties properties, java.nio.file.Path workingDirectory,
                                             java.io.InputStream input, java.io.OutputStream output, DatabaseDoctorRunner runner) {
        if (!"database-doctor1".equals(properties.getProperty("typeser.launcher.entry"))) return false;
        var dispatch = p.root.SelectedDoctorInput.dispatch(args, properties, workingDirectory);
        runner.run(dispatch, input, output);
        return true;
    }

    /** Exact internal diagnostic dispatch; the absent selector preserves the existing direct entry. */
    @FunctionalInterface public interface TargetCheckRunner {
        void run(p.root.SelectedProcessInput.Dispatch dispatch, java.io.InputStream input, java.io.OutputStream output);
    }

    public static boolean targetCheckEntry(String[] args, java.util.Properties properties, java.nio.file.Path workingDirectory,
                                          java.io.InputStream input, java.io.OutputStream output, TargetCheckRunner runner) {
        if (!properties.containsKey("typeser.launcher.entry")) return false;
        var dispatch = p.root.SelectedProcessInput.dispatch(args, properties, workingDirectory);
        runner.run(dispatch, input, output);
        return true;
    }

    @FunctionalInterface public interface SelectedRunner {
        void run(p.root.SelectedProcessInput.StartDispatch dispatch, java.io.Reader input, java.io.PrintWriter output);
    }

    /** Trusted mode selection precedes the CHECK2 catch-all; one decoder owns the live channel. */
    public static boolean selectedEntry(String[] args,java.util.Properties properties,java.nio.file.Path workingDirectory,
                                        java.io.InputStream input,java.io.OutputStream output,SelectedRunner runner) {
        if(!"selected2".equals(properties.getProperty("typeser.launcher.entry")))return false;
        var dispatch=p.root.SelectedProcessInput.dispatchStart(args,properties,workingDirectory);
        var reader=new java.io.InputStreamReader(input,java.nio.charset.StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT));
        runner.run(dispatch,reader,new java.io.PrintWriter(output,true,java.nio.charset.StandardCharsets.UTF_8));
        return true;
    }

    /** The adapter retains the exact initializer that owns selected cleanup. */
    public static SpringApplication selectedApplication(SelectedStartup.Input input) {
        return selectedApplication(new SelectedStartup(input));
    }

    public static SpringApplication selectedApplication(SelectedStartup owner) {
        var application = new SpringApplication(App.class);
        application.addInitializers(Objects.requireNonNull(owner));
        return application;
    }

    public static void requireDirectEntry(Environment environment) {
        if (environment.getProperty("typeser.launcher.managed", Boolean.class, false)) {
            throw new IllegalStateException("selected_startup_input_required");
        }
    }

    @Component
    static public class AppCtx implements ApplicationContextAware {

        @Getter
        private ConfigurableApplicationContext springContext;
        private sealed interface Mode permits DirectMode, SelectedMode {}
        private record DirectMode() implements Mode {}
        private record SelectedMode(SelectedInstallation installation) implements Mode {}
        private record ActiveState(RootAppCtxVO root, SelectedRuntimeContext selected, RuntimeException refusal) {}

        private final Environment environment;
        private final Mode mode;
        private volatile ActiveState state;

        public AppCtx(Environment environment, ObjectProvider<SelectedInstallation> installations) {
            this.environment = Objects.requireNonNull(environment);
            var provided = installations.stream().limit(2).toList();
            if (environment.getProperty("typeser.launcher.managed", Boolean.class, false)) {
                if (provided.size() != 1) throw new IllegalStateException("selected_installation_required");
                mode = new SelectedMode(provided.getFirst());
                guardSelected(null);
            } else {
                if (!provided.isEmpty()) throw new IllegalStateException("selected_installation_without_managed_run");
                mode = new DirectMode();
            }
        }

        public RootAppCtxVO root() {
            if (mode instanceof SelectedMode) {
                synchronized (this) {
                    var current = state;
                    if (current != null && current.refusal() != null) throw current.refusal();
                    try {
                        guardSelected(current == null ? null : current.selected());
                    } catch (RuntimeException failure) {
                        state = new ActiveState(null, current == null ? null : current.selected(), failure);
                        throw failure;
                    }
                    if (current == null) throw new IllegalStateException("selected_context_uninitialized");
                    return current.root();
                }
            }
            var current = state;
            return current == null ? null : current.root();
        }

        public synchronized void reloadCtx() {
            if (mode instanceof SelectedMode) {
                loadSelected();
            } else {
                state = new ActiveState(new RootAppCtxVO(springContext), null, null);
            }
        }

        public synchronized int initializeMissingSchemasAndReload() {
            if (mode instanceof SelectedMode) return loadSelected();
            var root = root();
            var registry = ApplicationRegistry.load(springContext.getEnvironment());
            var selection = registry.select(springContext.getEnvironment());
            if (springContext.getEnvironment().getProperty("auth.aws-secret", "").isBlank()) {
                var boundPorts = new HashSet<Integer>();
                for (var point : root.entryPoints()) boundPorts.addAll(point.javaPorts());
                registry.applications().forEach((name, app) -> {
                    var target = app.targets().get(selection.environment());
                    if (target != null && target.profiles().contains(selection.profile())
                        && (!boundPorts.contains(target.entryPointId() + 1)
                            || !app.requestMode().equals("dba") && !boundPorts.contains(target.entryPointId() + 2))) {
                        throw new IllegalStateException("New local ports for " + name + " require a Java restart");
                    }
                });
            }
            ApplicationRegistryInstaller.synchronize(springContext.getBean(DataSource.class), springContext.getEnvironment());
            var next = new RootAppCtxVO(springContext);
            if (springContext.getEnvironment().getProperty("auth.aws-secret", "").isBlank()) {
                var boundPorts = new HashSet<Integer>();
                for (var point : root.entryPoints()) boundPorts.addAll(point.javaPorts());
                var nextPorts = new HashSet<Integer>();
                nextPorts.add(springContext.getEnvironment().getRequiredProperty("server.port", Integer.class));
                for (var point : next.entryPoints()) {
                    for (var port : point.javaPorts()) {
                        if (!nextPorts.add(port)) throw new IllegalStateException("Duplicate local port " + port);
                        if (!boundPorts.contains(port)) {
                            throw new IllegalStateException("New local port " + port + " requires a Java restart");
                        }
                    }
                }
            }
            initializeHostedSchemas(registry, selection);
            state = new ActiveState(next, null, null);
            return next.entryPoints().size();
        }

        @Override
        public synchronized void setApplicationContext(@NonNull ApplicationContext applicationContext) {
            if (springContext != null) throw new IllegalStateException("application_context_already_assigned");
            springContext = (ConfigurableApplicationContext) applicationContext;
            if (mode instanceof SelectedMode) {
                if (springContext.getEnvironment() != environment) throw new IllegalStateException("context_environment_mismatch");
                loadSelected();
                return;
            }
            // ConfigRoot needs this bean before configuring Tomcat: bootstrap precedes HTTP startup.
            ApplicationRegistryInstaller.synchronize(springContext.getBean(DataSource.class), springContext.getEnvironment());
            var registry = ApplicationRegistry.load(springContext.getEnvironment());
            initializeHostedSchemas(registry, registry.select(springContext.getEnvironment()));
            reloadCtx();
        }

        private void initializeHostedSchemas(ApplicationRegistry registry, ApplicationRegistry.Selection selection) {
            var hosted = registry.schemas().entrySet().stream()
                    .filter(entry -> entry.getValue().targets().containsKey(selection.environment()))
                    .map(entry -> entry.getKey()).sorted().toList();
            PgRuntimeInstaller.initializeMissingSchemas(springContext.getBean(DataSource.class),
                    springContext.getBean(EntitySchemaRepo.class).findAllById(hosted), springContext.getEnvironment());
        }

        private SelectedRuntimeContext.Ingress ingress() {
            return new SelectedRuntimeContext.Ingress(environment.getRequiredProperty("server.port", Integer.class),
                    environment.getProperty("server.address"), !environment.getProperty("auth.aws-secret", "").isBlank());
        }

        private void guardSelected(SelectedRuntimeContext current) {
            var installation = ((SelectedMode) mode).installation();
            var scope = installation.initialStart();
            if (!environment.getProperty("typeser.launcher.managed", Boolean.class, false)
                    || !scope.request().run().runId().equals(environment.getProperty("typeser.launcher.run-id"))) {
                throw new IllegalStateException("context_managed_run_mismatch");
            }
            scope.assertCurrent();
            scope.requireEnvironment(environment);
            installation.currentRun().check();
            if (current != null) {
                current.requireSameRun(scope);
                if (!current.binding().ingress().equals(ingress())) throw new IllegalStateException("context_ingress_changed");
            }
        }

        /** Called only under the same instance lock by all three lifecycle entrances. */
        private int loadSelected() {
            var previous = state;
            var current = previous == null ? null : previous.selected();
            try {
                guardSelected(current);
                var installation = ((SelectedMode) mode).installation();
                var observedIngress = ingress();
                var observation = installation.observations().read(installation.initialStart());
                var next = current == null
                        ? SelectedRuntimeContext.bind(installation.initialStart(), environment, observedIngress, installation.expectedData(), observation)
                        : current.refresh(installation.initialStart(), environment, observedIngress, observation);
                guardSelected(next);
                var root = new RootAppCtxVO(next);
                state = new ActiveState(root, next, null);
                return root.entryPoints().size();
            } catch (RuntimeException failure) {
                state = new ActiveState(null, current, failure);
                throw failure;
            } catch (Exception failure) {
                var refused = new IllegalStateException("selected_context_observation_failed", failure);
                state = new ActiveState(null, current, refused);
                throw refused;
            }
        }

    }

    static public class RootAppCtxVO {
        private final Supplier<List<EntityRootEntryPoint>> entries;

        public RootAppCtxVO(ConfigurableApplicationContext springContext) {
            this(selectedEntryPoints(springContext));
        }

        public RootAppCtxVO(List<EntityRootEntryPoint> points) {
            var entryPoints = List.copyOf(points);
            entryPoints.forEach(point -> {
                point.validate();
                if (point.getSchema() != null) point.getSchema().authenticationOrigin();
            });
            EntryPointRouting.validateOrigins(entryPoints);
            entries = () -> entryPoints;
        }

        public RootAppCtxVO(SelectedRuntimeContext context) {
            entries = Objects.requireNonNull(context).snapshot()::entryPoints;
        }

        public List<EntityRootEntryPoint> entryPoints() {
            return entries.get();
        }

        private static List<EntityRootEntryPoint> selectedEntryPoints(ConfigurableApplicationContext context) {
            var registry = ApplicationRegistry.load(context.getEnvironment());
            return registry.selectRoutes(registry.select(context.getEnvironment()),
                    context.getBean(EntityRootEntryPointRepo.class).findAllByDeletedFalseOrderById());
        }
    }

}
