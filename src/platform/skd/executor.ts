/**
 * SKD Plan Executor (SKDI-03a, SKDI-03b).
 *
 * Executes a compiled `SkdCompiledPlan$` over typed dataset rows (or via an
 * optional injected `balanceEvaluator` callback) using exact BigInt decimal
 * arithmetic (`SkdDecimal$`) — distinguishing typed decimal `0` from `null`.
 *
 * Produces:
 * - `meta`: result metadata (counts, overflow flag, effective filters/params)
 * - `stream`: unified `SkdStreamItem$[]` (header, groups, details, pivot, total)
 * - `detailsGraph`: `Record<string, SkdDetailsNode$>` DAG (pivot cells have 2 parents)
 * - `diagnostics`: warnings/errors collected during execution
 */
import {
    evalAggExpr$,
    evalRowExpr$,
    parseSkdExpression$,
    SkdDecimal$,
    typedDecimal$,
    typedNull$,
    type SkdExprAst$,
} from "./expression"
import {executeDataSetPlan$} from "./dataset-engine"
import type {
    SkdCellActionRef$,
    SkdChartData$,
    SkdChartDatum$,
    SkdCompiledPlan$,
    SkdDataSetLink$,
    SkdDataSetNode$,
    SkdDetailsNode$,
    SkdDiagnostic$,
    SkdExecuteResponse$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdHierarchyParentEntry$,
    SkdLevelFormulaPlan$,
    SkdResultMetadata$,
    SkdScalarKind$,
    SkdStreamItem$,
    SkdStructureNodePlan$,
    SkdTypedValue$,
} from "./types"

export type SkdRow$ = Readonly<Record<string, SkdTypedValue$>>

export interface SkdBalanceEvaluatorArgs$ {
    plan: SkdCompiledPlan$
    rows: readonly SkdRow$[]
    diagnostics: SkdDiagnostic$[]
}

export type SkdBalanceEvaluator$ = (args: SkdBalanceEvaluatorArgs$) => SkdRow$[]

export interface SkdExecuteOptions$ {
    resultId?: string
    windowId?: string
    expiresAt?: string
    rowLimit?: number
    /** Optional hook for Wave 3 balance-engine integration (no circular import). */
    balanceEvaluator?: SkdBalanceEvaluator$
    /** Optional custom token generator for action refs (defaults to opaque counter-free prefix). */
    tokenFactory?: () => string
    /** Optional hierarchy parent map per group field for `groupType: "hierarchy" | "hierarchy_only"` (SKB-13). */
    hierarchyParents?: Readonly<Record<string, Readonly<Record<string, SkdHierarchyParentEntry$>>>>
    /** Optional multi-dataset plan & external DataSetObject rows (SKB-13). */
    dataSets?: readonly SkdDataSetNode$[]
    dataSetLinks?: readonly SkdDataSetLink$[]
    objectDataSets?: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>
    queryRowsByName?: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>
}

// ---------------------------------------------------------------------------
// Typed Value Helpers
// ---------------------------------------------------------------------------

function isSkdTypedValue(v: unknown): v is SkdTypedValue$ {
    return typeof v === "object" && v !== null && "kind" in v && "raw" in v
}

function coerceTypedValue(v: unknown, hintKind?: SkdScalarKind$): SkdTypedValue$ {
    if (v === null || v === undefined) return typedNull$()
    if (isSkdTypedValue(v)) return v
    if (typeof v === "boolean") return { kind: "boolean", raw: v }
    if (typeof v === "bigint") {
        const d = SkdDecimal$.parse(v)
        return { kind: "decimal", raw: d.toString(), scale: d.scale }
    }
    if (typeof v === "number") {
        if (hintKind === "integer") return { kind: "integer", raw: Math.trunc(v) }
        const d = SkdDecimal$.parse(v)
        return { kind: "decimal", raw: d.toString(), scale: d.scale }
    }
    if (v instanceof Date) {
        const iso = v.toISOString()
        return hintKind === "date"
            ? { kind: "date", raw: iso.slice(0, 10) }
            : { kind: "timestamp", raw: iso }
    }
    const s = String(v)
    if (hintKind === "decimal") {
        try {
            const d = SkdDecimal$.parse(s)
            return { kind: "decimal", raw: d.toString(), scale: d.scale }
        } catch {
            return { kind: "string", raw: s }
        }
    }
    if (hintKind === "integer") {
        const n = Number(s)
        return Number.isFinite(n) ? { kind: "integer", raw: Math.trunc(n) } : { kind: "string", raw: s }
    }
    if (hintKind === "date") return { kind: "date", raw: s }
    if (hintKind === "timestamp") return { kind: "timestamp", raw: s }
    if (hintKind === "ref") return { kind: "ref", raw: s }
    return { kind: "string", raw: s }
}

function normalizeRows(
    rows: readonly Readonly<Record<string, unknown>>[],
    fields: readonly SkdFieldDescriptor$[],
): SkdRow$[] {
    const kindMap = new Map<string, SkdScalarKind$>()
    for (const f of fields) {
        kindMap.set(f.dataPath, f.scalarKind)
        if (f.field !== f.dataPath) kindMap.set(f.field, f.scalarKind)
    }
    return rows.map(raw => {
        const out: Record<string, SkdTypedValue$> = {}
        for (const [k, v] of Object.entries(raw)) {
            out[k] = coerceTypedValue(v, kindMap.get(k))
        }
        return out
    })
}

function isNullValue(v: SkdTypedValue$ | undefined): boolean {
    return !v || v.kind === "null" || v.raw === null || v.raw === undefined
}

function valueKey(v: SkdTypedValue$ | undefined): string {
    if (isNullValue(v)) return "__NULL__"
    if (v!.kind === "decimal" || v!.kind === "integer") {
        try {
            return `num:${SkdDecimal$.parse(String(v!.raw)).toString()}`
        } catch {
            // fallback
        }
    }
    return `${v!.kind}:${String(v!.raw)}`
}

function compareValues(a: SkdTypedValue$ | undefined, b: SkdTypedValue$ | undefined): number {
    const aNull = isNullValue(a)
    const bNull = isNullValue(b)
    if (aNull && bNull) return 0
    if (aNull) return -1
    if (bNull) return 1
    if (
        (a!.kind === "decimal" || a!.kind === "integer")
        && (b!.kind === "decimal" || b!.kind === "integer")
    ) {
        return SkdDecimal$.parse(String(a!.raw)).compare(SkdDecimal$.parse(String(b!.raw)))
    }
    if (a!.kind === "boolean" && b!.kind === "boolean") {
        return Number(Boolean(a!.raw)) - Number(Boolean(b!.raw))
    }
    const sa = String(a!.raw)
    const sb = String(b!.raw)
    return sa < sb ? -1 : sa > sb ? 1 : 0
}

function compareByOrder(
    a: SkdRow$,
    b: SkdRow$,
    order: readonly { field: string; dir: "asc" | "desc" }[],
): number {
    for (const o of order) {
        const cmp = compareValues(a[o.field], b[o.field])
        if (cmp !== 0) return o.dir === "desc" ? -cmp : cmp
    }
    return 0
}

function makeTupleKey(row: SkdRow$, fields: readonly string[]): string {
    return fields.map(f => valueKey(row[f])).join("\u001f")
}

function extractKeysObject(row: SkdRow$, fields: readonly string[]): Record<string, SkdTypedValue$> {
    const out: Record<string, SkdTypedValue$> = {}
    for (const f of fields) out[f] = row[f] ?? typedNull$()
    return out
}

// ---------------------------------------------------------------------------
// Filter Evaluation (Row-level & Group-aggregate level)
// ---------------------------------------------------------------------------

function isInHierarchy$(
    lhs: SkdTypedValue$ | undefined,
    rhs: SkdTypedValue$ | SkdTypedValue$[] | undefined,
    parentMap?: Readonly<Record<string, { parent: string | null; title?: string; isFolder?: boolean }>>,
): boolean {
    if (isNullValue(lhs)) return false
    const targets = new Set(
        (Array.isArray(rhs) ? rhs : rhs ? [rhs] : [])
            .filter(item => !isNullValue(item))
            .map(item => String(item!.raw)),
    )
    if (targets.size === 0) return false
    let cur: string | null = String(lhs!.raw)
    const seen = new Set<string>()
    for (let depth = 0; depth < 32 && cur != null; depth++) {
        if (targets.has(cur)) return true
        if (seen.has(cur)) break
        seen.add(cur)
        const nextParent: string | null | undefined = parentMap?.[cur]?.parent
        cur = nextParent ?? null
    }
    return false
}

function evalComparison(
    lhs: SkdTypedValue$ | undefined,
    op: Extract<SkdFilterExpr$, { kind: "cond" }>["op"],
    rhs: SkdTypedValue$ | SkdTypedValue$[] | undefined,
    parentMap?: Readonly<Record<string, { parent: string | null; title?: string; isFolder?: boolean }>>,
): boolean {
    if (op === "is_null") return isNullValue(lhs)
    if (op === "is_not_null") return !isNullValue(lhs)
    if (op === "in_hierarchy" || op === "not_in_hierarchy" || op === "in_list_by_hierarchy" || op === "not_in_list_by_hierarchy") {
        if (isNullValue(lhs)) return false
        const found = isInHierarchy$(lhs, rhs, parentMap)
        return (op === "in_hierarchy" || op === "in_list_by_hierarchy") ? found : !found
    }
    if (op === "in" || op === "not_in") {
        const list = Array.isArray(rhs) ? rhs : rhs ? [rhs] : []
        if (isNullValue(lhs)) return false
        const found = list.some(item => !isNullValue(item) && compareValues(lhs, item) === 0)
        return op === "in" ? found : !found
    }
    if (Array.isArray(rhs) || isNullValue(lhs) || isNullValue(rhs)) return false
    if (op === "like" || op === "not_like") {
        // SQL LIKE / ILIKE with backslash escape support (\% \_ \\) and /is matching newlines (SKM-15).
        const rawPat = String(rhs!.raw)
        let pattern = ""
        for (let i = 0; i < rawPat.length; i++) {
            const ch = rawPat[i]
            if (ch === "\\" && i + 1 < rawPat.length) {
                const next = rawPat[++i]
                pattern += next.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
            } else if (ch === "%") {
                pattern += ".*"
            } else if (ch === "_") {
                pattern += "."
            } else {
                pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
            }
        }
        const matched = new RegExp(`^${pattern}$`, "is").test(String(lhs!.raw))
        return op === "like" ? matched : !matched
    }
    if (op === "contains" || op === "not_contains") {
        const matched = String(lhs!.raw).toLowerCase().includes(String(rhs!.raw).toLowerCase())
        return op === "contains" ? matched : !matched
    }
    if (op === "begins_with" || op === "not_begins_with") {
        const matched = String(lhs!.raw).toLowerCase().startsWith(String(rhs!.raw).toLowerCase())
        return op === "begins_with" ? matched : !matched
    }
    const cmp = compareValues(lhs, rhs)
    switch (op) {
        case "eq": return cmp === 0
        case "ne": return cmp !== 0
        case "lt": return cmp < 0
        case "le": return cmp <= 0
        case "gt": return cmp > 0
        case "ge": return cmp >= 0
        default: return false
    }
}

function resolveFilterExprValue(
    fieldOrExpr: string,
    mode: "row" | "agg",
    rowOrRows: SkdRow$ | readonly SkdRow$[],
    diagnostics?: SkdDiagnostic$[],
    groupTotals?: Readonly<Record<string, SkdTypedValue$>>,
): SkdTypedValue$ {
    if (mode === "row") {
        const row = rowOrRows as SkdRow$
        if (fieldOrExpr in row) return row[fieldOrExpr]
        if (/[+\-*/()]/.test(fieldOrExpr)) {
            try {
                return evalRowExpr$(parseSkdExpression$(fieldOrExpr), row)
            } catch {
                return typedNull$()
            }
        }
        return typedNull$()
    }
    const rows = rowOrRows as readonly SkdRow$[]
    if (/[+\-*/()]/.test(fieldOrExpr)) {
        try {
            return evalAggExpr$(parseSkdExpression$(fieldOrExpr), rows, diagnostics)
        } catch {
            return typedNull$()
        }
    }
    // SKM-15: Plain field names in groupFilter evaluate against computed group totals (keys + resource aggregates).
    if (groupTotals && fieldOrExpr in groupTotals) {
        return groupTotals[fieldOrExpr] ?? typedNull$()
    }
    if (rows.length === 0) return typedNull$()
    const first = rows[0][fieldOrExpr]
    return first ?? typedNull$()
}

function evaluateFilter(
    expr: SkdFilterExpr$,
    mode: "row" | "agg",
    target: SkdRow$ | readonly SkdRow$[],
    parameters: Readonly<Record<string, SkdTypedValue$>>,
    diagnostics?: SkdDiagnostic$[],
    groupTotals?: Readonly<Record<string, SkdTypedValue$>>,
    hierarchyParents?: Readonly<Record<string, Readonly<Record<string, { parent: string | null; title?: string; isFolder?: boolean }>>>>,
): boolean {
    if (expr.use === false) return true
    if (expr.kind === "group") {
        const active = expr.items.filter(it => it.use !== false)
        if (active.length === 0) return true
        if (expr.logic === "and") return active.every(it => evaluateFilter(it, mode, target, parameters, diagnostics, groupTotals, hierarchyParents))
        if (expr.logic === "or") return active.some(it => evaluateFilter(it, mode, target, parameters, diagnostics, groupTotals, hierarchyParents))
        return !active.every(it => evaluateFilter(it, mode, target, parameters, diagnostics, groupTotals, hierarchyParents))
    }
    const lhs = resolveFilterExprValue(expr.field, mode, target, diagnostics, groupTotals)
    let rhs: SkdTypedValue$ | SkdTypedValue$[] | undefined = expr.value
    if (expr.rightField) {
        rhs = resolveFilterExprValue(expr.rightField, mode, target, diagnostics, groupTotals)
    } else if (expr.paramName && parameters[expr.paramName]) {
        rhs = parameters[expr.paramName]
    }
    return evalComparison(lhs, expr.op, rhs, hierarchyParents?.[expr.field])
}

function evaluateFilterList(
    filters: readonly SkdFilterExpr$[],
    mode: "row" | "agg",
    target: SkdRow$ | readonly SkdRow$[],
    parameters: Readonly<Record<string, SkdTypedValue$>>,
    diagnostics?: SkdDiagnostic$[],
    groupTotals?: Readonly<Record<string, SkdTypedValue$>>,
    hierarchyParents?: Readonly<Record<string, Readonly<Record<string, { parent: string | null; title?: string; isFolder?: boolean }>>>>,
): boolean {
    return filters.every(f => evaluateFilter(f, mode, target, parameters, diagnostics, groupTotals, hierarchyParents))
}

// ---------------------------------------------------------------------------
// Formula Evaluation
// ---------------------------------------------------------------------------

function resolveEffectiveFormulas(
    plan: SkdCompiledPlan$,
    node: SkdStructureNodePlan$ | null,
    isOverall: boolean,
): Record<string, SkdLevelFormulaPlan$> {
    if (isOverall) {
        const out: Record<string, SkdLevelFormulaPlan$> = {}
        const byPath = new Map<string, SkdLevelFormulaPlan$[]>()
        for (const f of plan.formulas) {
            const list = byPath.get(f.dataPath) ?? []
            list.push(f)
            byPath.set(f.dataPath, list)
        }
        for (const [dp, cands] of byPath.entries()) {
            const pick = cands.find(c => c.scopeKind === "overall") ?? cands.find(c => c.scopeKind === "universal")
            if (pick) out[dp] = pick
        }
        return out
    }
    if (node?.resolvedFormulas && Object.keys(node.resolvedFormulas).length > 0) {
        return node.resolvedFormulas
    }
    const out: Record<string, SkdLevelFormulaPlan$> = {}
    for (const f of plan.formulas) {
        if (f.scopeKind === "universal" || !(f.dataPath in out)) {
            out[f.dataPath] = f
        }
    }
    return out
}

function evalNodeAggregates(
    plan: SkdCompiledPlan$,
    node: SkdStructureNodePlan$ | null,
    rows: readonly SkdRow$[],
    isOverall: boolean,
    diagnostics: SkdDiagnostic$[],
): Record<string, SkdTypedValue$> {
    const out: Record<string, SkdTypedValue$> = {}
    if (rows.length === 0) return out
    const formulas = resolveEffectiveFormulas(plan, node, isOverall)
    for (const [dataPath, formula] of Object.entries(formulas)) {
        try {
            out[dataPath] = evalAggExpr$(formula.ast as SkdExprAst$, rows, diagnostics)
        } catch (err) {
            diagnostics.push({
                code: "formula_eval_error",
                severity: "warning",
                field: dataPath,
                message: err instanceof Error ? err.message : String(err),
            })
            out[dataPath] = typedNull$()
        }
    }
    // Also evaluate any numeric resource fields not covered by formulas
    for (const f of plan.fields) {
        if (f.isHiddenKey || f.dataPath in out) continue
        if (f.scalarKind === "decimal" && !f.isCalculated) {
            let acc = SkdDecimal$.ZERO
            let any = false
            for (const r of rows) {
                const v = r[f.dataPath]
                if (v && (v.kind === "decimal" || v.kind === "integer") && v.raw !== null) {
                    acc = acc.add(SkdDecimal$.parse(String(v.raw)))
                    any = true
                }
            }
            if (any) out[f.dataPath] = typedDecimal$(acc)
        }
    }
    return out
}

// ---------------------------------------------------------------------------
// Grouping Helper
// ---------------------------------------------------------------------------

interface GroupBucket$ {
    keyTuple: string
    keys: Record<string, SkdTypedValue$>
    rows: SkdRow$[]
}

function groupRows(
    rows: readonly SkdRow$[],
    groupFields: readonly string[],
    order: readonly { field: string; dir: "asc" | "desc" }[],
): GroupBucket$[] {
    if (groupFields.length === 0) {
        return [{ keyTuple: "__ALL__", keys: {}, rows: [...rows] }]
    }
    const map = new Map<string, GroupBucket$>()
    for (const r of rows) {
        const kt = makeTupleKey(r, groupFields)
        let bucket = map.get(kt)
        if (!bucket) {
            bucket = {
                keyTuple: kt,
                keys: extractKeysObject(r, groupFields),
                rows: [],
            }
            map.set(kt, bucket)
        }
        bucket.rows.push(r)
    }
    const buckets = [...map.values()]
    const effectiveOrder = order.length > 0
        ? order.filter(o => groupFields.includes(o.field))
        : groupFields.map(f => ({ field: f, dir: "asc" as const }))
    if (effectiveOrder.length > 0) {
        buckets.sort((a, b) => {
            for (const o of effectiveOrder) {
                const cmp = compareValues(a.keys[o.field], b.keys[o.field])
                if (cmp !== 0) return o.dir === "desc" ? -cmp : cmp
            }
            return 0
        })
    }
    return buckets
}

// ---------------------------------------------------------------------------
// Main Executor
// ---------------------------------------------------------------------------

export function executeSkdPlan$(
    plan: SkdCompiledPlan$,
    rawRows: readonly Readonly<Record<string, unknown>>[],
    options: SkdExecuteOptions$ = {},
): SkdExecuteResponse$ {
    const diagnostics: SkdDiagnostic$[] = [...plan.diagnostics]
    const rowLimit = options.rowLimit ?? plan.rowLimit ?? 10000
    let rows: SkdRow$[] = options.dataSets && options.dataSets.length > 0
        ? executeDataSetPlan$(options.dataSets, options.dataSetLinks, {
            objectDataSets: options.objectDataSets,
            queryRowsByName: options.queryRowsByName,
            fields: plan.fields,
        })
        : normalizeRows(rawRows, plan.fields)

    // SKB-13: Evaluate calculated fields per row BEFORE root filters, grouping, and aggregation!
    const calcFields = plan.fields.filter(f => f.isCalculated && (f.calcAst || f.calcExpression))
    if (calcFields.length > 0) {
        const compiledCalcs = calcFields.map(f => ({
            dataPath: f.dataPath,
            ast: (f.calcAst && typeof f.calcAst === "object" && "kind" in (f.calcAst as Record<string, unknown>)
                ? f.calcAst
                : parseSkdExpression$(String(f.calcExpression))) as SkdExprAst$,
        }))
        rows = rows.map(r => {
            const enriched: Record<string, SkdTypedValue$> = {...r}
            for (const cf of compiledCalcs) {
                try {
                    enriched[cf.dataPath] = evalRowExpr$(cf.ast, enriched)
                } catch {
                    enriched[cf.dataPath] = typedNull$()
                }
            }
            return enriched
        })
    }

    // Optional Wave 3 balance evaluator hook (no circular dependency)
    if (options.balanceEvaluator) {
        rows = options.balanceEvaluator({ plan, rows, diagnostics })
    }

    // Apply all dataset/source/outer/virtual_table/having root filters (exact row-level check)
    const rootFilters: SkdFilterExpr$[] = plan.filterScopes
        .filter(
            fs =>
                fs.placement === "virtual_table_param"
                || fs.placement === "source_where"
                || fs.placement === "outer_where"
                || fs.placement === "dataset_filter"
                || fs.placement === "query_having",
        )
        .map(fs => fs.expr)

    const filteredRows = rootFilters.length > 0
        ? rows.filter(r => evaluateFilterList(rootFilters, "row", r, plan.parameters, diagnostics, undefined, options.hierarchyParents))
        : rows

    // Row limit overflow guard: NEVER emit a fake grand total when overflowed!
    const overflow = filteredRows.length > rowLimit
    const stream: SkdStreamItem$[] = []
    const detailsGraph: Record<string, SkdDetailsNode$> = {}
    let seq = 0
    let detailSeq = 0
    const nextDetailId = (prefix: string) => `${prefix}_${++detailSeq}`
    const makeToken = options.tokenFactory ?? (() => `skd_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`)

    const visibleCols = plan.fields.filter(f => !f.isHiddenKey).map(f => f.dataPath)
    const makeMeta = (isOverflow: boolean): SkdResultMetadata$ => ({
        resultId: options.resultId ?? `res_${Date.now().toString(36)}`,
        windowId: options.windowId ?? "default",
        reportCode: plan.reportCode,
        variantName: plan.variantName,
        schemaVersion: plan.schemaVersion,
        rowCount: isOverflow ? filteredRows.length : filteredRows.length,
        overflow: isOverflow,
        rowLimit,
        effectiveParameters: { ...plan.parameters },
        effectiveFilters: rootFilters,
        expiresAt: options.expiresAt ?? new Date(Date.now() + 3600_000).toISOString(),
    })

    if (overflow) {
        diagnostics.push({
            code: "row_limit_exceeded",
            severity: "warning",
            message: `Result exceeded row limit (${rowLimit}); grand total omitted`,
        })
        return {
            meta: makeMeta(true),
            plan,
            stream: [],
            detailsGraph,
            diagnostics,
        }
    }

    // Header item
    stream.push({
        seq: ++seq,
        kind: "header",
        level: 0,
        nodeName: plan.reportName,
        groupFields: [],
        values: {},
        columns: visibleCols,
    })

    const hasRootFilter = rootFilters.length > 0
    if (hasRootFilter) {
        stream.push({
            seq: ++seq,
            kind: "filter_banner",
            level: 0,
            nodeName: "Filters",
            groupFields: [],
            values: {},
        })
    }

    // Attach cell action refs for platform drill-down & details inspection (SKB-01 / SKB-11)
    const buildActionsForNode = (
        keys: Record<string, SkdTypedValue$>,
        values: Record<string, SkdTypedValue$>,
        recordKey?: Record<string, SkdTypedValue$> | null,
    ): SkdStreamItem$["actions"] => {
        if (Object.keys(values).length === 0 && !recordKey) return undefined
        const actions: Record<string, SkdCellActionRefFallback$> = {}
        for (const k of Object.keys(values)) {
            actions[k] = {
                token: makeToken(),
                kind: "drill_down",
                resourceField: k,
                availableFields: Object.keys(keys),
            }
        }
        return actions
    }

    type SkdCellActionRefFallback$ = NonNullable<SkdStreamItem$["actions"]>[string]

    // -----------------------------------------------------------------------
    // Recursive node emitter (group & details)
    // -----------------------------------------------------------------------
    function emitNode(
        node: SkdStructureNodePlan$,
        inputRows: readonly SkdRow$[],
        level: number,
        parentDetailId: string | null,
        parentKeys: Record<string, SkdTypedValue$>,
    ): SkdRow$[] {
        // Apply group_records_filter BEFORE grouping/aggregation for this node (V11)
        const recFilteredRows = node.recordsFilter.length > 0
            ? inputRows.filter(r => evaluateFilterList(node.recordsFilter, "row", r, plan.parameters, diagnostics, undefined, options.hierarchyParents))
            : inputRows

        if (node.kind === "table") {
            return emitPivotTable(node, recFilteredRows, level, parentDetailId, parentKeys)
        }

        if (node.kind === "chart") {
            const cfg = node.chartConfig
            if (!cfg || !cfg.pointField) return [...recFilteredRows]
            const pointField = cfg.pointField
            const seriesField = cfg.seriesField ?? null
            const valueFields = cfg.valueFields.length > 0
                ? cfg.valueFields
                : Object.keys(resolveEffectiveFormulas(plan, node, false)).slice(0, 1)
            const fieldTitle = (dp: string) => plan.fields.find(f => f.dataPath === dp)?.title ?? dp
            const fmtVal = (v: SkdTypedValue$ | undefined) => {
                if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return "(Empty)"
                return v.presentation ?? String(v.raw)
            }
            const toNum = (v: SkdTypedValue$ | undefined): number => {
                if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return 0
                const n = Number(v.raw)
                return Number.isFinite(n) ? n : 0
            }

            const pointBuckets = groupRows(recFilteredRows, [pointField], node.order.filter(o => o.field === pointField))
            const points = pointBuckets.map(b => ({
                key: valueKey(b.keys[pointField]),
                label: fmtVal(b.keys[pointField]),
                val: b.keys[pointField],
            }))

            const seriesList: { key: string; label: string; valueField: string; seriesVal?: SkdTypedValue$ }[] = []
            if (seriesField) {
                const serBuckets = groupRows(recFilteredRows, [seriesField], node.order.filter(o => o.field === seriesField))
                const primaryValField = valueFields[0] ?? ""
                for (const sb of serBuckets) {
                    const sk = valueKey(sb.keys[seriesField])
                    seriesList.push({
                        key: sk,
                        label: fmtVal(sb.keys[seriesField]),
                        valueField: primaryValField,
                        seriesVal: sb.keys[seriesField],
                    })
                }
            } else {
                for (const vf of valueFields) {
                    seriesList.push({key: vf, label: fieldTitle(vf), valueField: vf})
                }
            }

            const data: SkdChartDatum$[] = []
            const actions: Record<string, SkdCellActionRef$> = {}
            const chartId = nextDetailId("chart")
            detailsGraph[chartId] = {
                id: chartId,
                kind: "group",
                nodeName: node.name,
                parentIds: parentDetailId ? [parentDetailId] : [],
                keys: {...parentKeys},
                action: "drill_down",
            }

            for (let si = 0; si < seriesList.length; si++) {
                const ser = seriesList[si]
                for (let pi = 0; pi < points.length; pi++) {
                    const pt = points[pi]
                    const matched = recFilteredRows.filter(r =>
                        valueKey(r[pointField]) === pt.key
                        && (!seriesField || valueKey(r[seriesField]) === ser.key),
                    )
                    if (matched.length === 0) continue
                    const aggs = evalNodeAggregates(plan, node, matched, false, diagnostics)
                    const tv = aggs[ser.valueField] ?? matched[0]?.[ser.valueField] ?? typedNull$()
                    const actionKey = `${si}:${pi}`
                    const datumKeys: Record<string, SkdTypedValue$> = {
                        ...parentKeys,
                        [pointField]: pt.val,
                        ...(seriesField && ser.seriesVal ? {[seriesField]: ser.seriesVal} : {}),
                    }
                    const dId = nextDetailId("cdat")
                    detailsGraph[dId] = {
                        id: dId,
                        kind: "intersection",
                        nodeName: node.name,
                        parentIds: [chartId],
                        keys: datumKeys,
                        resourceField: ser.valueField,
                        resourceValue: tv,
                        action: "drill_down",
                    }
                    actions[actionKey] = {
                        token: makeToken(),
                        kind: "drill_down",
                        resourceField: ser.valueField,
                    }
                    data.push({
                        seriesKey: ser.key,
                        seriesLabel: ser.label,
                        pointKey: pt.key,
                        pointLabel: pt.label,
                        valueField: ser.valueField,
                        value: tv,
                        numericValue: toNum(tv),
                        actionKey,
                    })
                }
            }

            const chartData: SkdChartData$ = {
                chartType: cfg.chartType,
                title: cfg.title ?? node.name,
                seriesField,
                pointField,
                valueFields,
                showLegend: cfg.showLegend !== false,
                showValues: cfg.showValues === true,
                points: points.map(p => ({key: p.key, label: p.label})),
                series: seriesList.map(s => ({key: s.key, label: s.label, valueField: s.valueField})),
                data,
            }

            stream.push({
                seq: ++seq,
                kind: "chart",
                level,
                nodeName: node.name,
                groupFields: seriesField ? [pointField, seriesField] : [pointField],
                values: {},
                chartData,
                actions,
                detailNodeId: chartId,
            })
            return [...recFilteredRows]
        }

        if (node.kind === "details") {
            if (node.detailMode === "records") {
                // Records mode: keep every individual row (e.g. OpNo 1 & 2 for 20 & 15)
                // even when record key fields are hidden from visible columns!
                const sorted = [...recFilteredRows]
                const sortSpec = node.order.length > 0
                    ? node.order
                    : plan.recordKeyFields.map(f => ({ field: f, dir: "asc" as const }))
                if (sortSpec.length > 0) sorted.sort((a, b) => compareByOrder(a, b, sortSpec))

                const hiddenSet = new Set(plan.recordKeyFields.filter(k => {
                    const fd = plan.fields.find(f => f.dataPath === k)
                    return fd?.isHiddenKey
                }))
                const cols = node.selection.filter(c => !hiddenSet.has(c))

                for (const r of sorted) {
                    const values: Record<string, SkdTypedValue$> = {}
                    for (const col of cols) values[col] = r[col] ?? typedNull$()
                    // Evaluate row-level formulas if any aren't directly on the row
                    for (const [dp, formula] of Object.entries(resolveEffectiveFormulas(plan, node, false))) {
                        if (!(dp in values) || isNullValue(values[dp])) {
                            try {
                                values[dp] = evalAggExpr$(formula.ast as SkdExprAst$, [r], diagnostics)
                            } catch {
                                // leave null
                            }
                        }
                    }
                    const recKeyObj = plan.recordKeyFields.length > 0
                        ? extractKeysObject(r, plan.recordKeyFields)
                        : null
                    const detailId = nextDetailId("det")
                    detailsGraph[detailId] = {
                        id: detailId,
                        kind: "detail",
                        nodeName: node.name,
                        parentIds: parentDetailId ? [parentDetailId] : [],
                        keys: { ...parentKeys },
                        recordKey: recKeyObj,
                        action: "drill_down",
                    }
                    stream.push({
                        seq: ++seq,
                        kind: "detail",
                        level,
                        nodeName: node.name,
                        groupFields: [],
                        rowKey: { ...parentKeys },
                        values,
                        actions: buildActionsForNode(parentKeys, values, recKeyObj),
                        detailNodeId: detailId,
                        columns: cols,
                    })
                }
                return sorted
            }

            // Aggregated details mode: coalesce rows by non-resource selected dimensions (e.g. A/X -> 3/35)
            const hiddenSet = new Set(plan.fields.filter(f => f.isHiddenKey).map(f => f.dataPath))
            const formulaPaths = new Set(plan.formulas.map(f => f.dataPath))
            const cols = node.selection.filter(c => !hiddenSet.has(c))
            const dimKeys = cols.filter(c => {
                const fd = plan.fields.find(f => f.dataPath === c)
                return !formulaPaths.has(c) && fd?.scalarKind !== "decimal"
            })
            const buckets = groupRows(recFilteredRows, dimKeys, node.order)
            const emittedRows: SkdRow$[] = []

            for (const b of buckets) {
                if (b.rows.length === 0) continue
                const aggs = evalNodeAggregates(plan, node, b.rows, false, diagnostics)
                if (node.groupFilter.length > 0 && !evaluateFilterList(node.groupFilter, "agg", b.rows, plan.parameters, diagnostics, { ...b.keys, ...aggs }, options.hierarchyParents)) {
                    continue
                }
                const values: Record<string, SkdTypedValue$> = {}
                for (const col of cols) {
                    values[col] = col in b.keys ? b.keys[col] : (aggs[col] ?? b.rows[0]?.[col] ?? typedNull$())
                }
                for (const [k, v] of Object.entries(aggs)) {
                    if (!(k in values) && cols.includes(k)) values[k] = v
                }
                const detailId = nextDetailId("det")
                const mergedKeys = { ...parentKeys, ...b.keys }
                detailsGraph[detailId] = {
                    id: detailId,
                    kind: "detail",
                    nodeName: node.name,
                    parentIds: parentDetailId ? [parentDetailId] : [],
                    keys: mergedKeys,
                    action: "drill_down",
                }
                stream.push({
                    seq: ++seq,
                    kind: "detail",
                    level,
                    nodeName: node.name,
                    groupFields: dimKeys,
                    rowKey: mergedKeys,
                    values,
                    actions: buildActionsForNode(mergedKeys, values),
                    detailNodeId: detailId,
                    columns: cols,
                })
                emittedRows.push(...b.rows)
            }
            return emittedRows
        }

        // Group node (supports items, hierarchy, hierarchy_only — SKB-13)
        if ((node.groupType === "hierarchy" || node.groupType === "hierarchy_only") && node.groupFields.length === 1) {
            const hField = node.groupFields[0]
            const parentsMap: Record<string, SkdHierarchyParentEntry$> = {
                ...(options.hierarchyParents?.[hField] ?? {}),
            }
            // Also learn parent relationships directly from rows when hierarchyParentField is declared!
            if (node.hierarchyParentField) {
                for (const r of recFilteredRows) {
                    const keyStr = r[hField]?.raw != null ? String(r[hField].raw) : ""
                    if (!keyStr || parentsMap[keyStr]) continue
                    const pVal = r[node.hierarchyParentField]
                    const parentStr = pVal && pVal.kind !== "null" && pVal.raw != null && String(pVal.raw) !== "" ? String(pVal.raw) : null
                    parentsMap[keyStr] = {parent: parentStr}
                }
            }

            const directRows = new Map<string, SkdRow$[]>()
            const allRowsByNode = new Map<string, SkdRow$[]>()
            const childrenByParent = new Map<string | null, Set<string>>()
            const addChild = (p: string | null, c: string) => {
                let s = childrenByParent.get(p)
                if (!s) { s = new Set(); childrenByParent.set(p, s) }
                s.add(c)
            }
            const addRow = (id: string, r: SkdRow$) => {
                let arr = allRowsByNode.get(id)
                if (!arr) { arr = []; allRowsByNode.set(id, arr) }
                arr.push(r)
            }
            for (const r of recFilteredRows) {
                const rawKey = r[hField]?.raw != null ? String(r[hField].raw) : ""
                let dl = directRows.get(rawKey)
                if (!dl) { dl = []; directRows.set(rawKey, dl) }
                dl.push(r)
                const visited = new Set<string>()
                let cur: string | null = rawKey
                let depth = 0
                while (cur !== null && !visited.has(cur) && depth < 16) {
                    visited.add(cur)
                    depth++
                    addRow(cur, r)
                    const pId: string | null = parentsMap[cur]?.parent ?? null
                    addChild(pId, cur)
                    cur = pId
                }
            }

            const survivingHierarchyRows: SkdRow$[] = []
            const emitHierarchyLevel = (
                parentId: string | null,
                curLevel: number,
                curParentDetailId: string | null,
                curParentKeys: Record<string, SkdTypedValue$>,
            ) => {
                const childIds = [...(childrenByParent.get(parentId) ?? [])].sort((a, b) => {
                    const dir = node.order.find(o => o.field === hField)?.dir === "desc" ? -1 : 1
                    return a < b ? -dir : a > b ? dir : 0
                })
                for (const cid of childIds) {
                    const subRows = allRowsByNode.get(cid) ?? []
                    if (subRows.length === 0) continue
                    const hasSubHierarchy = (childrenByParent.get(cid)?.size ?? 0) > 0
                    const isFolder = hasSubHierarchy || parentsMap[cid]?.isFolder === true
                    if (node.groupType === "hierarchy_only" && !isFolder) continue

                    const aggs = evalNodeAggregates(plan, node, subRows, false, diagnostics)
                    const keyVal: SkdTypedValue$ = {
                        kind: "string",
                        raw: cid,
                        ...(parentsMap[cid]?.title ? {presentation: parentsMap[cid].title} : {}),
                    }
                    const nodeKeys = {[hField]: keyVal}
                    if (node.groupFilter.length > 0 && !evaluateFilterList(node.groupFilter, "agg", subRows, plan.parameters, diagnostics, {...nodeKeys, ...aggs})) {
                        continue
                    }
                    if (parentId === null) survivingHierarchyRows.push(...subRows)

                    const values: Record<string, SkdTypedValue$> = {...nodeKeys, ...aggs}
                    const mergedKeys = {...curParentKeys, ...nodeKeys}
                    const grpDetailId = nextDetailId("hgrp")
                    detailsGraph[grpDetailId] = {
                        id: grpDetailId,
                        kind: "group",
                        nodeName: node.name,
                        parentIds: curParentDetailId ? [curParentDetailId] : [],
                        keys: mergedKeys,
                        action: "drill_down",
                    }
                    stream.push({
                        seq: ++seq,
                        kind: "group_open",
                        level: curLevel,
                        nodeName: node.name,
                        groupFields: node.groupFields,
                        rowKey: mergedKeys,
                        values: nodeKeys,
                        detailNodeId: grpDetailId,
                    })
                    const atTop = node.totalsPlacement === "begin"
                    stream.push({
                        seq: ++seq,
                        kind: "group_header",
                        level: curLevel,
                        nodeName: node.name,
                        groupFields: node.groupFields,
                        rowKey: mergedKeys,
                        values: atTop ? values : nodeKeys,
                        actions: atTop ? buildActionsForNode(mergedKeys, values) : {},
                        detailNodeId: grpDetailId,
                        columns: node.selection,
                    })
                    if (hasSubHierarchy) {
                        emitHierarchyLevel(cid, curLevel + 1, grpDetailId, mergedKeys)
                    }
                    const ownRows = directRows.get(cid)
                    if (node.groupType === "hierarchy" && ownRows?.length && node.children) {
                        for (const child of node.children) {
                            emitNode(child, ownRows, curLevel + 1, grpDetailId, mergedKeys)
                        }
                    }
                    if (node.totalsPlacement === "end") {
                        stream.push({
                            seq: ++seq,
                            kind: "group_footer",
                            level: curLevel,
                            nodeName: node.name,
                            groupFields: node.groupFields,
                            rowKey: mergedKeys,
                            values,
                            actions: buildActionsForNode(mergedKeys, values),
                            detailNodeId: grpDetailId,
                            columns: node.selection,
                        })
                    }
                    stream.push({
                        seq: ++seq,
                        kind: "group_close",
                        level: curLevel,
                        nodeName: node.name,
                        groupFields: node.groupFields,
                        rowKey: mergedKeys,
                        values: {},
                        detailNodeId: grpDetailId,
                    })
                }
            }
            emitHierarchyLevel(null, level, parentDetailId, parentKeys)
            return survivingHierarchyRows
        }

        const buckets = groupRows(recFilteredRows, node.groupFields, node.order)
        const survivingRows: SkdRow$[] = []

        for (const b of buckets) {
            if (b.rows.length === 0) continue
            // Group aggregate filter (P11, J18, ExtraGroupFilter, SKM-15):
            // - Evaluate group totals first so plain resource field names in groupFilter compare against group totals.
            // - At top level, survivingRows determines grand total (P11: 65).
            // - At nested level, caller ignores survivingRows and preserves its own parent bucket rows & grand total (A=65, Total=105)!
            const aggs = evalNodeAggregates(plan, node, b.rows, false, diagnostics)
            if (node.groupFilter.length > 0 && !evaluateFilterList(node.groupFilter, "agg", b.rows, plan.parameters, diagnostics, { ...b.keys, ...aggs })) {
                continue
            }
            survivingRows.push(...b.rows)

            const values: Record<string, SkdTypedValue$> = { ...b.keys, ...aggs }
            const mergedKeys = { ...parentKeys, ...b.keys }
            const grpDetailId = nextDetailId("grp")
            detailsGraph[grpDetailId] = {
                id: grpDetailId,
                kind: "group",
                nodeName: node.name,
                parentIds: parentDetailId ? [parentDetailId] : [],
                keys: mergedKeys,
                action: "drill_down",
            }

            stream.push({
                seq: ++seq,
                kind: "group_open",
                level,
                nodeName: node.name,
                groupFields: node.groupFields,
                rowKey: mergedKeys,
                values: b.keys,
                detailNodeId: grpDetailId,
            })

            {
                const atTop = node.totalsPlacement === "begin"
                stream.push({
                    seq: ++seq,
                    kind: "group_header",
                    level,
                    nodeName: node.name,
                    groupFields: node.groupFields,
                    rowKey: mergedKeys,
                    values: atTop ? values : b.keys,
                    actions: atTop ? buildActionsForNode(mergedKeys, values) : {},
                    detailNodeId: grpDetailId,
                    columns: node.selection,
                })
            }

            if (node.children && node.children.length > 0) {
                for (const child of node.children) {
                    // Intentionally pass FULL `b.rows` so nested group aggregate filters
                    // hide child groups WITHOUT mutating parent total or grand total!
                    emitNode(child, b.rows, level + 1, grpDetailId, mergedKeys)
                }
            }

            if (node.totalsPlacement === "end" || node.totalsPlacement === "none") {
                if (node.totalsPlacement === "end") {
                    stream.push({
                        seq: ++seq,
                        kind: "group_footer",
                        level,
                        nodeName: node.name,
                        groupFields: node.groupFields,
                        rowKey: mergedKeys,
                        values,
                        actions: buildActionsForNode(mergedKeys, values),
                        detailNodeId: grpDetailId,
                        columns: node.selection,
                    })
                }
            }

            stream.push({
                seq: ++seq,
                kind: "group_close",
                level,
                nodeName: node.name,
                groupFields: node.groupFields,
                rowKey: mergedKeys,
                values: {},
                detailNodeId: grpDetailId,
            })
        }

        return survivingRows
    }

    // -----------------------------------------------------------------------
    // 2D Pivot Table Emitter (`kind: "table"`)
    // Generates empty intersections with null resources and DetailsDAG cells
    // with 2 parents: `[rowNodeId, colNodeId]`.
    // -----------------------------------------------------------------------
    function emitPivotTable(
        node: SkdStructureNodePlan$,
        inputRows: readonly SkdRow$[],
        level: number,
        parentDetailId: string | null,
        parentKeys: Record<string, SkdTypedValue$>,
    ): SkdRow$[] {
        const rowNode = node.rows?.[0]
        const colNode = node.columns?.[0]
        const rowFields = rowNode?.groupFields ?? []
        const colFields = colNode?.groupFields ?? []

        let rowBuckets = groupRows(inputRows, rowFields, rowNode?.order ?? [])
        let colBuckets = groupRows(inputRows, colFields, colNode?.order ?? [])

        if (rowNode?.groupFilter && rowNode.groupFilter.length > 0) {
            rowBuckets = rowBuckets.filter(b => {
                const aggs = evalNodeAggregates(plan, rowNode, b.rows, false, diagnostics)
                return evaluateFilterList(rowNode.groupFilter, "agg", b.rows, plan.parameters, diagnostics, { ...b.keys, ...aggs })
            })
        }
        if (colNode?.groupFilter && colNode.groupFilter.length > 0) {
            colBuckets = colBuckets.filter(b => {
                const aggs = evalNodeAggregates(plan, colNode, b.rows, false, diagnostics)
                return evaluateFilterList(colNode.groupFilter, "agg", b.rows, plan.parameters, diagnostics, { ...b.keys, ...aggs })
            })
        }

        // Register row & column header nodes in detailsGraph
        const rowNodeIds = new Map<string, string>()
        const colNodeIds = new Map<string, string>()

        for (const rb of rowBuckets) {
            const id = nextDetailId("prow")
            rowNodeIds.set(rb.keyTuple, id)
            detailsGraph[id] = {
                id,
                kind: "group",
                nodeName: rowNode?.name ?? `${node.name}_rows`,
                parentIds: parentDetailId ? [parentDetailId] : [],
                keys: { ...parentKeys, ...rb.keys },
                action: "drill_down",
            }
        }
        for (const cb of colBuckets) {
            const id = nextDetailId("pcol")
            colNodeIds.set(cb.keyTuple, id)
            detailsGraph[id] = {
                id,
                kind: "group",
                nodeName: colNode?.name ?? `${node.name}_cols`,
                parentIds: parentDetailId ? [parentDetailId] : [],
                keys: { ...parentKeys, ...cb.keys },
                action: "drill_down",
            }
        }

        // Determine resource paths to emit in each intersection cell
        const resourcePaths = Object.keys(resolveEffectiveFormulas(plan, node, false))
        const fallbackResources = plan.fields.filter(f => !f.isHiddenKey && f.scalarKind === "decimal").map(f => f.dataPath)
        const allResPaths = [...new Set([...resourcePaths, ...fallbackResources])]

        // Emit pivot column headers
        for (const cb of colBuckets) {
            stream.push({
                seq: ++seq,
                kind: "pivot_header",
                level,
                nodeName: colNode?.name ?? node.name,
                groupFields: colFields,
                axis: "column",
                colKey: cb.keys,
                values: cb.keys,
                detailNodeId: colNodeIds.get(cb.keyTuple) ?? null,
            })
        }

        // Build row x col intersection map
        const survivingRowSet = new Set(rowBuckets.map(r => r.keyTuple))
        const survivingColSet = new Set(colBuckets.map(c => c.keyTuple))
        const cellRowsMap = new Map<string, SkdRow$[]>()
        const survivingRows: SkdRow$[] = []
        for (const r of inputRows) {
            const rk = rowFields.length > 0 ? makeTupleKey(r, rowFields) : "__ALL__"
            const ck = colFields.length > 0 ? makeTupleKey(r, colFields) : "__ALL__"
            if (!survivingRowSet.has(rk) || !survivingColSet.has(ck)) continue
            survivingRows.push(r)
            const ckPair = `${rk}\u001e${ck}`
            const list = cellRowsMap.get(ckPair) ?? []
            list.push(r)
            cellRowsMap.set(ckPair, list)
        }

        // Emit every row × col intersection (including empty intersections like B/Y!)
        for (const rb of rowBuckets) {
            const rowId = rowNodeIds.get(rb.keyTuple)!
            for (const cb of colBuckets) {
                const colId = colNodeIds.get(cb.keyTuple)!
                const cellRows = cellRowsMap.get(`${rb.keyTuple}\u001e${cb.keyTuple}`) ?? []
                const isEmpty = cellRows.length === 0

                const values: Record<string, SkdTypedValue$> = {}
                if (isEmpty) {
                    // Empty intersection preserves both axis coords and typed NULL resources (no fabricated 0!)
                    for (const rp of allResPaths) values[rp] = typedNull$()
                } else {
                    const aggs = evalNodeAggregates(plan, node, cellRows, false, diagnostics)
                    Object.assign(values, aggs)
                }

                const cellId = nextDetailId("pcell")
                const cellKeys = { ...parentKeys, ...rb.keys, ...cb.keys }
                detailsGraph[cellId] = {
                    id: cellId,
                    kind: "intersection",
                    nodeName: node.name,
                    // DetailsDAG: pivot cell has 2 parents (row node + column node)!
                    parentIds: [rowId, colId],
                    keys: cellKeys,
                    action: "drill_down",
                }

                stream.push({
                    seq: ++seq,
                    kind: "pivot_row",
                    level: level + 1,
                    nodeName: node.name,
                    groupFields: [...rowFields, ...colFields],
                    axis: "both",
                    rowKey: rb.keys,
                    colKey: cb.keys,
                    values,
                    isEmptyIntersection: isEmpty,
                    actions: isEmpty ? undefined : buildActionsForNode(cellKeys, values),
                    detailNodeId: cellId,
                })
            }

            // Emit row total
            const rowTotalRows = colBuckets.flatMap(cb => cellRowsMap.get(`${rb.keyTuple}\u001e${cb.keyTuple}`) ?? [])
            const rowAggs = evalNodeAggregates(plan, rowNode ?? node, rowTotalRows, false, diagnostics)
            stream.push({
                seq: ++seq,
                kind: "pivot_row",
                level,
                nodeName: rowNode?.name ?? node.name,
                groupFields: rowFields,
                axis: "row",
                rowKey: rb.keys,
                colKey: null,
                values: rowAggs,
                isEmptyIntersection: rowTotalRows.length === 0,
                detailNodeId: rowId,
            })
        }

        // Emit column totals
        for (const cb of colBuckets) {
            const colTotalRows = rowBuckets.flatMap(rb => cellRowsMap.get(`${rb.keyTuple}\u001e${cb.keyTuple}`) ?? [])
            const colAggs = evalNodeAggregates(plan, colNode ?? node, colTotalRows, false, diagnostics)
            stream.push({
                seq: ++seq,
                kind: "pivot_row",
                level,
                nodeName: colNode?.name ?? node.name,
                groupFields: colFields,
                axis: "column",
                rowKey: null,
                colKey: cb.keys,
                values: colAggs,
                isEmptyIntersection: colTotalRows.length === 0,
                detailNodeId: colNodeIds.get(cb.keyTuple) ?? null,
            })
        }

        return survivingRows
    }

    // -----------------------------------------------------------------------
    // Run Top-Level Structure Nodes & Emit Overall Grand Total
    // -----------------------------------------------------------------------
    let grandTotalRows: SkdRow$[] = filteredRows
    if (plan.structure.length === 1) {
        grandTotalRows = emitNode(plan.structure[0], filteredRows, 1, null, {})
    } else if (plan.structure.length > 1) {
        const unionSet = new Set<SkdRow$>()
        for (const node of plan.structure) {
            const kept = emitNode(node, filteredRows, 1, null, {})
            for (const r of kept) unionSet.add(r)
        }
        grandTotalRows = [...unionSet]
    }

    // Grand total: empty dataset produces NO fabricated 0!
    const totalValues = grandTotalRows.length > 0
        ? evalNodeAggregates(plan, null, grandTotalRows, true, diagnostics)
        : {}

    const totalId = nextDetailId("total")
    detailsGraph[totalId] = {
        id: totalId,
        kind: "total",
        nodeName: "Overall",
        parentIds: [],
        keys: {},
        action: "drill_down",
    }

    stream.push({
        seq: ++seq,
        kind: "total",
        level: 0,
        nodeName: "Overall",
        groupFields: [],
        values: totalValues,
        detailNodeId: totalId,
        columns: visibleCols,
    })

    return {
        meta: makeMeta(false),
        plan,
        stream,
        detailsGraph,
        diagnostics,
    }
}
