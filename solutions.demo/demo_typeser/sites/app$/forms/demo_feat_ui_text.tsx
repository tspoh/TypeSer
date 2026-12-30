import {attr_scalar, md_form, sys_include_in_interface, sys_string100, sys_timestamp} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_month, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_subsystems, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_form_command} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_form_item_title_location, ui_enum_item_horizontal_location} from "typeser/ui-enums";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_ui_text
export class demo_feat_ui_text extends md_form {
    declare label$: string
    declare code$: string
    declare notes$: string
    declare markdown_notes$: string
    declare month$: Date
    declare completed$: Date
    declare due$: Date
    declare rate$: number
    declare first$: number
    declare second$: number
    declare summary$: string
    declare hours$: number
    declare validation_summary$: string
    declare validation_hours$: number
    declare validation_phone$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-text", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, navigation_text$: "Markdown visual and source editor, input masks, dates, rounding, fill checks", code$: 2210, description$: "Inputs, Markdown, masks & validation"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({label$: {role: attr_scalar, type: demo_field_short_text, code$: 1, description$: "Short label"}, code$: {role: attr_scalar, type: demo_field_code, code$: 2, description$: "Build code"}, notes$: {role: attr_scalar, type: demo_field_notes, code$: 3, description$: "Release notes"}, markdown_notes$: {role: attr_scalar, type: demo_field_markdown, code$: 4, description$: "Release notes"}, month$: {role: attr_scalar, type: demo_feat_ui_month, code$: 5, description$: "Review month"}, completed$: {role: attr_scalar, type: sys_timestamp, code$: 6, description$: "Completed at"}, due$: {role: attr_scalar, type: demo_feat_ui_date, code$: 7, description$: "Due date"}, rate$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 8, description$: "Hourly rate"}, first$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 9, description$: "First line hours"}, second$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 10, description$: "Second line hours"}, summary$: {role: attr_scalar, type: sys_string100, code$: 11, description$: "Summary"}, hours$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 12, description$: "Hours"}, validation_summary$: {role: attr_scalar, type: sys_string100, code$: 13, description$: "Summary"}, validation_hours$: {role: attr_scalar, type: demo_feat_ui_hours, code$: 14, description$: "Estimated hours"}, validation_phone$: {role: attr_scalar, type: sys_string100, code$: 15, description$: "Contact phone"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {TextTab$, MarkdownTab$, DatesTab$, RoundingTab$, LayoutTab$, ValidationTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    let showingValidation$ = false
    form$.use$(ShowcasePages$.path$.current_page$)(page$ => {
        const selected$ = page$ === ValidationTab$
        if (selected$ === showingValidation$) return
        showingValidation$ = selected$
        if (!selected$) form$.close_fill_check_pane_$()
    })
    return <Form$ auto_fill_check$ on_fill_check_processing$={event$ => {
        if (form$.validation_hours$ <= 0) event$.report_error_$(form$.path_$.validation_hours$, "The estimate must be greater than zero.")
    }}>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_ui_text.tsx",
            proves$: "Use metadata to control length, numeric precision, dates, Markdown and required values on a form.",
            steps$: [
                "On **Markdown**, edit the source and compare the formatted label with the stored text.",
                "On **Validation**, choose **Check estimate**. Follow the messages to the missing fields, then check again.",
            ],
            excerpt$: "ui_text",
            contract$: "The field's declared type controls both editor normalization and serialization to the server. A calendar date and a timestamp keep their own precision.",
        })}
        <ShowcasePages$>
            <MarkdownTab$ title$="Markdown">{MarkdownPage$(form$)}</MarkdownTab$>
            <TextTab$ title$="Text">{TextPage$(form$)}</TextTab$>
            <DatesTab$ title$="Dates">{DatesPage$(form$)}</DatesTab$>
            <RoundingTab$ title$="Numbers">{RoundingPage$(form$)}</RoundingTab$>
            <LayoutTab$ title$="Layout">{LayoutPage$(form$)}</LayoutTab$>
            <ValidationTab$ title$="Validation">{ValidationPage$(form$)}</ValidationTab$>
        </ShowcasePages$>
    </Form$>
}

function TextPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {Guide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Label$, Code$, Notes$} = createMaterializedItems_$(sys_ui_f_field_input)
    form$.notes$ = "Warehouse rollout\nCheck the receiving desk before the next shift."
    return <>
        <Guide$ markdown$ class_name$={styles.observation} title$="With the editor settings on **Auto**, the domain limits Short label to 12 characters and makes Release notes a multiline field. Try a second line in the notes. Tracking code adds a six-digit input mask on this form."/>
        <Label$ data_path$={path_$.label$}/>
        <Code$ title$="Tracking code" width$={16} mask$="999999" data_path$={path_$.code$}/>
        <Notes$ data_path$={path_$.notes$} horizontal_stretch$ auto_max_width$={false} max_width$={64} height$={5} vertical_stretch$={false}/>

    </>
}

function MarkdownPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {Observe$, LabelTitle$, SourceTitle$} = createMaterializedItems_$(Decoration)
    const {MarkdownNotes$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Try$, Formatted$, Source$} = createMaterializedItems_$(sys_ui_f_field_label)
    form$.markdown_notes$ = [
        "## Warehouse release", "", "The mobile release is ready for review.", "",
        "- **Fixed** offline editing", "- Added a `status` column", "",
        "| Review item | Status | Example |", "| --- | :---: | --- |",
        "| Command menu | **Ready** | [Reactive forms](/feature-reactive) |",
        "| Input validation | In review | [Inputs and validation](/feature-text) |", "",
        "```ts", "const releaseReady = true", "```",
    ].join("\n")
    return <>
        <Try$ markdown$ class_name$={styles.observation} title$="Leave the editor on **Auto** and bind it to a Markdown domain. The field opens a visual editor and a label bound to the same value renders the formatting. Select a table cell and choose **Table → Insert row below**, or use **Continue writing…** to add a paragraph."/>
        <Observe$ class_name$={styles.observation} title$="Choose All actions → Edit Markdown source to edit the markup, then Visual editor to return. Leave the field or press Ctrl+Enter (⌘+Enter on Mac) to update the two labels below."/>
        <MarkdownNotes$ html_id$="release-notes-editor" data_path$={path_$.markdown_notes$} horizontal_stretch$ auto_max_width$={false} max_width$={76} title_location$={ui_enum_form_item_title_location.top$}/>
        <LabelTitle$ class_name$={styles.section} title$="Formatted label"/>
        <Formatted$ html_id$="release-notes-label" data_path$={path_$.markdown_notes$} horizontal_stretch$ auto_max_width$={false} max_width$={76}/>
        <SourceTitle$ class_name$={styles.section} title$="Markdown source"/>
        <Source$ html_id$="release-notes-source" data_path$={path_$.markdown_notes$} markdown$={false} class_name$={styles.output}/>

    </>
}

function DatesPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {DatesGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Values$} = createMaterializedItems_$(Decoration)
    const {Due$, Month$, Completed$} = createMaterializedItems_$(sys_ui_f_field_input)
    const sample$ = new Date("2026-05-20T15:30:00.000Z")
    form$.due$ = sample$
    form$.month$ = sample$
    form$.completed$ = sample$
    const showValues$ = () => {
        Values$.title$ = [form$.due$, form$.month$, form$.completed$].map(value$ => value$.toISOString()).join(" · ")
    }
    form$.use$(path_$.due$, path_$.month$, path_$.completed$)(showValues$)
    showValues$()
    return <>
        <DatesGuide$ markdown$ class_name$={styles.observation} title$="With **Auto**, each domain sets the editor’s precision. Due date keeps the day, Review month keeps the month, and Completed at includes the time. Change a date and compare the three stored UTC values below."/>
        <Due$ data_path$={path_$.due$}/>
        <Month$ data_path$={path_$.month$}/>
        <Completed$ data_path$={path_$.completed$}/>
        <Values$/>

    </>
}

function RoundingPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {RoundingGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Rate$, First$, Second$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Amounts$, Total$} = createMaterializedItems_$(Decoration)
    form$.rate$ = 40.50
    form$.first$ = 0.25
    form$.second$ = 0.25
    const calculate$ = () => {
        const rateCents$ = Math.round(form$.rate$ * 100)
        const lineCents$ = (hours$: number) => Math.floor((Math.round(hours$ * 100) * rateCents$ + 50) / 100)
        const first$ = lineCents$(form$.first$)
        const second$ = lineCents$(form$.second$)
        Amounts$.title$ = "Line amounts · $" + (first$ / 100).toFixed(2) + " and $" + (second$ / 100).toFixed(2)
        Total$.title$ = "Total · $" + ((first$ + second$) / 100).toFixed(2)
    }
    form$.use$(path_$.rate$, path_$.first$, path_$.second$)(calculate$)
    calculate$()
    return <>
        <RoundingGuide$ markdown$ class_name$={styles.observation} title$="With **Auto**, the hours domain gives all three editors two decimal places and accepts unsigned values. At $40.50 per hour each quarter-hour line rounds to $10.13. Change the second line to half an hour to bring the total to $30.38."/>
        <Rate$ data_path$={path_$.rate$}/><First$ data_path$={path_$.first$}/><Second$ data_path$={path_$.second$}/>
        <Amounts$/><Total$/>

    </>
}

function LayoutPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {LayoutGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Row$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Summary$, Hours$} = createMaterializedItems_$(sys_ui_f_field_input)
    form$.summary$ = "Partner review"
    form$.hours$ = 2.50
    return <>
        <LayoutGuide$ markdown$ class_name$={styles.observation} title$="With **Auto**, the text and hours domains supply the editor and its value format. The form can still set the width. Resize this page to compare the flexible Summary field with the fixed-width Hours field."/>
        <Row$ group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <Summary$ data_path$={path_$.summary$} width$={24} horizontal_stretch$ auto_max_width$={false} title_location$={ui_enum_form_item_title_location.top$}/>
            <Hours$ data_path$={path_$.hours$} width$={8} horizontal_stretch$={false} horizontal_align$={ui_enum_item_horizontal_location.right$} title_location$={ui_enum_form_item_title_location.top$}/>
        </Row$>

    </>
}

function ValidationPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {ValidationGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {ValidationSummary$, ValidationPhone$, ValidationHours$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Check$} = createMaterializedItems_$(sys_ui_f_button)
    const {Result$} = createMaterializedItems_$(Decoration)
    form$.validation_hours$ = 1.25
    form$.use$(path_$.validation_summary$, path_$.validation_phone$, path_$.validation_hours$)(() => { Result$.title$ = "" })
    return <>
        <ValidationGuide$ markdown$ class_name$={styles.observation} title$="**Auto** uses the editor and precision from the field’s domain. This form requires a summary, a ten-digit phone number and a positive estimate. Choose **Check estimate**, then follow the arrows or select a message to reach its field. Type only the digits of **2025550146**. The mask adds the parentheses and dash as you type, and the field stores ten digits. Fill Summary and choose **Check estimate**."/>
        <ValidationSummary$ data_path$={path_$.validation_summary$} width$={32} auto_mark_incomplete$/>
        <ValidationPhone$ data_path$={path_$.validation_phone$} width$={22} mask$="(999) 999-9999" regexp$="^[0-9]{10}$" auto_mark_incomplete$/>
        <ValidationHours$ data_path$={path_$.validation_hours$} width$={16}/>
        <Check$ command$={sys_ui_form_command.adjust_value$({title$: "Check estimate", action$: async () => {
            if (await form$.check_filling_$()) Result$.title$ = "Accepted " + form$.validation_hours$ + " hours for " + form$.validation_summary$
            else Result$.title$ = "Correct the marked fields and check the draft again."
        }})}/>
        <Result$/>

    </>
}
