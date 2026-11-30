package p.root;

import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;

@RestController
@Profile("!prod & !qa & (dev | local_prod | local_qa)")
public class ControllerPgStatus {
    private final PgPublicationSnapshots snapshots;
    public ControllerPgStatus(PgPublicationSnapshots snapshots) { this.snapshots = snapshots; }

    @GetMapping("/api/pg-status")
    public ResponseEntity<PgPublicationSnapshots.Status> status() throws IOException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(snapshots.status());
    }
}
