/**
 * Pluggable SKD Settings & Variants Storage Contracts (SKB-10, Owner Invariant #3).
 *
 * 1. `SkdUserSettingsStorage$` — unified contract for `DataCompositionUserSettings` with
 *    two strictly identical implementations:
 *    - `BrowserSkdUserSettingsStorage$` (DEFAULT): persists ID-only `SkdUserSettingsWire$`
 *      in `localStorage` following `form-browser-settings.ts` (scoped by numeric IDs,
 *      optimistic `generation$` conflict check, tombstone on Reset).
 *    - `ServerSkdUserSettingsStorage$` (PLUGGABLE): persists the exact same `SkdUserSettingsWire$`
 *      in PostgreSQL `a_skd_user_settings` via `SkdReportClient$`.
 *
 * 2. `SkdVariantsStorage$` — server contract (`a_skd_report_variants`) for saved personal
 *    and shared report variants (`DataCompositionSettings`), pluggable by configurations.
 */
import type {BrowserSettingsStorage$} from "src/platform/ui/form/form-browser-settings"
import type {SkdReportClient$} from "./client"
import type {SkdUserSettingsWire$, SkdVariantRecord$} from "./types"

export type BrowserStorageLike$ = BrowserSettingsStorage$ & Partial<Pick<Storage, "length" | "key">>

export interface SkdUserSettingsScope$ {
    readonly configurationSchema: string
    readonly siteRef: string
    readonly realUserRef: string
    /** Numeric metadata code$ of the md_report class (never a JS class name!). */
    readonly reportCodeNum: number
    readonly variantKey: string
    readonly settingsKey: string
    /** Server-side routing code (used only by ServerSkdUserSettingsStorage$). */
    readonly reportCode?: string
}

export interface SkdUserSettingsSnapshot$ {
    readonly generation: number
    readonly payload?: SkdUserSettingsWire$
    readonly label?: string
    readonly updatedAt?: number
}

export interface SkdUserSettingsReadResult$ {
    readonly available: boolean
    readonly snapshot: SkdUserSettingsSnapshot$
    readonly repaired: boolean
    readonly error?: unknown
}

export interface SkdUserSettingsWriteResult$ {
    readonly saved: boolean
    readonly conflict: boolean
    readonly generation: number
    readonly error?: unknown
}

export interface SkdUserSettingsEntryMeta$ {
    readonly settingsKey: string
    readonly label: string
    readonly generation: number
    readonly updatedAt?: number
}

export interface SkdUserSettingsStorage$ {
    readonly kind: "browser" | "server" | "custom"
    read(scope: SkdUserSettingsScope$): Promise<SkdUserSettingsReadResult$>
    write(
        scope: SkdUserSettingsScope$,
        expectedGeneration: number,
        payload: SkdUserSettingsWire$,
        label?: string,
    ): Promise<SkdUserSettingsWriteResult$>
    reset(scope: SkdUserSettingsScope$, expectedGeneration: number): Promise<SkdUserSettingsWriteResult$>
    list(scope: Omit<SkdUserSettingsScope$, "settingsKey">): Promise<readonly SkdUserSettingsEntryMeta$[]>
    delete(scope: SkdUserSettingsScope$, expectedGeneration: number): Promise<SkdUserSettingsWriteResult$>
}

// ---------------------------------------------------------------------------
// Default Browser Adapter (localStorage, numeric-ID scope, generation tombstone)
// ---------------------------------------------------------------------------

function isRecord$(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === "object" && !Array.isArray(v)
}

function stableSegment$(v: unknown): v is string {
    return typeof v === "string" && v.length > 0 && v.length <= 256 && !/[\u0000-\u001f]/.test(v)
}

function browserStorageOrUndefined$(storage?: BrowserStorageLike$): BrowserStorageLike$ | undefined {
    if (storage) return storage
    try { return typeof window === "undefined" ? undefined : window.localStorage } catch { return undefined }
}

function isValidWirePayload$(value: unknown): value is SkdUserSettingsWire$ {
    if (!isRecord$(value)) return false
    if (value.version !== 1) return false
    if (!Array.isArray(value.items)) return false
    for (const item of value.items) {
        if (!isRecord$(item)) return false
        if (typeof item.user_setting_id !== "string" || !item.user_setting_id) return false
        if (typeof item.kind !== "string" || typeof item.use !== "boolean") return false
        if (item.field_ids !== undefined) {
            if (!Array.isArray(item.field_ids) || !item.field_ids.every(n => typeof n === "number" && Number.isSafeInteger(n) && n !== 0)) {
                return false
            }
        }
    }
    return true
}

function variantPrefix$(scope: Omit<SkdUserSettingsScope$, "settingsKey">): string {
    return "r1.skd-user-settings.v1:" + [
        scope.configurationSchema,
        scope.siteRef,
        scope.realUserRef,
        String(scope.reportCodeNum),
        scope.variantKey,
    ].map(encodeURIComponent).join(":") + ":"
}

export function browserSkdUserSettingsKey$(scope: SkdUserSettingsScope$): string {
    return variantPrefix$(scope) + encodeURIComponent(scope.settingsKey || "default")
}

function settingsConflict$(): Error {
    return new Error("Settings were changed in another session. Reopen Settings to reload.")
}

export function requireSettingsWrite$(result: SkdUserSettingsWriteResult$): number {
    if (result.conflict) throw settingsConflict$()
    if (!result.saved) throw result.error instanceof Error ? result.error : new Error("Could not save settings.")
    return result.generation
}

export interface SkdReportSettingsParams$ {
    client$: SkdReportClient$
    reportCode$: string
    variantName$: string
    schemaVersion$?: number
    userSettingsStorage$?: SkdUserSettingsStorage$
    userSettingsScope$?: SkdUserSettingsScope$
    userSettingsGeneration$?: number
    serverSettingsGeneration$?: number
    validationError$?: string
}

export async function saveReportSettings$(params: SkdReportSettingsParams$, wire: SkdUserSettingsWire$): Promise<number> {
    const {userSettingsStorage$: storage, userSettingsScope$: scope} = params
    const generation = params.userSettingsGeneration$ ?? 0
    if (storage && scope && storage.kind !== "browser") {
        return requireSettingsWrite$(await storage.write(scope, generation, wire))
    }

    // A fixed drill-down has a storage adapter but no persistent scope. Validate only.
    const clearLegacy = storage?.kind === "browser" && !!scope && !!params.validationError$
    if (clearLegacy) {
        if (params.serverSettingsGeneration$ === undefined) throw new Error("Missing report settings generation")
        const current = await storage.read(scope)
        if (!current.available) throw current.error ?? new Error("Could not read report settings.")
        if (current.snapshot.generation !== generation) throw settingsConflict$()
    }
    const response = await params.client$.settingsSave(
        params.reportCode$, params.variantName$, wire, params.schemaVersion$, undefined,
        {
            validateOnly: !!storage,
            clearLegacyServer: clearLegacy,
            expectedGeneration: storage ? (clearLegacy ? params.serverSettingsGeneration$ : undefined) : params.userSettingsGeneration$,
            settingsKey: scope?.settingsKey,
        },
    )
    if (response.conflict) throw settingsConflict$()
    if (!response.saved) throw new Error("Could not save settings.")
    if (!storage) {
        if (response.generation === undefined) throw new Error("Missing report settings generation")
        return response.generation
    }
    if (!scope) return generation
    return requireSettingsWrite$(await storage.write(scope, generation, wire))
}

export async function resetReportSettings$(
    storage: SkdUserSettingsStorage$,
    scope: SkdUserSettingsScope$,
    expectedGeneration: number,
    client: SkdReportClient$,
    serverGeneration?: number,
): Promise<number> {
    // The legacy server profile may be invalid, so inspect its version without loading the settings.
    const server = storage.kind === "browser" && scope.reportCode ? new ServerSkdUserSettingsStorage$(client) : undefined
    const legacy = server && (await server.list(scope)).find(entry => entry.settingsKey === (scope.settingsKey || "default"))
    if (legacy && serverGeneration !== undefined && legacy.generation !== serverGeneration) throw settingsConflict$()
    const generation = requireSettingsWrite$(await storage.reset(scope, expectedGeneration))
    if (server && legacy) requireSettingsWrite$(await server.reset(scope, legacy.generation))
    return generation
}

export class BrowserSkdUserSettingsStorage$ implements SkdUserSettingsStorage$ {
    readonly kind = "browser" as const
    private readonly backing?: BrowserStorageLike$

    constructor(storage?: BrowserStorageLike$) {
        this.backing = storage
    }

    async read(scope: SkdUserSettingsScope$): Promise<SkdUserSettingsReadResult$> {
        return this.readSnapshot(scope)
    }

    private readSnapshot(scope: SkdUserSettingsScope$): SkdUserSettingsReadResult$ {
        const target = browserStorageOrUndefined$(this.backing)
        if (!target || !Number.isSafeInteger(scope.reportCodeNum) || scope.reportCodeNum === 0
            || !stableSegment$(scope.configurationSchema) || !stableSegment$(scope.siteRef)
            || !stableSegment$(scope.realUserRef) || !stableSegment$(scope.variantKey)) {
            return {available: false, snapshot: {generation: 0}, repaired: false}
        }
        const key = browserSkdUserSettingsKey$(scope)
        try {
            const rawText = target.getItem(key)
            if (rawText == null) return {available: true, snapshot: {generation: 0}, repaired: false}
            const parsed: unknown = JSON.parse(rawText)
            if (!isRecord$(parsed) || parsed.version !== 1
                || typeof parsed.generation !== "number" || !Number.isSafeInteger(parsed.generation) || parsed.generation < 0) {
                target.removeItem(key)
                return {available: true, snapshot: {generation: 0}, repaired: true}
            }
            const generation = parsed.generation
            if (parsed.payload === undefined) {
                // Generation tombstone written by Reset / Delete
                return {available: true, snapshot: {generation}, repaired: false}
            }
            if (!isValidWirePayload$(parsed.payload)) {
                target.setItem(key, JSON.stringify({version: 1, generation}))
                return {available: true, snapshot: {generation}, repaired: true}
            }
            return {
                available: true,
                snapshot: {
                    generation,
                    payload: parsed.payload,
                    ...(typeof parsed.label === "string" ? {label: parsed.label} : {}),
                    ...(typeof parsed.updated_at === "number" ? {updatedAt: parsed.updated_at} : {}),
                },
                repaired: false,
            }
        } catch (error) {
            return {available: false, snapshot: {generation: 0}, repaired: false, error}
        }
    }

    async write(
        scope: SkdUserSettingsScope$,
        expectedGeneration: number,
        payload: SkdUserSettingsWire$,
        label?: string,
    ): Promise<SkdUserSettingsWriteResult$> {
        if (!isValidWirePayload$(payload)) {
            return {saved: false, conflict: false, generation: expectedGeneration, error: new Error("Invalid ID-only SKD user settings payload")}
        }
        return this.change(scope, expectedGeneration, {payload, label, updated_at: Date.now()})
    }

    async reset(scope: SkdUserSettingsScope$, expectedGeneration: number): Promise<SkdUserSettingsWriteResult$> {
        return this.change(scope, expectedGeneration)
    }

    private async change(
        scope: SkdUserSettingsScope$,
        expectedGeneration: number,
        data?: {payload: SkdUserSettingsWire$; label?: string; updated_at: number},
    ): Promise<SkdUserSettingsWriteResult$> {
        const target = browserStorageOrUndefined$(this.backing)
        if (!target) return {saved: false, conflict: false, generation: expectedGeneration}
        const key = browserSkdUserSettingsKey$(scope)
        // Read and replace synchronously. A Web Lock also serializes tabs on the same origin.
        const commit = (): SkdUserSettingsWriteResult$ => {
            const current = this.readSnapshot(scope)
            if (!current.available) return {saved: false, conflict: false, generation: expectedGeneration, error: current.error}
            if (current.snapshot.generation !== expectedGeneration) {
                return {saved: false, conflict: true, generation: current.snapshot.generation}
            }
            const generation = expectedGeneration + 1
            target.setItem(key, JSON.stringify({version: 1, generation, ...data}))
            return {saved: true, conflict: false, generation}
        }
        try {
            const locks = globalThis.navigator?.locks
            return locks ? await locks.request(key, commit) : commit()
        } catch (error) {
            return {saved: false, conflict: false, generation: expectedGeneration, error}
        }
    }

    async list(scope: Omit<SkdUserSettingsScope$, "settingsKey">): Promise<readonly SkdUserSettingsEntryMeta$[]> {
        const target = browserStorageOrUndefined$(this.backing)
        if (!target || typeof target.length !== "number" || typeof target.key !== "function") return []
        const prefix = variantPrefix$(scope)
        const results: SkdUserSettingsEntryMeta$[] = []
        for (let i = 0; i < target.length; i++) {
            const k = target.key(i)
            if (!k || !k.startsWith(prefix)) continue
            let settingsKey: string
            try { settingsKey = decodeURIComponent(k.slice(prefix.length)) } catch { continue }
            const readRes = await this.read({...scope, settingsKey})
            if (readRes.available && readRes.snapshot.payload) {
                results.push({
                    settingsKey,
                    label: readRes.snapshot.label || settingsKey,
                    generation: readRes.snapshot.generation,
                    updatedAt: readRes.snapshot.updatedAt,
                })
            }
        }
        return results.sort((a, b) => a.settingsKey.localeCompare(b.settingsKey))
    }

    async delete(scope: SkdUserSettingsScope$, expectedGeneration: number): Promise<SkdUserSettingsWriteResult$> {
        return this.reset(scope, expectedGeneration)
    }
}

// ---------------------------------------------------------------------------
// Pluggable Server Adapter (PostgreSQL a_skd_user_settings, same ID-only wire!)
// ---------------------------------------------------------------------------

export class ServerSkdUserSettingsStorage$ implements SkdUserSettingsStorage$ {
    readonly kind = "server" as const
    constructor(private readonly client: SkdReportClient$) {}

    async read(scope: SkdUserSettingsScope$): Promise<SkdUserSettingsReadResult$> {
        if (!scope.reportCode) return {available: false, snapshot: {generation: 0}, repaired: false}
        try {
            const res = await this.client.settingsRead(scope.reportCode, scope.variantKey, undefined, scope.settingsKey || "default")
            const wire = res.wireSettings && isValidWirePayload$(res.wireSettings) ? res.wireSettings : undefined
            return {
                available: true,
                snapshot: {
                    generation: res.generation ?? 0,
                    ...(wire ? {payload: wire} : {}),
                    ...(res.label ? {label: res.label} : {}),
                },
                repaired: Boolean(res.refreshed),
            }
        } catch (error) {
            return {available: false, snapshot: {generation: 0}, repaired: false, error}
        }
    }

    async write(
        scope: SkdUserSettingsScope$,
        expectedGeneration: number,
        payload: SkdUserSettingsWire$,
        label?: string,
    ): Promise<SkdUserSettingsWriteResult$> {
        if (!scope.reportCode) return {saved: false, conflict: false, generation: expectedGeneration}
        try {
            const res = await this.client.settingsSave(
                scope.reportCode,
                scope.variantKey,
                payload as unknown as Record<string, unknown>,
                undefined,
                undefined,
                {settingsKey: scope.settingsKey || "default", expectedGeneration, label},
            )
            if (res.generation === undefined) throw new Error("Missing report settings generation")
            return {saved: res.saved, conflict: Boolean(res.conflict), generation: res.generation}
        } catch (error) {
            return {saved: false, conflict: false, generation: expectedGeneration, error}
        }
    }

    async reset(scope: SkdUserSettingsScope$, expectedGeneration: number): Promise<SkdUserSettingsWriteResult$> {
        if (!scope.reportCode) return {saved: false, conflict: false, generation: expectedGeneration}
        try {
            const res = await this.client.settingsReset(scope.reportCode, scope.variantKey, undefined, scope.settingsKey || "default", expectedGeneration)
            return {saved: res.reset, conflict: res.conflict, generation: res.generation}
        } catch (error) {
            return {saved: false, conflict: false, generation: expectedGeneration, error}
        }
    }

    async list(scope: Omit<SkdUserSettingsScope$, "settingsKey">): Promise<readonly SkdUserSettingsEntryMeta$[]> {
        if (!scope.reportCode) return []
        const res = await this.client.settingsList(scope.reportCode, scope.variantKey)
        return res.entries
    }

    async delete(scope: SkdUserSettingsScope$, expectedGeneration: number): Promise<SkdUserSettingsWriteResult$> {
        if (!scope.reportCode) return {saved: false, conflict: false, generation: expectedGeneration}
        try {
            const res = await this.client.settingsDelete(scope.reportCode, scope.variantKey, scope.settingsKey || "default", undefined, expectedGeneration)
            return {saved: res.deleted, conflict: res.conflict, generation: res.generation}
        } catch (error) {
            return {saved: false, conflict: false, generation: expectedGeneration, error}
        }
    }
}

// ---------------------------------------------------------------------------
// Server Variants Storage Contract (ReportsVariantsStorage -> a_skd_report_variants)
// ---------------------------------------------------------------------------

export interface SkdVariantsStorage$ {
    list(reportCode: string): Promise<readonly SkdVariantRecord$[]>
    read(reportCode: string, variantKey: string): Promise<{variant: SkdVariantRecord$; settings: unknown} | null>
    save(reportCode: string, variant: {
        variantKey: string
        presentation: string
        isShared?: boolean
        baseVariant?: string
        settings: unknown
    }): Promise<SkdVariantRecord$>
    delete(reportCode: string, variantKey: string): Promise<boolean>
}

export class ServerSkdVariantsStorage$ implements SkdVariantsStorage$ {
    constructor(private readonly client: SkdReportClient$) {}

    async list(reportCode: string): Promise<readonly SkdVariantRecord$[]> {
        const res = await this.client.variantList(reportCode)
        return res.variants
    }

    async read(reportCode: string, variantKey: string): Promise<{variant: SkdVariantRecord$; settings: unknown} | null> {
        const res = await this.client.variantRead(reportCode, variantKey)
        return res && res.variant ? {variant: res.variant, settings: res.settings} : null
    }

    async save(reportCode: string, variant: {
        variantKey: string
        presentation: string
        isShared?: boolean
        baseVariant?: string
        settings: unknown
    }): Promise<SkdVariantRecord$> {
        const res = await this.client.variantSave(reportCode, variant)
        return res.variant
    }

    async delete(reportCode: string, variantKey: string): Promise<boolean> {
        const res = await this.client.variantDelete(reportCode, variantKey)
        return res.deleted
    }
}
