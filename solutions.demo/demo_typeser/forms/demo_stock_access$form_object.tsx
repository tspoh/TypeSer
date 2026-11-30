// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {app_site, demo_stock_access} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_list_view} from "src/platform/ui/model/ui-items";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:


// auto code here:
/*<<MD*/
export type Form = typeof demo_stock_access$form_object
export class demo_stock_access$form_object extends md_form {
    static readonly owner$: typeof demo_stock_access
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_stock_access, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_object_form$: true, code$: 3467, description$: "Warehouse access"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_stock_access$form_object extends demo_stock_access {
    parameters$: Sys_ui_form_parameters & {main$: demo_stock_access}
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$, use$} = form$
    const {Commands$, MemberCommands$, WarehouseCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Group$, Name$, Catalogs$, Documents$, AllWarehouses$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Members$} = createMaterializedItems_$(sys_ui_f_list_view<typeof form$.members$>)
    const {Warehouses$} = createMaterializedItems_$(sys_ui_f_list_view<typeof form$.warehouses$>)
    const {Warehouse$, Member$} = createMaterializedItems_$(sys_ui_f_field)
    const showMembers$ = () => {
        Name$.title$ = form$.group$ ? "Group name" : "Account email"
        Members$.visible$ = form$.group$
    }
    use$(path_$.group$)(showMembers$)
    showMembers$()
    return <Form$ auto_fill_check$>
        <Commands$/>
        <Group$ data_path$={path_$.group$} read_only$={form$.parameters$.main$.ref$ !== demo_stock_access.empty_value_$}/>
        <Name$ data_path$={path_$.description$} auto_mark_incomplete$/>
        <Catalogs$ data_path$={path_$.catalogs$}/>
        <Documents$ data_path$={path_$.documents$}/>
        <AllWarehouses$ data_path$={path_$.all_warehouses$}/>
        <Warehouses$ data_path$={path_$.warehouses$} title$="Warehouses and folders"><WarehouseCommands$/><Warehouse$ title$="Warehouse" data_path$={Warehouses$.rowPath_$.value$}/></Warehouses$>
        <Members$ data_path$={path_$.members$} title$="Group members">
            <MemberCommands$/><Member$ title$="Account" data_path$={Members$.rowPath_$.value$}/>
        </Members$>
    </Form$>
}
