// auto imports here:
/*<<MD*/
import {md_form} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {app_user, configuration, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_kind, demo_stock_line, demo_stock_quantity, demo_subsystems, demo_uom, demo_warehouse, demo_warehouse_entry, demo_warehouse_overview, demo_warehouse_position, demo_warehouse_summary, low_stock, sku_stock_template, trigger} from "../md";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:
import {WarehouseDashboard} from "../../../warehouse-dashboard"
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {formApplicationContext$} from "src/platform/runtime/application-context"
import {readWarehouseStock$} from "../../../warehouse-stock"
import styles from "../../../warehouse-portal.module.css"
import {printStock$} from "../../../stock-print"

// auto code here:
/*<<MD*/
export type Form = typeof demo_warehouse_home
export class demo_warehouse_home extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "home", main_home_form$: true, navigation_text$: "Warehouse portal, RLS and user perspectives", code$: 3490, description$: "Warehouse Portal"} as const satisfies SpecStaticValues<Form>),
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
