import {attr_dynamic_view, attr_ref, attr_ref_union, attr_scalar, attr_unknown, md_form, sys_bool, sys_include_in_interface, sys_integer, sys_register_boundary, sys_string100, sys_timestamp} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {demo_counterparty, demo_debt_kind, demo_money, demo_settlement, demo_settlement_recorder, demo_subsystems, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement_activity, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language} from "typeser/query/dynamic-view";
import {settlementBalancesForm$} from "../../../shared-ui/settlement-balances";

// auto code here:
/*<<MD*/
function summary$() {
    return {
        ref$: "00000000-0000-0000-0000-00030dccffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}],
        fields$: [{field$: {field$: keyNames$.counterparty$ as "counterparty$", title$: "Customer", value_role$: attr_ref, value_type$: demo_counterparty}}, {field$: {field$: keyNames$.opening$ as "opening$", title$: "Opening", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.increase$ as "increase$", title$: "Sales billed", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.paid$ as "paid$", title$: "Paid", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.closing$ as "closing$", title$: "Closing balance", value_role$: attr_scalar, value_type$: demo_money}}],
        settings$: [],
        data_parameters$: [{name$: "begin", value_type$: sys_register_boundary}, {name$: "end", value_type$: sys_register_boundary}, {name$: "debt_kind", value_type$: demo_debt_kind}, {name$: "all_cp", value_type$: sys_bool}, {name$: "cp", value_type$: demo_counterparty}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT r.counterparty$,
       r.amount_opening_balance$ AS opening$,
       r.amount_receipt$ AS increase$,
       r.amount_expense$ AS paid$,
       r.amount_closing_balance$ AS closing$
FROM demo_settlement.BalanceAndTurnovers(&begin, &end, None, RecordsAndPeriodBoundaries, debt_kind$ = &debt_kind) AS r
WHERE (&all_cp OR r.counterparty$ = &cp)`
        }:undefined,
    } as const
}

function details$() {
    return {
        ref$: "00000000-0000-0000-0000-00040dccffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.sql$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.recorder$ as "recorder$", title$: "Document", source_type$: demo_settlement}}, {field$: {field$: keyNames$.rn$ as "rn$", title$: "Row", source_type$: demo_settlement}}, {field$: {field$: keyNames$.period$ as "period$", title$: "Date", source_type$: demo_settlement}}, {field$: {field$: keyNames$.counterparty$ as "counterparty$", title$: "Customer", source_type$: demo_settlement}}, {field$: {field$: keyNames$.direction$ as "direction$", title$: "Operation", value_role$: attr_scalar, value_type$: sys_string100}}, {field$: {field$: keyNames$.amount$ as "amount$", title$: "Amount (USD)", source_type$: demo_settlement}}],
        settings$: [],
        data_parameters$: [{name$: "debt_kind", value_type$: demo_debt_kind}, {name$: "has_begin", value_type$: sys_bool}, {name$: "begin_ts", value_type$: sys_timestamp}, {name$: "has_end", value_type$: sys_bool}, {name$: "end_ts", value_type$: sys_timestamp}, {name$: "all_cp", value_type$: sys_bool}, {name$: "cp", value_type$: demo_counterparty}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT r.recorder$, r.rn$, r.period$, r.counterparty$,
       CASE WHEN r.is_debit$ THEN 'Invoice' ELSE 'Payment' END::sys_string100 AS direction$,
       r.amount$
FROM demo_settlement AS r
WHERE r.active$ AND r.debt_kind$ = (($2::jsonb ->> 'debt_kind')::demo_debt_kind$_ref)
  AND (NOT coalesce(($2::jsonb ->> 'has_begin')::boolean, false) OR r.period$ >= (($2::jsonb ->> 'begin_ts')::sys_timestamp))
  AND (NOT coalesce(($2::jsonb ->> 'has_end')::boolean, false) OR r.period$ <= (($2::jsonb ->> 'end_ts')::sys_timestamp))
  AND (coalesce(($2::jsonb ->> 'all_cp')::boolean, true) OR r.counterparty$ = (($2::jsonb ->> 'cp')::demo_counterparty$_ref))`
        }:undefined,
    } as const
}

export type Form = typeof demo_customer_balances
export class demo_customer_balances extends md_form {
    declare period$: unknown
    declare counterparty$: Ref<demo_counterparty>
    declare summary$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof summary$>>>
    declare details$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof details$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "customer-balances", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.finance$, navigation_text$: "Customer receivable balances, period turnovers, and invoice/payment drill-down", code$: 3532, description$: "Customer balances"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({period$: {role: attr_unknown, type: null, code$: 1, description$: "Period"}, counterparty$: {role: attr_ref, type: demo_counterparty, code$: 2, description$: "Customer"}, summary$: {role: attr_dynamic_view, type: summary$, main_field$: true, code$: 3, description$: "Summary"}, details$: {role: attr_dynamic_view, type: details$, code$: 4, description$: "By document"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return settlementBalancesForm$(form$, "receivable", demo_counterparty, demo_debt_kind)
}
