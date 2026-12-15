import {
    md_subsystem,
    sys_include_in_interface,
    type Md_root, type Md_object,
} from "src/platform/metadata/metadata"

export function compareNavigationOrder$(left$: Md_root, right$: Md_root) {
    return ((left$ as Md_object).navigation_order_$ ?? 0) - ((right$ as Md_object).navigation_order_$ ?? 0)
}

export function isEmptySubsystem$(value$: md_subsystem | undefined) {
    return !value$ || value$ === value$.metadata_$.empty_value_$ as unknown as md_subsystem
}

export function includeInNavigation$(class$: Md_root & {include_in_interface$?: sys_include_in_interface, sub_system$?: md_subsystem}) {
    const include$ = class$.include_in_interface$
    if (include$ === sys_include_in_interface.no$ || include$ === sys_include_in_interface.route_only$) return false
    if (include$ === sys_include_in_interface.yes$) return true
    return !isEmptySubsystem$(class$.sub_system$)
}
