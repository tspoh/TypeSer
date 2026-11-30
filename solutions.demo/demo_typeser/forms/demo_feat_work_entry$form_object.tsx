// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import type {Ref} from "src/platform/runtime/impl-ref";
import {sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_table_view} from "src/platform/ui/model/ui-items";
import {app_site, demo_feat_entry_kind, demo_feat_work_entry} from "../md";
/*MD>>*/
// custom imports here:
import {numberFixedText$} from "src/platform/core/format";
import styles from "../work-features.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_work_entry$form_object
export class demo_feat_work_entry$form_object extends md_form {
    static readonly owner$: typeof demo_feat_work_entry
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_feat_work_entry, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_object_form$: true, code$: 2421, description$: "Work entry"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_feat_work_entry$form_object extends demo_feat_work_entry {
    parameters$: Sys_ui_form_parameters & {main$: demo_feat_work_entry}
}
function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$, RowCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Code$, Date$, Warehouse$, Kind$, Target$, TotalHours$, TotalAmount$, SKU$, Hours$, Rate$, Amount$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const preview$ = () => {
        let hours$ = 0n, amount$ = 0n
        for (const line$ of form$.lines$) {
            const units$ = BigInt(numberFixedText$(line$.hours$, 2).replace(".", ""))
            const cents$ = BigInt(numberFixedText$(line$.rate$, 2).replace(".", ""))
            const product$ = units$ * cents$
            const rounded$ = ((product$ < 0n ? -product$ : product$) + 50n) / 100n * (product$ < 0n ? -1n : 1n)
            const lineAmount$ = Number(rounded$) / 100
            if (line$.amount$ !== lineAmount$) line$.amount$ = lineAmount$
            hours$ += units$
            amount$ += rounded$
        }
        if (form$.total_hours$ !== Number(hours$) / 100) form$.total_hours$ = Number(hours$) / 100
        if (form$.total_amount$ !== Number(amount$) / 100) form$.total_amount$ = Number(amount$) / 100
    }
    const showFields$ = () => {
        const policy$ = form$.kind$.ref_guid_$ === demo_feat_entry_kind.policy$.ref_guid_$
        Target$.visible$ = policy$
        Lines$.visible$ = RowCommands$.visible$ = TotalHours$.visible$ = TotalAmount$.visible$ = !policy$
        SKU$.visible$ = form$.kind$.ref_guid_$ === demo_feat_entry_kind.work$.ref_guid_$
    }
    showFields$()
    preview$()
    use$(path_$.kind$)(showFields$)
    use$(path_$.lines$.ver)(preview$)
    return <Form$ auto_fill_check$>
        <Commands$/>
        <Code$ data_path$={path_$.code$} title$="Document number" read_only$/>
        <Date$ data_path$={path_$.date$}/>
        <Warehouse$ data_path$={path_$.warehouse$} read_only$/>
        <Kind$ data_path$={path_$.kind$} read_only$/>
        <Target$ data_path$={path_$.target$}/>
        <RowCommands$ command_source$={Lines$}/>
        <Lines$ class_name$={styles.lines} data_path$={path_$.lines$}>
            <SKU$ title$="SKU" data_path$={Lines$.rowPath_$.sku$}/>
            <Hours$ title$="Hours" data_path$={Lines$.rowPath_$.hours$}/>
            <Rate$ title$="Hourly rate" data_path$={Lines$.rowPath_$.rate$}/>
            <Amount$ title$="Amount" data_path$={Lines$.rowPath_$.amount$} read_only$/>
        </Lines$>
        <TotalHours$ data_path$={path_$.total_hours$} read_only$/>
        <TotalAmount$ data_path$={path_$.total_amount$} read_only$/>
    </Form$>
}
