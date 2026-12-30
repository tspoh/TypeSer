import {attr_dynamic_view, attr_ref, attr_scalar, md_form, sys_bool, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_sku, demo_stock_balance_input, demo_stock_quantity, demo_subsystems, demo_warehouse, low_stock, sku_stock_template, trigger, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref} from "../md";
import type {Ref} from "typeser/ref";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_query_language, dynamicViewFieldPaths$} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {q_comparison, q_conditional_appearance, q_order, q_sort_direction} from "src/platform/query/query-metadata";
import {ui_enum_table_representation, ui_enum_table_selection_mode, ui_enum_tooltip_representation} from "typeser/ui-enums";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar} from "typeser/ui-items";
import {Decoration} from "typeser/ui/decoration";
import {isEmptyRef$, refGuid$, sameRef$} from "typeser/ref";
import {printStock$} from "../../../shared-ui/printing/stock-print";
import {readWarehouseStock$} from "../../../shared-ui/stock/warehouse-stock";
import {formCommand$, withObjectCommandErrors$} from "typeser/commands";
import {formatQtyWithUnit$, formatUnitLabel$, isReadOnlySession$} from "../../../shared-ui/commerce-format";
import {readUrlSearchParams$, resolveSkuFromParam$, resolveWarehouseFromParam$, subscribeRouteSearchParams$} from "../../../shared-ui/report-helpers";
import styles from "../../../shared-ui/work-features.module.css";

// auto code here:
/*<<MD*/
function rows$() {
    return {
        ref$: "00000000-0000-0000-0000-00020d89ffec",
        main_table$: demo_sku,
        custom_query$: true,
        full_text_search$: true,
        query_language$: q_dynamic_query_language.onec$,
        data_parameters$: [{name$: "warehouse", value_type$: demo_warehouse}],
        fields$: [{field$: {field$: keyNames$.ref$ as "ref$", logical_id$: 1, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.parent$ as "parent$", logical_id$: 2, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.is_group$ as "is_group$", logical_id$: 3, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.description$ as "description$", logical_id$: 4}}, {field$: {field$: keyNames$.code$ as "code$", logical_id$: 5}}, {field$: {field$: keyNames$.uom$ as "uom$", logical_id$: 6}}, {field$: {field$: keyNames$.quantity$ as "quantity$", logical_id$: 7, title$: "Stock", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.is_deleted$ as "is_deleted$", logical_id$: 8, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.minimum$ as "minimum$", logical_id$: 9, title$: "Minimum stock", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.has_minimum$ as "has_minimum$", logical_id$: 10, title$: "Minimum is set", value_role$: attr_scalar, value_type$: sys_bool}}],
        settings$: [],
        key_fields$: [],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT s.ref$, s.parent$, s.is_group$, s.description$, s.code$, s.uom$,
       stock.quantity$, s.is_deleted$, stock.minimum$, stock.has_minimum$
FROM demo_sku AS s
JOIN demo_warehouse AS w ON w.ref$ = &warehouse AND NOT w.is_group$
JOIN (
    SELECT folder.ref$, folder.parent$, 0::demo_stock_quantity AS quantity$,
           0::demo_stock_quantity AS minimum$, false::sys_bool AS has_minimum$
    FROM demo_sku AS folder WHERE folder.is_group$
    UNION ALL
    SELECT item.ref$, item.parent$, coalesce(b.quantity$, 0)::demo_stock_quantity,
           coalesce(m.minimum$, 0)::demo_stock_quantity, (m.sku$ IS NOT NULL)::sys_bool
    FROM demo_sku AS item
    LEFT JOIN demo_sku_stock.balance(, warehouse$ = &warehouse) AS b ON b.sku$ = item.ref$
    LEFT JOIN (WITH minimum_rows AS MATERIALIZED (
        SELECT r.sku$, r.minimum$ FROM demo_sku_minimum.slice_last(, warehouse$ = &warehouse) AS r
    ) SELECT sku$, minimum$ FROM minimum_rows) AS m ON m.sku$ = item.ref$
    WHERE NOT item.is_group$
) AS stock ON stock.ref$ = s.ref$ AND stock.parent$ = s.parent$`
        }:undefined,
    } as const
}

export type Form = typeof demo_stock_report
export class demo_stock_report extends md_form {
    declare warehouse$: Ref<demo_warehouse>
    declare rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof rows$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "sku-stock", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, navigation_text$: "Tree list, accumulation balance, slice_last minimums, conditional appearance, print and Excel XLSX", code$: 3465, description$: "SKU stock"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, rows$: {role: attr_dynamic_view, type: rows$, main_field$: true, code$: 2, description$: "SKU stock"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function StockHowItWorks$({readOnly$}: {readOnly$: boolean}) {
    return <details className={styles.howItWorks}>
        <summary>How it works</summary>
        <div className={styles.howItWorksBody}>
            <p>{readOnly$
                ? "Stock quantities and minimum thresholds come directly from PostgreSQL accumulation and information registers. Highlighted stock values are below the latest posted minimum for the selected warehouse."
                : "Posting a document updates the stock register for each warehouse and SKU. Double-click a SKU to open its card, or open All actions → Configure list… → Conditional appearance to inspect the low-stock rule."}</p>
            <pre><code>{`// Register definition (md.tsx)
demo_sku_stock extends md_accumulation_register {
    warehouse$: demo_warehouse
    sku$:       demo_sku
    quantity$:  demo_stock_quantity
}

-- Query executed in PostgreSQL (with RLS)
SELECT s.ref$, s.parent$, s.is_group$, s.description$, s.code$, s.uom$,
       coalesce(b.quantity$, 0) AS quantity$,
       coalesce(m.minimum$, 0)  AS minimum$
FROM demo_sku AS s
LEFT JOIN demo_sku_stock.balance(, warehouse$ = &warehouse) AS b ON b.sku$ = s.ref$
LEFT JOIN demo_sku_minimum.slice_last(, warehouse$ = &warehouse) AS m ON m.sku$ = s.ref$`}</code></pre>
        </div>
    </details>
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, createItems_$, path_$, use$} = form$
    const {Warehouse$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Sku$, Code$, Unit$, Stock$, Minimum$, HasMinimum$} = createMaterializedItems_$(sys_ui_f_field)
    const {Rows$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.rows$>)
    const {Print$} = createMaterializedItems_$(sys_ui_f_button)
    const {Message$, Focus$} = createMaterializedItems_$(Decoration)
    const {HowItWorks$} = createItems_$(StockHowItWorks$)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    form$.set_main_item_$(Rows$)
    const settings$ = form$.rows$.settings$.firstRow ?? form$.rows$.settings$.addLast({})
    const fields$ = dynamicViewFieldPaths$(rows$())
    settings$.order$ = q_order.adjust_value$({items$: [
        {order_item$: {use$: true, field$: fields$.quantity$, order_type$: q_sort_direction.desc$}},
        {order_item$: {use$: true, field$: fields$.description$, order_type$: q_sort_direction.asc$}},
    ]})
    settings$.conditional_appearance$ = q_conditional_appearance.adjust_value$({items$: [{item$: {
        use$: true, presentation$: "Below minimum stock",
        fields$: {items$: [{use$: true, field$: fields$.quantity$}]},
        filter$: {items$: [
            {filter_item$: {use$: true, left_value$: fields$.has_minimum$, comparison_type$: q_comparison.equal$, right_value$: {value$: true}}},
            {filter_item$: {use$: true, left_value$: fields$.quantity$, comparison_type$: q_comparison.less$, right_value$: {field$: fields$.minimum$}}},
        ]},
    } }]})
    settings$.conditional_appearance$.items$.firstRow!.item$.appearance$.set_style$(low_stock)
    const urlParams$ = readUrlSearchParams$(form$)
    let focusSkuGuid$: string | null = null
    const applyFocusSku$ = (params$: URLSearchParams | null) => {
        const focusSkuParam$ = resolveSkuFromParam$(demo_sku, params$?.get("sku") ?? params$?.get("row") ?? null)
        focusSkuGuid$ = focusSkuParam$ ? refGuid$(focusSkuParam$) : null
    }
    applyFocusSku$(urlParams$)
    let request$ = 0
    const showFocus$ = (name$: string | undefined, row$: {
        quantity$?: number | null; uom$?: Parameters<typeof formatQtyWithUnit$>[1]
        has_minimum$?: boolean | null; minimum$?: number | null
    }) => {
        const qtyLabel$ = formatQtyWithUnit$(row$.quantity$, row$.uom$)
        const minText$ = row$.has_minimum$ ? ` · Minimum ${formatQtyWithUnit$(row$.minimum$, row$.uom$)}` : ""
        Focus$.title$ = `${form$.warehouse$.description$ || "Warehouse"} · ${name$ || "SKU"}: ${qtyLabel$}${minText$}`
        Focus$.visible$ = true
    }
    const refreshFocus$ = () => {
        const revision$ = ++request$
        Focus$.visible$ = false
        const warehouse$ = form$.warehouse$
        const current$ = () => !form$.lifetime_signal_$.aborted && revision$ === request$ && sameRef$(warehouse$, form$.warehouse$)
        if (isEmptyRef$(warehouse$)) return
        void readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, warehouse$).then(rows$ => {
            if (!current$()) return
            const items$ = rows$.filter(r$ => !r$.folder_row$)
            const match$ = (focusSkuGuid$ ? items$.find(r$ => refGuid$(r$.sku$) === focusSkuGuid$) : null)
                ?? items$.find(r$ => r$.has_minimum$ && r$.quantity$ < r$.minimum$)
                ?? items$.find(r$ => r$.quantity$ > 0)
            if (!match$) {
                Focus$.visible$ = false
                return
            }
            showFocus$(match$.sku$?.description$, match$)
        }).catch(() => { if (current$()) Focus$.visible$ = false })
    }
    const setWarehouse$ = () => {
        const selected$ = !isEmptyRef$(form$.warehouse$)
        form$.rows$.set_parameter$("warehouse",form$.warehouse$)
        Rows$.visible$ = Commands$.visible$ = selected$
        Message$.visible$ = !selected$
        refreshFocus$()
    }
    if (isEmptyRef$(form$.warehouse$)) {
        const paramWh$ = resolveWarehouseFromParam$(demo_warehouse, urlParams$?.get("warehouse") ?? null)
        form$.warehouse$ = paramWh$ ?? demo_warehouse.getRef$(refGuid$(demo_warehouse.north$))
    }
    const readOnly$ = isReadOnlySession$(form$, demo_sku)
    setWarehouse$()
    use$(path_$.warehouse$)(() => {
        setWarehouse$()
        if (Rows$.visible$) void Rows$.refresh_$()
    })
    use$(Rows$.path$.current_row$)(() => {
        const row$ = Rows$.current_data$
        if (!row$ || row$.is_group$ || isEmptyRef$(form$.warehouse$)) return
        // The selected row already contains the quantities for this warehouse.
        ++request$
        focusSkuGuid$ = row$.ref$.ref_guid_$
        showFocus$(row$.description$, row$)
    })
    subscribeRouteSearchParams$(form$, nextParams$ => {
        applyFocusSku$(nextParams$)
        const nextWh$ = resolveWarehouseFromParam$(demo_warehouse, nextParams$.get("warehouse"))
        if (nextWh$ && !sameRef$(nextWh$, form$.warehouse$)) form$.warehouse$ = nextWh$
        else refreshFocus$()
    })
    const print$ = () => withObjectCommandErrors$(form$, async () => {
        const warehouse$ = form$.warehouse$
        if (isEmptyRef$(warehouse$)) return
        const rows$ = await readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, warehouse$)
        if (!form$.lifetime_signal_$.aborted && warehouse$ === form$.warehouse$)
            await printStock$(form$, rows$, warehouse$.description$, sku_stock_template)
    }, "Print SKU stock")
    return <Form$ title$="SKU stock" auto_title$={false}>
        <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$} input_hint$="Type warehouse name or code (NTH, STH…)"
            extended_tooltip$="Supports multi-word prefix search by warehouse name or document prefix code."
            tooltip_representation$={ui_enum_tooltip_representation.button$}/>
        <Commands$ command_source$={Rows$} auto_fill$><Print$ command$={formCommand$("Print SKU stock", print$)}/></Commands$>
        <Focus$ visible$={false}/>
        <HowItWorks$ readOnly$={readOnly$}/>
        <Message$ title$="Select a warehouse."/>
        <Rows$ selection_mode$={ui_enum_table_selection_mode.single_row$} title$="SKU stock" data_path$={path_$.rows$} class_name$={styles.entries} representation$={ui_enum_table_representation.tree$} initial_tree_view_level$={form$.parameters$.row_url_$ || form$.parameters$.row$ ? 0 : 1}>
            <Sku$ title$="SKU" data_path$={Rows$.rowPath_$.description$} width$={14}/>
            <Stock$ title$="Stock" data_path$={Rows$.rowPath_$.quantity$} width$={7} mark_negatives$ custom_table_cell$={(use$, row$: DynamicViewResultRow<ReturnType<typeof rows$>>) => {
                const [folder$, quantity$] = use$(row$.is_group$, row$.quantity$)
                return folder$ || quantity$ == null ? "" : quantity$.toLocaleString("en-US", {maximumFractionDigits: 3})
            }}/>
            <Unit$ title$="Unit" data_path$={Rows$.rowPath_$.uom$} width$={9} custom_table_cell$={(use$, row$: DynamicViewResultRow<ReturnType<typeof rows$>>) => {
                const [folder$, uom$, quantity$] = use$(row$.is_group$, row$.uom$, row$.quantity$)
                return folder$ ? "" : formatUnitLabel$(uom$, quantity$ ?? 2)
            }}/>
            <HasMinimum$ visible$={false} use_always$ title$="Minimum is set" data_path$={Rows$.rowPath_$.has_minimum$}/>
            <Minimum$ title$="Minimum stock" data_path$={Rows$.rowPath_$.minimum$} width$={8} custom_table_cell$={(use$, row$: DynamicViewResultRow<ReturnType<typeof rows$>>) => {
                const [minimum$, set$] = use$(row$.minimum$, row$.has_minimum$)
                return set$ ? minimum$?.toLocaleString("en-US", {maximumFractionDigits: 3}) : ""
            }}/>
            <Code$ title$="Code" data_path$={Rows$.rowPath_$.code$} width$={6}/>
        </Rows$>
    </Form$>
}
