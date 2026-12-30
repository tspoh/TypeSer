import {valuesIncludingInherited} from "src/platform/core/helpers"
import {
    attr_collection_list, attr_data_path, attr_dynamic_view, attr_field, attr_memory_union, attr_memory_union_list,
    attr_persistent, attr_ref, attr_ref_union, attr_scalar, attr_scalar_ref_union, attr_standard, attr_table, attr_tree, attr_type, attr_type_list,
    md_accounting_register, md_accumulation_register, md_blob, md_catalog, md_characteristic_type_plan,
    md_chart_of_accounts, md_document,
    md_exchange_plan, md_independent_info_register, md_info_register, md_memory_object,
    md_settings, md_string, md_trigger, md_turnover_register, sys_allowed_message_no,
    sys_auto_change_record, sys_bool, sys_exchange_number, sys_exchange_operation,
    sys_info_register_field_kind, sys_string, sys_timestamp, sys_trigger_type, sys_uuid,
    type Md_root,
} from "./metadata"

export type ExchangePlanContentEntry$ = {
    readonly type$: Md_root
    readonly auto_record$: sys_auto_change_record
}
export type ExchangePlanBinding$ = {
    readonly content$: readonly ExchangePlanContentEntry$[]
}

/** The external representation is always a name. System enum ordinals are local. */
export function exchangeNumberMode$(mode$: sys_allowed_message_no) {
    if (mode$ === sys_allowed_message_no.greater$) return "greater"
    if (mode$ === sys_allowed_message_no.next$) return "next"
    if (mode$ === sys_allowed_message_no.any$) return "any"
    throw new Error("Unknown message number policy")
}

export function exchangeMainFilter$(type$: typeof md_independent_info_register) {
    const fields$ = valuesIncludingInherited(type$.fields_$)
    const period$ = fields$.filter(field$ => field$.name$ in {period$: 1} && type$.main_filter_on_period$ !== false)
    return [...period$, ...fields$.filter(field$ =>
        field$.info_register_kind$ === sys_info_register_field_kind.dimension$ && field$.main_filter$ !== false)]
}

function checkDataFields$(path$: string, type$: Md_root, visited$: Set<Md_root>) {
    if (visited$.has(type$)) return
    visited$.add(type$)
    for (const field$ of valuesIncludingInherited(type$.fields_$ ?? {})) {
        const at$ = path$ + "." + field$.name$
        const target$ = field$ instanceof attr_collection_list
            ? field$.value_type$?.fields_$?.value$?.value_type$ : field$.value_type$
        // Flattening a tree would discard parent links. A persistent row
        // cannot stand in for a reference, nor a metadata path for a scalar.
        if (field$ instanceof attr_tree || field$ instanceof attr_persistent ||
            field$ instanceof attr_memory_union || field$ instanceof attr_memory_union_list ||
            field$ instanceof attr_data_path || field$ instanceof attr_dynamic_view ||
            (field$ instanceof attr_type || field$ instanceof attr_type_list) && target$ === attr_field)
            throw new Error(at$ + ": unsupported exchange role " + field$.metadata_$.name$)
        if (!target$) continue
        if (target$ === md_blob || target$.prototype instanceof md_blob)
            throw new Error(at$ + ": md_blob is unavailable for exchange")
        if (target$.prototype instanceof md_memory_object) checkDataFields$(at$, target$, visited$)
    }
}

export function validateExchangeNodeFields$(type$: Md_root, fields$ = valuesIncludingInherited(type$.fields_$)) {
    if (!(type$.prototype instanceof md_exchange_plan)) return
    const required$: Record<string, Md_root> = {
        code$: md_string, description$: md_string, is_deleted$: sys_bool,
        sent_no$: sys_exchange_number, received_no$: sys_exchange_number, exchange_date$: sys_timestamp,
    }
    for (const [name$, expected$] of Object.entries(required$)) {
        const field$ = fields$.find(f$ => f$.name$ === name$)
        if (!(field$ instanceof attr_standard) || (expected$ === md_string ?
            !(field$.value_type$?.prototype instanceof md_string) || field$.value_type$ === sys_uuid :
            field$.value_type$ !== expected$)) throw new Error(`${type$.name}.${name$}: expected standard ${expected$.name}`)
    }
    for (const field$ of fields$) {
        if (Object.hasOwn(required$, field$.name$) || field$.name$ in {ref$: 1, predefined_name$: 1}) continue
        if (field$.name$ in {version$: 1, parent$: 1, owner$: 1, is_group$: 1, recorder$: 1} ||
            !(field$ instanceof attr_scalar || field$ instanceof attr_ref || field$ instanceof attr_ref_union ||
                field$ instanceof attr_scalar_ref_union || field$ instanceof attr_table))
            throw new Error(`${type$.name}.${field$.name$}: invalid exchange node field`)
    }
    if (Object.keys(type$.values_$ ?? {}).length)
        throw new Error(type$.name + ".values$: ThisNode is owned by the database")
}

export function exchangeContentKind$(type$: Md_root) {
    const base$ = typeof type$ === "function" ? Object.getPrototypeOf(type$) : undefined
    return [md_settings, md_characteristic_type_plan, md_catalog, md_document,
        md_independent_info_register, md_info_register, md_accumulation_register, md_turnover_register,
        md_accounting_register, md_chart_of_accounts].indexOf(base$) + 1
}

// Keep existing dependency numbers. Accounts follow their kinds and precede documents.
export function exchangeDependencyOrder$(type$: Md_root) {
    return typeof type$ === "function" && Object.getPrototypeOf(type$) === md_chart_of_accounts
        ? 35 : exchangeContentKind$(type$) * 10
}

/** A draft can refer to newly created metadata by token until source IDs are assigned. */
export function exchangeTarget$(plan$: typeof md_exchange_plan, type$: Md_root, published$: ReadonlySet<Md_root>,
    path$: string, newTypes$?: ReadonlySet<Md_root>) {
    const order$ = exchangeDependencyOrder$(type$)
    if (!order$ || !published$.has(type$) || type$.parent_$ !== plan$.parent_$ ||
        !(type$.code$ > 0 || type$.code$ === 0 && newTypes$?.has(type$)) ||
        (type$ as typeof md_catalog).reference_only_$ || /^(?:a_|pg_|md_dynamic_view$|sys_event_log_entry$)/.test(type$.name$ || type$.name))
        throw new Error(path$ + ".type$: expected a published application data type")
    const independent$ = order$ === 50
    const recorder$ = order$ > 50
    const filter$ = independent$ ? exchangeMainFilter$(type$ as typeof md_independent_info_register) : []
    if (recorder$ && !(type$.fields_$.recorder$ instanceof attr_standard))
        throw new Error(path$ + ".recorder$: missing recorder")
    checkDataFields$(path$, type$, new Set())
    return {type$, dependency_order: order$, key_kind: independent$ ? "info_key" : recorder$ ? "recorder" : "ref", filter$}
}

export function validateExchangeContent$(plan$: typeof md_exchange_plan, published$: ReadonlySet<Md_root>,
    content$: ExchangePlanBinding$["content$"], newTypes$?: ReadonlySet<Md_root>) {
    if (!Array.isArray(content$)) throw new Error(plan$.name + ".exchange_plan_binding_$: content$ is required")
    const seen$ = new Set<Md_root>()
    return content$.map((entry$: ExchangePlanContentEntry$, i$: number) => {
        const type$ = entry$?.type$
        const path$ = `${plan$.name}.content$[${i$}].${type$?.name ?? "type$"}`
        const target$ = exchangeTarget$(plan$, type$, published$, path$, newTypes$)
        if (seen$.has(type$)) throw new Error(path$ + ".type$: duplicate exchange target")
        seen$.add(type$)
        const auto$ = entry$.auto_record$
        if (auto$ !== sys_auto_change_record.allow$ && auto$ !== sys_auto_change_record.deny$)
            throw new Error(path$ + ".auto_record$: unknown mode")
        return {...target$, auto_record: auto$ === sys_auto_change_record.allow$ ? "allow" : "deny"}
    })
}

/** Called only with the full server configuration. Site projections omit the binding and its dependencies. */
export function validateExchangePlan$(plan$: typeof md_exchange_plan, published$: ReadonlySet<Md_root>) {
    if (Object.getPrototypeOf(plan$) !== md_exchange_plan) throw new Error(plan$.name + ": invalid exchange plan base")
    validateExchangeNodeFields$(plan$)
    const binding$ = plan$.exchange_plan_binding_$?.()
    if (!binding$) throw new Error(plan$.name + ".exchange_plan_binding_$: content$ is required")
    return validateExchangeContent$(plan$, published$, binding$.content$)
}

export function exchangeOperation$(trigger$: md_trigger) {
    const mode$ = trigger$.exchange_operation$
    if (mode$ === sys_exchange_operation.ordinary$ || mode$ === sys_exchange_operation.empty_value_$) return
    const name$ = trigger$.predefined_name$
    if (trigger$.trigger_type$ !== sys_trigger_type.custom_trigger$ ||
        mode$ !== sys_exchange_operation.export$ && mode$ !== sys_exchange_operation.import$)
        throw new Error(name$ + ".exchange_operation$: expected an exchange CustomTrigger")
    const check$ = (type$: typeof md_memory_object | null, expected$: Record<string, Md_root>) => {
        const fields$: attr_field[] = valuesIncludingInherited(type$?.fields_$ ?? {})
        if (!type$ || type$.single_field$ || Object.keys(expected$).length !== fields$.length)
            throw new Error(name$ + ": invalid exchange operation parameters")
        for (const [key$, target$] of Object.entries(expected$)) {
            const field$ = fields$.find(f$ => f$.name$ === key$)
            if (!(field$ instanceof attr_scalar) || field$.value_type$ !== target$)
                throw new Error(`${name$}.${key$}: expected ${target$.name}`)
        }
    }
    if (mode$ === sys_exchange_operation.export$) {
        check$(trigger$.in_type$, {node_code$: sys_string, expected_channel_id$: sys_uuid,
            export_id$: sys_uuid, retry_message_no$: sys_exchange_number})
        check$(trigger$.out_type$, {message_json$: sys_string})
        return "export"
    }
    check$(trigger$.in_type$, {message_json$: sys_string, allowed_mode$: sys_string})
    check$(trigger$.out_type$, {result_json$: sys_string})
    return "import"
}
