package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class ExternalOAuthServiceTests {
    @Test void microsoftUsesCommonEndpointNoncePkceAndExactRedirect() {
        var service = new ExternalOAuthService(new MockEnvironment().withProperty("auth.microsoft.configurations.fixture_a.id", "fixture_a-client")
                .withProperty("auth.microsoft.configurations.fixture_a.key", "test-secret"));
        var redirect = "https://auth.example.test/app/microsoft";
        var authorization = service.begin(schema("fixture_a"), "microsoft", redirect, "test-intent");
        var uri = URI.create(authorization.url());
        var parameters = query(uri);
        assertEquals("https://login.microsoftonline.com/common/oauth2/v2.0/authorize", uri.getScheme() + "://" + uri.getHost() + uri.getPath());
        assertEquals("fixture_a-client", parameters.get("client_id"));
        assertEquals(redirect, parameters.get("redirect_uri"));
        assertEquals(authorization.state(), parameters.get("state"));
        assertEquals(authorization.state().substring(0, 43), parameters.get("nonce"));
        assertEquals("S256", parameters.get("code_challenge_method"));
        assertFalse(authorization.url().contains(authorization.verifier()));
        assertTrue(parameters.get("claims").contains("xms_edov"));
        assertTrue(parameters.get("scope").contains("offline_access"));
        assertFalse(service.validState(authorization.state(), "other"));
        assertTrue(service.validState(authorization.state(), authorization.state()));
    }

    @Test void appleUsesFormPostAndLocallySignedShortLivedClientSecret() throws Exception {
        var pair = KeyPairGenerator.getInstance("EC");
        pair.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
        var privateKey = pair.generateKeyPair().getPrivate();
        var environment = new MockEnvironment().withProperty("auth.apple.configurations.fixture_b.id", "web-service")
                .withProperty("auth.apple.configurations.fixture_b.team", "TEAM").withProperty("auth.apple.configurations.fixture_b.key-id", "KEY")
                .withProperty("auth.apple.configurations.fixture_b.private-key", "-----BEGIN PRIVATE KEY-----\n"
                        + Base64.getEncoder().encodeToString(privateKey.getEncoded()) + "\n-----END PRIVATE KEY-----");
        var authorization = new ExternalOAuthService(environment).begin(schema("fixture_b"), "apple", "https://auth.example.test/api/return", "");
        var parameters = query(URI.create(authorization.url()));
        assertEquals("web-service", parameters.get("client_id"));
        assertEquals("form_post", parameters.get("response_mode"));
        assertEquals("email", parameters.get("scope"));
        assertEquals("code", parameters.get("response_type"));
        assertFalse(parameters.containsKey("client_secret"));
        assertEquals("", authorization.verifier());
    }

    @Test void missingScopedCredentialsDoNotFallBackToAnotherConfiguration() {
        var service = new ExternalOAuthService(new MockEnvironment().withProperty("auth.microsoft.configurations.fixture_b.id", "shared-client")
                .withProperty("auth.microsoft.configurations.fixture_b.key", "test-secret"));
        assertDoesNotThrow(() -> service.begin(schema("fixture_b"), "microsoft", "https://auth.example.test/callback", ""));
        for (var name : List.of("fixture_a", "fixture_c")) {
            var error = assertThrows(Errors.ErrorCritical.class,
                    () -> service.begin(schema(name), "microsoft", "https://auth.example.test/callback", ""));
            assertEquals("Microsoft authentication is not configured", error.getMessage());
        }
    }

    @Test void signedAppleAndCorporateMicrosoftIdentityRequireEmailOwnershipProof() throws Exception {
        var fixture = fixture();
        var service = new ExternalOAuthService(new MockEnvironment());
        var apple = claims("https://appleid.apple.com");
        apple.put("email_verified", "true");
        var identity = service.verifyIdentity("apple", sign(apple, fixture), "client", "nonce", fixture.keys(), false);
        assertEquals("person@example.test", identity.email());
        assertEquals("subject", identity.subject());
        assertTrue(identity.emailVerified() && identity.emailAuthoritative());
        var microsoft = claims("https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0");
        microsoft.put("tid", "12345678-1234-1234-1234-123456789abc");
        microsoft.put("xms_edov", true);
        identity = service.verifyIdentity("microsoft", sign(microsoft, fixture), "client", "nonce", fixture.keys(), false);
        assertEquals("12345678-1234-1234-1234-123456789abc:subject", identity.subject());
        assertTrue(identity.emailVerified() && identity.emailAuthoritative());
        microsoft.remove("xms_edov");
        microsoft.put("email_verified", true);
        var error = assertThrows(Errors.ErrorCritical.class,
                () -> service.verifyIdentity("microsoft", sign(microsoft, fixture), "client", "nonce", fixture.keys(), false));
        assertEquals("Microsoft did not verify the email domain owner", error.getMessage());
    }

    @Test void personalMicrosoftRequiresItsExactIssuerAndVerifiedEmailPolicy() throws Exception {
        var fixture = fixture();
        var service = new ExternalOAuthService(new MockEnvironment());
        var personal = claims("https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0");
        personal.put("tid", "9188040d-6c67-4c5b-b112-36a304b66dad");
        var identity = service.verifyIdentity("microsoft", sign(personal, fixture), "client", "nonce", fixture.keys(), true);
        assertEquals("9188040d-6c67-4c5b-b112-36a304b66dad:subject", identity.subject());
        assertTrue(identity.emailVerified() && identity.emailAuthoritative());
        var disabled = assertThrows(Errors.ErrorCritical.class,
                () -> service.verifyIdentity("microsoft", sign(personal, fixture), "client", "nonce", fixture.keys(), false));
        assertEquals("Personal Microsoft sign-in is not configured", disabled.getMessage());
        for (var mutation : List.<Map<String, Object>>of(
                Map.of("tid", "12345678-1234-1234-1234-123456789abc"),
                Map.of("iss", "https://evil.example.test"), Map.of("aud", "other-client"),
                Map.of("nonce", "other-nonce"), Map.of("email", ""),
                Map.of("exp", Instant.now().getEpochSecond() - 1), Map.of("xms_edov", false),
                Map.of("xms_edov", "false"), Map.of("xms_edov", "0"), Map.of("xms_edov", 1))) {
            var changed = new HashMap<>(personal); changed.putAll(mutation);
            assertThrows(Errors.ErrorCritical.class,
                    () -> service.verifyIdentity("microsoft", sign(changed, fixture), "client", "nonce", fixture.keys(), true));
        }
        var corporateKey = new HashMap<String, Object>((Map<String, Object>) ((List<?>) fixture.keys().get("keys")).getFirst());
        corporateKey.put("issuer", "https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0");
        assertThrows(Errors.ErrorCritical.class, () -> service.verifyIdentity("microsoft", sign(personal, fixture),
                "client", "nonce", Map.of("keys", List.of(corporateKey)), true));
    }

    @Test void corporateMicrosoftAcceptsOnlyAffirmativeSignedDomainProofEvenWithPersonalEnabled() throws Exception {
        var fixture = fixture();
        var service = new ExternalOAuthService(new MockEnvironment());
        var corporate = claims("https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0");
        corporate.put("tid", "12345678-1234-1234-1234-123456789abc");
        for (var proof : List.of(true, "true", "1")) {
            corporate.put("xms_edov", proof);
            assertTrue(service.verifyIdentity("microsoft", sign(corporate, fixture), "client", "nonce", fixture.keys(), true)
                    .emailAuthoritative());
        }
        for (var proof : List.of(false, "false", "0", "TRUE", "yes", 1)) {
            corporate.put("xms_edov", proof);
            assertThrows(Errors.ErrorCritical.class,
                    () -> service.verifyIdentity("microsoft", sign(corporate, fixture), "client", "nonce", fixture.keys(), true));
        }
        corporate.remove("xms_edov"); corporate.put("email_verified", true);
        assertThrows(Errors.ErrorCritical.class,
                () -> service.verifyIdentity("microsoft", sign(corporate, fixture), "client", "nonce", fixture.keys(), true));
    }

    @Test void personalEmailPolicyOptInIsScopedToTheCompletingConfiguration() throws Exception {
        var fixture = fixture();
        var environment = new MockEnvironment().withProperty("auth.microsoft.configurations.fixture_a.id", "client")
                .withProperty("auth.microsoft.configurations.fixture_a.key", "test-secret")
                .withProperty("auth.microsoft.configurations.fixture_a.personal-enabled", "true");
        var personal = claims("https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0");
        personal.put("tid", "9188040d-6c67-4c5b-b112-36a304b66dad");
        var service = new ExternalOAuthService(environment) {
            @Override protected Map<String, Object> exchangeTokens(String provider, Map<String, String> parameters) {
                try { return Map.of("id_token", sign(personal, fixture), "refresh_token", "test-refresh"); }
                catch (Exception error) { throw new AssertionError(error); }
            }
            @Override protected Map<String, Object> fetchKeys(String provider) { return fixture.keys(); }
        };
        var authorization = service.begin(schema("fixture_a"), "microsoft", "https://auth.example.test/callback", "");
        personal.put("nonce", authorization.state().substring(0, 43));
        assertTrue(service.complete(schema("fixture_a"), "microsoft", "code", authorization.state(), authorization.state(),
                authorization.verifier(), "https://auth.example.test/callback").identity().emailAuthoritative());
        environment.setProperty("auth.microsoft.configurations.fixture_a.personal-enabled", "false");
        assertThrows(Errors.ErrorCritical.class, () -> service.complete(schema("fixture_a"), "microsoft", "code", authorization.state(),
                authorization.state(), authorization.verifier(), "https://auth.example.test/callback"));
    }

    @Test void invalidSignedClaimsAndTamperedSignaturesAreRefused() throws Exception {
        var fixture = fixture();
        var service = new ExternalOAuthService(new MockEnvironment());
        for (var mutation : List.<Map<String, Object>>of(
                Map.of("iss", "https://evil.example.test"), Map.of("aud", "other-client"),
                Map.of("nonce", "other-nonce"), Map.of("exp", Instant.now().getEpochSecond() - 1),
                Map.of("email_verified", false), Map.of("email", "victim@example.test", "email_verified", false),
                Map.of("sub", ""), Map.of("iat", Instant.now().getEpochSecond() + 1000))) {
            var claims = claims("https://appleid.apple.com");
            claims.put("email_verified", true);
            claims.putAll(mutation);
            assertThrows(Errors.ErrorCritical.class,
                    () -> service.verifyIdentity("apple", sign(claims, fixture), "client", "nonce", fixture.keys(), false));
        }
        var claims = claims("https://appleid.apple.com");
        claims.put("email_verified", true);
        var parts = sign(claims, fixture).split("\\.");
        claims.put("email", "victim@example.test");
        var changed = parts[0] + "." + encode(new ObjectMapper().writeValueAsBytes(claims)) + "." + parts[2];
        assertThrows(Errors.ErrorCritical.class, () -> service.verifyIdentity("apple", changed, "client", "nonce", fixture.keys(), false));
    }

    @Test void completionBindsStatePkceIntentAndRealRefreshTokenWithoutNetwork() throws Exception {
        var fixture = fixture();
        var environment = new MockEnvironment().withProperty("auth.microsoft.configurations.fixture_a.id", "client")
                .withProperty("auth.microsoft.configurations.fixture_a.key", "test-secret");
        var exchanged = new HashMap<String, String>();
        var claims = claims("https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0");
        claims.put("tid", "12345678-1234-1234-1234-123456789abc");
        claims.put("xms_edov", true);
        var service = new ExternalOAuthService(environment) {
            @Override protected Map<String, Object> exchangeTokens(String provider, Map<String, String> parameters) {
                exchanged.putAll(parameters);
                try { return Map.of("id_token", sign(claims, fixture), "refresh_token", "test-refresh"); }
                catch (Exception error) { throw new AssertionError(error); }
            }
            @Override protected Map<String, Object> fetchKeys(String provider) { return fixture.keys(); }
        };
        var authorization = service.begin(schema("fixture_a"), "microsoft", "https://auth.example.test/callback", "bound-intent");
        claims.put("nonce", authorization.state().substring(0, 43));
        assertThrows(Errors.ErrorCritical.class, () -> service.complete(schema("fixture_a"), "microsoft", "code", authorization.state(),
                "wrong", authorization.verifier(), "https://auth.example.test/callback"));
        assertTrue(exchanged.isEmpty());
        var completion = service.complete(schema("fixture_a"), "microsoft", "code", authorization.state(), authorization.state(),
                authorization.verifier(), "https://auth.example.test/callback");
        assertEquals("bound-intent", completion.intent());
        assertEquals("test-refresh", completion.identity().refreshToken());
        assertEquals(authorization.verifier(), exchanged.get("code_verifier"));
        assertEquals("https://auth.example.test/callback", exchanged.get("redirect_uri"));
    }

    @Test void providerTransportDiagnosticsNameTheStageWithoutExposingExceptionDetails() {
        var environment = new MockEnvironment().withProperty("auth.microsoft.configurations.fixture_a.id", "client")
                .withProperty("auth.microsoft.configurations.fixture_a.key", "test-secret");
        for (var phase : List.of("token exchange", "signing key retrieval", "identity token verification")) {
            var service = new ExternalOAuthService(environment) {
                @Override protected Map<String, Object> exchangeTokens(String provider, Map<String, String> parameters) throws java.io.IOException {
                    if (phase.equals("token exchange")) throw new java.io.IOException("private-provider-token");
                    return Map.of("id_token", "synthetic-token", "refresh_token", "synthetic-refresh");
                }
                @Override protected Map<String, Object> fetchKeys(String provider) throws java.io.IOException {
                    if (phase.equals("signing key retrieval")) throw new java.io.IOException("private-provider-token");
                    return Map.of();
                }
                @Override Identity verifyIdentity(String provider, String token, String audience, String nonce, Map<String, Object> jwks,
                                                  boolean personalEmailPolicyVerified) throws java.io.IOException {
                    throw new java.io.IOException("private-provider-token");
                }
            };
            var authorization = service.begin(schema("fixture_a"), "microsoft", "https://auth.example.test/callback", "");
            var error = assertThrows(Errors.ErrorCritical.class, () -> service.complete(schema("fixture_a"), "microsoft", "synthetic-code",
                    authorization.state(), authorization.state(), authorization.verifier(), "https://auth.example.test/callback"));
            assertEquals("Microsoft " + phase + " failed", error.getMessage());
        }
    }

    private record Fixture(java.security.KeyPair pair, Map<String, Object> keys) {}
    private Fixture fixture() throws Exception {
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var pair = generator.generateKeyPair();
        var key = (RSAPublicKey) pair.getPublic();
        return new Fixture(pair, Map.of("keys", List.of(Map.of("kid", "test-key", "kty", "RSA", "use", "sig", "alg", "RS256",
                "n", encode(unsigned(key.getModulus())), "e", encode(unsigned(key.getPublicExponent()))))));
    }
    private byte[] unsigned(java.math.BigInteger value) {
        var bytes = value.toByteArray();
        return bytes[0] == 0 ? java.util.Arrays.copyOfRange(bytes, 1, bytes.length) : bytes;
    }
    private HashMap<String, Object> claims(String issuer) {
        return new HashMap<>(Map.of("iss", issuer, "sub", "subject", "aud", "client", "nonce", "nonce",
                "exp", Instant.now().getEpochSecond() + 300, "iat", Instant.now().getEpochSecond(), "email", "person@example.test"));
    }
    private String sign(Map<String, Object> claims, Fixture fixture) throws Exception {
        var mapper = new ObjectMapper();
        var unsigned = encode(mapper.writeValueAsBytes(Map.of("alg", "RS256", "kid", "test-key"))) + "." + encode(mapper.writeValueAsBytes(claims));
        var signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(fixture.pair().getPrivate());
        signature.update(unsigned.getBytes(StandardCharsets.US_ASCII));
        return unsigned + "." + encode(signature.sign());
    }
    private String encode(byte[] bytes) { return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private EntitySchema schema(String id) { var schema = new EntitySchema(); schema.setId(id); schema.setLocalNumber(id.equals("fixture_b") ? 2 : id.equals("fixture_a") ? 4 : 3); return schema; }
    private Map<String, String> query(URI uri) {
        return java.util.Arrays.stream(uri.getRawQuery().split("&")).map(value -> value.split("=", 2))
                .collect(java.util.stream.Collectors.toMap(value -> URLDecoder.decode(value[0], StandardCharsets.UTF_8),
                        value -> URLDecoder.decode(value[1], StandardCharsets.UTF_8)));
    }
}
