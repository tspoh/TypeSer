/**
 * Typed SKD Runtime Client (SKDI-06a, 06c, 09a).
 *
 * Calls `/api/runtime/skd_report` via an injectable transport (defaults to
 * platform `fetchPost("runtime/skd_report", ...)`).
 * Manages a per-window `windowId` so independent report windows never
 * invalidate each other's active result tokens.
 */
import {fetchPost, type ConfigurationRequestContext$} from "src/platform/auth/browser-request"
import {decodeOperationMessages$} from "../runtime/operation-messages"
import type {
    SkdCellActionRef$,
    SkdCellDetailsReadResponse$,
    SkdChartData$,
    SkdCompiledPlan$,
    SkdDiagnostic$,
    SkdDrillDownResponse$,
    SkdExecuteResponse$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdComparisonOp$,
    SkdRefreshDiagnostic$,
    SkdSettingsItemState$,
    SkdStreamItem$,
    SkdStructureNodePlan$,
    SkdTypedValue$,
    SkdUserSettingItem$,
    SkdUserSettingsWire$,
    SkdVariantRecord$,
} from "./types"

export type SkdEnvelope$<T = Record<string, unknown>> =
    | ({ok: 1; msg?: readonly string[]} & T)
    | {ok: 0; er?: string; status?: number; msg?: readonly string[]}

export type SkdTransport$ = (
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
) => Promise<SkdEnvelope$>

export interface SkdUserSettingOverride$ {
    userSettingId: string
    kind?: SkdUserSettingItem$["kind"]
    use?: boolean
    state?: SkdSettingsItemState$
    fieldIds?: number[]
    op?: SkdComparisonOp$
    value?: SkdTypedValue$ | SkdTypedValue$[]
}

export interface SkdUserSettingsPayload$ {
    selection?: string[]
    order?: {field: string; dir: "asc" | "desc"}[]
    filter?: SkdFilterExpr$[]
    groupFilters?: {groupField:string; field:string; op:SkdComparisonOp$; value?:SkdTypedValue$ | SkdTypedValue$[]; use?:boolean}[]
    structure?: SkdStructureNodePlan$[]
    groupFields?: string[]
    groupTypes?: Record<string, "items" | "hierarchy" | "hierarchy_only">
    parameters?: Record<string, SkdTypedValue$>
    detailMode?: "records" | "aggregated"
    includeDetails?: boolean
    showGrandTotal?: boolean
    totalsPlacement?: "begin" | "end" | "none"
    pivot?: {rowField?: string; colField?: string} | null
    resources?: string[]
    appearance?: unknown[]
    /** Fine-grained DataCompositionUserSettings overrides keyed by userSettingId. */
    userSettingOverrides?: SkdUserSettingOverride$[]
}

export interface SkdClientExecuteParams$ {
    reportCode: string
    variantName?: string
    windowId?: string
    parameters?: Record<string, SkdTypedValue$>
    fixedFilters?: SkdFilterExpr$[]
    fixedParameters?: Record<string, SkdTypedValue$>
    userSettings?: SkdUserSettingsPayload$ | SkdUserSettingsWire$
    drillResultId?: string
    includeDeveloperDiagnostics?: boolean
    includeExplain?: boolean
    signal?: AbortSignal
}

export interface SkdClientDrillDownParams$ {
    actionToken: string
    sourceResultId?: string
    targetKind?: "same_report" | "open_value"
    drillField?: string
    drillMode?: "groups" | "details"
    windowId?: string
    /** Optional dedicated windowId for a newly opened child report tab so closing it never closes the parent tab. */
    childWindowId?: string
    signal?: AbortSignal
}

export interface SkdClientDetailsReadParams$ {
    actionToken: string
    sourceResultId?: string
    windowId?: string
    signal?: AbortSignal
}

export interface SkdSettingsReadResponse$ {
    plan?: SkdCompiledPlan$
    validationError?: string
    resourceCatalog?: {name:string;title?:string}[]
    variantName?: string
    settingsKey?: string
    label?: string
    generation?: number
    settings: SkdUserSettingsPayload$ | null
    wireSettings?: SkdUserSettingsWire$ | null
    effectiveSettings?: SkdUserSettingsPayload$
    userSettings?: SkdUserSettingItem$[]
    schemaVersion: number
    stale: boolean
    refreshed?: boolean
    refreshDiagnostics?: SkdRefreshDiagnostic$[]
}

export interface SkdSettingsSaveResponse$ {
    saved: boolean
    conflict?: boolean
    generation?: number
    schemaVersion: number
    variantName: string
    settingsKey?: string
    effectiveSettings?: SkdUserSettingsPayload$
}

export interface SkdSettingsResetResponse$ {
    reset: boolean
    conflict: boolean
    generation: number
    variantName: string
    settingsKey?: string
}

export interface SkdSettingsListResponse$ {
    entries: {settingsKey: string; label: string; generation: number; updatedAt?: number}[]
}

export interface SkdVariantListResponse$ {
    variants: SkdVariantRecord$[]
}

export interface SkdVariantReadResponse$ {
    variant: SkdVariantRecord$
    settings: unknown
    refreshed?: boolean
    refreshDiagnostics?: SkdRefreshDiagnostic$[]
}

export interface SkdVariantSaveResponse$ {
    saved: boolean
    variant: SkdVariantRecord$
}

export interface SkdVariantDeleteResponse$ {
    deleted: boolean
    variantKey: string
}

export interface SkdCloseResultResponse$ {
    closed: boolean
    resultId: string
}

export interface SkdServerExecuteResult$ {
    meta: SkdExecuteResponse$["meta"]
    plan?: SkdCompiledPlan$
    actionToken?: string
    stream: SkdStreamItem$[]
    rows?: Record<string, SkdTypedValue$>[]
    diagnostics?: SkdDiagnostic$[]
}

export interface SkdServerDrillDownResult$ {
    kind: SkdDrillDownResponse$["kind"]
    targetReportCode?: string
    targetReportName?: string
    variantName?: string
    resultId?: string
    parentResultId?: string
    referenceGuid?: string
    appliedFilters?: SkdFilterExpr$[]
    appliedParameters?: Record<string, SkdTypedValue$>
    overflow?: boolean
    overflowMessage?: string
    rowCount?: number
    plan?: SkdCompiledPlan$
    stream?: SkdStreamItem$[]
    rows?: Record<string, SkdTypedValue$>[]
    result?: SkdExecuteResponse$
    appliedContext?: SkdDrillDownResponse$["appliedContext"]
}

export class SkdClientError$ extends Error {
    constructor(
        message: string,
        readonly messages: readonly string[] = [],
        readonly status?: number,
    ) {
        super(message)
        this.name = "SkdClientError$"
    }
}

export function createWindowId$(prefix = "skdw"): string {
    const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
        : Math.random().toString(36).slice(2, 12) + Date.now().toString(36)
    return `${prefix}_${rand}`
}

export interface SkdClientOptions$ {
    windowId?: string
    transport?: SkdTransport$
    requestContext$?: ConfigurationRequestContext$
}

export const SKD_REPORT_ENDPOINT = "runtime/skd_report"

export class SkdReportClient$ {
    readonly windowId: string
    private readonly transport: SkdTransport$

    constructor(options: SkdClientOptions$ = {}) {
        this.windowId = options.windowId ?? createWindowId$()
        this.transport = options.transport ?? ((path, body, signal) =>
            fetchPost<Record<string, unknown>>(path, body, options.requestContext$, signal))
    }

    forWindow(windowId = createWindowId$()): SkdReportClient$ {
        return new SkdReportClient$({windowId, transport: this.transport})
    }

    private async invoke<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
        // Metadata identifiers start with a letter. Numeric identifiers are site type codes.
        if (typeof body.reportCode === "string" && /^[1-9]\d*$/.test(body.reportCode)) {
            const {reportCode, ...payload} = body
            body = {...payload, reportTypeCode: Number(reportCode)}
        }
        const res = await this.transport(SKD_REPORT_ENDPOINT, body, signal)
        if (!res || res.ok !== 1) {
            const msgs = res && Array.isArray(res.msg) ? res.msg : []
            const decoded = decodeOperationMessages$(res ?? {})
            const errMsg = decoded.find(message => message.level$ === "error")?.text$
                || decoded[0]?.text$
                || res?.er || "SKD report request failed"
            throw new SkdClientError$(errMsg, msgs, res && "status" in res ? res.status : undefined)
        }
        const payload = ("data" in res && (res.data === null || typeof res.data === "object"))
            ? res.data as T
            : (res as unknown as T)
        return payload
    }

    execute(params: SkdClientExecuteParams$): Promise<SkdServerExecuteResult$> {
        return this.invoke<SkdServerExecuteResult$>({
            action: "execute",
            reportCode: params.reportCode,
            variantName: params.variantName,
            windowId: params.windowId ?? this.windowId,
            parameters: params.parameters ?? {},
            ...(params.fixedFilters && params.fixedFilters.length > 0 ? {fixedFilters: params.fixedFilters} : {}),
            ...(params.fixedParameters && Object.keys(params.fixedParameters).length > 0 ? {fixedParameters: params.fixedParameters} : {}),
            ...(params.userSettings ? {userSettings: params.userSettings} : {}),
            ...(params.drillResultId ? {drillResultId: params.drillResultId} : {}),
            ...(params.includeDeveloperDiagnostics ? {includeDeveloperDiagnostics: true} : {}),
            ...(params.includeExplain ? {includeExplain: true} : {}),
        }, params.signal)
    }

    drilldown(params: SkdClientDrillDownParams$): Promise<SkdServerDrillDownResult$> {
        return this.invoke<SkdServerDrillDownResult$>({
            action: "drilldown",
            actionToken: params.actionToken,
            sourceResultId: params.sourceResultId,
            ...(params.targetKind ? {targetKind: params.targetKind} : {}),
            ...(params.drillField ? {drillField: params.drillField} : {}),
            ...(params.drillMode ? {drillMode: params.drillMode} : {}),
            ...(params.childWindowId ? {childWindowId: params.childWindowId} : {}),
            windowId: params.windowId ?? this.windowId,
        }, params.signal)
    }

    /** Server-verified cell details inspection for configuration on_detail_processing$ hooks (SKB-09). */
    detailsRead(params: SkdClientDetailsReadParams$): Promise<SkdCellDetailsReadResponse$> {
        return this.invoke<SkdCellDetailsReadResponse$>({
            action: "details_read",
            actionToken: params.actionToken,
            ...(params.sourceResultId ? {sourceResultId: params.sourceResultId} : {}),
            windowId: params.windowId ?? this.windowId,
        }, params.signal)
    }

    closeResult(resultId: string, signal?: AbortSignal): Promise<SkdCloseResultResponse$> {
        return this.invoke<SkdCloseResultResponse$>({
            action: "close_result",
            resultId,
        }, signal)
    }

    closeWindow(windowId?: string, signal?: AbortSignal): Promise<{closed: boolean; windowId: string}> {
        return this.invoke<{closed: boolean; windowId: string}>({
            action: "close_window",
            windowId: windowId ?? this.windowId,
        }, signal)
    }

    settingsRead(
        reportCode: string,
        variantName = "Default",
        signal?: AbortSignal,
        settingsKey?: string,
        wireSettings?: SkdUserSettingsWire$ | null,
    ): Promise<SkdSettingsReadResponse$> {
        return this.invoke<SkdSettingsReadResponse$>({
            action: "settings_read",
            reportCode,
            variantName,
            ...(settingsKey ? {settingsKey} : {}),
            ...(wireSettings ? {wireSettings} : {}),
        }, signal)
    }

    settingsSave(
        reportCode: string,
        variantName: string,
        settings: SkdUserSettingsPayload$ | SkdUserSettingsWire$ | Record<string, unknown>,
        schemaVersion?: number,
        signal?: AbortSignal,
        options?: {
            settingsKey?: string
            expectedGeneration?: number
            label?: string
            validateOnly?: boolean
            clearLegacyServer?: boolean
        },
    ): Promise<SkdSettingsSaveResponse$> {
        return this.invoke<SkdSettingsSaveResponse$>({
            action: "settings_save",
            reportCode,
            variantName,
            settings,
            ...(schemaVersion !== undefined ? {schemaVersion} : {}),
            ...(options?.settingsKey ? {settingsKey: options.settingsKey} : {}),
            ...(options?.expectedGeneration !== undefined ? {expectedGeneration: options.expectedGeneration} : {}),
            ...(options?.label !== undefined ? {label: options.label} : {}),
            ...(options?.validateOnly ? {validateOnly: true} : {}),
            ...(options?.clearLegacyServer ? {clearLegacyServer: true} : {}),
        }, signal)
    }

    settingsReset(
        reportCode: string,
        variantName = "Default",
        signal?: AbortSignal,
        settingsKey?: string,
        expectedGeneration?: number,
    ): Promise<SkdSettingsResetResponse$> {
        return this.invoke<SkdSettingsResetResponse$>({
            action: "settings_reset",
            ...(expectedGeneration !== undefined ? {expectedGeneration} : {}),
            reportCode,
            variantName,
            ...(settingsKey ? {settingsKey} : {}),
        }, signal)
    }

    settingsList(
        reportCode: string,
        variantName = "Default",
        signal?: AbortSignal,
    ): Promise<SkdSettingsListResponse$> {
        return this.invoke<SkdSettingsListResponse$>({
            action: "settings_list",
            reportCode,
            variantName,
        }, signal)
    }

    settingsDelete(
        reportCode: string,
        variantName: string,
        settingsKey: string,
        signal?: AbortSignal,
        expectedGeneration?: number,
    ): Promise<{deleted: boolean; settingsKey: string; conflict: boolean; generation: number}> {
        return this.invoke<{deleted: boolean; settingsKey: string; conflict: boolean; generation: number}>({
            action: "settings_delete",
            ...(expectedGeneration !== undefined ? {expectedGeneration} : {}),
            reportCode,
            variantName,
            settingsKey,
        }, signal)
    }

    variantList(reportCode: string, signal?: AbortSignal): Promise<SkdVariantListResponse$> {
        return this.invoke<SkdVariantListResponse$>({
            action: "variant_list",
            reportCode,
        }, signal)
    }

    variantRead(reportCode: string, variantKey: string, signal?: AbortSignal): Promise<SkdVariantReadResponse$ | null> {
        return this.invoke<SkdVariantReadResponse$ | null>({
            action: "variant_read",
            reportCode,
            variantKey,
        }, signal)
    }

    variantSave(
        reportCode: string,
        variant: {variantKey: string; presentation: string; isShared?: boolean; baseVariant?: string; settings: unknown},
        signal?: AbortSignal,
    ): Promise<SkdVariantSaveResponse$> {
        return this.invoke<SkdVariantSaveResponse$>({
            action: "variant_save",
            reportCode,
            variantKey: variant.variantKey,
            presentation: variant.presentation,
            isShared: variant.isShared === true,
            ...(variant.baseVariant ? {baseVariant: variant.baseVariant} : {}),
            settings: variant.settings,
        }, signal)
    }

    variantDelete(reportCode: string, variantKey: string, signal?: AbortSignal): Promise<SkdVariantDeleteResponse$> {
        return this.invoke<SkdVariantDeleteResponse$>({
            action: "variant_delete",
            reportCode,
            variantKey,
        }, signal)
    }

    fieldsExpand(
        reportCode: string,
        pathIds: readonly number[],
        signal?: AbortSignal,
    ): Promise<{reportCode: string; pathIds: number[]; children: SkdFieldDescriptor$[]}> {
        return this.invoke<{reportCode: string; pathIds: number[]; children: SkdFieldDescriptor$[]}>({
            action: "fields_expand",
            reportCode,
            pathIds: [...pathIds],
        }, signal)
    }
}

export function createSkdClient$(options: SkdClientOptions$ = {}): SkdReportClient$ {
    return new SkdReportClient$(options)
}

export interface SkdHeadlessExecuteParams$ extends Omit<SkdClientExecuteParams$, "signal"> {
    transport?: SkdTransport$
    requestContext$?: ConfigurationRequestContext$
    signal?: AbortSignal
    /** Close the temporary server window automatically after fetching results (default: true). */
    autoCloseWindow?: boolean
}

export interface SkdHeadlessExecuteResult$ extends SkdServerExecuteResult$ {
    charts: {chart: SkdChartData$; actions?: Record<string, SkdCellActionRef$>}[]
    closeWindow: () => Promise<void>
}

/**
 * Headless SKD execution helper for embedded widgets, dashboards, and non-navigation
 * data processors (e.g. `include_in_interface$: sys_include_in_interface.no$`, UNF-SKD-03).
 * Executes directly against `/api/runtime/skd_report` without mounting `sys_ui_skd_report`.
 */
export async function executeSkdReportHeadless$(
    params: SkdHeadlessExecuteParams$,
): Promise<SkdHeadlessExecuteResult$> {
    const client = new SkdReportClient$({
        windowId: params.windowId ?? createWindowId$("skdh"),
        transport: params.transport,
        requestContext$: params.requestContext$,
    })
    const res = await client.execute(params)
    const charts = (res.stream ?? [])
        .filter(it => it.kind === "chart" && it.chartData)
        .map(it => ({chart: it.chartData!, actions: it.actions}))
    const closeWindow = async () => {
        await client.closeWindow(client.windowId).catch(() => {})
    }
    if (params.autoCloseWindow !== false) {
        await closeWindow()
    }
    return {
        ...res,
        charts,
        closeWindow,
    }
}
