package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;

// Same guarded JDBC paths as the exchange step. Only this step admits the new installer.
final class AccountingUpgradeIT {
    @Test
    void upgrade(@TempDir Path directory) throws Exception {
        ExchangeUpgradeIT.runFixture(directory, true);
    }
}
