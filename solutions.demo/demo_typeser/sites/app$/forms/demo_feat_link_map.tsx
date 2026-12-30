import {attr_scalar, md_form, sys_include_in_interface, sys_string} from "typeser";
import {demo_subsystems, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_form_command} from "typeser/ui-items";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import {sys_ui_f_map} from "src/platform/ui/map/Map";
import type {Ref} from "typeser/ref";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import {gridProvider$} from "../../../shared-ui/link-map";
import {GoogleMapsSession$} from "src/platform/ui/map/google-maps-session";
import type {MapSource$} from "src/platform/ui/map/map-provider";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_link_map
export class demo_feat_link_map extends md_form {
    declare selection$: string
    declare browser_key$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-map", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, navigation_text$: "Embedded map, coordinates, markers", code$: 2504, description$: "Interactive map"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({selection$: {role: attr_scalar, type: sys_string, code$: 1}, browser_key$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$} = form$
    const {Instructions$, Feedback$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Enable$} = createMaterializedItems_$(sys_ui_f_button)
    const {Grid$, Google$} = createMaterializedItems_$(sys_ui_f_map<string>)
    const {Selected$, Key$} = createMaterializedItems_$(sys_ui_f_field_input)
    const points$ = [
        {key$: "berlin", title$: "Berlin", latitude$: 52.52, longitude$: 13.405},
        {key$: "paris", title$: "Paris", latitude$: 48.857, longitude$: 2.352},
        {key$: "brussels", title$: "Brussels", latitude$: 50.85, longitude$: 4.352},
    ]
    form$.selection$ = "brussels"
    const source$: MapSource$<string> = {points_$: () => points$, selected_$: () => form$.selection$,
        select_$: key$ => { form$.selection$ = key$ }, total_$: points$.length, loaded_$: points$.length}
    const google$ = new GoogleMapsSession$(async () => ({api_key$: form$.browser_key$.trim()}))
    form$.on_dispose_$(() => google$.dispose_$())
    Grid$.source_$ = source$
    Grid$.provider_$ = async () => gridProvider$()
    Grid$.selection_path_$ = path_$.selection$
    Google$.source_$ = source$
    Google$.provider_$ = () => google$.provider_$()
    Google$.selection_path_$ = path_$.selection$
    Google$.visible$ = false
    const enable$ = () => {
        if (!form$.browser_key$.trim()) { Feedback$.title$ = "Enter the restricted browser key first."; return }
        Google$.visible$ = true
        Feedback$.title$ = "Open the Google map to request its SDK."
    }
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_link_map.tsx",
            proves$: "Let a dispatcher select the same visit from a marker or a list.",
            steps$: [
                "Open **Regional grid** and select a city.",
                "Choose a different marker and compare the selected visit. The regional grid works without a map-provider key.",
            ],
            excerpt$: "link_map",
            contract$: "Both controls use one selection key in the form draft. The optional external map provider is activated explicitly.",
        })}
        <Instructions$ title$="Open the regional grid and choose a city below the map. Select another marker on the grid and compare the selected visit. To try the Google provider, enter a browser key restricted to this origin, enable Google Maps, then open the second map. The key stays in this form until sent to Google."/>
        <Selected$ data_path$={path_$.selection$} title$="Selected visit" read_only$/>
        <Grid$ title$="Regional grid"/>
        <Key$ data_path$={path_$.browser_key$} title$="Optional Google Maps browser key"/>
        <Actions$ auto_fill$={false} hide_all_actions$>
            <Enable$ command$={sys_ui_form_command.adjust_value$({title$: "Enable Google Maps", action$: enable$})}/>
        </Actions$>
        <Feedback$ />
        <Google$ title$="Google Maps"/>

    </Form$>
}
