/**
 * SKD Plan Compiler (SKDI-02a, SKDI-03a, SKDI-05a, SKDI-09b).
 *
 * Compiles a normalized SKD schema DTO + effective user/runtime options into a
 * validated `SkdCompiledPlan$`.
 */
import {
    extractExpressionFields$,
    parseSkdExpression$,
    validateExpressionTypes$,
    type SkdExprAst$,
} from "./expression"
import {resolveReportParameters$} from "./standard-period"
import {
    analyzeAndRewriteQuery$,
    extractFilterFields$,
    type SkdFilterInput$,
    type SkdRefResolver$,
} from "./query-analyzer"
import type {
    SkdBalancePairPlan$,
    SkdBalancePlan$,
    SkdChartConfig$,
    SkdCompiledPlan$,
    SkdDiagnostic$,
    SkdFieldDescriptor$,
    SkdFilterExpr$,
    SkdGroupType$,
    SkdLevelFormulaPlan$,
    SkdPeriodFieldPlan$,
    SkdReportSchemaParameterDto$,
    SkdScalarKind$,
    SkdStructureNodePlan$,
    SkdTemplateBindingPlan$,
    SkdTemplateParamPlan$,
    SkdTypedValue$,
} from "./types"

// ---------------------------------------------------------------------------
// Normalized Schema & Option DTOs
// ---------------------------------------------------------------------------

export interface SkdFormulaInput$ {
    dataPath: string
    expression: string
    /** Field path scope (e.g. "Warehouse"), "Overall", or "*" for universal. */
    scope?: string
}

export interface SkdTemplateSectionDef$ {
    name: string
    parameters?: {
        name: string
        required?: boolean
        expectedType?: SkdScalarKind$ | null
    }[]
}

export interface SkdTemplateDef$ {
    name: string
    sections: SkdTemplateSectionDef$[]
}

export interface SkdStructureNodeInput$ {
    id?: string
    name: string
    kind: "group" | "details" | "table" | "chart"
    groupFields?: string[]
    groupType?: SkdGroupType$
    hierarchyParentField?: string | null
    detailMode?: "records" | "aggregated"
    autoGroup?: boolean
    selection?: string[]
    autoSelection?: boolean
    order?: { field: string; dir: "asc" | "desc" }[]
    autoOrder?: boolean
    recordsFilter?: SkdFilterExpr$[]
    groupFilter?: SkdFilterExpr$[]
    totalsPlacement?: "begin" | "end" | "none"
    periodAddition?: {
        field: string
        grain: SkdPeriodFieldPlan$["grain"]
        begin?: string | null
        end?: string | null
    } | null
    chartConfig?: SkdChartConfig$ | null
    children?: SkdStructureNodeInput$[]
    rows?: SkdStructureNodeInput$[]
    columns?: SkdStructureNodeInput$[]
}

export interface SkdSettingsInput$ {
    selection?: string[]
    autoSelection?: boolean
    order?: { field: string; dir: "asc" | "desc" }[]
    autoOrder?: boolean
    filter?: SkdFilterExpr$[]
    fixedFilter?: SkdFilterExpr$[]
    structure?: SkdStructureNodeInput$[]
    detailMode?: "records" | "aggregated"
    parameters?: Record<string, SkdTypedValue$>
    appearance?: unknown[]
}

export interface SkdVariantInput$ {
    name: string
    presentation?: string
    settings: SkdSettingsInput$
}

export interface SkdSchemaInput$ {
    reportCode: string
    reportName?: string
    schemaVersion?: number
    language?: "sql" | "onec"
    queryText?: string
    aliasToTable?: Record<string, string>
    preAggregatedFields?: string[]
    virtualTableDimensions?: string[]
    virtualTableResources?: string[]
    virtualTableAttributeRefs?: Record<string, string>
    fields: SkdFieldDescriptor$[]
    recordKeyFields?: string[]
    parameterDefs?: SkdReportSchemaParameterDto$[]
    defaultParameters?: Record<string, SkdTypedValue$>
    default_settings?: SkdSettingsInput$
    variants?: SkdVariantInput$[]
    formulas?: SkdFormulaInput$[]
    total_fields?: SkdFormulaInput$[]
    templates?: SkdTemplateDef$[]
    field_templates?: SkdTemplateBindingPlan$[]
    group_templates?: SkdTemplateBindingPlan$[]
    group_header_templates?: SkdTemplateBindingPlan$[]
    total_fields_templates?: SkdTemplateBindingPlan$[]
    balance?: Partial<SkdBalancePlan$>
    rowLimit?: number
    refResolver?: SkdRefResolver$
}

export interface SkdCompileOptions$ {
    variantName?: string
    parameters?: Record<string, SkdTypedValue$>
    userSettings?: SkdSettingsInput$
    fixedSettings?: SkdSettingsInput$
    rowLimit?: number
    isOpaqueFallback?: boolean
    refResolver?: SkdRefResolver$
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function stableSerialize(value: unknown): string {
    if (value === null || value === undefined) return "null"
    if (typeof value !== "object") return JSON.stringify(value)
    if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`
    const keys = Object.keys(value as Record<string, unknown>).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableSerialize((value as Record<string, unknown>)[k])}`).join(",")}}`
}

function typedValueEqual(a: SkdTypedValue$ | undefined, b: SkdTypedValue$ | undefined): boolean {
    if (!a || !b) return false
    if (a.kind === "null" && b.kind === "null") return true
    return a.kind === b.kind && String(a.raw) === String(b.raw)
}

function isSimplePositiveEq(expr: SkdFilterExpr$): { field: string; value: SkdTypedValue$ } | null {
    if (expr.kind !== "cond" || expr.use === false || expr.op !== "eq") return null
    if (expr.rightField || expr.paramName || Array.isArray(expr.value) || !expr.value) return null
    if (expr.value.kind === "null") return null
    return { field: expr.field, value: expr.value }
}

function flattenAndFilters(filters: readonly SkdFilterExpr$[]): SkdFilterExpr$[] {
    const out: SkdFilterExpr$[] = []
    for (const f of filters) {
        if (f.use === false) continue
        if (f.kind === "group" && f.logic === "and") {
            out.push(...flattenAndFilters(f.items))
        } else {
            out.push(f)
        }
    }
    return out
}

function markFixed(expr: SkdFilterExpr$): SkdFilterExpr$ {
    if (expr.kind === "cond") return { ...expr, fromFixed: true }
    return { ...expr, fromFixed: true, items: expr.items.map(markFixed) }
}

function isCompatibleScalar(expected: SkdScalarKind$, actual: SkdScalarKind$): boolean {
    if (expected === actual) return true
    if (actual === "null") return true
    if ((expected === "decimal" || expected === "integer") && (actual === "decimal" || actual === "integer")) return true
    if ((expected === "date" || expected === "timestamp") && (actual === "date" || actual === "timestamp")) return true
    return false
}

function inferExprKind(ast: SkdExprAst$, fieldKinds: ReadonlyMap<string, SkdScalarKind$>): SkdScalarKind$ | "any" {
    if (ast.kind === "literal") return ast.value.kind
    if (ast.kind === "field") return fieldKinds.get(ast.path) ?? "any"
    if (ast.kind === "unary" || ast.kind === "binary") return "decimal"
    if (ast.kind === "agg") {
        if (ast.fn === "count" || ast.fn === "count_distinct") return "integer"
        if (ast.fn === "sum" || ast.fn === "avg") return "decimal"
        return inferExprKind(ast.arg, fieldKinds)
    }
    return "any"
}

function normalizeFormulaScope(scope?: string): { scope: string; scopeKind: SkdLevelFormulaPlan$["scopeKind"] } {
    const s = (scope ?? "*").trim()
    if (!s || s === "*") return { scope: "*", scopeKind: "universal" }
    if (s.toLowerCase() === "overall") return { scope: "Overall", scopeKind: "overall" }
    return { scope: s, scopeKind: "field_path" }
}

/**
 * Resolve formulas for a structure node by field path with downward inheritance
 * along the group hierarchy. "Overall" is strictly separate from node names.
 */
function resolveFormulasForNode(
    formulas: readonly SkdLevelFormulaPlan$[],
    ancestorFieldPaths: readonly string[],
    nodeFieldPaths: readonly string[],
    isOverall = false,
): Record<string, SkdLevelFormulaPlan$> {
    const resolved: Record<string, SkdLevelFormulaPlan$> = {}
    const byDataPath = new Map<string, SkdLevelFormulaPlan$[]>()
    for (const f of formulas) {
        const list = byDataPath.get(f.dataPath) ?? []
        list.push(f)
        byDataPath.set(f.dataPath, list)
    }

    const effectiveChain = [...ancestorFieldPaths, ...nodeFieldPaths].map(p => p.toLowerCase())

    for (const [dataPath, candidates] of byDataPath.entries()) {
        if (isOverall) {
            const overall = candidates.find(c => c.scopeKind === "overall")
                ?? candidates.find(c => c.scopeKind === "universal")
            if (overall) resolved[dataPath] = overall
            continue
        }
        // Check from innermost (most specific) field path upward
        let matched: SkdLevelFormulaPlan$ | undefined
        for (let i = effectiveChain.length - 1; i >= 0; i--) {
            const fp = effectiveChain[i]
            const prefix = effectiveChain.slice(0, i + 1).join(".")
            matched = candidates.find(c => c.scopeKind === "field_path" && c.scope.toLowerCase() === prefix)
                ?? candidates.find(c => c.scopeKind === "field_path" && c.scope.toLowerCase() === fp)
            if (matched) break
        }
        if (!matched) {
            matched = candidates.find(c => c.scopeKind === "universal")
        }
        if (matched) resolved[dataPath] = matched
    }
    return resolved
}

function collectNodeFilterInputs(
    nodes: readonly SkdStructureNodePlan$[],
    out: SkdFilterInput$[],
    isTopLevel: boolean,
): void {
    for (const node of nodes) {
        const groupFieldPath = node.groupFields.join(",") || null
        for (const rf of node.recordsFilter) {
            out.push({
                scope: "group_records_filter",
                expr: rf,
                groupNodeName: node.name,
                groupFieldPath,
                isTopLevelGroup: isTopLevel,
            })
        }
        for (const gf of node.groupFilter) {
            out.push({
                scope: "group_aggregate_filter",
                expr: gf,
                groupNodeName: node.name,
                groupFieldPath,
                isTopLevelGroup: isTopLevel,
            })
        }
        if (node.children) collectNodeFilterInputs(node.children, out, false)
        if (node.rows) collectNodeFilterInputs(node.rows, out, false)
        if (node.columns) collectNodeFilterInputs(node.columns, out, false)
    }
}

function collectStructureFields(
    nodes: readonly SkdStructureNodePlan$[],
    selection: Set<string>,
    groups: Set<string>,
    order: Set<string>,
): void {
    for (const node of nodes) {
        for (const f of node.groupFields) groups.add(f)
        for (const f of node.selection) selection.add(f)
        for (const o of node.order) order.add(o.field)
        if (node.periodAddition?.field) groups.add(node.periodAddition.field)
        if (node.children) collectStructureFields(node.children, selection, groups, order)
        if (node.rows) collectStructureFields(node.rows, selection, groups, order)
        if (node.columns) collectStructureFields(node.columns, selection, groups, order)
    }
}

function collectAllStructureNodeNames(nodes: readonly SkdStructureNodePlan$[], out = new Set<string>()): Set<string> {
    for (const node of nodes) {
        out.add(node.name)
        if (node.children) collectAllStructureNodeNames(node.children, out)
        if (node.rows) collectAllStructureNodeNames(node.rows, out)
        if (node.columns) collectAllStructureNodeNames(node.columns, out)
    }
    return out
}

// ---------------------------------------------------------------------------
// Main Compiler
// ---------------------------------------------------------------------------

export function compileSkdPlan$(
    schemaInput: SkdSchemaInput$,
    effectiveOptions: SkdCompileOptions$ = {},
): SkdCompiledPlan$ {
    const diagnostics: SkdDiagnostic$[] = []
    const fields = [...schemaInput.fields].sort((a, b) => a.ordinal - b.ordinal)
    const fieldByPath = new Map<string, SkdFieldDescriptor$>()
    const fieldByName = new Map<string, SkdFieldDescriptor$>()
    const fieldKinds = new Map<string, SkdScalarKind$>()

    for (const f of fields) {
        fieldByPath.set(f.dataPath, f)
        fieldByName.set(f.field, f)
        fieldKinds.set(f.dataPath, f.scalarKind)
        if (f.field !== f.dataPath) fieldKinds.set(f.field, f.scalarKind)
    }

    // -----------------------------------------------------------------------
    // 1. Variant Resolution
    // -----------------------------------------------------------------------
    const variants = schemaInput.variants ?? []
    const hasVariants = variants.length > 0
    const hasDefaultSettings = Boolean(schemaInput.default_settings)
    let variantsMismatchDiagnostic: string | null = null
    let effectiveSettingsSource: SkdCompiledPlan$["effectiveSettingsSource"] = "default_settings"
    let selectedVariantName = "Default"
    let baseSettings: SkdSettingsInput$ = {}

    if (hasVariants) {
        const requestedName = effectiveOptions.variantName
        const matched = requestedName
            ? variants.find(v => v.name === requestedName)
            : variants[0]
        if (!matched) {
            diagnostics.push({
                code: "variant_not_found",
                severity: "warning",
                variant: requestedName,
                message: `Variant '${requestedName}' not found; falling back to first variant '${variants[0].name}'`,
            })
        }
        const chosen = matched ?? variants[0]
        selectedVariantName = chosen.name
        baseSettings = chosen.settings ?? {}
        effectiveSettingsSource = "variant"

        if (hasDefaultSettings) {
            const firstSig = stableSerialize(variants[0].settings ?? {})
            const defSig = stableSerialize(schemaInput.default_settings ?? {})
            if (firstSig !== defSig) {
                variantsMismatchDiagnostic = `Schema defines both variants[0] ('${variants[0].name}') and default_settings with different contents; using variant '${chosen.name}'`
                diagnostics.push({
                    code: "variants_mismatch",
                    severity: "warning",
                    variant: chosen.name,
                    message: variantsMismatchDiagnostic,
                })
            }
        }
    } else if (hasDefaultSettings) {
        baseSettings = schemaInput.default_settings ?? {}
        effectiveSettingsSource = "default_settings"
    }

    const userSettings = effectiveOptions.userSettings
    if (userSettings) effectiveSettingsSource = "merged"

    // -----------------------------------------------------------------------
    // 2. Parameters Merge (SKB-12: expression eval, useRestriction, availableValues)
    // -----------------------------------------------------------------------
    const allParameterDefs = schemaInput.parameterDefs ?? []
    const parameterDefs = allParameterDefs.filter(p => p.useRestriction !== true && p.viewMode !== "inaccessible")
    let parameters: Record<string, SkdTypedValue$>
    if (allParameterDefs.some(p => p.expression || p.useRestriction || (p.availableValues && p.availableValues.length > 0))) {
        const res = resolveReportParameters$(allParameterDefs, {
            variantParameters: {...(schemaInput.defaultParameters ?? {}), ...(baseSettings.parameters ?? {})},
            userParameters: {...(userSettings?.parameters ?? {}), ...(effectiveOptions.parameters ?? {})},
            fixedParameters: effectiveOptions.fixedSettings?.parameters,
        })
        parameters = res.parameters
        for (const err of res.errors) {
            diagnostics.push({code: "invalid_parameter_value", severity: "error", message: err})
        }
    } else {
        parameters = {
            ...(schemaInput.defaultParameters ?? {}),
            ...(baseSettings.parameters ?? {}),
            ...(userSettings?.parameters ?? {}),
            ...(effectiveOptions.parameters ?? {}),
        }
    }

    // -----------------------------------------------------------------------
    // 3. Fixed vs User Filter Merge (never weaken fixed filters!)
    // -----------------------------------------------------------------------
    const rawFixed: SkdFilterExpr$[] = [
        ...(baseSettings.fixedFilter ?? []),
        ...(effectiveOptions.fixedSettings?.fixedFilter ?? []),
        ...(effectiveOptions.fixedSettings?.filter ?? []),
    ].map(markFixed)

    const rawBaseFilters = (baseSettings.filter ?? []).filter(f => f.use !== false)
    const rawUserFilters = (userSettings?.filter ?? []).filter(f => f.use !== false)

    const fixedConjuncts = flattenAndFilters(rawFixed)
    const userConjuncts = flattenAndFilters([...rawBaseFilters, ...rawUserFilters])

    const keptUserFilters: SkdFilterExpr$[] = []
    for (const uf of userConjuncts) {
        const uEq = isSimplePositiveEq(uf)
        if (uEq) {
            const conflictFixed = fixedConjuncts.find(ff => {
                const fEq = isSimplePositiveEq(ff)
                return fEq && fEq.field.toLowerCase() === uEq.field.toLowerCase() && !typedValueEqual(fEq.value, uEq.value)
            })
            if (conflictFixed) {
                const fEq = isSimplePositiveEq(conflictFixed)!
                diagnostics.push({
                    code: "fixed_filter_conflict",
                    severity: "warning",
                    field: uEq.field,
                    message: `User filter '${uEq.field} = ${String(uEq.value.raw)}' conflicts with fixed filter '${fEq.field} = ${String(fEq.value.raw)}'; fixed filter preserved without weakening`,
                })
                // Keep both? Never weaken fixed filter! Keeping fixed filter strictly intact
                // and also keeping user filter means conjunction is empty rather than weakened.
                keptUserFilters.push(uf)
                continue
            }
            const redundantFixed = fixedConjuncts.find(ff => {
                const fEq = isSimplePositiveEq(ff)
                return fEq && fEq.field.toLowerCase() === uEq.field.toLowerCase() && typedValueEqual(fEq.value, uEq.value)
            })
            if (redundantFixed) continue
        }
        keptUserFilters.push(uf)
    }

    const combinedRootFilters: SkdFilterExpr$[] = [...fixedConjuncts, ...keptUserFilters]

    // -----------------------------------------------------------------------
    // 4. Formulas (`formulas` / `total_fields`) Parse & Type Validation
    // -----------------------------------------------------------------------
    const rawFormulas = [...(schemaInput.formulas ?? []), ...(schemaInput.total_fields ?? [])]
    const compiledFormulas: SkdLevelFormulaPlan$[] = []
    const formulaDeps = new Set<string>()
    const formulaAstByPath = new Map<string, SkdExprAst$>()

    for (const fInput of rawFormulas) {
        const { scope, scopeKind } = normalizeFormulaScope(fInput.scope)
        try {
            const ast = parseSkdExpression$(fInput.expression)
            const exprDiags = validateExpressionTypes$(ast, fieldKinds, fInput.dataPath)
            diagnostics.push(...exprDiags)
            extractExpressionFields$(ast, formulaDeps)
            compiledFormulas.push({
                dataPath: fInput.dataPath,
                expression: fInput.expression,
                ast,
                scope,
                scopeKind,
            })
            if (!formulaAstByPath.has(fInput.dataPath)) {
                formulaAstByPath.set(fInput.dataPath, ast)
            }
            if (!fieldKinds.has(fInput.dataPath)) {
                const inferred = inferExprKind(ast, fieldKinds)
                if (inferred !== "any") fieldKinds.set(fInput.dataPath, inferred)
            }
        } catch (err) {
            diagnostics.push({
                code: "invalid_formula",
                severity: "error",
                field: fInput.dataPath,
                message: err instanceof Error ? err.message : String(err),
            })
        }
    }

    // -----------------------------------------------------------------------
    // 5. Record Key Detection (D01) & `detailMode`
    // -----------------------------------------------------------------------
    const declaredKeys = schemaInput.recordKeyFields ?? fields.filter(f => f.isHiddenKey).map(f => f.dataPath)
    const validRecordKeys = declaredKeys.filter(k => fieldByPath.has(k) || fieldByName.has(k))
    const hasReliableRecordKey = validRecordKeys.length > 0
    const recordKeySet = new Set(validRecordKeys)

    // Public (visible) selectable fields exclude hidden keys
    const publicFields = fields.filter(f => !f.isHiddenKey && !recordKeySet.has(f.dataPath))
    const defaultDetailMode: "records" | "aggregated" =
        userSettings?.detailMode ?? baseSettings.detailMode ?? "aggregated"

    // -----------------------------------------------------------------------
    // 6. Structure Compilation & Auto Expansion:
    //    AutoGroup -> AutoSelection -> AutoOrder
    // -----------------------------------------------------------------------
    const rawStructure: SkdStructureNodeInput$[] = userSettings?.structure
        ?? baseSettings.structure
        ?? [{ id: "details_1", name: "Details", kind: "details", autoSelection: true, autoOrder: true, detailMode: defaultDetailMode }]

    const topSelection = userSettings?.selection ?? baseSettings.selection ?? []
    const topOrder = userSettings?.order ?? baseSettings.order ?? []
    const hasAutoGroupGlobal = rawStructure.some(n => n.autoGroup)

    const dimensionFieldPaths = publicFields
        .filter(f => f.role?.dimension || (!f.isCalculated && f.scalarKind !== "decimal" && !formulaAstByPath.has(f.dataPath)))
        .map(f => f.dataPath)
    const resourceFieldPaths = [
        ...publicFields.filter(f => f.scalarKind === "decimal" || formulaAstByPath.has(f.dataPath)).map(f => f.dataPath),
        ...compiledFormulas.map(f => f.dataPath).filter(dp => !publicFields.some(pf => pf.dataPath === dp)),
    ]
    const allVisibleDefaultCols = [
        ...dimensionFieldPaths,
        ...resourceFieldPaths.filter(r => !dimensionFieldPaths.includes(r)),
    ]

    let nodeSeq = 0
    let usesRecordsMode = false
    const hiddenDependencyFields = new Set<string>()

    function compileNode(
        input: SkdStructureNodeInput$,
        ancestorGroupFields: string[],
    ): SkdStructureNodePlan$ {
        nodeSeq++
        const id = input.id ?? `node_${nodeSeq}`
        const detailMode: "records" | "aggregated" = input.detailMode ?? defaultDetailMode

        // Step A: AutoGroup
        let groupFields = [...(input.groupFields ?? [])]
        if (input.autoGroup && groupFields.length === 0 && input.kind === "group") {
            groupFields = dimensionFieldPaths.slice(0, 1)
        }
        if (input.kind === "details" && detailMode === "records") {
            usesRecordsMode = true
            for (const rk of validRecordKeys) hiddenDependencyFields.add(rk)
            if (!hasReliableRecordKey) {
                diagnostics.push({
                    code: "missing_record_key",
                    severity: "warning",
                    node: input.name,
                    message: `Detail node '${input.name}' uses detailMode='records' but no reliable record key is defined`,
                })
            }
        }

        // Step B: AutoSelection (AFTER AutoGroup)
        const autoSelection = input.autoSelection ?? (input.selection === undefined && topSelection.length === 0)
        let selection: string[]
        if (input.selection && input.selection.length > 0) {
            selection = input.selection.filter(s => !recordKeySet.has(s) || !fieldByPath.get(s)?.isHiddenKey)
        } else if (topSelection.length > 0) {
            selection = topSelection.filter(s => !recordKeySet.has(s) || !fieldByPath.get(s)?.isHiddenKey)
        } else if (autoSelection) {
            if (input.kind === "group") {
                const cols = [...groupFields]
                for (const r of resourceFieldPaths) {
                    if (!cols.includes(r)) cols.push(r)
                }
                selection = cols
            } else {
                selection = [...allVisibleDefaultCols]
            }
        } else {
            selection = []
        }

        // Step C: AutoOrder (AFTER AutoSelection)
        const autoOrder = input.autoOrder ?? (input.order === undefined && topOrder.length === 0)
        let order: { field: string; dir: "asc" | "desc" }[]
        if (input.order && input.order.length > 0) {
            order = [...input.order]
        } else if (topOrder.length > 0) {
            order = [...topOrder]
        } else if (autoOrder) {
            if (input.kind === "group" && groupFields.length > 0) {
                order = groupFields.map(f => ({ field: f, dir: "asc" as const }))
            } else {
                const orderBase = selection.filter(f => fieldKinds.get(f) !== "decimal" && !formulaAstByPath.has(f))
                order = (orderBase.length > 0 ? orderBase.slice(0, 1) : selection.slice(0, 1))
                    .map(f => ({ field: f, dir: "asc" as const }))
            }
        } else {
            order = []
        }

        const nextAncestors = [...ancestorGroupFields, ...groupFields]
        const resolvedFormulas = resolveFormulasForNode(compiledFormulas, ancestorGroupFields, groupFields, false)

        const planNode: SkdStructureNodePlan$ = {
            id,
            name: input.name,
            kind: input.kind,
            groupFields,
            ...(input.groupType ? { groupType: input.groupType } : {}),
            ...(input.hierarchyParentField !== undefined ? { hierarchyParentField: input.hierarchyParentField } : {}),
            detailMode,
            autoGroup: input.autoGroup,
            selection,
            autoSelection,
            order,
            autoOrder,
            recordsFilter: [...(input.recordsFilter ?? [])],
            groupFilter: [...(input.groupFilter ?? [])],
            totalsPlacement: input.totalsPlacement ?? "end",
            periodAddition: input.periodAddition ?? null,
            ...(input.chartConfig ? { chartConfig: input.chartConfig } : {}),
            resolvedFormulas,
        }

        if (input.children && input.children.length > 0) {
            planNode.children = input.children.map(c => compileNode(c, nextAncestors))
        }
        if (input.rows && input.rows.length > 0) {
            planNode.rows = input.rows.map(r => compileNode(r, nextAncestors))
        }
        if (input.columns && input.columns.length > 0) {
            planNode.columns = input.columns.map(c => compileNode(c, nextAncestors))
        }
        return planNode
    }

    const structure = rawStructure.map(n => compileNode(n, []))
    if (hasAutoGroupGlobal && structure.length === 0) {
        diagnostics.push({
            code: "empty_structure",
            severity: "warning",
            message: "AutoGroup produced an empty report structure",
        })
    }

    // -----------------------------------------------------------------------
    // 7. Template Binding Validation
    //    Priority: 3 (explicit node name) > 2 (field path) > 1 (auto)
    // -----------------------------------------------------------------------
    const templateCatalog = new Map<string, Map<string, SkdTemplateSectionDef$>>()
    for (const tpl of schemaInput.templates ?? []) {
        const secMap = new Map<string, SkdTemplateSectionDef$>()
        for (const s of tpl.sections) secMap.set(s.name, s)
        templateCatalog.set(tpl.name, secMap)
    }

    const allNodeNames = collectAllStructureNodeNames(structure)
    const rawBindings: SkdTemplateBindingPlan$[] = [
        ...(schemaInput.field_templates ?? []),
        ...(schemaInput.group_templates ?? []),
        ...(schemaInput.group_header_templates ?? []),
        ...(schemaInput.total_fields_templates ?? []),
    ]

    const validatedTemplates: SkdTemplateBindingPlan$[] = []
    const bindingKeys = new Map<string, SkdTemplateBindingPlan$>()

    for (const b of rawBindings) {
        const computedPriority: 1 | 2 | 3 = b.groupName
            ? 3
            : (b.field || (b.groupFields && b.groupFields.length > 0))
                ? 2
                : 1
        const normalized: SkdTemplateBindingPlan$ = {
            ...b,
            priority: b.priority ?? computedPriority,
        }

        // Validate referenced section exists in template catalog (when catalog provided)
        if (templateCatalog.size > 0) {
            const secMap = templateCatalog.get(normalized.templateName)
            const sectionDef = secMap?.get(normalized.sectionName)
            if (!secMap || !sectionDef) {
                diagnostics.push({
                    code: "unknown_template_section",
                    severity: "error",
                    node: normalized.groupName ?? undefined,
                    field: normalized.field ?? undefined,
                    message: `Template section '${normalized.templateName}.${normalized.sectionName}' does not exist`,
                })
            } else {
                // Validate required parameters and type compatibility
                const providedByName = new Map<string, SkdTemplateParamPlan$>()
                for (const p of normalized.parameters) providedByName.set(p.name, p)

                for (const reqParam of sectionDef.parameters ?? []) {
                    const provided = providedByName.get(reqParam.name)
                    if (reqParam.required && !provided) {
                        diagnostics.push({
                            code: "missing_template_parameter",
                            severity: "error",
                            node: normalized.groupName ?? undefined,
                            message: `Missing required parameter '${reqParam.name}' for template section '${normalized.templateName}.${normalized.sectionName}'`,
                        })
                        continue
                    }
                    if (provided && reqParam.expectedType) {
                        try {
                            const ast = parseSkdExpression$(provided.expression)
                            const actual = inferExprKind(ast, fieldKinds)
                            if (actual !== "any" && !isCompatibleScalar(reqParam.expectedType, actual)) {
                                diagnostics.push({
                                    code: "incompatible_template_parameter_type",
                                    severity: "error",
                                    node: normalized.groupName ?? undefined,
                                    field: provided.name,
                                    message: `Parameter '${provided.name}' for '${normalized.templateName}.${normalized.sectionName}' expects '${reqParam.expectedType}' but got '${actual}'`,
                                })
                            }
                        } catch {
                            // Expression might be plain label/text; ignore parse failure unless type explicitly fails
                        }
                    }
                }
            }
        }

        // Check node name exists if explicit node binding
        if (normalized.groupName && !allNodeNames.has(normalized.groupName) && normalized.groupName.toLowerCase() !== "overall") {
            // Note: do not error silently if someone binds to a node name in a different variant, warn cleanly
        }

        // Detect ambiguous duplicate binding at identical specificity
        const specificityKey = [
            normalized.kind,
            normalized.areaRole,
            normalized.priority,
            normalized.groupName ?? "",
            (normalized.groupFields ?? []).join(","),
            normalized.field ?? "",
            normalized.groupName2 ?? "",
            (normalized.groupFields2 ?? []).join(","),
            normalized.areaRole2 ?? "",
        ].join("|")

        if (bindingKeys.has(specificityKey)) {
            diagnostics.push({
                code: "ambiguous_template_binding",
                severity: "error",
                node: normalized.groupName ?? undefined,
                field: normalized.field ?? undefined,
                message: `Ambiguous template binding for '${normalized.kind}/${normalized.areaRole}' at priority ${normalized.priority}`,
            })
        } else {
            bindingKeys.set(specificityKey, normalized)
        }

        validatedTemplates.push(normalized)
    }

    // Sort highest priority first (3 > 2 > 1)
    validatedTemplates.sort((a, b) => b.priority - a.priority)

    // -----------------------------------------------------------------------
    // 8. Balance Plan & Required Hidden Fields (SKB-01: no platform drillDownTargets)
    // -----------------------------------------------------------------------
    const roleRequiredFields = fields.filter(f => f.role?.required).map(f => f.dataPath)
    const balancePairs: SkdBalancePairPlan$[] = schemaInput.balance?.pairs ?? []
    const pairedBalanceFields = balancePairs.flatMap(p => [p.openingField, p.closingField, ...(p.turnoverField ? [p.turnoverField] : [])])
    const balance: SkdBalancePlan$ = {
        enabled: Boolean(schemaInput.balance?.enabled),
        sourceKind: schemaInput.balance?.sourceKind ?? "ledger_dataset",
        boundaryMode: schemaInput.balance?.boundaryMode ?? "movements_and_boundaries",
        enforceContinuity: schemaInput.balance?.enforceContinuity ?? true,
        dimensionKeys: schemaInput.balance?.dimensionKeys ?? [],
        requiredHiddenFields: [
            ...(schemaInput.balance?.requiredHiddenFields ?? []),
            ...roleRequiredFields,
        ],
        periodFields: schemaInput.balance?.periodFields ?? [],
        pairs: balancePairs,
        calendarAddition: schemaInput.balance?.calendarAddition ?? null,
    }
    for (const rf of balance.requiredHiddenFields) hiddenDependencyFields.add(rf)

    // -----------------------------------------------------------------------
    // 10. Collect All Dependencies & Run Query Analyzer (if queryText given)
    // -----------------------------------------------------------------------
    const selSet = new Set<string>()
    const grpSet = new Set<string>()
    const ordSet = new Set<string>()
    collectStructureFields(structure, selSet, grpSet, ordSet)

    const filterInputs: SkdFilterInput$[] = combinedRootFilters.map(expr => ({
        scope: "auto",
        expr,
    }))
    collectNodeFilterInputs(structure, filterInputs, true)

    let compiledSql: string | undefined
    let joins: SkdCompiledPlan$["joins"] = []
    let derefNodes: SkdCompiledPlan$["derefNodes"] = []
    let filterScopes: SkdCompiledPlan$["filterScopes"] = []

    if (schemaInput.queryText && schemaInput.queryText.trim()) {
        // The analyzer sees SQL aliases. Keep the logical paths for the
        // executor, including when a projection participates in an optional join.
        const column = (name:string) => fieldByPath.get(name)?.field ?? name
        const filterColumns = (expr:SkdFilterExpr$): SkdFilterExpr$ => expr.kind === "group"
            ? {...expr,items:expr.items.map(filterColumns)} : {...expr,field:column(expr.field)}
        const analysis = analyzeAndRewriteQuery$({
            queryText: schemaInput.queryText,
            language: schemaInput.language,
            aliasToTable: schemaInput.aliasToTable,
            preAggregatedFields: schemaInput.preAggregatedFields,
            virtualTableDimensions: schemaInput.virtualTableDimensions,
            virtualTableResources: schemaInput.virtualTableResources,
            virtualTableAttributeRefs: schemaInput.virtualTableAttributeRefs,
            refResolver: effectiveOptions.refResolver ?? schemaInput.refResolver,
            isOpaqueFallback: effectiveOptions.isOpaqueFallback,
            dependencies: {
                selection: [...selSet].map(column),
                groups: [...grpSet].map(column),
                resources: [...formulaDeps, ...resourceFieldPaths].map(column),
                filters: filterInputs.map(f=>({...f,expr:filterColumns(f.expr)})),
                order: [...ordSet].map(column),
                roleRequired: roleRequiredFields.map(column),
                pairedBalanceFields: pairedBalanceFields.map(column),
                drillDownParams: [],
                hiddenRecordKey: usesRecordsMode ? validRecordKeys.map(column) : [],
            },
        })
        compiledSql = analysis.rewrittenSql
        joins = analysis.joins
        derefNodes = analysis.derefGraph.nodes
        filterScopes = analysis.filterPlacements.placements
        diagnostics.push(...analysis.diagnostics)
    } else {
        // Still produce filterScopes for in-memory executor
        filterScopes = filterInputs.map(fi => ({
            placement:
                fi.scope === "group_records_filter"
                    ? "group_records_filter"
                    : fi.scope === "group_aggregate_filter"
                        ? "group_aggregate_filter"
                        : "dataset_filter",
            groupNodeName: fi.groupNodeName ?? null,
            groupFieldPath: fi.groupFieldPath ?? null,
            expr: fi.expr,
            reason: `Compiled ${fi.scope} predicate`,
        }))
    }

    return {
        reportCode: schemaInput.reportCode,
        reportName: schemaInput.reportName ?? schemaInput.reportCode,
        schemaVersion: schemaInput.schemaVersion ?? 1,
        variantName: selectedVariantName,
        language: schemaInput.language ?? "sql",
        sourceSql: schemaInput.queryText,
        compiledSql,
        fields,
        hiddenDependencyFields: [...hiddenDependencyFields],
        recordKeyFields: validRecordKeys,
        hasReliableRecordKey,
        joins,
        derefNodes,
        parameters,
        parameterDefs,
        filterScopes,
        balance,
        formulas: compiledFormulas,
        structure,
        templates: validatedTemplates,
        rowLimit: effectiveOptions.rowLimit ?? schemaInput.rowLimit ?? 10000,
        diagnostics,
        effectiveSettingsSource,
        variantsMismatchDiagnostic,
    }
}
