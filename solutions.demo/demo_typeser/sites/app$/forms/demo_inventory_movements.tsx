import {attr_dynamic_view, attr_ref, attr_scalar, attr_unknown, md_form, sys_bool, sys_include_in_interface, sys_integer, sys_register_boundary, sys_string100, sys_timestamp} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {isEmptyRef$} from "typeser/ref";
import {demo_money, demo_sku, demo_sku_cost, demo_sku_stock, demo_stock_quantity, demo_subsystems, demo_uom, demo_warehouse, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration, formattedString$} from "typeser/ui/decoration";
import {sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_period, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_fixing_in_table, ui_enum_row_actions_show_type} from "typeser/ui-enums";
import {formatStandardPeriod$, resolveStandardPeriod$, sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import {formatQty$, formatUnitLabel$, formatUsd$, setRegisterBoundary$, reportDayEnd$} from "../../../shared-ui/commerce-format";
import {initialReportPeriod$, parseReportPeriodParam$, readUrlSearchParams$, RefDrillLink$, resolveSkuFromParam$, resolveSkuOrEmpty$, resolveWarehouseFromParam$, resolveWarehouseOrEmpty$, shareReportQuery$, encodePeriodQuery$, subscribeRouteSearchParams$} from "../../../shared-ui/report-helpers";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
function summary$() {
    return {
        ref$: "00000000-0000-0000-0000-00040dc8ffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", value_role$: attr_ref, value_type$: demo_warehouse}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", value_role$: attr_ref, value_type$: demo_sku}}, {field$: {field$: keyNames$.uom$ as "uom$", title$: "Unit", source_type$: demo_sku}}, {field$: {field$: keyNames$.qty_open$ as "qty_open$", title$: "Opening qty", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.qty_in$ as "qty_in$", title$: "Receipt qty", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.qty_out$ as "qty_out$", title$: "Expense qty", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.qty_close$ as "qty_close$", title$: "Closing qty", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.cost_open$ as "cost_open$", title$: "Opening cost", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.cost_in$ as "cost_in$", title$: "Receipt cost", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.cost_out$ as "cost_out$", title$: "Expense cost", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.cost_close$ as "cost_close$", title$: "Closing cost", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.avg_close$ as "avg_close$", title$: "Closing avg", value_role$: attr_scalar, value_type$: demo_money}}],
        settings$: [],
        data_parameters$: [{name$: "begin", value_type$: sys_register_boundary}, {name$: "end", value_type$: sys_register_boundary}, {name$: "all_warehouses", value_type$: sys_bool}, {name$: "warehouse", value_type$: demo_warehouse}, {name$: "all_skus", value_type$: sys_bool}, {name$: "sku", value_type$: demo_sku}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT q.warehouse$, q.sku$, s.uom$,
       q.quantity_opening_balance$ AS qty_open$,
       q.quantity_receipt$ AS qty_in$,
       q.quantity_expense$ AS qty_out$,
       q.quantity_closing_balance$ AS qty_close$,
       c.cost_opening_balance$ AS cost_open$,
       c.cost_receipt$ AS cost_in$,
       c.cost_expense$ AS cost_out$,
       c.cost_closing_balance$ AS cost_close$,
       CASE WHEN q.quantity_closing_balance$ <> 0 THEN round(c.cost_closing_balance$ / q.quantity_closing_balance$, 2)::demo_money ELSE 0::demo_money END AS avg_close$
FROM demo_sku_stock.BalanceAndTurnovers(&begin, &end, None, RecordsAndPeriodBoundaries) AS q
JOIN demo_sku_cost.BalanceAndTurnovers(&begin, &end, None, RecordsAndPeriodBoundaries) AS c
  ON c.warehouse$ = q.warehouse$ AND c.sku$ = q.sku$
JOIN demo_sku AS s ON s.ref$ = q.sku$
WHERE (&all_warehouses OR q.warehouse$ = &warehouse)
  AND (&all_skus OR q.sku$ = &sku)`
        }:undefined,
    } as const
}

function details$() {
    return {
        ref$: "00000000-0000-0000-0000-00050dc8ffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.sql$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.recorder$ as "recorder$", title$: "Document", source_type$: demo_sku_stock}}, {field$: {field$: keyNames$.rn$ as "rn$", title$: "Row", source_type$: demo_sku_stock}}, {field$: {field$: keyNames$.period$ as "period$", title$: "Date", source_type$: demo_sku_stock}}, {field$: {field$: keyNames$.kind_name$ as "kind_name$", title$: "Type", value_role$: attr_scalar, value_type$: sys_string100}}, {field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", source_type$: demo_sku_stock}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", source_type$: demo_sku_stock}}, {field$: {field$: keyNames$.uom$ as "uom$", title$: "Unit", source_type$: demo_sku}}, {field$: {field$: keyNames$.direction$ as "direction$", title$: "Direction", value_role$: attr_scalar, value_type$: sys_string100}}, {field$: {field$: keyNames$.quantity$ as "quantity$", title$: "Quantity", source_type$: demo_sku_stock}}, {field$: {field$: keyNames$.cost$ as "cost$", title$: "Cost (USD)", source_type$: demo_sku_cost}}, {field$: {field$: keyNames$.unit_cost$ as "unit_cost$", title$: "Unit cost (USD)", value_role$: attr_scalar, value_type$: demo_money}}],
        settings$: [],
        data_parameters$: [{name$: "has_begin", value_type$: sys_bool}, {name$: "begin_ts", value_type$: sys_timestamp}, {name$: "has_end", value_type$: sys_bool}, {name$: "end_ts", value_type$: sys_timestamp}, {name$: "all_warehouses", value_type$: sys_bool}, {name$: "warehouse", value_type$: demo_warehouse}, {name$: "all_skus", value_type$: sys_bool}, {name$: "sku", value_type$: demo_sku}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT q.recorder$, q.rn$, q.period$,
       coalesce(d.kind_name$, '')::sys_string100 AS kind_name$,
       q.warehouse$, q.sku$, s.uom$,
       CASE WHEN q.is_debit$ THEN 'Receipt' ELSE 'Expense' END::sys_string100 AS direction$,
       q.quantity$,
       c.cost$,
       CASE WHEN q.quantity$ <> 0 THEN round(c.cost$ / q.quantity$, 2)::demo_money ELSE 0::demo_money END AS unit_cost$
FROM demo_sku_stock AS q
JOIN demo_sku_cost AS c ON c.recorder$ = q.recorder$ AND c.rn$ = q.rn$
LEFT JOIN (
    SELECT ref$::uuid AS doc_ref, 'Purchase receipt'::sys_string100 AS kind_name$ FROM demo_purchase_receipt
    UNION ALL SELECT ref$::uuid, 'Sales invoice'::sys_string100 FROM demo_sales_invoice
    UNION ALL SELECT ref$::uuid, 'Stock transfer'::sys_string100 FROM demo_stock_transfer
    UNION ALL SELECT ref$::uuid, 'Stock write-off'::sys_string100 FROM demo_stock_write_off
    UNION ALL SELECT ref$::uuid, 'Warehouse audit'::sys_string100 FROM demo_warehouse_audit
) AS d ON d.doc_ref = q.recorder$::uuid
JOIN demo_sku AS s ON s.ref$ = q.sku$
WHERE q.active$ AND c.active$
  AND (NOT coalesce(($2::jsonb ->> 'has_begin')::boolean, false) OR q.period$ >= (($2::jsonb ->> 'begin_ts')::sys_timestamp))
  AND (NOT coalesce(($2::jsonb ->> 'has_end')::boolean, false) OR q.period$ <= (($2::jsonb ->> 'end_ts')::sys_timestamp))
  AND (coalesce(($2::jsonb ->> 'all_warehouses')::boolean, true) OR q.warehouse$ = (($2::jsonb ->> 'warehouse')::demo_warehouse$_ref))
  AND (coalesce(($2::jsonb ->> 'all_skus')::boolean, true) OR q.sku$ = (($2::jsonb ->> 'sku')::demo_sku$_ref))`
        }:undefined,
    } as const
}

export type Form = typeof demo_inventory_movements
export class demo_inventory_movements extends md_form {
    declare period$: unknown
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare summary$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof summary$>>>
    declare details$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof details$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "inventory-movements", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, navigation_text$: "Opening, receipts, issues, closing quantities and moving-average costs with document drill-down", code$: 3528, description$: "Inventory movements"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({period$: {role: attr_unknown, type: null, code$: 1, description$: "Period"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "SKU"}, summary$: {role: attr_dynamic_view, type: summary$, main_field$: true, code$: 4, description$: "Summary"}, details$: {role: attr_dynamic_view, type: details$, code$: 5, description$: "By document"}} as const satisfies SpecFields<Form>),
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
    const {Warehouse$, Sku$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Bounds$} = createMaterializedItems_$(Decoration)
    const {Summary$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.summary$>)
    const {Details$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.details$>)
    const {SumBar$, DetBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {
        Wh$, SkuCol$, Uom$, QOpen$, QIn$, QOut$, QClose$, COpen$, CIn$, COut$, CClose$, AvgClose$,
        DocDate$, DocRef$, DocKind$, DocWh$, DocSku$, DocUom$, DocDir$, DocQty$, DocCost$, DocUnit$,
    } = createMaterializedItems_$(sys_ui_f_field)

    form$.period$ = initialReportPeriod$(true, form$)
    const params$ = readUrlSearchParams$(form$)
    const initWh$ = resolveWarehouseFromParam$(demo_warehouse, params$?.get("warehouse") ?? null)
    if (initWh$) form$.warehouse$ = initWh$
    const initSku$ = resolveSkuFromParam$(demo_sku, params$?.get("sku") ?? null)
    if (initSku$) form$.sku$ = initSku$

    const setPreset$ = (variant$: sys_standard_period_variant, anchor$?: string) => {
        form$.period$ = sys_standard_period.adjust_value$({variant$, anchor_date$: anchor$ ? new Date(anchor$) : null})
    }

    const applyParams$ = (refresh$: boolean) => {
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        const {start_date$, end_date$} = resolveStandardPeriod$(current$)
        shareReportQuery$(form$, encodePeriodQuery$(current$, form$.warehouse$), {sku: form$.sku$})
        const hasWh$ = !isEmptyRef$(form$.warehouse$)
        const hasSku$ = !isEmptyRef$(form$.sku$)

        setRegisterBoundary$(form$.summary$, "begin", start_date$, false)
        setRegisterBoundary$(form$.summary$, "end", end_date$, true)
        form$.summary$.set_parameter$("all_warehouses", !hasWh$)
        form$.summary$.set_parameter$("warehouse", form$.warehouse$)
        form$.summary$.set_parameter$("all_skus", !hasSku$)
        form$.summary$.set_parameter$("sku", form$.sku$)

        form$.details$.set_parameter$("has_begin", !!start_date$)
        form$.details$.set_parameter$("begin_ts", start_date$ ?? new Date("1970-01-01T00:00:00.000Z"))
        form$.details$.set_parameter$("has_end", !!end_date$)
        form$.details$.set_parameter$("end_ts", end_date$ ? reportDayEnd$(end_date$) : new Date("2099-12-31T23:59:59.999Z"))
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
    use$(path_$.period$, path_$.warehouse$, path_$.sku$)(() => applyParams$(true))
    subscribeRouteSearchParams$(form$, nextParams$ => {
        const nextPeriod$ = parseReportPeriodParam$(nextParams$)
        if (nextPeriod$) form$.period$ = nextPeriod$
        form$.warehouse$ = resolveWarehouseOrEmpty$(demo_warehouse, nextParams$.get("warehouse"))
        form$.sku$ = resolveSkuOrEmpty$(demo_sku, nextParams$.get("sku"))
    })

    return <Form$ title$="Inventory movements" auto_title$={false}>
        <Controls$ class_name$={styles.related} group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <Period$ empty_caption$="All time" title$="Period" data_path$={path_$.period$}/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$}/>
            <Sku$ title$="SKU" data_path$={path_$.sku$}/>
        </Controls$>
        <Bounds$ class_name$={styles.observation} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <Pages$ vertical_stretch$ horizontal_stretch$>
            <SummaryTab$ title$="Summary" vertical_stretch$ horizontal_stretch$>
                <Summary$ data_path$={path_$.summary$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
                    <SumBar$ auto_fill$ command_source$={Summary$}/>
                    <Wh$ title$="Warehouse" data_path$={Summary$.rowPath_$.warehouse$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <SkuCol$ title$="SKU" data_path$={Summary$.rowPath_$.sku$} width$={20} horizontal_stretch$
                        custom_table_cell$={(use$, row$) => <RefDrillLink$ form$={form$} refValue$={use$(row$.sku$)[0]}/>}/>
                    <Uom$ title$="Unit" data_path$={Summary$.rowPath_$.uom$} width$={10}
                        custom_table_cell$={(use$, row$) => { const [u$, q$] = use$(row$.uom$, row$.qty_close$); return formatUnitLabel$(u$, q$ ?? 2) }}/>
                    <QOpen$ title$="Open qty" data_path$={Summary$.rowPath_$.qty_open$} width$={11} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.qty_open$)[0])}/>
                    <QIn$ title$="In qty" data_path$={Summary$.rowPath_$.qty_in$} width$={11} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.qty_in$)[0])}/>
                    <QOut$ title$="Out qty" data_path$={Summary$.rowPath_$.qty_out$} width$={11} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.qty_out$)[0])}/>
                    <QClose$ title$="Close qty" data_path$={Summary$.rowPath_$.qty_close$} width$={11} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.qty_close$)[0])}/>
                    <COpen$ title$="Open USD" data_path$={Summary$.rowPath_$.cost_open$} width$={13} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cost_open$)[0])}/>
                    <CIn$ title$="In USD" data_path$={Summary$.rowPath_$.cost_in$} width$={13} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cost_in$)[0])}/>
                    <COut$ title$="Out USD" data_path$={Summary$.rowPath_$.cost_out$} width$={13} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cost_out$)[0])}/>
                    <CClose$ title$="Close USD" data_path$={Summary$.rowPath_$.cost_close$} width$={14} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cost_close$)[0])}/>
                    <AvgClose$ title$="Close avg" data_path$={Summary$.rowPath_$.avg_close$} width$={13} fixing_in_table$={ui_enum_fixing_in_table.right$} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.avg_close$)[0])}/>
                </Summary$>
            </SummaryTab$>
            <DetailsTab$ title$="By document" vertical_stretch$ horizontal_stretch$>
                <Details$ data_path$={path_$.details$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
                    <DetBar$ auto_fill$ command_source$={Details$}/>
                    <DocDate$ title$="Date" data_path$={Details$.rowPath_$.period$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <DocRef$ title$="Document" data_path$={Details$.rowPath_$.recorder$} width$={20}
                        custom_table_cell$={(use$, row$) => <RefDrillLink$ form$={form$} refValue$={use$(row$.recorder$)[0]}/>}/>
                    <DocKind$ title$="Type" data_path$={Details$.rowPath_$.kind_name$} width$={16}/>
                    <DocDir$ title$="Direction" data_path$={Details$.rowPath_$.direction$} width$={11}/>
                    <DocWh$ title$="Warehouse" data_path$={Details$.rowPath_$.warehouse$} width$={16}/>
                    <DocSku$ title$="SKU" data_path$={Details$.rowPath_$.sku$} width$={20} horizontal_stretch$/>
                    <DocQty$ title$="Quantity" data_path$={Details$.rowPath_$.quantity$} width$={12} custom_table_cell$={(use$, row$) => formatQty$(use$(row$.quantity$)[0])}/>
                    <DocUom$ title$="Unit" data_path$={Details$.rowPath_$.uom$} width$={10}
                        custom_table_cell$={(use$, row$) => { const [u$, q$] = use$(row$.uom$, row$.quantity$); return formatUnitLabel$(u$, q$ ?? 2) }}/>
                    <DocUnit$ title$="Unit cost" data_path$={Details$.rowPath_$.unit_cost$} width$={13} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.unit_cost$)[0])}/>
                    <DocCost$ title$="Cost (USD)" data_path$={Details$.rowPath_$.cost$} width$={14} fixing_in_table$={ui_enum_fixing_in_table.right$} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cost$)[0])}/>
                </Details$>
            </DetailsTab$>
        </Pages$>
    </Form$>
}
