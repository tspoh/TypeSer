/**
 * SKD Report Settings Form (SKDI-09a, 09b, SKB-05, SKB-10, SKM-16 #1 & #5).
 *
 * Materialized `sys_ui_skd_settings extends md_form` supporting:
 * - Simple mode (`DataCompositionUserSettings`: `quick_access` + `normal` items only,
 *   read-only `leftValue` on individual `userSettingId` filter items, `inaccessible` hidden)
 * - Advanced mode (`DataCompositionSettings` tabs: Selection & Order, Parameters, Filter with
 *   all 20 `q_comparison` operators + AND/OR/NOT groups, Structure with inline pivot-axis
 *   validation, Conditional Appearance with full condition editor, Read-only Constraints)
 * - Pluggable `SkdUserSettingsStorage$` (defaults to `BrowserSkdUserSettingsStorage$` with
 *   strictly ID-only `SkdUserSettingsWire$` payload; identical contract for server adapter)
 * - Custom/shared variant CRUD (`Save variant as...`, `Save variant`, `Delete variant`)
 *   via `SkdVariantsStorage$` (`a_skd_report_variants`).
 *
 * SECURITY: Query text, `fixed_settings`, and `inaccessible` items are never editable or unlocked.
 */
import {useState, type ReactNode} from "react"
import {invalidateUI} from "src/platform/runtime/globals"
import {md_form, registerType, type Md_form} from "src/platform/metadata/metadata"
import {AppearancePanel} from "src/platform/query/list-options"
import {q_filter_items_group_type, q_sort_direction} from "src/platform/query/query-metadata"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {Decoration} from "src/platform/ui/field/decoration/Decoration"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {
    sys_ui_f_button,
    sys_ui_f_group_command_bar,
    sys_ui_f_group_page,
    sys_ui_f_group_pages,
    sys_ui_form_command,
} from "src/platform/ui/model/ui-items"
import type {SkdReportClient$, SkdUserSettingOverride$, SkdUserSettingsPayload$} from "./client"
import {SkdFieldTreePicker, isFieldExpandable$} from "./field-tree-picker"
import type {SkdConditionalAppearanceRule$} from "./output-processor"
import {
    SKD_COMPARISON_META$,
    encodeSkdUserSettingsWire$,
    getSimpleSettingsItems$,
} from "./settings-composer"
import {
    SKD_STANDARD_PERIOD_OPTIONS$,
    encodeStandardPeriodTypedValue$,
    parseStandardPeriodValue$,
    type SkdStandardPeriodVariant$,
} from "./standard-period"
import {
    ServerSkdVariantsStorage$,
    requireSettingsWrite$,
    resetReportSettings$,
    saveReportSettings$,
    type SkdReportSettingsParams$,
    type SkdVariantsStorage$,
} from "./settings-storage"
import type {
    SkdComparisonOp$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdReportSchemaParameterDto$,
    SkdScalarKind$,
    SkdSettingsViewMode$,
    SkdStructureNodePlan$,
    SkdTypedValue$,
    SkdUserSettingItem$,
    SkdUserSettingsWire$,
    SkdVariantRecord$,
} from "./types"

// ---------------------------------------------------------------------------
// Public Form Parameters & Filter/Comparison Mapping Helpers
// ---------------------------------------------------------------------------

export interface SkdSettingsParameterDef$ {
    paramId?: number
    name: string
    scalarKind: SkdScalarKind$
    required: boolean
    title?: string
    userSettingId?: string
    userSettingPresentation?: string
    viewMode?: SkdSettingsViewMode$
    useRestriction?: boolean
    availableValues?: { value: SkdTypedValue$; presentation?: string }[]
}

export interface SkdSettingsFormParams$ extends Sys_ui_form_parameters, SkdReportSettingsParams$ {
    reportName$: string
    fields$: SkdFieldDescriptor$[]
    availableResources$?: {name: string; title?: string; logicalId?: number}[]
    parameterDefs$?: SkdSettingsParameterDef$[]
    /** Read-only fixed filters enforced by the report schema/server (never editable!). */
    fixedFilters$?: SkdFilterExpr$[]
    inheritedParameters$?: Record<string, SkdTypedValue$>
    /** Parameter names locked by runtime FixedSettings (SKM-16 #4 — rendered read-only). */
    lockedParameters$?: readonly string[]
    initialSettings$?: SkdUserSettingsPayload$
    /** Safe DataCompositionUserSettings catalog (inaccessible items excluded). */
    userSettingsCatalog$?: SkdUserSettingItem$[]
    variantsStorage$?: SkdVariantsStorage$
    currentVariantMeta$?: SkdVariantRecord$
    initialMode$?: "simple" | "advanced"
    onSaved$?: (settings: SkdUserSettingsPayload$) => void
    onSavedWire$?: (wire: SkdUserSettingsWire$, payload: SkdUserSettingsPayload$, generation: number) => void
    onReset$?: () => void
    onResetGeneration$?: (generation: number) => void
    onVariantSaved$?: (variant: SkdVariantRecord$) => void
    onVariantDeleted$?: (variantKey: string) => void
}

function opsForKind$(kind: SkdScalarKind$): typeof SKD_COMPARISON_META$ {
    return SKD_COMPARISON_META$.filter(meta => !meta.textOnly || kind === "string")
}

function isListOp$(op: SkdComparisonOp$): boolean {
    return op === "in" || op === "not_in" || op === "in_list_by_hierarchy" || op === "not_in_list_by_hierarchy"
}

function isUnaryOp$(op: SkdComparisonOp$): boolean {
    return op === "is_null" || op === "is_not_null"
}

function parseTypedLiteral(raw: string, kind: SkdScalarKind$): SkdTypedValue$ {
    if (kind === "boolean") return {kind: "boolean", raw: raw === "true" || raw === "1"}
    if (kind === "integer") {
        const n = Number(raw)
        return raw.trim() && Number.isFinite(n) ? {kind: "integer", raw: Math.trunc(n)} : {kind: "null", raw: null}
    }
    if (kind === "decimal") {
        return raw.trim() ? {kind: "decimal", raw: raw.trim()} : {kind: "null", raw: null}
    }
    if (kind === "date") return raw.trim() ? {kind: "date", raw: raw.trim()} : {kind: "null", raw: null}
    if (kind === "timestamp") return raw.trim() ? {kind: "timestamp", raw: raw.trim()} : {kind: "null", raw: null}
    if (kind === "ref") return raw.trim() ? {kind: "ref", raw: raw.trim()} : {kind: "null", raw: null}
    return {kind: "string", raw}
}

function parseTypedList(raw: string, kind: SkdScalarKind$): SkdTypedValue$[] {
    if (!raw.trim()) return []
    return raw.split(",").map(part => parseTypedLiteral(part.trim(), kind))
}

function formatFilterValueInput$(value: SkdTypedValue$ | SkdTypedValue$[] | undefined, list: boolean): string {
    if (Array.isArray(value)) {
        return value.map(v => (v?.raw == null ? "" : String(v.raw))).join(", ")
    }
    if (list && value?.raw != null) return String(value.raw)
    return value?.raw == null ? "" : String(value.raw)
}

function cmd$(title$: string, action$: () => unknown) {
    return sys_ui_form_command.adjust_value$({title$, action$})
}

function formatFilterSummary(expr: SkdFilterExpr$): string {
    if (expr.kind === "group") {
        const label = expr.logic === "or"
            ? String(q_filter_items_group_type.or_group$)
            : expr.logic === "not"
                ? String(q_filter_items_group_type.not_group$)
                : String(q_filter_items_group_type.and_group$)
        return `${label}(${expr.items.map(formatFilterSummary).join(", ")})`
    }
    const rhs = expr.rightField
        ? expr.rightField
        : expr.paramName
            ? `&${expr.paramName}`
            : Array.isArray(expr.value)
                ? `[${expr.value.map(v => String(v.raw ?? "")).join(", ")}]`
                : String(expr.value?.raw ?? "")
    return `${expr.field} ${expr.op}${isUnaryOp$(expr.op) ? "" : ` ${rhs}`}`
}

// ---------------------------------------------------------------------------
// React Draft State & Tab Panels
// ---------------------------------------------------------------------------

interface SettingsDraftState$ {
    selection: string[]
    order: {field: string; dir: "asc" | "desc"}[]
    parameters: Record<string, SkdTypedValue$>
    filter: (SkdFilterExpr$ & {groupField?: string})[]
    groupFields: string[]
    groupTypes: Record<string, "items" | "hierarchy" | "hierarchy_only">
    detailMode: "records" | "aggregated"
    includeDetails: boolean
    showGrandTotal: boolean
    totalsPlacement: "begin" | "end" | "none"
    pivotRowField: string
    pivotColField: string
    resources: string[]
    appearance: SkdConditionalAppearanceRule$[]
    userSettingOverrides: Record<string, SkdUserSettingOverride$>
}

function buildInitialDraft(params: SkdSettingsFormParams$): SettingsDraftState$ {
    const init = params.initialSettings$ ?? {}
    const publicFields = params.fields$.filter(f => !f.isHiddenKey)
    const defaultResources = params.availableResources$?.map(r => r.name) ?? []
    const firstStruct = init.structure?.[0]
    const extractedGroups = Array.isArray(init.groupFields)
        ? [...init.groupFields]
        : firstStruct?.kind === "group" ? [...firstStruct.groupFields] : []
    const pivotNode = init.structure?.find(n => n.kind === "table")

    const overrides: Record<string, SkdUserSettingOverride$> = {}
    for (const item of params.userSettingsCatalog$ ?? []) {
        if (item.kind === "parameter" && item.paramName) {
            const rawVal = init.parameters?.[item.paramName] ?? (Array.isArray(item.value) ? undefined : item.value)
            const val = rawVal ?? undefined
            overrides[item.userSettingId] = {
                userSettingId: item.userSettingId,
                kind: "parameter",
                use: val != null && val.kind !== "null",
                ...(val != null ? {value: val} : {}),
            }
        } else if (item.kind === "filter_item") {
            const matchInFilter = (init.filter ?? []).find(
                (f): f is Extract<SkdFilterExpr$, {kind: "cond"}> => f.kind === "cond" && f.userSettingId === item.userSettingId,
            )
            overrides[item.userSettingId] = {
                userSettingId: item.userSettingId,
                kind: "filter_item",
                use: matchInFilter ? matchInFilter.use !== false : item.use,
                fieldIds: item.fieldIds,
                op: matchInFilter?.op ?? item.op ?? "eq",
                value: matchInFilter?.value ?? item.value,
            }
        }
    }
    for (const ov of init.userSettingOverrides ?? []) {
        overrides[ov.userSettingId] = {...overrides[ov.userSettingId], ...ov}
    }

    return {
        selection: init.selection ? [...init.selection] : publicFields.filter(f => f.restrictions?.field !== false).map(f => f.dataPath),
        order: init.order ? init.order.map(o => ({...o})) : [],
        parameters: init.parameters ? {...init.parameters} : {},
        filter: [
            ...structuredClone(init.filter ?? []),
            ...(init.groupFilters ?? []).map(g => ({...g, kind: "cond" as const})),
        ],
        groupFields: extractedGroups,
        groupTypes: init.groupTypes && typeof init.groupTypes === "object" ? {...init.groupTypes} : {},
        detailMode: init.detailMode ?? firstStruct?.detailMode ?? "aggregated",
        includeDetails: init.includeDetails ?? (init.detailMode !== "aggregated"),
        showGrandTotal: init.showGrandTotal ?? true,
        totalsPlacement: init.totalsPlacement ?? "begin",
        pivotRowField: init.pivot?.rowField ?? pivotNode?.rows?.[0]?.groupFields?.[0] ?? "",
        pivotColField: init.pivot?.colField ?? pivotNode?.columns?.[0]?.groupFields?.[0] ?? "",
        resources: init.resources ? [...init.resources] : defaultResources,
        appearance: Array.isArray(init.appearance) ? structuredClone(init.appearance as SkdConditionalAppearanceRule$[]) : [],
        userSettingOverrides: overrides,
    }
}

function draftToPayload(draft: SettingsDraftState$, catalog: readonly SkdUserSettingItem$[] = []): SkdUserSettingsPayload$ {
    const structure: SkdStructureNodePlan$[] = []
    if (draft.pivotRowField && draft.pivotColField) {
        structure.push({
            id: "pivot_1",
            name: "Pivot",
            kind: "table",
            groupFields: [],
            detailMode: draft.detailMode,
            selection: draft.selection,
            autoSelection: false,
            order: draft.order,
            autoOrder: false,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: "end",
            rows: [{
                id: "pivot_row_1",
                name: "Rows",
                kind: "group",
                groupFields: [draft.pivotRowField],
                detailMode: "aggregated",
                selection: [draft.pivotRowField],
                autoSelection: false,
                order: [{field: draft.pivotRowField, dir: "asc"}],
                autoOrder: false,
                recordsFilter: [],
                groupFilter: [],
                totalsPlacement: "end",
            }],
            columns: [{
                id: "pivot_col_1",
                name: "Columns",
                kind: "group",
                groupFields: [draft.pivotColField],
                detailMode: "aggregated",
                selection: [draft.pivotColField],
                autoSelection: false,
                order: [{field: draft.pivotColField, dir: "asc"}],
                autoOrder: false,
                recordsFilter: [],
                groupFilter: [],
                totalsPlacement: "end",
            }],
        })
    } else if (draft.groupFields.length > 0) {
        let leaf: SkdStructureNodePlan$ = {
            id: "details_1",
            name: "Details",
            kind: "details",
            groupFields: [],
            detailMode: draft.detailMode,
            selection: draft.selection,
            autoSelection: false,
            order: draft.order,
            autoOrder: false,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: "end",
        }
        for (let i = draft.groupFields.length - 1; i >= 0; i--) {
            const gf = draft.groupFields[i]
            const gt = draft.groupTypes[gf]
            leaf = {
                id: `grp_${i + 1}`,
                name: `${gf}Group`,
                kind: "group",
                groupFields: [gf],
                ...(gt && gt !== "items" ? {groupType: gt} : {}),
                detailMode: draft.detailMode,
                selection: [gf, ...draft.resources],
                autoSelection: false,
                order: [{field: gf, dir: "asc"}],
                autoOrder: false,
                recordsFilter: [],
                groupFilter: [],
                totalsPlacement: "end",
                children: [leaf],
            }
        }
        structure.push(leaf)
    } else {
        structure.push({
            id: "details_1",
            name: "Details",
            kind: "details",
            groupFields: [],
            detailMode: draft.detailMode,
            selection: draft.selection,
            autoSelection: false,
            order: draft.order,
            autoOrder: false,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: "end",
        })
    }

    const overridesList: SkdUserSettingOverride$[] = []
    for (const item of catalog) {
        if (item.viewMode === "inaccessible") continue
        const ov = draft.userSettingOverrides[item.userSettingId]
        if (item.kind === "parameter" && item.paramName) {
            const val = draft.parameters[item.paramName]
            if (val != null || ov) {
                overridesList.push({
                    userSettingId: item.userSettingId,
                    kind: "parameter",
                    use: val != null && val.kind !== "null",
                    ...(val != null ? {value: val} : {}),
                })
            }
        } else if (item.kind === "filter_item" && ov) {
            overridesList.push({
                userSettingId: item.userSettingId,
                kind: "filter_item",
                use: ov.use !== false,
                fieldIds: item.fieldIds,
                op: ov.op ?? item.op ?? "eq",
                ...(ov.value !== undefined ? {value: ov.value} : {}),
            })
        }
    }

    return {
        selection: draft.selection,
        order: draft.order,
        parameters: draft.parameters,
        filter: draft.filter.filter(f => !f.groupField),
        groupFilters: draft.filter.flatMap(f => f.kind === "cond" && f.groupField
            ? [{groupField: f.groupField, field: f.field, op: f.op, value: f.value, use: f.use}] : []),
        groupFields: draft.groupFields,
        ...(Object.keys(draft.groupTypes).length > 0 ? {groupTypes: draft.groupTypes} : {}),
        structure,
        detailMode: draft.detailMode,
        includeDetails: !draft.pivotRowField && !draft.groupFields.length ? draft.detailMode === "records" : draft.includeDetails,
        showGrandTotal: draft.showGrandTotal,
        totalsPlacement: draft.totalsPlacement,
        pivot: draft.pivotRowField && draft.pivotColField
            ? {rowField: draft.pivotRowField, colField: draft.pivotColField}
            : null,
        resources: draft.resources,
        appearance: draft.appearance,
        ...(overridesList.length > 0 ? {userSettingOverrides: overridesList} : {}),
    }
}

// ---------------------------------------------------------------------------
// Simple Mode Panel (DataCompositionUserSettings: quick_access + normal ONLY)
// ---------------------------------------------------------------------------

function SimpleUserSettingsPanel({
    catalog,
    inherited,
    lockedParameters,
    draft,
    update,
}: {
    catalog: readonly SkdUserSettingItem$[]
    inherited?: Record<string, SkdTypedValue$>
    lockedParameters?: readonly string[]
    draft: SettingsDraftState$
    update: (patch: Partial<SettingsDraftState$>) => void
}): ReactNode {
    const [, setTick] = useState(0)
    const simpleItems = getSimpleSettingsItems$(catalog)

    if (simpleItems.length === 0) {
        return (
            <div style={{padding: "0.75rem"}}>
                <p style={{margin: 0}}>No simple user settings are configured for this variant. Switch to Advanced to configure columns, filters, and structure.</p>
            </div>
        )
    }

    const updateFilterOverride = (item: SkdUserSettingItem$, patch: Partial<SkdUserSettingOverride$>) => {
        const cur = draft.userSettingOverrides[item.userSettingId] ?? {
            userSettingId: item.userSettingId,
            kind: "filter_item" as const,
            use: item.use,
            fieldIds: item.fieldIds,
            op: item.op ?? "eq",
            value: item.value,
        }
        const nextOv: SkdUserSettingOverride$ = {...cur, ...patch, fieldIds: item.fieldIds}
        const nextOverrides = {...draft.userSettingOverrides, [item.userSettingId]: nextOv}
        // Keep draft.filter synchronized so switching Simple <-> Advanced never diverges.
        const nextFilter = [...draft.filter]
        const idx = nextFilter.findIndex(f => f.kind === "cond" && f.userSettingId === item.userSettingId)
        if (idx >= 0) {
            const existing = nextFilter[idx] as Extract<SkdFilterExpr$, {kind: "cond"}>
            nextFilter[idx] = {
                ...existing,
                use: nextOv.use !== false,
                op: nextOv.op ?? existing.op,
                value: nextOv.value,
            }
        }
        update({userSettingOverrides: nextOverrides, filter: nextFilter})
        setTick(t => t + 1)
    }

    return (
        <div data-testid="skd-simple-settings" style={{display: "grid", gap: "0.65rem", padding: "0.75rem"}}>
            {simpleItems.map(item => {
                if (item.kind === "parameter" && item.paramName) {
                    const paramName = item.paramName
                    const kind = item.scalarKind ?? "string"
                    const isLocked = Boolean(inherited) || Boolean(lockedParameters?.includes(paramName))
                    const current = inherited?.[paramName] ?? draft.parameters[paramName]
                    return (
                        <label key={item.userSettingId} style={{display: "flex", alignItems: "center", gap: "0.6rem"}}>
                            <span style={{minWidth: "11rem", fontWeight: 500}}>
                                {item.presentation}{item.required ? " *" : ""}{isLocked ? " (fixed)" : ""}
                            </span>
                            <SkdParameterEditor$
                                label={item.presentation}
                                scalarKind={kind}
                                value={current}
                                required={item.required}
                                isLocked={isLocked}
                                availableValues={item.availableValues}
                                onChange={typed => {
                                    const nextParams = {...draft.parameters, [paramName]: typed}
                                    const nextOverrides = {
                                        ...draft.userSettingOverrides,
                                        [item.userSettingId]: {
                                            userSettingId: item.userSettingId,
                                            kind: "parameter" as const,
                                            use: typed.kind !== "null",
                                            value: typed,
                                        },
                                    }
                                    update({parameters: nextParams, userSettingOverrides: nextOverrides})
                                    setTick(t => t + 1)
                                }}
                            />
                        </label>
                    )
                }

                if (item.kind === "filter_item") {
                    const ov = draft.userSettingOverrides[item.userSettingId]
                    const use = ov ? ov.use !== false : item.use
                    const op = (ov?.op ?? item.op ?? "eq") as SkdComparisonOp$
                    const val = ov ? ov.value : item.value
                    const kind = item.scalarKind ?? "string"
                    const listOp = isListOp$(op)
                    const unary = isUnaryOp$(op)
                    return (
                        <div
                            key={item.userSettingId}
                            data-user-setting-id={item.userSettingId}
                            style={{display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap"}}
                        >
                            <input
                                type="checkbox"
                                aria-label={`Use ${item.presentation}`}
                                checked={use}
                                onChange={e => updateFilterOverride(item, {use: e.currentTarget.checked})}
                            />
                            {/* Read-only leftValue: individual UserSettings filter items NEVER expose an editable left field! */}
                            <span
                                data-testid="skd-readonly-left-value"
                                data-readonly-left="true"
                                style={{minWidth: "9rem", fontWeight: 500}}
                            >
                                {item.presentation}
                            </span>
                            <select
                                aria-label={`Operator for ${item.presentation}`}
                                value={op}
                                onChange={e => {
                                    const nextOp = e.currentTarget.value as SkdComparisonOp$
                                    const curText = formatFilterValueInput$(val, listOp)
                                    const nextVal = isUnaryOp$(nextOp)
                                        ? undefined
                                        : isListOp$(nextOp)
                                            ? parseTypedList(curText, kind)
                                            : parseTypedLiteral(curText, kind)
                                    updateFilterOverride(item, {op: nextOp, value: nextVal})
                                }}
                            >
                                {opsForKind$(kind).map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                            </select>
                            {!unary && (
                                <input
                                    aria-label={`Value for ${item.presentation}`}
                                    type={!listOp && kind === "date" ? "date" : "text"}
                                    placeholder={listOp ? "Comma-separated values" : undefined}
                                    value={formatFilterValueInput$(val, listOp)}
                                    onChange={e => {
                                        const nextVal = listOp
                                            ? parseTypedList(e.currentTarget.value, kind)
                                            : parseTypedLiteral(e.currentTarget.value, kind)
                                        updateFilterOverride(item, {value: nextVal})
                                    }}
                                />
                            )}
                        </div>
                    )
                }

                return (
                    <div key={item.userSettingId} style={{fontSize: "0.9em"}}>
                        <strong>{item.presentation}</strong>
                    </div>
                )
            })}
        </div>
    )
}

// ---------------------------------------------------------------------------
// Reusable Recursive Filter Expression Editor (FilterPanel + AppearanceRulesPanel)
// ---------------------------------------------------------------------------

function FilterExprListEditor({
    items,
    fields,
    allFields,
    groupLevels,
    allowScope,
    addCondLabel = "Add condition",
    addGroupLabel = "Add group",
    onChange,
}: {
    items: (SkdFilterExpr$ & {groupField?: string})[]
    fields: readonly SkdFieldDescriptor$[]
    allFields: readonly SkdFieldDescriptor$[]
    groupLevels?: readonly string[]
    allowScope?: boolean
    addCondLabel?: string
    addGroupLabel?: string
    onChange: (next: (SkdFilterExpr$ & {groupField?: string})[]) => void
}): ReactNode {
    const renderNode = (expr: SkdFilterExpr$ & {groupField?: string}, idx: number, list: (SkdFilterExpr$ & {groupField?: string})[], setList: (n: (SkdFilterExpr$ & {groupField?: string})[]) => void, depth: number): ReactNode => {
        if (expr.kind === "group") {
            return (
                <div
                    key={idx}
                    style={{
                        border: "1px solid #cbd5e1",
                        borderRadius: "4px",
                        padding: "0.45rem 0.6rem",
                        marginBottom: "0.45rem",
                        marginInlineStart: depth > 0 ? "1rem" : 0,
                    }}
                >
                    <div style={{display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.35rem"}}>
                        <input
                            type="checkbox"
                            aria-label="Use filter group"
                            checked={expr.use !== false}
                            onChange={e => {
                                const next = [...list]
                                next[idx] = {...expr, use: e.currentTarget.checked}
                                setList(next)
                            }}
                        />
                        <select
                            aria-label="Filter group logic"
                            value={expr.logic}
                            onChange={e => {
                                const next = [...list]
                                next[idx] = {...expr, logic: e.currentTarget.value as "and" | "or" | "not"}
                                setList(next)
                            }}
                        >
                            <option value="and">AND ({String(q_filter_items_group_type.and_group$)})</option>
                            <option value="or">OR ({String(q_filter_items_group_type.or_group$)})</option>
                            <option value="not">NOT ({String(q_filter_items_group_type.not_group$)})</option>
                        </select>
                        <button
                            type="button"
                            disabled={fields.length === 0}
                            onClick={() => {
                                const next = [...list]
                                next[idx] = {
                                    ...expr,
                                    items: [...expr.items, {
                                        kind: "cond",
                                        field: fields[0].dataPath,
                                        op: "eq",
                                        use: true,
                                        value: parseTypedLiteral("", fields[0].scalarKind),
                                    }],
                                }
                                setList(next)
                            }}
                        >
                            + Condition
                        </button>
                        <button type="button" onClick={() => setList(list.filter((_, i) => i !== idx))}>
                            Remove group
                        </button>
                    </div>
                    {expr.items.map((child, ci) =>
                        renderNode(child, ci, expr.items, updatedChildren => {
                            const next = [...list]
                            next[idx] = {...expr, items: updatedChildren}
                            setList(next)
                        }, depth + 1),
                    )}
                </div>
            )
        }

        const fieldMeta = fields.find(f => f.dataPath === expr.field) ?? allFields.find(f => f.dataPath === expr.field)
        const kind = fieldMeta?.scalarKind ?? "string"
        const listOp = isListOp$(expr.op)
        const unary = isUnaryOp$(expr.op)
        const valueStr = formatFilterValueInput$(expr.value, listOp)
        const ops = opsForKind$(kind)

        return (
            <div key={idx} style={{display: "flex", gap: "0.5rem", marginBottom: "0.4rem", alignItems: "center", flexWrap: "wrap"}}>
                <input
                    type="checkbox"
                    aria-label="Use filter condition"
                    checked={expr.use !== false}
                    onChange={e => {
                        const next = [...list]
                        next[idx] = {...expr, use: e.currentTarget.checked}
                        setList(next)
                    }}
                />
                {allowScope && groupLevels && (
                    <select
                        aria-label="Filter scope"
                        value={expr.groupField ?? ""}
                        onChange={e => {
                            const next = [...list]
                            next[idx] = {...expr, groupField: e.currentTarget.value || undefined}
                            setList(next)
                        }}
                    >
                        <option value="">Records</option>
                        {expr.groupField && !groupLevels.includes(expr.groupField) && (
                            <option value={expr.groupField}>
                                Unavailable group · {allFields.find(f => f.dataPath === expr.groupField)?.title ?? expr.groupField}
                            </option>
                        )}
                        {groupLevels.map(g => (
                            <option key={g} value={g}>
                                Group · {allFields.find(f => f.dataPath === g)?.title ?? g}
                            </option>
                        ))}
                    </select>
                )}
                <select
                    aria-label="Filter field"
                    value={expr.field}
                    onChange={e => {
                        const next = [...list]
                        const field = e.currentTarget.value
                        const nextKind = fields.find(f => f.dataPath === field)?.scalarKind ?? "string"
                        next[idx] = {
                            ...expr,
                            field,
                            value: unary ? undefined : listOp ? parseTypedList(valueStr, nextKind) : parseTypedLiteral(valueStr, nextKind),
                        }
                        setList(next)
                    }}
                >
                    {!fields.some(f => f.dataPath === expr.field) && <option value={expr.field}>{expr.field}</option>}
                    {fields.map(f => <option key={f.dataPath} value={f.dataPath}>{f.title}</option>)}
                </select>
                <select
                    aria-label="Comparison operator"
                    value={expr.op}
                    onChange={e => {
                        const next = [...list]
                        const nextOp = e.currentTarget.value as SkdComparisonOp$
                        const nextVal = isUnaryOp$(nextOp)
                            ? undefined
                            : isListOp$(nextOp)
                                ? parseTypedList(valueStr, kind)
                                : parseTypedLiteral(valueStr, kind)
                        next[idx] = {...expr, op: nextOp, value: nextVal}
                        setList(next)
                    }}
                >
                    {ops.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                </select>
                {!unary && (
                    <input
                        aria-label="Filter value"
                        type={!listOp && kind === "date" ? "date" : "text"}
                        placeholder={listOp ? "Comma-separated values" : undefined}
                        value={valueStr}
                        onChange={e => {
                            const next = [...list]
                            next[idx] = {
                                ...expr,
                                value: listOp ? parseTypedList(e.currentTarget.value, kind) : parseTypedLiteral(e.currentTarget.value, kind),
                            }
                            setList(next)
                        }}
                    />
                )}
                <button type="button" onClick={() => setList(list.filter((_, i) => i !== idx))}>
                    Remove
                </button>
            </div>
        )
    }

    return (
        <div>
            {items.map((expr, idx) => renderNode(expr, idx, items, onChange, 0))}
            <div style={{display: "flex", gap: "0.5rem", marginTop: "0.35rem"}}>
                <button
                    type="button"
                    disabled={fields.length === 0}
                    onClick={() => onChange([...items, {
                        kind: "cond",
                        field: fields[0].dataPath,
                        op: "eq",
                        use: true,
                        value: parseTypedLiteral("", fields[0].scalarKind),
                    }])}
                >
                    {addCondLabel}
                </button>
                <button
                    type="button"
                    disabled={fields.length === 0}
                    onClick={() => onChange([...items, {
                        kind: "group",
                        logic: "or",
                        use: true,
                        items: [{
                            kind: "cond",
                            field: fields[0].dataPath,
                            op: "eq",
                            use: true,
                            value: parseTypedLiteral("", fields[0].scalarKind),
                        }],
                    }])}
                >
                    {addGroupLabel}
                </button>
            </div>
        </div>
    )
}

// ---------------------------------------------------------------------------
// Individual Advanced Settings Editor Components
// ---------------------------------------------------------------------------

function SelectionOrderPanel({
    client,
    reportCode,
    fields,
    onRegisterFields,
    draft,
    update,
}: {
    client: SkdReportClient$
    reportCode: string
    fields: readonly SkdFieldDescriptor$[]
    onRegisterFields: (kids: readonly SkdFieldDescriptor$[]) => void
    draft: SettingsDraftState$
    update: (patch: Partial<SettingsDraftState$>) => void
}): ReactNode {
    const [, setTick] = useState(0)
    const [showOrderTree, setShowOrderTree] = useState(false)
    const bump = (patch: Partial<SettingsDraftState$>) => {
        update(patch)
        setTick(t => t + 1)
    }
    const selectable = fields.filter(f => !f.isHiddenKey && f.restrictions?.field !== false)
    const orderable = fields.filter(f => !f.isHiddenKey && f.restrictions?.order !== false)
    const hasExpandable = fields.some(f => !f.isHiddenKey && isFieldExpandable$(f))

    return (
        <div style={{display: "grid", gap: "1rem", padding: "0.75rem"}}>
            <fieldset>
                <legend>Selected columns</legend>
                {draft.selection.filter(key => !selectable.some(f => f.dataPath === key)).map((key, i) => (
                    <button key={i} type="button" onClick={() => bump({selection: draft.selection.filter(s => s !== key)})}>
                        Remove unavailable field {key}
                    </button>
                ))}
                {hasExpandable ? (
                    <div style={{display: "grid", gap: "0.4rem"}}>
                        <SkdFieldTreePicker
                            client={client}
                            reportCode={reportCode}
                            rootFields={fields}
                            selectedPaths={draft.selection}
                            mode="multi"
                            filterPredicate={f => !f.isHiddenKey && f.restrictions?.field !== false}
                            onRegisterFields={kids => {
                                onRegisterFields(kids)
                                setTick(t => t + 1)
                            }}
                            onTogglePath={(field, checked) => {
                                const next = checked
                                    ? (draft.selection.includes(field.dataPath) ? draft.selection : [...draft.selection, field.dataPath])
                                    : draft.selection.filter(s => s !== field.dataPath)
                                bump({selection: next})
                            }}
                        />
                        {draft.selection.filter(p => p.includes(".")).length > 0 && (
                            <div style={{fontSize: "0.85em", color: "#475569"}}>
                                Active nested columns:{" "}
                                {draft.selection.filter(p => p.includes(".")).map(p => {
                                    const desc = fields.find(f => f.dataPath === p)
                                    return (
                                        <span key={p} style={{marginInlineEnd: "0.5rem"}}>
                                            {desc?.title ?? p}{" "}
                                            <button type="button" onClick={() => bump({selection: draft.selection.filter(s => s !== p)})}>×</button>
                                        </span>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                ) : (
                    <div style={{display: "flex", flexWrap: "wrap", gap: "0.75rem"}}>
                        {selectable.map(f => {
                            const checked = draft.selection.includes(f.dataPath)
                            return (
                                <label key={f.dataPath} style={{display: "flex", alignItems: "center", gap: "0.3rem"}}>
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={e => {
                                            const next = e.currentTarget.checked
                                                ? [...draft.selection, f.dataPath]
                                                : draft.selection.filter(s => s !== f.dataPath)
                                            bump({selection: next})
                                        }}
                                    />
                                    {f.title}
                                </label>
                            )
                        })}
                    </div>
                )}
            </fieldset>
            <fieldset>
                <legend>Order</legend>
                {draft.order.map((item, idx) => (
                    <div key={idx} style={{display: "flex", gap: "0.5rem", marginBottom: "0.35rem"}}>
                        <select
                            aria-label="Order field"
                            value={item.field}
                            onChange={e => {
                                const next = [...draft.order]
                                next[idx] = {...item, field: e.currentTarget.value}
                                bump({order: next})
                            }}
                        >
                            {!orderable.some(f => f.dataPath === item.field) &&
                                <option value={item.field} disabled>Unavailable · {item.field}</option>}
                            {orderable.map(f => <option key={f.dataPath} value={f.dataPath}>{f.title}</option>)}
                        </select>
                        <select
                            aria-label="Sort direction"
                            value={item.dir}
                            onChange={e => {
                                const next = [...draft.order]
                                next[idx] = {...item, dir: e.currentTarget.value as "asc" | "desc"}
                                bump({order: next})
                            }}
                        >
                            {item.dir !== "asc" && item.dir !== "desc" && <option disabled value={item.dir}>Invalid · {item.dir}</option>}
                            <option value="asc">{String(q_sort_direction.asc$)}</option>
                            <option value="desc">{String(q_sort_direction.desc$)}</option>
                        </select>
                        <button type="button" onClick={() => bump({order: draft.order.filter((_, i) => i !== idx)})}>
                            Remove
                        </button>
                    </div>
                ))}
                <div style={{display: "flex", gap: "0.5rem", flexWrap: "wrap"}}>
                    <button
                        type="button"
                        disabled={orderable.length === 0}
                        onClick={() => bump({order: [...draft.order, {field: orderable[0].dataPath, dir: "asc"}]})}
                    >
                        Add sort field
                    </button>
                    {hasExpandable && (
                        <button type="button" data-testid="skd-order-tree-btn" onClick={() => setShowOrderTree(v => !v)}>
                            {showOrderTree ? "Hide field tree" : "Pick nested sort field…"}
                        </button>
                    )}
                </div>
                {showOrderTree && (
                    <div style={{marginTop: "0.5rem", padding: "0.45rem", border: "1px solid #cbd5e1", borderRadius: "4px"}}>
                        <SkdFieldTreePicker
                            client={client}
                            reportCode={reportCode}
                            rootFields={fields}
                            mode="pick"
                            filterPredicate={f => !f.isHiddenKey && f.restrictions?.order !== false}
                            onRegisterFields={kids => {
                                onRegisterFields(kids)
                                setTick(t => t + 1)
                            }}
                            onPickField={field => {
                                onRegisterFields([field])
                                bump({order: [...draft.order, {field: field.dataPath, dir: "asc"}]})
                                setShowOrderTree(false)
                            }}
                        />
                    </div>
                )}
            </fieldset>
        </div>
    )
}

// datetime-local rejects PostgreSQL microseconds. The inherited period
// is display-only. Keep the typed parameter intact for the next request.
export function parameterInputProps$(kind: SkdScalarKind$, value: SkdTypedValue$ | undefined, readOnly: boolean) {
    const stored = value?.raw == null ? "" : String(value.raw)
    // A local timestamp supplied as a date denotes midnight. Format only the
    // input, so saving an untouched legacy value does not change its precision.
    const raw = kind === "timestamp" && /^\d{4}-\d{2}-\d{2}$/.test(stored) ? stored + "T00:00" : stored
    if (kind === "timestamp" && (readOnly || /[.]\d{4,}$/.test(raw))) {
        return {readOnly, type: "text", value: readOnly ? raw.replace("T", " ") : raw, size: raw.length + 2}
    }
    const type = kind === "date" ? "date" : kind === "timestamp" ? "datetime-local" : "text"
    return {readOnly, type, value: kind === "date" ? raw.slice(0, 10) : raw}
}

// Unified parameter editor supporting standard_period, availableValues, and scalar inputs (SKB-12).
export function SkdParameterEditor$({
    label,
    scalarKind,
    value,
    required,
    isLocked,
    availableValues,
    onChange,
}: {
    label: string
    scalarKind: SkdScalarKind$
    value: SkdTypedValue$ | undefined
    required?: boolean
    isLocked: boolean
    availableValues?: readonly { value: SkdTypedValue$; presentation?: string }[]
    onChange: (next: SkdTypedValue$) => void
}): ReactNode {
    if (scalarKind === "standard_period") {
        const parsed = parseStandardPeriodValue$(value) ?? {variant: "custom" as SkdStandardPeriodVariant$, startDate: null, endDate: null}
        return (
            <span style={{display: "inline-flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap"}}>
                <select
                    aria-label={label}
                    data-testid="skd-standard-period-select"
                    data-locked-parameter={isLocked ? "true" : undefined}
                    disabled={isLocked}
                    value={parsed.variant}
                    onChange={e => {
                        if (isLocked) return
                        const nextVariant = e.currentTarget.value as SkdStandardPeriodVariant$
                        onChange(encodeStandardPeriodTypedValue$({
                            variant: nextVariant,
                            startDate: nextVariant === "custom" ? (parsed.startDate ?? null) : null,
                            endDate: nextVariant === "custom" ? (parsed.endDate ?? null) : null,
                        }))
                    }}
                >
                    {SKD_STANDARD_PERIOD_OPTIONS$.map(opt => (
                        <option key={opt.variant} value={opt.variant}>{opt.label}</option>
                    ))}
                </select>
                {parsed.variant === "custom" && (
                    <>
                        <input
                            aria-label={`${label} start`}
                            data-testid="skd-standard-period-start"
                            type="date"
                            disabled={isLocked}
                            readOnly={isLocked}
                            value={parsed.startDate ?? ""}
                            onChange={e => {
                                if (isLocked) return
                                onChange(encodeStandardPeriodTypedValue$({
                                    variant: "custom",
                                    startDate: e.currentTarget.value || null,
                                    endDate: parsed.endDate ?? null,
                                }))
                            }}
                        />
                        <span>–</span>
                        <input
                            aria-label={`${label} end`}
                            data-testid="skd-standard-period-end"
                            type="date"
                            disabled={isLocked}
                            readOnly={isLocked}
                            value={parsed.endDate ?? ""}
                            onChange={e => {
                                if (isLocked) return
                                onChange(encodeStandardPeriodTypedValue$({
                                    variant: "custom",
                                    startDate: parsed.startDate ?? null,
                                    endDate: e.currentTarget.value || null,
                                }))
                            }}
                        />
                    </>
                )}
            </span>
        )
    }
    if (availableValues && availableValues.length > 0) {
        const curRaw = value?.raw == null ? "" : String(value.raw)
        return (
            <select
                aria-label={label}
                data-testid="skd-param-available-values"
                data-locked-parameter={isLocked ? "true" : undefined}
                required={required}
                disabled={isLocked}
                value={curRaw}
                onChange={e => {
                    if (isLocked) return
                    const picked = availableValues.find(av => String(av.value.raw ?? "") === e.currentTarget.value)
                    onChange(picked ? picked.value : {kind: "null", raw: null})
                }}
            >
                {!required && <option value="">(None)</option>}
                {availableValues.map((av, idx) => {
                    const keyStr = av.value.raw == null ? "" : String(av.value.raw)
                    return <option key={`${keyStr}_${idx}`} value={keyStr}>{av.presentation ?? keyStr}</option>
                })}
            </select>
        )
    }
    return (
        <input
            aria-label={label}
            required={required}
            data-locked-parameter={isLocked ? "true" : undefined}
            disabled={isLocked}
            {...parameterInputProps$(scalarKind, value, isLocked)}
            onChange={e => {
                if (isLocked) return
                onChange(parseTypedLiteral(e.currentTarget.value, scalarKind))
            }}
        />
    )
}

function ParametersPanel({
    defs,
    inherited,
    lockedParameters,
    draft,
    update,
}: {
    defs: readonly SkdSettingsParameterDef$[]
    inherited?: Record<string, SkdTypedValue$>
    lockedParameters?: readonly string[]
    draft: SettingsDraftState$
    update: (patch: Partial<SettingsDraftState$>) => void
}): ReactNode {
    const [, setTick] = useState(0)
    const visibleDefs = defs.filter(p => p.useRestriction !== true && p.viewMode !== "inaccessible")
    if (visibleDefs.length === 0) return <p style={{padding: "0.75rem"}}>This report has no editable parameters.</p>
    return (
        <div style={{display: "grid", gap: "0.6rem", padding: "0.75rem"}}>
            {visibleDefs.map(p => {
                const isLocked = Boolean(inherited) || Boolean(lockedParameters?.includes(p.name))
                const current = inherited?.[p.name] ?? draft.parameters[p.name]
                return (
                    <label key={p.name} style={{display: "flex", alignItems: "center", gap: "0.6rem"}}>
                        <span style={{minWidth: "10rem"}}>{p.title ?? p.name}{p.required ? " *" : ""}{isLocked ? " (fixed)" : ""}</span>
                        <SkdParameterEditor$
                            label={p.title ?? p.name}
                            scalarKind={p.scalarKind}
                            value={current}
                            required={p.required}
                            isLocked={isLocked}
                            availableValues={p.availableValues}
                            onChange={typed => {
                                const next = {...draft.parameters, [p.name]: typed}
                                update({parameters: next})
                                setTick(t => t + 1)
                            }}
                        />
                    </label>
                )
            })}
        </div>
    )
}

function activeLevels(draft: SettingsDraftState$) {
    return draft.pivotRowField || draft.pivotColField
        ? [draft.pivotRowField, draft.pivotColField].filter(Boolean) : draft.groupFields
}

function missingLevels(draft: SettingsDraftState$) {
    const levels = activeLevels(draft)
    return draft.filter.flatMap(f => f.kind === "cond" && f.use !== false && f.groupField && !levels.includes(f.groupField) ? [f.groupField] : [])
}

function FilterPanel({
    client,
    reportCode,
    fields,
    onRegisterFields,
    fixedFilters,
    draft,
    update,
}: {
    client: SkdReportClient$
    reportCode: string
    fields: readonly SkdFieldDescriptor$[]
    onRegisterFields: (kids: readonly SkdFieldDescriptor$[]) => void
    fixedFilters: readonly SkdFilterExpr$[]
    draft: SettingsDraftState$
    update: (patch: Partial<SettingsDraftState$>) => void
}): ReactNode {
    const [, setTick] = useState(0)
    const [showFilterTree, setShowFilterTree] = useState(false)
    const bump = (filter: SettingsDraftState$["filter"]) => {
        update({filter})
        setTick(t => t + 1)
    }
    const filterable = fields.filter(f => !f.isHiddenKey && f.restrictions?.condition !== false)
    const hasExpandable = fields.some(f => !f.isHiddenKey && isFieldExpandable$(f))

    return (
        <div style={{display: "grid", gap: "0.75rem", padding: "0.75rem"}}>
            {fixedFilters.length > 0 && (
                <fieldset disabled>
                    <legend>Fixed filters (read-only)</legend>
                    <ul style={{margin: 0, paddingInlineStart: "1.2rem"}}>
                        {fixedFilters.map((ff, i) => <li key={i}>{formatFilterSummary(ff)}</li>)}
                    </ul>
                </fieldset>
            )}
            <fieldset>
                <legend>User filter</legend>
                {missingLevels(draft).length > 0 && <div role="alert">Restore the missing group in Structure, choose another scope, or disable the condition.</div>}
                <FilterExprListEditor
                    items={draft.filter}
                    fields={filterable}
                    allFields={fields}
                    groupLevels={activeLevels(draft)}
                    allowScope
                    addCondLabel="Add condition"
                    addGroupLabel="Add group"
                    onChange={bump}
                />
                {hasExpandable && (
                    <div style={{marginTop: "0.5rem"}}>
                        <button type="button" data-testid="skd-filter-tree-btn" onClick={() => setShowFilterTree(v => !v)}>
                            {showFilterTree ? "Hide field tree" : "Add nested field condition…"}
                        </button>
                        {showFilterTree && (
                            <div style={{marginTop: "0.4rem", padding: "0.45rem", border: "1px solid #cbd5e1", borderRadius: "4px"}}>
                                <SkdFieldTreePicker
                                    client={client}
                                    reportCode={reportCode}
                                    rootFields={fields}
                                    mode="pick"
                                    filterPredicate={f => !f.isHiddenKey && f.restrictions?.condition !== false}
                                    onRegisterFields={kids => {
                                        onRegisterFields(kids)
                                        setTick(t => t + 1)
                                    }}
                                    onPickField={field => {
                                        onRegisterFields([field])
                                        bump([...draft.filter, {
                                            kind: "cond",
                                            field: field.dataPath,
                                            fieldIds: field.pathIds,
                                            op: "eq",
                                            use: true,
                                            value: parseTypedLiteral("", field.scalarKind),
                                        }])
                                        setShowFilterTree(false)
                                    }}
                                />
                            </div>
                        )}
                    </div>
                )}
            </fieldset>
        </div>
    )
}

function StructurePanel({
    client,
    reportCode,
    fields,
    onRegisterFields,
    availableResources,
    draft,
    update,
}: {
    client: SkdReportClient$
    reportCode: string
    fields: readonly SkdFieldDescriptor$[]
    onRegisterFields: (kids: readonly SkdFieldDescriptor$[]) => void
    availableResources?: readonly {name: string; title?: string; logicalId?: number}[]
    draft: SettingsDraftState$
    update: (patch: Partial<SettingsDraftState$>) => void
}): ReactNode {
    const [, setTick] = useState(0)
    const bump = (patch: Partial<SettingsDraftState$>) => {
        update(patch)
        setTick(t => t + 1)
    }
    const groupable = fields.filter(f => !f.isHiddenKey && f.restrictions?.group !== false)
    const hasExpandable = fields.some(f => !f.isHiddenKey && isFieldExpandable$(f))
    const resourceOptions = (availableResources ?? []).map(r => ({dataPath: r.name, title: r.title ?? r.name}))
    const invalidResources = draft.resources.filter(r => !resourceOptions.some(option => option.dataPath === r))
    const pivotIncomplete = Boolean(draft.pivotRowField) !== Boolean(draft.pivotColField)
    const pivotDuplicate = Boolean(draft.pivotRowField) && draft.pivotRowField === draft.pivotColField

    return (
        <div data-testid="skd-structure-panel" style={{display: "grid", gap: "0.75rem", padding: "0.75rem"}}>
            <fieldset>
                <legend>Detail mode</legend>
                <label style={{marginInlineEnd: "1rem"}}>
                    <input
                        type="radio"
                        name="skd_detail_mode"
                        checked={draft.detailMode === "aggregated"}
                        onChange={() => bump({detailMode: "aggregated", includeDetails: false})}
                    />
                    Aggregated
                </label>
                <label>
                    <input
                        type="radio"
                        name="skd_detail_mode"
                        checked={draft.detailMode === "records"}
                        onChange={() => bump({detailMode: "records", includeDetails: true})}
                    />
                    Records
                </label>
            </fieldset>
            <fieldset>
                <legend>Grouping levels</legend>
                {missingLevels(draft).map((name, i) => <div role="alert" key={i}>Filter needs {fields.find(f => f.dataPath === name)?.title ?? name}. Restore this group or change the condition in Filter.</div>)}
                {draft.groupFields.filter(key => !groupable.some(f => f.dataPath === key)).map((key, i) => (
                    <button key={i} type="button" onClick={() => bump({groupFields: draft.groupFields.filter(s => s !== key)})}>
                        Remove unavailable group {key}
                    </button>
                ))}
                {hasExpandable ? (
                    <SkdFieldTreePicker
                        client={client}
                        reportCode={reportCode}
                        rootFields={fields}
                        selectedPaths={draft.groupFields}
                        mode="multi"
                        filterPredicate={f => !f.isHiddenKey && f.restrictions?.group !== false}
                        onRegisterFields={kids => {
                            onRegisterFields(kids)
                            setTick(t => t + 1)
                        }}
                        onTogglePath={(field, checked) => {
                            const next = checked
                                ? (draft.groupFields.includes(field.dataPath) ? draft.groupFields : [...draft.groupFields, field.dataPath])
                                : draft.groupFields.filter(g => g !== field.dataPath)
                            bump({groupFields: next})
                        }}
                    />
                ) : (
                    <div style={{display: "flex", flexWrap: "wrap", gap: "0.75rem"}}>
                        {groupable.map(f => (
                            <label key={f.dataPath} style={{display: "flex", alignItems: "center", gap: "0.3rem"}}>
                                <input
                                    type="checkbox"
                                    checked={draft.groupFields.includes(f.dataPath)}
                                    onChange={e => {
                                        const next = e.currentTarget.checked
                                            ? [...draft.groupFields, f.dataPath]
                                            : draft.groupFields.filter(g => g !== f.dataPath)
                                        bump({groupFields: next})
                                    }}
                                />
                                {f.title}
                            </label>
                        ))}
                    </div>
                )}
                {draft.groupFields.length > 0 && (
                    <div style={{marginTop: "0.5rem", display: "grid", gap: "0.35rem"}}>
                        {draft.groupFields.map(gf => {
                            const fTitle = fields.find(f => f.dataPath === gf)?.title ?? gf
                            const curType = draft.groupTypes[gf] ?? "items"
                            return (
                                <label key={gf} style={{display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.88em"}}>
                                    <span>{fTitle} mode:</span>
                                    <select
                                        data-testid={`skd-group-type-${gf}`}
                                        aria-label={`Grouping type for ${fTitle}`}
                                        value={curType}
                                        onChange={e => {
                                            const val = e.currentTarget.value as "items" | "hierarchy" | "hierarchy_only"
                                            const next = {...draft.groupTypes, [gf]: val}
                                            bump({groupTypes: next})
                                        }}
                                    >
                                        <option value="items">Items</option>
                                        <option value="hierarchy">Hierarchy</option>
                                        <option value="hierarchy_only">Hierarchy only</option>
                                    </select>
                                </label>
                            )
                        })}
                    </div>
                )}
            </fieldset>
            <fieldset>
                <legend>Pivot axes (2D table)</legend>
                {/* SKM-16 #5: Immediate inline validation warning when only one pivot axis or duplicate axes selected */}
                {pivotIncomplete && (
                    <div role="alert" data-testid="skd-pivot-warning" style={{color: "#b91c1c", marginBottom: "0.4rem"}}>
                        Choose both pivot axes or clear both.
                    </div>
                )}
                {pivotDuplicate && (
                    <div role="alert" data-testid="skd-pivot-warning" style={{color: "#b91c1c", marginBottom: "0.4rem"}}>
                        Choose different fields for the row and column axes.
                    </div>
                )}
                <div style={{display: "flex", gap: "1rem"}}>
                    <label>
                        Rows{" "}
                        <select
                            aria-label="Pivot row axis"
                            value={draft.pivotRowField}
                            onChange={e => bump({pivotRowField: e.currentTarget.value})}
                        >
                            <option value="">(None)</option>
                            {groupable.map(f => <option key={f.dataPath} value={f.dataPath}>{f.title}</option>)}
                        </select>
                    </label>
                    <label>
                        Columns{" "}
                        <select
                            aria-label="Pivot column axis"
                            value={draft.pivotColField}
                            onChange={e => bump({pivotColField: e.currentTarget.value})}
                        >
                            <option value="">(None)</option>
                            {groupable.map(f => <option key={f.dataPath} value={f.dataPath}>{f.title}</option>)}
                        </select>
                    </label>
                </div>
            </fieldset>
            <fieldset>
                <legend>Resources</legend>
                {invalidResources.map(name => <button type="button" key={name} onClick={() => bump({resources: draft.resources.filter(r => r !== name)})}>Remove unavailable {name}</button>)}
                <div style={{display: "flex", flexWrap: "wrap", gap: "0.75rem"}}>
                    {resourceOptions.map(f => (
                        <label key={f.dataPath} style={{display: "flex", alignItems: "center", gap: "0.3rem"}}>
                            <input
                                type="checkbox"
                                checked={draft.resources.includes(f.dataPath)}
                                onChange={e => {
                                    const next = e.currentTarget.checked
                                        ? resourceOptions.map(r => r.dataPath).filter(name => name === f.dataPath || draft.resources.includes(name))
                                        : draft.resources.filter(r => r !== f.dataPath)
                                    bump({resources: next})
                                }}
                            />
                            {f.title}
                        </label>
                    ))}
                </div>
            </fieldset>
            <fieldset>
                <legend>Totals placement</legend>
                <label><input type="checkbox" aria-label="Grand total" checked={draft.showGrandTotal} onChange={e => bump({showGrandTotal: e.currentTarget.checked})}/> Grand total</label>
                <select
                    aria-label="Totals placement"
                    value={draft.totalsPlacement}
                    onChange={e => bump({totalsPlacement: e.currentTarget.value as "begin" | "end" | "none"})}
                >
                    <option value="end">End of group</option>
                    <option value="begin">Beginning of group</option>
                    <option value="none">None</option>
                </select>
            </fieldset>
        </div>
    )
}

function AppearanceRulesPanel({
    client,
    reportCode,
    fields,
    onRegisterFields,
    draft,
    update,
}: {
    client: SkdReportClient$
    reportCode: string
    fields: readonly SkdFieldDescriptor$[]
    onRegisterFields: (kids: readonly SkdFieldDescriptor$[]) => void
    draft: SettingsDraftState$
    update: (patch: Partial<SettingsDraftState$>) => void
}): ReactNode {
    const [, setTick] = useState(0)
    const [treeForRuleIdx, setTreeForRuleIdx] = useState<number | null>(null)
    const bump = (appearance: SkdConditionalAppearanceRule$[]) => {
        update({appearance})
        setTick(t => t + 1)
    }
    const visibleFields = fields.filter(f => !f.isHiddenKey)
    const conditionFields = visibleFields.filter(f => f.restrictions?.condition !== false)
    const hasExpandable = fields.some(f => !f.isHiddenKey && isFieldExpandable$(f))

    return (
        <div style={{display: "grid", gap: "0.75rem", padding: "0.75rem"}}>
            {draft.appearance.map((rule, idx) => (
                <fieldset key={idx} data-testid={`skd-ca-rule-${idx}`}>
                    <legend>{rule.presentation || `Rule ${idx + 1}`}</legend>
                    <div style={{display: "grid", gap: "0.5rem"}}>
                        <div style={{display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center"}}>
                            <label>
                                <input
                                    type="checkbox"
                                    aria-label="Rule active"
                                    checked={rule.use !== false}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, use: e.currentTarget.checked}
                                        bump(next)
                                    }}
                                />
                                Active
                            </label>
                            <label>
                                Title{" "}
                                <input
                                    type="text"
                                    aria-label="Appearance rule title"
                                    value={rule.presentation ?? ""}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, presentation: e.currentTarget.value}
                                        bump(next)
                                    }}
                                />
                            </label>
                            <label>
                                Back color{" "}
                                <input
                                    type="color"
                                    aria-label="Appearance back color"
                                    value={rule.style.backColor ?? "#fef08a"}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, style: {...rule.style, backColor: e.currentTarget.value}}
                                        bump(next)
                                    }}
                                />
                            </label>
                            <label>
                                Text color{" "}
                                <input
                                    type="color"
                                    aria-label="Appearance text color"
                                    value={rule.style.textColor ?? "#000000"}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, style: {...rule.style, textColor: e.currentTarget.value}}
                                        bump(next)
                                    }}
                                />
                            </label>
                            <label>
                                <input
                                    type="checkbox"
                                    aria-label="Appearance bold"
                                    checked={Boolean(rule.style.bold)}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, style: {...rule.style, bold: e.currentTarget.checked}}
                                        bump(next)
                                    }}
                                />
                                Bold
                            </label>
                            <label>
                                <input
                                    type="checkbox"
                                    aria-label="Appearance italic"
                                    checked={Boolean(rule.style.italic)}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, style: {...rule.style, italic: e.currentTarget.checked}}
                                        bump(next)
                                    }}
                                />
                                Italic
                            </label>
                            <label>
                                Target field{" "}
                                <select
                                    aria-label="Appearance target field"
                                    value={rule.fields?.[0] ?? ""}
                                    onChange={e => {
                                        const next = [...draft.appearance]
                                        next[idx] = {...rule, fields: e.currentTarget.value ? [e.currentTarget.value] : []}
                                        bump(next)
                                    }}
                                >
                                    <option value="">Entire row</option>
                                    {visibleFields.map(f => <option key={f.dataPath} value={f.dataPath}>{f.title}</option>)}
                                </select>
                            </label>
                            <button type="button" onClick={() => bump(draft.appearance.filter((_, i) => i !== idx))}>
                                Remove
                            </button>
                        </div>
                        {/* SKM-16 #1: Full condition editor for Conditional Appearance rule */}
                        <div style={{borderTop: "1px solid #e2e8f0", paddingTop: "0.45rem"}}>
                            <div style={{fontSize: "0.85em", fontWeight: 600, marginBottom: "0.3rem"}}>Condition</div>
                            <FilterExprListEditor
                                items={rule.filter ?? []}
                                fields={conditionFields}
                                allFields={fields}
                                addCondLabel="Add rule condition"
                                addGroupLabel="Add rule group"
                                onChange={nextFilters => {
                                    const next = [...draft.appearance]
                                    next[idx] = {...rule, filter: nextFilters}
                                    bump(next)
                                }}
                            />
                            {hasExpandable && (
                                <div style={{marginTop: "0.35rem"}}>
                                    <button type="button" onClick={() => setTreeForRuleIdx(cur => (cur === idx ? null : idx))}>
                                        {treeForRuleIdx === idx ? "Hide field tree" : "Add nested condition field…"}
                                    </button>
                                    {treeForRuleIdx === idx && (
                                        <div style={{marginTop: "0.35rem", padding: "0.4rem", border: "1px solid #cbd5e1", borderRadius: "4px"}}>
                                            <SkdFieldTreePicker
                                                client={client}
                                                reportCode={reportCode}
                                                rootFields={fields}
                                                mode="pick"
                                                filterPredicate={f => !f.isHiddenKey && f.restrictions?.condition !== false}
                                                onRegisterFields={kids => {
                                                    onRegisterFields(kids)
                                                    setTick(t => t + 1)
                                                }}
                                                onPickField={field => {
                                                    onRegisterFields([field])
                                                    const next = [...draft.appearance]
                                                    next[idx] = {
                                                        ...rule,
                                                        filter: [...(rule.filter ?? []), {
                                                            kind: "cond",
                                                            field: field.dataPath,
                                                            fieldIds: field.pathIds,
                                                            op: "eq",
                                                            use: true,
                                                            value: parseTypedLiteral("", field.scalarKind),
                                                        }],
                                                    }
                                                    bump(next)
                                                    setTreeForRuleIdx(null)
                                                }}
                                            />
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </fieldset>
            ))}
            <button
                type="button"
                disabled={visibleFields.length === 0}
                onClick={() => bump([...draft.appearance, {
                    presentation: `Highlight ${draft.appearance.length + 1}`,
                    use: true,
                    filter: [{
                        kind: "cond",
                        field: (conditionFields[0] ?? visibleFields[0]).dataPath,
                        op: "eq",
                        use: true,
                        value: parseTypedLiteral("", (conditionFields[0] ?? visibleFields[0]).scalarKind),
                    }],
                    fields: [],
                    style: {backColor: "#fef08a", bold: true},
                }])}
            >
                Add appearance rule
            </button>
        </div>
    )
}

function ReadOnlyInfoPanel({
    fixedFilters,
    variantName,
    schemaVersion,
}: {
    fixedFilters: readonly SkdFilterExpr$[]
    variantName: string
    schemaVersion?: number
}): ReactNode {
    return (
        <div style={{display: "grid", gap: "0.75rem", padding: "0.75rem"}}>
            <fieldset disabled>
                <legend>Fixed settings (read-only)</legend>
                {fixedFilters.length === 0
                    ? <p>No fixed filters defined.</p>
                    : <ul>{fixedFilters.map((f, i) => <li key={i}>{formatFilterSummary(f)}</li>)}</ul>}
            </fieldset>
            <fieldset disabled>
                <legend>Report variant</legend>
                <p style={{margin: 0}}>Variant: <strong>{variantName}</strong>{schemaVersion ? ` · Schema version: ${schemaVersion}` : ""}</p>
                <p style={{margin: "0.4rem 0 0", color: "#64748b", fontSize: "0.9em"}}>
                    Query text and fixed security constraints are managed by the report author in the Configurator.
                </p>
            </fieldset>
        </div>
    )
}

function SettingsModeAndVariantBar({
    mode,
    onModeChange,
    currentVariantMeta,
    onSaveVariantAs,
    onOverwriteVariant,
    onDeleteVariant,
}: {
    mode: "simple" | "advanced"
    onModeChange: (next: "simple" | "advanced") => void
    currentVariantMeta?: SkdVariantRecord$
    onSaveVariantAs: (presentation: string, variantKey: string, isShared: boolean) => Promise<void>
    onOverwriteVariant?: () => Promise<void>
    onDeleteVariant?: () => Promise<void>
}): ReactNode {
    const [showSaveAs, setShowSaveAs] = useState(false)
    const [pres, setPres] = useState("")
    const [key, setKey] = useState("")
    const [isShared, setIsShared] = useState(false)
    const [busy, setBusy] = useState(false)

    const isOwnedCustom = Boolean(currentVariantMeta && currentVariantMeta.source !== "schema" && currentVariantMeta.isOwner)

    const slugify = (text: string) =>
        text.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64)
        || `variant_${Date.now().toString(36)}`

    return (
        <div style={{display: "grid", gap: "0.4rem", padding: "0.4rem 0.75rem", borderBottom: "1px solid #e2e8f0"}}>
            <div style={{display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap"}}>
                <span style={{fontSize: "0.85em", fontWeight: 600}}>Mode:</span>
                <button
                    type="button"
                    data-testid="skd-settings-mode-simple"
                    aria-pressed={mode === "simple"}
                    style={{fontWeight: mode === "simple" ? 700 : 400}}
                    onClick={() => onModeChange("simple")}
                >
                    Simple
                </button>
                <button
                    type="button"
                    data-testid="skd-settings-mode-advanced"
                    aria-pressed={mode === "advanced"}
                    style={{fontWeight: mode === "advanced" ? 700 : 400}}
                    onClick={() => onModeChange("advanced")}
                >
                    Advanced
                </button>
                <span style={{flex: 1}}/>
                {isOwnedCustom && onOverwriteVariant && (
                    <button
                        type="button"
                        data-testid="skd-save-variant"
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true)
                            try { await onOverwriteVariant() } finally { setBusy(false) }
                        }}
                    >
                        Save variant
                    </button>
                )}
                <button
                    type="button"
                    data-testid="skd-save-variant-as"
                    disabled={busy}
                    onClick={() => setShowSaveAs(v => !v)}
                >
                    Save variant as...
                </button>
                {isOwnedCustom && onDeleteVariant && (
                    <button
                        type="button"
                        data-testid="skd-delete-variant"
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true)
                            try { await onDeleteVariant() } finally { setBusy(false) }
                        }}
                    >
                        Delete variant
                    </button>
                )}
            </div>
            {showSaveAs && (
                <div data-testid="skd-save-variant-form" style={{display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center"}}>
                    <input
                        type="text"
                        aria-label="Variant presentation"
                        placeholder="Variant name"
                        value={pres}
                        onChange={e => setPres(e.currentTarget.value)}
                    />
                    <input
                        type="text"
                        aria-label="Variant key"
                        placeholder="Key (optional)"
                        value={key}
                        onChange={e => setKey(e.currentTarget.value)}
                    />
                    <label style={{display: "flex", alignItems: "center", gap: "0.25rem", fontSize: "0.85em"}}>
                        <input
                            type="checkbox"
                            aria-label="Shared variant"
                            checked={isShared}
                            onChange={e => setIsShared(e.currentTarget.checked)}
                        />
                        Shared
                    </label>
                    <button
                        type="button"
                        data-testid="skd-save-variant-confirm"
                        disabled={busy || !pres.trim()}
                        onClick={async () => {
                            setBusy(true)
                            try {
                                await onSaveVariantAs(pres.trim(), key.trim() || slugify(pres), isShared)
                                setShowSaveAs(false)
                            } finally {
                                setBusy(false)
                            }
                        }}
                    >
                        Save new variant
                    </button>
                    <button type="button" onClick={() => setShowSaveAs(false)}>Cancel</button>
                </div>
            )}
        </div>
    )
}

// ---------------------------------------------------------------------------
// Materialized Metadata Form Class
// ---------------------------------------------------------------------------

export class sys_ui_skd_settings extends md_form {
    declare parameters$: SkdSettingsFormParams$
    declare static open_$: typeof md_form.open_$ & ((params$: SkdSettingsFormParams$) => Promise<unknown>)

    static render_form_$(form$: FForm<typeof sys_ui_skd_settings>) {
        const params$ = form$.parameters$
        const {Form$, createMaterializedItems_$} = form$
        const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
        const {SelectionPage$, ParamsPage$, FilterPage$, StructurePage$, AppearancePage$, InfoPage$} = createMaterializedItems_$(sys_ui_f_group_page)
        const {Footer$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {Save$, Reset$, Cancel$} = createMaterializedItems_$(sys_ui_f_button)
        const {Message$} = createMaterializedItems_$(Decoration)
        const {ModeBar$, SimpleContent$, SelectionContent$, ParamsContent$, FilterContent$, StructureContent$, AppearanceContent$, InfoContent$} =
            createMaterializedItems_$(AppearancePanel)

        const catalog = params$.userSettingsCatalog$ ?? []
        const hasExplicitUserFilters = catalog.some(it => it.kind !== "parameter" && it.viewMode !== "inaccessible")
        let activeMode: "simple" | "advanced" = params$.initialMode$ ?? (hasExplicitUserFilters ? "simple" : "advanced")

        const draft = buildInitialDraft(params$)
        const dynamicFields: SkdFieldDescriptor$[] = [...params$.fields$]
        const registerDynamicFields = (kids: readonly SkdFieldDescriptor$[]) => {
            let changed = false
            for (const kid of kids) {
                if (!dynamicFields.some(f => f.dataPath === kid.dataPath)) {
                    dynamicFields.push(kid)
                    changed = true
                }
            }
            if (changed) {
                SelectionContent$.update_$?.()
                FilterContent$.update_$?.()
                StructureContent$.update_$?.()
                AppearanceContent$.update_$?.()
                form$.Form$.update_$()
                invalidateUI()
            }
        }
        const updateDraft = (patch: Partial<SettingsDraftState$>) => {
            Object.assign(draft, patch)
        }
        const reportError = (err: unknown) => {
            Message$.title$ = err instanceof Error ? err.message : String(err)
            Message$.visible$ = true
            form$.Form$.update_$()
            invalidateUI()
        }

        const fixedFilters = params$.fixedFilters$ ?? []
        const paramDefs = params$.parameterDefs$ ?? []
        const variantsStorage: SkdVariantsStorage$ = params$.variantsStorage$ ?? new ServerSkdVariantsStorage$(params$.client$)

        const setMode = (nextMode: "simple" | "advanced") => {
            activeMode = nextMode
            SimpleContent$.visible$ = activeMode === "simple"
            Pages$.visible$ = activeMode === "advanced"
            ModeBar$.update_$?.()
            SimpleContent$.update_$?.()
            form$.Form$.update_$()
            invalidateUI()
        }

        const buildValidatedWire = () => {
            const missing = missingLevels(draft)
            if (missing.length) {
                const names = missing.map(name => params$.fields$.find(f => f.dataPath === name)?.title ?? name)
                throw new Error("Unavailable group " + names.join(", ") + ". Restore it or change the filter scope.")
            }
            if (Boolean(draft.pivotRowField) !== Boolean(draft.pivotColField)) {
                throw new Error("Choose both pivot axes or clear both.")
            }
            if (draft.pivotRowField && draft.pivotRowField === draft.pivotColField) {
                throw new Error("Choose different fields for the row and column axes.")
            }
            const payload = draftToPayload(draft, catalog)
            if (params$.inheritedParameters$) payload.parameters = params$.initialSettings$?.parameters
            const wire = encodeSkdUserSettingsWire$(
                payload,
                dynamicFields,
                paramDefs as SkdReportSchemaParameterDto$[],
                catalog,
                undefined,
                params$.availableResources$,
            )
            return {payload, wire}
        }

        const handleSave = async () => {
            Message$.visible$ = false
            Save$.enabled$ = false
            try {
                const {payload, wire} = buildValidatedWire()
                const generation = await saveReportSettings$(params$, wire)
                params$.onSavedWire$?.(wire, payload, generation)
                params$.onSaved$?.(payload)
                form$.close$(payload, {skip_before_close$: true})
            } catch (err) {
                reportError(err)
            } finally {
                Save$.enabled$ = true
            }
        }

        const handleReset = async () => {
            Message$.visible$ = false
            Reset$.enabled$ = false
            try {
                const storage = params$.userSettingsStorage$
                const scope = params$.userSettingsScope$
                const expectedGen = params$.userSettingsGeneration$ ?? 0
                if (storage && scope) {
                    const generation = await resetReportSettings$(storage, scope, expectedGen, params$.client$, params$.serverSettingsGeneration$)
                    params$.onResetGeneration$?.(generation)
                } else if (!storage) {
                    const reset = await params$.client$.settingsReset(
                        params$.reportCode$, params$.variantName$, undefined, undefined, params$.userSettingsGeneration$,
                    )
                    const generation = requireSettingsWrite$({saved: reset.reset, conflict: reset.conflict, generation: reset.generation})
                    params$.onResetGeneration$?.(generation)
                }
                params$.onReset$?.()
                form$.close$({reset: true}, {skip_before_close$: true})
            } catch (err) {
                reportError(err)
            } finally {
                Reset$.enabled$ = true
            }
        }

        const handleSaveVariantAs = async (presentation: string, variantKey: string, isShared: boolean) => {
            Message$.visible$ = false
            try {
                const {wire} = buildValidatedWire()
                const saved = await variantsStorage.save(params$.reportCode$, {
                    variantKey,
                    presentation,
                    isShared,
                    baseVariant: params$.currentVariantMeta$?.baseVariant ?? params$.variantName$,
                    settings: wire,
                })
                params$.onVariantSaved$?.(saved)
                form$.close$({variant: saved}, {skip_before_close$: true})
            } catch (err) {
                reportError(err)
            }
        }

        const handleOverwriteVariant = async () => {
            const meta = params$.currentVariantMeta$
            if (!meta) return
            await handleSaveVariantAs(meta.presentation, meta.variantKey, meta.isShared)
        }

        const handleDeleteVariant = async () => {
            const meta = params$.currentVariantMeta$
            if (!meta) return
            Message$.visible$ = false
            try {
                await variantsStorage.delete(params$.reportCode$, meta.variantKey)
                params$.onVariantDeleted$?.(meta.variantKey)
                form$.close$({deletedVariant: meta.variantKey}, {skip_before_close$: true})
            } catch (err) {
                reportError(err)
            }
        }

        SimpleContent$.visible$ = activeMode === "simple"
        Pages$.visible$ = activeMode === "advanced"

        return (
            <Form$>
                <ModeBar$ content$={() => (
                    <SettingsModeAndVariantBar
                        mode={activeMode}
                        onModeChange={setMode}
                        currentVariantMeta={params$.currentVariantMeta$}
                        onSaveVariantAs={handleSaveVariantAs}
                        onOverwriteVariant={handleOverwriteVariant}
                        onDeleteVariant={handleDeleteVariant}
                    />
                )}/>
                <SimpleContent$ visible$={activeMode === "simple"} content$={() => (
                    <SimpleUserSettingsPanel
                        catalog={catalog}
                        inherited={params$.inheritedParameters$}
                        lockedParameters={params$.lockedParameters$}
                        draft={draft}
                        update={updateDraft}
                    />
                )}/>
                <Pages$ show_titles$ visible$={activeMode === "advanced"}>
                    <SelectionPage$ title$="Selection & Order">
                        <SelectionContent$ content$={() => (
                            <SelectionOrderPanel
                                client={params$.client$}
                                reportCode={params$.reportCode$}
                                fields={dynamicFields}
                                onRegisterFields={registerDynamicFields}
                                draft={draft}
                                update={updateDraft}
                            />
                        )}/>
                    </SelectionPage$>
                    <ParamsPage$ title$="Parameters">
                        <ParamsContent$ content$={() => (
                            <ParametersPanel inherited={params$.inheritedParameters$} lockedParameters={params$.lockedParameters$} defs={paramDefs} draft={draft} update={updateDraft}/>
                        )}/>
                    </ParamsPage$>
                    <FilterPage$ title$="Filter">
                        <FilterContent$ content$={() => (
                            <FilterPanel
                                client={params$.client$}
                                reportCode={params$.reportCode$}
                                fields={dynamicFields}
                                onRegisterFields={registerDynamicFields}
                                fixedFilters={fixedFilters}
                                draft={draft}
                                update={updateDraft}
                            />
                        )}/>
                    </FilterPage$>
                    <StructurePage$ title$="Structure">
                        <StructureContent$ content$={() => (
                            <StructurePanel
                                client={params$.client$}
                                reportCode={params$.reportCode$}
                                fields={dynamicFields}
                                onRegisterFields={registerDynamicFields}
                                availableResources={params$.availableResources$}
                                draft={draft}
                                update={updateDraft}
                            />
                        )}/>
                    </StructurePage$>
                    <AppearancePage$ title$="Conditional Appearance">
                        <AppearanceContent$ content$={() => (
                            <AppearanceRulesPanel
                                client={params$.client$}
                                reportCode={params$.reportCode$}
                                fields={dynamicFields}
                                onRegisterFields={registerDynamicFields}
                                draft={draft}
                                update={updateDraft}
                            />
                        )}/>
                    </AppearancePage$>
                    <InfoPage$ title$="Constraints">
                        <InfoContent$ content$={() => (
                            <ReadOnlyInfoPanel fixedFilters={fixedFilters} variantName={params$.variantName$} schemaVersion={params$.schemaVersion$}/>
                        )}/>
                    </InfoPage$>
                </Pages$>
                <Message$ visible$={!!params$.validationError$} title$={params$.validationError$}/>
                <Footer$ hide_all_actions$>
                    <Save$ default_button$ command$={cmd$("Save", handleSave)}/>
                    <Reset$ command$={cmd$("Reset", handleReset)}/>
                    <Cancel$ command$={cmd$("Cancel", () => form$.close$(undefined, {skip_before_close$: true}))}/>
                </Footer$>
            </Form$>
        )
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Report settings"}),
    })
}

export function openSkdSettings$(params$: SkdSettingsFormParams$, formClass$?: Md_form) {
    const target$ = (formClass$ ?? sys_ui_skd_settings) as typeof sys_ui_skd_settings
    return target$.open_$(params$)
}
