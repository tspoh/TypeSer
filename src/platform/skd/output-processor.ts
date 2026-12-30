/**
 * SKD Output Processor (SKDI-05b, SKDI-05c).
 *
 * Composes a validated `DocumentJson` (using `sys_spreadsheet_document` or
 * pre-interned structures) from a compiled `SkdCompiledPlan$` and unified
 * `SkdStreamItem$[]` stream.
 *
 * Features:
 * - Automatic layout when no template binding applies
 * - Partial override via `.tsdoc.json` `TemplateJson` sections:
 *   - `field` (e.g. custom column beside auto neighbors)
 *   - `group_header` (priority 3 node name > priority 2 field path > auto)
 *   - `group` (`header` / `footer` respecting `totalsPlacement: "begin" | "end"`)
 *   - `overall_footer`
 *   - `total_fields` (`cross` intersection cells, including empty intersections)
 * - Pre-emit validation: unknown section, ambiguous binding, incompatible
 *   parameter type, missing required parameter -> throws `SkdOutputError$`
 * - Exact decimal formatting (`decimals` / `NFD=n`) changes display text only
 *   while preserving numeric `value: { kind: "number", raw }`
 * - Conditional appearance applied ONLY to matching cells
 * - Row grouping/collapsing (`row_groups`), header repeat (`repeat_rows`),
 *   freeze (`freeze_top_rows`)
 * - Action encoding rule (`viewer.tsx:48-52`): stores actions in
 *   `cell.details = { skd_action$, kind$, resource$, targets$ }` (never bare
 *   UUID strings, never `.ref` except genuine persistent `open_value` refs)
 * - Export sanitization via `stripExportDetails$`
 */
import {
    evalRowExpr$,
    parseSkdExpression$,
    SkdDecimal$,
    typedNull$,
} from "./expression"
import {renderChartSvgString$} from "./chart-svg"
import type {
    SkdAppearanceStyle$,
    SkdCellActionRef$,
    SkdCompiledPlan$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdScalarKind$,
    SkdStreamItem$,
    SkdTemplateBindingPlan$,
    SkdTypedValue$,
} from "./types"
import type {
    Border,
    Cell,
    Detail,
    DocumentJson,
    Format,
    Font,
    Grid,
    Row,
    Section,
    Style,
    TemplateCell,
    TemplateJson,
    Value,
} from "../spreadsheet/schema"
import {emptyDocument, intern} from "../spreadsheet/schema"

// ---------------------------------------------------------------------------
// Public Types & Error Class
// ---------------------------------------------------------------------------

export interface SkdConditionalAppearanceRule$ {
    id?: string
    presentation?: string
    use?: boolean
    filter: SkdFilterExpr$[]
    /** Target dataPaths; empty or omitted applies to entire row. */
    fields?: string[]
    style: SkdAppearanceStyle$
}

export interface SkdTemplateSectionMeta$ {
    name: string
    parameters?: {
        name: string
        required?: boolean
        expectedType?: SkdScalarKind$ | null
    }[]
}

export interface SkdTemplateCatalogEntry$ {
    template: TemplateJson
    sectionMeta?: Record<string, SkdTemplateSectionMeta$>
}

export interface SkdComposeOptions$ {
    title?: string
    /** Published template code or the template name supplied by a standalone caller. */
    templates?: Record<string, TemplateJson | SkdTemplateCatalogEntry$>
    /** Optional conditional appearance rules evaluated per row/cell. */
    conditionalAppearance?: SkdConditionalAppearanceRule$[]
    /** Optional per-field format overrides keyed by dataPath (e.g. `{ decimals: 2 }` or `{ numberFormat: "NFD=2" }`). */
    fieldFormats?: Record<string, {decimals?: number; numberFormat?: string; dateOnly?: boolean}>
    /** Freeze header rows in viewer/XLSX (default: number of header rows). */
    freezeTopRows?: number
    /** Repeat header rows when printing (default: true). */
    repeatHeaderRows?: boolean
    /** Enable collapsible `row_groups` for hierarchical group nodes (default: true). */
    enableRowGroups?: boolean
    /** Collapse group levels deeper than this (1-based; undefined = all expanded). */
    collapsedFromLevel?: number
    /** Explicit column widths in mm keyed by dataPath. */
    columnWidthsMm?: Record<string, number>
    /** Default column width in mm (default: 32). */
    defaultColWidthMm?: number
    /** Show filter banner row if present in stream (default: true). */
    showFilterBanner?: boolean
    /** Validate plan template errors before composing (default: true). */
    strictTemplateValidation?: boolean
}

export class SkdOutputError$ extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly details?: {templateName?: string; sectionName?: string; parameterName?: string; field?: string},
    ) {
        super(message)
        this.name = "SkdOutputError$"
    }
}

// ---------------------------------------------------------------------------
// Export Sanitization (NEVER leak skd_action$ or opaque tokens)
// ---------------------------------------------------------------------------

export function stripExportDetails$(doc: DocumentJson): DocumentJson {
    const clone = structuredClone(doc)
    for (const row of clone.rows) {
        for (const cell of row.cells) {
            delete cell.details
            delete cell.details_parameter
            // Preserve a typed empty string, but export a missing value as a blank cell.
            if (cell.value == null && cell.text === "") delete cell.text
        }
    }
    return clone
}

// ---------------------------------------------------------------------------
// Helpers: Number Format, Typing & Cell Encoding
// ---------------------------------------------------------------------------

function extractDecimalsFromFormat(
    fmt?: {decimals?: number; numberFormat?: string} | null,
): number | undefined {
    if (!fmt) return undefined
    if (typeof fmt.decimals === "number" && Number.isFinite(fmt.decimals) && fmt.decimals >= 0) {
        return Math.trunc(fmt.decimals)
    }
    if (fmt.numberFormat) {
        const match = /(?:NFD|ЧДЦ)\s*=\s*(\d+)/i.exec(fmt.numberFormat)
        if (match) return Number(match[1])
    }
    return undefined
}

function isNullTyped(v: SkdTypedValue$ | undefined): boolean {
    return !v || v.kind === "null" || v.raw === null || v.raw === undefined
}

function typedToSpreadsheetValue(v: SkdTypedValue$ | undefined): Value | undefined {
    if (isNullTyped(v)) return undefined
    const tv = v!
    if (tv.kind === "decimal" || tv.kind === "integer") {
        const dec = SkdDecimal$.parse(String(tv.raw))
        const num = Number(dec.toString())
        if (Number.isFinite(num)) return {kind: "number", raw: num}
        return {kind: "string", raw: dec.toString()}
    }
    if (tv.kind === "boolean") return {kind: "boolean", raw: Boolean(tv.raw)}
    if (tv.kind === "date" || tv.kind === "timestamp") return {kind: "date", raw: String(tv.raw)}
    if (tv.kind === "ref") return {kind: "ref", raw: String(tv.raw)}
    return {kind: "string", raw: String(tv.raw)}
}

function formatDisplayText(
    v: SkdTypedValue$ | undefined,
    decimals?: number,
    dateOnly?: boolean,
): string {
    if (isNullTyped(v)) return ""
    const tv = v!
    if (tv.presentation !== undefined) return tv.presentation
    if (tv.kind === "decimal" || tv.kind === "integer") {
        const dec = SkdDecimal$.parse(String(tv.raw))
        return decimals !== undefined ? dec.toFixed(decimals) : dec.toString()
    }
    if (tv.kind === "boolean") return tv.raw ? "Yes" : "No"
    if (tv.kind === "date") return String(tv.raw).slice(0, 10)
    if (tv.kind === "timestamp") return String(tv.raw).slice(0, dateOnly === false ? 19 : 10).replace("T", " ")
    return String(tv.raw)
}

function encodeActionDetail(
    action: SkdCellActionRef$ | undefined,
    cellMeta?: {field?: string; value?: SkdTypedValue$},
): Detail | undefined {
    const fieldName = cellMeta?.field
    const rawVal = cellMeta?.value
    const cellValueDetail = rawVal && rawVal.kind !== "null" && rawVal.raw !== null && rawVal.raw !== undefined
        ? {kind: rawVal.kind, raw: typeof rawVal.raw === "object" ? String(rawVal.raw) : (rawVal.raw as string | number | boolean)}
        : null
    if (!action) {
        if (!fieldName) return undefined
        return {
            skd_cell$: true,
            field$: fieldName,
            ...(cellValueDetail ? {cellValue$: cellValueDetail} : {}),
        }
    }
    // CRITICAL RULE (viewer.tsx:48-52):
    // Never store a bare UUID string. Never add `.ref` except genuine persistent `open_value` references.
    const detail: {[key: string]: Detail} = {
        skd_action$: action.token,
        kind$: action.kind,
        resource$: action.resourceField ?? null,
        role$: action.balanceRole ?? null,
        ...(action.hasMovement !== undefined ? {hasMovement$: action.hasMovement === true} : {}),
        localTerminal$: action.localTerminal === true,
        drillFields$: Array.isArray(action.drillFields) ? action.drillFields : [],
        ...(fieldName ? {field$: fieldName} : {}),
        ...(cellValueDetail ? {cellValue$: cellValueDetail} : {}),
    }
    if (action.kind === "open_value" && typeof action.referenceGuid === "string" && action.referenceGuid.length > 0) {
        detail.ref = action.referenceGuid
    }
    return detail
}

// ---------------------------------------------------------------------------
// Helpers: Conditional Appearance Filter Evaluation
// ---------------------------------------------------------------------------

function compareScalar(a: SkdTypedValue$, b: SkdTypedValue$): number {
    if ((a.kind === "decimal" || a.kind === "integer") && (b.kind === "decimal" || b.kind === "integer")) {
        return SkdDecimal$.parse(String(a.raw)).compare(SkdDecimal$.parse(String(b.raw)))
    }
    if (a.kind === "boolean" && b.kind === "boolean") {
        return Number(Boolean(a.raw)) - Number(Boolean(b.raw))
    }
    const sa = String(a.raw ?? "")
    const sb = String(b.raw ?? "")
    return sa < sb ? -1 : sa > sb ? 1 : 0
}

function matchFilterExpr(
    expr: SkdFilterExpr$,
    values: Readonly<Record<string, SkdTypedValue$>>,
    parameters: Readonly<Record<string, SkdTypedValue$>>,
): boolean {
    if (expr.use === false) return true
    if (expr.kind === "group") {
        const active = expr.items.filter(it => it.use !== false)
        if (active.length === 0) return true
        if (expr.logic === "and") return active.every(it => matchFilterExpr(it, values, parameters))
        if (expr.logic === "or") return active.some(it => matchFilterExpr(it, values, parameters))
        return !active.every(it => matchFilterExpr(it, values, parameters))
    }
    const lhs = values[expr.field]
    if (expr.op === "is_null") return isNullTyped(lhs)
    if (expr.op === "is_not_null") return !isNullTyped(lhs)
    if (isNullTyped(lhs)) return false
    let rhs: SkdTypedValue$ | SkdTypedValue$[] | undefined = expr.value
    if (expr.rightField) rhs = values[expr.rightField]
    else if (expr.paramName && parameters[expr.paramName]) rhs = parameters[expr.paramName]

    if (expr.op === "in" || expr.op === "not_in") {
        const list = Array.isArray(rhs) ? rhs : rhs ? [rhs] : []
        const found = list.some(item => !isNullTyped(item) && compareScalar(lhs!, item) === 0)
        return expr.op === "in" ? found : !found
    }
    if (Array.isArray(rhs) || isNullTyped(rhs)) return false
    if (expr.op === "like") {
        const pattern = String(rhs!.raw)
            .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
            .replace(/%/g, ".*")
            .replace(/_/g, ".")
        return new RegExp(`^${pattern}$`, "i").test(String(lhs!.raw))
    }
    const cmp = compareScalar(lhs!, rhs!)
    switch (expr.op) {
        case "eq": return cmp === 0
        case "ne": return cmp !== 0
        case "lt": return cmp < 0
        case "le": return cmp <= 0
        case "gt": return cmp > 0
        case "ge": return cmp >= 0
        default: return false
    }
}

function mergeAppearanceStyle(base: SkdAppearanceStyle$ | undefined, next: SkdAppearanceStyle$): SkdAppearanceStyle$ {
    return {
        backColor: next.backColor ?? base?.backColor,
        textColor: next.textColor ?? base?.textColor,
        bold: next.bold ?? base?.bold,
        italic: next.italic ?? base?.italic,
        numberFormat: next.numberFormat ?? base?.numberFormat,
        decimals: next.decimals ?? base?.decimals,
        className: next.className ?? base?.className,
        namedStyle: next.namedStyle ?? base?.namedStyle,
    }
}

function resolveCellAppearance(
    item: SkdStreamItem$,
    dataPath: string,
    rules: readonly SkdConditionalAppearanceRule$[],
    parameters: Readonly<Record<string, SkdTypedValue$>>,
): SkdAppearanceStyle$ | undefined {
    let style: SkdAppearanceStyle$ | undefined
    if (item.appearance?.["*"]) {
        style = mergeAppearanceStyle(style, item.appearance["*"])
    }
    if (item.appearance?.[dataPath]) {
        style = mergeAppearanceStyle(style, item.appearance[dataPath])
    }
    // SKB-08: When server evaluated conditional appearance on full pre-sanitization rows
    // (including hidden / dot-walk fields), do not re-evaluate client rules that could misfire.
    if (item.serverAppearance) {
        return style
    }
    for (const rule of rules) {
        if (rule.use === false) continue
        if (rule.fields && rule.fields.length > 0 && !rule.fields.includes(dataPath)) continue
        const scopeValues: Record<string, SkdTypedValue$> = {
            ...item.values,
            ...(item.rowKey ?? {}),
            ...(item.colKey ?? {}),
        }
        if (rule.filter.every(f => matchFilterExpr(f, scopeValues, parameters))) {
            style = mergeAppearanceStyle(style, rule.style)
        }
    }
    return style
}

// ---------------------------------------------------------------------------
// Helpers: Template Catalog & Validation
// ---------------------------------------------------------------------------

interface ResolvedTemplateEntry$ {
    template: TemplateJson
    sectionMeta: Record<string, SkdTemplateSectionMeta$>
}

function normalizeTemplatesMap(
    raw?: Record<string, TemplateJson | SkdTemplateCatalogEntry$>,
): Map<string, ResolvedTemplateEntry$> {
    const map = new Map<string, ResolvedTemplateEntry$>()
    if (!raw) return map
    for (const [name, entry] of Object.entries(raw)) {
        if ("template" in entry && entry.template) {
            map.set(name, {
                template: entry.template,
                sectionMeta: entry.sectionMeta ?? {},
            })
        } else {
            map.set(name, {
                template: entry as TemplateJson,
                sectionMeta: {},
            })
        }
    }
    return map
}

function isCompatibleScalar(expected: SkdScalarKind$, actual: SkdScalarKind$): boolean {
    if (expected === actual) return true
    if (actual === "null") return true
    if ((expected === "decimal" || expected === "integer") && (actual === "decimal" || actual === "integer")) return true
    if ((expected === "date" || expected === "timestamp") && (actual === "date" || actual === "timestamp")) return true
    return false
}

function inferExprKind(
    exprText: string,
    fieldKinds: ReadonlyMap<string, SkdScalarKind$>,
): SkdScalarKind$ | "any" {
    try {
        const ast = parseSkdExpression$(exprText)
        if (ast.kind === "literal") return ast.value.kind
        if (ast.kind === "field") return fieldKinds.get(ast.path) ?? "any"
        if (ast.kind === "unary" || ast.kind === "binary") return "decimal"
        if (ast.kind === "agg") {
            if (ast.fn === "count" || ast.fn === "count_distinct") return "integer"
            if (ast.fn === "sum" || ast.fn === "avg") return "decimal"
            return "any"
        }
    } catch {
        // Plain text fallback is treated as string literal if quoted or raw label
        return "string"
    }
    return "any"
}

function validateBindingsBeforeEmit(
    plan: SkdCompiledPlan$,
    templates: Map<string, ResolvedTemplateEntry$>,
): void {
    // 1. Surface compiler-level template validation errors immediately
    for (const d of plan.diagnostics) {
        if (
            d.severity === "error"
            && (
                d.code === "unknown_template_section"
                || d.code === "ambiguous_template_binding"
                || d.code === "missing_template_parameter"
                || d.code === "incompatible_template_parameter_type"
            )
        ) {
            throw new SkdOutputError$(d.code, d.message, {field: d.field})
        }
    }

    const fieldKinds = new Map<string, SkdScalarKind$>()
    for (const f of plan.fields) {
        fieldKinds.set(f.dataPath, f.scalarKind)
        if (f.field !== f.dataPath) fieldKinds.set(f.field, f.scalarKind)
    }

    // 2. Check duplicate/ambiguous bindings directly against the binding list
    const seenSpecificity = new Map<string, SkdTemplateBindingPlan$>()
    for (const b of plan.templates) {
        const key = [
            b.kind,
            b.areaRole,
            b.priority,
            b.groupName ?? "",
            (b.groupFields ?? []).join(","),
            b.field ?? "",
            b.groupName2 ?? "",
            (b.groupFields2 ?? []).join(","),
            b.areaRole2 ?? "",
        ].join("|")
        if (seenSpecificity.has(key)) {
            throw new SkdOutputError$(
                "ambiguous_template_binding",
                `Ambiguous template binding for '${b.kind}/${b.areaRole}' at priority ${b.priority} (section '${b.templateName}.${b.sectionName}')`,
                {templateName: b.templateName, sectionName: b.sectionName, field: b.field ?? undefined},
            )
        }
        seenSpecificity.set(key, b)

        // 3. Validate referenced template & section exist (fail loudly even if catalog is empty!)
        const entry = templates.get(b.templateName)
        const section = entry?.template.sections?.[b.sectionName]
        if (!entry || !section) {
            throw new SkdOutputError$(
                "unknown_template_section",
                `Template section '${b.templateName}.${b.sectionName}' does not exist`,
                {templateName: b.templateName, sectionName: b.sectionName},
            )
        }

        // 4. Validate required parameters & expected types from sectionMeta or explicit binding params
        const providedByName = new Map(b.parameters.map(p => [p.name, p]))
        const metaParams = entry.sectionMeta[b.sectionName]?.parameters ?? []

        for (const mp of metaParams) {
            const provided = providedByName.get(mp.name)
            if (mp.required && !provided) {
                throw new SkdOutputError$(
                    "missing_template_parameter",
                    `Missing required parameter '${mp.name}' for template section '${b.templateName}.${b.sectionName}'`,
                    {templateName: b.templateName, sectionName: b.sectionName, parameterName: mp.name},
                )
            }
            if (provided && mp.expectedType) {
                const actual = inferExprKind(provided.expression, fieldKinds)
                if (actual !== "any" && !isCompatibleScalar(mp.expectedType, actual)) {
                    throw new SkdOutputError$(
                        "incompatible_template_parameter_type",
                        `Parameter '${provided.name}' for '${b.templateName}.${b.sectionName}' expects '${mp.expectedType}' but got '${actual}'`,
                        {templateName: b.templateName, sectionName: b.sectionName, parameterName: provided.name},
                    )
                }
            }
        }

        for (const p of b.parameters) {
            if (p.required && !p.expression.trim()) {
                throw new SkdOutputError$(
                    "missing_template_parameter",
                    `Missing required parameter '${p.name}' for template section '${b.templateName}.${b.sectionName}'`,
                    {templateName: b.templateName, sectionName: b.sectionName, parameterName: p.name},
                )
            }
            if (p.expectedType) {
                const actual = inferExprKind(p.expression, fieldKinds)
                if (actual !== "any" && !isCompatibleScalar(p.expectedType, actual)) {
                    throw new SkdOutputError$(
                        "incompatible_template_parameter_type",
                        `Parameter '${p.name}' for '${b.templateName}.${b.sectionName}' expects '${p.expectedType}' but got '${actual}'`,
                        {templateName: b.templateName, sectionName: b.sectionName, parameterName: p.name},
                    )
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Helpers: Binding Resolution (Priority 3 > 2 > 1)
// ---------------------------------------------------------------------------

function sameFieldList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
    if (!a || !b || a.length !== b.length) return false
    return a.every((v, i) => v.toLowerCase() === b[i].toLowerCase())
}

function findGroupBinding(
    bindings: readonly SkdTemplateBindingPlan$[],
    areaRole: "header" | "footer" | "overall_header" | "overall_footer",
    nodeName: string,
    groupFields: readonly string[],
): SkdTemplateBindingPlan$ | undefined {
    const candidates = bindings.filter(b => {
        if (areaRole === "overall_footer" || areaRole === "overall_header") {
            return b.areaRole === areaRole
                || (b.groupName?.toLowerCase() === "overall" && (areaRole === "overall_footer" ? b.areaRole === "footer" : b.areaRole === "header"))
        }
        if (areaRole === "header") {
            if (b.kind !== "group_header" && b.kind !== "group") return false
            if (b.areaRole !== "header") return false
        } else {
            if (b.kind !== "group" || b.areaRole !== "footer") return false
        }
        // Priority 3: explicit node name
        if (b.groupName) return b.groupName === nodeName
        // Priority 2: field path
        if (b.groupFields && b.groupFields.length > 0) return sameFieldList(b.groupFields, groupFields)
        // Priority 1: auto catch-all
        return true
    })
    if (candidates.length === 0) return undefined
    candidates.sort((a, b) => {
        const pDiff = b.priority - a.priority
        if (pDiff !== 0) return pDiff
        // Explicit group_header binding wins over generic group header at equal priority
        if (areaRole === "header" && a.kind !== b.kind) {
            return a.kind === "group_header" ? -1 : 1
        }
        return 0
    })
    return candidates[0]
}

function findFieldBinding(
    bindings: readonly SkdTemplateBindingPlan$[],
    fieldPath: string,
    nodeName?: string,
): SkdTemplateBindingPlan$ | undefined {
    const candidates = bindings.filter(b => {
        if (b.kind !== "field") return false
        if (b.field !== fieldPath) return false
        if (b.groupName && nodeName && b.groupName !== nodeName) return false
        return true
    })
    candidates.sort((a, b) => b.priority - a.priority)
    return candidates[0]
}

function findCrossBinding(
    bindings: readonly SkdTemplateBindingPlan$[],
    nodeName?: string,
    rowFields?: readonly string[],
    colFields?: readonly string[],
): SkdTemplateBindingPlan$ | undefined {
    const candidates = bindings.filter(b => {
        if (b.kind !== "total_fields" && b.areaRole !== "cross") return false
        if (b.groupName && nodeName && b.groupName !== nodeName) return false
        if (b.groupFields && b.groupFields.length > 0 && rowFields && !sameFieldList(b.groupFields, rowFields)) return false
        if (b.groupFields2 && b.groupFields2.length > 0 && colFields && !sameFieldList(b.groupFields2, colFields)) return false
        return true
    })
    candidates.sort((a, b) => b.priority - a.priority)
    return candidates[0]
}

// ---------------------------------------------------------------------------
// Helpers: Evaluate Template Parameters against Stream Item
// ---------------------------------------------------------------------------

function evalTemplateParamValue(
    exprText: string,
    scopeValues: Readonly<Record<string, SkdTypedValue$>>,
    planParams: Readonly<Record<string, SkdTypedValue$>>,
): SkdTypedValue$ {
    const trimmed = exprText.trim()
    if (!trimmed) return typedNull$()
    if (trimmed in scopeValues) return scopeValues[trimmed]
    if (trimmed in planParams) return planParams[trimmed]
    try {
        const ast = parseSkdExpression$(trimmed)
        return evalRowExpr$(ast, {...planParams, ...scopeValues})
    } catch {
        // Treat plain unquoted text as literal string
        return {kind: "string", raw: trimmed}
    }
}

function resolveSectionParamValues(
    binding: SkdTemplateBindingPlan$,
    item: SkdStreamItem$,
    plan: SkdCompiledPlan$,
    extraValues?: Record<string, SkdTypedValue$>,
): Record<string, SkdTypedValue$> {
    const scopeValues: Record<string, SkdTypedValue$> = {
        ...item.values,
        ...(item.rowKey ?? {}),
        ...(item.colKey ?? {}),
        ...(extraValues ?? {}),
    }
    const resolved: Record<string, SkdTypedValue$> = {...scopeValues}
    for (const p of binding.parameters) {
        resolved[p.name] = evalTemplateParamValue(p.expression, scopeValues, plan.parameters)
    }
    return resolved
}

// ---------------------------------------------------------------------------
// Helpers: Interned Style & Format Resolver
// ---------------------------------------------------------------------------

function resolveNamedStyle(tpl: TemplateJson, styleName?: string, override?: Style): Style {
    const visited = new Set<string>()
    function expand(name: string | undefined): Style {
        if (!name || visited.has(name)) return {}
        visited.add(name)
        const s = tpl.styles?.[name]
        if (!s) return {}
        const base = s.extends ? expand(s.extends) : {}
        return {
            ...base,
            ...s,
            font: {...(base.font ?? {}), ...(s.font ?? {})},
            border: {...(base.border ?? {}), ...(s.border ?? {})},
            format: {...(base.format ?? {}), ...(s.format ?? {})},
        }
    }
    const base = expand(styleName)
    if (!override) return base
    return {
        ...base,
        ...override,
        font: {...(base.font ?? {}), ...(override.font ?? {})},
        border: {...(base.border ?? {}), ...(override.border ?? {})},
        format: {...(base.format ?? {}), ...(override.format ?? {})},
    }
}

function internStyleFormat(
    doc: DocumentJson,
    style: Style,
    appearance?: SkdAppearanceStyle$,
    defaultDecimals?: number,
    dateOnly?: boolean,
): number {
    const font: Font = {
        ...(style.font ?? {}),
        ...(appearance?.bold !== undefined ? {bold: appearance.bold} : {}),
        ...(appearance?.italic !== undefined ? {italic: appearance.italic} : {}),
    }
    const border: Border = style.border ?? {}
    const hasFont = Object.keys(font).length > 0
    const hasBorder = Object.keys(border).length > 0
    const fontId = hasFont ? intern(doc.fonts, font) : 0
    const borderId = hasBorder ? intern(doc.borders, border) : 0
    const dec = extractDecimalsFromFormat(appearance) ?? style.format?.decimals ?? defaultDecimals
    const numFmt = appearance?.numberFormat ?? style.format?.number_format
    const fmt: Format = {
        ...(fontId ? {font: fontId} : {}),
        ...(borderId ? {border: borderId} : {}),
        ...(style.text_color ? {text_color: style.text_color} : {}),
        ...(style.back_color ? {back_color: style.back_color} : {}),
        ...(appearance?.textColor ? {text_color: appearance.textColor} : {}),
        ...(appearance?.backColor ? {back_color: appearance.backColor} : {}),
        ...(style.h_align ? {h_align: style.h_align} : {}),
        ...(style.v_align ? {v_align: style.v_align} : {}),
        ...(style.text_placement ? {text_placement: style.text_placement} : {}),
        ...(style.orientation !== undefined ? {orientation: style.orientation} : {}),
        ...(style.indent !== undefined ? {indent: style.indent} : {}),
        ...(style.padding_mm ? {padding_mm: style.padding_mm} : {}),
        ...(dec !== undefined || numFmt || dateOnly !== undefined
            ? {
                format: {
                    ...(dec !== undefined ? {decimals: dec} : {}),
                    ...(numFmt ? {number_format: numFmt} : {}),
                    ...(dateOnly !== undefined ? {date_only: dateOnly} : {}),
                },
            }
            : {}),
    }
    return Object.keys(fmt).length === 0 ? 0 : intern(doc.formats, fmt)
}

function renderTemplateCell(
    doc: DocumentJson,
    tpl: TemplateJson,
    tCell: TemplateCell,
    paramValues: Record<string, SkdTypedValue$>,
    action: SkdCellActionRef$ | undefined,
    appearance: SkdAppearanceStyle$ | undefined,
    defaultDecimals: number | undefined,
    dateOnly: boolean | undefined,
    colIndex: number,
): Cell {
    const resolvedStyle = resolveNamedStyle(tpl, tCell.style, tCell.override)
    const dec = extractDecimalsFromFormat(appearance) ?? resolvedStyle.format?.decimals ?? defaultDecimals
    const mode = tCell.contains_value ?? resolvedStyle.contains_value
    let value: Value | undefined = tCell.value
    let text = tCell.text

    if (tCell.parameter && mode !== "template") {
        const paramKey = tCell.parameter.replace(/\$$/, "")
        const tv = paramValues[tCell.parameter] ?? paramValues[paramKey]
        value = typedToSpreadsheetValue(tv)
        text = formatDisplayText(tv, dec, resolvedStyle.format?.date_only ?? dateOnly)
    } else if (mode === "template" || (typeof text === "string" && /\[[^\]]+\]/.test(text))) {
        text = (text ?? "").replace(/\[\[|\[([^\]]+)\]/g, (match, key: string) => {
            if (match === "[[") return "["
            const cleanKey = key.replace(/\$$/, "")
            const tv = paramValues[key] ?? paramValues[cleanKey]
            return formatDisplayText(tv, dec, resolvedStyle.format?.date_only ?? dateOnly)
        })
    }

    const fmtId = internStyleFormat(doc, resolvedStyle, appearance, dec, resolvedStyle.format?.date_only ?? dateOnly)
    const out: Cell = {
        c: colIndex,
        ...(fmtId ? {format: fmtId} : {}),
        ...(text !== undefined ? {text} : {}),
        ...(value !== undefined ? {value} : {}),
        ...(tCell.col_span && tCell.col_span > 1 ? {col_span: tCell.col_span} : {}),
        ...(tCell.row_span && tCell.row_span > 1 ? {row_span: tCell.row_span} : {}),
        ...(tCell.note ? {note: tCell.note} : {}),
        ...(tCell.hyperlink ? {hyperlink: tCell.hyperlink} : {}),
    }

    const detail = encodeActionDetail(action)
    if (detail) {
        out.details = detail
    } else if (tCell.details !== undefined) {
        out.details = tCell.details
    }
    return out
}

// ---------------------------------------------------------------------------
// Main Composer
// ---------------------------------------------------------------------------

export function skdChartDrawingId$(index: number): string {
    return `skd_chart_${index + 1}`
}

export function composeSpreadsheetDocument$(
    plan: SkdCompiledPlan$,
    stream: readonly SkdStreamItem$[],
    options: SkdComposeOptions$ = {},
): DocumentJson {
    const templates = normalizeTemplatesMap(options.templates)
    for (const binding of plan.templates) {
        if (binding.templateCode == null || templates.has(binding.templateName)) continue
        const entry = templates.get(String(binding.templateCode))
        if (entry) templates.set(binding.templateName, entry)
    }
    if (options.strictTemplateValidation !== false) {
        validateBindingsBeforeEmit(plan, templates)
    }

    const doc = emptyDocument()
    doc.title = options.title ?? plan.reportName ?? plan.reportCode
    doc.view_settings.read_only = true
    doc.view_settings.show_groups = options.enableRowGroups !== false

    const fieldByPath = new Map<string, SkdFieldDescriptor$>()
    for (const f of plan.fields) {
        fieldByPath.set(f.dataPath, f)
        if (f.field !== f.dataPath) fieldByPath.set(f.field, f)
    }

    const getFieldDecimals = (path: string): number | undefined => {
        const override = options.fieldFormats?.[path]
        if (override) {
            const d = extractDecimalsFromFormat(override)
            if (d !== undefined) return d
        }
        const fromField = extractDecimalsFromFormat(fieldByPath.get(path)?.appearance ?? null)
        if (fromField !== undefined) return fromField
        const formula = plan.formulas.find(fm => fm.dataPath === path) as {appearance?: {decimals?: number; numberFormat?: string}} | undefined
        return extractDecimalsFromFormat(formula?.appearance ?? null)
    }

    const getFieldDateOnly = (path: string): boolean | undefined => {
        return options.fieldFormats?.[path]?.dateOnly ?? fieldByPath.get(path)?.appearance?.dateOnly
    }

    const getFieldTitle = (path: string): string => {
        const found = fieldByPath.get(path)
        if (found?.title) return found.title
        const formula = plan.formulas.find(fm => fm.dataPath === path) as {title?: string} | undefined
        if (formula?.title) return formula.title
        const base = path.replace(/\$$/, "").replace(/_/g, " ").trim()
        return base ? base.replace(/\b\w/g, ch => ch.toUpperCase()) : path
    }
    const condRules = options.conditionalAppearance ?? []
    const defaultColW = options.defaultColWidthMm ?? 25
    const enableGroups = options.enableRowGroups !== false

    // Helper: create a grid format set id for a list of column widths
    const makeGridId = (widths: number[]): number => {
        const grid: Grid = {
            default_col_width_mm: defaultColW,
            columns: Object.fromEntries(widths.map((w, i) => [i + 1, w])),
        }
        return intern(doc.column_format_sets, grid)
    }

    // Helper: push a row onto doc.rows (1-indexed)
    const pushRow = (cells: Cell[], gridId: number, format = 0, heightMm = 6.5): Row => {
        const row: Row = {
            r: doc.rows.length + 1,
            height_mm: heightMm,
            column_format_set_id: gridId,
            ...(format ? {format} : {}),
            cells,
        }
        doc.rows.push(row)
        return row
    }

    // Helper: check if stream contains pivot rows
    const hasPivot = stream.some(it => it.kind === "pivot_header" || it.kind === "pivot_row")

    // Determine visible columns for tabular layout
    const headerItem = stream.find(it => it.kind === "header")
    const visibleCols: string[] = (() => {
        if (headerItem?.columns && headerItem.columns.length > 0) return headerItem.columns
        const hiddenSet = new Set(plan.fields.filter(f => f.isHiddenKey).map(f => f.dataPath))
        const firstWithCols = stream.find(it => it.columns && it.columns.length > 0)
        if (firstWithCols?.columns) return firstWithCols.columns.filter(c => !hiddenSet.has(c))
        if (plan.fields.length > 0) return plan.fields.filter(f => !f.isHiddenKey).map(f => f.dataPath)
        const firstWithVals = stream.find(it => it.values && Object.keys(it.values).length > 0)
        return firstWithVals ? Object.keys(firstWithVals.values).filter(k => !hiddenSet.has(k)) : []
    })()

    // Base styles
    const headerStyle: Style = {
        font: {bold: true, size_pt: 9.5},
        back_color: "#f1f5f9",
        border: {all: {style: "thin", color: "#cbd5e1"}},
        v_align: "center",
    }
    const groupStyle: Style = {
        font: {bold: true, size_pt: 9},
        back_color: "#f8fafc",
        border: {bottom: {style: "thin", color: "#e2e8f0"}},
        v_align: "center",
    }
    const detailStyle: Style = {
        font: {size_pt: 9},
        border: {bottom: {style: "thin", color: "#f1f5f9"}},
        v_align: "center",
    }
    const totalStyle: Style = {
        font: {bold: true, size_pt: 9.5},
        back_color: "#e2e8f0",
        border: {top: {style: "medium", color: "#64748b"}, bottom: {style: "double", color: "#64748b"}},
        v_align: "center",
    }
    const bannerStyle: Style = {
        font: {italic: true, size_pt: 8.5},
        text_color: "#475569",
        back_color: "#f8fafc",
    }

    const columnWidth = (col:string) => options.columnWidthsMm?.[col] ??
        (col === "status$" ? 52 : fieldByPath.get(col)?.role?.dimension ? (visibleCols.includes("status$") ? 35 : 32) :
            visibleCols.includes("status$") && ["integer","decimal"].includes(fieldByPath.get(col)?.scalarKind ?? "") ?
                Math.max(21, getFieldTitle(col).length * 2.2) :
            fieldByPath.get(col)?.scalarKind === "timestamp" ? 46 : Math.max(defaultColW, getFieldTitle(col).length * 2.2))
    const baseColWidths = visibleCols.map(columnWidth)

    // Render a full custom template section spanning one or more rows
    const emitTemplateSection = (
        binding: SkdTemplateBindingPlan$,
        item: SkdStreamItem$,
        extraValues?: Record<string, SkdTypedValue$>,
        primaryAction?: SkdCellActionRef$,
        renderedFields?: Set<string>,
    ): boolean => {
        const entry = templates.get(binding.templateName)
        const section: Section | undefined = entry?.template.sections?.[binding.sectionName]
        if (!entry || !section) return false

        const paramValues = resolveSectionParamValues(binding, item, plan, extraValues)
        const secGridId = makeGridId(section.col_widths_mm.length > 0 ? section.col_widths_mm : baseColWidths)

        for (const tRow of section.rows) {
            const cells: Cell[] = []
            for (const tCell of tRow.cells) {
                const paramKey = tCell.parameter?.replace(/\$$/, "")
                const mappedParam = binding.parameters.find(p => p.name === tCell.parameter || p.name === paramKey)
                const source = mappedParam?.expression.trim() ?? tCell.parameter
                if (source) renderedFields?.add(source)
                const fieldKey = mappedParam?.detailsField ?? source ?? paramKey
                const action = (fieldKey ? item.actions?.[fieldKey] : undefined)
                    ?? (mappedParam?.isDetails ? (primaryAction ?? Object.values(item.actions ?? {})[0]) : undefined)
                const appearance = fieldKey ? resolveCellAppearance(item, fieldKey, condRules, plan.parameters) : undefined
                const dec = fieldKey ? getFieldDecimals(fieldKey) : undefined
                const dateOnly = fieldKey ? getFieldDateOnly(fieldKey) : undefined
                cells.push(renderTemplateCell(
                    doc,
                    entry.template,
                    tCell,
                    paramValues,
                    action,
                    appearance,
                    dec,
                    dateOnly,
                    tCell.c,
                ))
            }
            pushRow(cells, secGridId, 0, tRow.height_mm ?? 6.5)
        }
        return true
    }

    // Track row group stack for collapsible `row_groups`
    const groupStack: {start: number; level: number; name: string; afterHeader?: number; footerStart?: number}[] = []
    let headerRowCount = 0

    // Optional Chart items: emit embedded SVG drawing (for Print) + summary data table (for XLSX)
    const chartItems = stream.filter(it => it.kind === "chart" && it.chartData)
    if (chartItems.length > 0) {
        let chartIdx = 0
        for (const ci of chartItems) {
            const chart = ci.chartData!
            // A picture is anchored inside its cell. Give it its own row so it cannot cover the summary.
            const picture = pushRow([{c: 1}], makeGridId([175]), 0, 74)
            const svg = renderChartSvgString$(chart, 760, 320)
            const svgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
            doc.drawings.push({
                id: skdChartDrawingId$(chartIdx++),
                kind: "picture",
                source: svgDataUri,
                anchor: {
                    top_row: picture.r,
                    left_col: 1,
                    width_mm: 175,
                    height_mm: 74,
                },
            })
            // Emit tabular summary below the chart so XLSX export preserves exact numeric values!
            const colWidths = [48, ...chart.series.map(() => 34)]
            const chartGridId = makeGridId(colWidths)
            const titleFmt = internStyleFormat(doc, headerStyle)
            const hdrCells: Cell[] = [
                {c: 1, format: titleFmt, text: getFieldTitle(chart.pointField), value: {kind: "string", raw: getFieldTitle(chart.pointField)}},
                ...chart.series.map((s, si) => ({
                    c: si + 2,
                    format: titleFmt,
                    text: s.label,
                    value: {kind: "string" as const, raw: s.label},
                })),
            ]
            pushRow(hdrCells, chartGridId, 0, 7)
            const datumLookup = new Map(chart.data.map(d => [`${d.seriesKey}\u001e${d.pointKey}`, d]))
            for (const pt of chart.points) {
                const rowCells: Cell[] = [
                    {c: 1, format: internStyleFormat(doc, detailStyle), text: pt.label, value: {kind: "string", raw: pt.label}},
                ]
                chart.series.forEach((s, si) => {
                    const d = datumLookup.get(`${s.key}\u001e${pt.key}`)
                    const tv = d?.value
                    const spVal = typedToSpreadsheetValue(tv)
                    const dec = getFieldDecimals(s.valueField)
                    const fmtId = internStyleFormat(doc, detailStyle, undefined, dec)
                    const cell: Cell = {
                        c: si + 2,
                        ...(fmtId ? {format: fmtId} : {}),
                        text: formatDisplayText(tv, dec),
                        ...(spVal !== undefined ? {value: spVal} : {}),
                    }
                    const act = d ? ci.actions?.[d.actionKey] : undefined
                    const det = encodeActionDetail(act, {field: s.valueField, value: tv})
                    if (det) cell.details = det
                    rowCells.push(cell)
                })
                pushRow(rowCells, chartGridId, 0, 6.5)
            }
        }
    }

    const chartRows = doc.rows.length
    // Optional Pivot table composition path
    const hasNonChart = stream.some(it => it.kind !== "chart")
    if (hasPivot) {
        emitPivotSection()
    } else if (hasNonChart) {
        emitTabularSection()
    }

    // Close any unclosed group ranges gracefully
    while (groupStack.length > 0) {
        const g = groupStack.pop()!
        if (enableGroups && g.start <= doc.rows.length) {
            doc.row_groups.push({
                start: g.start,
                end: doc.rows.length,
                level: Math.min(8, Math.max(1, g.level)),
                name: g.name,
                collapsed: options.collapsedFromLevel !== undefined && g.level >= options.collapsedFromLevel,
                summary_position: "top",
            })
        }
    }

    // Configure freeze & repeat rows
    const freezeTop = options.freezeTopRows ?? (chartRows ? 0 : headerRowCount)
    if (freezeTop > 0) {
        doc.view_settings.fixed_top_rows = freezeTop
    }
    if (options.repeatHeaderRows !== false && headerRowCount > chartRows) {
        doc.page_settings.repeat_rows = {from: chartRows + 1, to: headerRowCount}
    }

    return doc

    // -----------------------------------------------------------------------
    // Tabular Section Emitter (header, groups, details, overall total)
    // -----------------------------------------------------------------------
    function emitTabularSection(): void {
        // Field template bindings can reference either a column directly or its alias
        const activeCols = [...visibleCols]
        const colFieldBindings = new Map<string, {binding: SkdTemplateBindingPlan$; entry: ResolvedTemplateEntry$; section: Section}>()
        for (const col of activeCols) {
            const fb = findFieldBinding(plan.templates, col)
            if (fb) {
                const entry = templates.get(fb.templateName)
                const sec = entry?.template.sections?.[fb.sectionName]
                if (entry && sec && sec.rows.length > 0) {
                    colFieldBindings.set(col, {binding: fb, entry, section: sec})
                }
            }
        }

        // Compute total grid column count & widths (field template with >1 cell expands width neatly)
        const colOffsets: number[] = []
        const effectiveWidths: number[] = []
        let nextCol = 1
        for (const col of activeCols) {
            colOffsets.push(nextCol)
            const fbInfo = colFieldBindings.get(col)
            if (fbInfo && fbInfo.section.col_widths_mm.length > 0) {
                const wList = fbInfo.section.col_widths_mm
                effectiveWidths.push(...wList)
                nextCol += wList.length
            } else {
                effectiveWidths.push(columnWidth(col))
                nextCol += 1
            }
        }
        const totalCols = effectiveWidths.length
        const tableGridId = makeGridId(effectiveWidths)

        const tableCells = (
            item: SkdStreamItem$,
            baseStyle: Style,
            isHeader = false,
            fallbackLabel?: string,
            only?: ReadonlySet<string>,
        ): Cell[] => {
            const cells: Cell[] = []
            for (let i = 0; i < activeCols.length; i++) {
                const col = activeCols[i]
                if (only && !only.has(col)) continue
                const startC = colOffsets[i]
                const fbInfo = colFieldBindings.get(col)

                if (isHeader) {
                    const fmtId = internStyleFormat(doc, baseStyle)
                    const headerDetail: Detail = {
                        skd_header$: true,
                        field$: col,
                        title$: getFieldTitle(col),
                    }
                    if (fbInfo && fbInfo.section.col_widths_mm.length > 1) {
                        // Put column title in first cell and custom label(s) if template row defines text
                        const span = fbInfo.section.col_widths_mm.length
                        cells.push({
                            c: startC,
                            format: fmtId,
                            text: getFieldTitle(col),
                            value: {kind: "string", raw: getFieldTitle(col)},
                            col_span: span,
                            details: headerDetail,
                        })
                    } else {
                        cells.push({
                            c: startC,
                            format: fmtId,
                            text: getFieldTitle(col),
                            value: {kind: "string", raw: getFieldTitle(col)},
                            details: headerDetail,
                        })
                    }
                    continue
                }

                // If a field template binds this column, expand its cells inline while preserving neighbors!
                if (fbInfo && item.kind !== "header" && item.kind !== "filter_banner" && col in item.values) {
                    const {binding, entry, section} = fbInfo
                    const paramValues = resolveSectionParamValues(binding, item, plan)
                    const tRow = section.rows[0]
                    for (const tCell of tRow.cells) {
                        const paramKey = tCell.parameter?.replace(/\$$/, "")
                        const mappedParam = binding.parameters.find(p => p.name === tCell.parameter || p.name === paramKey)
                        const fieldKey = mappedParam?.detailsField ?? paramKey ?? col
                        const action = item.actions?.[fieldKey] ?? item.actions?.[col] ?? item.actions?._row
                        const appearance = resolveCellAppearance(item, col, condRules, plan.parameters)
                        cells.push(renderTemplateCell(
                            doc,
                            entry.template,
                            tCell,
                            paramValues,
                            tCell.parameter ? action : undefined,
                            appearance,
                            getFieldDecimals(col),
                            getFieldDateOnly(col),
                            startC + tCell.c - 1,
                        ))
                    }
                    continue
                }

                let tv = item.values[col]
                if (isNullTyped(tv) && i === 0 && fallbackLabel !== undefined) {
                    tv = {kind: "string", raw: fallbackLabel}
                }
                const appearance = resolveCellAppearance(item, col, condRules, plan.parameters)
                const dec = extractDecimalsFromFormat(appearance) ?? getFieldDecimals(col)
                const dateOnly = getFieldDateOnly(col)
                const spVal = typedToSpreadsheetValue(tv)
                const text = formatDisplayText(tv, dec, dateOnly)
                const fmtId = internStyleFormat(doc, {
                    ...baseStyle,
                    ...(i === 0 && item.level > 1 && item.kind === "group_header" ? {indent: item.level - 1} : {}),
                }, appearance, dec, dateOnly)
                const action = isNullTyped(tv) ? undefined : item.actions?.[col] ?? item.actions?._row
                const cell: Cell = {
                    c: startC,
                    ...(fmtId ? {format: fmtId} : {}),
                    text,
                    ...(spVal !== undefined ? {value: spVal} : {}),
                }
                const detail = encodeActionDetail(
                    action,
                    item.kind !== "total" ? {field: col, value: tv} : {field: col},
                )
                if (detail) cell.details = detail
                cells.push(cell)
            }
            return cells
        }
        const emitAutoRow = (item: SkdStreamItem$, style: Style, header = false, label?: string) =>
            pushRow(tableCells(item, style, header, label), tableGridId)

        // Keep custom sections intact. Render only unbound resources next
        // to the section, outside the group's collapsible detail range.
        const emitBoundTotals = (
            binding: SkdTemplateBindingPlan$ | undefined,
            item: SkdStreamItem$,
            style: Style,
        ): boolean => {
            const rendered = new Set<string>()
            if (!binding || !emitTemplateSection(binding, item, undefined, undefined, rendered)) return false
            const missing = new Set(plan.formulas.map(f => f.dataPath).filter(key =>
                key in item.values && !item.groupFields.includes(key) && !rendered.has(key)))
            if (!missing.size) return true

            const cells = tableCells(item, style, false, undefined, missing)
            if (!cells.length) return true
            const section = templates.get(binding.templateName)?.template.sections?.[binding.sectionName]
            const widths = section?.col_widths_mm ?? []
            const row = doc.rows.at(-1)
            const sum = (a: number, b: number) => a + b
            const offset = Math.min(...cells.map(c => c.c)) - 1
            const gap = effectiveWidths.slice(0, offset).reduce(sum, 0) - widths.reduce(sum, 0)
            // Extend single-line sections when the unbound columns fit to
            // their right. Allow for subpixel rounding of millimetre widths.
            const pixel = 25.4 / 96
            if (row && section?.rows.length === 1 && widths.length && gap >= -pixel &&
                row.cells.every(c => c.c + (c.col_span ?? 1) - 1 <= widths.length && (c.row_span ?? 1) === 1)) {
                const prefix = gap > pixel ? [...widths, gap] : widths
                const tail = effectiveWidths.slice(offset)
                if (gap <= pixel) tail[0] += gap
                row.column_format_set_id = makeGridId([...prefix, ...tail])
                for (const cell of cells) row.cells.push({...cell, c: cell.c - offset + prefix.length})
            } else {
                pushRow(cells, tableGridId)
            }
            return true
        }

        for (const item of stream) {
            if (item.kind === "header") {
                emitAutoRow(item, headerStyle, true)
                headerRowCount = doc.rows.length
                continue
            }

            if (item.kind === "filter_banner") {
                if (options.showFilterBanner === false) continue
                const fmtId = internStyleFormat(doc, bannerStyle)
                const text = `Filters: ${plan.filterScopes.map(fs => fs.reason || fs.placement).join("; ")}`
                pushRow([{c: 1, format: fmtId, text, col_span: Math.max(1, totalCols)}], tableGridId, 0, 5.5)
                continue
            }

            if (item.kind === "group_open") {
                const label=item.groupFields.map(f=>formatDisplayText(item.rowKey?.[f] ?? item.values[f])).filter(Boolean).join(" / ")
                groupStack.push({start: doc.rows.length + 1, level:item.level, name:[getFieldTitle(item.nodeName),label].filter(Boolean).join(" · ")})
                continue
            }

            if (item.kind === "group_close") {
                const opened = groupStack.pop()
                if (opened && enableGroups) {
                    const start = opened.footerStart ? opened.start : opened.afterHeader ?? opened.start
                    const end = opened.footerStart ? opened.footerStart - 1 : doc.rows.length
                    if (start <= end) {
                        doc.row_groups.push({
                            start,
                            end,
                            level: Math.min(8, Math.max(1, opened.level)),
                            name: opened.name,
                            collapsed: options.collapsedFromLevel !== undefined && opened.level >= options.collapsedFromLevel,
                            summary_position: opened.footerStart ? "bottom" : "top",
                        })
                    }
                }
                continue
            }

            if (item.kind === "group_header") {
                const top = groupStack[groupStack.length - 1]
                const binding = findGroupBinding(plan.templates, "header", item.nodeName, item.groupFields)
                if (!emitBoundTotals(binding, item, groupStyle)) emitAutoRow(item, groupStyle)
                if (top) top.afterHeader = doc.rows.length + 1
                continue
            }

            if (item.kind === "group_footer") {
                const top = groupStack[groupStack.length - 1]
                if (top) top.footerStart = doc.rows.length + 1
                const binding = findGroupBinding(plan.templates, "footer", item.nodeName, item.groupFields)
                if (emitBoundTotals(binding, item, groupStyle)) continue
                const label = item.groupFields.map(f => formatDisplayText(item.rowKey?.[f] ?? item.values[f])).filter(Boolean).join(" / ")
                emitAutoRow(item, groupStyle, false, label ? `${label} Total` : "Subtotal")
                continue
            }

            if (item.kind === "detail") {
                emitAutoRow(item, detailStyle, false)
                continue
            }

            if (item.kind === "total") {
                const binding = findGroupBinding(plan.templates, "overall_footer", item.nodeName, [])
                if (emitBoundTotals(binding, item, totalStyle)) continue
                emitAutoRow(item, totalStyle, false, "Grand Total")
                continue
            }
        }
    }

    // -----------------------------------------------------------------------
    // 2D Pivot Table Section Emitter (`kind: "pivot_header" | "pivot_row"`)
    // Preserves empty intersections (e.g. B/Y) and supports `total_fields`/`cross`!
    // -----------------------------------------------------------------------
    function emitPivotSection(): void {
        const pivotItems = stream.filter(it => it.kind === "pivot_row" && it.axis === "both")
        const rowTotals = stream.filter(it => it.kind === "pivot_row" && it.axis === "row")
        const colTotals = stream.filter(it => it.kind === "pivot_row" && it.axis === "column")
        const headerItems = stream.filter(it => it.kind === "pivot_header")
        const totalItem = stream.find(it => it.kind === "total")

        // Normalize keys whether server sends SkdTypedValue$ or legacy raw scalars
        const normalizeKeyObj = (obj: Record<string, unknown> | null | undefined): Record<string, SkdTypedValue$> => {
            if (!obj || typeof obj !== "object") return {}
            const out: Record<string, SkdTypedValue$> = {}
            for (const [k, v] of Object.entries(obj)) {
                if (v && typeof v === "object" && "kind" in v && "raw" in v) {
                    out[k] = v as SkdTypedValue$
                } else if (v === null || v === undefined) {
                    out[k] = typedNull$()
                } else if (typeof v === "number") {
                    out[k] = {kind: "decimal", raw: String(v)}
                } else if (typeof v === "boolean") {
                    out[k] = {kind: "boolean", raw: v}
                } else {
                    out[k] = {kind: "string", raw: String(v)}
                }
            }
            return out
        }

        const serializeKey = (obj: Record<string, unknown> | null | undefined): string => {
            const norm = normalizeKeyObj(obj)
            return Object.keys(norm).sort().map(k => `${k}=${String(norm[k]?.raw ?? "")}`).join("|")
        }
        const labelKey = (obj: Record<string, unknown> | null | undefined): string => {
            const norm = normalizeKeyObj(obj)
            return Object.values(norm).map(v => formatDisplayText(v)).join(" / ")
        }

        // Collect unique ordered row keys & column keys
        const rowKeysList: {key: string; data: Record<string, SkdTypedValue$>}[] = []
        const colKeysList: {key: string; data: Record<string, SkdTypedValue$>}[] = []
        const seenRows = new Set<string>()
        const seenCols = new Set<string>()
        const cellMap = new Map<string, SkdStreamItem$>()
        const rowTotalMap = new Map<string, SkdStreamItem$>()
        const colTotalMap = new Map<string, SkdStreamItem$>()

        for (const hi of headerItems) {
            const norm = normalizeKeyObj(hi.colKey)
            const ck = serializeKey(norm)
            if (ck && !seenCols.has(ck)) {
                seenCols.add(ck)
                colKeysList.push({key: ck, data: norm})
            }
        }
        for (const pi of pivotItems) {
            const nr = normalizeKeyObj(pi.rowKey)
            const nc = normalizeKeyObj(pi.colKey)
            const rk = serializeKey(nr)
            const ck = serializeKey(nc)
            if (rk && !seenRows.has(rk)) {
                seenRows.add(rk)
                rowKeysList.push({key: rk, data: nr})
            }
            if (ck && !seenCols.has(ck)) {
                seenCols.add(ck)
                colKeysList.push({key: ck, data: nc})
            }
            cellMap.set(`${rk}\u001e${ck}`, pi)
        }
        for (const rt of rowTotals) {
            rowTotalMap.set(serializeKey(rt.rowKey), rt)
        }
        for (const ct of colTotals) {
            colTotalMap.set(serializeKey(ct.colKey), ct)
        }

        const sampleItem = pivotItems[0]
        const rowFieldNames = Object.keys(normalizeKeyObj(sampleItem?.rowKey))
        const colFieldNames = Object.keys(normalizeKeyObj(sampleItem?.colKey))
        const axisFieldSet = new Set([...rowFieldNames, ...colFieldNames])

        // Identify ALL active resource columns (preserve formula order, never drop secondary resources!)
        const resourceFields = (() => {
            const fromFormulas = plan.formulas.map(f => f.dataPath).filter(k => !axisFieldSet.has(k))
            if (fromFormulas.length > 0) return fromFormulas
            const fromValues = Object.keys(sampleItem?.values ?? {}).filter(k => !axisFieldSet.has(k))
            if (fromValues.length > 0) return fromValues
            return plan.fields.filter(f => !f.isHiddenKey && (f.scalarKind === "decimal" || f.scalarKind === "integer")).map(f => f.dataPath)
        })()
        const primaryRes = resourceFields[0] ?? "amount$"
        const multiRes = resourceFields.length > 1
        const showRowTotalCol = rowTotals.length > 0 || Boolean(totalItem)

        // Check if a `total_fields` / `cross` template binding applies
        const crossBinding = findCrossBinding(plan.templates, sampleItem?.nodeName, rowFieldNames, colFieldNames)
            ?? findCrossBinding(plan.templates, sampleItem?.nodeName, colFieldNames, rowFieldNames)
        const crossEntry = crossBinding ? templates.get(crossBinding.templateName) : undefined
        const crossSection = crossBinding ? crossEntry?.template.sections?.[crossBinding.sectionName] : undefined
        const crossCellsPerCol = crossSection && crossSection.rows.length > 0
            ? Math.max(
                1,
                crossSection.col_widths_mm.length,
                ...crossSection.rows[0].cells.map(tc => tc.c + (tc.col_span ?? 1) - 1),
            )
            : Math.max(1, resourceFields.length)
        const crossWidths = crossSection && crossSection.col_widths_mm.length > 0
            ? crossSection.col_widths_mm
            : Array.from({length: crossCellsPerCol}, () => defaultColW)

        const axisLabel = `${rowFieldNames.map(getFieldTitle).join(" / ") || "Row"} \\ ${colFieldNames.map(getFieldTitle).join(" / ") || "Column"}`
        const pivotWidths = [
            Math.max(52, axisLabel.length * 2.5),
            ...colKeysList.flatMap(() => crossWidths),
            ...(showRowTotalCol ? resourceFields.map(() => defaultColW) : []),
        ]
        const pivotGridId = makeGridId(pivotWidths)
        const resourceCells = (item: SkdStreamItem$ | undefined, style: Style, start: number, useTemplatePositions = false): Cell[] =>
            resourceFields.map((field, index) => {
                const tv = item?.values[field]
                const appearance = item ? resolveCellAppearance(item, field, condRules, plan.parameters) : undefined
                const dec = extractDecimalsFromFormat(appearance) ?? getFieldDecimals(field)
                const value = typedToSpreadsheetValue(tv)
                const detail = encodeActionDetail(item?.actions?.[field] ?? item?.actions?._row)
                const param = crossBinding?.parameters.find(p => (p.detailsField ?? p.expression) === field)
                const templateColumn = param && crossSection?.rows[0]?.cells.find(tc => tc.parameter === param.name)?.c
                return {
                    c: start + (useTemplatePositions && templateColumn ? templateColumn - 1 : index),
                    format: internStyleFormat(doc, style, appearance, dec),
                    text: formatDisplayText(tv, dec),
                    ...(value !== undefined ? {value} : {}),
                    ...(detail ? {details: detail} : {}),
                }
            })

        // Header row
        const hdrFmt = internStyleFormat(doc, headerStyle)
        const hdrCells: Cell[] = [{c: 1, format: hdrFmt, text: axisLabel}]
        colKeysList.forEach((ck, i) => {
            const startC = 2 + i * crossCellsPerCol
            hdrCells.push({
                c: startC,
                format: hdrFmt,
                text: labelKey(ck.data),
                value: {kind: "string", raw: labelKey(ck.data)},
                ...(crossCellsPerCol > 1 ? {col_span: crossCellsPerCol} : {}),
            })
        })
        if (showRowTotalCol) {
            const totColC = 2 + colKeysList.length * crossCellsPerCol
            hdrCells.push({
                c: totColC,
                format: hdrFmt,
                text: "Total",
                ...(multiRes ? {col_span:resourceFields.length} : {}),
                value: {kind: "string", raw: "Total"},
            })
        }
        pushRow(hdrCells, pivotGridId)
        if (multiRes) {
            const captions: Cell[] = [{c:1, text:rowFieldNames.map(getFieldTitle).join(" / "),format:hdrFmt}]
            for (let i = 0; i < colKeysList.length + Number(showRowTotalCol); i++) {
                const start = 2 + i * crossCellsPerCol
                for (const [idx, field] of resourceFields.entries()) {
                    const param = crossBinding?.parameters.find(p => (p.detailsField ?? p.expression) === field)
                    const pos = param && crossSection?.rows[0]?.cells.find(tc => tc.parameter === param.name)?.c
                    captions.push({c:start + (i < colKeysList.length && pos ? pos-1 : idx), text:getFieldTitle(field), format:hdrFmt})
                }
            }
            pushRow(captions,pivotGridId)
        }
        headerRowCount = doc.rows.length

        // Data rows
        for (const rk of rowKeysList) {
            const cells: Cell[] = []
            const rowHdrFmt = internStyleFormat(doc, groupStyle)
            cells.push({
                c: 1,
                format: rowHdrFmt,
                text: labelKey(rk.data),
                value: {kind: "string", raw: labelKey(rk.data)},
            })
            colKeysList.forEach((ck, ci) => {
                const item = cellMap.get(`${rk.key}\u001e${ck.key}`)
                const startC = 2 + ci * crossCellsPerCol
                if (crossBinding && crossEntry && crossSection && crossSection.rows.length > 0) {
                    const effectiveItem: SkdStreamItem$ = item ?? {
                        seq: 0,
                        kind: "pivot_row",
                        level: 1,
                        nodeName: "Pivot",
                        groupFields: [...rowFieldNames, ...colFieldNames],
                        axis: "both",
                        rowKey: rk.data,
                        colKey: ck.data,
                        values: Object.fromEntries(resourceFields.map(rf => [rf, typedNull$()])),
                    }
                    const paramValues = resolveSectionParamValues(crossBinding, effectiveItem, plan)
                    for (const tCell of crossSection.rows[0].cells) {
                        const paramKey = tCell.parameter?.replace(/\$$/, "")
                        const mappedParam = crossBinding.parameters.find(p => p.name === tCell.parameter || p.name === paramKey)
                        const fieldKey = mappedParam?.detailsField ?? paramKey ?? primaryRes
                        const action = (fieldKey ? effectiveItem.actions?.[fieldKey] : undefined)
                            ?? (tCell.details_parameter ? (effectiveItem.actions?.[primaryRes] ?? effectiveItem.actions?._row) : undefined)
                        const appearance = resolveCellAppearance(effectiveItem, fieldKey, condRules, plan.parameters)
                        cells.push(renderTemplateCell(
                            doc,
                            crossEntry.template,
                            tCell,
                            paramValues,
                            action,
                            appearance,
                            getFieldDecimals(fieldKey),
                            getFieldDateOnly(fieldKey),
                            startC + tCell.c - 1,
                        ))
                    }
                    return
                }
                cells.push(...resourceCells(item, detailStyle, startC))
            })
            if (showRowTotalCol) {
                const totColC = 2 + colKeysList.length * crossCellsPerCol
                const rt = rowTotalMap.get(rk.key)
                cells.push(...resourceCells(rt, groupStyle, totColC))
            }
            pushRow(cells, pivotGridId)
        }

        // Column totals + Grand Total row
        if (totalItem || colTotals.length > 0) {
            if (totalItem) {
                const overallBinding = findGroupBinding(plan.templates, "overall_footer", totalItem.nodeName, [])
                if (overallBinding && emitTemplateSection(overallBinding, totalItem)) return
            }
            const totFmt = internStyleFormat(doc, totalStyle)
            const cells: Cell[] = [{c: 1, format: totFmt, text: "Grand Total"}]
            colKeysList.forEach((ck, ci) => {
                const startC = 2 + ci * crossCellsPerCol
                const ct = colTotalMap.get(ck.key)
                cells.push(...resourceCells(ct, totalStyle, startC, true))
            })
            if (showRowTotalCol) {
                const totColC = 2 + colKeysList.length * crossCellsPerCol
                cells.push(...resourceCells(totalItem, totalStyle, totColC))
            }
            pushRow(cells, pivotGridId)
        }
    }
}
