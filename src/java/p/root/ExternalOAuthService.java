package p.root;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.math.BigInteger;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.RSAPublicKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Fixed upstream providers only. R1 identity/session admission remains in PG. */
@Service
public class ExternalOAuthService {
    public record Authorization(String url, String state, String verifier) {}
    public record Identity(String issuer, String subject, String email, boolean emailVerified,
                           boolean emailAuthoritative, String name, String picture, String refreshToken) {}
    public record Completion(Identity identity, String intent) {}
    private record Credentials(String id, String secret) {}

    private final Environment environment;

    public ExternalOAuthService(Environment environment) {
        this.environment = environment;
    }

    public Authorization begin(EntitySchema schema, String provider, String redirectUri, String intent) {
        var credentials = credentials(schema, provider);
        if (intent == null || intent.length() > 2048) throw new IllegalArgumentException("Invalid provider intent");
        var state = random() + "." + encode(intent.getBytes(StandardCharsets.UTF_8));
        var parameters = new LinkedHashMap<String, String>();
        parameters.put("client_id", credentials.id());
        parameters.put("redirect_uri", redirectUri);
        parameters.put("response_type", "code");
        parameters.put("state", state);
        parameters.put("nonce", state.substring(0, 43));
        String verifier = "";
        if (provider.equals("apple")) {
            parameters.put("scope", "email");
            parameters.put("response_mode", "form_post");
        } else {
            verifier = random();
            parameters.put("scope", "openid email profile offline_access");
            parameters.put("response_mode", "query");
            parameters.put("prompt", "select_account");
            parameters.put("code_challenge_method", "S256");
            parameters.put("code_challenge", encode(sha256(verifier)));
            // Required for domain-owner proof on corporate identities. Absence fails closed.
            parameters.put("claims", "{\"id_token\":{\"email\":{\"essential\":true},\"xms_edov\":{\"essential\":true}}}");
        }
        return new Authorization(endpoint(provider, "authorize") + "?" + form(parameters), state, verifier);
    }

    public Completion complete(EntitySchema schema, String provider, String code, String state,
                               String expectedState, String verifier, String redirectUri) {
        var credentials = credentials(schema, provider);
        if (code == null || code.isBlank() || code.length() > 8192 || !validState(state, expectedState))
            throw refused("Invalid " + label(provider) + " OAuth state");
        var intent = decodeIntent(state);
        var parameters = new LinkedHashMap<String, String>();
        parameters.put("grant_type", "authorization_code");
        parameters.put("code", code);
        parameters.put("client_id", credentials.id());
        parameters.put("client_secret", credentials.secret());
        parameters.put("redirect_uri", redirectUri);
        if (provider.equals("microsoft")) {
            if (verifier == null || !verifier.matches("[A-Za-z0-9_-]{43}")) throw refused("Microsoft PKCE verifier is missing");
            parameters.put("code_verifier", verifier);
        }
        var phase = "token exchange";
        try {
            var tokens = exchangeTokens(provider, parameters);
            var token = required(tokens, "id_token");
            phase = "signing key retrieval";
            var keys = fetchKeys(provider);
            phase = "identity token verification";
            var personalEmailPolicyVerified = provider.equals("microsoft") && environment.getProperty(
                    "auth.microsoft.configurations." + schema.getId() + ".personal-enabled", Boolean.class, false);
            var identity = verifyIdentity(provider, token, credentials.id(), state.substring(0, 43), keys,
                    personalEmailPolicyVerified);
            var refresh = required(tokens, "refresh_token");
            return new Completion(new Identity(identity.issuer(), identity.subject(), identity.email(),
                    identity.emailVerified(), identity.emailAuthoritative(), identity.name(), "", refresh), intent);
        } catch (IOException | java.security.GeneralSecurityException error) {
            throw refused(label(provider) + " " + phase + " failed");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw refused(label(provider) + " authentication interrupted");
        }
    }

    boolean validState(String state, String expectedState) {
        return state != null && expectedState != null && state.matches("[A-Za-z0-9_-]{43}\\.[A-Za-z0-9_-]{0,2731}")
                && MessageDigest.isEqual(state.getBytes(StandardCharsets.UTF_8), expectedState.getBytes(StandardCharsets.UTF_8));
    }

    private String decodeIntent(String state) {
        try {
            var encoded = state.substring(44);
            var bytes = Base64.getUrlDecoder().decode(encoded);
            if (!encode(bytes).equals(encoded)) throw new IllegalArgumentException();
            return StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .decode(java.nio.ByteBuffer.wrap(bytes)).toString();
        } catch (IllegalArgumentException | java.nio.charset.CharacterCodingException error) {
            throw refused("Invalid provider intent");
        }
    }

    Identity verifyIdentity(String provider, String token, String audience, String nonce, Map<String, Object> jwks,
                            boolean personalEmailPolicyVerified)
            throws IOException, java.security.GeneralSecurityException {
        label(provider);
        if (token.length() > 65536) throw refused("Invalid identity token");
        var parts = token.split("\\.", -1);
        if (parts.length != 3) throw refused("Invalid identity token");
        final Map<String, Object> header;
        final Map<String, Object> claims;
        final byte[] signatureBytes;
        try {
            header = json(Base64.getUrlDecoder().decode(parts[0]));
            claims = json(Base64.getUrlDecoder().decode(parts[1]));
            signatureBytes = Base64.getUrlDecoder().decode(parts[2]);
        } catch (IllegalArgumentException error) { throw refused("Invalid identity token"); }
        if (!"RS256".equals(header.get("alg")) || !(jwks.get("keys") instanceof List<?> keys))
            throw refused("Unsupported identity signature");
        var kid = required(header, "kid");
        Map<?, ?> selected = null;
        for (var candidate : keys) if (candidate instanceof Map<?, ?> key && kid.equals(key.get("kid"))) {
            if (selected != null) throw refused("Ambiguous identity signing key");
            selected = key;
        }
        if (selected == null || !"RSA".equals(selected.get("kty")) || !"sig".equals(selected.get("use"))
                || (selected.containsKey("alg") && !"RS256".equals(selected.get("alg"))))
            throw refused("Identity signing key is unavailable");
        var modulus = new BigInteger(1, Base64.getUrlDecoder().decode(required(selected, "n")));
        var exponent = new BigInteger(1, Base64.getUrlDecoder().decode(required(selected, "e")));
        if (modulus.bitLength() < 2048) throw refused("Invalid identity signing key");
        var key = KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(modulus, exponent));
        var signature = Signature.getInstance("SHA256withRSA");
        signature.initVerify(key);
        signature.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        if (!signature.verify(signatureBytes)) throw refused("Invalid identity signature");
        var now = Instant.now().getEpochSecond();
        if (!audience.equals(claims.get("aud")) || !nonce.equals(claims.get("nonce"))
                || !(claims.get("exp") instanceof Number exp) || exp.longValue() <= now
                || !(claims.get("iat") instanceof Number issued) || issued.longValue() > now + 60
                || issued.longValue() > exp.longValue()
                || (claims.containsKey("nbf") && (!(claims.get("nbf") instanceof Number before) || before.longValue() > now + 60)))
            throw refused("Invalid identity token claims");
        var issuer = required(claims, "iss");
        var subject = required(claims, "sub");
        var email = required(claims, "email");
        if (email.length() > 254 || !email.matches("[^\\s@]+@[^\\s@]+")) throw refused("Invalid provider email");
        if (provider.equals("apple")) {
            if (!issuer.equals("https://appleid.apple.com")) throw refused("Unsupported Apple identity issuer");
            if (!Boolean.TRUE.equals(claims.get("email_verified")) && !"true".equals(claims.get("email_verified")))
                throw refused("Apple did not verify the email address");
        } else {
            var tenant = required(claims, "tid");
            if (!tenant.matches("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
                    || !issuer.equals("https://login.microsoftonline.com/" + tenant + "/v2.0"))
                throw refused("Unsupported Microsoft identity issuer");
            if (selected.containsKey("issuer") && !issuer.equals(required(selected, "issuer").replace("{tenantid}", tenant)))
                throw refused("Microsoft signing key issuer does not match");
            var domainProof = claims.get("xms_edov");
            var domainOwnerVerified = Boolean.TRUE.equals(domainProof)
                    || "true".equals(domainProof) || "1".equals(domainProof);
            if (tenant.equals("9188040d-6c67-4c5b-b112-36a304b66dad")) {
                // Personal accounts lack the Entra-only claim. This opt-in requires
                // the registered app's removeUnverifiedEmailClaim=true policy.
                if (!personalEmailPolicyVerified) throw refused("Personal Microsoft sign-in is not configured");
                if (claims.containsKey("xms_edov") && !domainOwnerVerified)
                    throw refused("Microsoft did not verify the email domain owner");
            } else if (!domainOwnerVerified)
                throw refused("Microsoft did not verify the email domain owner");
            subject = tenant + ":" + subject;
        }
        if (subject.length() > 255) throw refused("Invalid provider subject");
        var name = claims.get("name") instanceof String value && !value.isBlank() ? value : email;
        return new Identity(issuer, subject, email, true, true, name, "", "");
    }

    protected Map<String, Object> exchangeTokens(String provider, Map<String, String> parameters)
            throws IOException, InterruptedException {
        return request(HttpRequest.newBuilder(URI.create(endpoint(provider, "token")))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form(parameters))).timeout(Duration.ofSeconds(20)).build());
    }

    protected Map<String, Object> fetchKeys(String provider) throws IOException, InterruptedException {
        var url = provider.equals("apple") ? "https://appleid.apple.com/auth/keys"
                : "https://login.microsoftonline.com/common/discovery/v2.0/keys";
        return request(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).GET().build());
    }

    private Map<String, Object> request(HttpRequest request) throws IOException, InterruptedException {
        try (var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NEVER).build()) {
            var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (var body = response.body()) {
                if (response.statusCode() != 200) throw new IOException("Provider request failed");
                var bytes = body.readNBytes(262145);
                if (bytes.length > 262144) throw new IOException("Provider response is too large");
                return json(bytes);
            }
        }
    }

    private Credentials credentials(EntitySchema schema, String provider) {
        label(provider);
        schema.validateIdentity();
        var prefix = "auth." + provider + ".configurations." + schema.getId();
        var id = environment.getProperty(prefix + ".id", "");
        if (id.isBlank()) throw refused(label(provider) + " authentication is not configured");
        var secret = environment.getProperty(prefix + ".key", "");
        if (provider.equals("apple")) secret = appleSecret(prefix, id);
        if (secret.isBlank()) throw refused(label(provider) + " authentication is not configured");
        return new Credentials(id, secret);
    }

    private String appleSecret(String prefix, String clientId) {
        var team = environment.getProperty(prefix + ".team", "");
        var keyId = environment.getProperty(prefix + ".key-id", "");
        var pem = environment.getProperty(prefix + ".private-key", "");
        if (team.isBlank() || keyId.isBlank() || pem.isBlank()) throw refused("Apple authentication is not configured");
        try {
            var bytes = Base64.getDecoder().decode(pem.replace("\\n", "\n").replace("-----BEGIN PRIVATE KEY-----", "")
                    .replace("-----END PRIVATE KEY-----", "").replaceAll("\\s", ""));
            var key = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(bytes));
            var now = Instant.now().getEpochSecond();
            var mapper = new ObjectMapper();
            var unsigned = encode(mapper.writeValueAsBytes(Map.of("alg", "ES256", "kid", keyId))) + "."
                    + encode(mapper.writeValueAsBytes(Map.of("iss", team, "sub", clientId, "aud", "https://appleid.apple.com", "iat", now, "exp", now + 300)));
            var signer = Signature.getInstance("SHA256withECDSAinP1363Format");
            signer.initSign(key);
            signer.update(unsigned.getBytes(StandardCharsets.US_ASCII));
            return unsigned + "." + encode(signer.sign());
        } catch (IOException | IllegalArgumentException | java.security.GeneralSecurityException error) {
            throw refused("Apple signing key is invalid");
        }
    }

    private Map<String, Object> json(byte[] bytes) throws IOException {
        return new ObjectMapper().enable(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .readValue(bytes, new TypeReference<Map<String, Object>>() {});
    }

    private String endpoint(String provider, String operation) {
        label(provider);
        return provider.equals("apple") ? "https://appleid.apple.com/auth/" + operation
                : "https://login.microsoftonline.com/common/oauth2/v2.0/" + operation;
    }

    private String label(String provider) {
        return switch (provider) {
            case "apple" -> "Apple";
            case "microsoft" -> "Microsoft";
            default -> throw refused("Unsupported authentication provider");
        };
    }

    private String required(Map<?, ?> data, String key) {
        if (!(data.get(key) instanceof String value) || value.isBlank()) throw refused("Incomplete provider authentication response");
        return value;
    }

    private String random() { var bytes = new byte[32]; new SecureRandom().nextBytes(bytes); return encode(bytes); }
    private String encode(byte[] bytes) { return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private byte[] sha256(String value) {
        try { return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.US_ASCII)); }
        catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }
    private String form(Map<String, String> values) {
        return values.entrySet().stream().map(entry -> URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8) + "="
                + URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8)).collect(java.util.stream.Collectors.joining("&"));
    }
    private Errors.ErrorCritical refused(String message) {
        return new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, message);
    }
}
