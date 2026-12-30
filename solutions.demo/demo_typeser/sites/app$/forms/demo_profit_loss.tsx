import {attr_ref, attr_table, attr_unknown, md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {sameRef$, type Ref} from "typeser/ref";
import {attr_table_wrapper} from "typeser/tree-wrappers";
import {demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_subsystems, demo_warehouse, trigger, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template} from "../md";
import {Decoration, formattedString$} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_field_period, sys_ui_f_group_command_bar, sys_ui_f_group_usual, sys_ui_f_table_view} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_row_actions_show_type} from "typeser/ui-enums";
import {formatStandardPeriod$, resolveStandardPeriod$, sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {operationResponseError$} from "src/platform/runtime/operation-messages";
import {formCommand$, withObjectCommandErrors$} from "typeser/commands";
import {formatMarginPct$, formatUsd$, navigateAppRoute$, reportDayEnd$} from "../../../shared-ui/commerce-format";
import {printTabularReport$, type TabularReportRow$} from "../../../shared-ui/printing/report-print";
import {encodeAsOfQuery$, encodePeriodQuery$, initialReportPeriod$, parseReportPeriodParam$, readUrlSearchParams$, RefDrillLink$, reportFilterLabel$, resolveWarehouseFromParam$, resolveWarehouseOrEmpty$, shareReportQuery$, subscribeRouteSearchParams$} from "../../../shared-ui/report-helpers";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_profit_loss
export class demo_profit_loss extends md_form {
    declare period$: unknown
    declare warehouse$: Ref<demo_warehouse>
    declare expenses$: attr_table_wrapper<demo_profit_loss_expense>
    declare documents$: attr_table_wrapper<demo_profit_loss_doc>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "profit-and-loss", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.finance$, navigation_text$: "Revenue, COGS, gross profit, expenses by category, financial result, and source document drill-down", code$: 3535, description$: "Profit and loss"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({period$: {role: attr_unknown, type: null, code$: 1, description$: "Period"}, warehouse$: {role: attr_ref, type: demo_warehouse, code$: 2, description$: "Warehouse"}, expenses$: {role: attr_table, type: demo_profit_loss_expense, code$: 3, description$: "Expenses by category"}, documents$: {role: attr_table, type: demo_profit_loss_doc, code$: 4, description$: "Source documents"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Controls$, SummaryRow$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Refresh$, Print$} = createMaterializedItems_$(sys_ui_f_button)
    const {Period$} = createMaterializedItems_$(sys_ui_f_field_period)
    const {Warehouse$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Bounds$, DrillLinks$, Status$} = createMaterializedItems_$(Decoration)
    const {Statement$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {ExpensesTable$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.expenses$>)
    const {DocsTable$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.documents$>)
    const {ExpCat$, ExpAmt$, DocNum$, DocKind$, DocDate$, DocWh$, DocCp$, DocRev$, DocCogs$, DocSurplus$, DocExp$, DocNet$} = createMaterializedItems_$(sys_ui_f_field)

    form$.period$ = initialReportPeriod$(true, form$)
    const params$ = readUrlSearchParams$(form$)
    const initWh$ = resolveWarehouseFromParam$(demo_warehouse, params$?.get("warehouse") ?? null)
    if (initWh$) form$.warehouse$ = initWh$

    let rev$ = 0
    let snapshot$: {query$: string, subtitle$: string, data$: demo_profit_loss_result} | undefined
    const activeQuery$ = () => encodePeriodQuery$(form$.period$, form$.warehouse$)

    const setPreset$ = (variant$: sys_standard_period_variant, anchor$?: string) => {
        form$.period$ = sys_standard_period.adjust_value$({variant$, anchor_date$: anchor$ ? new Date(anchor$) : null})
    }

    const renderStatement$ = (data$: demo_profit_loss_result) => {
        const margin$ = data$.has_revenue$ ? formatMarginPct$(data$.gross_profit$, data$.revenue$) : "—"
        const lines$: string[] = [
            `| Line | Amount (USD) |`,
            `|---|---:|`,
            `| **Revenue** | ${formatUsd$(data$.revenue$)} |`,
            `| **Cost of goods sold (COGS)** | ${formatUsd$(data$.cogs$)} |`,
            `| **Gross profit** (Margin ${margin$}) | **${formatUsd$(data$.gross_profit$)}** |`,
        ]
        if (data$.other_income$ !== 0) {
            lines$.push(`| **Other income (Inventory surplus)** | ${formatUsd$(data$.other_income$)} |`)
        }
        lines$.push(`| **Operating expenses** | ${formatUsd$(data$.total_expenses$)} |`)
        lines$.push(`| **Net profit** | **${formatUsd$(data$.net_profit$)}** |`)
        Statement$.title$ = lines$.join("\n")

        // Keep bound row instances alive when the same categories get new amounts.
        const rows$ = [...form$.expenses$.iterate()]
        const expenses$ = [...data$.expenses$]
        const reuse$ = rows$.length === expenses$.length && rows$.every((row$, index$) =>
            sameRef$(row$.category$, expenses$[index$].category$))
        if (!reuse$) form$.expenses$.clear()
        expenses$.forEach((row$, index$) => {
            if (reuse$) {
                rows$[index$].category_name$ = row$.category_name$
                rows$[index$].amount$ = row$.amount$
            } else {
                form$.expenses$.addLast({category$: row$.category$, category_name$: row$.category_name$, amount$: row$.amount$})
            }
        })
        form$.documents$.clear()
        for (const doc$ of data$.documents$) {
            form$.documents$.addLast({
                document$: doc$.document$,
                number$: doc$.number$,
                kind_name$: doc$.kind_name$,
                date$: doc$.date$,
                warehouse_name$: doc$.warehouse_name$,
                counterparty_name$: doc$.counterparty_name$,
                revenue$: doc$.revenue$,
                cogs$: doc$.cogs$,
                other_income$: doc$.other_income$,
                expense$: doc$.expense$,
                net_effect$: doc$.net_effect$,
            })
        }
    }

    const load$ = async () => {
        const currentRev$ = ++rev$
        snapshot$ = undefined
        Print$.enabled$ = SummaryRow$.visible$ = DocsTable$.visible$ = false
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        const {start_date$, end_date$} = resolveStandardPeriod$(current$)
        const periodWhQuery$ = encodePeriodQuery$(current$, form$.warehouse$)
        shareReportQuery$(form$, periodWhQuery$)
        const subtitle$ = "Period: " + formatStandardPeriod$(current$, undefined, "All time")
            + reportFilterLabel$("Warehouse", form$.warehouse$) + " · All amounts in USD"
        const periodOnlyQuery$ = encodePeriodQuery$(current$)
        const asOfQuery$ = encodeAsOfQuery$(current$, form$.warehouse$)
        const salesHref$ = "/sales-profit" + periodWhQuery$
        const expensesHref$ = "/expenses-by-category" + periodWhQuery$
        const custHref$ = "/customer-balances" + periodOnlyQuery$
        const suppHref$ = "/supplier-balances" + periodOnlyQuery$
        const valHref$ = "/inventory-valuation" + asOfQuery$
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
        DrillLinks$.formatted_title$ = formattedString$(
            "Related reports: ",
            {text$: "Sales & gross profit", link$: salesHref$, onClick$: () => navigateAppRoute$(form$, salesHref$)},
            " · ",
            {text$: "Expenses by category", link$: expensesHref$, onClick$: () => navigateAppRoute$(form$, expensesHref$)},
            " · ",
            {text$: "Customer balances", link$: custHref$, onClick$: () => navigateAppRoute$(form$, custHref$)},
            " · ",
            {text$: "Supplier balances", link$: suppHref$, onClick$: () => navigateAppRoute$(form$, suppHref$)},
            " · ",
            {text$: "Inventory valuation", link$: valHref$, onClick$: () => navigateAppRoute$(form$, valHref$)},
        )
        Status$.title$ = "Calculating…"
        Status$.visible$ = true
        try {
            const input$ = demo_profit_loss_input.adjust_value$({
                begin$: start_date$ ?? new Date("0001-01-01T00:00:00.000Z"),
                end$: end_date$ ? reportDayEnd$(end_date$) : new Date("0001-01-01T00:00:00.000Z"),
                warehouse$: form$.warehouse$,
            })
            const reply$ = await callCustomTrigger$(trigger.demo_profit_loss_report$, input$)
            if (currentRev$ !== rev$ || form$.lifetime_signal_$.aborted || activeQuery$() !== periodWhQuery$) return
            if (!reply$.ok) throw operationResponseError$({msg: reply$.msg}, "Could not load profit and loss.")
            renderStatement$(reply$.data)
            snapshot$ = {query$: periodWhQuery$, subtitle$, data$: reply$.data}
            Print$.enabled$ = SummaryRow$.visible$ = DocsTable$.visible$ = true
            Status$.title$ = ""
            Status$.visible$ = false
        } catch (error$) {
            if (currentRev$ === rev$ && !form$.lifetime_signal_$.aborted) {
                Status$.title$ = error$ instanceof Error ? error$.message : String(error$)
                Status$.visible$ = true
            }
        }
    }

    const print$ = () => withObjectCommandErrors$(form$, async () => {
        if (!snapshot$ || snapshot$.query$ !== activeQuery$()) return
        const {data$: latest$, subtitle$} = snapshot$
        const rows$: TabularReportRow$[] = [
            {cells$: ["Revenue", latest$.revenue$]},
            {cells$: ["Cost of goods sold (COGS)", latest$.cogs$]},
            {style$: "section", cells$: [`Gross profit (Margin ${latest$.has_revenue$ ? formatMarginPct$(latest$.gross_profit$, latest$.revenue$) : "—"})`, latest$.gross_profit$]},
        ]
        if (latest$.other_income$ !== 0) {
            rows$.push({cells$: ["Other income (Inventory surplus)", latest$.other_income$]})
        }
        rows$.push({style$: "section", cells$: ["Operating expenses", latest$.total_expenses$]})
        for (const exp$ of latest$.expenses$) {
            rows$.push({cells$: ["  " + exp$.category_name$, exp$.amount$]})
        }
        rows$.push({style$: "total", cells$: ["Net profit", latest$.net_profit$]})
        await printTabularReport$(
            form$,
            "Profit and loss",
            subtitle$,
            [
                {title$: "Line", widthMm$: 130, kind$: "text"},
                {title$: "Amount (USD)", widthMm$: 50, kind$: "money"},
            ],
            rows$,
        )
    }, "Print profit and loss")

    void load$()
    use$(path_$.period$, path_$.warehouse$)(() => { void load$() })
    subscribeRouteSearchParams$(form$, nextParams$ => {
        const nextPeriod$ = parseReportPeriodParam$(nextParams$)
        if (nextPeriod$) form$.period$ = nextPeriod$
        form$.warehouse$ = resolveWarehouseOrEmpty$(demo_warehouse, nextParams$.get("warehouse"))
    })

    return <Form$ title$="Profit and loss" auto_title$={false}>
        <Controls$ class_name$={styles.pnlToolbar} group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <Period$ empty_caption$="All time" title$="Period" data_path$={path_$.period$}/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$}/>
            <Actions$ auto_fill$={false} hide_all_actions$>
                <Refresh$ command$={formCommand$("Refresh", () => { void load$() })}/>
                <Print$ enabled$={Print$.enabled$} command$={formCommand$("Print / XLSX", print$)}/>
            </Actions$>
        </Controls$>
        <Bounds$ class_name$={styles.pnlStrip} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <DrillLinks$ class_name$={styles.pnlStrip} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <Status$ visible$={Status$.visible$}/>
        <SummaryRow$ visible$={SummaryRow$.visible$} class_name$={styles.pnlSummaryGrid} group$={ui_enum_child_form_items_group.horizontal_if_possible$} show_title$={false}>
            <Statement$ class_name$={styles.pnlStatement} markdown$/>
            <ExpensesTable$ class_name$={styles.pnlExpenses} title$="Expenses by category" data_path$={path_$.expenses$} read_only$
                row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} height_in_table_rows$={4} vertical_stretch$={false} horizontal_stretch$>
                <ExpCat$ title$="Expense category" data_path$={ExpensesTable$.rowPath_$.category_name$} width$={18} horizontal_stretch$/>
                <ExpAmt$ title$="Amount (USD)" data_path$={ExpensesTable$.rowPath_$.amount$} width$={12}
                    custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.amount$)[0])}/>
            </ExpensesTable$>
        </SummaryRow$>
        <DocsTable$ visible$={DocsTable$.visible$} class_name$={styles.pnlDocs} title$="Source documents" data_path$={path_$.documents$} read_only$
            row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
            <DocNum$ title$="Document" data_path$={DocsTable$.rowPath_$.number$} width$={15}
                custom_table_cell$={(use$, row$) => <RefDrillLink$ form$={form$} refValue$={use$(row$.document$)[0]} label$={use$(row$.number$)[0]}/>}/>
            <DocNet$ title$="Net effect" data_path$={DocsTable$.rowPath_$.net_effect$} width$={11} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.net_effect$)[0])}/>
            <DocKind$ title$="Type" data_path$={DocsTable$.rowPath_$.kind_name$} width$={15}/>
            <DocDate$ title$="Date" data_path$={DocsTable$.rowPath_$.date$} width$={18}/>
            <DocWh$ title$="Warehouse" data_path$={DocsTable$.rowPath_$.warehouse_name$} width$={16}/>
            <DocCp$ title$="Counterparty" data_path$={DocsTable$.rowPath_$.counterparty_name$} width$={16} horizontal_stretch$/>
            <DocRev$ title$="Revenue" data_path$={DocsTable$.rowPath_$.revenue$} width$={11} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.revenue$)[0])}/>
            <DocCogs$ title$="COGS" data_path$={DocsTable$.rowPath_$.cogs$} width$={11} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.cogs$)[0])}/>
            <DocSurplus$ title$="Other income" data_path$={DocsTable$.rowPath_$.other_income$} width$={12} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.other_income$)[0])}/>
            <DocExp$ title$="Expenses" data_path$={DocsTable$.rowPath_$.expense$} width$={11} custom_table_cell$={(use$, row$) => formatUsd$(use$(row$.expense$)[0])}/>
        </DocsTable$>
    </Form$>
}
