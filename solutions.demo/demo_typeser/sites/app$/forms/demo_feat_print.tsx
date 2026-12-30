import {demo_print_request, demo_purchase_receipt, demo_purchase_receipt$receipt, demo_stock_balance_input, demo_subsystems, demo_warehouse, sku_stock_template, trigger, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt$print, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock} from "../md";
import {attr_ref, md_form, sys_include_in_interface} from "typeser";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_form_command} from "typeser/ui-items";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import type {Ref} from "typeser/ref";
import {Decoration} from "typeser/ui/decoration";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import {formCommand$, withObjectCommandErrors$} from "typeser/commands";
import {isEmptyRef$} from "typeser/ref";
import {readWarehouseStock$} from "../../../shared-ui/stock/warehouse-stock";
import {printStock$} from "../../../shared-ui/printing/stock-print";
import {recordView$} from "../../../shared-ui/record-view";
import {warehousePrint$} from "../../../shared-ui/printing/warehouse-print";

/*<<MD*/
export type Form = typeof demo_feat_print
export class demo_feat_print extends md_form {
    declare warehouse$: Ref<demo_warehouse>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-print", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.ledger$, navigation_text$: "Spreadsheet templates, print preview, QR codes, Excel XLSX export, SKU drill-down", code$: 3491, description$: "Print, spreadsheets & XLSX"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Report warehouse"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Records$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Warehouse$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Preview$, Report$} = createMaterializedItems_$(sys_ui_f_button)
    form$.set_main_item_$(Records$)
    form$.warehouse$ = demo_warehouse.getRef$(demo_warehouse.north$.ref_guid_$)
    const printReport$ = () => withObjectCommandErrors$(form$, async () => {
        const warehouse$ = form$.warehouse$
        if (isEmptyRef$(warehouse$)) throw new Error("Choose a warehouse for the stock report.")
        const rows$ = await readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, warehouse$)
        if (!form$.lifetime_signal_$.aborted && warehouse$ === form$.warehouse$)
            await printStock$(form$, rows$, warehouse$.description$, sku_stock_template)
    }, "Print SKU stock report")
    const {Intro$} = createMaterializedItems_$(Decoration)
    return <Form$>
        <Intro$ title$="Select a document for its QR printout, or choose a warehouse to print its full stock report."/>
        {featureGuide$(form$, {
            source$: "shared-ui/printing/warehouse-print.ts",
            proves$: "Inspect a posted warehouse document and reconcile its lines with an inventory workbook.",
            steps$: [
                "Select a document and choose **Preview document** to see its lines and QR code.",
                "Choose a report warehouse, then **Print SKU stock report**. Expand a folder, open an SKU cell, or download XLSX.",
            ],
            excerpt$: "print",
            contract$: "The database supplies only visible documents and stock. Both previews use named template areas and typed drill-down references.",
        })}
        <Warehouse$ data_path$={form$.path_$.warehouse$}/>
        <Report$ command$={formCommand$("Print SKU stock report", printReport$)}/>
        <Actions$ command_source$={Records$}><Preview$ current_source$={Records$.path$.current_row$} command$={sys_ui_form_command.adjust_value$({
            title$: "Preview document", action$: async () => {
                const key$ = Records$.current_key_$()
                if (typeof key$ === "string") await warehousePrint$([demo_purchase_receipt.getRef$(key$)],form$,demo_print_request,
                    trigger.demo_stock_print$,() => demo_purchase_receipt$receipt)
            },
        })}/></Actions$>
        <Records$ data_path$={recordView$(demo_purchase_receipt)} read_only$ vertical_stretch$/>
    </Form$>
}
