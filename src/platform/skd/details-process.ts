/**
 * Pure `DataCompositionDetailsProcess` (SKB-11).
 *
 * Implements all 6 platform detail actions:
 *   1. `drill_down`       — drill down by chosen field (incl. dot-walk) or detail records -> opens new tab with FixedSettings
 *   2. `open_value`       — open persistent object card for a genuine Ref value
 *   3. `filter`           — filter by clicked value (`eq`) or multi-selected cell values (`in`)
 *   4. `order`            — sort ascending / descending (incl. toggling on column header click)
 *   5. `group`            — group report by clicked field
 *   6. `apply_appearance` — highlight matching cells via Conditional Appearance
 *
 * Target routing rules:
 *   - Updates `UserSettings` when a matching accessible `userSettingId` item or collection exists
 *     (never touching `inaccessible$` items).
 *   - Otherwise returns an updated `Settings` draft payload.
 */
import type {SkdUserSettingOverride$, SkdUserSettingsPayload$} from "./client"
import type {
    SkdComparisonOp$,
    SkdDetailsProcessActionKind$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdTypedValue$,
    SkdUserSettingItem$,
} from "./types"

type SkdFilterCond$ = Extract<SkdFilterExpr$, {kind: "cond"}>

export interface SkdDetailsProcessInput$ {
    action: Exclude<SkdDetailsProcessActionKind$, "drill_down" | "open_value">
    field: string
    /** Single clicked value or multiple selected values (for multi-cell Filter -> `in`). */
    values?: SkdTypedValue$[]
    /** Explicit direction for `order` (if omitted, toggles asc <-> desc based on current order). */
    orderDir?: "asc" | "desc"
    /** Optional highlight style for `apply_appearance`. */
    appearanceStyle?: {backColor?: string; textColor?: string; bold?: boolean}
    /** Current effective Settings payload. */
    currentSettings: SkdUserSettingsPayload$
    /** Current UserSettings catalog (quick_access / normal / inaccessible). */
    userSettingsCatalog?: readonly SkdUserSettingItem$[]
    /** Current field catalog for ID resolution & restriction checks. */
    fields?: readonly SkdFieldDescriptor$[]
}

export interface SkdDetailsProcessOutcome$ {
    /** Whether the mutation targets UserSettings overrides or full Settings. */
    target: "user_settings" | "settings"
    /** Updated Settings payload ready to persist & execute. */
    nextSettings: SkdUserSettingsPayload$
    /** Updated UserSettings overrides (when `target === "user_settings"`). */
    nextOverrides?: SkdUserSettingOverride$[]
    /** Human summary of the applied action. */
    summary: string
}

function dedupeTypedValues$(values: readonly SkdTypedValue$[]): SkdTypedValue$[] {
    const seen = new Set<string>()
    const out: SkdTypedValue$[] = []
    for (const v of values) {
        if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) continue
        const key = `${v.kind}:${String(v.raw)}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push(v)
    }
    return out
}

function cloneSettings$(s: SkdUserSettingsPayload$): SkdUserSettingsPayload$ {
    return {
        ...s,
        ...(s.selection ? {selection: [...s.selection]} : {}),
        ...(s.order ? {order: s.order.map(o => ({...o}))} : {}),
        ...(s.filter ? {filter: structuredClone(s.filter)} : {}),
        ...(s.groupFilters ? {groupFilters: structuredClone(s.groupFilters)} : {}),
        ...(s.groupFields ? {groupFields: [...s.groupFields]} : {}),
        ...(s.parameters ? {parameters: {...s.parameters}} : {}),
        ...(s.appearance ? {appearance: structuredClone(s.appearance)} : {}),
        ...(s.userSettingOverrides ? {userSettingOverrides: structuredClone(s.userSettingOverrides)} : {}),
    }
}

export function applyDetailsProcessAction$(input: SkdDetailsProcessInput$): SkdDetailsProcessOutcome$ {
    const next = cloneSettings$(input.currentSettings)
    const catalog = input.userSettingsCatalog ?? []
    const fieldMeta = input.fields?.find(f => f.dataPath === input.field || f.field === input.field)
    const fieldTitle = fieldMeta?.title ?? input.field

    if (input.action === "filter") {
        if (fieldMeta?.restrictions?.condition === false) {
            throw new Error(`Filtering is restricted on field '${fieldTitle}'.`)
        }
        const vals = dedupeTypedValues$(input.values ?? [])
        const isNullTarget = vals.length === 0 && (input.values ?? []).some(v => v.kind === "null" || v.raw == null)
        const op: SkdComparisonOp$ = isNullTarget ? "is_null" : vals.length > 1 ? "in" : "eq"
        const value = isNullTarget ? undefined : vals.length > 1 ? vals : vals[0]

        // If an accessible filter_item UserSetting exists for this field (NOT inaccessible!), update UserSettings!
        const matchingItem = catalog.find(it =>
            it.kind === "filter_item" &&
            (it.effectiveViewMode as string) !== "inaccessible" &&
            (it.fieldPath === input.field || (fieldMeta?.pathIds && it.fieldIds && JSON.stringify(it.fieldIds) === JSON.stringify(fieldMeta.pathIds))),
        )
        const hasAccessibleFilterCollection = catalog.some(it => it.kind === "filter" && (it.effectiveViewMode as string) !== "inaccessible")

        if (matchingItem) {
            const overrides = [...(next.userSettingOverrides ?? [])]
            const ov: SkdUserSettingOverride$ = {
                userSettingId: matchingItem.userSettingId,
                kind: "filter_item",
                use: true,
                fieldIds: matchingItem.fieldIds ?? fieldMeta?.pathIds,
                op,
                ...(value !== undefined ? {value} : {}),
            }
            const idx = overrides.findIndex(x => x.userSettingId === matchingItem.userSettingId)
            if (idx >= 0) overrides[idx] = ov
            else overrides.push(ov)
            next.userSettingOverrides = overrides
            return {
                target: "user_settings",
                nextSettings: next,
                nextOverrides: overrides,
                summary: `Filtered ${fieldTitle} (${op}) via UserSettings`,
            }
        }

        const existingFilters: SkdFilterExpr$[] = [...(next.filter ?? [])]
        const cond: SkdFilterCond$ = {
            kind: "cond",
            field: input.field,
            op,
            ...(value !== undefined ? {value} : {}),
            use: true,
        }
        const existingIdx = existingFilters.findIndex(f => f.kind === "cond" && f.field === input.field && !f.userSettingId)
        if (existingIdx >= 0) existingFilters[existingIdx] = cond
        else existingFilters.push(cond)
        next.filter = existingFilters
        return {
            target: hasAccessibleFilterCollection ? "user_settings" : "settings",
            nextSettings: next,
            summary: `Filtered ${fieldTitle} (${op})`,
        }
    }

    if (input.action === "order") {
        if (fieldMeta?.restrictions?.order === false) {
            throw new Error(`Ordering is restricted on field '${fieldTitle}'.`)
        }
        const existing = [...(next.order ?? [])]
        const currentTop = existing[0]
        const nextDir: "asc" | "desc" = input.orderDir
            ?? (currentTop && currentTop.field === input.field && currentTop.dir === "asc" ? "desc" : "asc")
        const filtered = existing.filter(o => o.field !== input.field)
        next.order = [{field: input.field, dir: nextDir}, ...filtered]
        const hasAccessibleOrder = catalog.some(it => it.kind === "order" && (it.effectiveViewMode as string) !== "inaccessible")
        return {
            target: hasAccessibleOrder ? "user_settings" : "settings",
            nextSettings: next,
            summary: `Ordered by ${fieldTitle} (${nextDir})`,
        }
    }

    if (input.action === "group") {
        if (fieldMeta?.restrictions?.group === false) {
            throw new Error(`Grouping is restricted on field '${fieldTitle}'.`)
        }
        const currentGroups = [...(next.groupFields ?? [])]
        if (!currentGroups.includes(input.field)) {
            currentGroups.push(input.field)
        }
        next.groupFields = currentGroups
        next.pivot = null
        next.detailMode = "aggregated"
        next.includeDetails = false
        return {
            target: "settings",
            nextSettings: next,
            summary: `Grouped by ${fieldTitle}`,
        }
    }

    // apply_appearance
    const vals = dedupeTypedValues$(input.values ?? [])
    const cond: SkdFilterCond$ = vals.length > 1
        ? {kind: "cond", field: input.field, op: "in", value: vals, use: true}
        : vals.length === 1
            ? {kind: "cond", field: input.field, op: "eq", value: vals[0], use: true}
            : {kind: "cond", field: input.field, op: "is_null", use: true}
    const style = input.appearanceStyle ?? {backColor: "#FEF08A", bold: true}
    const rule = {
        use: true,
        fields: [input.field],
        filter: [cond],
        style,
    }
    next.appearance = [...(next.appearance ?? []), rule]
    const hasAccessibleAppearance = catalog.some(it => it.kind === "conditional_appearance" && (it.effectiveViewMode as string) !== "inaccessible")
    return {
        target: hasAccessibleAppearance ? "user_settings" : "settings",
        nextSettings: next,
        summary: `Applied conditional appearance on ${fieldTitle}`,
    }
}
