/**
 * Canonical SKD SettingsComposer, ID-only Wire Codec (toJSON("0")), and q_schema Bridge
 * (SKB-05, SKB-06, SKB-10, SKB-14, Owner Invariants #2 & #4).
 *
 * Pure TypeScript under src/platform/skd/ (ZERO imports from src/platform/configurator/).
 *
 * Architectural guarantees:
 * 1. Persisted `UserSettings` and custom `Variants` NEVER store string field names, class names,
 *    or JS property names — only numeric ID paths (`path: number[]` = `[logicalId, attrId...]`),
 *    UUID `user_setting_id`s, numeric `param_id`s, and `toJSON("0")` metadata payloads.
 * 2. `viewMode = "inaccessible"` elements NEVER appear in `UserSettings` and can NEVER be
 *    unlocked or overridden by stored user settings.
 * 3. Individual filter items exposed in `UserSettings` have read-only `leftValue`.
 * 4. `Refresh(full | check_availability)` softly disables/prunes missing or restricted fields
 *    without wiping valid user settings across unrelated configuration publications (`pg_version`).
 */
import {STORE_PATH} from "src/platform/core/constants"
import {
    q_comparison,
    q_dynamic_query_language,
    q_filter_item_group,
    q_filter_items_group_type,
    q_schema,
    q_settings,
    q_settings_item_state,
    q_settings_item_view_mode,
} from "src/platform/query/query-metadata"
import {isRef$, refTarget$} from "src/platform/runtime/impl-ref"
import type {SkdUserSettingsPayload$} from "./client"
import type {
    SkdComparisonOp$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdRefreshDiagnostic$,
    SkdReportSchemaDto$,
    SkdReportSchemaParameterDto$,
    SkdSettingsItemState$,
    SkdSettingsViewMode$,
    SkdTypedValue$,
    SkdUserSettingItem$,
    SkdUserSettingsItemWire$,
    SkdUserSettingsWire$,
} from "./types"

// ---------------------------------------------------------------------------
// q_comparison <-> SkdComparisonOp$ 1:1 Bidirectional Mapping (20 operators)
// ---------------------------------------------------------------------------

export const SKD_COMPARISON_META$: readonly {
    op: SkdComparisonOp$
    label: string
    unary?: boolean
    list?: boolean
    textOnly?: boolean
    hierarchy?: boolean
}[] = [
    {op: "eq", label: "="},
    {op: "ne", label: "≠"},
    {op: "gt", label: ">"},
    {op: "ge", label: "≥"},
    {op: "lt", label: "<"},
    {op: "le", label: "≤"},
    {op: "in", label: "In list", list: true},
    {op: "not_in", label: "Not in list", list: true},
    {op: "like", label: "Like", textOnly: true},
    {op: "not_like", label: "Not like", textOnly: true},
    {op: "contains", label: "Contains", textOnly: true},
    {op: "not_contains", label: "Does not contain", textOnly: true},
    {op: "begins_with", label: "Begins with", textOnly: true},
    {op: "not_begins_with", label: "Does not begin with", textOnly: true},
    {op: "in_hierarchy", label: "In hierarchy", hierarchy: true},
    {op: "not_in_hierarchy", label: "Not in hierarchy", hierarchy: true},
    {op: "in_list_by_hierarchy", label: "In list by hierarchy", list: true, hierarchy: true},
    {op: "not_in_list_by_hierarchy", label: "Not in list by hierarchy", list: true, hierarchy: true},
    {op: "is_null", label: "Is empty", unary: true},
    {op: "is_not_null", label: "Is filled", unary: true},
]

export function comparisonEnumToOp$(value$: unknown): SkdComparisonOp$ {
    const raw$ = isRef$(value$) ? refTarget$(value$) : value$
    if (raw$ === q_comparison.equal$) return "eq"
    if (raw$ === q_comparison.not_equal$) return "ne"
    if (raw$ === q_comparison.greater$) return "gt"
    if (raw$ === q_comparison.greater_or_equal$) return "ge"
    if (raw$ === q_comparison.less$) return "lt"
    if (raw$ === q_comparison.less_or_equal$) return "le"
    if (raw$ === q_comparison.in_list$) return "in"
    if (raw$ === q_comparison.not_in_list$) return "not_in"
    if (raw$ === q_comparison.like$) return "like"
    if (raw$ === q_comparison.not_like$) return "not_like"
    if (raw$ === q_comparison.contains$) return "contains"
    if (raw$ === q_comparison.not_contains$) return "not_contains"
    if (raw$ === q_comparison.begins_with$) return "begins_with"
    if (raw$ === q_comparison.not_begins_with$) return "not_begins_with"
    if (raw$ === q_comparison.in_hierarchy$) return "in_hierarchy"
    if (raw$ === q_comparison.not_in_hierarchy$) return "not_in_hierarchy"
    if (raw$ === q_comparison.in_list_by_hierarchy$) return "in_list_by_hierarchy"
    if (raw$ === q_comparison.not_in_list_by_hierarchy$) return "not_in_list_by_hierarchy"
    if (raw$ === q_comparison.not_filled$) return "is_null"
    if (raw$ === q_comparison.filled$) return "is_not_null"
    return "eq"
}

export function opToComparisonEnum$(op$: SkdComparisonOp$): q_comparison {
    switch (op$) {
        case "eq": return q_comparison.equal$
        case "ne": return q_comparison.not_equal$
        case "gt": return q_comparison.greater$
        case "ge": return q_comparison.greater_or_equal$
        case "lt": return q_comparison.less$
        case "le": return q_comparison.less_or_equal$
        case "in": return q_comparison.in_list$
        case "not_in": return q_comparison.not_in_list$
        case "like": return q_comparison.like$
        case "not_like": return q_comparison.not_like$
        case "contains": return q_comparison.contains$
        case "not_contains": return q_comparison.not_contains$
        case "begins_with": return q_comparison.begins_with$
        case "not_begins_with": return q_comparison.not_begins_with$
        case "in_hierarchy": return q_comparison.in_hierarchy$
        case "not_in_hierarchy": return q_comparison.not_in_hierarchy$
        case "in_list_by_hierarchy": return q_comparison.in_list_by_hierarchy$
        case "not_in_list_by_hierarchy": return q_comparison.not_in_list_by_hierarchy$
        case "is_null": return q_comparison.not_filled$
        case "is_not_null": return q_comparison.filled$
    }
}

export function queryLanguageEnumToString$(value$: unknown): "sql" | "onec" {
    if (typeof value$ === "string") return value$.toLowerCase() === "onec" ? "onec" : "sql"
    const raw$ = value$ instanceof q_dynamic_query_language ? value$.ref$ : value$
    return raw$ != null && raw$ === q_dynamic_query_language.onec$?.ref$ ? "onec" : "sql"
}

export function viewModeEnumToString$(value$: unknown): SkdSettingsViewMode$ {
    if (typeof value$ === "string") {
        const norm = value$.toLowerCase()
        if (norm === "quick_access" || norm === "quickaccess") return "quick_access"
        if (norm === "normal") return "normal"
        if (norm === "inaccessible") return "inaccessible"
        return "auto"
    }
    const raw$ = value$ instanceof q_settings_item_view_mode ? value$.ref$ : value$
    if (raw$ != null && raw$ === q_settings_item_view_mode.quick_access$?.ref$) return "quick_access"
    if (raw$ != null && raw$ === q_settings_item_view_mode.normal$?.ref$) return "normal"
    if (raw$ != null && raw$ === q_settings_item_view_mode.inaccessible$?.ref$) return "inaccessible"
    return "auto"
}

export function stateEnumToString$(value$: unknown): SkdSettingsItemState$ {
    if (typeof value$ === "string") {
        const norm = value$.toLowerCase()
        if (norm === "disabled") return "disabled"
        if (norm === "deleted_by_user" || norm === "deletedbyuser") return "deleted_by_user"
        return "enabled"
    }
    const raw$ = value$ instanceof q_settings_item_state ? value$.ref$ : value$
    if (raw$ != null && raw$ === q_settings_item_state.disabled$?.ref$) return "disabled"
    if (raw$ != null && raw$ === q_settings_item_state.deleted_by_user$?.ref$) return "deleted_by_user"
    return "enabled"
}

// ---------------------------------------------------------------------------
// Numeric Field-Path Codecs (ID-Only Persistence; Zero String Field Names!)
// ---------------------------------------------------------------------------

export interface SkdFieldPathResolver$ {
    /** Resolve a dotted field path like "warehouse$.parent$.code$" into numeric [logicalId, attrId1, attrId2]. */
    pathToIds?: (path: string) => number[] | null
    /** Resolve numeric [logicalId, attrId1, attrId2] back into "warehouse$.parent$.code$". */
    idsToPath?: (ids: readonly number[]) => string | null
}

export function fieldPathToIds$(
    fieldPath: string,
    fields: readonly SkdFieldDescriptor$[],
    resolver?: SkdFieldPathResolver$,
    resources?: readonly {name: string; logicalId?: number}[],
): number[] | null {
    const directIdx = fields.findIndex(f => f.dataPath === fieldPath || f.field === fieldPath)
    if (directIdx >= 0) {
        const direct = fields[directIdx]
        if (Array.isArray(direct.pathIds) && direct.pathIds.length > 0 && direct.pathIds.every(n => Number.isSafeInteger(n) && n !== 0)) {
            return [...direct.pathIds]
        }
        if (Number.isSafeInteger(direct.logicalId) && direct.logicalId > 0) {
            return [direct.logicalId]
        }
        return [directIdx + 1]
    }
    if (resources) {
        const maxFieldId = fields.reduce((m, f, i) => Math.max(m, Number.isSafeInteger(f.logicalId) && f.logicalId > 0 ? f.logicalId : i + 1), 0)
        let extraOrd = 0
        for (const r of resources) {
            const inFields = fields.some(f => f.dataPath === r.name || f.field === r.name)
            if (!inFields) extraOrd++
            if (r.name === fieldPath) {
                const rid = Number.isSafeInteger(r.logicalId) && (r.logicalId as number) > 0
                    ? (r.logicalId as number)
                    : maxFieldId + extraOrd
                return [rid]
            }
        }
    }
    if (resolver?.pathToIds) {
        const resolved = resolver.pathToIds(fieldPath)
        if (resolved && resolved.length > 0 && resolved.every(n => Number.isSafeInteger(n) && n !== 0)) {
            return [...resolved]
        }
    }
    return null
}

export function idsToFieldPath$(
    pathIds: readonly number[],
    fields: readonly SkdFieldDescriptor$[],
    resolver?: SkdFieldPathResolver$,
    resources?: readonly {name: string; logicalId?: number}[],
): string | null {
    if (!Array.isArray(pathIds) || pathIds.length === 0) return null
    if (!pathIds.every(n => Number.isSafeInteger(n) && n !== 0)) return null
    if (pathIds.length === 1) {
        const found = fields.find((f, i) => (Number.isSafeInteger(f.logicalId) && f.logicalId > 0 ? f.logicalId : i + 1) === pathIds[0])
        if (found) return found.dataPath
        if (resources) {
            const maxFieldId = fields.reduce((m, f, i) => Math.max(m, Number.isSafeInteger(f.logicalId) && f.logicalId > 0 ? f.logicalId : i + 1), 0)
            let extraOrd = 0
            for (const r of resources) {
                const inFields = fields.some(f => f.dataPath === r.name || f.field === r.name)
                if (!inFields) extraOrd++
                const rid = Number.isSafeInteger(r.logicalId) && (r.logicalId as number) > 0
                    ? (r.logicalId as number)
                    : maxFieldId + extraOrd
                if (rid === pathIds[0]) return r.name
            }
        }
    } else {
        const exact = fields.find(
            f => Array.isArray(f.pathIds)
                && f.pathIds.length === pathIds.length
                && f.pathIds.every((id, idx) => id === pathIds[idx]),
        )
        if (exact) return exact.dataPath
    }
    if (resolver?.idsToPath) {
        return resolver.idsToPath(pathIds)
    }
    return null
}

export function resolveEffectiveViewMode$(
    viewMode: SkdSettingsViewMode$ | undefined,
    kind: SkdUserSettingItem$["kind"],
    useRestriction?: boolean,
): "quick_access" | "normal" | "inaccessible" {
    if (useRestriction === true) return "inaccessible"
    if (viewMode === "inaccessible") return "inaccessible"
    if (viewMode === "quick_access") return "quick_access"
    if (viewMode === "normal") return "normal"
    // Auto rule: visible report parameters default to quick_access; other user settings default to normal.
    return kind === "parameter" ? "quick_access" : "normal"
}

// ---------------------------------------------------------------------------
// Build UserSettings Catalog from Variant Settings (DataCompositionSettings -> UserSettings)
// ---------------------------------------------------------------------------

export function extractUserSettingsItems$(
    parameterDefs: readonly SkdReportSchemaParameterDto$[],
    variantFilters: readonly SkdFilterExpr$[] | undefined,
    fields: readonly SkdFieldDescriptor$[],
    currentParameters?: Record<string, SkdTypedValue$>,
    resolver?: SkdFieldPathResolver$,
): SkdUserSettingItem$[] {
    const items: SkdUserSettingItem$[] = []

    // 1. Parameters (excluding useRestriction / inaccessible)
    parameterDefs.forEach((p, idx) => {
        const effMode = resolveEffectiveViewMode$(p.viewMode, "parameter", p.useRestriction)
        if (effMode === "inaccessible") return
        const paramId = Number.isSafeInteger(p.paramId) && (p.paramId as number) > 0 ? (p.paramId as number) : idx + 1
        // SKV-08: Strictly numeric ID-only fallback matching PG `a_skd_extract_user_settings_catalog` ('param:' || paramId) — NEVER hash p.name!
        const userSettingId = p.userSettingId || `param:${paramId}`
        const value = currentParameters?.[p.name] ?? p.defaultValue
        items.push({
            userSettingId,
            kind: "parameter",
            presentation: p.userSettingPresentation || p.title || p.name,
            viewMode: p.viewMode ?? "auto",
            effectiveViewMode: effMode,
            state: p.state ?? "enabled",
            use: value !== undefined && value.kind !== "null",
            paramId,
            paramName: p.name,
            scalarKind: p.scalarKind,
            required: p.required === true,
            ...(p.availableValues && p.availableValues.length > 0 ? {availableValues: p.availableValues} : {}),
            ...(value ? {value} : {}),
        })
    })

    // 2. Filter items / groups marked with userSettingId (excluding inaccessible)
    const walkFilters = (list: readonly SkdFilterExpr$[] | undefined) => {
        if (!Array.isArray(list)) return
        for (const expr of list) {
            if (!expr || typeof expr !== "object") continue
            const effMode = resolveEffectiveViewMode$(expr.viewMode, expr.kind === "group" ? "filter_group" : "filter_item")
            if (effMode === "inaccessible") continue
            if (expr.userSettingId) {
                if (expr.kind === "cond") {
                    const desc = fields.find(f => f.dataPath === expr.field || f.field === expr.field)
                    const fieldIds = expr.fieldIds ?? fieldPathToIds$(expr.field, fields, resolver) ?? undefined
                    items.push({
                        userSettingId: expr.userSettingId,
                        kind: "filter_item",
                        presentation: expr.userSettingPresentation || desc?.title || expr.field,
                        viewMode: expr.viewMode ?? "normal",
                        effectiveViewMode: effMode,
                        state: expr.state ?? "enabled",
                        use: expr.use !== false,
                        leftValueReadOnly: true,
                        fieldIds,
                        fieldPath: desc?.dataPath ?? expr.field,
                        scalarKind: desc?.scalarKind ?? "string",
                        op: expr.op,
                        value: expr.value,
                    })
                } else {
                    items.push({
                        userSettingId: expr.userSettingId,
                        kind: "filter_group",
                        presentation: expr.userSettingPresentation || `Filter group (${expr.logic.toUpperCase()})`,
                        viewMode: expr.viewMode ?? "normal",
                        effectiveViewMode: effMode,
                        state: expr.state ?? "enabled",
                        use: expr.use !== false,
                        payload: expr,
                    })
                }
            } else if (expr.kind === "group") {
                walkFilters(expr.items)
            }
        }
    }
    walkFilters(variantFilters)

    return items
}

export function getQuickAccessItems$(items: readonly SkdUserSettingItem$[]): SkdUserSettingItem$[] {
    return items.filter(it => it.effectiveViewMode === "quick_access" && it.state !== "deleted_by_user")
}

export function getSimpleSettingsItems$(items: readonly SkdUserSettingItem$[]): SkdUserSettingItem$[] {
    return items.filter(it => (it.effectiveViewMode === "quick_access" || it.effectiveViewMode === "normal") && it.state !== "deleted_by_user")
}

// ---------------------------------------------------------------------------
// ID-Only Wire Encoding & Decoding (Strictly Numeric IDs + UUIDs + toJSON("0"))
// ---------------------------------------------------------------------------

function encodeFilterToIds$(
    expr: SkdFilterExpr$,
    fields: readonly SkdFieldDescriptor$[],
    resolver?: SkdFieldPathResolver$,
): Record<string, unknown> | null {
    if (expr.kind === "group") {
        const items = expr.items
            .map(child => encodeFilterToIds$(child, fields, resolver))
            .filter((x): x is Record<string, unknown> => x !== null)
        return {
            kind: "group",
            logic: expr.logic,
            items,
            ...(expr.use === false ? {use: false} : {use: true}),
            ...(expr.userSettingId ? {user_setting_id: expr.userSettingId} : {}),
            ...(expr.viewMode ? {view_mode: expr.viewMode} : {}),
            ...(expr.state ? {state: expr.state} : {}),
        }
    }
    const fieldIds = expr.fieldIds ?? fieldPathToIds$(expr.field, fields, resolver)
    if (!fieldIds) return null
    const rightIds = expr.rightFieldIds ?? (expr.rightField ? fieldPathToIds$(expr.rightField, fields, resolver) ?? undefined : undefined)
    return {
        kind: "cond",
        field_ids: fieldIds,
        op: expr.op,
        ...(expr.value !== undefined ? {value: expr.value} : {}),
        ...(rightIds ? {right_field_ids: rightIds} : {}),
        ...(expr.use === false ? {use: false} : {use: true}),
        ...(expr.userSettingId ? {user_setting_id: expr.userSettingId} : {}),
        ...(expr.viewMode ? {view_mode: expr.viewMode} : {}),
        ...(expr.state ? {state: expr.state} : {}),
    }
}

function decodeFilterFromIds$(
    raw: unknown,
    fields: readonly SkdFieldDescriptor$[],
    resolver: SkdFieldPathResolver$ | undefined,
    diagnostics: SkdRefreshDiagnostic$[],
    mode: "full" | "check_availability",
): SkdFilterExpr$ | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    const obj = raw as Record<string, unknown>
    if (obj.kind === "group") {
        const rawItems = Array.isArray(obj.items) ? obj.items : []
        const decodedItems: SkdFilterExpr$[] = []
        for (const child of rawItems) {
            const dec = decodeFilterFromIds$(child, fields, resolver, diagnostics, mode)
            if (dec) decodedItems.push(dec)
        }
        const logic = obj.logic === "or" || obj.logic === "not" ? obj.logic : "and"
        return {
            kind: "group",
            logic,
            items: decodedItems,
            use: obj.use !== false,
            ...(typeof obj.user_setting_id === "string" ? {userSettingId: obj.user_setting_id} : {}),
            ...(typeof obj.view_mode === "string" ? {viewMode: obj.view_mode as SkdSettingsViewMode$} : {}),
            ...(typeof obj.state === "string" ? {state: obj.state as SkdSettingsItemState$} : {}),
        }
    }
    const fieldIds = Array.isArray(obj.field_ids) ? obj.field_ids.map(Number) : []
    const fieldPath = idsToFieldPath$(fieldIds, fields, resolver)
    if (!fieldPath) {
        diagnostics.push({
            code: "missing_field",
            severity: "warning",
            message: `Saved filter field [${fieldIds.join(".")}] is no longer available and was disabled.`,
            pathIds: fieldIds,
            ...(typeof obj.user_setting_id === "string" ? {userSettingId: obj.user_setting_id} : {}),
        })
        return null
    }
    const desc = fields.find(f => f.dataPath === fieldPath)
    if (desc?.restrictions?.condition === false) {
        diagnostics.push({
            code: "restricted_field",
            severity: "warning",
            message: `Filtering on ${desc.title} is restricted; condition was disabled.`,
            pathIds: fieldIds,
        })
        if (mode === "full") return null
    }
    const rightIds = Array.isArray(obj.right_field_ids) ? obj.right_field_ids.map(Number) : undefined
    const rightField = rightIds ? idsToFieldPath$(rightIds, fields, resolver) ?? undefined : undefined
    return {
        kind: "cond",
        field: fieldPath,
        fieldIds,
        op: (typeof obj.op === "string" ? obj.op : "eq") as SkdComparisonOp$,
        ...(obj.value !== undefined ? {value: obj.value as SkdTypedValue$ | SkdTypedValue$[]} : {}),
        ...(rightField ? {rightField, rightFieldIds: rightIds} : {}),
        use: desc?.restrictions?.condition === false ? false : obj.use !== false,
        ...(typeof obj.user_setting_id === "string" ? {userSettingId: obj.user_setting_id} : {}),
        ...(typeof obj.view_mode === "string" ? {viewMode: obj.view_mode as SkdSettingsViewMode$} : {}),
        ...(typeof obj.state === "string" ? {state: obj.state as SkdSettingsItemState$} : {}),
    }
}

/**
 * Encode `UserSettings` (and optional additional settings) strictly as numeric IDs + UUIDs.
 * ZERO string field names, class names, or JS property names appear in the returned wire object.
 */
export function encodeSkdUserSettingsWire$(
    payload: SkdUserSettingsPayload$,
    fields: readonly SkdFieldDescriptor$[],
    parameterDefs: readonly SkdReportSchemaParameterDto$[],
    baseUserItems: readonly SkdUserSettingItem$[] = [],
    resolver?: SkdFieldPathResolver$,
    resources?: readonly {name: string; logicalId?: number}[],
): SkdUserSettingsWire$ {
    const wireItems: SkdUserSettingsItemWire$[] = []
    const byId = new Map(baseUserItems.map(it => [it.userSettingId, it]))
    const handledParamNames = new Set<string>()
    const handledFilterIds = new Set<string>()

    // 1. UserSettings overrides keyed by userSettingId (parameters + individual filter items)
    if (payload.userSettingOverrides && Array.isArray(payload.userSettingOverrides)) {
        for (const ov of payload.userSettingOverrides) {
            const base = byId.get(ov.userSettingId)
            if (base && base.viewMode === "inaccessible") continue
            const kind = ov.kind ?? base?.kind ?? "filter_item"
            if (kind === "parameter") {
                const paramDef = parameterDefs.find((p, i) =>
                    (p.userSettingId && p.userSettingId === ov.userSettingId)
                    || (base?.paramId !== undefined && (p.paramId ?? i + 1) === base.paramId)
                    || (base?.paramName !== undefined && p.name === base.paramName),
                )
                const paramIdx = paramDef ? parameterDefs.indexOf(paramDef) : -1
                const paramId = paramDef ? (paramDef.paramId ?? paramIdx + 1) : base?.paramId
                if (paramDef) handledParamNames.add(paramDef.name)
                wireItems.push({
                    user_setting_id: ov.userSettingId,
                    kind: "parameter",
                    use: ov.use !== false,
                    ...(ov.state ? {state: ov.state} : {}),
                    ...(paramId ? {param_id: paramId} : {}),
                    ...(ov.value !== undefined ? {value: ov.value} : {}),
                })
            } else if (kind === "filter_item") {
                handledFilterIds.add(ov.userSettingId)
                // leftValue is read-only on individual userSettingId filter items -> always take base fieldIds!
                const resolvedBaseIds = base?.fieldPath ? fieldPathToIds$(base.fieldPath, fields, resolver) : null
                const fieldIds = base?.fieldIds ?? resolvedBaseIds ?? ov.fieldIds
                wireItems.push({
                    user_setting_id: ov.userSettingId,
                    kind: "filter_item",
                    use: ov.use !== false,
                    ...(ov.state ? {state: ov.state} : {}),
                    ...(fieldIds ? {field_ids: fieldIds} : {}),
                    op: ov.op ?? base?.op ?? "eq",
                    ...(ov.value !== undefined ? {value: ov.value} : {}),
                })
            }
        }
    }

    // 2. Encode parameters by numeric param_id / user_setting_id (NEVER string parameter name)
    const parameterIds: Record<string, SkdTypedValue$> = {}
    if (payload.parameters) {
        for (const [name, val] of Object.entries(payload.parameters)) {
            if (handledParamNames.has(name)) continue
            const idx = parameterDefs.findIndex(p => p.name === name)
            if (idx < 0) continue
            const p = parameterDefs[idx]
            if (resolveEffectiveViewMode$(p.viewMode, "parameter", p.useRestriction) === "inaccessible") continue
            const paramId = p.paramId ?? idx + 1
            const normalizedVal: SkdTypedValue$ = val ?? {kind: "null", raw: null}
            parameterIds[String(paramId)] = normalizedVal
            const baseParam = baseUserItems.find(it => it.kind === "parameter" && it.paramId === paramId)
            if (baseParam) {
                wireItems.push({
                    user_setting_id: baseParam.userSettingId,
                    kind: "parameter",
                    use: normalizedVal.kind !== "null",
                    param_id: paramId,
                    value: normalizedVal,
                })
            }
        }
    }

    // 3. Encode additional_settings using strictly numeric path IDs
    const additional: NonNullable<SkdUserSettingsWire$["additional_settings"]> = {}
    if (Object.keys(parameterIds).length > 0) additional.parameter_ids = parameterIds

    if (Array.isArray(payload.selection)) {
        additional.selection_ids = payload.selection
            .map(p => fieldPathToIds$(p, fields, resolver))
            .filter((ids): ids is number[] => ids !== null)
    }
    if (Array.isArray(payload.order)) {
        additional.order_ids = payload.order
            .map(o => {
                const ids = fieldPathToIds$(o.field, fields, resolver)
                return ids ? {field_ids: ids, dir: o.dir} : null
            })
            .filter((x): x is {field_ids: number[]; dir: "asc" | "desc"} => x !== null)
    }
    if (Array.isArray(payload.filter)) {
        const encodedFilters: unknown[] = []
        for (const flt of payload.filter) {
            if (flt.userSettingId && handledFilterIds.has(flt.userSettingId)) continue
            const enc = encodeFilterToIds$(flt, fields, resolver)
            if (enc) encodedFilters.push(enc)
        }
        additional.filter_ids = encodedFilters
    }
    if (Array.isArray(payload.groupFilters)) {
        additional.group_filter_ids = payload.groupFilters
            .map(gf => {
                const groupIds = fieldPathToIds$(gf.groupField, fields, resolver, resources)
                const fieldIds = fieldPathToIds$(gf.field, fields, resolver, resources)
                if (!groupIds || !fieldIds) return null
                return {
                    group_field_ids: groupIds,
                    field_ids: fieldIds,
                    op: gf.op,
                    ...(gf.value !== undefined ? {value: gf.value} : {}),
                    ...(gf.use !== undefined ? {use: gf.use} : {}),
                }
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
    }
    if (Array.isArray(payload.groupFields)) {
        additional.group_field_ids = payload.groupFields
            .map(g => fieldPathToIds$(g, fields, resolver))
            .filter((ids): ids is number[] => ids !== null)
    }
    if (payload.groupTypes && typeof payload.groupTypes === "object") {
        const gtEntries: {field_ids: number[]; group_type: "items" | "hierarchy" | "hierarchy_only"}[] = []
        for (const [gField, gType] of Object.entries(payload.groupTypes)) {
            if (gType !== "items" && gType !== "hierarchy" && gType !== "hierarchy_only") continue
            const ids = fieldPathToIds$(gField, fields, resolver)
            if (ids) gtEntries.push({field_ids: ids, group_type: gType})
        }
        if (gtEntries.length > 0) additional.group_type_ids = gtEntries
    }
    if (payload.pivot !== undefined) {
        if (payload.pivot && payload.pivot.rowField && payload.pivot.colField) {
            const rowIds = fieldPathToIds$(payload.pivot.rowField, fields, resolver)
            const colIds = fieldPathToIds$(payload.pivot.colField, fields, resolver)
            additional.pivot_ids = rowIds && colIds ? {row_field_ids: rowIds, col_field_ids: colIds} : null
        } else {
            additional.pivot_ids = null
        }
    }
    if (payload.detailMode) additional.detail_mode = payload.detailMode
    if (typeof payload.includeDetails === "boolean") additional.include_details = payload.includeDetails
    if (typeof payload.showGrandTotal === "boolean") additional.show_grand_total = payload.showGrandTotal
    if (payload.totalsPlacement) additional.totals_placement = payload.totalsPlacement
    if (Array.isArray(payload.resources)) {
        additional.resource_ids = payload.resources
            .map(r => fieldPathToIds$(r, fields, resolver, resources))
            .filter((ids): ids is number[] => ids !== null)
    }
    if (Array.isArray(payload.appearance)) {
        additional.appearance_ids = payload.appearance.map((rule: any) => {
            const targetIds = Array.isArray(rule?.fields)
                ? rule.fields.map((f: string) => fieldPathToIds$(f, fields, resolver)).filter((x: number[] | null): x is number[] => x !== null)
                : []
            const flts = Array.isArray(rule?.filter)
                ? rule.filter.map((f: SkdFilterExpr$) => encodeFilterToIds$(f, fields, resolver)).filter(Boolean)
                : []
            return {
                ...(typeof rule?.presentation === "string" ? {presentation: rule.presentation} : {}),
                use: rule?.use !== false,
                field_ids: targetIds,
                filter_ids: flts,
                style: rule?.style ?? {},
            }
        })
    }

    return {
        version: 1,
        items: wireItems,
        ...(Object.keys(additional).length > 0 ? {additional_settings: additional} : {}),
    }
}

export interface SkdDecodedUserSettingsResult$ {
    payload: SkdUserSettingsPayload$
    diagnostics: SkdRefreshDiagnostic$[]
    repaired: boolean
}

/**
 * Decode ID-only `SkdUserSettingsWire$` back into runtime `SkdUserSettingsPayload$`
 * and perform `SettingsComposer.Refresh(mode)` against current published fields & parameters.
 *
 * Guarantees:
 * - Strictly resilient to JS minification (only numeric IDs & UUIDs read from wire).
 * - `inaccessible` items are NEVER applied or unlocked.
 * - `leftValue` of individual `userSettingId` filter items is locked to the base variant's field.
 * - Removed/restricted fields are softly disabled or pruned with diagnostics; valid settings survive!
 */
function isEnabledByFunctionalOptions$(
    item: {functionalOptionsParameter?: string; functionalOptions?: readonly string[]} | undefined,
    optionsMap?: Readonly<Record<string, boolean>>,
): string | null {
    if (!item || !optionsMap) return null
    if (item.functionalOptionsParameter && optionsMap[item.functionalOptionsParameter] === false) {
        return item.functionalOptionsParameter
    }
    if (Array.isArray(item.functionalOptions)) {
        for (const opt of item.functionalOptions) {
            if (optionsMap[opt] === false) return opt
        }
    }
    return null
}

export function decodeAndRefreshSkdUserSettingsWire$(
    wire: SkdUserSettingsWire$,
    fields: readonly SkdFieldDescriptor$[],
    parameterDefs: readonly SkdReportSchemaParameterDto$[],
    baseUserItems: readonly SkdUserSettingItem$[] = [],
    options: {
        mode?: "full" | "check_availability"
        resolver?: SkdFieldPathResolver$
        inaccessibleIds?: ReadonlySet<string>
        resources?: readonly {name: string; logicalId?: number}[]
        functionalOptions?: Readonly<Record<string, boolean>>
    } = {},
): SkdDecodedUserSettingsResult$ {
    const mode = options.mode ?? "check_availability"
    const diagnostics: SkdRefreshDiagnostic$[] = []
    const payload: SkdUserSettingsPayload$ = {}
    const params: Record<string, SkdTypedValue$> = {}
    const userSettingOverrides: NonNullable<SkdUserSettingsPayload$["userSettingOverrides"]> = []
    const baseById = new Map(baseUserItems.map(it => [it.userSettingId, it]))
    const inaccessibleIds = options.inaccessibleIds ?? new Set<string>()

    // 1. Decode UserSettings items by user_setting_id
    for (const item of Array.isArray(wire.items) ? wire.items : []) {
        if (!item || typeof item.user_setting_id !== "string") continue
        if (inaccessibleIds.has(item.user_setting_id)) {
            diagnostics.push({
                code: "inaccessible_stripped",
                severity: "info",
                message: `Inaccessible user setting ${item.user_setting_id} was ignored.`,
                userSettingId: item.user_setting_id,
            })
            continue
        }
        const base = baseById.get(item.user_setting_id)
        if (item.kind === "parameter") {
            const pIdx = parameterDefs.findIndex((p, idx) =>
                (p.userSettingId && p.userSettingId === item.user_setting_id)
                || (item.param_id !== undefined && (p.paramId ?? idx + 1) === item.param_id),
            )
            if (pIdx < 0) {
                diagnostics.push({
                    code: "missing_parameter",
                    severity: "warning",
                    message: `Saved parameter #${item.param_id ?? item.user_setting_id} is no longer in the report.`,
                    userSettingId: item.user_setting_id,
                })
                continue
            }
            const pDef = parameterDefs[pIdx]
            const disabledOpt = isEnabledByFunctionalOptions$(pDef, options.functionalOptions)
            if (disabledOpt) {
                diagnostics.push({
                    code: "functional_option_disabled",
                    severity: "info",
                    functionalOption: disabledOpt,
                    message: `Parameter ${pDef.title || pDef.name} is disabled by functional option '${disabledOpt}'.`,
                    userSettingId: item.user_setting_id,
                })
                continue
            }
            if (resolveEffectiveViewMode$(pDef.viewMode, "parameter", pDef.useRestriction) === "inaccessible") {
                diagnostics.push({
                    code: "inaccessible_stripped",
                    severity: "info",
                    message: `Parameter ${pDef.title || pDef.name} is inaccessible and cannot be overridden.`,
                    userSettingId: item.user_setting_id,
                })
                continue
            }
            if (item.use && item.value && !Array.isArray(item.value)) {
                params[pDef.name] = item.value
            }
            userSettingOverrides.push({
                userSettingId: item.user_setting_id,
                kind: "parameter",
                use: item.use !== false,
                ...(item.state ? {state: item.state} : {}),
                ...(item.value !== undefined ? {value: item.value} : {}),
            })
        } else if (item.kind === "filter_item") {
            // Left value is strictly read-only from base variant item when bound by user_setting_id!
            const fieldIds = base?.fieldIds ?? item.field_ids
            const fieldPath = base?.fieldPath ?? (fieldIds ? idsToFieldPath$(fieldIds, fields, options.resolver) : null)
            if (!fieldPath) {
                diagnostics.push({
                    code: "missing_field",
                    severity: "warning",
                    message: `Saved user filter ${item.user_setting_id} references an unavailable field.`,
                    userSettingId: item.user_setting_id,
                    pathIds: fieldIds,
                })
                continue
            }
            const fDesc = fields.find(f => f.dataPath === fieldPath)
            const disabledFieldOpt = isEnabledByFunctionalOptions$(fDesc, options.functionalOptions)
            if (disabledFieldOpt) {
                diagnostics.push({
                    code: "functional_option_disabled",
                    severity: "info",
                    functionalOption: disabledFieldOpt,
                    message: `Filter field ${fDesc?.title || fieldPath} is disabled by functional option '${disabledFieldOpt}'.`,
                    userSettingId: item.user_setting_id,
                    pathIds: fieldIds,
                })
                continue
            }
            userSettingOverrides.push({
                userSettingId: item.user_setting_id,
                kind: "filter_item",
                use: item.use !== false,
                ...(item.state ? {state: item.state} : {}),
                ...(fieldIds ? {fieldIds} : {}),
                op: item.op ?? base?.op ?? "eq",
                ...(item.value !== undefined ? {value: item.value} : {}),
            })
        }
    }

    if (userSettingOverrides.length > 0) {
        payload.userSettingOverrides = userSettingOverrides
    }

    // 2. Decode additional_settings strictly by numeric IDs
    const add = wire.additional_settings
    if (add && typeof add === "object") {
        if (add.parameter_ids && typeof add.parameter_ids === "object") {
            for (const [idStr, val] of Object.entries(add.parameter_ids)) {
                const pid = Number(idStr)
                const pDef = parameterDefs.find((p, idx) => (p.paramId ?? idx + 1) === pid)
                if (!pDef) {
                    diagnostics.push({
                        code: "missing_parameter",
                        severity: "warning",
                        message: `Saved parameter #${idStr} no longer exists.`,
                    })
                    continue
                }
                if (resolveEffectiveViewMode$(pDef.viewMode, "parameter", pDef.useRestriction) === "inaccessible") continue
                const disabledParamOpt = isEnabledByFunctionalOptions$(pDef, options.functionalOptions)
                if (disabledParamOpt) {
                    diagnostics.push({
                        code: "functional_option_disabled",
                        severity: "info",
                        functionalOption: disabledParamOpt,
                        message: `Parameter ${pDef.title || pDef.name} is disabled by functional option '${disabledParamOpt}'.`,
                    })
                    continue
                }
                if (!(pDef.name in params)) params[pDef.name] = val
            }
        }
        if (Array.isArray(add.selection_ids)) {
            const sel: string[] = []
            for (const ids of add.selection_ids) {
                const path = idsToFieldPath$(ids, fields, options.resolver)
                if (!path) {
                    diagnostics.push({
                        code: "missing_field",
                        severity: "warning",
                        message: `Selected field [${ids.join(".")}] is no longer available.`,
                        pathIds: ids,
                    })
                    continue
                }
                const desc = fields.find(f => f.dataPath === path)
                const disabledSelOpt = isEnabledByFunctionalOptions$(desc, options.functionalOptions)
                if (disabledSelOpt) {
                    diagnostics.push({
                        code: "functional_option_disabled",
                        severity: "info",
                        functionalOption: disabledSelOpt,
                        message: `Selected field ${desc?.title || path} is disabled by functional option '${disabledSelOpt}'.`,
                        pathIds: ids,
                    })
                    continue
                }
                if (desc?.restrictions?.field === false) {
                    diagnostics.push({code: "restricted_field", severity: "warning", message: `Selection of ${desc.title} is restricted.`, pathIds: ids})
                    continue
                }
                sel.push(path)
            }
            payload.selection = sel
        }
        if (Array.isArray(add.order_ids)) {
            const ord: {field: string; dir: "asc" | "desc"}[] = []
            for (const o of add.order_ids) {
                const path = idsToFieldPath$(o.field_ids, fields, options.resolver)
                if (!path) {
                    diagnostics.push({code: "missing_field", severity: "warning", message: `Order field [${o.field_ids.join(".")}] is no longer available.`, pathIds: o.field_ids})
                    continue
                }
                ord.push({field: path, dir: o.dir === "desc" ? "desc" : "asc"})
            }
            payload.order = ord
        }
        if (Array.isArray(add.filter_ids)) {
            const flts: SkdFilterExpr$[] = []
            for (const rawFlt of add.filter_ids) {
                const dec = decodeFilterFromIds$(rawFlt, fields, options.resolver, diagnostics, mode)
                if (dec) flts.push(dec)
            }
            payload.filter = flts
        }
        if (Array.isArray(add.group_filter_ids)) {
            const gfs: NonNullable<SkdUserSettingsPayload$["groupFilters"]> = []
            for (const gf of add.group_filter_ids) {
                const groupField = idsToFieldPath$(gf.group_field_ids, fields, options.resolver, options.resources)
                const field = idsToFieldPath$(gf.field_ids, fields, options.resolver, options.resources)
                if (!groupField || !field) {
                    diagnostics.push({
                        code: "missing_field",
                        severity: "warning",
                        message: `Group filter [${gf.group_field_ids.join(".")} -> ${gf.field_ids.join(".")}] is no longer available.`,
                        pathIds: !groupField ? gf.group_field_ids : gf.field_ids,
                    })
                    continue
                }
                gfs.push({groupField, field, op: gf.op, ...(gf.value !== undefined ? {value: gf.value} : {}), ...(gf.use !== undefined ? {use: gf.use} : {})})
            }
            payload.groupFilters = gfs
        }
        if (Array.isArray(add.group_field_ids)) {
            const gfs: string[] = []
            for (const ids of add.group_field_ids) {
                const path = idsToFieldPath$(ids, fields, options.resolver)
                if (!path) {
                    diagnostics.push({code: "missing_field", severity: "warning", message: `Group field [${ids.join(".")}] is no longer available.`, pathIds: ids})
                    continue
                }
                gfs.push(path)
            }
            payload.groupFields = gfs
        }
        if (Array.isArray(add.group_type_ids)) {
            const gts: Record<string, "items" | "hierarchy" | "hierarchy_only"> = {}
            for (const gt of add.group_type_ids) {
                if (!gt || !Array.isArray(gt.field_ids)) continue
                const gType = gt.group_type
                if (gType !== "items" && gType !== "hierarchy" && gType !== "hierarchy_only") continue
                const path = idsToFieldPath$(gt.field_ids, fields, options.resolver)
                if (!path) {
                    diagnostics.push({code: "missing_field", severity: "warning", message: `Group type field [${gt.field_ids.join(".")}] is no longer available.`, pathIds: gt.field_ids})
                    continue
                }
                gts[path] = gType
            }
            if (Object.keys(gts).length > 0) payload.groupTypes = gts
        }
        if (add.pivot_ids !== undefined) {
            if (add.pivot_ids && Array.isArray(add.pivot_ids.row_field_ids) && Array.isArray(add.pivot_ids.col_field_ids)) {
                const rowField = idsToFieldPath$(add.pivot_ids.row_field_ids, fields, options.resolver)
                const colField = idsToFieldPath$(add.pivot_ids.col_field_ids, fields, options.resolver)
                if (rowField && colField) {
                    payload.pivot = {rowField, colField}
                } else {
                    payload.pivot = null
                    diagnostics.push({code: "missing_field", severity: "warning", message: "Saved pivot axis is no longer available; pivot cleared."})
                }
            } else {
                payload.pivot = null
            }
        }
        if (add.detail_mode === "records" || add.detail_mode === "aggregated") payload.detailMode = add.detail_mode
        if (typeof add.include_details === "boolean") payload.includeDetails = add.include_details
        if (typeof add.show_grand_total === "boolean") payload.showGrandTotal = add.show_grand_total
        if (add.totals_placement === "begin" || add.totals_placement === "end" || add.totals_placement === "none") payload.totalsPlacement = add.totals_placement
        if (Array.isArray(add.resource_ids)) {
            const res: string[] = []
            for (const ids of add.resource_ids) {
                const path = idsToFieldPath$(ids, fields, options.resolver, options.resources)
                if (!path) {
                    diagnostics.push({code: "missing_field", severity: "warning", message: `Resource [${ids.join(".")}] is no longer available.`, pathIds: ids})
                    continue
                }
                res.push(path)
            }
            payload.resources = res
        }
        if (Array.isArray(add.appearance_ids)) {
            payload.appearance = add.appearance_ids.map((r: any) => {
                const targetFields = Array.isArray(r?.field_ids)
                    ? r.field_ids.map((ids: number[]) => idsToFieldPath$(ids, fields, options.resolver)).filter((x: string | null): x is string => x !== null)
                    : []
                const flts = Array.isArray(r?.filter_ids)
                    ? r.filter_ids.map((f: unknown) => decodeFilterFromIds$(f, fields, options.resolver, diagnostics, mode)).filter(Boolean)
                    : []
                return {
                    ...(typeof r?.presentation === "string" ? {presentation: r.presentation} : {}),
                    use: r?.use !== false,
                    fields: targetFields,
                    filter: flts,
                    style: r?.style ?? {},
                }
            })
        }
    }

    if (Object.keys(params).length > 0) payload.parameters = params

    return {
        payload,
        diagnostics,
        repaired: diagnostics.length > 0,
    }
}

// ---------------------------------------------------------------------------
// Canonical q_schema -> SkdReportSchemaDto$ Conversion (SKB-06)
// ---------------------------------------------------------------------------

export function qSchemaToReportDto$(
    schema$: q_schema,
    reportCode: string,
    reportName?: string,
): Partial<SkdReportSchemaDto$> {
    const out: Record<string, unknown> = {
        reportCode,
        ...(reportName ? {reportName} : {}),
    }
    const fields: Record<string, unknown>[] = []
    let queryText = ""
    let queryLanguage: "sql" | "onec" = "sql"

    const dataSets$ = (schema$ as any)?.[STORE_PATH]?.data_sets$ ?? schema$.data_sets$
    if (dataSets$) {
        for (const row$ of dataSets$.iterate?.(true) ?? []) {
            const dsQuery = (row$ as any)?.query$ ?? (row$ as any)?.[STORE_PATH]?.query$
            if (dsQuery) {
                const qText = dsQuery.query$
                if (typeof qText === "string" && qText.trim()) queryText = qText
                queryLanguage = queryLanguageEnumToString$(dsQuery.query_language$)
                const dsFields = dsQuery.fields$
                if (dsFields) {
                    let ord = 1
                    for (const fRow of dsFields.iterate?.(true) ?? []) {
                        const f = (fRow as any)?.field$ ?? (fRow as any)?.[STORE_PATH]?.field$
                        if (!f) continue
                        const logicalId = Number(f.logical_id$) > 0 ? Number(f.logical_id$) : ord
                        const fieldName = String(f.field$ || f.data_path$ || `field_${ord}`)
                        const dataPath = String(f.data_path$ || fieldName)
                        const restr = f.use_restriction$
                        const role = f.role$
                        fields.push({
                            logicalId,
                            field: fieldName,
                            dataPath,
                            title: String(f.title$ || dataPath),
                            ordinal: ord++,
                            ...(restr ? {
                                restrictions: {
                                    field: restr.field$ !== true,
                                    condition: restr.condition$ !== true,
                                    group: restr.group$ !== true,
                                    order: restr.order$ !== true,
                                },
                            } : {}),
                            ...(role ? {
                                role: {
                                    dimension: role.dimension$ === true,
                                    required: role.required$ === true,
                                    ...(role.period_number$ > 0 ? {periodNumber: Number(role.period_number$)} : {}),
                                    ...(role.balance_group_name$ ? {balanceGroup: String(role.balance_group_name$)} : {}),
                                },
                            } : {}),
                        })
                    }
                }
            }
        }
    }

    const parameters: SkdReportSchemaParameterDto$[] = []
    const paramsTbl = (schema$ as any)?.[STORE_PATH]?.parameters$ ?? schema$.parameters$
    if (paramsTbl) {
        let pid = 1
        for (const pRow of paramsTbl) {
            const name = String((pRow as any).name$ ?? "")
            if (!name) continue
            parameters.push({
                paramId: pid++,
                name,
                title: String((pRow as any).title$ || name),
                scalarKind: "string",
                required: false,
                useRestriction: (pRow as any).use_restriction$ === true,
                ...(typeof (pRow as any).expression$ === "string" && (pRow as any).expression$ ? {expression: (pRow as any).expression$} : {}),
                availableAsField: (pRow as any).available_as_field$ === true,
            })
        }
    }

    if (queryText) out.queryText = queryText
    out.queryLanguage = queryLanguage
    if (fields.length) out.fields = fields
    if (parameters.length) out.parameters = parameters
    return out as Partial<SkdReportSchemaDto$>
}
