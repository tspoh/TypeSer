import {attr_scalar, attr_table, md_form, sys_bool, sys_include_in_interface, sys_string100} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {demo_feat_release, demo_feat_workstream, demo_purchase_receipt, demo_request, demo_subsystems, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_popup, sys_ui_f_group_usual, sys_ui_f_table_view, sys_ui_form_command, sys_ui_picture} from "typeser/ui-items";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {ui_enum_button_representation, ui_enum_column_edit_mode} from "typeser/ui-enums";
import {attr_table_wrapper} from "typeser/tree-wrappers";
import {recordView$, type RecordView$} from "../../../shared-ui/record-view"

import {openReferenceObject$} from "src/platform/ui/form/reference-tools"


import {featureGuide$} from "../../../shared-ui/feature-guide";
import flag from "@iconify-icons/mdi/flag-outline"
import alert from "@iconify-icons/mdi/alert-octagon-outline"
import checklist from "@iconify-icons/mdi/clipboard-check-outline"
import restore from "@iconify-icons/mdi/restore"
import styles from "../../../shared-ui/feature-list.module.css"

import {canCreateInSession$} from "../../../shared-ui/commerce-format";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_ui_reactive
export class demo_feat_ui_reactive extends md_form {
    declare reviewed$: boolean
    declare tested$: boolean
    declare note$: string
    declare priority$: string
    declare releases$: attr_table_wrapper<demo_feat_release>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-reactive", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, navigation_text$: "Reactive paths, collapsible groups, pages, popup menus, keyboard shortcuts", code$: 2222, description$: "Reactive forms, tabs & popups"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({reviewed$: {role: attr_scalar, type: sys_bool, code$: 1, description$: "Review passed"}, tested$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "Tests passed"}, note$: {role: attr_scalar, type: sys_string100, code$: 3, description$: "Handoff note"}, priority$: {role: attr_scalar, type: sys_string100, code$: 4, description$: "Current priority"}, releases$: {role: attr_table, type: demo_feat_release, code$: 5, description$: "Releases"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Playback$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {ReactiveTab$, TabsTab$, MenusTab$, WindowsTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    form$.note$ = "Ready for review"
    form$.priority$ = "Normal"
    fillReleasePlan$(form$)
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_ui_reactive.tsx",
            proves$: "Edit a release plan through shared fields and three linked tables. Each workstream and check belongs to its parent row.",
            steps$: [
                "On **Subscriptions**, change the handoff note and press Tab. Both editors show the new value.",
                "Select a release, then a workstream. Edit **Selected check** and watch its table cell change. Switch releases and come back to your edit.",
                "Open **Windows & commands**, select a document and press **Ctrl+F8**. Maximize, restore and open **Go to → Attachments**.",
            ],
            excerpt$: "ui_reactive",
            contract$: "The release plan lives in the form draft. A detail table binds to a collection on the current row of its parent table. Fields bound to the same path share every committed edit.",
        })}
        <ShowcasePages$>
            <ReactiveTab$ title$="Subscriptions" horizontal_stretch$>{ReactivePage$(form$)}</ReactiveTab$>
            <TabsTab$ title$="Edit and preview">{TabsPage$(form$)}</TabsTab$>
            <MenusTab$ title$="Menus">{MenusPage$(form$)}</MenusTab$>
            <WindowsTab$ title$="Windows & commands">{WindowPage$(form$)}</WindowsTab$>
        </ShowcasePages$>
        <Playback$ markdown$ title$={canCreateInSession$(form$, demo_request)
            ? "Open [Requests](/requests), create a request and choose **Fill example**. Repeat the sequence while the request is a draft."
            : "Change **Handoff note** in **Subscriptions** and press Tab. Choose **Edit and preview → Open preview** to read the same note. [Run Warehouse locally](https://github.com/tspoh/TypeSer/blob/main/docs/getting-started.md) to try creating a request."}/>
    </Form$>
}

function fillReleasePlan$(form$: FForm<Form>) {
    const mobile$ = form$.releases$.addLast({name$: "Warehouse mobile 2.4", lead$: "Priya Shah"})
    const scanning$ = mobile$.workstreams$.addLast({name$: "Barcode scanning", owner$: "Alex Kim", hours$: 6})
    scanning$.checks$.addLast({summary$: "Read a carton label", done$: true})
    scanning$.checks$.addLast({summary$: "Reject an unknown barcode"})
    const offline$ = mobile$.workstreams$.addLast({name$: "Offline sync", owner$: "Sam Ortiz", hours$: 4.5})
    offline$.checks$.addLast({summary$: "Queue a receipt offline"})
    offline$.checks$.addLast({summary$: "Reconnect without duplicates"})

    const portal$ = form$.releases$.addLast({name$: "Customer portal 1.7", lead$: "Morgan Lee"})
    const orders$ = portal$.workstreams$.addLast({name$: "Order history", owner$: "Jules Park", hours$: 3})
    orders$.checks$.addLast({summary$: "Find last month's order", done$: true})
    orders$.checks$.addLast({summary$: "Download an invoice"})
    const alerts$ = portal$.workstreams$.addLast({name$: "Delivery alerts", owner$: "Noor Ali", hours$: 2})
    alerts$.checks$.addLast({summary$: "Send a dispatch notice"})
    form$.releases$.addLast({name$: "Returns pilot", lead$: "Casey Chen"})
}

function ReactivePage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {BindingGuide$, TablesGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Notes$, Flags$, ReleaseTables$, ReleaseColumn$, StreamColumn$, CheckColumn$, LeadDetails$, StreamDetails$, CheckDetails$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Handoff$, DispatchNote$, SharedPriority$, ReleaseName$, ReleaseLead$, LeadEditor$, StreamName$, StreamOwner$, StreamHours$, HoursEditor$, CheckName$, CheckEditor$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Reviewed$, Tested$, DoneCell$, DoneEditor$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const {Releases$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.releases$>)
    const {Workstreams$} = createMaterializedItems_$(sys_ui_f_table_view<demo_feat_release["workstreams$"]>)
    const {Acceptance$} = createMaterializedItems_$(sys_ui_f_table_view<demo_feat_workstream["checks$"]>)
    const {ReleaseBar$, StreamBar$, AcceptanceBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const release$ = Releases$.path$.current_data$!
    const stream$ = Workstreams$.path$.current_data$!
    const check$ = Acceptance$.path$.current_data$!
    const edit$ = ui_enum_column_edit_mode.enter_on_input$
    return <>
        <BindingGuide$ markdown$ class_name$={styles.observation} title$="Edit **Handoff note** or **Dispatch note** and press Tab. Both editors bind to `note$`. **Edit and preview** shares the same note. Priority and the two checks also appear in **Menus**."/>
        <Notes$ class_name$={styles.related}>
            <Handoff$ title$="Handoff note" data_path$={path_$.note$} horizontal_stretch$ auto_max_width$={false} max_width$={28}/>
            <DispatchNote$ title$="Dispatch note" data_path$={path_$.note$} horizontal_stretch$ auto_max_width$={false} max_width$={28}/>
        </Notes$>
        <SharedPriority$ data_path$={path_$.priority$} width$={16}/>
        <Flags$ class_name$={styles.related}>
            <Reviewed$ data_path$={path_$.reviewed$}/><Tested$ data_path$={path_$.tested$}/>
        </Flags$>
        <TablesGuide$ markdown$ class_name$={styles.observation} title$="Select a **release**, then a **workstream** to see its acceptance checks. Edit a cell or the field beneath its table. Each pair writes to the same row. The child collections are hidden from the parent columns and open in their own tables through `current_data$`. All three levels use data bindings and standard row commands."/>
        <ReleaseTables$ class_name$={styles.cards}>
            <ReleaseColumn$ horizontal_stretch$>
                <Releases$ title$="Releases" data_path$={path_$.releases$} horizontal_stretch$ height_in_table_rows$={3}>
                    <ReleaseBar$/>
                    <ReleaseName$ title$="Release" data_path$={Releases$.rowPath_$.name$} width$={12} horizontal_stretch$ edit_mode$={edit$}/>
                    <ReleaseLead$ title$="Lead" data_path$={Releases$.rowPath_$.lead$} width$={9} edit_mode$={edit$}/>
                </Releases$>
                <LeadDetails$ visible$={Releases$.path$.has_current_data_$}>
                    <LeadEditor$ title$="Selected release lead" data_path$={release$.lead$} width$={24}/>
                </LeadDetails$>
            </ReleaseColumn$>
            <StreamColumn$ visible$={Releases$.path$.has_current_data_$} horizontal_stretch$>
                <Workstreams$ title$="Workstreams" data_path$={release$.workstreams$} horizontal_stretch$ height_in_table_rows$={3}>
                    <StreamBar$/>
                    <StreamName$ title$="Workstream" data_path$={Workstreams$.rowPath_$.name$} width$={8} horizontal_stretch$ edit_mode$={edit$}/>
                    <StreamOwner$ title$="Owner" data_path$={Workstreams$.rowPath_$.owner$} width$={7} edit_mode$={edit$}/>
                    <StreamHours$ title$="Hours" data_path$={Workstreams$.rowPath_$.hours$} width$={4} edit_mode$={edit$}/>
                </Workstreams$>
                <StreamDetails$ visible$={Workstreams$.path$.has_current_data_$}>
                    <HoursEditor$ title$="Selected workstream hours" data_path$={stream$.hours$} width$={12}/>
                </StreamDetails$>
            </StreamColumn$>
            <CheckColumn$ visible$={Workstreams$.path$.has_current_data_$} horizontal_stretch$>
                <Acceptance$ title$="Acceptance checks" data_path$={stream$.checks$} horizontal_stretch$ height_in_table_rows$={3}>
                    <AcceptanceBar$/>
                    <CheckName$ title$="Check" data_path$={Acceptance$.rowPath_$.summary$} width$={24} horizontal_stretch$ edit_mode$={edit$}/>
                    <DoneCell$ title$="Done" data_path$={Acceptance$.rowPath_$.done$} width$={6} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                </Acceptance$>
                <CheckDetails$ visible$={Acceptance$.path$.has_current_data_$}>
                    <CheckEditor$ title$="Selected check" data_path$={check$.summary$} width$={26}/>
                    <DoneEditor$ title$="Check passed" data_path$={check$.done$}/>
                </CheckDetails$>
            </CheckColumn$>
        </ReleaseTables$>
    </>
}

function TabsPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {TabsGuide$} = createMaterializedItems_$(Decoration)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {Edit$, Preview$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Note$, Readback$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Next$} = createMaterializedItems_$(sys_ui_f_button)
    return <>
        <TabsGuide$ title$="Edit the handoff note on the first page. Open Preview from the command or from the tab strip. Both routes show a read-only view of the same form draft."/>
        <Pages$>
            <Edit$ title$="Write">
                <Note$ data_path$={path_$.note$}/>
                <Next$ command$={sys_ui_form_command.adjust_value$({title$: "Open preview", action$: () => { Pages$.current_page$ = Preview$ }})}/>
            </Edit$>
            <Preview$ title$="Preview"><Readback$ data_path$={path_$.note$} read_only$/></Preview$>
        </Pages$>

    </>
}

function MenusPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {MenusGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {MenuStatus$} = createMaterializedItems_$(Decoration)
    const {Bar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {ReleaseActions$, Priority$, Escalation$, ReviewChecks$} = createMaterializedItems_$(sys_ui_f_group_popup)
    const {Low$, Normal$, High$, Urgent$, Critical$, ToggleReview$, ToggleTests$, Complete$, Reset$} = createMaterializedItems_$(sys_ui_f_button)
    const set$ = (priority$: string) => sys_ui_form_command.adjust_value$({title$: priority$, action$: () => { form$.priority$ = priority$ }})
    const updateMarks$ = () => {
        Low$.check$ = form$.priority$ === "Low"
        Normal$.check$ = form$.priority$ === "Normal"
        High$.check$ = form$.priority$ === "High"
        Urgent$.check$ = form$.priority$ === "Urgent"
        Critical$.check$ = form$.priority$ === "Critical"
        ToggleReview$.check$ = form$.reviewed$
        ToggleTests$.check$ = form$.tested$
        MenuStatus$.title$ = "Priority: " + form$.priority$ + " · " + (Number(form$.reviewed$) + Number(form$.tested$)) + " of 2 checks complete"
    }
    form$.use$(path_$.priority$, path_$.reviewed$, path_$.tested$)(updateMarks$)
    updateMarks$()
    return <>
        <MenusGuide$ markdown$ title$="Choose **Release actions → Set priority → Escalation → Urgent**. Reopen the menu to see the check beside the active priority. Under **Review checks**, the two checks can be toggled independently and also update the Subscriptions tab."/>
        <Bar$ auto_fill$={false}>
            <ReleaseActions$ title$="Release actions" picture$={sys_ui_picture.adjust_value$({icon$: checklist})} representation$={ui_enum_button_representation.picture_and_text$}>
                <Priority$ title$="Set priority" picture$={sys_ui_picture.adjust_value$({icon$: flag})}>
                    <Low$ command$={set$("Low")}/>
                    <Normal$ command$={set$("Normal")}/>
                    <High$ command$={set$("High")}/>
                    <Escalation$ title$="Escalation" picture$={sys_ui_picture.adjust_value$({icon$: alert})}>
                        <Urgent$ command$={set$("Urgent")} picture$={sys_ui_picture.adjust_value$({icon$: flag})}/>
                        <Critical$ command$={set$("Critical")} picture$={sys_ui_picture.adjust_value$({icon$: alert})}/>
                    </Escalation$>
                </Priority$>
                <ReviewChecks$ title$="Review checks" picture$={sys_ui_picture.adjust_value$({icon$: checklist})}>
                    <ToggleReview$ command$={sys_ui_form_command.adjust_value$({title$: "Review passed", action$: () => { form$.reviewed$ = !form$.reviewed$ }})}/>
                    <ToggleTests$ command$={sys_ui_form_command.adjust_value$({title$: "Tests passed", action$: () => { form$.tested$ = !form$.tested$ }})}/>
                    <Complete$ command$={sys_ui_form_command.adjust_value$({title$: "Mark both complete", shortcut$: {key$: "F8"}, action$: () => {
                        form$.reviewed$ = true
                        form$.tested$ = true
                    }})}/>
                </ReviewChecks$>
                <Reset$ picture$={sys_ui_picture.adjust_value$({icon$: restore})} command$={sys_ui_form_command.adjust_value$({title$: "Restore default priority", action$: () => { form$.priority$ = "Normal" }})}/>
            </ReleaseActions$>
        </Bar$>
        <MenuStatus$/>

    </>
}

function WindowPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$} = form$
    const {WindowGuide$} = createMaterializedItems_$(Decoration)
    const {Documents$} = createMaterializedItems_$(sys_ui_f_dynamic_view<RecordView$<typeof demo_purchase_receipt>>)
    const {Tools$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {OpenDocument$} = createMaterializedItems_$(sys_ui_f_button)
    return <>
        <WindowGuide$ title$="Select a document and open its floating form with Ctrl+F8. Maximize it, then restore it. Print runs the registered warehouse document command. Go to → Attachments opens files belonging to this document."/>
        <Documents$ data_path$={recordView$(demo_purchase_receipt)} read_only$ height_in_table_rows$={6} horizontal_stretch$>
            <Tools$ command_source$={Documents$} auto_fill$>
                <OpenDocument$ current_source$={Documents$.path$.current_data$} command$={sys_ui_form_command.adjust_value$({
                    title$: "Open floating document", shortcut$: {ctrl$: true, key$: "F8"}, action$: async () => {
                        const key$ = Documents$.current_key_$()
                        if (typeof key$ === "string") await openReferenceObject$(form$, demo_purchase_receipt.getRef$(key$))
                    },
                })}/>
            </Tools$>
        </Documents$>
    </>
}
