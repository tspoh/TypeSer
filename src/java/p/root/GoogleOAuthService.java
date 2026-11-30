package p.root;

import com.google.api.client.googleapis.auth.oauth2.GoogleAuthorizationCodeRequestUrl;
import com.google.api.client.googleapis.auth.oauth2.GoogleAuthorizationCodeTokenRequest;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Locale;

@Service
public final class GoogleOAuthService {
    public record Authorization(String url, String state) {
    }

    public record Identity(String issuer, String subject, String email, boolean emailVerified,
                           boolean emailAuthoritative, String name, String picture, String refreshToken) {
    }

    public record Completion(Identity identity, String intent) {}

    private final Environment environment;
    private final NetHttpTransport transport = new NetHttpTransport();
    private final GsonFactory jsonFactory = GsonFactory.getDefaultInstance();

    public GoogleOAuthService(Environment environment) {
        this.environment = environment;
    }

    public Authorization begin(EntitySchema schema, String redirectUri) {
        return begin(schema,redirectUri,"");
    }

    public Authorization begin(EntitySchema schema, String redirectUri, String intent) {
        var credentials = requireConfigured(schema);
        if (intent == null || intent.length() > 2048) throw new IllegalArgumentException("Invalid provider intent");
        var random = new byte[32];
        new SecureRandom().nextBytes(random);
        var state = Base64.getUrlEncoder().withoutPadding().encodeToString(random) + "."
                + Base64.getUrlEncoder().withoutPadding().encodeToString(intent.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var requestUrl = new GoogleAuthorizationCodeRequestUrl(credentials.id(), redirectUri,
                List.of("openid", "email", "profile"))
                .setAccessType("offline")
                .setState(state);
        requestUrl.set("prompt", "consent select_account");
        var url = requestUrl.build();
        return new Authorization(url, state);
    }

    public Completion complete(EntitySchema schema, String code, String state, String expectedState, String redirectUri) {
        var credentials = requireConfigured(schema);
        if (code == null || code.isBlank() || state == null || expectedState == null
                || !MessageDigest.isEqual(state.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                expectedState.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid Google OAuth state");
        }
        final String intent;
        try {
            if (!state.matches("[A-Za-z0-9_-]{43}\\.[A-Za-z0-9_-]{0,2731}")) throw new IllegalArgumentException();
            var encoded = state.substring(44);
            var decoded = Base64.getUrlDecoder().decode(encoded);
            intent = java.nio.charset.StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(decoded)).toString();
            if (!Base64.getUrlEncoder().withoutPadding().encodeToString(decoded).equals(encoded)) throw new IllegalArgumentException();
        } catch (IllegalArgumentException | java.nio.charset.CharacterCodingException error) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API,"Invalid Google OAuth intent");
        }
        try {
            var tokenResponse = new GoogleAuthorizationCodeTokenRequest(
                    transport, jsonFactory, credentials.id(), credentials.secret(), code, redirectUri).execute();
            var verifier = new GoogleIdTokenVerifier.Builder(transport, jsonFactory)
                    .setAudience(List.of(credentials.id()))
                    .build();
            var idToken = verifier.verify(tokenResponse.getIdToken());
            if (idToken == null) {
                throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid Google identity token");
            }
            var payload = idToken.getPayload();
            var email = payload.getEmail();
            var issuer = payload.getIssuer();
            var subject = payload.getSubject();
            var emailAt = email == null ? -1 : email.lastIndexOf('@');
            var refreshToken = tokenResponse.getRefreshToken();
            if (emailAt <= 0 || emailAt == email.length() - 1 || issuer == null || issuer.isBlank()
                    || subject == null || subject.isBlank()
                    || refreshToken == null || refreshToken.isBlank()) {
                throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Incomplete Google authentication response");
            }
            if (!issuer.equals("accounts.google.com") && !issuer.equals("https://accounts.google.com")) {
                throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Unsupported Google identity issuer");
            }
            var emailDomain = email.substring(emailAt + 1).toLowerCase(Locale.ROOT);
            var hostedDomain = payload.get("hd") instanceof String value ? value.toLowerCase(Locale.ROOT) : "";
            var authoritative = Boolean.TRUE.equals(payload.getEmailVerified())
                    && (emailDomain.equals("gmail.com") || (!hostedDomain.isBlank() && emailDomain.equals(hostedDomain)));
            return new Completion(new Identity(
                    "https://accounts.google.com",
                    subject,
                    email,
                    Boolean.TRUE.equals(payload.getEmailVerified()),
                    authoritative,
                    payload.get("name") instanceof String name ? name : email,
                    payload.get("picture") instanceof String picture ? picture : "",
                    refreshToken
            ),intent);
        } catch (IOException | java.security.GeneralSecurityException error) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Google authentication failed");
        }
    }

    private record Credentials(String id, String secret) {
        boolean available() { return !id.isBlank() && !secret.isBlank(); }
    }

    private Credentials credentials(EntitySchema schema) {
        schema.validateIdentity();
        var prefix = "auth.google.configurations." + schema.getId();
        return new Credentials(environment.getProperty(prefix + ".id", ""),
                environment.getProperty(prefix + ".key", ""));
    }

    boolean configured(EntitySchema schema) {
        return credentials(schema).available();
    }

    private Credentials requireConfigured(EntitySchema schema) {
        var credentials = credentials(schema);
        if (!credentials.available()) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Google authentication is not configured");
        }
        return credentials;
    }
}
