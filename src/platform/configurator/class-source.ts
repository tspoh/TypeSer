import {STORE_PATH} from "src/platform/core/constants"
import type {Md_root} from "src/platform/metadata/metadata"

import type {MdTsSourceContext$} from "src/platform/types/types"

export function createMdTsSourceContext$(): MdTsSourceContext$ {
    const context$: MdTsSourceContext$ = {
        metadataClassSourceName$,
        valueToTs$: value$ => valueToTs$(value$, context$),
    }
    return context$
}

export function metadataClassSourceName$(class$: Md_root): string {
    const owner$ = (class$ as Md_root & {
        readonly [STORE_PATH]?: {conf_owner_$?: Md_root}
    })[STORE_PATH]?.conf_owner_$
    if (owner$) return `${metadataClassSourceName$(owner$)}$${class$.name$ || class$.name}`
    return class$.name$ || class$.name
}

function metadataClassToken$(value$: unknown): value$ is Md_root {
    return typeof value$ === "function" && !!value$.prototype &&
        typeof (value$ as Md_root).adjust_value$ === "function"
}

function sourceKey$(key$: string): string {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key$) ? key$ : JSON.stringify(key$)
}

export function valueToTs$(value$: unknown, context$: MdTsSourceContext$ = createMdTsSourceContext$()): string {
    if (value$ === null) return "null"
    if (value$ === undefined) return "undefined"
    if (typeof value$ === "string") return JSON.stringify(value$)
    if (typeof value$ === "number" || typeof value$ === "boolean") return String(value$)
    if (typeof value$ === "bigint") return `${value$}n`
    if (value$ instanceof Date) return JSON.stringify(value$.toISOString())
    if (metadataClassToken$(value$)) return context$.metadataClassSourceName$(value$)
    if (typeof value$ === "function") {
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value$.name)) return value$.name
        throw new Error("TypeScript field function must be named")
    }
    const reference$ = value$ as {readonly ref$?: unknown, readonly metadata_$?: Md_root}
    if (reference$.ref$ === value$ && reference$.metadata_$ && value$ === reference$.metadata_$.empty_value_$) {
        return `${context$.metadataClassSourceName$(reference$.metadata_$)}.empty_value_$`
    }
    const serializable$ = value$ as {toJSON?: (mode?: "TS", context$?: MdTsSourceContext$) => unknown}
    if (typeof serializable$?.toJSON === "function") {
        const serialized$ = serializable$.toJSON("TS", context$)
        if (typeof serialized$ === "string") return serialized$
        if (serialized$ !== value$) return valueToTs$(serialized$, context$)
    }
    if (Array.isArray(value$)) return `[${value$.map(item$ => valueToTs$(item$, context$)).join(", ")}]`
    if (value$ instanceof Set) return `[${[...value$].map(item$ => valueToTs$(item$, context$)).join(", ")}]`
    if (value$ instanceof Map) {
        return `{${[...value$].map(([key$, item$]) =>
            `${sourceKey$(String(key$))}: ${valueToTs$(item$, context$)}`).join(", ")}}`
    }
    if (typeof value$ === "object") {
        return `{${Object.entries(value$).filter(([, item$]) => item$ !== undefined)
            .map(([key$, item$]) => `${sourceKey$(key$)}: ${valueToTs$(item$, context$)}`).join(", ")}}`
    }
    throw new Error(`Unsupported TypeScript field value: ${String(value$)}`)
}
