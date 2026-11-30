package p.dev;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import p.root.ApplicationRegistry;
import p.root.PublicationReadiness;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.file.StandardCopyOption;
import java.nio.channels.FileChannel;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;

/** A durable attempt gate, never proof of database compatibility or permission to retry. */
@Component
@Profile("dev")
@ConditionalOnProperty(name = "typeser.launcher.managed", havingValue = "true")
public class FirstPublicationEvidence {
    private final Path root;
    private final ObjectMapper mapper = new ObjectMapper();
    private final java.util.Map<String,Attempt> attempts = new java.util.LinkedHashMap<>();

    private enum Phase { TS_RUNNING, TS_DONE, SITES_RUNNING, SITES_DONE, PG_RUNNING, PG_DONE, COMPLETE, ATTENTION }
    public record Preparation(String phase,String completedSourceStep,String code) {}
    /** Java-only, per-call fence; capture it before reading publication or sources. */
    public static final class Observation {
        private final FirstPublicationEvidence owner;
        private final String run,schema;
        private final Attempt attempt;
        private final Phase phase;
        private final Map<String,String> sources;
        private Observation(FirstPublicationEvidence owner,String run,String schema,Attempt attempt){
            this.owner=owner;this.run=run;this.schema=schema;this.attempt=attempt;
            this.phase=attempt==null?null:attempt.phase;this.sources=attempt==null?null:attempt.sources;
        }
    }
    public sealed interface ObservationResult permits Observed,ObservationChanged {}
    public record Observed(String runId,String schema,Preparation preparation,PublicationReadiness.Check publication) implements ObservationResult {}
    public record ObservationChanged(String runId,String schema,String code) implements ObservationResult {}
    /** A capability owned by this Java instance; never accepted from browser JSON. */
    public static final class Attempt {
        private final FirstPublicationEvidence owner;
        private final String run,schema;
        private final int entry;
        private final p.root.PgPublicationSnapshots snapshots;
        private final PublicationReadiness.Facts target;
        private Phase phase=Phase.TS_RUNNING;
        private java.util.Map<String,String> sources;
        private String completed="",code="in_progress",saveId;
        private Attempt(FirstPublicationEvidence owner,String run,p.root.EntityRootEntryPoint point,
                        PublicationReadiness.Facts target,p.root.PgPublicationSnapshots snapshots,java.util.Map<String,String> sources){
            this.owner=owner;this.run=run;this.schema=point.getSchema().getId();this.entry=point.getId();
            this.target=target;this.snapshots=snapshots;this.sources=java.util.Map.copyOf(sources);
        }
    }
    public FirstPublicationEvidence() { this(ApplicationRegistry.projectRoot()); }
    FirstPublicationEvidence(Path root) { this.root = root.toAbsolutePath().normalize(); }
    public record State(int format, String root, String runId, String schema, String phase, String serverOutcome,
                        String sourceOutcome, String verifiedRunId, PublicationReadiness.Witness witness) {
        // A persisted record alone never establishes current compatibility.
        public String getCompatibility() { return witness==null?"unproven":"requires_read_only_verification"; }
    }

    public synchronized State state(String schema) throws IOException {
        var file=checked(schema);
        if (!Files.exists(file)) return null;
        var value=mapper.readValue(Files.readString(file),java.util.LinkedHashMap.class);
        if (!root.toString().equals(value.get("root")) || !schema.equals(value.get("schema"))) throw new IOException("First-publication evidence owner mismatch");
        var witness=value.get("witness")==null ? null : mapper.convertValue(value.get("witness"),PublicationReadiness.Witness.class);
        return new State(value.get("format") instanceof Number n?n.intValue():0,root.toString(),(String)value.get("runId"),schema,(String)value.get("phase"),
                (String)value.get("serverOutcome"),(String)value.get("sourceOutcome"),(String)value.get("verifiedRunId"),witness);
    }
    public boolean hasClaim(String schema) throws IOException { return state(schema)!=null; }

    public synchronized Attempt beginTs(p.root.EntityRootEntryPoint point,String run,PublicationReadiness.Facts facts,
                                       p.root.PgPublicationSnapshots snapshots,java.util.Map<String,String> sources)throws IOException {
        var schema=point.getSchema().getId();
        java.util.Objects.requireNonNull(snapshots);java.util.Objects.requireNonNull(sources);
        if(attempts.containsKey(schema))throw new IllegalStateException("first_preparation_already_started");
        if(!schema.equals(facts.schema())||!"0".equals(facts.revision()))throw new IllegalStateException("first_preparation_target_changed");
        var claimed=claim(schema,run,"0");
        if(!Integer.valueOf(1).equals(claimed.get("ok")))throw new IllegalStateException("first_preparation_reconciliation_required");
        var attempt=new Attempt(this,run,point,facts,snapshots,sources);
        attempts.put(schema,attempt);return attempt;
    }
    public synchronized Attempt beginSites(p.root.EntityRootEntryPoint point,String run,PublicationReadiness.Facts facts,
                                          java.util.Map<String,String> current){
        var attempt=required(point,run);
        if(attempt.phase!=Phase.TS_DONE)throw new IllegalStateException("first_preparation_step_unavailable");
        requireCurrent(attempt,facts,current);attempt.phase=Phase.SITES_RUNNING;attempt.code="in_progress";return attempt;
    }
    /** The caller has authenticated this exact PG request before reserving its phase. */
    public void reservePg(p.root.EntityRootEntryPoint point,String run,PublicationReadiness.Facts facts)throws Exception {
        Attempt attempt;
        synchronized(this){attempt=required(point,run);if(attempt.phase!=Phase.SITES_DONE)throw new IllegalStateException("first_preparation_step_unavailable");}
        var current=attempt.snapshots.configurationSources(point);
        synchronized(this){
            if(required(point,run)!=attempt||attempt.phase!=Phase.SITES_DONE)throw new IllegalStateException("first_preparation_step_unavailable");
            requireCurrent(attempt,facts,current);attempt.phase=Phase.PG_RUNNING;attempt.code="in_progress";
        }
    }
    public synchronized void sourcesDone(Attempt attempt,java.util.Map<String,String> actual,String saveId){
        requireAttempt(attempt);
        var confirmed=java.util.Map.copyOf(actual);var identity=java.util.Objects.requireNonNull(saveId);
        if(attempt.phase==Phase.TS_RUNNING){attempt.phase=Phase.TS_DONE;attempt.completed="ts";}
        else if(attempt.phase==Phase.SITES_RUNNING){attempt.phase=Phase.SITES_DONE;attempt.completed="sites";}
        else throw new IllegalStateException("first_preparation_step_unavailable");
        attempt.sources=confirmed;attempt.saveId=identity;attempt.code="source_confirmed";
    }
    public synchronized void attention(Attempt attempt,String code){requireAttempt(attempt);attempt.phase=Phase.ATTENTION;attempt.code=code;}
    public synchronized void pgUnconfirmed(p.root.EntityRootEntryPoint point,String run){
        var attempt=required(point,run);if(attempt.phase==Phase.PG_RUNNING){attempt.phase=Phase.ATTENTION;attempt.code="pg_admission_or_outcome_unconfirmed";}
    }
    public synchronized void requireManualPublicationAvailable(p.root.EntityRootEntryPoint point){
        var attempt=attempts.get(point.getSchema().getId());
        if(attempt!=null&&attempt.phase!=Phase.COMPLETE&&attempt.phase!=Phase.ATTENTION)throw new IllegalStateException("first_preparation_in_progress");
    }
    public synchronized Observation observation(p.root.EntityRootEntryPoint point,String run){
        var schema=point.getSchema().getId();var attempt=attempts.get(schema);
        if(attempt!=null)required(point,run);
        return new Observation(this,java.util.Objects.requireNonNull(run),schema,attempt);
    }
    public ObservationResult preparation(Observation observation,java.util.Map<String,String> current,
                                         PublicationReadiness.Check publication)throws IOException {
        if(observation==null||observation.owner!=this)throw new IllegalStateException("first_preparation_owner_mismatch");
        java.util.Objects.requireNonNull(current);java.util.Objects.requireNonNull(publication);
        var claimed=hasClaim(observation.schema);
        synchronized(this){
            var attempt=attempts.get(observation.schema);
            if(attempt!=observation.attempt||attempt!=null&&(attempt.phase!=observation.phase||attempt.sources!=observation.sources))
                return new ObservationChanged(observation.run,observation.schema,"observation_changed");
            Preparation preparation;
            if(attempt==null){
                preparation=publication.confirmed()?new Preparation("confirmed","","reuse"):
                        new Preparation(claimed?"attention":"not_attempted","",claimed?"first_preparation_reconciliation_required":"not_attempted");
                return new Observed(observation.run,observation.schema,preparation,publication);
            }
            if(attempt.phase==Phase.TS_DONE||attempt.phase==Phase.SITES_DONE)requireCurrent(attempt,publication.database(),current);
            if(attempt.phase==Phase.PG_DONE||attempt.phase==Phase.COMPLETE){
                if(!attempt.sources.equals(current)){attempt.phase=Phase.ATTENTION;attempt.code="first_preparation_sources_changed";}
                else if(publication.confirmed()&&publication.observedInRun())return new Observed(observation.run,observation.schema,new Preparation("complete",attempt.completed,"confirmed_current"),publication);
            }
            preparation=new Preparation(attempt.phase.name().toLowerCase(java.util.Locale.ROOT),attempt.completed,attempt.phase==Phase.PG_DONE?publication.code():attempt.code);
            return new Observed(observation.run,observation.schema,preparation,publication);
        }
    }
    private Attempt required(p.root.EntityRootEntryPoint point,String run){
        var attempt=attempts.get(point.getSchema().getId());
        if(attempt==null||attempt.owner!=this||!attempt.run.equals(run)||attempt.entry!=point.getId())throw new IllegalStateException("first_preparation_owner_mismatch");
        return attempt;
    }
    private void requireAttempt(Attempt attempt){if(attempt==null||attempt.owner!=this||attempts.get(attempt.schema)!=attempt)throw new IllegalStateException("first_preparation_owner_mismatch");}
    private void requireCurrent(Attempt attempt,PublicationReadiness.Facts facts,java.util.Map<String,String> current){
        if(!attempt.target.systemIdentifier().equals(facts.systemIdentifier())||!attempt.target.databaseOid().equals(facts.databaseOid())
                ||!attempt.schema.equals(facts.schema())||!"0".equals(facts.revision())||!attempt.sources.equals(current)){
            attempt.phase=Phase.ATTENTION;attempt.code="first_preparation_inputs_changed";throw new IllegalStateException(attempt.code);
        }
    }
    private void replace(String schema, State value) throws IOException {
        var temporary=checked(schema+"_"+UUID.randomUUID().toString().replace("-",""));
        writeNew(temporary,value);Files.move(temporary,checked(schema),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    }
    public synchronized void confirmed(String schema, String runId, PublicationReadiness.Witness witness) throws IOException {
        var old=state(schema);if(old==null || !witness.database().schema().equals(schema) || !witness.database().initialized()) throw new IOException("Confirmed publication requires its existing attempt and real initialized DBA1");
        if(old.witness()!=null) {
            var known=old.witness().database();var current=witness.database();
            if(known.systemIdentifier().equals(current.systemIdentifier()) && known.databaseOid().equals(current.databaseOid()) && known.schema().equals(current.schema())
                    && new java.math.BigInteger(known.revision()).compareTo(new java.math.BigInteger(current.revision()))>=0) throw new IOException("Stale or ambiguous commit confirmation cannot replace the current publication");
        }
        replace(schema,new State(2,root.toString(),runId,schema,"publication_confirmed","committed","pending",null,witness));
        var attempt=attempts.get(schema);
        if(attempt!=null){
            if(attempt.run.equals(runId)&&attempt.phase==Phase.PG_RUNNING&&attempt.sources.equals(witness.configurationSources())){attempt.phase=Phase.PG_DONE;attempt.code="source_pending";}
            else{attempt.phase=Phase.ATTENTION;attempt.code="first_preparation_publication_changed";}
        }
    }
    public synchronized void source(String schema,String runId,String id,String outcome) throws IOException {
        var old=state(schema);
        if(old==null || old.witness()==null || !runId.equals(old.runId()) || !id.equals(old.witness().id()) || !java.util.Set.of("not_required","synchronized","committed_ts_sync_failed","source_confirmation_unknown").contains(outcome)) throw new IOException("Source confirmation does not match the current committed publication");
        replace(schema,new State(old.format(),old.root(),old.runId(),schema,old.phase(),old.serverOutcome(),outcome,
                java.util.Set.of("not_required","synchronized").contains(outcome)?runId:null,old.witness()));
        var attempt=attempts.get(schema);
        if(attempt!=null&&attempt.run.equals(runId)&&attempt.phase==Phase.PG_DONE){
            if(java.util.Set.of("not_required","synchronized").contains(outcome)){attempt.phase=Phase.COMPLETE;attempt.code="confirmed_current";}
            else{attempt.phase=Phase.ATTENTION;attempt.code=outcome;}
        }
    }
    public synchronized void observed(String schema,String runId,String id) throws IOException {
        var old=state(schema);if(old==null || old.witness()==null || !id.equals(old.witness().id()))throw new IOException("Publication changed during observation");
        replace(schema,new State(old.format(),old.root(),old.runId(),schema,old.phase(),old.serverOutcome(),old.sourceOutcome(),runId,old.witness()));
    }
    public PublicationReadiness.Check compare(State state,PublicationReadiness.Facts facts,boolean snapshotMatches,String runId) {
        if(state==null || state.format()!=2 || state.witness()==null) return new PublicationReadiness.Check(false,state==null?"not_attempted":"pending".equals(state.serverOutcome())?"attempt_claimed_once":"unproven",state==null?null:state.serverOutcome(),state==null?null:state.sourceOutcome(),facts,null,false);
        var databaseMatches=PublicationReadiness.matches(state.witness(),facts);
        var sourceComplete=java.util.Set.of("not_required","synchronized").contains(state.sourceOutcome()==null?"":state.sourceOutcome());
        boolean confirmed=databaseMatches && snapshotMatches && "committed".equals(state.serverOutcome()) && sourceComplete;
        return new PublicationReadiness.Check(confirmed,confirmed?"confirmed_current":!databaseMatches?"database_identity_or_revision_drift":!snapshotMatches?"snapshot_or_source_drift":!sourceComplete?"source_"+(state.sourceOutcome()==null?"unconfirmed":state.sourceOutcome()):"unproven",
                state.serverOutcome(),state.sourceOutcome(),facts,state.witness().id(),confirmed && runId.equals(state.verifiedRunId()));
    }

    private void writeNew(Path file, Object value) throws IOException {
        var bytes = ByteBuffer.wrap(mapper.writeValueAsString(value).getBytes(StandardCharsets.UTF_8));
        try (var channel = FileChannel.open(file, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
            while (bytes.hasRemaining()) channel.write(bytes);
            channel.force(true);
        }
    }

    private Path checked(String schema) throws IOException {
        if (!schema.matches("[a-z][a-z0-9_]*")) throw new IOException("Invalid first-publication schema");
        var target = root.resolve(".local/launcher/first-publication/" + schema + ".json");
        var cursor = root.getRoot();
        for (var part : target) {
            cursor = cursor.resolve(part);
            if (Files.isSymbolicLink(cursor) || Files.exists(cursor, LinkOption.NOFOLLOW_LINKS) && !cursor.toRealPath().equals(cursor)) throw new IOException("Linked first-publication evidence path");
        }
        return target;
    }

    public synchronized Map claim(String schema, String runId, String pgVersion) throws IOException {
        if (!runId.matches("[a-f0-9-]{36}") || !pgVersion.matches("[0-9]+")) throw new IOException("Invalid first-publication evidence identity");
        var file = checked(schema);
        if (Files.exists(file)) return Map.of("ok", 0, "code", "first_publication_attempt_exists", "publication_outcome", "reconcile_required");
        if (!pgVersion.equals("0")) return Map.of("ok", 0, "code", "compatibility_unproven", "publication_outcome", "not_started");
        Files.createDirectories(file.getParent()); checked(schema);
        var value = new State(2,root.toString(),runId,schema,"claimed_once","pending","pending",null,null);
        writeNew(file,value);
        return Map.of("ok", 1, "claim", "created_once");
    }

    public synchronized void outcome(String schema, String runId, String outcome) throws IOException {
        var old=state(schema);
        if (old==null || !runId.equals(old.runId())) throw new IOException("First-publication evidence owner mismatch");
        var attempt=attempts.get(schema);
        if(attempt!=null&&attempt.run.equals(runId)&&attempt.phase==Phase.PG_RUNNING){attempt.phase=Phase.ATTENTION;attempt.code=outcome;}
        // Attempt outcomes cannot overwrite a different known COMMIT. Pending snapshot and DB
        // observations independently block readiness after a later uncertain/failed publication.
        if(old.witness()!=null)return;
        replace(schema,new State(old.format(),old.root(),old.runId(),schema,old.phase(),outcome,old.sourceOutcome(),old.verifiedRunId(),old.witness()));
    }
}
