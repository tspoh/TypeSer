import {md_form, sys_data_time, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_counterparty, demo_counterparty_balance_input, demo_debt_kind, demo_payment, demo_payment_kind, trigger, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty_balance_result, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_subsystems, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_usual} from "typeser/ui-items";
import {Decoration} from "typeser/ui/decoration";
import type {Ref} from "typeser/ref";
import {isEmptyRef$, refGuid$, sameRef$} from "typeser/ref";
import {formCommand$} from "typeser/commands";
import {path} from "typeser/metadata/path";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {formatUsd$, isReadOnlySession$} from "../../../shared-ui/commerce-format";
import styles from "../../../shared-ui/work-features.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_payment$form_object
export class demo_payment$form_object extends md_form {
    static readonly owner$: typeof demo_payment
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_payment, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, main_object_form$: true, code$: 3536, description$: "Payment"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_payment$form_object extends demo_payment {
    parameters$: Sys_ui_form_parameters & {main$: demo_payment}
}

function FormJSX(form$: FForm<Form>) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Header$, BalanceBar$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Operation$, Number$, Date$, Counterparty$, Amount$, Comment$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {FillBalance$} = createMaterializedItems_$(sys_ui_f_button)
    const {BalanceInfo$} = createMaterializedItems_$(Decoration)
    const {Guide$} = createMaterializedItems_$(sys_ui_f_field_label)

    const readOnly$ = isReadOnlySession$(form$, demo_payment)
    let balanceRev$ = 0
    let available$: {value$: number; current$: () => boolean} | undefined

    const isCustomer$ = () => sameRef$(form$.operation$, demo_payment_kind.customer_payment$)
    const isSupplier$ = () => sameRef$(form$.operation$, demo_payment_kind.supplier_payment$)

    const syncRoleFilter$ = () => {
        const contribution$ = sameRef$(form$.operation$, demo_payment_kind.owner_contribution$)
        Counterparty$.read_only$ = readOnly$ || contribution$
        if (contribution$) {
            Counterparty$.title$ = "Owner"
            Counterparty$.choice_parameters$ = []
            if (!readOnly$ && !sameRef$(form$.counterparty$, demo_counterparty.owner$)) {
                form$.counterparty$ = demo_counterparty.getRef$(refGuid$(demo_counterparty.owner$))
            }
        } else if (isCustomer$()) {
            Counterparty$.title$ = "Customer"
            Counterparty$.choice_parameters$ = [{parameter$: {field$: {root_type$: demo_counterparty, path$: path<typeof demo_counterparty>().is_customer$}}, value$: true}]
        } else if (isSupplier$()) {
            Counterparty$.title$ = "Supplier"
            Counterparty$.choice_parameters$ = [{parameter$: {field$: {root_type$: demo_counterparty, path$: path<typeof demo_counterparty>().is_supplier$}}, value$: true}]
        } else {
            Counterparty$.title$ = "Counterparty"
            Counterparty$.choice_parameters$ = []
        }
    }

    const loadBalance$ = async () => {
        const rev$ = ++balanceRev$
        available$ = undefined
        BalanceInfo$.title$ = ""
        BalanceInfo$.visible$ = false
        FillBalance$.visible$ = FillBalance$.enabled$ = false

        const {counterparty$, operation$, date$, version$} = form$
        const payment$ = form$.parameters$.main$.ref$
        const customer$ = isCustomer$()
        if (isEmptyRef$(counterparty$) || (!customer$ && !isSupplier$()) ||
            date$.getTime() === sys_data_time.empty_value_$.getTime()) return
        const current$ = () => !form$.lifetime_signal_$.aborted && rev$ === balanceRev$ &&
            sameRef$(operation$, form$.operation$) && sameRef$(counterparty$, form$.counterparty$) &&
            date$.getTime() === form$.date$.getTime() && version$ === form$.version$ &&
            sameRef$(payment$, form$.parameters$.main$.ref$)
        const debtKind$ = customer$ ? demo_debt_kind.receivable$ : demo_debt_kind.payable$
        try {
            const reply$ = await callCustomTrigger$(trigger.demo_counterparty_balance$, demo_counterparty_balance_input.adjust_value$({
                counterparty$, debt_kind$: debtKind$.ref$, as_of$: date$, exclude_payment$: payment$,
            }))
            if (!current$() || !reply$.ok || !reply$.data.visible$) return
            const value$ = reply$.data.balance$
            available$ = {value$, current$}
            const label$ = customer$ ? "Customer receivable available" : "Supplier payable available"
            BalanceInfo$.title$ = label$ + " at payment date: " + formatUsd$(value$)
            BalanceInfo$.visible$ = true
            FillBalance$.visible$ = FillBalance$.enabled$ = !readOnly$ && value$ > 0
        } catch {
            if (!current$()) return
            BalanceInfo$.title$ = "Balance unavailable. Check the payment details and try again."
            BalanceInfo$.visible$ = true
        }
    }

    const fillRemaining$ = () => {
        if (!available$?.current$() || available$.value$ <= 0 || isReadOnlySession$(form$, demo_payment)) return
        form$.amount$ = available$.value$
    }

    if (isEmptyRef$(form$.parameters$.main$.ref$) && isEmptyRef$(form$.operation$)) {
        form$.operation$ = demo_payment_kind.getRef$(refGuid$(demo_payment_kind.supplier_payment$))
    }
    syncRoleFilter$()
    void loadBalance$()

    use$(path_$.operation$)(() => {
        if ((isCustomer$() || isSupplier$()) && sameRef$(form$.counterparty$, demo_counterparty.owner$)) {
            form$.counterparty$ = demo_counterparty.getRef$()
        }
        syncRoleFilter$()
    })
    use$(path_$.operation$, path_$.counterparty$, path_$.date$, path_$.ref$, path_$.version$)(() => {
        void loadBalance$()
    })

    return <Form$ auto_fill_check$>
        <Commands$/>
        <Header$ class_name$={styles.documentHeader} show_title$={false}>
            <Operation$ title$="Operation" data_path$={path_$.operation$} auto_mark_incomplete$/>
            <Number$ title$="Payment number" data_path$={path_$.code$} width$={16}/>
            <Date$ title$="Date" data_path$={path_$.date$} width$={24}/>
            <Counterparty$ data_path$={path_$.counterparty$} auto_mark_incomplete$/>
            <Amount$ title$="Amount (USD)" data_path$={path_$.amount$} auto_mark_incomplete$/>
        </Header$>
        <BalanceBar$ show_title$={false}>
            <BalanceInfo$ visible$={BalanceInfo$.visible$}/>
            <FillBalance$ command$={formCommand$("Fill remaining balance", fillRemaining$, {modifies_stored_data$: true})}/>
        </BalanceBar$>
        <Comment$ title$="Comment" data_path$={path_$.comment$} horizontal_stretch$ auto_max_width$={false}/>
        {!readOnly$ && <Guide$ markdown$ title$="**Customer payment** reduces accounts receivable. **Supplier payment** reduces accounts payable. Neither can exceed the open balance on the payment date. **Owner contribution** increases cash and equity without affecting profit."/>}
    </Form$>
}
