package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import java.util.Arrays;
import static org.junit.jupiter.api.Assertions.*;

class DeployTokenTests {
    @Test void unconfiguredSecretAlwaysDenies() {
        for (String secret : Arrays.asList(null, "", " \t")) {
            for (String token : Arrays.asList(null, "", " \t", "secret")) {
                assertThrows(ResponseStatusException.class, () -> DeployToken.require(token, null, secret));
                assertThrows(ResponseStatusException.class, () -> DeployToken.require(null, token, secret));
            }
        }
    }

    @Test void bothChannelsMustAgreeAndMatch() {
        assertDoesNotThrow(() -> DeployToken.require("secret", null, "secret"));
        assertDoesNotThrow(() -> DeployToken.require(null, "secret", "secret"));
        assertDoesNotThrow(() -> DeployToken.require("secret", "secret", "secret"));
        for (String token : Arrays.asList(null, "", " \t", "wrong"))
            assertThrows(ResponseStatusException.class, () -> DeployToken.require(null, token, "secret"));
        assertThrows(ResponseStatusException.class, () -> DeployToken.require("wrong", "secret", "secret"));
        assertThrows(ResponseStatusException.class, () -> DeployToken.require("secret", "wrong", "secret"));
    }

    @Test void deploymentControllersDenyBeforeAccessingStorage() {
        var controller = new ControllerDeploy();
        var root = new EntityRootEntryPoint(); root.setId(0);
        for (String secret : Arrays.asList(null, "", " \t")) {
            controller.deploySecret = secret;
            assertThrows(ResponseStatusException.class, () -> controller.deploymentState(root, 5110, ""));
            assertThrows(ResponseStatusException.class, () -> controller.deployJS(null, root, 5110, "", java.util.UUID.randomUUID()));
        }
    }
}
