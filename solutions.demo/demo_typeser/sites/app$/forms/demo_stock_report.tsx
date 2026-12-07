// auto imports here:
/*<<MD*/
import {attr_dynamic_view, attr_ref, attr_scalar, md_form, sys_bool, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {demo_sku, demo_stock_quantity, demo_subsystems, demo_warehouse, app_user, app_web_socket, configuration, demo_attachment, demo_attachment_file, demo_attachment_name, demo_attachment_owner, demo_feat_capacity, demo_feat_cascade_line, demo_feat_decimal, demo_feat_entry_kind, demo_feat_erp_line, demo_feat_ledger_input, demo_feat_ledger_result, demo_feat_release, demo_feat_service_policy, demo_feat_tariff, demo_feat_time, demo_feat_ui_action, demo_feat_ui_date, demo_feat_ui_hours, demo_feat_ui_inspection, demo_feat_ui_link, demo_feat_ui_month, demo_feat_ui_review, demo_feat_ui_step, demo_feat_work_entry, demo_feat_work_line, demo_feat_workstream, demo_feature_ticket, demo_field_code, demo_field_markdown, demo_field_notes, demo_field_short_text, demo_field_value, demo_link_input, demo_link_result, demo_practice_settings, demo_print_batch, demo_print_document, demo_print_line, demo_print_request, demo_request, demo_request_state, demo_sku_kind, demo_sku_kind_property, demo_sku_minimum, demo_sku_property, demo_sku_property_value, demo_sku_stock, demo_sku_value, demo_stock_access, demo_stock_balance_input, demo_stock_balance_result, demo_stock_balance_row, demo_stock_document, demo_stock_document$audit, demo_stock_document$expense, demo_stock_document$minimum, demo_stock_document$print, demo_stock_document$receipt, demo_stock_document$transfer, demo_stock_kind, demo_stock_line, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_uom, low_stock, sku_stock_template, trigger} from "../md";
import type {Ref} from "typeser/ref";
import {keyNames$} from "typeser/key-names";
import type {DynamicViewResultRow} from "typeser/query/dynamic-view";
import {md_dynamic_view, q_dynamic_query_language, dynamicViewFieldPaths$} from "typeser/query/dynamic-view";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {q_comparison, q_conditional_appearance, q_order, q_sort_direction} from "src/platform/query/query-metadata";
import {ui_enum_fixing_in_table, ui_enum_table_representation, ui_enum_table_selection_mode, ui_enum_tooltip_representation} from "src/platform/ui/model/ui-enums";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import {Decoration} from "typeser/ui/decoration";
/*MD>>*/
// custom imports here:

import {isEmptyRef$, refGuid$} from "typeser/ref";
import {printStock$} from "../../../stock-print";
import {readWarehouseStock$} from "../../../warehouse-stock";
import {formCommand$, withObjectCommandErrors$} from "typeser/commands";
import styles from "../../../work-features.module.css";

// auto code here:
/*<<MD*/
function rows$() {
    return {
        ref$: "00000000-0000-0000-0000-00020d89ffec",
        main_table$: demo_sku,
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        data_parameters$: [{name$: "warehouse", value_type$: demo_warehouse}],
        fields$: [{field$: {field$: keyNames$.ref$ as "ref$", logical_id$: 1, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.parent$ as "parent$", logical_id$: 2, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.is_group$ as "is_group$", logical_id$: 3, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.description$ as "description$", logical_id$: 4}}, {field$: {field$: keyNames$.code$ as "code$", logical_id$: 5}}, {field$: {field$: keyNames$.uom$ as "uom$", logical_id$: 6}}, {field$: {field$: keyNames$.quantity$ as "quantity$", logical_id$: 7, title$: "Stock", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.is_deleted$ as "is_deleted$", logical_id$: 8, use_restriction$: {field$: true, condition$: true, order$: true, group$: true}}}, {field$: {field$: keyNames$.minimum$ as "minimum$", logical_id$: 9, title$: "Minimum stock", value_role$: attr_scalar, value_type$: demo_stock_quantity}}, {field$: {field$: keyNames$.has_minimum$ as "has_minimum$", logical_id$: 10, title$: "Minimum is set", value_role$: attr_scalar, value_type$: sys_bool}}],
        settings$: [],
        key_fields$: [],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT s.ref$, s.parent$, s.is_group$, s.description$, s.code$, s.uom$,
       stock.quantity$, s.is_deleted$, stock.minimum$, stock.has_minimum$
FROM demo_sku AS s
JOIN demo_warehouse AS w ON w.ref$ = &warehouse AND NOT w.is_group$
JOIN (
    SELECT folder.ref$, folder.parent$, 0::demo_stock_quantity AS quantity$,
           0::demo_stock_quantity AS minimum$, false::sys_bool AS has_minimum$
    FROM demo_sku AS folder WHERE folder.is_group$
    UNION ALL
    SELECT item.ref$, item.parent$, coalesce(b.quantity$, 0)::demo_stock_quantity,
           coalesce(m.minimum$, 0)::demo_stock_quantity, (m.sku$ IS NOT NULL)::sys_bool
    FROM demo_sku AS item
    LEFT JOIN demo_sku_stock.balance(, warehouse$ = &warehouse) AS b ON b.sku$ = item.ref$
    LEFT JOIN (WITH minimum_rows AS MATERIALIZED (
        SELECT r.sku$, r.minimum$ FROM demo_sku_minimum.slice_last(, warehouse$ = &warehouse) AS r
    ) SELECT sku$, minimum$ FROM minimum_rows) AS m ON m.sku$ = item.ref$
    WHERE NOT item.is_group$
) AS stock ON stock.ref$ = s.ref$ AND stock.parent$ = s.parent$`
        }:undefined,
    } as const
}

export type Form = typeof demo_stock_report
export class demo_stock_report extends md_form {
    declare warehouse$: Ref<demo_warehouse>
    declare rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof rows$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "sku-stock", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, navigation_text$: "Tree list, accumulation balance, slice_last minimums, conditional appearance, print and Excel XLSX", code$: 3465, description$: "SKU stock"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, rows$: {role: attr_dynamic_view, type: rows$, main_field$: true, code$: 2, description$: "SKU stock"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$, use$} = form$
    const {Warehouse$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Sku$, Code$, Unit$, Stock$, Minimum$, HasMinimum$} = createMaterializedItems_$(sys_ui_f_field)
    const {Rows$} = createMaterializedItems_$(sys_ui_f_dynamic_view<typeof form$.rows$>)
    const {Print$} = createMaterializedItems_$(sys_ui_f_button)
    const {Message$} = createMaterializedItems_$(Decoration)
    const {Guide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    form$.set_main_item_$(Rows$)
    const settings$ = form$.rows$.settings$.firstRow ?? form$.rows$.settings$.addLast({})
    const fields$ = dynamicViewFieldPaths$(rows$())
    settings$.order$ = q_order.adjust_value$({items$: [
        {order_item$: {use$: true, field$: fields$.quantity$, order_type$: q_sort_direction.desc$}},
        {order_item$: {use$: true, field$: fields$.description$, order_type$: q_sort_direction.asc$}},
    ]})
    settings$.conditional_appearance$ = q_conditional_appearance.adjust_value$({items$: [{item$: {
        use$: true, presentation$: "Below minimum stock",
        fields$: {items$: [{use$: true, field$: fields$.quantity$}]},
        filter$: {items$: [
            {filter_item$: {use$: true, left_value$: fields$.has_minimum$, comparison_type$: q_comparison.equal$, right_value$: {value$: true}}},
            {filter_item$: {use$: true, left_value$: fields$.quantity$, comparison_type$: q_comparison.less$, right_value$: {field$: fields$.minimum$}}},
        ]},
    } }]})
    settings$.conditional_appearance$.items$.firstRow!.item$.appearance$.set_style$(low_stock)
    const setWarehouse$ = () => {
        const selected$ = !isEmptyRef$(form$.warehouse$)
        form$.rows$.set_parameter$("warehouse",form$.warehouse$)
        Rows$.visible$ = Commands$.visible$ = selected$
        Message$.visible$ = !selected$
    }
    if (isEmptyRef$(form$.warehouse$)) form$.warehouse$ = demo_warehouse.getRef$(refGuid$(demo_warehouse.north$))
    setWarehouse$()
    use$(path_$.warehouse$)(() => {
        setWarehouse$()
        if (Rows$.visible$) void Rows$.refresh_$()
    })
    const print$ = () => withObjectCommandErrors$(form$, async () => {
        const warehouse$ = form$.warehouse$
        if (isEmptyRef$(warehouse$)) return
        const rows$ = await readWarehouseStock$(demo_stock_balance_input, trigger.demo_stock_balance$, warehouse$)
        if (!form$.lifetime_signal_$.aborted && warehouse$ === form$.warehouse$)
            await printStock$(form$, rows$, warehouse$.description$, sku_stock_template)
    }, "Print SKU stock")
    return <Form$ title$="SKU stock" auto_title$={false}>
        <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$} input_hint$="Type warehouse name or code (NTH, STH…)"
            extended_tooltip$="Supports multi-word prefix search by warehouse name or document prefix code."
            tooltip_representation$={ui_enum_tooltip_representation.button$}/>
        <Commands$ command_source$={Rows$} auto_fill$><Print$ command$={formCommand$("Print SKU stock", print$)}/></Commands$>
        <Guide$ markdown$ title$={"Choose a warehouse to see its current stock. Posting a document updates the total for each warehouse and SKU. This list reads those totals through `demo_sku_stock.balance(, warehouse$ = &warehouse)`.\n\nA highlighted **Stock** value is below the latest posted **Minimum stock** for this warehouse. An empty minimum means no limit has been set. Open **All actions → Configure list… → Conditional appearance** to inspect the comparison and its style.\n\nDouble-click a SKU to open its card or use **Create** to add one. **Print SKU stock** includes items in collapsed folders."}/>
        <Message$ title$="Select a warehouse."/>
        <Rows$ selection_mode$={ui_enum_table_selection_mode.single_row$} title$="SKU stock" data_path$={path_$.rows$} class_name$={styles.entries} representation$={ui_enum_table_representation.tree$} initial_tree_view_level$={form$.parameters$.row_url_$ || form$.parameters$.row$ ? 0 : 1}>
            <Sku$ title$="SKU" data_path$={Rows$.rowPath_$.description$} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
            <Stock$ title$="Stock" data_path$={Rows$.rowPath_$.quantity$} mark_negatives$ custom_table_cell$={(use$, row$: DynamicViewResultRow<ReturnType<typeof rows$>>) => {
                const [folder$, quantity$] = use$(row$.is_group$, row$.quantity$)
                return folder$ || quantity$ == null ? "" : quantity$.toLocaleString("en-US", {maximumFractionDigits: 3})
            }}/>
            <HasMinimum$ visible$={false} use_always$ title$="Minimum is set" data_path$={Rows$.rowPath_$.has_minimum$}/>
            <Minimum$ title$="Minimum stock" data_path$={Rows$.rowPath_$.minimum$} custom_table_cell$={(use$, row$: DynamicViewResultRow<ReturnType<typeof rows$>>) => {
                const [minimum$, set$] = use$(row$.minimum$, row$.has_minimum$)
                return set$ ? minimum$?.toLocaleString("en-US", {maximumFractionDigits: 3}) : ""
            }}/>
            <Code$ title$="Code" data_path$={Rows$.rowPath_$.code$}/>
            <Unit$ title$="Unit of measure" data_path$={Rows$.rowPath_$.uom$}/>
        </Rows$>
    </Form$>
}
