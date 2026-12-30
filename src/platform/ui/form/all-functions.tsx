import {ui_enum_folders_and_items} from "src/platform/metadata/metadata"
import {SystemCapability, typeAllows$} from "src/platform/runtime/live-capabilities"
import {attr_scalar, attr_tree, attr_unknown, md_accounting_register, md_accumulation_register, md_catalog, md_exchange_plan, md_characteristic_type_plan, md_chart_of_accounts,
    md_document, md_form, md_independent_info_register, md_info_register, md_memory_object, md_persistent,
    md_settings, md_turnover_register, registerType, sys_string, type Md_form, type Md_root} from "src/platform/metadata/metadata"
import type {attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {listPresentation$, metadataPresentation$} from "src/platform/metadata/metadata-representations"
import {md_report} from "src/platform/query/report-metadata"
import {predefinedGuid$} from "src/platform/core/guid"
import {persistentGuid$} from "src/platform/runtime/impl-ref"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import styles from "src/platform/styles/ui-forms.module.css"
import {FormAddon, FormGroupCommandBar, sys_ui_f_field, sys_ui_f_tree_view} from "src/platform/ui/model/ui-items"
import {ui_enum_form_item_addition_type, ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums"
import {chooseReference$, openSettingsRecord$, referenceManager$, referenceWindow$} from "./reference-tools"
import {persistentEditorParameters$, withObjectCommandErrors$} from "./standard-object-actions"

class sys_ui_function_entry extends md_memory_object {
    declare caption$: string
    declare search_text$: string
    declare launch$?: () => Promise<unknown>
    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({
            caption$: {role: attr_scalar, type: sys_string}, search_text$: {role: attr_scalar, type: sys_string},
            launch$: {role: attr_unknown, type: null},
        }),
    })
}

export class sys_ui_all_functions extends md_form {
    declare entries$: attr_tree_wrapper<sys_ui_function_entry>
    static render_form_$(form$: FForm<typeof sys_ui_all_functions>) {
        const manager$ = referenceManager$(form$)
        const init$ = manager$.parameters$.application_context$.init$
        const permitted$ = () => typeAllows$(form$,{system$: SystemCapability.allFunctions})
        if (!permitted$()) throw new Error("All functions is unavailable for this user.")
        const standard$ = manager$.form_class_$.standard_forms_$
        const categories$ = [
            ["Catalogs", [md_catalog]],
            ["Documents", [md_document]],
            ["Characteristic plans", [md_characteristic_type_plan]],
            ["Charts of accounts", [md_chart_of_accounts]],
            ["Exchange plans", [md_exchange_plan]],
            ["Registers", [md_info_register, md_independent_info_register, md_accumulation_register, md_turnover_register, md_accounting_register]],
            ["Reports", [md_report]],
            ["Settings", [md_settings]],
            ["Forms", [md_form]],
        ] as const
        const category$ = (type$: Md_root) => categories$.find(([, bases$]) =>
            bases$.some(base$ => type$.prototype instanceof base$))?.[0]
        const visible$ = (type$: Md_root) => {
            const target$ = type$.prototype instanceof md_form ? (type$ as Md_form).owner$ : type$
            return !target$ || !category$(target$) || typeAllows$(form$,{type$: target$.code$})
        }
        const launch$ = async (type$: Md_root) => {
            if (!permitted$() || !visible$(type$)) return
            if (type$.prototype instanceof md_settings) return openSettingsRecord$(form$, type$, predefinedGuid$(1, type$.code$))
            if (type$.prototype instanceof md_form) {
                const child$ = type$ as Md_form, owner$ = child$.owner$
                if (owner$?.prototype instanceof md_persistent && (child$.main_object_form$ || child$.main_folder_form$)) {
                    const chosen$ = await chooseReference$(form$, owner$ as typeof md_persistent, {choice_folders_and_items$: child$.main_folder_form$ ? ui_enum_folders_and_items.folders$ : ui_enum_folders_and_items.items$})
                    if (!chosen$) return
                    const object$ = await chosen$.get_object_$()
                    if (object$ && !form$.lifetime_signal_$.aborted && permitted$() && visible$(type$)) return child$.open_$(persistentEditorParameters$(object$, form$))
                    return
                }
                if (owner$ && child$.main_list_form$) {
                    if (await form$.request_close_$()) return manager$.navigate_$!(manager$.route_for_$!(owner$))
                    return
                }
                if (owner$ && (child$.main_choice_form$ || child$.main_folder_choice_form$)) {
                    const choice$ = {...referenceWindow$(form$), list_class$: owner$, choice_mode$: true, choice_folders_and_items$: child$.main_folder_choice_form$ ? ui_enum_folders_and_items.folders$ : undefined}
                    return child$.open_$(choice$)
                }
            }
            if (await form$.request_close_$()) return manager$.navigate_$!(manager$.route_for_$!(type$))
        }
        const [root$, ...forms$] = manager$.parameters$.classes$
        const types$ = new Set([...Object.values(root$.children), ...forms$])
        const fill$ = () => {
            form$.entries$.clear()
            if (!permitted$()) return
            for (const [category] of categories$) {
                const entries$ = Array.from(types$).filter(type$ => {
                    if (!visible$(type$) || category$(type$) !== category) return false
                    const sites$ = (type$ as typeof md_form).sites$
                    return !sites$?.length || Array.from(sites$).some(row$ => persistentGuid$(row$.value$) === init$.site_ref)
                }).map(type$ => ({type$, caption$: category === "Forms" || category === "Settings" || category === "Reports"
                    ? metadataPresentation$(type$) : listPresentation$(type$)})).sort((a,b) => a.caption$.localeCompare(b.caption$))
                if (!entries$.length) continue
                const group$ = form$.entries$.addLast({caption$: category, search_text$: category})
                for (const {type$, caption$} of entries$) group$.children.addLast({caption$, search_text$: [caption$, type$.name$, type$.code$].filter(Boolean).join(" "),
                    launch$: () => launch$(type$)})
            }
            const services$ = [
                {form$: standard$.sys_ui_find_references, system$: SystemCapability.findReferences},
                {form$: standard$.sys_ui_delete_marked_objects, system$: SystemCapability.deleteMarked},
                {form$: standard$.sys_ui_recalculate_totals, system$: SystemCapability.recalculateTotals},
            ].filter(service$ => service$.form$ && typeAllows$(form$,service$) &&
                (service$.system$ !== SystemCapability.recalculateTotals || standard$.sys_ui_recalculate_totals.available_$(manager$)) &&
                (service$.system$ !== SystemCapability.deleteMarked || manager$.capabilities$ || init$.reference_admin === true))
            if (services$.length) {
                const group$ = form$.entries$.addLast({caption$: "Standard", search_text$: "Standard"})
                for (const service$ of services$) group$.children.addLast({caption$: service$.form$.description$, search_text$: service$.form$.description$,
                    launch$: async () => {
                        if (!permitted$() || !typeAllows$(form$,service$)) return
                        if (service$.system$ === SystemCapability.recalculateTotals)
                            return standard$.sys_ui_recalculate_totals.openFor_$(form$,manager$)
                        return service$.form$.open_$(referenceWindow$(form$))
                    }})
            }
        }
        fill$()
        if (manager$.capabilities$) form$.on_dispose_$(manager$.capabilities$.subscribe$(fill$))
        const {Form$} = form$
        const {Functions$} = form$.createMaterializedItems_$(sys_ui_f_tree_view<attr_tree_wrapper<sys_ui_function_entry>>)
        const {Name$} = form$.createMaterializedItems_$(sys_ui_f_field)
        Functions$.select_on_enter_$ = true
        Functions$.row_search_text$ = row$ => row$.search_text$
        Functions$.on_selection$ = (event$: Parameters<NonNullable<typeof Functions$.on_selection$>>[0]) => {
            event$.standard_processing$ = false
            const launch$ = event$.current_row$?.launch$
            if (launch$) void withObjectCommandErrors$(form$, launch$)
        }
        return <Form$><Functions$ read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} data_path$={form$.entries$} title$="Functions" class_name$={styles.collectionView} header$={false}
            initial_tree_view_level$={0} default_item$>
            <FormGroupCommandBar name$="SearchBar$" auto_fill$={false} hide_all_actions$>
                <FormAddon name$="Search$" title$="Search functions" owner$={Functions$} type$={ui_enum_form_item_addition_type.search_string_representation$}/>
            </FormGroupCommandBar>
            <Name$ data_path$={Functions$.rowPath_$.caption$} title$="Name"/>
        </Functions$></Form$>
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {staticFieldValues$: () => ({description$: "All functions"}),
        instanceFields$: () => ({entries$: {role: attr_tree, type: sys_ui_function_entry}})})
}
