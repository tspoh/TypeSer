import {md_form} from "typeser";
import type {MdModelClassSpec, SpecStatic, SpecStaticValues, BL, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {sys_ui_skd_report, type SkdActionChoice$, type SkdAdditionalDetailActionsContext$, type SkdDetailProcessingContext$} from "typeser/skd/report-form";
import type {SkdFilterExpr$, SkdTypedValue$} from "typeser/skd/types";
import {demo_balance_sheet, demo_general_ledger, demo_income_statement, demo_trial_balance, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_subsystems, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import type {Ref} from "typeser/ref";

/*<<MD*/
export type Form = typeof demo_report_form
export class demo_report_form extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({additional_detail_actions$: ledgerActions$, on_detail_processing$: openLedger$, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({default_report_form$: true, code$: 3598, description$: "Financial report"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
    declare static readonly additional_detail_actions$: typeof ledgerActions$
    declare static readonly on_detail_processing$: typeof openLedger$
}
/*MD>>*/

function FormJSX(form$: FForm<typeof sys_ui_skd_report>) {
    return sys_ui_skd_report.render_form_$(form$)
}

function ledgerActions$(ctx$: SkdAdditionalDetailActionsContext$): SkdActionChoice$[] {
    if (!ctx$.action$.skd_action$ || ctx$.action$.ref ||
        ![demo_balance_sheet, demo_income_statement, demo_trial_balance].some(report$ => report$.code$ === ctx$.plan$?.reportTypeCode)) return []
    return [{id: "demo_open_ledger", label: "View ledger entries", kind: "custom"}]
}

// Source and target use the same public names. Logical IDs belong to the source schema only.
function ledgerFilter$(filter$: SkdFilterExpr$): SkdFilterExpr$ {
    if (filter$.kind === "group") return {...filter$, items: filter$.items.map(ledgerFilter$)}
    const {fieldIds, rightFieldIds, ...condition$} = filter$
    for (const field$ of [condition$.field, condition$.rightField]) {
        if (field$ && !["account$", "section$", "line$", "income_group$", "date$", "document_no$", "memo$"].includes(field$)) {
            throw new Error("Remove the statement amount filter before opening ledger entries.")
        }
    }
    return condition$
}

async function openLedger$(ctx$: SkdDetailProcessingContext$) {
    if (ctx$.choice$?.id !== "demo_open_ledger" || !ctx$.action$.skd_action$) return
    ctx$.standard_processing$ = false
    const details$ = await ctx$.client$.detailsRead({actionToken: ctx$.action$.skd_action$, sourceResultId: ctx$.resultId$ ?? undefined})
    if (!ctx$.plan$ || details$.sourceReportCode !== ctx$.plan$.reportCode) throw new Error("The source report has changed.")
    const params$: Record<string, SkdTypedValue$> = {...details$.activeParameters}
    const filters$ = details$.activeFilters.map(ledgerFilter$)
    for (const key$ of details$.groupKeys) {
        filters$.push(ledgerFilter$(key$.value.raw == null
            ? {kind: "cond", field: key$.field, op: "is_null"}
            : {kind: "cond", field: key$.field, op: "eq", value: key$.value}))
    }
    const field$ = details$.resourceField
    if (ctx$.plan$.reportTypeCode === demo_income_statement.code$) {
        filters$.push({kind: "cond", field: "income_group$", op: "is_not_null"})
    } else if (ctx$.plan$.reportTypeCode === demo_balance_sheet.code$) {
        params$.begin = {kind: "date", raw: "0001-01-01"}
        if (field$ === "assets$" || field$ === "claims$") {
            filters$.push({kind: "cond", field: "section$", op: field$ === "assets$" ? "eq" : "ne",
                value: {kind: "string", raw: "Current assets"}})
        }
    } else if (field$ === "debit$" || field$ === "credit$") {
        filters$.push({kind: "cond", field: field$, op: "gt", value: {kind: "decimal", raw: "0"}})
    } else if (field$?.startsWith("opening_") || field$?.startsWith("closing_")) {
        if (field$.startsWith("opening_")) {
            const before$ = new Date(String(params$.begin.raw) + "T00:00:00Z")
            before$.setUTCDate(before$.getUTCDate() - 1)
            params$.end = {kind: "date", raw: before$.toISOString().slice(0, 10)}
        }
        params$.begin = {kind: "date", raw: "0001-01-01"}
    }
    await ctx$.openReportTab$(demo_general_ledger, {
        variantName$: "Default", fixedParameters$: params$, lockedParameters$: Object.keys(params$),
        fixedFilters$: filters$, autoExecute$: true,
    })
}
