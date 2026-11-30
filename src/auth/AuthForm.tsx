import {useState} from "react";
import {normalizeDevelopmentAccount$} from "src/platform/auth/auth-intent";

import {authBox, authContainer, authDebug, authDebugField, authDebugSuffix, authLegal, authTitle} from "src/auth/auth.module.css";

export const AuthForm = ({openerMode$, state$, loginRequest$, connectionLabel$, debugAllowed$, initialError$, googleSignInEnabled$, externalProvidersAllowed$, appleSignInEnabled$, microsoftSignInEnabled$, onGoogleStart$, onAppleStart$, onMicrosoftStart$, onLeave$}: {
    openerMode$: string, state$: string, loginRequest$: string, connectionLabel$: string, debugAllowed$: boolean, initialError$: string, googleSignInEnabled$: boolean, externalProvidersAllowed$: boolean, appleSignInEnabled$: boolean, microsoftSignInEnabled$: boolean,
    onGoogleStart$: () => Promise<void>, onAppleStart$: () => Promise<void>, onMicrosoftStart$: () => Promise<void>, onLeave$: () => Promise<void>
}) => {
    const [error$, setError$] = useState(initialError$);
    const [account$, setAccount$] = useState("");
    const [attempt$] = useState(() => crypto.randomUUID());
    const [pending$, setPending$] = useState(false);
    const doProvider$ = async (start$: () => Promise<void>) => {
        setError$("");
        setPending$(true);
        try { await start$(); }
        catch (error$) { setError$(error$ instanceof Error ? error$.message : "Authentication failed."); setPending$(false); }
    };
    return (
        <div className={authContainer}>
            {error$ && <p role="alert">{error$}</p>}
            <div className={authBox}>
                <h1 className={authTitle}>Sign in to your account</h1>
                {connectionLabel$ && <p>{connectionLabel$}</p>}

                <button onClick={() => doProvider$(onGoogleStart$)} disabled={pending$ || !googleSignInEnabled$}>
                    <span>Continue with Google</span>
                </button>

                {!googleSignInEnabled$ && <p>{openerMode$ ? "Google sign-in is unavailable for this application." : "Open an application and choose Sign in to continue."}</p>}

                {externalProvidersAllowed$ && <button onClick={() => doProvider$(onAppleStart$)} disabled={pending$ || !appleSignInEnabled$}
                    title={appleSignInEnabled$ ? undefined : "Apple sign-in is not available yet."}>
                    <span>Continue with Apple</span>
                </button>}

                {externalProvidersAllowed$ && <button onClick={() => doProvider$(onMicrosoftStart$)} disabled={pending$ || !microsoftSignInEnabled$}
                    title={microsoftSignInEnabled$ ? undefined : "Microsoft sign-in is not available yet."}>
                    <span>Continue with Microsoft</span>
                </button>}
                {(__IS_DEV__ === 1 || debugAllowed$) &&
                    <form method="get" className={authDebug} onSubmit={event$ => {
                        try { normalizeDevelopmentAccount$(account$); }
                        catch (error$) { event$.preventDefault(); setError$((error$ as Error).message); }
                    }}>
                        <input type="hidden" name="state" value={state$}/>
                        <input type="hidden" name="login_request" value={loginRequest$}/>
                        <input type="hidden" name="attempt" value={attempt$}/>
                        <label className={authDebugField}>
                            <input name="debug" aria-label="Development account" value={account$}
                                onChange={event$ => setAccount$(event$.currentTarget.value)}/>
                            <span className={authDebugSuffix}>@localhost</span>
                        </label>
                        <button type="submit" disabled={pending$}>
                            <span>Debug</span>
                        </button>
                    </form>
                }
                <button disabled={pending$} onClick={async () => {
                    setPending$(true);
                    try { await onLeave$(); }
                    catch (error$) { setError$(error$ instanceof Error ? error$.message : "Sign out failed."); setPending$(false); }
                }}>Continue without signing in</button>
            </div>

            <div className={authLegal}>
                <a href="/privacy">Privacy Policy</a>
            </div>
        </div>
    );
};
