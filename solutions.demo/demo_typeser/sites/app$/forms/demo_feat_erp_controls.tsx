import {attr_ref, attr_ref_union, attr_scalar, attr_table, attr_unknown, md_form, sys_any_catalog_ref, sys_any_document_ref, sys_bool, sys_include_in_interface, sys_string, sys_string100, sys_uuid, value_list_item_any} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {demo_feat_decimal, demo_feat_erp_line, demo_payment_kind, demo_sku, demo_subsystems, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_cascade_line, demo_feat_entry_kind, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_field_period, sys_ui_f_field_radio, sys_ui_f_group_columns, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view, sys_ui_form_command} from "typeser/ui-items";
import {ui_enum_child_form_items_group, ui_enum_column_edit_mode, ui_enum_fixing_in_table, ui_enum_form_item_title_location, ui_enum_orientation, ui_enum_radio_button_variant, ui_enum_table_selection_mode, ui_enum_tooltip_representation} from "typeser/ui-enums";
import {attr_table_wrapper} from "typeser/tree-wrappers";
import {sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import {formattedString$} from "typeser/ui/decoration";
import {formatStandardPeriod$, resolveStandardPeriod$} from "src/platform/ui/field/field-period/standard-period";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import styles from "../../../shared-ui/feature-list.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_erp_controls
export class demo_feat_erp_controls extends md_form {
    declare pricing_mode$: string
    declare doc_kind$: Ref<demo_payment_kind>
    declare approved$: boolean
    declare period$: unknown
    declare comment$: string
    declare secret$: string
    declare adjustment$: number
    declare feedback$: string
    declare correlation_id$: string
    declare any_doc$: RU<typeof sys_any_document_ref>
    declare any_catalog$: RU<typeof sys_any_catalog_ref>
    declare lines$: attr_table_wrapper<demo_feat_erp_line>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-erp-controls", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, navigation_text$: "Radio buttons, tumbler switch, standard reporting period, formatted strings, field hints, password mask, negative highlight, pinned columns, UUID and family reference unions", code$: 3500, description$: "ERP controls, periods & pinned columns"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({pricing_mode$: {role: attr_scalar, type: sys_string, code$: 1, description$: "Pricing basis"}, doc_kind$: {role: attr_ref, type: demo_payment_kind, code$: 2, description$: "Payment operation"}, approved$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "Approved"}, period$: {role: attr_unknown, type: null, code$: 4, description$: "Reporting period"}, comment$: {role: attr_scalar, type: sys_string100, code$: 5, description$: "Dispatch note"}, secret$: {role: attr_scalar, type: sys_string100, code$: 6, description$: "API secret"}, adjustment$: {role: attr_scalar, type: demo_feat_decimal, code$: 7, description$: "Stock variance"}, feedback$: {role: attr_scalar, type: sys_string, code$: 8, description$: "Interactive feedback"}, correlation_id$: {role: attr_scalar, type: sys_uuid, code$: 9, description$: "Correlation UUID"}, any_doc$: {role: attr_ref_union, type: sys_any_document_ref, code$: 10, description$: "Any document"}, any_catalog$: {role: attr_ref_union, type: sys_any_catalog_ref, code$: 11, description$: "Any catalog item"}, lines$: {role: attr_table, type: demo_feat_erp_line, code$: 12, description$: "Variance lines"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {ControlsTab$, FormattedTab$, PinnedTab$, FamiliesTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_erp_controls.tsx",
            proves$: "Combine segmented radio switches, standard reporting periods, safe formatted captions, field hints, negative highlights, pinned table columns, typed UUIDs and family reference unions in one form model.",
            steps$: [
                "On **Radio & period**, switch the tumbler and click **‹** / **›** or **…** on the period field to watch resolved UTC bounds update.",
                "Open **Formatted & hints**, click a colored segment link, type into the inside-title hint field and change **Stock variance** between negative and positive values.",
                "On **Pinned columns**, scroll horizontally across the wide table while left-pinned SKU/secret columns and right-pinned totals stay fixed.",
            ],
            excerpt$: "erp_controls",
            contract$: "Client-side controls and formatting follow the same reactive path model and theme tokens without raw HTML injection or extra database schema.",
        })}
        <ShowcasePages$>
            <ControlsTab$ title$="Radio & period">{ControlsPage$(form$)}</ControlsTab$>
            <FormattedTab$ title$="Formatted & hints">{FormattedPage$(form$)}</FormattedTab$>
            <PinnedTab$ title$="Pinned columns">{PinnedPage$(form$)}</PinnedTab$>
            <FamiliesTab$ title$="UUID & family unions">{FamiliesPage$(form$)}</FamiliesTab$>
        </ShowcasePages$>
    </Form$>
}

function ControlsPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$, use$} = form$
    const {ControlsGuide$, PeriodReadback$} = createMaterializedItems_$(Decoration)
    const {Row$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Pricing$, DocKind$, Approved$, Locked$} = createMaterializedItems_$(sys_ui_f_field_radio)
    const {Period$} = createMaterializedItems_$(sys_ui_f_field_period)
    const pricingChoices$ = new attr_table_wrapper<value_list_item_any>([
        {value$: "net", presentation$: "Net cost"},
        {value$: "gross", presentation$: "Gross + VAT"},
        {value$: "fifo", presentation$: "FIFO lot"},
    ])
    form$.pricing_mode$ = "net"
    form$.doc_kind$ = demo_payment_kind.getRef$(demo_payment_kind.supplier_payment$.ref_guid_$)
    form$.approved$ = true
    form$.period$ = sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.this_month$})
    const showPeriod$ = () => {
        const value$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        const {start_date$, end_date$} = resolveStandardPeriod$(value$)
        const span$ = (start_date$ ? start_date$.toISOString().slice(0, 10) : "open") + " — " + (end_date$ ? end_date$.toISOString().slice(0, 10) : "open")
        PeriodReadback$.title$ = "Pricing: " + form$.pricing_mode$ + " · Variant: " + value$.variant$.description$ + " · Display: " + formatStandardPeriod$(value$) + " (" + span$ + ")"
    }
    showPeriod$()
    use$(path_$.pricing_mode$, path_$.doc_kind$, path_$.approved$, path_$.period$)(showPeriod$)
    return <>
        <ControlsGuide$ title$="Radio fields render as a segmented tumbler or classic radios, pulling options from choice_list$, an md_enum or a Boolean automatically. Period fields resolve 30 standard reporting periods in UTC." class_name$={styles.observation}/>
        <Pricing$ title$="Pricing basis" choice_list$={pricingChoices$} columns_count$={3} equal_columns_width$
            radio_button_variant$={ui_enum_radio_button_variant.tumbler$} data_path$={path_$.pricing_mode$}/>
        <Row$ group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <DocKind$ title$="Payment operation (auto enum)" data_path$={path_$.doc_kind$} columns_count$={2}/>
            <Approved$ title$="Approval (auto Boolean)" orientation$={ui_enum_orientation.vertical$} data_path$={path_$.approved$}/>
            <Locked$ title$="Read-only mirror" data_path$={path_$.approved$} read_only$/>
        </Row$>
        <Period$ title$="Reporting period" data_path$={path_$.period$}
            extended_tooltip$="Click ‹ or › to step by calendar unit, … to open the period dialog, or × for an open range."
            tooltip_representation$={ui_enum_tooltip_representation.show_bottom$}/>
        <PeriodReadback$ class_name$={styles.output}/>
    </>
}

function FormattedPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {FormattedGuide$, Summary$, LinkStatus$} = createMaterializedItems_$(Decoration)
    const {Comment$, Secret$, Adjustment$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {MaskedSecret$, NegativeLabel$, FormattedLabel$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Notify$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    form$.secret$ = "demo-token-2026"
    form$.adjustment$ = -12.50
    form$.feedback$ = "Click a colored link above to trigger its handler without navigating away."
    form$.use$(path_$.feedback$)(() => { LinkStatus$.title$ = form$.feedback$ })
    const parts$ = formattedString$(
        "Document summary: ",
        {text$: "Pricing · Net cost", text_color$: "#1764a5", font$: {bold$: true}, link$: "#pricing", tooltip$: "Inspect pricing terms",
            onClick$: () => {
                form$.feedback$ = "Selected formatted segment: Pricing · Net cost"
            }},
        " · ",
        {text$: "Shortage <8 kg>", text_color$: "#c62828", font$: {italic$: true}, link$: "#shortage", tooltip$: "Literal angle brackets are escaped safely",
            onClick$: () => {
                form$.feedback$ = "Selected formatted segment: Shortage <8 kg> (rendered as literal text)"
            }},
    )
    const labelParts$ = formattedString$(
        "Status: ",
        {text$: "Verified", text_color$: "#1b7a3d", font$: {bold$: true}},
        " · ",
        {text$: "No raw HTML", back_color$: "rgba(23, 100, 165, 0.12)"},
    )
    return <>
        <FormattedGuide$ title$="FormattedString renders typed styled runs and individual links safely in Decorations and Labels. Below it, try the inside-title placeholder, password mask, negative highlight and accessible extended tooltips." class_name$={styles.observation}/>
        <Summary$ formatted_title$={parts$} on_url_processing$={event$ => {
            event$.standard_processing$ = false
            form$.feedback$ += " (" + event$.url$ + ")"
        }}/>
        <FormattedLabel$ formatted_value$={labelParts$}/>
        <LinkStatus$ class_name$={styles.output} title$={form$.feedback$}/>
        <Comment$ title$="Dispatch note" data_path$={path_$.comment$} title_location$={ui_enum_form_item_title_location.inside$}
            input_hint$="Appears on focus without overlapping the inside title"
            extended_tooltip$="Inline extended tooltip placed beneath the control via aria-describedby."
            tooltip_representation$={ui_enum_tooltip_representation.show_bottom$}/>
        <Secret$ title$="API secret" data_path$={path_$.secret$} password_mode$ input_hint$="Enter secret token"/>
        <MaskedSecret$ title$="Masked label readback" data_path$={path_$.secret$} password_mode$/>
        <Adjustment$ title$="Stock variance" data_path$={path_$.adjustment$} mark_negatives$
            extended_tooltip$="Negative values and negative drafts highlight with the theme's negative token."
            tooltip_representation$={ui_enum_tooltip_representation.button$}/>
        <NegativeLabel$ title$="Variance readback" data_path$={path_$.adjustment$} mark_negatives$/>
        <Notify$ title$="Require supervisor sign-off" data_path$={path_$.approved$}
            extended_tooltip$="Accessible button tooltip attached to a checkbox."
            tooltip_representation$={ui_enum_tooltip_representation.button$}/>
    </>
}

function PinnedPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {PinnedGuide$} = createMaterializedItems_$(Decoration)
    const {Table$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const {TotalsGroup$} = createMaterializedItems_$(sys_ui_f_group_columns)
    const {ItemCol$, SecretCol$, ZoneCol$, NoteCol$, DeltaCol$, BalanceCol$} = createMaterializedItems_$(sys_ui_f_field)
    for (const [sku$, secret$, zone$, note$, delta$, balance$] of [
        ["Rolled oats (101)", "LOT-901", "North · Cold bay A1", "Cycle count found 1.50 kg shortage against shelf plan", -1.50, 71.00],
        ["Black tea (102)", "LOT-902", "North · Dry rack B4", "Inbound receipt confirmed and labelled at dock", 12.00, 36.00],
        ["Shipping carton (201)", "LOT-903", "Supplies · Staging C2", "Issued to packing bench for outbound batch", -8.00, 42.00],
        ["Wholegrain flour (104)", "LOT-904", "South · Silo D1", "Damaged sack written off during audit inspection", -4.25, -1.25],
        ["Cane sugar (105)", "LOT-905", "South · Dry rack B1", "Transfer received from North distribution centre", 15.00, 55.00],
        ["Filter bags (208)", "LOT-906", "Supplies · Mezzanine M2", "No movement recorded in current cycle", 0.00, 18.00],
    ] as const) {
        form$.lines$.addLast({sku$, secret$, zone$, note$, delta$, balance$})
    }
    return <>
        <PinnedGuide$ title$="Scroll horizontally or drag a column divider: SKU and masked Lot key stay pinned on the left, while the Totals column group (with negative highlights and footer sums) stays pinned on the right." class_name$={styles.observation}/>
        <Table$ data_path$={path_$.lines$} footer$ selection_mode$={ui_enum_table_selection_mode.multi_row$}
            height_in_table_rows$={6} class_name$={styles.records}>
            <ItemCol$ title$="SKU" data_path$={Table$.rowPath_$.sku$} width$={20} fixing_in_table$={ui_enum_fixing_in_table.left$} footer_text$="Total"/>
            <SecretCol$ title$="Lot key" data_path$={Table$.rowPath_$.secret$} width$={14} password_mode$ fixing_in_table$={ui_enum_fixing_in_table.left$}/>
            <ZoneCol$ title$="Storage zone" data_path$={Table$.rowPath_$.zone$} width$={28}/>
            <NoteCol$ title$="Inspection note" data_path$={Table$.rowPath_$.note$} width$={56}/>
            <TotalsGroup$ title$="Inventory totals" fixing_in_table$={ui_enum_fixing_in_table.right$}>
                <DeltaCol$ title$="Variance" data_path$={Table$.rowPath_$.delta$} width$={12} edit_mode$={ui_enum_column_edit_mode.directly$} mark_negatives$ footer_data_path$={path_$.lines$.totals_$.delta$}/>
                <BalanceCol$ title$="Balance" data_path$={Table$.rowPath_$.balance$} width$={12} mark_negatives$ footer_data_path$={path_$.lines$.totals_$.balance$}/>
            </TotalsGroup$>
        </Table$>
    </>
}

function FamiliesPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$, use$} = form$
    const {FamiliesGuide$, IdentityReadback$} = createMaterializedItems_$(Decoration)
    const {Uuid$, AnyDoc$, AnyCatalog$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {GenerateUuid$} = createMaterializedItems_$(sys_ui_f_button)
    form$.correlation_id$ = sys_uuid.empty_value_$
    form$.any_catalog$ = sys_any_catalog_ref.adjust_value$(demo_sku.oats$.ref$)
    const describe$ = () => {
        const doc$ = form$.any_doc$ ? form$.any_doc$.metadata_$.description$ + " (" + form$.any_doc$.ref_guid_$ + ")" : "empty"
        const cat$ = form$.any_catalog$ ? form$.any_catalog$.metadata_$.description$ + " (" + form$.any_catalog$.ref_guid_$ + ")" : "empty"
        IdentityReadback$.title$ = "UUID: " + form$.correlation_id$ + "\nAny document: " + doc$ + "\nAny catalog: " + cat$
    }
    describe$()
    use$(path_$.correlation_id$, path_$.any_doc$, path_$.any_catalog$)(describe$)
    return <>
        <FamiliesGuide$ title$="sys_uuid stores a canonical 36-character UUID (mapped to PostgreSQL DOMAIN sys_uuid AS uuid). sys_any_document_ref and sys_any_catalog_ref are built-in family reference unions that automatically expand to every published document or catalog in the configuration." class_name$={styles.observation}/>
        <Uuid$ title$="Correlation UUID" data_path$={path_$.correlation_id$} width$={38}
            extended_tooltip$="Canonical empty value is 00000000-0000-0000-0000-000000000000."
            tooltip_representation$={ui_enum_tooltip_representation.button$}/>
        <GenerateUuid$ command$={sys_ui_form_command.adjust_value$({title$: "Generate random UUID", action$: () => {
            form$.correlation_id$ = sys_uuid.adjust_value$(crypto.randomUUID())
        }})}/>
        <AnyDoc$ title$="Any document (sys_any_document_ref)" data_path$={path_$.any_doc$} width$={34}/>
        <AnyCatalog$ title$="Any catalog (sys_any_catalog_ref)" data_path$={path_$.any_catalog$} width$={34}/>
        <IdentityReadback$ class_name$={styles.output}/>
    </>
}
