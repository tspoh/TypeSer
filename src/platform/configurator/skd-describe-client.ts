/**
 * SKDI-07a, SKDI-07d: Client controller for read-only SKD query Describe requests.
 * Handles deterministic query hashing, stale/out-of-order response discarding,
 * version conflicts, Q3 error preservation / Q4 recovery, and optional register query
 * register query compilation via the shared register-query-compiler.
 */

import {
    compileRegisterQuery$,
    type RegisterQueryFunction$,
    type RegisterQueryParameter$,
    type RegisterQueryType$,
} from "../query/register-query-compiler.ts"
import type {
    SkdDescribeField$,
    SkdDescribeRequest$,
    SkdDescribeResponse$,
    SkdDiagnostic$,
} from "../skd/types.ts"

export interface SkdDescribeParamInput$ {
    name: string
    typeId?: string
    sqlType?: string
}

export type SkdDescribeTransport$ = (request: SkdDescribeRequest$) => Promise<SkdDescribeResponse$>

export interface SkdRegisterCompilerContext$ {
    schema: string
    types: readonly RegisterQueryType$[]
    declaredParameters?: readonly RegisterQueryParameter$[]
}

export interface SkdDescribeControllerOptions$ {
    draftId: string
    expectedPgVersion: number
    transport?: SkdDescribeTransport$
    endpointUrl?: string
    registerCompilerContext?: SkdRegisterCompilerContext$
    onStateChange?: (state: SkdDescribeState$) => void
}

export interface SkdDescribeInput$ {
    language: "sql" | "onec"
    queryText: string
    parameters?: readonly SkdDescribeParamInput$[]
    force?: boolean
}

export interface SkdDescribeConflict$ {
    expectedPgVersion: number
    currentPgVersion: number
}

export interface SkdDescribeState$ {
    draftId: string
    seq: number
    expectedPgVersion: number
    disposed: boolean
    inFlight: boolean
    language: "sql" | "onec"
    queryText: string
    parameters: SkdDescribeParamInput$[]
    lastQueryHash: string | null
    lastValidQueryHash: string | null
    lastValidFields: SkdDescribeField$[]
    detectedParameters: SkdDescribeResponse$["detectedParameters"]
    diagnostics: SkdDiagnostic$[]
    stale: boolean
    conflict: SkdDescribeConflict$ | null
    lastError: SkdDescribeResponse$["error"]
    lastDurationMs?: number
    canApply: boolean
}

export type SkdDescribeOutcomeReason$ =
    | "ok"
    | "unchanged"
    | "disposed"
    | "wrong_draft"
    | "stale_seq"
    | "wrong_version"
    | "version_conflict"
    | "error"

export interface SkdDescribeResult$ {
    applied: boolean
    reason: SkdDescribeOutcomeReason$
    state: SkdDescribeState$
}

/**
 * Deterministic 64-bit FNV-1a (dual 32-bit lane) hash over language, query text, and parameters.
 * Zero Node-only dependencies so it behaves identically in browser and Node runtimes.
 */
export function computeSkdQueryHash$(
    language: "sql" | "onec",
    queryText: string,
    parameters: readonly SkdDescribeParamInput$[] = [],
): string {
    const payload = `${language}\0${queryText}\0${JSON.stringify(parameters)}`
    let h1 = 0x811c9dc5
    let h2 = 0x01000193
    for (let i = 0; i < payload.length; i++) {
        const c = payload.charCodeAt(i)
        h1 ^= c
        h1 = Math.imul(h1, 0x01000193)
        h2 ^= c ^ (i & 0xff)
        h2 = Math.imul(h2, 0x85ebca6b)
    }
    const part1 = (h1 >>> 0).toString(16).padStart(8, "0")
    const part2 = (h2 >>> 0).toString(16).padStart(8, "0")
    return `${part1}${part2}`
}

export function rewriteRegisterFunctionsForDescribe$(
    querySql: string,
    schema: string,
    functions: readonly RegisterQueryFunction$[],
): { querySql: string; tempFunctions: string[] } {
    const replacements = [...functions]
        .sort((a, b) => b.name.length - a.name.length)
        .map(fn => {
            const safeBase = fn.name.toLowerCase().replace(/[^a-z0-9_]/g, "_")
            const tempName = safeBase.startsWith("a_skd_tmp_") ? safeBase : `a_skd_tmp_${safeBase}`
            return {
                originalName: fn.name,
                qualifiedTemp: `pg_temp.${tempName}`,
                sql: fn.sql,
            }
        })

    const names = new Map(replacements.map(r => [r.originalName, r.qualifiedTemp]))
    // Rewrite only calls and declarations. A schema-qualified reference must be
    // replaced as a unit, including both pairs of identifier quotes.
    const rewriteText = (text: string): string => {
        const tokens = /--[^\r\n]*|\/\*[\s\S]*?\*\/|[Ee]'(?:\\[\s\S]|''|[^'\\])*'|'(?:''|[^'])*'|(\$(?:[a-zA-Z_]\w*)?\$)[\s\S]*?\1|"(?:[^"]|"")*"|[\p{L}_][\p{L}\p{N}_$]*|[^\s]/gu
        const parts = [...text.matchAll(tokens)].filter(m => !m[0].startsWith("--") && !m[0].startsWith("/*"))
        const identifier = (value: string) => value.startsWith('"')
            ? value.slice(1, -1).replaceAll('""', '"') : value.toLowerCase()
        let result = "", start = 0
        for (let i = 0; i < parts.length; i++) {
            if (parts[i + 1]?.[0] !== "(") continue
            const replacement = names.get(identifier(parts[i][0]))
            if (!replacement) continue
            const qualified = parts[i - 1]?.[0] === "."
            if (qualified && (i < 2 || identifier(parts[i - 2][0]) !== schema || parts[i - 3]?.[0] === ".")) continue
            result += text.slice(start, parts[qualified ? i - 2 : i].index) + replacement
            start = parts[i].index + parts[i][0].length
        }
        return result + text.slice(start)
    }

    return {
        querySql: rewriteText(querySql),
        tempFunctions: replacements.map(r => rewriteText(r.sql)),
    }
}

async function defaultFetchTransport$(
    endpointUrl: string,
    request: SkdDescribeRequest$,
): Promise<SkdDescribeResponse$> {
    const res = await fetch(endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
    })
    if (!res.ok) {
        throw new Error(`SKD describe HTTP ${res.status}`)
    }
    return (await res.json()) as SkdDescribeResponse$
}

export class SkdDescribeController$ {
    private readonly draftId: string
    private readonly transport: SkdDescribeTransport$
    private readonly registerCompilerContext?: SkdRegisterCompilerContext$
    private onStateChange?: (state: SkdDescribeState$) => void

    private seq = 0
    private expectedPgVersion: number
    private disposed = false
    private inFlight = false
    private language: "sql" | "onec" = "sql"
    private queryText = ""
    private parameters: SkdDescribeParamInput$[] = []
    private lastQueryHash: string | null = null
    private lastValidQueryHash: string | null = null
    private lastValidFields: SkdDescribeField$[] = []
    private detectedParameters: SkdDescribeResponse$["detectedParameters"] = []
    private diagnostics: SkdDiagnostic$[] = []
    private stale = false
    private conflict: SkdDescribeConflict$ | null = null
    private lastError: SkdDescribeResponse$["error"] = null
    private lastDurationMs: number | undefined = undefined

    constructor(options: SkdDescribeControllerOptions$) {
        this.draftId = options.draftId
        this.expectedPgVersion = options.expectedPgVersion
        const endpointUrl = options.endpointUrl ?? "/api/dba/skd-describe"
        this.transport = options.transport ?? (req => defaultFetchTransport$(endpointUrl, req))
        this.registerCompilerContext = options.registerCompilerContext
        this.onStateChange = options.onStateChange
    }

    canApply(): boolean {
        return (
            !this.disposed
            && !this.stale
            && this.conflict === null
            && this.lastError === null
            && this.lastValidQueryHash !== null
            && this.lastValidFields.length > 0
        )
    }

    getState(): SkdDescribeState$ {
        return {
            draftId: this.draftId,
            seq: this.seq,
            expectedPgVersion: this.expectedPgVersion,
            disposed: this.disposed,
            inFlight: this.inFlight,
            language: this.language,
            queryText: this.queryText,
            parameters: this.parameters.map(p => ({ ...p })),
            lastQueryHash: this.lastQueryHash,
            lastValidQueryHash: this.lastValidQueryHash,
            lastValidFields: this.lastValidFields.map(f => ({
                ...f,
                availableAttributes: f.availableAttributes.map(a => ({ ...a })),
                suggestedRoles: [...f.suggestedRoles],
            })),
            detectedParameters: this.detectedParameters.map(p => ({ ...p })),
            diagnostics: this.diagnostics.map(d => ({ ...d })),
            stale: this.stale,
            conflict: this.conflict ? { ...this.conflict } : null,
            lastError: this.lastError ? { ...this.lastError } : null,
            lastDurationMs: this.lastDurationMs,
            canApply: this.canApply(),
        }
    }

    updateExpectedPgVersion(nextVersion: number): void {
        if (this.disposed) return
        this.expectedPgVersion = nextVersion
        this.conflict = null
        this.emit$()
    }

    dispose(): void {
        this.disposed = true
        this.onStateChange = undefined
    }

    async describe(input: SkdDescribeInput$): Promise<SkdDescribeResult$> {
        if (this.disposed) {
            return { applied: false, reason: "disposed", state: this.getState() }
        }

        const params = input.parameters ? input.parameters.map(p => ({ ...p })) : []
        const queryHash = computeSkdQueryHash$(input.language, input.queryText, params)

        // Always preserve the user's latest draft text
        this.language = input.language
        this.queryText = input.queryText
        this.parameters = params

        // Skip redundant server round-trip when queryHash is unchanged and state is clean
        if (
            !input.force
            && !this.stale
            && this.conflict === null
            && this.lastError === null
            && this.lastValidQueryHash === queryHash
        ) {
            return { applied: false, reason: "unchanged", state: this.getState() }
        }

        let wireQueryText = input.queryText
        let tempRegisterFunctions: string[] | undefined = undefined

        if (input.language === "onec" && this.registerCompilerContext) {
            try {
                const ctx = this.registerCompilerContext
                const declaredParams: RegisterQueryParameter$[] = ctx.declaredParameters
                    ? [...ctx.declaredParameters]
                    : params.map(p => ({
                        name: p.name,
                        typeId: p.typeId ?? "",
                        typeName: p.sqlType ?? "text",
                        required: false,
                    }))
                const compiled = compileRegisterQuery$(
                    input.queryText,
                    ctx.schema,
                    declaredParams,
                    ctx.types,
                )
                const rewritten = rewriteRegisterFunctionsForDescribe$(
                    compiled.query,
                    ctx.schema,
                    compiled.functions,
                )
                wireQueryText = rewritten.querySql
                tempRegisterFunctions = rewritten.tempFunctions
                if (compiled.warnings.length > 0) {
                    this.diagnostics = compiled.warnings.map(w => ({
                        code: "register_warning",
                        severity: "warning",
                        message: w,
                    }))
                }
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err)
                this.seq += 1
                this.lastQueryHash = queryHash
                this.stale = true
                this.conflict = null
                this.lastError = { code: "register_compile_error", position: null, message: msg }
                this.diagnostics = [{ code: "register_compile_error", severity: "error", message: msg }]
                this.emit$()
                return { applied: true, reason: "error", state: this.getState() }
            }
        }

        const reqSeq = ++this.seq
        const reqPgVersion = this.expectedPgVersion
        this.lastQueryHash = queryHash
        this.inFlight = true
        this.emit$()

        const request: SkdDescribeRequest$ = {
            draftId: this.draftId,
            seq: reqSeq,
            expectedPgVersion: reqPgVersion,
            language: input.language,
            queryText: wireQueryText,
            queryHash,
            parameters: params,
            ...(tempRegisterFunctions && tempRegisterFunctions.length > 0 ? { tempRegisterFunctions } : {}),
        }

        let response: SkdDescribeResponse$
        try {
            response = await this.transport(request)
        } catch (err) {
            if (this.disposed) {
                return { applied: false, reason: "disposed", state: this.getState() }
            }
            if (reqSeq < this.seq) {
                return { applied: false, reason: "stale_seq", state: this.getState() }
            }
            this.inFlight = false
            const msg = err instanceof Error ? err.message : String(err)
            this.stale = true
            this.lastError = { code: "transport_error", position: null, message: msg }
            this.diagnostics = [{ code: "transport_error", severity: "error", message: msg }]
            this.emit$()
            return { applied: true, reason: "error", state: this.getState() }
        }

        // Discard responses received after dispose()
        if (this.disposed) {
            return { applied: false, reason: "disposed", state: this.getState() }
        }

        // Discard responses belonging to another draft
        if (response.draftId !== this.draftId) {
            return { applied: false, reason: "wrong_draft", state: this.getState() }
        }

        // Discard out-of-order / stale responses
        if (response.seq < this.seq) {
            return { applied: false, reason: "stale_seq", state: this.getState() }
        }

        this.inFlight = false

        // Version conflict: preserve user draft text AND lastValidFields without overwriting
        if (response.code === "version_conflict") {
            this.stale = true
            this.conflict = {
                expectedPgVersion: reqPgVersion,
                currentPgVersion: response.currentPgVersion ?? response.pgVersion,
            }
            this.diagnostics = response.diagnostics ?? []
            this.lastDurationMs = response.durationMs
            this.emit$()
            return { applied: true, reason: "version_conflict", state: this.getState() }
        }

        // Discard responses whose pgVersion does not match the expected draft version
        if (response.pgVersion !== reqPgVersion) {
            this.emit$()
            return { applied: false, reason: "wrong_version", state: this.getState() }
        }

        // Q3 syntax/SQL error or forbidden: preserve queryText and lastValidFields, mark stale
        if (response.code === "error" || response.code === "forbidden" || response.error != null) {
            this.stale = true
            this.conflict = null
            this.lastError = response.error ?? {
                code: response.code ?? "error",
                position: null,
                message: "Query describe failed.",
            }
            this.detectedParameters = response.detectedParameters ?? this.detectedParameters
            this.diagnostics = response.diagnostics ?? []
            this.lastDurationMs = response.durationMs
            this.emit$()
            return { applied: true, reason: "error", state: this.getState() }
        }

        // Q4 valid response: clear stale flag and apply new fields
        const rawFields = Array.isArray(response.fields) ? response.fields : []
        this.lastValidFields = rawFields.map(f => ({
            ...f,
            availableAttributes: (f.availableAttributes ?? []).map(a => ({ ...a })),
            suggestedRoles: [...(f.suggestedRoles ?? [])],
        }))
        this.lastValidQueryHash = queryHash
        this.detectedParameters = response.detectedParameters ?? []
        this.diagnostics = response.diagnostics ?? []
        this.stale = false
        this.conflict = null
        this.lastError = null
        this.lastDurationMs = response.durationMs
        this.emit$()
        return { applied: true, reason: "ok", state: this.getState() }
    }

    private emit$(): void {
        if (!this.disposed && this.onStateChange) {
            this.onStateChange(this.getState())
        }
    }
}
