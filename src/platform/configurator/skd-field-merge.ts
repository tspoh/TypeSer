/**
 * SKDI-08b: Safe field-schema merge between persisted SKD field descriptors
 * and newly described PostgreSQL columns.
 *
 * Strictly separates:
 *   - field     (SQL alias)
 *   - dataPath  (manual/logical data_path$)
 *   - logicalId (positive stable integer logical_id$)
 *   - ordinal   (result/display order)
 *   - origin    (sourceTypeId / sourceField from PostgreSQL rewrite tree)
 *
 * Never rebinds by position and never wipes manual dataPath values.
 */

import type {
    SkdDescribeField$,
    SkdDiagnostic$,
    SkdFieldDescriptor$,
    SkdFieldOrigin$,
    SkdFieldRole$,
    SkdScalarKind$,
} from "../skd/types.ts"

export interface SkdMergeParamDef$ {
    name: string
    required: boolean
    scalarKind?: SkdScalarKind$
}

export interface SkdMergeTemplateRef$ {
    name: string
    fields: readonly string[]
    parameters?: readonly string[]
}

export interface SkdMergeResourceRef$ {
    field: string
    expression: string
}

export interface SkdMergeTotalFieldRef$ {
    dataPath: string
    expression: string
}

export interface SkdMergeFixedSettingRef$ {
    field: string
    kind: "filter" | "order" | "selection" | "parameter"
}

export interface SkdMergeVariantDeps$ {
    variantName: string
    fields?: readonly string[]
    filters?: readonly string[]
    orders?: readonly string[]
    groups?: readonly string[]
    resources?: readonly SkdMergeResourceRef$[]
    totalFields?: readonly SkdMergeTotalFieldRef$[]
    fixedSettings?: readonly SkdMergeFixedSettingRef$[]
    templates?: readonly SkdMergeTemplateRef$[]
    [extraKey: string]: unknown
}

export interface SkdMergeSchemaDeps$ {
    variants?: readonly SkdMergeVariantDeps$[]
    previousParameters?: readonly SkdMergeParamDef$[]
    currentParameters?: readonly SkdMergeParamDef$[]
    totalFields?: readonly SkdMergeTotalFieldRef$[]
    fixedSettings?: readonly SkdMergeFixedSettingRef$[]
    templates?: readonly SkdMergeTemplateRef$[]
}

export interface SkdMergeOptions$ {
    autoFill?: boolean
}

export type SkdBrokenLinkReason$ =
    | "removed_field"
    | "incompatible_type"
    | "removed_parameter"
    | "duplicate_alias"

export type SkdBrokenLinkScope$ =
    | "field"
    | "filter"
    | "order"
    | "group"
    | "resource"
    | "total_field"
    | "fixed_setting"
    | "template"
    | "parameter"

export interface SkdBrokenLink$ {
    reason: SkdBrokenLinkReason$
    variant?: string
    scope: SkdBrokenLinkScope$
    refName: string
    field: string
    logicalId?: number
    message: string
    fromKind?: SkdScalarKind$
    toKind?: SkdScalarKind$
    expression?: string
}

export interface SkdPendingMapping$ {
    id: string
    sourceField: string
    describedField: SkdDescribeField$
    reason: "alias_renamed_same_origin" | "ambiguous_origin"
    candidateLogicalIds: number[]
    suggestedLogicalId: number | null
}

export interface SkdMergeResult$ {
    fields: SkdFieldDescriptor$[]
    availableCandidates: SkdDescribeField$[]
    pendingMappings: SkdPendingMapping$[]
    removedFields: SkdFieldDescriptor$[]
    brokenLinks: SkdBrokenLink$[]
    duplicateAliases: string[]
    diagnostics: SkdDiagnostic$[]
    /** Retained internally so applyConfirmedMapping$ can recompute broken links accurately. */
    schemaDeps?: SkdMergeSchemaDeps$
}

/**
 * Returns the next positive integer logicalId strictly greater than all existing IDs.
 */
export function computeNewLogicalId$(existingFields: readonly { logicalId: number }[]): number {
    let maxId = 0
    for (const f of existingFields) {
        if (Number.isInteger(f.logicalId) && f.logicalId > maxId) {
            maxId = f.logicalId
        }
    }
    return maxId + 1
}

export function inferScalarKindFromDescribe$(field: SkdDescribeField$): SkdScalarKind$ {
    const rawType = (field.baseTypeName ?? field.typeName).toLowerCase().replace(/\[\]$/, "").replace(/\([^)]*\)/g, "").trim()
    if (rawType === "boolean" || rawType === "bool") return "boolean"
    if (rawType === "smallint" || rawType === "int2" || rawType === "integer" || rawType === "int" || rawType === "int4" || rawType === "bigint" || rawType === "int8") {
        return "integer"
    }
    if (rawType === "numeric" || rawType === "decimal" || rawType === "real" || rawType === "float4" || rawType === "double precision" || rawType === "float8") {
        return "decimal"
    }
    if (rawType === "date") return "date"
    if (rawType.startsWith("timestamp")) return "timestamp"
    if ((field.availableAttributes && field.availableAttributes.length > 0) || rawType === "uuid") {
        return "ref"
    }
    if (rawType === "text" || rawType === "varchar" || rawType === "character varying" || rawType === "char" || rawType === "character" || rawType === "bpchar") {
        return "string"
    }
    return "string"
}

export function isScalarKindCompatible$(fromKind: SkdScalarKind$, toKind: SkdScalarKind$): boolean {
    if (fromKind === toKind) return true
    if (fromKind === "integer" && toKind === "decimal") return true
    return false
}

function originKey$(origin: { sourceTypeId: string | null; sourceField: string | null } | null): string | null {
    if (!origin || !origin.sourceTypeId || !origin.sourceField) return null
    return `${origin.sourceTypeId}::${origin.sourceField}`
}

function buildOrigin$(field: SkdDescribeField$): SkdFieldOrigin$ | null {
    if (!field.sourceTypeId || !field.sourceField) return null
    return {
        sourceAlias: field.name,
        sourceTypeId: field.sourceTypeId,
        sourceField: field.sourceField,
    }
}

function buildRoleFromSuggested$(suggestedRoles: readonly string[]): SkdFieldRole$ | null {
    if (!suggestedRoles || suggestedRoles.length === 0) return null
    const role: SkdFieldRole$ = {}
    for (const r of suggestedRoles) {
        if (r === "dimension") role.dimension = true
        else if (r === "period") role.periodType = "main"
        else if (r === "balance") role.balance = true
    }
    return Object.keys(role).length > 0 ? role : null
}

function defaultTitle$(alias: string): string {
    const cleaned = alias.replace(/\$+$/, "").replace(/_/g, " ").trim()
    if (!cleaned) return alias
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function cloneField$(f: SkdFieldDescriptor$): SkdFieldDescriptor$ {
    return {
        ...f,
        origin: f.origin ? { ...f.origin } : null,
        role: f.role ? { ...f.role } : null,
        appearance: f.appearance ? { ...f.appearance } : null,
        restrictions: f.restrictions ? { ...f.restrictions } : null,
    }
}

function cloneDescribed$(d: SkdDescribeField$): SkdDescribeField$ {
    return {
        ...d,
        availableAttributes: (d.availableAttributes ?? []).map(a => ({ ...a })),
        suggestedRoles: [...(d.suggestedRoles ?? [])],
    }
}

function expressionReferencesField$(expression: string, candidates: readonly string[]): boolean {
    if (!expression) return false
    for (const candidate of candidates) {
        if (!candidate) continue
        const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        const re = new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`)
        if (re.test(expression)) return true
    }
    return false
}

function isAggregateExpression$(expression: string): boolean {
    return /\b(sum|avg|average|min|max|stddev|variance)\s*\(/i.test(expression)
}

function isTemplateRefArray$(value: unknown): value is readonly SkdMergeTemplateRef$[] {
    if (!Array.isArray(value)) return false
    return value.every(
        item => typeof item === "object" && item !== null && "name" in item && Array.isArray((item as SkdMergeTemplateRef$).fields),
    )
}

function collectBrokenLinks$(
    removedFields: readonly SkdFieldDescriptor$[],
    typeChanges: readonly { field: SkdFieldDescriptor$; fromKind: SkdScalarKind$; toKind: SkdScalarKind$ }[],
    duplicateAliases: readonly string[],
    schemaDeps: SkdMergeSchemaDeps$,
): SkdBrokenLink$[] {
    const links: SkdBrokenLink$[] = []

    // Duplicate alias links
    for (const alias of duplicateAliases) {
        links.push({
            reason: "duplicate_alias",
            scope: "field",
            refName: alias,
            field: alias,
            message: `Duplicate SQL column alias "${alias}" returned by query.`,
        })
    }

    const removedByToken = new Map<string, SkdFieldDescriptor$>()
    for (const f of removedFields) {
        removedByToken.set(f.field, f)
        removedByToken.set(f.dataPath, f)
    }

    const typeChangeByToken = new Map<string, { field: SkdFieldDescriptor$; fromKind: SkdScalarKind$; toKind: SkdScalarKind$ }>()
    for (const tc of typeChanges) {
        typeChangeByToken.set(tc.field.field, tc)
        typeChangeByToken.set(tc.field.dataPath, tc)
    }

    const removedParams = new Map<string, SkdMergeParamDef$>()
    if (schemaDeps.previousParameters && schemaDeps.currentParameters) {
        const currentNames = new Set(schemaDeps.currentParameters.map(p => p.name))
        for (const prev of schemaDeps.previousParameters) {
            if (!currentNames.has(prev.name)) {
                removedParams.set(prev.name, prev)
                links.push({
                    reason: "removed_parameter",
                    scope: "parameter",
                    refName: prev.name,
                    field: prev.name,
                    message: prev.required
                        ? `Mandatory parameter "${prev.name}" was removed.`
                        : `Parameter "${prev.name}" was removed.`,
                })
            }
        }
    }

    const scanTemplates = (templates: readonly SkdMergeTemplateRef$[] | undefined, variant?: string) => {
        if (!templates) return
        for (const tpl of templates) {
            for (const fName of tpl.fields) {
                const rem = removedByToken.get(fName)
                if (rem) {
                    links.push({
                        reason: "removed_field",
                        variant,
                        scope: "template",
                        refName: tpl.name,
                        field: fName,
                        logicalId: rem.logicalId,
                        message: `Template "${tpl.name}" references removed field "${fName}".`,
                    })
                }
                const tc = typeChangeByToken.get(fName)
                if (tc) {
                    links.push({
                        reason: "incompatible_type",
                        variant,
                        scope: "template",
                        refName: tpl.name,
                        field: fName,
                        logicalId: tc.field.logicalId,
                        fromKind: tc.fromKind,
                        toKind: tc.toKind,
                        message: `Template "${tpl.name}" references field "${fName}" whose type changed from ${tc.fromKind} to ${tc.toKind}.`,
                    })
                }
            }
            for (const pName of tpl.parameters ?? []) {
                const remParam = removedParams.get(pName)
                if (remParam) {
                    links.push({
                        reason: "removed_parameter",
                        variant,
                        scope: "template",
                        refName: tpl.name,
                        field: pName,
                        message: `Template "${tpl.name}" references removed parameter "${pName}".`,
                    })
                }
            }
        }
    }

    const scanTotalFields = (totals: readonly SkdMergeTotalFieldRef$[] | undefined, variant?: string) => {
        if (!totals) return
        for (const tf of totals) {
            const rem = removedByToken.get(tf.dataPath)
            if (rem) {
                links.push({
                    reason: "removed_field",
                    variant,
                    scope: "total_field",
                    refName: tf.dataPath,
                    field: tf.dataPath,
                    logicalId: rem.logicalId,
                    expression: tf.expression,
                    message: `Total field "${tf.dataPath}" references removed field.`,
                })
            } else {
                for (const rf of removedFields) {
                    if (expressionReferencesField$(tf.expression, [rf.field, rf.dataPath])) {
                        links.push({
                            reason: "removed_field",
                            variant,
                            scope: "total_field",
                            refName: tf.dataPath,
                            field: rf.field,
                            logicalId: rf.logicalId,
                            expression: tf.expression,
                            message: `Total field "${tf.dataPath}" expression references removed field "${rf.field}".`,
                        })
                    }
                }
            }
            for (const tc of typeChanges) {
                if (
                    tf.dataPath === tc.field.field
                    || tf.dataPath === tc.field.dataPath
                    || expressionReferencesField$(tf.expression, [tc.field.field, tc.field.dataPath])
                ) {
                    const aggHint = isAggregateExpression$(tf.expression) ? " used in aggregate expression" : ""
                    links.push({
                        reason: "incompatible_type",
                        variant,
                        scope: "total_field",
                        refName: tf.dataPath,
                        field: tc.field.field,
                        logicalId: tc.field.logicalId,
                        fromKind: tc.fromKind,
                        toKind: tc.toKind,
                        expression: tf.expression,
                        message: `Total field "${tf.dataPath}" references "${tc.field.field}"${aggHint} with incompatible type change ${tc.fromKind} -> ${tc.toKind}.`,
                    })
                }
            }
        }
    }

    const scanFixedSettings = (fixed: readonly SkdMergeFixedSettingRef$[] | undefined, variant?: string) => {
        if (!fixed) return
        for (const fs of fixed) {
            if (fs.kind === "parameter") {
                if (removedParams.has(fs.field)) {
                    links.push({
                        reason: "removed_parameter",
                        variant,
                        scope: "fixed_setting",
                        refName: fs.kind,
                        field: fs.field,
                        message: `Fixed setting references removed parameter "${fs.field}".`,
                    })
                }
                continue
            }
            const rem = removedByToken.get(fs.field)
            if (rem) {
                links.push({
                    reason: "removed_field",
                    variant,
                    scope: "fixed_setting",
                    refName: fs.kind,
                    field: fs.field,
                    logicalId: rem.logicalId,
                    message: `Fixed ${fs.kind} setting references removed field "${fs.field}".`,
                })
            }
            const tc = typeChangeByToken.get(fs.field)
            if (tc) {
                links.push({
                    reason: "incompatible_type",
                    variant,
                    scope: "fixed_setting",
                    refName: fs.kind,
                    field: fs.field,
                    logicalId: tc.field.logicalId,
                    fromKind: tc.fromKind,
                    toKind: tc.toKind,
                    message: `Fixed ${fs.kind} setting references "${fs.field}" with incompatible type change ${tc.fromKind} -> ${tc.toKind}.`,
                })
            }
        }
    }

    // Scan top-level dependencies
    scanTotalFields(schemaDeps.totalFields)
    scanFixedSettings(schemaDeps.fixedSettings)
    scanTemplates(schemaDeps.templates)

    // Scan every variant
    for (const variant of schemaDeps.variants ?? []) {
        const vName = variant.variantName

        const scanList = (items: readonly string[] | undefined, scope: "field" | "filter" | "order" | "group") => {
            if (!items) return
            for (const fName of items) {
                const rem = removedByToken.get(fName)
                if (rem) {
                    links.push({
                        reason: "removed_field",
                        variant: vName,
                        scope,
                        refName: fName,
                        field: fName,
                        logicalId: rem.logicalId,
                        message: `Variant "${vName}" ${scope} references removed field "${fName}".`,
                    })
                }
                const tc = typeChangeByToken.get(fName)
                if (tc) {
                    links.push({
                        reason: "incompatible_type",
                        variant: vName,
                        scope,
                        refName: fName,
                        field: fName,
                        logicalId: tc.field.logicalId,
                        fromKind: tc.fromKind,
                        toKind: tc.toKind,
                        message: `Variant "${vName}" ${scope} references "${fName}" with incompatible type change ${tc.fromKind} -> ${tc.toKind}.`,
                    })
                }
            }
        }

        scanList(variant.fields, "field")
        scanList(variant.filters, "filter")
        scanList(variant.orders, "order")
        scanList(variant.groups, "group")

        for (const res of variant.resources ?? []) {
            const rem = removedByToken.get(res.field)
            if (rem) {
                links.push({
                    reason: "removed_field",
                    variant: vName,
                    scope: "resource",
                    refName: res.field,
                    field: res.field,
                    logicalId: rem.logicalId,
                    expression: res.expression,
                    message: `Variant "${vName}" resource "${res.field}" (${res.expression}) references removed field.`,
                })
            } else {
                for (const rf of removedFields) {
                    if (expressionReferencesField$(res.expression, [rf.field, rf.dataPath])) {
                        links.push({
                            reason: "removed_field",
                            variant: vName,
                            scope: "resource",
                            refName: res.field,
                            field: rf.field,
                            logicalId: rf.logicalId,
                            expression: res.expression,
                            message: `Variant "${vName}" resource "${res.field}" expression references removed field "${rf.field}".`,
                        })
                    }
                }
            }
            for (const tc of typeChanges) {
                if (
                    res.field === tc.field.field
                    || res.field === tc.field.dataPath
                    || expressionReferencesField$(res.expression, [tc.field.field, tc.field.dataPath])
                ) {
                    links.push({
                        reason: "incompatible_type",
                        variant: vName,
                        scope: "resource",
                        refName: res.field,
                        field: tc.field.field,
                        logicalId: tc.field.logicalId,
                        fromKind: tc.fromKind,
                        toKind: tc.toKind,
                        expression: res.expression,
                        message: `Variant "${vName}" resource "${res.field}" (${res.expression}) has incompatible type change ${tc.fromKind} -> ${tc.toKind}.`,
                    })
                }
            }
        }

        scanTotalFields(variant.totalFields, vName)
        scanFixedSettings(variant.fixedSettings, vName)
        scanTemplates(variant.templates, vName)

        // Also scan any *_templates properties on the variant
        for (const [key, val] of Object.entries(variant)) {
            if (key.endsWith("_templates") && isTemplateRefArray$(val)) {
                scanTemplates(val, vName)
            }
        }
    }

    return links
}

export function mergeDescribedFields$(
    existingFields: readonly SkdFieldDescriptor$[],
    describedFields: readonly SkdDescribeField$[],
    schemaDeps: SkdMergeSchemaDeps$ = {},
    options: SkdMergeOptions$ = {},
): SkdMergeResult$ {
    const autoFill = options.autoFill !== false
    const diagnostics: SkdDiagnostic$[] = []

    // Detect duplicate SQL aliases in describedFields
    const aliasCounts = new Map<string, number>()
    for (const d of describedFields) {
        aliasCounts.set(d.name, (aliasCounts.get(d.name) ?? 0) + 1)
    }
    const duplicateAliases: string[] = []
    for (const [alias, count] of aliasCounts.entries()) {
        if (count > 1) {
            duplicateAliases.push(alias)
            diagnostics.push({
                code: "duplicate_alias",
                severity: "error",
                message: `Duplicate SQL alias "${alias}" (${count} occurrences).`,
                field: alias,
            })
        }
    }

    // Deduplicate described list (first occurrence wins for merge matching; duplicate still flagged)
    const uniqueDescribed: SkdDescribeField$[] = []
    const seenDescAlias = new Set<string>()
    for (const d of describedFields) {
        if (seenDescAlias.has(d.name)) continue
        seenDescAlias.add(d.name)
        uniqueDescribed.push(d)
    }

    const describedByAlias = new Map(uniqueDescribed.map(d => [d.name, d]))
    const matchedExistingIds = new Set<number>()
    const matchedDescribedNames = new Set<string>()

    const mergedFields: SkdFieldDescriptor$[] = []
    const typeChanges: { field: SkdFieldDescriptor$; fromKind: SkdScalarKind$; toKind: SkdScalarKind$ }[] = []

    // Step 1: Exact alias match (preserves logicalId, manual dataPath, title, folder, restrictions, appearance, role)
    for (const existing of existingFields) {
        const desc = describedByAlias.get(existing.field)
        if (!desc) continue

        matchedExistingIds.add(existing.logicalId)
        matchedDescribedNames.add(desc.name)

        const inferred = inferScalarKindFromDescribe$(desc)
        const nextKind = inferred === "timestamp" && existing.scalarKind === "date" && existing.appearance?.dateOnly
            ? existing.scalarKind : inferred
        const updated = cloneField$(existing)
        updated.ordinal = desc.ordinal
        updated.valueType = desc.typeName
        updated.scalarKind = nextKind
        updated.precision = desc.precision ?? undefined
        updated.scale = desc.scale ?? undefined
        updated.origin = buildOrigin$(desc)

        if (!isScalarKindCompatible$(existing.scalarKind, nextKind)) {
            typeChanges.push({ field: updated, fromKind: existing.scalarKind, toKind: nextKind })
            diagnostics.push({
                code: "incompatible_type_change",
                severity: "error",
                message: `Field "${existing.field}" changed type from ${existing.scalarKind} to ${nextKind}.`,
                field: existing.field,
            })
        }

        mergedFields.push(updated)
    }

    // Step 2: Origin match for unmatched fields -> pendingMappings (explicit confirmation required!)
    const unmatchedExisting = existingFields.filter(e => !matchedExistingIds.has(e.logicalId))
    const unmatchedDescribed = uniqueDescribed.filter(d => !matchedDescribedNames.has(d.name))

    const unmatchedExistingByOrigin = new Map<string, SkdFieldDescriptor$[]>()
    for (const e of unmatchedExisting) {
        const key = originKey$(e.origin)
        if (!key) continue
        const bucket = unmatchedExistingByOrigin.get(key) ?? []
        bucket.push(e)
        unmatchedExistingByOrigin.set(key, bucket)
    }

    const unmatchedDescribedByOrigin = new Map<string, SkdDescribeField$[]>()
    for (const d of unmatchedDescribed) {
        const key = originKey$(buildOrigin$(d))
        if (!key) continue
        const bucket = unmatchedDescribedByOrigin.get(key) ?? []
        bucket.push(d)
        unmatchedDescribedByOrigin.set(key, bucket)
    }

    const pendingMappings: SkdPendingMapping$[] = []
    const pendingExistingIds = new Set<number>()
    const pendingDescribedNames = new Set<string>()

    for (const d of unmatchedDescribed) {
        const key = originKey$(buildOrigin$(d))
        if (!key) continue
        const existingMatches = unmatchedExistingByOrigin.get(key)
        if (!existingMatches || existingMatches.length === 0) continue

        const describedMatches = unmatchedDescribedByOrigin.get(key) ?? []
        const isAmbiguous = existingMatches.length > 1 || describedMatches.length > 1

        pendingMappings.push({
            id: `map:${d.name}`,
            sourceField: d.name,
            describedField: cloneDescribed$(d),
            reason: isAmbiguous ? "ambiguous_origin" : "alias_renamed_same_origin",
            candidateLogicalIds: existingMatches.map(e => e.logicalId),
            suggestedLogicalId: isAmbiguous ? null : existingMatches[0].logicalId,
        })
        pendingDescribedNames.add(d.name)
        for (const e of existingMatches) {
            pendingExistingIds.add(e.logicalId)
        }
    }

    // Preserve pending existing fields in mergedFields so filters/descriptions are NOT silently dropped
    // before the developer explicitly confirms or discards the mapping.
    const removedFields: SkdFieldDescriptor$[] = []
    for (const e of unmatchedExisting) {
        if (pendingExistingIds.has(e.logicalId)) {
            mergedFields.push(cloneField$(e))
        } else {
            removedFields.push(cloneField$(e))
            diagnostics.push({
                code: "removed_field",
                severity: "warning",
                message: `Field "${e.field}" (logicalId=${e.logicalId}) is no longer present in the query output.`,
                field: e.field,
            })
        }
    }

    // Step 3: Remaining unmatched described columns
    const availableCandidates: SkdDescribeField$[] = []
    const allKnownForId = [...existingFields, ...mergedFields]

    for (const d of unmatchedDescribed) {
        if (pendingDescribedNames.has(d.name)) continue
        if (!autoFill) {
            availableCandidates.push(cloneDescribed$(d))
            continue
        }
        const nextId = computeNewLogicalId$(allKnownForId)
        const nextField: SkdFieldDescriptor$ = {
            logicalId: nextId,
            field: d.name,
            dataPath: d.name,
            title: defaultTitle$(d.name),
            valueType: d.typeName,
            scalarKind: inferScalarKindFromDescribe$(d),
            ordinal: d.ordinal,
            precision: d.precision ?? undefined,
            scale: d.scale ?? undefined,
            origin: buildOrigin$(d),
            role: buildRoleFromSuggested$(d.suggestedRoles),
        }
        mergedFields.push(nextField)
        allKnownForId.push(nextField)
    }

    // Deterministic display order
    mergedFields.sort((a, b) => a.ordinal - b.ordinal || a.logicalId - b.logicalId)

    // Step 4: Comprehensive broken-link analysis across all variants, totals, templates, drill-downs, and params
    const brokenLinks = collectBrokenLinks$(removedFields, typeChanges, duplicateAliases, schemaDeps)

    return {
        fields: mergedFields,
        availableCandidates,
        pendingMappings,
        removedFields,
        brokenLinks,
        duplicateAliases,
        diagnostics,
        schemaDeps,
    }
}

/**
 * Applies an explicitly confirmed alias rename mapping from pendingMappings onto an existing logicalId.
 * Preserves logicalId, manual dataPath, title, folder, restrictions, appearance, and role.
 */
export function applyConfirmedMapping$(
    state: SkdMergeResult$,
    sourceField: string,
    targetLogicalId: number,
): SkdMergeResult$ {
    const pendingIdx = state.pendingMappings.findIndex(p => p.sourceField === sourceField)
    if (pendingIdx === -1) {
        throw new Error(`No pending mapping found for source field "${sourceField}"`)
    }
    const pending = state.pendingMappings[pendingIdx]
    const desc = pending.describedField

    // Find target in current fields or removedFields
    let targetField = state.fields.find(f => f.logicalId === targetLogicalId)
    let fromRemoved = false
    if (!targetField) {
        targetField = state.removedFields.find(f => f.logicalId === targetLogicalId)
        fromRemoved = Boolean(targetField)
    }
    if (!targetField) {
        throw new Error(`Target logicalId ${targetLogicalId} not found for mapping "${sourceField}"`)
    }

    const nextKind = inferScalarKindFromDescribe$(desc)
    const previousKind = targetField.scalarKind

    const updatedTarget = cloneField$(targetField)
    updatedTarget.field = desc.name
    updatedTarget.ordinal = desc.ordinal
    updatedTarget.valueType = desc.typeName
    updatedTarget.scalarKind = nextKind
    updatedTarget.precision = desc.precision ?? undefined
    updatedTarget.scale = desc.scale ?? undefined
    updatedTarget.origin = buildOrigin$(desc)

    const nextFields = state.fields
        .filter(f => f.logicalId !== targetLogicalId)
        .map(cloneField$)
    nextFields.push(updatedTarget)
    nextFields.sort((a, b) => a.ordinal - b.ordinal || a.logicalId - b.logicalId)

    const nextRemoved = fromRemoved
        ? state.removedFields.filter(f => f.logicalId !== targetLogicalId).map(cloneField$)
        : state.removedFields.map(cloneField$)

    // Remove the resolved pending entry and drop targetLogicalId from any remaining ambiguous entries
    const nextPending: SkdPendingMapping$[] = []
    for (let i = 0; i < state.pendingMappings.length; i++) {
        if (i === pendingIdx) continue
        const other = state.pendingMappings[i]
        const remainingIds = other.candidateLogicalIds.filter(id => id !== targetLogicalId)
        if (remainingIds.length === 0) {
            // No remaining candidates -> treat as a new candidate? Keep original fields intact.
            continue
        }
        nextPending.push({
            ...other,
            describedField: cloneDescribed$(other.describedField),
            candidateLogicalIds: remainingIds,
            suggestedLogicalId: remainingIds.length === 1 ? remainingIds[0] : null,
            reason: remainingIds.length === 1 ? "alias_renamed_same_origin" : "ambiguous_origin",
        })
    }

    const nextDiagnostics = state.diagnostics.map(d => ({ ...d }))
    const extraTypeChanges: { field: SkdFieldDescriptor$; fromKind: SkdScalarKind$; toKind: SkdScalarKind$ }[] = []
    if (!isScalarKindCompatible$(previousKind, nextKind)) {
        extraTypeChanges.push({ field: updatedTarget, fromKind: previousKind, toKind: nextKind })
        nextDiagnostics.push({
            code: "incompatible_type_change",
            severity: "error",
            message: `Mapped field "${updatedTarget.field}" (logicalId=${targetLogicalId}) changed type from ${previousKind} to ${nextKind}.`,
            field: updatedTarget.field,
        })
    }

    const nextBrokenLinks = state.schemaDeps
        ? [
            ...state.brokenLinks.filter(
                bl => bl.logicalId !== targetLogicalId && bl.field !== sourceField,
            ),
            ...(extraTypeChanges.length > 0
                ? collectBrokenLinks$([], extraTypeChanges, [], state.schemaDeps)
                : []),
        ]
        : state.brokenLinks.filter(bl => bl.logicalId !== targetLogicalId)

    return {
        fields: nextFields,
        availableCandidates: state.availableCandidates.map(cloneDescribed$),
        pendingMappings: nextPending,
        removedFields: nextRemoved,
        brokenLinks: nextBrokenLinks,
        duplicateAliases: [...state.duplicateAliases],
        diagnostics: nextDiagnostics,
        schemaDeps: state.schemaDeps,
    }
}
