/// <reference types="vite/client" />
import {fetchPost, isNetworkError, rootReact, sessionStorage_getItem, sessionStorage_removeItem, sessionStorage_setItem, WINDOW, windowAddEventListener, windowLocation, windowOpen, windowOrigin} from "src/platform/auth/pre-helpers";
import {ReactNode, useState} from "react";
import styles from "src/platform/styles/no-auth.module.css";
import {configurationVersionQuery$, readConfigurationVersion$} from "src/platform/auth/configuration-version";
import {decodeOperationMessages$} from "src/platform/runtime/operation-messages";
import {requestedUserFromUrl$} from "src/platform/auth/requested-user";
import {authPopupIntent$, normalizeDevelopmentAccount$} from "src/platform/auth/auth-intent";
import type {ApplicationContext$} from "src/platform/runtime/application-context";
import {browserRuntimeRequest$} from "src/platform/auth/browser-request";

export const initResponse$ = await requestApplicationInit$();

async function requestApplicationInit$() {
    const requestedUser$ = requestedUserFromUrl$()
    const bootstrap$ = sessionStorage_getItem("r1-auth-bootstrap");
    const body$ = __IS_DEV__
        ? {devUser: new URLSearchParams(windowLocation.search).get("token"), bootstrap: bootstrap$}
        : {bootstrap: bootstrap$};
    const response$ = await fetchPost<any>("auth/init", body$);
    if (bootstrap$) sessionStorage_removeItem("r1-auth-bootstrap");
    const version$ = readConfigurationVersion$(response$.configuration_version);
    if (response$.ok === 1 && import.meta.env.PROD && (!version$?.enforced || !version$.ready))
        return {...response$, ok: 0, code: "configuration_updating"};
    // On a public site an unsigned visitor can receive a substitution denial before opening sign-in.
    let guestRequest$ = false;
    if (response$.ok === 0 && requestedUser$ && !bootstrap$) {
        try {
            const discovery$ = await fetch("/api/sites/public", {cache: "no-store"});
            if (discovery$.ok) guestRequest$ = (await discovery$.json()).signed_in === false;
        } catch { /* The login button can still recover the real account. */ }
    }
    return {...response$, requested_user$: requestedUser$, guest_request$: guestRequest$};
}
let {ok, jsUid, authOrigin, originMode, msg} = initResponse$;


var opener: Window | null;
const closeOpener = () => {
    if (opener) {
        opener.close();
    }
}
export const openAuth = (account$?: unknown, resumeRequestedUser$ = true) => {
    if (typeof authOrigin !== "string" || !authOrigin) throw new Error("Authentication service is unavailable.");
    const state$ = crypto.randomUUID();
    const url$ = new URL(`/${btoa(String.fromCharCode(...new TextEncoder().encode(windowOrigin)))}`, authOrigin);
    url$.searchParams.set("state", state$);
    if (typeof account$ === "string") {
        if (!__IS_DEV__ || initResponse$.debug_auth_allowed !== true) throw new Error("Development login is unavailable.");
        url$.searchParams.set("debug", normalizeDevelopmentAccount$(account$));
    }

    const width = 600;
    const height = 700;

    const {screenX, screenY, outerWidth, outerHeight} = WINDOW
    const left = screenX + (outerWidth - width) / 2;
    const top = screenY + (outerHeight - height) / 2;

    const features = `width=${width},height=${height},left=${left},top=${top}`;
    closeOpener();
    opener = windowOpen(url$.href, "authPopup", features);
    const popup$ = opener;
    if (!popup$) throw new Error("The authentication window was blocked. Allow popups and try again.");
    let accepting$ = false;
    let providerActive$ = false;
    let authReady$ = false;
    let disposed$ = false;
    let polling$ = false;
    const pendingProbes$ = new Set<() => void>();
    const alive$ = () => new Promise<boolean>(resolve$ => {
        if (disposed$ || opener !== popup$) { resolve$(false); return; }
        const channel$ = new MessageChannel();
        const probe$ = crypto.randomUUID();
        const finish$ = (live$ = false) => {
            WINDOW.clearTimeout(timeout$);
            channel$.port1.close();
            channel$.port2.close();
            pendingProbes$.delete(finish$);
            resolve$(live$ && !disposed$ && opener === popup$);
        };
        const timeout$ = WINDOW.setTimeout(finish$, 2000);
        pendingProbes$.add(finish$);
        channel$.port1.onmessage = event$ => {
            if (event$.data?.kind === "r1-auth-alive" && event$.data?.state === state$ && event$.data?.probe === probe$)
                finish$(true);
        };
        try { popup$.postMessage({kind: "r1-auth-probe", state: state$, probe: probe$}, authOrigin, [channel$.port2]); }
        catch { finish$(); }
    });
    const receive$ = async (event$: MessageEvent) => {
        if (disposed$ || accepting$ || event$.origin !== authOrigin || event$.source !== popup$ || opener !== popup$ ||
            event$.data?.state !== state$) return;
        const lifecycle$ = event$.data?.kind === "r1-auth-provider-start" || event$.data?.kind === "r1-auth-provider-return";
        const intent$ = authPopupIntent$(event$.data, state$, event$.origin, event$.source, authOrigin, popup$);
        if (!lifecycle$ && !intent$) return;
        accepting$ = true;
        if (!await alive$()) { cleanup$(); return; }
        if (lifecycle$) {
            authReady$ = true;
            providerActive$ = event$.data.kind === "r1-auth-provider-start";
            popup$.postMessage({kind: "r1-auth-accepted", state: state$, ok: 1}, authOrigin);
            accepting$ = false;
            return;
        }
        try {
            if (intent$ === "logout") {
                const result$ = await fetchPost("auth/logout");
                if (!await alive$()) { cleanup$(); return; }
                if (result$.ok !== 1) throw new Error(result$.er || "Sign out failed. Please try again.");
                sessionStorage_removeItem("r1-auth-bootstrap");
            } else {
                sessionStorage_setItem("r1-auth-bootstrap", event$.data.session_id + ":" + event$.data.secret);
            }
            // Sign-in resumes the requested route on this origin. Signing out also ends substitution.
            const next$ = new URL(windowLocation.href);
            next$.searchParams.delete("token");
            if (intent$ === "logout" || !resumeRequestedUser$) next$.searchParams.delete("by_user");
            popup$.postMessage({kind: "r1-auth-accepted", state: state$, ok: 1}, authOrigin);
            windowLocation.replace(next$.href);
        } catch (error$) {
            if (!await alive$()) { cleanup$(); return; }
            accepting$ = false;
            popup$.postMessage({kind: "r1-auth-accepted", state: state$, ok: 0,
                error: error$ instanceof Error ? error$.message : "Authentication failed."}, authOrigin);
        }
    };
    const cleanup$ = () => {
        disposed$ = true;
        for (const cancel$ of [...pendingProbes$]) cancel$();
        WINDOW.removeEventListener("message", receive$);
        WINDOW.removeEventListener("beforeunload", cleanup$);
        WINDOW.clearInterval(closedTimer$);
    };
    // Confirm the auth document through a private port; never read Google's retained WindowProxy.closed.
    const closedTimer$ = WINDOW.setInterval(async () => {
        if (opener !== popup$) { cleanup$(); return; }
        if (disposed$ || !authReady$ || providerActive$ || accepting$ || polling$) return;
        polling$ = true;
        const live$ = await alive$();
        polling$ = false;
        if (!live$ && !providerActive$ && !accepting$) cleanup$();
    }, 1000);
    windowAddEventListener("message", receive$);
    windowAddEventListener("beforeunload", cleanup$);
}


//onBroadcastAuth here
windowAddEventListener("beforeunload", closeOpener);




const NetworkError = ()=><>Network Error!</>
const AuthError = () => {
    const [popupError$, setPopupError$] = useState("");
    const messages$ = decodeOperationMessages$({msg}).filter(message$ => message$.level$ !== "debug").map(message$ => message$.text$)
    const requiresSignIn$ = messages$.includes("Browser session not found.");
    const offerGuest$ = requiresSignIn$ && !requestedUserFromUrl$() && document.documentElement.dataset.guestAccess === "true"
    const resumeRequestedUser$ = requiresSignIn$ || (initResponse$.guest_request$ &&
        messages$.includes("User substitution was not authorized by the application configuration."));
    return (<div className={styles.containerNotAuthorized}>
        <p className={styles.messageNotAuthorized}>{requiresSignIn$
            ? offerGuest$ ? "To explore as a guest, choose “Continue without signing in” in the next window." : "Sign in to access this site."
            : "To access this resource, you must be authenticated and have the proper permissions."}</p>
        {typeof authOrigin === "string" && authOrigin
            ? <button className={styles.buttonNotAuthorized} onClick={() => {
                setPopupError$("");
                try { openAuth(undefined, resumeRequestedUser$); }
                catch (error$) { setPopupError$(error$ instanceof Error ? error$.message : "Authentication failed."); }
            }}>{offerGuest$ ? "Continue as guest or log in" : "Log in"}</button>
            : <p className={styles.messageNotAuthorized}>Authentication service is unavailable.</p>}
        {popupError$ && <p role="alert" className={styles.messageNotAuthorized}>{popupError$}</p>}
        {messages$.filter(text$ => text$ !== "Browser session not found.")
            .map((text$, index$) => <p key={index$} className={styles.messageNotAuthorized}>{text$}</p>)}
    </div>);
}

function ConfigurationUpdating$() {
    return <div className={styles.containerNotAuthorized}>
        <p className={styles.messageNotAuthorized}>The configuration is being updated. Please try again later.</p>
        <button className={styles.buttonNotAuthorized} onClick={() => windowLocation.reload()}>Try again</button>
    </div>;
}

function configurationLoadFailed$(error$: unknown) {
    console.error("Application bundle could not be loaded", error$);
    rootReact.render(<ConfigurationUpdating$/>);
}

// AI: Local dev/prod both run through the same Java host; Vite dev server is reached by Java proxy, deployed files by Java static runtime.
if (!ok) rootReact.render(isNetworkError ? <NetworkError/> : initResponse$.code === "configuration_updating" ? <ConfigurationUpdating$/> : <AuthError/>);
else if (import.meta.env.TYPESER_PROTECTED_MAIN) {
    for (const link of document.getElementsByTagName("link"))
        if (link.rel === "typeser-stylesheet") link.rel = "stylesheet";
    const mainUrl$ = "/-main.mjs?uid=" + jsUid + "&" + configurationVersionQuery$(initResponse$.configuration_version);
    void import(/* @vite-ignore */ mainUrl$).catch(configurationLoadFailed$);
}
export const authLaunchApp = (Root$:ReactNode | ((context$: ApplicationContext$) => ReactNode))=>{
    if (ok)  {
        // rootReact.render(<StrictMode>{Root$}</StrictMode>);
        rootReact.render(typeof Root$ === "function" ? Root$({init$: initResponse$,
            authenticate_$: openAuth, request_$: browserRuntimeRequest$}) : Root$);
    }

}
