import {attr_memory, attr_memory_union, attr_ref, attr_ref_union, attr_ref_union_list, attr_scalar_list, attr_scalar_ref_union, attr_table, attr_tree, md_form, sys_include_in_interface, sys_string100} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import type {Ref} from "typeser/ref";
import {demo_attachment_owner, demo_feat_cascade_line, demo_feat_ui_action, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_review, demo_feat_ui_step, demo_field_value, demo_purchase_receipt, demo_sku, demo_sku_kind, demo_subsystems, demo_warehouse, app_user, app_web_socket, configuration, demo_account_number, demo_accounts, demo_attachment, demo_attachment_file, demo_attachment_name, demo_balance_sheet, demo_box_dimensions, demo_box_fragile, demo_box_insurance, demo_box_line, demo_box_measure, demo_box_phone, demo_box_signature, demo_box_weight, demo_counterparty, demo_counterparty_balance_input, demo_counterparty_balance_result, demo_debt_kind, demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_expense_analysis, demo_expense_category, demo_expenses, demo_expenses_recorder, demo_feat_capacity, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_month, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_general_ledger, demo_income_statement, demo_inventory_activity, demo_journal, demo_ledger, demo_ledger_recorder, demo_link_input, demo_link_result, demo_minimum_stock, demo_minimum_stock$minimum, demo_minimum_stock$print, demo_minimum_stock_line, demo_money, demo_payment, demo_payment_kind, demo_percent, demo_practice_settings, demo_price, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_profit_loss_doc, demo_profit_loss_expense, demo_profit_loss_input, demo_profit_loss_result, demo_purchase_receipt$print, demo_purchase_receipt$receipt, demo_purchase_receipt_line, demo_reconciliation, demo_request, demo_request_state, demo_sales, demo_sales_analysis, demo_sales_invoice, demo_sales_invoice$expense, demo_sales_invoice$print, demo_sales_invoice_line, demo_settlement, demo_settlement_activity, demo_settlement_recorder, demo_shipping_box, demo_sku_cost, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_stock_quantity, demo_stock_recorder, demo_stock_transfer, demo_stock_transfer$print, demo_stock_transfer$transfer, demo_stock_transfer_line, demo_stock_write_off, demo_stock_write_off$print, demo_stock_write_off$write_off, demo_stock_write_off_line, demo_trial_balance, demo_uom, demo_walkthrough_input, demo_walkthrough_result, demo_warehouse_audit, demo_warehouse_audit$audit, demo_warehouse_audit$print, demo_warehouse_audit_line, demo_warehouse_document_ref, low_stock, sku_stock_template, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_columns, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_list_view, sys_ui_f_table_view, sys_ui_f_tree_view, sys_ui_form_command} from "typeser/ui-items";
import {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "typeser/tree-wrappers";
import {sys_ui_memory_object_properties} from "src/platform/ui/form/system-forms";
import {ui_enum_column_edit_mode, ui_enum_columns_group, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_row_actions_show_type} from "typeser/ui-enums";
import {path} from "typeser/metadata/path";
import {featureGuide$} from "../../../shared-ui/feature-guide";
import {observeChecklist$} from "../../../shared-ui/checklist-progress";
import styles from "../../../shared-ui/demo-feat-ui.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_ui_lists
export class demo_feat_ui_lists extends md_form {
    declare labels$: attr_list_wrapper<typeof sys_string100>
    declare related$: attr_list_wrapper<typeof demo_attachment_owner>
    declare value$: U<typeof demo_field_value>
    declare target$: RU<typeof demo_attachment_owner>
    declare proposal$: MU<typeof demo_feat_ui_action>
    declare kind$: Ref<demo_sku_kind>
    declare sku$: Ref<demo_sku>
    declare union_warehouse$: Ref<demo_warehouse>
    declare filtered_owner$: RU<typeof demo_attachment_owner>
    declare cascade_lines$: attr_table_wrapper<demo_feat_cascade_line>
    declare steps$: attr_tree_wrapper<demo_feat_ui_step>
    declare review$: demo_feat_ui_review
    declare grouped_columns_steps$: attr_table_wrapper<demo_feat_ui_inspection>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-lists", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, navigation_text$: "Scalar, reference and memory unions, union choice policies, cascading table clear, prefix search, inline row editing, totals, embedded trees", code$: 2219, description$: "Unions, choices & inline tables"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({labels$: {role: attr_scalar_list, type: sys_string100, code$: 1, description$: "Labels"}, related$: {role: attr_ref_union_list, type: demo_attachment_owner, code$: 2, description$: "Related records"}, value$: {role: attr_scalar_ref_union, type: demo_field_value, code$: 3, description$: "Property value"}, target$: {role: attr_ref_union, type: demo_attachment_owner, code$: 4, description$: "Related record"}, proposal$: {role: attr_memory_union, type: demo_feat_ui_action, code$: 5, description$: "Proposed action"}, kind$: {role: attr_ref, type: demo_sku_kind, code$: 10, description$: "Item kind"}, sku$: {role: attr_ref, type: demo_sku, code$: 11, description$: "SKU", choice_parameter_links$: [{parameter$: {field$: {root_type$: demo_sku, path$: path<typeof demo_sku>().kind$}}, source$: {root_type$: demo_feat_ui_lists, path$: path<typeof demo_feat_ui_lists>().kind$}, scope$: "Local"}]}, union_warehouse$: {role: attr_ref, type: demo_warehouse, code$: 12, description$: "Warehouse (try typing NTH)"}, filtered_owner$: {role: attr_ref_union, type: demo_attachment_owner, code$: 13, description$: "Filtered union owner", choice_parameter_links$: [{parameter$: {field$: {root_type$: demo_sku, path$: path<typeof demo_sku>().kind$}}, source$: {root_type$: demo_feat_ui_lists, path$: path<typeof demo_feat_ui_lists>().kind$}, scope$: "Local"}, {parameter$: {field$: {root_type$: demo_purchase_receipt, path$: path<typeof demo_purchase_receipt>().warehouse$}}, source$: {root_type$: demo_feat_ui_lists, path$: path<typeof demo_feat_ui_lists>().union_warehouse$}, scope$: "Local"}]}, cascade_lines$: {role: attr_table, type: demo_feat_cascade_line, code$: 14, description$: "Cascade lines"}, steps$: {role: attr_tree, type: demo_feat_ui_step, code$: 7, description$: "Checklist"}, review$: {role: attr_memory, type: demo_feat_ui_review, code$: 8, description$: "Review"}, grouped_columns_steps$: {role: attr_table, type: demo_feat_ui_inspection, code$: 9, description$: "Review steps"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {ShowcasePages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(ShowcasePages$)
    const {ListsTab$, ScalarUnionTab$, RefUnionTab$, MemoryUnionTab$, DependentChoiceTab$, ChecklistTab$, NestedTab$, GroupedColumnsTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_ui_lists.tsx",
            proves$: "Choose the active type of a draft value and bind editors and table commands to it.",
            steps$: [
                "Open **Scalar union**, clear the number and enter a text value.",
                "On **Dependent choice**, change **Item kind** to watch the union owner and table rows clear while the `DontChange` column keeps its selection.",
                "On **Nested editor**, open the sign-off, its inspection and the checklist step. Choose **OK** at each level to carry your change back to the form.",
            ],
            excerpt$: "ui_lists",
            contract$: "The active metadata type travels with a union value. Branch-qualified choice policies filter union targets and cascade Clear across table rows while preserving DontChange columns.",
        })}
        <ShowcasePages$>
            <ScalarUnionTab$ title$="Scalar union">{ScalarUnionPage$(form$)}</ScalarUnionTab$>
            <RefUnionTab$ title$="Reference union">{RefUnionPage$(form$)}</RefUnionTab$>
            <MemoryUnionTab$ title$="Memory union">{MemoryUnionPage$(form$)}</MemoryUnionTab$>
            <DependentChoiceTab$ title$="Dependent choice">{DependentChoicePage$(form$)}</DependentChoiceTab$>
            <ChecklistTab$ title$="Checklist">{ChecklistPage$(form$)}</ChecklistTab$>
            <NestedTab$ title$="Nested editor">{NestedPage$(form$)}</NestedTab$>
            <GroupedColumnsTab$ title$="Grouped columns">{GroupedColumnsPage$(form$)}</GroupedColumnsTab$>
            <ListsTab$ title$="Lists">{ListsPage$(form$)}</ListsTab$>
        </ShowcasePages$>
    </Form$>
}

function ListsPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {Guide$} = createMaterializedItems_$(Decoration)
    const {Labels$} = createMaterializedItems_$(sys_ui_f_list_view<typeof form$.labels$>)
    const {Related$} = createMaterializedItems_$(sys_ui_f_list_view<typeof form$.related$>)
    const {LabelsBar$, RelatedBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Label$, Record$} = createMaterializedItems_$(sys_ui_f_field)
    form$.labels$.addLast({value$: "release"})
    form$.related$.addLast({value$: demo_attachment_owner.adjust_value$(demo_sku.oats$.ref$)})
    return <>
        <Guide$ title$="Add a second label in the first list. Each element is a text value stored in the current draft."/>
        <Labels$ data_path$={form$.labels$} class_name$={styles.list}><LabelsBar$/><Label$ title$="Label" data_path$={Labels$.rowPath_$.value$}/></Labels$>
        <Related$ data_path$={form$.related$} class_name$={styles.list}><RelatedBar$/><Record$ title$="Related record" data_path$={Related$.rowPath_$.value$}/></Related$>

    </>
}

function ScalarUnionPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {ScalarUnionGuide$} = createMaterializedItems_$(Decoration)
    const {Value$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Kind$} = createMaterializedItems_$(Decoration)
    const show$ = () => {
        const value$ = form$.value$
        Kind$.title$ = value$ === null ? "Value is empty" : "Current primitive type: " + typeof value$
    }
    form$.value$ = demo_field_value.adjust_value$(7)
    form$.use$(path_$.value$)(show$)
    show$()
    return <>
        <ScalarUnionGuide$ title$="Start with the number 7. Clear the field, choose a text or Boolean type and enter a value. The same field changes editor with its selected type."/>
        <Value$ data_path$={path_$.value$}/><Kind$/>

    </>
}

function RefUnionPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {RefUnionGuide$} = createMaterializedItems_$(Decoration)
    const {Target$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Identity$} = createMaterializedItems_$(Decoration)
    form$.target$ = demo_attachment_owner.adjust_value$(demo_sku.oats$.ref$)
    const show$ = () => {
        const ref$ = form$.target$
        Identity$.title$ = ref$ ? ref$.metadata_$.description$ + " · " + ref$.ref_guid_$ : "No related record"
    }
    form$.use$(path_$.target$)(show$)
    show$()
    return <>
        <RefUnionGuide$ title$="Clear the Rolled oats reference, then choose a warehouse document or a SKU from the type chooser. The same reference field keeps the chosen object's type and stable identifier."/>
        <Target$ data_path$={path_$.target$}/><Identity$/>

    </>
}

function MemoryUnionPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {MemoryUnionGuide$} = createMaterializedItems_$(Decoration)
    const {Draft$, Link$, Edit$} = createMaterializedItems_$(sys_ui_f_button)
    const {Active$} = createMaterializedItems_$(Decoration)
    const draft$ = () => { form$.proposal$ = demo_feat_ui_action.adjust_value$(demo_feat_ui_step.adjust_value$({summary$: "Review acceptance criteria", done$: false})) }
    const link$ = () => { form$.proposal$ = demo_feat_ui_action.adjust_value$(demo_feat_ui_link.adjust_value$({})) }
    const show$ = () => {
        const value$ = form$.proposal$
        if (value$ instanceof demo_feat_ui_step) {
            Active$.title$ = "Checklist step - " + value$.summary$ + (value$.done$ ? " (done)" : " (open)")
        } else if (value$ instanceof demo_feat_ui_link) {
            Active$.title$ = value$.sku$ === demo_sku.empty_value_$ ? "Link SKU - choose a SKU" : "Link SKU - " + value$.sku$.ref_guid_$
        }
    }
    const edit$ = async () => {
        const current$ = form$.proposal$
        if (!current$) return
        const result$ = await sys_ui_memory_object_properties.open_$({
            owner$: form$, main$: current$.copy_object_$(), title$: current$.metadata_$.description$,
            view_mode$: ui_enum_form_view_mode.floating$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
        })
        if (result$ instanceof demo_feat_ui_step || result$ instanceof demo_feat_ui_link)
            form$.proposal$ = demo_feat_ui_action.adjust_value$(result$)
    }
    draft$()
    form$.use$(path_$.proposal$)(show$)
    show$()
    return <>
        <MemoryUnionGuide$ title$="Choose Draft a step, then Edit proposed action. Change the step and choose OK. Switch to Link a SKU and use the same command to select a SKU. The displayed value follows the active type."/>
        <Draft$ command$={sys_ui_form_command.adjust_value$({title$: "Draft a step", action$: draft$})}/>
        <Link$ command$={sys_ui_form_command.adjust_value$({title$: "Link a SKU", action$: link$})}/>
        <Active$/><Edit$ command$={sys_ui_form_command.adjust_value$({title$: "Edit proposed action", action$: edit$})}/>

    </>
}

function DependentChoicePage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {DependentChoiceGuide$, CascadeGuide$} = createMaterializedItems_$(Decoration)
    form$.kind$ = demo_sku_kind.getRef$(demo_sku_kind.ingredient$.ref_guid_$)
    form$.union_warehouse$ = demo_warehouse.getRef$(demo_warehouse.north$.ref_guid_$)
    form$.filtered_owner$ = demo_attachment_owner.adjust_value$(demo_sku.oats$.ref$)
    if (!form$.cascade_lines$.firstRow) {
        form$.cascade_lines$.addLast({label$: "Row 1", cleared_sku$: demo_sku.getRef$(demo_sku.oats$.ref_guid_$), kept_sku$: demo_sku.getRef$(demo_sku.oats$.ref_guid_$)})
        form$.cascade_lines$.addLast({label$: "Row 2", cleared_sku$: demo_sku.getRef$(demo_sku.oats$.ref_guid_$), kept_sku$: demo_sku.getRef$(demo_sku.oats$.ref_guid_$)})
    }
    const {ItemKind$, Item$, UnionWarehouse$, FilteredOwner$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {CascadeTable$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.cascade_lines$>)
    const {CascadeBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {CascadeLabel$, ClearedSku$, KeptSku$} = createMaterializedItems_$(sys_ui_f_field)
    const skuKindParam$ = {field$: {root_type$: demo_sku, path$: path<typeof demo_sku>().kind$}}
    return <>
        <DependentChoiceGuide$ title$="Choose Ingredient and select Rolled oats. Switch to Finished product: SKU and Filtered union owner clear automatically and offer matching choices. In Warehouse, type NTH or North NTH to test multi-word prefix search via included_in_search_representation$."/>
        <ItemKind$ title$="Item kind" data_path$={path_$.kind$}/>
        <Item$ title$="SKU" data_path$={path_$.sku$}/>
        <UnionWarehouse$ title$="Warehouse (prefix search: NTH, STH)" data_path$={path_$.union_warehouse$} input_hint$="Type NTH or North NTH"/>
        <FilteredOwner$ title$="Filtered union owner (SKU by kind · Document by warehouse)" data_path$={path_$.filtered_owner$}/>
        <CascadeGuide$ title$="Table cascade: changing Item kind clears Cleared on kind change in every row (Clear) while preserving Kept on kind change (DontChange) and updating its candidate filter."/>
        <CascadeTable$ title$="Cascade lines" data_path$={path_$.cascade_lines$} class_name$={styles.collection} height_in_table_rows$={3}>
            <CascadeBar$/>
            <CascadeLabel$ title$="Line" data_path$={CascadeTable$.rowPath_$.label$} width$={10}/>
            <ClearedSku$ title$="Cleared on kind change" data_path$={CascadeTable$.rowPath_$.cleared_sku$} edit_mode$={ui_enum_column_edit_mode.directly$}
                choice_parameter_links$={[{parameter$: skuKindParam$, source$: path_$.kind$}]}/>
            <KeptSku$ title$="Kept on kind change" data_path$={CascadeTable$.rowPath_$.kept_sku$} edit_mode$={ui_enum_column_edit_mode.directly$}
                choice_parameter_links$={[{parameter$: skuKindParam$, source$: path_$.kind$, change_mode$: "DontChange"}]}/>
        </CascadeTable$>

    </>
}

function ChecklistPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {ChecklistGuide$, Progress$} = createMaterializedItems_$(Decoration)
    const {Steps$} = createMaterializedItems_$(sys_ui_f_tree_view<typeof form$.steps$>)
    const {Bar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Name$} = createMaterializedItems_$(sys_ui_f_field)
    const {Done$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const parent$ = form$.steps$.addLast({summary$: "Prepare release"})
    parent$.addChild({summary$: "Review acceptance criteria", done$: true})
    parent$.addChild({summary$: "Verify release notes", done$: false})
    observeChecklist$(form$, () => form$.steps$, path_$.steps$, (done$, total$) => {
        Progress$.title$ = done$ + " of " + total$ + " steps complete"
    })
    return <>
        <ChecklistGuide$ title$="Expand Prepare release, select a child and edit its Done flag. Use the tree commands to add a sibling or a child. Collapse the parent and expand it again to inspect the hierarchy in this draft."/>
        <Progress$/>
        <Steps$ data_path$={form$.steps$} class_name$={styles.collection} initial_tree_view_level$={2}>
            <Bar$/>
            <Done$ title$="Done" edit_mode$={ui_enum_column_edit_mode.directly$} data_path$={Steps$.rowPath_$.done$}/>
            <Name$ title$="Checklist step" data_path$={Steps$.rowPath_$.summary$}/>
        </Steps$>

    </>
}

function NestedPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$, path_$} = form$
    const {NestedGuide$} = createMaterializedItems_$(Decoration)
    form$.review$ = demo_feat_ui_review.adjust_value$({
        reviewer$: "Sam", month$: new Date(2026, 4, 20),
        inspection$: {area$: "Receiving dock", assignee$: "Morgan", step$: {summary$: "Scan the pallet label", done$: false}},
    })
    const {Reviewer$, Month$, WorkArea$, AcceptedStep$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {AcceptedDone$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const {NestedEdit$} = createMaterializedItems_$(sys_ui_f_button)
    const edit$ = async () => {
        const draft$ = form$.review$.copy_object_$()
        const accepted$ = await sys_ui_memory_object_properties.open_$({
            main$: draft$, owner$: form$, title$: "Edit sign-off",
            view_mode$: ui_enum_form_view_mode.floating$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
        })
        if (accepted$ instanceof demo_feat_ui_review) form$.review$ = accepted$
    }
    return <>
        <NestedGuide$ title$="Choose Edit sign-off. Open Inspection with the … button, then open Checklist step. Edit the step and choose OK in each window. Cancel at any level to discard the changes in that window."/>
        <NestedEdit$ command$={sys_ui_form_command.adjust_value$({title$: "Edit sign-off", action$: edit$})}/>
        <Reviewer$ data_path$={path_$.review$.reviewer$} read_only$/>
        <Month$ data_path$={path_$.review$.month$} read_only$/>
        <WorkArea$ data_path$={path_$.review$.inspection$.area$} read_only$/>
        <AcceptedStep$ title$="Checklist step" data_path$={path_$.review$.inspection$.step$.summary$} read_only$/>
        <AcceptedDone$ title$="Step complete" data_path$={path_$.review$.inspection$.step$.done$} read_only$/>

    </>
}

function GroupedColumnsPage$(form$: FForm<Form>) {
    const {createMaterializedItems_$} = form$
    const {GroupedColumnsGuide$} = createMaterializedItems_$(Decoration)
    const {Table$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.grouped_columns_steps$>)
    const {Group$, StatusColumns$} = createMaterializedItems_$(sys_ui_f_group_columns)
    const {Summary$, Assignee$, Area$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {GroupedColumnsDone$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const {Toggle$} = createMaterializedItems_$(sys_ui_f_button)
    for (const [summary$, done$, assignee$, area$] of [
        ["Scan the pallet label", true, "Morgan", "Receiving dock"],
        ["Count inbound cartons", true, "Alex", "Receiving dock"],
        ["Record the delivery temperature", false, "Sam", "Cold storage"],
        ["Check use-by dates", true, "Priya", "Cold storage"],
        ["Match lot numbers to the manifest", false, "Alex", "Quality desk"],
        ["Measure the sample weight", true, "Sam", "Quality desk"],
        ["Assign a pick location", true, "Morgan", "Dry goods"],
        ["Replenish the picking shelf", false, "Priya", "Dry goods"],
        ["Pack the outbound cartons", true, "Lee", "Packing bench"],
        ["Weigh the sealed cartons", false, "Lee", "Packing bench"],
        ["Attach the carrier labels", false, "Alex", "Dispatch bay"],
        ["Sign the dispatch manifest", false, "Morgan", "Dispatch bay"],
    ] as const) {
        form$.grouped_columns_steps$.addLast({area$, assignee$, step$: demo_feat_ui_step.adjust_value$({summary$, done$})})
    }
    return <>
        <GroupedColumnsGuide$ title$="Each inspection has a step on top, with Done and Assigned to underneath. Work area spans both lines. Toggle the Done column to see the assignee take its place under the step."/>
        <Toggle$ command$={sys_ui_form_command.adjust_value$({title$: "Toggle Done column", action$: () => { GroupedColumnsDone$.visible$ = GroupedColumnsDone$.visible$ === false }})}/>
        <Table$ read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} data_path$={form$.grouped_columns_steps$}
            fixed_row_height$={48} header_height$={3} class_name$={`${styles.collection} ${styles.inspections}`}>
            <Group$ title$="Inspection" group$={ui_enum_columns_group.vertical$} show_title$={false} horizontal_stretch$>
                <Summary$ title$="Checklist step" data_path$={Table$.rowPath_$.step$.summary$} horizontal_stretch$/>
                <StatusColumns$ title$="Assignment" group$={ui_enum_columns_group.horizontal$} show_title$={false}>
                    <GroupedColumnsDone$ title$="Done" data_path$={Table$.rowPath_$.step$.done$}/>
                    <Assignee$ title$="Assigned to" data_path$={Table$.rowPath_$.assignee$} horizontal_stretch$/>
                </StatusColumns$>
            </Group$>
            <Area$ title$="Work area" data_path$={Table$.rowPath_$.area$}/>
        </Table$>

    </>
}
