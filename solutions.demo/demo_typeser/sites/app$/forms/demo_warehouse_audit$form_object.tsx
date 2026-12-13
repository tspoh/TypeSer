import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_attachment, demo_attachment_owner, demo_doc_valuation_input, demo_doc_valuation_result, demo_stock_balance_input, demo_warehouse_audit, demo_warehouse_audit_line, trigger, app_user, app_web_socket, configuration, demo_attachment_file, demo_attachment_name, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_line, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_request, demo_request_state, demo_sales, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_recorder, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_subsystems, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_document_ref, low_stock, sku_stock_template} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view} from "typeser/ui-items";
import {Decoration} from "typeser/ui/decoration";
import {ui_enum_column_edit_mode} from "typeser/ui-enums";
import {isEmptyRef$, refGuid$, type Ref} from "typeser/ref";
import {formCommand$} from "typeser/commands";

import {attachmentFilesTab$} from "../../../shared-ui/attachments";
import {readWarehouseStock$} from "../../../shared-ui/stock/warehouse-stock";
import {formatUsd$, isReadOnlySession$} from "../../../shared-ui/commerce-format";
import {createSkuLoader$, watchValuation$, lineCountCaption$, showWarehouseSeriesPrefix$, SkuDetail} from "../../../shared-ui/stock-document-ui";
import styles from "../../../shared-ui/work-features.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_warehouse_audit$form_object
export class demo_warehouse_audit$form_object extends md_form {
    static readonly owner$: typeof demo_warehouse_audit
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_warehouse_audit, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, main_object_form$: true, code$: 3574, description$: "Warehouse audit"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_warehouse_audit$form_object extends demo_warehouse_audit {
    parameters$: Sys_ui_form_parameters & {main$: demo_warehouse_audit}
}

function FormJSX(form$: FForm<Form>) {
    const loadSku$ = createSkuLoader$()
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$, LineCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Number$, Date$, Warehouse$, Comment$, Sku$, Plan$, Fact$, Unit$, SurplusPrice$, Code$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {Items$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Header$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Fill$} = createMaterializedItems_$(sys_ui_f_button)
    const {Message$, Prefix$, Summary$, ValuationLines$} = createMaterializedItems_$(Decoration)
    const {LineGuide$} = createMaterializedItems_$(sys_ui_f_field_label)

    const readOnly$ = isReadOnlySession$(form$, demo_warehouse_audit)
    const originalWarehouse$ = form$.warehouse$
    let revision$ = 0
    let valuation$: demo_doc_valuation_result | undefined

    Message$.visible$ = false
    Prefix$.visible$ = false
    ValuationLines$.visible$ = false

    const updateSummary$ = () => {
        const countText$ = lineCountCaption$([...form$.lines$].length)
        Sku$.footer_text$ = countText$
        const parts$: string[] = [countText$]
        if (valuation$?.visible$ && form$.posted$) {
            if (valuation$.total_cost$ > 0) parts$.push("Shortage expense " + formatUsd$(valuation$.total_cost$))
            if (valuation$.total_surplus$ > 0) parts$.push("Surplus valuation " + formatUsd$(valuation$.total_surplus$))
        }
        Summary$.title$ = parts$.join(" · ")
        if (valuation$?.visible$ && form$.posted$ && valuation$.lines$.firstRow) {
            const breakdown$: string[] = []
            for (const v$ of valuation$.lines$) {
                const items$: string[] = []
                if (v$.cost$ > 0) items$.push(`Shortage ${formatUsd$(v$.cost$)}`)
                if (v$.surplus$ > 0) items$.push(`Surplus ${formatUsd$(v$.surplus$)}`)
                if (items$.length) breakdown$.push(`Line ${v$.line_no$}: ${items$.join(" · ")}`)
            }
            ValuationLines$.title$ = breakdown$.join("  |  ")
            ValuationLines$.visible$ = breakdown$.length > 0
        } else {
            ValuationLines$.title$ = ""
            ValuationLines$.visible$ = false
        }
    }

    const loadValuation$ = watchValuation$(form$, trigger.demo_stock_document_valuation$, demo_doc_valuation_input, result$ => {
        valuation$ = result$
        updateSummary$()
    })

    const refreshPrefix$ = () => showWarehouseSeriesPrefix$(form$, originalWarehouse$, "AU-", Prefix$, Message$)
    void refreshPrefix$()
    updateSummary$()
    loadValuation$()

    use$(path_$.warehouse$)(() => {
        revision$++
        form$.lines$.clear()
        Message$.title$ = ""
        Message$.visible$ = false
        void refreshPrefix$()
    })
    use$(path_$.date$)(() => { revision$++ })
    use$(path_$.lines$.ver)(() => { updateSummary$() })
    use$(path_$.ref$, path_$.posted$, path_$.version$)(() => { loadValuation$() })

    const fill$ = async () => {
        const current$ = ++revision$
        if (isEmptyRef$(form$.warehouse$)) { Message$.title$ = "Select a warehouse first."; Message$.visible$ = true; return }
        try {
            const auditRef$ = demo_warehouse_audit.getRef$(refGuid$(form$.parameters$.main$))
            const rows$ = await readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, form$.warehouse$, auditRef$, form$.date$)
            if (current$ !== revision$ || form$.lifetime_signal_$.aborted) return
            const counted$ = new Map([...form$.lines$].map(row$ => [refGuid$(row$.sku$), {actual$: row$.actual$, surplus_price$: row$.surplus_price$}]))
            form$.lines$.clear()
            for (const row$ of rows$) {
                if (row$.folder_row$) continue
                const prev$ = counted$.get(refGuid$(row$.sku$))
                const actual$ = prev$?.actual$ ?? 0
                if (row$.quantity$ !== 0 || actual$ !== 0) {
                    form$.lines$.addLast({sku$: row$.sku$, plan$: row$.quantity$, actual$, surplus_price$: prev$?.surplus_price$ ?? 0})
                }
            }
            Message$.title$ = form$.lines$.firstRow ? "Plan filled. Enter the counted quantities." : "No stock at this warehouse."
            Message$.visible$ = true
            updateSummary$()
        } catch (error$) {
            if (current$ === revision$) {
                Message$.title$ = error$ instanceof Error ? error$.message : String(error$)
                Message$.visible$ = true
            }
        }
    }

    return <Form$ auto_fill_check$>
        <Commands$/>
        <Header$ class_name$={styles.documentHeader} show_title$={false}>
            <Number$ title$="Document number" data_path$={path_$.code$} width$={16}/>
            <Date$ default_item$ data_path$={path_$.date$} width$={24}/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$} auto_mark_incomplete$/>
        </Header$>
        <Prefix$ visible$={Prefix$.visible$}/>
        <Summary$/>
        <ValuationLines$ visible$={ValuationLines$.visible$}/>
        <Pages$ class_name$={styles.documentLines} vertical_stretch$ horizontal_stretch$><Items$ title$="Lines" vertical_stretch$ horizontal_stretch$>
            <LineCommands$ command_source$={Lines$}>
                <Fill$ command$={formCommand$("Fill quantity plan", fill$, {modifies_stored_data$: true})}/>
            </LineCommands$>
            <Message$ visible$={Message$.visible$}/>
            <Lines$ use_alternation_row_color$ data_path$={path_$.lines$} vertical_stretch$ horizontal_stretch$ footer$>
                <Sku$ title$="SKU" data_path$={Lines$.rowPath_$.sku$} width$={18} horizontal_stretch$ edit_mode$={ui_enum_column_edit_mode.directly$} footer_text$={Sku$.footer_text$}/>
                <Plan$ title$="Quantity plan" data_path$={Lines$.rowPath_$.plan$} width$={11} read_only$/>
                <Fact$ title$="Quantity fact" data_path$={Lines$.rowPath_$.actual$} width$={11} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Unit$ title$="Unit" data_path$={Lines$.rowPath_$.sku$.uom$} width$={10} read_only$ custom_table_cell$={(use$, row$: demo_warehouse_audit_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code={false}/>}/>
                <SurplusPrice$ title$="Surplus price (USD)" data_path$={Lines$.rowPath_$.surplus_price$} width$={13} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Code$ title$="SKU code" data_path$={Lines$.rowPath_$.sku$.code$} width$={9} read_only$ custom_table_cell$={(use$, row$: demo_warehouse_audit_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code/>}/>
            </Lines$>
            {!readOnly$ && <LineGuide$ markdown$ title$="**Warehouse audit.** Fill the plan, then enter counted quantities in **Quantity fact**. Shortages post at moving-average cost to *Inventory shortages*; surpluses with zero book stock require an explicit **Surplus price (USD)**."/>}
        </Items$>{attachmentFilesTab$(form$, demo_attachment, demo_attachment_owner)}</Pages$>
        <Comment$ title$="Comment" data_path$={path_$.comment$} horizontal_stretch$ auto_max_width$={false}/>
    </Form$>
}
