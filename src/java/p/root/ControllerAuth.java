package p.root;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import p.App;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

@RestController
@Slf4j
public class ControllerAuth {
    @Autowired
    CServicePgAuth pgAuth;
    @Autowired
    CServicePgDba pgDba;
    @Autowired
    CServicePgRuntime pgRuntime;
    @Autowired
    GoogleOAuthService googleOAuth;
    @Autowired
    ExternalOAuthService externalOAuth;
    @Value("${auth.apple.enabled:false}")
    boolean appleSignInEnabled;
    @Value("${auth.microsoft.enabled:false}")
    boolean microsoftSignInEnabled;
    @Value("#{environment.matchesProfiles('dev')}")
    boolean sourceAuthoringAllowed;
    @Autowired
    ObjectProvider<DevAuthResolver> devAuthResolver;
    @Autowired
    App.AppCtx appCtx;
    @Autowired
    BrowserSessionService browserSessions;

    @ExceptionHandler(Errors.ErrorCritical.class)
    void rejectAuthRequest(Errors.ErrorCritical error, jakarta.servlet.http.HttpServletResponse response) {
        if (error.errorCode != Errors.ErrorCode.WRONG_CORE_SITE_API) throw error;
        response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_FORBIDDEN);
        response.setHeader("Cache-Control", "no-store");
        var detail = safeAuthRefusal(error.getMessage());
        response.setHeader("X-R1-Auth-Error", detail);
        log.warn("Authentication request refused: {}", detail);
    }

    private String safeAuthRefusal(String message) {
        if (message == null) return "Authentication request refused";
        return switch (message) {
            case "Invalid Google OAuth intent", "Invalid Google identity token", "Incomplete Google authentication response",
                 "Unsupported Google identity issuer", "Google authentication failed", "Google authentication is not configured",
                 "Invalid Google OAuth state", "Invalid Apple OAuth state", "Invalid Microsoft OAuth state",
                 "Microsoft PKCE verifier is missing", "Duplicate provider cookie", "Invalid provider intent",
                 "Invalid identity token", "Unsupported identity signature", "Ambiguous identity signing key",
                 "Identity signing key is unavailable", "Invalid identity signing key", "Invalid identity signature",
                 "Invalid identity token claims", "Invalid provider email", "Invalid provider subject",
                 "Unsupported Apple identity issuer", "Unsupported Microsoft identity issuer",
                 "Microsoft signing key issuer does not match", "Microsoft did not verify the email domain owner",
                 "Apple did not verify the email address", "Incomplete provider authentication response",
                 "Apple token exchange failed", "Microsoft token exchange failed",
                 "Apple signing key retrieval failed", "Microsoft signing key retrieval failed",
                 "Apple identity token verification failed", "Microsoft identity token verification failed",
                 "Apple authentication interrupted", "Microsoft authentication interrupted",
                 "Apple authentication is not configured", "Microsoft authentication is not configured",
                 "Personal Microsoft sign-in is not configured",
                 "Apple signing key is invalid", "Invalid Apple callback", "Incomplete Apple callback",
                 "Apple sign-in is currently disabled", "Microsoft sign-in is currently disabled",
                 "Authentication provider is unavailable for this application", "Unsupported authentication provider",
                 "Trusted auth Origin is required", "Secure auth entry point expected", "Auth entry point expected",
                 "Auth entry point not found", "Auth origin is not configured", "Invalid auth mode",
                 "Duplicate auth request binding" -> message;
            default -> "Authentication request refused";
        };
    }

    String originFromAuthMode(String authMode) {
        try {
            return HttpOrigin.normalize(StandardCharsets.UTF_8.decode(ByteBuffer.wrap(Base64.getDecoder().decode(authMode))).toString());
        } catch (IllegalArgumentException e) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid auth mode");
        }
    }

    EntityRootEntryPoint getEntryPointByOrigin(String authMode, EntityRootEntryPoint portal, boolean secure) {
        var requestedOrigin = originFromAuthMode(authMode);

        for (var point : appCtx.root().entryPoints()) {
            if (!point.acceptsAuthenticationOrigin(requestedOrigin) || point.getSchema() == null) continue;
            var configured = point.getSchema().authenticationOrigin();
            if (configured == null) continue;
            if (secure ? portal.getOrigin() != null && configured.equals(HttpOrigin.normalize(portal.getOrigin()))
                       : portal.javaPorts().stream().anyMatch(port -> configured.equals("http://localhost:" + port))) return point;
        }

        return null;
    }

    @PostMapping("/api/auth/embedded/start")
    Object embeddedStart(@RequestAttribute EntityRootEntryPoint entryPoint,
                         @RequestBody Map<String, Object> body,
                         jakarta.servlet.http.HttpServletRequest request,
                         jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        var origin = browserSessions.requireTrustedOrigin(request, entryPoint);
        var input = new HashMap<String, Object>();
        input.put("nonce", body.get("nonce"));
        input.put("browser_origin", origin);
        return pgAuth.call(new PgRequest("embedded_auth_begin", input), entryPoint);
    }

    /** A static landing page can link to the registered public Home before sign-in. */
    @GetMapping("/api/sites/public/{siteId}/home")
    ResponseEntity<Void> publicHome(@RequestAttribute EntityRootEntryPoint entryPoint,
            @PathVariable int siteId, jakarta.servlet.http.HttpServletRequest request) {
        if (entryPoint.getRequestMode() != Enums.RequestMode.corp && entryPoint.getRequestMode() != Enums.RequestMode.www)
            return ResponseEntity.notFound().build();
        var sites = EntryPointRouting.applicationSites(entryPoint, request, appCtx.root().entryPoints()).stream()
                .filter(site -> site.site_id() == siteId && site.request_mode() == Enums.RequestMode.www).toList();
        if (sites.size() != 1) return ResponseEntity.notFound().build();
        return ResponseEntity.status(302)
                .location(java.net.URI.create(sites.getFirst().url()).resolve("/home")).build();
    }

    /** Guest discovery does not attempt a login or create an authentication event. */
    @GetMapping("/api/sites/public")
    ResponseEntity<?> publicSites(@RequestAttribute EntityRootEntryPoint entryPoint,
            @RequestAttribute boolean isServerSecure, @RequestAttribute boolean trustedCloudFront,
            jakarta.servlet.http.HttpServletRequest request) {
        if (entryPoint.getRequestMode() != Enums.RequestMode.corp && entryPoint.getRequestMode() != Enums.RequestMode.www)
            return ResponseEntity.notFound().build();
        var origin = browserSessions.requestOrigin(request, entryPoint, trustedCloudFront);
        var hash = browserSessions.cookieHash(request, entryPoint, isServerSecure, origin);
        var signedIn = browserSessions.authenticate(entryPoint, hash, origin) != null;
        var sites = EntryPointRouting.applicationSites(entryPoint, request, appCtx.root().entryPoints()).stream()
                .filter(site -> site.request_mode() == Enums.RequestMode.www).toList();
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(Map.of("application_sites", sites, "signed_in", signedIn));
    }

    @PostMapping("/api/auth/init")
    Object applicationInit(@RequestAttribute EntityRootEntryPoint entryPoint,
                           @RequestAttribute boolean productionRuntime,
                           @RequestAttribute boolean isServerSecure,
                           @RequestBody(required = false) Map<String, Object> body,
                           jakarta.servlet.http.HttpServletRequest servletRequest,
                           jakarta.servlet.http.HttpServletResponse servletResponse) {
        var byUser = servletRequest.getParameter("by_user");
        if (byUser != null && !byUser.isEmpty() && entryPoint.getRequestMode() == Enums.RequestMode.dba) {
            return Map.of("ok", 0, "msg", java.util.List.of("e:User substitution is unavailable in dba mode."));
        }
        var browserOrigin = browserSessions.requireTrustedOrigin(servletRequest, entryPoint);
        var cookieHash = browserSessions.cookieHash(servletRequest, entryPoint, isServerSecure, browserOrigin);
        var bootstrap = body != null && body.get("bootstrap") instanceof String value ? value : "";
        Map<?, ?> devRefusal = null;
        if (!productionRuntime && body != null && body.get("devUser") instanceof String requestedUser) {
            var resolver = devAuthResolver.getIfAvailable();
            if (resolver != null) {
                var resolution = resolver.resolve(entryPoint, requestedUser, cookieHash, browserOrigin);
                bootstrap = resolution.bootstrap();
                devRefusal = resolution.refusal();
            }
        }

        var newCookie = devRefusal != null || bootstrap.isBlank() ? null : browserSessions.newCookie();
        var request = new PgRequest("init", Map.of("permission", "js"), productionRuntime, null, null,
                true, bootstrap, cookieHash, browserOrigin, newCookie == null ? "" : newCookie.hash(), byUser,
                BrowserRequestIp.address(servletRequest));
        var response = devRefusal != null ? devRefusal : switch (entryPoint.getRequestMode()) {
            case dba -> byUser != null && !byUser.isEmpty()
                    ? Map.of("ok", 0, "msg", java.util.List.of("e:User substitution is unavailable in dba mode."))
                    : pgDba.call(request, entryPoint);
            case www, corp, dev -> pgRuntime.call(request, entryPoint);
            case auth -> throw new Errors.ErrorCritical(
                    Errors.ErrorCode.WRONG_CORE_SITE_API,
                    "Application init is unavailable on this entry point"
            );
        };
        var resp = new HashMap(response);
        if (PgResponse.successful(resp)) {
            resp.put("application_sites", EntryPointRouting.applicationSites(entryPoint, servletRequest, appCtx.root().entryPoints()));
        }
        if (newCookie != null && PgResponse.successful(resp)) {
            if ("embedded".equals(servletRequest.getHeader("X-R1-Session-Kind"))) {
                if (!"embedded".equals(resp.get("browser_session_kind")))
                    throw new IllegalStateException("The verified embedded session cookie kind is missing or invalid");
                browserSessions.setCookie(servletResponse, entryPoint, isServerSecure, browserOrigin, newCookie.secret(), "embedded");
            } else {
                browserSessions.setCookie(servletResponse, entryPoint, isServerSecure, browserOrigin, newCookie.secret());
            }
        } else if (entryPoint.getRequestMode() == Enums.RequestMode.www
                && cookieHash != null && !cookieHash.isBlank()
                && !"embedded".equals(servletRequest.getHeader("X-R1-Session-Kind"))
                && PgResponse.successful(resp)
                && "00000000-0000-0000-0001-000000000001".equals(resp.get("real_user_ref"))) {
            browserSessions.clearCookie(servletResponse, entryPoint, isServerSecure, browserOrigin);
        }
        var debugAllowed = DebugAuthPolicy.permits(
                devAuthResolver.getIfAvailable() != null, isServerSecure, entryPoint, browserOrigin);
        resp.put("authOrigin", entryPoint.getSchema().authenticationOrigin());
        resp.put("debug_auth_allowed", debugAllowed);
        resp.put("source_authoring_allowed", sourceAuthoringAllowed && !productionRuntime);
        resp.put("originMode", entryPoint.getSiteId());
        resp.put("configuration_schema", entryPoint.getSchema().getId());
        return resp;
    }

    @PostMapping("/api/auth/oauth2/{authMode}/debug")
    Object apiDebugAuth(@RequestAttribute boolean isServerSecure, @RequestAttribute EntityRootEntryPoint entryPoint, @RequestParam String debug, @PathVariable String authMode,
                        jakarta.servlet.http.HttpServletRequest servletRequest,
                        jakarta.servlet.http.HttpServletResponse servletResponse) {
        if (devAuthResolver.getIfAvailable() == null)
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API,
                    "Debug authentication requires a local authoring Java profile");
        if (isServerSecure)
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Secure connection detected");
        var siteId = entryPoint.getSiteId();
        if (entryPoint.getRequestMode() != Enums.RequestMode.auth) throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "expected `auth`, got site `" + siteId + "`");

        var authEntry = getEntryPointByOrigin(authMode, entryPoint, isServerSecure);
        if (authEntry == null || authEntry.getSchema() == null || authEntry.getRequestMode() == Enums.RequestMode.auth) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Auth entry point not found");
        }

        var authOrigin = requireAuthOrigin(servletRequest, entryPoint, isServerSecure);
        if (!DebugAuthPolicy.permitsAuthOrigin(entryPoint, authOrigin)
                || !DebugAuthPolicy.permits(true, isServerSecure, authEntry, originFromAuthMode(authMode)))
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Debug authentication requires a registered local application entry");
        debug = DebugAuthPolicy.normalizeAccount(debug);

        var data = new HashMap<String,Object>(Map.of("vendor", "debug", "email", debug + "@localhost", "name", "name - " + debug,
                        "picture", "", "email_verified", true, "email_authoritative", false,
                        "issuer", "urn:r1:debug:localhost", "subject", debug, "refresh_token", "-",
                        "browser_origin", originFromAuthMode(authMode)));
        data.putAll(portalProofs(servletRequest,isServerSecure));
        data.put("provider_intent",data.get("oauth_request_id"));
        return finishPortalResponse(pgAuth.call(new PgRequest("new_auth",data),authEntry),entryPoint,isServerSecure,servletResponse);
    }

    @PostMapping("/api/auth/oauth2/{authMode}/context")
    Object authContext(@RequestAttribute boolean isServerSecure,
                       @RequestAttribute EntityRootEntryPoint entryPoint, @PathVariable String authMode,
                       jakarta.servlet.http.HttpServletRequest request,
                       jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        if (entryPoint.getRequestMode() != Enums.RequestMode.auth)
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Auth entry point expected");
        var authOrigin = requireAuthOrigin(request, entryPoint, isServerSecure);
        var target = getEntryPointByOrigin(authMode, entryPoint, isServerSecure);
        if (target == null || target.getSchema() == null || target.getRequestMode() == Enums.RequestMode.auth)
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Auth entry point not found");
        var origin = originFromAuthMode(authMode);
        var input = new HashMap<String,Object>(portalProofs(request,isServerSecure)); input.put("browser_origin",origin);
        var data = new HashMap<String,Object>(pgAuth.call(new PgRequest("auth_context",input),target));
        data.put("opener_origin",origin);
        data.put("debug_allowed",DebugAuthPolicy.permitsAuthOrigin(entryPoint,authOrigin)
                && DebugAuthPolicy.permits(devAuthResolver.getIfAvailable() != null,isServerSecure,target,origin));
        var appleAllowed = externalProviderScopeAllowed(isServerSecure, authOrigin, target, "apple");
        var microsoftAllowed = externalProviderScopeAllowed(isServerSecure, authOrigin, target, "microsoft");
        data.put("google_sign_in_enabled", isServerSecure && googleOAuth.configured(target.getSchema()));
        data.put("external_providers_allowed", appleAllowed || microsoftAllowed);
        data.put("apple_sign_in_enabled", appleAllowed && appleSignInEnabled);
        data.put("microsoft_sign_in_enabled", microsoftAllowed && microsoftSignInEnabled);
        return data;
    }

    private Map<String,Object> portalProofs(jakarta.servlet.http.HttpServletRequest request, boolean secure) {
        var values=request.getParameterValues("login_request");
        if (values != null && values.length != 1) throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API,"Duplicate auth request binding");
        var binding=values==null ? "" : values[0];
        return Map.of("oauth_request_id",binding,"oauth_login_hash",HttpCookieCommands.intentHash(request,binding,secure));
    }

    private Map<String,Object> finishPortalResponse(Map<?,?> data, EntityRootEntryPoint entry, boolean secure,
            jakarta.servlet.http.HttpServletResponse response) {
        var output=new HashMap<String,Object>(); data.forEach((key,value)->output.put(String.valueOf(key),value));
        if (output.containsKey("cookies")) {
            for (var cookie:HttpCookieCommands.render(output.remove("cookies"),entry,secure)) response.addHeader("Set-Cookie",cookie);
        }
        return output;
    }

    @PostMapping("/api/auth/oauth2/{authMode}/cancel")
    Object cancelAuthorization(@RequestAttribute boolean isServerSecure,@RequestAttribute EntityRootEntryPoint entryPoint,
            @PathVariable String authMode,jakarta.servlet.http.HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control","no-store"); requireAuthOrigin(request,entryPoint,isServerSecure);
        var target=getEntryPointByOrigin(authMode, entryPoint, isServerSecure);
        if (target==null) throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API,"Auth entry point not found");
        var input=new HashMap<String,Object>(portalProofs(request,isServerSecure)); input.put("browser_origin",originFromAuthMode(authMode));
        return finishPortalResponse(pgAuth.call(new PgRequest("auth_cancel",input),target),entryPoint,isServerSecure,response);
    }

    private String requireAuthOrigin(jakarta.servlet.http.HttpServletRequest request,
                                     EntityRootEntryPoint entryPoint, boolean secure) {
        try {
            var origin = HttpOrigin.normalize(request.getHeader("Origin"));
            var trusted = secure ? entryPoint.getOrigin() != null
                    && origin.equals(HttpOrigin.normalize(entryPoint.getOrigin()))
                    : entryPoint.javaPorts().stream().anyMatch(port -> origin.equals("http://localhost:" + port));
            if (entryPoint.getRequestMode() != Enums.RequestMode.auth || !trusted)
                throw new IllegalArgumentException("Auth Origin does not match the entry point");
            return origin;
        } catch (IllegalArgumentException error) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Trusted auth Origin is required");
        }
    }

    @PostMapping("/api/auth/logout")
    Object logout(@RequestAttribute EntityRootEntryPoint entryPoint,
                  @RequestAttribute boolean isServerSecure,
                  @RequestAttribute String browserCookieHash,
                  @RequestAttribute String browserOrigin,
                  jakarta.servlet.http.HttpServletResponse response) {
        browserSessions.revoke(entryPoint, browserCookieHash, browserOrigin);
        browserSessions.clearCookie(response, entryPoint, isServerSecure, browserOrigin);
        return Map.of("ok", 1);
    }

    @PostMapping("/api/auth/oauth2/{authMode}/google/start")
    Object apiGoogleStart(@RequestAttribute boolean isServerSecure,
                          @RequestAttribute EntityRootEntryPoint entryPoint,
                          @PathVariable String authMode,
                          jakarta.servlet.http.HttpServletRequest request,
                          jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        requireAuthOrigin(request, entryPoint, isServerSecure);
        var authEntry = requireGoogleContext(isServerSecure, entryPoint, authMode);
        var redirectUri = googleRedirectUri(entryPoint, authMode);
        var context=authContext(isServerSecure,entryPoint,authMode,request,response);
        if (!(context instanceof Map<?,?> data) || !Integer.valueOf(1).equals(data.get("ok"))) return context;
        if (!(data.get("provider_intent") instanceof String intent)) throw new IllegalStateException("PG provider intent is required");
        var authorization = googleOAuth.begin(authEntry.getSchema(), redirectUri,intent);
        response.addHeader("Set-Cookie", ResponseCookie.from("__Host-R1_GOOGLE_OAUTH_STATE", authorization.state())
                .httpOnly(true).secure(true).sameSite("Lax").path("/").maxAge(java.time.Duration.ofMinutes(10)).build().toString());
        return Map.of("ok", 1, "authorization_url", authorization.url());
    }

    @PostMapping("/api/auth/oauth2/{authMode}/google")
    Object apiGoogleAuth(@RequestAttribute boolean isServerSecure,
                         @RequestAttribute EntityRootEntryPoint entryPoint,
                         @RequestParam String code,
                         @RequestParam String state,
                         @CookieValue(name = "__Host-R1_GOOGLE_OAUTH_STATE", required = false) String expectedState,
                         @PathVariable String authMode,
                         jakarta.servlet.http.HttpServletRequest request,
                         jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        requireAuthOrigin(request, entryPoint, isServerSecure);
        var authEntry = requireGoogleContext(isServerSecure, entryPoint, authMode);
        response.addHeader("Set-Cookie", ResponseCookie.from("__Host-R1_GOOGLE_OAUTH_STATE", "")
                .httpOnly(true).secure(true).sameSite("Lax").path("/").maxAge(java.time.Duration.ZERO).build().toString());
        var completion = googleOAuth.complete(authEntry.getSchema(), code, state, expectedState, googleRedirectUri(entryPoint, authMode));
        var identity=completion.identity();
        var authData = new HashMap<String,Object>(Map.of(
                "vendor", "google",
                "issuer", identity.issuer(),
                "subject", identity.subject(),
                "email", identity.email(),
                "name", identity.name(),
                "picture", identity.picture(),
                "email_verified", identity.emailVerified(),
                "email_authoritative", identity.emailAuthoritative(),
                "refresh_token", identity.refreshToken(),
                "browser_origin", originFromAuthMode(authMode)
        ));
        authData.putAll(portalProofs(request,isServerSecure)); authData.put("provider_intent",completion.intent());
        return finishPortalResponse(pgAuth.call(new PgRequest("new_auth",authData),authEntry),entryPoint,isServerSecure,response);
    }

    @PostMapping("/api/auth/oauth2/{authMode}/{provider:apple|microsoft}/start")
    Object apiExternalStart(@RequestAttribute boolean isServerSecure,
                            @RequestAttribute EntityRootEntryPoint entryPoint,
                            @PathVariable String authMode, @PathVariable String provider,
                            jakarta.servlet.http.HttpServletRequest request,
                            jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        requireAuthOrigin(request, entryPoint, isServerSecure);
        var target = requireExternalContext(isServerSecure, entryPoint, authMode, provider);
        var context = authContext(isServerSecure, entryPoint, authMode, request, response);
        if (!(context instanceof Map<?, ?> data) || !Integer.valueOf(1).equals(data.get("ok"))) return context;
        if (!(data.get("provider_intent") instanceof String intent)) throw new IllegalStateException("PG provider intent is required");
        var authorization = externalOAuth.begin(target.getSchema(), provider, externalRedirectUri(entryPoint, authMode, provider), intent);
        externalCookie(response, provider, "STATE", authorization.state(), java.time.Duration.ofMinutes(10));
        if (provider.equals("microsoft")) externalCookie(response, provider, "PKCE", authorization.verifier(), java.time.Duration.ofMinutes(10));
        return Map.of("ok", 1, "authorization_url", authorization.url());
    }

    @PostMapping("/api/auth/oauth2/{authMode}/{provider:apple|microsoft}")
    Object apiExternalAuth(@RequestAttribute boolean isServerSecure,
                           @RequestAttribute EntityRootEntryPoint entryPoint,
                           @PathVariable String authMode, @PathVariable String provider,
                           @RequestParam String code, @RequestParam String state,
                           jakarta.servlet.http.HttpServletRequest request,
                           jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        requireAuthOrigin(request, entryPoint, isServerSecure);
        var target = requireExternalContext(isServerSecure, entryPoint, authMode, provider);
        var expectedState = externalCookieValue(request, provider, "STATE");
        var verifier = provider.equals("microsoft") ? externalCookieValue(request, provider, "PKCE") : "";
        externalCookie(response, provider, "STATE", "", java.time.Duration.ZERO);
        if (provider.equals("microsoft")) externalCookie(response, provider, "PKCE", "", java.time.Duration.ZERO);
        var completion = externalOAuth.complete(target.getSchema(), provider, code, state, expectedState, verifier,
                externalRedirectUri(entryPoint, authMode, provider));
        var identity = completion.identity();
        var authData = new HashMap<String, Object>(Map.of(
                "vendor", provider, "issuer", identity.issuer(), "subject", identity.subject(),
                "email", identity.email(), "name", identity.name(), "picture", identity.picture(),
                "email_verified", identity.emailVerified(), "email_authoritative", identity.emailAuthoritative(),
                "refresh_token", identity.refreshToken(), "browser_origin", originFromAuthMode(authMode)));
        authData.putAll(portalProofs(request, isServerSecure));
        authData.put("provider_intent", completion.intent());
        return finishPortalResponse(pgAuth.call(new PgRequest("new_auth", authData), target), entryPoint, isServerSecure, response);
    }

    // Apple posts its code across origins. Bounce only bounded code/state/error to
    // the same auth page; token exchange and PG admission still require its Origin
    // and HttpOnly state cookie on the subsequent same-origin API request.
    @PostMapping(value = "/api/auth/oauth2/{authMode}/apple/return", consumes = "application/x-www-form-urlencoded")
    void appleReturn(@RequestAttribute boolean isServerSecure,
                     @RequestAttribute EntityRootEntryPoint entryPoint,
                     @PathVariable String authMode,
                     jakarta.servlet.http.HttpServletRequest request,
                     jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        requireExternalContext(isServerSecure, entryPoint, authMode, "apple");
        if (request.getContentLengthLong() > 16384 || (request.getHeader("Origin") != null
                && !"https://appleid.apple.com".equals(request.getHeader("Origin"))))
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid Apple callback");
        var parameters = new java.util.LinkedHashMap<String, String>();
        for (var name : java.util.List.of("state", "code", "error")) {
            var values = request.getParameterValues(name);
            if (values != null) {
                if (values.length != 1 || values[0].length() > 8192)
                    throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Invalid Apple callback");
                parameters.put(name, values[0]);
            }
        }
        if (!externalOAuth.validState(parameters.get("state"), parameters.get("state"))
                || parameters.containsKey("code") == parameters.containsKey("error"))
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Incomplete Apple callback");
        var query = parameters.entrySet().stream().map(value -> value.getKey() + "="
                + java.net.URLEncoder.encode(value.getValue(), StandardCharsets.UTF_8))
                .collect(java.util.stream.Collectors.joining("&"));
        response.setStatus(303);
        response.setHeader("Location", HttpOrigin.normalize(entryPoint.getOrigin()) + "/" + authMode + "/apple?" + query);
    }

    private EntityRootEntryPoint requireExternalContext(boolean secure, EntityRootEntryPoint entryPoint, String authMode, String provider) {
        var target = requireGoogleContext(secure, entryPoint, authMode);
        if (!externalProviderScopeAllowed(secure, HttpOrigin.normalize(entryPoint.getOrigin()), target, provider))
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Authentication provider is unavailable for this application");
        if (provider.equals("apple") && !appleSignInEnabled)
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Apple sign-in is currently disabled");
        if (provider.equals("microsoft") && !microsoftSignInEnabled)
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Microsoft sign-in is currently disabled");
        return target;
    }

    private boolean externalProviderScopeAllowed(boolean secure, String authOrigin, EntityRootEntryPoint target, String provider) {
        if (!secure || authOrigin == null || target.getSchema() == null) return false;
        var registry = applicationRegistry();
        var authApplications = registry.applications().values().stream()
                .filter(app -> app.schema().equals(target.getSchema().getId()) && app.requestMode().equals("auth"))
                .toList();
        if (authApplications.size() != 1) return false;
        var auth = authApplications.getFirst();
        var production = auth.targets().get("prod");
        if (production != null && java.util.Objects.equals(production.origin(), authOrigin)) return true;
        var qa = auth.targets().get("qa");
        return provider.equals("microsoft") && qa != null && java.util.Objects.equals(qa.origin(), authOrigin)
                && registry.applications().values().stream().anyMatch(app -> {
                    var registered = app.targets().get("qa");
                    return app.schema().equals(target.getSchema().getId()) && app.requestMode().equals("www")
                            && registered != null && registered.origin() != null && registered.origin().equals(target.getOrigin());
                });
    }

    ApplicationRegistry applicationRegistry() {
        return ApplicationRegistry.load(appCtx.getSpringContext().getEnvironment());
    }

    private String externalRedirectUri(EntityRootEntryPoint entryPoint, String authMode, String provider) {
        if (entryPoint.getOrigin() == null) throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Auth origin is not configured");
        var origin = HttpOrigin.normalize(entryPoint.getOrigin());
        return switch (provider) {
            case "apple" -> origin + "/api/auth/oauth2/" + authMode + "/apple/return";
            case "microsoft" -> origin + "/" + authMode + "/microsoft";
            default -> throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Unsupported authentication provider");
        };
    }

    private void externalCookie(jakarta.servlet.http.HttpServletResponse response, String provider,
                                String purpose, String value, java.time.Duration age) {
        response.addHeader("Set-Cookie", ResponseCookie.from(externalCookieName(provider, purpose), value)
                .httpOnly(true).secure(true).sameSite("Lax").path("/").maxAge(age).build().toString());
    }

    private String externalCookieName(String provider, String purpose) {
        var name = switch (provider) {
            case "apple" -> "__Host-R1_APPLE_";
            case "microsoft" -> "__Host-R1_MICROSOFT_";
            default -> throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Unsupported authentication provider");
        };
        return name + purpose;
    }

    private String externalCookieValue(jakarta.servlet.http.HttpServletRequest request, String provider, String purpose) {
        String value = null;
        if (request.getCookies() != null) for (var cookie : request.getCookies()) {
            if (!cookie.getName().equals(externalCookieName(provider, purpose))) continue;
            if (value != null) throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Duplicate provider cookie");
            value = cookie.getValue();
        }
        return value;
    }

    private EntityRootEntryPoint requireGoogleContext(boolean isServerSecure,
                                                       EntityRootEntryPoint entryPoint,
                                                       String authMode) {
        if (!isServerSecure || entryPoint.getRequestMode() != Enums.RequestMode.auth) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Secure auth entry point expected");
        }
        var authEntry = getEntryPointByOrigin(authMode, entryPoint, isServerSecure);
        if (authEntry == null || authEntry.getSchema() == null || authEntry.getRequestMode() == Enums.RequestMode.auth) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Auth entry point not found");
        }
        return authEntry;
    }

    private String googleRedirectUri(EntityRootEntryPoint entryPoint, String authMode) {
        if (entryPoint.getOrigin() == null) {
            throw new Errors.ErrorCritical(Errors.ErrorCode.WRONG_CORE_SITE_API, "Auth origin is not configured");
        }
        return HttpOrigin.normalize(entryPoint.getOrigin()) + "/" + authMode + "/google";
    }
}
