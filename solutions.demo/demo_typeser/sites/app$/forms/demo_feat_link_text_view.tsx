import {attr_dynamic_view, attr_scalar, md_form, sys_include_in_interface, sys_string} from "typeser";
import {demo_sku, demo_sku_kind, demo_subsystems, demo_uom, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_command_bar} from "typeser/ui-items";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_view_text_command} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import type {Ref} from "typeser/ref";
import {effectiveDynamicViewGrouping$} from "src/platform/query/dynamic-view-settings-context";
import {keyNames$} from "typeser/key-names";
import {ui_enum_table_representation} from "typeser/ui-enums";
import {formCommand$} from "typeser/commands"
import {featureGuide$} from "../../../shared-ui/feature-guide";


// auto code here:
/*<<MD*/
function sku_rows$() {
    return {
        ref$: "00000000-0000-0000-0000-000109cbffec",
        main_table$: demo_sku,
        custom_query$: true,
        key_fields$: [],
        settings$: [],
        data_parameters$: [],
        fields$: [{field$: {field$: keyNames$.ref$ as "ref$", logical_id$: 1}}, {field$: {field$: keyNames$.item_name$ as "item_name$", logical_id$: 2, source_field$: keyNames$.description$ as "description$"}}, {field$: {field$: keyNames$.sku_code$ as "sku_code$", logical_id$: 3, source_field$: keyNames$.code$ as "code$"}}, {field$: {field$: keyNames$.kind_name$ as "kind_name$", logical_id$: 4, source_type$: demo_sku_kind, source_field$: keyNames$.description$ as "description$"}}, {field$: {field$: keyNames$.unit_name$ as "unit_name$", logical_id$: 5, source_type$: demo_uom, source_field$: keyNames$.description$ as "description$"}}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT s.ref$, s.description$ AS item_name$, s.code$ AS sku_code$,
       k.description$ AS kind_name$, u.description$ AS unit_name$
FROM demo_sku s
LEFT JOIN demo_sku_kind k ON k.ref$ = s.kind$
LEFT JOIN demo_uom u ON u.ref$ = s.uom$
WHERE NOT s.is_group$`
        }:undefined,
    } as const
}

export type Form = typeof demo_feat_link_text_view
export class demo_feat_link_text_view extends md_form {
    declare sku_rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof sku_rows$>>>
    declare prompt$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-text-view", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.views$, navigation_text$: "BeforeView hook, natural language list commands, clarifications, HTTP hooks", code$: 2507, description$: "Text-to-View AI"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({sku_rows$: {role: attr_dynamic_view, type: sku_rows$, code$: 1}, prompt$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$} = form$
    const {Instructions$, WorkspaceTour$, Feedback$, Summary$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Apply$, Restart$, Ingredients$, Group$, Highlight$, Ask$, Decline$, Clear$} = createMaterializedItems_$(sys_ui_f_button)
    const {Items$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.sku_rows$>)
    const {Prompt$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {ItemName$, Code$, Kind$, Unit$} = createMaterializedItems_$(sys_ui_f_field)
    form$.prompt$ = "Item names descending"
    let busy$ = false
    let revision$ = 0
    let question$: {original$: string; text$: string; id$: string} | undefined
    const restart$ = () => {
        if (question$) form$.prompt$ = question$.original$
        question$ = undefined
        Feedback$.title$ = ""
        Prompt$.title$ = "List instruction"
        Restart$.visible$ = false
    }
    Restart$.visible$ = false
    const apply$ = async () => {
        if (busy$) return
        const typed$ = form$.prompt$, pending$ = question$
        if (!typed$.trim()) { Feedback$.title$ = pending$?.text$ ?? "Enter an instruction."; return }
        const prompt$ = pending$?.original$ ?? typed$
        busy$ = true
        Actions$.enabled$ = false
        try {
            const reply$ = await Items$.send_text_$(q_view_text_command.adjust_value$({
                text$: prompt$, operation_id$: crypto.randomUUID(), revision$: revision$,
                ...(pending$ && {original_text$: prompt$, question$: pending$.text$, reply$: typed$, clarification_id$: pending$.id$}),
            }), form$.lifetime_signal_$, () => form$.prompt$ === typed$ && question$ === pending$)
            if (!reply$) return
            revision$ = reply$.revision$
            if (reply$.clarification_id$) {
                question$ = {original$: prompt$, text$: reply$.question$, id$: reply$.clarification_id$}
                form$.prompt$ = ""
                Prompt$.title$ = "Your reply"
                Restart$.visible$ = true
            } else restart$()
            Feedback$.title$ = reply$.question$ || reply$.summary$
            const settings$ = form$.sku_rows$.settings$.firstRow
            Summary$.title$ = "Current settings · filters " + (settings$?.filter$?.items$.length ?? 0) +
                " · groups " + effectiveDynamicViewGrouping$(form$.sku_rows$).length +
                " · sort fields " + (settings$?.order$?.items$.length ?? 0) +
                " · appearance rules " + (settings$?.conditional_appearance$?.items$.length ?? 0)
        } finally {
            busy$ = false
            if (!form$.lifetime_signal_$.aborted) Actions$.enabled$ = true
        }
    }
    const preset$ = (phrase$: string, label$ = phrase$) => formCommand$(label$, async () => {
        if (busy$) return
        restart$()
        form$.prompt$ = phrase$
        await apply$()
    })
    return <Form$>
        {featureGuide$(form$, {
            source$: "triggers/feature_text-before_view.sql",
            proves$: "Turn a warehouse question into bounded settings on the SKU list and inspect what changed.",
            steps$: [
                "Run **Ingredients sorted by code**, then **Group by item kind**.",
                "Reset the view and run **Highlight boxes in yellow**. Compare the highlighted items and rule count.",
                "Run **Order item names**, answer **descending**, then choose **Test a blocked command**. Check that the item list stays intact.",
            ],
            excerpt$: "link_text_view",
            contract$: "PostgreSQL validates the proposed settings against the projected fields. These presets use the local planner and require no external key.",
        })}
        <Instructions$ title$="Try a preset or a supported phrase such as “Ingredients sorted by code”. This demo recognizes a fixed set of phrases. Settings combine until you reset the view."/>
        <WorkspaceTour$ title$="Play the AI Workspace tour on Showroom ↗"
            link$={"https://okhin.typeser.com/show-ai-workspace?reading_pause_ms=0&tour=ai&play=playing"} target$="_blank" rel$="noopener"/>
        <Prompt$ data_path$={path_$.prompt$} title$="List instruction" width$={42} horizontal_stretch$/>
        <Actions$ auto_fill$={false}>
            <Apply$ command$={formCommand$("Apply instruction", apply$)}/>
            <Ingredients$ command$={preset$("Ingredients sorted by code")}/>
            <Group$ command$={preset$("Group by item kind")}/>
            <Highlight$ command$={preset$("Highlight boxes in yellow")}/>
            <Ask$ command$={preset$("Order item names")}/>
            <Decline$ command$={preset$("Delete all items", "Test a blocked command")}/>
            <Clear$ command$={preset$("Reset view")}/>
            <Restart$ command$={formCommand$("New instruction", restart$)}/>
        </Actions$>
        <Feedback$/><Summary$ title$="Current settings · filters 0 · groups 0 · sort fields 0 · appearance rules 0"/>
        <Items$ data_path$={path_$.sku_rows$} representation$={ui_enum_table_representation.list$} automatic_object_commands$={false} read_only$ horizontal_stretch$ vertical_stretch$>
            <ItemName$ data_path$={Items$.rowPath_$.item_name$} title$="Item"/>
            <Code$ data_path$={Items$.rowPath_$.sku_code$} title$="SKU code"/>
            <Kind$ data_path$={Items$.rowPath_$.kind_name$} title$="Item kind"/>
            <Unit$ data_path$={Items$.rowPath_$.unit_name$} title$="Unit"/>
        </Items$>
    </Form$>
}
