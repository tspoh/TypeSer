import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_purchase_receipt, demo_subsystems, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {sys_ui_f_group_command_bar} from "typeser/ui-items";
import type {Ref} from "typeser/ref";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration} from "typeser/ui/decoration";
import {recordView$} from "../../../shared-ui/record-view";
import {FormWarehousePerspectives} from "../../../shared-ui/warehouse-perspectives";
import {formApplicationContext$} from "src/platform/runtime/application-context";



import {featureGuide$} from "../../../shared-ui/feature-guide";


// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_grant_paths
export class demo_feat_grant_paths extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-grant-paths", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.security$, navigation_text$: "PostgreSQL RLS, folder grants, object capabilities, period close, user perspectives", code$: 2631, description$: "RLS & live capabilities"} as const satisfies SpecStaticValues<Form>),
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
