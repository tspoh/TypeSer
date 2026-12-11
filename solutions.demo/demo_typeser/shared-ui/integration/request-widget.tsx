import {App} from "@modelcontextprotocol/ext-apps";
import {rootReact} from "src/platform/auth/pre-helpers";
import {readConfigurationVersion$, sameConfigurationVersion$} from "src/platform/auth/configuration-version";
import {browserRuntimeRequest$} from "src/platform/core/helpers";
import type {ApplicationContext$} from "src/platform/runtime/application-context";

/** Bind an MCP Apps frame to its opening receipt and to the account that approved its one-use browser session. */
export async function openRequestWidget$(): Promise<{context$: ApplicationContext$; route$: string}> {
    const sdk$ = new App({name: "Task requests", version: "1.0.0"}, {}, {autoResize: false});
    const id$ = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    const opening$ = Promise.withResolvers<{actor: string; action: string}>();
    const instance$ = crypto.randomUUID();
    const lifetime$ = new AbortController();
    let channel$: BroadcastChannel | undefined;
    let scope$: string | undefined;
    let generation$: bigint | undefined;
    const close$ = () => {
        if (lifetime$.signal.aborted) return;
        lifetime$.abort();
        channel$?.close();
        rootReact.render(<p role="status">This request window has closed.</p>);
    };
    sdk$.onteardown = async () => {close$(); return {};};
    sdk$.ontoolresult = async result$ => {
        try {
            const receipt$ = result$._meta?.["r1/widgetOpening"];
            if (scope$ && receipt$ === undefined) return;
            const value$ = result$.structuredContent;
            if (result$.isError || !value$ || typeof value$ !== "object" || !("actor" in value$) || !("action" in value$) ||
                typeof value$.actor !== "string" || !id$.test(value$.actor) ||
                (value$.action !== "list" && value$.action !== "new") ||
                !receipt$ || typeof receipt$ !== "object" || !("scope" in receipt$) || typeof receipt$.scope !== "string" ||
                !/^[0-9a-f]{64}$/.test(receipt$.scope) || !("generation" in receipt$) || typeof receipt$.generation !== "string" ||
                !/^[1-9][0-9]{0,18}$/.test(receipt$.generation) || !("opening_id" in receipt$) ||
                typeof receipt$.opening_id !== "string" || !id$.test(receipt$.opening_id)) throw new Error("Invalid request window opening.");
            if (scope$) {
                if (scope$ === receipt$.scope && BigInt(receipt$.generation) > generation$!) close$();
                return;
            }
            scope$ = receipt$.scope; generation$ = BigInt(receipt$.generation);
            const key$ = "typeser-request-widget:" + scope$;
            const actor$ = value$.actor, action$ = value$.action, sequence$ = receipt$.generation;
            channel$ = new BroadcastChannel(key$);
            channel$.onmessage = () => {
                if (localStorage.getItem(key$) !== sequence$ + "/" + instance$) close$();
            };
            await navigator.locks.request(key$, () => {
                const previous$ = localStorage.getItem(key$)?.split("/")[0];
                if (previous$ !== undefined && BigInt(previous$) > BigInt(sequence$)) throw new Error("This request window has been replaced.");
                localStorage.setItem(key$, sequence$ + "/" + instance$);
                channel$!.postMessage("activated");
            });
            opening$.resolve({actor: actor$, action: action$});
        } catch (error$) {opening$.reject(error$);}
    };
    const timeout$ = window.setTimeout(() => opening$.reject(new Error("The host did not deliver the request window opening.")), 45000);
    try {
        const [, item$] = await Promise.all([sdk$.connect(), opening$.promise]);
        const post$ = async (route$: string, body$: object) => {
            const response$ = await fetch(route$, {method: "POST", headers: {"Content-Type": "application/json", "X-R1-Session-Kind": "embedded"},
                body: JSON.stringify(body$), signal: lifetime$.signal});
            if (!response$.ok) throw new Error("The integration site refused this session.");
            const data$ = await response$.json();
            if (data$.ok !== 1) throw new Error("The integration site refused this session.");
            return data$;
        };
        const nonce$ = crypto.randomUUID();
        const pending$ = await post$("/api/auth/embedded/start", {nonce: nonce$});
        if (!id$.test(pending$.request_id) || !id$.test(pending$.session_id)) throw new Error("Invalid session request.");
        const approved$ = await sdk$.callServerTool({name: "authorize_request_widget", arguments: {action: pending$.request_id}});
        const approval$ = approved$.structuredContent;
        if (approved$.isError || !approval$ || typeof approval$ !== "object" || !("actor" in approval$) || !("action" in approval$) ||
            approval$.actor !== item$.actor || approval$.action !== pending$.request_id)
            throw new Error("The connected account did not approve this session.");
        const exchanged$ = await post$("/api/auth/init", {bootstrap: pending$.session_id + ":" + nonce$});
        const init$ = await post$("/api/auth/init", {});
        const version$ = readConfigurationVersion$(init$.configuration_version);
        const initial$ = readConfigurationVersion$(exchanged$.configuration_version);
        if (init$.real_user_ref !== item$.actor || exchanged$.real_user_ref !== item$.actor || init$.impersonated !== false ||
            init$.browser_session_kind !== "embedded" || !version$?.ready || !version$.enforced || !initial$ || !sameConfigurationVersion$(version$, initial$))
            throw new Error("The request form session does not match the connected account.");
        lifetime$.signal.throwIfAborted();
        await sdk$.sendSizeChanged({height: 720});
        return {route$: item$.action === "new" ? "/requests?new" : "/requests", context$: {
            init$: {...init$, requested_user$: ""},
            authenticate_$: () => {throw new Error("Reconnect the MCP client to switch accounts.");},
            request_$: (route$, options$) => {
                lifetime$.signal.throwIfAborted();
                const headers$ = new Headers(options$.headers);
                headers$.set("X-R1-Session-Kind", "embedded");
                return browserRuntimeRequest$(route$, {...options$, headers: headers$});
            },
        }};
    } catch (error$) {
        close$(); await sdk$.close(); throw error$;
    } finally {window.clearTimeout(timeout$);}
}
