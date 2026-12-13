import {attr_scalar, md_form, sys_include_in_interface, sys_string} from "src/platform/metadata/metadata";
import {app_site, app_web_socket, demo_feat_work_entry, demo_link_input, demo_subsystems, trigger} from "../md";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import {app_manager} from "src/platform/runtime/app-manager";
import type {Ref} from "src/platform/runtime/impl-ref";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import type {WebSocketMessage$} from "src/platform/runtime/web-socket-runtime";
import {gAllOpenForms} from "src/platform/runtime/globals";
import {canCreateInSession$} from "../shared-ui/commerce-format";
import {TypeCapability} from "src/platform/runtime/live-capabilities";
import {featureGuide$} from "../shared-ui/feature-guide";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_link_notifications
export class demo_feat_link_notifications extends md_form {
    declare receipt$: string
    declare delivery$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-notifications", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.developer$, sites$: [app_site.app$], navigation_text$: "WebSocket notifications, live delivery, diagnostic event journal", code$: 2503, description$: "Real-time & event journal"} as const satisfies SpecStaticValues<Form>),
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
