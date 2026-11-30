import {md_independent_info_register, type Md_metadata} from "src/platform/metadata/metadata"
import {normalizeServerTemporalJson$} from "src/platform/runtime/server-temporal-wire"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {withRequestedUser$} from "src/platform/auth/requested-user"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import type {app_manager} from "src/platform/runtime/app-manager"

export type WebSocketMessage$ = {
    readonly manager$: FForm<typeof app_manager>
    readonly register$: typeof md_independent_info_register
    readonly records$: readonly md_independent_info_register[]
}

/** One channel owned by the initialized application manager; payload interpretation is configuration code. */
export function connectApplicationWebSocket$(manager$: FForm<typeof app_manager>, configuration$: Md_metadata) {
    const context$ = manager$.parameters$.application_context$
    const typeId$ = context$.init$.web_socket_type
    if (typeId$ == null) return
    if (typeof typeId$ !== "string" || !/^1[0-9a-f]{4}$/.test(typeId$)) throw new Error("Invalid WebSocket register identity")
    const register$ = Object.values(configuration$.children).find(type$ =>
        type$.prototype instanceof md_independent_info_register &&
        (type$.code$ & 0xffff) === Number.parseInt(typeId$.slice(1), 16)) as typeof md_independent_info_register | undefined
    const handler$ = manager$.parameters$.on_web_socket$
    if (!register$ || !handler$) throw new Error("The site exposes app_web_socket but has no matching frontend register/handler")
    const url$ = new URL(withRequestedUser$(new URL("/api/runtime/web_socket", window.location.href)), window.location.href)
    const version$ = configurationRequestContext$(configuration$)?.configuration_version$
    if (version$) {
        url$.searchParams.set("pg_version", version$.pg_version)
        url$.searchParams.set("deploy_version", version$.deploy_version)
    }
    if (context$.init$.browser_session_kind === "embedded") url$.searchParams.set("session_kind", "embedded")
    url$.protocol = url$.protocol === "https:" ? "wss:" : "ws:"
    const socket$ = new WebSocket(url$)
    let pending$ = Promise.resolve()
    const close$ = () => { socket$.close(); manager$.web_socket_connected$ = false }
    manager$.on_dispose_$(close$)
    socket$.onclose = () => { manager$.web_socket_connected$ = false }
    socket$.onerror = () => { console.error("Application WebSocket transport failed") }
    socket$.onmessage = message$ => {
        pending$ = pending$.then(async () => {
            if (manager$.lifetime_signal_$.aborted) return
            if (typeof message$.data !== "string") throw new Error("WebSocket requires a text payload")
            const value$ = JSON.parse(message$.data) as Record<string, unknown>
            if (!value$ || typeof value$ !== "object" || Array.isArray(value$) || value$.type_id !== typeId$) throw new Error("WebSocket register mismatch")
            if (value$.ready === true && Object.keys(value$).length === 2) {
                manager$.web_socket_connected$ = true
                return
            }
            if (!manager$.web_socket_connected$ || Object.keys(value$).length !== 2 || !Array.isArray(value$.records)) throw new Error("Invalid WebSocket record array")
            const records$ = value$.records.map(row$ => register$.adjust_value$(
                normalizeServerTemporalJson$(register$, row$, "WebSocket record") as never))
            await handler$({manager$, register$, records$})
        }).catch(error$ => {
            console.error("Application WebSocket handler failed", error$)
            close$()
        })
    }
}
