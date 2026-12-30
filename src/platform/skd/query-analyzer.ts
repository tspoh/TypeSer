/**
 * SKD Query Analyzer & Rewriter (SKDI-02b, SKDR-RW J/P/V/D).
 *
 * Handles:
 * - Plain vs optional `{...}` join groups (atomic multi-join vs independent groups)
 * - Batch `SELECT ... INTO` temporary table dependency pruning (J23-J25)
 * - Opaque SQL fallback wrapping without unsafe rewriting
 * - Full field dependency tracking (select, group, resource, 6 filter scopes,
 *   order, appearance, role.required, paired balance fields, drill-down params, hidden record key)
 * - Arbitrarily deep dereference path graph with shared-prefix deduplication per root
 *   and LEFT OUTER JOIN emission preserving NULL/EmptyRef rows (D01-D16)
 * - Safe predicate placement across virtual_table_param, source_where, outer_where,
 *   query_having, dataset_filter, group_records_filter, and group_aggregate_filter (P01-P13, V01-V21)
 */
import type {
    SkdComparisonOp$,
    SkdDerefNode$,
    SkdDiagnostic$,
    SkdFilterExpr$,
    SkdFilterPlacement$,
    SkdJoinDescriptor$,
    SkdScalarKind$,
    SkdScopedFilter$,
    SkdTypedValue$,
} from "./types"

export interface SkdRefFieldInfo$ {
    targetTable: string | null
    targetTypeId: string | null
    columnName?: string
    scalarKind?: SkdScalarKind$
    isReference?: boolean
    isUnion?: boolean
    isEmbedded?: boolean
}

export type SkdRefResolver$ = (
    ownerTableOrType: string,
    fieldName: string,
) => SkdRefFieldInfo$ | null

export interface SkdDerefInput$ {
    path: string
    usedBy: SkdDerefNode$["usedBy"][number]
    rootAlias?: string
    rootSourceTypeId?: string | null
    rootTable?: string | null
}

export interface SkdDerefJoinClause$ {
    joinAlias: string
    leftAlias: string
    leftField: string
    targetTable: string
    targetTypeId: string | null
    joinType: "left"
    sql: string
    prefixKey: string
    rootAlias: string
}

export interface SkdDerefGraphResult$ {
    nodes: SkdDerefNode$[]
    joinClauses: SkdDerefJoinClause$[]
    fieldExpressions: Record<string, string>
    aliasCount: number
}

export interface SkdFilterInput$ {
    scope:
        | "virtual_table_param"
        | "source_where"
        | "outer_where"
        | "query_having"
        | "dataset"
        | "dataset_filter"
        | "group_records"
        | "group_records_filter"
        | "group_aggregate"
        | "group_aggregate_filter"
        | "auto"
    expr: SkdFilterExpr$
    groupNodeName?: string | null
    groupFieldPath?: string | null
    isTopLevelGroup?: boolean
}

export interface SkdQueryContextForFilters$ {
    hasVirtualTable?: boolean
    virtualTableName?: string
    virtualTableDimensions?: Set<string> | string[]
    virtualTableResources?: Set<string> | string[]
    virtualTableAttributeRefs?: Record<string, string>
    hasGroupBy?: boolean
    preAggregatedFields?: Set<string> | string[]
    leftJoinAliases?: Set<string> | string[]
    fieldToAlias?: Record<string, string>
    primaryAlias?: string
    isOpaque?: boolean
}

export interface SkdFilterPlacementResult$ {
    placements: SkdScopedFilter$[]
    byPlacement: Record<SkdFilterPlacement$, SkdScopedFilter$[]>
    virtualTableConditionSql: string | null
    alwaysEmpty: boolean
    diagnostics: SkdDiagnostic$[]
}

export interface SkdBalanceVirtualTableResult$ {
    registerName: string
    tableKind: "Balance" | "BalanceAndTurnovers" | "Turnovers"
    pushedPredicates: SkdScopedFilter$[]
    residualPredicates: SkdScopedFilter$[]
    conditionSql: string
    alwaysEmpty: boolean
    diagnostics: SkdDiagnostic$[]
}

export interface SkdTempTablePlan$ {
    name: string
    rawSql: string
    pruned: boolean
    pruneReason?: string
}

export interface SkdQueryDependencies$ {
    selection?: string[]
    groups?: string[]
    resources?: string[]
    filters?: SkdFilterInput$[]
    order?: string[]
    appearance?: string[]
    roleRequired?: string[]
    pairedBalanceFields?: string[]
    drillDownParams?: string[]
    hiddenRecordKey?: string[]
}

export interface SkdAnalyzeQueryInput$ {
    queryText: string
    language?: "sql" | "onec"
    aliasToTable?: Record<string, string>
    fieldToAlias?: Record<string, string>
    preAggregatedFields?: string[]
    virtualTableDimensions?: string[]
    virtualTableResources?: string[]
    virtualTableAttributeRefs?: Record<string, string>
    dependencies?: SkdQueryDependencies$
    refResolver?: SkdRefResolver$
    isOpaqueFallback?: boolean
    /** Optional table-name hint map for root alias deref resolution. */
    rootTable?: string | null
    rootTypeId?: string | null
}

export interface SkdQueryAnalysisResult$ {
    language: "sql" | "onec"
    isOpaque: boolean
    opaqueReason?: string
    sourceSql: string
    rewrittenSql: string
    primaryAlias: string | null
    primaryTable: string | null
    hasGroupBy: boolean
    hasHaving: boolean
    hasVirtualTable: boolean
    virtualTable: SkdBalanceVirtualTableResult$ | null
    tempTables: SkdTempTablePlan$[]
    joins: SkdJoinDescriptor$[]
    derefGraph: SkdDerefGraphResult$
    filterPlacements: SkdFilterPlacementResult$
    allDependencyFields: string[]
    dependencyReasons: Record<string, string[]>
    keptAliases: string[]
    prunedAliases: string[]
    alwaysEmpty: boolean
    diagnostics: SkdDiagnostic$[]
}

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

function toLowerSet(items?: Set<string> | string[]): Set<string> {
    const out = new Set<string>()
    if (!items) return out
    for (const item of items) out.add(item.toLowerCase())
    return out
}

function normIdent(raw: string): string {
    return raw.replace(/^["`\[]|["`\]]$/g, "").trim()
}

function normTableKey(raw: string): string {
    const cleaned = normIdent(raw).replace(/^#/, "")
    const parts = cleaned.split(".")
    return parts[parts.length - 1].toLowerCase()
}

/** Strip SQL and register query comments while preserving quoted string literals. */
function stripComments(sql: string): string {
    let out = ""
    let i = 0
    while (i < sql.length) {
        const ch = sql[i]
        const next = sql[i + 1]
        if (ch === "'" || ch === '"') {
            const q = ch
            out += ch
            i++
            while (i < sql.length) {
                out += sql[i]
                if (sql[i] === q) {
                    if (sql[i + 1] === q) {
                        out += sql[i + 1]
                        i += 2
                        continue
                    }
                    i++
                    break
                }
                i++
            }
            continue
        }
        if (ch === "-" && next === "-") {
            while (i < sql.length && sql[i] !== "\n") i++
            continue
        }
        if (ch === "/" && next === "*") {
            i += 2
            while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i++
            i += 2
            continue
        }
        out += ch
        i++
    }
    return out
}

/** Split batch SQL by top-level semicolons outside quotes, parens, and braces. */
function splitStatements(sql: string): string[] {
    const parts: string[] = []
    let start = 0
    let paren = 0
    let brace = 0
    let i = 0
    while (i < sql.length) {
        const ch = sql[i]
        if (ch === "'" || ch === '"') {
            const q = ch
            i++
            while (i < sql.length) {
                if (sql[i] === q) {
                    if (sql[i + 1] === q) { i += 2; continue }
                    i++
                    break
                }
                i++
            }
            continue
        }
        if (ch === "(") paren++
        else if (ch === ")") paren = Math.max(0, paren - 1)
        else if (ch === "{") brace++
        else if (ch === "}") brace = Math.max(0, brace - 1)
        else if (ch === ";" && paren === 0 && brace === 0) {
            const seg = sql.slice(start, i).trim()
            if (seg) parts.push(seg)
            start = i + 1
        }
        i++
    }
    const tail = sql.slice(start).trim()
    if (tail) parts.push(tail)
    return parts
}

/** Extract field references from a filter expression tree. */
export function extractFilterFields$(expr: SkdFilterExpr$, out = new Set<string>()): Set<string> {
    if (expr.use === false) return out
    if (expr.kind === "cond") {
        if (expr.field) out.add(expr.field)
        if (expr.rightField) out.add(expr.rightField)
    } else if (expr.kind === "group") {
        for (const item of expr.items) extractFilterFields$(item, out)
    }
    return out
}

/** Format a typed value as a safe SQL literal for diagnostic/rewritten SQL snippets. */
function formatSqlLiteral(v: SkdTypedValue$ | undefined): string {
    if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return "NULL"
    if (v.kind === "decimal" || v.kind === "integer") {
        const s = String(v.raw).trim()
        if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) return s
        return `'${s.replace(/'/g, "''")}'`
    }
    if (v.kind === "boolean") return v.raw ? "TRUE" : "FALSE"
    const s = String(v.raw).replace(/'/g, "''")
    return `'${s}'`
}

export function formatFilterExprSql$(expr: SkdFilterExpr$): string {
    if (expr.kind === "group") {
        const active = expr.items.filter(it => it.use !== false)
        if (active.length === 0) return "TRUE"
        if (expr.logic === "not") {
            return `NOT (${active.map(formatFilterExprSql$).join(" AND ")})`
        }
        const sep = expr.logic === "or" ? " OR " : " AND "
        const body = active.map(formatFilterExprSql$).join(sep)
        return active.length > 1 ? `(${body})` : body
    }
    const f = expr.field
    if (expr.op === "is_null") return `${f} IS NULL`
    if (expr.op === "is_not_null") return `${f} IS NOT NULL`
    const rhs = expr.rightField
        ? expr.rightField
        : Array.isArray(expr.value)
            ? `(${expr.value.map(formatSqlLiteral).join(", ")})`
            : formatSqlLiteral(expr.value)
    const opMap: Record<SkdComparisonOp$, string> = {
        eq: "=",
        ne: "<>",
        lt: "<",
        le: "<=",
        gt: ">",
        ge: ">=",
        in: "IN",
        not_in: "NOT IN",
        like: "LIKE",
        not_like: "NOT LIKE",
        contains: "ILIKE",
        not_contains: "NOT ILIKE",
        begins_with: "ILIKE",
        not_begins_with: "NOT ILIKE",
        in_hierarchy: "IN HIERARCHY",
        not_in_hierarchy: "NOT IN HIERARCHY",
        in_list_by_hierarchy: "IN LIST BY HIERARCHY",
        not_in_list_by_hierarchy: "NOT IN LIST BY HIERARCHY",
        is_null: "IS NULL",
        is_not_null: "IS NOT NULL",
    }
    return `${f} ${opMap[expr.op]} ${rhs}`
}

function typedValueKey(v: SkdTypedValue$ | undefined): string {
    if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return "null"
    return `${v.kind}:${String(v.raw)}`
}

/** Detect if a set of conjuncts contains contradictory equalities/INs on the same field (e.g. W='A' AND W='B'). */
function detectContradiction(conjuncts: SkdFilterExpr$[]): { empty: boolean; field?: string; reason?: string } {
    const allowedSets = new Map<string, Set<string>>()
    for (const c of conjuncts) {
        if (c.kind !== "cond" || c.use === false || c.rightField || c.paramName) continue
        const key = c.field.toLowerCase()
        if (c.op === "eq" && !Array.isArray(c.value) && c.value && c.value.kind !== "null") {
            const vk = typedValueKey(c.value)
            const prev = allowedSets.get(key)
            if (prev) {
                if (!prev.has(vk)) {
                    return {
                        empty: true,
                        field: c.field,
                        reason: `Contradictory equality filters on '${c.field}' always yield empty result`,
                    }
                }
                allowedSets.set(key, new Set([vk]))
            } else {
                allowedSets.set(key, new Set([vk]))
            }
        } else if (c.op === "in" && Array.isArray(c.value)) {
            const cur = new Set(c.value.filter(v => v.kind !== "null").map(typedValueKey))
            if (cur.size === 0) {
                return { empty: true, field: c.field, reason: `Empty IN list on '${c.field}'` }
            }
            const prev = allowedSets.get(key)
            if (prev) {
                const inter = new Set([...prev].filter(x => cur.has(x)))
                if (inter.size === 0) {
                    return {
                        empty: true,
                        field: c.field,
                        reason: `Disjoint IN/equality filters on '${c.field}' always yield empty result`,
                    }
                }
                allowedSets.set(key, inter)
            } else {
                allowedSets.set(key, cur)
            }
        }
    }
    return { empty: false }
}

/** Check whether an OR group can be safely collapsed to a single-dimension IN predicate (V14). */
function tryCollapseSameDimOrToIn(
    expr: SkdFilterExpr$,
    allowedDims: Set<string>,
): SkdFilterExpr$ | null {
    if (expr.kind !== "group" || expr.logic !== "or") return null
    const items = expr.items.filter(it => it.use !== false)
    if (items.length < 2) return null
    let targetField: string | null = null
    const values: SkdTypedValue$[] = []
    for (const item of items) {
        if (item.kind !== "cond") return null
        if (item.rightField || item.paramName) return null
        if (item.op !== "eq" && item.op !== "in") return null
        const fl = item.field.toLowerCase()
        if (!allowedDims.has(fl) && !isAttrRefOfDim(item.field, allowedDims)) return null
        if (targetField === null) targetField = item.field
        else if (targetField.toLowerCase() !== fl) return null
        if (item.op === "eq") {
            if (!item.value || Array.isArray(item.value) || item.value.kind === "null") return null
            values.push(item.value)
        } else {
            if (!Array.isArray(item.value) || item.value.some(v => v.kind === "null")) return null
            values.push(...item.value)
        }
    }
    if (!targetField || values.length === 0) return null
    // Deduplicate values preserving order
    const seen = new Set<string>()
    const deduped: SkdTypedValue$[] = []
    for (const v of values) {
        const k = typedValueKey(v)
        if (!seen.has(k)) {
            seen.add(k)
            deduped.push(v)
        }
    }
    return {
        kind: "cond",
        field: targetField,
        op: "in",
        value: deduped,
        fromFixed: expr.fromFixed,
    }
}

function isAttrRefOfDim(field: string, dims: Set<string>, attrRefMap?: Record<string, string>): boolean {
    if (attrRefMap && (field in attrRefMap || field.toLowerCase() in attrRefMap)) return true
    const dot = field.indexOf(".")
    if (dot > 0) {
        const root = field.slice(0, dot).toLowerCase()
        if (dims.has(root)) return true
    }
    return false
}

/** Flatten top-level AND groups while keeping OR/NOT groups intact. */
function flattenAnd(expr: SkdFilterExpr$): SkdFilterExpr$[] {
    if (expr.use === false) return []
    if (expr.kind === "group" && expr.logic === "and") {
        const out: SkdFilterExpr$[] = []
        for (const item of expr.items) out.push(...flattenAnd(item))
        return out
    }
    return [expr]
}

// ---------------------------------------------------------------------------
// 1. Dereference Path Graph (D01-D16)
// ---------------------------------------------------------------------------

/**
 * Resolves arbitrarily deep reference dereference chains (6+ hops supported).
 * - Deduplicates shared prefixes on the SAME root alias (D06, D12, D16).
 * - Keeps distinct root fields targeting the same table separate (D07).
 * - Always emits LEFT OUTER JOIN so NULL and EmptyRef rows are preserved (D13).
 */
export function buildDerefGraph$(
    inputs: readonly SkdDerefInput$[],
    options?: {
        defaultRootAlias?: string
        defaultRootTable?: string | null
        defaultRootTypeId?: string | null
        aliasToTable?: Record<string, string>
        refResolver?: SkdRefResolver$
    },
): SkdDerefGraphResult$ {
    const defaultRootAlias = options?.defaultRootAlias ?? "t0"
    const aliasToTable = options?.aliasToTable ?? {}
    const resolver = options?.refResolver

    const prefixToJoin = new Map<string, {
        joinAlias: string
        leftAlias: string
        leftField: string
        targetTable: string
        targetTypeId: string | null
        rootAlias: string
        hops: string[]
    }>()
    const nodesByTerminalKey = new Map<string, SkdDerefNode$>()
    const fieldExpressions: Record<string, string> = {}
    let nextAliasIndex = 1

    const makeJoinAlias = (prefixKey: string): string => {
        const existing = prefixToJoin.get(prefixKey)
        if (existing) return existing.joinAlias
        const alias = `drf_${nextAliasIndex++}`
        return alias
    }

    const resolveTarget = (
        ownerTable: string | null,
        ownerTypeId: string | null,
        hopField: string,
    ): SkdRefFieldInfo$ => {
        if (resolver) {
            const key = ownerTable ?? ownerTypeId ?? ""
            const info = key ? resolver(key, hopField) : null
            if (info) return info
        }
        const cleaned = hopField.replace(/\$$/, "")
        return {
            targetTable: `ref_${cleaned.toLowerCase()}`,
            targetTypeId: null,
            columnName: hopField,
            scalarKind: "ref",
            isReference: true,
        }
    }

    for (const input of inputs) {
        const rawPath = input.path.trim()
        if (!rawPath) continue
        const segments = rawPath.split(".").map(s => s.trim()).filter(Boolean)
        if (segments.length < 2) continue // non-dereference direct column

        // Determine root alias vs first hop.
        // If explicit rootAlias provided and segments[0] matches it, consume it as alias.
        // Otherwise treat segments[0] as a root field on defaultRootAlias (so e.g.
        // WarehouseA.Name and WarehouseB.Name stay separate roots on t0!).
        let rootAlias = input.rootAlias ?? defaultRootAlias
        let startIdx = 0
        if (segments[0] === rootAlias || (input.rootAlias === undefined && aliasToTable[segments[0]] && segments.length >= 3)) {
            rootAlias = segments[0]
            startIdx = 1
        }
        if (segments.length - startIdx < 2) continue

        const rootTable = input.rootTable ?? aliasToTable[rootAlias] ?? options?.defaultRootTable ?? null
        const rootTypeId = input.rootSourceTypeId ?? options?.defaultRootTypeId ?? null

        const hopFields = segments.slice(startIdx, -1)
        const terminalField = segments[segments.length - 1]

        let currentAlias = rootAlias
        let currentTable = rootTable
        let currentTypeId = rootTypeId
        const walked: string[] = []

        for (const hop of hopFields) {
            walked.push(hop)
            // Prefix key includes rootAlias + rootTable + exact sequence of hops,
            // so WarehouseA.Name and WarehouseB.Name NEVER share a join even if both target Warehouse!
            const prefixKey = `${rootAlias}::${walked.map(h => h.toLowerCase()).join(".")}`
            let entry = prefixToJoin.get(prefixKey)
            if (!entry) {
                const info = resolveTarget(currentTable, currentTypeId, hop)
                if (info.isUnion) {
                    throw new Error(`Field path cannot traverse through a union field (${walked.join(".")}).`)
                }
                if (info.isEmbedded) {
                    throw new Error(`Embedded object traversal is not supported (${walked.join(".")}).`)
                }
                const joinAlias = makeJoinAlias(prefixKey)
                entry = {
                    joinAlias,
                    leftAlias: currentAlias,
                    leftField: hop,
                    targetTable: info.targetTable ?? `ref_${hop.replace(/\$$/, "").toLowerCase()}`,
                    targetTypeId: info.targetTypeId ?? null,
                    rootAlias,
                    hops: [...walked],
                }
                prefixToJoin.set(prefixKey, entry)
            }
            currentAlias = entry.joinAlias
            currentTable = entry.targetTable
            currentTypeId = entry.targetTypeId
        }

        const terminalInfo = resolver && (currentTable || currentTypeId)
            ? resolver(currentTable ?? currentTypeId ?? "", terminalField)
            : null
        const terminalCol = terminalInfo?.columnName ?? terminalField
        const terminalKind: SkdScalarKind$ = terminalInfo?.scalarKind ?? "string"

        const fullPrefixKey = `${rootAlias}::${walked.map(h => h.toLowerCase()).join(".")}`
        const nodeKey = `${fullPrefixKey}::${terminalField.toLowerCase()}`
        let node = nodesByTerminalKey.get(nodeKey)
        if (!node) {
            node = {
                id: `deref_${nodesByTerminalKey.size + 1}`,
                rootAlias,
                rootSourceTypeId: rootTypeId,
                hops: [...walked, terminalField],
                prefixKey: fullPrefixKey,
                joinAlias: currentAlias,
                targetTypeId: currentTypeId,
                targetTable: currentTable,
                terminalField,
                terminalKind,
                usedBy: [input.usedBy],
            }
            nodesByTerminalKey.set(nodeKey, node)
        } else if (!node.usedBy.includes(input.usedBy)) {
            node.usedBy.push(input.usedBy)
        }
        fieldExpressions[rawPath] = `${currentAlias}.${terminalCol}`
    }

    const joinClauses: SkdDerefJoinClause$[] = []
    for (const [prefixKey, entry] of prefixToJoin.entries()) {
        // LEFT OUTER JOIN preserves NULL and EmptyRef rows (D13)
        joinClauses.push({
            joinAlias: entry.joinAlias,
            leftAlias: entry.leftAlias,
            leftField: entry.leftField,
            targetTable: entry.targetTable,
            targetTypeId: entry.targetTypeId,
            joinType: "left",
            prefixKey,
            rootAlias: entry.rootAlias,
            sql: `LEFT OUTER JOIN ${entry.targetTable} AS ${entry.joinAlias} ON ${entry.joinAlias}.ref$ = ${entry.leftAlias}.${entry.leftField}`,
        })
    }

    return {
        nodes: [...nodesByTerminalKey.values()],
        joinClauses,
        fieldExpressions,
        aliasCount: prefixToJoin.size,
    }
}

// ---------------------------------------------------------------------------
// 2. Virtual Table Resolution (V01-V21)
// ---------------------------------------------------------------------------

/**
 * Resolves a Balance / BalanceAndTurnovers / Turnovers virtual table call and decides
 * which predicates may be safely pushed into its condition parameter.
 */
export function resolveBalanceVirtualTable$(
    callText: string,
    filters: readonly SkdFilterExpr$[],
    options?: {
        dimensions?: Set<string> | string[]
        resources?: Set<string> | string[]
        attributeRefs?: Record<string, string>
    },
): SkdBalanceVirtualTableResult$ {
    const match = /([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_.$\u0400-\u04FF]*)\.(BalanceAndTurnovers|Balance|Turnovers)\s*\(/i.exec(callText)
    const registerName = match ? match[1] : "Register"
    const kindRaw = match ? match[2].toLowerCase() : "balance"
    const tableKind: SkdBalanceVirtualTableResult$["tableKind"] =
        kindRaw === "balanceandturnovers"
            ? "BalanceAndTurnovers"
            : kindRaw === "turnovers"
                ? "Turnovers"
                : "Balance"

    const dims = toLowerSet(options?.dimensions)
    const resources = toLowerSet(options?.resources)
    const attrRefs = options?.attributeRefs ?? {}

    const pushedPredicates: SkdScopedFilter$[] = []
    const residualPredicates: SkdScopedFilter$[] = []
    const diagnostics: SkdDiagnostic$[] = []

    const allConjuncts: SkdFilterExpr$[] = []
    for (const f of filters) allConjuncts.push(...flattenAnd(f))

    const pushedExprs: string[] = []
    const pushedCondsForContradiction: SkdFilterExpr$[] = []

    for (const expr of allConjuncts) {
        if (expr.kind === "cond") {
            const fl = expr.field.toLowerCase()
            const isResource = resources.has(fl)
            const isDim = dims.size === 0 ? !isResource && !fl.includes("amount") && !fl.includes("qty") && !fl.includes("balance") && !fl.includes("turnover") : dims.has(fl)
            const isAttrRef = isAttrRefOfDim(expr.field, dims, attrRefs)

            if (isResource || expr.rightField) {
                residualPredicates.push({
                    placement: "dataset_filter",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: isResource
                        ? `Resource predicate on '${expr.field}' cannot be pushed into ${tableKind}(...) condition`
                        : `Cross-field comparison on '${expr.field}' stays post-query`,
                })
            } else if (isDim || isAttrRef) {
                const sql = formatFilterExprSql$(expr)
                pushedPredicates.push({
                    placement: "virtual_table_param",
                    expr,
                    sql,
                    reason: isAttrRef
                        ? `Dimension attribute reference predicate '${expr.field}' pushed into ${tableKind}(...)`
                        : `Dimension predicate '${expr.field}' pushed into ${tableKind}(...)`,
                })
                pushedExprs.push(sql)
                pushedCondsForContradiction.push(expr)
            } else {
                residualPredicates.push({
                    placement: "dataset_filter",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: `Unproven predicate on '${expr.field}' kept as post-query dataset_filter`,
                })
            }
        } else if (expr.kind === "group" && expr.logic === "or") {
            // Try collapsing same-dimension OR into IN (V14)
            const effectiveDims = dims.size > 0 ? dims : (() => {
                const inferred = new Set<string>()
                for (const f of extractFilterFields$(expr)) {
                    const fl = f.toLowerCase()
                    if (!resources.has(fl)) inferred.add(fl)
                }
                return inferred
            })()
            const collapsed = tryCollapseSameDimOrToIn(expr, effectiveDims)
            if (collapsed) {
                const sql = formatFilterExprSql$(collapsed)
                pushedPredicates.push({
                    placement: "virtual_table_param",
                    expr: collapsed,
                    sql,
                    reason: `Same-dimension OR collapsed to IN and pushed into ${tableKind}(...)`,
                })
                pushedExprs.push(sql)
                pushedCondsForContradiction.push(collapsed)
            } else {
                // Cross-dimension or cross-table/resource OR (V12) MUST NOT be split or pushed!
                residualPredicates.push({
                    placement: "dataset_filter",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: `Cross-dimension/resource OR cannot be safely split into ${tableKind}(...)`,
                })
            }
        } else {
            // NOT group: push only if all referenced fields are proven dimensions
            const fields = [...extractFilterFields$(expr)]
            const allDims = fields.length > 0 && fields.every(f => {
                const fl = f.toLowerCase()
                return !resources.has(fl) && (dims.has(fl) || isAttrRefOfDim(f, dims, attrRefs))
            })
            if (allDims) {
                const sql = formatFilterExprSql$(expr)
                pushedPredicates.push({
                    placement: "virtual_table_param",
                    expr,
                    sql,
                    reason: `Dimension-only NOT predicate pushed into ${tableKind}(...)`,
                })
                pushedExprs.push(sql)
            } else {
                residualPredicates.push({
                    placement: "dataset_filter",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: `NOT predicate touching non-dimension fields kept as dataset_filter`,
                })
            }
        }
    }

    const contradiction = detectContradiction(pushedCondsForContradiction)
    if (contradiction.empty) {
        diagnostics.push({
            code: "contradictory_filter",
            severity: "info",
            field: contradiction.field,
            message: contradiction.reason ?? "Contradictory virtual table filters always return empty result",
        })
    }

    return {
        registerName,
        tableKind,
        pushedPredicates,
        residualPredicates,
        conditionSql: contradiction.empty ? "1 = 0" : pushedExprs.join(" AND "),
        alwaysEmpty: contradiction.empty,
        diagnostics,
    }
}

// ---------------------------------------------------------------------------
// 3. Predicate Placement Across All Scopes (P01-P13, V01-V21)
// ---------------------------------------------------------------------------

function normalizeScopeName(scope: SkdFilterInput$["scope"]): SkdFilterPlacement$ | "auto" {
    switch (scope) {
        case "dataset":
        case "dataset_filter":
            return "dataset_filter"
        case "group_records":
        case "group_records_filter":
            return "group_records_filter"
        case "group_aggregate":
        case "group_aggregate_filter":
            return "group_aggregate_filter"
        case "virtual_table_param":
        case "source_where":
        case "outer_where":
        case "query_having":
            return scope
        default:
            return "auto"
    }
}

function referencesLeftJoinAlias(
    fields: Iterable<string>,
    leftJoinAliases: Set<string>,
    fieldToAlias: Record<string, string>,
): boolean {
    if (leftJoinAliases.size === 0) return false
    for (const f of fields) {
        const dot = f.indexOf(".")
        if (dot > 0) {
            const alias = f.slice(0, dot).toLowerCase()
            if (leftJoinAliases.has(alias)) return true
        }
        const mapped = fieldToAlias[f] ?? fieldToAlias[f.toLowerCase()]
        if (mapped && leftJoinAliases.has(mapped.toLowerCase())) return true
    }
    return false
}

function hasNullSensitiveOp(expr: SkdFilterExpr$): boolean {
    if (expr.kind === "cond") {
        return expr.op === "is_null" || expr.op === "ne" || expr.op === "not_in"
    }
    if (expr.kind === "group") {
        if (expr.logic === "not") return true
        return expr.items.some(hasNullSensitiveOp)
    }
    return false
}

/**
 * Places predicates across all 6 scopes while preserving SQL and register query NULL, OR, LEFT JOIN,
 * pre-aggregated HAVING, virtual-table, group_records, and group_aggregate semantics.
 */
export function placeFilterPredicates$(
    inputs: readonly SkdFilterInput$[],
    context: SkdQueryContextForFilters$ = {},
): SkdFilterPlacementResult$ {
    const placements: SkdScopedFilter$[] = []
    const diagnostics: SkdDiagnostic$[] = []
    const byPlacement: Record<SkdFilterPlacement$, SkdScopedFilter$[]> = {
        virtual_table_param: [],
        source_where: [],
        outer_where: [],
        query_having: [],
        dataset_filter: [],
        group_records_filter: [],
        group_aggregate_filter: [],
    }

    const vtDims = toLowerSet(context.virtualTableDimensions)
    const vtResources = toLowerSet(context.virtualTableResources)
    const preAgg = toLowerSet(context.preAggregatedFields)
    const leftAliases = toLowerSet(context.leftJoinAliases)
    const fieldToAlias = context.fieldToAlias ?? {}

    const pushPlacement = (item: SkdScopedFilter$) => {
        placements.push(item)
        byPlacement[item.placement].push(item)
    }

    const rootConjunctsForContradiction: SkdFilterExpr$[] = []
    const vtConjuncts: SkdFilterExpr$[] = []

    for (const input of inputs) {
        if (input.expr.use === false) continue
        const scope = normalizeScopeName(input.scope)

        // Group records filter (V11) and group aggregate filter (P11, J18, ExtraGroupFilter)
        // stay attached to their group node and are never pushed down.
        if (scope === "group_records_filter") {
            pushPlacement({
                placement: "group_records_filter",
                groupNodeName: input.groupNodeName ?? null,
                groupFieldPath: input.groupFieldPath ?? null,
                expr: input.expr,
                sql: formatFilterExprSql$(input.expr),
                reason: "Group records filter applies to detail rows within group node (V11)",
            })
            continue
        }
        if (scope === "group_aggregate_filter") {
            pushPlacement({
                placement: "group_aggregate_filter",
                groupNodeName: input.groupNodeName ?? null,
                groupFieldPath: input.groupFieldPath ?? null,
                expr: input.expr,
                sql: formatFilterExprSql$(input.expr),
                reason: input.isTopLevelGroup
                    ? "Top-level group aggregate filter filters top-level groups and affects grand total (P11/J18)"
                    : "Nested group aggregate filter hides child groups while preserving parent and grand total",
            })
            continue
        }

        // Split AND conjuncts (P04, V04, V13) while keeping OR/NOT intact (P05, V12)
        const conjuncts = flattenAnd(input.expr)
        for (const expr of conjuncts) {
            const fields = [...extractFilterFields$(expr)]

            // Explicit dataset_filter (e.g. post-query resource filter V09)
            if (scope === "dataset_filter" && !context.hasVirtualTable) {
                // Still allow pre-aggregated root filter on GROUP BY query to go to HAVING (P07)
                if (context.hasGroupBy && fields.length > 0 && fields.some(f => preAgg.has(f.toLowerCase()))) {
                    pushPlacement({
                        placement: "query_having",
                        expr,
                        sql: formatFilterExprSql$(expr),
                        reason: `Root filter on pre-aggregated column placed in HAVING (P07)`,
                    })
                } else {
                    pushPlacement({
                        placement: "dataset_filter",
                        expr,
                        sql: formatFilterExprSql$(expr),
                        reason: "Explicit post-query dataset_filter",
                    })
                }
                rootConjunctsForContradiction.push(expr)
                continue
            }

            // Opaque SQL fallback: never push inside inner query
            if (context.isOpaque) {
                pushPlacement({
                    placement: scope === "query_having" ? "query_having" : "outer_where",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: "Opaque SQL fallback wraps source query; predicate kept outside subquery",
                })
                rootConjunctsForContradiction.push(expr)
                continue
            }

            // Virtual table queries (V01-V21)
            if (context.hasVirtualTable && (scope === "auto" || scope === "dataset_filter" || scope === "virtual_table_param" || scope === "source_where")) {
                const isExplicitDatasetOnly = scope === "dataset_filter" && fields.some(f => vtResources.has(f.toLowerCase()))
                if (isExplicitDatasetOnly) {
                    pushPlacement({
                        placement: "dataset_filter",
                        expr,
                        sql: formatFilterExprSql$(expr),
                        reason: "Resource predicate kept as post-query dataset_filter (V09)",
                    })
                } else {
                    vtConjuncts.push(expr)
                }
                rootConjunctsForContradiction.push(expr)
                continue
            }

            // Pre-aggregated HAVING (P07)
            if (scope === "query_having" || (context.hasGroupBy && fields.some(f => preAgg.has(f.toLowerCase())))) {
                pushPlacement({
                    placement: "query_having",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: "Filter on aggregated column placed in HAVING clause (P07)",
                })
                rootConjunctsForContradiction.push(expr)
                continue
            }

            // Cross-table OR (P05): NEVER split OR, keep in outer_where
            if (expr.kind === "group" && expr.logic === "or") {
                const aliases = new Set<string>()
                for (const f of fields) {
                    const dot = f.indexOf(".")
                    if (dot > 0) aliases.add(f.slice(0, dot).toLowerCase())
                    else if (fieldToAlias[f]) aliases.add(fieldToAlias[f].toLowerCase())
                    else if (context.primaryAlias) aliases.add(context.primaryAlias.toLowerCase())
                }
                const touchesLeft = referencesLeftJoinAlias(fields, leftAliases, fieldToAlias)
                if (aliases.size > 1 || touchesLeft) {
                    pushPlacement({
                        placement: "outer_where",
                        expr,
                        sql: formatFilterExprSql$(expr),
                        reason: touchesLeft
                            ? "OR predicate touches LEFT JOIN alias; kept intact in outer_where (P03/P05)"
                            : "Cross-table OR predicate cannot be split; kept intact in outer_where (P05)",
                    })
                    continue
                }
            }

            // LEFT JOIN NULL preservation (P03): never push right-table predicates into source_where or ON
            if (referencesLeftJoinAlias(fields, leftAliases, fieldToAlias)) {
                pushPlacement({
                    placement: "outer_where",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: hasNullSensitiveOp(expr)
                        ? "NULL-sensitive predicate on LEFT JOIN alias preserved in outer_where (P03)"
                        : "Predicate on LEFT JOIN alias kept in outer_where to preserve join semantics (P03)",
                })
                rootConjunctsForContradiction.push(expr)
                continue
            }

            // Explicit outer_where
            if (scope === "outer_where") {
                pushPlacement({
                    placement: "outer_where",
                    expr,
                    sql: formatFilterExprSql$(expr),
                    reason: "Explicit outer_where filter",
                })
                rootConjunctsForContradiction.push(expr)
                continue
            }

            // Safe single-source root predicate -> source_where
            pushPlacement({
                placement: "source_where",
                expr,
                sql: formatFilterExprSql$(expr),
                reason: "Single-source root predicate pushed to source_where (P04)",
            })
            rootConjunctsForContradiction.push(expr)
        }
    }

    let vtConditionSql: string | null = null
    let alwaysEmpty = false
    if (vtConjuncts.length > 0) {
        const vtResult = resolveBalanceVirtualTable$(
            `${context.virtualTableName ?? "Register.Balance"}()`,
            vtConjuncts,
            {
                dimensions: context.virtualTableDimensions,
                resources: context.virtualTableResources,
                attributeRefs: context.virtualTableAttributeRefs,
            },
        )
        for (const p of vtResult.pushedPredicates) pushPlacement(p)
        for (const r of vtResult.residualPredicates) pushPlacement(r)
        vtConditionSql = vtResult.conditionSql
        if (vtResult.alwaysEmpty) alwaysEmpty = true
        diagnostics.push(...vtResult.diagnostics)
    }

    const rootContradiction = detectContradiction(rootConjunctsForContradiction)
    if (rootContradiction.empty && !alwaysEmpty) {
        alwaysEmpty = true
        diagnostics.push({
            code: "contradictory_filter",
            severity: "info",
            field: rootContradiction.field,
            message: rootContradiction.reason ?? "Contradictory predicates always produce empty result",
        })
    }

    return {
        placements,
        byPlacement,
        virtualTableConditionSql: vtConditionSql,
        alwaysEmpty,
        diagnostics,
    }
}

// ---------------------------------------------------------------------------
// 4. Full Query Analyzer & Rewriter (SKDI-02b, J01-J28)
// ---------------------------------------------------------------------------

interface ParsedJoinSegment$ {
    joinType: "left" | "inner" | "right" | "full"
    rightSource: string
    rightAlias: string
    leftAlias: string
    conditionSql: string
    conditionFields: string[]
    optionalGroupId: string | null
    rawText: string
}

function detectOpaqueReason(sql: string, explicitOpaque?: boolean): string | null {
    if (explicitOpaque) return "Explicit opaque SQL fallback requested"
    const upper = sql.toUpperCase()
    if (/\bWITH\s+RECURSIVE\b/.test(upper)) return "Recursive CTE query wrapped as opaque subquery"
    if (/\bLATERAL\b/.test(upper)) return "LATERAL join query wrapped as opaque subquery"
    if (/\bDISTINCT\s+ON\s*\(/.test(upper)) return "DISTINCT ON query wrapped as opaque subquery"
    if (/\bOVER\s*\(/.test(upper)) return "Window function query wrapped as opaque subquery"
    if (/\$\$/.test(sql)) return "Dollar-quoted SQL wrapped as opaque subquery"
    // Top-level UNION / INTERSECT / EXCEPT outside parens
    let depth = 0
    for (let i = 0; i < sql.length; i++) {
        const ch = sql[i]
        if (ch === "(") depth++
        else if (ch === ")") depth = Math.max(0, depth - 1)
        else if (depth === 0) {
            const slice = sql.slice(i, i + 12)
            if (/^\b(UNION|INTERSECT|EXCEPT)\b/i.test(slice)) {
                return `Set operator query (${slice.trim().split(/\s+/)[0].toUpperCase()}) wrapped as opaque subquery`
            }
        }
    }
    return null
}

function extractAliasFromRef(rawField: string): string | null {
    const idx = rawField.indexOf(".")
    if (idx <= 0) return null
    return normIdent(rawField.slice(0, idx))
}

function extractConditionAliases(condSql: string): string[] {
    const aliases = new Set<string>()
    const re = /([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*)\s*\.\s*[A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*/g
    let m: RegExpExecArray | null
    while ((m = re.exec(condSql)) !== null) {
        aliases.add(m[1])
    }
    return [...aliases]
}

function parseJoinsFromFromClause(fromBody: string): {
    primaryTable: string | null
    primaryAlias: string | null
    joins: ParsedJoinSegment$[]
    optionalGroups: Map<string, string[]> // groupId -> rightAliases[]
    hasVirtualTable: boolean
    virtualTableCall: string | null
} {
    const joins: ParsedJoinSegment$[] = []
    const optionalGroups = new Map<string, string[]>()

    const vtMatch = /([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_.$\u0400-\u04FF]*\.(?:BalanceAndTurnovers|Balance|Turnovers)\s*\([^)]*\))/i.exec(fromBody)
    const hasVirtualTable = Boolean(vtMatch)
    const virtualTableCall = vtMatch ? vtMatch[1] : null

    // Tokenize `{ ... }` optional join groups vs plain text segments while preserving order
    const blocks: { optional: boolean; groupId: string | null; text: string }[] = []
    let i = 0
    let groupSeq = 0
    while (i < fromBody.length) {
        const braceOpen = fromBody.indexOf("{", i)
        if (braceOpen < 0) {
            const tail = fromBody.slice(i).trim()
            if (tail) blocks.push({ optional: false, groupId: null, text: tail })
            break
        }
        const before = fromBody.slice(i, braceOpen).trim()
        if (before) blocks.push({ optional: false, groupId: null, text: before })
        // Find matching '}'
        let depth = 0
        let j = braceOpen
        while (j < fromBody.length) {
            if (fromBody[j] === "{") depth++
            else if (fromBody[j] === "}") {
                depth--
                if (depth === 0) break
            }
            j++
        }
        const inner = fromBody.slice(braceOpen + 1, j).trim()
        if (inner) {
            groupSeq++
            blocks.push({ optional: true, groupId: `opt_${groupSeq}`, text: inner })
        }
        i = j < fromBody.length ? j + 1 : fromBody.length
    }

    // Extract primary table from the first plain block before any JOIN keyword
    let primaryTable: string | null = null
    let primaryAlias: string | null = null
    const firstJoinRe = /\b(?:LEFT|INNER|RIGHT|FULL)(?:\s+OUTER)?\s+JOIN\b/i
    const joinHeaderRe = /\b(LEFT|INNER|RIGHT|FULL)(?:\s+OUTER)?\s+JOIN\s+([#A-Za-z_$\u0400-\u04FF][#A-Za-z0-9_.$\u0400-\u04FF]*)(?:\s+(?:AS\s+)?([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*))?\s+ON\s+/gi

    for (const block of blocks) {
        if (!block.optional && primaryTable === null) {
            const joinPos = block.text.search(firstJoinRe)
            const head = (joinPos >= 0 ? block.text.slice(0, joinPos) : block.text).trim()
            if (vtMatch && head.includes(vtMatch[1])) {
                const afterVt = head.slice(head.indexOf(vtMatch[1]) + vtMatch[1].length).trim()
                const aliasMatch = /^(?:AS\s+)?([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*)/i.exec(afterVt)
                primaryTable = vtMatch[1].replace(/\(.*$/, "").trim()
                primaryAlias = aliasMatch ? aliasMatch[1] : primaryTable.split(".").pop() ?? "t0"
            } else {
                const pm = /^([#A-Za-z_$\u0400-\u04FF][#A-Za-z0-9_.$\u0400-\u04FF]*)(?:\s+(?:AS\s+)?([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*))?/i.exec(head)
                if (pm) {
                    primaryTable = pm[1]
                    const candAlias = pm[2]
                    if (candAlias && !/^(WHERE|GROUP|HAVING|ORDER|LEFT|INNER|RIGHT|FULL|ON)$/i.test(candAlias)) {
                        primaryAlias = candAlias
                    } else {
                        primaryAlias = normTableKey(primaryTable)
                    }
                }
            }
        }

        // Parse all JOIN clauses inside this block
        const matches: { index: number; end: number; joinType: string; rightSource: string; rightAlias: string }[] = []
        joinHeaderRe.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = joinHeaderRe.exec(block.text)) !== null) {
            const rSrc = m[2]
            const rAlias = m[3] && !/^ON$/i.test(m[3]) ? m[3] : normTableKey(rSrc)
            matches.push({
                index: m.index,
                end: m.index + m[0].length,
                joinType: m[1].toLowerCase(),
                rightSource: rSrc,
                rightAlias: rAlias,
            })
        }

        for (let k = 0; k < matches.length; k++) {
            const cur = matches[k]
            const nextStart = k + 1 < matches.length ? matches[k + 1].index : block.text.length
            const conditionSql = block.text.slice(cur.end, nextStart).trim().replace(/[,;]+$/, "").trim()
            const condFields = extractConditionAliases(conditionSql)
            const condFieldTokens: string[] = []
            const fullRefRe = /([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*\.[A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*)/g
            let fm: RegExpExecArray | null
            while ((fm = fullRefRe.exec(conditionSql)) !== null) condFieldTokens.push(fm[1])
            const leftAlias = condFields.find(a => a.toLowerCase() !== cur.rightAlias.toLowerCase()) ?? primaryAlias ?? "t0"
            const rawText = block.text.slice(cur.index, nextStart).trim()

            joins.push({
                joinType: cur.joinType as ParsedJoinSegment$["joinType"],
                rightSource: cur.rightSource,
                rightAlias: cur.rightAlias,
                leftAlias,
                conditionSql,
                conditionFields: condFieldTokens,
                optionalGroupId: block.groupId,
                rawText,
            })

            if (block.groupId) {
                const list = optionalGroups.get(block.groupId) ?? []
                list.push(cur.rightAlias)
                optionalGroups.set(block.groupId, list)
            }
        }
    }

    return { primaryTable, primaryAlias, joins, optionalGroups, hasVirtualTable, virtualTableCall }
}

/** Find top-level keyword position outside parens/braces/quotes. */
function findTopLevelKeyword(sql: string, keyword: string, startAt = 0): number {
    let paren = 0
    let brace = 0
    const kwRe = new RegExp(`^\\b${keyword}\\b`, "i")
    for (let i = startAt; i < sql.length; i++) {
        const ch = sql[i]
        if (ch === "'" || ch === '"') {
            const q = ch
            i++
            while (i < sql.length) {
                if (sql[i] === q) {
                    if (sql[i + 1] === q) { i += 2; continue }
                    break
                }
                i++
            }
            continue
        }
        if (ch === "(") paren++
        else if (ch === ")") paren = Math.max(0, paren - 1)
        else if (ch === "{") brace++
        else if (ch === "}") brace = Math.max(0, brace - 1)
        else if (paren === 0 && brace === 0) {
            if (i > 0 && /[A-Za-z0-9_$]/.test(sql[i - 1])) continue
            if (kwRe.test(sql.slice(i))) return i
        }
    }
    return -1
}

function splitTopLevelCommas(text: string): string[] {
    const out: string[] = []
    let start = 0
    let paren = 0
    let brace = 0
    for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (ch === "'" || ch === '"') {
            const q = ch
            i++
            while (i < text.length) {
                if (sqlCharEq(text[i], q)) {
                    if (text[i + 1] === q) { i += 2; continue }
                    break
                }
                i++
            }
            continue
        }
        if (ch === "(") paren++
        else if (ch === ")") paren = Math.max(0, paren - 1)
        else if (ch === "{") brace++
        else if (ch === "}") brace = Math.max(0, brace - 1)
        else if (ch === "," && paren === 0 && brace === 0) {
            out.push(text.slice(start, i).trim())
            start = i + 1
        }
    }
    const tail = text.slice(start).trim()
    if (tail) out.push(tail)
    return out
}

function sqlCharEq(a: string, b: string): boolean {
    return a === b
}

function parseSelectOutputFieldToAlias(selectClause: string): Map<string, string> {
    const map = new Map<string, string>()
    for (const item of splitTopLevelCommas(selectClause)) {
        // Look for alias: `expr AS name` or `alias.col name`
        const asMatch = /^(.*)\s+AS\s+([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*)$/i.exec(item)
        const expr = (asMatch ? asMatch[1] : item).trim()
        const outName = asMatch
            ? asMatch[2]
            : (() => {
                const parts = expr.split(".")
                return normIdent(parts[parts.length - 1]).replace(/\s+.*$/, "")
            })()
        const aliasRefs = extractConditionAliases(expr)
        if (aliasRefs.length === 1 && outName) {
            map.set(outName.toLowerCase(), aliasRefs[0])
        }
    }
    return map
}

function extractAggregatedOutputExprs(selectClause: string): Map<string, string> {
    const out = new Map<string, string>()
    for (const item of splitTopLevelCommas(selectClause)) {
        if (!/\b(SUM|AVG|COUNT|MIN|MAX)\s*\(/i.test(item)) continue
        const asMatch = /^(.*)\s+AS\s+([A-Za-z_$\u0400-\u04FF][A-Za-z0-9_$\u0400-\u04FF]*)$/i.exec(item)
        if (asMatch) out.set(asMatch[2].toLowerCase(), asMatch[1].trim())
    }
    return out
}

function expandHavingAliases(sql: string, aggExprMap: ReadonlyMap<string, string>): string {
    if (aggExprMap.size === 0) return sql
    let out = sql
    for (const [aliasLower, exprSql] of aggExprMap.entries()) {
        const re = new RegExp(`\\b${aliasLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi")
        out = out.replace(re, exprSql)
    }
    return out
}

/**
 * Full SKD query analyzer and rewriter (SKDI-02b).
 * Produces pruned joins, pruned unused temp tables (J24), dereference graph (D01-D16),
 * virtual table resolution (V01-V21), predicate placement (P01-P13), and rewritten SQL.
 */
export function analyzeAndRewriteQuery$(input: SkdAnalyzeQueryInput$): SkdQueryAnalysisResult$ {
    const language = input.language ?? (/\.(Balance|BalanceAndTurnovers|Turnovers)\s*\(/i.test(input.queryText) ? "onec" : "sql")
    const sourceSql = input.queryText.trim()
    const cleanSql = stripComments(sourceSql)
    const diagnostics: SkdDiagnostic$[] = []

    // Collect full dependency graph across ALL sources (J28, D01, appearance, role.required, etc.)
    const depReasons: Record<string, string[]> = {}
    const addDep = (field: string, reason: string) => {
        const key = field.trim()
        if (!key) return
        const list = depReasons[key] ?? []
        if (!list.includes(reason)) list.push(reason)
        depReasons[key] = list
    }

    const deps = input.dependencies ?? {}
    for (const f of deps.selection ?? []) addDep(f, "select")
    for (const f of deps.groups ?? []) addDep(f, "group")
    for (const f of deps.resources ?? []) addDep(f, "resource")
    for (const f of deps.order ?? []) addDep(f, "order")
    for (const f of deps.appearance ?? []) addDep(f, "appearance")
    for (const f of deps.roleRequired ?? []) addDep(f, "role.required")
    for (const f of deps.pairedBalanceFields ?? []) addDep(f, "paired_balance")
    for (const f of deps.drillDownParams ?? []) addDep(f, "drilldown")
    for (const f of deps.hiddenRecordKey ?? []) addDep(f, "hidden_record_key")
    for (const flt of deps.filters ?? []) {
        if (flt.expr.use === false) continue
        for (const f of extractFilterFields$(flt.expr)) addDep(f, `filter:${flt.scope}`)
    }
    const allDependencyFields = Object.keys(depReasons)

    // Opaque SQL fallback check
    const opaqueReason = detectOpaqueReason(cleanSql, input.isOpaqueFallback)
    if (opaqueReason) {
        diagnostics.push({
            code: "opaque_sql_fallback",
            severity: "info",
            message: opaqueReason,
        })
        const derefInputs: SkdDerefInput$[] = []
        for (const [field, reasons] of Object.entries(depReasons)) {
            if (!field.includes(".")) continue
            const usedBy: SkdDerefNode$["usedBy"][number] =
                reasons.some(r => r.startsWith("filter:")) ? "filter"
                    : reasons.includes("order") ? "order"
                        : reasons.includes("group") ? "group"
                            : reasons.includes("appearance") ? "appearance"
                                : reasons.includes("drilldown") ? "drilldown"
                                    : reasons.includes("role.required") ? "role"
                                        : "select"
            derefInputs.push({ path: field, usedBy, rootAlias: "__skd_base", rootTable: input.rootTable ?? null })
        }
        const derefGraph = buildDerefGraph$(derefInputs, {
            defaultRootAlias: "__skd_base",
            defaultRootTable: input.rootTable ?? null,
            refResolver: input.refResolver,
        })
        const filterPlacements = placeFilterPredicates$(deps.filters ?? [], {
            isOpaque: true,
            primaryAlias: "__skd_base",
        })
        diagnostics.push(...filterPlacements.diagnostics)
        const wherePart = filterPlacements.byPlacement.outer_where.map(p => p.sql).filter(Boolean).join(" AND ")
        const wrapped = filterPlacements.alwaysEmpty
            ? `SELECT * FROM (${sourceSql.replace(/;+$/, "")}) AS __skd_base WHERE 1 = 0`
            : `SELECT * FROM (${sourceSql.replace(/;+$/, "")}) AS __skd_base${wherePart ? ` WHERE ${wherePart}` : ""}`
        return {
            language,
            isOpaque: true,
            opaqueReason,
            sourceSql,
            rewrittenSql: wrapped,
            primaryAlias: "__skd_base",
            primaryTable: null,
            hasGroupBy: false,
            hasHaving: false,
            hasVirtualTable: false,
            virtualTable: null,
            tempTables: [],
            joins: [],
            derefGraph,
            filterPlacements,
            allDependencyFields,
            dependencyReasons: depReasons,
            keptAliases: ["__skd_base"],
            prunedAliases: [],
            alwaysEmpty: filterPlacements.alwaysEmpty,
            diagnostics,
        }
    }

    // Split batch statements (J23-J25)
    const statements = splitStatements(cleanSql)
    const tempTables: SkdTempTablePlan$[] = []
    let finalStmt = statements[statements.length - 1] ?? cleanSql
    for (let s = 0; s < statements.length - 1; s++) {
        const stmt = statements[s]
        const intoMatch = /\bINTO\s+([#A-Za-z_$\u0400-\u04FF][#A-Za-z0-9_.$\u0400-\u04FF]*)/i.exec(stmt)
        if (intoMatch) {
            tempTables.push({
                name: intoMatch[1],
                rawSql: stmt,
                pruned: false,
            })
        }
    }

    // Parse SELECT ... FROM ... [WHERE ...] [GROUP BY ...] [HAVING ...] [ORDER BY ...]
    const selectIdx = findTopLevelKeyword(finalStmt, "SELECT")
    const fromIdx = selectIdx >= 0 ? findTopLevelKeyword(finalStmt, "FROM", selectIdx + 6) : -1
    if (selectIdx < 0 || fromIdx < 0) {
        diagnostics.push({
            code: "opaque_sql_fallback",
            severity: "info",
            message: "Unable to parse SELECT/FROM structure; wrapped as opaque subquery",
        })
        const filterPlacements = placeFilterPredicates$(deps.filters ?? [], { isOpaque: true, primaryAlias: "__skd_base" })
        diagnostics.push(...filterPlacements.diagnostics)
        return {
            language,
            isOpaque: true,
            opaqueReason: "Unparsed SELECT/FROM structure",
            sourceSql,
            rewrittenSql: `SELECT * FROM (${sourceSql.replace(/;+$/, "")}) AS __skd_base`,
            primaryAlias: "__skd_base",
            primaryTable: null,
            hasGroupBy: false,
            hasHaving: false,
            hasVirtualTable: false,
            virtualTable: null,
            tempTables,
            joins: [],
            derefGraph: { nodes: [], joinClauses: [], fieldExpressions: {}, aliasCount: 0 },
            filterPlacements,
            allDependencyFields,
            dependencyReasons: depReasons,
            keptAliases: ["__skd_base"],
            prunedAliases: [],
            alwaysEmpty: filterPlacements.alwaysEmpty,
            diagnostics,
        }
    }

    const selectBody = finalStmt.slice(selectIdx + 6, fromIdx).trim()
    const whereIdx = findTopLevelKeyword(finalStmt, "WHERE", fromIdx + 4)
    const groupIdx = findTopLevelKeyword(finalStmt, "GROUP", fromIdx + 4)
    const havingIdx = findTopLevelKeyword(finalStmt, "HAVING", fromIdx + 4)
    const orderIdx = findTopLevelKeyword(finalStmt, "ORDER", fromIdx + 4)

    const clauseEnds = [whereIdx, groupIdx, havingIdx, orderIdx].filter(x => x >= 0).sort((a, b) => a - b)
    const fromEnd = clauseEnds[0] ?? finalStmt.length
    const fromBody = finalStmt.slice(fromIdx + 4, fromEnd).trim()

    const existingWhere = whereIdx >= 0
        ? finalStmt.slice(whereIdx + 5, [groupIdx, havingIdx, orderIdx].filter(x => x > whereIdx).sort((a, b) => a - b)[0] ?? finalStmt.length).trim()
        : ""
    const existingGroupBy = groupIdx >= 0
        ? finalStmt.slice(groupIdx, [havingIdx, orderIdx].filter(x => x > groupIdx).sort((a, b) => a - b)[0] ?? finalStmt.length).trim()
        : ""
    const existingHaving = havingIdx >= 0
        ? finalStmt.slice(havingIdx + 6, [orderIdx].filter(x => x > havingIdx).sort((a, b) => a - b)[0] ?? finalStmt.length).trim()
        : ""
    const existingOrder = orderIdx >= 0 ? finalStmt.slice(orderIdx).trim() : ""

    const parsedFrom = parseJoinsFromFromClause(fromBody)
    const selectAliasMap = parseSelectOutputFieldToAlias(selectBody)
    const preAggExprMap = extractAggregatedOutputExprs(selectBody)
    const combinedPreAgg = [...new Set([...(input.preAggregatedFields ?? []), ...preAggExprMap.keys()])]
    const fieldToAlias: Record<string, string> = {}
    for (const [k, v] of selectAliasMap.entries()) fieldToAlias[k] = v
    if (input.fieldToAlias) {
        for (const [k, v] of Object.entries(input.fieldToAlias)) {
            fieldToAlias[k] = v
            fieldToAlias[k.toLowerCase()] = v
        }
    }

    const aliasToTable: Record<string, string> = {}
    if (parsedFrom.primaryAlias && parsedFrom.primaryTable) {
        aliasToTable[parsedFrom.primaryAlias] = parsedFrom.primaryTable
    }
    for (const j of parsedFrom.joins) {
        aliasToTable[j.rightAlias] = j.rightSource
    }
    if (input.aliasToTable) Object.assign(aliasToTable, input.aliasToTable)

    // Determine directly required aliases from dependencies & existing WHERE/GROUP BY/HAVING/ORDER
    const neededAliases = new Set<string>()
    if (parsedFrom.primaryAlias) neededAliases.add(parsedFrom.primaryAlias.toLowerCase())

    const allKnownAliasesLower = new Set<string>(Object.keys(aliasToTable).map(a => a.toLowerCase()))
    const markAliasForField = (field: string) => {
        const directAlias = extractAliasFromRef(field)
        if (directAlias && allKnownAliasesLower.has(directAlias.toLowerCase())) {
            neededAliases.add(directAlias.toLowerCase())
            return
        }
        const mapped = fieldToAlias[field] ?? fieldToAlias[field.toLowerCase()]
        if (mapped) {
            neededAliases.add(mapped.toLowerCase())
        }
    }

    for (const f of allDependencyFields) markAliasForField(f)
    for (const clauseText of [existingWhere, existingGroupBy, existingHaving, existingOrder]) {
        if (!clauseText) continue
        for (const a of extractConditionAliases(clauseText)) {
            if (allKnownAliasesLower.has(a.toLowerCase())) neededAliases.add(a.toLowerCase())
        }
    }

    // Plain joins (optionalGroupId === null) are NEVER pruned (J02, J10, J12)!
    const joinDescriptors: SkdJoinDescriptor$[] = parsedFrom.joins.map((j, idx) => ({
        id: `join_${idx + 1}`,
        leftAlias: j.leftAlias,
        rightAlias: j.rightAlias,
        rightSource: j.rightSource,
        joinType: j.joinType,
        cardinality: j.optionalGroupId ? "0..1" : "unknown",
        conditionSql: j.conditionSql,
        conditionFields: j.conditionFields,
        optionalGroupId: j.optionalGroupId,
        pruned: false,
    }))

    // Mark every alias touched by a plain join as required
    for (const j of joinDescriptors) {
        if (!j.optionalGroupId) {
            neededAliases.add(j.rightAlias.toLowerCase())
            neededAliases.add(j.leftAlias.toLowerCase())
            for (const a of extractConditionAliases(j.conditionSql)) {
                neededAliases.add(a.toLowerCase())
            }
        }
    }

    // Fixed-point closure over optional join groups:
    // - Atomic group (multiple joins inside one `{ ... }`, J26): if ANY join in the group
    //   is required, ALL joins in that group are kept!
    // - Independent group (separate `{ ... }`, J27): only the required join(s) and their
    //   upstream join dependencies are kept.
    let changed = true
    while (changed) {
        changed = false
        for (const j of joinDescriptors) {
            if (!j.optionalGroupId) continue
            const groupJoins = joinDescriptors.filter(x => x.optionalGroupId === j.optionalGroupId)
            const groupNeeded = groupJoins.some(x => neededAliases.has(x.rightAlias.toLowerCase()))
            if (groupNeeded) {
                for (const gj of groupJoins) {
                    if (!neededAliases.has(gj.rightAlias.toLowerCase())) {
                        neededAliases.add(gj.rightAlias.toLowerCase())
                        changed = true
                    }
                    if (!neededAliases.has(gj.leftAlias.toLowerCase())) {
                        neededAliases.add(gj.leftAlias.toLowerCase())
                        changed = true
                    }
                    for (const a of extractConditionAliases(gj.conditionSql)) {
                        const al = a.toLowerCase()
                        if (!neededAliases.has(al)) {
                            neededAliases.add(al)
                            changed = true
                        }
                    }
                }
            }
        }
    }

    const keptAliases: string[] = []
    const prunedAliases: string[] = []
    if (parsedFrom.primaryAlias) keptAliases.push(parsedFrom.primaryAlias)

    for (const j of joinDescriptors) {
        if (j.optionalGroupId && !neededAliases.has(j.rightAlias.toLowerCase())) {
            j.pruned = true
            j.pruneReason = `Optional join group '${j.optionalGroupId}' has zero active field dependencies`
            prunedAliases.push(j.rightAlias)
        } else {
            keptAliases.push(j.rightAlias)
        }
    }

    // Prune unused temp tables (J24): keep temp table iff primaryTable or a non-pruned join reads it
    const activeSourcesLower = new Set<string>()
    if (parsedFrom.primaryTable) activeSourcesLower.add(normTableKey(parsedFrom.primaryTable))
    for (const j of joinDescriptors) {
        if (!j.pruned) activeSourcesLower.add(normTableKey(j.rightSource))
    }
    for (const tt of tempTables) {
        const key = normTableKey(tt.name)
        if (!activeSourcesLower.has(key)) {
            tt.pruned = true
            tt.pruneReason = `Temporary table '${tt.name}' is not referenced by any kept table or join (J24)`
        }
    }

    // Build dereference graph (D01-D16) for all dotted paths that are NOT direct table aliases
    const derefInputs: SkdDerefInput$[] = []
    for (const [field, reasons] of Object.entries(depReasons)) {
        if (!field.includes(".")) continue
        const firstSeg = field.split(".")[0]
        const segs = field.split(".")
        // Direct alias.col (2 segments where firstSeg is a known query alias) is NOT a deref join
        if (segs.length === 2 && allKnownAliasesLower.has(firstSeg.toLowerCase())) continue
        const usedBy: SkdDerefNode$["usedBy"][number] =
            reasons.some(r => r.startsWith("filter:")) ? "filter"
                : reasons.includes("order") ? "order"
                    : reasons.includes("group") ? "group"
                        : reasons.includes("appearance") ? "appearance"
                            : reasons.includes("drilldown") ? "drilldown"
                                : reasons.includes("role.required") ? "role"
                                    : "select"
        const rootAlias = allKnownAliasesLower.has(firstSeg.toLowerCase()) ? firstSeg : (parsedFrom.primaryAlias ?? "t0")
        derefInputs.push({
            path: field,
            usedBy,
            rootAlias,
            rootTable: aliasToTable[rootAlias] ?? input.rootTable ?? parsedFrom.primaryTable ?? null,
            rootSourceTypeId: input.rootTypeId ?? null,
        })
    }
    const derefGraph = buildDerefGraph$(derefInputs, {
        defaultRootAlias: parsedFrom.primaryAlias ?? "t0",
        defaultRootTable: input.rootTable ?? parsedFrom.primaryTable ?? null,
        defaultRootTypeId: input.rootTypeId ?? null,
        aliasToTable,
        refResolver: input.refResolver,
    })

    // Predicate placement (P01-P13, V01-V21)
    const leftJoinAliases = joinDescriptors
        .filter(j => !j.pruned && (j.joinType === "left" || j.joinType === "full"))
        .map(j => j.rightAlias)

    const filterPlacements = placeFilterPredicates$(deps.filters ?? [], {
        hasVirtualTable: parsedFrom.hasVirtualTable,
        virtualTableName: parsedFrom.virtualTableCall?.replace(/\(.*$/, "").trim(),
        virtualTableDimensions: input.virtualTableDimensions,
        virtualTableResources: input.virtualTableResources,
        virtualTableAttributeRefs: input.virtualTableAttributeRefs,
        hasGroupBy: Boolean(existingGroupBy),
        preAggregatedFields: combinedPreAgg,
        leftJoinAliases,
        fieldToAlias,
        primaryAlias: parsedFrom.primaryAlias ?? undefined,
    })
    diagnostics.push(...filterPlacements.diagnostics)

    let virtualTable: SkdBalanceVirtualTableResult$ | null = null
    if (parsedFrom.hasVirtualTable && parsedFrom.virtualTableCall) {
        const vtExprs = [
            ...filterPlacements.byPlacement.virtual_table_param.map(p => p.expr),
            ...filterPlacements.byPlacement.dataset_filter.map(p => p.expr),
        ]
        virtualTable = resolveBalanceVirtualTable$(parsedFrom.virtualTableCall, vtExprs, {
            dimensions: input.virtualTableDimensions,
            resources: input.virtualTableResources,
            attributeRefs: input.virtualTableAttributeRefs,
        })
    }

    // Reconstruct rewritten SQL cleanly
    const prunedAliasSet = new Set(prunedAliases.map(a => a.toLowerCase()))
    const selectItems = splitTopLevelCommas(selectBody).filter(item => {
        const aliases = extractConditionAliases(item)
        if (aliases.length === 1 && prunedAliasSet.has(aliases[0].toLowerCase())) return false
        return true
    })

    const joinSqlParts = joinDescriptors
        .filter(j => !j.pruned)
        .map(j => `${j.joinType.toUpperCase()} JOIN ${j.rightSource} AS ${j.rightAlias} ON ${j.conditionSql}`)
    for (const djc of derefGraph.joinClauses) joinSqlParts.push(djc.sql)

    const primaryFromPart = parsedFrom.hasVirtualTable && parsedFrom.virtualTableCall
        ? `${parsedFrom.virtualTableCall}${parsedFrom.primaryAlias ? ` AS ${parsedFrom.primaryAlias}` : ""}`
        : `${parsedFrom.primaryTable ?? fromBody}${parsedFrom.primaryAlias && parsedFrom.primaryAlias !== parsedFrom.primaryTable ? ` AS ${parsedFrom.primaryAlias}` : ""}`

    const whereParts: string[] = []
    if (existingWhere) whereParts.push(existingWhere)
    for (const p of filterPlacements.byPlacement.source_where) if (p.sql) whereParts.push(p.sql)
    for (const p of filterPlacements.byPlacement.outer_where) if (p.sql) whereParts.push(p.sql)
    if (filterPlacements.alwaysEmpty) whereParts.push("1 = 0")

    const havingParts: string[] = []
    if (existingHaving) havingParts.push(existingHaving)
    for (const p of filterPlacements.byPlacement.query_having) {
        if (p.sql) havingParts.push(expandHavingAliases(p.sql, preAggExprMap))
    }

    const mainRewritten = [
        `SELECT ${selectItems.join(", ")}`,
        `FROM ${primaryFromPart}`,
        ...joinSqlParts,
        whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "",
        existingGroupBy,
        havingParts.length > 0 ? `HAVING ${havingParts.join(" AND ")}` : "",
        existingOrder,
    ].filter(Boolean).join("\n")

    const keptTempStmts = tempTables.filter(t => !t.pruned).map(t => t.rawSql)
    const rewrittenSql = [...keptTempStmts, mainRewritten].join(";\n")

    return {
        language,
        isOpaque: false,
        sourceSql,
        rewrittenSql,
        primaryAlias: parsedFrom.primaryAlias,
        primaryTable: parsedFrom.primaryTable,
        hasGroupBy: Boolean(existingGroupBy),
        hasHaving: Boolean(existingHaving) || filterPlacements.byPlacement.query_having.length > 0,
        hasVirtualTable: parsedFrom.hasVirtualTable,
        virtualTable,
        tempTables,
        joins: joinDescriptors,
        derefGraph,
        filterPlacements,
        allDependencyFields,
        dependencyReasons: depReasons,
        keptAliases,
        prunedAliases,
        alwaysEmpty: filterPlacements.alwaysEmpty,
        diagnostics,
    }
}
