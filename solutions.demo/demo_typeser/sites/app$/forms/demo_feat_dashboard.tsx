import {attr_dynamic_view, attr_scalar, md_form, sys_include_in_interface, sys_integer, sys_string} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_purchase_receipt, demo_subsystems, demo_warehouse, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_list_key_type} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_field, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages} from "typeser/ui-items";
import type {Ref} from "typeser/ref";
import {ui_enum_row_actions_show_type, ui_enum_table_representation} from "typeser/ui-enums";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import {recordView$} from "../../../shared-ui/record-view";
import styles from "../../../shared-ui/feature-list.module.css";

import {isReadOnlySession$} from "../../../shared-ui/commerce-format";
import {TypeCapability, typeAllows$} from "src/platform/runtime/live-capabilities";

// auto code here:
/*<<MD*/
function rows$() {
    return {
        ref$: "00000000-0000-0000-0000-00010a3cffec",
        custom_query$: true,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}],
        fields$: [{field$: {field$: keyNames$.warehouse$ as "warehouse$", source_type$: demo_warehouse, source_field$: keyNames$.ref$ as "ref$"}}, {field$: {field$: keyNames$.count$ as "count$", value_role$: attr_scalar, value_type$: sys_integer}}],
        data_parameters$: [],
        settings$: [],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT p.ref$ AS warehouse$, count(i.ref$)::sys_integer AS count$
FROM demo_warehouse AS p LEFT JOIN demo_purchase_receipt AS i ON i.warehouse$ = p.ref$
WHERE NOT p.is_group$
GROUP BY p.ref$`
        }:undefined,
    } as const
}

function windows_rows$() {
    return {
        ref$: "00000000-0000-0000-0000-00020a3cffec",
        custom_query$: true,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}],
        fields$: [{field$: {field$: keyNames$.ordinal$ as "ordinal$", value_role$: attr_scalar, value_type$: sys_integer}}, {field$: {field$: keyNames$.label$ as "label$", value_role$: attr_scalar, value_type$: sys_string}}],
        data_parameters$: [],
        settings$: [],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT n::sys_integer AS ordinal$, ('Practice ticket ' || n)::sys_string AS label$
FROM generate_series(1, 10000) AS series(n)`
        }:undefined,
    } as const
}

function keys_rows$() {
    return {
        ref$: "00000000-0000-0000-0000-00030a3cffec",
        custom_query$: true,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.bucket$ as "bucket$", value_role$: attr_scalar, value_type$: sys_integer}}, {field$: {field$: keyNames$.ordinal$ as "ordinal$", value_role$: attr_scalar, value_type$: sys_integer}}, {field$: {field$: keyNames$.label$ as "label$", value_role$: attr_scalar, value_type$: sys_string}}],
        data_parameters$: [],
        settings$: [],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT b::sys_integer AS bucket$, n::sys_integer AS ordinal$, ('Item ' || n)::sys_string AS label$
FROM generate_series(1, 3) AS buckets(b) CROSS JOIN generate_series(1, 150) AS items(n)`
        }:undefined,
    } as const
}

export type Form = typeof demo_feat_dashboard
export class demo_feat_dashboard extends md_form {
    declare rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof rows$>>>
    declare windows_rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof windows_rows$>>>
    declare keys_rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof keys_rows$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-dashboard", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.views$, navigation_text$: "Virtual windows, master-detail, composite row keys, 10,000 rows", code$: 2620, description$: "Dynamic lists & 10k paging"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({rows$: {role: attr_dynamic_view, type: rows$, code$: 1, description$: "Rows"}, windows_rows$: {role: attr_dynamic_view, type: windows_rows$, code$: 2, description$: "Rows"}, keys_rows$: {role: attr_dynamic_view, type: keys_rows$, code$: 3, description$: "Rows"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {DashboardTab$, WindowsTab$, KeysTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_dashboard.tsx",
            proves$: "Keep a document journal in sync with the selected warehouse while large result sets are fetched in windows.",
            steps$: [
                "Select North, then South on **Master and detail** and compare the documents.",
                "Open **10,000 rows**, sort by Number and search for **Practice ticket 9998**.",
            ],
            excerpt$: "dashboard",
            contract$: "The server applies the selected warehouse before paging. Composite keys keep a selected row identifiable after a refresh.",
        })}
        <ShowcasePages$>
            <DashboardTab$ title$="Master and detail">{DashboardPage$(form$)}</DashboardTab$>
            <WindowsTab$ title$="10,000 rows">{WindowsPage$(form$)}</WindowsTab$>
            <KeysTab$ title$="Composite keys">{KeysPage$(form$)}</KeysTab$>
        </ShowcasePages$>
    </Form$>
}

function DashboardPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$} = form$
    const {Guide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Grid$} = createMaterializedItems_$(sys_ui_f_dynamic_view<md_dynamic_view<DynamicViewResultRow<ReturnType<typeof rows$>>>>)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {RefreshTotals$} = createMaterializedItems_$(sys_ui_f_button)
    const {WarehouseColumn$, CountColumn$} = createMaterializedItems_$(sys_ui_f_field)
    const {Documents$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
    const bind$ = () => {
        const warehouse$ = demo_warehouse.getRef$(Grid$.current_data$?.warehouse$?.ref_guid_$)
        Documents$.data_path$ = recordView$(demo_purchase_receipt, {field$: demo_purchase_receipt.fields_$.warehouse$, ref$: warehouse$})
        if (Documents$.source_$) void Documents$.refresh_$()
    }
    bind$()
    form$.use$(Grid$.path$.current_row$)(bind$)
    const editable$ = !isReadOnlySession$(form$) && typeAllows$(form$, {type$: demo_purchase_receipt.code$, mask$: TypeCapability.edit})
    return <><Guide$ markdown$ title$={editable$
        ? "Select North or South and compare its count with the list. Open an editable receipt, save a change and refresh the totals."
        : "Select North, then South. Compare the document counts and open a receipt to check its warehouse. [Run Warehouse locally](https://github.com/tspoh/TypeSer/blob/main/docs/getting-started.md) to edit receipts."} class_name$={styles.exercise}/>
        <Grid$ data_path$={form$.path_$.rows$} automatic_object_commands$={false} class_name$={styles.totals} read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}><Commands$ auto_fill$={false} command_source$={Grid$}><RefreshTotals$ standard_command_key$={keyNames$.refresh$} command_source$={Grid$}/></Commands$>
            <WarehouseColumn$ data_path$={Grid$.rowPath_$.warehouse$} title$="Warehouse"/>
            <CountColumn$ data_path$={Grid$.rowPath_$.count$} title$="Documents"/>
        </Grid$>
        <Documents$ representation$={ui_enum_table_representation.list$} class_name$={styles.records} read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}/>

    </>
}

function WindowsPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$} = form$
    const {WindowsGuide$, ShowroomOrders$} = createMaterializedItems_$(Decoration)
    const {WindowsGrid$} = createMaterializedItems_$(sys_ui_f_dynamic_view<md_dynamic_view<DynamicViewResultRow<ReturnType<typeof windows_rows$>>>>)
    const {WindowsCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {RefreshWindows$} = createMaterializedItems_$(sys_ui_f_button)
    const {OrdinalColumn$, LabelColumn$} = createMaterializedItems_$(sys_ui_f_field)
    return <><WindowsGuide$ title$="Scroll through 10,000 SQL-generated rows. Sort by Number. Choose Ticket as the search column, enter Practice ticket 9998, then clear the search to restore the list." class_name$={styles.exercise}/>
        <ShowroomOrders$ title$="Explore demo orders in Showroom ↗"
            link$="https://okhin.typeser.com/show-ai-workspace?reading_pause_ms=0&tour=ai&play=paused" target$="_blank" rel$="noopener"/>
        <WindowsGrid$ data_path$={form$.path_$.windows_rows$} automatic_object_commands$={false} class_name$={styles.records} read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}><WindowsCommands$ auto_fill$={false} command_source$={WindowsGrid$}><RefreshWindows$ standard_command_key$={keyNames$.refresh$} command_source$={WindowsGrid$}/></WindowsCommands$>
            <OrdinalColumn$ data_path$={WindowsGrid$.rowPath_$.ordinal$} title$="Number"/>
            <LabelColumn$ data_path$={WindowsGrid$.rowPath_$.label$} title$="Ticket"/>
        </WindowsGrid$>

    </>
}

function KeysPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$} = form$
    const {KeysGuide$} = createMaterializedItems_$(Decoration)
    const {KeysGrid$} = createMaterializedItems_$(sys_ui_f_dynamic_view<md_dynamic_view<DynamicViewResultRow<ReturnType<typeof keys_rows$>>>>)
    const {KeysCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {RefreshKeys$} = createMaterializedItems_$(sys_ui_f_button)
    const {BucketColumn$, KeysOrdinalColumn$, KeysLabelColumn$} = createMaterializedItems_$(sys_ui_f_field)
    return <><KeysGuide$ title$="Sort by label, select Item 42 in one bucket, and refresh. Three rows share that label. Bucket and ordinal together identify the selected row." class_name$={styles.exercise}/>
        <KeysGrid$ data_path$={form$.path_$.keys_rows$} automatic_object_commands$={false} class_name$={styles.records} read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}><KeysCommands$ auto_fill$={false} command_source$={KeysGrid$}><RefreshKeys$ standard_command_key$={keyNames$.refresh$} command_source$={KeysGrid$}/></KeysCommands$>
            <BucketColumn$ data_path$={KeysGrid$.rowPath_$.bucket$} title$="Bucket"/>
            <KeysOrdinalColumn$ data_path$={KeysGrid$.rowPath_$.ordinal$} title$="Number"/>
            <KeysLabelColumn$ data_path$={KeysGrid$.rowPath_$.label$} title$="Label"/>
        </KeysGrid$>

    </>
}
