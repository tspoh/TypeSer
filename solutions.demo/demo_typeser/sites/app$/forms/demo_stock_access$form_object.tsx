import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_stock_access, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_subsystems, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_list_view} from "typeser/ui-items";
import {isEmptyRef$, type Ref} from "typeser/ref";

// auto code here:
/*<<MD*/
export type Form = typeof demo_stock_access$form_object
export class demo_stock_access$form_object extends md_form {
    static readonly owner$: typeof demo_stock_access
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_stock_access, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, main_object_form$: true, code$: 3467, description$: "Warehouse access"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_stock_access$form_object extends demo_stock_access {
    parameters$: Sys_ui_form_parameters & {main$: demo_stock_access}
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$, use$} = form$
    const {Commands$, MemberCommands$, WarehouseCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Name$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Group$, Catalogs$, Documents$, Finance$, AllWarehouses$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const {Members$} = createMaterializedItems_$(sys_ui_f_list_view<typeof form$.members$>)
    const {Warehouses$} = createMaterializedItems_$(sys_ui_f_list_view<typeof form$.warehouses$>)
    const {Warehouse$, Member$} = createMaterializedItems_$(sys_ui_f_field)
    const showMembers$ = () => {
        Name$.title$ = form$.group$ ? "Group name" : "Account email"
        Members$.visible$ = form$.group$
    }
    const syncGroupAccess$ = () => { Group$.read_only$ = !isEmptyRef$(form$.parameters$.main$.ref$) }
    use$(path_$.ref$)(syncGroupAccess$)
    syncGroupAccess$()
    use$(path_$.group$)(showMembers$)
    showMembers$()
    return <Form$ auto_fill_check$>
        <Commands$/>
        <Group$ data_path$={path_$.group$}/>
        <Name$ data_path$={path_$.description$} auto_mark_incomplete$/>
        <Catalogs$ data_path$={path_$.catalogs$}/>
        <Documents$ data_path$={path_$.documents$}/>
        <Finance$ data_path$={path_$.finance$}/>
        <AllWarehouses$ data_path$={path_$.all_warehouses$}/>
        <Warehouses$ data_path$={path_$.warehouses$} title$="Warehouses and folders"><WarehouseCommands$/><Warehouse$ title$="Warehouse" data_path$={Warehouses$.rowPath_$.value$}/></Warehouses$>
        <Members$ data_path$={path_$.members$} title$="Group members">
            <MemberCommands$/><Member$ title$="Account" data_path$={Members$.rowPath_$.value$}/>
        </Members$>
    </Form$>
}
