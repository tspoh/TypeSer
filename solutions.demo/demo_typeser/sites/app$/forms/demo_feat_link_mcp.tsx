// auto imports here:
/*<<MD*/
import {attr_scalar, md_form, sys_include_in_interface, sys_string} from "src/platform/metadata/metadata";
import {demo_subsystems, app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_uom, demo_warehouse, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {Ref} from "src/platform/runtime/impl-ref";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {openApplicationSite$} from "src/platform/ui/form/application-site-command";
/*MD>>*/
// custom imports here:
import {featureGuide$} from "../../../feature-guide";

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
                "Choose **Open integration site** to inspect discovery. On the delivery page, send the same key and title twice with a signed-in account.",
            ],
            excerpt$: "link_mcp",
            contract$: "A delivery key belongs to the acting user. Reusing the key with the same title returns the original request.",
        })}
        <OrderTour$ title$="Play the AI Order tour on Showroom ↗"
            link$={"https://showroom.click/show-ai-order-intro?reading_pause_ms=0&tour=ai&play=playing"} target$="_blank" rel$="noopener"/>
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
    const {DeliveryInstructions$, DeliveryFeedback$} = createMaterializedItems_$(Decoration)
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
            <Deliver$ command$={sys_ui_form_command.adjust_value$({title$: "Deliver request", action$: deliver$})}/>
        </DeliveryActions$>
        <DeliveryFeedback$ />

    </>
}
