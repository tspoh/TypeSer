import type {
    Sys_ui_operation_error,
    Sys_ui_operation_message,
    Sys_ui_operation_message_level,
} from "src/platform/ui/contracts/types-ui-events"

export type OperationMessagePathDecoder$ = (path$: unknown) => readonly string[] | undefined

export function structuredOperationMessagePayload$(value$: string): Record<string, unknown> | undefined {
    if (!value$.startsWith("{")) return
    try {
        const payload$: unknown = JSON.parse(value$)
        if (!payload$ || typeof payload$ !== "object" || Array.isArray(payload$)) return
        const record$ = payload$ as Record<string, unknown>
        if (record$.v !== 1 || typeof record$.text !== "string") return
        return record$
    } catch {
        return
    }
}

function operationMessageLevel$(prefix$: string): Sys_ui_operation_message_level {
    return prefix$ === "e:" ? "error"
        : prefix$ === "w:" ? "warning"
            : prefix$ === "i:" ? "info"
                : prefix$ === "d:" ? "debug" : "message"
}

export function decodeOperationMessages$(
    response$: Record<string, unknown>,
    decodePath$?: OperationMessagePathDecoder$,
): readonly Sys_ui_operation_message[] {
    const rawMessages$ = Array.isArray(response$.msg)
        ? response$.msg.filter((value$): value$ is string => typeof value$ === "string")
        : []
    if (typeof response$.er === "string" && response$.er) rawMessages$.push(`e:${response$.er}`)
    return rawMessages$.map(message$ => {
        const prefix$ = message$.slice(0, 2)
        const knownPrefix$ = prefix$ === "e:" || prefix$ === "w:" || prefix$ === "i:" ||
            prefix$ === "m:" || prefix$ === "d:"
        const encoded$ = knownPrefix$ ? message$.slice(2) : message$
        const payload$ = structuredOperationMessagePayload$(encoded$)
        const text$ = payload$ ? payload$.text as string : encoded$
        const path$ = payload$ && decodePath$ ? decodePath$(payload$.path) : undefined
        return {
            text$,
            level$: knownPrefix$ ? operationMessageLevel$(prefix$) : "message",
            ...(path$ ? {path$} : {}),
        } satisfies Sys_ui_operation_message
    })
}

export function operationResponseError$(
    response$: Record<string, unknown>,
    fallback$: string,
    decodePath$?: OperationMessagePathDecoder$,
): Sys_ui_operation_error {
    const decoded$ = decodeOperationMessages$(response$, decodePath$)
    const errorText$ = decoded$.filter(message$ => message$.level$ === "error").map(message$ => message$.text$).join("\n")
    const text$ = errorText$ || fallback$
    const messages$: readonly Sys_ui_operation_message[] = errorText$
        ? decoded$ : [...decoded$, {text$, level$: "error"}]
    const error$ = new Error(text$) as Sys_ui_operation_error
    Object.defineProperty(error$, Reflect.ownKeys({operation_messages_$: 1})[0], {value: messages$})
    return error$
}

export function operationErrorMessages$(
    error$: unknown,
    fallback$ = "Operation failed",
): readonly Sys_ui_operation_message[] {
    if (error$ && typeof error$ === "object") {
        const key$ = Reflect.ownKeys({operation_messages_$: 1})[0]
        const messages$ = (error$ as Record<PropertyKey, unknown>)[key$]
        if (Array.isArray(messages$)) return messages$ as readonly Sys_ui_operation_message[]
    }
    const text$ = error$ instanceof Error ? error$.message : String(error$ || fallback$)
    const decoded$ = decodeOperationMessages$({msg: [text$]})
    if (["e:", "w:", "i:", "m:", "d:"].includes(text$.slice(0, 2))) return decoded$
    return [{text$: text$ || fallback$, level$: "error"}]
}
