import {attr_memory, attr_ref, attr_scalar, md_form, sys_bool, sys_string} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_sku, demo_stock_balance_input, demo_warehouse, demo_warehouse_overview, sku_stock_template, trigger, app_user, configuration, demo_counterparty, demo_expense_category, demo_minimum_stock, demo_minimum_stock_line, demo_money, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_purchase_receipt, demo_purchase_receipt_line, demo_sales_invoice, demo_sales_invoice_line, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_balance_result, demo_stock_balance_row, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off_line, demo_subsystems, demo_uom, demo_warehouse_audit, demo_warehouse_audit_line, demo_warehouse_document_ref, demo_warehouse_entry, demo_warehouse_position, demo_warehouse_summary, low_stock} from "../md";
import {sameRef$, type Ref} from "typeser/ref";
import {errorMessage$} from "typeser/utils";
import {readUrlSearchParams$, resolveSkuFromParam$, resolveWarehouseFromParam$, subscribeRouteSearchParams$} from "../../../shared-ui/report-helpers";
import {WarehouseDashboard} from "../../../shared-ui/warehouse-dashboard"
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {formApplicationContext$} from "src/platform/runtime/application-context"
import {readWarehouseStock$} from "../../../shared-ui/stock/warehouse-stock"
import styles from "../../../shared-ui/warehouse-portal.module.css"
import {printStock$} from "../../../shared-ui/printing/stock-print"

// auto code here:
/*<<MD*/
export type Form = typeof demo_warehouse_home
export class demo_warehouse_home extends md_form {
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare search$: string
    declare overview$: demo_warehouse_overview
    declare loading$: boolean
    declare load_error$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "home", main_home_form$: true, navigation_text$: "Warehouse portal, RLS and user perspectives", code$: 3490, description$: "Warehouse Portal"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1}, sku$: {role: attr_ref, type: demo_sku, code$: 2}, search$: {role: attr_scalar, type: sys_string, code$: 3}, overview$: {role: attr_memory, type: demo_warehouse_overview, code$: 4}, loading$: {role: attr_scalar, type: sys_bool, code$: 5}, load_error$: {role: attr_scalar, type: sys_string, code$: 6}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form: FForm<Form>) {
    const {Form$, path_$, use$} = form
    const {Dashboard$} = form.createItems_$(WarehouseDashboard)
    const context = formApplicationContext$(form)!
    let revision$ = 0
    let pendingWarehouse$ = ""
    const applyRoute$ = (params$: URLSearchParams | null) => {
        const warehouse$ = params$?.get("warehouse")?.trim().toLowerCase() ?? ""
        const sku$ = params$?.get("sku")?.trim() ?? ""
        const target$ = resolveSkuFromParam$(demo_sku, sku$)
        form.sku$ = target$ ?? demo_sku.getRef$()
        form.search$ = sku$
        const known$ = resolveWarehouseFromParam$(demo_warehouse, warehouse$)
        const match$ = warehouse$ && !known$ ? [...form.overview$.warehouses$].find(row$ =>
            row$.label$.toLowerCase().startsWith(warehouse$)) : undefined
        pendingWarehouse$ = known$ || match$ ? "" : warehouse$
        form.warehouse$ = known$ ?? match$?.warehouse$ ?? demo_warehouse.getRef$()
    }
    const load$ = async () => {
        const id$ = ++revision$
        const warehouse$ = form.warehouse$
        const current$ = () => !form.lifetime_signal_$.aborted && id$ === revision$ && sameRef$(form.warehouse$, warehouse$)
        form.loading$ = true
        form.load_error$ = ""
        try {
            const input$ = demo_stock_balance_input.adjust_value$({warehouse$})
            const reply$ = await callCustomTrigger$(trigger.demo_warehouse_overview$, input$)
            if (!current$()) return
            if (!reply$.ok) throw operationResponseError$({msg: reply$.msg}, "Could not read warehouse overview.")
            form.overview$ = reply$.data
            if (pendingWarehouse$) {
                const match$ = [...reply$.data.warehouses$].find(row$ => row$.label$.toLowerCase().startsWith(pendingWarehouse$))
                pendingWarehouse$ = ""
                if (match$ && !sameRef$(match$.warehouse$, reply$.data.warehouses$.firstRow?.warehouse$)) {
                    form.warehouse$ = match$.warehouse$
                    return
                }
            }
        } catch (error$) {
            if (current$()) {
                form.overview$ = demo_warehouse_overview.adjust_value$()
                form.load_error$ = errorMessage$(error$)
            }
        } finally {
            if (current$()) form.loading$ = false
        }
    }
    const search$ = (text$: string) => {
        form.sku$ = demo_sku.getRef$()
        form.search$ = text$
    }
    const select$ = (warehouse$: Ref<demo_warehouse>) => {
        pendingWarehouse$ = ""
        search$("")
        form.warehouse$ = warehouse$
    }
    const print$ = async (warehouse$: Ref<demo_warehouse>) => {
        const id$ = revision$
        try {
            const rows$ = await readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, warehouse$)
            if (!form.lifetime_signal_$.aborted && id$ === revision$) await printStock$(form, rows$, warehouse$.description$, sku_stock_template)
        } catch (error$) {
            if (!form.lifetime_signal_$.aborted && id$ === revision$) form.load_error$ = errorMessage$(error$)
        }
    }
    applyRoute$(readUrlSearchParams$(form))
    use$(path_$.warehouse$)(() => { void load$() })
    subscribeRouteSearchParams$(form, applyRoute$)
    void load$()
    return <Form$ class_name$={styles.dashboardForm}><Dashboard$ context={context}
        warehouse={path_$.warehouse$} result={path_$.overview$} sku={path_$.sku$} filter={path_$.search$}
        loading={path_$.loading$} error={path_$.load_error$} search={search$} select={select$} print={print$} retry={load$}/></Form$>
}
