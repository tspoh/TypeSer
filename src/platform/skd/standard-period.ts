/**
 * SKD Standard Period & Parameter Expression Evaluator (SKB-12).
 *
 * Pure TypeScript under src/platform/skd/ (ZERO imports from src/platform/configurator/).
 * Mirrors PostgreSQL `a_skd_resolve_standard_period` and `a_skd_eval_param_expression`
 * in src/sql/runtime/4700-skd-runtime.sql.
 */
import type {SkdReportSchemaParameterDto$, SkdScalarKind$, SkdTypedValue$} from "./types"

export type SkdStandardPeriodVariant$ =
    | "custom"
    | "today"
    | "yesterday"
    | "this_week"
    | "last_week"
    | "this_month"
    | "last_month"
    | "this_quarter"
    | "last_quarter"
    | "this_year"
    | "last_year"
    | "from_beginning_of_month"
    | "from_beginning_of_quarter"
    | "from_beginning_of_year"

export interface SkdStandardPeriodValue$ {
    variant: SkdStandardPeriodVariant$
    startDate?: string | null
    endDate?: string | null
}

export interface SkdResolvedStandardPeriod$ {
    variant: SkdStandardPeriodVariant$
    startDate: string | null
    endDate: string | null
    startTimestamp: string | null
    endTimestamp: string | null
}

export const SKD_STANDARD_PERIOD_OPTIONS$: readonly {
    variant: SkdStandardPeriodVariant$
    label: string
}[] = [
    {variant: "custom", label: "Custom period"},
    {variant: "today", label: "Today"},
    {variant: "yesterday", label: "Yesterday"},
    {variant: "this_week", label: "This week"},
    {variant: "last_week", label: "Last week"},
    {variant: "this_month", label: "This month"},
    {variant: "last_month", label: "Last month"},
    {variant: "this_quarter", label: "This quarter"},
    {variant: "last_quarter", label: "Last quarter"},
    {variant: "this_year", label: "This year"},
    {variant: "last_year", label: "Last year"},
    {variant: "from_beginning_of_month", label: "From beginning of month"},
    {variant: "from_beginning_of_quarter", label: "From beginning of quarter"},
    {variant: "from_beginning_of_year", label: "From beginning of year"},
]

const VARIANT_ALIASES$: Readonly<Record<string, SkdStandardPeriodVariant$>> = {
    custom: "custom",
    customperiod: "custom",
    "произвольныйпериод": "custom",
    today: "today",
    "сегодня": "today",
    yesterday: "yesterday",
    "вчера": "yesterday",
    thisweek: "this_week",
    this_week: "this_week",
    "этанеделя": "this_week",
    lastweek: "last_week",
    last_week: "last_week",
    "прошлаянеделя": "last_week",
    thismonth: "this_month",
    this_month: "this_month",
    "этотмесяц": "this_month",
    lastmonth: "last_month",
    last_month: "last_month",
    "прошлыймесяц": "last_month",
    thisquarter: "this_quarter",
    this_quarter: "this_quarter",
    "этотквартал": "this_quarter",
    lastquarter: "last_quarter",
    last_quarter: "last_quarter",
    "прошлыйквартал": "last_quarter",
    thisyear: "this_year",
    this_year: "this_year",
    "этотгод": "this_year",
    lastyear: "last_year",
    last_year: "last_year",
    "прошлыйгод": "last_year",
    frombeginningofmonth: "from_beginning_of_month",
    from_beginning_of_month: "from_beginning_of_month",
    frombeginningofthismonth: "from_beginning_of_month",
    "сначалаэтогомесяца": "from_beginning_of_month",
    frombeginningofquarter: "from_beginning_of_quarter",
    from_beginning_of_quarter: "from_beginning_of_quarter",
    frombeginningofthisquarter: "from_beginning_of_quarter",
    "сначалаэтогоквартала": "from_beginning_of_quarter",
    frombeginningofyear: "from_beginning_of_year",
    from_beginning_of_year: "from_beginning_of_year",
    frombeginningofthisyear: "from_beginning_of_year",
    "сначалаэтогогода": "from_beginning_of_year",
}

export function normalizeStandardPeriodVariant$(raw: unknown): SkdStandardPeriodVariant$ | null {
    if (typeof raw !== "string") return null
    const cleaned = raw.trim().toLowerCase().replace(/[\s$-]+/g, "")
    return Object.hasOwn(VARIANT_ALIASES$, cleaned) ? VARIANT_ALIASES$[cleaned] : null
}

function parseIsoDatePart$(raw: unknown): string | null {
    if (typeof raw !== "string") return null
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())
    if (!m || m[1].startsWith("0000-")) return null
    return fmtUtcDate$(toUtcDate$(m[1])) === m[1] ? m[1] : null
}

// Date.UTC maps years 0 through 99 into the twentieth century.
function calendarDate$(year: number, month0: number, day: number): Date {
    const result = new Date(0)
    result.setUTCFullYear(year, month0, day)
    return result
}

function toUtcDate$(iso: string): Date {
    const [y, m, d] = iso.split("-").map(Number)
    return calendarDate$(y, m - 1, d)
}

function fmtUtcDate$(d: Date): string {
    const y = String(d.getUTCFullYear()).padStart(4, "0")
    const m = String(d.getUTCMonth() + 1).padStart(2, "0")
    const day = String(d.getUTCDate()).padStart(2, "0")
    return `${y}-${m}-${day}`
}

function endOfMonthUtc$(year: number, month0: number): Date {
    return calendarDate$(year, month0 + 1, 0)
}

export function parseStandardPeriodValue$(input: unknown): SkdStandardPeriodValue$ | null {
    if (input == null) return null
    if (typeof input === "string") {
        const trimmed = input.trim()
        if (!trimmed) return null
        if (trimmed.startsWith("{")) {
            try {
                return parseStandardPeriodValue$(JSON.parse(trimmed))
            } catch {
                return null
            }
        }
        const v = normalizeStandardPeriodVariant$(trimmed)
        return v ? {variant: v} : null
    }
    if (typeof input === "object") {
        const obj = input as Record<string, unknown>
        if ("kind" in obj && "raw" in obj) {
            if (obj.kind === "null" || obj.raw == null) return null
            return parseStandardPeriodValue$(obj.raw)
        }
        const rawVar = obj.variant ?? obj.variant$ ?? "custom"
        const variant = normalizeStandardPeriodVariant$(rawVar)
        if (!variant) return null
        if (variant !== "custom") return {variant}
        const start = obj.startDate ?? obj.start_date ?? obj.start_date$
        const end = obj.endDate ?? obj.end_date ?? obj.end_date$
        const startDate = parseIsoDatePart$(start)
        const endDate = parseIsoDatePart$(end)
        // Only omitted or blank bounds are open. A malformed date invalidates the period.
        if ((!startDate && String(start ?? "").trim()) || (!endDate && String(end ?? "").trim())) return null
        return {variant, startDate, endDate}
    }
    return null
}

export function encodeStandardPeriodTypedValue$(val: SkdStandardPeriodValue$): SkdTypedValue$ {
    const clean: SkdStandardPeriodValue$ = {
        variant: val.variant,
        ...(val.variant === "custom" ? {
            startDate: val.startDate ?? null,
            endDate: val.endDate ?? null,
        } : {}),
    }
    return {
        kind: "standard_period",
        raw: JSON.stringify(clean),
    }
}

/**
 * Resolves a StandardPeriod preset or custom interval into exact ISO start/end dates & timestamps.
 */
export function resolveStandardPeriodBounds$(
    input: SkdStandardPeriodValue$ | SkdTypedValue$ | string | null | undefined,
    referenceDateIso?: string,
): SkdResolvedStandardPeriod$ | null {
    const parsed = parseStandardPeriodValue$(input)
    if (!parsed) return null

    const refIso = referenceDateIso === undefined ? fmtUtcDate$(new Date()) : parseIsoDatePart$(referenceDateIso)
    if (!refIso) return null
    const ref = toUtcDate$(refIso)
    const y = ref.getUTCFullYear()
    const m = ref.getUTCMonth()
    const d = ref.getUTCDate()

    let startDate: string | null = null
    let endDate: string | null = null

    switch (parsed.variant) {
        case "custom":
            startDate = parsed.startDate ?? null
            endDate = parsed.endDate ?? null
            break
        case "today":
            startDate = refIso
            endDate = refIso
            break
        case "yesterday": {
            const yest = calendarDate$(y, m, d - 1)
            startDate = fmtUtcDate$(yest)
            endDate = startDate
            break
        }
        case "this_week": {
            const isoOff = (ref.getUTCDay() + 6) % 7
            const mon = calendarDate$(y, m, d - isoOff)
            const sun = calendarDate$(y, m, d - isoOff + 6)
            startDate = fmtUtcDate$(mon)
            endDate = fmtUtcDate$(sun)
            break
        }
        case "last_week": {
            const isoOff = (ref.getUTCDay() + 6) % 7
            const mon = calendarDate$(y, m, d - isoOff - 7)
            const sun = calendarDate$(y, m, d - isoOff - 1)
            startDate = fmtUtcDate$(mon)
            endDate = fmtUtcDate$(sun)
            break
        }
        case "this_month":
            startDate = fmtUtcDate$(calendarDate$(y, m, 1))
            endDate = fmtUtcDate$(endOfMonthUtc$(y, m))
            break
        case "last_month":
            startDate = fmtUtcDate$(calendarDate$(y, m - 1, 1))
            endDate = fmtUtcDate$(endOfMonthUtc$(y, m - 1))
            break
        case "this_quarter": {
            const qStart = Math.floor(m / 3) * 3
            startDate = fmtUtcDate$(calendarDate$(y, qStart, 1))
            endDate = fmtUtcDate$(endOfMonthUtc$(y, qStart + 2))
            break
        }
        case "last_quarter": {
            const qStart = Math.floor(m / 3) * 3 - 3
            startDate = fmtUtcDate$(calendarDate$(y, qStart, 1))
            endDate = fmtUtcDate$(endOfMonthUtc$(y, qStart + 2))
            break
        }
        case "this_year":
            startDate = `${String(y).padStart(4, "0")}-01-01`
            endDate = `${String(y).padStart(4, "0")}-12-31`
            break
        case "last_year":
            startDate = `${String(y - 1).padStart(4, "0")}-01-01`
            endDate = `${String(y - 1).padStart(4, "0")}-12-31`
            break
        case "from_beginning_of_month":
            startDate = fmtUtcDate$(calendarDate$(y, m, 1))
            endDate = refIso
            break
        case "from_beginning_of_quarter": {
            const qStart = Math.floor(m / 3) * 3
            startDate = fmtUtcDate$(calendarDate$(y, qStart, 1))
            endDate = refIso
            break
        }
        case "from_beginning_of_year":
            startDate = `${String(y).padStart(4, "0")}-01-01`
            endDate = refIso
            break
    }

    return {
        variant: parsed.variant,
        startDate,
        endDate,
        startTimestamp: startDate ? `${startDate}T00:00:00` : null,
        endTimestamp: endDate ? `${endDate}T23:59:59.999` : null,
    }
}

function alignPeriodEdge$(isoDate: string, grain: string, edge: "begin" | "end"): string {
    const d = toUtcDate$(isoDate)
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth()
    const day = d.getUTCDate()
    const g = grain.trim().toLowerCase()
    if (g === "day" || g === "день") return isoDate
    if (g === "week" || g === "неделя") {
        const isoOff = (d.getUTCDay() + 6) % 7
        return fmtUtcDate$(calendarDate$(y, m, day - isoOff + (edge === "end" ? 6 : 0)))
    }
    if (g === "month" || g === "месяц") {
        return fmtUtcDate$(edge === "begin" ? calendarDate$(y, m, 1) : endOfMonthUtc$(y, m))
    }
    if (g === "quarter" || g === "квартал") {
        const qStart = Math.floor(m / 3) * 3
        return fmtUtcDate$(edge === "begin" ? calendarDate$(y, qStart, 1) : endOfMonthUtc$(y, qStart + 2))
    }
    if (g === "year" || g === "год") {
        return edge === "begin" ? `${String(y).padStart(4, "0")}-01-01` : `${String(y).padStart(4, "0")}-12-31`
    }
    return isoDate
}

function wrapDateForKind$(dateStr: string | null, targetKind: SkdScalarKind$, edge: "start" | "end"): SkdTypedValue$ {
    if (!dateStr) return {kind: "null", raw: null}
    if (targetKind === "timestamp") {
        return {kind: "timestamp", raw: `${dateStr}T${edge === "end" ? "23:59:59.999" : "00:00:00"}`}
    }
    return {kind: "date", raw: dateStr}
}

/**
 * Evaluates a single safe SKD parameter expression (`&Period.StartDate`, `&Период.ДатаОкончания`,
 * `BeginOfPeriod(&P, "Month")`, `EndOfPeriod(&P, "Month")`, `&OtherParam`).
 */
export function evaluateSingleParameterExpression$(
    expression: string,
    params: Readonly<Record<string, SkdTypedValue$>>,
    targetKind: SkdScalarKind$,
    referenceDateIso?: string,
): SkdTypedValue$ {
    const expr = expression.trim()
    if (!expr) return {kind: "null", raw: null}

    // 1. &Param.StartDate / &Param.EndDate / &Период.ДатаНачала / &Период.ДатаОкончания
    const dotMatch = /^&([A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*)\.([A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*)$/.exec(expr)
    if (dotMatch) {
        const [, pName, prop] = dotMatch
        const resolved = resolveStandardPeriodBounds$(params[pName], referenceDateIso)
        if (!resolved) return {kind: "null", raw: null}
        const propNorm = prop.toLowerCase().replace(/[_$]/g, "")
        if (propNorm === "startdate" || propNorm === "датаначала") {
            return wrapDateForKind$(resolved.startDate, targetKind, "start")
        }
        if (propNorm === "enddate" || propNorm === "датаокончания") {
            return wrapDateForKind$(resolved.endDate, targetKind, "end")
        }
        return {kind: "null", raw: null}
    }

    // 2. BeginOfPeriod(&P, "Month") / EndOfPeriod(&P, "Month") / НачалоПериода / КонецПериода
    const fnMatch = /^(BeginOfPeriod|EndOfPeriod|НачалоПериода|КонецПериода)\s*\(\s*([^,]+?)\s*,\s*["']([^"']+)["']\s*\)$/i.exec(expr)
    if (fnMatch) {
        const [, fnName, argExpr, grain] = fnMatch
        const edge: "begin" | "end" = /^(endofperiod|конецпериода)$/i.test(fnName) ? "end" : "begin"
        const argVal = evaluateSingleParameterExpression$(argExpr, params, "date", referenceDateIso)
        const baseDate = parseIsoDatePart$(argVal.raw)
        if (!baseDate) return {kind: "null", raw: null}
        const aligned = alignPeriodEdge$(baseDate, grain, edge)
        return wrapDateForKind$(aligned, targetKind, edge === "end" ? "end" : "start")
    }

    // 3. Direct parameter reference: &OtherParam
    const refMatch = /^&([A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*)$/.exec(expr)
    if (refMatch) {
        return params[refMatch[1]] ?? {kind: "null", raw: null}
    }

    return {kind: "null", raw: null}
}

/**
 * Evaluates all `parameter.expression` definitions in multi-pass order (supporting chained expressions)
 * while enforcing `useRestriction` (preventing user overrides on restricted parameters) and `availableValues`.
 */
export function resolveReportParameters$(
    paramDefs: readonly SkdReportSchemaParameterDto$[],
    layers: {
        variantParameters?: Readonly<Record<string, SkdTypedValue$>>
        userParameters?: Readonly<Record<string, SkdTypedValue$>>
        fixedParameters?: Readonly<Record<string, SkdTypedValue$>>
    },
    referenceDateIso?: string,
): { parameters: Record<string, SkdTypedValue$>; errors: string[] } {
    const errors: string[] = []
    const resolved: Record<string, SkdTypedValue$> = {}
    const defByName = new Map(paramDefs.map(p => [p.name, p]))

    // Layer 1: Schema defaults
    for (const p of paramDefs) {
        if (p.defaultValue !== undefined) {
            resolved[p.name] = p.defaultValue
        }
    }
    const userSuppliedKeys = new Set<string>()
    // Layer 2: Variant defaults (allowed to set non-restricted params)
    for (const [k, v] of Object.entries(layers.variantParameters ?? {})) {
        const def = defByName.get(k)
        if (!def || def.useRestriction) continue
        resolved[k] = v
        if (v.kind !== "null" && v.raw !== null) userSuppliedKeys.add(k)
        else userSuppliedKeys.delete(k)
    }
    // Layer 3: User parameters (strictly blocked for useRestriction=true!)
    for (const [k, v] of Object.entries(layers.userParameters ?? {})) {
        const def = defByName.get(k)
        if (!def) continue
        if (def.useRestriction) continue
        resolved[k] = v
        if (v.kind !== "null" && v.raw !== null) userSuppliedKeys.add(k)
        else userSuppliedKeys.delete(k)
    }
    // Layer 4: Fixed parameters (always authoritative)
    const fixedKeys = new Set<string>()
    for (const [k, v] of Object.entries(layers.fixedParameters ?? {})) {
        if (!defByName.has(k)) continue
        resolved[k] = v
        fixedKeys.add(k)
    }

    // Validate non-null inputs before deriving dates from them.
    for (const p of paramDefs) {
        const cur = resolved[p.name]
        if (!cur || cur.kind === "null" || cur.raw === null) continue
        if (p.scalarKind === "standard_period" && String(cur.raw).trim()
            && (cur.kind !== "standard_period" || !parseStandardPeriodValue$(cur))) {
            errors.push("Invalid standard period for parameter '" + (p.title ?? p.name) + "'.")
            resolved[p.name] = {kind: "null", raw: null}
            continue
        }
        if (!p.availableValues?.length) continue
        const allowed = p.availableValues.some(av => String(av.value.raw ?? "") === String(cur.raw ?? ""))
        if (!allowed) {
            errors.push(`Value '${String(cur.raw)}' for parameter '${p.title ?? p.name}' is not in availableValues.`)
        }
    }

    // Multi-pass expression evaluation (up to 3 passes for chained expressions)
    for (let pass = 0; pass < 3; pass++) {
        for (const p of paramDefs) {
            if (!p.expression || !p.expression.trim()) continue
            if (fixedKeys.has(p.name)) continue
            // SKV-11#2: Preserve explicit user value when useRestriction=false
            if (!p.useRestriction && userSuppliedKeys.has(p.name)) continue
            resolved[p.name] = evaluateSingleParameterExpression$(p.expression, resolved, p.scalarKind, referenceDateIso)
        }
    }

    return {parameters: resolved, errors}
}
