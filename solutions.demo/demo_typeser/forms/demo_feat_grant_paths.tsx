import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_purchase_receipt, demo_subsystems} from "../md";
import {sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import type {Ref} from "typeser/ref";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration} from "typeser/ui/decoration";
import {recordView$} from "../shared-ui/record-view";
import {FormWarehousePerspectives} from "../shared-ui/warehouse-perspectives";
import {formApplicationContext$} from "src/platform/runtime/application-context";



import {featureGuide$} from "../shared-ui/feature-guide";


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
    const email$ = formApplicationContext$(form$)?.init$.email
    const guest$ = !email$ || email$ === "<undefined>"
    return <Form$>
        <Intro$ title$={guest$
            ? "Open a public receipt to see why it’s read-only. Sign in to compare the two warehouse managers."
            : "Open a receipt to check your permissions, or compare the two warehouse managers below."}/>
        {featureGuide$(form$, {
            source$: "triggers/demo_stock_rules-on_configuration_pre_policies.sql",
            proves$: "See how a warehouse grant and a closed inventory period change what a user can open or edit.",
            steps$: guest$ ? [
                "Open receipt **NTH000001** and check the warehouse and the read-only message.",
                "Open **Warehouse Portal** below and find **North warehouse** in the public list.",
            ] : [
                "Open a receipt in a warehouse you can edit. If a later inventory count has closed the period, the form explains why.",
                "Open the West and East manager links and compare which warehouses and transfers are visible.",
            ],
            excerpt$: "grant_paths",
            contract$: "PostgreSQL checks guest access and warehouse permissions before checking whether a later count has closed the period. The form shows the reason that applies to you.",
        })}
        <Perspectives$ form={form$}/>
        <Actions$ command_source$={Documents$}/><Documents$ data_path$={recordView$(demo_purchase_receipt)} read_only$ vertical_stretch$/>
    </Form$>
}
