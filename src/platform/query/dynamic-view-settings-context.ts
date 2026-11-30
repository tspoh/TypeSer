import {standardAttributeIds, STORE_PATH} from "src/platform/core/constants"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import {
    metadataFieldId$,
    attr_data_path,
    attr_event,
    type Attr_field,
    attr_field,
    attr_ref,
    attr_ref_union,
    attr_scalar,
    attr_scalar_ref_union,
    attr_standard,
    attr_unknown,
    md_boolean,
    md_characteristic_type_plan,
    md_number,
    md_object,
    md_persistent,
    md_string,
    md_temporal,
    md_union,
    sys_string,
    type Md_root,
} from "src/platform/metadata/metadata"
import {isRef$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref"
import {q_conditional_appearance} from "src/platform/query/query-metadata"
import {Tree} from "src/platform/metadata/impl-tree"
import {ui_enum_table_representation} from "src/platform/ui/model/ui-enums"
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_view_effective_mode, type Q_dynamic_view_api_column} from "src/platform/query/dynamic-view"
import {
    q_auto_group_field,
    q_auto_selected_field,
    q_comparison,
    q_available_field,
    q_available_parameter,
    q_field,
    q_filter_item,
    q_group_type,
    q_nested_object_settings,
    q_order_item,
    q_parameter,
    q_period_addition_type,
    type q_schema_data_set_field,
    type q_schema_field_use_restriction,
    q_schema_parameter,
    q_selected_field,
    q_selected_field_group,
    q_settings_item_state,
    q_settings_item_view_mode,
    q_user_fields,
} from "src/platform/query/query-metadata"

export type DynamicViewSettingsProjectionOptions$ = {
    readonly field_available_$?: (field$: attr_field) => boolean
    readonly parameter_available_$?: (parameter$: q_schema_parameter) => boolean
}

export type DynamicViewSettingsIssue$ = {
    readonly path$: string
    readonly message$: string
}

export type DynamicViewSettingsCapabilities$ = {
    readonly selection_fields$: readonly q_available_field[]
    readonly filter_fields$: readonly q_available_field[]
    readonly order_fields$: readonly q_available_field[]
    readonly group_fields$: readonly q_available_field[]
    readonly appearance_fields$: readonly q_available_field[]
    readonly parameters$: readonly q_available_parameter[]
    readonly field_by_path$: ReadonlyMap<string, q_available_field>
    readonly source_field_by_path$: ReadonlyMap<string, attr_field>
    readonly projected_field_by_path$: ReadonlyMap<string, DynamicViewProjectedField$>
    readonly projected_field_by_persistent_path$: ReadonlyMap<string, DynamicViewProjectedField$>
    readonly parameter_by_name$: ReadonlyMap<string, q_available_parameter>
    readonly issues$: readonly DynamicViewSettingsIssue$[]
}

export type DynamicViewProjectedField$ = {
    readonly name$: string
    readonly value_type$: Md_root
    readonly value_role$: Attr_field
    readonly use_restriction$?: q_schema_field_use_restriction
    readonly source_field$?: attr_field
    readonly request_path$: readonly number[]
    readonly persistent_path$: readonly number[]
    readonly persistent_identity$: boolean
}

export type DynamicViewEffectiveField$ = {
    readonly available_field$: q_available_field
    readonly use_restriction$?: q_schema_field_use_restriction
    readonly source_field$?: attr_field
    readonly name$: string
    readonly value_type$: Md_root
    readonly value_role$: Attr_field
    readonly path$: readonly number[]
    readonly persistent_path$: readonly number[]
    readonly title$: string
}

export type DynamicViewGroupingLevel$ = {
    readonly path$: readonly number[]
    readonly field$: DynamicViewProjectedField$
    readonly title$: string
}

/** The published main-source standard descriptor, not a result alias, owns source hierarchy. */
export function dynamicViewSourceParent$(view$: md_dynamic_view): attr_field | undefined {
    const main$ = view$.main_table$
    if (!main$ || !(main$.prototype instanceof md_persistent)) return undefined
    const parent$ = (main$.fields_$ as {parent$?: attr_field} | undefined)?.parent$
    if (!parent$ || parent$.metadata_$ !== attr_standard || parent$.value_type$ !== main$ ||
        fieldRuntimeId$(parent$) !== standardAttributeIds.parent$) return undefined
    return parent$
}

export function effectiveDynamicViewMode$(
    view$: md_dynamic_view,
    representation$: ui_enum_table_representation | undefined,
): q_dynamic_view_effective_mode {
    if (effectiveDynamicViewGrouping$(view$).length) return q_dynamic_view_effective_mode.grouped$
    if (representation$ !== ui_enum_table_representation.tree$) return q_dynamic_view_effective_mode.flat$
    // Tree is the representation enum's empty/default value. A nonhierarchical
    // source therefore uses List; it must not require an override in every form.
    if (!dynamicViewSourceParent$(view$)) return q_dynamic_view_effective_mode.flat$
    return q_dynamic_view_effective_mode.source_tree$
}

/** Active ordinary levels in structure order; disabled settings remain stored. */
export function effectiveDynamicViewGrouping$(
    view$: md_dynamic_view,
    capabilities$ = projectDynamicViewSettings$(view$),
): readonly DynamicViewGroupingLevel$[] {
    const levels$: DynamicViewGroupingLevel$[] = []
    const seen$ = new Set<string>()
    const settings$ = view$.settings$?.firstRow
    if (settings$) {
        for (const row$ of settings$.structure$?.items$?.iterate(true) ?? []) {
            const group$ = row$[STORE_PATH].group$
            if (!group$?.use$ || group$.state$?.ref_guid_$ === q_settings_item_state.disabled$.ref$.ref_guid_$ ||
                group$.state$?.ref_guid_$ === q_settings_item_state.deleted_by_user$.ref$.ref_guid_$) continue
            let ancestor$ = row$.parentRow
            let enabled$ = true
            while (ancestor$) {
                const parent$ = ancestor$[STORE_PATH].group$
                if (!parent$?.use$ || parent$.state$?.ref_guid_$ === q_settings_item_state.disabled$.ref$.ref_guid_$ ||
                    parent$.state$?.ref_guid_$ === q_settings_item_state.deleted_by_user$.ref$.ref_guid_$) {
                    enabled$ = false
                    break
                }
                ancestor$ = ancestor$.parentRow
            }
            if (!enabled$) continue
            for (const item$ of group$.group_fields$?.items$?.iterate(true) ?? []) {
                const field$ = item$[STORE_PATH].group_field$
                if (!field$?.use$) continue
                if (!dynamicViewSupportsGrouping$(view$)) throw new Error("Ordinary Dynamic View grouping requires a main table or typed register source")
                if (field$.group_type$?.ref_guid_$ === q_group_type.hierarchy$.ref$.ref_guid_$ ||
                    field$.group_type$?.ref_guid_$ === q_group_type.hierarchy_only$.ref$.ref_guid_$)
                    throw new Error("Hierarchy grouping of a field is unavailable in Dynamic View")
                if (field$.addition_type$?.ref_guid_$ &&
                    field$.addition_type$.ref_guid_$ !== q_period_addition_type.none$.ref$.ref_guid_$)
                    throw new Error("Period addition is unavailable in Dynamic View grouping")
                const path$ = qFieldPathIds$(field$.field$)
                const key$ = qFieldKey$(field$.field$)
                const projected$ = capabilities$.projected_field_by_path$.get(key$)
                const available$ = capabilities$.group_fields$.find(candidate$ => qFieldKey$(candidate$.field$) === key$)
                if (!projected$ || !available$) throw new Error(`Unavailable Dynamic View grouping field ${key$ || "<empty>"}`)
                if (seen$.has(key$)) throw new Error(`Duplicate Dynamic View grouping field ${key$}`)
                seen$.add(key$)
                levels$.push({path$, field$: projected$, title$: available$.title$})
            }
        }
    }
    return levels$
}

export function dynamicViewSupportsGrouping$(view$: md_dynamic_view): boolean {
    return !!view$.main_table$ || !!(view$.custom_query$ && view$.register_source$ && view$.register_operation$)
}

function fieldRuntimeId$(field$: attr_field) {
    return metadataFieldId$(field$)
}

function pathKey$(path$: readonly number[]) {
    return path$.join("/")
}

export function qFieldPathIds$(field$: q_field | undefined): readonly number[] {
    const path$ = field$?.path$ as unknown
    if (Array.isArray(path$)) return path$
    if (path$ instanceof Tree) {
        return [...path$.iterate(true)].map(row$ => Number((row$ as {value$: unknown}).value$))
    }
    return []
}

export function qFieldQueryPath$(field$: q_field | undefined): Q_dynamic_view_api_column {
    const path$ = qFieldPathIds$(field$)
    const binding$ = field$?.characteristic_binding$
    const definition$ = field$?.characteristic_definition$
    if (!binding$ && !definition$) return path$
    if (!binding$ || !Number.isSafeInteger(binding$) || binding$ < 1 || path$.length !== 1 || path$[0] !== -1 ||
        !isRef$(definition$) || !(definition$.metadata_$.prototype instanceof md_characteristic_type_plan)) {
        throw new Error("Invalid characteristic field path")
    }
    const plan$ = definition$.metadata_$ as unknown as typeof md_characteristic_type_plan
    return {path: path$, definition: strictPersistentGuidForType$(plan$, definition$.ref_guid_$, "Characteristic definition"),
        binding: binding$}
}

export function qFieldKey$(field$: q_field | undefined): string {
    const path$ = qFieldQueryPath$(field$)
    return Array.isArray(path$) ? pathKey$(path$) : JSON.stringify(path$)
}

function fieldTitle$(field$: attr_field) {
    return String((field$ as attr_field & {description$?: string}).description$ || field$.name$)
}

function runtimeOnlyField$(field$: attr_field) {
    return field$ instanceof attr_unknown || field$ instanceof attr_event || field$ instanceof attr_data_path
}

function comparableField$(field$: Pick<DynamicViewProjectedField$, "value_role$" | "value_type$">) {
    const role$ = field$.value_role$
    if (![attr_scalar, attr_ref, attr_ref_union, attr_scalar_ref_union, attr_standard].includes(role$)) return false
    const type$ = field$.value_type$
    return type$.prototype instanceof md_string || type$.prototype instanceof md_number ||
        type$.prototype instanceof md_boolean || type$.prototype instanceof md_temporal ||
        type$.prototype instanceof md_persistent || type$.prototype instanceof md_union
}

export function dynamicViewFieldOrderable$(field$: Pick<DynamicViewProjectedField$, "value_role$" | "value_type$" | "use_restriction$">) {
    return field$.use_restriction$?.order$ !== true && comparableField$(field$)
}

function fieldRole$(field$: attr_field): Attr_field {
    const role$ = field$.metadata_$ as Md_root
    if (role$ === attr_field || !(role$.prototype instanceof attr_field)) {
        throw new Error(`Metadata field ${field$.name$} has no concrete value role`)
    }
    return role$ as Attr_field
}

function sourceFieldByName$(type$: Md_root, name$: string) {
    return valuesIncludingInherited(type$.fields_$ ?? {}).find(field$ => field$.name$ === name$)
}

export function projectDynamicViewSettings$(
    view$: md_dynamic_view,
    options$: DynamicViewSettingsProjectionOptions$ = {},
): DynamicViewSettingsCapabilities$ {
    const fields$: q_available_field[] = []
    const parameters$: q_available_parameter[] = []
    const fieldByPath$ = new Map<string, q_available_field>()
    const sourceFieldByPath$ = new Map<string, attr_field>()
    const projectedFieldByPath$ = new Map<string, DynamicViewProjectedField$>()
    const projectedFieldByPersistentPath$ = new Map<string, DynamicViewProjectedField$>()
    const parameterByName$ = new Map<string, q_available_parameter>()
    const issues$: DynamicViewSettingsIssue$[] = []
    const mainTable$ = view$.main_table$
    const autoFill$ = view$.auto_fill_enabled_$
    const standardFields$ = new Map<string, q_schema_data_set_field>()

    if (view$.custom_query$) {
        const seenNames$ = new Set<string>()
        const rows$ = [...(view$.fields$?.iterate(true) ?? [])]
        for (let index$ = 0; index$ < rows$.length; index$++) {
            const row$ = rows$[index$]
            const ordinal$ = index$ + 1
            const schemaField$ = row$[STORE_PATH].field$
            if (row$.parentRow || !row$.children.isEmpty() || !schemaField$) {
                issues$.push({path$: `fields$[${index$}]`, message$: "Custom-query Dynamic View fields must be flat field rows"})
                continue
            }
            const name$ = schemaField$.field$
            if (!name$ || seenNames$.has(name$)) {
                issues$.push({path$: `fields$[${index$}].field$`, message$: `Missing or duplicate custom-query result field ${name$ || "<empty>"}`})
                continue
            }
            seenNames$.add(name$)
            const declaredRole$ = schemaField$.value_role$
            const declaredType$ = schemaField$.value_type$
            const explicitSource$ = !!schemaField$.source_type$ || !!schemaField$.source_field$
            const declaredValue$ = !!declaredRole$ || !!declaredType$
            let sourceField$: attr_field | undefined
            let valueRole$: Attr_field | undefined
            let valueType$: Md_root | null = null
            if (declaredValue$) {
                if (explicitSource$ || !declaredRole$ || !declaredType$ ||
                    declaredRole$ === attr_field || !(declaredRole$.prototype instanceof attr_field)) {
                    issues$.push({
                        path$: `fields$[${index$}]`,
                        message$: `Custom-query result field ${name$} must contain either a source or a complete value_role$/value_type$ pair`,
                    })
                    continue
                }
                valueRole$ = declaredRole$
                valueType$ = declaredType$
            } else {
                const sourceType$ = schemaField$.source_type$ || mainTable$
                const sourceName$ = schemaField$.source_field$ || name$
                sourceField$ = sourceType$ ? sourceFieldByName$(sourceType$, sourceName$) : undefined
                if (!sourceType$ || !sourceField$ || runtimeOnlyField$(sourceField$) || !sourceField$.value_type$) {
                    issues$.push({
                        path$: `fields$[${index$}]`,
                        message$: `Custom-query source field ${sourceType$?.name$ ?? "<no source type>"}.${sourceName$} is unavailable`,
                    })
                    continue
                }
                if (options$.field_available_$?.(sourceField$) === false) continue
                valueRole$ = fieldRole$(sourceField$)
                valueType$ = sourceField$.value_type$
            }
            if (!valueRole$ || !valueType$) continue
            const logicalId$ = Number(schemaField$.logical_id$)
            const persistentIdentity$ = Number.isSafeInteger(logicalId$) && logicalId$ > 0
            const path$ = [ordinal$]
            const persistentPath$ = [persistentIdentity$ ? logicalId$ : ordinal$]
            const key$ = pathKey$(path$)
            const persistentKey$ = pathKey$(persistentPath$)
            if (projectedFieldByPersistentPath$.has(persistentKey$)) {
                issues$.push({path$: `fields$[${index$}].field$.logical_id$`, message$: `Duplicate projected field path ${persistentKey$}`})
                continue
            }
            const available$ = q_available_field.adjust_value$({
                title$: schemaField$.title$ || (sourceField$ ? fieldTitle$(sourceField$) : name$),
                field$: q_field.adjust_value$({path$}),
                value_type$: valueType$,
            })
            fields$.push(available$)
            fieldByPath$.set(key$, available$)
            if (sourceField$) sourceFieldByPath$.set(key$, sourceField$)
            const projected$: DynamicViewProjectedField$ = {
                name$: name$,
                use_restriction$: schemaField$[STORE_PATH].use_restriction$,
                value_type$: valueType$,
                value_role$: valueRole$,
                source_field$: sourceField$,
                request_path$: path$,
                persistent_path$: persistentPath$,
                persistent_identity$: persistentIdentity$,
            }
            projectedFieldByPath$.set(key$, projected$)
            projectedFieldByPersistentPath$.set(persistentKey$, projected$)
        }
    } else {
        const sourceFields$ = valuesIncludingInherited(mainTable$?.fields_$ ?? {})
        const sourceNames$ = view$.fields$.isEmpty() ? undefined : new Set(sourceFields$.map(field$ => field$.name$))
        for (const [index$, row$] of [...view$.fields$.iterate(true)].entries()) {
            const definition$ = row$[STORE_PATH].field$
            const name$ = definition$?.field$
            if (!name$ || row$.parentRow || !row$.children.isEmpty() || standardFields$.has(name$) ||
                name$ !== "presentation" && !sourceNames$?.has(name$)) {
                issues$.push({path$: `fields$[${index$}]`, message$: `Expected a unique direct main-table field, received ${name$ || "<empty>"}`})
                continue
            }
            standardFields$.set(name$, definition$)
        }
        if (!mainTable$ || mainTable$ === md_object || !(mainTable$.prototype instanceof md_object)) {
            issues$.push({path$: "main_table$", message$: "Standard Dynamic View requires a concrete main table"})
        } else {
            for (const field$ of sourceFields$) {
                const definition$ = standardFields$.get(field$.name$)
                if (!autoFill$ && !definition$) continue
                if (runtimeOnlyField$(field$) || options$.field_available_$?.(field$) === false) continue
                const id$ = fieldRuntimeId$(field$)
                const valueType$ = field$.value_type$
                if (!Number.isSafeInteger(id$) || id$ === 0 || !valueType$) continue
                const path$ = [id$]
                const key$ = pathKey$(path$)
                if (fieldByPath$.has(key$)) {
                    issues$.push({path$: `fields$[${id$}]`, message$: `Duplicate projected field path ${key$}`})
                    continue
                }
                const available$ = q_available_field.adjust_value$({
                    title$: definition$?.title$ || fieldTitle$(field$),
                    field$: q_field.adjust_value$({path$}),
                    value_type$: valueType$,
                })
                fields$.push(available$)
                fieldByPath$.set(key$, available$)
                sourceFieldByPath$.set(key$, field$)
                const projected$: DynamicViewProjectedField$ = {
                    name$: field$.name$,
                    use_restriction$: definition$?.[STORE_PATH].use_restriction$,
                    value_type$: valueType$,
                    value_role$: fieldRole$(field$),
                    source_field$: field$,
                    request_path$: path$,
                    persistent_path$: path$,
                    persistent_identity$: true,
                }
                projectedFieldByPath$.set(key$, projected$)
                projectedFieldByPersistentPath$.set(key$, projected$)
            }
        }
    }

    if (mainTable$ && mainTable$ !== md_persistent && mainTable$.prototype instanceof md_persistent) {
        if ([...projectedFieldByPath$.values()].some(field$ => field$.name$ === "presentation")) {
            issues$.push({path$: "fields$", message$: "presentation is a reserved system result field; use another custom-query alias"})
        } else {
            const path$ = [standardAttributeIds.presentation]
            const key$ = pathKey$(path$)
            const definition$ = standardFields$.get("presentation")
            const available$ = q_available_field.adjust_value$({
                title$: definition$?.title$ || "Presentation", field$: q_field.adjust_value$({path$}), value_type$: sys_string,
            })
            if (view$.custom_query$ || autoFill$ || definition$) fields$.push(available$)
            fieldByPath$.set(key$, available$)
            const projected$: DynamicViewProjectedField$ = {name$: "presentation", value_type$: sys_string, value_role$: attr_scalar,
                use_restriction$: definition$?.[STORE_PATH].use_restriction$, request_path$: path$, persistent_path$: path$, persistent_identity$: true}
            projectedFieldByPath$.set(key$, projected$)
            projectedFieldByPersistentPath$.set(key$, projected$)
        }
    }

    for (const available$ of view$.characteristic_fields_$ ?? []) {
        const path$ = qFieldQueryPath$(available$.field$)
        if (!("definition" in path$)) throw new Error("Projected characteristic has no typed definition path")
        const key$ = JSON.stringify(path$)
        const valueType$ = available$.value_type$
        if (!valueType$) throw new Error("Projected characteristic has no value type")
        if (fieldByPath$.has(key$)) throw new Error("Duplicate projected characteristic field")
        const projected$: DynamicViewProjectedField$ = {
            name$: `characteristic_${path$.binding}_${path$.definition.replaceAll("-", "")}$`,
            value_type$: valueType$,
            value_role$: valueType$.prototype instanceof md_persistent ? attr_ref : attr_scalar,
            request_path$: path$.path, persistent_path$: path$.path, persistent_identity$: true,
        }
        fields$.push(available$)
        fieldByPath$.set(key$, available$)
        projectedFieldByPath$.set(key$, projected$)
        projectedFieldByPersistentPath$.set(key$, projected$)
    }

    for (const parameter$ of view$.data_parameters$ ?? []) {
        if (!(parameter$ instanceof q_schema_parameter) || options$.parameter_available_$?.(parameter$) === false) continue
        const name$ = parameter$.name$
        if (!name$) {
            issues$.push({path$: "data_parameters$", message$: "Dynamic View parameter has no name"})
            continue
        }
        if (parameterByName$.has(name$)) {
            issues$.push({path$: `data_parameters$.${name$}`, message$: `Duplicate Dynamic View parameter ${name$}`})
            continue
        }
        const available$ = q_available_parameter.adjust_value$({
            title$: parameter$.title$ || name$,
            use$: parameter$.use$,
            visible$: true,
            value_list_allowed$: parameter$.value_list_allowed$,
            deny_incomplete_values$: parameter$.deny_incomplete_values$,
            parameter$: q_parameter.adjust_value$({name$: name$, title$: parameter$.title$ || name$}),
            value_type$: parameter$.value_type$,
        })
        parameters$.push(available$)
        parameterByName$.set(name$, available$)
    }

    const selectionFields$: q_available_field[] = [], filterFields$: q_available_field[] = []
    const orderFields$: q_available_field[] = [], groupFields$: q_available_field[] = []
    const canGroup$ = dynamicViewSupportsGrouping$(view$)
    for (const field$ of fields$) {
        const projected$ = projectedFieldByPath$.get(qFieldKey$(field$.field$))!
        const restriction$ = projected$.use_restriction$
        if (restriction$?.field$ !== true) selectionFields$.push(field$)
        if (restriction$?.condition$ !== true) filterFields$.push(field$)
        if (!comparableField$(projected$)) continue
        if (restriction$?.order$ !== true) orderFields$.push(field$)
        if (canGroup$ && restriction$?.group$ !== true && !field$.field$.characteristic_binding$) groupFields$.push(field$)
    }
    return {
        selection_fields$: selectionFields$,
        filter_fields$: filterFields$,
        order_fields$: orderFields$,
        group_fields$: groupFields$,
        appearance_fields$: fields$.filter(field$ => !field$.field$.characteristic_binding$),
        parameters$,
        field_by_path$: fieldByPath$,
        source_field_by_path$: sourceFieldByPath$,
        projected_field_by_path$: projectedFieldByPath$,
        projected_field_by_persistent_path$: projectedFieldByPersistentPath$,
        parameter_by_name$: parameterByName$,
        issues$,
    }
}

export function effectiveDynamicViewSelection$(
    view$: md_dynamic_view,
    options$: DynamicViewSettingsProjectionOptions$ = {},
): readonly DynamicViewEffectiveField$[] {
    const capabilities$ = projectDynamicViewSettings$(view$, options$)
    const selectable$ = new Map(capabilities$.selection_fields$.map(field$ => [qFieldKey$(field$.field$), field$]))
    const fallback$ = () => [...selectable$].map(([key$, available$]) => {
        const projectedField$ = capabilities$.projected_field_by_path$.get(key$)
        if (!projectedField$) throw new Error(`Projected Dynamic View field ${key$} has no result descriptor`)
        return {
            available_field$: available$,
            use_restriction$: projectedField$.use_restriction$,
            source_field$: projectedField$.source_field$,
            name$: projectedField$.name$,
            value_type$: projectedField$.value_type$,
            value_role$: projectedField$.value_role$,
            path$: projectedField$.request_path$,
            persistent_path$: projectedField$.persistent_path$,
            title$: available$.title$,
        }
    })

    for (const settings$ of view$.settings$?.iterate(true) ?? []) {
        const selected$: DynamicViewEffectiveField$[] = []
        const selectedPaths$ = new Set<string>()
        let auto$ = false
        for (const row$ of settings$.selection$?.items$?.iterate(true) ?? []) {
            const storage$ = (row$ as unknown as {[STORE_PATH]: Record<PropertyKey, unknown>})[STORE_PATH]
            for (const candidate$ of Object.values(storage$)) {
                if (candidate$ instanceof q_auto_selected_field) {
                    if (candidate$.use$) auto$ = true
                    continue
                }
                const selectedField$ = candidate$ instanceof q_selected_field || candidate$ instanceof q_selected_field_group
                    ? candidate$
                    : undefined
                if (!selectedField$?.use$) continue
                const path$ = qFieldPathIds$(selectedField$.field$)
                if (!path$.length) continue
                const key$ = qFieldKey$(selectedField$.field$)
                if (selectedPaths$.has(key$)) continue
                const available$ = selectable$.get(key$)
                if (!available$) throw new Error(`Effective Dynamic View selection contains unavailable field path ${key$}`)
                const projectedField$ = capabilities$.projected_field_by_path$.get(key$)
                if (!projectedField$) throw new Error(`Effective Dynamic View selection contains unprojected field path ${key$}`)
                selectedPaths$.add(key$)
                selected$.push({
                    available_field$: available$,
                    use_restriction$: projectedField$.use_restriction$,
                    source_field$: projectedField$.source_field$,
                    name$: projectedField$.name$,
                    value_type$: projectedField$.value_type$,
                    value_role$: projectedField$.value_role$,
                    path$,
                    persistent_path$: projectedField$.persistent_path$,
                    title$: selectedField$.title$ || available$.title$,
                })
            }
        }
        if (selected$.length) return selected$
        if (auto$) return fallback$()
    }
    return fallback$()
}

export function validateDynamicViewSettings$(
    view$: md_dynamic_view,
    options$: DynamicViewSettingsProjectionOptions$ = {},
): readonly DynamicViewSettingsIssue$[] {
    const capabilities$ = projectDynamicViewSettings$(view$, options$)
    const issues$: DynamicViewSettingsIssue$[] = [...capabilities$.issues$]
    if (!view$.main_table$) {
        if (!view$.custom_query$) issues$.push({path$: "main_table$", message$: "A View without main_table$ needs a custom query"})
        const keyFields$ = [...(view$.key_fields$ ?? [])]
        const keyType$ = view$.key_type$?.ref_guid_$
        const fieldValue$ = q_dynamic_list_key_type.field_value$.ref$.ref_guid_$
        const rowKey$ = q_dynamic_list_key_type.row_key$.ref$.ref_guid_$
        if (keyType$ !== fieldValue$ && keyType$ !== rowKey$ || !keyFields$.length ||
            keyType$ === fieldValue$ && keyFields$.length !== 1) {
            issues$.push({path$: "key_type$", message$: "Field value needs one key field; row key needs one or more"})
        }
        const seenKeys$ = new Set<number>()
        for (const [index$, field$] of keyFields$.entries()) {
            const path$ = qFieldPathIds$(field$)
            const ordinal$ = path$[0]
            if (path$.length !== 1 || !Number.isSafeInteger(ordinal$) || ordinal$ < 1 || seenKeys$.has(ordinal$) ||
                capabilities$.field_by_path$.size > 0 && !capabilities$.field_by_path$.has(pathKey$(path$))) {
                issues$.push({path$: `key_fields$[${index$}]`, message$: "Key field must identify one unique result field"})
            }
            seenKeys$.add(ordinal$)
        }
    }
    const settingsRows$ = [...(view$.settings$?.iterate(true) ?? [])]
    try { effectiveDynamicViewGrouping$(view$, capabilities$) }
    catch (error$) {
        issues$.push({path$: "settings$.structure$", message$: error$ instanceof Error ? error$.message : String(error$)})
    }
    const visited$ = {general: new WeakSet<object>(), selection: new WeakSet<object>(), filter: new WeakSet<object>(), fixed: new WeakSet<object>()}

    const visit$ = (value$: unknown, path$: string, purpose$?: "selection" | "filter" | "fixed"): void => {
        if (value$ == null || typeof value$ !== "object" || isRef$(value$)) return
        // Appearance has a permissive, independent compiler: invalid rules do not invalidate the list.
        if (value$ instanceof q_conditional_appearance) return
        if (value$ instanceof Tree) {
            let index$ = 0
            for (const row$ of value$.iterate(true)) visit$(row$, `${path$}[${index$++}]`, purpose$)
            return
        }
        if (Array.isArray(value$)) return
        const seen$ = visited$[purpose$ ?? "general"]
        if (seen$.has(value$)) return
        seen$.add(value$)

        if (value$ instanceof q_user_fields) {
            issues$.push({path$: path$, message$: "User fields are report-only and are unavailable in Dynamic View settings"})
        }
        if (value$ instanceof q_order_item && value$.use$) {
            const key$ = qFieldKey$(value$.field$)
            const projected$ = capabilities$.projected_field_by_path$.get(key$)
            const allowed$ = purpose$ === "fixed" ? projected$ && comparableField$(projected$)
                : capabilities$.order_fields$.some(field$ => qFieldKey$(field$.field$) === key$)
            if (!allowed$) {
                issues$.push({path$: `${path$}.field$`, message$: `Unavailable Dynamic View order field ${key$ || "<empty>"}`})
            }
        }
        if (purpose$ !== "fixed") {
            if (value$ instanceof q_filter_item && value$.use$ &&
                value$.view_mode$?.ref_guid_$ !== q_settings_item_view_mode.inaccessible$.ref_guid_$) purpose$ = "filter"
            if ((value$ instanceof q_selected_field || value$ instanceof q_selected_field_group) && value$.use$) purpose$ = "selection"
        }
        if (value$ instanceof q_auto_group_field) {
            issues$.push({path$: path$, message$: "Auto group field is report-only and is unavailable in Dynamic View settings"})
        }
        if (value$ instanceof q_field) {
            const fieldPath$ = qFieldPathIds$(value$)
            if (!fieldPath$.length || fieldPath$.some(id$ => !Number.isSafeInteger(id$) || id$ === 0)) {
                issues$.push({path$: `${path$}.path$`, message$: "Settings field path must contain non-zero integer descriptor ids"})
            } else if (!capabilities$.field_by_path$.has(qFieldKey$(value$))) {
                const first$ = capabilities$.field_by_path$.get(pathKey$([fieldPath$[0]]))
                const firstType$ = first$?.value_type$
                const unionTraversal$ = fieldPath$.length > 1 && firstType$ &&
                    (firstType$ === md_union || firstType$.prototype instanceof md_union)
                issues$.push({
                    path$: `${path$}.path$`,
                    message$: unionTraversal$
                        ? "Settings field path cannot traverse through a declared union field"
                        : `Unknown or unavailable Dynamic View field path ${pathKey$(fieldPath$)}`,
                })
            } else if (purpose$ === "filter" || purpose$ === "selection") {
                const eligible$ = purpose$ === "filter" ? capabilities$.filter_fields$ : capabilities$.selection_fields$
                const key$ = qFieldKey$(value$)
                if (!eligible$.some(field$ => qFieldKey$(field$.field$) === key$)) {
                    issues$.push({path$: path$, message$: `Unavailable Dynamic View ${purpose$} field ${key$}`})
                }
            }
        }
        if (value$ instanceof q_parameter) {
            if (!value$.name$ || !capabilities$.parameter_by_name$.has(value$.name$)) {
                issues$.push({path$: `${path$}.name$`, message$: `Unknown or unavailable Dynamic View parameter ${value$.name$ || "<empty>"}`})
            }
        }
        if (value$ instanceof q_nested_object_settings) {
            const settingsId$ = value$.settings_id$
            if (!Number.isSafeInteger(settingsId$) || settingsId$ < 1 || settingsId$ > settingsRows$.length) {
                issues$.push({path$: `${path$}.settings_id$`, message$: `Nested settings id ${settingsId$} does not identify a settings row`})
            }
        }
        // Collection rows expose the materialized metadata and storage on their own row prototype.
        const object$ = value$ as Partial<md_object>
        const metadata$ = object$.metadata_$ as (Md_root & {single_field$?: boolean}) | undefined
        const storage$ = (value$ as {[STORE_PATH]?: Record<PropertyKey, unknown>})[STORE_PATH]
        if (!metadata$?.fields_$ || !storage$) return
        const fields$ = valuesIncludingInherited(metadata$.fields_$ ?? {})
        const activeFields$ = fields$.filter(field$ => Object.hasOwn(storage$, field$.name$))
        if (metadata$.single_field$ && activeFields$.length !== 1) {
            issues$.push({path$: path$, message$: `Single-field settings value has ${activeFields$.length} active alternatives instead of one`})
        }
        for (const field$ of activeFields$) {
            if (value$ instanceof q_filter_item && field$.name$ in {right_value$: 1} &&
                (value$.comparison_type$?.ref_guid_$ === q_comparison.filled$.ref_guid_$ ||
                    value$.comparison_type$?.ref_guid_$ === q_comparison.not_filled$.ref_guid_$)) continue
            visit$(storage$[field$.name$], `${path$}.${field$.name$}`, purpose$)
        }
    }

    for (let index$ = 0; index$ < settingsRows$.length; index$++) visit$(settingsRows$[index$], `settings$[${index$}]`)
    const fixedStorage$ = (view$.fixed_settings$ as unknown as {[STORE_PATH]: Record<string, unknown>})[STORE_PATH];
    for (const field$ of valuesIncludingInherited(view$.fixed_settings$.metadata_$.fields_$)) {
        if (Object.hasOwn(fixedStorage$, field$.name$) && !(field$.name$ in {filter$: 1, order$: 1})) {
            issues$.push({path$: `fixed_settings$.${field$.name$}`, message$: "Fixed View settings support only filter and tie-break order"});
        }
    }
    visit$(view$.fixed_settings$, "fixed_settings$", "fixed")
    return issues$
}

export function assertDynamicViewSettings$(
    view$: md_dynamic_view,
    owner$: string,
    options$: DynamicViewSettingsProjectionOptions$ = {},
) {
    const issues$ = validateDynamicViewSettings$(view$, options$)
    if (!issues$.length) return
    throw new Error(issues$.map(issue$ => `${owner$}.${issue$.path$}: ${issue$.message$}`).join("\n"))
}
