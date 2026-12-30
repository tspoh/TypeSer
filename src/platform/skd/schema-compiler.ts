/**
 * Single Canonical SKD Report Schema Normalizer & Publication Compiler (SKDN-01).
 *
 * Pure TypeScript under src/platform/skd/ (ZERO imports from src/platform/configurator/).
 * Shared by:
 *   - save-to-pg.ts (compiles authored report schemas into PG a_skd_report_map rows)
 *   - root-layout.tsx & skd-report-editor.tsx (normalizes authored schemas without loss)
 *   - app-manager.tsx (reads presentation metadata and attached templates)
 *
 * Uses the real parseSkdExpression$, analyzeAndRewriteQuery$, and compileSkdPlan$
 * so published variants run the exact rewritten SQL, dependencies, ASTs, and bindings.
 */
import {keyNames$} from "src/platform/core/key-names"
import {queryLanguageEnumToString$, stateEnumToString$ as normalizeState$, viewModeEnumToString$ as normalizeViewMode$} from "./settings-composer"
import {STORE_PATH} from "src/platform/core/constants"
import {parseSkdExpression$, extractExpressionFields$} from "./expression"
import {
    compileSkdPlan$,
    type SkdFormulaInput$,
    type SkdSchemaInput$,
    type SkdSettingsInput$,
    type SkdStructureNodeInput$,
    type SkdTemplateDef$,
    type SkdVariantInput$,
} from "./plan-compiler"
import type {
    SkdCalculatedFieldDto$,
    SkdChartConfig$,
    SkdCompiledPlan$,
    SkdComparisonOp$,
    SkdDataSetLink$,
    SkdDataSetNode$,
    SkdDiagnostic$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdGroupType$,
    SkdHierarchyParentEntry$,
    SkdReportSchemaBalanceConfigDto$,
    SkdReportSchemaDto$,
    SkdReportSchemaParameterDto$,
    SkdReportSchemaResourceDto$,
    SkdReportSchemaVariantDto$,
    SkdReportSchemaVariantSettingsDto$,
    SkdScalarKind$,
    SkdSettingsViewMode$,
    SkdStructureNodePlan$,
    SkdTemplateBindingPlan$,
    SkdTypedValue$,
} from "./types"

function resolveParamEffectiveViewMode$(viewMode: SkdSettingsViewMode$ | undefined, useRestriction?: boolean): "quick_access" | "normal" | "inaccessible" {
    if (useRestriction === true || viewMode === "inaccessible") return "inaccessible"
    if (viewMode === "normal") return "normal"
    return "quick_access"
}

function isQSchemaLike$(raw: unknown): raw is Record<PropertyKey, unknown> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false
    const rec = raw as Record<PropertyKey, unknown>
    const store = rec[STORE_PATH] as Record<PropertyKey, unknown> | undefined
    return Boolean((store && keyNames$.data_sets$ in store) || keyNames$.data_sets$ in rec)
}

function qSchemaLikeToReportDto$(
    schema: Record<PropertyKey, unknown>,
    reportCode: string,
    reportName?: string,
): Record<string, unknown> {
    const out: Record<string, unknown> = {reportCode, ...(reportName ? {reportName} : {})}
    const fields: Record<string, unknown>[] = []
    let queryText = ""
    let queryLanguage: "sql" | "onec" = "sql"
    const store = (schema[STORE_PATH] ?? schema) as Record<string, any>
    const dataSets = store?.data_sets$
    if (dataSets && typeof dataSets.iterate === "function") {
        for (const row of dataSets.iterate(true)) {
            const dsQuery = row?.query$ ?? row?.[STORE_PATH]?.query$
            if (!dsQuery) continue
            if (typeof dsQuery.query$ === "string" && dsQuery.query$.trim()) queryText = dsQuery.query$
            queryLanguage = queryLanguageEnumToString$(dsQuery.query_language$)
            if (dsQuery.fields$ && typeof dsQuery.fields$.iterate === "function") {
                let ord = 1
                for (const fRow of dsQuery.fields$.iterate(true)) {
                    const f = fRow?.field$ ?? fRow?.[STORE_PATH]?.field$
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
                                ...(Number(role.period_number$) > 0 ? {periodNumber: Number(role.period_number$)} : {}),
                                ...(role.balance_group_name$ ? {balanceGroup: String(role.balance_group_name$)} : {}),
                            },
                        } : {}),
                    })
                }
            }
        }
    }
    const parameters: Record<string, unknown>[] = []
    const paramsTbl = store?.parameters$
    if (paramsTbl && Symbol.iterator in Object(paramsTbl)) {
        let pid = 1
        for (const pRow of paramsTbl as Iterable<any>) {
            const name = String(pRow?.name$ ?? "")
            if (!name) continue
            parameters.push({
                paramId: pid++,
                name,
                title: String(pRow?.title$ || name),
                scalarKind: "string",
                required: false,
                useRestriction: pRow?.use_restriction$ === true,
                ...(typeof pRow?.expression$ === "string" && pRow.expression$ ? {expression: pRow.expression$} : {}),
                ...(typeof pRow?.functional_options_parameter$ === "string" && pRow.functional_options_parameter$.trim()
                    ? {functionalOptionsParameter: pRow.functional_options_parameter$.trim()}
                    : {}),
                availableAsField: pRow?.available_as_field$ === true,
            })
        }
    }
    if (queryText) out.queryText = queryText
    out.queryLanguage = queryLanguage
    if (fields.length) out.fields = fields
    if (parameters.length) out.parameters = parameters
    return out
}

export interface SkdCompiledVariantPayload$ {
    name: string
    presentation?: string
    queryLanguage: "sql" | "onec"
    paramArity: 1 | 2
    compiledSql: string
    groupFields: string[]
    groupTypes?: Record<string, SkdGroupType$>
    hierarchyParents?: Record<string, Record<string, SkdHierarchyParentEntry$>>
    hierarchyParentFields?: Record<string, string>
    pivot: { rowField: string; colField: string } | null
    chartConfig?: SkdChartConfig$ | null
    detailMode: "records" | "aggregated"
    includeDetails: boolean
    recordKeyFields: string[]
    hiddenFields: string[]
    /** Optional per-variant projected field paths when variant overrides queryText (SKAZ-02). */
    availableFields?: string[]
    selection: string[]
    order: { field: string; dir: "asc" | "desc" }[]
    filter: SkdFilterExpr$[]
    groupFilters: { groupField: string; field: string; op: SkdComparisonOp$; value?: unknown; use?: boolean }[]
    totalsPlacement: "begin" | "end" | "none"
    structure: SkdStructureNodePlan$[]
    resources: { name: string; dataPath: string; title: string; expression: string; ast: unknown; formulas: SkdCompiledPlan$["formulas"]; appearance?: SkdFieldDescriptor$["appearance"] }[]
    appearance: unknown[]
    templateBindings: SkdTemplateBindingPlan$[]
    balanceConfig: SkdReportSchemaBalanceConfigDto$ | null
    dataSets?: SkdDataSetNode$[]
    dataSetLinks?: SkdDataSetLink$[]
    parameters: Record<string, SkdTypedValue$>
    diagnostics: SkdDiagnostic$[]
    joins: { id: string; leftAlias: string; rightAlias: string; joinType: string; pruned: boolean; pruneReason?: string }[]
    filterScopes: { placement: string; reason: string; groupFieldPath?: string | null }[]
}

export type SkdCompileQueryResult$ = string | { sql: string; movementSourceSql?: string }

export interface SkdPublishedReportPayload$ {
    report_code: string
    report_name: string
    query_sql: string
    public_fields: SkdFieldDescriptor$[]
    parameters: SkdReportSchemaParameterDto$[]
    fixed_settings: SkdReportSchemaDto$["fixedSettings"]
    templates: SkdTemplateBindingPlan$[]
    template_defs: SkdReportSchemaDto$["templates"]
    row_limit: number
    ttl_seconds: number
    enabled: boolean
    variants: SkdCompiledVariantPayload$[]
    default_settings: SkdCompiledVariantPayload$ | Record<string, unknown>
    hidden_fields: string[]
    schema_hash: string
}

const VALID_SCALARS = new Set<SkdScalarKind$>([
    "decimal", "integer", "string", "boolean", "date", "timestamp", "standard_period", "ref", "null",
])

function toScalarKind(raw: unknown): SkdScalarKind$ {
    const s = String(raw ?? "string").toLowerCase()
    if (VALID_SCALARS.has(s as SkdScalarKind$)) return s as SkdScalarKind$
    if (s.includes("standard_period") || s.includes("standardperiod")) return "standard_period"
    if (s.includes("num") || s.includes("dec") || s.includes("qty") || s.includes("amt")) return "decimal"
    if (s.includes("int")) return "integer"
    if (s.includes("bool")) return "boolean"
    if (s.includes("timestamp") || s.includes("datetime")) return "timestamp"
    if (s.includes("date")) return "date"
    if (s.includes("ref") || s.includes("uuid")) return "ref"
    return "string"
}

export function normalizeReportFieldName$(raw: string): string {
    const trimmed = String(raw ?? "").trim()
    if (!trimmed) return trimmed
    return trimmed
}

/**
 * Normalizes a metadata field identifier per agent.md §7.10 (appending `$` if omitted
 * for lowercase snake_case metadata names). Leaves already-suffixed names, dotted paths,
 * and uppercase/expression identifiers untouched.
 */
export function ensureDollarSuffix$(raw: string): string {
    const s = String(raw ?? "").trim()
    if (!s || s.endsWith("$") || s.includes(".") || s.includes("(")) return s
    if (/^[a-z][a-z0-9_]*$/.test(s)) return `${s}$`
    return s
}

function humanTitle(fieldName: string): string {
    const base = fieldName.replace(/\$$/, "").replace(/_/g, " ").trim()
    if (!base) return fieldName
    return base.replace(/\b\w/g, ch => ch.toUpperCase())
}

function normalizeAstToExpression(ast: unknown): string {
    if (!ast || typeof ast !== "object") return ""
    const node = ast as Record<string, unknown>
    if (node.kind === "agg" && typeof node.fn === "string") {
        const arg = normalizeAstToExpression(node.arg)
        const fnName = node.fn.charAt(0).toUpperCase() + node.fn.slice(1).toLowerCase()
        return `${fnName}(${node.distinct ? "Distinct " : ""}${arg})`
    }
    if (node.kind === "field" && typeof node.path === "string") return node.path
    if (node.kind === "binary" && typeof node.op === "string") {
        return `(${normalizeAstToExpression(node.left)} ${node.op} ${normalizeAstToExpression(node.right)})`
    }
    if (node.kind === "const") return String(node.raw ?? "0")
    return ""
}

function computeSchemaHash(payload: unknown): string {
    const text = JSON.stringify(payload)
    let h1 = 0x811c9dc5
    let h2 = 0x01000193
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        h1 ^= c
        h1 = Math.imul(h1, 0x01000193)
        h2 ^= c ^ (i & 0xff)
        h2 = Math.imul(h2, 0x85ebca6b)
    }
    return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")
}

function normalizeFields(rawFields: unknown, hiddenSet: Set<string>): SkdFieldDescriptor$[] {
    if (!Array.isArray(rawFields)) return []
    return rawFields.map((item: unknown, idx: number) => {
        const f = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
        const rawField = String(f.field ?? f.path ?? f.dataPath ?? `field_${idx + 1}`)
        const rawDataPath = String(f.dataPath ?? f.path ?? rawField)
        const scalarKind = toScalarKind(f.scalarKind ?? f.kind ?? f.valueType)
        const isHidden = Boolean(f.isHiddenKey) || hiddenSet.has(rawField) || hiddenSet.has(rawDataPath)
        const logicalId = Number.isFinite(Number(f.logicalId ?? f.logical_id)) && Number(f.logicalId ?? f.logical_id) > 0
            ? Number(f.logicalId ?? f.logical_id)
            : idx + 1
        const rawPathIds = f.pathIds ?? f.path_ids
        const pathIds = Array.isArray(rawPathIds)
            ? rawPathIds.map(Number).filter(n => Number.isSafeInteger(n) && n !== 0)
            : [logicalId]
        return {
            logicalId,
            pathIds: pathIds.length > 0 ? pathIds : [logicalId],
            field: rawField,
            dataPath: rawDataPath,
            title: String(f.title ?? humanTitle(rawDataPath)),
            valueType: String(f.valueType ?? f.kind ?? scalarKind),
            scalarKind,
            ordinal: Number.isFinite(Number(f.ordinal)) && Number(f.ordinal) > 0 ? Number(f.ordinal) : idx + 1,
            ...(typeof f.scale === "number" ? { scale: f.scale } : {}),
            ...(typeof f.precision === "number" ? { precision: f.precision } : {}),
            origin: (f.origin && typeof f.origin === "object") ? f.origin as SkdFieldDescriptor$["origin"] : null,
            ...(typeof f.valueTypeId === "number" ? { valueTypeId: f.valueTypeId } : {}),
            ...(typeof f.valueTypeHexId === "string" ? { valueTypeHexId: f.valueTypeHexId } : {}),
            ...(typeof f.valueRole === "string" ? { valueRole: f.valueRole } : {}),
            ...(f.isUnion === true ? { isUnion: true } : {}),
            ...(f.isEmbedded === true ? { isEmbedded: true } : {}),
            role: (f.role && typeof f.role === "object") ? f.role as SkdFieldDescriptor$["role"] : null,
            ...(f.isCalculated === true ? { isCalculated: true } : {}),
            ...(typeof f.calcExpression === "string" ? { calcExpression: f.calcExpression } : {}),
            ...(f.calcAst ? { calcAst: f.calcAst } : {}),
            ...(isHidden ? { isHiddenKey: true } : {}),
            ...(typeof f.folder === "string" || f.folder === null ? { folder: f.folder as string | null } : {}),
            ...(f.appearance && typeof f.appearance === "object" ? { appearance: f.appearance as SkdFieldDescriptor$["appearance"] } : {}),
            ...(f.restrictions && typeof f.restrictions === "object" ? { restrictions: f.restrictions as SkdFieldDescriptor$["restrictions"] } : {}),
            ...(Array.isArray(f.functionalOptions) ? { functionalOptions: f.functionalOptions.map(String).filter(Boolean) } : {}),
        }
    })
}

function normalizeParameters(rawParams: unknown): SkdReportSchemaParameterDto$[] {
    if (!Array.isArray(rawParams)) return []
    return rawParams.map((item: unknown, idx: number) => {
        const p = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
        const scalarKind = toScalarKind(p.scalarKind ?? p.kind ?? p.domain ?? p.typeName)
        const name = String(p.name ?? "")
        const paramId = Number.isSafeInteger(Number(p.paramId ?? p.param_id)) && Number(p.paramId ?? p.param_id) > 0
            ? Number(p.paramId ?? p.param_id)
            : idx + 1
        const viewMode = p.viewMode !== undefined || p.view_mode !== undefined
            ? normalizeViewMode$(p.viewMode ?? p.view_mode)
            : undefined
        const state = p.state !== undefined ? normalizeState$(p.state) : undefined
        const userSettingId = typeof (p.userSettingId ?? p.user_setting_id) === "string"
            ? String(p.userSettingId ?? p.user_setting_id)
            : undefined
        const userSettingPresentation = typeof (p.userSettingPresentation ?? p.user_setting_presentation) === "string"
            ? String(p.userSettingPresentation ?? p.user_setting_presentation)
            : undefined
        return {
            paramId,
            name,
            title: String(p.title ?? humanTitle(name)),
            scalarKind,
            ...(typeof p.valueType === "string" ? { valueType: p.valueType } : {}),
            ...(typeof p.domain === "string" ? { domain: p.domain } : {}),
            ...(typeof p.typeName === "string" ? { typeName: p.typeName } : {}),
            ...(typeof p.typeId === "string" ? { typeId: p.typeId } : {}),
            ...(p.isArray === true ? { isArray: true } : {}),
            ...(typeof p.kind === "string" ? { kind: p.kind } : {}),
            required: p.required === true,
            ...(p.defaultValue && typeof p.defaultValue === "object" ? { defaultValue: p.defaultValue as SkdTypedValue$ } : {}),
            ...(userSettingId ? { userSettingId } : {}),
            ...(userSettingPresentation ? { userSettingPresentation } : {}),
            ...(viewMode ? { viewMode } : {}),
            ...(state ? { state } : {}),
            ...(p.useRestriction === true || p.use_restriction === true ? { useRestriction: true } : {}),
            ...(typeof p.expression === "string" && p.expression.trim() ? { expression: p.expression.trim() } : {}),
            ...(p.availableAsField === true || p.available_as_field === true ? { availableAsField: true } : {}),
            ...(Array.isArray(p.availableValues) ? { availableValues: p.availableValues as SkdReportSchemaParameterDto$["availableValues"] } : {}),
            ...(p.valueListAllowed === true ? { valueListAllowed: true } : {}),
            ...(typeof (p.functionalOptionsParameter ?? p.functional_options_parameter) === "string" && String(p.functionalOptionsParameter ?? p.functional_options_parameter).trim()
                ? { functionalOptionsParameter: String(p.functionalOptionsParameter ?? p.functional_options_parameter).trim() }
                : {}),
            ...(Array.isArray(p.functionalOptions) ? { functionalOptions: p.functionalOptions.map(String).filter(Boolean) } : {}),
        }
    }).filter(p => p.name.length > 0)
}

function normalizeVariantSettings(raw: unknown): {
    settings: SkdReportSchemaVariantSettingsDto$
    extractedResources: SkdReportSchemaResourceDto$[]
} {
    const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
    const extractedResources: SkdReportSchemaResourceDto$[] = []
    const resourceNames: string[] = []
    if (Array.isArray(src.resources)) {
        for (const r of src.resources) {
            if (typeof r === "string") {
                resourceNames.push(r)
            } else if (r && typeof r === "object") {
                const ro = r as Record<string, unknown>
                const name = String(ro.name ?? ro.dataPath ?? "")
                if (!name) continue
                resourceNames.push(name)
                if (ro.expression !== undefined && (typeof ro.expression !== "string" || !ro.expression.trim()))
                    throw new Error(`Empty formula for ${name}`)
                const expr = typeof ro.expression === "string" && ro.expression.trim()
                    ? ro.expression
                    : normalizeAstToExpression(ro.ast)
                extractedResources.push({
                    name,
                    dataPath: String(ro.dataPath ?? name),
                    title: String(ro.title ?? humanTitle(name)),
                    expression: expr || `Sum(${name})`,
                    scope: typeof ro.scope === "string" ? ro.scope : "*",
                    scopeKind: (ro.scopeKind === "field_path" || ro.scopeKind === "overall") ? ro.scopeKind : "universal",
                    ...(ro.ast ? { ast: ro.ast } : {}),
                    ...(ro.appearance && typeof ro.appearance === "object" ? { appearance: ro.appearance as SkdFieldDescriptor$["appearance"] } : {}),
                })
            }
        }
    }
    const groupFields = Array.isArray(src.groupFields) ? src.groupFields.map(String).filter(Boolean) : undefined
    const pivot = src.pivot && typeof src.pivot === "object"
        ? {
            rowField: String((src.pivot as Record<string, unknown>).rowField ?? ""),
            colField: String((src.pivot as Record<string, unknown>).colField ?? ""),
        }
        : src.pivot === null ? null : undefined
    const settings: SkdReportSchemaVariantSettingsDto$ = {
        ...(Array.isArray(src.selection) ? { selection: src.selection.map(String) } : {}),
        ...(Array.isArray(src.order) ? { order: src.order as { field: string; dir: "asc" | "desc" }[] } : {}),
        ...(Array.isArray(src.filter) ? { filter: src.filter as SkdFilterExpr$[] } : {}),
        ...(Array.isArray(src.groupFilters) ? { groupFilters: src.groupFilters as SkdReportSchemaVariantSettingsDto$["groupFilters"] } : {}),
        ...(Array.isArray(src.structure) ? { structure: src.structure as SkdStructureNodePlan$[] } : {}),
        ...(groupFields ? { groupFields } : {}),
        ...(src.groupTypes && typeof src.groupTypes === "object" ? { groupTypes: src.groupTypes as Record<string, SkdGroupType$> } : {}),
        ...(src.hierarchyParents && typeof src.hierarchyParents === "object" ? { hierarchyParents: src.hierarchyParents as Record<string, Record<string, SkdHierarchyParentEntry$>> } : {}),
        ...(src.hierarchyParentFields && typeof src.hierarchyParentFields === "object" ? { hierarchyParentFields: src.hierarchyParentFields as Record<string, string> } : {}),
        ...(pivot !== undefined ? { pivot: pivot && pivot.rowField && pivot.colField ? pivot : null } : {}),
        ...(src.chartConfig && typeof src.chartConfig === "object" ? { chartConfig: src.chartConfig as SkdChartConfig$ } : {}),
        ...(src.detailMode === "records" || src.detailMode === "aggregated" ? { detailMode: src.detailMode } : {}),
        ...(typeof src.includeDetails === "boolean" ? { includeDetails: src.includeDetails } : {}),
        ...(Array.isArray(src.recordKeyFields) ? { recordKeyFields: src.recordKeyFields.map(String) } : {}),
        ...(src.totalsPlacement === "begin" || src.totalsPlacement === "end" || src.totalsPlacement === "none" ? { totalsPlacement: src.totalsPlacement } : {}),
        ...(resourceNames.length > 0 ? { resources: resourceNames } : {}),
        ...(src.parameters && typeof src.parameters === "object" ? { parameters: src.parameters as Record<string, SkdTypedValue$> } : {}),
        ...(Array.isArray(src.appearance) ? { appearance: src.appearance } : {}),
        ...(Array.isArray(src.templateBindings) ? { templateBindings: src.templateBindings as SkdTemplateBindingPlan$[] } : {}),
        ...(src.balanceConfig && typeof src.balanceConfig === "object" ? { balanceConfig: src.balanceConfig as SkdReportSchemaBalanceConfigDto$ } : {}),
        ...(Array.isArray(src.dataSets) ? { dataSets: src.dataSets as SkdDataSetNode$[] } : {}),
        ...(Array.isArray(src.dataSetLinks) ? { dataSetLinks: src.dataSetLinks as SkdDataSetLink$[] } : {}),
        ...(src.queryLanguage === "sql" || src.queryLanguage === "onec" ? { queryLanguage: src.queryLanguage } : {}),
        ...(typeof src.queryText === "string" ? { queryText: src.queryText } : {}),
    }
    return { settings, extractedResources }
}

/**
 * Normalizes any authored or legacy report schema object into the single canonical
 * `SkdReportSchemaDto$`. Never discards variants, totalFields, templates, or drill-down targets.
 */
export function normalizeReportSchema$(
    raw: unknown,
    reportCode: string,
    reportName?: string,
): SkdReportSchemaDto$ {
    const src = (isQSchemaLike$(raw)
        ? qSchemaLikeToReportDto$(raw, reportCode, reportName)
        : (raw && typeof raw === "object" ? raw : {})) as Record<string, unknown>
    const hiddenFields = Array.isArray(src.hiddenFields) ? src.hiddenFields.map(String) : []
    const hiddenSet = new Set(hiddenFields)
    const fields = normalizeFields(src.fields ?? src.publicFields, hiddenSet)
    const calculatedFields: SkdCalculatedFieldDto$[] = Array.isArray(src.calculatedFields)
        ? (src.calculatedFields as Record<string, unknown>[])
            .filter(cf => cf && typeof cf === "object" && typeof cf.dataPath === "string" && typeof cf.expression === "string")
            .map(cf => ({
                dataPath: String(cf.dataPath).trim(),
                expression: String(cf.expression).trim(),
                ...(typeof cf.title === "string" ? { title: cf.title } : {}),
                ...(cf.scalarKind ? { scalarKind: toScalarKind(cf.scalarKind) } : {}),
                ...(Number.isSafeInteger(Number(cf.logicalId)) && Number(cf.logicalId) > 0 ? { logicalId: Number(cf.logicalId) } : {}),
                ...(cf.appearance && typeof cf.appearance === "object" ? { appearance: cf.appearance as SkdFieldDescriptor$["appearance"] } : {}),
                ...(cf.restrictions && typeof cf.restrictions === "object" ? { restrictions: cf.restrictions as SkdFieldDescriptor$["restrictions"] } : {}),
            }))
        : []
    // SKB-13: Materialize calculated fields into fields[] with safe compiled calcAst and stable logicalId
    let maxLogicalId = fields.reduce((m, f) => Math.max(m, f.logicalId), 0)
    for (const cf of calculatedFields) {
        const calcAst = parseSkdExpression$(cf.expression)
        const existing = fields.find(f => f.dataPath === cf.dataPath || f.field === cf.dataPath)
        if (existing) {
            existing.isCalculated = true
            existing.calcExpression = cf.expression
            existing.calcAst = calcAst
        } else {
            const lid = cf.logicalId ?? ++maxLogicalId
            fields.push({
                logicalId: lid,
                pathIds: [lid],
                field: cf.dataPath,
                dataPath: cf.dataPath,
                title: cf.title ?? humanTitle(cf.dataPath),
                valueType: cf.scalarKind ?? "decimal",
                scalarKind: cf.scalarKind ?? "decimal",
                ordinal: fields.length + 1,
                origin: null,
                role: null,
                isCalculated: true,
                calcExpression: cf.expression,
                calcAst,
                ...(cf.appearance ? { appearance: cf.appearance } : {}),
                ...(cf.restrictions ? { restrictions: cf.restrictions } : {}),
            })
        }
    }
    const dataSets = Array.isArray(src.dataSets) ? src.dataSets as SkdDataSetNode$[] : undefined
    const dataSetLinks = Array.isArray(src.dataSetLinks) ? src.dataSetLinks as SkdDataSetLink$[] : undefined
    const parameters = normalizeParameters(src.parameters)
    const totalFieldsMap = new Map<string, SkdReportSchemaResourceDto$>()

    const rawTotals = Array.isArray(src.totalFields) ? src.totalFields : []
    for (const item of rawTotals) {
        if (!item || typeof item !== "object") continue
        const tf = item as Record<string, unknown>
        const dataPath = String(tf.dataPath ?? tf.name ?? "")
        if (!dataPath) continue
        const scope = String(tf.scopeKind === "overall" ? "Overall" : tf.scope || "*")
        const scopeKind: "field_path" | "overall" | "universal" =
            tf.scopeKind === "field_path" || tf.scopeKind === "overall" || tf.scopeKind === "universal"
                ? tf.scopeKind
                : scope === "*" ? "universal" : scope.toLowerCase() === "overall" ? "overall" : "field_path"
        const expression = typeof tf.expression === "string" && tf.expression.trim()
            ? tf.expression
            : normalizeAstToExpression(tf.ast) || `Sum(${dataPath})`
        const key = `${dataPath}|${scopeKind}|${scope}`
        if (totalFieldsMap.has(key)) throw new Error(`Conflicting formulas for ${dataPath} at ${scope}`)
        if (tf.expression !== undefined && (typeof tf.expression !== "string" || !tf.expression.trim())) throw new Error(`Empty formula for ${dataPath}`)
        totalFieldsMap.set(key, {
            name: String(tf.name ?? dataPath),
            dataPath,
            title: String(tf.title ?? humanTitle(dataPath)),
            expression,
            scope,
            scopeKind,
            ...(tf.ast ? { ast: tf.ast } : {}),
            ...(tf.appearance && typeof tf.appearance === "object" ? { appearance: tf.appearance as SkdFieldDescriptor$["appearance"] } : {}),
        })
    }

    function includeResource(r: SkdReportSchemaResourceDto$) {
        const key = `${r.dataPath ?? r.name}|${r.scopeKind ?? "universal"}|${r.scope ?? "*"}`
        const prior = totalFieldsMap.get(key)
        if (prior && prior.expression.trim() !== r.expression.trim()) throw new Error(`Conflicting formulas for ${key}`)
        if (!prior) totalFieldsMap.set(key, r)
    }
    const rawVariants = Array.isArray(src.variants) ? src.variants : []
    const variants: SkdReportSchemaVariantDto$[] = rawVariants.map((item: unknown, idx: number) => {
        const v = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
        const inner = v.settings && typeof v.settings === "object" ? v.settings : v
        const { settings, extractedResources } = normalizeVariantSettings(inner)
        extractedResources.forEach(includeResource)
        return {
            name: String(v.name ?? `Variant${idx + 1}`),
            ...(typeof v.presentation === "string" ? { presentation: v.presentation } : {}),
            settings,
        }
    })

    const defNorm = normalizeVariantSettings(src.defaultSettings ?? {})
    defNorm.extractedResources.forEach(includeResource)

    const rawFixed = (src.fixedSettings && typeof src.fixedSettings === "object" ? src.fixedSettings : {}) as Record<string, unknown>
    const fixedSettings: SkdReportSchemaDto$["fixedSettings"] = {
        filter: Array.isArray(rawFixed.filter) ? rawFixed.filter as SkdFilterExpr$[] : [],
        parameters: Array.isArray(rawFixed.parameters) ? rawFixed.parameters as { name: string; value: SkdTypedValue$ }[] : [],
        order: Array.isArray(rawFixed.order) ? rawFixed.order as { field: string; dir: "asc" | "desc" }[] : [],
        selection: Array.isArray(rawFixed.selection) ? rawFixed.selection.map(String) : [],
    }

    return {
        version: 1,
        reportCode: String(src.reportCode ?? reportCode),
        reportName: String(src.reportName ?? reportName ?? reportCode),
        queryLanguage: (src.queryLanguage === "onec" || src.language === "onec") ? "onec" : "sql",
        queryText: String(src.queryText ?? src.querySql ?? ""),
        autoFill: src.autoFill !== false,
        useQueryGroupIfPossible: Boolean(src.useQueryGroupIfPossible),
        recordKeyFields: Array.isArray(src.recordKeyFields) ? src.recordKeyFields.map(String) : [],
        hiddenFields,
        fields,
        ...(calculatedFields.length > 0 ? { calculatedFields } : {}),
        ...(dataSets && dataSets.length > 0 ? { dataSets } : {}),
        ...(dataSetLinks && dataSetLinks.length > 0 ? { dataSetLinks } : {}),
        folders: Array.isArray(src.folders) ? src.folders as SkdReportSchemaDto$["folders"] : [],
        parameters,
        totalFields: [...totalFieldsMap.values()],
        variants,
        defaultSettings: defNorm.settings,
        fixedSettings,
        templates: Array.isArray(src.templates) ? src.templates as SkdReportSchemaDto$["templates"] : [],
        fieldTemplates: Array.isArray(src.fieldTemplates) ? src.fieldTemplates as SkdTemplateBindingPlan$[] : [],
        groupTemplates: Array.isArray(src.groupTemplates) ? src.groupTemplates as SkdTemplateBindingPlan$[] : [],
        groupHeaderTemplates: Array.isArray(src.groupHeaderTemplates) ? src.groupHeaderTemplates as SkdTemplateBindingPlan$[] : [],
        totalFieldsTemplates: Array.isArray(src.totalFieldsTemplates) ? src.totalFieldsTemplates as SkdTemplateBindingPlan$[] : [],
        rowLimit: typeof src.rowLimit === "number" && src.rowLimit > 0 ? src.rowLimit : 50000,
        ttlSeconds: typeof src.ttlSeconds === "number" && src.ttlSeconds >= 60 ? src.ttlSeconds : 3600,
    }
}

function buildStructureFromSettings(
    settings: SkdReportSchemaVariantSettingsDto$,
    fields: SkdFieldDescriptor$[],
): SkdStructureNodeInput$[] {
    if (settings.structure && settings.structure.length > 0) {
        return settings.structure as SkdStructureNodeInput$[]
    }
    const visibleFields = fields.filter(f => !f.isHiddenKey).map(f => f.dataPath)
    const selection = settings.selection && settings.selection.length > 0 ? settings.selection : visibleFields
    const detailMode = settings.detailMode ?? "records"
    if (settings.pivot && settings.pivot.rowField && settings.pivot.colField) {
        return [{
            id: "pivot_1",
            name: "Pivot",
            kind: "table",
            groupFields: [],
            detailMode: "aggregated",
            selection,
            autoSelection: false,
            order: settings.order ?? [],
            autoOrder: !settings.order?.length,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: settings.totalsPlacement ?? "end",
            rows: [{
                id: "pivot_row_1",
                name: settings.pivot.rowField,
                kind: "group",
                groupFields: [settings.pivot.rowField],
                detailMode: "aggregated",
                selection: [settings.pivot.rowField],
                autoSelection: false,
                order: [{ field: settings.pivot.rowField, dir: "asc" }],
                autoOrder: false,
                recordsFilter: [],
                groupFilter: [],
                totalsPlacement: settings.totalsPlacement ?? "end",
            }],
            columns: [{
                id: "pivot_col_1",
                name: settings.pivot.colField,
                kind: "group",
                groupFields: [settings.pivot.colField],
                detailMode: "aggregated",
                selection: [settings.pivot.colField],
                autoSelection: false,
                order: [{ field: settings.pivot.colField, dir: "asc" }],
                autoOrder: false,
                recordsFilter: [],
                groupFilter: [],
                totalsPlacement: settings.totalsPlacement ?? "end",
            }],
        }]
    }
    const groupFields = settings.groupFields ?? []
    const includeDetails = settings.includeDetails ?? (groupFields.length === 0 || detailMode === "records")
    if (groupFields.length === 0) {
        return [{
            id: "details_1",
            name: "Details",
            kind: "details",
            groupFields: [],
            detailMode,
            selection,
            autoSelection: !settings.selection?.length,
            order: settings.order ?? [],
            autoOrder: !settings.order?.length,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: settings.totalsPlacement ?? "end",
        }]
    }
    let child: SkdStructureNodeInput$ | undefined = includeDetails
        ? {
            id: "details_1",
            name: "Details",
            kind: "details",
            groupFields: [],
            detailMode,
            selection,
            autoSelection: !settings.selection?.length,
            order: settings.order ?? [],
            autoOrder: !settings.order?.length,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: settings.totalsPlacement ?? "end",
        }
        : undefined
    for (let i = groupFields.length - 1; i >= 0; i--) {
        const gf = groupFields[i]
        child = {
            id: `grp_${i + 1}`,
            name: gf,
            kind: "group",
            groupFields: [gf],
            detailMode: "aggregated",
            selection: [gf, ...(settings.resources ?? [])],
            autoSelection: false,
            order: [{ field: gf, dir: "asc" }],
            autoOrder: false,
            recordsFilter: [],
            groupFilter: [],
            totalsPlacement: settings.totalsPlacement ?? "end",
            ...(child ? { children: [child] } : {}),
        }
    }
    return child ? [child] : []
}

function collectGroupFieldsFromStructure(structure: readonly SkdStructureNodeInput$[]): string[] {
    const out: string[] = []
    let cur: SkdStructureNodeInput$ | undefined = structure[0]
    while (cur && cur.kind === "group") {
        for (const gf of cur.groupFields ?? []) out.push(gf)
        cur = cur.children?.[0]
    }
    return out
}

// Only references are translated. The SQL aliases, titles, literal values and
// receiver names remain in their own namespaces.
function resolveReportPaths$(schema: SkdReportSchemaDto$) {
    const aliases = new Map<string, string>()
    const ids = new Set<number>()
    for (const f of schema.fields) {
        if (ids.has(f.logicalId) || aliases.has(f.field) || aliases.has(f.dataPath))
            throw new Error(`Duplicate report field or path: ${f.field} / ${f.dataPath}`)
        ids.add(f.logicalId)
        aliases.set(f.field, f.dataPath)
        aliases.set(f.dataPath, f.dataPath)
    }
    const path = (key: string) => aliases.get(key) ?? key
    const expression = (text: string) => text.replace(/[a-z_][a-z0-9_$]*/gi, path)
    const references = (obj: unknown): void => {
        if (!obj || typeof obj !== "object") return
        for (const [key, value] of Object.entries(obj)) {
            if (key === "parameters" && "sectionName" in obj) {
                references(value)
                continue
            }
            if (["parameters", "queryText", "value", "title", "presentation", "balanceConfig"].includes(key)) continue
            if (typeof value === "string" && ["field","dataPath","groupField","rowField","colField","fieldPath","resourceField","detailsField","groupName","expression"].includes(key))
                Object.assign(obj, {[key]: path(value)})
            else if (Array.isArray(value) && ["groupFields","groupFields2","resources","recordKeyFields","selection","hiddenFields"].includes(key))
                Object.assign(obj, {[key]: value.map(p => typeof p === "string" ? path(p) : p)})
            else references(value)
        }
    }
    for (const t of schema.totalFields) {
        t.dataPath = path(t.dataPath ?? t.name)
        t.expression = expression(t.expression)
        if (t.scopeKind === "field_path" && t.scope) t.scope = t.scope.split(".").map(path).join(".")
    }
    schema.recordKeyFields = schema.recordKeyFields.map(path)
    schema.hiddenFields = schema.hiddenFields.map(path)
    references([schema.fixedSettings, schema.fieldTemplates, schema.groupTemplates, schema.groupHeaderTemplates, schema.totalFieldsTemplates])
    for (const settings of [schema.defaultSettings, ...schema.variants.map(v => v.settings)]) {
        references(settings)
        const balance = settings.balanceConfig
        if (!balance) continue
        balance.fields = schema.fields.map(f => ({...f, field: f.dataPath}))
        for (const f of balance.formulas ?? []) {
            f.dataPath = path(f.dataPath)
            f.expression = expression(f.expression)
            if (f.scopeKind === "field_path") f.scope = f.scope.split(".").map(path).join(".")
        }
        if (balance.calendarAddition?.field) balance.calendarAddition.field = path(balance.calendarAddition.field)
        if (balance.groupLevels) balance.groupLevels = balance.groupLevels.map(level => level.map(path))
        if (balance.movementFields) balance.movementFields = balance.movementFields.map(path)
        for (const order of balance.displayOrder ?? []) order.field = path(order.field)
        const map = balance.validationOptions?.turnoverFieldMap
        if (map && typeof map === "object")
            for (const [key, val] of Object.entries(map)) if (typeof val === "string") Object.assign(map, {[key]:path(val)})
    }
}

function resolveTemplateBindingsForVariant(
    schema: SkdReportSchemaDto$,
    settings: SkdReportSchemaVariantSettingsDto$,
): SkdTemplateBindingPlan$[] {
    if (settings.templateBindings && settings.templateBindings.length > 0) {
        return settings.templateBindings
    }
    return [
        ...schema.fieldTemplates,
        ...schema.groupTemplates,
        ...schema.groupHeaderTemplates,
        ...schema.totalFieldsTemplates,
    ]
}

function normalizePeriodAdditionType$(raw: unknown): SkdReportSchemaBalanceConfigDto$["periodGrain"] | undefined {
    const s = String(raw ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "")
    if (!s || s === "none") return undefined
    if (s.startsWith("second")) return "second"
    if (s.startsWith("minute")) return "minute"
    if (s.startsWith("hour")) return "hour"
    if (s.startsWith("day")) return "day"
    if (s.startsWith("week")) return "week"
    if (s.startsWith("ten_days") || s.startsWith("tendays")) return "ten_days"
    if (s.startsWith("month")) return "month"
    if (s.startsWith("quarter")) return "quarter"
    if (s.startsWith("half_year") || s.startsWith("halfyear")) return "half_year"
    if (s.startsWith("year")) return "year"
    return undefined
}

function findStructurePeriodAddition$(nodes: readonly SkdStructureNodeInput$[] | undefined): {
    field: string
    grain: NonNullable<SkdReportSchemaBalanceConfigDto$["periodGrain"]>
    begin?: string | null
    end?: string | null
} | null {
    if (!nodes) return null
    for (const n of nodes) {
        const rec = n as unknown as Record<string, unknown>
        const pa = rec.periodAddition as {field?: string; grain?: string; addition_type$?: unknown; begin?: string | null; end?: string | null; begin_of_period$?: {date$?: string}; end_of_period$?: {date$?: string}} | undefined
        if (pa) {
            const grain = normalizePeriodAdditionType$(pa.grain ?? pa.addition_type$)
            const field = pa.field ?? n.groupFields?.[0]
            if (grain && field) {
                return {
                    field,
                    grain,
                    begin: pa.begin ?? pa.begin_of_period$?.date$ ?? null,
                    end: pa.end ?? pa.end_of_period$?.date$ ?? null,
                }
            }
        }
        const rawGroupFields = rec.group_fields$ as Iterable<Record<string, any>> | undefined
        if (rawGroupFields && Symbol.iterator in Object(rawGroupFields)) {
            for (const gf of rawGroupFields) {
                const grain = normalizePeriodAdditionType$(gf?.addition_type$?.ref_target_$ ?? gf?.addition_type$)
                const fPath = String(gf?.field$?.path_string$ ?? gf?.field$ ?? n.groupFields?.[0] ?? "")
                if (grain && fPath) {
                    return {
                        field: fPath,
                        grain,
                        begin: gf?.begin_of_period$?.date$ ?? null,
                        end: gf?.end_of_period$?.date$ ?? null,
                    }
                }
            }
        }
        const nested = findStructurePeriodAddition$(n.children) ?? findStructurePeriodAddition$(n.rows) ?? findStructurePeriodAddition$(n.columns)
        if (nested) return nested
    }
    return null
}

function extractSelectProjectedFields$(
    queryText: string,
    schemaFields: readonly SkdFieldDescriptor$[],
): string[] | null {
    const cleaned = queryText
        .replace(/--[^\n]*/g, " ")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .trim()
    const selectIdx = cleaned.search(/\bSELECT\b/i)
    if (selectIdx < 0) return null
    let pos = selectIdx + 6
    while (pos < cleaned.length && /\s/.test(cleaned[pos])) pos++
    if (/^DISTINCT\b/i.test(cleaned.slice(pos))) {
        pos += 8
        while (pos < cleaned.length && /\s/.test(cleaned[pos])) pos++
    }
    let depth = 0
    let inQuote: string | null = null
    let fromIdx = -1
    for (let i = pos; i < cleaned.length; i++) {
        const ch = cleaned[i]
        if (inQuote) {
            if (ch === inQuote) inQuote = null
            continue
        }
        if (ch === "'" || ch === '"') { inQuote = ch; continue }
        if (ch === "(") { depth++; continue }
        if (ch === ")") { depth = Math.max(0, depth - 1); continue }
        if (depth === 0 && /\bFROM\b/i.test(cleaned.slice(i, i + 5)) && (i === 0 || !/[A-Za-z0-9_$]/.test(cleaned[i - 1]))) {
            fromIdx = i
            break
        }
    }
    if (fromIdx < 0) return null
    const selectList = cleaned.slice(pos, fromIdx)
    const items: string[] = []
    let start = 0
    depth = 0
    inQuote = null
    for (let i = 0; i <= selectList.length; i++) {
        const ch = i < selectList.length ? selectList[i] : ","
        if (inQuote) {
            if (ch === inQuote) inQuote = null
            continue
        }
        if (ch === "'" || ch === '"') { inQuote = ch; continue }
        if (ch === "(") { depth++; continue }
        if (ch === ")") { depth = Math.max(0, depth - 1); continue }
        if (depth === 0 && ch === ",") {
            const chunk = selectList.slice(start, i).trim()
            if (chunk) items.push(chunk)
            start = i + 1
        }
    }
    if (items.length === 0) return null
    const byLower = new Map<string, string>()
    for (const f of schemaFields) {
        byLower.set(f.field.toLowerCase(), f.dataPath)
        byLower.set(f.dataPath.toLowerCase(), f.dataPath)
    }
    const out: string[] = []
    for (const item of items) {
        if (/(?:^|\.)\*$/.test(item)) return null
        const asMatch = /\bAS\s+"?([A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*)"?\s*$/i.exec(item)
        const colName = asMatch
            ? asMatch[1]
            : /(?:\.|^)?"?([A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*)"?\s*$/.exec(item)?.[1]
        if (!colName) return null
        const mapped = byLower.get(colName.toLowerCase())
        if (!mapped) return null
        if (!out.includes(mapped)) out.push(mapped)
    }
    return out.length > 0 ? out : null
}

function normalizeCompileQueryOutput$(res: SkdCompileQueryResult$): { sql: string; movementSourceSql?: string } {
    return typeof res === "string" ? { sql: res } : res
}

function compileDataSetNodes$(
    nodes: readonly SkdDataSetNode$[] | undefined,
    params: SkdReportSchemaParameterDto$[],
    compileQueryOverride?: (language: "sql" | "onec", queryText: string, params: SkdReportSchemaParameterDto$[]) => SkdCompileQueryResult$,
): SkdDataSetNode$[] | undefined {
    if (!nodes || nodes.length === 0) return undefined
    return nodes.map(node => {
        if (node.kind === "union") {
            return {
                ...node,
                items: compileDataSetNodes$(node.items, params, compileQueryOverride) ?? [],
            }
        }
        if (node.kind === "query") {
            const lang = node.queryLanguage ?? "sql"
            const compiled = compileQueryOverride
                ? normalizeCompileQueryOutput$(compileQueryOverride(lang, node.queryText, params))
                : { sql: node.queryText }
            return {
                ...node,
                queryLanguage: lang,
                compiledSql: compiled.sql,
                paramArity: node.paramArity ?? (lang === "onec" ? 2 : 1),
            }
        }
        return {...node}
    })
}

function compileSingleVariant$(
    schema: SkdReportSchemaDto$,
    variantName: string,
    presentation: string | undefined,
    settings: SkdReportSchemaVariantSettingsDto$,
    baseCompiled: { sql: string; movementSourceSql?: string },
    compileQueryOverride?: (language: "sql" | "onec", queryText: string, params: SkdReportSchemaParameterDto$[]) => SkdCompileQueryResult$,
): SkdCompiledVariantPayload$ {
    const effectiveDataSets = compileDataSetNodes$(settings.dataSets ?? schema.dataSets, schema.parameters, compileQueryOverride)
    const rawLinks = settings.dataSetLinks ?? schema.dataSetLinks
    const effectiveDataSetLinks = rawLinks && rawLinks.length > 0
        ? rawLinks.map(lk => {
            let sourceAst = lk.sourceAst
            let destinationAst = lk.destinationAst
            if (!sourceAst && lk.sourceExpression && lk.sourceExpression.trim()) {
                try { sourceAst = parseSkdExpression$(lk.sourceExpression.trim()) } catch { /* simple path fallback */ }
            }
            if (!destinationAst && lk.destinationExpression && lk.destinationExpression.trim()) {
                try { destinationAst = parseSkdExpression$(lk.destinationExpression.trim()) } catch { /* simple path fallback */ }
            }
            return {
                ...lk,
                ...(sourceAst ? {sourceAst} : {}),
                ...(destinationAst ? {destinationAst} : {}),
            }
        })
        : rawLinks
    const queryLang = settings.queryLanguage ?? schema.queryLanguage
    const rawQuery = settings.queryText ?? schema.queryText
    const effectiveCompiled = settings.queryText
        ? (compileQueryOverride ? normalizeCompileQueryOutput$(compileQueryOverride(queryLang, rawQuery, schema.parameters)) : { sql: rawQuery })
        : baseCompiled
    const effectiveBaseSql = effectiveCompiled.sql

    const fieldByPath = new Map<string, SkdFieldDescriptor$>()
    for (const f of schema.fields) {
        fieldByPath.set(f.dataPath, f)
        if (f.field !== f.dataPath) fieldByPath.set(f.field, f)
    }

    const structure = buildStructureFromSettings(settings, schema.fields)
    const tableNode = structure.find(n => n.kind === "table")
    const chartNode = structure.find(n => n.kind === "chart")
    const chartConfig = settings.chartConfig ?? chartNode?.chartConfig ?? null
    const pivot = settings.pivot
        ?? (tableNode?.rows?.[0]?.groupFields?.[0] && tableNode?.columns?.[0]?.groupFields?.[0]
            ? { rowField: tableNode.rows[0].groupFields[0], colField: tableNode.columns[0].groupFields[0] }
            : null)

    const groupFields = settings.groupFields ?? collectGroupFieldsFromStructure(structure)
    const detailMode = settings.detailMode ?? "records"
    const includeDetails = settings.includeDetails ?? (groupFields.length === 0 || detailMode === "records")
    const recordKeyFields = settings.recordKeyFields ?? schema.recordKeyFields
    const templateBindings = resolveTemplateBindingsForVariant(schema, settings)
    const totalsPlacement = settings.totalsPlacement ?? "begin"

    // Resolve resources & parse AST from expression (single source of truth!)
    const allTotalDefs = [...schema.totalFields]
    const selectedResNames = settings.resources && settings.resources.length > 0
        ? settings.resources
        : allTotalDefs.filter(t => (t.scopeKind ?? "universal") === "universal").map(t => t.dataPath ?? t.name)

    const selected = [...new Set(selectedResNames)]
    for (const key of [...groupFields, ...recordKeyFields, ...(pivot ? [pivot.rowField, pivot.colField] : [])])
        if (!fieldByPath.has(key)) throw new Error(`${variantName}: unknown field ${key}`)
    for (const key of selected) {
        if (allTotalDefs.some(t => (t.dataPath ?? t.name) === key || t.name === key)) continue
        if (!fieldByPath.has(key)) throw new Error(`${variantName}: unknown resource ${key}`)
        allTotalDefs.push({name:key, dataPath:key, expression:`Sum(${key})`, scopeKind:"universal", scope:"*"})
    }

    const selection = settings.selection && settings.selection.length > 0
        ? settings.selection
        : schema.fields.filter(f => !f.isHiddenKey).map(f => f.dataPath)

    const schemaInput: SkdSchemaInput$ = {
        reportCode: schema.reportCode,
        reportName: schema.reportName,
        language: queryLang,
        queryText: effectiveBaseSql,
        fields: schema.fields,
        recordKeyFields,
        parameterDefs: schema.parameters.map(p => ({
            name: p.name,
            scalarKind: p.scalarKind,
            required: Boolean(p.required),
            typeId: p.typeId,
            useRestriction: p.useRestriction,
            expression: p.expression,
            availableValues: p.availableValues,
            defaultValue: p.defaultValue,
        })),
        formulas: allTotalDefs.map((t): SkdFormulaInput$ => ({
            dataPath: t.dataPath ?? t.name,
            expression: t.expression,
            scope: t.scope ?? (t.scopeKind === "overall" ? "Overall" : "*"),
        })),
        templates: schema.templates as SkdTemplateDef$[],
        field_templates: templateBindings.filter(b => b.kind === "field"),
        group_templates: templateBindings.filter(b => b.kind === "group"),
        group_header_templates: templateBindings.filter(b => b.kind === "group_header"),
        total_fields_templates: templateBindings.filter(b => b.kind === "total_fields"),
        rowLimit: schema.rowLimit,
        default_settings: {
            selection,
            order: settings.order ?? [],
            filter: [],
            fixedFilter: [],
            structure,
            detailMode,
            parameters: settings.parameters,
            appearance: settings.appearance,
        } satisfies SkdSettingsInput$,
    }

    const plan = compileSkdPlan$(schemaInput, {
        variantName,
        userSettings: {
            selection,
            order: settings.order ?? [],
            filter: [],
            structure,
            detailMode,
            parameters: settings.parameters,
            appearance: settings.appearance,
        },
        rowLimit: schema.rowLimit,
    })

    const errors = plan.diagnostics.filter(d => d.severity === "error")
    if (errors.length) throw new Error(`${schema.reportCode} / ${variantName}: ${errors.map(d => d.code + " " + d.message).join(", ")}`)
    const checkExpression = (text: string) => {
        const ast = parseSkdExpression$(text)
        const fields = new Set<string>()
        extractExpressionFields$(ast, fields)
        for (const field of fields) if (!fieldByPath.has(field)) throw new Error(`Unknown formula field ${field} in ${text}`)
        return ast
    }
    for (const formula of plan.formulas) {
        checkExpression(formula.expression)
        if (formula.scopeKind === "field_path" && !fieldByPath.has(formula.scope) &&
            !formula.scope.split(".").every(f => fieldByPath.has(f))) throw new Error(`Unknown formula scope ${formula.scope}`)
    }
    const resources = selected.map(name => {
        const def = allTotalDefs.find(t => (t.dataPath ?? t.name) === name || t.name === name)!
        const dataPath = def.dataPath ?? name
        const formulas = plan.formulas.filter(f => f.dataPath === dataPath)
        const base = formulas.find(f => f.scopeKind === "universal") ?? formulas[0]
        const meta = fieldByPath.get(dataPath)
        return {name, dataPath, title: def.title ?? meta?.title ?? humanTitle(name), formulas,
            ast: base.ast, expression: base.expression, appearance: def.appearance ?? meta?.appearance}
    })
    const balanceConfig = settings.balanceConfig ? {...settings.balanceConfig} : null
    // SKAZ-02: Compute per-variant projected availableFields when variant overrides queryText (e.g. MovementsOnly)
    const variantAvailableFields = settings.queryText
        ? extractSelectProjectedFields$(rawQuery, schema.fields)
        : null
    const variantAvailableSet = variantAvailableFields ? new Set(variantAvailableFields) : null

    if (balanceConfig) {
        if (variantAvailableSet && Array.isArray(balanceConfig.fields)) {
            balanceConfig.fields = balanceConfig.fields.filter(f => variantAvailableSet.has(f.dataPath) || variantAvailableSet.has(f.field))
        }
        // SKB-02: Populate explicit periodGrains from metadata so balance engine never guesses from English names.
        const valOpts: Record<string, unknown> = {...(balanceConfig.validationOptions ?? {})}
        const periodGrains: Record<string, string> = {...((valOpts.periodGrains as Record<string, string> | undefined) ?? {})}
        const defaultGrain = balanceConfig.calendarAddition?.grain ?? balanceConfig.periodGrain
        for (const f of balanceConfig.fields ?? schema.fields) {
            if (f.role?.periodNumber != null && !periodGrains[f.field]) {
                const g = f.role.periodGrain ?? defaultGrain
                if (g) periodGrains[f.field] = g
            }
        }
        if (Object.keys(periodGrains).length > 0) {
            valOpts.periodGrains = periodGrains
            balanceConfig.validationOptions = valOpts
        }
        // SKB-04: Receive AST-compiled movements-only SQL directly from register VT compiler (zero regex rewrite!).
        if (balanceConfig.boundaryMode === "movements_and_boundaries" && !balanceConfig.movementSourceSql && effectiveCompiled.movementSourceSql) {
            balanceConfig.movementSourceSql = effectiveCompiled.movementSourceSql
        }
        // SKB-04: Support calendar addition defined via q_group_field.addition_type$ / begin_of_period$ / end_of_period$ on structure nodes.
        if (!balanceConfig.calendarAddition) {
            const structAddition = findStructurePeriodAddition$(structure)
            if (structAddition) {
                balanceConfig.calendarAddition = {
                    field: structAddition.field,
                    grain: structAddition.grain,
                    begin: structAddition.begin ?? null,
                    end: structAddition.end ?? null,
                }
            }
        }
        // Legacy balances often repeated every global expression. Match by scope,
        // never by position. Conflicts need an explicit variant override.
        const keyOf = (f: {dataPath:string;scopeKind:string;scope:string}) =>
            [f.dataPath, f.scopeKind, f.scopeKind === "field_path" ? f.scope : ""].join("|")
        const rules = new Map(
            plan.formulas
                .filter(f => {
                    if (!variantAvailableSet) return true
                    const refs = new Set<string>()
                    extractExpressionFields$(parseSkdExpression$(f.expression), refs)
                    return [...refs].every(r => variantAvailableSet.has(r))
                })
                .map(f => [keyOf(f), f]),
        )
        const seen = new Set<string>()
        for (const f of balanceConfig.formulas ?? []) {
            const key = keyOf(f)
            if (seen.has(key)) throw new Error(`Conflicting balance formulas: ${key}`)
            seen.add(key)
            const prior = rules.get(key)
            const ast = checkExpression(f.expression)
            if (!fieldByPath.has(f.dataPath) || (f.scopeKind === "field_path" && !f.scope.split(".").every(path => fieldByPath.has(path))))
                throw new Error(`Unknown balance field or scope: ${key}`)
            if (prior && !f.override) {
                if (prior.expression.trim() !== f.expression.trim())
                    throw new Error(`Conflicting balance formulas for ${key} in ${variantName}. In Resources, choose Inherit or a variant override.`)
                continue
            }
            rules.set(key,{...f,ast})
        }
        balanceConfig.formulas = Array.from(rules.values())
        for (const r of resources) {
            r.formulas = balanceConfig.formulas.filter(f=>f.dataPath===r.dataPath).map(f=>({...f,ast:checkExpression(f.expression)}))
            const base = r.formulas.find(f=>f.scopeKind==="universal") ?? r.formulas[0]
            r.expression=base.expression
            r.ast=base.ast
        }
    }

    // For OneC register queries, preserve compileRegisterQuery$'s CTE/register SQL verbatim.
    // For SQL queries, use compiledSql produced by analyzeAndRewriteQuery$ (optional join pruning + action deps).
    const compiledSql = queryLang === "onec"
        ? effectiveBaseSql
        : ((plan.compiledSql && plan.compiledSql.trim()) ? plan.compiledSql : effectiveBaseSql)

    // Ensure hidden recordKeyFields are preserved in variant hiddenFields if not in public selection
    const hiddenSet = new Set(schema.hiddenFields)
    for (const rk of recordKeyFields) {
        if (!selection.includes(rk) && schema.fields.some(f => f.dataPath === rk && f.isHiddenKey)) {
            hiddenSet.add(rk)
        }
    }

    return {
        name: variantName,
        ...(presentation ? { presentation } : {}),
        queryLanguage: queryLang,
        paramArity: queryLang === "onec" ? 2 : 1,
        compiledSql,
        groupFields,
        ...(settings.groupTypes ? { groupTypes: settings.groupTypes } : {}),
        ...(settings.hierarchyParents ? { hierarchyParents: settings.hierarchyParents } : {}),
        ...(settings.hierarchyParentFields ? { hierarchyParentFields: settings.hierarchyParentFields } : {}),
        pivot,
        ...(chartConfig ? { chartConfig } : {}),
        detailMode,
        includeDetails,
        recordKeyFields,
        hiddenFields: [...hiddenSet],
        ...(variantAvailableFields ? { availableFields: variantAvailableFields } : {}),
        selection,
        order: settings.order ?? [],
        filter: settings.filter ?? [],
        groupFilters: settings.groupFilters ?? [],
        totalsPlacement,
        structure: plan.structure,
        resources,
        appearance: settings.appearance ?? [],
        templateBindings,
        balanceConfig,
        ...(effectiveDataSets ? { dataSets: effectiveDataSets } : {}),
        ...(effectiveDataSetLinks && effectiveDataSetLinks.length > 0 ? { dataSetLinks: effectiveDataSetLinks } : {}),
        parameters: settings.parameters ?? {},
        diagnostics: plan.diagnostics,
        joins: plan.joins.map(j => ({
            id: j.id,
            leftAlias: j.leftAlias,
            rightAlias: j.rightAlias,
            joinType: j.joinType,
            pruned: j.pruned,
            ...(j.pruneReason ? { pruneReason: j.pruneReason } : {}),
        })),
        filterScopes: plan.filterScopes.map(s => ({
            placement: s.placement,
            reason: s.reason,
            ...(s.groupFieldPath ? { groupFieldPath: s.groupFieldPath } : {}),
        })),
    }
}

export function compileReportForPublication$(
    rawSchema: unknown,
    options: {
        reportCode: string
        reportName: string
        templateCodes?: ReadonlyMap<string, number>
        compileQuery?: (language: "sql" | "onec", queryText: string, params: SkdReportSchemaParameterDto$[]) => SkdCompileQueryResult$
    },
): SkdPublishedReportPayload$ {
    const schema = normalizeReportSchema$(structuredClone(rawSchema), options.reportCode, options.reportName)
    resolveReportPaths$(schema)
    const baseCompiled = options.compileQuery
        ? normalizeCompileQueryOutput$(options.compileQuery(schema.queryLanguage, schema.queryText, schema.parameters))
        : { sql: schema.queryText }

    const compiledVariants: SkdCompiledVariantPayload$[] = schema.variants.map((v: SkdReportSchemaVariantDto$) =>
        compileSingleVariant$(schema, v.name, v.presentation, {...schema.defaultSettings, ...v.settings, parameters: {...schema.defaultSettings.parameters, ...v.settings.parameters}}, baseCompiled, options.compileQuery),
    )

    const defaultSettingsPayload = compiledVariants.length > 0
        ? {}
        : compileSingleVariant$(schema, "Default", undefined, schema.defaultSettings, baseCompiled, options.compileQuery)

    const allTemplates = [
        ...schema.fieldTemplates,
        ...schema.groupTemplates,
        ...schema.groupHeaderTemplates,
        ...schema.totalFieldsTemplates,
    ]

    if (options.templateCodes) {
        const variants = compiledVariants.length ? compiledVariants : [defaultSettingsPayload as SkdCompiledVariantPayload$]
        for (const binding of [...allTemplates, ...variants.flatMap(v => v.templateBindings)]) {
            const code = options.templateCodes.get(binding.templateName)
            if (code == null) throw new Error(`Unknown template '${binding.templateName}' on report ${options.reportCode}`)
            binding.templateCode = code
        }
    }

    const publicFields = schema.fields.map(f => ({
        ...f,
        logical_id: f.logicalId,
        path_ids: f.pathIds ?? [f.logicalId],
        path: f.dataPath,
        kind: f.scalarKind,
    })) as (SkdFieldDescriptor$ & { logical_id: number; path_ids: number[]; path: string; kind: SkdScalarKind$ })[]

    const normalizedParameters = schema.parameters.map((p, idx) => ({
        ...p,
        paramId: p.paramId ?? idx + 1,
        effectiveViewMode: resolveParamEffectiveViewMode$(p.viewMode, p.useRestriction),
    }))

    const schemaHash = computeSchemaHash({
        reportCode: schema.reportCode,
        queryText: schema.queryText,
        fields: schema.fields,
        parameters: schema.parameters,
        totalFields: schema.totalFields,
        variants: compiledVariants.map(v => ({
            name: v.name,
            compiledSql: v.compiledSql,
            groupFields: v.groupFields,
            pivot: v.pivot,
            resources: v.resources.map(r => r.name),
            selection: v.selection,
            order: v.order,
            templateBindings: v.templateBindings,
            balanceConfig: v.balanceConfig,
        })),
        defaultSettings: defaultSettingsPayload,
        fixedSettings: schema.fixedSettings,
    })

    return {
        report_code: options.reportCode,
        report_name: schema.reportName || options.reportName,
        query_sql: compiledVariants[0]?.compiledSql || baseCompiled.sql,
        public_fields: publicFields,
        parameters: normalizedParameters,
        fixed_settings: schema.fixedSettings,
        templates: allTemplates,
        template_defs: schema.templates,
        row_limit: schema.rowLimit ?? 50000,
        ttl_seconds: schema.ttlSeconds ?? 3600,
        enabled: true,
        variants: compiledVariants,
        default_settings: defaultSettingsPayload,
        hidden_fields: schema.hiddenFields,
        schema_hash: schemaHash,
    }
}
