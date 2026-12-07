import {dynamicViewDetailIdentity$, dynamicViewGroupScopeIdentity$, dynamicViewSourceScopeIdentity$,
    type DynamicViewBranchValue$, type DynamicViewBranchWindow$, type DynamicViewGroupKeyPart$} from
    "src/platform/query/dynamic-view-branch-index"

export type DynamicViewBranchPayload$ = {
    readonly kind$: 1 | 2
    readonly key$: DynamicViewBranchValue$
    readonly values$: readonly unknown[]
    readonly caption$?: string | null
}

export type DynamicViewBranchDecodeContext$ = {
    readonly mode$: 1 | 2
    readonly scope$: null | string | readonly (readonly [readonly number[], string, unknown])[]
    readonly levels$: readonly (readonly number[])[]
    readonly projection_count$: number
    readonly max_rows$: number
    /** Unique to this one response/SQL statement, not just the configuration version. */
    readonly snapshot$: string
    readonly validate_detail_key_$: (key$: DynamicViewBranchValue$) => void
}

function assertBranchWireValue$(value$: unknown): asserts value$ is DynamicViewBranchValue$ {
    if (value$ === null || typeof value$ === "string" || typeof value$ === "boolean") return
    if (typeof value$ === "number" && Number.isFinite(value$)) return
    if (Array.isArray(value$)) {
        value$.forEach(assertBranchWireValue$)
        return
    }
    throw new Error("Invalid Dynamic View branch wire value")
}

function parseGroupPath$(value$: unknown): readonly DynamicViewGroupKeyPart$[] {
    if (!Array.isArray(value$)) throw new Error("Dynamic View group key must be an array")
    return value$.map((part$, index$) => {
        if (!Array.isArray(part$) || part$.length !== 3 || !Array.isArray(part$[0]) || !part$[0].length ||
            !part$[0].every((id$: unknown) => Number.isSafeInteger(id$) && id$ !== 0) ||
            typeof part$[1] !== "string" || !part$[1])
            throw new Error(`Invalid Dynamic View group key part ${index$}`)
        assertBranchWireValue$(part$[2])
        return {field_path$: part$[0] as number[], type_id$: part$[1], value$: part$[2]}
    })
}

/** One toggle collection, interpreted relative to initial_tree_view_level$. */
export function decodeDynamicViewExpansion$(value$: unknown, mode$: 1 | 2,
    levels$: readonly (readonly number[])[], validateRef$: (ref$: string) => void): string[] {
    if (!Array.isArray(value$) || value$.length > 1000) throw new Error("Invalid tree expansion rows")
    const identities$ = value$.map(key$ => {
        if (mode$ === 1) {
            if (typeof key$ !== "string") throw new Error("Invalid source expansion reference")
            validateRef$(key$)
            return dynamicViewDetailIdentity$(key$)
        }
        const path$ = parseGroupPath$(key$)
        if (!path$.length || path$.length > levels$.length || path$.some((part$, index$) =>
            JSON.stringify(part$.field_path$) !== JSON.stringify(levels$[index$])))
            throw new Error("Invalid grouped expansion prefix")
        return dynamicViewGroupScopeIdentity$(path$)
    })
    if (new Set(identities$).size !== identities$.length) throw new Error("Duplicate tree expansion identity")
    return identities$
}

/** The server resolves the current placement under the same filter, parameters and RLS as the branch. */
export function decodeDynamicViewBranchFocus$(value$: unknown, mode$: 1 | 2,
    levels$: readonly (readonly number[])[], targetKey$: string | readonly unknown[],
    validateRef$: (ref$: string) => void): readonly string[] | readonly DynamicViewGroupKeyPart$[] | null {
    if (value$ === null) return null
    if (!Array.isArray(value$)) throw new Error("Dynamic View focus path must be an array")
    if (mode$ === 1) {
        if (!value$.length || value$.length > 64 || value$.at(-1) !== targetKey$ ||
            value$.some((ref$: unknown) => typeof ref$ !== "string"))
            throw new Error("Invalid Dynamic View source focus path")
        const refs$ = value$ as string[]
        if (new Set(refs$).size !== refs$.length) throw new Error("Cyclic Dynamic View source focus path")
        refs$.forEach(validateRef$)
        return refs$
    }
    const path$ = parseGroupPath$(value$)
    if (path$.length !== levels$.length || path$.some((part$, index$) =>
        JSON.stringify(part$.field_path$) !== JSON.stringify(levels$[index$])))
        throw new Error("Invalid Dynamic View grouped focus path")
    return path$
}

/** Validate the whole structural response before reference hydration or tree/index mutation. */
export function decodeDynamicViewBranchWindow$(response$: Record<string, unknown>,
    context$: DynamicViewBranchDecodeContext$): DynamicViewBranchWindow$<DynamicViewBranchPayload$> {
    if (!context$.snapshot$ || !Number.isSafeInteger(context$.projection_count$) || context$.projection_count$ < 0 ||
        !Number.isSafeInteger(context$.max_rows$) || context$.max_rows$ < 1 ||
        !Array.isArray(context$.levels$)) throw new Error("Invalid Dynamic View branch decode context")
    if (!Array.isArray(response$["1"]) || response$["1"].length !== 0 || !Array.isArray(response$["2"]))
        throw new Error("Branch response must retain empty legacy data and reference arrays")
    const window$ = response$["3"]
    const branch$ = response$["4"]
    if (!window$ || typeof window$ !== "object" || Array.isArray(window$) ||
        !branch$ || typeof branch$ !== "object" || Array.isArray(branch$))
        throw new Error("Dynamic View branch window envelope is missing")
    const info$ = window$ as Record<string, unknown>
    const data$ = branch$ as Record<string, unknown>
    if (data$["1"] !== context$.mode$ || JSON.stringify(data$["2"]) !== JSON.stringify(context$.scope$) ||
        !Array.isArray(data$["3"])) throw new Error("Dynamic View branch mode or scope does not match the request")
    const before$ = info$["1"]
    const after$ = info$["2"]
    const rawRows$ = data$["3"]
    if (!Number.isSafeInteger(before$) || Number(before$) < 0 ||
        !Number.isSafeInteger(after$) || Number(after$) < 0 ||
        rawRows$.length > context$.max_rows$ ||
        Number(before$) + rawRows$.length + Number(after$) > 2147483647)
        throw new Error("Invalid Dynamic View branch window bounds")
    if (context$.mode$ === 1 && !(context$.scope$ === null || typeof context$.scope$ === "string"))
        throw new Error("Invalid source-tree decode scope")
    const scope$ = context$.mode$ === 1
        ? dynamicViewSourceScopeIdentity$(context$.scope$ as string | null)
        : dynamicViewGroupScopeIdentity$(parseGroupPath$(context$.scope$))
    const prefix$ = context$.mode$ === 2 ? parseGroupPath$(context$.scope$) : []
    const prefixIdentity$ = context$.mode$ === 2 ? dynamicViewGroupScopeIdentity$(prefix$) : ""
    const identities$ = new Set<string>()
    const decodeRow$ = (rawRow$: unknown, index$: number) => {
        if (!Array.isArray(rawRow$) || ![4, 5].includes(rawRow$.length) ||
            (rawRow$[0] !== 1 && rawRow$[0] !== 2) ||
            rawRow$.length !== (rawRow$[0] === 1 ? 4 : 5) ||
            typeof rawRow$[2] !== "boolean" || !Array.isArray(rawRow$[3]) ||
            rawRow$[3].length !== context$.projection_count$)
            throw new Error(`Invalid Dynamic View branch row ${index$}`)
        let identity$: string
        let childrenScope$: string | undefined
        if (rawRow$[0] === 1) {
            assertBranchWireValue$(rawRow$[1])
            context$.validate_detail_key_$(rawRow$[1])
            identity$ = dynamicViewDetailIdentity$(rawRow$[1])
            if (context$.mode$ === 1) {
                if (typeof rawRow$[1] !== "string") throw new Error("Source-tree detail key must be a reference")
                if (rawRow$[2]) childrenScope$ = dynamicViewSourceScopeIdentity$(rawRow$[1])
            } else if (rawRow$[2] || prefix$.length !== context$.levels$.length) {
                throw new Error("Grouped details require a complete prefix and no source children")
            }
        } else {
            if (context$.mode$ !== 2 || rawRow$[2] !== true ||
                !(rawRow$[4] === null || typeof rawRow$[4] === "string") ||
                prefix$.length >= context$.levels$.length)
                throw new Error("Invalid grouped header")
            const path$ = parseGroupPath$(rawRow$[1])
            if (path$.length !== prefix$.length + 1 ||
                dynamicViewGroupScopeIdentity$(path$.slice(0, -1)) !== prefixIdentity$ ||
                JSON.stringify(path$.at(-1)?.field_path$) !== JSON.stringify(context$.levels$[prefix$.length]))
                throw new Error("Grouped header is outside the requested prefix or level")
            identity$ = dynamicViewGroupScopeIdentity$(path$)
            childrenScope$ = identity$
        }
        if (identities$.has(identity$)) throw new Error("Duplicate Dynamic View branch row identity")
        identities$.add(identity$)
        const payload$: DynamicViewBranchPayload$ = {kind$: rawRow$[0], key$: rawRow$[1],
            values$: rawRow$[3], ...(rawRow$[0] === 2 ? {caption$: rawRow$[4]} : {})}
        return {identity$, payload$, has_children$: rawRow$[2], children_scope$: childrenScope$,
            depth$: context$.mode$ === 1 ? context$.scope$ === null ? 0 : 1 : prefix$.length}
    }
    const rows$ = rawRows$.map(decodeRow$)
    const rawRetained$ = data$["4"] ?? []
    if (!Array.isArray(rawRetained$) || rows$.length + rawRetained$.length > 1000)
        throw new Error("Invalid retained Dynamic View parents")
    const positions$ = new Set<number>()
    const retained$ = rawRetained$.map((entry$: unknown, index$: number) => {
        if (!Array.isArray(entry$) || entry$.length !== 2 || !Number.isSafeInteger(entry$[0]) ||
            entry$[0] < 0 || entry$[0] >= Number(before$) + rows$.length + Number(after$) ||
            entry$[0] >= Number(before$) && entry$[0] < Number(before$) + rows$.length || positions$.has(entry$[0]))
            throw new Error("Invalid retained Dynamic View parent position")
        positions$.add(entry$[0])
        return {position$: entry$[0] as number, node$: decodeRow$(entry$[1], rows$.length + index$)}
    })
    const rawAnchors$ = data$["5"] ?? []
    if (!Array.isArray(rawAnchors$)) throw new Error("Invalid Dynamic View branch anchors")
    const anchors$ = rawAnchors$.map((entry$: unknown, index$: number) => {
        if (!Array.isArray(entry$) || entry$.length !== 3 || !Number.isSafeInteger(entry$[0]) ||
            entry$[0] < 0 || entry$[0] >= Number(before$) + rows$.length + Number(after$) ||
            entry$[0] >= Number(before$) && entry$[0] < Number(before$) + rows$.length || positions$.has(entry$[0]))
            throw new Error("Invalid Dynamic View branch anchor position")
        positions$.add(entry$[0])
        const row$ = [entry$[1], entry$[2], true, Array(context$.projection_count$).fill(null),
            ...(entry$[1] === 2 ? [null] : [])]
        const {payload$: _payload$, ...node$} = decodeRow$(row$, rows$.length + retained$.length + index$)
        return {position$: entry$[0] as number, node$}
    })
    return {snapshot$: context$.snapshot$, scope$, before$: Number(before$), after$: Number(after$), rows$, retained$, anchors$}
}
