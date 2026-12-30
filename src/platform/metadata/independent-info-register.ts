import {standardAttributeIds} from "src/platform/core/constants";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {
    attr_memory, attr_ref, attr_ref_union, attr_scalar, attr_scalar_ref_union, attr_standard, md_catalog, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts, md_document, md_persistent, md_ref_union, md_scalar_ref_union, md_temporal, sys_info_register_periodicity,
    isSharedScalar$, md_blob, md_memory_object, md_independent_info_register, sys_info_register_field_kind, type attr_field, type Md_root,
} from "src/platform/metadata/metadata";

function isMasterReferenceTarget$(type$: Md_root | null | undefined): boolean {
    return !!type$ && (type$ === md_persistent ||
        [md_catalog, md_document, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts].some(base$ => type$ === base$ || type$.prototype instanceof base$))
}

export function isMasterDimensionEligible$(field$: attr_field): boolean {
    if (field$ instanceof attr_ref) return isMasterReferenceTarget$(field$.value_type$)
    if ((field$ instanceof attr_ref_union && field$.value_type$?.prototype instanceof md_ref_union) ||
        (field$ instanceof attr_scalar_ref_union && field$.value_type$?.prototype instanceof md_scalar_ref_union)) {
        return (((field$.value_type$ as typeof md_ref_union).types_$ ?? []) as readonly Md_root[]).some(isMasterReferenceTarget$)
    }
    return false
}

export function independentRegisterPeriodicity$(type$: typeof md_independent_info_register) {
    const value$ = type$.periodicity$
    if (!value$ || value$ === sys_info_register_periodicity.empty_value_$) return sys_info_register_periodicity.nonperiodic$
    if (value$ === sys_info_register_periodicity.recorder_position$ || !Object.values(sys_info_register_periodicity.values_$).includes(value$))
        throw new Error(`${type$.name}: independent registers require nonperiodic or calendar periodicity`)
    return value$
}

/** Semantic category is independent from the field's typed value/codec role. */
export function independentInfoRegisterFieldError$(field$: attr_field): string | undefined {
    if (field$.main_filter$ != null && (field$.info_register_kind$ !== sys_info_register_field_kind.dimension$ || field$ instanceof attr_standard))
        return "main_filter$ is allowed only on independent information register dimensions"
    if (field$.name$ in {period$: 1}) {
        if (!(field$ instanceof attr_standard) || !(field$.value_type$?.prototype instanceof md_temporal))
            return "Period requires a standard temporal attribute"
        return
    }
    if (field$ instanceof attr_standard || field$.name$ in standardAttributeIds && !(field$.name$ in {posted$: 1}))
        return "Unsupported standard field on an independent information register"
    if (!(field$ instanceof attr_scalar || field$ instanceof attr_ref ||
        field$ instanceof attr_ref_union || field$ instanceof attr_scalar_ref_union || field$ instanceof attr_memory)) {
        return "Independent information register fields require a scalar, reference, scalar/reference union, or embedded memory-object role"
    }
    if (!field$.value_type$ || field$.value_type$ === md_blob || field$.value_type$.prototype instanceof md_blob) {
        return "Independent information register fields require a non-blob value type"
    }
    const kind$ = field$.info_register_kind$
    if (isSharedScalar$(field$.value_type$) && kind$ !== sys_info_register_field_kind.attribute$)
        return "Shared scalar register fields must be attributes"
    if (field$ instanceof attr_memory && (kind$ !== sys_info_register_field_kind.attribute$ ||
        !(field$.value_type$.prototype instanceof md_memory_object))) {
        return "Embedded memory objects are allowed only as independent register attributes"
    }
    if (kind$ !== sys_info_register_field_kind.attribute$ &&
        kind$ !== sys_info_register_field_kind.dimension$ &&
        kind$ !== sys_info_register_field_kind.resource$) return "Invalid information register field kind"
    if (field$.master$ === true && (kind$ !== sys_info_register_field_kind.dimension$ || !isMasterDimensionEligible$(field$))) {
        return "Master flag is allowed only on reference dimensions of an independent information register"
    }
}

export function validateIndependentInfoRegister$(type$: Md_root, fields$ = valuesIncludingInherited(type$.fields_$ ?? {}), allowEmptyDraft$ = false): void {
    if (!(type$.prototype instanceof md_independent_info_register)) return
    if (Object.getPrototypeOf(type$) !== md_independent_info_register) {
        throw new Error(`${type$.name}: independent information registers must directly extend md_independent_info_register`)
    }
    let dimensions$ = 0
    for (const field$ of fields$) {
        const error$ = independentInfoRegisterFieldError$(field$)
        if (error$) throw new Error(`${type$.name}.${field$.name$}: ${error$}`)
        if (field$.info_register_kind$ === sys_info_register_field_kind.dimension$) dimensions$++
    }
    const register$ = type$ as typeof md_independent_info_register
    const periodic$ = independentRegisterPeriodicity$(register$) !== sys_info_register_periodicity.nonperiodic$
    if (fields$.some(field$ => field$.name$ in {period$: 1}) !== periodic$)
        throw new Error(`${type$.name}: Period is required exactly when calendar periodicity is selected`)
    if (!periodic$ && register$.main_filter_on_period$ != null)
        throw new Error(type$.name + ".main_filter_on_period$: a calendar period is required")
    if (!periodic$ && (register$.enable_totals_slice_first$ || register$.enable_totals_slice_last$))
        throw new Error(`${type$.name}: slice totals require calendar periodicity`)
    if (!periodic$ && !dimensions$ && !(allowEmptyDraft$ && type$.code$ === 0)) {
        throw new Error(`${type$.name}: independent information register requires at least one dimension`)
    }
    if (type$.name$ === "app_web_socket") {
        if (periodic$) throw new Error("app_web_socket must be nonperiodic")
        const first$ = fields$.find(field$ => field$.info_register_kind$ === sys_info_register_field_kind.dimension$)
        if (!(first$ instanceof attr_ref) || first$.value_type$?.name$ !== "app_user") {
            throw new Error("app_web_socket first dimension must reference app_user")
        }
    }
}
