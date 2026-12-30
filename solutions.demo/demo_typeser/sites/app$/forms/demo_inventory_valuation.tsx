import {attr_dynamic_view, attr_ref, attr_scalar, md_form, sys_bool, sys_include_in_interface, sys_integer, sys_register_boundary, sys_timestamp} from "typeser";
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
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_usual} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_fixing_in_table, ui_enum_row_actions_show_type} from "typeser/ui-enums";
import {formatQty$, formatUnitLabel$, formatUsd$, reportDayEnd$, setRegisterBoundary$} from "../../../shared-ui/commerce-format";
import {readUrlSearchParams$, RefDrillLink$, reportFilterLabel$, resolveSkuFromParam$, resolveSkuOrEmpty$, resolveWarehouseFromParam$, resolveWarehouseOrEmpty$, shareReportQuery$, subscribeRouteSearchParams$} from "../../../shared-ui/report-helpers";
import {printViewCommand$, rowCount$, showTotals$} from "../../../shared-ui/printing/view-report";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
function rows$() {
    return {
        ref$: "00000000-0000-0000-0000-00040dc7ffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", value_role$: attr_ref, value_type$: demo_warehouse}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", value_role$: attr_ref, value_type$: demo_sku}}, {field$: {field$: keyNames$.sku_code$ as "sku_code$", title$: "SKU code", source_type$: demo_sku, source_field$: keyNames$.code$ as "code$"}}, {field$: {field$: keyNames$.uom$ as "uom$", title$: "Unit", source_type$: demo_sku}}, {field$: {field$: keyNames$.quantity$ as "quantity$", title$: "Quantity", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.unit_cost$ as "unit_cost$", title$: "Avg unit cost (USD)", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.cost$ as "cost$", title$: "Inventory value (USD)", value_role$: attr_scalar, value_type$: demo_money}}],
        settings$: [],
        data_parameters$: [{name$: "as_of", value_type$: sys_register_boundary}, {name$: "all_warehouses", value_type$: sys_bool}, {name$: "warehouse", value_type$: demo_warehouse}, {name$: "all_skus", value_type$: sys_bool}, {name$: "sku", value_type$: demo_sku}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT b.warehouse$, b.sku$, s.code$ AS sku_code$, s.uom$,
       b.quantity$,
       round(coalesce(c.cost$, 0) / nullif(b.quantity$, 0), 2)::demo_money AS unit_cost$,
       coalesce(c.cost$, 0)::demo_money AS cost$
FROM demo_sku_stock.Balance(&as_of) AS b
LEFT JOIN demo_sku_cost.Balance(&as_of) AS c
  ON c.warehouse$ = b.warehouse$ AND c.sku$ = b.sku$
JOIN demo_sku AS s ON s.ref$ = b.sku$
WHERE b.quantity$ <> 0
  AND (c.cost$ IS NOT NULL OR EXISTS (
      SELECT 1 FROM demo_sku_cost AS visible_cost
      WHERE visible_cost.active$ AND visible_cost.warehouse$ = b.warehouse$ AND visible_cost.sku$ = b.sku$
  ))
  AND (&all_warehouses OR b.warehouse$ = &warehouse)
  AND (&all_skus OR b.sku$ = &sku)`
        }:undefined,
    } as const
}

export type Form = typeof demo_inventory_valuation
export class demo_inventory_valuation extends md_form {
    declare as_of$: Date
    declare warehouse$: Ref<demo_warehouse>
    declare sku$: Ref<demo_sku>
    declare rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof rows$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "inventory-valuation", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, navigation_text$: "Stock quantity, moving-average unit cost, and USD inventory value as of a date", code$: 3527, description$: "Inventory valuation"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({as_of$: {role: attr_scalar, type: sys_timestamp, code$: 1, description$: "As of date"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, sku$: {role: attr_ref, type: demo_sku, code$: 3, description$: "SKU"}, rows$: {role: attr_dynamic_view, type: rows$, main_field$: true, code$: 4, description$: "Inventory valuation"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Controls$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {AsOf$, Warehouse$, Sku$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Rows$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.rows$>)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Print$} = createMaterializedItems_$(sys_ui_f_button)
    const {Bar$, Totals$} = createMaterializedItems_$(Decoration)
    const {WhCol$, SkuCol$, CodeCol$, UnitCol$, QtyCol$, AvgCol$, CostCol$} = createMaterializedItems_$(sys_ui_f_field)
    form$.set_main_item_$(Rows$)

    const parseAsOfParam$ = (raw$: string | null): Date | null => {
        const val$ = raw$?.trim().toLowerCase()
        if (!val$) return null
        if (val$ === "now" || val$ === "current") return new Date("0001-01-01T00:00:00.000Z")
        if (/^\d{4}-\d{2}-\d{2}$/.test(val$)) return new Date(val$ + "T23:59:59.999Z")
        return null
    }

    const params$ = readUrlSearchParams$(form$)
    form$.as_of$ = parseAsOfParam$(params$?.get("as_of") ?? null) ?? new Date("2025-01-31T23:59:59.999Z")
    const initWh$ = resolveWarehouseFromParam$(demo_warehouse, params$?.get("warehouse") ?? null)
    if (initWh$) form$.warehouse$ = initWh$
    const initSku$ = resolveSkuFromParam$(demo_sku, params$?.get("sku") ?? null)
    if (initSku$) form$.sku$ = initSku$

    const exportRows$ = Rows$.bind_report_$(() => [Rows$.rowPath_$.cost$],
        showTotals$(Totals$, (count$, [cost$]) => rowCount$(count$, "position") + " · Total inventory value: " + formatUsd$(cost$)))
    const caption$ = () => {
        const date$ = form$.as_of$
        return "As of " + (date$ && date$.getUTCFullYear() > 1 ? date$.toISOString().slice(0, 10) : "Current") +
            reportFilterLabel$("Warehouse", form$.warehouse$) + reportFilterLabel$("SKU", form$.sku$)
    }

    const applyParams$ = (refresh$: boolean) => {
        const at$ = form$.as_of$ && form$.as_of$.getUTCFullYear() > 1 ? reportDayEnd$(form$.as_of$) : null
        shareReportQuery$(form$, "?as_of=" + (at$ ? at$.toISOString().slice(0, 10) : "current"), {warehouse: form$.warehouse$, sku: form$.sku$})
        setRegisterBoundary$(form$.rows$, "as_of", at$, false)
        const hasWh$ = !isEmptyRef$(form$.warehouse$)
        const hasSku$ = !isEmptyRef$(form$.sku$)
        form$.rows$.set_parameter$("all_warehouses", !hasWh$)
        form$.rows$.set_parameter$("warehouse", form$.warehouse$)
        form$.rows$.set_parameter$("all_skus", !hasSku$)
        form$.rows$.set_parameter$("sku", form$.sku$)
        const dateLabel$ = at$ ? at$.toISOString().slice(0, 10) : "Current"
        Bar$.formatted_title$ = formattedString$(
            "Valuation date: ",
            {text$: dateLabel$, font$: {bold$: true}},
            " · Jump to ",
            {text$: "January 31, 2025", link$: "#jan-2025", onClick$: () => { form$.as_of$ = new Date("2025-01-31T23:59:59.999Z") }},
            " · ",
            {text$: "Current", link$: "#current", onClick$: () => { form$.as_of$ = new Date("0001-01-01T00:00:00.000Z") }},
        )
            if (refresh$ && Rows$.source_$) void Rows$.refresh_$()
    }

    applyParams$(false)
    use$(path_$.as_of$, path_$.warehouse$, path_$.sku$)(() => applyParams$(true))
    subscribeRouteSearchParams$(form$, nextParams$ => {
        const nextAsOf$ = parseAsOfParam$(nextParams$.get("as_of"))
        if (nextAsOf$) form$.as_of$ = nextAsOf$
        form$.warehouse$ = resolveWarehouseOrEmpty$(demo_warehouse, nextParams$.get("warehouse"))
        form$.sku$ = resolveSkuOrEmpty$(demo_sku, nextParams$.get("sku"))
    })

    return <Form$ title$="Inventory valuation" auto_title$={false}>
        <Controls$ class_name$={styles.related} group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <AsOf$ title$="As of" data_path$={path_$.as_of$} width$={24} input_hint$="Current"/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$}/>
            <Sku$ title$="SKU" data_path$={path_$.sku$}/>
        </Controls$>
        <Bar$ class_name$={styles.observation} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <Totals$ class_name$={styles.observation}/>
        <Rows$ data_path$={path_$.rows$} read_only$ automatic_object_commands$={false}
            row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
            <Commands$ auto_fill$ command_source$={Rows$}>
                <Print$ command$={printViewCommand$(form$, "Inventory valuation", caption$, exportRows$)}/>
            </Commands$>
            <WhCol$ title$="Warehouse" data_path$={Rows$.rowPath_$.warehouse$} width$={16}/>
            <SkuCol$ title$="SKU" data_path$={Rows$.rowPath_$.sku$} width$={20} horizontal_stretch$
                custom_table_cell$={(use$, row$) => <RefDrillLink$ form$={form$} refValue$={use$(row$.sku$)[0]}/>}/>
            <CodeCol$ title$="Code" data_path$={Rows$.rowPath_$.sku_code$} width$={7}/>
            <QtyCol$ title$="Quantity" data_path$={Rows$.rowPath_$.quantity$} width$={10}
                custom_table_cell$={(use$, row$) => formatQty$(use$(row$.quantity$)[0])}/>
            <UnitCol$ title$="Unit" data_path$={Rows$.rowPath_$.uom$} width$={9}
                custom_table_cell$={(use$, row$) => { const [u$, q$] = use$(row$.uom$, row$.quantity$); return formatUnitLabel$(u$, q$ ?? 2) }}/>
            <AvgCol$ title$="Avg unit cost" data_path$={Rows$.rowPath_$.unit_cost$} width$={12}
                custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.unit_cost$)[0])}/>
            <CostCol$ title$="Inventory value" data_path$={Rows$.rowPath_$.cost$} width$={14}
                custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cost$)[0])}/>
        </Rows$>
    </Form$>
}
