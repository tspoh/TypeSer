import {metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {md_dynamic_view} from "src/platform/query/dynamic-view"
import {effectiveDynamicViewGrouping$, effectiveDynamicViewSelection$, projectDynamicViewSettings$, qFieldKey$, validateDynamicViewSettings$} from "src/platform/query/dynamic-view-settings-context"
import type {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui"
import type {MdJsonInstance} from "src/platform/types/types"
import {q_comparison, q_filter, q_order, q_selected_fields, q_setting_structure_item_collection} from "src/platform/query/query-metadata"
import type {demo_purchase_receipt} from "../../../solutions.demo/demo_typeser/md"

export function checkListFieldRestrictions$(expect$: (condition$: unknown, message$: string) => void,
    documents$: typeof demo_purchase_receipt, item$: sys_ui_f_dynamic_view) {
    const names$ = (view$: md_dynamic_view, purpose$: "selection_fields$" | "group_fields$" | "order_fields$" | "filter_fields$") => {
        const projection$ = projectDynamicViewSettings$(view$)
        return projection$[purpose$].map(field$ => projection$.projected_field_by_path$.get(qFieldKey$(field$.field$))!.name$)
    }
    const plain$ = md_dynamic_view.adjust_value$({main_table$: documents$})
    expect$(names$(plain$, "group_fields$").includes("code$") && names$(plain$, "order_fields$").includes("posted$"),
        "Existing lists without restrictions keep their original choices")
    const sparse$ = md_dynamic_view.adjust_value$({main_table$: documents$, fields$: [
        {field$: {field$: "code$", use_restriction$: {group$: true, order$: false}}},
    ]})
    expect$(!names$(sparse$, "group_fields$").includes("code$") && names$(sparse$, "order_fields$").includes("code$") &&
        names$(sparse$, "group_fields$").includes("warehouse$"), "A standard list can override one field while auto-fill includes its siblings")
    sparse$.auto_fill_available_fields$ = false
    expect$(names$(sparse$, "selection_fields$").join() === "code$" && names$(sparse$, "group_fields$").length === 0,
        "A manual standard list exposes only its declared fields")
    const reopened$ = md_dynamic_view.adjust_value$(sparse$.toJSON("0") as MdJsonInstance<md_dynamic_view>, metadataTypeRoot$(documents$))
    expect$(names$(reopened$, "selection_fields$").join() === "code$", "The explicit manual mode survives serialization")
    const empty$ = md_dynamic_view.adjust_value$({main_table$: documents$, auto_fill_available_fields$: false})
    expect$(!names$(empty$, "order_fields$").length && !names$(empty$, "group_fields$").length,
        "An empty manual list has no grouping or sorting choices")
    const filtered$ = projectDynamicViewSettings$(sparse$, {field_available_$: field$ => field$ !== documents$.fields_$.code$})
    expect$(!filtered$.order_fields$.length, "An explicit false restriction respects source availability")

    const filterId$ = "1d226952-2380-40ea-8b78-4269a7db3fec"
    const orderId$ = "dfc400a4-bc5c-4c8d-b55c-d2e1afb32262"
    const groupId$ = "6bd71af8-7a8f-49a2-8c70-cbccf1c11ce2"
    const order$ = (...ids$: number[]) => q_order.adjust_value$({user_setting_id$: orderId$,
        items$: ids$.map(id$ => ({order_item$: {use$: true, field$: {path$: [id$]}}}))})
    const groups$ = (...ids$: number[]) => q_setting_structure_item_collection.adjust_value$({user_setting_id$: groupId$,
        items$: [{group$: {use$: true, group_fields$: {items$: ids$.map(id$ => ({group_field$: {use$: true, field$: {path$: [id$]}}}))}}}]})
    const original$ = md_dynamic_view.adjust_value$({main_table$: documents$, custom_query$: true, fields$: [
        {field$: {field$: "code$", logical_id$: 31}}, {field$: {field$: "posted$", logical_id$: 77}},
    ]})
    const originalSettings$ = original$.settings$.addLast({})
    originalSettings$.structure$ = groups$(1, 2)
    originalSettings$.order$ = order$(2, 1)
    originalSettings$.filter$ = q_filter.adjust_value$({user_setting_id$: filterId$, items$: [
        {filter_item$: {use$: true, comparison_type$: q_comparison.equal$, left_value$: {path$: [2]}, right_value$: {field$: {path$: [1]}}}},
        {filter_item$: {use$: true, comparison_type$: q_comparison.equal$, left_value$: {path$: [2]}, right_value$: {value$: true}}},
    ]})
    item$.data_path$ = original$
    const saved$ = item$.browser_query_settings_$()
    const updated$ = md_dynamic_view.adjust_value$({main_table$: documents$, custom_query$: true, fields$: [
        {field$: {field$: "posted$", logical_id$: 77, use_restriction$: {order$: true, field$: true}}},
        {field$: {field$: "code$", logical_id$: 31, use_restriction$: {group$: true, condition$: true}}},
        {field$: {field$: "lines$", logical_id$: 80, use_restriction$: {order$: false, group$: false}}},
    ], settings$: [{filter$: {user_setting_id$: filterId$}}]})
    expect$(!names$(updated$, "order_fields$").includes("lines$") && !names$(updated$, "group_fields$").includes("lines$"),
        "A row collection stays unavailable for ordering and grouping")
    item$.data_path$ = updated$
    expect$(item$.apply_browser_query_settings_$(saved$), "Stored settings restore against the new field order and restrictions")
    const settings$ = updated$.settings$.firstRow!
    const restoredOrders$ = [...settings$.order$.items$].map(row$ => qFieldKey$(row$.order_item$.field$))
    const restoredFilters$ = [...settings$.filter$.items$].map(row$ => row$.filter_item$)
    expect$(effectiveDynamicViewGrouping$(updated$).map(level$ => level$.field$.name$).join() === "posted$" &&
        restoredOrders$.join() === "2" && restoredFilters$.length === 1 && qFieldKey$(restoredFilters$[0].left_value$) === "1" &&
        restoredFilters$[0].right_value$.value$ === true, "Restoring keeps eligible levels and conditions by logical ID and removes a forbidden right operand")
    expect$(!effectiveDynamicViewSelection$(updated$).some(field$ => field$.name$ === "posted$") &&
        names$(updated$, "filter_fields$").includes("posted$"), "Selection and filter restrictions are independent of grouping")
    updated$.fixed_settings$.order$ = order$(1)
    updated$.fixed_settings$.filter$ = q_filter.adjust_value$({items$: [
        {filter_item$: {use$: true, comparison_type$: q_comparison.filled$, left_value$: {path$: [2]}, right_value$: {}}},
    ]})
    expect$(!validateDynamicViewSettings$(updated$).length, "Fixed author filters and tie-break order remain usable")
    settings$.selection$ = q_selected_fields.adjust_value$({items$: [{selected_field$: {use$: true, field$: {path$: [1]}}}]})
    settings$.filter$ = updated$.fixed_settings$.filter$
    settings$.order$ = order$(1)
    settings$.structure$ = groups$(2)
    const issues$ = validateDynamicViewSettings$(updated$)
    expect$(["selection", "filter", "order", "grouping"].every(purpose$ =>
        issues$.some(issue$ => issue$.message$.includes("Unavailable Dynamic View " + purpose$ + " field"))),
        "Settings validation identifies restricted selection, filter, order and grouping fields")
}
