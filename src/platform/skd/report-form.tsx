/**
 * SKD Report Form (SKB-01, SKB-03, SKB-05, SKB-09, SKB-10, SKB-11, SKM-16 #3-#4).
 *
 * Materialized `sys_ui_skd_report extends md_form`:
 * - Platform and configuration responsibilities:
 *   - ZERO hardcoded cross-report `drillDownTargets`, ZERO domain balance prose, ZERO `backStack` in-place replacement.
 *   - Pluggable form resolution: `report.main_*_form$` -> `configuration.default_report_*_form$` -> platform defaults.
 *   - Pluggable storage resolution: `report.*_storage$` -> `configuration.reports_*_storage$` -> Browser UserSettings / Server Variants.
 *   - Configuration lifecycle hooks (overridable on subclass or params):
 *     `on_before_load_variant$`, `on_load_user_settings$`, `after_compose_result$`,
 *     `additional_detail_actions$`, `on_detail_processing$`.
 * - Full 6 platform `DataCompositionDetailsProcess` actions:
 *   `DrillDown` (opens NEW workspace tab with `FixedSettings` & read-only locked parameters),
 *   `OpenValue` (opens persistent object card), `Filter` (single `eq` & multi-select `in`),
 *   `Order` (incl. column header double-click toggle), `Group`, `ApplyAppearance`.
 * - Monotonic `requestSeq` discards stale out-of-order async responses (SKM-16 #3).
 * - On form close, calls `client.closeWindow()` for ONLY this tab's `windowId`.
 */
import {useEffect, useState, type ReactNode} from "react"
import {collectReportTemplates$, skdReportCode$} from "./report-route"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {formApplicationContext$} from "src/platform/runtime/application-context"
import {invalidateUI} from "src/platform/runtime/globals"
import {
    md_form,
    md_report,
    registerType,
    type Md_form,
    type Md_metadata,
    type Md_report,
} from "src/platform/metadata/metadata"
import {metadataPresentation$} from "src/platform/metadata/metadata-representations"
import {AppearancePanel} from "src/platform/query/list-options"
import {sys_ui_f_field_spreadsheet_document} from "src/platform/spreadsheet/field"
import {downloadFile, printDocuments} from "src/platform/spreadsheet/output"
import {openPrintPreview$} from "src/platform/spreadsheet/preview-form"
import {spreadsheetXlsx} from "src/platform/spreadsheet/xlsx"
import type {Cell, DocumentJson} from "src/platform/spreadsheet/schema"
import type {DetailEvent$} from "src/platform/spreadsheet/viewer"
import {closeAllPortals$} from "src/platform/ui/common/DropDownPortal"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {Decoration} from "src/platform/ui/field/decoration/Decoration"
import {openReferenceObject$, referenceManager$, referenceWindow$} from "src/platform/ui/form/reference-tools"
import {ui_enum_form_view_mode} from "src/platform/ui/model/ui-enums"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {
    sys_ui_f_button,
    sys_ui_f_group_command_bar,
    sys_ui_form_command,
} from "src/platform/ui/model/ui-items"
import {
    createSkdClient$,
    createWindowId$,
    type SkdReportClient$,
    type SkdUserSettingOverride$,
    type SkdUserSettingsPayload$,
} from "./client"
import {applyDetailsProcessAction$} from "./details-process"
import {ReportActionMenu} from "./report-action-menu"
import {
    composeSpreadsheetDocument$,
    skdChartDrawingId$,
    stripExportDetails$,
    type SkdComposeOptions$,
} from "./output-processor"
import {SkdChartView$} from "./chart-renderer"
import {SkdParameterEditor$, openSkdSettings$, parameterInputProps$, type SkdSettingsParameterDef$} from "./report-settings-form"
import {
    SKD_COMPARISON_META$,
    decodeAndRefreshSkdUserSettingsWire$,
    encodeSkdUserSettingsWire$,
    extractUserSettingsItems$,
    getQuickAccessItems$,
} from "./settings-composer"
import {
    BrowserSkdUserSettingsStorage$,
    ServerSkdUserSettingsStorage$,
    ServerSkdVariantsStorage$,
    requireSettingsWrite$,
    resetReportSettings$,
    type SkdUserSettingsScope$,
    type SkdUserSettingsStorage$,
    type SkdVariantsStorage$,
} from "./settings-storage"
import type {
    SkdCellActionRef$,
    SkdChartData$,
    SkdComparisonOp$,
    SkdCompiledPlan$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdReportSchemaParameterDto$,
    SkdScalarKind$,
    SkdTypedValue$,
    SkdUserSettingItem$,
    SkdUserSettingsWire$,
    SkdVariantRecord$,
} from "./types"

// ---------------------------------------------------------------------------
// Public Form Parameters, Hooks & Detail Event Contracts
// ---------------------------------------------------------------------------

export interface SkdVariantOption$ {
    name: string
    variantKey?: string
    presentation?: string
    source?: "schema" | "user" | "shared"
    isShared?: boolean
    isOwner?: boolean
    baseVariant?: string
}

export interface SkdActionDetail$ {
    skd_action$?: string
    skd_header$?: boolean
    skd_cell$?: boolean
    kind$: "drill_down" | "open_value" | "header" | "cell"
    localTerminal$?: boolean
    role$?: string
    hasMovement$?: boolean
    resource$?: string | null
    field$?: string
    title$?: string
    cellValue$?: SkdTypedValue$ | null
    drillFields$?: string[]
    ref?: string
}

export interface SkdActionChoice$ {
    id: string
    label: string
    kind:
        | "drill_group"
        | "drill_details"
        | "open_value"
        | "filter"
        | "order_asc"
        | "order_desc"
        | "group"
        | "apply_appearance"
        | "custom"
    drillField?: string
    field?: string
    values?: SkdTypedValue$[]
    referenceGuid?: string
    customData?: unknown
}

export interface SkdOpenReportTabOptions$ {
    variantName$?: string
    title$?: string
    fixedFilters$?: SkdFilterExpr$[]
    fixedParameters$?: Record<string, SkdTypedValue$>
    lockedParameters$?: string[]
    initialParameters$?: Record<string, SkdTypedValue$>
    initialUserSettings$?: SkdUserSettingsPayload$
    initialDocument$?: DocumentJson
    initialResultId$?: string | null
    drillResultId$?: string | null
    plan$?: SkdCompiledPlan$
    client$?: SkdReportClient$
    autoExecute$?: boolean
}

export interface SkdBeforeLoadVariantContext$ {
    form$: FForm<typeof sys_ui_skd_report>
    reportCode$: string
    variantName$: string
    standard_processing$: boolean
}

export interface SkdLoadUserSettingsContext$ {
    form$: FForm<typeof sys_ui_skd_report>
    reportCode$: string
    variantName$: string
    wireSettings$: SkdUserSettingsWire$ | undefined
    settings$: SkdUserSettingsPayload$ | undefined
}

export interface SkdAfterComposeResultContext$ {
    form$: FForm<typeof sys_ui_skd_report>
    reportCode$: string
    variantName$: string
    plan$: SkdCompiledPlan$
    document$: DocumentJson
    resultId$: string | null
}

export interface SkdAdditionalDetailActionsContext$ {
    form$: FForm<typeof sys_ui_skd_report>
    reportCode$: string
    variantName$: string
    action$: SkdActionDetail$
    plan$?: SkdCompiledPlan$
}

export interface SkdDetailProcessingContext$ {
    plan$?: SkdCompiledPlan$
    form$: FForm<typeof sys_ui_skd_report>
    reportCode$: string
    variantName$: string
    action$: SkdActionDetail$
    choice$?: SkdActionChoice$
    selectedCells$?: readonly Cell[]
    client$: SkdReportClient$
    resultId$: string | null
    standard_processing$: boolean
    openReportTab$: (reportCodeOrClass: string | Md_report, options?: SkdOpenReportTabOptions$) => Promise<unknown>
}

export interface SkdReportFormHooks$ {
    on_before_load_variant$?: (ctx: SkdBeforeLoadVariantContext$) => void | Promise<void>
    on_load_user_settings$?: (ctx: SkdLoadUserSettingsContext$) => void | Promise<void>
    after_compose_result$?: (ctx: SkdAfterComposeResultContext$) => void | Promise<void>
    additional_detail_actions$?: (ctx: SkdAdditionalDetailActionsContext$) => SkdActionChoice$[]
    on_detail_processing$?: (ctx: SkdDetailProcessingContext$) => void | Promise<void>
}

export interface SkdReportFormParams$ extends Sys_ui_form_parameters, SkdReportFormHooks$ {
    reportCode$: string
    /** Numeric metadata code$ of md_report for minification-safe browser storage scoping. */
    reportCodeNum$?: number
    reportName$: string
    reportClass$?: Md_report
    configuration$?: Md_metadata
    client$?: SkdReportClient$
    /** Pluggable DataCompositionUserSettings storage (defaults to BrowserSkdUserSettingsStorage$). */
    userSettingsStorage$?: SkdUserSettingsStorage$
    /** Pluggable ReportsVariantsStorage (defaults to ServerSkdVariantsStorage$). */
    variantsStorage$?: SkdVariantsStorage$
    settingsFormClass$?: Md_form
    variantFormClass$?: Md_form
    variantName$?: string
    variants$?: SkdVariantOption$[]
    plan$?: SkdCompiledPlan$
    composeOptions$?: SkdComposeOptions$
    parameterDefs$?: SkdSettingsParameterDef$[]
    initialParameters$?: Record<string, SkdTypedValue$>
    initialUserSettings$?: SkdUserSettingsPayload$
    /** Runtime FixedSettings filters enforced on this report tab (never weakened). */
    fixedFilters$?: SkdFilterExpr$[]
    /** Runtime FixedSettings parameters locked on this report tab (SKM-16 #4). */
    fixedParameters$?: Record<string, SkdTypedValue$>
    /** Explicit locked parameter names (defaults to keys of fixedParameters$ when provided). */
    lockedParameters$?: string[]
    /** Server-side child drilldown result instance id for Generate inside a drill-down tab. */
    drillResultId$?: string | null
    initialDocument$?: DocumentJson
    initialResultId$?: string | null
    autoExecute$?: boolean
}

function resolveUserSettingsStorage$(
    candidate: unknown,
    client: SkdReportClient$,
): SkdUserSettingsStorage$ {
    if (candidate === "server") return new ServerSkdUserSettingsStorage$(client)
    if (candidate === "browser" || candidate == null) return new BrowserSkdUserSettingsStorage$()
    if (typeof candidate === "function") {
        return (candidate as (c: SkdReportClient$) => SkdUserSettingsStorage$)(client)
    }
    if (typeof candidate === "object" && "read" in candidate && "write" in candidate && "reset" in candidate) {
        return candidate as SkdUserSettingsStorage$
    }
    return new BrowserSkdUserSettingsStorage$()
}

function resolveVariantsStorage$(
    candidate: unknown,
    client: SkdReportClient$,
): SkdVariantsStorage$ {
    if (candidate == null) return new ServerSkdVariantsStorage$(client)
    if (typeof candidate === "function") {
        return (candidate as (c: SkdReportClient$) => SkdVariantsStorage$)(client)
    }
    if (typeof candidate === "object" && "list" in candidate && "save" in candidate) {
        return candidate as SkdVariantsStorage$
    }
    return new ServerSkdVariantsStorage$(client)
}

/**
 * Opens any report (same report drill-down or cross-report navigation from configuration hooks)
 * in a brand-new workspace tab with `FixedSettings`, leaving the parent tab intact (SKB-03 / SKB-09).
 */
export async function openSkdReportTab$(
    ownerForm$: FForm<typeof sys_ui_skd_report>,
    reportCodeOrClass$: string | Md_report,
    options$: SkdOpenReportTabOptions$ = {},
) {
    const manager$ = referenceManager$(ownerForm$)
    const config$ = (ownerForm$.parameters$.configuration$
        ?? (manager$.parameters$.classes$?.[0] as Md_metadata | undefined)) as Md_metadata | undefined

    const client$ = options$.client$ ?? ownerForm$.parameters$.client$?.forWindow()
        ?? createSkdClient$({requestContext$: config$ && configurationRequestContext$(config$)})
    const reportCode = typeof reportCodeOrClass$ === "string" ? reportCodeOrClass$ : skdReportCode$(reportCodeOrClass$)
    let reportClass$ = typeof reportCodeOrClass$ === "string" ? undefined : reportCodeOrClass$
    if (!reportClass$ && config$) {
        const typeCode$ = options$.plan$?.reportTypeCode ?? (/^[1-9]\d*$/.test(reportCode)
            ? Number(reportCode)
            : (await client$.settingsRead(reportCode, options$.variantName$)).plan?.reportTypeCode)
        reportClass$ = Object.values(config$.children).find(
            (c): c is Md_report => c.prototype instanceof md_report && c.code$ === typeCode$,
        )
        if (!reportClass$) throw new Error("Report is unavailable on this site")
    }

    const reportName = reportClass$ ? metadataPresentation$(reportClass$) : (options$.plan$?.reportName ?? reportCode)
    const targetFormClass$ = (
        reportClass$?.main_object_form$
        ?? config$?.default_report_form$
        ?? ownerForm$.form_class_$
        ?? sys_ui_skd_report
    ) as typeof sys_ui_skd_report

    const templates = collectReportTemplates$(reportClass$)
    const lockedParams = options$.lockedParameters$
        ?? (options$.fixedParameters$ ? Object.keys(options$.fixedParameters$) : undefined)

    return targetFormClass$.open_$({
        owner$: manager$,
        parent$: manager$,
        close_on_owner_close$: manager$,
        view_mode$: ui_enum_form_view_mode.workspace$,
        unique$: true,
        title$: options$.title$ ?? reportName,
        reportCode$: reportCode,
        reportCodeNum$: reportClass$?.code$ ?? options$.plan$?.reportTypeCode ?? undefined,
        reportName$: options$.title$ ?? reportName,
        reportClass$: reportClass$,
        configuration$: config$,
        client$,
        variantName$: options$.variantName$,
        fixedFilters$: options$.fixedFilters$,
        fixedParameters$: options$.fixedParameters$,
        lockedParameters$: lockedParams,
        initialParameters$: options$.initialParameters$ ?? options$.fixedParameters$,
        initialUserSettings$: options$.initialUserSettings$,
        initialDocument$: options$.initialDocument$,
        initialResultId$: options$.initialResultId$,
        drillResultId$: options$.drillResultId$,
        plan$: options$.plan$,
        composeOptions$: Object.keys(templates).length > 0 ? {templates} : undefined,
        autoExecute$: options$.autoExecute$ ?? !options$.initialDocument$,
    })
}

export function extractSkdActionDetail$(details: unknown): SkdActionDetail$ | null {
    if (!details || typeof details !== "object" || Array.isArray(details)) return null
    const obj = details as Record<string, unknown>
    const rawCellValue = obj.cellValue$ && typeof obj.cellValue$ === "object" && "kind" in obj.cellValue$
        ? obj.cellValue$ as SkdTypedValue$
        : null
    if (obj.skd_header$ === true && typeof obj.field$ === "string" && obj.field$) {
        return {
            skd_header$: true,
            kind$: "header",
            field$: obj.field$,
            title$: typeof obj.title$ === "string" ? obj.title$ : obj.field$,
        }
    }
    if (typeof obj.skd_action$ === "string" && obj.skd_action$) {
        const kind = obj.kind$ === "open_value" ? "open_value" : "drill_down"
        const drillFields = Array.isArray(obj.drillFields$)
            ? obj.drillFields$.filter((x): x is string => typeof x === "string" && x.length > 0)
            : []
        return {
            skd_action$: obj.skd_action$,
            kind$: kind,
            localTerminal$: obj.localTerminal$ === true,
            role$: typeof obj.role$ === "string" ? obj.role$ : undefined,
            hasMovement$: obj.hasMovement$ === true ? true : obj.hasMovement$ === false ? false : undefined,
            resource$: typeof obj.resource$ === "string" ? obj.resource$ : null,
            field$: typeof obj.field$ === "string" ? obj.field$ : undefined,
            cellValue$: rawCellValue,
            drillFields$: drillFields,
            ref: typeof obj.ref === "string" ? obj.ref : undefined,
        }
    }
    if (obj.skd_cell$ === true && typeof obj.field$ === "string" && obj.field$) {
        return {
            skd_cell$: true,
            kind$: "cell",
            field$: obj.field$,
            cellValue$: rawCellValue,
        }
    }
    return null
}

function collectSelectedColumnValues$(
    action: SkdActionDetail$,
    selectedCells: readonly Cell[] | undefined,
): SkdTypedValue$[] {
    const out: SkdTypedValue$[] = []
    if (selectedCells && selectedCells.length > 1 && action.field$) {
        for (const cell of selectedCells) {
            const det = extractSkdActionDetail$(cell.details)
            if (det && det.field$ === action.field$ && det.cellValue$) {
                out.push(det.cellValue$)
            }
        }
    }
    if (out.length === 0 && action.cellValue$) {
        out.push(action.cellValue$)
    }
    return out
}

export function buildActionChoices$(
    action: SkdActionDetail$,
    options?: {
        selectedCells?: readonly Cell[]
        fields?: readonly SkdFieldDescriptor$[]
        additionalActions?: readonly SkdActionChoice$[]
    },
): SkdActionChoice$[] {
    const choices: SkdActionChoice$[] = []
    const fieldMeta = action.field$
        ? options?.fields?.find(f => f.dataPath === action.field$ || f.field === action.field$)
        : undefined
    const fieldLabel = fieldMeta?.title ?? action.field$?.replace(/\$$/, "").replace(/_/g, " ")

    if (action.kind$ === "open_value" && action.ref) {
        choices.push({id: "open_value", label: "Open value", kind: "open_value", referenceGuid: action.ref})
    }

    if (action.skd_action$) {
        if (action.drillFields$ && action.drillFields$.length > 0) {
            for (const df of action.drillFields$) {
                const dfMeta = options?.fields?.find(f => f.dataPath === df || f.field === df)
                const label = dfMeta?.title ?? df.replace(/\$$/, "").replace(/_/g, " ")
                choices.push({
                    id: `drill_group:${df}`,
                    label: `Drill down by ${label}`,
                    kind: "drill_group",
                    drillField: df,
                })
            }
        }
        if (!action.localTerminal$ && (action.kind$ !== "open_value" || !action.ref)) {
            choices.push({id: "drill_details", label: "Show details", kind: "drill_details"})
        }
    }

    // Configuration-supplied custom actions (SKB-09: e.g. cross-report navigation)
    for (const extra of options?.additionalActions ?? []) {
        choices.push(extra)
    }

    // Platform DataCompositionDetailsProcess actions: Filter, Order, Group, ApplyAppearance (SKB-11)
    // Offered on dimension / field data cells (not on aggregate resource cells or terminal balance cells).
    if (action.field$ && !action.resource$ && !action.localTerminal$ && !fieldMeta?.isHiddenKey) {
        const pickedVals = collectSelectedColumnValues$(action, options?.selectedCells)
        if (pickedVals.length > 0 && fieldMeta?.restrictions?.condition !== false) {
            const valSummary = pickedVals.length > 1
                ? `${pickedVals.length} values`
                : String(pickedVals[0].raw ?? "")
            choices.push({
                id: `filter:${action.field$}`,
                label: pickedVals.length > 1
                    ? `Filter ${fieldLabel} in list (${valSummary})`
                    : `Filter ${fieldLabel} = ${valSummary}`,
                kind: "filter",
                field: action.field$,
                values: pickedVals,
            })
        }
        if (fieldMeta?.restrictions?.order !== false) {
            choices.push({
                id: `order_asc:${action.field$}`,
                label: `Order by ${fieldLabel} (A–Z)`,
                kind: "order_asc",
                field: action.field$,
            })
            choices.push({
                id: `order_desc:${action.field$}`,
                label: `Order by ${fieldLabel} (Z–A)`,
                kind: "order_desc",
                field: action.field$,
            })
        }
        if (fieldMeta?.restrictions?.group !== false) {
            choices.push({
                id: `group:${action.field$}`,
                label: `Group by ${fieldLabel}`,
                kind: "group",
                field: action.field$,
            })
        }
        if (pickedVals.length > 0) {
            choices.push({
                id: `apply_appearance:${action.field$}`,
                label: `Highlight ${fieldLabel}`,
                kind: "apply_appearance",
                field: action.field$,
                values: pickedVals,
            })
        }
    }

    return choices
}

export async function dispatchSkdDetailEvent$(
    event: DetailEvent$,
    handlers: {
        onDrillDown: (action: SkdActionDetail$) => Promise<void>
        onOpenValue: (referenceGuid: string | undefined, action: SkdActionDetail$) => Promise<void>
        onHeaderOrder?: (field: string, action: SkdActionDetail$) => Promise<void>
    },
): Promise<"non_skd" | "drill_down" | "open_value" | "header_order" | "cell"> {
    const action = extractSkdActionDetail$(event.details$)
    if (!action) {
        return "non_skd"
    }
    event.standard_processing$ = false
    if (action.kind$ === "header" && action.field$) {
        await handlers.onHeaderOrder?.(action.field$, action)
        return "header_order"
    }
    if (action.kind$ === "open_value") {
        await handlers.onOpenValue(action.ref, action)
        return "open_value"
    }
    if (action.kind$ === "cell") {
        return "cell"
    }
    await handlers.onDrillDown(action)
    return "drill_down"
}

function cmd$(title$: string, action$: () => unknown) {
    return sys_ui_form_command.adjust_value$({title$, action$})
}

// ---------------------------------------------------------------------------
// Inline Toolbar Control (QuickAccess Parameters + Quick Filters + Action Menu)
// ---------------------------------------------------------------------------

type PeriodRange = {start: string; end: string}

function selectedPeriods(filters: SkdFilterExpr$[]): PeriodRange[] | undefined {
    let selected: PeriodRange[] | undefined
    for (const filter of filters) {
        if (filter.kind !== "group" || !filter.periodGrain) continue
        const ranges: PeriodRange[] = []
        for (const item of filter.items) {
            if (item.kind !== "group") continue
            const [lo, hi] = item.items
            if (lo?.kind !== "cond" || hi?.kind !== "cond" || Array.isArray(lo.value) || Array.isArray(hi.value)) continue
            const start = lo.value?.raw, end = hi.value?.raw
            if (typeof start !== "string" || typeof end !== "string") continue
            const last = ranges.at(-1)
            if (last?.end === start) last.end = end
            else ranges.push({start, end})
        }
        if (!selected) {
            selected = ranges
            continue
        }
        const intersection: PeriodRange[] = []
        for (let i = 0, j = 0; i < selected.length && j < ranges.length;) {
            const a = selected[i], b = ranges[j]
            const start = a.start > b.start ? a.start : b.start
            const end = a.end < b.end ? a.end : b.end
            if (start < end) intersection.push({start, end})
            if (a.end < b.end) i++
            else j++
        }
        selected = intersection
    }
    return selected
}

function periodCaption(ranges: PeriodRange[]): string {
    if (!ranges.length) return "No periods selected"
    const days = ranges.every(r => r.start.endsWith("T00:00:00") && r.end.endsWith("T00:00:00"))
    const labels = ranges.slice(0, 4).map(({start, end}) => {
        if (!days) return `[${start.replace("T", " ")}, ${end.replace("T", " ")})`
        const first = start.slice(0, 10)
        const last = new Date(Date.parse(end + "Z") - 1).toISOString().slice(0, 10)
        return first === last ? first : `${first} – ${last}`
    })
    if (ranges.length > labels.length) labels.push(`+${ranges.length - labels.length} more`)
    return `${days ? "Selected days" : "Selected intervals"} · ${labels.join(", ")}`
}

function parseQuickFilterVal$(raw: string, kind: SkdScalarKind$, list: boolean): SkdTypedValue$ | SkdTypedValue$[] {
    const one = (txt: string): SkdTypedValue$ => {
        if (kind === "boolean") return {kind: "boolean", raw: txt === "true" || txt === "1"}
        if (kind === "integer") return txt.trim() && Number.isFinite(Number(txt)) ? {kind: "integer", raw: Math.trunc(Number(txt))} : {kind: "null", raw: null}
        if (kind === "decimal") return txt.trim() ? {kind: "decimal", raw: txt.trim()} : {kind: "null", raw: null}
        if (kind === "date") return txt.trim() ? {kind: "date", raw: txt.trim()} : {kind: "null", raw: null}
        if (kind === "timestamp") return txt.trim() ? {kind: "timestamp", raw: txt.trim()} : {kind: "null", raw: null}
        if (kind === "ref") return txt.trim() ? {kind: "ref", raw: txt.trim()} : {kind: "null", raw: null}
        return {kind: "string", raw: txt}
    }
    if (list) return raw.trim() ? raw.split(",").map(s => one(s.trim())) : []
    return one(raw)
}

function ReportControlsBar({
    variants,
    currentVariant,
    onVariantChange,
    quickItems,
    parameters,
    lockedParameters,
    quickFilterOverrides,
    onParamChange,
    onQuickFilterChange,
    pendingSettingsNote,
    hasDocument,
    fixedBadge,
    actionMenu,
}: {
    variants: readonly SkdVariantOption$[]
    currentVariant: string
    onVariantChange: (name: string) => void
    /** Strictly QuickAccess items ONLY (both parameters & quick filters; SKB-05 Invariant #2). */
    quickItems: readonly SkdUserSettingItem$[]
    parameters: Record<string, SkdTypedValue$>
    lockedParameters: readonly string[]
    quickFilterOverrides: Record<string, SkdUserSettingOverride$>
    onParamChange: (name: string, value: SkdTypedValue$, userSettingId?: string) => void
    onQuickFilterChange: (item: SkdUserSettingItem$, override: SkdUserSettingOverride$) => void
    pendingSettingsNote: boolean
    hasDocument: boolean
    fixedBadge: string | null
    actionMenu: ReactNode
}): ReactNode {
    const [localVariant, setLocalVariant] = useState(currentVariant)
    const [localParams, setLocalParams] = useState<Record<string, SkdTypedValue$>>(parameters)
    const [localFilters, setLocalFilters] = useState<Record<string, SkdUserSettingOverride$>>(quickFilterOverrides)
    const [localDirty, setLocalDirty] = useState(pendingSettingsNote)
    useEffect(() => { setLocalVariant(currentVariant) }, [currentVariant])
    useEffect(() => { setLocalParams(parameters) }, [parameters])
    useEffect(() => { setLocalFilters(quickFilterOverrides) }, [quickFilterOverrides])
    useEffect(() => { setLocalDirty(pendingSettingsNote) }, [pendingSettingsNote])

    const quickParamItems = quickItems.filter(it => it.kind === "parameter" && it.paramName)
    const quickFilterItems = quickItems.filter(it => it.kind === "filter_item")
    const lockedSet = new Set(lockedParameters)

    return (
        <div style={{display: "grid", gap: "0.35rem", padding: "0.4rem 0.75rem", position: "relative"}}>
            <div style={{display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center"}}>
                {variants.length > 0 && (
                    <label style={{display: "flex", alignItems: "center", gap: "0.35rem"}}>
                        Variant
                        <select
                            aria-label="Report variant"
                            value={localVariant}
                            onChange={e => {
                                const next = e.currentTarget.value
                                setLocalVariant(next)
                                setLocalDirty(true)
                                onVariantChange(next)
                            }}
                        >
                            {variants.map(v => (
                                <option key={v.name} value={v.name}>{v.presentation ?? v.name}</option>
                            ))}
                        </select>
                    </label>
                )}
                {quickParamItems.map(p => {
                    const paramName = p.paramName!
                    const scalarKind = p.scalarKind ?? "string"
                    const val = localParams[paramName]
                    const isLocked = lockedSet.has(paramName)
                    return (
                        <label key={p.userSettingId} style={{display: "flex", alignItems: "center", gap: "0.35rem"}}>
                            {p.presentation}{p.required ? " *" : ""}
                            <SkdParameterEditor$
                                label={p.presentation}
                                scalarKind={scalarKind}
                                value={val}
                                required={p.required}
                                isLocked={isLocked}
                                availableValues={p.availableValues}
                                onChange={typed => {
                                    if (isLocked) return
                                    setLocalParams(prev => ({...prev, [paramName]: typed}))
                                    onParamChange(paramName, typed, p.userSettingId)
                                }}
                            />
                        </label>
                    )
                })}
                {quickFilterItems.map(f => {
                    const cur = localFilters[f.userSettingId]
                    const use = cur ? cur.use !== false : f.use
                    const op = (cur?.op ?? f.op ?? "eq") as SkdComparisonOp$
                    const val = cur ? cur.value : f.value
                    const kind = f.scalarKind ?? "string"
                    const isList = op === "in" || op === "not_in" || op === "in_list_by_hierarchy" || op === "not_in_list_by_hierarchy"
                    const isUnary = op === "is_null" || op === "is_not_null"
                    const valText = Array.isArray(val)
                        ? val.map(v => (v?.raw == null ? "" : String(v.raw))).join(", ")
                        : val?.raw == null ? "" : String(val.raw)
                    const ops = SKD_COMPARISON_META$.filter(m => !m.textOnly || kind === "string")
                    const emit = (patch: Partial<SkdUserSettingOverride$>) => {
                        const nextOv: SkdUserSettingOverride$ = {
                            userSettingId: f.userSettingId,
                            kind: "filter_item",
                            use,
                            fieldIds: f.fieldIds,
                            op,
                            value: val,
                            ...patch,
                        }
                        setLocalFilters(prev => ({...prev, [f.userSettingId]: nextOv}))
                        setLocalDirty(true)
                        onQuickFilterChange(f, nextOv)
                    }
                    return (
                        <div
                            key={f.userSettingId}
                            data-testid="skd-quick-filter"
                            data-user-setting-id={f.userSettingId}
                            style={{display: "flex", alignItems: "center", gap: "0.3rem"}}
                        >
                            <input
                                type="checkbox"
                                aria-label={`Quick filter ${f.presentation}`}
                                checked={use}
                                onChange={e => emit({use: e.currentTarget.checked})}
                            />
                            <span style={{fontWeight: 500}}>{f.presentation}</span>
                            <select
                                aria-label={`Quick filter operator ${f.presentation}`}
                                value={op}
                                onChange={e => {
                                    const nextOp = e.currentTarget.value as SkdComparisonOp$
                                    const nextList = nextOp === "in" || nextOp === "not_in" || nextOp === "in_list_by_hierarchy" || nextOp === "not_in_list_by_hierarchy"
                                    const nextUnary = nextOp === "is_null" || nextOp === "is_not_null"
                                    emit({
                                        op: nextOp,
                                        value: nextUnary ? undefined : parseQuickFilterVal$(valText, kind, nextList),
                                    })
                                }}
                            >
                                {ops.map(m => <option key={m.op} value={m.op}>{m.label}</option>)}
                            </select>
                            {!isUnary && (
                                <input
                                    aria-label={`Quick filter value ${f.presentation}`}
                                    type={!isList && kind === "date" ? "date" : "text"}
                                    value={valText}
                                    onChange={e => emit({value: parseQuickFilterVal$(e.currentTarget.value, kind, isList)})}
                                />
                            )}
                        </div>
                    )
                })}
                {fixedBadge && (
                    <span
                        data-testid="skd-fixed-badge"
                        style={{
                            fontSize: "0.82em",
                            background: "#e0f2fe",
                            color: "#0369a1",
                            padding: "0.15rem 0.5rem",
                            borderRadius: "4px",
                        }}
                    >
                        {fixedBadge}
                    </span>
                )}
                {(pendingSettingsNote || localDirty) && (
                    <span role="status" style={{fontSize: "0.85em", color: "#713d09", background: "#fef3c7", padding: "3px 6px"}}>
                        Settings changed — click Generate to apply.
                        {hasDocument && " Existing cell links remain active for the displayed result."}
                    </span>
                )}
            </div>
            {actionMenu}
        </div>
    )
}

// ---------------------------------------------------------------------------
// Materialized Metadata Form Class (with static extension hooks)
// ---------------------------------------------------------------------------

function reportRouteVariant$(search?: string) {
    const variants = new URLSearchParams(search).getAll("skdVariant")
    return variants.length === 1 ? variants[0].trim() || undefined : undefined
}

export class sys_ui_skd_report extends md_form {
    declare parameters$: SkdReportFormParams$
    declare static open_$: typeof md_form.open_$ & ((params$: SkdReportFormParams$) => Promise<unknown>)

    /** Extension hooks overridable on configuration subclasses of `sys_ui_skd_report` (SKB-09). */
    static on_before_load_variant$?: SkdReportFormHooks$["on_before_load_variant$"]
    static on_load_user_settings$?: SkdReportFormHooks$["on_load_user_settings$"]
    static after_compose_result$?: SkdReportFormHooks$["after_compose_result$"]
    static additional_detail_actions$?: SkdReportFormHooks$["additional_detail_actions$"]
    static on_detail_processing$?: SkdReportFormHooks$["on_detail_processing$"]

    static render_form_$(form$: FForm<typeof sys_ui_skd_report>) {
        const params$ = form$.parameters$
        const formClass$ = form$.form_class_$ as typeof sys_ui_skd_report
        const requestOwner$ = params$.configuration$ ?? params$.reportClass$
        const client$ = params$.client$ ?? createSkdClient$({requestContext$: requestOwner$ && configurationRequestContext$(requestOwner$)})
        const reportClass$ = params$.reportClass$
        const config$ = params$.configuration$

        const userSettingsStorage$: SkdUserSettingsStorage$ = params$.userSettingsStorage$
            ?? resolveUserSettingsStorage$(
                reportClass$?.user_settings_storage$ ?? config$?.reports_user_settings_storage$,
                client$,
            )
        const variantsStorage$: SkdVariantsStorage$ = params$.variantsStorage$
            ?? resolveVariantsStorage$(
                reportClass$?.variants_storage$ ?? config$?.reports_variants_storage$,
                client$,
            )
        const settingsFormClass$: Md_form | undefined = params$.settingsFormClass$
            ?? reportClass$?.main_settings_form$
            ?? config$?.default_report_settings_form$

        const hooks$: SkdReportFormHooks$ = {
            on_before_load_variant$: params$.on_before_load_variant$ ?? formClass$.on_before_load_variant$,
            on_load_user_settings$: params$.on_load_user_settings$ ?? formClass$.on_load_user_settings$,
            after_compose_result$: params$.after_compose_result$ ?? formClass$.after_compose_result$,
            additional_detail_actions$: params$.additional_detail_actions$ ?? formClass$.additional_detail_actions$,
            on_detail_processing$: params$.on_detail_processing$ ?? formClass$.on_detail_processing$,
        }

        const {Form$, createMaterializedItems_$} = form$
        const {Bar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {Generate$, Settings$, Reset$, Print$, Xlsx$} = createMaterializedItems_$(sys_ui_f_button)
        const {Controls$} = createMaterializedItems_$(AppearancePanel)
        const {Message$} = createMaterializedItems_$(Decoration)
        const {Sheet$} = createMaterializedItems_$(sys_ui_f_field_spreadsheet_document)

        let activeReportCode = params$.plan$?.reportCode ?? params$.reportCode$
        let activeReportCodeNum: number | undefined = params$.reportCodeNum$ ?? params$.plan$?.reportTypeCode ?? undefined
        let activeReportName = params$.title$ ?? params$.reportName$
        let activeVariants: SkdVariantOption$[] = [...(params$.variants$ ?? [])]
        let currentVariant = params$.variantName$ ?? activeVariants[0]?.name ?? "Default"
        let currentParams: Record<string, SkdTypedValue$> = {...(params$.fixedParameters$ ?? {}), ...(params$.initialParameters$ ?? {})}
        let quickParameters = {...currentParams}
        let quickFilterOverrides: Record<string, SkdUserSettingOverride$> = {}
        let quickAccessDirty = false
        let paramsFromVariantSwitch = false
        let pendingUserSettings: SkdUserSettingsPayload$ | undefined = params$.initialUserSettings$
        let pendingWireSettings: SkdUserSettingsWire$ | undefined = undefined
        let currentSettingsGeneration = 0
        let browserStorageHydrated = false
        let activePlan: SkdCompiledPlan$ | undefined = params$.plan$
        let activeResultId: string | null = params$.initialResultId$ ?? params$.drillResultId$ ?? null
        const activeDrillResultId: string | null = params$.drillResultId$ ?? null
        let activeSchemaVersion: number | undefined = params$.plan$?.schemaVersion
        let activeDoc: DocumentJson | undefined = params$.initialDocument$
        const activeCharts = new Map<string, {chart: SkdChartData$; actions?: Record<string, SkdCellActionRef$>}>()
        const fixedFilters: SkdFilterExpr$[] = [...(params$.fixedFilters$ ?? [])]
        const fixedParameters: Record<string, SkdTypedValue$> | undefined = params$.fixedParameters$
            ? {...params$.fixedParameters$}
            : undefined
        let lockedParameters: string[] = [
            ...(params$.lockedParameters$
                ?? (fixedParameters ? Object.keys(fixedParameters) : [])
                ?? params$.plan$?.lockedParameters
                ?? []),
        ]
        let pendingSettingsDirty = false
        let pendingActionContext: ReactNode = null
        let menuSequence = 0
        /** Monotonic sequence counter to drop stale out-of-order responses (SKM-16 #3). */
        let requestSeq = 0

        const isChildFixedTab = Boolean(activeDrillResultId || fixedFilters.length > 0 || (fixedParameters && Object.keys(fixedParameters).length > 0))
        const acceptsRouteVariant = !!params$.reportClass$ && !isChildFixedTab && !params$.variantName$ && !activeDoc
        if (acceptsRouteVariant) currentVariant = reportRouteVariant$(params$.route_search_$) ?? currentVariant

        const buildStorageScope = (variantKey = currentVariant): SkdUserSettingsScope$ | undefined => {
            const init$ = formApplicationContext$(form$)?.init$
            const reportCodeNum = activeReportCodeNum ?? activePlan?.reportTypeCode
            if (!init$?.configuration_schema || !init$?.site_ref || !init$?.real_user_ref || !reportCodeNum) {
                return undefined
            }
            return {
                configurationSchema: init$.configuration_schema,
                siteRef: init$.site_ref,
                realUserRef: init$.real_user_ref,
                reportCodeNum,
                variantKey,
                settingsKey: "default",
                reportCode: activeReportCode,
            }
        }

        const hydrateBrowserUserSettings = async (variantKey = currentVariant) => {
            const scope = buildStorageScope(variantKey)
            if (!scope) return
            const readRes = await userSettingsStorage$.read(scope)
            if (!readRes.available) return
            currentSettingsGeneration = readRes.snapshot.generation
            if (readRes.snapshot.payload) {
                pendingWireSettings = readRes.snapshot.payload
                const hasSavedParams = readRes.snapshot.payload.items.some(it => it.kind === "parameter")
                    || Boolean(
                        readRes.snapshot.payload.additional_settings?.parameter_ids
                        && Object.keys(readRes.snapshot.payload.additional_settings.parameter_ids).length > 0,
                    )
                if (paramsFromVariantSwitch && hasSavedParams) {
                    currentParams = {...(fixedParameters ?? quickParameters)}
                }
                quickFilterOverrides = {}
                for (const it of readRes.snapshot.payload.items) {
                    if (it.kind === "filter_item") {
                        quickFilterOverrides[it.user_setting_id] = {
                            userSettingId: it.user_setting_id,
                            kind: "filter_item",
                            use: it.use,
                            fieldIds: it.field_ids,
                            op: it.op,
                            value: it.value,
                        }
                    }
                }
            } else {
                pendingWireSettings = undefined
            }
            if (hooks$.on_load_user_settings$) {
                const loadCtx: SkdLoadUserSettingsContext$ = {
                    form$,
                    reportCode$: activeReportCode,
                    variantName$: variantKey,
                    wireSettings$: pendingWireSettings,
                    settings$: pendingUserSettings,
                }
                await hooks$.on_load_user_settings$(loadCtx)
                pendingWireSettings = loadCtx.wireSettings$
                pendingUserSettings = loadCtx.settings$
            }
        }

        const currentUserSettingsCatalog = (): SkdUserSettingItem$[] => {
            if (activePlan?.userSettings && activePlan.userSettings.length > 0) {
                return activePlan.userSettings
            }
            const pDefs = (activePlan?.parameterDefs as SkdReportSchemaParameterDto$[] | undefined)
                ?? (params$.parameterDefs$ as SkdReportSchemaParameterDto$[] | undefined)
                ?? []
            const effFilters = (activePlan?.effectiveSettings as {filter?: SkdFilterExpr$[]} | undefined)?.filter
            return extractUserSettingsItems$(pDefs, effFilters, activePlan?.fields ?? [], currentParams)
        }

        const buildEffectiveRequestUserSettings = (): SkdUserSettingsPayload$ | SkdUserSettingsWire$ | undefined => {
            const hasQuickFilters = Object.keys(quickFilterOverrides).length > 0
            if (pendingWireSettings && !hasQuickFilters) return pendingWireSettings
            if (pendingWireSettings && hasQuickFilters) {
                const mergedItems = [...pendingWireSettings.items]
                for (const ov of Object.values(quickFilterOverrides)) {
                    const idx = mergedItems.findIndex(x => x.user_setting_id === ov.userSettingId)
                    const nextItem = {
                        user_setting_id: ov.userSettingId,
                        kind: "filter_item" as const,
                        use: ov.use !== false,
                        ...(ov.fieldIds ? {field_ids: ov.fieldIds} : {}),
                        op: ov.op ?? "eq",
                        ...(ov.value !== undefined ? {value: ov.value} : {}),
                    }
                    if (idx >= 0) mergedItems[idx] = nextItem
                    else mergedItems.push(nextItem)
                }
                return {...pendingWireSettings, items: mergedItems}
            }
            if (hasQuickFilters) {
                const catalog = currentUserSettingsCatalog()
                const pDefs = (activePlan?.parameterDefs as SkdReportSchemaParameterDto$[] | undefined) ?? []
                const resList = activePlan?.formulas.map(f => ({name: f.dataPath}))
                return encodeSkdUserSettingsWire$(
                    {
                        ...(pendingUserSettings ?? {}),
                        userSettingOverrides: Object.values(quickFilterOverrides),
                    },
                    activePlan?.fields ?? [],
                    pDefs,
                    catalog,
                    undefined,
                    resList,
                )
            }
            return pendingUserSettings
        }

        const reportError = (err: unknown) => {
            Message$.title$ = err instanceof Error ? err.message : String(err)
            Message$.visible$ = true
            form$.Form$.update_$()
            invalidateUI()
        }
        const clearError = () => {
            Message$.visible$ = false
        }

        // Generic, domain-agnostic summary of active runtime FixedSettings on child tabs (SKB-03: ZERO balance prose!)
        const formatFixedBadge = (): string | null => {
            if (!isChildFixedTab) return null
            const filters = fixedFilters.filter(f => f.use !== false)
            const periods = selectedPeriods(filters)
            const periodFields = new Set<string>()
            for (const f of filters) {
                if (f.kind !== "group" || !f.periodGrain) continue
                const item = f.items[0]
                const bound = item?.kind === "group" && item.items[0]
                if (bound && bound.kind === "cond") periodFields.add(bound.field)
            }
            const remaining = filters.filter(f => f.kind === "group" ? !f.periodGrain : !periodFields.has(f.field))
            const parts = remaining.map(f => {
                if (!("field" in f)) return "Grouped filter"
                const title = activePlan?.fields.find(p => p.dataPath === f.field)?.title ?? f.field
                const show = (v: unknown) => String(v && typeof v === "object" && "raw" in v ? v.raw : v ?? "")
                return `${title} ${f.op === "eq" ? "=" : f.op} ${Array.isArray(f.value) ? f.value.map(show).join(", ") : show(f.value)}`
            })
            if (periods) parts.push(periodCaption(periods))
            return parts.length ? `Fixed filter · ${[...new Set(parts)].join(" · ")}` : "Drill-down tab"
        }

        const syncUi = () => {
            Form$.auto_title$ = false
            Form$.title$ = activeReportName
            ;(params$ as {title$?: string}).title$ = activeReportName
            Sheet$.document$ = activeDoc
            Print$.enabled$ = Boolean(activeDoc)
            Xlsx$.enabled$ = Boolean(activeDoc)
            Controls$.update_$?.()
            form$.Form$.update_$()
            invalidateUI()
        }

        const resolveComposeOptions = (title: string): SkdComposeOptions$ => {
            const planAppearance = (activePlan as {effectiveSettings?: {appearance?: unknown[]}} | undefined)?.effectiveSettings?.appearance
            const rawAppearance = Array.isArray(pendingUserSettings?.appearance) && pendingUserSettings.appearance.length > 0
                ? pendingUserSettings.appearance
                : Array.isArray(planAppearance) ? planAppearance : undefined
            return {
                ...(params$.composeOptions$ ?? {}),
                ...(rawAppearance && rawAppearance.length > 0
                    ? {conditionalAppearance: rawAppearance as SkdComposeOptions$["conditionalAppearance"]}
                    : {}),
                title,
            }
        }

        const extractVariantsFromPlan = (plan: SkdCompiledPlan$ | undefined): SkdVariantOption$[] | undefined => {
            const raw = (plan as (SkdCompiledPlan$ & {variants?: SkdVariantOption$[]}) | undefined)?.variants
            if (Array.isArray(raw) && raw.length > 0) return raw
            return undefined
        }

        const buildFallbackPlan = (reportCode: string, reportName: string, variantName: string): SkdCompiledPlan$ => ({
            reportCode,
            reportName,
            schemaVersion: activeSchemaVersion ?? 1,
            variantName,
            language: "sql",
            fields: activePlan?.fields ?? params$.plan$?.fields ?? [],
            hiddenDependencyFields: [],
            recordKeyFields: [],
            hasReliableRecordKey: false,
            joins: [],
            derefNodes: [],
            parameters: currentParams,
            parameterDefs: activePlan?.parameterDefs ?? [],
            filterScopes: [],
            balance: {
                enabled: false,
                sourceKind: "ledger_dataset",
                boundaryMode: "movements",
                enforceContinuity: false,
                dimensionKeys: [],
                requiredHiddenFields: [],
                periodFields: [],
                pairs: [],
            },
            formulas: activePlan?.formulas ?? [],
            structure: activePlan?.structure ?? [],
            templates: activePlan?.templates ?? [],
            lockedParameters,
            rowLimit: activePlan?.rowLimit ?? 50000,
            diagnostics: [],
            effectiveSettingsSource: "default_settings",
        })

        const hydratePlanFromServer = async () => {
            try {
                const readRes = await client$.settingsRead(activeReportCode, currentVariant)
                if (readRes.variantName) currentVariant = readRes.variantName
                if (readRes.plan) {
                    activePlan = readRes.plan
                    if (activePlan.reportTypeCode) activeReportCodeNum = activePlan.reportTypeCode
                    activeReportCode = activePlan.reportCode
                    const planVariants = extractVariantsFromPlan(activePlan)
                    if (planVariants) activeVariants = planVariants
                }
                if (readRes.schemaVersion) activeSchemaVersion = readRes.schemaVersion
                if (readRes.effectiveSettings?.parameters && Object.keys(currentParams).length === 0) {
                    currentParams = {...readRes.effectiveSettings.parameters}
                }
            } catch {
                // Report error is already surfaced by the caller (e.g. access denied).
            }
        }

        const handleGenerate = async () => {
            const mySeq = ++requestSeq
            clearError()
            dismissActions()
            Generate$.enabled$ = false
            invalidateUI()
            try {
                if (hooks$.on_before_load_variant$) {
                    const beforeCtx: SkdBeforeLoadVariantContext$ = {
                        form$,
                        reportCode$: activeReportCode,
                        variantName$: currentVariant,
                        standard_processing$: true,
                    }
                    await hooks$.on_before_load_variant$(beforeCtx)
                    if (mySeq !== requestSeq) return
                    currentVariant = beforeCtx.variantName$
                    if (!beforeCtx.standard_processing$) return
                }
                if (!browserStorageHydrated && !isChildFixedTab) {
                    browserStorageHydrated = true
                    await hydrateBrowserUserSettings(currentVariant)
                    if (mySeq !== requestSeq) return
                }
                const effectiveUserSettings = buildEffectiveRequestUserSettings()
                const res = await client$.execute({
                    reportCode: activeReportCode,
                    variantName: currentVariant,
                    parameters: currentParams,
                    ...(fixedFilters.length > 0 && !activeDrillResultId ? {fixedFilters} : {}),
                    ...(fixedParameters && !activeDrillResultId ? {fixedParameters} : {}),
                    ...(effectiveUserSettings ? {userSettings: effectiveUserSettings} : {}),
                    ...(activeDrillResultId ? {drillResultId: activeResultId ?? activeDrillResultId} : {}),
                })
                // SKM-16 #3: Discard stale out-of-order response!
                if (mySeq !== requestSeq) return

                currentParams = {...res.meta.effectiveParameters}
                activePlan = res.plan ?? activePlan ?? buildFallbackPlan(activeReportCode, activeReportName, currentVariant)
                if (activePlan.reportTypeCode) activeReportCodeNum = activePlan.reportTypeCode
                activeReportCode = activePlan.reportCode
                if (Array.isArray(activePlan.lockedParameters) && activePlan.lockedParameters.length > 0) {
                    lockedParameters = [...new Set([...lockedParameters, ...activePlan.lockedParameters])]
                }
                const planVariants = extractVariantsFromPlan(activePlan)
                if (planVariants) activeVariants = planVariants
                if (res.meta.variantName) currentVariant = res.meta.variantName
                if (res.meta.reportName && !params$.title$) activeReportName = res.meta.reportName
                activeResultId = res.meta.resultId
                activeSchemaVersion = res.meta.schemaVersion

                if (res.meta.overflow) {
                    activeDoc = undefined
                    activeCharts.clear()
                    reportError(
                        res.meta.overflowMessage
                        ?? `Report result exceeds the limit of ${res.meta.rowLimit} rows. Narrow your filter or period.`,
                    )
                    syncUi()
                    return
                }

                activeCharts.clear()
                for (const item of res.stream) {
                    if (item.kind === "chart" && item.chartData) {
                        activeCharts.set(skdChartDrawingId$(activeCharts.size), {chart: item.chartData, actions: item.actions})
                    }
                }
                let composed = composeSpreadsheetDocument$(activePlan, res.stream, resolveComposeOptions(activeReportName))
                if (hooks$.after_compose_result$) {
                    const afterCtx: SkdAfterComposeResultContext$ = {
                        form$,
                        reportCode$: activeReportCode,
                        variantName$: currentVariant,
                        plan$: activePlan,
                        document$: composed,
                        resultId$: activeResultId,
                    }
                    await hooks$.after_compose_result$(afterCtx)
                    if (mySeq !== requestSeq) return
                    composed = afterCtx.document$
                }
                activeDoc = composed
                pendingSettingsDirty = false
                // SKV-11 #4: Persist QuickAccess parameter & quick-filter edits to BrowserSkdUserSettingsStorage$ on successful Generate!
                if (quickAccessDirty && !isChildFixedTab && userSettingsStorage$.kind === "browser") {
                    const qaScope = buildStorageScope(currentVariant)
                    if (qaScope && activePlan) {
                        const pDefs = (activePlan.parameterDefs as SkdReportSchemaParameterDto$[] | undefined) ?? []
                        const qaCatalog = currentUserSettingsCatalog()
                        const baseWire: SkdUserSettingsWire$ = pendingWireSettings
                            ? {
                                version: 1,
                                items: [...pendingWireSettings.items],
                                ...(pendingWireSettings.additional_settings ? {additional_settings: {...pendingWireSettings.additional_settings}} : {}),
                            }
                            : {version: 1, items: []}
                        const resList = activePlan.formulas.map(f => ({name: f.dataPath}))
                        const qaDelta = encodeSkdUserSettingsWire$(
                            {
                                parameters: {...currentParams},
                                userSettingOverrides: Object.values(quickFilterOverrides),
                            },
                            activePlan.fields ?? [],
                            pDefs,
                            qaCatalog,
                            undefined,
                            resList,
                        )
                        const mergedItems = [...baseWire.items]
                        for (const it of qaDelta.items) {
                            const idx = mergedItems.findIndex(x => x.user_setting_id === it.user_setting_id)
                            if (idx >= 0) mergedItems[idx] = it
                            else mergedItems.push(it)
                        }
                        const mergedWire: SkdUserSettingsWire$ = {
                            version: 1,
                            items: mergedItems,
                            ...(baseWire.additional_settings || qaDelta.additional_settings
                                ? {
                                    additional_settings: {
                                        ...(baseWire.additional_settings ?? {}),
                                        ...(qaDelta.additional_settings?.parameter_ids
                                            ? {
                                                parameter_ids: {
                                                    ...(baseWire.additional_settings?.parameter_ids ?? {}),
                                                    ...qaDelta.additional_settings.parameter_ids,
                                                },
                                            }
                                            : {}),
                                    },
                                }
                                : {}),
                        }
                        const writeRes = await userSettingsStorage$.write(qaScope, currentSettingsGeneration, mergedWire)
                        if (mySeq !== requestSeq) return
                        if (!writeRes.saved) {
                            syncUi()
                            reportError(writeRes.conflict
                                ? new Error("Settings were changed in another tab. Reopen Settings to reload.")
                                : writeRes.error ?? new Error("Could not save quick settings."))
                            return
                        }
                        currentSettingsGeneration = writeRes.generation
                        pendingWireSettings = mergedWire
                    }
                    quickAccessDirty = false
                }
                if (acceptsRouteVariant) {
                    form$.set_result_query_$({skdVariant: currentVariant === "Default" ? null : currentVariant})
                }
                syncUi()
            } catch (err) {
                if (mySeq !== requestSeq) return
                activeDoc = undefined
                activeCharts.clear()
                if (!activePlan) await hydratePlanFromServer()
                if (mySeq !== requestSeq) return
                syncUi()
                reportError(err)
            } finally {
                if (mySeq === requestSeq) {
                    Generate$.enabled$ = true
                    invalidateUI()
                }
            }
        }

        const persistAndExecuteDetailsSettings = async (nextSettings: SkdUserSettingsPayload$) => {
            const pDefs = (activePlan?.parameterDefs as SkdReportSchemaParameterDto$[] | undefined) ?? []
            const catalog = currentUserSettingsCatalog()
            // SKV-08: Pass available resources so DetailsProcess clicks never drop virtual/calculated resources!
            const resList = activePlan?.formulas.map(f => ({name: f.dataPath}))
            const wire = encodeSkdUserSettingsWire$(nextSettings, activePlan?.fields ?? [], pDefs, catalog, undefined, resList)
            const scope = buildStorageScope(currentVariant)
            if (scope && !isChildFixedTab) {
                const writeRes = await userSettingsStorage$.write(scope, currentSettingsGeneration, wire)
                currentSettingsGeneration = requireSettingsWrite$(writeRes)
            }
            pendingWireSettings = wire
            pendingUserSettings = nextSettings
            quickFilterOverrides = {}
            for (const it of wire.items) {
                if (it.kind === "filter_item") {
                    quickFilterOverrides[it.user_setting_id] = {
                        userSettingId: it.user_setting_id,
                        kind: "filter_item",
                        use: it.use,
                        fieldIds: it.field_ids,
                        op: it.op,
                        value: it.value,
                    }
                }
            }
            await handleGenerate()
        }

        const handleOpenSettings = async () => {
            clearError()
            let initialSettings: SkdUserSettingsPayload$ | undefined = pendingUserSettings
            let settingsPlan = activePlan ?? params$.plan$
            let catalog: {name: string; title?: string; logicalId?: number}[] | undefined
            let userSettingsCatalog: SkdUserSettingItem$[] | undefined
            let settingsError: string | undefined
            let serverGeneration: number | undefined
            let resolvedVariant = currentVariant
            // SKV-06: Read browser-stored wire settings BEFORE calling settingsRead so the server
            // resolves saved dot-walk pathIds (with md_union checks) into settingsPlan.fields!
            let browserWire: SkdUserSettingsWire$ | null = null
            const preScope = buildStorageScope(currentVariant)
            if (preScope && userSettingsStorage$.kind === "browser" && !isChildFixedTab) {
                const preRead = await userSettingsStorage$.read(preScope)
                if (preRead.available) {
                    currentSettingsGeneration = preRead.snapshot.generation
                    browserWire = preRead.snapshot.payload ?? null
                }
            }
            try {
                const readRes = await client$.settingsRead(activeReportCode, currentVariant, undefined, undefined, browserWire)
                if (readRes.variantName) resolvedVariant = readRes.variantName
                settingsPlan = readRes.plan ?? settingsPlan
                if (settingsPlan?.reportTypeCode) activeReportCodeNum = settingsPlan.reportTypeCode
                const planVariants = extractVariantsFromPlan(settingsPlan)
                if (planVariants) activeVariants = planVariants
                catalog = readRes.resourceCatalog
                userSettingsCatalog = readRes.userSettings ?? settingsPlan?.userSettings
                settingsError = readRes.validationError
                serverGeneration = readRes.generation
                initialSettings = settingsError
                    ? {...readRes.effectiveSettings, ...readRes.settings}
                    : readRes.effectiveSettings ?? readRes.settings ?? pendingUserSettings
                if (settingsError && initialSettings) {
                    const defaults = readRes.effectiveSettings
                    if (!["records", "aggregated"].includes(initialSettings.detailMode ?? "")) initialSettings.detailMode = defaults?.detailMode
                    if (!["begin", "end", "none"].includes(initialSettings.totalsPlacement ?? "")) initialSettings.totalsPlacement = defaults?.totalsPlacement
                    if (typeof initialSettings.includeDetails !== "boolean") initialSettings.includeDetails = defaults?.includeDetails
                    if (typeof initialSettings.showGrandTotal !== "boolean") initialSettings.showGrandTotal = defaults?.showGrandTotal
                }
                activeSchemaVersion = readRes.schemaVersion ?? activeSchemaVersion
                if (userSettingsStorage$.kind === "server" && typeof readRes.generation === "number") {
                    currentSettingsGeneration = readRes.generation
                }
            } catch (err) {
                reportError(err)
                return
            }

            const scope = buildStorageScope(resolvedVariant)
            if (scope && userSettingsStorage$.kind === "browser" && !isChildFixedTab) {
                let wireToDecode = browserWire
                if (resolvedVariant !== currentVariant) {
                    const resolvedRead = await userSettingsStorage$.read(scope)
                    if (resolvedRead.available) {
                        currentSettingsGeneration = resolvedRead.snapshot.generation
                        wireToDecode = resolvedRead.snapshot.payload ?? null
                        if (wireToDecode) {
                            const extraRes = await client$.settingsRead(activeReportCode, resolvedVariant, undefined, undefined, wireToDecode)
                            settingsPlan = extraRes.plan ?? settingsPlan
                        }
                    }
                }
                if (wireToDecode) {
                    const decoded = decodeAndRefreshSkdUserSettingsWire$(
                        wireToDecode,
                        settingsPlan?.fields ?? [],
                        (settingsPlan?.parameterDefs as SkdReportSchemaParameterDto$[] | undefined) ?? [],
                        userSettingsCatalog ?? [],
                        {resources: catalog, functionalOptions: settingsPlan?.functionalOptions},
                    )
                    initialSettings = {
                        ...initialSettings,
                        ...decoded.payload,
                        parameters: {...initialSettings?.parameters, ...decoded.payload.parameters},
                    }
                }
            }

            if (!isChildFixedTab) {
                initialSettings = {
                    ...initialSettings,
                    parameters: {...initialSettings?.parameters, ...currentParams},
                    ...(Object.keys(quickFilterOverrides).length > 0
                        ? {userSettingOverrides: Object.values(quickFilterOverrides)}
                        : {}),
                }
            }

            const fields = settingsPlan?.fields ?? []
            const availableResources = catalog ?? settingsPlan?.formulas.map(f => ({
                name: f.dataPath,
                title: (f as {title?: string}).title ?? f.dataPath.replace(/\$$/, ""),
            }))
            const currentVarOpt = activeVariants.find(v => v.name === resolvedVariant)
            const currentVariantMeta: SkdVariantRecord$ | undefined = currentVarOpt ? {
                variantKey: currentVarOpt.variantKey ?? currentVarOpt.name,
                presentation: currentVarOpt.presentation ?? currentVarOpt.name,
                isShared: currentVarOpt.isShared ?? (currentVarOpt.source === "schema"),
                isOwner: currentVarOpt.isOwner ?? false,
                source: currentVarOpt.source ?? "schema",
                baseVariant: currentVarOpt.baseVariant,
            } : undefined

            await openSkdSettings$({
                ...referenceWindow$(form$),
                title$: `${activeReportName} — Settings`,
                client$,
                reportCode$: activeReportCode,
                reportName$: activeReportName,
                variantName$: resolvedVariant,
                schemaVersion$: activeSchemaVersion,
                fields$: fields,
                availableResources$: availableResources,
                validationError$: settingsError,
                parameterDefs$: (settingsPlan?.parameterDefs as SkdSettingsParameterDef$[] | undefined) ?? params$.parameterDefs$,
                fixedFilters$: [...(settingsPlan?.fixedFilters ?? []), ...fixedFilters],
                initialSettings$: initialSettings,
                userSettingsCatalog$: userSettingsCatalog,
                userSettingsStorage$: userSettingsStorage$,
                userSettingsScope$: isChildFixedTab ? undefined : scope,
                userSettingsGeneration$: currentSettingsGeneration,
                serverSettingsGeneration$: serverGeneration,
                variantsStorage$: variantsStorage$,
                currentVariantMeta$: currentVariantMeta,
                inheritedParameters$: fixedParameters,
                lockedParameters$: lockedParameters,
                onSavedWire$: (wire, saved, nextGen) => {
                    currentSettingsGeneration = nextGen
                    pendingWireSettings = wire
                    pendingUserSettings = saved
                    quickFilterOverrides = {}
                    for (const it of wire.items) {
                        if (it.kind === "filter_item") {
                            quickFilterOverrides[it.user_setting_id] = {
                                userSettingId: it.user_setting_id,
                                kind: "filter_item",
                                use: it.use,
                                fieldIds: it.field_ids,
                                op: it.op,
                                value: it.value,
                            }
                        }
                    }
                    for (const key of Object.keys(quickParameters))
                        if (saved.parameters?.[key]?.raw !== quickParameters[key].raw) delete quickParameters[key]
                    currentParams = {...(fixedParameters ?? saved.parameters)}
                    pendingSettingsDirty = true
                    Controls$.update_$?.()
                    form$.Form$.update_$()
                    invalidateUI()
                },
                onResetGeneration$: nextGen => {
                    currentSettingsGeneration = nextGen
                },
                onReset$: () => {
                    quickParameters = {}
                    quickFilterOverrides = {}
                    quickAccessDirty = false
                    currentParams = {...fixedParameters}
                    pendingUserSettings = undefined
                    pendingWireSettings = undefined
                    pendingSettingsDirty = true
                    Controls$.update_$?.()
                    form$.Form$.update_$()
                    invalidateUI()
                },
                onVariantSaved$: savedVar => {
                    const opt: SkdVariantOption$ = {
                        name: savedVar.variantKey,
                        variantKey: savedVar.variantKey,
                        presentation: savedVar.presentation,
                        source: savedVar.source,
                        isShared: savedVar.isShared,
                        isOwner: savedVar.isOwner,
                        baseVariant: savedVar.baseVariant,
                    }
                    const existingIdx = activeVariants.findIndex(v => v.name === opt.name)
                    if (existingIdx >= 0) activeVariants[existingIdx] = opt
                    else activeVariants = [...activeVariants, opt]
                    currentVariant = opt.name
                    pendingUserSettings = undefined
                    pendingWireSettings = undefined
                    quickFilterOverrides = {}
                    pendingSettingsDirty = true
                    Controls$.update_$?.()
                    form$.Form$.update_$()
                    invalidateUI()
                },
                onVariantDeleted$: deletedKey => {
                    activeVariants = activeVariants.filter(v => v.name !== deletedKey)
                    currentVariant = activeVariants[0]?.name ?? "Default"
                    pendingUserSettings = undefined
                    pendingWireSettings = undefined
                    quickFilterOverrides = {}
                    pendingSettingsDirty = true
                    Controls$.update_$?.()
                    form$.Form$.update_$()
                    invalidateUI()
                },
            }, settingsFormClass$)
        }

        const handleReset = async () => {
            clearError()
            dismissActions()
            Reset$.enabled$ = false
            invalidateUI()
            try {
                const scope = buildStorageScope(currentVariant)
                if (!isChildFixedTab) {
                    if (scope) {
                        currentSettingsGeneration = await resetReportSettings$(userSettingsStorage$, scope, currentSettingsGeneration, client$)
                    } else {
                        await client$.settingsReset(activeReportCode, currentVariant)
                    }
                }
                quickAccessDirty = false
                pendingUserSettings = undefined
                pendingWireSettings = undefined
                quickParameters = {}
                quickFilterOverrides = {}
                currentParams = {...fixedParameters}
                pendingSettingsDirty = true
            } catch (err) {
                reportError(err)
            } finally {
                Reset$.enabled$ = true
                Controls$.update_$?.()
                form$.Form$.update_$()
                invalidateUI()
            }
        }

        const handlePrint = async () => {
            if (!activeDoc) return
            const cleanDoc = stripExportDetails$(activeDoc)
            try {
                await openPrintPreview$({
                    ...referenceWindow$(form$),
                    title$: cleanDoc.title || activeReportName,
                    sheets$: [{document: cleanDoc}],
                })
            } catch {
                await printDocuments([cleanDoc])
            }
        }

        const handleXlsx = async () => {
            if (!activeDoc) return
            try {
                const cleanDoc = stripExportDetails$(activeDoc)
                const bytes = await spreadsheetXlsx(cleanDoc)
                const safeName = (cleanDoc.title || activeReportCode).replace(/[\\/:*?"<>|]/g, "-")
                downloadFile(`${safeName}.xlsx`, bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            } catch (err) {
                reportError(err)
            }
        }

        const currentEffectiveSettingsSnapshot = (): SkdUserSettingsPayload$ => {
            const eff = (activePlan?.effectiveSettings ?? {}) as SkdUserSettingsPayload$
            return {
                ...eff,
                ...(pendingUserSettings ?? {}),
                parameters: {...eff.parameters, ...currentParams},
                ...(Object.keys(quickFilterOverrides).length > 0
                    ? {userSettingOverrides: Object.values(quickFilterOverrides)}
                    : {}),
            }
        }

        const executeChoice = async (
            action: SkdActionDetail$,
            choice: SkdActionChoice$,
            selectedCells?: readonly Cell[],
        ) => {
            clearError()
            pendingActionContext = null
            Controls$.update_$?.()
            invalidateUI()

            // SKB-09: Give configuration `on_detail_processing$` first chance with `standard_processing$ = true`
            if (hooks$.on_detail_processing$) {
                const detailCtx: SkdDetailProcessingContext$ = {
                    plan$: activePlan,
                    form$,
                    reportCode$: activeReportCode,
                    variantName$: currentVariant,
                    action$: action,
                    choice$: choice,
                    selectedCells$: selectedCells,
                    client$: client$,
                    resultId$: activeResultId,
                    standard_processing$: true,
                    openReportTab$: (target, opts) => openSkdReportTab$(form$, target, opts),
                }
                try {
                    await hooks$.on_detail_processing$(detailCtx)
                } catch (err) {
                    reportError(err)
                    return
                }
                if (!detailCtx.standard_processing$) return
            }

            if (choice.kind === "custom") return

            // Action 2: OpenValue
            if (choice.kind === "open_value" && choice.referenceGuid) {
                await openReferenceObject$(form$, choice.referenceGuid)
                return
            }

            // Actions 3, 4, 5, 6: Filter, Order, Group, ApplyAppearance (SKB-11)
            if (
                choice.kind === "filter" ||
                choice.kind === "order_asc" ||
                choice.kind === "order_desc" ||
                choice.kind === "group" ||
                choice.kind === "apply_appearance"
            ) {
                if (!choice.field) return
                try {
                    const outcome = applyDetailsProcessAction$({
                        action: choice.kind === "order_asc" || choice.kind === "order_desc" ? "order" : choice.kind,
                        field: choice.field,
                        values: choice.values,
                        orderDir: choice.kind === "order_asc" ? "asc" : choice.kind === "order_desc" ? "desc" : undefined,
                        currentSettings: currentEffectiveSettingsSnapshot(),
                        userSettingsCatalog: currentUserSettingsCatalog(),
                        fields: activePlan?.fields ?? [],
                    })
                    await persistAndExecuteDetailsSettings(outcome.nextSettings)
                } catch (err) {
                    reportError(err)
                }
                return
            }

            // Action 1: DrillDown -> opens a BRAND-NEW workspace report tab with FixedSettings (SKB-03 / SKM-16 #4)
            if (!action.skd_action$) return
            try {
                const childWindowId = createWindowId$("skdd")
                const res = await client$.drilldown({
                    actionToken: action.skd_action$,
                    sourceResultId: activeResultId ?? undefined,
                    targetKind: "same_report",
                    childWindowId,
                    ...(choice.kind === "drill_group" && choice.drillField
                        ? {drillField: choice.drillField, drillMode: "groups"}
                        : {drillMode: "details"}),
                })
                if (res.overflow) {
                    reportError(res.overflowMessage ?? "Drill-down result exceeds the report limit.")
                    return
                }
                const childPlan = res.plan ?? activePlan ?? buildFallbackPlan(activeReportCode, activeReportName, currentVariant)
                const childTitle = choice.kind === "drill_group" && choice.drillField
                    ? `${activeReportName} · ${choice.label.replace(/^Drill down by\s+/i, "")}`
                    : `${activeReportName} · Details`
                const childDoc = composeSpreadsheetDocument$(childPlan, res.stream ?? [], resolveComposeOptions(childTitle))
                const childLockedParams = [
                    ...(childPlan.lockedParameters ?? []),
                    ...Object.keys(res.appliedParameters ?? {}),
                ]
                await openSkdReportTab$(form$, reportClass$ ?? activeReportCode, {
                    title$: childTitle,
                    variantName$: res.variantName ?? currentVariant,
                    client$: client$.forWindow(childWindowId),
                    plan$: childPlan,
                    initialDocument$: childDoc,
                    initialResultId$: res.resultId ?? null,
                    drillResultId$: res.resultId ?? null,
                    fixedFilters$: res.appliedFilters ?? [],
                    fixedParameters$: res.appliedParameters,
                    lockedParameters$: [...new Set(childLockedParams)],
                    initialParameters$: res.appliedParameters,
                    autoExecute$: false,
                })
            } catch (err) {
                reportError(err)
            }
        }

        const dismissActions = () => {
            if (!pendingActionContext) return false
            pendingActionContext = null
            Controls$.update_$?.()
            invalidateUI()
            return true
        }
        form$.dismiss_popup_$ = dismissActions

        const handleDetail = (event: DetailEvent$, context = false): boolean => {
            const action = extractSkdActionDetail$(event.details$)
            if (!action || Generate$.enabled$ === false || (context && action.kind$ === "header")) return false
            event.standard_processing$ = false

            // Column header double-click -> immediate Order toggle (SKB-11)!
            if (action.kind$ === "header" && action.field$) {
                void (async () => {
                    try {
                        const outcome = applyDetailsProcessAction$({
                            action: "order",
                            field: action.field$!,
                            currentSettings: currentEffectiveSettingsSnapshot(),
                            userSettingsCatalog: currentUserSettingsCatalog(),
                            fields: activePlan?.fields ?? [],
                        })
                        await persistAndExecuteDetailsSettings(outcome.nextSettings)
                    } catch (err) {
                        reportError(err)
                    }
                })()
                return true
            }

            const additionalActions = hooks$.additional_detail_actions$
                ? hooks$.additional_detail_actions$({
                    form$,
                    reportCode$: activeReportCode,
                    variantName$: currentVariant,
                    action$: action,
                    plan$: activePlan,
                })
                : []
            const choices = buildActionChoices$(action, {
                selectedCells: event.selectedCells$,
                fields: activePlan?.fields ?? [],
                additionalActions,
            })
            if (!context && choices.length === 1 && !action.skd_action$) {
                void executeChoice(action, choices[0], event.selectedCells$)
                return true
            }
            if (choices.length === 0 || !event.menuAnchor$) return false
            closeAllPortals$()
            const anchor = event.menuAnchor$
            const resultId = activeResultId
            const selected = event.selectedCells$
            const menu: ReactNode = <ReportActionMenu key={++menuSequence}
                anchor={anchor} choices={choices} fields={activePlan?.fields ?? []}
                canDrill={!!action.skd_action$ && !action.localTerminal$}
                client={client$} reportCode={activeReportCode}
                dismiss={() => { if (pendingActionContext === menu) dismissActions() }}
                choose={choice => {
                    if (pendingActionContext !== menu) return
                    if (activeResultId !== resultId || !anchor.anchor$.isConnected || form$.lifetime_signal_$.aborted) {
                        dismissActions()
                        return
                    }
                    void executeChoice(action, choice, selected)
                }}/>
            pendingActionContext = menu
            Controls$.update_$?.()
            invalidateUI()
            return true
        }

        const handleVariantChange = (nextName: string, fromLink = false) => {
            currentVariant = nextName
            // A direct link must hydrate the target variant just like a fresh tab.
            // Only the interactive selector carries the user's current period across.
            paramsFromVariantSwitch = !fromLink && !fixedParameters
            if (fromLink) quickParameters = {...params$.initialParameters$}
            currentParams = fromLink ? {...quickParameters} : {...(fixedParameters ?? {...currentParams, ...quickParameters})}
            pendingUserSettings = undefined
            pendingWireSettings = undefined
            quickFilterOverrides = {}
            quickAccessDirty = false
            browserStorageHydrated = false
            pendingSettingsDirty = true
            pendingActionContext = null
            Controls$.update_$?.()
            form$.Form$.update_$()
            invalidateUI()
        }

        // Cleanup ALL server-side result instances for ONLY this tab's windowId on close
        form$.lifetime_signal_$.addEventListener("abort", () => {
            void client$.closeWindow(client$.windowId).catch(() => {})
        }, {once: true})

        Form$.auto_title$ = false
        Form$.title$ = activeReportName
        ;(params$ as {title$?: string}).title$ = activeReportName
        Sheet$.document$ = activeDoc
        Sheet$.on_detail_processing$ = handleDetail
        Sheet$.on_detail_context$ = event => handleDetail(event, true)
        // The interactive chart occupies the same cell as the SVG used by print and export.
        Sheet$.render_drawing$ = drawing => {
            const entry = activeCharts.get(drawing.id)
            if (!entry) return null
            return <SkdChartView$ chart={entry.chart} actions={entry.actions}
                onDatumClick={(datum, act, menuAnchor$) => {
                    if (!act) return
                    handleDetail({
                        menuAnchor$,
                        cell$: {c: 1, text: `${datum.pointLabel}: ${datum.numericValue}`},
                        details$: {
                            skd_action$: act.token,
                            kind$: act.kind,
                            resource$: act.resourceField ?? datum.valueField,
                            field$: datum.valueField,
                            localTerminal$: act.localTerminal === true,
                            drillFields$: Array.isArray(act.drillFields) ? act.drillFields : [],
                        },
                        standard_processing$: true,
                    })
                }}/>
        }
        if (acceptsRouteVariant) {
            form$.on_dispose_$(form$.on_route_parameters_$(route => {
                const variant = reportRouteVariant$(route.route_search_$)
                if (!variant || variant === currentVariant) return
                handleVariantChange(variant, true)
                void handleGenerate()
            }))
        }
        Print$.enabled$ = Boolean(activeDoc)
        Xlsx$.enabled$ = Boolean(activeDoc)

        if (params$.autoExecute$ && !activeDoc) {
            void handleGenerate()
        }

        return (
            <Form$>
                <Bar$ hide_all_actions$>
                    <Generate$ default_button$ command$={cmd$("Generate", handleGenerate)}/>
                    <Settings$ command$={cmd$("Settings", handleOpenSettings)}/>
                    <Reset$ command$={cmd$("Reset", handleReset)}/>
                    <Print$ command$={cmd$("Print", handlePrint)}/>
                    <Xlsx$ command$={cmd$("XLSX", handleXlsx)}/>
                </Bar$>
                <Controls$ content$={() => (
                    <ReportControlsBar
                        variants={activeVariants}
                        currentVariant={currentVariant}
                        onVariantChange={handleVariantChange}
                        quickItems={getQuickAccessItems$(currentUserSettingsCatalog())}
                        parameters={currentParams}
                        lockedParameters={lockedParameters}
                        quickFilterOverrides={quickFilterOverrides}
                        onParamChange={(name, value) => {
                            if (lockedParameters.includes(name)) return
                            pendingSettingsDirty = true
                            quickAccessDirty = true
                            quickParameters = {...quickParameters, [name]: value}
                            currentParams = {...currentParams, [name]: value}
                            form$.Form$.update_$()
                        }}
                        onQuickFilterChange={(item, override) => {
                            pendingSettingsDirty = true
                            quickAccessDirty = true
                            quickFilterOverrides = {...quickFilterOverrides, [item.userSettingId]: override}
                            form$.Form$.update_$()
                        }}
                        pendingSettingsNote={pendingSettingsDirty}
                        hasDocument={Boolean(activeDoc)}
                        fixedBadge={formatFixedBadge()}
                        actionMenu={pendingActionContext}
                    />
                )}/>
                <Message$ visible$={false}/>
                <Sheet$/>
            </Form$>
        )
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "SKD report"}),
    })
}

export {collectReportTemplates$, skdReportCode$, sys_ui_skd_report as default}

export function openSkdReport$(params$: SkdReportFormParams$) {
    return sys_ui_skd_report.open_$(params$)
}
