import {reportDayEnd$} from "../../../shared-ui/commerce-format";
import {attr_dynamic_view, attr_ref, attr_ref_union, attr_scalar, attr_unknown, md_form, sys_include_in_interface, sys_integer, sys_register_boundary, sys_string, sys_timestamp, value_list_item_any} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {demo_sku, demo_sku_stock, demo_stock_quantity, demo_stock_recorder, demo_subsystems, demo_warehouse, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language, q_register_virtual_operation} from "typeser/query/dynamic-view";
import {q_filter, q_parameter, q_parameter_use, q_register_turnover_periodicity} from "src/platform/query/query-metadata";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_field, sys_ui_f_field_period, sys_ui_f_field_radio, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_fixing_in_table, ui_enum_radio_button_variant, ui_enum_row_actions_show_type, ui_enum_tooltip_representation} from "typeser/ui-enums";
import {attr_table_wrapper} from "typeser/tree-wrappers";
import {sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import {formattedString$} from "typeser/ui/decoration";
import {formatStandardPeriod$, resolveStandardPeriod$} from "src/platform/ui/field/field-period/standard-period";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
function statement$() {
    return {
        ref$: "00000000-0000-0000-0000-00040dabffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}, {path$: [3]}],
        fields$: [{field$: {field$: keyNames$.period$ as "period$", title$: "Period", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", value_role$: attr_ref, value_type$: demo_warehouse}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", value_role$: attr_ref, value_type$: demo_sku}}, {field$: {field$: keyNames$.quantity_opening_balance$ as "quantity_opening_balance$", title$: "Opening", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_receipt$ as "quantity_receipt$", title$: "Receipt", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_expense$ as "quantity_expense$", title$: "Expense", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_turnover$ as "quantity_turnover$", title$: "Net turnover", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_closing_balance$ as "quantity_closing_balance$", title$: "Closing balance", value_role$: attr_scalar, value_type$: demo_stock_quantity}}],
        settings$: [],
        data_parameters$: [{name$: "begin", value_type$: sys_register_boundary}, {name$: "end", value_type$: sys_register_boundary}, {name$: "warehouses", value_type$: demo_warehouse, value_list_allowed$: true, use$: q_parameter_use.always$}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT r.period$, r.warehouse$, r.sku$,
       r.quantity_opening_balance$, r.quantity_receipt$,
       r.quantity_expense$, r.quantity_turnover$, r.quantity_closing_balance$
FROM demo_sku_stock.BalanceAndTurnovers(&begin, &end, Month, RecordsAndPeriodBoundaries, warehouse$ IN (&warehouses)) AS r`
        }:undefined,
    } as const
}

function periodic$() {
    return {
        ref$: "00000000-0000-0000-0000-00050dabffec",
        custom_query$: true,
        register_source$: demo_sku_stock,
        register_operation$: q_register_virtual_operation.balance_and_turnovers$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}, {path$: [3]}, {path$: [9]}],
        fields$: [{field$: {field$: keyNames$.period$ as "period$", title$: "Period", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.warehouse$ as "warehouse$", title$: "Warehouse", value_role$: attr_ref, value_type$: demo_warehouse}}, {field$: {field$: keyNames$.sku$ as "sku$", title$: "SKU", value_role$: attr_ref, value_type$: demo_sku}}, {field$: {field$: keyNames$.quantity_opening_balance$ as "quantity_opening_balance$", title$: "Opening", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_receipt$ as "quantity_receipt$", title$: "Receipt", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_expense$ as "quantity_expense$", title$: "Expense", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_turnover$ as "quantity_turnover$", title$: "Net turnover", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.quantity_closing_balance$ as "quantity_closing_balance$", title$: "Closing balance", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.recorder$ as "recorder$", title$: "Document", value_role$: attr_ref_union, value_type$: demo_stock_recorder}}, {field$: {field$: keyNames$.rn$ as "rn$", title$: "Line", value_role$: attr_scalar, value_type$: sys_integer}}, {field$: {field$: keyNames$.second_period$ as "second_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.minute_period$ as "minute_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.hour_period$ as "hour_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.day_period$ as "day_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.week_period$ as "week_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.ten_days_period$ as "ten_days_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.month_period$ as "month_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.quarter_period$ as "quarter_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.half_year_period$ as "half_year_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}, {field$: {field$: keyNames$.year_period$ as "year_period$", value_role$: attr_scalar, value_type$: sys_timestamp}}],
        settings$: [],
        data_parameters$: [{name$: "begin", value_type$: sys_register_boundary}, {name$: "end", value_type$: sys_register_boundary}, {name$: "periodicity", value_type$: q_register_turnover_periodicity}, {name$: "filter", value_type$: q_filter}],
    } as const
}

export type Form = typeof demo_feat_stock_turnovers
export class demo_feat_stock_turnovers extends md_form {
    declare period$: unknown
    declare scope$: string
    declare grain$: string
    declare statement$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof statement$>>>
    declare periodic$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof periodic$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-turnovers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.ledger$, navigation_text$: "Accumulation BalanceAndTurnovers virtual table, standard period picker, IN list filter, dynamic periodicity", code$: 3499, description$: "Balance, turnovers & periods"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({period$: {role: attr_unknown, type: null, code$: 1, description$: "Reporting period"}, scope$: {role: attr_scalar, type: sys_string, code$: 2, description$: "Warehouse list"}, grain$: {role: attr_scalar, type: sys_string, code$: 3, description$: "Periodicity"}, statement$: {role: attr_dynamic_view, type: statement$, code$: 4, description$: "Monthly balance and turnovers"}, periodic$: {role: attr_dynamic_view, type: periodic$, code$: 5, description$: "Dynamic periodicity statement"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function setBoundary$(view$: md_dynamic_view, name$: "begin" | "end", date$: Date | null, endOfDay$: boolean) {
    const item$ = [...view$.parameters$.items$].find(entry$ => entry$.parameter$.name$ === name$)
        ?? view$.parameters$.items$.addLast({parameter$: q_parameter.adjust_value$({name$})})
    if (!date$) {
        item$.use$ = false
        return
    }
    const at$ = endOfDay$ ? reportDayEnd$(date$) : date$
    item$.boundary_value$ = sys_register_boundary.adjust_value$({period$: at$, inclusive$: true})
    item$.use$ = true
}

function setPeriodicity$(view$: md_dynamic_view, grain$: string) {
    const ref$ = (value$?: q_register_turnover_periodicity) =>
        value$ ? q_register_turnover_periodicity.getRef$(value$.ref_guid_$) : q_register_turnover_periodicity.getRef$()
    const map$: Record<string, Ref<q_register_turnover_periodicity>> = {
        none: ref$(),
        day: ref$(q_register_turnover_periodicity.day$),
        week: ref$(q_register_turnover_periodicity.week$),
        ten_days: ref$(q_register_turnover_periodicity.ten_days$),
        month: ref$(q_register_turnover_periodicity.month$),
        quarter: ref$(q_register_turnover_periodicity.quarter$),
        recorder: ref$(q_register_turnover_periodicity.recorder$),
    }
    const item$ = [...view$.parameters$.items$].find(entry$ => entry$.parameter$.name$ === "periodicity")
        ?? view$.parameters$.items$.addLast({parameter$: q_parameter.adjust_value$({name$: "periodicity"})})
    item$.periodicity_value$ = map$[grain$] ?? ref$(q_register_turnover_periodicity.month$)
    item$.use$ = true
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Controls$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {StatementTab$, PeriodicTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Period$} = createMaterializedItems_$(sys_ui_f_field_period)
    const {Scope$, Grain$} = createMaterializedItems_$(sys_ui_f_field_radio)
    const {Intro$, Bounds$, StatementGuide$, PeriodicGuide$} = createMaterializedItems_$(Decoration)
    const {Statement$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.statement$>)
    const {Periodic$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.periodic$>)
    const {StatementBar$, PeriodicBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {
        PeriodCol$, WarehouseCol$, SkuCol$, OpeningCol$, ReceiptCol$, ExpenseCol$, TurnoverCol$, ClosingCol$,
        DynPeriodCol$, DynRecorderCol$, DynWarehouseCol$, DynSkuCol$, DynOpeningCol$, DynReceiptCol$, DynExpenseCol$, DynTurnoverCol$, DynClosingCol$,
    } = createMaterializedItems_$(sys_ui_f_field)

    const scopeChoices$ = new attr_table_wrapper<value_list_item_any>([
        {value$: "public", presentation$: "North + South"},
        {value$: "north", presentation$: "North only"},
        {value$: "south", presentation$: "South only"},
        {value$: "empty", presentation$: "Empty list"},
    ])
    const grainChoices$ = new attr_table_wrapper<value_list_item_any>([
        {value$: "none", presentation$: "Summary"},
        {value$: "day", presentation$: "Day"},
        {value$: "week", presentation$: "Week"},
        {value$: "ten_days", presentation$: "Ten days"},
        {value$: "month", presentation$: "Month"},
        {value$: "quarter", presentation$: "Quarter"},
        {value$: "recorder", presentation$: "Recorder"},
    ])

    form$.period$ = sys_standard_period.adjust_value$({
        variant$: sys_standard_period_variant.this_quarter$,
        anchor_date$: new Date("2025-01-15T00:00:00.000Z"),
    })
    form$.scope$ = "public"
    form$.grain$ = "month"

    const setPreset$ = (variant$: sys_standard_period_variant, anchor$?: string) => {
        form$.period$ = sys_standard_period.adjust_value$({
            variant$,
            anchor_date$: anchor$ ? new Date(anchor$) : null,
        })
    }

    const applyParams$ = (refresh$: boolean) => {
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        const {start_date$, end_date$} = resolveStandardPeriod$(current$)
        setBoundary$(form$.statement$, "begin", start_date$, false)
        setBoundary$(form$.statement$, "end", end_date$, true)
        setBoundary$(form$.periodic$, "begin", start_date$, false)
        setBoundary$(form$.periodic$, "end", end_date$, true)
        const warehouses$ = form$.scope$ === "north" ? [demo_warehouse.north$.ref$]
            : form$.scope$ === "south" ? [demo_warehouse.south$.ref$]
                : form$.scope$ === "empty" ? []
                    : [demo_warehouse.north$.ref$, demo_warehouse.south$.ref$]
        form$.statement$.set_parameter$("warehouses", warehouses$)
        setPeriodicity$(form$.periodic$, form$.grain$)
        DynRecorderCol$.visible$ = form$.grain$ === "recorder"
        DynPeriodCol$.visible$ = form$.grain$ !== "none"
        Bounds$.formatted_title$ = formattedString$(
            "Active window: ",
            {text$: formatStandardPeriod$(current$, undefined, "All time"), font$: {bold$: true}},
            " (" + (start_date$ ? start_date$.toISOString().slice(0, 10) : "open") + " → " + (end_date$ ? end_date$.toISOString().slice(0, 10) : "open") + ") · Jump to ",
            {text$: "Jan 2025", link$: "#jan-2025", onClick$: () => setPreset$(sys_standard_period_variant.this_month$, "2025-01-15T00:00:00.000Z")},
            " · ",
            {text$: "Q1 2025", link$: "#q1-2025", onClick$: () => setPreset$(sys_standard_period_variant.this_quarter$, "2025-01-15T00:00:00.000Z")},
            " · ",
            {text$: "All time", link$: "#open", onClick$: () => setPreset$(sys_standard_period_variant.custom$)},
        )
        if (refresh$) {
            if (Statement$.source_$) void Statement$.refresh_$()
            if (Periodic$.source_$) void Periodic$.refresh_$()
        }
    }

    applyParams$(false)
    use$(path_$.period$, path_$.scope$, path_$.grain$)(() => applyParams$(true))

    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_stock_turnovers.tsx",
            proves$: "Query opening balance, receipts, expenses, net turnover and closing balance directly from an accumulation register with a standard reporting period and list filter.",
            steps$: [
                "Use the **‹** and **›** arrows on **Reporting period** or pick a quarter to shift the `BalanceAndTurnovers` window.",
                "Switch **Warehouse list** between **North + South**, **North only** and **Empty list** to test `warehouse$ IN (&warehouses)`.",
                "Open **Dynamic periodicity** and toggle **Summary**, **Day**, **Ten days**, **Month** and **Recorder** on the same register view.",
            ],
            excerpt$: "stock_turnovers",
            contract$: "PostgreSQL compiles `BalanceAndTurnovers` into security-invoker SQL using the caller's row-level policies. An empty `IN (&warehouses)` list matches zero rows without special-case SQL.",
        })}
        <Intro$ title$="Inspect opening balance, receipts, issues, net turnover and closing balance from demo_sku_stock using the compiled BalanceAndTurnovers virtual table." class_name$={styles.exercise}/>
        <Controls$ group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <Period$ empty_caption$="All time" title$="Reporting period" data_path$={path_$.period$}
                extended_tooltip$="Resolves 30 standard calendar and rolling periods into UTC boundaries for &begin and &end."
                tooltip_representation$={ui_enum_tooltip_representation.button$}/>
        </Controls$>
        <Bounds$ class_name$={styles.observation} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <ShowcasePages$>
            <StatementTab$ title$="Balance & turnovers">
                <StatementGuide$ title$="Compiled virtual-table query: demo_sku_stock.BalanceAndTurnovers(&begin, &end, Month, RecordsAndPeriodBoundaries, warehouse$ IN (&warehouses)). Negative net turnovers highlight automatically." class_name$={styles.observation}/>
                <Scope$ title$="Warehouse list" choice_list$={scopeChoices$} data_path$={path_$.scope$}
                    radio_button_variant$={ui_enum_radio_button_variant.tumbler$} equal_columns_width$/>
                <Statement$ data_path$={path_$.statement$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={styles.records}>
                    <StatementBar$ auto_fill$ command_source$={Statement$}/>
                    <PeriodCol$ title$="Period" data_path$={Statement$.rowPath_$.period$} width$={14} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <WarehouseCol$ title$="Warehouse" data_path$={Statement$.rowPath_$.warehouse$} width$={18} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <SkuCol$ title$="SKU" data_path$={Statement$.rowPath_$.sku$} width$={24}/>
                    <OpeningCol$ title$="Opening" data_path$={Statement$.rowPath_$.quantity_opening_balance$} width$={12} mark_negatives$/>
                    <ReceiptCol$ title$="Receipt" data_path$={Statement$.rowPath_$.quantity_receipt$} width$={12}/>
                    <ExpenseCol$ title$="Expense" data_path$={Statement$.rowPath_$.quantity_expense$} width$={12}/>
                    <TurnoverCol$ title$="Net turnover" data_path$={Statement$.rowPath_$.quantity_turnover$} width$={14} mark_negatives$/>
                    <ClosingCol$ title$="Closing balance" data_path$={Statement$.rowPath_$.quantity_closing_balance$} width$={14} mark_negatives$ fixing_in_table$={ui_enum_fixing_in_table.right$}/>
                </Statement$>
            </StatementTab$>
            <PeriodicTab$ title$="Dynamic periodicity">
                <PeriodicGuide$ title$="Declarative register_source$ view without handwritten SQL: switch granularity at runtime from Summary (None) to Day, Week, Ten days, Month, Quarter or Recorder." class_name$={styles.observation}/>
                <Grain$ title$="Periodicity" choice_list$={grainChoices$} data_path$={path_$.grain$}
                    radio_button_variant$={ui_enum_radio_button_variant.tumbler$}/>
                <Periodic$ data_path$={path_$.periodic$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={styles.records}>
                    <PeriodicBar$ auto_fill$ command_source$={Periodic$}/>
                    <DynPeriodCol$ title$="Period" data_path$={Periodic$.rowPath_$.period$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <DynRecorderCol$ title$="Document" data_path$={Periodic$.rowPath_$.recorder$} width$={22}/>
                    <DynWarehouseCol$ title$="Warehouse" data_path$={Periodic$.rowPath_$.warehouse$} width$={18}/>
                    <DynSkuCol$ title$="SKU" data_path$={Periodic$.rowPath_$.sku$} width$={24}/>
                    <DynOpeningCol$ title$="Opening" data_path$={Periodic$.rowPath_$.quantity_opening_balance$} width$={12} mark_negatives$/>
                    <DynReceiptCol$ title$="Receipt" data_path$={Periodic$.rowPath_$.quantity_receipt$} width$={12}/>
                    <DynExpenseCol$ title$="Expense" data_path$={Periodic$.rowPath_$.quantity_expense$} width$={12}/>
                    <DynTurnoverCol$ title$="Net turnover" data_path$={Periodic$.rowPath_$.quantity_turnover$} width$={14} mark_negatives$/>
                    <DynClosingCol$ title$="Closing balance" data_path$={Periodic$.rowPath_$.quantity_closing_balance$} width$={14} mark_negatives$ fixing_in_table$={ui_enum_fixing_in_table.right$}/>
                </Periodic$>
            </PeriodicTab$>
        </ShowcasePages$>
    </Form$>
}
