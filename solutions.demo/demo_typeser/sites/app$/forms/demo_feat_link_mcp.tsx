import {attr_scalar, md_form, sys_include_in_interface, sys_string} from "typeser";
import {demo_link_input, demo_request, demo_subsystems, trigger, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_form_command} from "typeser/ui-items";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {Ref} from "typeser/ref";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {openApplicationSite$} from "src/platform/ui/form/application-site-command";
import {canCreateInSession$} from "../../../shared-ui/commerce-format";
import {TypeCapability} from "src/platform/runtime/live-capabilities";
import {featureGuide$} from "../../../shared-ui/feature-guide";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_link_mcp
export class demo_feat_link_mcp extends md_form {
    declare external_key$: string
    declare title$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-mcp", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.developer$, navigation_text$: "MCP tools, OAuth, embedded MCP Apps widget, idempotent requests, guided playback", code$: 2501, description$: "MCP server, OAuth & widgets"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({external_key$: {role: attr_scalar, type: sys_string, code$: 1}, title$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {OrderTour$} = createMaterializedItems_$(Decoration)
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {McpTab$, DeliveryTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    return <Form$>
        {featureGuide$(form$, {
            source$: "triggers/feature_import-custom_trigger.sql",
            proves$: "Expose typed request creation and lookup to an MCP client and make repeated deliveries idempotent.",
            steps$: [
                "Choose **Read published contracts** and check the tool names.",
                canCreateInSession$(form$, demo_request)
                    ? "Open **Retry a delivery** and send the same key and title twice."
                    : "Choose **Open integration site** to inspect discovery. See how duplicate keys work on **Retry a delivery**.",
            ],
            excerpt$: "link_mcp",
            contract$: "A delivery key belongs to the acting user. Reusing the key with the same title returns the original request.",
        })}
        <OrderTour$ title$="Play the AI Order tour on Showroom ↗"
            link$={"https://okhin.typeser.com/show-ai-order-intro?reading_pause_ms=0&tour=ai&play=playing"} target$="_blank" rel$="noopener"/>
        <ShowcasePages$>
            <McpTab$ title$="MCP">{McpPage$(form$)}</McpTab$>
            <DeliveryTab$ title$="Retry a delivery">{DeliveryPage$(form$)}</DeliveryTab$>
        </ShowcasePages$>
    </Form$>
}

function McpPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {Instructions$, Feedback$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Contracts$, OpenIntegration$} = createMaterializedItems_$(sys_ui_f_button)
    const inspect$ = async () => {
        const reply$ = await callCustomTrigger$(trigger.feature_contracts$, demo_link_input.adjust_value$({}))
        Feedback$.title$ = reply$.ok ? reply$.data.message$ : reply$.messages$.map(message$ => message$.text$).join(" ")
    }
    return <>
        <Instructions$ title$="Read the published tools, then open the integration site and choose Inspect MCP discovery to see the live resource and issuer. In a registered client, call create_request and pass the returned reference to get_request. Compare the title and requester with your Requests list."/>

        <Actions$ auto_fill$={false} hide_all_actions$>
            <Contracts$ command$={sys_ui_form_command.adjust_value$({title$: "Read published contracts", action$: inspect$})}/>
            <OpenIntegration$ command$={sys_ui_form_command.adjust_value$({title$: "Open integration site", action$: () => openApplicationSite$(form$, 3, "www")})}/>
        </Actions$>
        <Feedback$ />

    </>
}

function DeliveryPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {DeliveryInstructions$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {DeliveryFeedback$} = createMaterializedItems_$(Decoration)
    if (!canCreateInSession$(form$, demo_request)) return <DeliveryInstructions$ markdown$ title$={
        "Sending **ABC-1** with the same title twice returns the original request. Changing the title for **ABC-1** causes a conflict. [Run Warehouse locally](https://github.com/tspoh/TypeSer/blob/main/docs/getting-started.md) with request creation access to try this."
    }/>
    const {DeliveryActions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Deliver$} = createMaterializedItems_$(sys_ui_f_button)
    const {Key$, Title$} = createMaterializedItems_$(sys_ui_f_field_input)
    form$.external_key$ = crypto.randomUUID()
    form$.title$ = "Intake walkthrough"
    const deliver$ = async () => {
        const reply$ = await callCustomTrigger$(trigger.feature_import$, demo_link_input.adjust_value$({key$: form$.external_key$, text$: form$.title$}))
        DeliveryFeedback$.title$ = reply$.ok ? reply$.data.message$ : reply$.messages$.filter(m$ => m$.level$ === "error").map(m$ => m$.text$).join(" ")
    }
    return <>
        <DeliveryInstructions$ title$="Deliver a new external key and title twice. Compare the returned request reference. Change the title and deliver the same key again to see the conflict. Your Requests list contains one saved request for this delivery. The ordinary request write permission applies."/>
        <Key$ title$="External delivery key" data_path$={path_$.external_key$}/>
        <Title$ title$="Request title" data_path$={path_$.title$}/>
        <DeliveryActions$ auto_fill$={false} hide_all_actions$>
            <Deliver$ command$={sys_ui_form_command.adjust_value$({title$: "Deliver request", required_capability$: {type$: demo_request.code$, mask$: TypeCapability.create}, action$: deliver$})}/>
        </DeliveryActions$>
        <DeliveryFeedback$ />

    </>
}
