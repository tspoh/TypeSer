import {attr_dynamic_view, attr_ref, attr_scalar, attr_unknown, md_form, sys_bool, sys_include_in_interface, sys_integer, sys_register_boundary, sys_timestamp} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {isEmptyRef$} from "typeser/ref";
import {demo_expense_category, demo_expenses, demo_money, demo_sku, demo_stock_quantity, demo_subsystems, demo_uom, demo_warehouse, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration, formattedString$} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_period, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_fixing_in_table, ui_enum_row_actions_show_type} from "typeser/ui-enums";
import {formatStandardPeriod$, resolveStandardPeriod$, sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import {formatQty$, formatUnitLabel$, formatUsd$, setRegisterBoundary$, reportDayEnd$} from "../../../shared-ui/commerce-format";
import {reportFilterLabel$, initialReportPeriod$, parseReportPeriodParam$, readUrlSearchParams$, RefDrillLink$, resolveSkuFromParam$, resolveSkuOrEmpty$, resolveWarehouseFromParam$, resolveWarehouseOrEmpty$, shareReportQuery$, encodePeriodQuery$, reportGuid$, subscribeRouteSearchParams$} from "../../../shared-ui/report-helpers";
import {printViewCommand$, rowCount$, showTotals$} from "../../../shared-ui/printing/view-report";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
function summary$() {
    return {
        ref$: "00000000-0000-0000-0000-00050dceffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}, {path$: [3]}],
        fields$: [{field$: {field$: keyNames$.category$ as "category$", title$: "Expense category", value_role$: attr_ref, value_type$: demo_expense_category}}, {field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", value_role$: attr_ref, value_type$: demo_warehouse}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", value_role$: attr_ref, value_type$: demo_sku}}, {field$: {field$: keyNames$.uom$ as "uom$", title$: "Unit", source_type$: demo_sku}}, {field$: {field$: keyNames$.quantity$ as "quantity$", title$: "Quantity", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.amount$ as "amount$", title$: "Amount (USD)", value_role$: attr_scalar, value_type$: demo_money}}],
        settings$: [],
        data_parameters$: [{name$: "begin", value_type$: sys_register_boundary}, {name$: "end", value_type$: sys_register_boundary}, {name$: "all_categories", value_type$: sys_bool}, {name$: "category", value_type$: demo_expense_category}, {name$: "all_warehouses", value_type$: sys_bool}, {name$: "warehouse", value_type$: demo_warehouse}, {name$: "all_skus", value_type$: sys_bool}, {name$: "sku", value_type$: demo_sku}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT t.category$, t.warehouse$, t.sku$, s.uom$, t.quantity$, t.amount$
FROM demo_expenses.Turnovers(&begin, &end) AS t
JOIN demo_sku AS s ON s.ref$ = t.sku$
WHERE (&all_categories OR t.category$ = &category)
  AND (&all_warehouses OR t.warehouse$ = &warehouse)
  AND (&all_skus OR t.sku$ = &sku)`
        }:undefined,
    } as const
}

function details$() {
    return {
        ref$: "00000000-0000-0000-0000-00060dceffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.sql$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.recorder$ as "recorder$", title$: "Document", source_type$: demo_expenses}}, {field$: {field$: keyNames$.rn$ as "rn$", title$: "Row", source_type$: demo_expenses}}, {field$: {field$: keyNames$.period$ as "period$", title$: "Date", source_type$: demo_expenses}}, {field$: {field$: keyNames$.line_no$ as "line_no$", title$: "Line", source_type$: demo_expenses}}, {field$: {field$: keyNames$.category$ as "category$", title$: "Expense category", source_type$: demo_expenses}}, {field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", source_type$: demo_expenses}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", source_type$: demo_expenses}}, {field$: {field$: keyNames$.uom$ as "uom$", title$: "Unit", source_type$: demo_sku}}, {field$: {field$: keyNames$.quantity$ as "quantity$", title$: "Quantity", source_type$: demo_expenses}}, {field$: {field$: keyNames$.amount$ as "amount$", title$: "Amount (USD)", source_type$: demo_expenses}}],
        settings$: [],
        data_parameters$: [{name$: "has_begin", value_type$: sys_bool}, {name$: "begin_ts", value_type$: sys_timestamp}, {name$: "has_end", value_type$: sys_bool}, {name$: "end_ts", value_type$: sys_timestamp}, {name$: "all_categories", value_type$: sys_bool}, {name$: "category", value_type$: demo_expense_category}, {name$: "all_warehouses", value_type$: sys_bool}, {name$: "warehouse", value_type$: demo_warehouse}, {name$: "all_skus", value_type$: sys_bool}, {name$: "sku", value_type$: demo_sku}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT r.recorder$, r.rn$, r.period$, r.line_no$, r.category$, r.warehouse$, r.sku$, s.uom$, r.quantity$, r.amount$
FROM demo_expenses AS r
JOIN demo_sku AS s ON s.ref$ = r.sku$
WHERE r.active$
  AND (NOT coalesce(($2::jsonb ->> 'has_begin')::boolean, false) OR r.period$ >= (($2::jsonb ->> 'begin_ts')::sys_timestamp))
  AND (NOT coalesce(($2::jsonb ->> 'has_end')::boolean, false) OR r.period$ <= (($2::jsonb ->> 'end_ts')::sys_timestamp))
  AND (coalesce(($2::jsonb ->> 'all_categories')::boolean, true) OR r.category$ = (($2::jsonb ->> 'category')::demo_expense_category$_ref))
  AND (coalesce(($2::jsonb ->> 'all_warehouses')::boolean, true) OR r.warehouse$ = (($2::jsonb ->> 'warehouse')::demo_warehouse$_ref))
  AND (coalesce(($2::jsonb ->> 'all_skus')::boolean, true) OR r.sku$ = (($2::jsonb ->> 'sku')::demo_sku$_ref))`
        }:undefined,
    } as const
}

export type Form = typeof demo_expenses_by_category
export class demo_expenses_by_category extends md_form {
    declare period$: unknown
    declare category$: Ref<demo_expense_category>
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare summary$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof summary$>>>
    declare details$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof details$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "expenses-by-category", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.finance$, navigation_text$: "Stock write-off and inventory shortage expenses grouped by category with document drill-down", code$: 3534, description$: "Expenses by category"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({period$: {role: attr_unknown, type: null, code$: 1, description$: "Period"}, category$: {role: attr_ref, type: demo_expense_category, code$: 2, description$: "Expense category"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 3, description$: "Warehouse"}, sku$: {role: attr_ref, type: demo_sku, code$: 4, description$: "SKU"}, summary$: {role: attr_dynamic_view, type: summary$, main_field$: true, code$: 5, description$: "Summary"}, details$: {role: attr_dynamic_view, type: details$, code$: 6, description$: "By document"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Controls$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(Pages$)
    const {SummaryTab$, DetailsTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Period$} = createMaterializedItems_$(sys_ui_f_field_period)
    const {Category$, Warehouse$, Sku$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Bounds$, Totals$, DetailTotals$} = createMaterializedItems_$(Decoration)
    const {Summary$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.summary$>)
    const {Details$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.details$>)
    const {Print$, PrintDetails$} = createMaterializedItems_$(sys_ui_f_button)
    const {SumBar$, DetBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {
        Cat$, Wh$, SkuCol$, Qty$, Uom$, Amt$,
        DetDate$, DetDoc$, DetLine$, DetCat$, DetWh$, DetSku$, DetQty$, DetUom$, DetAmt$,
    } = createMaterializedItems_$(sys_ui_f_field)

    form$.period$ = initialReportPeriod$(true, form$)
    const initParams$ = readUrlSearchParams$(form$)
    const initialId$ = reportGuid$(initParams$, "category")
    if (initialId$) form$.category$ = demo_expense_category.getRef$(initialId$)
    const initWh$ = resolveWarehouseFromParam$(demo_warehouse, initParams$?.get("warehouse") ?? null)
    if (initWh$) form$.warehouse$ = initWh$
    const initSku$ = resolveSkuFromParam$(demo_sku, initParams$?.get("sku") ?? null)
    if (initSku$) form$.sku$ = initSku$

    const label$ = (count$: number, [amount$]: readonly number[]) =>
        rowCount$(count$, "line") + " · Total expenses: " + formatUsd$(amount$)
    const exportSummary$ = Summary$.bind_report_$(() => [Summary$.rowPath_$.amount$],
        showTotals$(Totals$, label$))
    const exportDetails$ = Details$.bind_report_$(() => [Details$.rowPath_$.amount$],
        showTotals$(DetailTotals$, label$))
    const caption$ = () => {
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        return formatStandardPeriod$(current$, undefined, "All time") + reportFilterLabel$("Expense category", form$.category$) +
            reportFilterLabel$("Warehouse", form$.warehouse$) + reportFilterLabel$("SKU", form$.sku$)
    }

    const setPreset$ = (variant$: sys_standard_period_variant, anchor$?: string) => {
        form$.period$ = sys_standard_period.adjust_value$({variant$, anchor_date$: anchor$ ? new Date(anchor$) : null})
    }

    const applyParams$ = (refresh$: boolean) => {
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        const {start_date$, end_date$} = resolveStandardPeriod$(current$)
        shareReportQuery$(form$, encodePeriodQuery$(current$, form$.warehouse$), {sku: form$.sku$, category: form$.category$})
        const hasCat$ = !isEmptyRef$(form$.category$)
        const hasWh$ = !isEmptyRef$(form$.warehouse$)
        const hasSku$ = !isEmptyRef$(form$.sku$)

        setRegisterBoundary$(form$.summary$, "begin", start_date$, false)
        setRegisterBoundary$(form$.summary$, "end", end_date$, true)
        form$.summary$.set_parameter$("all_categories", !hasCat$)
        form$.summary$.set_parameter$("category", form$.category$)
        form$.summary$.set_parameter$("all_warehouses", !hasWh$)
        form$.summary$.set_parameter$("warehouse", form$.warehouse$)
        form$.summary$.set_parameter$("all_skus", !hasSku$)
        form$.summary$.set_parameter$("sku", form$.sku$)

        form$.details$.set_parameter$("has_begin", !!start_date$)
        form$.details$.set_parameter$("begin_ts", start_date$ ?? new Date("1970-01-01T00:00:00.000Z"))
        form$.details$.set_parameter$("has_end", !!end_date$)
        form$.details$.set_parameter$("end_ts", end_date$ ? reportDayEnd$(end_date$) : new Date("2099-12-31T23:59:59.999Z"))
        form$.details$.set_parameter$("all_categories", !hasCat$)
        form$.details$.set_parameter$("category", form$.category$)
        form$.details$.set_parameter$("all_warehouses", !hasWh$)
        form$.details$.set_parameter$("warehouse", form$.warehouse$)
        form$.details$.set_parameter$("all_skus", !hasSku$)
        form$.details$.set_parameter$("sku", form$.sku$)

        Bounds$.formatted_title$ = formattedString$(
            "Period: ",
            {text$: formatStandardPeriod$(current$, undefined, "All time"), font$: {bold$: true}},
            " · Jump to ",
            {text$: "January 2025", link$: "#jan-2025", onClick$: () => setPreset$(sys_standard_period_variant.this_month$, "2025-01-15T00:00:00.000Z")},
            " · ",
            {text$: "Q1 2025", link$: "#q1-2025", onClick$: () => setPreset$(sys_standard_period_variant.this_quarter$, "2025-01-15T00:00:00.000Z")},
            " · ",
            {text$: "All time", link$: "#all", onClick$: () => setPreset$(sys_standard_period_variant.custom$)},
        )
            if (refresh$) {
            if (Summary$.source_$) void Summary$.refresh_$()
            if (Details$.source_$) void Details$.refresh_$()
        }
    }

    applyParams$(false)
    use$(path_$.period$, path_$.category$, path_$.warehouse$, path_$.sku$)(() => applyParams$(true))
    subscribeRouteSearchParams$(form$, params$ => {
        const nextPeriod$ = parseReportPeriodParam$(params$)
        if (nextPeriod$) form$.period$ = nextPeriod$
        const id$ = reportGuid$(params$, "category")
        form$.category$ = id$ ? demo_expense_category.getRef$(id$) : demo_expense_category.empty_value_$ as unknown as typeof form$.category$
        form$.warehouse$ = resolveWarehouseOrEmpty$(demo_warehouse, params$.get("warehouse"))
        form$.sku$ = resolveSkuOrEmpty$(demo_sku, params$.get("sku"))
    })

    return <Form$ title$="Expenses by category" auto_title$={false}>
        <Controls$ class_name$={styles.related} group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <Period$ empty_caption$="All time" title$="Period" data_path$={path_$.period$}/>
            <Category$ title$="Expense category" data_path$={path_$.category$}/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$}/>
            <Sku$ title$="SKU" data_path$={path_$.sku$}/>
        </Controls$>
        <Bounds$ class_name$={styles.observation} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <Pages$ vertical_stretch$ horizontal_stretch$>
            <SummaryTab$ title$="Summary" vertical_stretch$ horizontal_stretch$>
                <Totals$ class_name$={styles.observation}/>
                <Summary$ data_path$={path_$.summary$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
                    <SumBar$ auto_fill$ command_source$={Summary$}>
                        <Print$ command$={printViewCommand$(form$, "Expenses by category", caption$, exportSummary$)}/>
                    </SumBar$>
                    <Cat$ title$="Expense category" data_path$={Summary$.rowPath_$.category$} width$={24} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <Wh$ title$="Warehouse" data_path$={Summary$.rowPath_$.warehouse$} width$={18}/>
                    <SkuCol$ title$="SKU" data_path$={Summary$.rowPath_$.sku$} width$={22} horizontal_stretch$/>
                    <Qty$ title$="Quantity" data_path$={Summary$.rowPath_$.quantity$} width$={12} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.quantity$)[0])}/>
                    <Uom$ title$="Unit" data_path$={Summary$.rowPath_$.uom$} width$={10}
                        custom_table_cell$={(use$, row$) => { const [u$, q$] = use$(row$.uom$, row$.quantity$); return formatUnitLabel$(u$, q$ ?? 2) }}/>
                    <Amt$ title$="Amount (USD)" data_path$={Summary$.rowPath_$.amount$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.right$}
                        custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.amount$)[0])}/>
                </Summary$>
            </SummaryTab$>
            <DetailsTab$ title$="By document" vertical_stretch$ horizontal_stretch$>
                <DetailTotals$ class_name$={styles.observation}/>
                <Details$ data_path$={path_$.details$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
                    <DetBar$ auto_fill$ command_source$={Details$}>
                        <PrintDetails$ command$={printViewCommand$(form$, "Expenses by category" + " by document", caption$, exportDetails$)}/>
                    </DetBar$>
                    <DetDate$ title$="Date" data_path$={Details$.rowPath_$.period$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <DetDoc$ title$="Document" data_path$={Details$.rowPath_$.recorder$} width$={20}
                        custom_table_cell$={(use$, row$) => <RefDrillLink$ form$={form$} refValue$={use$(row$.recorder$)[0]}/>}/>
                    <DetLine$ title$="Line" data_path$={Details$.rowPath_$.line_no$} width$={8}/>
                    <DetCat$ title$="Expense category" data_path$={Details$.rowPath_$.category$} width$={22}/>
                    <DetWh$ title$="Warehouse" data_path$={Details$.rowPath_$.warehouse$} width$={16}/>
                    <DetSku$ title$="SKU" data_path$={Details$.rowPath_$.sku$} width$={20} horizontal_stretch$/>
                    <DetQty$ title$="Quantity" data_path$={Details$.rowPath_$.quantity$} width$={11} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.quantity$)[0])}/>
                    <DetUom$ title$="Unit" data_path$={Details$.rowPath_$.uom$} width$={9}
                        custom_table_cell$={(use$, row$) => { const [u$, q$] = use$(row$.uom$, row$.quantity$); return formatUnitLabel$(u$, q$ ?? 2) }}/>
                    <DetAmt$ title$="Amount (USD)" data_path$={Details$.rowPath_$.amount$} width$={15} fixing_in_table$={ui_enum_fixing_in_table.right$}
                        custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.amount$)[0])}/>
                </Details$>
            </DetailsTab$>
        </Pages$>
    </Form$>
}
