import minimumTemplateSource from "./templates/demo_stock_document$minimum.tsdoc.json?raw";
import receiptTemplateSource from "./templates/demo_stock_document$receipt.tsdoc.json?raw";
import expenseTemplateSource from "./templates/demo_stock_document$expense.tsdoc.json?raw";
import transferTemplateSource from "./templates/demo_stock_document$transfer.tsdoc.json?raw";
import auditTemplateSource from "./templates/demo_stock_document$audit.tsdoc.json?raw";
import write_offTemplateSource from "./templates/demo_stock_document$write_off.tsdoc.json?raw";
import sku_stockTemplateSource from "./templates/sku_stock.tsdoc.json?raw";

import {warehousePrint$} from "./shared-ui/printing/warehouse-print";


/*<<MD*/
import {attr_memory, attr_ref, attr_ref_list, attr_ref_union, attr_ref_union_list, attr_register_resource, attr_scalar, attr_scalar_ref_union, attr_standard, attr_table, md_accounting_register, md_accumulation_register, md_blob, md_boolean, md_catalog, md_characteristic_type_plan, md_chart_of_accounts, md_command, md_document, md_enum, md_independent_info_register, md_info_register, md_memory_object, md_memory_union, md_metadata, md_number, md_ref_union, md_report, md_scalar_ref_union, md_settings, md_site, md_string, md_style, md_subsystem, md_template, md_temporal, md_trigger, md_turnover_register, sys_account_type, sys_any_number, sys_any_scalar_ref_union, sys_attribute_use, sys_bool, sys_boolean_mode, sys_codes_series, sys_command_group, sys_command_parameter_usage_mode, sys_data_time, sys_field_indexing, sys_include_in_interface, sys_info_register_field_kind, sys_info_register_periodicity, sys_integer, sys_mime_type, sys_number_mode, sys_sql_library, sys_string, sys_string100, sys_string_mode, sys_temporal_kind, sys_timestamp, sys_trigger_type, ui_enum_folders_and_items} from "src/platform/metadata/metadata";
import type {CommandHandler$} from "src/platform/metadata/metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import mdStyles$ from "./md-styles.module.css";
import mdStylesSource$ from "./md-styles.module.css?raw";
import {readCellStyle} from "src/platform/styles/cell-style";
import {md_dynamic_view} from "src/platform/query/dynamic-view";
import {md_api_operation, md_api_resource, md_api_service} from "src/platform/metadata/api-service";
import mcp_install_handler$ from "./triggers/mcp_install-on_configuration_pre_policies.sql?raw";
import mcp_finalize_handler$ from "./triggers/mcp_finalize-on_configuration_saved.sql?raw";
import mcp_handler$ from "./triggers/mcp-custom_trigger.sql?raw";
import demo_attachment$read_handler$ from "./triggers/demo_attachment$read-rls_select_permissive.sql?raw";
import demo_attachment$delete_handler$ from "./triggers/demo_attachment$delete-before_delete.sql?raw";
import demo_attachment$write_handler$ from "./triggers/demo_attachment$write-before_write.sql?raw";
import demo_attachment$file_handler$ from "./triggers/demo_attachment$file-on_write.sql?raw";
import get_request_handler$ from "./triggers/get_request-api.sql?raw";
import create_request_handler$ from "./triggers/create_request-api.sql?raw";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import initialize_handler$ from "./triggers/initialize-on_configuration_saved.sql?raw";
import hosted_demo_access_handler$ from "./triggers/hosted_demo_access-on_user_request.sql?raw";
import allow_local_substitution_handler$ from "./triggers/allow_local_substitution-on_user_request.sql?raw";
import app_user$read_handler$ from "./triggers/app_user$read-rls_select_permissive.sql?raw";
import app_user$write_handler$ from "./triggers/app_user$write-before_write.sql?raw";
import demo_request$read_handler$ from "./triggers/demo_request$read-rls_select_permissive.sql?raw";
import demo_request$write_handler$ from "./triggers/demo_request$write-before_write.sql?raw";
import demo_request_permission$read_handler$ from "./triggers/demo_request_permission$read-rls_select_permissive.sql?raw";
import demo_request_permission$write_handler$ from "./triggers/demo_request_permission$write-before_write.sql?raw";
import demo_practice_write_handler$ from "./triggers/demo_practice_write-before_write.sql?raw";
import demo_feature_ticket$read_handler$ from "./triggers/demo_feature_ticket$read-rls_select_permissive.sql?raw";
import demo_shipping_box$read_handler$ from "./triggers/demo_shipping_box$read-rls_select_permissive.sql?raw";
import type {attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
import {attr_list_wrapper, attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import demo_feat_work_entry$prepare_handler$ from "./triggers/demo_feat_work_entry$prepare-before_write.sql?raw";
import demo_feat_work_entry$post_handler$ from "./triggers/demo_feat_work_entry$post-on_write.sql?raw";
import demo_feat_work_entry$retain_handler$ from "./triggers/demo_feat_work_entry$retain-before_delete.sql?raw";
import demo_feat_work_entry$read_handler$ from "./triggers/demo_feat_work_entry$read-rls_select_permissive.sql?raw";
import demo_feat_capacity$read_handler$ from "./triggers/demo_feat_capacity$read-rls_select_permissive.sql?raw";
import demo_feat_capacity$check_balance_handler$ from "./triggers/demo_feat_capacity$check_balance-on_write.sql?raw";
import demo_feat_time$read_handler$ from "./triggers/demo_feat_time$read-rls_select_permissive.sql?raw";
import demo_feat_tariff$read_handler$ from "./triggers/demo_feat_tariff$read-rls_select_permissive.sql?raw";
import demo_feat_tariff$delete_handler$ from "./triggers/demo_feat_tariff$delete-rls_delete_permissive.sql?raw";
import demo_feat_tariff$update_handler$ from "./triggers/demo_feat_tariff$update-rls_update_permissive.sql?raw";
import demo_feat_tariff$insert_handler$ from "./triggers/demo_feat_tariff$insert-rls_insert_permissive.sql?raw";
import demo_feat_tariff$write_handler$ from "./triggers/demo_feat_tariff$write-before_write.sql?raw";
import demo_feat_service_policy$read_handler$ from "./triggers/demo_feat_service_policy$read-rls_select_permissive.sql?raw";
import demo_feat_entry_kind$read_handler$ from "./triggers/demo_feat_entry_kind$read-rls_select_permissive.sql?raw";
import demo_feat_work_summary_handler$ from "./triggers/demo_feat_work_summary-custom_trigger.sql?raw";
import feature_socket_handler$ from "./triggers/feature_socket-custom_trigger.sql?raw";
import feature_journal_handler$ from "./triggers/feature_journal-custom_trigger.sql?raw";
import feature_import_handler$ from "./triggers/feature_import-custom_trigger.sql?raw";
import feature_contracts_handler$ from "./triggers/feature_contracts-custom_trigger.sql?raw";
import app_web_socket$read_handler$ from "./triggers/app_web_socket$read-rls_select_permissive.sql?raw";
import feature_view_ai_handler$ from "./triggers/feature_view_ai-on_configuration_pre_policies.sql?raw";
import feature_text_handler$ from "./triggers/feature_text-before_view.sql?raw";
import open_request_widget_handler$ from "./triggers/open_request_widget-api.sql?raw";
import authorize_request_widget_handler$ from "./triggers/authorize_request_widget-api.sql?raw";
import type {Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import demo_warehouse$read_handler$ from "./triggers/demo_warehouse$read-rls_select_permissive.sql?raw";
import demo_uom$read_handler$ from "./triggers/demo_uom$read-rls_select_permissive.sql?raw";
import demo_sku_kind$read_handler$ from "./triggers/demo_sku_kind$read-rls_select_permissive.sql?raw";
import demo_sku_property$read_handler$ from "./triggers/demo_sku_property$read-rls_select_permissive.sql?raw";
import demo_sku_kind_property$read_handler$ from "./triggers/demo_sku_kind_property$read-rls_select_permissive.sql?raw";
import demo_sku$read_handler$ from "./triggers/demo_sku$read-rls_select_permissive.sql?raw";
import demo_sku_value$read_handler$ from "./triggers/demo_sku_value$read-rls_select_permissive.sql?raw";
import demo_sku_stock$read_handler$ from "./triggers/demo_sku_stock$read-rls_select_permissive.sql?raw";
import demo_sku_minimum$read_handler$ from "./triggers/demo_sku_minimum$read-rls_select_permissive.sql?raw";
import demo_stock_access$read_handler$ from "./triggers/demo_stock_access$read-rls_select_permissive.sql?raw";
import demo_sku_value$insert_handler$ from "./triggers/demo_sku_value$insert-rls_insert_permissive.sql?raw";
import demo_sku_value$update_handler$ from "./triggers/demo_sku_value$update-rls_update_permissive.sql?raw";
import demo_sku_value$delete_handler$ from "./triggers/demo_sku_value$delete-rls_delete_permissive.sql?raw";
import demo_stock_catalog_write_handler$ from "./triggers/demo_stock_catalog_write-before_write.sql?raw";
import demo_purchase_receipt$read_handler$ from "./triggers/demo_purchase_receipt$read-rls_select_permissive.sql?raw";
import demo_purchase_receipt$prepare_handler$ from "./triggers/demo_purchase_receipt$prepare-before_write.sql?raw";
import demo_purchase_receipt$post_handler$ from "./triggers/demo_purchase_receipt$post-on_write.sql?raw";
import demo_purchase_receipt$delete_handler$ from "./triggers/demo_purchase_receipt$delete-before_delete.sql?raw";
import demo_sales_invoice$read_handler$ from "./triggers/demo_sales_invoice$read-rls_select_permissive.sql?raw";
import demo_sales_invoice$prepare_handler$ from "./triggers/demo_sales_invoice$prepare-before_write.sql?raw";
import demo_sales_invoice$post_handler$ from "./triggers/demo_sales_invoice$post-on_write.sql?raw";
import demo_sales_invoice$delete_handler$ from "./triggers/demo_sales_invoice$delete-before_delete.sql?raw";
import demo_stock_transfer$read_handler$ from "./triggers/demo_stock_transfer$read-rls_select_permissive.sql?raw";
import demo_stock_transfer$prepare_handler$ from "./triggers/demo_stock_transfer$prepare-before_write.sql?raw";
import demo_stock_transfer$post_handler$ from "./triggers/demo_stock_transfer$post-on_write.sql?raw";
import demo_stock_transfer$delete_handler$ from "./triggers/demo_stock_transfer$delete-before_delete.sql?raw";
import demo_stock_write_off$read_handler$ from "./triggers/demo_stock_write_off$read-rls_select_permissive.sql?raw";
import demo_stock_write_off$prepare_handler$ from "./triggers/demo_stock_write_off$prepare-before_write.sql?raw";
import demo_stock_write_off$post_handler$ from "./triggers/demo_stock_write_off$post-on_write.sql?raw";
import demo_stock_write_off$delete_handler$ from "./triggers/demo_stock_write_off$delete-before_delete.sql?raw";
import demo_warehouse_audit$read_handler$ from "./triggers/demo_warehouse_audit$read-rls_select_permissive.sql?raw";
import demo_warehouse_audit$prepare_handler$ from "./triggers/demo_warehouse_audit$prepare-before_write.sql?raw";
import demo_warehouse_audit$post_handler$ from "./triggers/demo_warehouse_audit$post-on_write.sql?raw";
import demo_warehouse_audit$delete_handler$ from "./triggers/demo_warehouse_audit$delete-before_delete.sql?raw";
import demo_minimum_stock$read_handler$ from "./triggers/demo_minimum_stock$read-rls_select_permissive.sql?raw";
import demo_minimum_stock$prepare_handler$ from "./triggers/demo_minimum_stock$prepare-before_write.sql?raw";
import demo_minimum_stock$post_handler$ from "./triggers/demo_minimum_stock$post-on_write.sql?raw";
import demo_minimum_stock$delete_handler$ from "./triggers/demo_minimum_stock$delete-before_delete.sql?raw";
import demo_stock_access$changed_handler$ from "./triggers/demo_stock_access$changed-on_write.sql?raw";
import demo_stock_access$write_handler$ from "./triggers/demo_stock_access$write-before_write.sql?raw";
import demo_stock_print_handler$ from "./triggers/demo_stock_print-custom_trigger.sql?raw";
import demo_warehouse_overview_handler$ from "./triggers/demo_warehouse_overview-custom_trigger.sql?raw";
import demo_stock_balance_handler$ from "./triggers/demo_stock_balance-custom_trigger.sql?raw";
import demo_stock_pack_load_handler$ from "./triggers/demo_stock_pack_load-custom_trigger.sql?raw";
import demo_stock_pack_status_handler$ from "./triggers/demo_stock_pack_status-custom_trigger.sql?raw";
import demo_stock_rules_handler$ from "./triggers/demo_stock_rules-on_configuration_pre_policies.sql?raw";
import demo_stock_initialize_handler$ from "./triggers/demo_stock_initialize-on_configuration_saved.sql?raw";
import demo_counterparty$read_handler$ from "./triggers/demo_counterparty$read-rls_select_permissive.sql?raw";
import demo_expense_category$read_handler$ from "./triggers/demo_expense_category$read-rls_select_permissive.sql?raw";
import demo_payment$read_handler$ from "./triggers/demo_payment$read-rls_select_permissive.sql?raw";
import demo_payment$prepare_handler$ from "./triggers/demo_payment$prepare-before_write.sql?raw";
import demo_payment$post_handler$ from "./triggers/demo_payment$post-on_write.sql?raw";
import demo_payment$delete_handler$ from "./triggers/demo_payment$delete-before_delete.sql?raw";
import demo_sku_cost$read_handler$ from "./triggers/demo_sku_cost$read-rls_select_permissive.sql?raw";
import demo_settlement$read_handler$ from "./triggers/demo_settlement$read-rls_select_permissive.sql?raw";
import demo_sales$read_handler$ from "./triggers/demo_sales$read-rls_select_permissive.sql?raw";
import demo_expenses$read_handler$ from "./triggers/demo_expenses$read-rls_select_permissive.sql?raw";
import demo_stock_document_valuation_handler$ from "./triggers/demo_stock_document_valuation-custom_trigger.sql?raw";
import demo_counterparty_balance_handler$ from "./triggers/demo_counterparty_balance-custom_trigger.sql?raw";
import demo_profit_loss_report_handler$ from "./triggers/demo_profit_loss_report-custom_trigger.sql?raw";
import demo_walkthrough_links_handler$ from "./triggers/demo_walkthrough_links-custom_trigger.sql?raw";
import demo_accounts$read_handler$ from "./triggers/demo_accounts$read-rls_select_permissive.sql?raw";
import demo_ledger$read_handler$ from "./triggers/demo_ledger$read-rls_select_permissive.sql?raw";
import demo_balance_sheet_raw$ from "./reports/demo_balance_sheet.skd.json?raw";
import demo_income_statement_raw$ from "./reports/demo_income_statement.skd.json?raw";
import demo_trial_balance_raw$ from "./reports/demo_trial_balance.skd.json?raw";
import demo_general_ledger_raw$ from "./reports/demo_general_ledger.skd.json?raw";
import demo_journal_raw$ from "./reports/demo_journal.skd.json?raw";
import demo_inventory_activity_raw$ from "./reports/demo_inventory_activity.skd.json?raw";
import demo_settlement_activity_raw$ from "./reports/demo_settlement_activity.skd.json?raw";
import demo_sales_analysis_raw$ from "./reports/demo_sales_analysis.skd.json?raw";
import demo_expense_analysis_raw$ from "./reports/demo_expense_analysis.skd.json?raw";
import demo_reconciliation_raw$ from "./reports/demo_reconciliation.skd.json?raw";

export type Configuration = typeof configuration
export class configuration extends md_metadata {
    static override get templates_$() { return {sku_stock_template$: sku_stock_template} as const }
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 201, description$: "TypeSer"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => ([
            app_site,
            demo_subsystems,
            low_stock,
            sku_stock_template,
            demo_box_fragile,
            demo_box_signature,
            demo_box_insurance,
            demo_box_measure,
            demo_box_weight,
            demo_stock_quantity,
            demo_money,
            demo_price,
            demo_percent,
            demo_feat_decimal,
            demo_feat_ui_hours,
            demo_account_number,
            demo_box_phone,
            demo_field_notes,
            demo_field_markdown,
            demo_field_short_text,
            demo_field_code,
            demo_attachment_name,
            demo_feat_ui_month,
            demo_feat_ui_date,
            demo_attachment_file,
            demo_attachment_owner,
            demo_stock_recorder,
            demo_ledger_recorder,
            demo_warehouse_document_ref,
            demo_settlement_recorder,
            demo_expenses_recorder,
            demo_feat_ui_action,
            demo_sku_property_value,
            demo_field_value,
            demo_purchase_receipt_line,
            demo_sales_invoice_line,
            demo_stock_transfer_line,
            demo_stock_write_off_line,
            demo_warehouse_audit_line,
            demo_minimum_stock_line,
            demo_stock_balance_row,
            demo_print_request,
            demo_print_line,
            demo_print_document,
            demo_print_batch,
            demo_stock_balance_input,
            demo_stock_balance_result,
            demo_warehouse_summary,
            demo_warehouse_position,
            demo_warehouse_entry,
            demo_warehouse_overview,
            demo_stock_pack_input,
            demo_stock_pack_result,
            demo_doc_valuation_input,
            demo_doc_valuation_line,
            demo_doc_valuation_result,
            demo_counterparty_balance_input,
            demo_counterparty_balance_result,
            demo_profit_loss_input,
            demo_profit_loss_expense,
            demo_profit_loss_doc,
            demo_profit_loss_result,
            demo_walkthrough_input,
            demo_walkthrough_result,
            demo_link_input,
            demo_link_result,
            demo_widget_input,
            demo_widget_result,
            view_ai_policy,
            view_ai_proposal,
            demo_feat_work_line,
            demo_feat_ledger_input,
            demo_feat_ledger_result,
            demo_feat_ui_step,
            demo_feat_workstream,
            demo_box_dimensions,
            demo_box_line,
            demo_feat_release,
            demo_feat_ui_inspection,
            demo_feat_ui_review,
            demo_feat_ui_link,
            demo_feat_erp_line,
            demo_feat_cascade_line,
            mcp_get_request_input,
            mcp_create_request_input,
            mcp_request_result,
            site_http_request,
            site_http_response,
            trigger,
            api_service,
            api_operation,
            demo_api_resource,
            demo_balance_sheet,
            demo_income_statement,
            demo_trial_balance,
            demo_general_ledger,
            demo_journal,
            demo_inventory_activity,
            demo_settlement_activity,
            demo_sales_analysis,
            demo_expense_analysis,
            demo_reconciliation,
            demo_warehouse,
            demo_uom,
            demo_sku_kind,
            demo_sku_kind_property,
            demo_sku,
            demo_counterparty,
            demo_expense_category,
            demo_stock_access,
            demo_feature_ticket,
            app_user,
            demo_request,
            demo_shipping_box,
            demo_attachment,
            demo_purchase_receipt,
            demo_sales_invoice,
            demo_stock_transfer,
            demo_stock_write_off,
            demo_warehouse_audit,
            demo_minimum_stock,
            demo_payment,
            demo_feat_work_entry,
            demo_debt_kind,
            demo_payment_kind,
            demo_stock_pack_size,
            view_ai_transport,
            demo_feat_entry_kind,
            demo_request_state,
            demo_sku_property,
            demo_accounts,
            demo_practice_settings,
            demo_feat_service_policy,
            demo_sku_minimum,
            demo_feat_tariff,
            demo_sku_value,
            app_web_socket,
            demo_import_receipt,
            demo_request_permission,
            demo_sku_stock,
            demo_sku_cost,
            demo_settlement,
            demo_feat_capacity,
            demo_sales,
            demo_expenses,
            demo_feat_time,
            demo_ledger,
        ] satisfies SpecChildren<Configuration>),
    } as const satisfies MdModelClassSpec<Configuration>
}

export type App_site = typeof app_site
export class app_site extends md_site {
    declare static readonly admin$: app_site
    declare static readonly app$: app_site
    declare static readonly integration$: app_site
    declare static readonly warehouse$: app_site
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 202, description$: "Sites"} as const satisfies SpecStaticValues<App_site>),
        values$: () => ({admin$: {ref$: 1, description$: "Configurator"}, app$: {ref$: 2, description$: "Workspace"}, integration$: {ref$: 3, description$: "Integration"}, warehouse$: {ref$: 4, description$: "Warehouse"}} as const satisfies SpecValues<App_site>),
    } as const satisfies MdModelClassSpec<App_site>
}

export type Demo_subsystems = typeof demo_subsystems
export class demo_subsystems extends md_subsystem {
    declare static readonly warehouse$: demo_subsystems
    declare static readonly stock_documents$: demo_subsystems
    declare static readonly stock_catalogs$: demo_subsystems
    declare static readonly finance$: demo_subsystems
    declare static readonly features$: demo_subsystems
    declare static readonly ledger$: demo_subsystems
    declare static readonly views$: demo_subsystems
    declare static readonly developer$: demo_subsystems
    declare static readonly security$: demo_subsystems
    declare static readonly model$: demo_subsystems
    declare static readonly forms$: demo_subsystems
    declare static readonly connections$: demo_subsystems
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2121, description$: "Demo sections"} as const satisfies SpecStaticValues<Demo_subsystems>),
        values$: () => ({warehouse$: {description$: "Warehouse", navigation_text$: "Inventory, documents, catalogs, valuation, sales margin, and stock balances"}, stock_documents$: {description$: "Documents", navigation_text$: "Purchase receipts, sales invoices, transfers, write-offs, audits, minimums, and payments", parent$: demo_subsystems.warehouse$}, stock_catalogs$: {description$: "Catalogs", navigation_text$: "Warehouses, SKUs, suppliers, customers, expense categories, characteristics, attachments, and permissions", parent$: demo_subsystems.warehouse$}, finance$: {description$: "Finance", navigation_text$: "Balance sheet, income statement, trial balance, journal and reconciliations"}, features$: {description$: "Platform features", navigation_text$: "Developer examples and source guides"}, ledger$: {description$: "Documents, registers & print", navigation_text$: "Follow a posted document into balances, turnovers, dated rates and a printable workbook.", parent$: demo_subsystems.features$}, views$: {description$: "Lists, queries & AI views", navigation_text$: "Page through large lists, group records and turn an instruction into checked view settings.", parent$: demo_subsystems.features$}, developer$: {description$: "Multi-site, MCP & real-time", navigation_text$: "Expose a warehouse portal, an MCP tool and a live notification from one configuration.", parent$: demo_subsystems.features$}, security$: {description$: "Access, RLS & files", navigation_text$: "Compare two managers, inspect folder grants and open files owned by a document.", parent$: demo_subsystems.features$}, model$: {description$: "Model, characteristics & PostgreSQL", navigation_text$: "Add a typed item property, inspect storage and reproduce a stale write.", parent$: demo_subsystems.features$}, forms$: {description$: "Managed forms, UX & maps", navigation_text$: "Edit union values, react to a field change, use a shortcut and locate a warehouse on a map.", parent$: demo_subsystems.features$}, connections$: {description$: "Integrations", navigation_text$: "Requests, OAuth and MCP Apps"}} as const satisfies SpecValues<Demo_subsystems>),
    } as const satisfies MdModelClassSpec<Demo_subsystems>
}

export type Low_stock = typeof low_stock
export class low_stock extends md_style {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], class_name$: mdStyles$.low_stock, css_text$: __IS_DEV__ ? readCellStyle(mdStylesSource$, "low_stock") : "", code$: 3483} as const satisfies SpecStaticValues<Low_stock>),
    } as const satisfies MdModelClassSpec<Low_stock>
}

export type Sku_stock_template = typeof sku_stock_template
export class sku_stock_template extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], read_type$: demo_sku, code$: 3480, description$: "SKU stock"} as const satisfies SpecStaticValues<Sku_stock_template>),
    } as const satisfies MdModelClassSpec<Sku_stock_template>
    static source$(): unknown {return JSON.parse(sku_stockTemplateSource)}
}

export type Demo_box_fragile = typeof demo_box_fragile
export class demo_box_fragile extends md_boolean {
    static spec_$: any = {
        staticFieldValues$: () => ({true_text$: "Yes", false_text$: "No", sites$: [app_site.app$], code$: 3576, description$: "Fragile"} as const satisfies SpecStaticValues<Demo_box_fragile>),
    } as const satisfies MdModelClassSpec<Demo_box_fragile>
}

export type Demo_box_signature = typeof demo_box_signature
export class demo_box_signature extends md_boolean {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_boolean_mode.choice$, true_text$: "Collect a signature", false_text$: "No signature needed", sites$: [app_site.app$], code$: 3577, description$: "Signature required"} as const satisfies SpecStaticValues<Demo_box_signature>),
    } as const satisfies MdModelClassSpec<Demo_box_signature>
}

export type Demo_box_insurance = typeof demo_box_insurance
export class demo_box_insurance extends md_boolean {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_boolean_mode.switch$, true_text$: "Yes", false_text$: "No", sites$: [app_site.app$], code$: 3578, description$: "Insured"} as const satisfies SpecStaticValues<Demo_box_insurance>),
    } as const satisfies MdModelClassSpec<Demo_box_insurance>
}

export type Demo_box_measure = typeof demo_box_measure
export class demo_box_measure extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 8, precision$: 2, mode$: sys_number_mode.unsigned$, sites$: [app_site.app$], code$: 3579, description$: "Package measurement"} as const satisfies SpecStaticValues<Demo_box_measure>),
    } as const satisfies MdModelClassSpec<Demo_box_measure>
}

export type Demo_box_weight = typeof demo_box_weight
export class demo_box_weight extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 9, precision$: 3, mode$: sys_number_mode.unsigned$, sites$: [app_site.app$], code$: 3583, description$: "Weight in kilograms"} as const satisfies SpecStaticValues<Demo_box_weight>),
    } as const satisfies MdModelClassSpec<Demo_box_weight>
}

export type Demo_stock_quantity = typeof demo_stock_quantity
export class demo_stock_quantity extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 15, precision$: 3, sites$: [app_site.app$, app_site.warehouse$], code$: 3444, description$: "Stock quantity"} as const satisfies SpecStaticValues<Demo_stock_quantity>),
    } as const satisfies MdModelClassSpec<Demo_stock_quantity>
}

export type Demo_money = typeof demo_money
export class demo_money extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 15, precision$: 2, sites$: [app_site.app$, app_site.warehouse$], code$: 3501, description$: "Money (USD)"} as const satisfies SpecStaticValues<Demo_money>),
    } as const satisfies MdModelClassSpec<Demo_money>
}

export type Demo_price = typeof demo_price
export class demo_price extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 15, precision$: 2, mode$: sys_number_mode.unsigned$, sites$: [app_site.app$, app_site.warehouse$], code$: 3502, description$: "Unit price (USD)"} as const satisfies SpecStaticValues<Demo_price>),
    } as const satisfies MdModelClassSpec<Demo_price>
}

export type Demo_percent = typeof demo_percent
export class demo_percent extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 7, precision$: 2, sites$: [app_site.app$], code$: 3503, description$: "Percent"} as const satisfies SpecStaticValues<Demo_percent>),
    } as const satisfies MdModelClassSpec<Demo_percent>
}

export type Demo_feat_decimal = typeof demo_feat_decimal
export class demo_feat_decimal extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 12, precision$: 2, sites$: [app_site.app$], code$: 2400, description$: "Hours and money"} as const satisfies SpecStaticValues<Demo_feat_decimal>),
    } as const satisfies MdModelClassSpec<Demo_feat_decimal>
}

export type Demo_feat_ui_hours = typeof demo_feat_ui_hours
export class demo_feat_ui_hours extends md_number {
    static spec_$: any = {
        staticFieldValues$: () => ({digit_count$: 6, precision$: 2, mode$: sys_number_mode.unsigned$, sites$: [app_site.app$], code$: 2200, description$: "Hours and rates"} as const satisfies SpecStaticValues<Demo_feat_ui_hours>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_hours>
}

export type Demo_account_number = typeof demo_account_number
export class demo_account_number extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 4, sites$: [app_site.app$], code$: 3599, description$: "Account number"} as const satisfies SpecStaticValues<Demo_account_number>),
    } as const satisfies MdModelClassSpec<Demo_account_number>
}

export type Demo_box_phone = typeof demo_box_phone
export class demo_box_phone extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 16, regexp$: "^$|^[0-9]{10}$", mask$: "(999) 999-9999", sites$: [app_site.app$], code$: 3584, description$: "Local phone number"} as const satisfies SpecStaticValues<Demo_box_phone>),
    } as const satisfies MdModelClassSpec<Demo_box_phone>
}

export type Demo_field_notes = typeof demo_field_notes
export class demo_field_notes extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({multi_line$: true, sites$: [app_site.app$], code$: 2098, description$: "Multiline text"} as const satisfies SpecStaticValues<Demo_field_notes>),
    } as const satisfies MdModelClassSpec<Demo_field_notes>
}

export type Demo_field_markdown = typeof demo_field_markdown
export class demo_field_markdown extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_string_mode.markdown$, sites$: [app_site.app$], code$: 3442, description$: "Markdown text"} as const satisfies SpecStaticValues<Demo_field_markdown>),
    } as const satisfies MdModelClassSpec<Demo_field_markdown>
}

export type Demo_field_short_text = typeof demo_field_short_text
export class demo_field_short_text extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 12, sites$: [app_site.app$], code$: 2099, description$: "Short text (up to 12 characters)"} as const satisfies SpecStaticValues<Demo_field_short_text>),
    } as const satisfies MdModelClassSpec<Demo_field_short_text>
}

export type Demo_field_code = typeof demo_field_code
export class demo_field_code extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 6, fixed_char$: "0", sites$: [app_site.app$], code$: 2100, description$: "Fixed code (6 characters)"} as const satisfies SpecStaticValues<Demo_field_code>),
    } as const satisfies MdModelClassSpec<Demo_field_code>
}

export type Demo_attachment_name = typeof demo_attachment_name
export class demo_attachment_name extends md_string {
    static spec_$: any = {
        staticFieldValues$: () => ({length$: 255, sites$: [app_site.app$], code$: 2115, description$: "File name"} as const satisfies SpecStaticValues<Demo_attachment_name>),
    } as const satisfies MdModelClassSpec<Demo_attachment_name>
}

export type Demo_feat_ui_month = typeof demo_feat_ui_month
export class demo_feat_ui_month extends md_temporal {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_temporal_kind.month$, sites$: [app_site.app$], code$: 2201, description$: "Calendar month"} as const satisfies SpecStaticValues<Demo_feat_ui_month>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_month>
}

export type Demo_feat_ui_date = typeof demo_feat_ui_date
export class demo_feat_ui_date extends md_temporal {
    static spec_$: any = {
        staticFieldValues$: () => ({mode$: sys_temporal_kind.date$, sites$: [app_site.app$], code$: 2207, description$: "Calendar date"} as const satisfies SpecStaticValues<Demo_feat_ui_date>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_date>
}

export type Demo_attachment_file = typeof demo_attachment_file
export class demo_attachment_file extends md_blob {
    static spec_$: any = {
        staticFieldValues$: () => ({max_length$: 16777216, mime$: sys_mime_type.binary$, sites$: [app_site.app$], code$: 2109, description$: "Attachment file"} as const satisfies SpecStaticValues<Demo_attachment_file>),
    } as const satisfies MdModelClassSpec<Demo_attachment_file>
}

export type Demo_attachment_owner = typeof demo_attachment_owner
export class demo_attachment_owner extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_stock_transfer | typeof demo_stock_write_off | typeof demo_warehouse_audit | typeof demo_minimum_stock | typeof demo_payment | typeof demo_sku)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2108, description$: "Attachment owner"} as const satisfies SpecStaticValues<Demo_attachment_owner>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit, demo_minimum_stock, demo_payment, demo_sku] as const satisfies SpecTypes<Demo_attachment_owner>),
    } as const satisfies MdModelClassSpec<Demo_attachment_owner>
}

export type Demo_stock_recorder = typeof demo_stock_recorder
export class demo_stock_recorder extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_stock_transfer | typeof demo_stock_write_off | typeof demo_warehouse_audit)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3546, description$: "Stock and cost recorder"} as const satisfies SpecStaticValues<Demo_stock_recorder>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit] as const satisfies SpecTypes<Demo_stock_recorder>),
    } as const satisfies MdModelClassSpec<Demo_stock_recorder>
}

export type Demo_ledger_recorder = typeof demo_ledger_recorder
export class demo_ledger_recorder extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_stock_transfer | typeof demo_stock_write_off | typeof demo_warehouse_audit | typeof demo_payment)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3585, description$: "Journal source document"} as const satisfies SpecStaticValues<Demo_ledger_recorder>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit, demo_payment] as const satisfies SpecTypes<Demo_ledger_recorder>),
    } as const satisfies MdModelClassSpec<Demo_ledger_recorder>
}

export type Demo_warehouse_document_ref = typeof demo_warehouse_document_ref
export class demo_warehouse_document_ref extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_stock_transfer | typeof demo_stock_write_off | typeof demo_warehouse_audit | typeof demo_minimum_stock)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3547, description$: "Warehouse document"} as const satisfies SpecStaticValues<Demo_warehouse_document_ref>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit, demo_minimum_stock] as const satisfies SpecTypes<Demo_warehouse_document_ref>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_document_ref>
}

export type Demo_settlement_recorder = typeof demo_settlement_recorder
export class demo_settlement_recorder extends md_ref_union {
    declare static types$: (typeof demo_purchase_receipt | typeof demo_sales_invoice | typeof demo_payment)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3504, description$: "Settlement recorder"} as const satisfies SpecStaticValues<Demo_settlement_recorder>),
        types$: () => ([demo_purchase_receipt, demo_sales_invoice, demo_payment] as const satisfies SpecTypes<Demo_settlement_recorder>),
    } as const satisfies MdModelClassSpec<Demo_settlement_recorder>
}

export type Demo_expenses_recorder = typeof demo_expenses_recorder
export class demo_expenses_recorder extends md_ref_union {
    declare static types$: (typeof demo_stock_write_off | typeof demo_warehouse_audit)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3548, description$: "Expense recorder"} as const satisfies SpecStaticValues<Demo_expenses_recorder>),
        types$: () => ([demo_stock_write_off, demo_warehouse_audit] as const satisfies SpecTypes<Demo_expenses_recorder>),
    } as const satisfies MdModelClassSpec<Demo_expenses_recorder>
}

export type Demo_feat_ui_action = typeof demo_feat_ui_action
export class demo_feat_ui_action extends md_memory_union {
    declare static types$: (typeof demo_feat_ui_link | typeof demo_feat_ui_step)
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2205, description$: "Proposed action"} as const satisfies SpecStaticValues<Demo_feat_ui_action>),
        types$: () => ([demo_feat_ui_link, demo_feat_ui_step] as const satisfies SpecTypes<Demo_feat_ui_action>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_action>
}

export type Demo_sku_property_value = typeof demo_sku_property_value
export class demo_sku_property_value extends md_scalar_ref_union {
    declare static types$: (typeof sys_string | typeof sys_integer | typeof sys_bool)
    static spec_$: any = {
        staticFieldValues$: () => ({characteristic_string_types$: [], sites$: [app_site.app$, app_site.warehouse$], code$: 3445, description$: "Item property value"} as const satisfies SpecStaticValues<Demo_sku_property_value>),
        types$: () => ([sys_string, sys_integer, sys_bool] as const satisfies SpecTypes<Demo_sku_property_value>),
    } as const satisfies MdModelClassSpec<Demo_sku_property_value>
}

export type Demo_field_value = typeof demo_field_value
export class demo_field_value extends md_scalar_ref_union {
    declare static types$: (typeof sys_string | typeof sys_integer | typeof sys_bool | typeof demo_sku_kind)
    static spec_$: any = {
        staticFieldValues$: () => ({characteristic_string_types$: [demo_field_notes, demo_field_short_text, demo_field_code], sites$: [app_site.app$], code$: 2101, description$: "Property value"} as const satisfies SpecStaticValues<Demo_field_value>),
        types$: () => ([sys_string, sys_integer, sys_bool, demo_sku_kind] as const satisfies SpecTypes<Demo_field_value>),
    } as const satisfies MdModelClassSpec<Demo_field_value>
}

export type Demo_purchase_receipt_line = typeof demo_purchase_receipt_line
export class demo_purchase_receipt_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare price$: number
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3540, description$: "Purchase receipt line"} as const satisfies SpecStaticValues<Demo_purchase_receipt_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}, price$: {role: attr_scalar, type: demo_price, code$: 3, description$: "Unit price"}, amount$: {role: attr_scalar, type: demo_money, code$: 4, description$: "Amount"}} as const satisfies SpecFields<Demo_purchase_receipt_line>),
    } as const satisfies MdModelClassSpec<Demo_purchase_receipt_line>
}

export type Demo_sales_invoice_line = typeof demo_sales_invoice_line
export class demo_sales_invoice_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare price$: number
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3541, description$: "Sales invoice line"} as const satisfies SpecStaticValues<Demo_sales_invoice_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}, price$: {role: attr_scalar, type: demo_price, code$: 3, description$: "Unit price"}, amount$: {role: attr_scalar, type: demo_money, code$: 4, description$: "Amount"}} as const satisfies SpecFields<Demo_sales_invoice_line>),
    } as const satisfies MdModelClassSpec<Demo_sales_invoice_line>
}

export type Demo_stock_transfer_line = typeof demo_stock_transfer_line
export class demo_stock_transfer_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3542, description$: "Stock transfer line"} as const satisfies SpecStaticValues<Demo_stock_transfer_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}} as const satisfies SpecFields<Demo_stock_transfer_line>),
    } as const satisfies MdModelClassSpec<Demo_stock_transfer_line>
}

export type Demo_stock_write_off_line = typeof demo_stock_write_off_line
export class demo_stock_write_off_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare expense_category$: Ref<demo_expense_category>
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3543, description$: "Stock write-off line"} as const satisfies SpecStaticValues<Demo_stock_write_off_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, expense_category$: {role: attr_ref, type: demo_expense_category, code$: 2, description$: "Expense category"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity"}} as const satisfies SpecFields<Demo_stock_write_off_line>),
    } as const satisfies MdModelClassSpec<Demo_stock_write_off_line>
}

export type Demo_warehouse_audit_line = typeof demo_warehouse_audit_line
export class demo_warehouse_audit_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare plan$: number
    declare actual$: number
    declare surplus_price$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3544, description$: "Warehouse audit line"} as const satisfies SpecStaticValues<Demo_warehouse_audit_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, plan$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity plan"}, actual$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity fact"}, surplus_price$: {role: attr_scalar, type: demo_price, code$: 4, description$: "Surplus price"}} as const satisfies SpecFields<Demo_warehouse_audit_line>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_audit_line>
}

export type Demo_minimum_stock_line = typeof demo_minimum_stock_line
export class demo_minimum_stock_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare minimum$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3545, description$: "Minimum stock line"} as const satisfies SpecStaticValues<Demo_minimum_stock_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Minimum stock"}} as const satisfies SpecFields<Demo_minimum_stock_line>),
    } as const satisfies MdModelClassSpec<Demo_minimum_stock_line>
}

export type Demo_stock_balance_row = typeof demo_stock_balance_row
export class demo_stock_balance_row extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare sku_code$: number
    declare uom$: Ref<demo_uom>
    declare quantity$: number
    declare folder$: Ref<demo_sku>
    declare folder_row$: boolean
    declare minimum$: number
    declare has_minimum$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3458, description$: "SKU stock row"} as const satisfies SpecStaticValues<Demo_stock_balance_row>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, sku_code$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "SKU code"}, uom$: {role: attr_ref, type: demo_uom, code$: 3, description$: "Unit of measure"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 4, description$: "Stock"}, folder$: {role: attr_ref, type: demo_sku, code$: 5, description$: "Parent folder"}, folder_row$: {role: attr_scalar, type: sys_bool, code$: 6, description$: "Folder"}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 7, description$: "Minimum stock"}, has_minimum$: {role: attr_scalar, type: sys_bool, code$: 8, description$: "Minimum is set"}} as const satisfies SpecFields<Demo_stock_balance_row>),
    } as const satisfies MdModelClassSpec<Demo_stock_balance_row>
}

export type Demo_print_request = typeof demo_print_request
export class demo_print_request extends md_memory_object {
    declare documents$: attr_list_wrapper<typeof demo_warehouse_document_ref>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3472, description$: "Warehouse print request"} as const satisfies SpecStaticValues<Demo_print_request>),
        instanceFields$: () => ({documents$: {role: attr_ref_union_list, type: demo_warehouse_document_ref, code$: 1}} as const satisfies SpecFields<Demo_print_request>),
    } as const satisfies MdModelClassSpec<Demo_print_request>
}

export type Demo_print_line = typeof demo_print_line
export class demo_print_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare sku_code$: number
    declare sku_name$: string
    declare unit$: string
    declare quantity$: number
    declare plan$: number
    declare actual$: number
    declare price$: number
    declare amount$: number
    declare cost$: number
    declare profit$: number
    declare surplus$: number
    declare expense_category$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3473, description$: "Warehouse print line"} as const satisfies SpecStaticValues<Demo_print_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1}, sku_code$: {role: attr_scalar, type: sys_integer, code$: 2}, sku_name$: {role: attr_scalar, type: sys_string, code$: 3}, unit$: {role: attr_scalar, type: sys_string, code$: 4}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 5}, plan$: {role: attr_scalar, type: demo_stock_quantity, code$: 6}, actual$: {role: attr_scalar, type: demo_stock_quantity, code$: 7}, price$: {role: attr_scalar, type: demo_money, code$: 8}, amount$: {role: attr_scalar, type: demo_money, code$: 9}, cost$: {role: attr_scalar, type: demo_money, code$: 10}, profit$: {role: attr_scalar, type: demo_money, code$: 11}, surplus$: {role: attr_scalar, type: demo_money, code$: 12}, expense_category$: {role: attr_scalar, type: sys_string, code$: 13}} as const satisfies SpecFields<Demo_print_line>),
    } as const satisfies MdModelClassSpec<Demo_print_line>
}

export type Demo_print_document = typeof demo_print_document
export class demo_print_document extends md_memory_object {
    declare document_ref$: RU<typeof demo_warehouse_document_ref>
    declare kind_name$: string
    declare number$: string
    declare date$: Date
    declare posted$: boolean
    declare warehouse_name$: string
    declare destination_name$: string
    declare lines$: attr_table_wrapper<demo_print_line>
    declare counterparty_name$: string
    declare comment$: string
    declare total_amount$: number
    declare total_cost$: number
    declare gross_profit$: number
    declare total_surplus$: number
    declare show_finance$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3474, description$: "Warehouse print document"} as const satisfies SpecStaticValues<Demo_print_document>),
        instanceFields$: () => ({document_ref$: {role: attr_ref_union, type: demo_warehouse_document_ref, code$: 1}, kind_name$: {role: attr_scalar, type: sys_string, code$: 2}, number$: {role: attr_scalar, type: sys_string100, code$: 3}, date$: {role: attr_scalar, type: sys_data_time, code$: 4}, posted$: {role: attr_scalar, type: sys_bool, code$: 5}, warehouse_name$: {role: attr_scalar, type: sys_string, code$: 6}, destination_name$: {role: attr_scalar, type: sys_string, code$: 7}, lines$: {role: attr_table, type: demo_print_line, code$: 8}, counterparty_name$: {role: attr_scalar, type: sys_string, code$: 9}, comment$: {role: attr_scalar, type: sys_string, code$: 10}, total_amount$: {role: attr_scalar, type: demo_money, code$: 11}, total_cost$: {role: attr_scalar, type: demo_money, code$: 12}, gross_profit$: {role: attr_scalar, type: demo_money, code$: 13}, total_surplus$: {role: attr_scalar, type: demo_money, code$: 14}, show_finance$: {role: attr_scalar, type: sys_bool, code$: 15}} as const satisfies SpecFields<Demo_print_document>),
    } as const satisfies MdModelClassSpec<Demo_print_document>
}

export type Demo_print_batch = typeof demo_print_batch
export class demo_print_batch extends md_memory_object {
    declare documents$: attr_table_wrapper<demo_print_document>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3475, description$: "Warehouse print batch"} as const satisfies SpecStaticValues<Demo_print_batch>),
        instanceFields$: () => ({documents$: {role: attr_table, type: demo_print_document, code$: 1}} as const satisfies SpecFields<Demo_print_batch>),
    } as const satisfies MdModelClassSpec<Demo_print_batch>
}

export type Demo_stock_balance_input = typeof demo_stock_balance_input
export class demo_stock_balance_input extends md_memory_object {
    declare warehouse$: Ref<demo_warehouse>
    declare audit$: Ref<demo_warehouse_audit>
    declare as_of$: Date
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3459, description$: "Stock selection"} as const satisfies SpecStaticValues<Demo_stock_balance_input>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, audit$: {role: attr_ref, type: demo_warehouse_audit, code$: 2, description$: "Exclude this audit"}, as_of$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Balance at"}} as const satisfies SpecFields<Demo_stock_balance_input>),
    } as const satisfies MdModelClassSpec<Demo_stock_balance_input>
}

export type Demo_stock_balance_result = typeof demo_stock_balance_result
export class demo_stock_balance_result extends md_memory_object {
    declare rows$: attr_table_wrapper<demo_stock_balance_row>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.warehouse$], code$: 3460, description$: "Warehouse stock balances"} as const satisfies SpecStaticValues<Demo_stock_balance_result>),
        instanceFields$: () => ({rows$: {role: attr_table, type: demo_stock_balance_row, code$: 1, description$: "Stock"}} as const satisfies SpecFields<Demo_stock_balance_result>),
    } as const satisfies MdModelClassSpec<Demo_stock_balance_result>
}

export type Demo_warehouse_summary = typeof demo_warehouse_summary
export class demo_warehouse_summary extends md_memory_object {
    declare warehouse$: Ref<demo_warehouse>
    declare label$: string
    declare public$: boolean
    declare items$: number
    declare shortages$: number
    declare documents$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.warehouse$], code$: 3486, description$: "Warehouse summary"} as const satisfies SpecStaticValues<Demo_warehouse_summary>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1}, label$: {role: attr_scalar, type: sys_string100, code$: 2}, public$: {role: attr_scalar, type: sys_bool, code$: 3}, items$: {role: attr_scalar, type: sys_integer, code$: 4}, shortages$: {role: attr_scalar, type: sys_integer, code$: 5}, documents$: {role: attr_scalar, type: sys_integer, code$: 6}} as const satisfies SpecFields<Demo_warehouse_summary>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_summary>
}

export type Demo_warehouse_position = typeof demo_warehouse_position
export class demo_warehouse_position extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare label$: string
    declare unit$: string
    declare quantity$: number
    declare minimum$: number
    declare has_minimum$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.warehouse$], code$: 3487, description$: "Warehouse position"} as const satisfies SpecStaticValues<Demo_warehouse_position>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1}, label$: {role: attr_scalar, type: sys_string100, code$: 2}, unit$: {role: attr_scalar, type: sys_string100, code$: 3}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 4}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 5}, has_minimum$: {role: attr_scalar, type: sys_bool, code$: 6}} as const satisfies SpecFields<Demo_warehouse_position>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_position>
}

export type Demo_warehouse_entry = typeof demo_warehouse_entry
export class demo_warehouse_entry extends md_memory_object {
    declare document$: RU<typeof demo_warehouse_document_ref>
    declare number$: string
    declare kind$: string
    declare date$: Date
    declare warehouse$: string
    declare destination$: string
    declare posted$: boolean
    declare label$: string
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.warehouse$], code$: 3488, description$: "Warehouse entry"} as const satisfies SpecStaticValues<Demo_warehouse_entry>),
        instanceFields$: () => ({document$: {role: attr_ref_union, type: demo_warehouse_document_ref, code$: 1}, number$: {role: attr_scalar, type: sys_string100, code$: 2}, kind$: {role: attr_scalar, type: sys_string100, code$: 3}, date$: {role: attr_scalar, type: sys_timestamp, code$: 4}, warehouse$: {role: attr_scalar, type: sys_string100, code$: 5}, destination$: {role: attr_scalar, type: sys_string100, code$: 6}, posted$: {role: attr_scalar, type: sys_bool, code$: 7}, label$: {role: attr_scalar, type: sys_string100, code$: 8}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 9}} as const satisfies SpecFields<Demo_warehouse_entry>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_entry>
}

export type Demo_warehouse_overview = typeof demo_warehouse_overview
export class demo_warehouse_overview extends md_memory_object {
    declare warehouses$: attr_table_wrapper<demo_warehouse_summary>
    declare positions$: attr_table_wrapper<demo_warehouse_position>
    declare documents$: attr_table_wrapper<demo_warehouse_entry>
    declare movements$: attr_table_wrapper<demo_warehouse_entry>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.warehouse$], code$: 3489, description$: "Warehouse overview"} as const satisfies SpecStaticValues<Demo_warehouse_overview>),
        instanceFields$: () => ({warehouses$: {role: attr_table, type: demo_warehouse_summary, code$: 1}, positions$: {role: attr_table, type: demo_warehouse_position, code$: 2}, documents$: {role: attr_table, type: demo_warehouse_entry, code$: 3}, movements$: {role: attr_table, type: demo_warehouse_entry, code$: 4}} as const satisfies SpecFields<Demo_warehouse_overview>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_overview>
}

export type Demo_stock_pack_input = typeof demo_stock_pack_input
export class demo_stock_pack_input extends md_memory_object {
    declare pack$: Ref<demo_stock_pack_size>
    declare restart_minimums$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3469, description$: "Warehouse pack selection"} as const satisfies SpecStaticValues<Demo_stock_pack_input>),
        instanceFields$: () => ({pack$: {role: attr_ref, type: demo_stock_pack_size, code$: 1, description$: "Pack size"}, restart_minimums$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Rebuild minimum stock documents"}} as const satisfies SpecFields<Demo_stock_pack_input>),
    } as const satisfies MdModelClassSpec<Demo_stock_pack_input>
}

export type Demo_stock_pack_result = typeof demo_stock_pack_result
export class demo_stock_pack_result extends md_memory_object {
    declare small_kinds$: number
    declare large_kinds$: number
    declare documents$: number
    declare can_load$: boolean
    declare minimum_documents$: number
    declare counterparties$: number
    declare payments$: number
    declare start_date$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3470, description$: "Warehouse pack progress"} as const satisfies SpecStaticValues<Demo_stock_pack_result>),
        instanceFields$: () => ({small_kinds$: {role: attr_scalar, type: sys_integer, code$: 1, description$: "Kinds with the small assortment"}, large_kinds$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "Kinds with the full assortment"}, documents$: {role: attr_scalar, type: sys_integer, code$: 3, description$: "Documents loaded"}, can_load$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Can load a pack"}, minimum_documents$: {role: attr_scalar, type: sys_integer, code$: 5, description$: "Minimum stock documents loaded"}, counterparties$: {role: attr_scalar, type: sys_integer, code$: 6, description$: "Counterparties loaded"}, payments$: {role: attr_scalar, type: sys_integer, code$: 7, description$: "Payments loaded"}, start_date$: {role: attr_scalar, type: sys_string, code$: 8, description$: "Pack start date"}} as const satisfies SpecFields<Demo_stock_pack_result>),
    } as const satisfies MdModelClassSpec<Demo_stock_pack_result>
}

export type Demo_doc_valuation_input = typeof demo_doc_valuation_input
export class demo_doc_valuation_input extends md_memory_object {
    declare document$: RU<typeof demo_stock_recorder>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3505, description$: "Document valuation input"} as const satisfies SpecStaticValues<Demo_doc_valuation_input>),
        instanceFields$: () => ({document$: {role: attr_ref_union, type: demo_stock_recorder, code$: 1}} as const satisfies SpecFields<Demo_doc_valuation_input>),
    } as const satisfies MdModelClassSpec<Demo_doc_valuation_input>
}

export type Demo_doc_valuation_line = typeof demo_doc_valuation_line
export class demo_doc_valuation_line extends md_memory_object {
    declare line_no$: number
    declare revenue$: number
    declare cost$: number
    declare profit$: number
    declare surplus$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3506, description$: "Document valuation line"} as const satisfies SpecStaticValues<Demo_doc_valuation_line>),
        instanceFields$: () => ({line_no$: {role: attr_scalar, type: sys_integer, code$: 1}, revenue$: {role: attr_scalar, type: demo_money, code$: 2}, cost$: {role: attr_scalar, type: demo_money, code$: 3}, profit$: {role: attr_scalar, type: demo_money, code$: 4}, surplus$: {role: attr_scalar, type: demo_money, code$: 5}} as const satisfies SpecFields<Demo_doc_valuation_line>),
    } as const satisfies MdModelClassSpec<Demo_doc_valuation_line>
}

export type Demo_doc_valuation_result = typeof demo_doc_valuation_result
export class demo_doc_valuation_result extends md_memory_object {
    declare visible$: boolean
    declare total_revenue$: number
    declare total_cost$: number
    declare total_profit$: number
    declare total_surplus$: number
    declare lines$: attr_table_wrapper<demo_doc_valuation_line>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3507, description$: "Document valuation"} as const satisfies SpecStaticValues<Demo_doc_valuation_result>),
        instanceFields$: () => ({visible$: {role: attr_scalar, type: sys_bool, code$: 1}, total_revenue$: {role: attr_scalar, type: demo_money, code$: 2}, total_cost$: {role: attr_scalar, type: demo_money, code$: 3}, total_profit$: {role: attr_scalar, type: demo_money, code$: 4}, total_surplus$: {role: attr_scalar, type: demo_money, code$: 5}, lines$: {role: attr_table, type: demo_doc_valuation_line, code$: 6}} as const satisfies SpecFields<Demo_doc_valuation_result>),
    } as const satisfies MdModelClassSpec<Demo_doc_valuation_result>
}

export type Demo_counterparty_balance_input = typeof demo_counterparty_balance_input
export class demo_counterparty_balance_input extends md_memory_object {
    declare counterparty$: Ref<demo_counterparty>
    declare debt_kind$: Ref<demo_debt_kind>
    declare as_of$: Date
    declare exclude_payment$: Ref<demo_payment>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3508, description$: "Counterparty balance request"} as const satisfies SpecStaticValues<Demo_counterparty_balance_input>),
        instanceFields$: () => ({counterparty$: {role: attr_ref, type: demo_counterparty, code$: 1}, debt_kind$: {role: attr_ref, type: demo_debt_kind, code$: 2}, as_of$: {role: attr_scalar, type: sys_timestamp, code$: 3}, exclude_payment$: {role: attr_ref, type: demo_payment, code$: 4}} as const satisfies SpecFields<Demo_counterparty_balance_input>),
    } as const satisfies MdModelClassSpec<Demo_counterparty_balance_input>
}

export type Demo_counterparty_balance_result = typeof demo_counterparty_balance_result
export class demo_counterparty_balance_result extends md_memory_object {
    declare visible$: boolean
    declare balance$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3509, description$: "Counterparty balance"} as const satisfies SpecStaticValues<Demo_counterparty_balance_result>),
        instanceFields$: () => ({visible$: {role: attr_scalar, type: sys_bool, code$: 1}, balance$: {role: attr_scalar, type: demo_money, code$: 2}} as const satisfies SpecFields<Demo_counterparty_balance_result>),
    } as const satisfies MdModelClassSpec<Demo_counterparty_balance_result>
}

export type Demo_profit_loss_input = typeof demo_profit_loss_input
export class demo_profit_loss_input extends md_memory_object {
    declare begin$: Date
    declare end$: Date
    declare warehouse$: Ref<demo_warehouse>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3510, description$: "Profit and loss parameters"} as const satisfies SpecStaticValues<Demo_profit_loss_input>),
        instanceFields$: () => ({begin$: {role: attr_scalar, type: sys_timestamp, code$: 1, description$: "Period start"}, end$: {role: attr_scalar, type: sys_timestamp, code$: 2, description$: "Period end"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 3, description$: "Warehouse"}} as const satisfies SpecFields<Demo_profit_loss_input>),
    } as const satisfies MdModelClassSpec<Demo_profit_loss_input>
}

export type Demo_profit_loss_expense = typeof demo_profit_loss_expense
export class demo_profit_loss_expense extends md_memory_object {
    declare category$: Ref<demo_expense_category>
    declare category_name$: string
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3511, description$: "Profit and loss expense line"} as const satisfies SpecStaticValues<Demo_profit_loss_expense>),
        instanceFields$: () => ({category$: {role: attr_ref, type: demo_expense_category, code$: 1, description$: "Expense category"}, category_name$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Category"}, amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Amount (USD)"}} as const satisfies SpecFields<Demo_profit_loss_expense>),
    } as const satisfies MdModelClassSpec<Demo_profit_loss_expense>
}

export type Demo_profit_loss_doc = typeof demo_profit_loss_doc
export class demo_profit_loss_doc extends md_memory_object {
    declare document$: RU<typeof demo_stock_recorder>
    declare number$: string
    declare kind_name$: string
    declare date$: Date
    declare warehouse_name$: string
    declare counterparty_name$: string
    declare revenue$: number
    declare cogs$: number
    declare other_income$: number
    declare expense$: number
    declare net_effect$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3512, description$: "Profit and loss document row"} as const satisfies SpecStaticValues<Demo_profit_loss_doc>),
        instanceFields$: () => ({document$: {role: attr_ref_union, type: demo_stock_recorder, code$: 1, description$: "Document"}, number$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Number"}, kind_name$: {role: attr_scalar, type: sys_string100, code$: 3, description$: "Type"}, date$: {role: attr_scalar, type: sys_data_time, code$: 4, description$: "Date"}, warehouse_name$: {role: attr_scalar, type: sys_string100, code$: 5, description$: "Warehouse"}, counterparty_name$: {role: attr_scalar, type: sys_string100, code$: 6, description$: "Counterparty"}, revenue$: {role: attr_scalar, type: demo_money, code$: 7, description$: "Revenue"}, cogs$: {role: attr_scalar, type: demo_money, code$: 8, description$: "COGS"}, other_income$: {role: attr_scalar, type: demo_money, code$: 9, description$: "Other income"}, expense$: {role: attr_scalar, type: demo_money, code$: 10, description$: "Expenses"}, net_effect$: {role: attr_scalar, type: demo_money, code$: 11, description$: "Net effect"}} as const satisfies SpecFields<Demo_profit_loss_doc>),
    } as const satisfies MdModelClassSpec<Demo_profit_loss_doc>
}

export type Demo_profit_loss_result = typeof demo_profit_loss_result
export class demo_profit_loss_result extends md_memory_object {
    declare revenue$: number
    declare cogs$: number
    declare gross_profit$: number
    declare has_revenue$: boolean
    declare margin_pct$: number
    declare other_income$: number
    declare total_expenses$: number
    declare net_profit$: number
    declare expenses$: attr_table_wrapper<demo_profit_loss_expense>
    declare documents$: attr_table_wrapper<demo_profit_loss_doc>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3513, description$: "Profit and loss statement"} as const satisfies SpecStaticValues<Demo_profit_loss_result>),
        instanceFields$: () => ({revenue$: {role: attr_scalar, type: demo_money, code$: 1, description$: "Revenue"}, cogs$: {role: attr_scalar, type: demo_money, code$: 2, description$: "Cost of goods sold"}, gross_profit$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Gross profit"}, has_revenue$: {role: attr_scalar, type: sys_bool, code$: 4}, margin_pct$: {role: attr_scalar, type: demo_percent, code$: 5, description$: "Gross margin (%)"}, other_income$: {role: attr_scalar, type: demo_money, code$: 6, description$: "Other income (surplus)"}, total_expenses$: {role: attr_scalar, type: demo_money, code$: 7, description$: "Operating expenses"}, net_profit$: {role: attr_scalar, type: demo_money, code$: 8, description$: "Financial result"}, expenses$: {role: attr_table, type: demo_profit_loss_expense, code$: 9, description$: "Expenses by category"}, documents$: {role: attr_table, type: demo_profit_loss_doc, code$: 10, description$: "Source documents"}} as const satisfies SpecFields<Demo_profit_loss_result>),
    } as const satisfies MdModelClassSpec<Demo_profit_loss_result>
}

export type Demo_walkthrough_input = typeof demo_walkthrough_input
export class demo_walkthrough_input extends md_memory_object {
    declare anchor$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3514, description$: "Walkthrough input"} as const satisfies SpecStaticValues<Demo_walkthrough_input>),
        instanceFields$: () => ({anchor$: {role: attr_scalar, type: sys_string100, code$: 1}} as const satisfies SpecFields<Demo_walkthrough_input>),
    } as const satisfies MdModelClassSpec<Demo_walkthrough_input>
}

export type Demo_walkthrough_result = typeof demo_walkthrough_result
export class demo_walkthrough_result extends md_memory_object {
    declare receipt1$: Ref<demo_purchase_receipt>
    declare sale1$: Ref<demo_sales_invoice>
    declare transfer1$: Ref<demo_stock_transfer>
    declare audit1$: Ref<demo_warehouse_audit>
    declare receipt2$: Ref<demo_purchase_receipt>
    declare sale2$: Ref<demo_sales_invoice>
    declare writeoff1$: Ref<demo_stock_write_off>
    declare payment1$: Ref<demo_payment>
    declare payment2$: Ref<demo_payment>
    declare inventory_value$: number
    declare receivable$: number
    declare payable$: number
    declare gross_profit$: number
    declare net_profit$: number
    declare revenue$: number
    declare expenses$: number
    declare pnl_docs$: attr_table_wrapper<demo_profit_loss_doc>
    declare gl_cash$: number
    declare gl_receivable$: number
    declare gl_inventory$: number
    declare gl_assets$: number
    declare gl_payable$: number
    declare gl_capital$: number
    declare gl_earnings$: number
    declare gl_claims$: number
    declare journal_count$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3515, description$: "Walkthrough links"} as const satisfies SpecStaticValues<Demo_walkthrough_result>),
        instanceFields$: () => ({receipt1$: {role: attr_ref, type: demo_purchase_receipt, code$: 1}, sale1$: {role: attr_ref, type: demo_sales_invoice, code$: 2}, transfer1$: {role: attr_ref, type: demo_stock_transfer, code$: 3}, audit1$: {role: attr_ref, type: demo_warehouse_audit, code$: 4}, receipt2$: {role: attr_ref, type: demo_purchase_receipt, code$: 5}, sale2$: {role: attr_ref, type: demo_sales_invoice, code$: 6}, writeoff1$: {role: attr_ref, type: demo_stock_write_off, code$: 7}, payment1$: {role: attr_ref, type: demo_payment, code$: 8}, payment2$: {role: attr_ref, type: demo_payment, code$: 9}, inventory_value$: {role: attr_scalar, type: demo_money, code$: 10}, receivable$: {role: attr_scalar, type: demo_money, code$: 11}, payable$: {role: attr_scalar, type: demo_money, code$: 12}, gross_profit$: {role: attr_scalar, type: demo_money, code$: 13}, net_profit$: {role: attr_scalar, type: demo_money, code$: 14}, revenue$: {role: attr_scalar, type: demo_money, code$: 15}, expenses$: {role: attr_scalar, type: demo_money, code$: 16}, pnl_docs$: {role: attr_table, type: demo_profit_loss_doc, code$: 17}, gl_cash$: {role: attr_scalar, type: demo_money, code$: 18}, gl_receivable$: {role: attr_scalar, type: demo_money, code$: 19}, gl_inventory$: {role: attr_scalar, type: demo_money, code$: 20}, gl_assets$: {role: attr_scalar, type: demo_money, code$: 21}, gl_payable$: {role: attr_scalar, type: demo_money, code$: 22}, gl_capital$: {role: attr_scalar, type: demo_money, code$: 23}, gl_earnings$: {role: attr_scalar, type: demo_money, code$: 24}, gl_claims$: {role: attr_scalar, type: demo_money, code$: 25}, journal_count$: {role: attr_scalar, type: sys_integer, code$: 26}} as const satisfies SpecFields<Demo_walkthrough_result>),
    } as const satisfies MdModelClassSpec<Demo_walkthrough_result>
}

export type Demo_link_input = typeof demo_link_input
export class demo_link_input extends md_memory_object {
    declare key$: string
    declare text$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2510, description$: "Example input"} as const satisfies SpecStaticValues<Demo_link_input>),
        instanceFields$: () => ({key$: {role: attr_scalar, type: sys_string100, code$: 1}, text$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Demo_link_input>),
    } as const satisfies MdModelClassSpec<Demo_link_input>
}

export type Demo_link_result = typeof demo_link_result
export class demo_link_result extends md_memory_object {
    declare message$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2511, description$: "Example result"} as const satisfies SpecStaticValues<Demo_link_result>),
        instanceFields$: () => ({message$: {role: attr_scalar, type: sys_string, code$: 1}} as const satisfies SpecFields<Demo_link_result>),
    } as const satisfies MdModelClassSpec<Demo_link_result>
}

export type Demo_widget_input = typeof demo_widget_input
export class demo_widget_input extends md_memory_object {
    declare action$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.integration$], code$: 2514, description$: "Requests widget input"} as const satisfies SpecStaticValues<Demo_widget_input>),
        instanceFields$: () => ({action$: {role: attr_scalar, type: sys_string100, code$: 1}} as const satisfies SpecFields<Demo_widget_input>),
    } as const satisfies MdModelClassSpec<Demo_widget_input>
}

export type Demo_widget_result = typeof demo_widget_result
export class demo_widget_result extends md_memory_object {
    declare actor$: string
    declare action$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.integration$], code$: 2515, description$: "Requests widget result"} as const satisfies SpecStaticValues<Demo_widget_result>),
        instanceFields$: () => ({actor$: {role: attr_scalar, type: sys_string100, code$: 1}, action$: {role: attr_scalar, type: sys_string100, code$: 2}} as const satisfies SpecFields<Demo_widget_result>),
    } as const satisfies MdModelClassSpec<Demo_widget_result>
}

export type View_ai_policy = typeof view_ai_policy
export class view_ai_policy extends md_memory_object {
    declare model$: string
    declare credential_alias$: string
    declare application_context$: string
    declare max_request_bytes$: number
    declare max_output_tokens$: number
    declare input_token_bound$: number
    declare input_micro_usd_per_token$: number
    declare output_micro_usd_per_token$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [], code$: 2516, description$: "View planner policy"} as const satisfies SpecStaticValues<View_ai_policy>),
        instanceFields$: () => ({model$: {role: attr_scalar, type: sys_string100, code$: 1}, credential_alias$: {role: attr_scalar, type: sys_string100, code$: 2}, application_context$: {role: attr_scalar, type: sys_string, code$: 3}, max_request_bytes$: {role: attr_scalar, type: sys_integer, code$: 4}, max_output_tokens$: {role: attr_scalar, type: sys_integer, code$: 5}, input_token_bound$: {role: attr_scalar, type: sys_integer, code$: 6}, input_micro_usd_per_token$: {role: attr_scalar, type: sys_any_number, code$: 7}, output_micro_usd_per_token$: {role: attr_scalar, type: sys_any_number, code$: 8}} as const satisfies SpecFields<View_ai_policy>),
    } as const satisfies MdModelClassSpec<View_ai_policy>
}

export type View_ai_proposal = typeof view_ai_proposal
export class view_ai_proposal extends md_memory_object {
    declare patch$: string
    declare question$: string
    declare summary$: string
    declare input_tokens$: number
    declare output_tokens$: number
    declare charged_micro_usd$: number
    declare transport$: Ref<view_ai_transport>
    declare correlation_id$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [], code$: 2517, description$: "View settings proposal"} as const satisfies SpecStaticValues<View_ai_proposal>),
        instanceFields$: () => ({patch$: {role: attr_scalar, type: sys_string, code$: 1}, question$: {role: attr_scalar, type: sys_string, code$: 2}, summary$: {role: attr_scalar, type: sys_string, code$: 3}, input_tokens$: {role: attr_scalar, type: sys_integer, code$: 4}, output_tokens$: {role: attr_scalar, type: sys_integer, code$: 5}, charged_micro_usd$: {role: attr_scalar, type: sys_integer, code$: 6}, transport$: {role: attr_ref, type: view_ai_transport, code$: 7}, correlation_id$: {role: attr_scalar, type: sys_string100, code$: 8}} as const satisfies SpecFields<View_ai_proposal>),
    } as const satisfies MdModelClassSpec<View_ai_proposal>
}

export type Demo_feat_work_line = typeof demo_feat_work_line
export class demo_feat_work_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare hours$: number
    declare rate$: number
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2402, description$: "Work line"} as const satisfies SpecStaticValues<Demo_feat_work_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU"}, hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 2, description$: "Hours"}, rate$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Hourly rate"}, amount$: {role: attr_scalar, type: demo_feat_decimal, code$: 4, description$: "Line amount"}} as const satisfies SpecFields<Demo_feat_work_line>),
    } as const satisfies MdModelClassSpec<Demo_feat_work_line>
}

export type Demo_feat_ledger_input = typeof demo_feat_ledger_input
export class demo_feat_ledger_input extends md_memory_object {
    declare warehouse$: Ref<demo_warehouse>
    declare begin$: Date
    declare end$: Date
    declare monthly$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2407, description$: "Work report parameters"} as const satisfies SpecStaticValues<Demo_feat_ledger_input>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, begin$: {role: attr_scalar, type: sys_timestamp, code$: 2, description$: "Period start"}, end$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Period end"}, monthly$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Group by month"}} as const satisfies SpecFields<Demo_feat_ledger_input>),
    } as const satisfies MdModelClassSpec<Demo_feat_ledger_input>
}

export type Demo_feat_ledger_result = typeof demo_feat_ledger_result
export class demo_feat_ledger_result extends md_memory_object {
    declare balance$: number
    declare as_of$: number
    declare worked$: number
    declare buckets$: string
    declare previous$: string
    declare next$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2408, description$: "Work report"} as const satisfies SpecStaticValues<Demo_feat_ledger_result>),
        instanceFields$: () => ({balance$: {role: attr_scalar, type: demo_feat_decimal, code$: 1, description$: "Current balance"}, as_of$: {role: attr_scalar, type: demo_feat_decimal, code$: 2, description$: "Balance at end"}, worked$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Hours in period"}, buckets$: {role: attr_scalar, type: sys_string, code$: 4, description$: "Hours by period and SKU"}, previous$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Policy at or before end"}, next$: {role: attr_scalar, type: sys_string, code$: 6, description$: "Policy at or after end"}} as const satisfies SpecFields<Demo_feat_ledger_result>),
    } as const satisfies MdModelClassSpec<Demo_feat_ledger_result>
}

export type Demo_feat_ui_step = typeof demo_feat_ui_step
export class demo_feat_ui_step extends md_memory_object {
    declare summary$: string
    declare done$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2202, description$: "Checklist step"} as const satisfies SpecStaticValues<Demo_feat_ui_step>),
        instanceFields$: () => ({summary$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Step"}, done$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Done"}} as const satisfies SpecFields<Demo_feat_ui_step>),
        static$: () => ({to_string$: value$ => (value$ as demo_feat_ui_step).summary$} as const satisfies SpecStatic<Demo_feat_ui_step>)
    } as const satisfies MdModelClassSpec<Demo_feat_ui_step>
}

export type Demo_feat_workstream = typeof demo_feat_workstream
export class demo_feat_workstream extends md_memory_object {
    declare name$: string
    declare owner$: string
    declare hours$: number
    declare checks$: attr_table_wrapper<demo_feat_ui_step>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3495, description$: "Release workstream"} as const satisfies SpecStaticValues<Demo_feat_workstream>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Workstream"}, owner$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Owner"}, hours$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 3, description$: "Hours"}, checks$: {role: attr_table, type: demo_feat_ui_step, code$: 4, description$: "Acceptance checks"}} as const satisfies SpecFields<Demo_feat_workstream>),
    } as const satisfies MdModelClassSpec<Demo_feat_workstream>
}

export type Demo_box_dimensions = typeof demo_box_dimensions
export class demo_box_dimensions extends md_memory_object {
    declare length$: number
    declare width$: number
    declare height$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3580, description$: "Dimensions (cm)"} as const satisfies SpecStaticValues<Demo_box_dimensions>),
        instanceFields$: () => ({length$: {role: attr_scalar, type: demo_box_measure, code$: 1, description$: "Length (cm)"}, width$: {role: attr_scalar, type: demo_box_measure, code$: 2, description$: "Width (cm)"}, height$: {role: attr_scalar, type: demo_box_measure, code$: 3, description$: "Height (cm)"}} as const satisfies SpecFields<Demo_box_dimensions>),
        static$: () => ({to_string$: value$ => {
            const size$ = value$ as demo_box_dimensions
            return [size$.length$, size$.width$, size$.height$].join(" × ")
        }} as const satisfies SpecStatic<Demo_box_dimensions>)
    } as const satisfies MdModelClassSpec<Demo_box_dimensions>
}

export type Demo_box_line = typeof demo_box_line
export class demo_box_line extends md_memory_object {
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3581, description$: "Box item"} as const satisfies SpecStaticValues<Demo_box_line>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "Item (SKU)"}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 2, description$: "Quantity"}} as const satisfies SpecFields<Demo_box_line>),
    } as const satisfies MdModelClassSpec<Demo_box_line>
}

export type Demo_feat_release = typeof demo_feat_release
export class demo_feat_release extends md_memory_object {
    declare name$: string
    declare lead$: string
    declare workstreams$: attr_table_wrapper<demo_feat_workstream>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3496, description$: "Release draft"} as const satisfies SpecStaticValues<Demo_feat_release>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Release"}, lead$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Lead"}, workstreams$: {role: attr_table, type: demo_feat_workstream, code$: 3, description$: "Workstreams"}} as const satisfies SpecFields<Demo_feat_release>),
    } as const satisfies MdModelClassSpec<Demo_feat_release>
}

export type Demo_feat_ui_inspection = typeof demo_feat_ui_inspection
export class demo_feat_ui_inspection extends md_memory_object {
    declare area$: string
    declare assignee$: string
    declare step$: demo_feat_ui_step
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2206, description$: "Inspection"} as const satisfies SpecStaticValues<Demo_feat_ui_inspection>),
        instanceFields$: () => ({area$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Work area"}, assignee$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Assigned to"}, step$: {role: attr_memory, type: demo_feat_ui_step, code$: 3, description$: "Checklist step"}} as const satisfies SpecFields<Demo_feat_ui_inspection>),
        static$: () => ({to_string$: value$ => (value$ as demo_feat_ui_inspection).area$} as const satisfies SpecStatic<Demo_feat_ui_inspection>)
    } as const satisfies MdModelClassSpec<Demo_feat_ui_inspection>
}

export type Demo_feat_ui_review = typeof demo_feat_ui_review
export class demo_feat_ui_review extends md_memory_object {
    declare reviewer$: string
    declare month$: Date
    declare inspection$: demo_feat_ui_inspection
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2203, description$: "Review sign-off"} as const satisfies SpecStaticValues<Demo_feat_ui_review>),
        instanceFields$: () => ({reviewer$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Reviewer"}, month$: {role: attr_scalar, type: demo_feat_ui_month, code$: 2, description$: "Review month"}, inspection$: {role: attr_memory, type: demo_feat_ui_inspection, code$: 3, description$: "Inspection"}} as const satisfies SpecFields<Demo_feat_ui_review>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_review>
}

export type Demo_feat_ui_link = typeof demo_feat_ui_link
export class demo_feat_ui_link extends md_memory_object {
    declare sku$: Ref<demo_sku>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2204, description$: "Link SKU"} as const satisfies SpecStaticValues<Demo_feat_ui_link>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "Existing SKU"}} as const satisfies SpecFields<Demo_feat_ui_link>),
    } as const satisfies MdModelClassSpec<Demo_feat_ui_link>
}

export type Demo_feat_erp_line = typeof demo_feat_erp_line
export class demo_feat_erp_line extends md_memory_object {
    declare sku$: string
    declare secret$: string
    declare zone$: string
    declare note$: string
    declare delta$: number
    declare balance$: number
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3497, description$: "ERP variance row"} as const satisfies SpecStaticValues<Demo_feat_erp_line>),
        instanceFields$: () => ({sku$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "SKU"}, secret$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "Lot key"}, zone$: {role: attr_scalar, type: sys_string100, code$: 3, description$: "Storage zone"}, note$: {role: attr_scalar, type: sys_string100, code$: 4, description$: "Inspection note"}, delta$: {role: attr_scalar, type: demo_feat_decimal, code$: 5, description$: "Variance"}, balance$: {role: attr_scalar, type: demo_feat_decimal, code$: 6, description$: "Balance"}} as const satisfies SpecFields<Demo_feat_erp_line>),
    } as const satisfies MdModelClassSpec<Demo_feat_erp_line>
}

export type Demo_feat_cascade_line = typeof demo_feat_cascade_line
export class demo_feat_cascade_line extends md_memory_object {
    declare label$: string
    declare cleared_sku$: Ref<demo_sku>
    declare kept_sku$: Ref<demo_sku>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3498, description$: "Cascade choice line"} as const satisfies SpecStaticValues<Demo_feat_cascade_line>),
        instanceFields$: () => ({label$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "Line"}, cleared_sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "Cleared on kind change"}, kept_sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "Kept on kind change"}} as const satisfies SpecFields<Demo_feat_cascade_line>),
    } as const satisfies MdModelClassSpec<Demo_feat_cascade_line>
}

export type Mcp_get_request_input = typeof mcp_get_request_input
export class mcp_get_request_input extends md_memory_object {
    declare request$: Ref<demo_request>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.integration$], code$: 2088, description$: "Read one request"} as const satisfies SpecStaticValues<Mcp_get_request_input>),
        instanceFields$: () => ({request$: {role: attr_ref, type: demo_request, code$: 1, description$: "request"}} as const satisfies SpecFields<Mcp_get_request_input>),
    } as const satisfies MdModelClassSpec<Mcp_get_request_input>
}

export type Mcp_create_request_input = typeof mcp_create_request_input
export class mcp_create_request_input extends md_memory_object {
    declare title$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.integration$], code$: 2089, description$: "Create a request"} as const satisfies SpecStaticValues<Mcp_create_request_input>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "title"}} as const satisfies SpecFields<Mcp_create_request_input>),
    } as const satisfies MdModelClassSpec<Mcp_create_request_input>
}

export type Mcp_request_result = typeof mcp_request_result
export class mcp_request_result extends md_memory_object {
    declare request$: Ref<demo_request>
    declare title$: string
    declare status$: Ref<demo_request_state>
    declare requester$: Ref<app_user>
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.integration$], code$: 2090, description$: "Saved request"} as const satisfies SpecStaticValues<Mcp_request_result>),
        instanceFields$: () => ({request$: {role: attr_ref, type: demo_request, code$: 1, description$: "request"}, title$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "title"}, status$: {role: attr_ref, type: demo_request_state, code$: 3, description$: "status"}, requester$: {role: attr_ref, type: app_user, code$: 4, description$: "requester"}} as const satisfies SpecFields<Mcp_request_result>),
    } as const satisfies MdModelClassSpec<Mcp_request_result>
}

export type Site_http_request = typeof site_http_request
export class site_http_request extends md_memory_object {
    declare method$: string
    declare path$: string
    declare query$: string
    declare origin$: string
    declare headers$: string
    declare body$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.admin$, app_site.integration$], code$: 2091, description$: "Site HTTP request"} as const satisfies SpecStaticValues<Site_http_request>),
        instanceFields$: () => ({method$: {role: attr_scalar, type: sys_string, code$: 1, description$: "method"}, path$: {role: attr_scalar, type: sys_string, code$: 2, description$: "path"}, query$: {role: attr_scalar, type: sys_string, code$: 3, description$: "query"}, origin$: {role: attr_scalar, type: sys_string, code$: 4, description$: "origin"}, headers$: {role: attr_scalar, type: sys_string, code$: 5, description$: "headers"}, body$: {role: attr_scalar, type: sys_string, code$: 6, description$: "body"}} as const satisfies SpecFields<Site_http_request>),
    } as const satisfies MdModelClassSpec<Site_http_request>
}

export type Site_http_response = typeof site_http_response
export class site_http_response extends md_memory_object {
    declare status$: number
    declare headers$: string
    declare body$: string
    declare cookies$: string
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.admin$, app_site.integration$], code$: 2092, description$: "Site HTTP response"} as const satisfies SpecStaticValues<Site_http_response>),
        instanceFields$: () => ({status$: {role: attr_scalar, type: sys_integer, code$: 1, description$: "status"}, headers$: {role: attr_scalar, type: sys_string, code$: 2, description$: "headers"}, body$: {role: attr_scalar, type: sys_string, code$: 3, description$: "body"}, cookies$: {role: attr_scalar, type: sys_string, code$: 4, description$: "cookies"}} as const satisfies SpecFields<Site_http_response>),
    } as const satisfies MdModelClassSpec<Site_http_response>
}

export type Trigger = typeof trigger
export class trigger extends md_trigger {
    declare static readonly demo_stock_catalog_write$: trigger
    declare static readonly demo_stock_print$: trigger & {readonly in_type$: typeof demo_print_request; readonly out_type$: typeof demo_print_batch}
    declare static readonly demo_warehouse_overview$: trigger & {readonly in_type$: typeof demo_stock_balance_input; readonly out_type$: typeof demo_warehouse_overview}
    declare static readonly demo_stock_balance$: trigger & {readonly in_type$: typeof demo_stock_balance_input; readonly out_type$: typeof demo_stock_balance_result}
    declare static readonly demo_stock_pack_load$: trigger & {readonly in_type$: typeof demo_stock_pack_input; readonly out_type$: typeof demo_stock_pack_result}
    declare static readonly demo_stock_pack_status$: trigger & {readonly in_type$: typeof demo_stock_pack_input; readonly out_type$: typeof demo_stock_pack_result}
    declare static readonly demo_stock_document_valuation$: trigger & {readonly in_type$: typeof demo_doc_valuation_input; readonly out_type$: typeof demo_doc_valuation_result}
    declare static readonly demo_counterparty_balance$: trigger & {readonly in_type$: typeof demo_counterparty_balance_input; readonly out_type$: typeof demo_counterparty_balance_result}
    declare static readonly demo_profit_loss_report$: trigger & {readonly in_type$: typeof demo_profit_loss_input; readonly out_type$: typeof demo_profit_loss_result}
    declare static readonly demo_walkthrough_links$: trigger & {readonly in_type$: typeof demo_walkthrough_input; readonly out_type$: typeof demo_walkthrough_result}
    declare static readonly demo_stock_rules$: trigger
    declare static readonly demo_stock_initialize$: trigger
    declare static readonly feature_socket$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly demo_feat_work_summary$: trigger & {readonly in_type$: typeof demo_feat_ledger_input; readonly out_type$: typeof demo_feat_ledger_result}
    declare static readonly feature_journal$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly feature_import$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly feature_contracts$: trigger & {readonly in_type$: typeof demo_link_input; readonly out_type$: typeof demo_link_result}
    declare static readonly feature_view_ai$: trigger
    declare static readonly feature_text$: trigger
    declare static readonly initialize$: trigger
    declare static readonly allow_local_substitution$: trigger
    declare static readonly hosted_demo_access$: trigger
    declare static readonly mcp_install$: trigger
    declare static readonly mcp_finalize$: trigger
    declare static readonly mcp$: trigger & {readonly in_type$: typeof site_http_request; readonly out_type$: typeof site_http_response}
    declare static readonly demo_practice_write$: trigger
    declare static readonly demo_warehouse$read$: trigger
    declare static readonly demo_uom$read$: trigger
    declare static readonly demo_sku_kind$read$: trigger
    declare static readonly demo_sku_kind_property$read$: trigger
    declare static readonly demo_sku$read$: trigger
    declare static readonly demo_counterparty$read$: trigger
    declare static readonly demo_expense_category$read$: trigger
    declare static readonly demo_stock_access$read$: trigger
    declare static readonly demo_stock_access$changed$: trigger
    declare static readonly demo_stock_access$write$: trigger
    declare static readonly demo_feature_ticket$read$: trigger
    declare static readonly app_user$read$: trigger
    declare static readonly app_user$write$: trigger
    declare static readonly demo_request$read$: trigger
    declare static readonly demo_request$write$: trigger
    declare static readonly demo_shipping_box$read$: trigger
    declare static readonly demo_attachment$read$: trigger
    declare static readonly demo_attachment$delete$: trigger
    declare static readonly demo_attachment$write$: trigger
    declare static readonly demo_attachment$file$: trigger
    declare static readonly demo_purchase_receipt$read$: trigger
    declare static readonly demo_purchase_receipt$prepare$: trigger
    declare static readonly demo_purchase_receipt$post$: trigger
    declare static readonly demo_purchase_receipt$delete$: trigger
    declare static readonly demo_sales_invoice$read$: trigger
    declare static readonly demo_sales_invoice$prepare$: trigger
    declare static readonly demo_sales_invoice$post$: trigger
    declare static readonly demo_sales_invoice$delete$: trigger
    declare static readonly demo_stock_transfer$read$: trigger
    declare static readonly demo_stock_transfer$prepare$: trigger
    declare static readonly demo_stock_transfer$post$: trigger
    declare static readonly demo_stock_transfer$delete$: trigger
    declare static readonly demo_stock_write_off$read$: trigger
    declare static readonly demo_stock_write_off$prepare$: trigger
    declare static readonly demo_stock_write_off$post$: trigger
    declare static readonly demo_stock_write_off$delete$: trigger
    declare static readonly demo_warehouse_audit$read$: trigger
    declare static readonly demo_warehouse_audit$prepare$: trigger
    declare static readonly demo_warehouse_audit$post$: trigger
    declare static readonly demo_warehouse_audit$delete$: trigger
    declare static readonly demo_minimum_stock$read$: trigger
    declare static readonly demo_minimum_stock$prepare$: trigger
    declare static readonly demo_minimum_stock$post$: trigger
    declare static readonly demo_minimum_stock$delete$: trigger
    declare static readonly demo_payment$read$: trigger
    declare static readonly demo_payment$prepare$: trigger
    declare static readonly demo_payment$post$: trigger
    declare static readonly demo_payment$delete$: trigger
    declare static readonly demo_feat_work_entry$prepare$: trigger
    declare static readonly demo_feat_work_entry$post$: trigger
    declare static readonly demo_feat_work_entry$retain$: trigger
    declare static readonly demo_feat_work_entry$read$: trigger
    declare static readonly demo_feat_entry_kind$read$: trigger
    declare static readonly demo_sku_property$read$: trigger
    declare static readonly demo_accounts$read$: trigger
    declare static readonly demo_feat_service_policy$read$: trigger
    declare static readonly demo_sku_minimum$read$: trigger
    declare static readonly demo_feat_tariff$read$: trigger
    declare static readonly demo_feat_tariff$write$: trigger
    declare static readonly demo_feat_tariff$insert$: trigger
    declare static readonly demo_feat_tariff$update$: trigger
    declare static readonly demo_feat_tariff$delete$: trigger
    declare static readonly demo_sku_value$read$: trigger
    declare static readonly demo_sku_value$insert$: trigger
    declare static readonly demo_sku_value$update$: trigger
    declare static readonly demo_sku_value$delete$: trigger
    declare static readonly app_web_socket$read$: trigger
    declare static readonly demo_request_permission$read$: trigger
    declare static readonly demo_request_permission$write$: trigger
    declare static readonly demo_sku_stock$read$: trigger
    declare static readonly demo_sku_cost$read$: trigger
    declare static readonly demo_settlement$read$: trigger
    declare static readonly demo_feat_capacity$read$: trigger
    declare static readonly demo_feat_capacity$check_balance$: trigger
    declare static readonly demo_sales$read$: trigger
    declare static readonly demo_expenses$read$: trigger
    declare static readonly demo_feat_time$read$: trigger
    declare static readonly demo_ledger$read$: trigger
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 203, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({demo_stock_catalog_write$: {code$: 111, event_source$: [demo_warehouse, demo_uom, demo_sku_kind, demo_sku_property, demo_sku_kind_property, demo_sku, demo_counterparty, demo_expense_category, demo_accounts], sites$: [], handler$: __IS_DEV__ ? demo_stock_catalog_write_handler$ : ""}, demo_stock_print$: {code$: 121, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$, app_site.warehouse$], in_type$: demo_print_request, out_type$: demo_print_batch, handler$: __IS_DEV__ ? demo_stock_print_handler$ : ""}, demo_warehouse_overview$: {code$: 124, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.warehouse$], in_type$: demo_stock_balance_input, out_type$: demo_warehouse_overview, handler$: __IS_DEV__ ? demo_warehouse_overview_handler$ : ""}, demo_stock_balance$: {code$: 116, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$, app_site.warehouse$], in_type$: demo_stock_balance_input, out_type$: demo_stock_balance_result, handler$: __IS_DEV__ ? demo_stock_balance_handler$ : ""}, demo_stock_pack_load$: {code$: 119, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_stock_pack_input, out_type$: demo_stock_pack_result, handler$: __IS_DEV__ ? demo_stock_pack_load_handler$ : ""}, demo_stock_pack_status$: {code$: 120, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_stock_pack_input, out_type$: demo_stock_pack_result, handler$: __IS_DEV__ ? demo_stock_pack_status_handler$ : ""}, demo_stock_document_valuation$: {code$: 133, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_doc_valuation_input, out_type$: demo_doc_valuation_result, handler$: __IS_DEV__ ? demo_stock_document_valuation_handler$ : ""}, demo_counterparty_balance$: {code$: 134, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_counterparty_balance_input, out_type$: demo_counterparty_balance_result, handler$: __IS_DEV__ ? demo_counterparty_balance_handler$ : ""}, demo_profit_loss_report$: {code$: 135, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_profit_loss_input, out_type$: demo_profit_loss_result, handler$: __IS_DEV__ ? demo_profit_loss_report_handler$ : ""}, demo_walkthrough_links$: {code$: 136, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_walkthrough_input, out_type$: demo_walkthrough_result, handler$: __IS_DEV__ ? demo_walkthrough_links_handler$ : ""}, demo_stock_rules$: {code$: 117, trigger_type$: sys_trigger_type.on_configuration_pre_policies$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? demo_stock_rules_handler$ : ""}, demo_stock_initialize$: {code$: 118, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? demo_stock_initialize_handler$ : ""}, feature_socket$: {code$: 80, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_link_input, out_type$: demo_link_result, handler$: __IS_DEV__ ? feature_socket_handler$ : ""}, demo_feat_work_summary$: {code$: 58, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_feat_ledger_input, out_type$: demo_feat_ledger_result, handler$: __IS_DEV__ ? demo_feat_work_summary_handler$ : ""}, feature_journal$: {code$: 81, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_link_input, out_type$: demo_link_result, handler$: __IS_DEV__ ? feature_journal_handler$ : ""}, feature_import$: {code$: 82, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_link_input, out_type$: demo_link_result, handler$: __IS_DEV__ ? feature_import_handler$ : ""}, feature_contracts$: {code$: 83, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], sites$: [app_site.app$], in_type$: demo_link_input, out_type$: demo_link_result, handler$: __IS_DEV__ ? feature_contracts_handler$ : ""}, feature_view_ai$: {code$: 85, trigger_type$: sys_trigger_type.on_configuration_pre_policies$, event_source$: [], sites$: [], sql_library$: sys_sql_library.view_ai$, handler$: __IS_DEV__ ? feature_view_ai_handler$ : ""}, feature_text$: {code$: 86, trigger_type$: sys_trigger_type.before_view$, event_source$: [], sites$: [app_site.app$], handler$: __IS_DEV__ ? feature_text_handler$ : ""}, initialize$: {code$: 1, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? initialize_handler$ : ""}, allow_local_substitution$: {code$: 2, trigger_type$: sys_trigger_type.on_user_request$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? allow_local_substitution_handler$ : ""}, hosted_demo_access$: {code$: 97, trigger_type$: sys_trigger_type.on_user_request$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? hosted_demo_access_handler$ : ""}, mcp_install$: {code$: 9, trigger_type$: sys_trigger_type.on_configuration_pre_policies$, event_source$: [], sites$: [], sql_library$: sys_sql_library.mcp$, handler$: __IS_DEV__ ? mcp_install_handler$ : ""}, mcp_finalize$: {code$: 10, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], sql_library$: sys_sql_library.mcp_finalize$, handler$: __IS_DEV__ ? mcp_finalize_handler$ : ""}, mcp$: {code$: 11, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: site_http_request, out_type$: site_http_response, sites$: [app_site.admin$, app_site.integration$], handler$: __IS_DEV__ ? mcp_handler$ : ""}, demo_practice_write$: {code$: 125, event_source$: [demo_feature_ticket, demo_practice_settings], sites$: [], handler$: __IS_DEV__ ? demo_practice_write_handler$ : ""}, demo_warehouse$read$: {code$: 98, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_warehouse], sites$: [], handler$: __IS_DEV__ ? demo_warehouse$read_handler$ : ""}, demo_uom$read$: {code$: 99, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_uom], sites$: [], handler$: __IS_DEV__ ? demo_uom$read_handler$ : ""}, demo_sku_kind$read$: {code$: 100, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_kind], sites$: [], handler$: __IS_DEV__ ? demo_sku_kind$read_handler$ : ""}, demo_sku_kind_property$read$: {code$: 102, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_kind_property], sites$: [], handler$: __IS_DEV__ ? demo_sku_kind_property$read_handler$ : ""}, demo_sku$read$: {code$: 103, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku], sites$: [], handler$: __IS_DEV__ ? demo_sku$read_handler$ : ""}, demo_counterparty$read$: {code$: 137, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_counterparty], sites$: [], handler$: __IS_DEV__ ? demo_counterparty$read_handler$ : ""}, demo_expense_category$read$: {code$: 138, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_expense_category], sites$: [], handler$: __IS_DEV__ ? demo_expense_category$read_handler$ : ""}, demo_stock_access$read$: {code$: 107, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_stock_access], sites$: [], handler$: __IS_DEV__ ? demo_stock_access$read_handler$ : ""}, demo_stock_access$changed$: {code$: 123, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_stock_access], sites$: [], handler$: __IS_DEV__ ? demo_stock_access$changed_handler$ : ""}, demo_stock_access$write$: {code$: 115, event_source$: [demo_stock_access], sites$: [], handler$: __IS_DEV__ ? demo_stock_access$write_handler$ : ""}, demo_feature_ticket$read$: {code$: 38, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feature_ticket], sites$: [], handler$: __IS_DEV__ ? demo_feature_ticket$read_handler$ : ""}, app_user$read$: {code$: 3, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [app_user], sites$: [], handler$: __IS_DEV__ ? app_user$read_handler$ : ""}, app_user$write$: {code$: 4, event_source$: [app_user], sites$: [], handler$: __IS_DEV__ ? app_user$write_handler$ : ""}, demo_request$read$: {code$: 5, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_request], sites$: [], handler$: __IS_DEV__ ? demo_request$read_handler$ : ""}, demo_request$write$: {code$: 6, event_source$: [demo_request], sites$: [], handler$: __IS_DEV__ ? demo_request$write_handler$ : ""}, demo_shipping_box$read$: {code$: 171, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_shipping_box], sites$: [], handler$: __IS_DEV__ ? demo_shipping_box$read_handler$ : ""}, demo_attachment$read$: {code$: 29, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_attachment], sites$: [], handler$: __IS_DEV__ ? demo_attachment$read_handler$ : ""}, demo_attachment$delete$: {code$: 126, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_attachment], sites$: [], handler$: __IS_DEV__ ? demo_attachment$delete_handler$ : ""}, demo_attachment$write$: {code$: 30, event_source$: [demo_attachment], sites$: [], handler$: __IS_DEV__ ? demo_attachment$write_handler$ : ""}, demo_attachment$file$: {code$: 31, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_attachment], sites$: [], handler$: __IS_DEV__ ? demo_attachment$file_handler$ : ""}, demo_purchase_receipt$read$: {code$: 147, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_purchase_receipt], sites$: [], handler$: __IS_DEV__ ? demo_purchase_receipt$read_handler$ : ""}, demo_purchase_receipt$prepare$: {code$: 148, event_source$: [demo_purchase_receipt], sites$: [], handler$: __IS_DEV__ ? demo_purchase_receipt$prepare_handler$ : ""}, demo_purchase_receipt$post$: {code$: 149, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_purchase_receipt], sites$: [], handler$: __IS_DEV__ ? demo_purchase_receipt$post_handler$ : ""}, demo_purchase_receipt$delete$: {code$: 150, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_purchase_receipt], sites$: [], handler$: __IS_DEV__ ? demo_purchase_receipt$delete_handler$ : ""}, demo_sales_invoice$read$: {code$: 151, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sales_invoice], sites$: [], handler$: __IS_DEV__ ? demo_sales_invoice$read_handler$ : ""}, demo_sales_invoice$prepare$: {code$: 152, event_source$: [demo_sales_invoice], sites$: [], handler$: __IS_DEV__ ? demo_sales_invoice$prepare_handler$ : ""}, demo_sales_invoice$post$: {code$: 153, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_sales_invoice], sites$: [], handler$: __IS_DEV__ ? demo_sales_invoice$post_handler$ : ""}, demo_sales_invoice$delete$: {code$: 154, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_sales_invoice], sites$: [], handler$: __IS_DEV__ ? demo_sales_invoice$delete_handler$ : ""}, demo_stock_transfer$read$: {code$: 155, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_stock_transfer], sites$: [], handler$: __IS_DEV__ ? demo_stock_transfer$read_handler$ : ""}, demo_stock_transfer$prepare$: {code$: 156, event_source$: [demo_stock_transfer], sites$: [], handler$: __IS_DEV__ ? demo_stock_transfer$prepare_handler$ : ""}, demo_stock_transfer$post$: {code$: 157, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_stock_transfer], sites$: [], handler$: __IS_DEV__ ? demo_stock_transfer$post_handler$ : ""}, demo_stock_transfer$delete$: {code$: 158, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_stock_transfer], sites$: [], handler$: __IS_DEV__ ? demo_stock_transfer$delete_handler$ : ""}, demo_stock_write_off$read$: {code$: 159, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_stock_write_off], sites$: [], handler$: __IS_DEV__ ? demo_stock_write_off$read_handler$ : ""}, demo_stock_write_off$prepare$: {code$: 160, event_source$: [demo_stock_write_off], sites$: [], handler$: __IS_DEV__ ? demo_stock_write_off$prepare_handler$ : ""}, demo_stock_write_off$post$: {code$: 161, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_stock_write_off], sites$: [], handler$: __IS_DEV__ ? demo_stock_write_off$post_handler$ : ""}, demo_stock_write_off$delete$: {code$: 162, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_stock_write_off], sites$: [], handler$: __IS_DEV__ ? demo_stock_write_off$delete_handler$ : ""}, demo_warehouse_audit$read$: {code$: 163, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_warehouse_audit], sites$: [], handler$: __IS_DEV__ ? demo_warehouse_audit$read_handler$ : ""}, demo_warehouse_audit$prepare$: {code$: 164, event_source$: [demo_warehouse_audit], sites$: [], handler$: __IS_DEV__ ? demo_warehouse_audit$prepare_handler$ : ""}, demo_warehouse_audit$post$: {code$: 165, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_warehouse_audit], sites$: [], handler$: __IS_DEV__ ? demo_warehouse_audit$post_handler$ : ""}, demo_warehouse_audit$delete$: {code$: 166, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_warehouse_audit], sites$: [], handler$: __IS_DEV__ ? demo_warehouse_audit$delete_handler$ : ""}, demo_minimum_stock$read$: {code$: 167, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_minimum_stock], sites$: [], handler$: __IS_DEV__ ? demo_minimum_stock$read_handler$ : ""}, demo_minimum_stock$prepare$: {code$: 168, event_source$: [demo_minimum_stock], sites$: [], handler$: __IS_DEV__ ? demo_minimum_stock$prepare_handler$ : ""}, demo_minimum_stock$post$: {code$: 169, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_minimum_stock], sites$: [], handler$: __IS_DEV__ ? demo_minimum_stock$post_handler$ : ""}, demo_minimum_stock$delete$: {code$: 170, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_minimum_stock], sites$: [], handler$: __IS_DEV__ ? demo_minimum_stock$delete_handler$ : ""}, demo_payment$read$: {code$: 139, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_payment], sites$: [], handler$: __IS_DEV__ ? demo_payment$read_handler$ : ""}, demo_payment$prepare$: {code$: 140, event_source$: [demo_payment], sites$: [], handler$: __IS_DEV__ ? demo_payment$prepare_handler$ : ""}, demo_payment$post$: {code$: 141, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_payment], sites$: [], handler$: __IS_DEV__ ? demo_payment$post_handler$ : ""}, demo_payment$delete$: {code$: 142, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_payment], sites$: [], handler$: __IS_DEV__ ? demo_payment$delete_handler$ : ""}, demo_feat_work_entry$prepare$: {code$: 50, event_source$: [demo_feat_work_entry], sites$: [], handler$: __IS_DEV__ ? demo_feat_work_entry$prepare_handler$ : ""}, demo_feat_work_entry$post$: {code$: 51, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_feat_work_entry], sites$: [], handler$: __IS_DEV__ ? demo_feat_work_entry$post_handler$ : ""}, demo_feat_work_entry$retain$: {code$: 52, trigger_type$: sys_trigger_type.before_delete$, event_source$: [demo_feat_work_entry], sites$: [], handler$: __IS_DEV__ ? demo_feat_work_entry$retain_handler$ : ""}, demo_feat_work_entry$read$: {code$: 53, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feat_work_entry], sites$: [], handler$: __IS_DEV__ ? demo_feat_work_entry$read_handler$ : ""}, demo_feat_entry_kind$read$: {code$: 57, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feat_entry_kind], sites$: [], handler$: __IS_DEV__ ? demo_feat_entry_kind$read_handler$ : ""}, demo_sku_property$read$: {code$: 101, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_property], sites$: [], handler$: __IS_DEV__ ? demo_sku_property$read_handler$ : ""}, demo_accounts$read$: {code$: 172, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_accounts], sites$: [], handler$: __IS_DEV__ ? demo_accounts$read_handler$ : ""}, demo_feat_service_policy$read$: {code$: 56, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feat_service_policy], sites$: [], handler$: __IS_DEV__ ? demo_feat_service_policy$read_handler$ : ""}, demo_sku_minimum$read$: {code$: 122, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_minimum], sites$: [], handler$: __IS_DEV__ ? demo_sku_minimum$read_handler$ : ""}, demo_feat_tariff$read$: {code$: 127, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feat_tariff], sites$: [], handler$: __IS_DEV__ ? demo_feat_tariff$read_handler$ : ""}, demo_feat_tariff$write$: {code$: 128, event_source$: [demo_feat_tariff], sites$: [], handler$: __IS_DEV__ ? demo_feat_tariff$write_handler$ : ""}, demo_feat_tariff$insert$: {code$: 129, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [demo_feat_tariff], sites$: [], handler$: __IS_DEV__ ? demo_feat_tariff$insert_handler$ : ""}, demo_feat_tariff$update$: {code$: 130, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [demo_feat_tariff], sites$: [], handler$: __IS_DEV__ ? demo_feat_tariff$update_handler$ : ""}, demo_feat_tariff$delete$: {code$: 131, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [demo_feat_tariff], sites$: [], handler$: __IS_DEV__ ? demo_feat_tariff$delete_handler$ : ""}, demo_sku_value$read$: {code$: 104, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_value], sites$: [], handler$: __IS_DEV__ ? demo_sku_value$read_handler$ : ""}, demo_sku_value$insert$: {code$: 108, trigger_type$: sys_trigger_type.rls_insert_permissive$, event_source$: [demo_sku_value], sites$: [], handler$: __IS_DEV__ ? demo_sku_value$insert_handler$ : ""}, demo_sku_value$update$: {code$: 109, trigger_type$: sys_trigger_type.rls_update_permissive$, event_source$: [demo_sku_value], sites$: [], handler$: __IS_DEV__ ? demo_sku_value$update_handler$ : ""}, demo_sku_value$delete$: {code$: 110, trigger_type$: sys_trigger_type.rls_delete_permissive$, event_source$: [demo_sku_value], sites$: [], handler$: __IS_DEV__ ? demo_sku_value$delete_handler$ : ""}, app_web_socket$read$: {code$: 84, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [app_web_socket], sites$: [], handler$: __IS_DEV__ ? app_web_socket$read_handler$ : ""}, demo_request_permission$read$: {code$: 7, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_request_permission], sites$: [], handler$: __IS_DEV__ ? demo_request_permission$read_handler$ : ""}, demo_request_permission$write$: {code$: 8, event_source$: [demo_request_permission], sites$: [], handler$: __IS_DEV__ ? demo_request_permission$write_handler$ : ""}, demo_sku_stock$read$: {code$: 106, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_stock], sites$: [], handler$: __IS_DEV__ ? demo_sku_stock$read_handler$ : ""}, demo_sku_cost$read$: {code$: 143, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sku_cost], sites$: [], handler$: __IS_DEV__ ? demo_sku_cost$read_handler$ : ""}, demo_settlement$read$: {code$: 144, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_settlement], sites$: [], handler$: __IS_DEV__ ? demo_settlement$read_handler$ : ""}, demo_feat_capacity$read$: {code$: 54, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feat_capacity], sites$: [], handler$: __IS_DEV__ ? demo_feat_capacity$read_handler$ : ""}, demo_feat_capacity$check_balance$: {code$: 132, trigger_type$: sys_trigger_type.on_write$, event_source$: [demo_feat_capacity], sites$: [], handler$: __IS_DEV__ ? demo_feat_capacity$check_balance_handler$ : ""}, demo_sales$read$: {code$: 145, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_sales], sites$: [], handler$: __IS_DEV__ ? demo_sales$read_handler$ : ""}, demo_expenses$read$: {code$: 146, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_expenses], sites$: [], handler$: __IS_DEV__ ? demo_expenses$read_handler$ : ""}, demo_feat_time$read$: {code$: 55, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_feat_time], sites$: [], handler$: __IS_DEV__ ? demo_feat_time$read_handler$ : ""}, demo_ledger$read$: {code$: 173, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [demo_ledger], sites$: [], handler$: __IS_DEV__ ? demo_ledger$read_handler$ : ""}} as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>
}

export type Api_service = typeof api_service
export class api_service extends md_api_service {
    declare static readonly requests$: api_service
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2093, description$: "Demo request API"} as const satisfies SpecStaticValues<Api_service>),
        values$: () => ({requests$: {description$: "Request tools", sites$: [app_site.integration$]}} as const satisfies SpecValues<Api_service>),
    } as const satisfies MdModelClassSpec<Api_service>
}

export type Api_operation = typeof api_operation
export class api_operation extends md_api_operation {
    declare static readonly open_request_widget$: api_operation & {readonly in_type$: typeof demo_widget_input; readonly out_type$: typeof demo_widget_result}
    declare static readonly authorize_request_widget$: api_operation & {readonly in_type$: typeof demo_widget_input; readonly out_type$: typeof demo_widget_result}
    declare static readonly get_request$: api_operation & {readonly in_type$: typeof mcp_get_request_input; readonly out_type$: typeof mcp_request_result}
    declare static readonly create_request$: api_operation & {readonly in_type$: typeof mcp_create_request_input; readonly out_type$: typeof mcp_request_result}
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2094, description$: "Request operations"} as const satisfies SpecStaticValues<Api_operation>),
        values$: () => ({open_request_widget$: {code$: 87, description$: "Open the Requests list or a new draft. Choose list or new.", service$: api_service.requests$, in_type$: demo_widget_input, out_type$: demo_widget_result, annotations_enabled$: true, ui_resource$: demo_api_resource.requests$, handler$: __IS_DEV__ ? open_request_widget_handler$ : ""}, authorize_request_widget$: {code$: 88, description$: "Approve the one-time request form session", service$: api_service.requests$, in_type$: demo_widget_input, out_type$: demo_widget_result, annotations_enabled$: true, app_only$: true, handler$: __IS_DEV__ ? authorize_request_widget_handler$ : ""}, get_request$: {code$: 12, description$: "Read one accessible request by its typed reference", service$: api_service.requests$, in_type$: mcp_get_request_input, out_type$: mcp_request_result, handler$: __IS_DEV__ ? get_request_handler$ : "", annotations_enabled$: true, read_only$: true, idempotent$: true}, create_request$: {code$: 13, description$: "Create a request through the ordinary write policy", service$: api_service.requests$, in_type$: mcp_create_request_input, out_type$: mcp_request_result, handler$: __IS_DEV__ ? create_request_handler$ : "", annotations_enabled$: true}} as const satisfies SpecValues<Api_operation>),
    } as const satisfies MdModelClassSpec<Api_operation>
}

export type Demo_api_resource = typeof demo_api_resource
export class demo_api_resource extends md_api_resource {
    declare static readonly requests$: demo_api_resource
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2519, description$: "Request UI resources"} as const satisfies SpecStaticValues<Demo_api_resource>),
        values$: () => ({requests$: {service$: api_service.requests$, uri$: "ui://tasks/requests.html", description$: "Requests list and editor", embed_site$: app_site.integration$, embed_path$: "/requests", embed_view$: md_dynamic_view.getRef$("00000000-0000-0000-0000-000000ceffec")}} as const satisfies SpecValues<Demo_api_resource>),
    } as const satisfies MdModelClassSpec<Demo_api_resource>
}

export type Demo_balance_sheet = typeof demo_balance_sheet
export class demo_balance_sheet extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "balance-sheet", navigation_text$: "Assets, liabilities and equity", code$: 3588, description$: "Balance Sheet"} as const satisfies SpecStaticValues<Demo_balance_sheet>),
    } as const satisfies MdModelClassSpec<Demo_balance_sheet>
    static override schema_json$(): unknown { return JSON.parse(demo_balance_sheet_raw$) }
}

export type Demo_income_statement = typeof demo_income_statement
export class demo_income_statement extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "income-statement", navigation_text$: "Revenue, costs and net income", code$: 3589, description$: "Income Statement"} as const satisfies SpecStaticValues<Demo_income_statement>),
    } as const satisfies MdModelClassSpec<Demo_income_statement>
    static override schema_json$(): unknown { return JSON.parse(demo_income_statement_raw$) }
}

export type Demo_trial_balance = typeof demo_trial_balance
export class demo_trial_balance extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "trial-balance", navigation_text$: "Opening, activity and closing balances", code$: 3590, description$: "Trial Balance"} as const satisfies SpecStaticValues<Demo_trial_balance>),
    } as const satisfies MdModelClassSpec<Demo_trial_balance>
    static override schema_json$(): unknown { return JSON.parse(demo_trial_balance_raw$) }
}

export type Demo_general_ledger = typeof demo_general_ledger
export class demo_general_ledger extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "general-ledger", navigation_text$: "Debits and credits by account", code$: 3591, description$: "General Ledger"} as const satisfies SpecStaticValues<Demo_general_ledger>),
    } as const satisfies MdModelClassSpec<Demo_general_ledger>
    static override schema_json$(): unknown { return JSON.parse(demo_general_ledger_raw$) }
}

export type Demo_journal = typeof demo_journal
export class demo_journal extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "general-journal", navigation_text$: "Account pairs by source document", code$: 3592, description$: "General Journal"} as const satisfies SpecStaticValues<Demo_journal>),
    } as const satisfies MdModelClassSpec<Demo_journal>
    static override schema_json$(): unknown { return JSON.parse(demo_journal_raw$) }
}

export type Demo_inventory_activity = typeof demo_inventory_activity
export class demo_inventory_activity extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.warehouse$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "inventory-activity", navigation_text$: "Units and cost by warehouse", code$: 3593, description$: "Inventory Activity"} as const satisfies SpecStaticValues<Demo_inventory_activity>),
    } as const satisfies MdModelClassSpec<Demo_inventory_activity>
    static override schema_json$(): unknown { return JSON.parse(demo_inventory_activity_raw$) }
}

export type Demo_settlement_activity = typeof demo_settlement_activity
export class demo_settlement_activity extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "ar-ap-activity", navigation_text$: "Invoices, payments and balances", code$: 3594, description$: "Receivables and Payables"} as const satisfies SpecStaticValues<Demo_settlement_activity>),
    } as const satisfies MdModelClassSpec<Demo_settlement_activity>
    static override schema_json$(): unknown { return JSON.parse(demo_settlement_activity_raw$) }
}

export type Demo_sales_analysis = typeof demo_sales_analysis
export class demo_sales_analysis extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "sales-margin", navigation_text$: "Revenue and cost by customer or item", code$: 3595, description$: "Sales Margin"} as const satisfies SpecStaticValues<Demo_sales_analysis>),
    } as const satisfies MdModelClassSpec<Demo_sales_analysis>
    static override schema_json$(): unknown { return JSON.parse(demo_sales_analysis_raw$) }
}

export type Demo_expense_analysis = typeof demo_expense_analysis
export class demo_expense_analysis extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "inventory-expenses", navigation_text$: "Write-offs and stock shortages", code$: 3596, description$: "Inventory Expenses"} as const satisfies SpecStaticValues<Demo_expense_analysis>),
    } as const satisfies MdModelClassSpec<Demo_expense_analysis>
    static override schema_json$(): unknown { return JSON.parse(demo_expense_analysis_raw$) }
}

export type Demo_reconciliation = typeof demo_reconciliation
export class demo_reconciliation extends md_report {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], sub_system$: demo_subsystems.finance$, include_in_interface$: sys_include_in_interface.yes$, route_path$: "account-reconciliation", navigation_text$: "Compare the ledger with registers", code$: 3597, description$: "Account Reconciliation"} as const satisfies SpecStaticValues<Demo_reconciliation>),
    } as const satisfies MdModelClassSpec<Demo_reconciliation>
    static override schema_json$(): unknown { return JSON.parse(demo_reconciliation_raw$) }
}

export type Demo_warehouse = typeof demo_warehouse
export class demo_warehouse extends md_catalog {
    declare description$: string
    declare code$: string
    declare parent$: Ref<demo_warehouse>
    declare is_group$: boolean
    declare is_deleted$: boolean
    declare public$: boolean
    declare static readonly operations$: demo_warehouse
    declare static readonly north$: demo_warehouse
    declare static readonly south$: demo_warehouse
    declare static readonly west$: demo_warehouse
    declare static readonly east$: demo_warehouse
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], auto_numbering$: false, check_unique$: false, route_path$: "warehouses", navigation_text$: "Warehouse folder hierarchy, public and private locations", code$: 3446, description$: "Warehouses"} as const satisfies SpecStaticValues<Demo_warehouse>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Warehouse or department", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Document prefix", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, parent$: {role: attr_standard, type: demo_warehouse, description$: "Department"}, is_group$: {role: attr_standard, type: sys_bool, description$: "Department folder"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, public$: {role: attr_scalar, type: sys_bool, code$: 1, description$: "Public warehouse", use_for$: sys_attribute_use.for_folder_and_item$}} as const satisfies SpecFields<Demo_warehouse>),
        values$: () => ({operations$: {ref$: 1, public$: true, description$: "Operations", code$: "DIST", is_group$: true}, north$: {ref$: 2, public$: true, description$: "North warehouse", code$: "NTH", parent$: demo_warehouse.operations$}, south$: {ref$: 3, public$: true, description$: "South warehouse", code$: "STH", parent$: demo_warehouse.operations$}, west$: {ref$: 4, description$: "West cold storage", code$: "COLD", parent$: demo_warehouse.operations$}, east$: {ref$: 5, description$: "East transit hub", code$: "EAST", parent$: demo_warehouse.operations$}} as const satisfies SpecValues<Demo_warehouse>),
        static$: () => ({default_list_tree_level_$: () => -1} as const satisfies SpecStatic<Demo_warehouse>)
    } as const satisfies MdModelClassSpec<Demo_warehouse>
}

export type Demo_uom = typeof demo_uom
export class demo_uom extends md_catalog {
    declare description$: string
    declare code$: string
    declare is_deleted$: boolean
    declare static readonly kg$: demo_uom
    declare static readonly box$: demo_uom
    declare static readonly piece$: demo_uom
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], auto_numbering$: false, route_path$: "units-of-measure", navigation_text$: "Units and typed SKU references", code$: 3447, description$: "Units of measure"} as const satisfies SpecStaticValues<Demo_uom>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Unit of measure", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Symbol", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}} as const satisfies SpecFields<Demo_uom>),
        values$: () => ({kg$: {ref$: 1, description$: "Kilogram", code$: "kg"}, box$: {ref$: 2, description$: "Box", code$: "box"}, piece$: {ref$: 3, description$: "Piece", code$: "pc"}} as const satisfies SpecValues<Demo_uom>),
    } as const satisfies MdModelClassSpec<Demo_uom>
}

export type Demo_sku_kind = typeof demo_sku_kind
export class demo_sku_kind extends md_catalog {
    declare description$: string
    declare static readonly ingredient$: demo_sku_kind
    declare static readonly product$: demo_sku_kind
    declare static readonly material$: demo_sku_kind
    declare static readonly good$: demo_sku_kind
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "item-kinds", navigation_text$: "Item classification, properties by kind", code$: 3448, description$: "Item kinds"} as const satisfies SpecStaticValues<Demo_sku_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Item kind", included_in_representation$: true}} as const satisfies SpecFields<Demo_sku_kind>),
        values$: () => ({ingredient$: {ref$: 1, description$: "Ingredient"}, product$: {ref$: 2, description$: "Finished product"}, material$: {ref$: 3, description$: "Packaging material"}, good$: {ref$: 4, description$: "Trade good"}} as const satisfies SpecValues<Demo_sku_kind>),
        static$: () => ({word_search_$: true} as const satisfies SpecStatic<Demo_sku_kind>)
    } as const satisfies MdModelClassSpec<Demo_sku_kind>
}

export type Demo_sku_kind_property = typeof demo_sku_kind_property
export class demo_sku_kind_property extends md_catalog {
    declare description$: string
    declare owner$: Ref<demo_sku_kind>
    declare property$: Ref<demo_sku_property>
    declare static readonly ingredient_life$: demo_sku_kind_property
    declare static readonly product_origin$: demo_sku_kind_property
    declare static readonly product_organic$: demo_sku_kind_property
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "item-kind-properties", navigation_text$: "Item kind membership, reference picker", code$: 3450, description$: "Properties by item kind"} as const satisfies SpecStaticValues<Demo_sku_kind_property>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Assignment name", included_in_representation$: true}, owner$: {role: attr_standard, type: demo_sku_kind, description$: "Item kind"}, property$: {role: attr_ref, type: demo_sku_property, code$: 1, description$: "Property"}} as const satisfies SpecFields<Demo_sku_kind_property>),
        values$: () => ({ingredient_life$: {ref$: 1, description$: "Shelf life", owner$: demo_sku_kind.ingredient$, property$: demo_sku_property.shelf_life$}, product_origin$: {ref$: 2, description$: "Country of origin", owner$: demo_sku_kind.product$, property$: demo_sku_property.origin$}, product_organic$: {ref$: 3, description$: "Organic certification", owner$: demo_sku_kind.product$, property$: demo_sku_property.organic$}} as const satisfies SpecValues<Demo_sku_kind_property>),
        static$: () => ({default_list_group_fields_$: () => [demo_sku_kind_property.fields_$.owner$]} as const satisfies SpecStatic<Demo_sku_kind_property>)
    } as const satisfies MdModelClassSpec<Demo_sku_kind_property>
}

export type Demo_sku = typeof demo_sku
export class demo_sku extends md_catalog {
    declare description$: string
    declare code$: number
    declare parent$: Ref<demo_sku>
    declare is_group$: boolean
    declare is_deleted$: boolean
    declare kind$: Ref<demo_sku_kind>
    declare uom$: Ref<demo_uom>
    declare purchase_price$: number
    declare sales_price$: number
    declare static readonly pantry$: demo_sku
    declare static readonly supplies$: demo_sku
    declare static readonly oats$: demo_sku
    declare static readonly tea$: demo_sku
    declare static readonly carton$: demo_sku
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "SKU", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], characteristic_columns$: true, route_path$: "items", navigation_text$: "Hierarchy groups and items, runtime characteristics, tree filter", code$: 3451, description$: "Items (SKUs)"} as const satisfies SpecStaticValues<Demo_sku>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Item name", included_in_representation$: true}, code$: {role: attr_standard, type: sys_integer, description$: "SKU code", included_in_search_representation$: true}, parent$: {role: attr_standard, type: demo_sku, description$: "Item folder"}, is_group$: {role: attr_standard, type: sys_bool, description$: "Folder"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, kind$: {role: attr_ref, type: demo_sku_kind, code$: 1, description$: "Item kind"}, uom$: {role: attr_ref, type: demo_uom, code$: 2, description$: "Unit of measure"}, purchase_price$: {role: attr_scalar, type: demo_price, code$: 3, description$: "Default purchase price"}, sales_price$: {role: attr_scalar, type: demo_price, code$: 4, description$: "Default sales price"}} as const satisfies SpecFields<Demo_sku>),
        values$: () => ({pantry$: {ref$: 1, description$: "Pantry", code$: 100, is_group$: true}, supplies$: {ref$: 2, description$: "Supplies", code$: 200, is_group$: true}, oats$: {ref$: 3, description$: "Rolled oats", code$: 101, parent$: demo_sku.pantry$, kind$: demo_sku_kind.ingredient$, uom$: demo_uom.kg$, purchase_price$: 10, sales_price$: 20}, tea$: {ref$: 4, description$: "Black tea", code$: 102, parent$: demo_sku.pantry$, kind$: demo_sku_kind.product$, uom$: demo_uom.box$, purchase_price$: 25, sales_price$: 40}, carton$: {ref$: 5, description$: "Shipping carton", code$: 201, parent$: demo_sku.supplies$, kind$: demo_sku_kind.material$, uom$: demo_uom.piece$, purchase_price$: 2, sales_price$: 4}} as const satisfies SpecValues<Demo_sku>),
        static$: () => ({
            navigation_order_$: -1,
            word_search_$: true,
            choice_empty_hint_$: "Try a word from the item name or the SKU code before creating an item.",
            default_list_guide_$: () => ({title$: "Search Item name by word, for example oats. To find 101, select SKU code in the search menu."}),
            characteristics_binding_$: () => ({
            id$: 1, definition_type$: demo_sku_property, definition_key$: demo_sku_property.fields_$.ref$,
            value_register$: demo_sku_value, register_object$: demo_sku_value.fields_$.sku$,
            register_property$: demo_sku_value.fields_$.property$, register_value$: demo_sku_value.fields_$.value$,
            applicability_$: {object_kind$: demo_sku.fields_$.kind$, membership_catalog$: demo_sku_kind_property,
                membership_kind$: demo_sku_kind_property.fields_$.owner$, membership_property$: demo_sku_kind_property.fields_$.property$},
        })} as const satisfies SpecStatic<Demo_sku>)
    } as const satisfies MdModelClassSpec<Demo_sku>
}

export type Demo_counterparty = typeof demo_counterparty
export class demo_counterparty extends md_catalog {
    declare description$: string
    declare code$: string
    declare is_deleted$: boolean
    declare is_supplier$: boolean
    declare is_customer$: boolean
    declare public$: boolean
    declare scope_warehouse$: Ref<demo_warehouse>
    declare static readonly meadow_foods$: demo_counterparty
    declare static readonly northside_bakery$: demo_counterparty
    declare static readonly packworks_supply$: demo_counterparty
    declare static readonly west_supplier$: demo_counterparty
    declare static readonly west_customer$: demo_counterparty
    declare static readonly east_supplier$: demo_counterparty
    declare static readonly east_customer$: demo_counterparty
    declare static readonly owner$: demo_counterparty
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Counterparty", list_presentation$: "Counterparties", include_in_interface$: sys_include_in_interface.route_only$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "counterparties", navigation_text$: "Suppliers and customers for purchases, sales, and settlements", code$: 3516, description$: "Counterparties"} as const satisfies SpecStaticValues<Demo_counterparty>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Counterparty name", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Code", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, is_supplier$: {role: attr_scalar, type: sys_bool, code$: 1, description$: "Supplier"}, is_customer$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Customer"}, public$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Public demo counterparty"}, scope_warehouse$: {role: attr_ref, type: demo_warehouse, code$: 4, description$: "Scope warehouse"}} as const satisfies SpecFields<Demo_counterparty>),
        values$: () => ({meadow_foods$: {ref$: 1, description$: "Meadow Foods", code$: "SUP-001", is_supplier$: true, public$: true}, northside_bakery$: {ref$: 2, description$: "Northside Bakery", code$: "CUS-001", is_customer$: true, public$: true}, packworks_supply$: {ref$: 3, description$: "PackWorks Supply", code$: "SUP-002", is_supplier$: true, public$: true}, west_supplier$: {ref$: 4, description$: "ColdLine Farms", code$: "SUP-W01", is_supplier$: true, scope_warehouse$: demo_warehouse.west$}, west_customer$: {ref$: 5, description$: "Westside Market", code$: "CUS-W01", is_customer$: true, scope_warehouse$: demo_warehouse.west$}, east_supplier$: {ref$: 6, description$: "East Harbor Supply", code$: "SUP-E01", is_supplier$: true, scope_warehouse$: demo_warehouse.east$}, east_customer$: {ref$: 7, description$: "Eastside Bistro", code$: "CUS-E01", is_customer$: true, scope_warehouse$: demo_warehouse.east$}, owner$: {ref$: 8, description$: "Business owner", code$: "OWN-001", public$: true}} as const satisfies SpecValues<Demo_counterparty>),
    } as const satisfies MdModelClassSpec<Demo_counterparty>
}

export type Demo_expense_category = typeof demo_expense_category
export class demo_expense_category extends md_catalog {
    declare description$: string
    declare code$: string
    declare is_deleted$: boolean
    declare static readonly inventory_shortages$: demo_expense_category
    declare static readonly damaged_goods$: demo_expense_category
    declare static readonly customer_samples$: demo_expense_category
    declare static readonly internal_consumption$: demo_expense_category
    declare static readonly marketing$: demo_expense_category
    declare static readonly other_expenses$: demo_expense_category
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Expense category", list_presentation$: "Expense categories", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "expense-categories", navigation_text$: "Categories for stock write-offs and inventory shortages", code$: 3517, description$: "Expense categories"} as const satisfies SpecStaticValues<Demo_expense_category>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Expense category", included_in_representation$: true}, code$: {role: attr_standard, type: sys_string100, description$: "Code", indexing$: sys_field_indexing.yes$, included_in_search_representation$: true}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}} as const satisfies SpecFields<Demo_expense_category>),
        values$: () => ({inventory_shortages$: {ref$: 1, description$: "Inventory shortages", code$: "EXP-01"}, damaged_goods$: {ref$: 2, description$: "Damaged goods", code$: "EXP-02"}, customer_samples$: {ref$: 3, description$: "Customer samples", code$: "EXP-03"}, internal_consumption$: {ref$: 4, description$: "Internal consumption", code$: "EXP-04"}, marketing$: {ref$: 5, description$: "Marketing", code$: "EXP-05"}, other_expenses$: {ref$: 6, description$: "Other expenses", code$: "EXP-06"}} as const satisfies SpecValues<Demo_expense_category>),
    } as const satisfies MdModelClassSpec<Demo_expense_category>
}

export type Demo_stock_access = typeof demo_stock_access
export class demo_stock_access extends md_catalog {
    declare description$: string
    declare account$: Ref<app_user>
    declare catalogs$: boolean
    declare documents$: boolean
    declare group$: boolean
    declare members$: attr_list_wrapper<typeof app_user>
    declare warehouses$: attr_list_wrapper<typeof demo_warehouse>
    declare all_warehouses$: boolean
    declare finance$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$], route_path$: "warehouse-access", navigation_text$: "PostgreSQL RLS, folder grants, live capabilities", code$: 3453, description$: "Warehouse access"} as const satisfies SpecStaticValues<Demo_stock_access>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Account or group", included_in_representation$: true}, account$: {role: attr_ref, type: app_user, code$: 1, description$: "Account"}, catalogs$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Edit warehouse catalogs"}, documents$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Edit warehouse documents"}, group$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Access group"}, members$: {role: attr_ref_list, type: app_user, code$: 5, description$: "Group members"}, warehouses$: {role: attr_ref_list, type: demo_warehouse, code$: 6, description$: "Warehouses and folders", choice_folders_and_items$: ui_enum_folders_and_items.folders_and_items$}, all_warehouses$: {role: attr_scalar, type: sys_bool, code$: 7, description$: "Access all warehouses"}, finance$: {role: attr_scalar, type: sys_bool, code$: 8, description$: "View and edit finance"}} as const satisfies SpecFields<Demo_stock_access>),
        static$: () => ({default_list_guide_$: () => ({title$: "Explore warehouse access and row-level security", link$: "/feature-grant-paths"})} as const satisfies SpecStatic<Demo_stock_access>)
    } as const satisfies MdModelClassSpec<Demo_stock_access>
}

export type Demo_feature_ticket = typeof demo_feature_ticket
export class demo_feature_ticket extends md_catalog {
    declare description$: string
    declare code$: number
    declare owner$: Ref<demo_warehouse>
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], codes_series$: sys_codes_series.within_owner$, code$: 2122, description$: "Practice tickets"} as const satisfies SpecStaticValues<Demo_feature_ticket>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Summary", indexing$: sys_field_indexing.yes$, included_in_representation$: true}, code$: {role: attr_standard, type: sys_integer, description$: "Ticket number"}, owner$: {role: attr_standard, type: demo_warehouse, description$: "Warehouse"}} as const satisfies SpecFields<Demo_feature_ticket>),
    } as const satisfies MdModelClassSpec<Demo_feature_ticket>
}

export type App_user = typeof app_user
export class app_user extends md_catalog {
    declare description$: string
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [], code$: 1, description$: "Application user"} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>
}

export type Demo_request = typeof demo_request
export class demo_request extends md_catalog {
    declare description$: string
    declare state$: Ref<demo_request_state>
    declare requested_by$: Ref<app_user>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Request", list_presentation$: "Requests", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.connections$, sites$: [app_site.app$, app_site.integration$], route_path$: "requests", navigation_text$: "Idempotent requests, OAuth and MCP widget", code$: 206, description$: "Requests"} as const satisfies SpecStaticValues<Demo_request>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Title", included_in_representation$: true}, state$: {role: attr_ref, type: demo_request_state, code$: 1, description$: "Status", default_value$: sys_any_scalar_ref_union.adjust_value$(demo_request_state.new$.ref$)}, requested_by$: {role: attr_ref, type: app_user, code$: 2, description$: "Requested by"}} as const satisfies SpecFields<Demo_request>),
        static$: () => ({default_list_guide_$: () => ({title$: "Your personal request journal shows requests for your account. Creating requests requires write access."})} as const satisfies SpecStatic<Demo_request>)
    } as const satisfies MdModelClassSpec<Demo_request>
}

export type Demo_shipping_box = typeof demo_shipping_box
export class demo_shipping_box extends md_catalog {
    declare description$: string
    declare fragile$: boolean
    declare signature_required$: boolean
    declare insured$: boolean
    declare weight$: number
    declare max_weight$: number
    declare declared_value$: number
    declare label$: string
    declare phone$: string
    declare warehouse$: Ref<demo_warehouse>
    declare dimensions$: demo_box_dimensions
    declare contents$: attr_table_wrapper<demo_box_line>
    declare notes$: string
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Shipping box", list_presentation$: "Shipping boxes", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, sites$: [app_site.app$], route_path$: "shipping-boxes", navigation_text$: "Generated forms, Boolean controls, dimensions and box contents", code$: 3582, description$: "Shipping boxes"} as const satisfies SpecStaticValues<Demo_shipping_box>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, included_in_representation$: true, description$: "Box name"}, fragile$: {role: attr_scalar, type: demo_box_fragile, code$: 1, description$: "Fragile"}, signature_required$: {role: attr_scalar, type: demo_box_signature, code$: 2, description$: "Signature required"}, insured$: {role: attr_scalar, type: demo_box_insurance, code$: 3, description$: "Insured"}, weight$: {role: attr_scalar, type: demo_box_weight, code$: 4, description$: "Weight (kg)"}, max_weight$: {role: attr_scalar, type: demo_box_weight, code$: 5, description$: "Max. weight (kg)"}, declared_value$: {role: attr_scalar, type: demo_price, code$: 6, description$: "Declared value (USD)"}, label$: {role: attr_scalar, type: sys_string100, code$: 7, description$: "Shipping label"}, phone$: {role: attr_scalar, type: demo_box_phone, code$: 11, description$: "+1 · Local contact phone"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 8, description$: "Warehouse"}, dimensions$: {role: attr_memory, type: demo_box_dimensions, code$: 9, description$: "Dimensions (cm)"}, contents$: {role: attr_table, type: demo_box_line, code$: 10, description$: "Contents"}, notes$: {role: attr_scalar, type: demo_field_markdown, code$: 12, description$: "Notes"}} as const satisfies SpecFields<Demo_shipping_box>),
        static$: () => ({default_list_preview_title_$: () => "New shipping box · Changes won’t be saved"} as const satisfies SpecStatic<Demo_shipping_box>)
    } as const satisfies MdModelClassSpec<Demo_shipping_box>
}

export type Demo_attachment = typeof demo_attachment
export class demo_attachment extends md_catalog {
    declare description$: string
    declare owner$: RU<typeof demo_attachment_owner>
    declare file$: BL
    declare file_name$: string
    declare created_by$: Ref<app_user>
    declare created_at$: Date
    declare updated_by$: Ref<app_user>
    declare updated_at$: Date
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Attachment", list_presentation$: "Attachments", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$], route_path$: "attachments", navigation_text$: "Typed BLOB storage, PDF and image preview, reference union owner, inherited RLS", code$: 2110, description$: "Attachments"} as const satisfies SpecStaticValues<Demo_attachment>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Name", included_in_representation$: true}, owner$: {role: attr_standard, type: demo_attachment_owner, description$: "Attached to"}, file$: {role: attr_scalar, type: demo_attachment_file, code$: 1, description$: "File"}, file_name$: {role: attr_scalar, type: demo_attachment_name, code$: 6, description$: "File name"}, created_by$: {role: attr_ref, type: app_user, code$: 2, description$: "Added by"}, created_at$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Added at"}, updated_by$: {role: attr_ref, type: app_user, code$: 4, description$: "Last changed by"}, updated_at$: {role: attr_scalar, type: sys_timestamp, code$: 5, description$: "Last changed at"}} as const satisfies SpecFields<Demo_attachment>),
        static$: () => ({default_hidden_list_fields_$: () => [demo_attachment.fields_$.created_by$, demo_attachment.fields_$.updated_by$]} as const satisfies SpecStatic<Demo_attachment>)
    } as const satisfies MdModelClassSpec<Demo_attachment>
}

export type Demo_purchase_receipt$print = typeof demo_purchase_receipt$print
export class demo_purchase_receipt$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_purchase_receipt>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, sites$: [app_site.app$], parameter_types$: [demo_purchase_receipt], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3551, description$: "Purchase receipt"} as const satisfies SpecStaticValues<Demo_purchase_receipt$print>),
    } as const satisfies MdModelClassSpec<Demo_purchase_receipt$print>
    static execute$: CommandHandler$<typeof demo_purchase_receipt$print> = (refs, ctx) => warehousePrint$(refs, ctx.form$, demo_print_request, trigger.demo_stock_print$, () => demo_purchase_receipt$receipt)
}

export type Demo_purchase_receipt$receipt = typeof demo_purchase_receipt$receipt
export class demo_purchase_receipt$receipt extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3552, description$: "Purchase receipt"} as const satisfies SpecStaticValues<Demo_purchase_receipt$receipt>),
    } as const satisfies MdModelClassSpec<Demo_purchase_receipt$receipt>
    static source$(): unknown {return JSON.parse(receiptTemplateSource)}
}

export type Demo_purchase_receipt = typeof demo_purchase_receipt
export class demo_purchase_receipt extends md_document {
    static override get templates_$() { return {receipt$: demo_purchase_receipt$receipt} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare supplier$: Ref<demo_counterparty>
    declare warehouse$: Ref<demo_warehouse>
    declare total_amount$: number
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_purchase_receipt_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Purchase receipt", list_presentation$: "Purchase receipts", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "goods-receipts", navigation_text$: "Supplier goods receipts with purchase prices, inventory valuation, and payables", code$: 3550, description$: "Purchase receipts"} as const satisfies SpecStaticValues<Demo_purchase_receipt>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, supplier$: {role: attr_ref, type: demo_counterparty, code$: 1, description$: "Supplier"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, total_amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Total (USD)"}, posted$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Comment"}, lines$: {role: attr_table, type: demo_purchase_receipt_line, code$: 6, description$: "Items"}} as const satisfies SpecFields<Demo_purchase_receipt>),
        children$: () => ([
            demo_purchase_receipt$print,
            demo_purchase_receipt$receipt,
        ] satisfies SpecChildren<Demo_purchase_receipt>),
    } as const satisfies MdModelClassSpec<Demo_purchase_receipt>
}

export type Demo_sales_invoice$print = typeof demo_sales_invoice$print
export class demo_sales_invoice$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_sales_invoice>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, sites$: [app_site.app$], parameter_types$: [demo_sales_invoice], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3554, description$: "Sales invoice"} as const satisfies SpecStaticValues<Demo_sales_invoice$print>),
    } as const satisfies MdModelClassSpec<Demo_sales_invoice$print>
    static execute$: CommandHandler$<typeof demo_sales_invoice$print> = (refs, ctx) => warehousePrint$(refs, ctx.form$, demo_print_request, trigger.demo_stock_print$, () => demo_sales_invoice$expense)
}

export type Demo_sales_invoice$expense = typeof demo_sales_invoice$expense
export class demo_sales_invoice$expense extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3555, description$: "Sales invoice"} as const satisfies SpecStaticValues<Demo_sales_invoice$expense>),
    } as const satisfies MdModelClassSpec<Demo_sales_invoice$expense>
    static source$(): unknown {return JSON.parse(expenseTemplateSource)}
}

export type Demo_sales_invoice = typeof demo_sales_invoice
export class demo_sales_invoice extends md_document {
    static override get templates_$() { return {expense$: demo_sales_invoice$expense} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare customer$: Ref<demo_counterparty>
    declare warehouse$: Ref<demo_warehouse>
    declare total_amount$: number
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_sales_invoice_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Sales invoice", list_presentation$: "Sales invoices", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "goods-expenses", navigation_text$: "Customer sales invoices with moving-average COGS, gross profit, and receivables", code$: 3553, description$: "Sales invoices"} as const satisfies SpecStaticValues<Demo_sales_invoice>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, customer$: {role: attr_ref, type: demo_counterparty, code$: 1, description$: "Customer"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, total_amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Total (USD)"}, posted$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Comment"}, lines$: {role: attr_table, type: demo_sales_invoice_line, code$: 6, description$: "Items"}} as const satisfies SpecFields<Demo_sales_invoice>),
        children$: () => ([
            demo_sales_invoice$print,
            demo_sales_invoice$expense,
        ] satisfies SpecChildren<Demo_sales_invoice>),
    } as const satisfies MdModelClassSpec<Demo_sales_invoice>
}

export type Demo_stock_transfer$print = typeof demo_stock_transfer$print
export class demo_stock_transfer$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_stock_transfer>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, sites$: [app_site.app$], parameter_types$: [demo_stock_transfer], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3557, description$: "Stock transfer note"} as const satisfies SpecStaticValues<Demo_stock_transfer$print>),
    } as const satisfies MdModelClassSpec<Demo_stock_transfer$print>
    static execute$: CommandHandler$<typeof demo_stock_transfer$print> = (refs, ctx) => warehousePrint$(refs, ctx.form$, demo_print_request, trigger.demo_stock_print$, () => demo_stock_transfer$transfer)
}

export type Demo_stock_transfer$transfer = typeof demo_stock_transfer$transfer
export class demo_stock_transfer$transfer extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3558, description$: "Stock transfer note"} as const satisfies SpecStaticValues<Demo_stock_transfer$transfer>),
    } as const satisfies MdModelClassSpec<Demo_stock_transfer$transfer>
    static source$(): unknown {return JSON.parse(transferTemplateSource)}
}

export type Demo_stock_transfer = typeof demo_stock_transfer
export class demo_stock_transfer extends md_document {
    static override get templates_$() { return {transfer$: demo_stock_transfer$transfer} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare destination$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_stock_transfer_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Stock transfer", list_presentation$: "Stock transfers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "warehouse-transfers", navigation_text$: "Inter-warehouse stock and moving-average cost transfers", code$: 3556, description$: "Stock transfers"} as const satisfies SpecStaticValues<Demo_stock_transfer>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "From warehouse"}, destination$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "To warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 4, description$: "Comment"}, lines$: {role: attr_table, type: demo_stock_transfer_line, code$: 5, description$: "Items"}} as const satisfies SpecFields<Demo_stock_transfer>),
        children$: () => ([
            demo_stock_transfer$print,
            demo_stock_transfer$transfer,
        ] satisfies SpecChildren<Demo_stock_transfer>),
    } as const satisfies MdModelClassSpec<Demo_stock_transfer>
}

export type Demo_stock_write_off$print = typeof demo_stock_write_off$print
export class demo_stock_write_off$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_stock_write_off>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, sites$: [app_site.app$], parameter_types$: [demo_stock_write_off], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3560, description$: "Stock write-off note"} as const satisfies SpecStaticValues<Demo_stock_write_off$print>),
    } as const satisfies MdModelClassSpec<Demo_stock_write_off$print>
    static execute$: CommandHandler$<typeof demo_stock_write_off$print> = (refs, ctx) => warehousePrint$(refs, ctx.form$, demo_print_request, trigger.demo_stock_print$, () => demo_stock_write_off$write_off)
}

export type Demo_stock_write_off$write_off = typeof demo_stock_write_off$write_off
export class demo_stock_write_off$write_off extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3561, description$: "Stock write-off note"} as const satisfies SpecStaticValues<Demo_stock_write_off$write_off>),
    } as const satisfies MdModelClassSpec<Demo_stock_write_off$write_off>
    static source$(): unknown {return JSON.parse(write_offTemplateSource)}
}

export type Demo_stock_write_off = typeof demo_stock_write_off
export class demo_stock_write_off extends md_document {
    static override get templates_$() { return {write_off$: demo_stock_write_off$write_off} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_stock_write_off_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Stock write-off", list_presentation$: "Stock write-offs", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "stock-write-offs", navigation_text$: "Internal consumption, sample, and damage stock write-offs by expense category", code$: 3559, description$: "Stock write-offs"} as const satisfies SpecStaticValues<Demo_stock_write_off>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Comment"}, lines$: {role: attr_table, type: demo_stock_write_off_line, code$: 4, description$: "Items"}} as const satisfies SpecFields<Demo_stock_write_off>),
        children$: () => ([
            demo_stock_write_off$print,
            demo_stock_write_off$write_off,
        ] satisfies SpecChildren<Demo_stock_write_off>),
    } as const satisfies MdModelClassSpec<Demo_stock_write_off>
}

export type Demo_warehouse_audit$print = typeof demo_warehouse_audit$print
export class demo_warehouse_audit$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_warehouse_audit>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, sites$: [app_site.app$], parameter_types$: [demo_warehouse_audit], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3563, description$: "Warehouse audit sheet"} as const satisfies SpecStaticValues<Demo_warehouse_audit$print>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_audit$print>
    static execute$: CommandHandler$<typeof demo_warehouse_audit$print> = (refs, ctx) => warehousePrint$(refs, ctx.form$, demo_print_request, trigger.demo_stock_print$, () => demo_warehouse_audit$audit)
}

export type Demo_warehouse_audit$audit = typeof demo_warehouse_audit$audit
export class demo_warehouse_audit$audit extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3564, description$: "Warehouse audit sheet"} as const satisfies SpecStaticValues<Demo_warehouse_audit$audit>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_audit$audit>
    static source$(): unknown {return JSON.parse(auditTemplateSource)}
}

export type Demo_warehouse_audit = typeof demo_warehouse_audit
export class demo_warehouse_audit extends md_document {
    static override get templates_$() { return {audit$: demo_warehouse_audit$audit} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_warehouse_audit_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Warehouse audit", list_presentation$: "Warehouse audits", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "warehouse-audits", navigation_text$: "Stock count documents posting inventory shortages and surpluses and closing earlier periods", code$: 3562, description$: "Warehouse audits"} as const satisfies SpecStaticValues<Demo_warehouse_audit>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Comment"}, lines$: {role: attr_table, type: demo_warehouse_audit_line, code$: 4, description$: "Items"}} as const satisfies SpecFields<Demo_warehouse_audit>),
        children$: () => ([
            demo_warehouse_audit$print,
            demo_warehouse_audit$audit,
        ] satisfies SpecChildren<Demo_warehouse_audit>),
    } as const satisfies MdModelClassSpec<Demo_warehouse_audit>
}

export type Demo_minimum_stock$print = typeof demo_minimum_stock$print
export class demo_minimum_stock$print extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_minimum_stock>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$
    static spec_$: any = {
        staticFieldValues$: () => ({group$: sys_command_group.print$, sites$: [app_site.app$], parameter_types$: [demo_minimum_stock], parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$, code$: 3566, description$: "Minimum stock levels"} as const satisfies SpecStaticValues<Demo_minimum_stock$print>),
    } as const satisfies MdModelClassSpec<Demo_minimum_stock$print>
    static execute$: CommandHandler$<typeof demo_minimum_stock$print> = (refs, ctx) => warehousePrint$(refs, ctx.form$, demo_print_request, trigger.demo_stock_print$, () => demo_minimum_stock$minimum)
}

export type Demo_minimum_stock$minimum = typeof demo_minimum_stock$minimum
export class demo_minimum_stock$minimum extends md_template {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3567, description$: "Minimum stock levels"} as const satisfies SpecStaticValues<Demo_minimum_stock$minimum>),
    } as const satisfies MdModelClassSpec<Demo_minimum_stock$minimum>
    static source$(): unknown {return JSON.parse(minimumTemplateSource)}
}

export type Demo_minimum_stock = typeof demo_minimum_stock
export class demo_minimum_stock extends md_document {
    static override get templates_$() { return {minimum$: demo_minimum_stock$minimum} as const }
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare warehouse$: Ref<demo_warehouse>
    declare posted$: boolean
    declare comment$: string
    declare lines$: attr_table_wrapper<demo_minimum_stock_line>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Minimum stock level", list_presentation$: "Minimum stock levels", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "minimum-stock-levels", navigation_text$: "Dated minimum stock thresholds per warehouse and SKU", code$: 3565, description$: "Minimum stock levels"} as const satisfies SpecStaticValues<Demo_minimum_stock>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, posted$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Comment"}, lines$: {role: attr_table, type: demo_minimum_stock_line, code$: 4, description$: "Items"}} as const satisfies SpecFields<Demo_minimum_stock>),
        children$: () => ([
            demo_minimum_stock$print,
            demo_minimum_stock$minimum,
        ] satisfies SpecChildren<Demo_minimum_stock>),
    } as const satisfies MdModelClassSpec<Demo_minimum_stock>
}

export type Demo_payment = typeof demo_payment
export class demo_payment extends md_document {
    declare code$: string
    declare date$: Date
    declare is_deleted$: boolean
    declare operation$: Ref<demo_payment_kind>
    declare counterparty$: Ref<demo_counterparty>
    declare amount$: number
    declare posted$: boolean
    declare comment$: string
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Payment", list_presentation$: "Payments", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$], route_path$: "payments", navigation_text$: "Customer payments, supplier payments and owner contributions", code$: 3519, description$: "Payments"} as const satisfies SpecStaticValues<Demo_payment>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_string100, description$: "Payment number"}, date$: {role: attr_standard, type: sys_data_time, description$: "Date"}, is_deleted$: {role: attr_standard, type: sys_bool, description$: "Marked for deletion"}, operation$: {role: attr_ref, type: demo_payment_kind, code$: 1, description$: "Operation"}, counterparty$: {role: attr_ref, type: demo_counterparty, code$: 2, description$: "Counterparty"}, amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Amount (USD)"}, posted$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Posted"}, comment$: {role: attr_scalar, type: sys_string, code$: 5, description$: "Comment"}} as const satisfies SpecFields<Demo_payment>),
    } as const satisfies MdModelClassSpec<Demo_payment>
}

export type Demo_feat_work_entry = typeof demo_feat_work_entry
export class demo_feat_work_entry extends md_document {
    declare code$: number
    declare date$: Date
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare kind$: Ref<demo_feat_entry_kind>
    declare lines$: attr_table_wrapper<demo_feat_work_line>
    declare target$: number
    declare total_hours$: number
    declare total_amount$: number
    declare posted$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], route_path$: "work-entries", code$: 2403, description$: "Work entry"} as const satisfies SpecStaticValues<Demo_feat_work_entry>),
        instanceFields$: () => ({code$: {role: attr_standard, type: sys_integer}, date$: {role: attr_standard, type: sys_data_time}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Recorded by"}, kind$: {role: attr_ref, type: demo_feat_entry_kind, code$: 3, description$: "Entry type"}, lines$: {role: attr_table, type: demo_feat_work_line, code$: 4, description$: "Lines"}, target$: {role: attr_scalar, type: demo_feat_decimal, code$: 5, description$: "Response target (hours)"}, total_hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 6, description$: "Total hours"}, total_amount$: {role: attr_scalar, type: demo_feat_decimal, code$: 7, description$: "Total amount"}, posted$: {role: attr_scalar, type: sys_bool, code$: 8, description$: "Posted"}} as const satisfies SpecFields<Demo_feat_work_entry>),
    } as const satisfies MdModelClassSpec<Demo_feat_work_entry>
}

export type Demo_debt_kind = typeof demo_debt_kind
export class demo_debt_kind extends md_enum {
    declare description$: string
    declare static readonly receivable$: demo_debt_kind
    declare static readonly payable$: demo_debt_kind
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3520, description$: "Settlement debt kind"} as const satisfies SpecStaticValues<Demo_debt_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_debt_kind>),
        values$: () => ({receivable$: {ref$: 1, description$: "Receivable"}, payable$: {ref$: 2, description$: "Payable"}} as const satisfies SpecValues<Demo_debt_kind>),
    } as const satisfies MdModelClassSpec<Demo_debt_kind>
}

export type Demo_payment_kind = typeof demo_payment_kind
export class demo_payment_kind extends md_enum {
    declare description$: string
    declare static readonly customer_payment$: demo_payment_kind
    declare static readonly supplier_payment$: demo_payment_kind
    declare static readonly owner_contribution$: demo_payment_kind
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3521, description$: "Payment operation"} as const satisfies SpecStaticValues<Demo_payment_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_payment_kind>),
        values$: () => ({customer_payment$: {ref$: 1, description$: "Customer payment"}, supplier_payment$: {ref$: 2, description$: "Supplier payment"}, owner_contribution$: {ref$: 3, description$: "Owner contribution"}} as const satisfies SpecValues<Demo_payment_kind>),
    } as const satisfies MdModelClassSpec<Demo_payment_kind>
}

export type Demo_stock_pack_size = typeof demo_stock_pack_size
export class demo_stock_pack_size extends md_enum {
    declare description$: string
    declare static readonly small$: demo_stock_pack_size
    declare static readonly large$: demo_stock_pack_size
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 3468, description$: "Warehouse demo pack"} as const satisfies SpecStaticValues<Demo_stock_pack_size>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_stock_pack_size>),
        values$: () => ({small$: {ref$: 1, description$: "Small pack"}, large$: {ref$: 2, description$: "Large pack"}} as const satisfies SpecValues<Demo_stock_pack_size>),
    } as const satisfies MdModelClassSpec<Demo_stock_pack_size>
}

export type View_ai_transport = typeof view_ai_transport
export class view_ai_transport extends md_enum {
    declare description$: string
    declare static readonly response$: view_ai_transport
    declare static readonly not_sent$: view_ai_transport
    declare static readonly unknown$: view_ai_transport
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [], code$: 2518, description$: "Planner transport outcome"} as const satisfies SpecStaticValues<View_ai_transport>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<View_ai_transport>),
        values$: () => ({response$: {ref$: 1, description$: "Response"}, not_sent$: {ref$: 2, description$: "Not sent"}, unknown$: {ref$: 3, description$: "Unknown"}} as const satisfies SpecValues<View_ai_transport>),
    } as const satisfies MdModelClassSpec<View_ai_transport>
}

export type Demo_feat_entry_kind = typeof demo_feat_entry_kind
export class demo_feat_entry_kind extends md_enum {
    declare description$: string
    declare static readonly allocation$: demo_feat_entry_kind
    declare static readonly work$: demo_feat_entry_kind
    declare static readonly policy$: demo_feat_entry_kind
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2401, description$: "Work entry type"} as const satisfies SpecStaticValues<Demo_feat_entry_kind>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_feat_entry_kind>),
        values$: () => ({allocation$: {ref$: 1, description$: "Allocate capacity"}, work$: {ref$: 2, description$: "Log time"}, policy$: {ref$: 3, description$: "Change service target"}} as const satisfies SpecValues<Demo_feat_entry_kind>),
    } as const satisfies MdModelClassSpec<Demo_feat_entry_kind>
}

export type Demo_request_state = typeof demo_request_state
export class demo_request_state extends md_enum {
    declare description$: string
    declare static readonly new$: demo_request_state
    declare static readonly in_progress$: demo_request_state
    declare static readonly resolved$: demo_request_state
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$, app_site.integration$], code$: 205, description$: "Request status"} as const satisfies SpecStaticValues<Demo_request_state>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_request_state>),
        values$: () => ({new$: {ref$: 1, description$: "New"}, in_progress$: {ref$: 2, description$: "In progress"}, resolved$: {ref$: 3, description$: "Resolved"}} as const satisfies SpecValues<Demo_request_state>),
    } as const satisfies MdModelClassSpec<Demo_request_state>
}

export type Demo_sku_property = typeof demo_sku_property
export class demo_sku_property extends md_characteristic_type_plan {
    declare description$: string
    declare type$: typeof sys_string | typeof sys_integer | typeof sys_bool
    declare static readonly shelf_life$: demo_sku_property
    declare static readonly origin$: demo_sku_property
    declare static readonly organic$: demo_sku_property
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$, app_site.warehouse$], route_path$: "item-properties", navigation_text$: "Runtime characteristics, typed property definitions", code$: 3449, description$: "Item properties"} as const satisfies SpecStaticValues<Demo_sku_property>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Property", included_in_representation$: true}, type$: {role: attr_standard, type: demo_sku_property_value, description$: "Value type"}} as const satisfies SpecFields<Demo_sku_property>),
        values$: () => ({shelf_life$: {ref$: 1, description$: "Shelf life (days)", type$: sys_integer}, origin$: {ref$: 2, description$: "Country of origin", type$: sys_string}, organic$: {ref$: 3, description$: "Certified organic", type$: sys_bool}} as const satisfies SpecValues<Demo_sku_property>),
    } as const satisfies MdModelClassSpec<Demo_sku_property>
}

export type Demo_accounts = typeof demo_accounts
export class demo_accounts extends md_chart_of_accounts {
    declare description$: string
    declare code$: string
    declare parent$: Ref<demo_accounts>
    declare order$: string
    declare account_type$: sys_account_type
    declare off_balance$: boolean
    declare is_deleted$: boolean
    declare static readonly cash$: demo_accounts
    declare static readonly receivable$: demo_accounts
    declare static readonly inventory$: demo_accounts
    declare static readonly payable$: demo_accounts
    declare static readonly capital$: demo_accounts
    declare static readonly sales$: demo_accounts
    declare static readonly cogs$: demo_accounts
    declare static readonly shrinkage$: demo_accounts
    declare static readonly samples$: demo_accounts
    declare static readonly supplies$: demo_accounts
    declare static readonly write_offs$: demo_accounts
    declare static readonly overage$: demo_accounts
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.finance$, sites$: [app_site.app$], auto_numbering$: false, check_unique$: true, code_mask$: "@@@@", auto_order_by_code$: true, order_length$: 100, presentation_template$: {code$: {}, description$: {prefix$: " · "}}, route_path$: "chart-of-accounts", code$: 3586, description$: "Chart of Accounts"} as const satisfies SpecStaticValues<Demo_accounts>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Account name", included_in_representation$: true}, code$: {role: attr_standard, type: demo_account_number, description$: "Account no.", included_in_representation$: true}, parent$: {role: attr_standard, type: demo_accounts}, order$: {role: attr_standard, type: sys_string100}, account_type$: {role: attr_standard, type: sys_account_type}, off_balance$: {role: attr_standard, type: sys_bool}, is_deleted$: {role: attr_standard, type: sys_bool}} as const satisfies SpecFields<Demo_accounts>),
        values$: () => ({cash$: {ref$: 1, code$: "1000", description$: "Cash – Operating account"}, receivable$: {ref$: 2, code$: "1100", description$: "Accounts receivable"}, inventory$: {ref$: 3, code$: "1200", description$: "Merchandise inventory"}, payable$: {ref$: 4, code$: "2000", description$: "Accounts payable", account_type$: sys_account_type.passive$}, capital$: {ref$: 5, code$: "3000", description$: "Owner contributions", account_type$: sys_account_type.passive$}, sales$: {ref$: 6, code$: "4000", description$: "Sales revenue", account_type$: sys_account_type.passive$}, cogs$: {ref$: 7, code$: "5000", description$: "Cost of goods sold"}, shrinkage$: {ref$: 8, code$: "6100", description$: "Inventory shrinkage"}, samples$: {ref$: 9, code$: "6200", description$: "Customer samples"}, supplies$: {ref$: 10, code$: "6300", description$: "Supplies used"}, write_offs$: {ref$: 11, code$: "6400", description$: "Other inventory write-offs"}, overage$: {ref$: 12, code$: "7000", description$: "Inventory overage", account_type$: sys_account_type.passive$}} as const satisfies SpecValues<Demo_accounts>),
    } as const satisfies MdModelClassSpec<Demo_accounts>
}

export type Demo_practice_settings = typeof demo_practice_settings
export class demo_practice_settings extends md_settings {
    declare work_hours$: number
    declare horizon_days$: number
    declare static readonly value$: demo_practice_settings
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.app$], code$: 2632, description$: "Practice settings"} as const satisfies SpecStaticValues<Demo_practice_settings>),
        instanceFields$: () => ({work_hours$: {role: attr_scalar, type: sys_integer, code$: 1, description$: "Default work hours"}, horizon_days$: {role: attr_scalar, type: sys_integer, code$: 2, description$: "Planning horizon in days"}} as const satisfies SpecFields<Demo_practice_settings>),
        values$: () => ({value$: {work_hours$: 8, horizon_days$: 14}} as const satisfies SpecValues<Demo_practice_settings>),
    } as const satisfies MdModelClassSpec<Demo_practice_settings>
}

export type Demo_feat_service_policy = typeof demo_feat_service_policy
export class demo_feat_service_policy extends md_info_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_feat_work_entry>
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare target$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], periodicity$: sys_info_register_periodicity.recorder_position$, enable_totals_slice_first$: true, enable_totals_slice_last$: true, code$: 2406, description$: "Dated service targets"} as const satisfies SpecStaticValues<Demo_feat_service_policy>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_feat_work_entry}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Person", info_register_kind$: sys_info_register_field_kind.dimension$}, target$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Response target", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_service_policy>),
    } as const satisfies MdModelClassSpec<Demo_feat_service_policy>
}

export type Demo_sku_minimum = typeof demo_sku_minimum
export class demo_sku_minimum extends md_info_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_minimum_stock>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare minimum$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$, app_site.warehouse$], periodicity$: sys_info_register_periodicity.day$, enable_totals_slice_last$: true, code$: 3484, description$: "Minimum stock by warehouse and SKU"} as const satisfies SpecStaticValues<Demo_sku_minimum>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_minimum_stock}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, minimum$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Minimum stock", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_sku_minimum>),
    } as const satisfies MdModelClassSpec<Demo_sku_minimum>
}

export type Demo_feat_tariff = typeof demo_feat_tariff
export class demo_feat_tariff extends md_independent_info_register {
    declare period$: Date
    declare warehouse$: Ref<demo_warehouse>
    declare rate$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "storage-tariffs", include_in_interface$: sys_include_in_interface.route_only$, sites$: [app_site.app$], periodicity$: sys_info_register_periodicity.day$, enable_totals_slice_first$: true, enable_totals_slice_last$: true, code$: 3492, description$: "Daily storage rates"} as const satisfies SpecStaticValues<Demo_feat_tariff>),
        instanceFields$: () => ({period$: {role: attr_standard, type: sys_timestamp, description$: "Effective day"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, rate$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 2, description$: "Rate per pallet per day", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_tariff>),
    } as const satisfies MdModelClassSpec<Demo_feat_tariff>
}

export type Demo_sku_value = typeof demo_sku_value
export class demo_sku_value extends md_independent_info_register {
    declare sku$: Ref<demo_sku>
    declare property$: Ref<demo_sku_property>
    declare value$: U<typeof demo_sku_property_value>
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "sku-property-values", include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$, app_site.warehouse$], code$: 3452, description$: "Item property values"} as const satisfies SpecStaticValues<Demo_sku_value>),
        instanceFields$: () => ({sku$: {role: attr_ref, type: demo_sku, code$: 1, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, property$: {role: attr_ref, type: demo_sku_property, code$: 2, description$: "Property", info_register_kind$: sys_info_register_field_kind.dimension$}, value$: {role: attr_scalar_ref_union, type: demo_sku_property_value, code$: 3, description$: "Value", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_sku_value>),
    } as const satisfies MdModelClassSpec<Demo_sku_value>
    static readonly characteristic_editor_$ = () => ({property$: demo_sku_value.fields_$.property$, value$: demo_sku_value.fields_$.value$})
}

export type App_web_socket = typeof app_web_socket
export class app_web_socket extends md_independent_info_register {
    declare user$: Ref<app_user>
    declare message_id$: string
    declare text$: string
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], code$: 2512, description$: "Personal notifications"} as const satisfies SpecStaticValues<App_web_socket>),
        instanceFields$: () => ({user$: {role: attr_ref, type: app_user, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$}, message_id$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$}, text$: {role: attr_scalar, type: sys_string100, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<App_web_socket>),
    } as const satisfies MdModelClassSpec<App_web_socket>
}

export type Demo_import_receipt = typeof demo_import_receipt
export class demo_import_receipt extends md_independent_info_register {
    declare user$: Ref<app_user>
    declare external_key$: string
    declare original_title$: string
    declare request$: Ref<demo_request>
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", include_in_interface$: sys_include_in_interface.no$, sites$: [], code$: 2513, description$: "External request mapping"} as const satisfies SpecStaticValues<Demo_import_receipt>),
        instanceFields$: () => ({user$: {role: attr_ref, type: app_user, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$}, external_key$: {role: attr_scalar, type: sys_string100, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$}, original_title$: {role: attr_scalar, type: sys_string100, code$: 3, info_register_kind$: sys_info_register_field_kind.resource$}, request$: {role: attr_ref, type: demo_request, code$: 4, info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_import_receipt>),
    } as const satisfies MdModelClassSpec<Demo_import_receipt>
}

export type Demo_request_permission = typeof demo_request_permission
export class demo_request_permission extends md_independent_info_register {
    declare user$: Ref<app_user>
    declare can_edit_requests$: boolean
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", include_in_interface$: sys_include_in_interface.no$, sites$: [], code$: 2086, description$: "Request permissions"} as const satisfies SpecStaticValues<Demo_request_permission>),
        instanceFields$: () => ({user$: {role: attr_ref, type: app_user, code$: 1, description$: "User", info_register_kind$: sys_info_register_field_kind.dimension$}, can_edit_requests$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "May edit own requests", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_request_permission>),
    } as const satisfies MdModelClassSpec<Demo_request_permission>
}

export type Demo_sku_stock = typeof demo_sku_stock
export class demo_sku_stock extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: RU<typeof demo_stock_recorder>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare line_no$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "stock-movements", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, sites$: [app_site.app$, app_site.warehouse$], navigation_text$: "Accumulation register ledger, recorder drill-down", code$: 3457, description$: "Stock movements"} as const satisfies SpecStaticValues<Demo_sku_stock>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_stock_recorder, description$: "Document"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 3, description$: "Quantity", info_register_kind$: sys_info_register_field_kind.resource$}, line_no$: {role: attr_scalar, type: sys_integer, code$: 4, description$: "Line"}} as const satisfies SpecFields<Demo_sku_stock>),
    } as const satisfies MdModelClassSpec<Demo_sku_stock>
}

export type Demo_sku_cost = typeof demo_sku_cost
export class demo_sku_cost extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: RU<typeof demo_stock_recorder>
    declare cost$: number
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare line_no$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], code$: 3522, description$: "Inventory cost movements"} as const satisfies SpecStaticValues<Demo_sku_cost>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean, description$: "Inbound"}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_stock_recorder, description$: "Document"}, cost$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Cost (USD)", info_register_kind$: sys_info_register_field_kind.resource$}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 2, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, line_no$: {role: attr_scalar, type: sys_integer, code$: 4, description$: "Line"}} as const satisfies SpecFields<Demo_sku_cost>),
        static$: () => ({default_hidden_list_fields_$: () => [demo_sku_cost.fields_$.active$, demo_sku_cost.fields_$.rn$, demo_sku_cost.fields_$.period$, demo_sku_cost.fields_$.recorder$, demo_sku_cost.fields_$.line_no$]} as const satisfies SpecStatic<Demo_sku_cost>)
    } as const satisfies MdModelClassSpec<Demo_sku_cost>
}

export type Demo_settlement = typeof demo_settlement
export class demo_settlement extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: RU<typeof demo_settlement_recorder>
    declare counterparty$: Ref<demo_counterparty>
    declare debt_kind$: Ref<demo_debt_kind>
    declare amount$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], code$: 3523, description$: "Counterparty settlement movements"} as const satisfies SpecStaticValues<Demo_settlement>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_settlement_recorder, description$: "Document"}, counterparty$: {role: attr_ref, type: demo_counterparty, code$: 1, description$: "Counterparty", info_register_kind$: sys_info_register_field_kind.dimension$}, debt_kind$: {role: attr_ref, type: demo_debt_kind, code$: 2, description$: "Debt kind", info_register_kind$: sys_info_register_field_kind.dimension$}, amount$: {role: attr_scalar, type: demo_money, code$: 3, description$: "Amount (USD)", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_settlement>),
    } as const satisfies MdModelClassSpec<Demo_settlement>
}

export type Demo_feat_capacity = typeof demo_feat_capacity
export class demo_feat_capacity extends md_accumulation_register {
    declare is_debit$: boolean
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_feat_work_entry>
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare hours$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], code$: 2404, description$: "Capacity movements"} as const satisfies SpecStaticValues<Demo_feat_capacity>),
        instanceFields$: () => ({is_debit$: {role: attr_standard, type: md_boolean}, active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_feat_work_entry}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Person", info_register_kind$: sys_info_register_field_kind.dimension$}, hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 3, description$: "Hours", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_capacity>),
    } as const satisfies MdModelClassSpec<Demo_feat_capacity>
}

export type Demo_sales = typeof demo_sales
export class demo_sales extends md_turnover_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_sales_invoice>
    declare customer$: Ref<demo_counterparty>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare revenue$: number
    declare cost$: number
    declare line_no$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], code$: 3524, description$: "Sales and cost of goods sold"} as const satisfies SpecStaticValues<Demo_sales>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_sales_invoice, description$: "Invoice"}, customer$: {role: attr_ref, type: demo_counterparty, code$: 1, description$: "Customer", info_register_kind$: sys_info_register_field_kind.dimension$}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 4, description$: "Quantity", info_register_kind$: sys_info_register_field_kind.resource$}, revenue$: {role: attr_scalar, type: demo_money, code$: 5, description$: "Revenue (USD)", info_register_kind$: sys_info_register_field_kind.resource$}, cost$: {role: attr_scalar, type: demo_money, code$: 6, description$: "COGS (USD)", info_register_kind$: sys_info_register_field_kind.resource$}, line_no$: {role: attr_scalar, type: sys_integer, code$: 7, description$: "Line"}} as const satisfies SpecFields<Demo_sales>),
        static$: () => ({default_hidden_list_fields_$: () => [demo_sales.fields_$.active$, demo_sales.fields_$.rn$]} as const satisfies SpecStatic<Demo_sales>)
    } as const satisfies MdModelClassSpec<Demo_sales>
}

export type Demo_expenses = typeof demo_expenses
export class demo_expenses extends md_turnover_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: RU<typeof demo_expenses_recorder>
    declare category$: Ref<demo_expense_category>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare quantity$: number
    declare amount$: number
    declare line_no$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], code$: 3525, description$: "Operating expenses"} as const satisfies SpecStaticValues<Demo_expenses>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_expenses_recorder, description$: "Document"}, category$: {role: attr_ref, type: demo_expense_category, code$: 1, description$: "Expense category", info_register_kind$: sys_info_register_field_kind.dimension$}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, quantity$: {role: attr_scalar, type: demo_stock_quantity, code$: 4, description$: "Quantity", info_register_kind$: sys_info_register_field_kind.resource$}, amount$: {role: attr_scalar, type: demo_money, code$: 5, description$: "Amount (USD)", info_register_kind$: sys_info_register_field_kind.resource$}, line_no$: {role: attr_scalar, type: sys_integer, code$: 6, description$: "Line"}} as const satisfies SpecFields<Demo_expenses>),
    } as const satisfies MdModelClassSpec<Demo_expenses>
}

export type Demo_feat_time = typeof demo_feat_time
export class demo_feat_time extends md_turnover_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare recorder$: Ref<demo_feat_work_entry>
    declare warehouse$: Ref<demo_warehouse>
    declare author$: Ref<app_user>
    declare sku$: Ref<demo_sku>
    declare hours$: number
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], code$: 2405, description$: "Time movements"} as const satisfies SpecStaticValues<Demo_feat_time>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: demo_feat_work_entry}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse", info_register_kind$: sys_info_register_field_kind.dimension$}, author$: {role: attr_ref, type: app_user, code$: 2, description$: "Person", info_register_kind$: sys_info_register_field_kind.dimension$}, sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "SKU", info_register_kind$: sys_info_register_field_kind.dimension$}, hours$: {role: attr_scalar, type: demo_feat_decimal, code$: 4, description$: "Worked hours", info_register_kind$: sys_info_register_field_kind.resource$}} as const satisfies SpecFields<Demo_feat_time>),
    } as const satisfies MdModelClassSpec<Demo_feat_time>
}

export type Demo_ledger = typeof demo_ledger
export class demo_ledger extends md_accounting_register {
    declare active$: boolean
    declare rn$: number
    declare period$: Date
    declare account_dr$: Ref<demo_accounts>
    declare account_cr$: Ref<demo_accounts>
    declare recorder$: RU<typeof demo_ledger_recorder>
    declare warehouse_dr$: Ref<demo_warehouse>
    declare warehouse_cr$: Ref<demo_warehouse>
    declare counterparty$: Ref<demo_counterparty>
    declare amount$: number
    declare document_no$: string
    declare memo$: string
    static spec_$: any = {
        staticFieldValues$: () => ({route_path$: "-", sites$: [app_site.app$], chart_of_accounts$: demo_accounts, correspondence$: true, code$: 3587, description$: "Journal entries"} as const satisfies SpecStaticValues<Demo_ledger>),
        instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer}, period$: {role: attr_standard, type: sys_timestamp}, account_dr$: {role: attr_standard, type: demo_accounts, description$: "Debit account"}, account_cr$: {role: attr_standard, type: demo_accounts, description$: "Credit account"}, recorder$: {role: attr_standard, type: demo_ledger_recorder, description$: "Source document"}, warehouse_dr$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Debit warehouse"}, warehouse_cr$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Credit warehouse"}, counterparty$: {role: attr_ref, type: demo_counterparty, code$: 3, description$: "Counterparty"}, amount$: {role: attr_register_resource, type: demo_money, code$: 4, description$: "Amount (USD)"}, document_no$: {role: attr_scalar, type: sys_string100, code$: 5, description$: "Document number"}, memo$: {role: attr_scalar, type: sys_string100, code$: 6, description$: "Memo"}} as const satisfies SpecFields<Demo_ledger>),
        static$: () => ({
            accounting_binding_$: () => ({
                dimensions$: [
                    {name$: "warehouse$", balance$: false, dr$: demo_ledger.fields_$!.warehouse_dr$, cr$: demo_ledger.fields_$!.warehouse_cr$},
                    {name$: "counterparty$", balance$: true, field$: demo_ledger.fields_$!.counterparty$},
                ],
                resources$: [{name$: "amount$", balance$: true, field$: demo_ledger.fields_$!.amount$}],
            }),
        } as const satisfies SpecStatic<Demo_ledger>)
    } as const satisfies MdModelClassSpec<Demo_ledger>
}
/*MD>>*/
