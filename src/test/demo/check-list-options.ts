import {STORE_PATH} from "src/platform/core/constants"
import {metadataFieldId$, sys_any_scalar_ref_union} from "src/platform/metadata/metadata"
import {md_dynamic_view} from "src/platform/query/dynamic-view"
import {effectiveDynamicViewGrouping$} from "src/platform/query/dynamic-view-settings-context"
import {ListOptionsDraft$, fieldComparisons$, optionsLiteral$, restoreProtectedListFilters$} from "src/platform/query/list-options-model"
import {replaceListGroupingFields$} from "src/platform/query/list-options"
import {q_appearance, q_comparison, q_field, q_filter, q_filter_items_group_type, q_group, q_group_field, q_settings_item_view_mode} from "src/platform/query/query-metadata"
import {getRef$, isRef$} from "src/platform/runtime/impl-ref"
import {configuration, low_stock, demo_attachment, demo_feat_work_entry, demo_purchase_receipt, demo_sku} from "../../../solutions.demo/demo_typeser/md"

export function checkListOptions$(expect$: (condition$: unknown, message$: string) => void) {
    const appearance$ = q_appearance.adjust_value$({}, configuration)
    appearance$.set_style$(low_stock)
    const wire$ = appearance$.toJSON("0") as Record<string, number>
    expect$(wire$["5"] === low_stock.code$ && q_appearance.adjust_value$(wire$, configuration).named_style$ === low_stock,
        "A named style survives ID-mode serialization in its configuration")
    appearance$.set_style$("color: rebeccapurple")
    expect$(!appearance$.named_style$ && appearance$.css_text$ === "color: rebeccapurple" && !appearance$.class_name$,
        "Code can replace a named style with CSS declarations")
    appearance$.set_style$("showroomOverdue")
    expect$(!appearance$.css_text$ && appearance$.class_name$ === "showroomOverdue", "A CSS Modules class stays selectable from code")
    const view$ = md_dynamic_view.adjust_value$({main_table$: demo_feat_work_entry})
    const settings$ = view$.settings$.addLast({})
    const code$ = metadataFieldId$(demo_feat_work_entry.fields_$.code$)
    const posted$ = metadataFieldId$(demo_feat_work_entry.fields_$.posted$)
    const scope$ = (value$: boolean) => q_filter.adjust_value$({items$: [{filter_item$: {
        use$: true, left_value$: {path$: [posted$]}, view_mode$: q_settings_item_view_mode.inaccessible$,
        comparison_type$: q_comparison.equal$, right_value$: {value$: value$},
    }}]})
    settings$.filter$ = scope$(true)
    const draft$ = new ListOptionsDraft$(view$, new Map())
    const field$ = (key$: number) => draft$.fields$.filter.find(f$ => f$.key$ === String(key$))!
    const edit$ = (key$: number) => {
        const row$ = draft$.add$("filter",field$(key$))!
        if (row$.entry$.kind$ !== "condition") throw Error("Expected a filter condition")
        return row$.entry$
    }
    const number$ = edit$(code$)
    number$.values$[0].text$ = "0"
    const bool$ = edit$(posted$)
    const date$ = edit$(metadataFieldId$(demo_feat_work_entry.fields_$.date$))
    date$.comparison$ = "between"
    date$.values$ = ["2025-01-01T08:30","2025-01-02T08:30"].map(text$ => ({...date$.values$[0], text$}))
    const tree$ = draft$.rows$.filter.firstRow!.children
    const group$ = draft$.group$([...tree$].slice(0,2),q_filter_items_group_type.or_group$)!
    draft$.group$([group$],q_filter_items_group_type.not_group$)
    const filter$ = draft$.build$().filter$!
    const items$ = [...filter$.items$.iterate(true)]
    const scalars$ = items$.flatMap(row$ => row$[STORE_PATH].filter_item$ ? [row$.filter_item$.right_value$.value$] : [])
    expect$(scalars$.includes(false) && scalars$.includes(0) && scalars$.includes(true) && scalars$.some(v$ => v$ instanceof Date && v$.getUTCHours() === 8),
        "Typed settings retain false, zero and UTC timestamps in nested NOT / OR and an inclusive range")
    expect$(settings$.filter$.items$.length === 1 && !fieldComparisons$(bool$.field$).includes("between"),"Editing a detached draft preserves the authored filter and Boolean operator choices")
    settings$.filter$ = filter$
    const reopened$ = new ListOptionsDraft$(view$,new Map())
    expect$([...reopened$.rows$.filter.iterate(true)].filter(r$ => r$.entry$.kind$ === "condition").length === 3 &&
        [...reopened$.rows$.filter.iterate(true)].some(r$ => r$.entry$.kind$ === "condition" && r$.entry$.comparison$ === "between"),
        "The range, nested predicates and inaccessible owner filter reopen independently")
    restoreProtectedListFilters$(filter$, scope$(false))
    const lockedRows$ = [...filter$.items$].filter(r$ => r$[STORE_PATH].filter_item$?.view_mode$?.ref_guid_$ === q_settings_item_view_mode.inaccessible$.ref_guid_$)
    expect$(lockedRows$.length === 1 && lockedRows$[0].filter_item$.right_value$.value$ === false,
        "Restoring browser preferences takes its protected predicate from the current form")
    number$.operand$ = "field"; number$.right$ = field$(code$)
    const fieldOperand$ = [...draft$.build$().filter$!.items$.iterate(true)].find(r$ => r$[STORE_PATH].filter_item$?.right_value$?.[STORE_PATH].field$)!.filter_item$.right_value$
    expect$(Object.keys(fieldOperand$.toJSON("0") as object).join() === "2", "A field-to-field comparison has exactly one right operand")
    const attachment$ = md_dynamic_view.adjust_value$({main_table$: demo_attachment})
    const refs$ = new ListOptionsDraft$(attachment$,new Map())
    const owner$ = refs$.fields$.filter.find(f$ => f$.types$.includes(demo_purchase_receipt) && f$.types$.includes(demo_sku))!
    const refRow$ = refs$.add$("filter",owner$)!
    if (refRow$.entry$.kind$ !== "condition") throw Error("Expected an owner condition")
    const skuRef$ = getRef$(demo_sku,1), documentRef$ = getRef$(demo_purchase_receipt,1)
    refRow$.entry$.comparison$ = q_comparison.in_list$
    refRow$.entry$.values$ = [skuRef$,documentRef$].map(v$ => optionsLiteral$(v$.metadata_$,sys_any_scalar_ref_union.adjust_value$(v$)))
    const union$ = refs$.build$().filter$!
    const right$ = union$.items$.firstRow!.filter_item$.right_value$
    const last$ = [...right$.values$][1].value$
    expect$(Object.keys(right$.toJSON("0") as object).join() === "3" && [...right$.values$].every(r$ => isRef$(r$.value$)) &&
        isRef$(last$) && last$.ref_guid_$ === documentRef$.ref_guid_$, "A union IN list carries each concrete reference type and only the list alternative")
    refRow$.entry$.comparison$ = q_comparison.filled$
    expect$(!refs$.build$().filter$!.items$.firstRow!.filter_item$[STORE_PATH].right_value$, "Filled has no right operand")
    refRow$.entry$.comparison$ = q_comparison.equal$
    refRow$.entry$.values$ = [optionsLiteral$(demo_sku, null)]
    const empty$ = refs$.build$().filter$!.items$.firstRow!.filter_item$.right_value$.toJSON("0") as Record<string, unknown>
    expect$(Object.keys(empty$).join() === "1" && empty$["1"] === null, "An empty union value uses the explicit null literal")

    const sku$ = md_dynamic_view.adjust_value$({main_table$: demo_sku})
    const skuSettings$ = sku$.settings$.addLast({})
    const skuDraft$ = (hierarchy$: boolean) => new ListOptionsDraft$(sku$, new Map(), undefined, configuration, hierarchy$)
    const [first$, second$, inactive$] = skuDraft$(false).fields$.group
    const level$ = (field$: q_field, use$ = true) => q_group.adjust_value$({use$, group_fields$: {items$: [{group_field$: {field$, use$: true}}]}})
    const parent$ = skuSettings$.structure$.items$.addLast({group$: level$(first$.path$)})
    parent$.addChild({group$: level$(second$.path$)})
    skuSettings$.structure$.items$.addLast({group$: level$(inactive$.path$, false)})
    const authored$ = JSON.stringify(skuSettings$.structure$.items$.toJSON("0"))
    skuSettings$.structure$ = skuDraft$(false).build$(true).structure$!
    expect$(!effectiveDynamicViewGrouping$(sku$).length, "Source hierarchy suspends every active grouping level")
    const suspended$ = skuDraft$(true)
    expect$([...suspended$.rows$.group].map(r$ => r$.entry$.enabled$).join() === "true,true,false",
        "The Grouping tab preserves suspended levels and separately disabled fields")
    skuSettings$.structure$ = suspended$.build$(false).structure$!
    expect$(effectiveDynamicViewGrouping$(sku$).length === 2 &&
        JSON.stringify(skuSettings$.structure$.items$.firstRow!.children.toJSON("0")) === authored$,
        "Switching back restores the authored grouping order, nesting and inactive branch")
    const cleared$ = skuDraft$(false)
    cleared$.rows$.group.clear()
    cleared$.changed$.add("group")
    const flat$ = cleared$.build$(false)
    skuSettings$.structure$ = flat$.structure$!
    expect$(flat$.sourceHierarchy$ === false && !effectiveDynamicViewGrouping$(sku$).length,
        "Clearing toolbar grouping explicitly selects the flat representation")
    expect$(skuDraft$(false).build$().sourceHierarchy$ === undefined, "An untouched draft leaves the representation alone")
    const replacement$ = q_group_field.adjust_value$({field$:second$.path$,use$:true})
    replaceListGroupingFields$(skuSettings$.structure$, [replacement$])
    expect$(skuDraft$(false).rows$.group.length === 1 && !skuSettings$.structure$.items$.firstRow!.group$.group_fields$.items$.length,
        "Replacing suspended levels through the toolbar keeps the wrapper empty and exactly one row editable")
    const oldWrapper$ = skuSettings$.structure$.items$.firstRow!.group$
    oldWrapper$.group_fields$.items$.addLast({group_field$:replacement$})
    expect$(skuDraft$(false).rows$.group.length === 1, "A legacy toolbar field on the wrapper does not duplicate its child in the draft")
    oldWrapper$.use$ = false
    expect$(!skuDraft$(true).rows$.group.length, "Cleared legacy fields do not reappear when reopening source hierarchy")
    replaceListGroupingFields$(skuSettings$.structure$, [])
    expect$(!skuDraft$(true).rows$.group.length, "Flat list followed by hierarchy keeps an explicitly cleared grouping empty")
}
