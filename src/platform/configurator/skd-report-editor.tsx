/**
 * SKDI-08a: Materialized SKD Report Designer configurator dialog
 * (`sys_ui_skd_report_designer extends md_form` + `openSkdReportDesigner$`)
 * backed by the pure headless `SkdDesignerDraft$` state machine.
 *
 * Guarantees:
 *   - Entry guard (`checkSkdDesignerEntry$`) requires a clean saved metadata tree
 *     and published PostgreSQL base (`pg_version > 0`).
 *   - Dirty edits INSIDE the open dialog never block repeated `Describe` calls.
 *   - `Cancel` discards all edits completely (original tree, files, and PG untouched).
 *   - `OK` validates the draft (refuses if stale, version conflict, duplicate alias,
 *     missing parameter type, unconfirmed mapping, or broken link) and returns the
 *     updated draft DTO to configurator tree memory ONLY (no file writes, no PG writes).
 */

import { useState, type ReactNode } from "react"
import type { MdModelClassSpec, SpecStatic } from "src/platform/types/types"
import type { FForm } from "src/platform/ui/contracts/types-ui"
import { AppearancePanel } from "src/platform/query/list-options"
import { ensureDollarSuffix$ } from "src/platform/skd/schema-compiler"
import {
    attr_scalar,
    type Md_form,
    type md_object,
    type Md_root,
    md_form,
    registerType,
    sys_bool,
    sys_string,
    value_list_item_any,
} from "src/platform/metadata/metadata"
import { attr_table_wrapper as RuntimeAttrTable } from "src/platform/metadata/tree-wrappers"
import { ui_enum_child_form_items_group } from "src/platform/ui/model/ui-enums"
import type { Sys_ui_form_parameters } from "src/platform/ui/model/ui-forms"
import {
    sys_ui_f_button,
    sys_ui_f_field_check_box,
    sys_ui_f_field_input,
    sys_ui_f_field_label,
    sys_ui_f_group_command_bar,
    sys_ui_f_group_page,
    sys_ui_f_group_pages,
    sys_ui_f_group_usual,
    sys_ui_form_command,
} from "src/platform/ui/model/ui-items"
import { withObjectCommandErrors$ } from "src/platform/ui/form/standard-object-actions"
import { invalidateUI } from "src/platform/runtime/globals"
import {
    SkdDescribeController$,
    type SkdDescribeConflict$,
    type SkdDescribeControllerOptions$,
    type SkdDescribeOutcomeReason$,
    type SkdDescribeParamInput$,
    type SkdDescribeResult$,
    type SkdDescribeTransport$,
    type SkdRegisterCompilerContext$,
} from "./skd-describe-client.ts"
import {
    applyConfirmedMapping$,
    computeNewLogicalId$,
    inferScalarKindFromDescribe$,
    mergeDescribedFields$,
    type SkdBrokenLink$,
    type SkdMergeFixedSettingRef$,
    type SkdMergeParamDef$,
    type SkdMergeResourceRef$,
    type SkdMergeSchemaDeps$,
    type SkdMergeTemplateRef$,
    type SkdMergeTotalFieldRef$,
    type SkdMergeVariantDeps$,
    type SkdPendingMapping$,
} from "./skd-field-merge.ts"
import type {
    SkdDescribeField$,
    SkdDescribeResponse$,
    SkdDiagnostic$,
    SkdFieldDescriptor$,
    SkdTemplateBindingPlan$,
    SkdReportSchemaDto$, SkdReportSchemaBalanceConfigDto$,
    SkdTypedValue$,
    SkdFieldRole$,
    SkdScalarKind$,
} from "../skd/types.ts"

// ---------------------------------------------------------------------------
// Headless Entry Guard & Draft DTO Contracts
// ---------------------------------------------------------------------------

export type SkdDesignerEntryBlockReason$ = "dirty_tree" | "unpublished_base"

export interface SkdDesignerEntryCheckResult$ {
    ok: boolean
    reason?: SkdDesignerEntryBlockReason$
    message?: string
}

/**
 * Entry guard for opening the SKD Report Designer.
 * Requires a clean saved metadata tree and a published base configuration (`V > 0`).
 * Note: edits made INSIDE the open dialog never block repeated `Describe` calls.
 */
export function checkSkdDesignerEntry$(
    isTreeDirty: boolean,
    publishedPgVersion: number,
): SkdDesignerEntryCheckResult$ {
    if (isTreeDirty) {
        return {
            ok: false,
            reason: "dirty_tree",
            message: "Save or discard pending metadata tree changes before opening the SKD Report Designer.",
        }
    }
    if (!Number.isInteger(publishedPgVersion) || publishedPgVersion <= 0) {
        return {
            ok: false,
            reason: "unpublished_base",
            message: "Publish the base configuration to PostgreSQL (pg_version > 0) before opening the SKD Report Designer.",
        }
    }
    return { ok: true }
}

export interface SkdFieldFolderDto$ {
    parent?: string | null
    title: string
    dataPath: string
    restrictions?: {
        field?: boolean | null
        condition?: boolean | null
        order?: boolean | null
        group?: boolean | null
    } | null
}

export interface SkdDesignerParameterDto$ {
    name: string
    title: string
    valueType: string
    scalarKind?: SkdScalarKind$
    defaultValue?: string | number | boolean | null
    required: boolean
    useRestriction?: boolean
    use?: "auto" | "always"
    expression?: string
    valueListAllowed?: boolean
    denyIncompleteValues?: boolean
    autoDetected?: boolean
    needsTypeClarification?: boolean
}

export interface SkdDesignerTotalFieldDto$ {
    dataPath: string
    expression: string
    groups: string[]
}

export interface SkdDesignerFilterItemDto$ {
    field: string
    comparison: string
    groupField?: string
    value?: string | number | boolean | null
    use: boolean
    fromFixed?: boolean
    parameterName?: string
}

export interface SkdDesignerOrderItemDto$ {
    field: string
    direction: "asc" | "desc"
    use: boolean
}

export interface SkdDesignerOutputParamDto$ {
    name: string
    value: string
    use: boolean
}

export interface SkdDesignerConditionalAppearanceDto$ {
    presentation: string
    use: boolean
    fields: string[]
    filter: SkdDesignerFilterItemDto$[]
    styleText?: string
}

export interface SkdDesignerPeriodAdditionDto$ {
    field: string
    additionType: string
    beginOfPeriod?: string | null
    endOfPeriod?: string | null
}

export interface SkdDesignerStructureNodeDto$ {
    id: string
    name: string
    kind: "group" | "table"
    groupFields: string[]
    detailMode?: "records" | "aggregated"
    periodAddition?: SkdDesignerPeriodAdditionDto$ | null
    selection: string[]
    filter: SkdDesignerFilterItemDto$[]
    order: SkdDesignerOrderItemDto$[]
    outputParameters: SkdDesignerOutputParamDto$[]
    conditionalAppearance: SkdDesignerConditionalAppearanceDto$[]
    children?: SkdDesignerStructureNodeDto$[]
    rows?: SkdDesignerStructureNodeDto$[]
    columns?: SkdDesignerStructureNodeDto$[]
}

export interface SkdDesignerVariantDto$ {
    name: string
    presentation: string
    structure: SkdDesignerStructureNodeDto$[]
    selection: string[]
    filter: SkdDesignerFilterItemDto$[]
    order: SkdDesignerOrderItemDto$[]
    outputParameters: SkdDesignerOutputParamDto$[]
    conditionalAppearance: SkdDesignerConditionalAppearanceDto$[]
    resources: SkdMergeResourceRef$[]
    groupFields?: string[]
    pivot?: { rowField: string; colField: string } | null
    detailMode?: "records" | "aggregated"
    includeDetails?: boolean
    totalsPlacement?: "begin" | "end" | "none"
    templateBindings?: SkdTemplateBindingPlan$[]
    balanceConfig?: SkdReportSchemaBalanceConfigDto$
    queryLanguage?: "sql" | "onec"
    queryText?: string
}

export interface SkdDesignerFixedSettingsDto$ {
    selection: string[]
    filter: SkdDesignerFilterItemDto$[]
    order: SkdDesignerOrderItemDto$[]
    parameters: string[]
    outputParameters: SkdDesignerOutputParamDto$[]
    conditionalAppearance: SkdDesignerConditionalAppearanceDto$[]
}

export interface SkdDesignerTemplateParamDto$ {
    name: string
    expression: string
    isDetails: boolean
    detailsField?: string | null
    action: "none" | "drill_down" | "open_value" | "open_report" | "filter" | "order" | "group"
    targetReport?: string | null
    targetVariant?: string | null
    required: boolean
}

export interface SkdDesignerTemplateDto$ {
    name: string
    templateName: string
    section: string
    parameters: SkdDesignerTemplateParamDto$[]
}

export interface SkdDesignerFieldTemplateDto$ {
    field: string
    template: string
}

export interface SkdDesignerGroupTemplateDto$ {
    groupName: string
    groupFields: string[]
    template: string
    templateType:
        | "header"
        | "footer"
        | "hierarchical_header"
        | "hierarchical_footer"
        | "overall_header"
        | "overall_footer"
}

export interface SkdDesignerTotalFieldsTemplateDto$ {
    groupName1: string
    groupFields1: string[]
    templateType1: string
    groupName2: string
    groupFields2: string[]
    templateType2: string
    template: string
}

export interface SkdReportDraftDto$ {
    reportCode: string
    reportName: string
    pgVersion: number
    queryLanguage: "sql" | "onec"
    queryText: string
    autoFill: boolean
    useQueryGroupIfPossible: boolean
    recordKeyFields: string[]
    fields: SkdFieldDescriptor$[]
    folders: SkdFieldFolderDto$[]
    parameters: SkdDesignerParameterDto$[]
    totalFields: SkdDesignerTotalFieldDto$[]
    variants: SkdDesignerVariantDto$[]
    fixedSettings: SkdDesignerFixedSettingsDto$
    templates: SkdDesignerTemplateDto$[]
    fieldTemplates: SkdDesignerFieldTemplateDto$[]
    groupTemplates: SkdDesignerGroupTemplateDto$[]
    groupHeaderTemplates: SkdDesignerGroupTemplateDto$[]
    totalFieldsTemplates: SkdDesignerTotalFieldsTemplateDto$[]
}

export interface SkdDesignerValidationResult$ {
    ok: boolean
    errors: SkdDiagnostic$[]
    warnings: SkdDiagnostic$[]
}

export interface SkdDesignerDraftOptions$ {
    templateCatalog?: Record<string, Record<string, string[]>>
    inheritedBindings?: SkdTemplateBindingPlan$[]
    draftId?: string
    expectedPgVersion?: number
    transport?: SkdDescribeTransport$
    endpointUrl?: string
    registerCompilerContext?: SkdRegisterCompilerContext$
    controller?: SkdDescribeController$
}

export interface SkdDesignerDescribeResult$ {
    reason: SkdDescribeOutcomeReason$
    applied: boolean
    skipped: boolean
    stale: boolean
    conflict: SkdDescribeConflict$ | null
    error: SkdDescribeResponse$["error"]
    brokenLinks: SkdBrokenLink$[]
    pendingMappings: SkdPendingMapping$[]
    availableCandidates: SkdDescribeField$[]
    duplicateAliases: string[]
}

export interface SkdDesignerAcceptResult$ {
    ok: boolean
    dto?: SkdReportDraftDto$
    validation: SkdDesignerValidationResult$
}

export interface SkdDesignerCancelResult$ {
    ok: false
    cancelled: true
    snapshot: SkdReportDraftDto$
}

export type SkdDesignerFieldPatch$ = Partial<
    Pick<SkdFieldDescriptor$, "dataPath" | "title" | "folder" | "restrictions" | "appearance" | "role">
>

function deepClone$<T>(value: T): T {
    if (value === undefined) return value
    return JSON.parse(JSON.stringify(value)) as T
}

function defaultTitle$(alias: string): string {
    const cleaned = alias.replace(/\$+$/, "").replace(/_/g, " ").trim()
    if (!cleaned) return alias
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function scalarKindFromValueType$(valueType: string): SkdScalarKind$ | undefined {
    const t = valueType.trim().toLowerCase()
    if (!t) return undefined
    if (t === "boolean" || t === "bool" || t === "sys_bool") return "boolean"
    if (t.startsWith("int") || t === "smallint" || t === "bigint" || t === "sys_integer") return "integer"
    if (t.startsWith("numeric") || t.startsWith("decimal") || t === "real" || t === "double precision" || t === "sys_number") return "decimal"
    if (t === "date" || t === "sys_date") return "date"
    if (t.startsWith("timestamp") || t === "sys_timestamp" || t === "sys_data_time") return "timestamp"
    if (t === "uuid" || t.startsWith("d_ref_") || t === "ref") return "ref"
    if (t === "text" || t.startsWith("varchar") || t.startsWith("char") || t.startsWith("sys_string") || t === "string") return "string"
    return undefined
}

function sqlTypeForParam$(param: SkdDesignerParameterDto$): string | undefined {
    if (param.valueType && param.valueType.trim()) return param.valueType.trim()
    switch (param.scalarKind) {
        case "decimal": return "numeric"
        case "integer": return "integer"
        case "boolean": return "boolean"
        case "date": return "date"
        case "timestamp": return "timestamp"
        case "ref": return "uuid"
        case "string": return "text"
        default: return undefined
    }
}

function collectStructureDeps$(
    nodes: readonly SkdDesignerStructureNodeDto$[],
    out: {
        fields: Set<string>
        groups: Set<string>
        filters: Set<string>
        orders: Set<string>
    },
): void {
    for (const node of nodes) {
        for (const gf of node.groupFields) if (gf) out.groups.add(gf)
        if (node.periodAddition?.field) out.groups.add(node.periodAddition.field)
        for (const sf of node.selection) if (sf) out.fields.add(sf)
        for (const fl of node.filter) if (fl.field) out.filters.add(fl.field)
        for (const or of node.order) if (or.field) out.orders.add(or.field)
        for (const ca of node.conditionalAppearance ?? []) {
            for (const f of ca.fields ?? []) if (f) out.fields.add(f)
            for (const fl of ca.filter ?? []) if (fl.field) out.filters.add(fl.field)
        }
        if (node.children) collectStructureDeps$(node.children, out)
        if (node.rows) collectStructureDeps$(node.rows, out)
        if (node.columns) collectStructureDeps$(node.columns, out)
    }
}

function isFieldRefMatch$(token: string, fields: readonly SkdFieldDescriptor$[]): boolean {
    if (!token) return false
    return fields.some(f => f.field === token || f.dataPath === token)
}

function extractExpressionIdentifiers$(expression: string): string[] {
    if (!expression) return []
    const keywords = new Set([
        "sum", "avg", "average", "min", "max", "count", "distinct", "stddev", "variance",
        "case", "when", "then", "else", "end", "and", "or", "not", "null", "true", "false",
        "cast", "as", "coalesce", "nullif", "abs", "round", "ceil", "floor", "if",
    ])
    const matches = expression.match(/[A-Za-z_][A-Za-z0-9_$]*/g) ?? []
    const seen = new Set<string>()
    const result: string[] = []
    for (const m of matches) {
        if (keywords.has(m.toLowerCase())) continue
        if (seen.has(m)) continue
        seen.add(m)
        result.push(m)
    }
    return result
}

/** Write only user edits. A synthetic editor row, default caption or empty list
 * is not evidence that the corresponding source property should be replaced. */
export function balanceOverrides$(balance: SkdReportSchemaBalanceConfigDto$, fields: SkdReportSchemaDto$["totalFields"]) {
    const result = structuredClone(balance)
    if (result.formulas) result.formulas = result.formulas.filter(f => f.override || !fields.some(t =>
        (t.dataPath ?? t.name)===f.dataPath && (t.scopeKind ?? "universal")===f.scopeKind &&
        (f.scopeKind!=="field_path" || t.scope===f.scope) && t.expression.trim()===f.expression.trim()))
    return result
}

export function applyReportDraft$(source: Partial<SkdReportSchemaDto$>, before: SkdReportDraftDto$, after: SkdReportDraftDto$) {
    const output = structuredClone(source)
    const changed = (a:unknown, b:unknown) => JSON.stringify(a) !== JSON.stringify(b)
    const fresh = !source.queryText
    for (const key of ["queryText","queryLanguage","reportName","reportCode","recordKeyFields","autoFill","useQueryGroupIfPossible"] as const)
        if (fresh || changed(before[key],after[key])) Object.assign(output,{[key]:after[key]})
    if (fresh) output.version = 1
    if (fresh || changed(before.fields,after.fields)) output.fields = after.fields.map(f => {
        const prev = before.fields.find(old => old.logicalId === f.logicalId)
        const original = source.fields?.find(old => old.logicalId === f.logicalId)
        if (!original || !prev) return f
        const field = {...original}
        const sameColumn = before.queryText === after.queryText && prev.field === f.field && prev.scalarKind === f.scalarKind
        for (const key of Object.keys(f) as (keyof SkdFieldDescriptor$)[]) {
            if (f[key] == null && prev[key] == null) continue
            if (sameColumn && ["valueType","origin","precision","scale","ordinal"].includes(key)) continue
            if (changed(prev[key],f[key])) Object.assign(field,{[key]:f[key]})
        }
        return field
    })
    if (changed(before.folders,after.folders)) output.folders = after.folders.map(f => ({name:f.dataPath,title:f.title,parent:f.parent}))
    if (fresh || changed(before.parameters,after.parameters)) output.parameters = after.parameters.map(p => {
        const orig = source.parameters?.find(x => x.name === p.name)
        if (orig && !changed(before.parameters.find(x => x.name === p.name),p)) return orig
        const {defaultValue, ...rest} = p
        const scalarKind = p.scalarKind ?? scalarKindFromValueType$(p.valueType)
        if (!scalarKind) throw new Error(`Unknown parameter type for ${p.name}`)
        return {...orig, ...rest, scalarKind, defaultValue:defaultValue == null ? undefined : {kind:scalarKind,raw:defaultValue}}
    })
    if (fresh || changed(before.totalFields,after.totalFields)) output.totalFields = after.totalFields.flatMap(tf =>
        (tf.groups.length ? tf.groups : ["*"]).map(scope => {
            const orig = source.totalFields?.find(t => (t.dataPath ?? t.name) === tf.dataPath && (t.scope || "*") === scope)
            const scopeKind = scope === "*" ? "universal" as const : scope.toLowerCase() === "overall" ? "overall" as const : "field_path" as const
            if (orig?.expression === tf.expression) return orig
            return {...orig, name:orig?.name ?? tf.dataPath, dataPath:tf.dataPath, expression:tf.expression, scope, scopeKind, ast:undefined}
        }))
    if (fresh || changed(before.variants,after.variants)) output.variants = after.variants.map(v => {
        const prev = before.variants.find(x => x.name === v.name)
        const base = source.variants?.find(x => x.name === v.name)
        const settings = {...base?.settings}
        for (const key of ["selection","groupFields","pivot","detailMode","includeDetails","totalsPlacement","templateBindings","queryLanguage","queryText"] as const)
            if (changed(prev?.[key],v[key])) Object.assign(settings,{[key]:v[key]})
        if (changed(prev?.balanceConfig,v.balanceConfig)) settings.balanceConfig = v.balanceConfig
        if (changed(prev?.resources,v.resources)) settings.resources = v.resources.map(r => r.field)
        if (changed(prev?.order,v.order)) settings.order = v.order.filter(o=>o.use).map(o => ({field:o.field,dir:o.direction}))
        if (changed(prev?.filter,v.filter)) {
            if (base?.settings.filter?.some(f => f.kind === "group")) throw new Error("Nested filter groups cannot be flattened")
            const conditions = v.filter.map(f => ({kind:"cond" as const, field:f.field, op:f.comparison, use:f.use, groupField:f.groupField,
                value: typeof f.value === "object" && f.value !== null ? f.value :
                    {kind:after.fields.find(x=>x.dataPath === f.field)?.scalarKind ?? "string",raw:f.value}}))
            settings.filter = conditions.filter(f=>!f.groupField) as typeof settings.filter
            settings.groupFilters = conditions.filter(f=>f.groupField) as typeof settings.groupFilters
        }
        if (base?.settings.structure && changed(prev?.structure,v.structure))
            settings.structure = base.settings.structure.map((node,i) => ({...node, groupFields:v.structure[i].groupFields}))
        return {...base,name:v.name,...(prev?.presentation !== v.presentation ? {presentation:v.presentation} : {}),settings}
    })
    if (changed(before.totalFields,after.totalFields)) {
        // Drop only unchanged mirrors of the OLD rules. Explicit overrides survive.
        for (const settings of [output.defaultSettings, ...(output.variants ?? []).map(v=>v.settings)]) {
            if (settings?.balanceConfig) settings.balanceConfig=balanceOverrides$(settings.balanceConfig,source.totalFields ?? [])
        }
    }
    return output
}

function normalizeDraftDto$(input: SkdReportDraftDto$): SkdReportDraftDto$ {
    const cloned = deepClone$(input)
    return {
        reportCode: cloned.reportCode ?? "",
        reportName: cloned.reportName ?? "",
        pgVersion: cloned.pgVersion ?? 0,
        queryLanguage: cloned.queryLanguage ?? "sql",
        queryText: cloned.queryText ?? "",
        autoFill: cloned.autoFill !== false,
        useQueryGroupIfPossible: Boolean(cloned.useQueryGroupIfPossible),
        recordKeyFields: [...(cloned.recordKeyFields ?? [])],
        fields: (cloned.fields ?? []).map(f => ({ ...f })),
        folders: (cloned.folders ?? []).map(f => ({ ...f })),
        parameters: (cloned.parameters ?? []).map(p => ({ ...p })),
        totalFields: (cloned.totalFields ?? []).map(t => ({ ...t, groups: [...(t.groups ?? [])] })),
        variants: (cloned.variants ?? []).map(v => ({
            name: v.name,
            presentation: v.presentation ?? v.name,
            structure: v.structure ?? [],
            selection: [...(v.selection ?? [])],
            filter: [...(v.filter ?? [])],
            order: [...(v.order ?? [])],
            outputParameters: [...(v.outputParameters ?? [])],
            conditionalAppearance: [...(v.conditionalAppearance ?? [])],
            resources: [...(v.resources ?? [])],
            ...(v.groupFields !== undefined ? { groupFields: [...v.groupFields] } : {}),
            ...(v.pivot !== undefined ? { pivot: v.pivot ? { ...v.pivot } : null } : {}),
            ...(v.detailMode !== undefined ? { detailMode: v.detailMode } : {}),
            ...(v.includeDetails !== undefined ? { includeDetails: v.includeDetails } : {}),
            ...(v.totalsPlacement !== undefined ? { totalsPlacement: v.totalsPlacement } : {}),
            ...(v.templateBindings !== undefined ? { templateBindings: deepClone$(v.templateBindings) } : {}),
            ...(v.balanceConfig !== undefined ? { balanceConfig: deepClone$(v.balanceConfig) } : {}),
            ...(v.queryLanguage !== undefined ? { queryLanguage: v.queryLanguage } : {}),
            ...(v.queryText !== undefined ? { queryText: v.queryText } : {}),
        })),
        fixedSettings: {
            selection: [...(cloned.fixedSettings?.selection ?? [])],
            filter: [...(cloned.fixedSettings?.filter ?? [])],
            order: [...(cloned.fixedSettings?.order ?? [])],
            parameters: [...(cloned.fixedSettings?.parameters ?? [])],
            outputParameters: [...(cloned.fixedSettings?.outputParameters ?? [])],
            conditionalAppearance: [...(cloned.fixedSettings?.conditionalAppearance ?? [])],
        },
        templates: (cloned.templates ?? []).map(t => ({
            ...t,
            parameters: (t.parameters ?? []).map(p => ({ ...p })),
        })),
        fieldTemplates: (cloned.fieldTemplates ?? []).map(ft => ({ ...ft })),
        groupTemplates: (cloned.groupTemplates ?? []).map(gt => ({ ...gt, groupFields: [...(gt.groupFields ?? [])] })),
        groupHeaderTemplates: (cloned.groupHeaderTemplates ?? []).map(gt => ({ ...gt, groupFields: [...(gt.groupFields ?? [])] })),
        totalFieldsTemplates: (cloned.totalFieldsTemplates ?? []).map(tt => ({
            ...tt,
            groupFields1: [...(tt.groupFields1 ?? [])],
            groupFields2: [...(tt.groupFields2 ?? [])],
        })),
    }
}

/**
 * Pure headless draft state machine shared by the materialized `sys_ui_skd_report_designer`
 * dialog and `src/test/skd/check-skd-designer.mjs`.
 */
export class SkdDesignerDraft$ {
    private readonly originalSnapshot$: SkdReportDraftDto$
    private readonly initialParamNames$: Set<string>
    private readonly controller$: SkdDescribeController$
    private readonly listeners$ = new Set<() => void>()

    private data$: SkdReportDraftDto$
    private availableCandidates$: SkdDescribeField$[] = []
    private pendingMappings$: SkdPendingMapping$[] = []
    private removedFields$: SkdFieldDescriptor$[] = []
    private brokenLinks$: SkdBrokenLink$[] = []
    private duplicateAliases$: string[] = []
    private diagnostics$: SkdDiagnostic$[] = []
    private stale$ = false
    private conflict$: SkdDescribeConflict$ | null = null
    private lastError$: SkdDescribeResponse$["error"] = null
    private lastQueryHash$: string | null = null
    private lastValidQueryHash$: string | null = null
    private dirty$ = false
    private closed$ = false
    private disposed$ = false
    private lastMergeState$: ReturnType<typeof mergeDescribedFields$> | null = null
    private lastDescribedFields$: SkdDescribeField$[] | null = null

    selectedVariantIndex = 0
    readonly templateCatalog: Record<string,Record<string,string[]>>
    readonly inheritedBindings: SkdTemplateBindingPlan$[]

    constructor(initialDto: SkdReportDraftDto$, options: SkdDesignerDraftOptions$ = {}) {
        this.templateCatalog = options.templateCatalog ?? {}
        this.inheritedBindings = options.inheritedBindings ?? []
        const normalized = normalizeDraftDto$(initialDto)
        this.originalSnapshot$ = deepClone$(normalized)
        this.data$ = normalized
        this.initialParamNames$ = new Set(normalized.parameters.map(p => p.name))
        const expectedVersion = options.expectedPgVersion ?? normalized.pgVersion
        this.controller$ = options.controller ?? new SkdDescribeController$({
            draftId: options.draftId ?? `skd-designer:${normalized.reportCode || "report"}:${Date.now()}`,
            expectedPgVersion: expectedVersion,
            transport: options.transport,
            endpointUrl: options.endpointUrl,
            registerCompilerContext: options.registerCompilerContext,
            onStateChange: state => {
                this.stale$ = state.stale
                this.conflict$ = state.conflict
                this.lastError$ = state.lastError
                this.lastQueryHash$ = state.lastQueryHash
                this.lastValidQueryHash$ = state.lastValidQueryHash
                this.emit$()
            },
        })
        this.recomputeBrokenLinks()
    }

    // --- Observability ---

    subscribe(listener: () => void): () => void {
        this.listeners$.add(listener)
        return () => { this.listeners$.delete(listener) }
    }

    private emit$(): void {
        for (const listener of this.listeners$) listener()
    }

    private touch$(): void {
        this.dirty$ = true
        this.emit$()
    }

    // --- Read-only state accessors ---

    get original(): SkdReportDraftDto$ { return deepClone$(this.originalSnapshot$) }
    get data(): SkdReportDraftDto$ { return deepClone$(this.data$) }
    get isDirty(): boolean { return this.dirty$ }
    get isClosed(): boolean { return this.closed$ }
    get stale(): boolean { return this.stale$ }
    get conflict(): SkdDescribeConflict$ | null { return this.conflict$ ? { ...this.conflict$ } : null }
    get lastError(): SkdDescribeResponse$["error"] { return this.lastError$ ? { ...this.lastError$ } : null }
    get lastQueryHash(): string | null { return this.lastQueryHash$ }
    get lastValidQueryHash(): string | null { return this.lastValidQueryHash$ }
    get fields(): SkdFieldDescriptor$[] { return deepClone$(this.data$.fields) }
    get folders(): SkdFieldFolderDto$[] { return deepClone$(this.data$.folders) }
    get parameters(): SkdDesignerParameterDto$[] { return deepClone$(this.data$.parameters) }
    get totalFields(): SkdDesignerTotalFieldDto$[] { return deepClone$(this.data$.totalFields) }
    get variants(): SkdDesignerVariantDto$[] { return deepClone$(this.data$.variants) }
    get defaultVariant(): SkdDesignerVariantDto$ | null { return this.data$.variants[0] ? deepClone$(this.data$.variants[0]) : null }
    get fixedSettings(): SkdDesignerFixedSettingsDto$ { return deepClone$(this.data$.fixedSettings) }
    get templates(): SkdDesignerTemplateDto$[] { return deepClone$(this.data$.templates) }
    get availableCandidates(): SkdDescribeField$[] { return deepClone$(this.availableCandidates$) }
    get pendingMappings(): SkdPendingMapping$[] { return deepClone$(this.pendingMappings$) }
    get removedFields(): SkdFieldDescriptor$[] { return deepClone$(this.removedFields$) }
    get brokenLinks(): SkdBrokenLink$[] { return deepClone$(this.brokenLinks$) }
    get duplicateAliases(): string[] { return [...this.duplicateAliases$] }
    get diagnostics(): SkdDiagnostic$[] { return deepClone$(this.diagnostics$) }
    get expectedPgVersion(): number { return this.controller$.getState().expectedPgVersion }

    // --- Tab 1: Query & Fields ---

    setQuery(queryText: string, language?: "sql" | "onec"): void {
        this.data$.queryText = queryText
        if (language) this.data$.queryLanguage = language
        this.touch$()
    }

    setQueryLanguage(language: "sql" | "onec"): void {
        this.data$.queryLanguage = language
        this.touch$()
    }

    setAutoFill(autoFill: boolean): void {
        this.data$.autoFill = autoFill
        this.touch$()
    }

    setUseQueryGroupIfPossible(use: boolean): void {
        this.data$.useQueryGroupIfPossible = use
        this.touch$()
    }

    setRecordKeyFields(fields: readonly string[]): void {
        this.data$.recordKeyFields = [...fields]
        this.touch$()
    }

    private buildDescribeParams$(): SkdDescribeParamInput$[] {
        return this.data$.parameters.map(p => ({
            name: p.name,
            sqlType: sqlTypeForParam$(p),
        }))
    }

    /**
     * Runs Describe through `SkdDescribeController$`.
     * Dirty edits inside this open dialog NEVER block Describe calls.
     * Unchanged `queryHash` round-trips are skipped unless `force: true`.
     */
    async describe(opts: { force?: boolean } = {}): Promise<SkdDesignerDescribeResult$> {
        const result: SkdDescribeResult$ = await this.controller$.describe({
            language: this.data$.queryLanguage,
            queryText: this.data$.queryText,
            parameters: this.buildDescribeParams$(),
            force: opts.force,
        })

        this.lastQueryHash$ = result.state.lastQueryHash
        this.lastValidQueryHash$ = result.state.lastValidQueryHash
        this.stale$ = result.state.stale
        this.conflict$ = result.state.conflict
        this.lastError$ = result.state.lastError

        if (result.reason === "unchanged") {
            return {
                reason: "unchanged",
                applied: false,
                skipped: true,
                stale: this.stale$,
                conflict: this.conflict$,
                error: this.lastError$,
                brokenLinks: this.brokenLinks,
                pendingMappings: this.pendingMappings,
                availableCandidates: this.availableCandidates,
                duplicateAliases: this.duplicateAliases,
            }
        }

        if (result.reason === "ok" && result.applied) {
            this.lastDescribedFields$ = deepClone$(result.state.lastValidFields)
            this.mergeDetectedParameters$(result.state.detectedParameters)
            const schemaDeps = this.buildSchemaDeps()
            const mergeResult = mergeDescribedFields$(
                this.data$.fields,
                result.state.lastValidFields,
                schemaDeps,
                { autoFill: this.data$.autoFill },
            )
            this.lastMergeState$ = mergeResult
            this.data$.fields = mergeResult.fields
            this.availableCandidates$ = mergeResult.availableCandidates
            this.pendingMappings$ = mergeResult.pendingMappings
            this.removedFields$ = mergeResult.removedFields
            this.duplicateAliases$ = mergeResult.duplicateAliases
            this.diagnostics$ = [
                ...result.state.diagnostics,
                ...mergeResult.diagnostics,
            ]
            this.brokenLinks$ = this.collectAllBrokenLinks$(mergeResult.brokenLinks)
            this.touch$()
        } else {
            // Preserve queryText and last valid fields on Q3 error / version conflict
            this.diagnostics$ = [...result.state.diagnostics]
            this.emit$()
        }

        return {
            reason: result.reason,
            applied: result.applied,
            skipped: false,
            stale: this.stale$,
            conflict: this.conflict$,
            error: this.lastError$,
            brokenLinks: this.brokenLinks,
            pendingMappings: this.pendingMappings,
            availableCandidates: this.availableCandidates,
            duplicateAliases: this.duplicateAliases,
        }
    }

    onQueryBlur(): Promise<SkdDesignerDescribeResult$> {
        return this.describe()
    }

    onTabSwitch(): Promise<SkdDesignerDescribeResult$> {
        return this.describe()
    }

    private mergeDetectedParameters$(
        detected: readonly { name: string; inferredType: string | null; needsTypeClarification: boolean }[],
    ): void {
        if (!detected || detected.length === 0) return
        const isJsonbEnvelope$ = this.data$.queryLanguage === "sql" && /\$1\s*::\s*jsonb/i.test(this.data$.queryText)
        const byName = new Map(this.data$.parameters.map(p => [p.name, p]))
        for (const det of detected) {
            if (isJsonbEnvelope$ && det.name === "$1") continue
            const existing = byName.get(det.name)
            if (existing) {
                if (!existing.valueType && det.inferredType) {
                    existing.valueType = det.inferredType
                    existing.scalarKind = scalarKindFromValueType$(det.inferredType)
                }
                existing.needsTypeClarification = !existing.valueType && det.needsTypeClarification
            } else {
                const valueType = det.inferredType ?? ""
                const created: SkdDesignerParameterDto$ = {
                    name: det.name,
                    title: defaultTitle$(det.name),
                    valueType,
                    scalarKind: scalarKindFromValueType$(valueType),
                    defaultValue: null,
                    required: false,
                    useRestriction: false,
                    use: "auto",
                    autoDetected: true,
                    needsTypeClarification: !valueType || det.needsTypeClarification,
                }
                this.data$.parameters.push(created)
                byName.set(det.name, created)
            }
        }
    }

    /**
     * Explicitly adds a field candidate when `autoFill = false`.
     */
    addCandidate(fieldName: string): SkdFieldDescriptor$ {
        const idx = this.availableCandidates$.findIndex(c => c.name === fieldName)
        if (idx === -1) {
            throw new Error(`Available candidate "${fieldName}" not found.`)
        }
        const desc = this.availableCandidates$[idx]
        const nextId = computeNewLogicalId$([...this.data$.fields, ...this.removedFields$])
        const nextField: SkdFieldDescriptor$ = {
            logicalId: nextId,
            field: desc.name,
            dataPath: desc.name,
            title: defaultTitle$(desc.name),
            valueType: desc.typeName,
            scalarKind: inferScalarKindFromDescribe$(desc),
            ordinal: desc.ordinal,
            precision: desc.precision ?? undefined,
            scale: desc.scale ?? undefined,
            origin: desc.sourceTypeId && desc.sourceField
                ? { sourceAlias: desc.name, sourceTypeId: desc.sourceTypeId, sourceField: desc.sourceField }
                : null,
            role: desc.suggestedRoles.length > 0
                ? {
                    ...(desc.suggestedRoles.includes("dimension") ? { dimension: true } : {}),
                    ...(desc.suggestedRoles.includes("period") ? { periodType: "main" as const } : {}),
                    ...(desc.suggestedRoles.includes("balance") ? { balance: true } : {}),
                }
                : null,
        }
        this.availableCandidates$.splice(idx, 1)
        this.data$.fields.push(nextField)
        this.data$.fields.sort((a, b) => a.ordinal - b.ordinal || a.logicalId - b.logicalId)
        this.recomputeBrokenLinks()
        this.touch$()
        return deepClone$(nextField)
    }

    /**
     * Explicitly confirms a pending rename/ambiguous mapping onto an existing `logicalId`.
     */
    confirmMapping(sourceField: string, targetLogicalId: number): SkdFieldDescriptor$ {
        const state = this.lastMergeState$ ?? {
            fields: this.data$.fields,
            availableCandidates: this.availableCandidates$,
            pendingMappings: this.pendingMappings$,
            removedFields: this.removedFields$,
            brokenLinks: this.brokenLinks$,
            duplicateAliases: this.duplicateAliases$,
            diagnostics: this.diagnostics$,
            schemaDeps: this.buildSchemaDeps(),
        }
        const nextState = applyConfirmedMapping$(state, sourceField, targetLogicalId)
        this.lastMergeState$ = nextState
        this.data$.fields = nextState.fields
        this.availableCandidates$ = nextState.availableCandidates
        this.pendingMappings$ = nextState.pendingMappings
        this.removedFields$ = nextState.removedFields
        this.duplicateAliases$ = nextState.duplicateAliases
        this.diagnostics$ = nextState.diagnostics
        this.brokenLinks$ = this.collectAllBrokenLinks$(nextState.brokenLinks)
        this.touch$()
        const mapped = this.data$.fields.find(f => f.logicalId === targetLogicalId)
        if (!mapped) throw new Error(`Mapped field with logicalId=${targetLogicalId} not found.`)
        return deepClone$(mapped)
    }

    /**
     * Explicitly declines a pending rename mapping. Optionally adds the column as a new field.
     */
    rejectMapping(sourceField: string, addAsNew = false): void {
        const idx = this.pendingMappings$.findIndex(p => p.sourceField === sourceField)
        if (idx === -1) {
            throw new Error(`No pending mapping found for source field "${sourceField}".`)
        }
        const pending = this.pendingMappings$[idx]
        this.pendingMappings$.splice(idx, 1)

        // Any existing field whose only pending reference was this source moves to removedFields
        const stillReferencedIds = new Set<number>()
        for (const other of this.pendingMappings$) {
            for (const id of other.candidateLogicalIds) stillReferencedIds.add(id)
        }
        for (const id of pending.candidateLogicalIds) {
            if (!stillReferencedIds.has(id)) {
                const fieldIdx = this.data$.fields.findIndex(f => f.logicalId === id)
                if (fieldIdx !== -1 && (!this.lastDescribedFields$ || !this.lastDescribedFields$.some(d => d.name === this.data$.fields[fieldIdx].field))) {
                    const [removed] = this.data$.fields.splice(fieldIdx, 1)
                    if (!this.removedFields$.some(r => r.logicalId === removed.logicalId)) {
                        this.removedFields$.push(removed)
                    }
                }
            }
        }

        if (addAsNew) {
            this.availableCandidates$.push(deepClone$(pending.describedField))
            this.addCandidate(pending.describedField.name)
        } else {
            this.availableCandidates$.push(deepClone$(pending.describedField))
            this.recomputeBrokenLinks()
            this.touch$()
        }

        if (this.lastMergeState$) {
            this.lastMergeState$ = {
                ...this.lastMergeState$,
                fields: deepClone$(this.data$.fields),
                availableCandidates: deepClone$(this.availableCandidates$),
                pendingMappings: deepClone$(this.pendingMappings$),
                removedFields: deepClone$(this.removedFields$),
                brokenLinks: deepClone$(this.brokenLinks$),
            }
        }
    }

    updateField(logicalId: number, patch: SkdDesignerFieldPatch$): void {
        const target = this.data$.fields.find(f => f.logicalId === logicalId)
        if (!target) throw new Error(`Field with logicalId=${logicalId} not found.`)
        if (patch.dataPath !== undefined) target.dataPath = patch.dataPath
        if (patch.title !== undefined) target.title = patch.title
        if (patch.folder !== undefined) target.folder = patch.folder
        if (patch.restrictions !== undefined) {
            target.restrictions = patch.restrictions ? { ...patch.restrictions } : null
        }
        if (patch.appearance !== undefined) {
            target.appearance = patch.appearance ? { ...patch.appearance } : null
        }
        if (patch.role !== undefined) {
            target.role = patch.role ? ({ ...patch.role } as SkdFieldRole$) : null
        }
        this.recomputeBrokenLinks()
        this.touch$()
    }

    addField(field: Omit<SkdFieldDescriptor$, "logicalId" | "ordinal">): SkdFieldDescriptor$ {
        const nextId = computeNewLogicalId$([...this.data$.fields, ...this.removedFields$])
        const next: SkdFieldDescriptor$ = {
            ...deepClone$(field),
            logicalId: nextId,
            ordinal: this.data$.fields.length + 1,
        }
        this.data$.fields.push(next)
        this.recomputeBrokenLinks()
        this.touch$()
        return deepClone$(next)
    }

    removeField(logicalId: number): void {
        const idx = this.data$.fields.findIndex(f => f.logicalId === logicalId)
        if (idx === -1) return
        const [removed] = this.data$.fields.splice(idx, 1)
        if (!this.removedFields$.some(r => r.logicalId === removed.logicalId)) {
            this.removedFields$.push(removed)
        }
        this.recomputeBrokenLinks()
        this.touch$()
    }

    addFolder(folder: SkdFieldFolderDto$): void {
        const idx = this.data$.folders.findIndex(f => f.dataPath === folder.dataPath)
        if (idx >= 0) this.data$.folders[idx] = deepClone$(folder)
        else this.data$.folders.push(deepClone$(folder))
        this.touch$()
    }

    removeFolder(dataPath: string): void {
        this.data$.folders = this.data$.folders.filter(f => f.dataPath !== dataPath)
        for (const f of this.data$.fields) {
            if (f.folder === dataPath) f.folder = null
        }
        this.touch$()
    }

    // --- Tab 2: Parameters ---

    upsertParameter(param: SkdDesignerParameterDto$): void {
        const cloned = deepClone$(param)
        if (!cloned.scalarKind && cloned.valueType) {
            cloned.scalarKind = scalarKindFromValueType$(cloned.valueType)
        }
        cloned.needsTypeClarification = !cloned.valueType && !cloned.scalarKind
        const idx = this.data$.parameters.findIndex(p => p.name === cloned.name)
        if (idx >= 0) this.data$.parameters[idx] = cloned
        else this.data$.parameters.push(cloned)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    updateParameterAt(index: number, param: SkdDesignerParameterDto$): void {
        if (index < 0 || index >= this.data$.parameters.length) return
        const cloned = deepClone$(param)
        if (!cloned.scalarKind && cloned.valueType) {
            cloned.scalarKind = scalarKindFromValueType$(cloned.valueType)
        }
        cloned.needsTypeClarification = !cloned.valueType && !cloned.scalarKind
        this.data$.parameters[index] = cloned
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeParameter(name: string): void {
        this.data$.parameters = this.data$.parameters.filter(p => p.name !== name)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    // --- Tab 3: Resources (total_fields) ---

    addTotalField(totalField: SkdDesignerTotalFieldDto$): void {
        this.data$.totalFields.push({ ...totalField, groups: [...totalField.groups] })
        this.recomputeBrokenLinks()
        this.touch$()
    }

    updateTotalField(index: number, patch: Partial<SkdDesignerTotalFieldDto$>): void {
        const target = this.data$.totalFields[index]
        if (!target) throw new Error(`Total field at index ${index} not found.`)
        if (patch.dataPath !== undefined) target.dataPath = patch.dataPath
        if (patch.expression !== undefined) target.expression = patch.expression
        if (patch.groups !== undefined) target.groups = [...patch.groups]
        this.recomputeBrokenLinks()
        this.touch$()
    }

    moveTotalFieldUp(index: number): void {
        const list = this.data$.totalFields
        if (index > 0 && index < list.length) {
            list.splice(index-1,0,...list.splice(index,1))
            this.touch$()
        }
    }

    removeTotalField(index: number): void {
        this.data$.totalFields.splice(index, 1)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    // --- Tab 4: Variants, Structure & Fixed Settings ---

    addVariant(variant: SkdDesignerVariantDto$): void {
        if (this.data$.variants.some(v => v.name === variant.name)) {
            throw new Error(`Variant "${variant.name}" already exists.`)
        }
        this.data$.variants.push(deepClone$(variant))
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeVariant(name: string): void {
        this.data$.variants = this.data$.variants.filter(v => v.name !== name)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    reorderVariants(orderedNames: readonly string[]): void {
        const byName = new Map(this.data$.variants.map(v => [v.name, v]))
        const reordered: SkdDesignerVariantDto$[] = []
        for (const name of orderedNames) {
            const v = byName.get(name)
            if (v) {
                reordered.push(v)
                byName.delete(name)
            }
        }
        for (const remaining of byName.values()) reordered.push(remaining)
        this.data$.variants = reordered
        this.touch$()
    }

    setVariantStructure(variantName: string, structure: readonly SkdDesignerStructureNodeDto$[]): void {
        const v = this.data$.variants.find(item => item.name === variantName)
        if (!v) throw new Error(`Variant "${variantName}" not found.`)
        v.structure = deepClone$([...structure])
        this.recomputeBrokenLinks()
        this.touch$()
    }

    updateVariant(
        variantName: string,
        patch: Partial<Omit<SkdDesignerVariantDto$, "name">>,
    ): void {
        const v = this.data$.variants.find(item => item.name === variantName)
        if (!v) throw new Error(`Variant "${variantName}" not found.`)
        if (patch.presentation !== undefined) v.presentation = patch.presentation
        if (patch.structure !== undefined) v.structure = deepClone$(patch.structure)
        if (patch.selection !== undefined) v.selection = [...patch.selection]
        if (patch.filter !== undefined) v.filter = deepClone$(patch.filter)
        if (patch.order !== undefined) v.order = deepClone$(patch.order)
        if (patch.outputParameters !== undefined) v.outputParameters = deepClone$(patch.outputParameters)
        if (patch.conditionalAppearance !== undefined) v.conditionalAppearance = deepClone$(patch.conditionalAppearance)
        if (patch.resources !== undefined) v.resources = deepClone$(patch.resources)
        if (patch.groupFields !== undefined) v.groupFields = [...patch.groupFields]
        if (patch.pivot !== undefined) v.pivot = patch.pivot ? { ...patch.pivot } : null
        if (patch.detailMode !== undefined) v.detailMode = patch.detailMode
        if (patch.includeDetails !== undefined) v.includeDetails = patch.includeDetails
        if (patch.totalsPlacement !== undefined) v.totalsPlacement = patch.totalsPlacement
        if (patch.templateBindings !== undefined) v.templateBindings = deepClone$(patch.templateBindings)
        if (patch.balanceConfig !== undefined) v.balanceConfig = deepClone$(patch.balanceConfig)
        if (patch.queryLanguage !== undefined) v.queryLanguage = patch.queryLanguage
        if (patch.queryText !== undefined) v.queryText = patch.queryText
        this.recomputeBrokenLinks()
        this.touch$()
    }

    setFixedSettings(patch: Partial<SkdDesignerFixedSettingsDto$>): void {
        if (patch.selection !== undefined) this.data$.fixedSettings.selection = [...patch.selection]
        if (patch.filter !== undefined) this.data$.fixedSettings.filter = deepClone$(patch.filter)
        if (patch.order !== undefined) this.data$.fixedSettings.order = deepClone$(patch.order)
        if (patch.parameters !== undefined) this.data$.fixedSettings.parameters = [...patch.parameters]
        if (patch.outputParameters !== undefined) this.data$.fixedSettings.outputParameters = deepClone$(patch.outputParameters)
        if (patch.conditionalAppearance !== undefined) this.data$.fixedSettings.conditionalAppearance = deepClone$(patch.conditionalAppearance)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    // --- Tab 5: Templates & Bindings ---

    addTemplate(template: SkdDesignerTemplateDto$): void {
        const idx = this.data$.templates.findIndex(t => t.name === template.name)
        const cloned = deepClone$(template)
        if (idx >= 0) this.data$.templates[idx] = cloned
        else this.data$.templates.push(cloned)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeTemplate(name: string): void {
        this.data$.templates = this.data$.templates.filter(t => t.name !== name)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    addFieldTemplate(binding: SkdDesignerFieldTemplateDto$): void {
        this.data$.fieldTemplates.push({ ...binding })
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeFieldTemplate(index: number): void {
        this.data$.fieldTemplates.splice(index, 1)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    addGroupTemplate(binding: SkdDesignerGroupTemplateDto$): void {
        this.data$.groupTemplates.push({ ...binding, groupFields: [...binding.groupFields] })
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeGroupTemplate(index: number): void {
        this.data$.groupTemplates.splice(index, 1)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    addGroupHeaderTemplate(binding: SkdDesignerGroupTemplateDto$): void {
        this.data$.groupHeaderTemplates.push({ ...binding, groupFields: [...binding.groupFields] })
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeGroupHeaderTemplate(index: number): void {
        this.data$.groupHeaderTemplates.splice(index, 1)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    addTotalFieldsTemplate(binding: SkdDesignerTotalFieldsTemplateDto$): void {
        this.data$.totalFieldsTemplates.push({
            ...binding,
            groupFields1: [...binding.groupFields1],
            groupFields2: [...binding.groupFields2],
        })
        this.recomputeBrokenLinks()
        this.touch$()
    }

    removeTotalFieldsTemplate(index: number): void {
        this.data$.totalFieldsTemplates.splice(index, 1)
        this.recomputeBrokenLinks()
        this.touch$()
    }

    // --- Broken-link dependency graph ---

    buildSchemaDeps(): SkdMergeSchemaDeps$ {
        const currentParameters: SkdMergeParamDef$[] = this.data$.parameters.map(p => ({
            name: p.name,
            required: p.required,
            scalarKind: p.scalarKind,
        }))
        const prevMap = new Map<string, SkdMergeParamDef$>()
        for (const p of this.originalSnapshot$.parameters) {
            prevMap.set(p.name, { name: p.name, required: p.required, scalarKind: p.scalarKind })
        }
        for (const pName of this.initialParamNames$) {
            if (!prevMap.has(pName)) {
                prevMap.set(pName, { name: pName, required: false })
            }
        }
        const previousParameters = [...prevMap.values()]

        const totalFields: SkdMergeTotalFieldRef$[] = this.data$.totalFields.map(tf => ({
            dataPath: tf.dataPath,
            expression: tf.expression,
        }))

        const fixedSettings: SkdMergeFixedSettingRef$[] = [
            ...this.data$.fixedSettings.selection.map(field => ({ field, kind: "selection" as const })),
            ...this.data$.fixedSettings.filter.map(fl => ({ field: fl.field, kind: "filter" as const })),
            ...this.data$.fixedSettings.order.map(or => ({ field: or.field, kind: "order" as const })),
            ...this.data$.fixedSettings.parameters.map(field => ({ field, kind: "parameter" as const })),
            ...this.data$.fixedSettings.conditionalAppearance.flatMap(ca => [
                ...ca.fields.map(field => ({ field, kind: "selection" as const })),
                ...ca.filter.map(fl => ({ field: fl.field, kind: "filter" as const })),
            ]),
        ]

        const templates: SkdMergeTemplateRef$[] = [
            ...this.data$.templates.map(t => ({
                name: t.name,
                fields: t.parameters
                    .filter(p => p.detailsField)
                    .map(p => p.detailsField as string),
                parameters: t.parameters.map(p => p.name),
            })),
            ...this.data$.fieldTemplates.map(ft => ({
                name: `field:${ft.template}`,
                fields: [ft.field],
            })),
            ...this.data$.groupTemplates.map(gt => ({
                name: `group:${gt.groupName || gt.template}`,
                fields: [...gt.groupFields],
            })),
            ...this.data$.groupHeaderTemplates.map(gt => ({
                name: `group_header:${gt.groupName || gt.template}`,
                fields: [...gt.groupFields],
            })),
            ...this.data$.totalFieldsTemplates.map(tt => ({
                name: `total_fields:${tt.template}`,
                fields: [...tt.groupFields1, ...tt.groupFields2],
            })),
        ]

        const variants: SkdMergeVariantDeps$[] = this.data$.variants.map(v => {
            const structDeps = {
                fields: new Set<string>(v.selection),
                groups: new Set<string>(),
                filters: new Set<string>(v.filter.map(f => f.field)),
                orders: new Set<string>(v.order.map(o => o.field)),
            }
            for (const ca of v.conditionalAppearance) {
                for (const f of ca.fields) if (f) structDeps.fields.add(f)
                for (const fl of ca.filter) if (fl.field) structDeps.filters.add(fl.field)
            }
            collectStructureDeps$(v.structure, structDeps)
            return {
                variantName: v.name,
                fields: [...structDeps.fields],
                filters: [...structDeps.filters],
                orders: [...structDeps.orders],
                groups: [...structDeps.groups],
                resources: v.resources.map(r => ({ field: r.field, expression: r.expression })),
            }
        })

        return {
            previousParameters,
            currentParameters,
            totalFields,
            fixedSettings,
            templates,
            variants,
        }
    }

    private collectAllBrokenLinks$(mergeBrokenLinks: readonly SkdBrokenLink$[]): SkdBrokenLink$[] {
        const result: SkdBrokenLink$[] = [...mergeBrokenLinks]
        const seen = new Set(
            result.map(b => `${b.reason}|${b.variant ?? ""}|${b.scope}|${b.refName}|${b.field}`),
        )
        const pushUnique = (link: SkdBrokenLink$) => {
            const key = `${link.reason}|${link.variant ?? ""}|${link.scope}|${link.refName}|${link.field}`
            if (seen.has(key)) return
            seen.add(key)
            result.push(link)
        }

        const fields = this.data$.fields
        const paramNames = new Set(this.data$.parameters.map(p => p.name))

        // Check totalFields against current active fields
        for (const tf of this.data$.totalFields) {
            if (!isFieldRefMatch$(tf.dataPath, fields)) {
                const exprIds = extractExpressionIdentifiers$(tf.expression)
                const missingId = exprIds.find(id => !isFieldRefMatch$(id, fields))
                if (missingId || !exprIds.length) {
                    pushUnique({
                        reason: "removed_field",
                        scope: "total_field",
                        refName: tf.dataPath,
                        field: missingId ?? tf.dataPath,
                        expression: tf.expression,
                        message: `Total field "${tf.dataPath}" references unknown field "${missingId ?? tf.dataPath}".`,
                    })
                }
            }
            for (const g of tf.groups) {
                if (g && g !== "*" && g.toLowerCase() !== "overall" && !isFieldRefMatch$(g, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        scope: "total_field",
                        refName: tf.dataPath,
                        field: g,
                        message: `Total field "${tf.dataPath}" group references unknown field "${g}".`,
                    })
                }
            }
        }

        // Check fixedSettings
        for (const sf of this.data$.fixedSettings.selection) {
            if (!isFieldRefMatch$(sf, fields)) {
                pushUnique({
                    reason: "removed_field",
                    scope: "fixed_setting",
                    refName: "selection",
                    field: sf,
                    message: `Fixed selection references unknown field "${sf}".`,
                })
            }
        }
        for (const fl of this.data$.fixedSettings.filter) {
            if (!isFieldRefMatch$(fl.field, fields)) {
                pushUnique({
                    reason: "removed_field",
                    scope: "fixed_setting",
                    refName: "filter",
                    field: fl.field,
                    message: `Fixed filter references unknown field "${fl.field}".`,
                })
            }
        }
        for (const or of this.data$.fixedSettings.order) {
            if (!isFieldRefMatch$(or.field, fields)) {
                pushUnique({
                    reason: "removed_field",
                    scope: "fixed_setting",
                    refName: "order",
                    field: or.field,
                    message: `Fixed order references unknown field "${or.field}".`,
                })
            }
        }
        for (const pName of this.data$.fixedSettings.parameters) {
            if (!paramNames.has(pName)) {
                pushUnique({
                    reason: "removed_parameter",
                    scope: "fixed_setting",
                    refName: "parameter",
                    field: pName,
                    message: `Fixed setting references unknown parameter "${pName}".`,
                })
            }
        }

        // Check templates & bindings
        for (const tpl of this.data$.templates) {
            for (const p of tpl.parameters) {
                if (p.detailsField && !isFieldRefMatch$(p.detailsField, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        scope: "template",
                        refName: tpl.name,
                        field: p.detailsField,
                        message: `Template "${tpl.name}" parameter "${p.name}" references unknown field "${p.detailsField}".`,
                    })
                }
            }
        }
        for (const ft of this.data$.fieldTemplates) {
            if (!isFieldRefMatch$(ft.field, fields)) {
                pushUnique({
                    reason: "removed_field",
                    scope: "template",
                    refName: `field:${ft.template}`,
                    field: ft.field,
                    message: `Field template "${ft.template}" references unknown field "${ft.field}".`,
                })
            }
        }
        for (const gt of this.data$.groupTemplates) {
            for (const gf of gt.groupFields) {
                if (!isFieldRefMatch$(gf, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        scope: "template",
                        refName: `group:${gt.groupName || gt.template}`,
                        field: gf,
                        message: `Group template "${gt.template}" references unknown field "${gf}".`,
                    })
                }
            }
        }
        for (const gt of this.data$.groupHeaderTemplates) {
            for (const gf of gt.groupFields) {
                if (!isFieldRefMatch$(gf, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        scope: "template",
                        refName: `group_header:${gt.groupName || gt.template}`,
                        field: gf,
                        message: `Group header template "${gt.template}" references unknown field "${gf}".`,
                    })
                }
            }
        }
        for (const tt of this.data$.totalFieldsTemplates) {
            for (const gf of [...tt.groupFields1, ...tt.groupFields2]) {
                if (!isFieldRefMatch$(gf, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        scope: "template",
                        refName: `total_fields:${tt.template}`,
                        field: gf,
                        message: `Total fields template "${tt.template}" references unknown field "${gf}".`,
                    })
                }
            }
        }

        // Check every variant
        for (const v of this.data$.variants) {
            const structDeps = {
                fields: new Set<string>(v.selection),
                groups: new Set<string>(),
                filters: new Set<string>(v.filter.map(f => f.field)),
                orders: new Set<string>(v.order.map(o => o.field)),
            }
            for (const ca of v.conditionalAppearance) {
                for (const f of ca.fields) if (f) structDeps.fields.add(f)
                for (const fl of ca.filter) if (fl.field) structDeps.filters.add(fl.field)
            }
            collectStructureDeps$(v.structure, structDeps)

            for (const f of structDeps.fields) {
                if (!isFieldRefMatch$(f, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        variant: v.name,
                        scope: "field",
                        refName: f,
                        field: f,
                        message: `Variant "${v.name}" selection references unknown field "${f}".`,
                    })
                }
            }
            for (const g of structDeps.groups) {
                if (!isFieldRefMatch$(g, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        variant: v.name,
                        scope: "group",
                        refName: g,
                        field: g,
                        message: `Variant "${v.name}" group references unknown field "${g}".`,
                    })
                }
            }
            for (const fl of structDeps.filters) {
                if (!isFieldRefMatch$(fl, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        variant: v.name,
                        scope: "filter",
                        refName: fl,
                        field: fl,
                        message: `Variant "${v.name}" filter references unknown field "${fl}".`,
                    })
                }
            }
            for (const or of structDeps.orders) {
                if (!isFieldRefMatch$(or, fields)) {
                    pushUnique({
                        reason: "removed_field",
                        variant: v.name,
                        scope: "order",
                        refName: or,
                        field: or,
                        message: `Variant "${v.name}" order references unknown field "${or}".`,
                    })
                }
            }
            for (const r of v.resources) {
                const rf = r.field ?? (r as unknown as {name?: string}).name ?? ""
                if (!rf) continue
                const matchesField = isFieldRefMatch$(rf, fields)
                const matchesTotal = this.data$.totalFields.some(tf => tf.dataPath === rf)
                if (!matchesField && !matchesTotal) {
                    pushUnique({
                        reason: "removed_field",
                        variant: v.name,
                        scope: "resource",
                        refName: rf,
                        field: rf,
                        expression: r.expression,
                        message: `Variant "${v.name}" resource "${rf}" references unknown field.`,
                    })
                }
            }
        }

        return result
    }

    recomputeBrokenLinks(): SkdBrokenLink$[] {
        const mergeLinks = this.lastMergeState$
            ? this.lastMergeState$.brokenLinks.filter(bl => {
                if (bl.reason === "duplicate_alias" || bl.reason === "incompatible_type") return true
                if (bl.reason === "removed_parameter") return !this.data$.parameters.some(p => p.name === bl.field)
                return !isFieldRefMatch$(bl.field, this.data$.fields)
            })
            : []

        this.brokenLinks$ = this.collectAllBrokenLinks$(mergeLinks)
        return this.brokenLinks
    }

    // --- Validation & Lifecycle ---

    validate(): SkdDesignerValidationResult$ {
        const errors: SkdDiagnostic$[] = []
        const warnings: SkdDiagnostic$[] = []

        if (this.conflict$) {
            errors.push({
                code: "version_conflict",
                severity: "error",
                message: `Schema version conflict: draft expected pg_version ${this.conflict$.expectedPgVersion}, PostgreSQL is at ${this.conflict$.currentPgVersion}.`,
            })
        }

        if (this.stale$) {
            errors.push({
                code: "stale_describe",
                severity: "error",
                message: this.lastError$
                    ? `Query is stale after describe error: ${this.lastError$.message}`
                    : "Query description is stale. Run Describe and resolve errors before clicking OK.",
            })
        }

        for (const alias of this.duplicateAliases$) {
            errors.push({
                code: "duplicate_alias",
                severity: "error",
                field: alias,
                message: `Duplicate SQL column alias "${alias}".`,
            })
        }

        // Check duplicate logicalIds or blank field/dataPath
        const seenLogicalIds = new Set<number>()
        for (const f of this.data$.fields) {
            if (!f.field.trim()) {
                errors.push({
                    code: "empty_field_name",
                    severity: "error",
                    message: `Field logicalId=${f.logicalId} has an empty SQL alias.`,
                })
            }
            if (!f.dataPath.trim()) {
                errors.push({
                    code: "empty_data_path",
                    severity: "error",
                    field: f.field,
                    message: `Field "${f.field}" has an empty dataPath.`,
                })
            }
            if (seenLogicalIds.has(f.logicalId)) {
                errors.push({
                    code: "duplicate_logical_id",
                    severity: "error",
                    field: f.field,
                    message: `Duplicate logicalId=${f.logicalId} on field "${f.field}".`,
                })
            }
            seenLogicalIds.add(f.logicalId)
        }

        // Check pending rename/ambiguous mappings
        for (const pm of this.pendingMappings$) {
            errors.push({
                code: "unconfirmed_mapping",
                severity: "error",
                field: pm.sourceField,
                message: `Pending ${pm.reason} mapping for column "${pm.sourceField}" requires explicit confirmation or rejection.`,
            })
        }

        // Check parameter definitions
        const seenParams = new Set<string>()
        for (const p of this.data$.parameters) {
            if (!p.name.trim()) {
                errors.push({
                    code: "empty_parameter_name",
                    severity: "error",
                    message: "Parameter name must not be empty.",
                })
            }
            if (seenParams.has(p.name)) {
                errors.push({
                    code: "duplicate_parameter",
                    severity: "error",
                    field: p.name,
                    message: `Duplicate parameter "${p.name}".`,
                })
            }
            seenParams.add(p.name)
            if (!p.valueType?.trim() && !p.scalarKind) {
                errors.push({
                    code: "missing_parameter_type",
                    severity: "error",
                    field: p.name,
                    message: `Parameter "${p.name}" is missing a type.`,
                })
            }
        }

        // Check total fields
        for (const tf of this.data$.totalFields) {
            if (!tf.dataPath.trim() || !tf.expression.trim()) {
                errors.push({
                    code: "invalid_total_field",
                    severity: "error",
                    field: tf.dataPath,
                    message: `Total field "${tf.dataPath || "(empty)"}" requires both dataPath and expression.`,
                })
            }
        }

        // Check variants
        if (this.data$.variants.length === 0) {
            errors.push({
                code: "missing_variant",
                severity: "error",
                message: "At least one report settings variant is required.",
            })
        }
        const seenVariants = new Set<string>()
        for (const v of this.data$.variants) {
            if (!v.name.trim()) {
                errors.push({
                    code: "empty_variant_name",
                    severity: "error",
                    message: "Variant name must not be empty.",
                })
            }
            if (seenVariants.has(v.name)) {
                errors.push({
                    code: "duplicate_variant",
                    severity: "error",
                    variant: v.name,
                    message: `Duplicate variant name "${v.name}".`,
                })
            }
            seenVariants.add(v.name)
        }

        // Broken links block OK
        for (const bl of this.brokenLinks$) {
            errors.push({
                code: `broken_link:${bl.reason}`,
                severity: "error",
                field: bl.field,
                variant: bl.variant,
                message: bl.message,
            })
        }

        // Include non-error diagnostics as warnings
        for (const d of this.diagnostics$) {
            if (d.severity === "warning") warnings.push({ ...d })
        }

        return { ok: errors.length === 0, errors, warnings }
    }

    /**
     * Validates and returns the updated draft DTO for configurator tree memory ONLY.
     * Performs NO file writes and NO PostgreSQL writes.
     */
    accept(): SkdDesignerAcceptResult$ {
        this.recomputeBrokenLinks()
        const validation = this.validate()
        if (!validation.ok) {
            return { ok: false, validation }
        }
        this.closed$ = true
        this.dispose()
        return {
            ok: true,
            dto: deepClone$(this.data$),
            validation,
        }
    }

    /**
     * Discards all edits completely and returns the untouched original snapshot.
     */
    cancel(): SkdDesignerCancelResult$ {
        this.data$ = deepClone$(this.originalSnapshot$)
        this.availableCandidates$ = []
        this.pendingMappings$ = []
        this.removedFields$ = []
        this.brokenLinks$ = []
        this.duplicateAliases$ = []
        this.diagnostics$ = []
        this.stale$ = false
        this.conflict$ = null
        this.lastError$ = null
        this.dirty$ = false
        this.closed$ = true
        this.dispose()
        return {
            ok: false,
            cancelled: true,
            snapshot: deepClone$(this.originalSnapshot$),
        }
    }

    dispose(): void {
        if (this.disposed$) return
        this.disposed$ = true
        this.controller$.dispose()
        this.listeners$.clear()
    }

    toJSON(): SkdReportDraftDto$ {
        return deepClone$(this.data$)
    }
}

// ---------------------------------------------------------------------------
// Materialized Configurator Form (`sys_ui_skd_report_designer`)
// ---------------------------------------------------------------------------

export interface SkdReportDesignerBinding$ {
    query_language$: string
    query_text$: string
    auto_fill$: boolean
    use_query_group_if_possible$: boolean
    record_key_fields$: string
    status_banner$: string
    fields_summary$: string
    candidates_summary$: string
    pending_mappings_summary$: string
    broken_links_summary$: string
    parameters_summary$: string
    resources_summary$: string
    variants_summary$: string
    fixed_settings_summary$: string
    templates_summary$: string
}

export type Sys_ui_skd_report_designer_parameters = Sys_ui_form_parameters & {
    configuration$: Md_root
    draft$: SkdDesignerDraft$
    binding$: SkdReportDesignerBinding$
}

function buildDesignerBinding$(draft$: SkdDesignerDraft$): SkdReportDesignerBinding$ {
    const data$ = draft$.data
    const statusParts$: string[] = []
    if (draft$.conflict) {
        statusParts$.push(`CONFLICT: expected pg_version ${draft$.conflict.expectedPgVersion}, current ${draft$.conflict.currentPgVersion}`)
    } else if (draft$.stale) {
        statusParts$.push(`STALE: ${draft$.lastError?.message ?? "Query describe failed."}`)
    } else {
        statusParts$.push(`OK (pg_version=${draft$.expectedPgVersion}, fields=${data$.fields.length}, hash=${draft$.lastValidQueryHash ?? "none"})`)
    }
    return {
        query_language$: data$.queryLanguage,
        query_text$: data$.queryText,
        auto_fill$: data$.autoFill,
        use_query_group_if_possible$: data$.useQueryGroupIfPossible,
        record_key_fields$: data$.recordKeyFields.join(", "),
        status_banner$: statusParts$.join(" | "),
        fields_summary$: data$.fields
            .map(f => `[#${f.logicalId}] ${f.field} -> ${f.dataPath} ("${f.title}") : ${f.valueType}${f.folder ? ` [${f.folder}]` : ""}`)
            .join("\n") || "(no fields)",
        candidates_summary$: draft$.availableCandidates
            .map(c => `${c.name} (${c.typeName})`)
            .join("\n") || "(no pending candidates)",
        pending_mappings_summary$: draft$.pendingMappings
            .map(p => `${p.sourceField} [${p.reason}] -> candidates: ${p.candidateLogicalIds.join(", ")}`)
            .join("\n") || "(no pending rename mappings)",
        broken_links_summary$: draft$.brokenLinks
            .map(b => `[${b.reason}] ${b.variant ? `${b.variant}.` : ""}${b.scope}(${b.refName}): ${b.message}`)
            .join("\n") || "(none)",
        parameters_summary$: data$.parameters
            .map(p => `${p.name}: ${p.valueType || "(untyped)"}${p.required ? " *" : ""}${p.defaultValue != null ? ` = ${String(p.defaultValue)}` : ""}`)
            .join("\n") || "(no parameters)",
        resources_summary$: data$.totalFields
            .map(t => `${t.dataPath} = ${t.expression} [${t.groups.join(", ") || "All"}]`)
            .join("\n") || "(no resources)",
        variants_summary$: data$.variants
            .map((v, i) => `${i === 0 ? "* " : "  "}${v.name} ("${v.presentation}") — nodes: ${v.structure.length}, filters: ${v.filter.length}, orders: ${v.order.length}`)
            .join("\n") || "(no variants)",
        fixed_settings_summary$: [
            `Selection: ${data$.fixedSettings.selection.join(", ") || "(none)"}`,
            `Filters: ${data$.fixedSettings.filter.map(f => f.field).join(", ") || "(none)"}`,
            `Orders: ${data$.fixedSettings.order.map(o => `${o.field} ${o.direction}`).join(", ") || "(none)"}`,
            `Parameters: ${data$.fixedSettings.parameters.join(", ") || "(none)"}`,
        ].join("\n"),
        templates_summary$: [
            ...data$.templates.map(t => `Template ${t.name}: ${t.templateName}#${t.section} (${t.parameters.length} params)`),
            ...data$.fieldTemplates.map(ft => `Field binding: ${ft.field} -> ${ft.template}`),
            ...data$.groupTemplates.map(gt => `Group binding: ${gt.groupName} (${gt.groupFields.join(",")}) -> ${gt.template}`),
            ...data$.groupHeaderTemplates.map(gt => `Group header: ${gt.groupName} (${gt.groupFields.join(",")}) -> ${gt.template}`),
            ...data$.totalFieldsTemplates.map(tt => `Total binding: ${tt.groupName1}/${tt.groupName2} -> ${tt.template}`),
        ].join("\n") || "(no templates)",
    }
}

function syncBindingFromDraft$(target$: SkdReportDesignerBinding$, draft$: SkdDesignerDraft$): void {
    const next$ = buildDesignerBinding$(draft$)
    Object.assign(target$, next$)
}

function DesignerFieldsPanel$({ draft$, onMutate$ }: { draft$: SkdDesignerDraft$; onMutate$: () => void }): ReactNode {
    const [, setTick] = useState(0)
    const bump = () => { onMutate$(); setTick(t => t + 1) }
    const data$ = draft$.data
    const candidates$ = draft$.availableCandidates
    const pending$ = draft$.pendingMappings
    const broken$ = draft$.brokenLinks
    const [newFieldName, setNewFieldName] = useState("")
    const [newFieldType, setNewFieldType] = useState<SkdScalarKind$>("string")

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", padding: "0.5rem", overflow: "auto", maxHeight: "360px", minHeight: 0, boxSizing: "border-box" }}>
            <div style={{ fontWeight: 600, fontSize: "0.85em", flexShrink: 0 }}>Fields ({data$.fields.length})</div>
            <div style={{ overflow: "auto", flexShrink: 0 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82em" }}>
                    <thead>
                        <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                            <th>#</th><th>Field</th><th>Data Path</th><th>Title</th><th>Type</th><th>Role</th><th>Folder</th><th>Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data$.fields.map(f => (
                            <tr key={f.logicalId} style={{ borderBottom: "1px solid #f1f5f9" }}>
                                <td>{f.logicalId}</td>
                                <td><code>{f.field}</code></td>
                                <td>
                                    <input
                                        aria-label={`Data path for ${f.field}`}
                                        value={f.dataPath}
                                        style={{ width: "10rem" }}
                                        onChange={e => { draft$.updateField(f.logicalId, { dataPath: e.currentTarget.value }); bump() }}
                                    />
                                </td>
                                <td>
                                    <input
                                        aria-label={`Title for ${f.field}`}
                                        value={f.title}
                                        style={{ width: "9rem" }}
                                        onChange={e => { draft$.updateField(f.logicalId, { title: e.currentTarget.value }); bump() }}
                                    />
                                </td>
                                <td>{f.scalarKind}</td>
                                <td>
                                    <select aria-label={`Role for ${f.field}`} style={{width:"7rem"}}
                                        value={f.role?.balanceType ?? (f.role?.periodNumber ? "period" : f.role?.dimension ? "dimension" : "")}
                                        onChange={e => {
                                            const next = e.currentTarget.value
                                            const role = {...f.role}
                                            delete role.dimension
                                            delete role.periodNumber
                                            delete role.periodType
                                            delete role.balance
                                            delete role.balanceType
                                            delete role.balanceGroup
                                            if (next==="dimension") role.dimension=true
                                            if (next==="period") { role.periodNumber=1; role.periodType="main" }
                                            if (next==="opening" || next==="closing") {
                                                role.balance=true
                                                role.balanceType=next
                                                role.balanceGroup=f.role?.balanceGroup ?? ""
                                            }
                                            draft$.updateField(f.logicalId,{role:Object.keys(role).length ? role : null})
                                            bump()
                                        }}>
                                        <option value="">—</option>
                                        <option value="dimension">Dimension</option>
                                        <option value="period">Period</option>
                                        <option value="opening">Opening</option>
                                        <option value="closing">Closing</option>
                                    </select>
                                    {f.role?.balance && <div><input aria-label={`Balance group for ${f.field}`} style={{width:"7rem"}}
                                        placeholder="Pair name" value={f.role.balanceGroup ?? ""} onChange={e=>{
                                            draft$.updateField(f.logicalId,{role:{...f.role,balanceGroup:e.currentTarget.value}})
                                            bump()
                                        }}/></div>}
                                    {f.role?.periodNumber && <div><input aria-label={`Period number for ${f.field}`} style={{width:"7rem"}}
                                        type="number" min={1} value={f.role.periodNumber} onChange={e=>{
                                            draft$.updateField(f.logicalId,{role:{...f.role,periodNumber:e.currentTarget.valueAsNumber}})
                                            bump()
                                        }}/></div>}
                                </td>
                                <td>
                                    <input
                                        aria-label={`Folder for ${f.field}`}
                                        value={f.folder ?? ""}
                                        style={{ width: "6rem" }}
                                        onChange={e => { draft$.updateField(f.logicalId, { folder: e.currentTarget.value || null }); bump() }}
                                    />
                                </td>
                                <td>
                                    <button type="button" onClick={() => { draft$.removeField(f.logicalId); bump() }}>Remove</button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center", flexShrink: 0, paddingTop: "0.25rem" }}>
                <input
                    aria-label="New field name"
                    placeholder="field_name$"
                    value={newFieldName}
                    onChange={e => setNewFieldName(e.currentTarget.value)}
                />
                <select aria-label="New field type" value={newFieldType} onChange={e => setNewFieldType(e.currentTarget.value as SkdScalarKind$)}>
                    {(["string", "decimal", "integer", "date", "timestamp", "boolean", "ref"] as SkdScalarKind$[]).map(k => (
                        <option key={k} value={k}>{k}</option>
                    ))}
                </select>
                <button
                    type="button"
                    onClick={() => {
                        const norm = ensureDollarSuffix$(newFieldName)
                        if (!norm) return
                        draft$.addField({
                            field: norm,
                            dataPath: norm,
                            title: norm.replace(/\$$/, ""),
                            valueType: newFieldType,
                            scalarKind: newFieldType,
                            origin: null,
                            role: null,
                        })
                        setNewFieldName("")
                        bump()
                    }}
                >
                    Add field
                </button>
            </div>
            {candidates$.length > 0 && (
                <fieldset style={{ margin: 0 }}>
                    <legend>Available candidates ({candidates$.length})</legend>
                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        {candidates$.map(c => (
                            <button key={c.name} type="button" onClick={() => { draft$.addCandidate(c.name); bump() }}>
                                + {c.name} ({c.typeName})
                            </button>
                        ))}
                    </div>
                </fieldset>
            )}
            {pending$.length > 0 && (
                <fieldset style={{ margin: 0, borderColor: "#f59e0b" }}>
                    <legend>Pending rename / ambiguous mappings ({pending$.length})</legend>
                    {pending$.map(p => (
                        <div key={p.sourceField} style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.82em" }}>
                            <span><code>{p.sourceField}</code> ({p.reason})</span>
                            {p.candidateLogicalIds.map(id => (
                                <button key={id} type="button" onClick={() => { draft$.confirmMapping(p.sourceField, id); bump() }}>
                                    Map to #{id}
                                </button>
                            ))}
                            <button type="button" onClick={() => { draft$.rejectMapping(p.sourceField); bump() }}>Treat as new</button>
                        </div>
                    ))}
                </fieldset>
            )}
            {broken$.length > 0 && (
                <fieldset style={{ margin: 0, borderColor: "#dc2626", color: "#991b1b" }}>
                    <legend>Broken links ({broken$.length})</legend>
                    <ul style={{ margin: 0, paddingInlineStart: "1.2rem", fontSize: "0.82em" }}>
                        {broken$.map((b, i) => (
                            <li key={i}>[{b.reason}] {b.variant ? `${b.variant}.` : ""}{b.scope}({b.refName}): {b.message}</li>
                        ))}
                    </ul>
                </fieldset>
            )}
        </div>
    )
}

function DesignerParametersPanel$({ draft$, onMutate$ }: { draft$: SkdDesignerDraft$; onMutate$: () => void }): ReactNode {
    const [, setTick] = useState(0)
    const bump = () => { onMutate$(); setTick(t => t + 1) }
    const params$ = draft$.data.parameters
    return (
        <div style={{ display: "grid", gap: "0.5rem", padding: "0.5rem", overflow: "auto", maxHeight: "420px", minHeight: 0 }}>
            {params$.map((p, idx) => (
                <div key={idx} style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                    <input aria-label="Parameter name" placeholder="Name" value={p.name} style={{ width: "8rem" }} onChange={e => { draft$.updateParameterAt(idx, { ...p, name: e.currentTarget.value }); bump() }}/>
                    <input aria-label="Parameter title" placeholder="Title" value={p.title ?? ""} style={{ width: "8rem" }} onChange={e => { draft$.updateParameterAt(idx, { ...p, title: e.currentTarget.value }); bump() }}/>
                    <select aria-label="Parameter kind" value={p.scalarKind ?? "date"} onChange={e => { draft$.updateParameterAt(idx, { ...p, scalarKind: e.currentTarget.value as SkdScalarKind$, valueType: e.currentTarget.value }); bump() }}>
                        {(["date", "timestamp", "string", "decimal", "integer", "boolean", "ref"] as SkdScalarKind$[]).map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                    <label style={{ fontSize: "0.85em" }}><input type="checkbox" checked={Boolean(p.required)} onChange={e => { draft$.updateParameterAt(idx, { ...p, required: e.currentTarget.checked }); bump() }}/> Required</label>
                    <input aria-label="Parameter default" placeholder="Default" value={p.defaultValue == null ? "" : String(p.defaultValue)} style={{ width: "7rem" }} onChange={e => { draft$.updateParameterAt(idx, { ...p, defaultValue: e.currentTarget.value || null }); bump() }}/>
                    <button type="button" onClick={() => { draft$.removeParameter(p.name); bump() }}>Remove</button>
                </div>
            ))}
            <div>
                <button type="button" onClick={() => { draft$.upsertParameter({ name: `Param${params$.length + 1}`, title: `Param ${params$.length + 1}`, valueType: "date", scalarKind: "date", required: false, defaultValue: null }); bump() }}>
                    Add parameter
                </button>
            </div>
        </div>
    )
}

function DesignerResourcesPanel$({ draft$, onMutate$ }: { draft$: SkdDesignerDraft$; onMutate$: () => void }): ReactNode {
    const [, setTick] = useState(0)
    const bump = () => { onMutate$(); setTick(t => t + 1) }
    const totals$ = draft$.data.totalFields
    return (
        <div style={{ display: "grid", gap: "0.5rem", padding: "0.5rem", overflow: "auto", maxHeight: "420px", minHeight: 0 }}>
            {draft$.data.variants.some(v=>v.balanceConfig) && <div>
                Balance variants inherit the resource expressions below. A more specific level takes precedence.
            </div>}
            <datalist id="skd-resource-fields">{draft$.data.fields.map(f=><option key={f.logicalId} value={f.dataPath}>{f.title}</option>)}</datalist>
            {totals$.map((tf, idx) => (
                <div key={idx} style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                    <input aria-label="Resource path" list="skd-resource-fields" placeholder="quantity$" value={tf.dataPath} title={tf.dataPath} style={{ flex: "1 1 15rem", minWidth: "15rem" }} onChange={e => { draft$.updateTotalField(idx, { dataPath: ensureDollarSuffix$(e.currentTarget.value) }); bump() }}/>
                    <input aria-label="Resource expression" placeholder="Sum(quantity$)" value={tf.expression} title={tf.expression} style={{ flex: "2 1 22rem", minWidth: "22rem", fontFamily: "monospace" }} onChange={e => { draft$.updateTotalField(idx, { expression: e.currentTarget.value }); bump() }}/>
                    <input aria-label="Resource scope" placeholder="* or Overall" value={tf.groups.join(", ")} title={tf.groups.join(", ") || "All levels"} style={{ width: "7rem" }} onChange={e => { draft$.updateTotalField(idx, { groups: e.currentTarget.value.split(",").map(s => s.trim()).filter(Boolean) }); bump() }}/>
                    <button type="button" disabled={!idx} aria-label="Move resource up" onClick={() => {draft$.moveTotalFieldUp(idx); bump()}}>↑</button>
                    <button type="button" onClick={() => { draft$.removeTotalField(idx); bump() }}>Remove</button>
                </div>
            ))}
            <div>
                <button type="button" onClick={() => {
                    const f0 = draft$.data.fields.find(f => f.scalarKind === "decimal" || f.scalarKind === "integer")?.dataPath ?? "quantity$"
                    draft$.addTotalField({ dataPath: f0, expression: `Sum(${f0})`, groups: [] })
                    bump()
                }}>
                    Add resource
                </button>
            </div>
            {draft$.data.variants.map(v=>v.balanceConfig?.formulas?.map((rule,i)=>{
                const change = (expression?:string) => {
                    const config=deepClone$(v.balanceConfig!)
                    if(expression===undefined) config.formulas!.splice(i,1)
                    else config.formulas![i]={...rule,expression,override:true}
                    draft$.updateVariant(v.name,{balanceConfig:config})
                    bump()
                }
                return <label key={v.name+i}>{v.name} · {rule.dataPath} · {rule.scope || "*"} {rule.override?"override":"local formula"}
                    <input value={rule.expression} onChange={e=>change(e.currentTarget.value)}/>
                    <button type="button" onClick={()=>change(rule.expression)}>Use override</button>
                    <button type="button" onClick={()=>change()}>Inherit</button>
                </label>
            }))}
        </div>
    )
}

function DesignerVariantsPanel$({ draft$, onMutate$ }: { draft$: SkdDesignerDraft$; onMutate$: () => void }): ReactNode {
    const [, setTick] = useState(0)
    const bump = () => { onMutate$(); setTick(t => t + 1) }
    const data$ = draft$.data
    const selIdx = draft$.selectedVariantIndex
    const setSelIdx = (i:number) => { draft$.selectedVariantIndex=i; bump() }
    const activeV = data$.variants[selIdx] as (SkdDesignerVariantDto$ & {
        groupFields?: string[]
        pivot?: { rowField: string; colField: string } | null
        detailMode?: "records" | "aggregated"
        includeDetails?: boolean
        totalsPlacement?: "begin" | "end" | "none"
    }) | undefined
    const mutateVariant = (fn: (v: NonNullable<typeof activeV>) => void) => {
        if (!activeV) return
        const clone = deepClone$(activeV)
        fn(clone)
        draft$.updateVariant(clone.name, clone)
        bump()
    }
    const fields$ = data$.fields

    return (
        <div style={{ display: "grid", gap: "0.6rem", padding: "0.5rem", overflow: "auto", maxHeight: "420px", minHeight: 0 }}>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                {data$.variants.map((v, i) => (
                    <button
                        key={v.name + i}
                        type="button"
                        onClick={() => setSelIdx(i)}
                        style={{ fontWeight: i === selIdx ? 700 : 400, background: i === selIdx ? "#245fb0" : undefined, color:i === selIdx ? "white" : undefined }}
                    >
                        {i === 0 ? "★ " : ""}{v.name}
                    </button>
                ))}
                <button type="button" onClick={() => {
                    const name = `Variant${data$.variants.length + 1}`
                    draft$.addVariant({
                        name,
                        presentation: name,
                        structure: [{ id: "d1", name: "Details", kind: "group", groupFields: [], detailMode: "records", selection: [], filter: [], order: [], outputParameters: [], conditionalAppearance: [] }],
                        selection: [],
                        filter: [],
                        order: [],
                        outputParameters: [],
                        conditionalAppearance: [],
                        resources: [],
                    })
                    setSelIdx(draft$.data.variants.length - 1)
                    bump()
                }}>+ Add variant</button>
            </div>
            {activeV && (
                <fieldset style={{ display: "grid", gap: "0.5rem", margin: 0 }}>
                    <legend>Variant: {activeV.name}</legend>
                    <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                        <label>Title <input value={activeV.presentation} onChange={e => mutateVariant(v => { v.presentation = e.currentTarget.value })}/></label>
                        <label>Detail mode{" "}
                            <select value={activeV.detailMode ?? "records"} onChange={e => mutateVariant(v => { v.detailMode = e.currentTarget.value as "records" | "aggregated" })}>
                                <option value="records">Records</option>
                                <option value="aggregated">Aggregated</option>
                            </select>
                        </label>
                        <label>Totals{" "}
                            <select value={activeV.totalsPlacement ?? "begin"} onChange={e => mutateVariant(v => { v.totalsPlacement = e.currentTarget.value as "begin" | "end" | "none" })}>
                                <option value="begin">Begin</option>
                                <option value="end">End</option>
                                <option value="none">None</option>
                            </select>
                        </label>
                        {data$.variants.length > 1 && (
                            <button type="button" onClick={() => { draft$.removeVariant(activeV.name); setSelIdx(0); bump() }}>Delete variant</button>
                        )}
                    </div>
                    <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center", fontSize: "0.85em" }}>
                        <span>Groups:</span>
                        <input
                            aria-label="Variant group fields"
                            placeholder="warehouse$, product$"
                            style={{ width: "16rem" }}
                            value={(activeV.groupFields ?? activeV.structure.flatMap(n => n.groupFields)).join(", ")}
                            onChange={e => mutateVariant(v => {
                                const gf = e.currentTarget.value.split(",").map(s => ensureDollarSuffix$(s)).filter(Boolean)
                                v.groupFields = gf
                                if (v.structure[0]) v.structure[0].groupFields = gf
                            })}
                        />
                        <span>Pivot row:</span>
                        <select value={activeV.pivot?.rowField ?? ""} onChange={e => mutateVariant(v => {
                            const row = e.currentTarget.value
                            const col = v.pivot?.colField ?? ""
                            v.pivot = row && col ? { rowField: row, colField: col } : row ? { rowField: row, colField: "" } : null
                        })}>
                            <option value="">(None)</option>
                            {fields$.map(f => <option key={f.dataPath} value={f.dataPath}>{f.dataPath}</option>)}
                        </select>
                        <span>Pivot col:</span>
                        <select value={activeV.pivot?.colField ?? ""} onChange={e => mutateVariant(v => {
                            const col = e.currentTarget.value
                            const row = v.pivot?.rowField ?? ""
                            v.pivot = row && col ? { rowField: row, colField: col } : col ? { rowField: row, colField: col } : null
                        })}>
                            <option value="">(None)</option>
                            {fields$.map(f => <option key={f.dataPath} value={f.dataPath}>{f.dataPath}</option>)}
                        </select>
                    </div>
                    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                        <select aria-label="Add grouping" value="" onChange={e => mutateVariant(v=>{
                            v.groupFields = [...(v.groupFields ?? []),e.currentTarget.value]
                            if(v.structure[0]) v.structure[0].groupFields = [...v.groupFields]
                        })}>
                            <option disabled value="">Add grouping…</option>
                            {fields$.filter(f=>!activeV.groupFields?.includes(f.dataPath)).map(f=><option key={f.dataPath} value={f.dataPath}>{f.title}</option>)}
                        </select>
                        <label><input type="checkbox" checked={activeV.includeDetails ?? true} onChange={e=>mutateVariant(v=>{v.includeDetails=e.currentTarget.checked})}/> Show details</label>
                        {[...new Set(data$.totalFields.map(t=>t.dataPath))].map(field=><label key={field}>
                            <input type="checkbox" checked={activeV.resources.some(r=>r.field===field)}
                                onChange={e=>mutateVariant(v=>{v.resources=e.currentTarget.checked
                                    ? [...v.resources,{field,expression:data$.totalFields.find(t=>t.dataPath===field)!.expression}]
                                    : v.resources.filter(r=>r.field!==field)})}/>{field}</label>)}
                    </div>
                    {activeV.filter.map((f,i)=><div key={i} style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                        <select aria-label="Apply at" value={f.groupField ?? ""} onChange={e=>mutateVariant(v=>{v.filter[i].groupField=e.currentTarget.value || undefined})}>
                            <option value="">Records</option>{activeV.groupFields?.map(g=><option key={g} value={g}>Group · {g}</option>)}
                        </select>
                        <select aria-label="Condition field" value={f.field} onChange={e=>mutateVariant(v=>{v.filter[i].field=e.currentTarget.value})}>
                            {fields$.map(field=><option key={field.dataPath}>{field.dataPath}</option>)}</select>
                        <select aria-label="Operator" value={f.comparison} onChange={e=>mutateVariant(v=>{v.filter[i].comparison=e.currentTarget.value})}>
                            {["eq","ne","gt","ge","lt","le","like","is_null","is_not_null"].map(op=><option key={op}>{op}</option>)}</select>
                        <input aria-label="Condition value" value={String((f.value as SkdTypedValue$ | undefined)?.raw ?? f.value ?? "")}
                             onChange={e=>mutateVariant(v=>{v.filter[i].value=e.currentTarget.value})}/>
                        <button type="button" onClick={()=>mutateVariant(v=>v.filter.splice(i,1))}>Remove</button>
                    </div>)}
                    {activeV.order.map((o,i)=><div key={i}>
                        <select aria-label="Order field" value={o.field} onChange={e=>mutateVariant(v=>{v.order[i].field=e.currentTarget.value})}>
                            {fields$.map(f=><option key={f.dataPath}>{f.dataPath}</option>)}</select>
                        <select aria-label="Direction" value={o.direction} onChange={e=>mutateVariant(v=>{v.order[i].direction=e.currentTarget.value==="desc"?"desc":"asc"})}>
                            <option>asc</option><option>desc</option></select>
                        <button type="button" onClick={()=>mutateVariant(v=>v.order.splice(i,1))}>Remove</button>
                    </div>)}
                    <div>
                        <button type="button" disabled={!fields$.length} onClick={()=>mutateVariant(v=>v.filter.push({field:fields$[0].dataPath,comparison:"eq",use:true}))}>Add condition</button>
                        <button type="button" disabled={!fields$.length} onClick={()=>mutateVariant(v=>v.order.push({field:fields$[0].dataPath,direction:"asc",use:true}))}>Add sort field</button>
                    </div>
                    <div style={{ fontSize: "0.82em", color: "light-dark(#334155, #d4e4fa)" }}>
                        Structure nodes: {activeV.structure.length} · Resources: {activeV.resources.map(r => r.field ?? (r as unknown as {name?: string}).name).join(", ") || "(default)"} · Filters: {activeV.filter.length} · Orders: {activeV.order.length}
                    </div>
                </fieldset>
            )}
            <fieldset style={{ margin: 0, fontSize: "0.82em" }}>
                <legend>Fixed settings</legend>
                <div>Selection: {data$.fixedSettings.selection.join(", ") || "(none)"} · Filters: {data$.fixedSettings.filter.map(f => `${f.field} ${f.comparison}`).join(", ") || "(none)"}</div>
            </fieldset>
        </div>
    )
}

function DesignerTemplatesPanel$({ draft$, onMutate$ }: { draft$: SkdDesignerDraft$; onMutate$: () => void }): ReactNode {
    const [, setTick] = useState(0)
    const bump = () => { onMutate$(); setTick(t => t + 1) }
    const data = draft$.data
    const variant = data.variants[draft$.selectedVariantIndex]
    const catalog = draft$.templateCatalog
    const explicit = Boolean(variant?.templateBindings?.length)
    const bindings = explicit ? variant.templateBindings! : draft$.inheritedBindings
    const fields = [...new Set([...data.fields.map(f=>f.dataPath), ...data.totalFields.map(t=>t.dataPath)])]
    const change = (edit:(next:SkdTemplateBindingPlan$[])=>void) => {
        const next = deepClone$(bindings)
        edit(next)
        draft$.updateVariant(variant.name, {templateBindings:next})
        bump()
    }
    const selectSection = (binding:SkdTemplateBindingPlan$, name:string) => {
        binding.sectionName = name
        binding.parameters = catalog[binding.templateName][name].map(param => {
            const existing = binding.parameters.find(p=>p.name === param)
            if (existing) return existing
            const field = fields.find(f=>f.replace(/\$$/,"").toLowerCase()===param.toLowerCase())
            return {name:param,expression:field ?? "",detailsField:field,required:true,isDetails:false}
        })
    }
    const pick = (label:string, value:string, options:string[], set:(name:string)=>void) =>
        <label>{label} <select aria-label={label} style={{maxWidth:"24rem"}} value={value} onChange={e=>set(e.currentTarget.value)}>
            {[...new Set([value,...options])].map(name=><option key={name} value={name}>{name || "—"}</option>)}
        </select></label>
    return <div style={{display:"grid",gap:10,padding:10,overflow:"auto",maxHeight:"min(410px, 54vh)",fontSize:"0.9em"}}>
        <div>
            {pick("Template variant",variant?.name ?? "",data.variants.map(v=>v.name),name=>{
                draft$.selectedVariantIndex=data.variants.findIndex(v=>v.name===name); bump()
            })}
            <strong> · {bindings.length} bindings · {explicit ? "Variant overrides" : bindings.length ? "Report defaults" : "Automatic layout"}</strong>
        </div>
        {bindings.map((b,i)=>{
            const edit = (fn:(item:SkdTemplateBindingPlan$)=>void)=>change(list=>fn(list[i]))
            const level = b.groupName ? "Node · "+b.groupName : b.groupFields?.[0] ?? ""
            return <fieldset key={i} style={{margin:0, border:"1px solid light-dark(#94a3b8,#65768c)", minWidth:0}}>
                <legend>{b.sectionName} · {b.areaRole.replaceAll("_"," ")} · priority {b.priority}</legend>
                <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                    {pick("Template",b.templateName,Object.keys(catalog),name=>edit(t=>{
                        t.templateName=name
                        selectSection(t,Object.keys(catalog[name])[0])
                    }))}
                    {pick("Section",b.sectionName,Object.keys(catalog[b.templateName] ?? {}),name=>edit(t=>selectSection(t,name)))}
                    {pick("Placement",b.areaRole,["field","header","footer","overall_footer","cross"],role=>edit(t=>{
                        t.areaRole=role as SkdTemplateBindingPlan$["areaRole"]
                        t.kind=role==="field"?"field":role==="header"?"group_header":role==="footer"?"group":"total_fields"
                        if(t.kind==="field") t.field ??= fields[0]
                    }))}
                    {b.kind==="field" ? pick("Bound field",b.field ?? "",fields,f=>edit(t=>{t.field=f})) :
                        pick("Level",level,["",...fields,...variant.structure.map(n=>"Node · "+n.name)],value=>edit(t=>{
                            t.groupName=value.startsWith("Node · ") ? value.slice(7):null
                            t.groupFields=value && !t.groupName ? [value]:[]
                            t.priority=t.groupName?3:value?2:1
                        }))}
                    {b.areaRole==="cross" && pick("Second axis",b.groupFields2?.[0] ?? "",fields,f=>edit(t=>{t.groupFields2=[f]}))}
                    <button type="button" onClick={()=>change(list=>list.splice(i,1))}>Remove</button>
                    {b.parameters.map((p,idx)=><span key={p.name}>{pick("Map "+p.name,p.expression,fields,value=>edit(t=>{
                        t.parameters[idx].expression=value
                        t.parameters[idx].detailsField=value
                    }))}</span>)}
                </div>
            </fieldset>
        })}
        <button type="button" disabled={!variant || !Object.keys(catalog).length} onClick={()=>change(list=>{
            const templateName=Object.keys(catalog)[0]
            const b:SkdTemplateBindingPlan$={templateName,sectionName:"",kind:"field",field:fields[0],areaRole:"field",priority:2,parameters:[]}
            selectSection(b,Object.keys(catalog[templateName])[0])
            list.push(b)
        })}>Add binding</button>
    </div>
}

type SysUiSkdReportDesigner = typeof sys_ui_skd_report_designer
export class sys_ui_skd_report_designer extends md_form {
    declare static open_$: Md_form["open_$"] & ((parameters: Sys_ui_skd_report_designer_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_skd_report_designer_parameters
    declare query_language$: string
    declare query_text$: string
    declare auto_fill$: boolean
    declare use_query_group_if_possible$: boolean
    declare record_key_fields$: string
    declare status_banner$: string
    declare fields_summary$: string
    declare candidates_summary$: string
    declare pending_mappings_summary$: string
    declare broken_links_summary$: string
    declare parameters_summary$: string
    declare resources_summary$: string
    declare variants_summary$: string
    declare fixed_settings_summary$: string
    declare templates_summary$: string

    static render_form_$(form$: FForm<SysUiSkdReportDesigner>) {
        const { Form$, path_$, createMaterializedItems_$, parameters$: { draft$, binding$ } } = form$
        const objectPath$ = path_$ as unknown as Record<string, InstanceType<typeof sys_ui_f_field_input>["data_path$"]>

        // Initialize reactive form fields & distinct panel title from draft/binding$ on open
        Object.assign(form$, buildDesignerBinding$(draft$))
        Form$.auto_title$ = false
        Form$.title$ = `${draft$.data.reportName || draft$.data.reportCode} — SKD Schema`

        const { CommandBar$ } = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const { Ok$, Cancel$, DescribeBtn$ } = createMaterializedItems_$(sys_ui_f_button)
        const { Pages$ } = createMaterializedItems_$(sys_ui_f_group_pages)
        const {
            QueryFieldsPage$,
            ParametersPage$,
            ResourcesPage$,
            VariantsPage$,
            TemplatesPage$,
        } = createMaterializedItems_$(sys_ui_f_group_page)
        const {
            QueryRow$,
            QueryOptions$,
            QueryTextGroup$,
        } = createMaterializedItems_$(sys_ui_f_group_usual)
        const { AutoFill$, UseQueryGroup$ } = createMaterializedItems_$(sys_ui_f_field_check_box)
        const {
            QueryLanguage$,
            RecordKeyFields$,
            QueryTextInput$,
        } = createMaterializedItems_$(sys_ui_f_field_input)
        const { StatusBanner$ } = createMaterializedItems_$(sys_ui_f_field_label)
        const {
            FieldsPanel$,
            ParametersPanel$,
            ResourcesPanel$,
            VariantsPanel$,
            TemplatesPanel$,
        } = createMaterializedItems_$(AppearancePanel)

        const languageChoices$ = new RuntimeAttrTable<value_list_item_any>([
            { presentation$: "SQL", value$: "sql" },
            { presentation$: "Register query", value$: "onec" },
        ])

        let liveQueryText$: string | undefined = undefined

        const syncFormAndBinding$ = () => {
            const next$ = buildDesignerBinding$(draft$)
            Object.assign(binding$, next$)
            Object.assign(form$, next$)
            liveQueryText$ = undefined
            form$.Form$.update_$()
            invalidateUI()
        }

        const applyInputsToDraft$ = (overrideQueryText$?: string) => {
            const queryText = overrideQueryText$ ?? liveQueryText$ ?? form$.query_text$ ?? binding$.query_text$
            const queryLang = form$.query_language$ ?? binding$.query_language$
            const autoFill = form$.auto_fill$ ?? binding$.auto_fill$
            const useQueryGroup = form$.use_query_group_if_possible$ ?? binding$.use_query_group_if_possible$
            const recKeys = form$.record_key_fields$ ?? binding$.record_key_fields$
            draft$.setQuery(queryText, queryLang === "onec" ? "onec" : "sql")
            draft$.setAutoFill(Boolean(autoFill))
            draft$.setUseQueryGroupIfPossible(Boolean(useQueryGroup))
            draft$.setRecordKeyFields(
                String(recKeys ?? "").split(",").map(s => s.trim()).filter(Boolean),
            )
        }

        // Entering an unrelated tab must not reinterpret an unchanged,
        // previously compiled register query as a new SQL draft.
        const describeKey$ = () => {
            const d = draft$.data
            return JSON.stringify([d.queryLanguage, d.queryText, d.parameters.map(p=>[p.name,p.valueType]), d.autoFill])
        }
        let describedKey$ = describeKey$()
        let describeRunning$ = false
        let describeQueued$ = false
        let pendingQueryOverride$: string | undefined = undefined
        const runDescribe$ = async (flushInput$ = true, overrideQueryText$?: string) => {
            if (overrideQueryText$ !== undefined) pendingQueryOverride$ = overrideQueryText$
            if (describeRunning$) {
                describeQueued$ = true
                return
            }
            describeRunning$ = true
            try {
                let first$ = true
                do {
                    describeQueued$ = false
                    if (first$ && flushInput$) await form$.finish_input_validation_$()
                    first$ = false
                    const override$ = pendingQueryOverride$
                    pendingQueryOverride$ = undefined
                    applyInputsToDraft$(override$)
                    const key$ = describeKey$()
                    if (!flushInput$ && !draft$.stale && key$ === describedKey$) continue
                    await draft$.describe()
                    if (!draft$.stale) describedKey$ = key$
                    syncFormAndBinding$()
                } while (describeQueued$)
            } finally {
                describeRunning$ = false
            }
        }

        const describeCommand$ = sys_ui_form_command.adjust_value$({
            title$: "Describe",
            action$: () => withObjectCommandErrors$(form$, runDescribe$, "SKD Describe"),
        })

        form$.accept_dialog_$ = () => withObjectCommandErrors$(form$, async () => {
            if (await form$.finish_input_validation_$() === false) return false
            applyInputsToDraft$()
            const accepted$ = draft$.accept()
            if (!accepted$.ok) {
                syncFormAndBinding$()
                throw new Error(accepted$.validation.errors.map(e => e.message).join("\n"))
            }
            return form$.close$(accepted$.dto, { skip_before_close$: true })
        }, "SKD Report Designer")

        const cancelAction$ = () => {
            draft$.cancel()
            return form$.close$(false, { skip_before_close$: true })
        }

        const okCommand$ = sys_ui_form_command.adjust_value$({ title$: "OK", action$: form$.accept_dialog_$ })
        const cancelCommand$ = sys_ui_form_command.adjust_value$({ title$: "Cancel", action$: cancelAction$ })

        return <Form$>
            <CommandBar$ auto_fill$={false} hide_all_actions$>
                <DescribeBtn$ command$={describeCommand$}/>
                <Ok$ command$={okCommand$} default_button$/>
                <Cancel$ command$={cancelCommand$}/>
            </CommandBar$>
            <StatusBanner$ title$="Status" data_path$={objectPath$.status_banner$}/>
            <Pages$ onTabActivated$={() => { void runDescribe$(false) }}>
                <QueryFieldsPage$ title$="Query & Fields">
                    <QueryRow$ group$={ui_enum_child_form_items_group.always_horizontal$}>
                        <QueryOptions$ group$={ui_enum_child_form_items_group.vertical$}>
                            <QueryLanguage$
                                title$="Language"
                                data_path$={objectPath$.query_language$}
                                list_choice_mode$
                                choice_list$={languageChoices$}
                                text_edit$={false}
                            />
                            <AutoFill$ title$="Auto fill available fields" data_path$={objectPath$.auto_fill$}/>
                            <UseQueryGroup$ title$="Use query group if possible" data_path$={objectPath$.use_query_group_if_possible$}/>
                            <RecordKeyFields$ title$="Record key fields" data_path$={objectPath$.record_key_fields$}/>
                        </QueryOptions$>
                        <QueryTextGroup$ group$={ui_enum_child_form_items_group.vertical$} horizontal_stretch$>
                            <QueryTextInput$
                                title$="Query text"
                                data_path$={objectPath$.query_text$}
                                multi_line$
                                horizontal_stretch$
                                on_edit_text_change$={event$ => { liveQueryText$ = event$.text$ }}
                                on_text_edit_end$={event$ => { liveQueryText$ = event$.text$; void runDescribe$(false, event$.text$) }}
                            />
                        </QueryTextGroup$>
                    </QueryRow$>
                    <FieldsPanel$ content$={() => <DesignerFieldsPanel$ draft$={draft$} onMutate$={syncFormAndBinding$}/>}/>
                </QueryFieldsPage$>
                <ParametersPage$ title$="Parameters">
                    <ParametersPanel$ content$={() => <DesignerParametersPanel$ draft$={draft$} onMutate$={syncFormAndBinding$}/>}/>
                </ParametersPage$>
                <ResourcesPage$ title$="Resources">
                    <ResourcesPanel$ content$={() => <DesignerResourcesPanel$ draft$={draft$} onMutate$={syncFormAndBinding$}/>}/>
                </ResourcesPage$>
                <VariantsPage$ title$="Variants & Structure">
                    <VariantsPanel$ content$={() => <DesignerVariantsPanel$ draft$={draft$} onMutate$={syncFormAndBinding$}/>}/>
                </VariantsPage$>
                <TemplatesPage$ title$="Templates">
                    <TemplatesPanel$ content$={() => <DesignerTemplatesPanel$ draft$={draft$} onMutate$={syncFormAndBinding$}/>}/>
                </TemplatesPage$>
            </Pages$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({ description$: "SKD Report Designer" } as const satisfies SpecStatic<SysUiSkdReportDesigner>),
        instanceFields$: () => ({
            query_language$: { role: attr_scalar, type: sys_string },
            query_text$: { role: attr_scalar, type: sys_string },
            auto_fill$: { role: attr_scalar, type: sys_bool },
            use_query_group_if_possible$: { role: attr_scalar, type: sys_bool },
            record_key_fields$: { role: attr_scalar, type: sys_string },
            status_banner$: { role: attr_scalar, type: sys_string },
            fields_summary$: { role: attr_scalar, type: sys_string },
            candidates_summary$: { role: attr_scalar, type: sys_string },
            pending_mappings_summary$: { role: attr_scalar, type: sys_string },
            broken_links_summary$: { role: attr_scalar, type: sys_string },
            parameters_summary$: { role: attr_scalar, type: sys_string },
            resources_summary$: { role: attr_scalar, type: sys_string },
            variants_summary$: { role: attr_scalar, type: sys_string },
            fixed_settings_summary$: { role: attr_scalar, type: sys_string },
            templates_summary$: { role: attr_scalar, type: sys_string },
        }),
    } as const satisfies MdModelClassSpec<SysUiSkdReportDesigner>)
}

export interface OpenSkdReportDesignerOptions$ {
    initialDto: SkdReportDraftDto$
    isTreeDirty: boolean
    publishedPgVersion: number
    resolutionRoot$: Md_root
    describeOptions?: SkdDesignerDraftOptions$
    formParameters?: Omit<Sys_ui_skd_report_designer_parameters, "configuration$" | "draft$" | "binding$">
}

export function openSkdReportDesigner$(options$: OpenSkdReportDesignerOptions$) {
    const entryCheck$ = checkSkdDesignerEntry$(options$.isTreeDirty, options$.publishedPgVersion)
    if (!entryCheck$.ok) {
        throw new Error(entryCheck$.message ?? "Cannot open SKD Report Designer.")
    }
    const draft$ = new SkdDesignerDraft$(options$.initialDto, {
        expectedPgVersion: options$.publishedPgVersion,
        ...options$.describeOptions,
    })
    const binding$ = buildDesignerBinding$(draft$)
    return sys_ui_skd_report_designer.open_$({
        ...options$.formParameters,
        configuration$: options$.resolutionRoot$,
        draft$,
        binding$,
    })
}
