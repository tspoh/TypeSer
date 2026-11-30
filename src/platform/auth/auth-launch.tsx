import {fetchPost, initPathname, initSearch, rootReact, WINDOW} from "src/platform/auth/pre-helpers";
import type {ComponentType} from "react";
import {authFailureMessage$, normalizeDevelopmentAccount$} from "src/platform/auth/auth-intent";

export async function launchAuth$(AuthForm: ComponentType<{openerMode$: string, state$: string, loginRequest$: string, connectionLabel$: string, debugAllowed$: boolean, initialError$: string, googleSignInEnabled$: boolean, externalProvidersAllowed$: boolean, appleSignInEnabled$: boolean, microsoftSignInEnabled$: boolean, onGoogleStart$: () => Promise<void>, onAppleStart$: () => Promise<void>, onMicrosoftStart$: () => Promise<void>, onLeave$: () => Promise<void>}>) {
    const [, openerMode$, openerPath$] = initPathname.split("/", 3);
    const query$ = new URLSearchParams(initSearch);
    let state$ = query$.get("state") ?? "";
    let targetOrigin$ = "";
    let error$ = "";
    let debugAllowed$ = false;
    let externalProvidersAllowed$ = false;
    let googleSignInEnabled$ = false;
    let appleSignInEnabled$ = false;
    let microsoftSignInEnabled$ = false;
    let loginRequest$ = query$.get("login_request") ?? "";
    let isRedirect$ = false;
    let connectionLabel$ = "";
    const portalPath$ = (route$: string) => `auth/oauth2/${openerMode$}/${route$}${loginRequest$ ? `?login_request=${encodeURIComponent(loginRequest$)}` : ""}`;
    const providerLabel$ = (provider$: string) => {
        switch (provider$) {
            case "google": return "Google";
            case "apple": return "Apple";
            case "microsoft": return "Microsoft";
            default: throw new Error("Unsupported authentication provider.");
        }
    };
    const redirect$ = (response$: {authorization_redirect?: unknown}) => {
        if (typeof response$.authorization_redirect !== "string") throw new Error("The authorization response is incomplete.");
        sessionStorage.removeItem("r1-auth-intent"); WINDOW.location.href = response$.authorization_redirect;
    };
    const send$ = (message$: object, close$ = true) => new Promise<void>((resolve$, reject$) => {
        if (!WINDOW.opener || !targetOrigin$ || !/^[0-9a-f-]{36}$/i.test(state$)) {
            reject$(new Error("Open this authorization form from the application.")); return;
        }
        const receiver$ = WINDOW.opener;
        const receive$ = (event$: MessageEvent) => {
            if (event$.source !== receiver$ || event$.origin !== targetOrigin$ ||
                event$.data?.kind !== "r1-auth-accepted" || event$.data?.state !== state$) return;
            cleanup$();
            if (event$.data.ok === 1) { resolve$(); if (close$) WINDOW.close(); }
            else reject$(new Error(typeof event$.data.error === "string" ? event$.data.error : "Authentication failed."));
        };
        const cleanup$ = () => { WINDOW.removeEventListener("message", receive$); WINDOW.clearTimeout(timeout$); };
        const timeout$ = WINDOW.setTimeout(() => { cleanup$(); reject$(new Error("The application did not confirm the request. Please retry from the application.")); }, 10000);
        WINDOW.addEventListener("message", receive$);
        receiver$.postMessage({...message$, state: state$}, targetOrigin$);
    });
    try {
        if (!openerMode$) throw new Error("Open this authorization form from the application.");
        const decoded$ = new TextDecoder().decode(Uint8Array.from(atob(openerMode$), character$ => character$.charCodeAt(0)));
        if (new URL(decoded$).origin !== decoded$) throw new Error("Invalid application origin.");
        if (openerPath$) {
            providerLabel$(openerPath$);
            const saved$ = JSON.parse(sessionStorage.getItem("r1-auth-intent") ?? "null");
            if (saved$?.origin !== decoded$) throw new Error("The authentication intent is unavailable.");
            if (saved$.provider !== openerPath$) throw new Error("The authentication provider does not match the request.");
            state$ = saved$.state;
            if (typeof saved$.login_request === "string") loginRequest$ = saved$.login_request;
        }
        const context$ = await fetchPost<{opener_origin: string, debug_allowed: boolean, google_sign_in_enabled: boolean, external_providers_allowed: boolean, apple_sign_in_enabled: boolean, microsoft_sign_in_enabled: boolean, delivery: string, provider_intent: string, client_id?: string, resource?: string}>(portalPath$("context"));
        if (context$.ok !== 1 || context$.opener_origin !== decoded$) throw new Error("The application authentication context is unavailable.");
        targetOrigin$ = context$.opener_origin;
        debugAllowed$ = context$.debug_allowed === true;
        externalProvidersAllowed$ = context$.external_providers_allowed === true;
        googleSignInEnabled$ = context$.google_sign_in_enabled === true;
        appleSignInEnabled$ = externalProvidersAllowed$ && context$.apple_sign_in_enabled === true;
        microsoftSignInEnabled$ = externalProvidersAllowed$ && context$.microsoft_sign_in_enabled === true;
        if (openerPath$ && openerPath$ !== "google" && !externalProvidersAllowed$)
            throw new Error("This application does not support Apple or Microsoft sign-in.");
        if (openerPath$ === "apple" && !appleSignInEnabled$)
            throw new Error("Apple sign-in is currently disabled.");
        if (openerPath$ === "microsoft" && !microsoftSignInEnabled$)
            throw new Error("Microsoft sign-in is currently disabled.");
        if (context$.delivery === "redirect") {
            if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(loginRequest$) || context$.provider_intent !== loginRequest$
                || typeof context$.client_id !== "string" || typeof context$.resource !== "string") throw new Error("Invalid OAuth login context.");
            isRedirect$ = true; state$ = loginRequest$;
            connectionLabel$ = `Connect ${context$.client_id} to ${context$.resource}`;
        } else if (context$.delivery !== "browser" || loginRequest$ !== "") throw new Error("Invalid authentication delivery.");
        if (!isRedirect$ && (!WINDOW.opener || !/^[0-9a-f-]{36}$/i.test(state$))) throw new Error("Open this authorization form from the application.");
        if (!isRedirect$) {
          const receiver$ = WINDOW.opener;
          WINDOW.addEventListener("message", event$ => {
            if (event$.origin !== targetOrigin$ || event$.source !== receiver$ ||
                event$.data?.kind !== "r1-auth-probe" || event$.data?.state !== state$ ||
                typeof event$.data?.probe !== "string" || !event$.ports[0]) return;
            const port$ = event$.ports[0];
            port$.postMessage({kind: "r1-auth-alive", state: state$, probe: event$.data.probe});
            port$.close();
          });
          await send$({kind: "r1-auth-provider-return"}, false);
        }
        sessionStorage.setItem("r1-auth-intent", JSON.stringify({origin: targetOrigin$, state: state$, login_request: loginRequest$,
            ...(openerPath$ ? {provider: openerPath$} : {})}));
        if (openerPath$ || query$.has("debug")) {
            if (openerPath$ && query$.has("error"))
                throw new Error(query$.get("error") === "access_denied" || query$.get("error") === "user_cancelled_authorize"
                    ? `${providerLabel$(openerPath$)} sign-in was cancelled. Please retry from the application.`
                    : `${providerLabel$(openerPath$)} did not complete sign-in. Please retry from the application.`);
            if (openerPath$ && (!query$.get("code") || !query$.get("state")))
                throw new Error(`The ${providerLabel$(openerPath$)} callback is incomplete. Please retry from the application.`);
            if (query$.has("debug") && !debugAllowed$) throw new Error("Development authentication is unavailable.");
            const attempt$ = openerPath$ ? `${state$}:${openerPath$}:${query$.get("state")}`
                : `${state$}:debug:${query$.get("attempt") ?? "automatic"}`;
            if (sessionStorage.getItem(`r1-auth-attempt:${attempt$}`)) throw new Error(openerPath$
                ? "This provider callback has already run. Start a new sign-in attempt."
                : "This authentication attempt has already run. Submit Debug again to retry.");
            sessionStorage.setItem(`r1-auth-attempt:${attempt$}`, "1");
            const parameters$ = new URLSearchParams(initSearch);
            if (loginRequest$) parameters$.set("login_request",loginRequest$);
            if (query$.has("debug")) parameters$.set("debug", normalizeDevelopmentAccount$(query$.get("debug")!));
            const route$ = openerPath$ || "debug";
            const result$ = await fetchPost<{authorization_redirect?: string}>(`auth/oauth2/${openerMode$}/${route$}?${parameters$}`);
            if (result$.ok !== 1) throw new Error(authFailureMessage$(result$, "Authentication failed"));
            if (isRedirect$) redirect$(result$);
            else await send$({...result$, kind: "r1-auth-result"});
            return;
        }
    } catch (failure$) { error$ = failure$ instanceof Error ? failure$.message : "Authentication failed."; }
    const startProvider$ = async (provider$: string) => {
        const label$ = providerLabel$(provider$);
        if (provider$ !== "google" && !externalProvidersAllowed$) throw new Error("This application does not support Apple or Microsoft sign-in.");
        if (provider$ === "apple" && !appleSignInEnabled$) throw new Error("Apple sign-in is currently disabled.");
        if (provider$ === "microsoft" && !microsoftSignInEnabled$) throw new Error("Microsoft sign-in is currently disabled.");
        const response$ = await fetchPost<{authorization_url: string}>(portalPath$(`${provider$}/start`));
        if (response$.ok !== 1) throw new Error(authFailureMessage$(response$, `${label$} authentication is unavailable`));
        if (!isRedirect$) await send$({kind: "r1-auth-provider-start"}, false);
        sessionStorage.setItem("r1-auth-intent", JSON.stringify({origin: targetOrigin$, state: state$, login_request: loginRequest$, provider: provider$}));
        WINDOW.location.href = response$.authorization_url;
    };
    rootReact.render(<AuthForm openerMode$={openerMode$ ?? ""} state$={state$} loginRequest$={loginRequest$} connectionLabel$={connectionLabel$}
        debugAllowed$={debugAllowed$} initialError$={error$} externalProvidersAllowed$={externalProvidersAllowed$}
        googleSignInEnabled$={googleSignInEnabled$} appleSignInEnabled$={appleSignInEnabled$} microsoftSignInEnabled$={microsoftSignInEnabled$}
        onGoogleStart$={() => startProvider$("google")}
        onAppleStart$={() => startProvider$("apple")}
        onMicrosoftStart$={() => startProvider$("microsoft")}
        onLeave$={async () => {
            if (!isRedirect$) return send$({kind:"r1-auth-logout",ok:1});
            const response$=await fetchPost<{authorization_redirect: string}>(portalPath$("cancel"));
            if (response$.ok!==1) throw new Error(authFailureMessage$(response$,"Authorization cancellation failed"));
            redirect$(response$);
        }}/>);
}
