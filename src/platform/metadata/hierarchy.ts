import {keyNames$} from "src/platform/core/key-names"
import {attr_ref, attr_ref_list, attr_ref_union, attr_ref_union_list, attr_scalar_ref_union, attr_scalar_ref_union_list,
    attr_standard, md_catalog, md_characteristic_type_plan, md_enum, md_persistent, sys_event_log_entry, sys_attribute_use, ui_enum_folders_and_items,
    type attr_field, type Md_form, type Md_persistent, type Md_root} from "./metadata"

export function folderCatalog$(type$?: Md_root) {
    return !!type$ && (type$.prototype instanceof md_catalog || type$.prototype instanceof md_characteristic_type_plan) &&
        type$.fields_$?.is_group$ instanceof attr_standard
}

export function objectIsFolder$(object$: unknown) {
    return !!object$ && typeof object$ === "object" && Reflect.get(object$, keyNames$.is_group$) === true
}

export function fieldAppliesToObject$(field$: attr_field, owner$: Md_root | undefined, isGroup$: boolean) {
    if (!folderCatalog$(owner$)) return true
    if (field$ instanceof attr_standard) return !(isGroup$ && owner$!.prototype instanceof md_characteristic_type_plan && field$.name$ in {type$: 1})
    const use$ = field$.use_for$
    return use$ === sys_attribute_use.for_folder_and_item$ || (use$ === sys_attribute_use.for_folder$) === isGroup$
}

export function referenceChoiceAttribute$(field$: attr_field) {
    return field$ instanceof attr_standard && field$.value_type$?.prototype instanceof md_persistent ||
        [attr_ref, attr_ref_union, attr_scalar_ref_union, attr_ref_list, attr_ref_union_list, attr_scalar_ref_union_list].some(role$ => field$ instanceof role$)
}

export function hasReferenceObjectForm$(type$: Md_root): type$ is Md_persistent {
    return type$.prototype instanceof md_persistent &&
        (type$ !== sys_event_log_entry && !(type$.prototype instanceof md_enum) || !!(type$ as Md_persistent).main_object_form$)
}

export function resolvePersistentObjectForm$(type$: Md_persistent, object$: unknown, forms$?: {sys_ui_memory_object_properties?: Md_form}) {
    return (objectIsFolder$(object$) ? type$.main_folder_form$ : type$.main_object_form$) ?? forms$?.sys_ui_memory_object_properties
}

type ChoicePolicy = {choice_folders_and_items$?: ui_enum_folders_and_items}
export type FolderChoiceScope$ = {choice_folders_and_items$?: ui_enum_folders_and_items, exclude_subtree_ref$?: string}

export function effectiveChoiceFoldersAndItems$(item$: ChoicePolicy | undefined, attribute$: attr_field | undefined, target$?: Md_root) {
    if (!folderCatalog$(target$)) return
    for (const mode$ of [item$?.choice_folders_and_items$, attribute$?.choice_folders_and_items$])
        if (mode$ && mode$ !== ui_enum_folders_and_items.auto$) return mode$
    return attribute$ instanceof attr_standard && attribute$.name$ in {parent$: 1}
        ? ui_enum_folders_and_items.folders$ : ui_enum_folders_and_items.items$
}

export function fieldFolderScope$(item$: ChoicePolicy, field$: attr_field | undefined, type$: Md_root | undefined, local$: unknown): FolderChoiceScope$ {
    const choice_folders_and_items$ = effectiveChoiceFoldersAndItems$(item$, field$, type$)
    const parent$ = field$ instanceof attr_standard && field$.name$ in {parent$: 1}
    const exclude_subtree_ref$ = parent$ && local$ instanceof md_persistent && local$.metadata_$ === type$ &&
        local$.ref$ && local$.ref$ !== type$.empty_value_$ ? local$.ref$.ref_guid_$ : undefined
    return {choice_folders_and_items$, exclude_subtree_ref$}
}

export function hierarchyChoiceWire$(scope$: FolderChoiceScope$) {
    const mode$ = scope$.choice_folders_and_items$
    const folders_and_items = mode$ === ui_enum_folders_and_items.folders$ ? "folders" :
        mode$ === ui_enum_folders_and_items.items$ ? "items" :
        mode$ === ui_enum_folders_and_items.folders_and_items$ ? "folders_and_items" : undefined
    return {...folders_and_items ? {folders_and_items} : {}, ...scope$.exclude_subtree_ref$ ? {exclude_subtree: scope$.exclude_subtree_ref$} : {}}
}

export function resolveChoiceForm$(type$: Md_persistent, mode$: ui_enum_folders_and_items | undefined, standard$: Md_form) {
    return (mode$ === ui_enum_folders_and_items.folders$ ? type$.main_folder_choice_form$ : type$.main_choice_form$) ?? standard$
}
