/**
 * SKD Multi-Dataset Engine: DataSetUnion, DataSetLinks, DataSetObject (SKB-13).
 *
 * Pure TypeScript under src/platform/skd/ (ZERO imports from src/platform/configurator/).
 * Mirrors PostgreSQL `a_skd_execute_dataset_plan` in src/sql/runtime/4700-skd-runtime.sql.
 *
 * Example data sets:
 * - `ДвижениеТоваров`: `DataSetUnion` combining multiple source branches into a single unified stream
 *   (columns absent in a branch are padded with typed NULL).
 * - `DataSetLinks`: LEFT OUTER JOIN (required=false) or INNER JOIN (required=true) linking datasets
 *   by safe AST/field expressions with optional link condition.
 * - `DataSetObject`: binds caller/hook-provided external in-memory row arrays.
 */
import {evalRowExpr$, parseSkdExpression$, SkdDecimal$, typedNull$} from "./expression"
import type {
    SkdDataSetLink$,
    SkdDataSetNode$,
    SkdFieldDescriptor$,
    SkdScalarKind$,
    SkdTypedValue$,
} from "./types"

export type SkdRawRow$ = Readonly<Record<string, unknown>>
export type SkdTypedRow$ = Record<string, SkdTypedValue$>

export interface SkdDataSetExecutionContext$ {
    /** Executes a query dataset node (sync or async in caller, sync here for pure unit/executor runs). */
    queryRowsByName?: Readonly<Record<string, readonly SkdRawRow$[]>>
    /** Executes a query dataset dynamically when provided. */
    runQuery?: (node: Extract<SkdDataSetNode$, {kind: "query"}>) => readonly SkdRawRow$[]
    /** External object datasets keyed by objectName or dataset name (`DataSetObject`). */
    objectDataSets?: Readonly<Record<string, readonly SkdRawRow$[]>>
    /** Optional schema fields for consistent scalar coercion. */
    fields?: readonly SkdFieldDescriptor$[]
}

function isTypedVal$(v: unknown): v is SkdTypedValue$ {
    return typeof v === "object" && v !== null && "kind" in v && "raw" in v
}

function coerceVal$(v: unknown, hint?: SkdScalarKind$): SkdTypedValue$ {
    if (v === null || v === undefined) return typedNull$()
    if (isTypedVal$(v)) return v
    if (typeof v === "boolean") return {kind: "boolean", raw: v}
    if (typeof v === "bigint") {
        const d = SkdDecimal$.parse(v)
        return {kind: "decimal", raw: d.toString(), scale: d.scale}
    }
    if (typeof v === "number") {
        if (hint === "integer") return {kind: "integer", raw: Math.trunc(v)}
        const d = SkdDecimal$.parse(v)
        return {kind: "decimal", raw: d.toString(), scale: d.scale}
    }
    if (v instanceof Date) {
        const iso = v.toISOString()
        return hint === "date" ? {kind: "date", raw: iso.slice(0, 10)} : {kind: "timestamp", raw: iso}
    }
    const s = String(v)
    if (hint === "decimal") {
        try {
            const d = SkdDecimal$.parse(s)
            return {kind: "decimal", raw: d.toString(), scale: d.scale}
        } catch {
            return {kind: "string", raw: s}
        }
    }
    if (hint === "integer") {
        const n = Number(s)
        return Number.isFinite(n) ? {kind: "integer", raw: Math.trunc(n)} : {kind: "string", raw: s}
    }
    if (hint === "date") return {kind: "date", raw: s}
    if (hint === "timestamp") return {kind: "timestamp", raw: s}
    if (hint === "ref") return {kind: "ref", raw: s}
    return {kind: "string", raw: s}
}

function buildKindMap$(fields?: readonly SkdFieldDescriptor$[]): Map<string, SkdScalarKind$> {
    const map = new Map<string, SkdScalarKind$>()
    for (const f of fields ?? []) {
        map.set(f.dataPath, f.scalarKind)
        if (f.field !== f.dataPath) map.set(f.field, f.scalarKind)
    }
    return map
}

function normalizeTypedRows$(
    rows: readonly SkdRawRow$[],
    kindMap: ReadonlyMap<string, SkdScalarKind$>,
): SkdTypedRow$[] {
    return rows.map(raw => {
        const out: SkdTypedRow$ = {}
        for (const [k, v] of Object.entries(raw)) {
            out[k] = coerceVal$(v, kindMap.get(k))
        }
        return out
    })
}

function canonicalKey$(val: SkdTypedValue$ | undefined): string | null {
    if (!val || val.kind === "null" || val.raw === null || val.raw === undefined) return null
    if (val.kind === "decimal" || val.kind === "integer") {
        try {
            return `num:${SkdDecimal$.parse(String(val.raw)).toString()}`
        } catch {
            // fallback
        }
    }
    return `${val.kind}:${String(val.raw)}`
}

function evalLinkKey$(expr: string, row: SkdTypedRow$, precompiledAst?: unknown): SkdTypedValue$ {
    const trimmed = expr.trim()
    if (!trimmed) return typedNull$()
    if (trimmed in row) return row[trimmed] ?? typedNull$()
    try {
        const ast = (precompiledAst && typeof precompiledAst === "object" && "kind" in (precompiledAst as Record<string, unknown>))
            ? precompiledAst as ReturnType<typeof parseSkdExpression$>
            : parseSkdExpression$(trimmed)
        return evalRowExpr$(ast, row)
    } catch {
        return typedNull$()
    }
}

function evalAtomicLinkPredicate$(atom: string, mergedRow: SkdTypedRow$): boolean {
    const cond = atom.trim()
    if (!cond) return true

    const nullMatch = /^(.+?)\s+IS\s+(NOT\s+)?NULL$/i.exec(cond)
    if (nullMatch) {
        const val = evalLinkKey$(nullMatch[1], mergedRow)
        const isNull = val.kind === "null" || val.raw === null || val.raw === undefined
        return nullMatch[2] ? !isNull : isNull
    }

    const m = /^(.+?)\s*(<>|!=|<=|>=|=|<|>)\s*(.+)$/.exec(cond)
    if (!m) {
        throw new Error(`Unsupported DataSetLink condition expression: ${cond}`)
    }
    const [, lhsExpr, op, rhsRaw] = m
    const lhs = evalLinkKey$(lhsExpr, mergedRow)
    let rhs: SkdTypedValue$
    const trimmedRhs = rhsRaw.trim()
    if ((trimmedRhs.startsWith("'") && trimmedRhs.endsWith("'")) || (trimmedRhs.startsWith('"') && trimmedRhs.endsWith('"'))) {
        rhs = {kind: "string", raw: trimmedRhs.slice(1, -1)}
    } else if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmedRhs)) {
        const d = SkdDecimal$.parse(trimmedRhs)
        rhs = {kind: "decimal", raw: d.toString(), scale: d.scale}
    } else if (/^(true|false)$/i.test(trimmedRhs)) {
        rhs = {kind: "boolean", raw: trimmedRhs.toLowerCase() === "true"}
    } else {
        rhs = evalLinkKey$(trimmedRhs, mergedRow)
    }
    const lk = canonicalKey$(lhs)
    const rk = canonicalKey$(rhs)
    if (lk === null || rk === null) return false
    if (op === "=") return lk === rk
    if (op === "<>" || op === "!=") return lk !== rk
    if (
        (lhs.kind === "decimal" || lhs.kind === "integer")
        && (rhs.kind === "decimal" || rhs.kind === "integer")
    ) {
        const cmp = SkdDecimal$.parse(String(lhs.raw)).compare(SkdDecimal$.parse(String(rhs.raw)))
        if (op === "<") return cmp < 0
        if (op === "<=") return cmp <= 0
        if (op === ">") return cmp > 0
        if (op === ">=") return cmp >= 0
    }
    const ls = String(lhs.raw)
    const rs = String(rhs.raw)
    if (op === "<") return ls < rs
    if (op === "<=") return ls <= rs
    if (op === ">") return ls > rs
    if (op === ">=") return ls >= rs
    throw new Error(`Unsupported operator '${op}' in DataSetLink condition: ${cond}`)
}

function splitTopLevelLogic$(expr: string, keyword: "AND" | "OR"): string[] {
    const parts: string[] = []
    let depth = 0
    let quote: string | null = null
    let start = 0
    const upper = expr.toUpperCase()
    const kwLen = keyword.length
    for (let i = 0; i < expr.length; i++) {
        const ch = expr[i]
        if (quote) {
            if (ch === quote) quote = null
            continue
        }
        if (ch === "'" || ch === '"') { quote = ch; continue }
        if (ch === "(") { depth++; continue }
        if (ch === ")") { depth = Math.max(0, depth - 1); continue }
        if (depth === 0 && upper.slice(i, i + kwLen) === keyword) {
            const prev = i > 0 ? expr[i - 1] : " "
            const next = i + kwLen < expr.length ? expr[i + kwLen] : " "
            if (/[\s)]/.test(prev) && /[\s(]/.test(next)) {
                parts.push(expr.slice(start, i))
                start = i + kwLen
                i += kwLen - 1
            }
        }
    }
    parts.push(expr.slice(start))
    return parts
}

/**
 * Fail-closed DataSetLink condition evaluator supporting AND / OR / NOT / parentheses,
 * comparison operators (=, <>, !=, <, <=, >, >=), IS [NOT] NULL, and AST expressions.
 * Throws on any invalid/unsupported condition (NEVER fail-open!).
 */
export function evalLinkCondition$(
    condition: string | null | undefined,
    mergedRow: SkdTypedRow$,
): boolean {
    let cond = (condition ?? "").trim()
    if (!cond) return true

    // Strip redundant outer parentheses when balanced
    while (cond.startsWith("(") && cond.endsWith(")")) {
        let depth = 0
        let quote: string | null = null
        let wrapsAll = true
        for (let i = 0; i < cond.length; i++) {
            const ch = cond[i]
            if (quote) { if (ch === quote) quote = null; continue }
            if (ch === "'" || ch === '"') { quote = ch; continue }
            if (ch === "(") depth++
            else if (ch === ")") {
                depth--
                if (depth === 0 && i < cond.length - 1) { wrapsAll = false; break }
            }
        }
        if (!wrapsAll || depth !== 0) break
        cond = cond.slice(1, -1).trim()
    }

    const orParts = splitTopLevelLogic$(cond, "OR")
    if (orParts.length > 1) {
        return orParts.some(p => evalLinkCondition$(p, mergedRow))
    }
    const andParts = splitTopLevelLogic$(cond, "AND")
    if (andParts.length > 1) {
        return andParts.every(p => evalLinkCondition$(p, mergedRow))
    }
    if (/^NOT\s+/i.test(cond)) {
        return !evalLinkCondition$(cond.replace(/^NOT\s+/i, ""), mergedRow)
    }
    return evalAtomicLinkPredicate$(cond, mergedRow)
}

/**
 * Executes a single `SkdDataSetNode$` (`query`, `object`, or recursive `union`).
 * In `union` mode, missing columns from any branch are padded with `typedNull$()`.
 */
export function executeDataSetNode$(
    node: SkdDataSetNode$,
    ctx: SkdDataSetExecutionContext$,
): SkdTypedRow$[] {
    const kindMap = buildKindMap$(ctx.fields)
    if (node.kind === "query") {
        const raw = ctx.runQuery
            ? ctx.runQuery(node)
            : (ctx.queryRowsByName?.[node.name] ?? [])
        return normalizeTypedRows$(raw, kindMap)
    }
    if (node.kind === "object") {
        const raw = ctx.objectDataSets?.[node.objectName] ?? ctx.objectDataSets?.[node.name] ?? []
        return normalizeTypedRows$(raw, kindMap)
    }
    // Union: execute all child branches and unify columns, padding absent fields with typedNull$()
    const branchOutputs = node.items.map(child => executeDataSetNode$(child, ctx))
    const allCols = new Set<string>(node.fields ?? [])
    for (const rows of branchOutputs) {
        for (const r of rows) {
            for (const k of Object.keys(r)) allCols.add(k)
        }
    }
    const unified: SkdTypedRow$[] = []
    for (const rows of branchOutputs) {
        for (const r of rows) {
            const padded: SkdTypedRow$ = {}
            for (const col of allCols) {
                padded[col] = r[col] ?? typedNull$()
            }
            unified.push(padded)
        }
    }
    return unified
}

/**
 * Executes a full multi-dataset plan (`dataSets` + `dataSetLinks`).
 * - Evaluates all top-level datasets (`query`, `object`, `union`).
 * - Honors `link.sourceDataSet` -> `link.destinationDataSet` (supports arbitrary dataset ordering
 *   and chained links A -> B -> C; throws explicitly on unknown dataset names!).
 * - Evaluates AST expressions in `sourceExpression` / `destinationExpression` and fail-closed `linkCondition`.
 */
export function executeDataSetPlan$(
    dataSets: readonly SkdDataSetNode$[],
    dataSetLinks: readonly SkdDataSetLink$[] | undefined,
    ctx: SkdDataSetExecutionContext$,
): SkdTypedRow$[] {
    if (dataSets.length === 0) return []
    const rowsByName = new Map<string, SkdTypedRow$[]>()
    for (const ds of dataSets) {
        rowsByName.set(ds.name, executeDataSetNode$(ds, ctx))
    }

    const links = dataSetLinks ?? []
    if (links.length === 0) {
        return rowsByName.get(dataSets[0].name) ?? []
    }

    // Track which dataset each merged dataset has been absorbed into (supports both A->B, B->C and B->C, A->B)
    const ownerAlias = new Map<string, string>()
    const resolveOwner = (name: string): string => {
        let cur = name
        const seen = new Set<string>()
        while (ownerAlias.has(cur) && !seen.has(cur)) {
            seen.add(cur)
            cur = ownerAlias.get(cur)!
        }
        return cur
    }

    const destSet = new Set<string>()
    for (const link of links) {
        if (!rowsByName.has(link.sourceDataSet)) {
            throw new Error(`DataSetLink references unknown sourceDataSet '${link.sourceDataSet}'.`)
        }
        if (!rowsByName.has(link.destinationDataSet)) {
            throw new Error(`DataSetLink references unknown destinationDataSet '${link.destinationDataSet}'.`)
        }
        destSet.add(link.destinationDataSet)

        const srcOwner = resolveOwner(link.sourceDataSet)
        const srcRows = rowsByName.get(srcOwner) ?? []
        const destRows = rowsByName.get(link.destinationDataSet) ?? []
        const destCols = new Set<string>()
        for (const dr of destRows) {
            for (const k of Object.keys(dr)) destCols.add(k)
        }
        const destIndex = new Map<string, SkdTypedRow$[]>()
        for (const dr of destRows) {
            const key = canonicalKey$(evalLinkKey$(link.destinationExpression, dr, link.destinationAst))
            if (key === null) continue
            let bucket = destIndex.get(key)
            if (!bucket) { bucket = []; destIndex.set(key, bucket) }
            bucket.push(dr)
        }

        const nextRows: SkdTypedRow$[] = []
        for (const sr of srcRows) {
            const srcKey = canonicalKey$(evalLinkKey$(link.sourceExpression, sr, link.sourceAst))
            const matches = srcKey !== null ? (destIndex.get(srcKey) ?? []) : []
            let matchedAny = false
            for (const dr of matches) {
                const merged: SkdTypedRow$ = {...sr}
                for (const col of destCols) {
                    if (!(col in merged) || merged[col].kind === "null") {
                        merged[col] = dr[col] ?? typedNull$()
                    }
                }
                if (!evalLinkCondition$(link.linkCondition, merged)) continue
                matchedAny = true
                nextRows.push(merged)
            }
            if (!matchedAny && !link.required) {
                const padded: SkdTypedRow$ = {...sr}
                for (const col of destCols) {
                    if (!(col in padded)) padded[col] = typedNull$()
                }
                nextRows.push(padded)
            }
        }
        rowsByName.set(srcOwner, nextRows)
        if (link.destinationDataSet !== srcOwner) {
            ownerAlias.set(link.destinationDataSet, srcOwner)
        }
    }

    const rootDs = dataSets.find(ds => !destSet.has(ds.name)) ?? dataSets[0]
    return rowsByName.get(resolveOwner(rootDs.name)) ?? []
}
