import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parse} from "@babel/parser";
import {stripTypeScriptTypes} from "node:module";
import {MessageChannel} from "node:worker_threads";
import {authPopupIntent$, normalizeDevelopmentAccount$} from "../../../platform/auth/auth-intent.ts";

// Execute the real opener closure with local fakes; no browser/host globals or actual session are changed.
async function checkAuthPopup$() {
    const launchSource$ = readFileSync(new URL("../../../platform/auth/auth-launch.tsx", import.meta.url), "utf8");
    const probeHandler$ = launchSource$.match(/WINDOW\.addEventListener\("message", (event\$ => \{[\s\S]*?)\n\s*\}\);/);
    assert.ok(probeHandler$, "Load the actual popup probe responder.");
    const createProbeReceiver$ = new Function("targetOrigin$", "receiver$", "state$", `return (${probeHandler$[1]}\n});`);
    const expectedReceiver$ = {}, probeReplies$ = [];
    const respondProbe$ = createProbeReceiver$("https://fixture.example.test", expectedReceiver$, "bound-nonce");
    const probeEvent$ = {origin: "https://fixture.example.test", source: expectedReceiver$,
        data: {kind: "r1-auth-probe", state: "bound-nonce", probe: "fresh-challenge"},
        ports: [{postMessage: data$ => probeReplies$.push(data$), close() {}}]};
    for (const forged$ of [{...probeEvent$, origin: "https://other.example"}, {...probeEvent$, source: {}},
        {...probeEvent$, data: {...probeEvent$.data, state: "wrong"}}, {...probeEvent$, ports: []}]) respondProbe$(forged$);
    assert.equal(probeReplies$.length, 0, "The actual auth responder rejects unbound probe requests.");
    respondProbe$(probeEvent$);
    assert.deepEqual(probeReplies$, [{kind: "r1-auth-alive", state: "bound-nonce", probe: "fresh-challenge"}]);
    const debugAdmission$ = launchSource$.match(/^ {8}debugAllowed\$ = (.+);$/m);
    assert.ok(debugAdmission$, "Load the actual auth popup server-admission expression.");
    const admitPopup$ = new Function("__IS_DEV__", "context$", `return (${debugAdmission$[1]});`);
    for (const bundleMode$ of [0, 1]) {
        assert.equal(admitPopup$(bundleMode$, {debug_allowed: true}), true);
        assert.equal(admitPopup$(bundleMode$, {debug_allowed: false}), false);
        assert.equal(admitPopup$(bundleMode$, {}), false);
    }
    const source$ = readFileSync(new URL("../../../platform/auth/pre-auth.tsx", import.meta.url), "utf8");
    const parsed$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]});
    const declarations$ = parsed$.program.body.map(statement$ =>
        statement$.type === "ExportNamedDeclaration" ? statement$.declaration : statement$)
        .filter(statement$ => statement$?.type === "VariableDeclaration" &&
            statement$.declarations.some(declaration$ => declaration$.id.type === "Identifier" &&
                ["opener", "closeOpener", "openAuth"].includes(declaration$.id.name)));
    assert.equal(declarations$.length, 3, "The test must load the current popup closure, not a copied implementation.");
    const closeBinding$ = parsed$.program.body.find(statement$ => statement$.type === "ExpressionStatement" &&
        statement$.expression.type === "CallExpression" && statement$.expression.callee.type === "Identifier" &&
        statement$.expression.callee.name === "windowAddEventListener" &&
        statement$.expression.arguments[1]?.type === "Identifier" && statement$.expression.arguments[1].name === "closeOpener");
    assert.ok(closeBinding$, "Load the actual app unload popup-close binding.");
    const program$ = `(function(dependencies$) { const {__IS_DEV__, initResponse$, authOrigin, windowOrigin, WINDOW, windowLocation,
        windowOpen, windowAddEventListener, crypto, MessageChannel, authPopupIntent$, normalizeDevelopmentAccount$,
        fetchPost, sessionStorage_setItem, sessionStorage_removeItem} = dependencies$;
        ${declarations$.map(statement$ => source$.slice(statement$.start, statement$.end)).join("\n")}
        ${source$.slice(closeBinding$.start, closeBinding$.end)}
        return openAuth; })`;
    const compiled$ = stripTypeScriptTypes(program$);
    const create$ = new Function(`return ${compiled$}`)();
    const authError$ = parsed$.program.body.flatMap(statement$ =>
        statement$.type === "VariableDeclaration" ? statement$.declarations : [])
        .find(declaration$ => declaration$.id.type === "Identifier" && declaration$.id.name === "AuthError");
    const return$ = authError$?.init.body.body.find(statement$ => statement$.type === "ReturnStatement");
    const loginButton$ = return$?.argument.children.find(child$ => child$.type === "JSXExpressionContainer" &&
        child$.expression.type === "ConditionalExpression" && child$.expression.consequent.type === "JSXElement")
        ?.expression.consequent;
    const click$ = loginButton$?.openingElement.attributes.find(attribute$ => attribute$.name?.name === "onClick")?.value.expression;
    assert.ok(click$, "Load the actual signed-out Log in handler.");
    const errorStates$ = [];
    let openingFailure$ = new Error("The authentication window was blocked.");
    const clickLogin$ = new Function("openAuth", "setPopupError$", "resumeRequestedUser$",
        `return (${stripTypeScriptTypes(source$.slice(click$.start, click$.end))});`)(
        (account$, resume$) => { assert.equal(resume$, false); if (openingFailure$) throw openingFailure$; }, value$ => errorStates$.push(value$), false);
    assert.doesNotThrow(clickLogin$);
    assert.deepEqual(errorStates$, ["", "The authentication window was blocked."]);
    openingFailure$ = undefined;
    clickLogin$();
    assert.equal(errorStates$.at(-1), "", "Retry clears the displayed opening failure.");
    const frame$ = ({blocked$ = false, dev$ = 1, admitted$ = true, logout$ = async () => ({ok: 1})} = {}) => {
        const listeners$ = new Map(), intervals$ = new Set(), storage$ = new Map();
        const popups$ = [], navigation$ = [];
        let nonce$ = 0, logoutCalls$ = 0;
        const add$ = (kind$, handler$) => {
            if (!listeners$.has(kind$)) listeners$.set(kind$, new Set());
            listeners$.get(kind$).add(handler$);
        };
        const dependencies$ = {
            __IS_DEV__: dev$, initResponse$: {debug_auth_allowed: admitted$},
            authOrigin: "http://localhost:5191", windowOrigin: "http://localhost:5421",
            crypto: {randomUUID: () => `00000000-0000-4000-8000-${String(++nonce$).padStart(12, "0")}`},
            authPopupIntent$, normalizeDevelopmentAccount$, MessageChannel,
            windowLocation: {href: "http://localhost:5421/home?token=4&by_user=5%40localhost", replace: value$ => navigation$.push(value$)},
            WINDOW: {screenX: 0, screenY: 0, outerWidth: 1200, outerHeight: 900,
                setTimeout: handler$ => setTimeout(handler$, 40), clearTimeout,
                setInterval: handler$ => { intervals$.add(handler$); return handler$; },
                clearInterval: handler$ => intervals$.delete(handler$),
                removeEventListener: (kind$, handler$) => listeners$.get(kind$)?.delete(handler$)},
            windowAddEventListener: add$,
            windowOpen: url$ => {
                if (blocked$) return null;
                const receiver$ = {};
                const reply$ = createProbeReceiver$(dependencies$.windowOrigin, receiver$, new URL(url$).searchParams.get("state"));
                const popup$ = {url$: new URL(url$), closed: false, live$: true, messages$: [],
                    close() { this.closed = true; },
                    postMessage(data$, origin$, ports$) {
                        if (data$.kind === "r1-auth-probe") {
                            if (this.live$ && !Object.getOwnPropertyDescriptor(this, "closed").value) {
                                reply$({data: data$, origin: dependencies$.windowOrigin, source: receiver$, ports: ports$});
                            }
                        } else this.messages$.push({data$, origin$});
                    }};
                popups$.push(popup$); return popup$;
            },
            fetchPost: async path$ => { assert.equal(path$, "auth/logout"); logoutCalls$++; return logout$(); },
            sessionStorage_setItem: (key$, value$) => storage$.set(key$, value$),
            sessionStorage_removeItem: key$ => storage$.delete(key$),
        };
        return {open$: create$(dependencies$), popups$, intervals$, storage$, navigation$,
            logoutCalls$: () => logoutCalls$,
            emit$: async (kind$, event$) => { for (const listener$ of [...listeners$.get(kind$) ?? []]) await listener$(event$); },
            messageListeners$: () => listeners$.get("message")?.size ?? 0};
    };
    const message$ = (popup$, kind$ = "r1-auth-result") => ({source: popup$, origin: "http://localhost:5191", data: {
        kind: kind$, ok: 1, state: popup$.url$.searchParams.get("state"),
        session_id: "00000000-0000-4000-8000-000000000002", secret: "opaque_test_bootstrap_123456",
    }});
    const blocked$ = frame$({blocked$: true});
    assert.throws(() => blocked$.open$("4"), /window was blocked/);
    assert.equal(blocked$.intervals$.size, 0);
    assert.equal(blocked$.messageListeners$(), 0);
    for (const options$ of [{dev$: 0}, {admitted$: false}]) {
        const forbidden$ = frame$(options$);
        assert.throws(() => forbidden$.open$("4"), /Development login is unavailable/);
        assert.equal(forbidden$.popups$.length, 0);
    }
    const cancelled$ = frame$();
    cancelled$.open$();
    const cancelledPopup$ = cancelled$.popups$[0];
    await cancelled$.emit$("message", message$(cancelledPopup$, "r1-auth-provider-return"));
    cancelledPopup$.close();
    // A queued result after manual close must be ignored even before the close-poll timer fires.
    await cancelled$.emit$("message", message$(cancelledPopup$));
    assert.equal(cancelled$.navigation$.length, 0);
    assert.equal(cancelled$.storage$.size, 0);
    for (const timer$ of [...cancelled$.intervals$]) await timer$();
    assert.equal(cancelled$.messageListeners$(), 0);
    assert.equal(cancelled$.intervals$.size, 0);
    assert.equal(cancelled$.navigation$.length, 0);
    assert.equal(cancelled$.logoutCalls$(), 0);
    const login$ = frame$();
    const provider$ = frame$();
    provider$.open$();
    const providerPopup$ = provider$.popups$[0];
    const startProvider$ = message$(providerPopup$, "r1-auth-provider-start");
    await provider$.emit$("message", message$(providerPopup$, "r1-auth-provider-return"));
    for (const forged$ of [{...startProvider$, origin: "https://accounts.google.com"},
        {...startProvider$, source: {}}, {...startProvider$, data: {...startProvider$.data, state: "wrong"}}])
        await provider$.emit$("message", forged$);
    providerPopup$.closed = true;
    for (const timer$ of [...provider$.intervals$]) await timer$();
    assert.equal(provider$.messageListeners$(), 0, "Forged provider messages must not suspend close cleanup.");
    const google$ = frame$();
    google$.open$();
    const googlePopup$ = google$.popups$[0];
    await google$.emit$("message", message$(googlePopup$, "r1-auth-provider-start"));
    assert.equal(googlePopup$.messages$[0].data$.ok, 1, "The popup waits for acknowledgement before navigating to Google.");
    Object.defineProperty(googlePopup$, "closed", {configurable: true, get() {
        throw new Error("Google COOP forbids WindowProxy.closed access");
    }});
    for (const timer$ of [...google$.intervals$]) assert.doesNotThrow(timer$);
    await google$.emit$("message", {...message$(googlePopup$), origin: "https://accounts.google.com"});
    assert.equal(google$.storage$.size, 0);
    // Keep the throwing getter through the callback and final result: COOP reporting can survive navigation.
    await google$.emit$("message", message$(googlePopup$, "r1-auth-provider-return"));
    assert.equal(google$.navigation$.length, 0, "Provider return is only a lifecycle acknowledgement, not login.");
    await google$.emit$("message", message$(googlePopup$));
    assert.equal(google$.navigation$.length, 1);
    const returnedClosed$ = frame$();
    returnedClosed$.open$();
    const returnedPopup$ = returnedClosed$.popups$[0];
    await returnedClosed$.emit$("message", message$(returnedPopup$, "r1-auth-provider-start"));
    await returnedClosed$.emit$("message", message$(returnedPopup$, "r1-auth-provider-return"));
    returnedPopup$.close();
    await returnedClosed$.emit$("message", message$(returnedPopup$));
    assert.equal(returnedClosed$.storage$.size, 0, "A queued result after provider return and manual close remains rejected.");
    for (const timer$ of [...returnedClosed$.intervals$]) await timer$();
    assert.equal(returnedClosed$.intervals$.size, 0, "Provider return resumes close cleanup.");
    login$.open$(" 4@localhost ");
    const popup$ = login$.popups$[0];
    assert.equal(popup$.url$.searchParams.get("debug"), "4");
    const valid$ = message$(popup$);
    for (const forged$ of [{...valid$, origin: "http://other.example"}, {...valid$, source: {}},
        {...valid$, data: {...valid$.data, state: "wrong"}}]) await login$.emit$("message", forged$);
    assert.equal(login$.storage$.size, 0);
    assert.equal(login$.navigation$.length, 0);
    await login$.emit$("message", valid$);
    await login$.emit$("message", valid$);
    assert.equal(login$.navigation$.length, 1);
    assert.equal(login$.navigation$[0], "http://localhost:5421/home?by_user=5%40localhost", "Sign-in on the target origin resumes its requested perspective");
    assert.ok(login$.storage$.has("r1-auth-bootstrap"));
    assert.equal(popup$.messages$[0].origin$, "http://localhost:5191");
    assert.equal(popup$.messages$[0].data$.ok, 1);
    await login$.emit$("beforeunload");
    assert.equal(popup$.closed, true);
    assert.equal(login$.messageListeners$(), 0);
    assert.equal(login$.intervals$.size, 0);
    const replaced$ = frame$();
    replaced$.open$(); const old$ = replaced$.popups$[0];
    replaced$.open$(); const current$ = replaced$.popups$[1];
    assert.equal(old$.closed, true);
    await replaced$.emit$("message", message$(old$));
    assert.equal(replaced$.navigation$.length, 0);
    await replaced$.emit$("message", message$(current$));
    assert.equal(replaced$.navigation$.length, 1);
    const signedOut$ = frame$();
    signedOut$.storage$.set("r1-auth-bootstrap", "pending-test");
    signedOut$.open$();
    await signedOut$.emit$("message", message$(signedOut$.popups$[0], "r1-auth-logout"));
    assert.equal(signedOut$.logoutCalls$(), 1);
    assert.equal(signedOut$.storage$.size, 0);
    assert.equal(signedOut$.navigation$[0], "http://localhost:5421/home");
    const failed$ = frame$({logout$: async () => ({ok: 0, er: "Test logout rejection"})});
    failed$.open$();
    const failedPopup$ = failed$.popups$[0];
    await failed$.emit$("message", message$(failedPopup$, "r1-auth-logout"));
    assert.equal(failed$.navigation$.length, 0);
    assert.equal(failedPopup$.messages$[0].data$.ok, 0);
    assert.equal(failedPopup$.messages$[0].data$.error, "Test logout rejection");
    await failed$.emit$("message", message$(failedPopup$));
    assert.equal(failed$.navigation$.length, 1, "A current failed logout must not disable subsequent login.");
    for (const replace$ of [false, true]) {
        let finishLogout$;
        const pending$ = frame$({logout$: () => new Promise(resolve$ => { finishLogout$ = resolve$; })});
        pending$.open$();
        const obsoletePopup$ = pending$.popups$[0];
        const accepting$ = pending$.emit$("message", message$(obsoletePopup$, "r1-auth-logout"));
        while (!finishLogout$) await new Promise(resolve$ => setImmediate(resolve$));
        assert.equal(pending$.logoutCalls$(), 1);
        if (replace$) pending$.open$();
        else obsoletePopup$.close();
        pending$.storage$.set("r1-auth-bootstrap", "newer-pending-login");
        finishLogout$({ok: 1});
        await accepting$;
        assert.equal(pending$.navigation$.length, 0, "An obsolete logout must not navigate the current application.");
        assert.equal(pending$.storage$.get("r1-auth-bootstrap"), "newer-pending-login");
        assert.equal(obsoletePopup$.messages$.length, 0);
        if (replace$) {
            await pending$.emit$("message", message$(pending$.popups$[1]));
            assert.equal(pending$.navigation$.length, 1, "The replacement popup must remain usable.");
        }
    }
    let rejectLogout$;
    const lateFailure$ = frame$({logout$: () => new Promise((resolve$, reject$) => { rejectLogout$ = reject$; })});
    lateFailure$.open$();
    const failedOldPopup$ = lateFailure$.popups$[0];
    const failedAccept$ = lateFailure$.emit$("message", message$(failedOldPopup$, "r1-auth-logout"));
    while (!rejectLogout$) await new Promise(resolve$ => setImmediate(resolve$));
    lateFailure$.open$();
    rejectLogout$(new Error("Test transport failure"));
    await failedAccept$;
    assert.equal(failedOldPopup$.messages$.length, 0, "An obsolete transport failure must not acknowledge the old popup.");
    assert.equal(lateFailure$.navigation$.length, 0);
    await lateFailure$.emit$("message", message$(lateFailure$.popups$[1]));
    assert.equal(lateFailure$.navigation$.length, 1);
    console.log("PASS: actual auth responder and opener use bound MessageChannel liveness without WindowProxy.closed, including Google return; blocked/cancelled/replaced popup, origin/source/nonce, duplicate acceptance, stale async logout/failure, retry, app logout and cleanup remain covered.");
}

await checkAuthPopup$();
