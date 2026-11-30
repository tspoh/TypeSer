// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_stock_document, demo_subsystems} from "../md";
import {sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import type {Ref} from "typeser/ref";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration} from "typeser/ui/decoration";
/*MD>>*/
// custom imports here:
import {recordView$} from "../record-view";
import {FormWarehousePerspectives} from "../warehouse-perspectives";



import {featureGuide$} from "../feature-guide";


// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_grant_paths
export class demo_feat_grant_paths extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-grant-paths", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.security$, sites$: [app_site.app$], navigation_text$: "PostgreSQL RLS, folder grants, object capabilities, period close, user perspectives", code$: 2631, description$: "RLS & live capabilities"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Documents$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Perspectives$} = form$.createItems_$(FormWarehousePerspectives)
    form$.set_main_item_$(Documents$)
    const {Intro$} = createMaterializedItems_$(Decoration)
    return <Form$>
        <Intro$ title$="Open a document to inspect your current permissions or compare the two warehouse managers below."/>
        {featureGuide$(form$, {
            source$: "triggers/demo_stock_rules-on_configuration_pre_policies.sql",
            proves$: "See how a warehouse grant and a closed inventory period change what a user can open or edit.",
            steps$: [
                "Open a posted document that predates a later count and read the reason shown on the form.",
                "When signed in, open the West and East perspectives and compare which warehouses and transfers are visible.",
            ],
            excerpt$: "grant_paths",
            contract$: "PostgreSQL evaluates warehouse access for the acting user. The form receives the permitted actions and the period-close reason.",
        })}
        <Perspectives$ form={form$}/>
        <Actions$ command_source$={Documents$}/><Documents$ data_path$={recordView$(demo_stock_document)} read_only$ vertical_stretch$/>
    </Form$>
}
