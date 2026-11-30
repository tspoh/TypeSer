package p.root;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.locks.ReentrantLock;

/** Local publication evidence. It neither changes PG epochs nor infers compatibility from a counter. */
@Component
@Profile("!prod & !qa & (dev | local_prod | local_qa)")
public class PgPublicationSnapshots {
    private final Path root;
    private final Path state;
    private final ApplicationCatalog.Source source;
    private final boolean standalone;
    private final Map<String, PgPublicationSnapshots> solutionStores;
    private final Environment environment;
    private final ObjectMapper mapper;
    private final SourceAdmission sourceAdmission;
    private final ReentrantLock processLock = new ReentrantLock();

    public record Comparison(int configuratorId, boolean available, boolean generatorInvalidated,
                             boolean publicationPending, Boolean platformDiffers, Boolean configurationDiffers,
                             Boolean platformChangedFromFirstDev) {}
    public record Status(Map<Integer, Map<String, Comparison>> configurations) {}
    record Publication(int port, String directory, String platformHash, String configurationHash,
                       String generatorHash, String savedAt) {}
    record Index(int format, String generatorHash, String latestDevPlatformHash, String firstDevPlatformHash,
                 Map<String, Map<Integer, Publication>> publications, Set<Integer> invalidatedDev, Status comparisons) {}
    record Target(String environment, int configurationId, int port) {}
    public record CanonicalSnapshot(String environment, int configurationId, int port, String directory,
                                    String platformHash, String configurationHash, String generatorHash) {}
    @FunctionalInterface public interface Inspection<T> { T read(boolean snapshotMatches) throws Exception; }
    public sealed interface ObservationInspection<T> permits InspectionBusy, Inspected {}
    public record InspectionBusy<T>() implements ObservationInspection<T> {}
    public record Inspected<T>(T value) implements ObservationInspection<T> {}

    /** Bound capability, not a pluggable/no-op callback. Only the owning Startup creates it. */
    public static final class SourceAdmission {
        private final SelectedStartup owner;
        private final SelectedSourceInputs inputs;
        private SourceAdmission(SelectedStartup owner,SelectedSourceInputs inputs){this.owner=java.util.Objects.requireNonNull(owner);this.inputs=java.util.Objects.requireNonNull(inputs);}
        static SourceAdmission selected(SelectedStartup owner,SelectedSourceInputs inputs){return new SourceAdmission(owner,inputs);}
        void context(Path root,Environment environment){owner.requirePublicationContext(root,environment);}
        void requireOwner(SelectedRuntimeDataSource source){owner.requirePublicationOwner(source);check();}
        void requirePublicationTarget(EntityRootEntryPoint point,String database){check();owner.requirePublicationTarget(point,database);check();}
        void check(){owner.checkExecutable();try{inputs.checkSqlInventory();}catch(RuntimeException error){owner.refusePublicationSources();}owner.checkCurrent();}
        void loaded(List<PgRuntimeInstaller.SqlScript> scripts){check();try{inputs.checkLoadedSql(scripts);}catch(RuntimeException error){owner.refusePublicationSources();}check();}
        void failedRead(){owner.refusePublicationSources();}
    }

    @Autowired
    public PgPublicationSnapshots(Environment environment,org.springframework.beans.factory.ObjectProvider<SourceAdmission> admissions) {
        this(p.root.ApplicationRegistry.projectRoot(),environment,selectedAdmission(environment,admissions));
    }

    public PgPublicationSnapshots(Environment environment){this(p.root.ApplicationRegistry.projectRoot(),environment);}

    private static SourceAdmission selectedAdmission(Environment environment,org.springframework.beans.factory.ObjectProvider<SourceAdmission> admissions){
        var values=admissions.stream().limit(2).toList();boolean managed=environment.getProperty("typeser.launcher.managed",Boolean.class,false);
        if(managed&&values.size()!=1||!managed&&!values.isEmpty())throw new IllegalStateException("selected_source_admission_required");
        return managed?values.getFirst():null;
    }

    PgPublicationSnapshots(Path root, Environment environment) {
        this(root,environment,null);
    }

    PgPublicationSnapshots(Path root,Environment environment,SourceAdmission admission){
        this.root = root.toAbsolutePath().normalize();
        this.environment = environment;
        this.sourceAdmission=admission;
        boolean managed=environment.getProperty("typeser.launcher.managed",Boolean.class,false);
        if(managed!=(admission!=null))throw new IllegalStateException("selected_source_admission_required");
        if(admission!=null)admission.context(this.root,environment);
        mapper = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
        ApplicationCatalog catalog;
        try {
            catalog = new ApplicationCatalog(this.root);
            var file = ApplicationRegistry.explicitManifest(environment);
            standalone = !managed && file != null && !catalog.manifestFiles().contains(file);
            if (standalone) {
                var registry = ApplicationRegistry.parse(Files.readString(file));
                source = new ApplicationCatalog.Source(file, registry, PgSnapshotText.hash(file.toString()));
                state = this.root.resolve(".local/deployments").resolve(source.namespace());
                solutionStores = Map.of();
                return;
            }
            catalog.active(environment);
        }
        catch(IOException error){throw new IllegalStateException("Cannot select the snapshot manifest",error);}
        source = catalog.sources().getFirst();
        state = this.root.resolve(".local");
        var stores = new java.util.HashMap<String, PgPublicationSnapshots>();
        for (var solution : catalog.sources()) {
            if (solution == source) continue;
            var store = new PgPublicationSnapshots(this, solution);
            for (var schema : solution.registry().schemas().keySet()) stores.put(schema, store);
        }
        solutionStores = Map.copyOf(stores);
    }

    /** Keep each solution's existing snapshot index and lock while serving them from the same Java process. */
    private PgPublicationSnapshots(PgPublicationSnapshots host, ApplicationCatalog.Source solution) {
        root = host.root;
        environment = host.environment;
        sourceAdmission = host.sourceAdmission;
        mapper = host.mapper;
        source = solution;
        standalone = false;
        state = root.resolve(".local/solutions").resolve(solution.namespace());
        solutionStores = Map.of();
    }

    void requireOwner(SelectedRuntimeDataSource source){
        if(sourceAdmission==null)throw new IllegalStateException("selected_source_admission_required");
        sourceAdmission.context(root,environment);sourceAdmission.requireOwner(source);
    }
    private void checkSource(){
        if(sourceAdmission!=null){sourceAdmission.context(root,environment);sourceAdmission.check();}
        else if(environment.getProperty("typeser.launcher.managed",Boolean.class,false))throw new IllegalStateException("selected_source_admission_required");
    }
    private List<PgRuntimeInstaller.SqlScript> readScripts()throws IOException{
        checkSource();
        try{var scripts=PgRuntimeInstaller.readScripts(root);if(sourceAdmission!=null)sourceAdmission.loaded(scripts);return scripts;}
        catch(IOException error){if(sourceAdmission!=null)sourceAdmission.failedRead();throw error;}
    }
    private <T>T inspected(Inspection<T> reader,boolean matches)throws Exception{checkSource();var result=reader.read(matches);checkSource();return result;}

    private ApplicationRegistry registry() throws IOException {
        if (standalone) {
            var current = ApplicationRegistry.parse(Files.readString(source.file()));
            if (!current.equals(source.registry())) throw new IOException("Deployment manifest changed; restart the authoring host");
            return source.registry();
        }
        return new ApplicationCatalog(root).sources().stream().filter(item -> item.file().equals(source.file()))
                .findFirst().orElseThrow(() -> new IOException("Selected publication manifest changed")).registry();
    }

    public Status status() throws IOException {
        var result = new TreeMap<Integer, Map<String, Comparison>>();
        for (var store : new java.util.LinkedHashSet<>(solutionStores.values())) {
            store.localStatus().configurations().forEach((id, profiles) -> result.computeIfAbsent(id, key -> new TreeMap<>()).putAll(profiles));
        }
        localStatus().configurations().forEach((id, profiles) -> result.computeIfAbsent(id, key -> new TreeMap<>()).putAll(profiles));
        return new Status(result);
    }

    private Status localStatus() throws IOException {
        checkSource();
        try (var lock = acquire()) {
            var registry = registry();
            var index = currentIndex(registry);
            return compare(index, registry);
        }
    }

    Prepared prepare(EntityRootEntryPoint point, String database, Object payload) throws IOException {
        var store = solutionStores.get(point.getSchema().getId());
        if (store != null) return store.prepare(point, database, payload);
        checkSource();
        var lock = acquire();
        try {
            var registry = registry();
            var selection = registry.select(environment);
            if (!selection.authoring() || (sourceAdmission == null && !selection.deployment().database().equals(database))) {
                throw new IllegalStateException("PG snapshot database/profile mismatch");
            }
            if (sourceAdmission != null) sourceAdmission.requirePublicationTarget(point, database);
            registry.deploymentIdentity(selection, point);
            if (point.getRequestMode() != Enums.RequestMode.dba) throw new IllegalStateException("PG snapshot requires DBA");
            var target = new Target(selection.environment(), registry.schemas().get(point.getSchema().getId()).localNumber(), point.getId() + 1);
            var index = currentIndex(registry);
            var scripts = readScripts();
            var platform = PgSnapshotText.platform(scripts);
            var configuration = PgSnapshotText.configuration(payload);
            var parent = portDirectory(target.port());
            checkSource();
            Files.createDirectories(parent);
            checked(parent);
            var directory = Files.createTempDirectory(parent, "save-");
            var pending = checked(parent.resolve("pending.json"));
            var previousPending = Files.exists(pending) ? mapper.readValue(Files.readString(pending), Publication.class) : null;
            var publication = new Publication(target.port(), directory.getFileName().toString(),
                    PgSnapshotText.hash(platform), PgSnapshotText.hash(configuration), index.generatorHash(), Instant.now().toString());
            try {
                checkSource();
                Files.writeString(checked(directory.resolve("platform.sql")), platform, StandardOpenOption.CREATE_NEW);
                Files.writeString(checked(directory.resolve("configuration.txt")), configuration, StandardOpenOption.CREATE_NEW);
                // A retained marker makes comparison unavailable after a crash/unknown COMMIT or index-write failure.
                atomicJson(parent.resolve("pending.json"), publication);
            } catch (IOException | RuntimeException error) {
                try{deleteSave(directory);}catch(IOException cleanup){error.addSuppressed(cleanup);}
                throw error;
            }
            return new Prepared(lock, registry, index, target, publication, previousPending, scripts);
        } catch (IOException | RuntimeException error) {
            try { lock.close(); } catch (IOException cleanup) { error.addSuppressed(cleanup); }
            throw error;
        }
    }

    final class Prepared implements AutoCloseable {
        private final Guard guard;
        private final ApplicationRegistry registry;
        private final Index index;
        private final Target target;
        private final Publication publication;
        private final Publication previousPending;
        private final List<PgRuntimeInstaller.SqlScript> scripts;
        private boolean commitAttempted;
        private boolean rolledBack;

        Prepared(Guard guard, ApplicationRegistry registry, Index index, Target target,
                 Publication publication, Publication previousPending, List<PgRuntimeInstaller.SqlScript> scripts) {
            this.guard = guard; this.registry = registry; this.index = index; this.target = target;
            this.publication = publication; this.previousPending = previousPending; this.scripts = scripts;
        }

        List<PgRuntimeInstaller.SqlScript> scripts() { checkSource();if(sourceAdmission!=null)sourceAdmission.loaded(scripts);return scripts; }
        CanonicalSnapshot evidence() { return new CanonicalSnapshot(target.environment(),target.configurationId(),target.port(),publication.directory(),publication.platformHash(),publication.configurationHash(),publication.generatorHash()); }
        void committing() { commitAttempted = true; }
        // A COMMIT connection error has an unknown outcome even if a later rollback returns normally.
        void rolledBack() { if (!commitAttempted) rolledBack = true; }

        void committed() throws IOException {
            if (!commitAttempted || rolledBack) throw new IllegalStateException("Snapshot has no successful publication COMMIT");
            checkSource();
            var publications = copyPublications(index.publications());
            publications.computeIfAbsent(target.environment(), ignored -> new TreeMap<>()).put(target.configurationId(), publication);
            var invalidated = new TreeSet<>(index.invalidatedDev());
            if (target.environment().equals("dev")) invalidated.remove(target.configurationId());
            var updated = new Index(1, index.generatorHash(), target.environment().equals("dev")
                    ? publication.platformHash() : index.latestDevPlatformHash(),
                    target.environment().equals("dev") && index.firstDevPlatformHash() == null
                            ? publication.platformHash() : index.firstDevPlatformHash(), publications, invalidated, null);
            // Write confirmed evidence before removing the pending marker. Neither step can undo PG COMMIT.
            var confirmed=withComparisons(updated, registry, target);checkSource();
            atomicJson(state.resolve(INDEX_NAME),confirmed);
            if(sourceAdmission!=null){
                // Keep pending until the last guarded index observation has completed.
                currentIndex(registry);checkSource();
                Files.delete(checked(portDirectory(target.port()).resolve("pending.json")));
                return;
            }
            Files.delete(checked(portDirectory(target.port()).resolve("pending.json")));
            currentIndex(registry); // A generator edit during the save invalidates dev, but preserves QA/prod evidence.
        }

        @Override public void close() throws IOException {
            try {
                if (!commitAttempted || rolledBack) {
                    deleteSave(saveDirectory(publication));
                    var pending = checked(portDirectory(target.port()).resolve("pending.json"));
                    if (previousPending == null) Files.deleteIfExists(pending);
                    else atomicJson(pending, previousPending);
                }
            } finally { guard.close(); }
        }
    }

    /** Pure source observations; excluded entries are rejected before traversal, never discovered elsewhere. */
    public Map<String,String> configurationSources(EntityRootEntryPoint point) throws IOException {
        var store = solutionStores.get(point.getSchema().getId());
        if (store != null) return store.configurationSources(point);
        checkSource();
        var definition=registry().schemas().get(point.getSchema().getId());
        if (definition == null) throw new IOException("Unregistered configuration");
        var result=new TreeMap<String,String>();
        collectSources(checked(root.resolve(definition.sourcePath())),result);
        checkSource();
        return Map.copyOf(result);
    }
    private void collectSources(Path directory, Map<String,String> result) throws IOException {
        try (var children=Files.newDirectoryStream(directory)) {
            for (var child:children) {
                var name=child.getFileName().toString();
                if (java.util.Set.of(".local","secrets","node_modules","target","dist",".git").contains(name)) continue;
                checked(child);
                if (Files.isDirectory(child)) collectSources(child,result);
                else if (name.matches(".*\\.(ts|tsx|sql)")) result.put(root.relativize(child).toString().replace('\\','/'),PgSnapshotText.hash(Files.readString(child)));
            }
        }
    }
    /** Inspection never invokes currentIndex (which may invalidate/delete authoring snapshots). */
    public <T> T inspect(PublicationReadiness.Witness witness, EntityRootEntryPoint point, Object currentPayload, Inspection<T> reader) throws Exception {
        var store = solutionStores.get(point.getSchema().getId());
        if (store != null) return store.inspect(witness, point, currentPayload, reader);
        checkSource();
        processLock.lock();
        try {
            checkSource();
            var lockFile=checked(state.resolve("runtime/pg-snapshots.lock"));
            if (!Files.exists(lockFile)) return inspected(reader,false);
            try (var channel=FileChannel.open(lockFile,StandardOpenOption.WRITE);var lock=channel.lock()) {
                return inspectHeld(witness,point,currentPayload,reader);
            }
        } finally { processLock.unlock(); }
    }

    /** ROOT polling alone may defer a read while a legitimate snapshot owner is active. */
    public <T> ObservationInspection<T> inspectForObservation(PublicationReadiness.Witness witness, EntityRootEntryPoint point,
                                                             Object currentPayload, Inspection<T> reader) throws Exception {
        var store = solutionStores.get(point.getSchema().getId());
        if (store != null) return store.inspectForObservation(witness, point, currentPayload, reader);
        checkSource();
        if (!processLock.tryLock()) return inspectionBusy();
        try {
            checkSource();
            var lockFile=checked(state.resolve("runtime/pg-snapshots.lock"));
            if (!Files.exists(lockFile)) return new Inspected<>(inspected(reader,false));
            try (var channel=FileChannel.open(lockFile,StandardOpenOption.WRITE)) {
                FileLock held;
                try { held=channel.tryLock(); }
                catch (OverlappingFileLockException occupied) { return inspectionBusy(); }
                if (held==null) return inspectionBusy();
                try (held) { return new Inspected<>(inspectHeld(witness,point,currentPayload,reader)); }
            }
        } finally { processLock.unlock(); }
    }

    private <T> ObservationInspection<T> inspectionBusy() {
        checkSource();
        return new InspectionBusy<>();
    }

    private <T> T inspectHeld(PublicationReadiness.Witness witness, EntityRootEntryPoint point, Object currentPayload,
                              Inspection<T> reader) throws Exception {
        checkSource();
        boolean matches=false;
        if (witness != null) {
            var expected=witness.snapshot();var indexFile=readableIndex();
            var definition=registry().schemas().get(point.getSchema().getId());
            if (definition==null || !expected.environment().equals("dev") || expected.port()!=point.getId()+1
                    || expected.configurationId()!=definition.localNumber() || !expected.directory().matches("save-[a-zA-Z0-9-]+")) return inspected(reader,false);
            var pending=checked(portDirectory(expected.port()).resolve("pending.json"));
            if (Files.exists(indexFile) && !Files.exists(pending)) {
                var index=mapper.readValue(Files.readString(indexFile),Index.class);
                var actual=index.publications().getOrDefault(expected.environment(),Map.of()).get(expected.configurationId());
                var directory=checked(portDirectory(expected.port()).resolve(expected.directory()));
                matches=index.format()==1 && expected.generatorHash().equals(index.generatorHash()) && !index.invalidatedDev().contains(expected.configurationId())
                        && actual!=null && actual.port()==expected.port() && actual.directory().equals(expected.directory())
                        && actual.platformHash().equals(expected.platformHash()) && actual.configurationHash().equals(expected.configurationHash())
                        && actual.generatorHash().equals(expected.generatorHash())
                        && PgSnapshotText.generatorHash(root).equals(expected.generatorHash())
                        && Files.exists(checked(directory.resolve("platform.sql"))) && Files.exists(checked(directory.resolve("configuration.txt")))
                        && PgSnapshotText.hash(Files.readString(directory.resolve("platform.sql"))).equals(expected.platformHash())
                        && PgSnapshotText.hash(Files.readString(directory.resolve("configuration.txt"))).equals(expected.configurationHash())
                        && PgSnapshotText.hash(PgSnapshotText.platform(readScripts())).equals(expected.platformHash())
                        && configurationSources(point).equals(witness.configurationSources())
                        && (currentPayload==null || PgSnapshotText.hash(PgSnapshotText.configuration(currentPayload)).equals(expected.configurationHash()));
            }
        }
        return inspected(reader,matches);
    }

    private static final String INDEX_NAME = "pg-publications.json";

    private Path readableIndex() throws IOException {
        var current = checked(state.resolve(INDEX_NAME));
        return Files.exists(current) ? current : checked(state.resolve("r1-pg.json"));
    }

    private Index currentIndex(ApplicationRegistry registry) throws IOException {
        checkSource();
        var generator = PgSnapshotText.generatorHash(root);
        checkSource();
        var file = readableIndex();
        if (!Files.exists(file)) return new Index(1, generator, null, null, new TreeMap<>(), new TreeSet<>(), null);
        var index = mapper.readValue(Files.readString(file), Index.class);
        if (index.format() != 1 || index.generatorHash() == null || index.publications() == null || index.invalidatedDev() == null) {
            throw new IOException("Invalid publication index structure in " + file.getFileName());
        }
        validateTargets(index, registry);
        if (generator.equals(index.generatorHash())) return index;
        var invalidated = new TreeSet<>(index.invalidatedDev());
        var publications = copyPublications(index.publications());
        var dev = publications.remove("dev");
        if (dev != null) invalidated.addAll(dev.keySet());
        checkSource();
        // The manifest determines exact dev targets. QA/prod paths are never considered for deletion.
        for (var target : targets(registry)) if (target.environment().equals("dev")) deleteDevSnapshots(target.port());
        var updated = new Index(1, generator, null, null, publications, invalidated, null);
        updated = withComparisons(updated, registry, null);
        checkSource();
        atomicJson(state.resolve(INDEX_NAME), updated);
        return updated;
    }

    private void validateTargets(Index index, ApplicationRegistry registry) throws IOException {
        var targets = targets(registry);
        for (var env : index.publications().entrySet()) for (var entry : env.getValue().entrySet()) {
            if (!targets.contains(new Target(env.getKey(), entry.getKey(), entry.getValue().port()))) {
                throw new IOException("Snapshot target differs from the selected application manifest");
            }
            saveDirectory(entry.getValue());
        }
    }

    private List<Target> targets(ApplicationRegistry registry) {
        var result = new ArrayList<Target>();
        for (var app : registry.applications().values()) {
            if (!app.requestMode().equals("dba")) continue;
            app.targets().forEach((env, target) -> result.add(new Target(env,
                    registry.schemas().get(app.schema()).localNumber(), target.entryPointId() + 1)));
        }
        return result;
    }

    private Index withComparisons(Index index, ApplicationRegistry registry, Target justCommitted) throws IOException {
        return new Index(index.format(), index.generatorHash(), index.latestDevPlatformHash(), index.firstDevPlatformHash(), index.publications(),
                index.invalidatedDev(), compare(index, registry, justCommitted));
    }

    private Status compare(Index index, ApplicationRegistry registry) throws IOException { return compare(index, registry, null); }

    private Status compare(Index index, ApplicationRegistry registry, Target justCommitted) throws IOException {
        var targets = targets(registry);
        var available = new TreeMap<String, Boolean>();
        for (var target : targets) {
            var publication = publication(index, target.environment(), target.configurationId());
            var pending = pending(target) && !target.equals(justCommitted);
            available.put(target.environment() + "/" + target.configurationId(), !pending && present(publication));
        }
        var latest = index.latestDevPlatformHash();
        var hasLatest = false;
        for (var target : targets) if (target.environment().equals("dev") && available.get("dev/" + target.configurationId())) {
            if (publication(index, "dev", target.configurationId()).platformHash().equals(latest)) hasLatest = true;
        }
        var result = new TreeMap<Integer, Map<String, Comparison>>();
        for (var target : targets) {
            var isAvailable = available.get(target.environment() + "/" + target.configurationId());
            var current = publication(index, target.environment(), target.configurationId());
            var dev = publication(index, "dev", target.configurationId());
            var devAvailable = Boolean.TRUE.equals(available.get("dev/" + target.configurationId()));
            var comparison = new Comparison(target.port() - 1, isAvailable,
                    target.environment().equals("dev") && index.invalidatedDev().contains(target.configurationId()),
                    pending(target) && !target.equals(justCommitted),
                    isAvailable && hasLatest ? !current.platformHash().equals(latest) : null,
                    !target.environment().equals("dev") && isAvailable && devAvailable
                            ? !current.configurationHash().equals(dev.configurationHash()) : null,
                    target.environment().equals("dev") && isAvailable && index.firstDevPlatformHash() != null
                            ? !current.platformHash().equals(index.firstDevPlatformHash()) : null);
            result.computeIfAbsent(target.configurationId(), ignored -> new TreeMap<>()).put(target.environment(), comparison);
        }
        return new Status(result);
    }

    private Publication publication(Index index, String env, int configuration) {
        var publications = index.publications().get(env);
        return publications == null ? null : publications.get(configuration);
    }

    private boolean pending(Target target) throws IOException { return Files.exists(checked(portDirectory(target.port()).resolve("pending.json"))); }

    private boolean present(Publication publication) throws IOException {
        if (publication == null) return false;
        var directory = saveDirectory(publication);
        var platform = checked(directory.resolve("platform.sql"));
        var configuration = checked(directory.resolve("configuration.txt"));
        if (!Files.exists(platform) || !Files.exists(configuration)) return false;
        if (!PgSnapshotText.hash(Files.readString(platform)).equals(publication.platformHash())
                || !PgSnapshotText.hash(Files.readString(configuration)).equals(publication.configurationHash())) {
            throw new IOException("PG snapshot contents changed after publication");
        }
        return true;
    }

    private Map<String, Map<Integer, Publication>> copyPublications(Map<String, Map<Integer, Publication>> source) {
        var result = new TreeMap<String, Map<Integer, Publication>>();
        source.forEach((key, value) -> result.put(key, new TreeMap<>(value)));
        return result;
    }

    private Path portDirectory(int port) throws IOException {
        if (port < 1025 || port > 65535) throw new IOException("Invalid configurator port");
        return checked(state.resolve("build").resolve(port + "-pg"));
    }

    private Path saveDirectory(Publication publication) throws IOException {
        if (publication.directory() == null || !publication.directory().matches("save-[a-zA-Z0-9-]+")) throw new IOException("Invalid snapshot directory");
        return checked(portDirectory(publication.port()).resolve(publication.directory()));
    }

    /** Reject links/junctions, including links to another environment inside this repository. */
    private Path checked(Path path) throws IOException {
        var absolute = path.toAbsolutePath().normalize();
        if (!absolute.startsWith(root)) throw new IOException("Snapshot path escapes the repository");
        var part = root;
        for (var name : root.relativize(absolute)) {
            part = part.resolve(name);
            if (Files.isSymbolicLink(part) || Files.exists(part) && !part.toRealPath().equals(part)) {
                throw new IOException("Snapshot paths must not contain links or junctions");
            }
        }
        return absolute;
    }

    private void deleteSave(Path directory) throws IOException {
        checked(directory);
        Files.deleteIfExists(checked(directory.resolve("platform.sql")));
        Files.deleteIfExists(checked(directory.resolve("configuration.txt")));
        Files.deleteIfExists(directory);
    }

    private void deleteDevSnapshots(int port) throws IOException {
        var directory = portDirectory(port);
        if (!Files.exists(directory)) return;
        List<Path> children;
        try (var paths = Files.list(directory)) { children = paths.toList(); }
        // Validate every target before removing anything from this directory.
        for (var child : children) {
            checked(child);
            if (child.getFileName().toString().equals("pending.json")) continue;
            if (!Files.isDirectory(child) || !child.getFileName().toString().matches("save-[a-zA-Z0-9-]+")) {
                throw new IOException("Unexpected file in dev PG snapshot directory");
            }
            try (var files = Files.list(child)) {
                for (var file : files.toList()) {
                    checked(file);
                    if (!List.of("platform.sql", "configuration.txt").contains(file.getFileName().toString())) {
                        throw new IOException("Unexpected file in a PG snapshot");
                    }
                }
            }
        }
        for (var child : children) {
            if (child.getFileName().toString().equals("pending.json")) Files.delete(child);
            else deleteSave(child);
        }
    }

    private void atomicJson(Path destination, Object value) throws IOException {
        checked(destination);
        var temporary = Files.createTempFile(destination.getParent(), ".pg-index-", ".tmp");
        try {
            Files.writeString(temporary, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(value) + "\n");
            try (var channel = FileChannel.open(temporary, StandardOpenOption.WRITE)) { channel.force(true); }
            Files.move(temporary, destination, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temporary); }
    }

    private Guard acquire() throws IOException {
        checkSource();
        processLock.lock();
        FileChannel channel = null;
        FileLock held=null;
        try {
            checkSource();
            var directory = checked(state.resolve("runtime"));
            Files.createDirectories(directory);
            channel = FileChannel.open(checked(directory.resolve("pg-snapshots.lock")), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
            held=channel.lock();checkSource();
            return new Guard(channel,held);
        } catch (IOException | RuntimeException error) {
            if(held!=null)try{held.close();}catch(IOException cleanup){error.addSuppressed(cleanup);}
            if (channel != null) try { channel.close(); } catch (IOException cleanup) { error.addSuppressed(cleanup); }
            processLock.unlock();
            throw error;
        }
    }

    private final class Guard implements AutoCloseable {
        private final FileChannel channel;
        private final FileLock lock;
        Guard(FileChannel channel, FileLock lock) { this.channel = channel; this.lock = lock; }
        @Override public void close() throws IOException {
            try { try { lock.close(); } finally { channel.close(); } }
            finally { processLock.unlock(); }
        }
    }
}
