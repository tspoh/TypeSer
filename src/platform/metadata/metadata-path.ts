import {META_PATH} from "src/platform/core/constants"
import {getProxyPrototype} from "src/platform/core/helpers"

type InstanceClass$ = abstract new (...args: any[]) => any

const metadataPathProxy$ = getProxyPrototype(META_PATH)

export function path<Class$ extends InstanceClass$>(): InstanceType<Class$> {
    return metadataPathProxy$ as InstanceType<Class$>
}

export function metadataPathParts$(value$: unknown): readonly string[] | undefined {
    if ((typeof value$ !== "object" && typeof value$ !== "function") || value$ === null) return undefined
    const parts$ = (value$ as {[META_PATH]?: unknown})[META_PATH]
    return Array.isArray(parts$) && parts$.every(part$ => typeof part$ === "string")
        ? parts$
        : undefined
}

export function metadataPathFromParts$(parts$: readonly string[]): unknown {
    let result$: any = metadataPathProxy$
    for (const part$ of parts$) result$ = result$[part$]
    return result$
}
