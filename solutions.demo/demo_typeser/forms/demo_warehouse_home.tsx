// auto imports here:
/*<<MD*/
import {md_form} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {app_site, demo_stock_balance_input, sku_stock_template, trigger} from "../md";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:
import {WarehouseDashboard} from "../warehouse-dashboard"
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {formApplicationContext$} from "src/platform/runtime/application-context"
import {readWarehouseStock$} from "../warehouse-stock"
import styles from "../warehouse-portal.module.css"
import {printStock$} from "../stock-print"

// auto code here:
/*<<MD*/
export type Form = typeof demo_warehouse_home
export class demo_warehouse_home extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "home", sites$: [app_site.warehouse$], main_home_form$: true, navigation_text$: "Warehouse portal, RLS and user perspectives", code$: 3490, description$: "Warehouse Portal"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form: FForm<Form>) {
    const {Form$} = form
    const {Dashboard$} = form.createItems_$(WarehouseDashboard)
    const context = formApplicationContext$(form)!
    return <Form$ class_name$={styles.dashboardForm}><Dashboard$ context={context} load={async warehouse => {
        const input = demo_stock_balance_input.adjust_value$(warehouse ? {warehouse$: warehouse} : {})
        const result = await callCustomTrigger$(trigger.demo_warehouse_overview$, input)
        if (!result.ok) throw operationResponseError$({msg: result.msg}, "Could not read warehouse overview.")
        return result.data
    }} print={async warehouse => {
        const rows = await readWarehouseStock$(demo_stock_balance_input,trigger.demo_stock_balance$,warehouse)
        if (!form.lifetime_signal_$.aborted) await printStock$(form,rows,warehouse.description$,sku_stock_template)
    }}/></Form$>
}
