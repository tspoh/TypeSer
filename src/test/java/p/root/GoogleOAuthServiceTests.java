package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.stream.Collectors;
import static org.junit.jupiter.api.Assertions.*;

class GoogleOAuthServiceTests {
    @Test void authorizationRequestUsesServerConfigurationExactRedirectAndState() {
        var service = new GoogleOAuthService(configured("fixture_b", "new-client.apps.googleusercontent.com", "secret"));
        var redirect = "https://auth.fixture.example.test/fixture-callback/google";
        var authorization = service.begin(schema("fixture_b", 2), redirect);
        var query = Arrays.stream(URI.create(authorization.url()).getRawQuery().split("&"))
                .map(value -> value.split("=", 2)).collect(Collectors.toMap(
                        value -> URLDecoder.decode(value[0], StandardCharsets.UTF_8),
                        value -> URLDecoder.decode(value.length == 2 ? value[1] : "", StandardCharsets.UTF_8)));
        assertFalse(authorization.state().isBlank());
        assertEquals("new-client.apps.googleusercontent.com", query.get("client_id"));
        assertEquals(redirect, query.get("redirect_uri"));
        assertEquals(authorization.state(), query.get("state"));
        assertEquals("offline", query.get("access_type"));
        assertEquals("consent select_account", query.get("prompt"));
    }

    @Test void missingServerConfigurationFailsClosed() {
        var service = new GoogleOAuthService(new MockEnvironment());
        assertThrows(Errors.ErrorCritical.class, () -> service.begin(schema("fixture_b", 2), "https://auth.example.test/callback"));
    }

    @Test void everyConfigurationUsesOnlyItsOwnClient() {
        var environment = configured("fixture_a", "client-a", "secret-a");
        environment.setProperty("auth.google.configurations.fixture_b.id", "client-b");
        environment.setProperty("auth.google.configurations.fixture_b.key", "secret-b");
        environment.setProperty("auth.google.configurations.fixture_c.id", "client-c");
        environment.setProperty("auth.google.configurations.fixture_c.key", "secret-c");
        var service = new GoogleOAuthService(environment);
        for (var pair : new String[][]{{"fixture_a", "client-a"}, {"fixture_b", "client-b"}, {"fixture_c", "client-c"}}) {
            assertEquals(pair[1], clientId(service.begin(schema(pair[0], 2), "https://auth.example.test/callback")));
        }
    }

    @Test void incompleteCredentialsNeverFallBackToSharedOrOtherConfigurationKeys() {
        for (var pair : new String[][]{{"", ""}, {"partial-client", ""}, {"", "partial-secret"}}) {
            var environment = configured("fixture_b", "client-b", "secret-b");
            environment.setProperty("auth.google.id", "unscoped-client");
            environment.setProperty("auth.google.key", "unscoped-secret");
            environment.setProperty("auth.google.configurations.fixture_a.id", pair[0]);
            environment.setProperty("auth.google.configurations.fixture_a.key", pair[1]);
            var service = new GoogleOAuthService(environment);
            assertTrue(service.configured(schema("fixture_b", 2)));
            assertEquals("client-b", clientId(service.begin(schema("fixture_b", 2), "https://auth.example.test/callback")));
            for (var target : new EntitySchema[]{schema("fixture_a", 4), schema("fixture_c", 3)}) {
                assertFalse(service.configured(target));
                var startError = assertThrows(Errors.ErrorCritical.class, () -> service.begin(target, "https://auth.example.test/callback"));
                assertEquals("Google authentication is not configured", startError.getMessage());
                var callbackError = assertThrows(Errors.ErrorCritical.class,
                        () -> service.complete(target, "code", "state", "state", "https://auth.example.test/callback"));
                assertEquals("Google authentication is not configured", callbackError.getMessage());
            }
        }
    }

    @Test void scopedClientStartsWithoutUnscopedCredentialsAndRejectsMismatchedState() {
        var service = new GoogleOAuthService(configured("fixture_a", "client-a", "secret-a"));
        assertEquals("client-a", clientId(service.begin(schema("fixture_a", 4), "https://auth.example.test/callback")));
        var error = assertThrows(Errors.ErrorCritical.class,
                () -> service.complete(schema("fixture_a", 4), "code", "received", "expected", "https://auth.example.test/callback"));
        assertEquals("Invalid Google OAuth state", error.getMessage());
    }

    private MockEnvironment configured(String schema, String id, String secret) {
        return new MockEnvironment().withProperty("auth.google.configurations." + schema + ".id", id)
                .withProperty("auth.google.configurations." + schema + ".key", secret);
    }
    private EntitySchema schema(String id, int localNumber) {
        var schema = new EntitySchema(); schema.setId(id); schema.setLocalNumber(localNumber); return schema;
    }
    private String clientId(GoogleOAuthService.Authorization authorization) {
        return Arrays.stream(URI.create(authorization.url()).getRawQuery().split("&")).map(value -> value.split("=", 2))
                .filter(value -> value[0].equals("client_id")).map(value -> URLDecoder.decode(value[1], StandardCharsets.UTF_8))
                .findFirst().orElseThrow();
    }
}
