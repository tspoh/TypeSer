/**
 * SKD Balance & Periodization Engine (SKDR-BAL-07).
 *
 * Strictly validates balance roles and period hierarchies BEFORE execution,
 * separates source extraction (observed keys) from calendar padding, fills
 * sparse gaps per dimension key using nearest-next Opening (and last Closing),
 * preserves typed decimal("0") distinctly from null, and evaluates independent
 * multi-level resource formulas by grouping field path (never node names).
 *
 * Zero imports from src/platform/configurator/.
 */
import {
    SkdDecimal$,
    evalAggExpr$,
    parseSkdExpression$,
    typedDecimal$,
    typedNull$,
    type SkdExprAst$,
} from "./expression.ts"
import type {
    SkdAccountingBalanceGroupPlan$,
    SkdBalancePairPlan$,
    SkdDiagnostic$,
    SkdFieldDescriptor$,
    SkdGroupType$,
    SkdHierarchyParentEntry$,
    SkdLevelFormulaPlan$,
    SkdPeriodFieldPlan$,
    SkdTypedValue$,
} from "./types.ts"

export const PERIOD_GRAIN_RANK$: Readonly<Record<SkdPeriodFieldPlan$["grain"], number | null>> = {
    second: 1,
    minute: 2,
    hour: 3,
    day: 4,
    week: 5,
    ten_days: 6,
    month: 7,
    quarter: 8,
    half_year: 9,
    year: 10,
    custom: null,
}

export interface SkdBalanceValidationOptions$ {
    sourcePreAggregated?: boolean
    enforceContinuity?: boolean
    droppedDimensionKeys?: string[]
    periodGrains?: Record<string, SkdPeriodFieldPlan$["grain"]>
    requestedPeriodFields?: string[]
    selectedOutputFields?: string[]
    turnoverFieldMap?: Record<string, string>
}

export interface SkdBalanceValidationResult$ {
    ok: boolean
    diagnostics: SkdDiagnostic$[]
    pairs: SkdBalancePairPlan$[]
    accountingGroups: SkdAccountingBalanceGroupPlan$[]
    periodFields: SkdPeriodFieldPlan$[]
    dimensionKeys: string[]
    requiredHiddenFields: string[]
}

export interface SkdBalanceRow$ {
    values: Record<string, SkdTypedValue$>
    /** Optional exact ISO boundary timestamp for distinguishing e.g. 2025-01-01 vs 2025-01-07 (R47). */
    exactTimestamp?: string | null
}

export interface SkdCalendarAdditionSpec$ {
    field: string
    grain: SkdPeriodFieldPlan$["grain"]
    begin?: string | null
    end?: string | null
    /** When true (default for register_balance_and_turnovers), keeps exact observed boundary timestamps distinct (R47). */
    preserveExactBoundaries?: boolean
    /** Optional safety cap on generated calendar periods (SKM-10, default 5000). */
    maxCalendarPeriods?: number
    /** Optional safety cap on total expanded timeline rows (SKM-10, default 50000). */
    maxTimelineRows?: number
}

export interface SkdGroupLevelSpec$ {
    /** Grouping field path (e.g. ["Warehouse"], ["PeriodDay"]). Never use structure node names for formula resolution. */
    fields: string[]
    /** Optional grouping mode: items (default), hierarchy (folders + items), hierarchy_only (folders only). */
    groupType?: SkdGroupType$
    /** Optional parent lookup table keyed by raw group value for hierarchy / hierarchy_only modes (SKB-13). */
    hierarchyParents?: Record<string, SkdHierarchyParentEntry$>
    /** Optional display node name (ignored by formula scope resolution). */
    nodeName?: string
}

export interface SkdDisplaySortItem$ {
    field: string
    dir: "asc" | "desc"
}

export interface SkdPivotSpec$ {
    rowFields: string[]
    colFields: string[]
}

export interface SkdBalanceComputeInput$ {
    sourceKind?: "ledger_dataset" | "register_balance_and_turnovers"
    boundaryMode?: "movements" | "movements_and_boundaries"
    fields: SkdFieldDescriptor$[]
    rows: SkdBalanceRow$[]
    /** Optional explicit boundary rows when boundaryMode === "movements_and_boundaries". */
    boundaryRows?: SkdBalanceRow$[]
    formulas: SkdLevelFormulaPlan$[]
    /** Nested group hierarchy from outermost to innermost (e.g. [{ fields: ["Warehouse"] }, { fields: ["PeriodDay"] }]). */
    groupLevels?: SkdGroupLevelSpec$[]
    /** Optional pivot specification (B41/B42). */
    pivot?: SkdPivotSpec$ | null
    calendarAddition?: SkdCalendarAdditionSpec$ | null
    displayOrder?: SkdDisplaySortItem$[]
    validationOptions?: SkdBalanceValidationOptions$
    /** Optional filter predicate simulating RLS / source WHERE before observed keys are collected. */
    sourceFilter?: (row: SkdBalanceRow$) => boolean
}

export interface SkdBalanceTimelineEntry$ {
    dimKey: string
    dims: Record<string, SkdTypedValue$>
    periodKey: string
    periodValues: Record<string, SkdTypedValue$>
    isPadded: boolean
    values: Record<string, SkdTypedValue$>
}

export interface SkdBalanceGroupNode$ {
    fieldPath: string[]
    keys: Record<string, SkdTypedValue$>
    keyString: string
    isHierarchy?: boolean
    values: Record<string, SkdTypedValue$>
    perKeySummaries: Record<string, SkdTypedValue$>[]
    children: SkdBalanceGroupNode$[]
}

export interface SkdPivotCell$ {
    rowKey: string
    colKey: string
    rowKeys: Record<string, SkdTypedValue$>
    colKeys: Record<string, SkdTypedValue$>
    values: Record<string, SkdTypedValue$>
}

export interface SkdBalancePivotResult$ {
    rowFields: string[]
    colFields: string[]
    rowHeaders: { key: string; keys: Record<string, SkdTypedValue$>; totals: Record<string, SkdTypedValue$> }[]
    colHeaders: { key: string; keys: Record<string, SkdTypedValue$>; totals: Record<string, SkdTypedValue$> }[]
    cells: SkdPivotCell$[]
    grandTotals: Record<string, SkdTypedValue$>
}

export interface SkdBalanceComputeResult$ {
    ok: boolean
    diagnostics: SkdDiagnostic$[]
    validation: SkdBalanceValidationResult$
    observedKeys: string[]
    calendarPeriods: string[]
    timelineRows: SkdBalanceTimelineEntry$[]
    groups: SkdBalanceGroupNode$[]
    pivot: SkdBalancePivotResult$ | null
    overall: Record<string, SkdTypedValue$>
    overallPerKeySummaries: Record<string, SkdTypedValue$>[]
}

// ---------------------------------------------------------------------------
// Internal helpers (SKB-02: zero English regex heuristics — strictly metadata-driven)
// ---------------------------------------------------------------------------

const DEFAULT_MAX_CALENDAR_PERIODS$ = 5000
const DEFAULT_MAX_TIMELINE_ROWS$ = 50000

function asDecimalOrNull$(v: SkdTypedValue$ | undefined): SkdDecimal$ | null {
    if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return null
    if (v.kind === "decimal" || v.kind === "integer") {
        return SkdDecimal$.parse(String(v.raw))
    }
    return null
}

/** SKM-14: Structural JSON key tuple — never collides on values containing '|' or '='. */
function compositeKeyString$(fields: readonly string[], values: Readonly<Record<string, SkdTypedValue$>>): string {
    return JSON.stringify(fields.map(f => {
        const v = values[f]
        if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return [f, "null", null]
        return [f, v.kind, String(v.raw)]
    }))
}

function extractKeyObject$(
    fields: readonly string[],
    values: Readonly<Record<string, SkdTypedValue$>>,
): Record<string, SkdTypedValue$> {
    const out: Record<string, SkdTypedValue$> = {}
    for (const f of fields) out[f] = values[f] ?? typedNull$()
    return out
}

function compareTypedScalar$(a: SkdTypedValue$ | undefined, b: SkdTypedValue$ | undefined): number {
    const aNull = !a || a.kind === "null" || a.raw === null || a.raw === undefined
    const bNull = !b || b.kind === "null" || b.raw === null || b.raw === undefined
    if (aNull && bNull) return 0
    if (aNull) return -1
    if (bNull) return 1
    if ((a.kind === "decimal" || a.kind === "integer") && (b.kind === "decimal" || b.kind === "integer")) {
        return SkdDecimal$.parse(String(a.raw)).compare(SkdDecimal$.parse(String(b.raw)))
    }
    const sa = String(a.raw)
    const sb = String(b.raw)
    return sa < sb ? -1 : sa > sb ? 1 : 0
}

function normalizeDateKey$(raw: string): string {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())
    return m ? m[1] : raw.trim()
}

function parseUtcDate$(iso: string): Date {
    const datePart = normalizeDateKey$(iso)
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart)
    if (!m) throw new Error(`Invalid ISO date for calendar addition: '${iso}'`)
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
}

function formatUtcDate$(d: Date): string {
    const y = String(d.getUTCFullYear()).padStart(4, "0")
    const m = String(d.getUTCMonth() + 1).padStart(2, "0")
    const day = String(d.getUTCDate()).padStart(2, "0")
    return `${y}-${m}-${day}`
}

function stepUtcDate$(d: Date, grain: SkdPeriodFieldPlan$["grain"]): Date {
    const next = new Date(d.getTime())
    if (grain === "day") next.setUTCDate(next.getUTCDate() + 1)
    else if (grain === "week") next.setUTCDate(next.getUTCDate() + 7)
    else if (grain === "ten_days") {
        // SKM-10: Uniform calendar decades (1 -> 11 -> 21 -> 1st of next month), matching PG a_skd_period_bounds.
        const day = d.getUTCDate()
        if (day < 11) return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 11))
        if (day < 21) return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 21))
        return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
    } else if (grain === "month") next.setUTCMonth(next.getUTCMonth() + 1, 1)
    else if (grain === "quarter") next.setUTCMonth(next.getUTCMonth() + 3, 1)
    else if (grain === "half_year") next.setUTCMonth(next.getUTCMonth() + 6, 1)
    else if (grain === "year") next.setUTCFullYear(next.getUTCFullYear() + 1, 0, 1)
    else next.setUTCDate(next.getUTCDate() + 1)
    return next
}

function alignUtcDateStart$(d: Date, grain: SkdPeriodFieldPlan$["grain"]): Date {
    // SKM-10: Uniform alignment across week (ISO Monday), ten_days (1/11/21), month, quarter, half_year, year.
    if (grain === "week") {
        const isoOffset = (d.getUTCDay() + 6) % 7
        return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - isoOffset))
    }
    if (grain === "ten_days") {
        const day = d.getUTCDate()
        const decStart = day <= 10 ? 1 : day <= 20 ? 11 : 21
        return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), decStart))
    }
    if (grain === "month") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
    if (grain === "quarter") return new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1))
    if (grain === "half_year") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() < 6 ? 0 : 6, 1))
    if (grain === "year") return new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

function comparePeriodKeys$(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Resolves turnover field strictly from explicit metadata (`turnoverFieldMap` or explicit field `role`),
 * with zero English field-name regex heuristics (SKB-02).
 */
function resolveExplicitTurnoverField$(
    fields: readonly SkdFieldDescriptor$[],
    groupName: string,
    explicitMap?: Record<string, string>,
): string | null {
    if (explicitMap?.[groupName]) return explicitMap[groupName]
    const byRole = fields.find(f => {
        const r = f.role
        if (!r || r.balance === true) return false
        const isTurn = r.turnover === true || r.balanceType === "turnover"
        if (!isTurn) return false
        const grp = (r.turnoverGroup ?? r.balanceGroup ?? "default").trim() || "default"
        return grp === groupName
    })
    return byRole ? byRole.field : null
}

function ensureAst$(formula: SkdLevelFormulaPlan$): SkdExprAst$ {
    if (formula.ast && typeof formula.ast === "object" && "kind" in formula.ast) {
        return formula.ast as SkdExprAst$
    }
    return parseSkdExpression$(formula.expression)
}

function compareRowsByDisplayOrder$(
    a: Readonly<Record<string, SkdTypedValue$>>,
    b: Readonly<Record<string, SkdTypedValue$>>,
    order: readonly SkdDisplaySortItem$[],
): number {
    for (const item of order) {
        const cmp = compareTypedScalar$(a[item.field], b[item.field])
        if (cmp !== 0) return item.dir === "desc" ? -cmp : cmp
    }
    return 0
}

function isRowTemporalBefore$(
    aPeriodValues: Readonly<Record<string, SkdTypedValue$>>,
    bPeriodValues: Readonly<Record<string, SkdTypedValue$>>,
    periodFieldsByCoarsest: readonly SkdPeriodFieldPlan$[],
    aTs?: string | null,
    bTs?: string | null,
): number {
    for (const pf of periodFieldsByCoarsest) {
        const cmp = compareTypedScalar$(aPeriodValues[pf.field], bPeriodValues[pf.field])
        if (cmp !== 0) return cmp
    }
    if (aTs && bTs && aTs !== bTs) return aTs < bTs ? -1 : 1
    return 0
}

function makePeriodKey$(
    periodValues: Readonly<Record<string, SkdTypedValue$>>,
    periodFieldsByCoarsest: readonly SkdPeriodFieldPlan$[],
    exactTimestamp?: string | null,
    preserveExact = false,
    alignGrain?: SkdPeriodFieldPlan$["grain"] | null,
): string {
    const maybeAlign = (raw: string): string => {
        if (!alignGrain || preserveExact || !raw) return raw
        try {
            return formatUtcDate$(alignUtcDateStart$(parseUtcDate$(raw), alignGrain))
        } catch {
            return raw
        }
    }
    if (periodFieldsByCoarsest.length === 1) {
        const pf = periodFieldsByCoarsest[0]
        const v = periodValues[pf.field]
        const raw = v && v.kind !== "null" && v.raw !== null ? String(v.raw) : ""
        if (preserveExact && exactTimestamp) return exactTimestamp
        return maybeAlign(raw)
    }
    const parts = periodFieldsByCoarsest.map(pf => {
        const v = periodValues[pf.field]
        return v && v.kind !== "null" && v.raw !== null ? String(v.raw) : ""
    })
    return preserveExact && exactTimestamp ? `${parts.join("/")}|${exactTimestamp}` : parts.join("/")
}

function sumOptionalDecimals$(vals: readonly (SkdDecimal$ | null)[]): SkdDecimal$ | null {
    let acc = SkdDecimal$.ZERO
    let any = false
    for (const v of vals) {
        if (v !== null) {
            acc = acc.add(v)
            any = true
        }
    }
    return any ? acc : null
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Validates balance roles, balance group pairing, period numbering & nesting,
 * dimension key preservation, and computes renumbered surviving periods.
 * Must run BEFORE balance execution; never silently degrades to plain Sum.
 */
export function validateAndPlanBalance$(
    fields: readonly SkdFieldDescriptor$[],
    options: SkdBalanceValidationOptions$ = {},
): SkdBalanceValidationResult$ {
    const diagnostics: SkdDiagnostic$[] = []
    const fieldByName = new Map(fields.map(f => [f.field, f]))

    // 1. Dimension keys & key reduction guard (B02 vs R29)
    let dimensionKeys = fields.filter(f => f.role?.dimension === true).map(f => f.field)
    if (options.droppedDimensionKeys && options.droppedDimensionKeys.length > 0) {
        for (const dropped of options.droppedDimensionKeys) {
            if (!dimensionKeys.includes(dropped)) continue
            if (!options.sourcePreAggregated) {
                diagnostics.push({
                    code: "balance_dimension_key_required",
                    severity: "error",
                    field: dropped,
                    message: `Dimension key '${dropped}' cannot be eliminated on a non-pre-aggregated balance dataset`,
                })
            } else {
                dimensionKeys = dimensionKeys.filter(k => k !== dropped)
            }
        }
    }

    // 2. Balance role & pair validation (B30, B31, R34, R35, SKB-13 accounting roles) — strictly metadata-driven (SKB-02)
    const balanceFields = fields.filter(f => f.role?.balance === true)
    const accountFields = fields.filter(f => f.role?.account === true)
    const accountFieldByName = new Map(accountFields.map(f => [f.field, f]))
    const openingByGroup = new Map<string, SkdFieldDescriptor$[]>()
    const closingByGroup = new Map<string, SkdFieldDescriptor$[]>()
    const accountingMetaByGroup = new Map<string, {
        groupName: string
        accountField: string
        accountTypeExpression: string | null
        openingDebitField?: string | null
        openingCreditField?: string | null
        closingDebitField?: string | null
        closingCreditField?: string | null
    }>()

    for (const f of balanceFields) {
        const bType = f.role?.balanceType
        if (bType !== "opening" && bType !== "closing") {
            diagnostics.push({
                code: "balance_type_missing",
                severity: "error",
                field: f.field,
                message: `Balance field '${f.field}' must specify balanceType ('opening' or 'closing')`,
            })
            continue
        }
        const baseGroup = f.role?.balanceGroup?.trim() || "default"
        const accSide = f.role?.accountingBalanceType === "debit" || f.role?.accountingBalanceType === "credit"
            ? f.role.accountingBalanceType
            : null
        const groupKey = accSide ? `${baseGroup}:${accSide}` : baseGroup
        if (accSide) {
            const accField = f.role?.accountField?.trim() || accountFields[0]?.field || ""
            if (!accField) {
                diagnostics.push({
                    code: "accounting_account_field_missing",
                    severity: "error",
                    field: f.field,
                    message: `Accounting balance field '${f.field}' requires an accountField or a field with role.account=true`,
                })
                continue
            }
            const accDesc = accountFieldByName.get(accField) ?? fieldByName.get(accField)
            let meta = accountingMetaByGroup.get(baseGroup)
            if (!meta) {
                meta = {
                    groupName: baseGroup,
                    accountField: accField,
                    accountTypeExpression: accDesc?.role?.accountTypeExpression ?? f.role?.accountTypeExpression ?? null,
                }
                accountingMetaByGroup.set(baseGroup, meta)
            }
            if (bType === "opening" && accSide === "debit") meta.openingDebitField = f.field
            if (bType === "opening" && accSide === "credit") meta.openingCreditField = f.field
            if (bType === "closing" && accSide === "debit") meta.closingDebitField = f.field
            if (bType === "closing" && accSide === "credit") meta.closingCreditField = f.field
        }
        if (bType === "opening") {
            const list = openingByGroup.get(groupKey) ?? []
            list.push(f)
            openingByGroup.set(groupKey, list)
        } else {
            const list = closingByGroup.get(groupKey) ?? []
            list.push(f)
            closingByGroup.set(groupKey, list)
        }
    }

    const pairs: SkdBalancePairPlan$[] = []
    const orphanOpens: {groupName: string; field: SkdFieldDescriptor$}[] = []
    const orphanCloses: {groupName: string; field: SkdFieldDescriptor$}[] = []

    const allGroups = new Set([...openingByGroup.keys(), ...closingByGroup.keys()])
    for (const groupName of allGroups) {
        const opens = openingByGroup.get(groupName) ?? []
        const closes = closingByGroup.get(groupName) ?? []
        if (opens.length === 1 && closes.length === 1) {
            const openF = opens[0]
            const closeF = closes[0]
            const accSide = openF.role?.accountingBalanceType === "debit" || openF.role?.accountingBalanceType === "credit"
                ? openF.role.accountingBalanceType
                : null
            const turnoverField = resolveExplicitTurnoverField$(fields, groupName, options.turnoverFieldMap)
            pairs.push({
                groupName,
                openingField: openF.field,
                closingField: closeF.field,
                turnoverField,
                ...(accSide ? {
                    accountingBalanceType: accSide,
                    accountField: openF.role?.accountField?.trim() || accountFields[0]?.field || null,
                } : {}),
            })
            continue
        }
        if (closes.length > 0 && opens.length === 0) {
            for (const closeF of closes) orphanCloses.push({groupName, field: closeF})
        } else if (opens.length > 0 && closes.length === 0) {
            for (const openF of opens) orphanOpens.push({groupName, field: openF})
        } else if (opens.length > 1 || closes.length > 1) {
            const name = closes[0]?.field ?? opens[0]?.field ?? groupName
            diagnostics.push({
                code: "balance_pair_ambiguous",
                severity: "error",
                field: name,
                message: `Balance group '${groupName}' has ambiguous pairing (${opens.length} opening, ${closes.length} closing)`,
            })
        }
    }

    // Structural mismatch detection (B31): unpaired opening & unpaired closing in different balanceGroups
    const pairedMismatchCount = Math.min(orphanOpens.length, orphanCloses.length)
    for (let i = 0; i < pairedMismatchCount; i++) {
        const op = orphanOpens[i]
        const cl = orphanCloses[i]
        diagnostics.push({
            code: "balance_group_mismatch",
            severity: "error",
            field: cl.field.field,
            message: `Balance field '${cl.field.field}' has mismatched balanceGroup '${cl.groupName}' (paired with '${op.field.field}' in group '${op.groupName}')`,
        })
    }
    for (let i = pairedMismatchCount; i < orphanCloses.length; i++) {
        const cl = orphanCloses[i]
        diagnostics.push({
            code: "balance_opening_missing",
            severity: "error",
            field: cl.field.field,
            message: `Opening balance partner for '${cl.field.field}' (group '${cl.groupName}') is missing from dataset`,
        })
    }
    for (let i = pairedMismatchCount; i < orphanOpens.length; i++) {
        const op = orphanOpens[i]
        diagnostics.push({
            code: "balance_closing_missing",
            severity: "error",
            field: op.field.field,
            message: `Closing balance partner for '${op.field.field}' (group '${op.groupName}') is missing from dataset`,
        })
    }

    // 3. Period field validation & renumbering (B45, B46, R41, R44) — strictly from role/options metadata (SKB-02)
    const rawPeriods = fields
        .filter(f => f.role?.periodNumber !== null && f.role?.periodNumber !== undefined)
        .map(f => ({
            field: f,
            originalNumber: f.role!.periodNumber!,
            grain: options.periodGrains?.[f.field] ?? f.role?.periodGrain ?? "custom",
        }))

    const periodFields: SkdPeriodFieldPlan$[] = []
    if (rawPeriods.length > 0) {
        const sorted = [...rawPeriods].sort((a, b) => a.originalNumber - b.originalNumber)
        const seenNums = new Set<number>()
        let numberingValid = true
        for (const p of sorted) {
            if (!Number.isInteger(p.originalNumber) || p.originalNumber < 1) {
                numberingValid = false
                diagnostics.push({
                    code: "period_numbering_invalid",
                    severity: "error",
                    period: p.field.field,
                    field: p.field.field,
                    message: `Period field '${p.field.field}' has invalid periodNumber ${p.originalNumber} in dataset (must be positive integers starting at 1)`,
                })
            } else if (seenNums.has(p.originalNumber)) {
                numberingValid = false
                diagnostics.push({
                    code: "period_numbering_invalid",
                    severity: "error",
                    period: p.field.field,
                    field: p.field.field,
                    message: `Duplicate periodNumber ${p.originalNumber} for period field '${p.field.field}' in dataset`,
                })
            }
            seenNums.add(p.originalNumber)
        }
        if (numberingValid) {
            for (let i = 0; i < sorted.length; i++) {
                const expected = i + 1
                if (sorted[i].originalNumber !== expected) {
                    diagnostics.push({
                        code: "period_numbering_invalid",
                        severity: "error",
                        period: sorted[i].field.field,
                        field: sorted[i].field.field,
                        message: `Period field '${sorted[i].field.field}' has periodNumber ${sorted[i].originalNumber} in dataset (expected consecutive numbering starting at 1, missing ${expected})`,
                    })
                    break
                }
            }
        }

        // B46: Inverted period nesting order (e.g. Month=1, Day=2)
        for (let i = 0; i < sorted.length; i++) {
            for (let j = i + 1; j < sorted.length; j++) {
                const rA = PERIOD_GRAIN_RANK$[sorted[i].grain]
                const rB = PERIOD_GRAIN_RANK$[sorted[j].grain]
                if (rA !== null && rB !== null && rA > rB) {
                    diagnostics.push({
                        code: "period_nesting_inverted",
                        severity: "error",
                        period: sorted[i].field.field,
                        field: sorted[i].field.field,
                        message: `Inverted period nesting order: '${sorted[i].field.field}' (${sorted[i].grain}, periodNumber=${sorted[i].originalNumber}) is coarser than '${sorted[j].field.field}' (${sorted[j].grain}, periodNumber=${sorted[j].originalNumber})`,
                    })
                }
            }
        }

        // Renumber surviving period fields consecutively 1..k preserving temporal order (R41, R44)
        const requestedSet = options.requestedPeriodFields ? new Set(options.requestedPeriodFields) : null
        let eff = 1
        for (const p of sorted) {
            const required = p.field.role?.required === true
            const kept = !requestedSet || required || requestedSet.has(p.field.field)
            periodFields.push({
                field: p.field.field,
                dataPath: p.field.dataPath,
                originalNumber: p.originalNumber,
                effectiveNumber: kept ? eff++ : 0,
                periodType: p.field.role?.periodType ?? "main",
                grain: p.grain,
                required,
                kept,
            })
        }
    }

    // 4. Hidden dependency preservation (B28, B29, R28)
    const requiredHiddenFields: string[] = []
    if (options.selectedOutputFields) {
        const selected = new Set(options.selectedOutputFields)
        const addIfHidden = (name: string | null | undefined) => {
            if (!name || selected.has(name) || requiredHiddenFields.includes(name)) return
            if (fieldByName.has(name)) requiredHiddenFields.push(name)
        }
        for (const dk of dimensionKeys) addIfHidden(dk)
        for (const pair of pairs) {
            addIfHidden(pair.openingField)
            addIfHidden(pair.closingField)
            addIfHidden(pair.turnoverField)
        }
        for (const pf of periodFields) {
            if (pf.kept) addIfHidden(pf.field)
        }
    }

    const accountingGroups: SkdAccountingBalanceGroupPlan$[] = [...accountingMetaByGroup.values()]
    // Ensure account field is always part of dimensionKeys & hidden dependencies for accounting balance reports!
    for (const ag of accountingGroups) {
        if (ag.accountField && !dimensionKeys.includes(ag.accountField) && fieldByName.has(ag.accountField)) {
            dimensionKeys.push(ag.accountField)
        }
        if (options.selectedOutputFields) {
            const selected = new Set(options.selectedOutputFields)
            if (ag.accountField && !selected.has(ag.accountField) && !requiredHiddenFields.includes(ag.accountField)) {
                requiredHiddenFields.push(ag.accountField)
            }
            if (ag.accountTypeExpression && fieldByName.has(ag.accountTypeExpression) && !selected.has(ag.accountTypeExpression) && !requiredHiddenFields.includes(ag.accountTypeExpression)) {
                requiredHiddenFields.push(ag.accountTypeExpression)
            }
        }
    }

    const ok = !diagnostics.some(d => d.severity === "error")
    return {ok, diagnostics, pairs, accountingGroups, periodFields, dimensionKeys, requiredHiddenFields}
}

/**
 * Resolves the resource formula for a given grouping field path chain.
 * Matches field_path scopes with downward inheritance until overridden by a
 * more specific grouping field path, separate Overall scope for grand total,
 * and universal ("*") fallback. NEVER matches structure node names.
 */
export function resolveBalanceFormula$(
    formulas: readonly SkdLevelFormulaPlan$[],
    dataPath: string,
    fieldPathChain: readonly string[],
    isOverall: boolean,
): SkdLevelFormulaPlan$ | null {
    const matching = formulas.filter(f => f.dataPath === dataPath)
    if (matching.length === 0) return null
    if (isOverall) {
        return matching.find(f => f.scopeKind === "overall")
            ?? matching.find(f => f.scopeKind === "universal")
            ?? null
    }
    for (let i = fieldPathChain.length - 1; i >= 0; i--) {
        const fullPrefix = fieldPathChain.slice(0, i + 1).join(".")
        const byFull = matching.find(f => f.scopeKind === "field_path" && f.scope === fullPrefix)
        if (byFull) return byFull
        const single = fieldPathChain[i]
        const bySingle = matching.find(f => f.scopeKind === "field_path" && f.scope === single)
        if (bySingle) return bySingle
    }
    return matching.find(f => f.scopeKind === "universal") ?? null
}

/**
 * Generates sorted calendar period keys.
 * If observedKeysCount === 0 (R24), returns [] — never fabricates data.
 * If preserveExactBoundaries === true (R47), keeps exact observed boundary dates distinct.
 */
export function buildCalendarPeriods$(
    observedPeriods: readonly string[],
    observedKeysCount: number,
    calendarAddition?: SkdCalendarAdditionSpec$ | null,
    preserveExactBoundaries = true,
    diagnostics?: SkdDiagnostic$[],
): string[] {
    if (observedKeysCount === 0) return []
    const maxPeriods = calendarAddition?.maxCalendarPeriods ?? DEFAULT_MAX_CALENDAR_PERIODS$
    const maxRows = calendarAddition?.maxTimelineRows ?? DEFAULT_MAX_TIMELINE_ROWS$
    const set = new Set<string>()
    if (calendarAddition && calendarAddition.begin && calendarAddition.end) {
        const start = alignUtcDateStart$(parseUtcDate$(calendarAddition.begin), calendarAddition.grain)
        const end = parseUtcDate$(calendarAddition.end)
        let cur = start
        let count = 0
        while (cur.getTime() <= end.getTime()) {
            count++
            if (count > maxPeriods) {
                diagnostics?.push({
                    code: "calendar_limit_exceeded",
                    severity: "error",
                    field: calendarAddition.field,
                    message: `Calendar addition exceeds maximum period limit (${maxPeriods}). Narrow the report period or choose a coarser grain.`,
                })
                return []
            }
            set.add(formatUtcDate$(cur))
            cur = stepUtcDate$(cur, calendarAddition.grain)
        }
    }
    if (!calendarAddition || preserveExactBoundaries) {
        for (const p of observedPeriods) {
            if (p) set.add(p)
        }
    } else if (calendarAddition.grain) {
        for (const p of observedPeriods) {
            if (!p) continue
            try {
                const aligned = alignUtcDateStart$(parseUtcDate$(p), calendarAddition.grain)
                set.add(formatUtcDate$(aligned))
            } catch {
                set.add(p)
            }
        }
    }
    const sorted = [...set].sort(comparePeriodKeys$)
    if (calendarAddition && sorted.length * observedKeysCount > maxRows) {
        diagnostics?.push({
            code: "calendar_limit_exceeded",
            severity: "error",
            field: calendarAddition.field,
            message: `Calendar addition would produce ${sorted.length * observedKeysCount} timeline rows, exceeding limit (${maxRows}).`,
        })
        return []
    }
    return sorted
}

/**
 * Builds standard universal Sum(Opening), Sum(Turnover), Sum(Closing) formulas for declared pairs.
 */
export function buildDefaultPairFormulas$(pairs: readonly SkdBalancePairPlan$[]): SkdLevelFormulaPlan$[] {
    const out: SkdLevelFormulaPlan$[] = []
    for (const pair of pairs) {
        for (const f of [pair.openingField, pair.turnoverField, pair.closingField]) {
            if (!f) continue
            const expr = `Sum(${f})`
            out.push({
                dataPath: f,
                expression: expr,
                ast: parseSkdExpression$(expr),
                scope: "*",
                scopeKind: "universal",
            })
        }
    }
    return out
}

interface InternalRowBucket$ {
    periodKey: string
    periodValues: Record<string, SkdTypedValue$>
    exactTimestamp: string | null
    flows: Map<string, SkdDecimal$>
    pairStates: Record<string, {
        opening: SkdDecimal$ | null
        closing: SkdDecimal$ | null
        turnover: SkdDecimal$ | null
    }>
}

function parseAccountKindValue$(v: SkdTypedValue$ | undefined): 0 | 1 | 2 {
    if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return 2
    const s = String(v.raw).trim().toLowerCase()
    if (s === "0" || s === "active" || s === "активный") return 0
    if (s === "1" || s === "passive" || s === "пассивный") return 1
    return 2
}

function normalizeAccountingPairSide$(
    dr: SkdDecimal$ | null,
    cr: SkdDecimal$ | null,
    accountKind: 0 | 1 | 2,
): { dr: SkdTypedValue$; cr: SkdTypedValue$ } {
    if (dr === null && cr === null) {
        return {dr: typedNull$(), cr: typedNull$()}
    }
    const d = dr ?? SkdDecimal$.ZERO
    const c = cr ?? SkdDecimal$.ZERO
    if (accountKind === 0) {
        // Active account: net (Dr - Cr) ALWAYS on Debit side (even if negative red reversal), Credit is null.
        const net = d.sub(c)
        return {dr: net.isZero() && dr === null ? typedNull$() : typedDecimal$(net), cr: typedNull$()}
    }
    if (accountKind === 1) {
        // Passive account: net (Cr - Dr) ALWAYS on Credit side, Debit is null.
        const net = c.sub(d)
        return {dr: typedNull$(), cr: net.isZero() && cr === null ? typedNull$() : typedDecimal$(net)}
    }
    // Active-Passive (2) at single dimension key: split net to positive side (or null if 0).
    const net = d.sub(c)
    const cmp = net.compare(SkdDecimal$.ZERO)
    if (cmp > 0) return {dr: typedDecimal$(net), cr: typedNull$()}
    if (cmp < 0) return {dr: typedNull$(), cr: typedDecimal$(net.neg())}
    return {dr: typedNull$(), cr: typedNull$()}
}

function summarizeKeyEntries$(
    entries: readonly SkdBalanceTimelineEntry$[],
    pairs: readonly SkdBalancePairPlan$[],
    dimFields: readonly string[],
    flows: readonly string[],
    accountingGroups: readonly SkdAccountingBalanceGroupPlan$[] = [],
): Record<string, SkdTypedValue$> {
    const first = entries[0]
    const last = entries[entries.length - 1]
    const out: Record<string, SkdTypedValue$> = {}
    for (const df of dimFields) {
        out[df] = first.dims[df] ?? first.values[df] ?? typedNull$()
    }
    for (const ag of accountingGroups) {
        if (ag.accountTypeExpression && first.values[ag.accountTypeExpression]) {
            out[ag.accountTypeExpression] = first.values[ag.accountTypeExpression]
        }
    }
    for (const field of flows) {
        const sum = sumOptionalDecimals$(entries.map(e => asDecimalOrNull$(e.values[field])))
        out[field] = sum === null ? typedNull$() : typedDecimal$(sum)
    }
    for (const pair of pairs) {
        out[pair.openingField] = first.values[pair.openingField] ?? typedNull$()
        out[pair.closingField] = last.values[pair.closingField] ?? typedNull$()
        if (pair.turnoverField) {
            const turnSum = sumOptionalDecimals$(entries.map(e => asDecimalOrNull$(e.values[pair.turnoverField!])))
            out[pair.turnoverField] = turnSum === null ? typedNull$() : typedDecimal$(turnSum)
        }
    }
    // SKB-13: Normalize accounting opening & closing Debit/Credit per key according to account kind (0=Active, 1=Passive, 2=ActivePassive)
    for (const ag of accountingGroups) {
        const kindExpr = ag.accountTypeExpression
        const accKind = kindExpr ? parseAccountKindValue$(first.values[kindExpr]) : 2
        if (ag.openingDebitField && ag.openingCreditField) {
            const norm = normalizeAccountingPairSide$(
                asDecimalOrNull$(out[ag.openingDebitField]),
                asDecimalOrNull$(out[ag.openingCreditField]),
                accKind,
            )
            out[ag.openingDebitField] = norm.dr
            out[ag.openingCreditField] = norm.cr
        }
        if (ag.closingDebitField && ag.closingCreditField) {
            const norm = normalizeAccountingPairSide$(
                asDecimalOrNull$(out[ag.closingDebitField]),
                asDecimalOrNull$(out[ag.closingCreditField]),
                accKind,
            )
            out[ag.closingDebitField] = norm.dr
            out[ag.closingCreditField] = norm.cr
        }
    }
    return out
}

function buildPerKeySummaries$(
    entries: readonly SkdBalanceTimelineEntry$[],
    pairs: readonly SkdBalancePairPlan$[],
    dimFields: readonly string[],
    flows: readonly string[],
    accountingGroups: readonly SkdAccountingBalanceGroupPlan$[] = [],
): Record<string, SkdTypedValue$>[] {
    const byKey = new Map<string, SkdBalanceTimelineEntry$[]>()
    for (const e of entries) {
        const list = byKey.get(e.dimKey) ?? []
        list.push(e)
        byKey.set(e.dimKey, list)
    }
    const summaries: Record<string, SkdTypedValue$>[] = []
    for (const list of byKey.values()) {
        // Entries are already in strict temporal order before display sorting.
        summaries.push(summarizeKeyEntries$(list, pairs, dimFields, flows, accountingGroups))
    }
    return summaries
}

function evaluateFormulasForSlice$(
    formulas: readonly SkdLevelFormulaPlan$[],
    resourcePaths: readonly string[],
    perKeySummaries: readonly Record<string, SkdTypedValue$>[],
    fieldPathChain: readonly string[],
    isOverall: boolean,
    diagnostics: SkdDiagnostic$[],
    accountingGroups: readonly SkdAccountingBalanceGroupPlan$[] = [],
    accountNodeOverride?: { accountKind?: 0 | 1 | 2; expandBalance?: boolean },
): Record<string, SkdTypedValue$> {
    const out: Record<string, SkdTypedValue$> = {}
    for (const path of resourcePaths) {
        const formula = resolveBalanceFormula$(formulas, path, fieldPathChain, isOverall)
        if (!formula || perKeySummaries.length === 0) {
            out[path] = typedNull$()
            continue
        }
        out[path] = evalAggExpr$(ensureAst$(formula), perKeySummaries, diagnostics)
    }
    // SKB-13: Trial balance rollup by account:
    // - Single Active account (kind=0) -> collapse net (Dr - Cr) to Debit side.
    // - Single Passive account (kind=1) -> collapse net (Cr - Dr) to Credit side.
    // - Active-Passive account (kind=2) or hierarchy parent account with known accountKind:
    //   - When expandBalance === true ("Развернутое сальдо"): KEEP EXPANDED (SUM(Dr) and SUM(Cr) independently).
    //   - When expandBalance === false (default trial balance on parent 60 / 62): net Dr - Cr onto positive side!
    // - Grand Total (isOverall=true) -> ALWAYS sum Debit & Credit balances independently!
    if (!isOverall && perKeySummaries.length > 0 && accountingGroups.length > 0) {
        for (const ag of accountingGroups) {
            const distinctAccounts = new Set(perKeySummaries.map(s => String(s[ag.accountField]?.raw ?? "")))
            let accKind: 0 | 1 | 2 | null = null
            if (accountNodeOverride?.accountKind !== undefined) {
                accKind = accountNodeOverride.accountKind
            } else if (distinctAccounts.size === 1) {
                accKind = ag.accountTypeExpression
                    ? parseAccountKindValue$(perKeySummaries[0][ag.accountTypeExpression])
                    : 2
            }
            if (accKind === null) continue
            // Active-Passive expanded mode ("Развернутое сальдо") keeps Dr and Cr separate
            if (accKind === 2 && accountNodeOverride?.expandBalance !== false) continue
            if (ag.openingDebitField && ag.openingCreditField && (ag.openingDebitField in out || ag.openingCreditField in out)) {
                const norm = normalizeAccountingPairSide$(
                    asDecimalOrNull$(out[ag.openingDebitField]),
                    asDecimalOrNull$(out[ag.openingCreditField]),
                    accKind,
                )
                if (ag.openingDebitField in out) out[ag.openingDebitField] = norm.dr
                if (ag.openingCreditField in out) out[ag.openingCreditField] = norm.cr
            }
            if (ag.closingDebitField && ag.closingCreditField && (ag.closingDebitField in out || ag.closingCreditField in out)) {
                const norm = normalizeAccountingPairSide$(
                    asDecimalOrNull$(out[ag.closingDebitField]),
                    asDecimalOrNull$(out[ag.closingCreditField]),
                    accKind,
                )
                if (ag.closingDebitField in out) out[ag.closingDebitField] = norm.dr
                if (ag.closingCreditField in out) out[ag.closingCreditField] = norm.cr
            }
        }
    }
    return out
}

/**
 * Full balance & periodization computation (SKDR-BAL-07).
 */
export function computeBalance$(input: SkdBalanceComputeInput$): SkdBalanceComputeResult$ {
    const validation = validateAndPlanBalance$(input.fields, input.validationOptions)
    const diagnostics: SkdDiagnostic$[] = [...validation.diagnostics]

    const emptyResult = (ok: boolean): SkdBalanceComputeResult$ => ({
        ok,
        diagnostics,
        validation,
        observedKeys: [],
        calendarPeriods: [],
        timelineRows: [],
        groups: [],
        pivot: null,
        overall: {},
        overallPerKeySummaries: [],
    })

    if (!validation.ok) {
        return emptyResult(false)
    }

    const {pairs, accountingGroups, dimensionKeys} = validation
    const accountTypeFields = new Set(
        accountingGroups.map(ag => ag.accountTypeExpression).filter((x): x is string => Boolean(x)),
    )
    const keptPeriods = validation.periodFields.filter(p => p.kept)
    // Temporal ordering is coarsest period level -> finest period level.
    const periodFieldsByCoarsest = [...keptPeriods].sort((a, b) => b.effectiveNumber - a.effectiveNumber)
    const preserveExact = input.calendarAddition?.preserveExactBoundaries
        ?? (input.sourceKind === "register_balance_and_turnovers")

    // Step 1: Extract observed source rows (respecting sourceFilter/RLS & boundaryMode)
    const sourceFilter = input.sourceFilter ?? (() => true)
    const movementRows = input.rows.filter(sourceFilter)
    const effectiveRows = input.boundaryMode === "movements_and_boundaries" && input.boundaryRows
        ? [...movementRows, ...input.boundaryRows.filter(sourceFilter)]
        : movementRows

    // Step 2: Resource paths to evaluate (strictly from declared formulas, never inventing default Sum)
    const resourcePaths = [...new Set(input.formulas.map(f => f.dataPath))]
    // Source sums are independent of the pair's net change.
    const sums = new Set(input.formulas.map(ensureAst$).flatMap(ast =>
        ast?.kind === "agg" && ast.fn === "sum" && ast.arg.kind === "field" ? [ast.arg.path] : []))
    const flows = input.fields.filter(({field, role}) => sums.has(field) &&
        !role?.balance && !role?.dimension && !role?.periodNumber &&
        !pairs.some(pair => pair.turnoverField === field)).map(f => f.field)

    if (effectiveRows.length === 0) {
        // R24: Empty source -> do NOT fabricate warehouses or calendar rows!
        const overall: Record<string, SkdTypedValue$> = {}
        for (const p of resourcePaths) overall[p] = typedNull$()
        return {
            ...emptyResult(true),
            overall,
        }
    }

    // SKAZ-04: Verify every explicitly assigned turnover field exists in EVERY admitted row before computing buckets!
    for (const pair of pairs) {
        if (!pair.turnoverField) continue
        const missing = effectiveRows.some(r => !Object.hasOwn(r.values, pair.turnoverField!))
        if (missing) {
            diagnostics.push({
                code: "missing_turnover_field",
                severity: "error",
                field: pair.turnoverField,
                message: `Explicitly assigned turnover field '${pair.turnoverField}' (group '${pair.groupName}') is missing in one or more admitted rows`,
            })
            return emptyResult(false)
        }
    }

    // Group observed rows by dimension key & sort strictly temporally (ignoring displayOrder B22!)
    const rowsByKey = new Map<string, { dims: Record<string, SkdTypedValue$>; rows: SkdBalanceRow$[] }>()
    for (const row of effectiveRows) {
        const dk = compositeKeyString$(dimensionKeys, row.values)
        let entry = rowsByKey.get(dk)
        if (!entry) {
            entry = {dims: extractKeyObject$(dimensionKeys, row.values), rows: []}
            rowsByKey.set(dk, entry)
        }
        entry.rows.push(row)
    }

    const observedKeys = [...rowsByKey.keys()].sort()
    const observedPeriodSet = new Set<string>()
    const bucketsByKey = new Map<string, Map<string, InternalRowBucket$>>()
    const periodValuesByPeriodKey = new Map<string, Record<string, SkdTypedValue$>>()

    for (const dk of observedKeys) {
        const {rows: keyRows} = rowsByKey.get(dk)!
        keyRows.sort((a, b) => isRowTemporalBefore$(a.values, b.values, periodFieldsByCoarsest, a.exactTimestamp, b.exactTimestamp))

        const alignGrain = !preserveExact ? input.calendarAddition?.grain ?? null : null
        // Continuity checks (B40 duplicate key, B39 gap) when enforceContinuity === true
        if (input.validationOptions?.enforceContinuity) {
            const seenPeriods = new Set<string>()
            for (const row of keyRows) {
                const pk = makePeriodKey$(row.values, periodFieldsByCoarsest, row.exactTimestamp, preserveExact, alignGrain)
                if (seenPeriods.has(pk)) {
                    diagnostics.push({
                        code: "balance_duplicate_key",
                        severity: "error",
                        period: pk,
                        message: `Duplicate already-aggregated balance key (${pk}, ${dk}) detected`,
                    })
                }
                seenPeriods.add(pk)
            }
            for (let i = 0; i < keyRows.length - 1; i++) {
                const prev = keyRows[i]
                const next = keyRows[i + 1]
                for (const pair of pairs) {
                    const prevClose = asDecimalOrNull$(prev.values[pair.closingField])
                    const nextOpen = asDecimalOrNull$(next.values[pair.openingField])
                    if (prevClose !== null && nextOpen !== null && prevClose.compare(nextOpen) !== 0) {
                        diagnostics.push({
                            code: "balance_continuity_gap",
                            severity: "error",
                            field: pair.closingField,
                            message: `Continuity gap for key (${dk}) in pair '${pair.groupName}': previous closing ${prevClose.toString()} !== next opening ${nextOpen.toString()}`,
                        })
                    }
                }
            }
        }

        // Collapse rows sharing the same (dimKey, periodKey) bucket
        const bucketMap = new Map<string, InternalRowBucket$>()
        for (const row of keyRows) {
            const pk = makePeriodKey$(row.values, periodFieldsByCoarsest, row.exactTimestamp, preserveExact, alignGrain)
            observedPeriodSet.add(pk)
            const pVals = extractKeyObject$(periodFieldsByCoarsest.map(p => p.field), row.values)
            if (alignGrain && periodFieldsByCoarsest.length === 1) {
                pVals[periodFieldsByCoarsest[0].field] = {kind: "date", raw: pk}
            }
            if (!periodValuesByPeriodKey.has(pk)) periodValuesByPeriodKey.set(pk, pVals)

            let bucket = bucketMap.get(pk)
            if (!bucket) {
                const pairStates: InternalRowBucket$["pairStates"] = {}
                for (const pair of pairs) {
                    const openV = asDecimalOrNull$(row.values[pair.openingField])
                    const closeV = asDecimalOrNull$(row.values[pair.closingField])
                    let turnV: SkdDecimal$ | null = null
                    if (pair.turnoverField && pair.turnoverField in row.values) {
                        turnV = asDecimalOrNull$(row.values[pair.turnoverField])
                    } else if (openV !== null && closeV !== null) {
                        turnV = closeV.sub(openV)
                    }
                    pairStates[pair.groupName] = {opening: openV, closing: closeV, turnover: turnV}
                }
                bucket = {periodKey: pk, periodValues: pVals, exactTimestamp: row.exactTimestamp ?? null, pairStates, flows: new Map()}
                bucketMap.set(pk, bucket)
            } else {
                for (const pair of pairs) {
                    const state = bucket.pairStates[pair.groupName]
                    const openV = asDecimalOrNull$(row.values[pair.openingField])
                    const closeV = asDecimalOrNull$(row.values[pair.closingField])
                    let turnV: SkdDecimal$ | null = null
                    if (pair.turnoverField && pair.turnoverField in row.values) {
                        turnV = asDecimalOrNull$(row.values[pair.turnoverField])
                    } else if (openV !== null && closeV !== null) {
                        turnV = closeV.sub(openV)
                    }
                    state.closing = closeV
                    if (turnV !== null) {
                        state.turnover = state.turnover === null ? turnV : state.turnover.add(turnV)
                    }
                }
            }
            for (const field of flows) {
                if (!Object.hasOwn(row.values, field)) {
                    diagnostics.push({code: "missing_formula_field", severity: "error", field,
                        message: "Missing formula field " + field})
                    return emptyResult(false)
                }
                const amount = asDecimalOrNull$(row.values[field])
                if (amount !== null) bucket.flows.set(field, bucket.flows.get(field)?.add(amount) ?? amount)
            }
        }
        bucketsByKey.set(dk, bucketMap)
    }

    if (diagnostics.some(d => d.severity === "error")) {
        return emptyResult(false)
    }

    // Step 3: Build calendar periods strictly over observed keys (R24, R47, R48, SKM-10)
    const calendarPeriods = buildCalendarPeriods$(
        [...observedPeriodSet],
        observedKeys.length,
        input.calendarAddition,
        preserveExact,
        diagnostics,
    )
    if (diagnostics.some(d => d.severity === "error")) {
        return emptyResult(false)
    }

    // Step 4: Sparse gap fill per dimension key (nearest NEXT row's Opening; else last row's Closing)
    const timelineRows: SkdBalanceTimelineEntry$[] = []
    for (const dk of observedKeys) {
        const {dims} = rowsByKey.get(dk)!
        const bucketMap = bucketsByKey.get(dk)!
        const sortedObserved = [...bucketMap.keys()].sort(comparePeriodKeys$)
        const lastObsKey = sortedObserved[sortedObserved.length - 1]
        const lastObsBucket = bucketMap.get(lastObsKey)!

        for (const pk of calendarPeriods) {
            const periodValues: Record<string, SkdTypedValue$> = {}
            if (periodValuesByPeriodKey.has(pk)) {
                Object.assign(periodValues, periodValuesByPeriodKey.get(pk))
            } else if (periodFieldsByCoarsest.length === 1) {
                const pf = periodFieldsByCoarsest[0]
                periodValues[pf.field] = {kind: "date", raw: pk}
            }
            const values: Record<string, SkdTypedValue$> = {...dims, ...periodValues}
            // Preserve accountTypeExpression values on timeline rows for ОСВ accounting balance evaluation (SKB-13)
            const sampleRow = rowsByKey.get(dk)?.rows[0]
            if (sampleRow) {
                for (const atf of accountTypeFields) {
                    if (atf in sampleRow.values) values[atf] = sampleRow.values[atf]
                }
            }

            const existing = bucketMap.get(pk)
            for (const field of flows) {
                const sum = existing?.flows.get(field)
                values[field] = sum === undefined ? typedNull$() : typedDecimal$(sum)
            }
            if (existing) {
                for (const pair of pairs) {
                    const st = existing.pairStates[pair.groupName]
                    values[pair.openingField] = st.opening === null ? typedNull$() : typedDecimal$(st.opening)
                    values[pair.closingField] = st.closing === null ? typedNull$() : typedDecimal$(st.closing)
                    if (pair.turnoverField) {
                        values[pair.turnoverField] = st.turnover === null ? typedNull$() : typedDecimal$(st.turnover)
                    }
                }
                timelineRows.push({dimKey: dk, dims, periodKey: pk, periodValues, isPadded: false, values})
            } else {
                // Find nearest NEXT observed period strictly after pk
                const nextObsKey = sortedObserved.find(k => comparePeriodKeys$(k, pk) > 0)
                const refBucket = nextObsKey !== undefined ? bucketMap.get(nextObsKey)! : lastObsBucket
                for (const pair of pairs) {
                    const refState = refBucket.pairStates[pair.groupName]
                    const carry = nextObsKey !== undefined ? refState.opening : refState.closing
                    const carryTyped = carry === null ? typedNull$() : typedDecimal$(carry)
                    values[pair.openingField] = carryTyped
                    values[pair.closingField] = carryTyped
                    if (pair.turnoverField) {
                        // Gaps ALWAYS have NULL turnover, NEVER decimal("0")!
                        values[pair.turnoverField] = typedNull$()
                    }
                }
                timelineRows.push({dimKey: dk, dims, periodKey: pk, periodValues, isPadded: true, values})
            }
        }
    }

    // Step 5: Build nested group summaries (strictly in temporal order; supports items, hierarchy, hierarchy_only)
    const groupLevels = input.groupLevels ?? []
    const displayOrder = input.displayOrder ?? []

    function buildGroupLevel(
        entries: readonly SkdBalanceTimelineEntry$[],
        levelIndex: number,
        ancestorFieldPaths: readonly string[],
    ): SkdBalanceGroupNode$[] {
        if (levelIndex >= groupLevels.length) return []
        const level = groupLevels[levelIndex]
        const currentFieldPathChain = [...ancestorFieldPaths, ...level.fields]
        const groupType = level.groupType ?? "items"

        // SKB-13: Hierarchical grouping (`hierarchy` / `hierarchy_only`) on a single-field level with hierarchyParents!
        if ((groupType === "hierarchy" || groupType === "hierarchy_only") && level.fields.length === 1 && level.hierarchyParents) {
            const hField = level.fields[0]
            const parentsMap = level.hierarchyParents
            const directEntries = new Map<string, SkdBalanceTimelineEntry$[]>()
            const allEntriesByNode = new Map<string, SkdBalanceTimelineEntry$[]>()
            const childrenByParent = new Map<string | null, Set<string>>()

            const addLink = (parentId: string | null, childId: string) => {
                let set = childrenByParent.get(parentId)
                if (!set) { set = new Set(); childrenByParent.set(parentId, set) }
                set.add(childId)
            }
            const addEntryTo = (nodeId: string, e: SkdBalanceTimelineEntry$) => {
                let arr = allEntriesByNode.get(nodeId)
                if (!arr) { arr = []; allEntriesByNode.set(nodeId, arr) }
                arr.push(e)
            }

            for (const e of entries) {
                const rawKey = String(e.values[hField]?.raw ?? "")
                let list = directEntries.get(rawKey)
                if (!list) { list = []; directEntries.set(rawKey, list) }
                list.push(e)

                // Walk parent chain upward with cycle guard
                const visited = new Set<string>()
                let cur: string | null = rawKey
                let depth = 0
                while (cur !== null && !visited.has(cur) && depth < 16) {
                    visited.add(cur)
                    depth++
                    addEntryTo(cur, e)
                    const parentId: string | null = parentsMap[cur]?.parent ?? null
                    addLink(parentId, cur)
                    cur = parentId
                }
            }

            const buildHierarchyNodes = (parentId: string | null): SkdBalanceGroupNode$[] => {
                const childIds = [...(childrenByParent.get(parentId) ?? [])].sort()
                const outNodes: SkdBalanceGroupNode$[] = []
                for (const cid of childIds) {
                    const nodeEntries = allEntriesByNode.get(cid) ?? []
                    if (nodeEntries.length === 0) continue
                    const hasSubHierarchy = (childrenByParent.get(cid)?.size ?? 0) > 0
                    const isFolderNode = hasSubHierarchy || parentsMap[cid]?.isFolder === true
                    if (groupType === "hierarchy_only" && !isFolderNode) continue

                    const perKeySummaries = buildPerKeySummaries$(nodeEntries, pairs, dimensionKeys, flows, accountingGroups)
                    const nodeMeta = parentsMap[cid]
                    const values = evaluateFormulasForSlice$(
                        input.formulas,
                        resourcePaths,
                        perKeySummaries,
                        currentFieldPathChain,
                        false,
                        diagnostics,
                        accountingGroups,
                        nodeMeta && (nodeMeta.accountKind !== undefined || nodeMeta.expandBalance !== undefined)
                            ? {accountKind: nodeMeta.accountKind, expandBalance: nodeMeta.expandBalance}
                            : undefined,
                    )
                    const keyTyped: SkdTypedValue$ = {
                        kind: "string",
                        raw: cid,
                        ...(parentsMap[cid]?.title ? {presentation: parentsMap[cid].title} : {}),
                    }
                    const keys = {[hField]: keyTyped}
                    const subHierarchyChildren = hasSubHierarchy ? buildHierarchyNodes(cid) : []
                    const nextLevelChildren = groupType === "hierarchy" && !hasSubHierarchy
                        ? buildGroupLevel(directEntries.get(cid) ?? nodeEntries, levelIndex + 1, currentFieldPathChain)
                        : []
                    outNodes.push({
                        fieldPath: level.fields,
                        keys,
                        keyString: compositeKeyString$(level.fields, keys),
                        isHierarchy: isFolderNode,
                        values,
                        perKeySummaries,
                        children: [...subHierarchyChildren, ...nextLevelChildren],
                    })
                }
                if (displayOrder.length > 0) {
                    outNodes.sort((a, b) => compareRowsByDisplayOrder$({...a.keys, ...a.values}, {...b.keys, ...b.values}, displayOrder))
                }
                return outNodes
            }
            return buildHierarchyNodes(null)
        }

        const buckets = new Map<string, { keys: Record<string, SkdTypedValue$>; entries: SkdBalanceTimelineEntry$[] }>()
        for (const e of entries) {
            const ks = compositeKeyString$(level.fields, e.values)
            let b = buckets.get(ks)
            if (!b) {
                b = {keys: extractKeyObject$(level.fields, e.values), entries: []}
                buckets.set(ks, b)
            }
            b.entries.push(e)
        }
        const nodes: SkdBalanceGroupNode$[] = []
        for (const [keyString, bucket] of buckets) {
            const perKeySummaries = buildPerKeySummaries$(bucket.entries, pairs, dimensionKeys, flows, accountingGroups)
            const values = evaluateFormulasForSlice$(
                input.formulas,
                resourcePaths,
                perKeySummaries,
                currentFieldPathChain,
                false,
                diagnostics,
                accountingGroups,
            )
            const children = buildGroupLevel(bucket.entries, levelIndex + 1, currentFieldPathChain)
            nodes.push({
                fieldPath: level.fields,
                keys: bucket.keys,
                keyString,
                values,
                perKeySummaries,
                children,
            })
        }
        // Apply display sort ONLY to output node ordering (never affects temporal values!)
        if (displayOrder.length > 0) {
            nodes.sort((a, b) => compareRowsByDisplayOrder$({...a.keys, ...a.values}, {...b.keys, ...b.values}, displayOrder))
        }
        return nodes
    }

    const groups = buildGroupLevel(timelineRows, 0, [])

    // Step 6: Grand total (Overall) — always recomputed from per-key summaries across entire slice!
    const overallPerKeySummaries = buildPerKeySummaries$(timelineRows, pairs, dimensionKeys, flows, accountingGroups)
    const overall = evaluateFormulasForSlice$(
        input.formulas,
        resourcePaths,
        overallPerKeySummaries,
        [],
        true,
        diagnostics,
        accountingGroups,
    )

    // Step 7: Optional pivot intersections (B41, B42) — always recomputed from exact intersection slice!
    let pivot: SkdBalancePivotResult$ | null = null
    if (input.pivot) {
        const {rowFields, colFields} = input.pivot
        const rowBuckets = new Map<string, { keys: Record<string, SkdTypedValue$>; entries: SkdBalanceTimelineEntry$[] }>()
        const colBuckets = new Map<string, { keys: Record<string, SkdTypedValue$>; entries: SkdBalanceTimelineEntry$[] }>()
        const cellBuckets = new Map<string, SkdBalanceTimelineEntry$[]>()

        for (const e of timelineRows) {
            const rk = compositeKeyString$(rowFields, e.values)
            const ck = compositeKeyString$(colFields, e.values)
            if (!rowBuckets.has(rk)) rowBuckets.set(rk, {keys: extractKeyObject$(rowFields, e.values), entries: []})
            if (!colBuckets.has(ck)) colBuckets.set(ck, {keys: extractKeyObject$(colFields, e.values), entries: []})
            rowBuckets.get(rk)!.entries.push(e)
            colBuckets.get(ck)!.entries.push(e)
            const ik = `${rk}\x00${ck}`
            if (!cellBuckets.has(ik)) cellBuckets.set(ik, [])
            cellBuckets.get(ik)!.push(e)
        }

        const rowHeaders = [...rowBuckets.entries()].map(([key, b]) => ({
            key,
            keys: b.keys,
            totals: evaluateFormulasForSlice$(
                input.formulas,
                resourcePaths,
                buildPerKeySummaries$(b.entries, pairs, dimensionKeys, flows),
                rowFields,
                false,
                diagnostics,
            ),
        }))
        const colHeaders = [...colBuckets.entries()].map(([key, b]) => ({
            key,
            keys: b.keys,
            totals: evaluateFormulasForSlice$(
                input.formulas,
                resourcePaths,
                buildPerKeySummaries$(b.entries, pairs, dimensionKeys, flows),
                colFields,
                false,
                diagnostics,
            ),
        }))

        if (displayOrder.length > 0) {
            rowHeaders.sort((a, b) => compareRowsByDisplayOrder$({...a.keys, ...a.totals}, {...b.keys, ...b.totals}, displayOrder))
            colHeaders.sort((a, b) => compareRowsByDisplayOrder$({...a.keys, ...a.totals}, {...b.keys, ...b.totals}, displayOrder))
        }

        const cells: SkdPivotCell$[] = []
        for (const rh of rowHeaders) {
            for (const ch of colHeaders) {
                const ik = `${rh.key}\x00${ch.key}`
                const slice = cellBuckets.get(ik) ?? []
                const values = evaluateFormulasForSlice$(
                    input.formulas,
                    resourcePaths,
                    buildPerKeySummaries$(slice, pairs, dimensionKeys, flows),
                    [...rowFields, ...colFields],
                    false,
                    diagnostics,
                )
                cells.push({
                    rowKey: rh.key,
                    colKey: ch.key,
                    rowKeys: rh.keys,
                    colKeys: ch.keys,
                    values,
                })
            }
        }

        pivot = {
            rowFields,
            colFields,
            rowHeaders,
            colHeaders,
            cells,
            grandTotals: overall,
        }
    }

    // Apply display sorting to timelineRows output (AFTER all temporal calculations!)
    const sortedTimeline = [...timelineRows]
    if (displayOrder.length > 0) {
        sortedTimeline.sort((a, b) => compareRowsByDisplayOrder$(a.values, b.values, displayOrder))
    }

    return {
        ok: true,
        diagnostics,
        validation,
        observedKeys,
        calendarPeriods,
        timelineRows: sortedTimeline,
        groups,
        pivot,
        overall,
        overallPerKeySummaries,
    }
}
