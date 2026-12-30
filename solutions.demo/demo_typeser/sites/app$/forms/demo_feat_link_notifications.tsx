import {attr_scalar, md_form, sys_include_in_interface, sys_string} from "typeser";
import {app_web_socket, demo_feat_work_entry, demo_link_input, demo_subsystems, trigger, app_user, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_form_command} from "typeser/ui-items";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import {app_manager} from "typeser/app-manager";
import type {Ref} from "typeser/ref";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import type {WebSocketMessage$} from "src/platform/runtime/web-socket-runtime";
import {gAllOpenForms} from "src/platform/runtime/globals";
import {canCreateInSession$} from "../../../shared-ui/commerce-format";
import {TypeCapability} from "src/platform/runtime/live-capabilities";
import {featureGuide$} from "../../../shared-ui/feature-guide";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_link_notifications
export class demo_feat_link_notifications extends md_form {
    declare receipt$: string
    declare delivery$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-notifications", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.developer$, navigation_text$: "WebSocket notifications, live delivery, diagnostic event journal", code$: 2503, description$: "Real-time & event journal"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({receipt$: {role: attr_scalar, type: sys_string, code$: 1}, delivery$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {NotificationsTab$, JournalTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_link_notifications.tsx",
            proves$: "Follow a live notification to its recipient and distinguish the browser signal from a server diagnostic.",
            steps$: [
                "Choose **Check connection** to see your WebSocket status.",
                canCreateInSession$(form$, demo_feat_work_entry)
                    ? "Send a review notice, then open the event journal example and submit zero hours."
                    : "Open **Event journal** to see how a refused time entry is recorded.",
            ],
            excerpt$: "link_notifications",
            contract$: "WebSocket delivery is session scoped. The diagnostic action uses the configured PostgreSQL handler and event journal.",
        })}
        <ShowcasePages$>
            <NotificationsTab$ title$="Delivery">{NotificationsPage$(form$)}</NotificationsTab$>
            <JournalTab$ title$="Event journal">{JournalPage$(form$)}</JournalTab$>
        </ShowcasePages$>
    </Form$>
}

function NotificationsPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {Instructions$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Feedback$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Connection$, Send$} = createMaterializedItems_$(sys_ui_f_button)
    const {Receipt$, Delivery$} = createMaterializedItems_$(sys_ui_f_field_input)
    const canSend$ = canCreateInSession$(form$, demo_feat_work_entry)
    const send$ = async () => {
        const reply$ = await callCustomTrigger$(trigger.feature_socket$, demo_link_input.adjust_value$({}))
        form$.receipt$ = reply$.ok ? reply$.data.message$ : reply$.messages$.map(m$ => m$.text$).join(" ")
    }
    const status$ = () => {
        const manager$ = form$.layout_states_$.manager$ as FForm<typeof app_manager> | undefined
        Feedback$.title$ = manager$?.web_socket_connected$ ? "WebSocket connected." : "The site has not established a WebSocket connection."
    }
    return <>
        <Instructions$ markdown$ title$={canSend$
            ? "Send a personal review notice. Compare the queued ID with the ID delivered over your WebSocket. Keep one workspace tab open because connections share a delivery queue."
            : "Check the WebSocket status here. [Run Warehouse locally](https://github.com/tspoh/TypeSer/blob/main/docs/getting-started.md) with workspace member access to send a review notice."}/>

        <Actions$ auto_fill$={false} hide_all_actions$>
            <Connection$ command$={sys_ui_form_command.adjust_value$({title$: "Check connection", action$: status$})}/>
            {canSend$ && <Send$ command$={sys_ui_form_command.adjust_value$({title$: "Send review notice", required_capability$: {type$: demo_feat_work_entry.code$, mask$: TypeCapability.create}, action$: send$})}/>}
        </Actions$>
        <Feedback$ />
        <Receipt$ visible$={canSend$} data_path$={path_$.receipt$} title$="Queued ID" read_only$/>
        <Delivery$ visible$={canSend$} data_path$={path_$.delivery$} title$="Received ID and text" read_only$/>

    </>
}
/** Deliver only to open forms owned by the manager that received this batch. */
export function receiveDemoNotification$(event$: WebSocketMessage$) {
    if (event$.register$ !== app_web_socket) throw new Error("Unexpected notification register.")
    for (const entry$ of event$.records$) {
        if (!(entry$ instanceof app_web_socket)) throw new Error("Unexpected notification record.")
        for (const open$ of gAllOpenForms) {
            if (open$.form_class_$ !== demo_feat_link_notifications || open$.layout_states_$.manager$ !== event$.manager$ || open$.lifetime_signal_$.aborted) continue
            const form$ = open$ as FForm<Form>
            form$.delivery$ = entry$.message_id$ + " · " + entry$.text$
        }
    }
}

function JournalPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {JournalInstructions$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {JournalFeedback$} = createMaterializedItems_$(Decoration)
    if (!canCreateInSession$(form$, demo_feat_work_entry)) return <JournalInstructions$ markdown$ title$={
        "A zero-hour entry is refused. The form displays a correction and the server records the event ID under **Demo.WorkEntry.Refused**. [Run Warehouse locally](https://github.com/tspoh/TypeSer/blob/main/docs/getting-started.md) with workspace member access to try this."
    }/>
    const {JournalActions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Submit$} = createMaterializedItems_$(sys_ui_f_button)
    const submit$ = async () => {
        const reply$ = await callCustomTrigger$(trigger.feature_journal$, demo_link_input.adjust_value$({}))
        JournalFeedback$.title$ = reply$.messages$.filter(message$ => message$.level$ === "error").map(message$ => message$.text$).join(" ")
    }
    return <>
        <JournalInstructions$ title$="Submit the zero-hour example. The server refuses the entry and returns a correction. Find the displayed event ID in the Java file journal under Demo.WorkEntry.Refused. The journal preserves the attempt; the form keeps the immediate message."/>

        <JournalActions$ auto_fill$={false} hide_all_actions$>
            <Submit$ command$={sys_ui_form_command.adjust_value$({title$: "Submit zero hours", required_capability$: {type$: demo_feat_work_entry.code$, mask$: TypeCapability.create}, action$: submit$})}/>
        </JournalActions$>
        <JournalFeedback$ />

    </>
}
