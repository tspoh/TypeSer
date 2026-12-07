import {configurationVersionFromHeader$, readConfigurationVersion$, sameConfigurationVersion$, type ConfigurationVersion$} from "src/platform/auth/configuration-version"
import {withRequestedUser$} from "src/platform/auth/requested-user";

export type ConfigurationRequestContext$ = {
    readonly configuration_version$: ConfigurationVersion$
    observe_configuration_version$(version$: ConfigurationVersion$): void
    readonly request_$: (path$: string, options$: RequestInit) => Promise<Response>
}

/** Ordinary browser transport; embedded entries supply their own instance capability. */
export function browserRuntimeRequest$(path$: string, options$: RequestInit): Promise<Response> {
    const requestUrl$ = new URL("/api/" + path$, window.location.href)
    const requestPath$ = requestUrl$.pathname.startsWith("/api/runtime/")
        ? withRequestedUser$(requestUrl$)
        : `${requestUrl$.pathname}${requestUrl$.search}${requestUrl$.hash}`
    return fetch(requestPath$, options$)
}

export const fetchAny = async <T extends object>(path: string, options: RequestInit, context$?: ConfigurationRequestContext$): Promise<{ok: 0, er?: string, status?: number, msg?: readonly string[]} | (T & {ok: 1, msg?: readonly string[]})> => {
    const headers = new Headers(options.headers);
    if (context$?.configuration_version$.enforced) {
        headers.set("X-PG-Version", context$.configuration_version$.pg_version);
        headers.set("X-Deploy-Version", context$.configuration_version$.deploy_version);
    }
    let response: Response;
    try {
        response = await (context$?.request_$ ?? browserRuntimeRequest$)(path, {...options, headers});
    } catch (error) {
        if (!options.signal?.aborted) console.log(error);
        return {ok: 0, er: "Network error"};
    }
    const headerVersion$ = configurationVersionFromHeader$(response.headers.get("X-Configuration-Version"));
    if (!response.ok) {
        if (context$ && headerVersion$) context$.observe_configuration_version$(headerVersion$);
        try { void response.body?.cancel()?.catch?.(() => {}); } catch {}
        return {ok: 0, status: response.status, er: response.statusText || `HTTP ${response.status}`};
    }
    let payload$: unknown;
    try {
        payload$ = await response.json();
    } catch (error) {
        console.log(error);
        return {ok: 0, er: "Invalid API response envelope"};
    }
    if (!payload$ || typeof payload$ !== "object" || Array.isArray(payload$)) return {ok: 0, er: "Invalid API response envelope"};
    const envelope$ = payload$ as {ok?: unknown, er?: unknown, msg?: unknown, configuration_version?: unknown};
    const version$ = readConfigurationVersion$(envelope$.configuration_version) ?? headerVersion$;
    if (context$?.configuration_version$.enforced && !version$) return {ok: 0, er: "The server did not return a valid publication version"};
    if (context$?.configuration_version$.enforced && version$) {
        context$.observe_configuration_version$(version$);
        if (!version$.enforced || !version$.ready || !sameConfigurationVersion$(version$, context$.configuration_version$))
            return {ok: 0, er: version$.ready ? "The configuration was updated. Restart the application to continue." : "The configuration is being updated. Please try again later."};
    }
    if (envelope$.msg !== undefined && (!Array.isArray(envelope$.msg) || envelope$.msg.some(message$ => typeof message$ !== "string"))) return {ok: 0, er: "Invalid API response envelope"};
    if (envelope$.er !== undefined && typeof envelope$.er !== "string") return {ok: 0, er: "Invalid API response envelope"};
    if (envelope$.ok === 1) return payload$ as T & {ok: 1, msg?: readonly string[]};
    if (envelope$.ok === 0) return payload$ as {ok: 0, er?: string, msg?: readonly string[]};
    return {ok: 0, er: "Invalid API response envelope"};
}

export const fetchPost = <T extends object>(path: string, body: any = {}, context$?: ConfigurationRequestContext$, signal$?: AbortSignal) => {
    return fetchAny<T>(path, {
        method: "post",
        body: JSON.stringify(body),
        headers: {"Content-Type": "application/json"},
        ...(signal$ ? {signal: signal$} : {}),
    }, context$)
}
