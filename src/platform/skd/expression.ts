/**
 * Safe typed expression parser, exact BigInt decimal arithmetic, and AST evaluator
 * for SKD resource/total formulas (no eval, no arbitrary JS/SQL execution).
 */
import type {SkdDiagnostic$, SkdScalarKind$, SkdTypedValue$} from "./types"

export const SKD_DIV_SCALE = 27

export class SkdDecimal$ {
    constructor(readonly unscaled: bigint, readonly scale: number) {}

    static readonly ZERO = new SkdDecimal$(0n, 0)

    static parse(input: string | number | bigint | SkdDecimal$): SkdDecimal$ {
        if (input instanceof SkdDecimal$) return input
        if (typeof input === "bigint") return new SkdDecimal$(input, 0)
        const s = (typeof input === "number" ? String(input) : input).trim()
        if (!s) throw new Error("Empty decimal literal")
        const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(s)
        if (!match) throw new Error(`Invalid decimal literal: ${s}`)
        const sign = match[1] === "-" ? -1n : 1n
        const intPart = match[2] ?? "0"
        const fracPart = match[3] ?? match[4] ?? ""
        const exp = match[5] ? Number(match[5]) : 0
        const digits = BigInt(intPart + fracPart)
        const rawScale = fracPart.length - exp
        if (rawScale >= 0) {
            return new SkdDecimal$(sign * digits, rawScale)
        }
        return new SkdDecimal$(sign * digits * (10n ** BigInt(-rawScale)), 0)
    }

    private static pow10(n: number): bigint {
        return n <= 0 ? 1n : 10n ** BigInt(n)
    }

    add(other: SkdDecimal$): SkdDecimal$ {
        const s = Math.max(this.scale, other.scale)
        const a = this.unscaled * SkdDecimal$.pow10(s - this.scale)
        const b = other.unscaled * SkdDecimal$.pow10(s - other.scale)
        return new SkdDecimal$(a + b, s)
    }

    sub(other: SkdDecimal$): SkdDecimal$ {
        const s = Math.max(this.scale, other.scale)
        const a = this.unscaled * SkdDecimal$.pow10(s - this.scale)
        const b = other.unscaled * SkdDecimal$.pow10(s - other.scale)
        return new SkdDecimal$(a - b, s)
    }

    mul(other: SkdDecimal$): SkdDecimal$ {
        return new SkdDecimal$(this.unscaled * other.unscaled, this.scale + other.scale)
    }

    neg(): SkdDecimal$ {
        return new SkdDecimal$(-this.unscaled, this.scale)
    }

    isZero(): boolean {
        return this.unscaled === 0n
    }

    compare(other: SkdDecimal$): -1 | 0 | 1 {
        const s = Math.max(this.scale, other.scale)
        const a = this.unscaled * SkdDecimal$.pow10(s - this.scale)
        const b = other.unscaled * SkdDecimal$.pow10(s - other.scale)
        return a < b ? -1 : a > b ? 1 : 0
    }

    /** Exact division rounded half-up to `targetScale` fractional digits (default 27). */
    div(other: SkdDecimal$, targetScale = SKD_DIV_SCALE): SkdDecimal$ | null {
        if (other.unscaled === 0n) return null
        const neg = (this.unscaled < 0n) !== (other.unscaled < 0n)
        const numAbs = this.unscaled < 0n ? -this.unscaled : this.unscaled
        const denAbs = other.unscaled < 0n ? -other.unscaled : other.unscaled
        const shift = targetScale + other.scale - this.scale
        const scaledNum = shift >= 0 ? numAbs * SkdDecimal$.pow10(shift) : numAbs
        const scaledDen = shift >= 0 ? denAbs : denAbs * SkdDecimal$.pow10(-shift)
        let q = scaledNum / scaledDen
        const r = scaledNum % scaledDen
        if (r * 2n >= scaledDen) q += 1n
        return new SkdDecimal$(neg && q !== 0n ? -q : q, targetScale)
    }

    /** Formats without trailing fractional zeros (e.g. 10.500 -> "10.5", 0.00 -> "0"). */
    toString(): string {
        if (this.unscaled === 0n) return "0"
        const neg = this.unscaled < 0n
        const abs = (neg ? -this.unscaled : this.unscaled).toString()
        if (this.scale === 0) return (neg ? "-" : "") + abs
        const padded = abs.padStart(this.scale + 1, "0")
        const split = padded.length - this.scale
        const intPart = padded.slice(0, split)
        const fracPart = padded.slice(split).replace(/0+$/, "")
        return (neg ? "-" : "") + (fracPart ? `${intPart}.${fracPart}` : intPart)
    }

    /** Formats with fixed decimal places using half-up rounding. */
    toFixed(decimals: number): string {
        if (decimals <= 0) {
            const rounded = this.scale === 0 ? this.unscaled : (() => {
                const neg = this.unscaled < 0n
                const abs = neg ? -this.unscaled : this.unscaled
                const factor = SkdDecimal$.pow10(this.scale)
                let q = abs / factor
                if ((abs % factor) * 2n >= factor) q += 1n
                return neg && q !== 0n ? -q : q
            })()
            return rounded.toString()
        }
        const diff = decimals - this.scale
        let scaled: bigint
        if (diff >= 0) {
            scaled = this.unscaled * SkdDecimal$.pow10(diff)
        } else {
            const neg = this.unscaled < 0n
            const abs = neg ? -this.unscaled : this.unscaled
            const factor = SkdDecimal$.pow10(-diff)
            let q = abs / factor
            if ((abs % factor) * 2n >= factor) q += 1n
            scaled = neg && q !== 0n ? -q : q
        }
        const neg = scaled < 0n
        const abs = (neg ? -scaled : scaled).toString().padStart(decimals + 1, "0")
        const split = abs.length - decimals
        return `${neg ? "-" : ""}${abs.slice(0, split)}.${abs.slice(split)}`
    }
}

export type SkdAggName$ = "sum" | "min" | "max" | "avg" | "count" | "count_distinct"

export type SkdExprAst$ =
    | { kind: "literal"; value: SkdTypedValue$ }
    | { kind: "field"; path: string }
    | { kind: "unary"; op: "-"; operand: SkdExprAst$ }
    | { kind: "binary"; op: "+" | "-" | "*" | "/"; left: SkdExprAst$; right: SkdExprAst$ }
    | { kind: "agg"; fn: SkdAggName$; arg: SkdExprAst$; distinct?: boolean }

interface Token$ {
    kind: "number" | "string" | "ident" | "op" | "lparen" | "rparen" | "eof"
    value: string
    pos: number
}

function tokenize$(src: string): Token$[] {
    const tokens: Token$[] = []
    let i = 0
    while (i < src.length) {
        const ch = src[i]
        if (/\s/.test(ch)) { i++; continue }
        if (ch === "(") { tokens.push({kind: "lparen", value: ch, pos: i++}); continue }
        if (ch === ")") { tokens.push({kind: "rparen", value: ch, pos: i++}); continue }
        if ("+-*/".includes(ch)) { tokens.push({kind: "op", value: ch, pos: i++}); continue }
        if (ch === '"' || ch === "'") {
            const quote = ch
            const start = i++
            let str = ""
            while (i < src.length) {
                if (src[i] === quote) {
                    if (src[i + 1] === quote) { str += quote; i += 2; continue }
                    i++
                    break
                }
                str += src[i++]
            }
            tokens.push({kind: "string", value: str, pos: start})
            continue
        }
        if (/[0-9]/.test(ch)) {
            const start = i
            while (i < src.length && /[0-9]/.test(src[i])) i++
            if (src[i] === "." && /[0-9]/.test(src[i + 1] ?? "")) {
                i++
                while (i < src.length && /[0-9]/.test(src[i])) i++
            }
            tokens.push({kind: "number", value: src.slice(start, i), pos: start})
            continue
        }
        if (/[A-Za-z_$\u0400-\u04FF]/.test(ch)) {
            const start = i
            while (i < src.length && /[A-Za-z0-9_$.\u0400-\u04FF]/.test(src[i])) i++
            tokens.push({kind: "ident", value: src.slice(start, i), pos: start})
            continue
        }
        throw new Error(`Unexpected character '${ch}' at position ${i} in SKD expression`)
    }
    tokens.push({kind: "eof", value: "", pos: i})
    return tokens
}

const AGG_NAMES: Record<string, SkdAggName$> = {
    sum: "sum",
    min: "min",
    max: "max",
    avg: "avg",
    count: "count",
    "сумма": "sum",
    "минимум": "min",
    "максимум": "max",
    "среднее": "avg",
    "количество": "count",
}

export function parseSkdExpression$(source: string): SkdExprAst$ {
    const trimmed = source.trim()
    if (!trimmed) throw new Error("SKD expression cannot be empty")
    const tokens = tokenize$(trimmed)
    let pos = 0
    const peek = () => tokens[pos]
    const next = () => tokens[pos++]

    function parseAddSub(): SkdExprAst$ {
        let left = parseMulDiv()
        while (peek().kind === "op" && (peek().value === "+" || peek().value === "-")) {
            const op = next().value as "+" | "-"
            left = {kind: "binary", op, left, right: parseMulDiv()}
        }
        return left
    }

    function parseMulDiv(): SkdExprAst$ {
        let left = parseUnary()
        while (peek().kind === "op" && (peek().value === "*" || peek().value === "/")) {
            const op = next().value as "*" | "/"
            left = {kind: "binary", op, left, right: parseUnary()}
        }
        return left
    }

    function parseUnary(): SkdExprAst$ {
        if (peek().kind === "op" && peek().value === "-") {
            next()
            return {kind: "unary", op: "-", operand: parseUnary()}
        }
        if (peek().kind === "op" && peek().value === "+") {
            next()
            return parseUnary()
        }
        return parsePrimary()
    }

    function parsePrimary(): SkdExprAst$ {
        const tok = peek()
        if (tok.kind === "lparen") {
            next()
            const inner = parseAddSub()
            if (next().kind !== "rparen") throw new Error(`Expected ')' at position ${tok.pos}`)
            return inner
        }
        if (tok.kind === "number") {
            next()
            const dec = SkdDecimal$.parse(tok.value)
            return {kind: "literal", value: {kind: "decimal", raw: dec.toString(), scale: dec.scale}}
        }
        if (tok.kind === "string") {
            next()
            return {kind: "literal", value: {kind: "string", raw: tok.value}}
        }
        if (tok.kind === "ident") {
            next()
            const lower = tok.value.toLowerCase()
            if (lower === "null") return {kind: "literal", value: {kind: "null", raw: null}}
            if (lower === "true") return {kind: "literal", value: {kind: "boolean", raw: true}}
            if (lower === "false") return {kind: "literal", value: {kind: "boolean", raw: false}}
            if (peek().kind === "lparen") {
                const fn = AGG_NAMES[lower]
                if (!fn) throw new Error(`Unsupported aggregate or function '${tok.value}' in SKD expression`)
                next() // consume '('
                let distinct = false
                if (peek().kind === "ident" && /^(distinct|различные)$/iu.test(peek().value)) {
                    distinct = true
                    next()
                }
                if (fn === "count" && peek().kind === "op" && peek().value === "*") {
                    next()
                    if (next().kind !== "rparen") throw new Error("Expected ')' after Count(*)")
                    return {kind: "agg", fn: "count", arg: {kind: "literal", value: {kind: "integer", raw: 1}}}
                }
                const arg = parseAddSub()
                if (next().kind !== "rparen") throw new Error(`Expected ')' after ${tok.value}(...)`)
                if (fn === "count" && distinct) {
                    return {kind: "agg", fn: "count_distinct", arg, distinct: true}
                }
                return {kind: "agg", fn, arg}
            }
            return {kind: "field", path: tok.value}
        }
        throw new Error(`Unexpected token '${tok.value}' at position ${tok.pos}`)
    }

    const ast = parseAddSub()
    if (peek().kind !== "eof") {
        throw new Error(`Unexpected trailing token '${peek().value}' at position ${peek().pos}`)
    }
    return ast
}

export function extractExpressionFields$(ast: SkdExprAst$, out = new Set<string>()): Set<string> {
    if (ast.kind === "field") out.add(ast.path)
    else if (ast.kind === "unary") extractExpressionFields$(ast.operand, out)
    else if (ast.kind === "binary") {
        extractExpressionFields$(ast.left, out)
        extractExpressionFields$(ast.right, out)
    } else if (ast.kind === "agg") {
        extractExpressionFields$(ast.arg, out)
    }
    return out
}

export function validateExpressionTypes$(
    ast: SkdExprAst$,
    fieldKinds: ReadonlyMap<string, SkdScalarKind$>,
    fieldName?: string,
): SkdDiagnostic$[] {
    const diags: SkdDiagnostic$[] = []
    const numeric = (k: SkdScalarKind$ | undefined) => k === "decimal" || k === "integer"
    function visit(node: SkdExprAst$): SkdScalarKind$ | "any" {
        if (node.kind === "literal") return node.value.kind
        if (node.kind === "field") {
            const k = fieldKinds.get(node.path)
            if (!k) {
                diags.push({
                    code: "missing_field",
                    severity: "error",
                    field: node.path,
                    message: `Field '${node.path}' referenced in formula${fieldName ? ` '${fieldName}'` : ""} is not available`,
                })
                return "any"
            }
            return k
        }
        if (node.kind === "unary") {
            const k = visit(node.operand)
            if (k !== "any" && k !== "null" && !numeric(k)) {
                diags.push({code: "incompatible_type", severity: "error", field: fieldName, message: `Unary '-' requires numeric operand, got ${k}`})
            }
            return "decimal"
        }
        if (node.kind === "binary") {
            const l = visit(node.left)
            const r = visit(node.right)
            if ((l !== "any" && l !== "null" && !numeric(l)) || (r !== "any" && r !== "null" && !numeric(r))) {
                diags.push({
                    code: "incompatible_type",
                    severity: "error",
                    field: fieldName,
                    message: `Arithmetic operator '${node.op}' requires numeric operands, got ${l} and ${r}`,
                })
            }
            return "decimal"
        }
        if (node.kind === "agg") {
            const argKind = visit(node.arg)
            if (node.fn === "count" || node.fn === "count_distinct") return "integer"
            if (node.fn === "sum" || node.fn === "avg") {
                if (argKind !== "any" && argKind !== "null" && !numeric(argKind)) {
                    diags.push({
                        code: "incompatible_type",
                        severity: "error",
                        field: fieldName,
                        message: `Aggregate '${node.fn}' cannot be applied to field of type '${argKind}'`,
                    })
                }
                return "decimal"
            }
            // min / max accept numeric, string, date, timestamp
            return argKind === "any" ? "decimal" : argKind
        }
        return "any"
    }
    visit(ast)
    return diags
}

export function typedNull$(): SkdTypedValue$ {
    return {kind: "null", raw: null}
}

export function typedDecimal$(v: SkdDecimal$ | string | number): SkdTypedValue$ {
    const dec = SkdDecimal$.parse(v)
    return {kind: "decimal", raw: dec.toString(), scale: dec.scale}
}

export function typedInteger$(n: number): SkdTypedValue$ {
    return {kind: "integer", raw: Math.trunc(n)}
}

function asDecimal(v: SkdTypedValue$ | undefined): SkdDecimal$ | null {
    if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return null
    if (v.kind === "decimal" || v.kind === "integer") return SkdDecimal$.parse(String(v.raw))
    return null
}

function compareTyped(a: SkdTypedValue$, b: SkdTypedValue$): number {
    if (a.kind === "decimal" || a.kind === "integer" || b.kind === "decimal" || b.kind === "integer") {
        const da = asDecimal(a)
        const db = asDecimal(b)
        if (da && db) return da.compare(db)
    }
    const sa = String(a.raw ?? "")
    const sb = String(b.raw ?? "")
    return sa < sb ? -1 : sa > sb ? 1 : 0
}

export function evalRowExpr$(ast: SkdExprAst$, row: Readonly<Record<string, SkdTypedValue$>>): SkdTypedValue$ {
    if (ast.kind === "literal") return ast.value
    if (ast.kind === "field") return row[ast.path] ?? typedNull$()
    if (ast.kind === "unary") {
        const v = asDecimal(evalRowExpr$(ast.operand, row))
        return v ? typedDecimal$(v.neg()) : typedNull$()
    }
    if (ast.kind === "binary") {
        const l = asDecimal(evalRowExpr$(ast.left, row))
        const r = asDecimal(evalRowExpr$(ast.right, row))
        if (!l || !r) return typedNull$()
        if (ast.op === "+") return typedDecimal$(l.add(r))
        if (ast.op === "-") return typedDecimal$(l.sub(r))
        if (ast.op === "*") return typedDecimal$(l.mul(r))
        const q = l.div(r)
        return q ? typedDecimal$(q) : typedNull$()
    }
    throw new Error(`Unexpected aggregate '${ast.fn}' in row-level expression`)
}

export function evalAggExpr$(
    ast: SkdExprAst$,
    rows: readonly Readonly<Record<string, SkdTypedValue$>>[],
    diagnostics?: SkdDiagnostic$[],
): SkdTypedValue$ {
    if (ast.kind === "literal") return ast.value
    if (ast.kind === "field") {
        if (rows.length === 0) return typedNull$()
        return rows[0][ast.path] ?? typedNull$()
    }
    if (ast.kind === "unary") {
        const v = asDecimal(evalAggExpr$(ast.operand, rows, diagnostics))
        return v ? typedDecimal$(v.neg()) : typedNull$()
    }
    if (ast.kind === "binary") {
        const l = asDecimal(evalAggExpr$(ast.left, rows, diagnostics))
        const r = asDecimal(evalAggExpr$(ast.right, rows, diagnostics))
        if (!l || !r) return typedNull$()
        if (ast.op === "+") return typedDecimal$(l.add(r))
        if (ast.op === "-") return typedDecimal$(l.sub(r))
        if (ast.op === "*") return typedDecimal$(l.mul(r))
        if (r.isZero()) {
            diagnostics?.push({code: "division_by_zero", severity: "warning", message: "Division by zero in SKD resource formula"})
            return typedNull$()
        }
        const q = l.div(r)
        return q ? typedDecimal$(q) : typedNull$()
    }
    if (ast.kind === "agg") {
        if (rows.length === 0) {
            return ast.fn === "count" || ast.fn === "count_distinct" ? typedNull$() : typedNull$()
        }
        const vals = rows.map(r => evalRowExpr$(ast.arg, r)).filter(v => v.kind !== "null" && v.raw !== null)
        if (ast.fn === "count") return typedInteger$(vals.length)
        if (ast.fn === "count_distinct") {
            const set = new Set(vals.map(v => {
                if (v.kind === "decimal" || v.kind === "integer") {
                    try {
                        return `num:${SkdDecimal$.parse(String(v.raw)).toString()}`
                    } catch { /* fall through to literal key */ }
                }
                return `${v.kind}:${String(v.raw)}`
            }))
            return typedInteger$(set.size)
        }
        if (vals.length === 0) return typedNull$()
        if (ast.fn === "sum") {
            let acc = SkdDecimal$.ZERO
            let any = false
            for (const v of vals) {
                const d = asDecimal(v)
                if (d) { acc = acc.add(d); any = true }
            }
            return any ? typedDecimal$(acc) : typedNull$()
        }
        if (ast.fn === "avg") {
            let acc = SkdDecimal$.ZERO
            let count = 0
            for (const v of vals) {
                const d = asDecimal(v)
                if (d) { acc = acc.add(d); count++ }
            }
            if (count === 0) return typedNull$()
            const q = acc.div(SkdDecimal$.parse(count))
            return q ? typedDecimal$(q) : typedNull$()
        }
        if (ast.fn === "min") {
            return vals.reduce((best, cur) => (compareTyped(cur, best) < 0 ? cur : best))
        }
        if (ast.fn === "max") {
            return vals.reduce((best, cur) => (compareTyped(cur, best) > 0 ? cur : best))
        }
    }
    return typedNull$()
}

export function isDecimalZero$(v: SkdTypedValue$ | undefined): boolean {
    if (!v || (v.kind !== "decimal" && v.kind !== "integer") || v.raw === null) return false
    return SkdDecimal$.parse(String(v.raw)).isZero()
}

export function formatTypedValue$(v: SkdTypedValue$ | undefined, decimals?: number | null): string {
    if (!v || v.kind === "null" || v.raw === null || v.raw === undefined) return ""
    if (v.presentation !== undefined) return v.presentation
    if (v.kind === "decimal" || v.kind === "integer") {
        const d = SkdDecimal$.parse(String(v.raw))
        return decimals !== undefined && decimals !== null ? d.toFixed(decimals) : d.toString()
    }
    if (v.kind === "boolean") return v.raw ? "Yes" : "No"
    return String(v.raw)
}
