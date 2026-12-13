import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {operationResponseError$} from "src/platform/runtime/operation-messages";
import type {Ref} from "src/platform/runtime/impl-ref";
import type {demo_stock_balance_input, demo_warehouse, demo_warehouse_audit, trigger} from "../../md";

export async function readWarehouseStock$(inputs$: typeof demo_stock_balance_input, report$: typeof trigger.demo_stock_balance$,
    warehouse$: Ref<demo_warehouse>, audit$?: Ref<demo_warehouse_audit>, asOf$?: Date) {
    const input$ = inputs$.adjust_value$({warehouse$, ...(audit$ ? {audit$} : {}), ...(asOf$ ? {as_of$: asOf$} : {})})
    const response$ = await callCustomTrigger$(report$, input$)
    if (!response$.ok) throw operationResponseError$({msg: response$.msg}, "Could not read warehouse stock.")
    return response$.data.rows$
}
