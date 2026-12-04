import {createRoot} from "react-dom/client";
import {withRequestedUser$} from "src/platform/auth/requested-user";

export const
    WINDOW = globalThis.window,
    rootDiv = globalThis.document?.getElementById("root")!,
    windowLocation = WINDOW?.location,
    windowOpen = WINDOW?.open, windowClose = WINDOW?.close,
    windowAddEventListener = WINDOW?.addEventListener, windowRemoveEventListener = WINDOW?.removeEventListener,
    windowOrigin = windowLocation?.origin, initPathname = windowLocation?.pathname,
    initSearch = windowLocation?.search, windowLocationReload = windowLocation?.reload,
    {log: console_log} = console,

    originProtocol = windowLocation?.protocol, originHostName = windowLocation?.hostname, originPort = windowLocation?.port,
    isSecure = originProtocol === 'https:',
    sessionStorage_getItem = (key: string) => sessionStorage.getItem(key),
    sessionStorage_setItem = (key: string, value: string) => sessionStorage.setItem(key, value),
    sessionStorage_removeItem = (key: string) => sessionStorage.removeItem(key);

export let rootReact: ReturnType<typeof createRoot>;
if (typeof document !== "undefined") rootReact = createRoot(rootDiv);

export let isNetworkError = 0
export const fetchAny = async <T extends object>(path: string, options: RequestInit): Promise<{ok: 0, er?: string, msg?: readonly string[]} | (T & {ok: 1, msg?: readonly string[]})> => {
    let response: Response;
    try {
        let requestPath$ = "/api/" + path
        if (windowLocation) {
            const requestUrl$ = new URL(requestPath$, windowLocation.href)
            requestPath$ = requestUrl$.pathname === "/api/auth/init" || requestUrl$.pathname.startsWith("/api/runtime/")
                ? withRequestedUser$(requestUrl$)
                : `${requestUrl$.pathname}${requestUrl$.search}${requestUrl$.hash}`
        }
        response = await fetch(requestPath$, options);
    } catch (e) {
        isNetworkError = 1;
        console.log(e);
        return {ok: 0, er: "Network error"}
    }
    isNetworkError = 0;
    if (!response.ok) {
        const authError$ = response.status === 403 && path.startsWith("auth/oauth2/")
            ? response.headers.get("X-R1-Auth-Error") : null;
        try { void response.body?.cancel()?.catch?.(() => {}); } catch {}
        return {ok: 0, er: authError$ ? `${authError$} (HTTP 403)` : response.statusText || `HTTP ${response.status}`};
    }
    let payload$: unknown;
    try {
        payload$ = await response.json();
    } catch (error) {
        console.log(error);
        return {ok: 0, er: "Invalid API response envelope"};
    }
    if (!payload$ || typeof payload$ !== "object" || Array.isArray(payload$)) return {ok: 0, er: "Invalid API response envelope"};
    const envelope$ = payload$ as {ok?: unknown, er?: unknown, msg?: unknown};
    if (envelope$.msg !== undefined && (!Array.isArray(envelope$.msg) || envelope$.msg.some(message$ => typeof message$ !== "string"))) return {ok: 0, er: "Invalid API response envelope"};
    if (envelope$.er !== undefined && typeof envelope$.er !== "string") return {ok: 0, er: "Invalid API response envelope"};
    if (envelope$.ok === 1) return payload$ as T & {ok: 1, msg?: readonly string[]};
    if (envelope$.ok === 0) return payload$ as {ok: 0, er?: string, msg?: readonly string[]};
    return {ok: 0, er: "Invalid API response envelope"};
}
export const fetchPost = <T extends object>(path: string, body: any = {}) => {
    return fetchAny<T>(path, {
        method: "post",
        body: JSON.stringify(body),
        headers: {"Content-Type": "application/json"},
    })
}
