package p.dev;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

class FirstPublicationEvidenceTests {
    @TempDir Path root;
    @Test void claimSurvivesReloadAndOutcomeNeverGrantsRetryOrCompatibility() throws Exception {
        var run=UUID.randomUUID().toString();var evidence=new FirstPublicationEvidence(root);
        assertThat(evidence.claim("fixture_b",run,"0")).containsEntry("ok",1);
        evidence.outcome("fixture_b",run,"commit_unknown");
        assertThat(new FirstPublicationEvidence(root).claim("fixture_b",run,"0")).containsEntry("code","first_publication_attempt_exists");
        assertThat(Files.readString(root.resolve(".local/launcher/first-publication/fixture_b.json"))).contains("commit_unknown","unproven");
        assertThatThrownBy(() -> evidence.outcome("fixture_b",UUID.randomUUID().toString(),"committed")).hasMessageContaining("owner mismatch");
    }
    @Test void alreadyPublishedWithoutEvidenceIsUnprovenAndDoesNotWriteClaim() throws Exception {
        assertThat(new FirstPublicationEvidence(root).claim("fixture_b",UUID.randomUUID().toString(),"2")).containsEntry("code","compatibility_unproven");
        assertThat(Files.exists(root.resolve(".local"))).isFalse();
    }
    @Test void rejectsEscapingSchemaBeforeWriting() {
        assertThatThrownBy(() -> new FirstPublicationEvidence(root).claim("../escape",UUID.randomUUID().toString(),"0")).isInstanceOf(java.io.IOException.class);
        assertThat(Files.exists(root.resolve(".local"))).isFalse();
    }
    private p.root.PublicationReadiness.Witness witness(String revision) {
        return new p.root.PublicationReadiness.Witness(UUID.randomUUID().toString(),new p.root.PublicationReadiness.Facts("cluster-1","oid-2","fixture_b",revision,"admin","admin",1),
                new p.root.PgPublicationSnapshots.CanonicalSnapshot("dev",2,5201,"save-fixture","a".repeat(64),"b".repeat(64),"c".repeat(64)),java.util.Map.of("md.tsx","d".repeat(64)));
    }
    @Test void knownCommitRequiresIndependentDbSnapshotAndSourceCompletionForRepeatReadiness() throws Exception {
        var run=UUID.randomUUID().toString();var store=new FirstPublicationEvidence(root);store.claim("fixture_b",run,"0");var witness=witness("1");store.confirmed("fixture_b",run,witness);
        assertThat(store.state("fixture_b").phase()).isEqualTo("publication_confirmed");
        assertThat(store.compare(store.state("fixture_b"),witness.database(),true,run).confirmed()).isFalse();
        store.source("fixture_b",run,witness.id(),"not_required");
        assertThat(store.compare(store.state("fixture_b"),witness.database(),true,run).confirmed()).isTrue();
        store.outcome("fixture_b",run,"not_started");assertThat(store.compare(store.state("fixture_b"),witness.database(),true,run).confirmed()).isTrue();
        store.outcome("fixture_b",run,"commit_unknown");assertThat(store.state("fixture_b").serverOutcome()).isEqualTo("committed");
        assertThat(store.compare(store.state("fixture_b"),witness.database(),false,run).confirmed()).isFalse();
        assertThat(store.compare(store.state("fixture_b"),witness.database(),false,run).confirmed()).isFalse();
        var otherRun=UUID.randomUUID().toString();assertThat(store.compare(store.state("fixture_b"),witness.database(),true,otherRun).observedInRun()).isFalse();
        store.observed("fixture_b",otherRun,witness.id());assertThat(store.compare(store.state("fixture_b"),witness.database(),true,otherRun).observedInRun()).isTrue();
        assertThat(store.claim("fixture_b",otherRun,"1")).containsEntry("code","first_publication_attempt_exists");
    }
    @Test void laterOrdinarySaveReplacesWitnessAndRequiresItsOwnSourceResult() throws Exception {
        var run=UUID.randomUUID().toString();var store=new FirstPublicationEvidence(root);store.claim("fixture_b",run,"0");var first=witness("1");store.confirmed("fixture_b",run,first);store.source("fixture_b",run,first.id(),"not_required");
        var later=witness("2");assertThat(store.compare(store.state("fixture_b"),later.database(),true,run).confirmed()).isFalse();
        store.confirmed("fixture_b",run,later);assertThat(store.compare(store.state("fixture_b"),later.database(),true,run).confirmed()).isFalse();
        assertThatThrownBy(()->store.confirmed("fixture_b",run,first)).isInstanceOf(java.io.IOException.class).hasMessageContaining("Stale");
        assertThat(store.state("fixture_b").witness().id()).isEqualTo(later.id());
        assertThatThrownBy(()->store.source("fixture_b",run,first.id(),"synchronized")).isInstanceOf(java.io.IOException.class);
        store.source("fixture_b",run,later.id(),"committed_ts_sync_failed");assertThat(store.compare(store.state("fixture_b"),later.database(),true,run).code()).isEqualTo("source_committed_ts_sync_failed");
        var repaired=witness("3");store.confirmed("fixture_b",run,repaired);store.source("fixture_b",run,repaired.id(),"synchronized");assertThat(store.compare(store.state("fixture_b"),repaired.database(),true,run).confirmed()).isTrue();
    }
    @Test void oldCommittedReceiptOrUnknownOutcomeCannotInventWitness() throws Exception {
        var run=UUID.randomUUID().toString();var store=new FirstPublicationEvidence(root);store.claim("fixture_b",run,"0");store.outcome("fixture_b",run,"committed");
        assertThat(store.compare(store.state("fixture_b"),witness("1").database(),true,run).confirmed()).isFalse();
        store.outcome("fixture_b",run,"commit_unknown");assertThat(store.compare(store.state("fixture_b"),witness("1").database(),true,run).confirmed()).isFalse();
        assertThat(store.state("fixture_b").witness()).isNull();
    }
}
