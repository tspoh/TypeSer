import {STORE_PATH} from "src/platform/core/constants"
import {metadataResolutionRoot$} from "src/platform/metadata/impl-attr"
import {Tree, type Row, type Rows} from "src/platform/metadata/impl-tree"
import {attr_ref, attr_ref_union, attr_scalar, attr_scalar_ref_union, attr_standard, md_root, md_boolean, md_number, md_persistent, md_string, md_style, md_temporal, md_union, sys_temporal_kind, type Md_root} from "src/platform/metadata/metadata"
import {getRef$, isRef$} from "src/platform/runtime/impl-ref"
import type {MdJsonInstance} from "src/platform/types/types"
import {parseSearchValue$} from "src/platform/ui/search/search-value"
import type {md_dynamic_view} from "./dynamic-view"
import {projectDynamicViewSettings$, qFieldKey$} from "./dynamic-view-settings-context"
import {locked$, replaceListGroupingFields$, sys_ui_list_options} from "./list-options"
import {q_comparison, q_conditional_appearance, q_conditional_appearance_item, q_field, q_filter, q_filter_item, q_filter_item_group, q_filter_items_group_type, q_filter_right_value, q_group, q_group_field, q_order, q_order_item, q_setting_structure_item_collection, q_settings, q_settings_item_state, q_sort_direction, type q_filter$items} from "./query-metadata"

export {locked$, protectedFilterBranch$, restoreProtectedListFilters$} from "./list-options"

export type ListOptionsPage$ = "filter" | "order" | "group"
export type OptionsField$ = {key$: string; title$: string; path$: q_field; types$: readonly Md_root[]; nullable$: boolean}
export type OptionsLiteral$ = {type$: Md_root; text$: string; ref$?: q_filter_right_value["value$"]; empty$?: boolean}
export type OptionsComparison$ = q_comparison | "between"
type Condition$ = {kind$: "condition"; field$: OptionsField$; comparison$: OptionsComparison$; operand$: "value" | "field";
    right$?: OptionsField$; values$: OptionsLiteral$[]; original$?: q_filter_item; rangeId$?: string}
type Group$ = {kind$: "logical"; logical$: q_filter_items_group_type; original$?: q_filter_item_group}
type Level$ = {kind$: "order" | "group"; field$: OptionsField$; descending$: boolean; original$?: q_order_item | q_group_field}
export type OptionsEntry$ = (Condition$ | Group$ | Level$ | {kind$: "root"}) & {enabled$: boolean}
export type OptionsRow$ = {entry$: OptionsEntry$}
export type OptionsChanges$ = {filter$?: q_filter; order$?: q_order; structure$?: q_setting_structure_item_collection; conditional_appearance$?: q_conditional_appearance; sourceHierarchy$?: boolean}

function typeFamily$(type$: Md_root) {
    const p$ = type$.prototype
    return p$ instanceof md_string ? "text" : p$ instanceof md_number ? "number" : p$ instanceof md_boolean ? "boolean"
        : p$ instanceof md_temporal ? "date" : p$ instanceof md_persistent ? "reference" : undefined
}

export function compatibleRightFields$(left$: OptionsField$, right$: OptionsField$, comparison$?: OptionsComparison$) {
    if (comparison$ && textComparison$(comparison$)) return right$.types$.every(t$ => typeFamily$(t$) === "text")
    return left$.types$.some(a$ => right$.types$.some(b$ => typeFamily$(a$) === typeFamily$(b$) &&
        (!(a$.prototype instanceof md_persistent) || a$ === b$)))
}

export function comparisonShape$(comparison$: OptionsComparison$) {
    if (comparison$ === "between") return "range"
    if (comparison$ === q_comparison.in_list$ || comparison$ === q_comparison.not_in_list$) return "list"
    if (comparison$ === q_comparison.filled$ || comparison$ === q_comparison.not_filled$) return "none"
    return "single"
}

export function nullableComparison$(comparison$: OptionsComparison$) {
    return comparison$ === q_comparison.equal$ || comparison$ === q_comparison.not_equal$ || comparisonShape$(comparison$) === "list"
}

export function fieldComparisons$(field$: OptionsField$): OptionsComparison$[] {
    const types$ = field$.types$.map(typeFamily$)
    const result$: OptionsComparison$[] = [q_comparison.equal$, q_comparison.not_equal$]
    if (types$.some(t$ => t$ === "date" || t$ === "number" || t$ === "text"))
        result$.push(q_comparison.greater$, q_comparison.greater_or_equal$, q_comparison.less$, q_comparison.less_or_equal$, "between")
    if (types$.every(t$ => t$ === "text")) result$.push(q_comparison.contains$, q_comparison.not_contains$, q_comparison.begins_with$,
        q_comparison.not_begins_with$, q_comparison.like$, q_comparison.not_like$)
    if (field$.types$.some(type$ => type$.prototype instanceof md_persistent && type$.fields_$.parent$))
        result$.push(q_comparison.in_hierarchy$, q_comparison.not_in_hierarchy$)
    result$.push(q_comparison.in_list$, q_comparison.not_in_list$, q_comparison.filled$, q_comparison.not_filled$)
    return result$
}

function textComparison$(comparison$: OptionsComparison$) {
    return comparison$ !== "between" && [q_comparison.contains$, q_comparison.not_contains$, q_comparison.like$, q_comparison.not_like$,
        q_comparison.begins_with$, q_comparison.not_begins_with$].includes(comparison$)
}

export function defaultComparison$(field$: OptionsField$) {
    return field$.types$.every(t$ => typeFamily$(t$) === "text") ? q_comparison.contains$ : q_comparison.equal$
}

export function literalTypes$(field$: OptionsField$, comparison$: OptionsComparison$) {
    if (comparison$ === q_comparison.in_hierarchy$ || comparison$ === q_comparison.not_in_hierarchy$)
        return field$.types$.filter(type$ => type$.prototype instanceof md_persistent && type$.fields_$.parent$)
    if (comparison$ === "between") return field$.types$.filter(type$ => ["number", "date", "text"].includes(typeFamily$(type$)!))
    if (textComparison$(comparison$)) return field$.types$.filter(type$ => type$.prototype instanceof md_string)
    return field$.types$
}

export function optionsLiteral$(type$: Md_root, value$?: q_filter_right_value["value$"]): OptionsLiteral$ {
    if (value$ === null) return {type$, text$: "", empty$: true}
    let text$ = value$ == null ? "" : String(value$)
    if (value$ instanceof Date) {
        const mode$ = (type$ as typeof md_temporal).mode$
        text$ = mode$ === sys_temporal_kind.date$ ? value$.toISOString().slice(0, 10)
            : mode$ === sys_temporal_kind.time$ ? value$.toISOString().slice(11, -1) : value$.toISOString().slice(0, -1)
    } else if (type$.prototype instanceof md_boolean) text$ = value$ === true ? "true" : "false"
    return {type$, text$, ref$: isRef$(value$) ? value$ : undefined}
}

function readLiteral$(field$: OptionsField$, value$: q_filter_right_value["value$"]) {
    const family$ = value$ instanceof Date ? "date" : typeof value$ === "string" ? "text" : typeof value$
    const type$ = field$.types$.find(t$ => isRef$(value$) ? t$ === value$.metadata_$ : typeFamily$(t$) === family$)
    if (!type$ && value$ != null) throw new Error("The saved value does not match " + field$.title$)
    return optionsLiteral$(type$ ?? field$.types$[0], value$)
}

function typedLiteral$(literal$: OptionsLiteral$): q_filter_right_value["value$"] {
    if (literal$.empty$) return null
    const {type$, text$} = literal$
    if (type$.prototype instanceof md_persistent) {
        if (!isRef$(literal$.ref$) || literal$.ref$.metadata_$ !== type$) throw new Error("Choose a " + type$.description$ + " value.")
        return literal$.ref$
    }
    if (type$.prototype instanceof md_temporal && (type$ as typeof md_temporal).mode$ !== sys_temporal_kind.time$ && text$.includes("T")) {
        const date$ = new Date(text$ + "Z")
        if (!Number.isFinite(date$.getTime()) || !date$.toISOString().startsWith(text$)) throw new Error("Enter a valid date and time.")
        return parseSearchValue$(date$.toISOString(), type$)
    }
    if (type$.prototype instanceof md_number && !text$.trim()) throw new Error("Enter a number.")
    return parseSearchValue$(text$, type$)
}

export class ListOptionsDraft$ {
    static readonly defaultFilterId$ = sys_ui_list_options.defaultFilterId$
    readonly fields$: Record<ListOptionsPage$, OptionsField$[]>
    readonly rows$ = {filter: new Tree<OptionsRow$>(), order: new Tree<OptionsRow$>(), group: new Tree<OptionsRow$>()}
    readonly changed$ = new Set<ListOptionsPage$>()
    readonly readOnly$: Record<ListOptionsPage$, boolean>
    readonly root$: Md_root | undefined
    private readonly initial$: q_settings | undefined

    static readonly defaultAppearanceId$ = sys_ui_list_options.defaultAppearanceId$
    readonly appearance$: q_conditional_appearance
    readonly targetFields$: OptionsField$[]
    readonly styles$: (typeof md_style)[]
    appearanceChanged$ = false
    get appearanceLocked$() { return locked$(this.appearance$.view_mode$) }
    ruleLocked$(rule$: q_conditional_appearance_item) { return this.appearanceLocked$ || locked$(rule$.view_mode$) }

    constructor(readonly view$: md_dynamic_view, readonly titles$: ReadonlyMap<string, string>, ruleFilter$?: q_filter, configuration$?: Md_root, readonly sourceHierarchy$?: boolean) {
        const viewRoot$ = metadataResolutionRoot$(view$, view$.metadata_$)
        this.root$ = viewRoot$ && viewRoot$ !== md_root ? viewRoot$ : configuration$ ?? viewRoot$
        const caps$ = projectDynamicViewSettings$(view$)
        const fields$ = (available$: typeof caps$.order_fields$) => available$.flatMap(a$ => {
            const key$ = qFieldKey$(a$.field$), f$ = caps$.projected_field_by_path$.get(key$)!
            if (![attr_ref, attr_ref_union, attr_scalar, attr_scalar_ref_union, attr_standard].includes(f$.value_role$)) return []
            const types$ = (f$.value_type$.prototype instanceof md_union ? (f$.value_type$ as typeof md_union).types_$ : [f$.value_type$]).filter(typeFamily$)
            return types$.length ? [{key$, path$: a$.field$, title$: titles$.get(key$) || a$.title$, types$, nullable$: f$.value_type$.prototype instanceof md_union}] : []
        })
        this.fields$ = {filter: fields$(caps$.filter_fields$), order: fields$(caps$.order_fields$), group: fields$(caps$.group_fields$)}
        this.targetFields$ = fields$(caps$.appearance_fields$)
        this.styles$ = Object.values(this.root$?.children ?? {}).filter((type$): type$ is typeof md_style =>
            type$.prototype instanceof md_style).sort((left$, right$) => left$.name$.localeCompare(right$.name$))
        const source$ = view$.settings$.firstRow
        const settings$ = this.initial$ = q_settings.adjust_value$(ruleFilter$ ? {} : source$?.toJSON("0") as MdJsonInstance<q_settings>, this.root$)
        if (ruleFilter$) settings$.filter$ = q_filter.adjust_value$(ruleFilter$.toJSON("0") as MdJsonInstance<q_filter>, this.root$)
        this.appearance$ = settings$.conditional_appearance$
        this.readOnly$ = {filter: locked$(settings$?.filter$.view_mode$), order: locked$(settings$?.order$.view_mode$), group: locked$(settings$?.structure$.view_mode$)}
        const root$ = this.rows$.filter.addLast({entry$: {kind$: "root", enabled$: true}})
        for (const r$ of settings$?.filter$.items$ ?? []) if (this.editableFilterBranch$(r$)) this.readFilter$(r$, root$.children)
        for (const r$ of settings$?.order$.items$ ?? []) {
            const o$ = r$[STORE_PATH].order_item$
            if (!o$ || locked$(o$.view_mode$)) continue
            const field$ = this.find$("order", o$.field$)
            if (field$) this.rows$.order.addLast({entry$: {kind$: "order", field$, enabled$: o$.use$,
                descending$: o$.order_type$?.ref_guid_$ === q_sort_direction.desc$.ref_guid_$, original$: o$}})
        }
        const activeGroups$ = new Map<number, boolean>()
        // Older quick actions could write their fields on the wrapper and leave obsolete levels below it.
        const legacyWrapper$ = [...settings$.structure$.items$].find(r$ => r$[STORE_PATH].group$?.id$ === sys_ui_list_options.hierarchyGroupId$ &&
            r$.group$.group_fields$.items$.length)
        if (legacyWrapper$ && !this.readOnly$.group && ![...settings$.structure$.items$.iterate(true)].some(r$ => locked$(r$[STORE_PATH].group$?.view_mode$))) {
            const group$ = legacyWrapper$.group$
            replaceListGroupingFields$(settings$.structure$, group$.use$ ? [...group$.group_fields$.items$].map(r$ => r$.group_field$) : [])
        }
        for (const r$ of settings$?.structure$.items$.iterate(true) ?? []) {
            const group$ = r$[STORE_PATH].group$
            if (!group$) continue
            if (locked$(group$.view_mode$)) {this.readOnly$.group = true; continue}
            const suspended$ = this.sourceHierarchy$ === true && !r$.parentRow && group$.id$ === sys_ui_list_options.hierarchyGroupId$
            const active$ = (!r$.parentRow || activeGroups$.get(r$.parentRow.id) === true) && (group$.use$ || suspended$) &&
                group$.state$?.ref_guid_$ !== q_settings_item_state.disabled$.ref_guid_$ && group$.state$?.ref_guid_$ !== q_settings_item_state.deleted_by_user$.ref_guid_$
            activeGroups$.set(r$.id, active$)
            for (const g$ of group$.group_fields$.items$) {
                const level$ = g$[STORE_PATH].group_field$, field$ = level$ && this.find$("group", level$.field$)
                if (field$ && level$) this.rows$.group.addLast({entry$: {kind$: "group", field$, enabled$: level$.use$ && active$, descending$: false, original$: level$}})
            }
        }
    }

    private find$(page$: ListOptionsPage$, field$: q_field) {
        return this.fields$[page$].find(option$ => option$.key$ === qFieldKey$(field$))
    }

    private editableFilterBranch$(row$: Row<q_filter$items>): boolean {
        const item$ = row$[STORE_PATH].filter_item$
        if (!item$) return !locked$(row$[STORE_PATH].filter_item_group$?.view_mode$) && [...row$.children].every(child$ => this.editableFilterBranch$(child$))
        const field$ = this.find$("filter", item$.left_value$), right$ = item$[STORE_PATH].right_value$?.[STORE_PATH].field$
        return !locked$(item$.view_mode$) && !!field$ && (!right$ || !!this.find$("filter", right$)) && fieldComparisons$(field$).some(c$ =>
            c$ !== "between" && c$.ref_guid_$ === item$.comparison_type$?.ref_guid_$)
    }

    private readFilter$(row$: Row<q_filter$items>, target$: Rows<OptionsRow$>) {
        const group$ = row$[STORE_PATH].filter_item_group$
        if (group$) {
            const [lo$, hi$] = [...row$.children].map(r$ => r$[STORE_PATH].filter_item$)
            if (group$.user_setting_id$?.startsWith("list-range:") && group$.group_type$?.ref_guid_$ === q_filter_items_group_type.and_group$.ref_guid_$ &&
                row$.children.length === 2 && lo$?.use$ && hi$?.use$ &&
                lo$.comparison_type$?.ref_guid_$ === q_comparison.greater_or_equal$.ref_guid_$ &&
                hi$.comparison_type$?.ref_guid_$ === q_comparison.less_or_equal$.ref_guid_$ && qFieldKey$(lo$.left_value$) === qFieldKey$(hi$.left_value$)) {
                const field$ = this.find$("filter", lo$.left_value$)
                if (field$) target$.addLast({entry$: {kind$: "condition", comparison$: "between", operand$: "value", enabled$: group$.use$,
                    field$, rangeId$: group$.user_setting_id$, values$: [lo$, hi$].map(i$ => {
                        const value$ = i$[STORE_PATH].right_value$?.[STORE_PATH].value$
                        return value$ === undefined ? optionsLiteral$(field$.types$[0]) : readLiteral$(field$, value$)
                    })}})
                return
            }
            const added$ = target$.addLast({entry$: {kind$: "logical", enabled$: group$.use$, original$: group$,
                logical$: group$.group_type$?.ref_guid_$ === q_filter_items_group_type.or_group$.ref_guid_$ ? q_filter_items_group_type.or_group$
                    : group$.group_type$?.ref_guid_$ === q_filter_items_group_type.not_group$.ref_guid_$ ? q_filter_items_group_type.not_group$ : q_filter_items_group_type.and_group$}})
            for (const child$ of row$.children) this.readFilter$(child$, added$.children)
            return
        }
        const item$ = row$[STORE_PATH].filter_item$, field$ = item$ && this.find$("filter", item$.left_value$)
        if (!item$ || !field$) return
        const comparison$ = Object.values(q_comparison.values_$).find((c$): c$ is q_comparison =>
            c$ instanceof q_comparison && c$.ref_guid_$ === item$.comparison_type$?.ref_guid_$)
        if (!comparison$) return
        const right$ = item$[STORE_PATH].right_value$?.[STORE_PATH]
        const values$ = right$?.values$ ? [...right$.values$].map(r$ => readLiteral$(field$, r$.value$))
            : [right$?.value$ !== undefined ? readLiteral$(field$, right$.value$) : optionsLiteral$(field$.types$[0])]
        target$.addLast({entry$: {kind$: "condition", enabled$: item$.use$, field$, comparison$, original$: item$, values$,
            operand$: right$?.field$ ? "field" : "value", right$: right$?.field$ ? this.find$("filter", right$.field$) : undefined}})
    }

    add$(page$: ListOptionsPage$, field$: OptionsField$, at$?: Row<OptionsRow$>) {
        if (this.readOnly$[page$]) return
        if (page$ !== "filter") {
            const exists$ = this.rows$[page$].find(row$ => (row$.entry$.kind$ === "order" || row$.entry$.kind$ === "group") && row$.entry$.field$.key$ === field$.key$)
            if (exists$) return exists$
        }
        this.changed$.add(page$)
        const entry$: OptionsEntry$ = page$ === "filter"
            ? {kind$: "condition", field$, enabled$: true, comparison$: defaultComparison$(field$), operand$: "value", values$: [optionsLiteral$(field$.types$[0])]}
            : {kind$: page$, field$, enabled$: true, descending$: false}
        return (page$ === "filter" ? this.parent$(at$).children : this.rows$[page$]).addLast({entry$})
    }

    private parent$(row$?: Row<OptionsRow$>) {
        return row$ && (row$.entry$.kind$ === "root" || row$.entry$.kind$ === "logical") ? row$ : row$?.parentRow ?? this.rows$.filter.firstRow!
    }

    group$(selected$: readonly Row<OptionsRow$>[], logical$ = q_filter_items_group_type.and_group$) {
        if (this.readOnly$.filter) return
        const rows$ = selected$.filter(r$ => r$.entry$.kind$ !== "root")
        const parent$ = rows$[0]?.parentRow ?? this.rows$.filter.firstRow!
        if (rows$.some(r$ => r$.parentRow !== parent$)) throw new Error("Select conditions with the same parent.")
        const insertion$ = rows$.length ? Math.min(...rows$.map(r$ => r$.getIndex())) : parent$.children.length
        const group$ = parent$.children.addLast({entry$: {kind$: "logical", enabled$: true, logical$}})
        group$.move(insertion$ - group$.getIndex())
        for (const r$ of [...rows$].sort((a$, b$) => a$.getIndex() - b$.getIndex())) r$.parentRow = group$
        this.changed$.add("filter")
        return group$
    }

    ungroup$(row$: Row<OptionsRow$>) {
        if (this.readOnly$.filter || row$.entry$.kind$ !== "logical") return
        const parent$ = row$.parentRow!, first$ = row$.children.firstRow
        let index$ = row$.getIndex()
        for (const child$ of [...row$.children]) {
            child$.parentRow = parent$
            child$.move(index$++ - child$.getIndex())
        }
        row$.delete()
        this.changed$.add("filter")
        return first$ ?? parent$
    }

    build$(useSourceHierarchy$ = this.sourceHierarchy$): OptionsChanges$ {
        const result$: OptionsChanges$ = {}
        const editedGroups$ = !this.readOnly$.group && this.changed$.has("group")
        const switchMode$ = this.sourceHierarchy$ !== undefined && useSourceHierarchy$ !== this.sourceHierarchy$ && !this.readOnly$.group
        if (this.sourceHierarchy$ !== undefined && (switchMode$ || editedGroups$)) result$.sourceHierarchy$ = useSourceHierarchy$
        if (this.appearanceChanged$ && !this.appearanceLocked$) {
            this.appearance$.user_setting_id$ ||= ListOptionsDraft$.defaultAppearanceId$
            result$.conditional_appearance$ = this.appearance$
        }
        if (this.changed$.has("filter")) {
            const filter$ = q_filter.adjust_value$(this.initial$?.filter$.toJSON("0") as MdJsonInstance<q_filter>, this.root$)
            filter$.user_setting_id$ ||= ListOptionsDraft$.defaultFilterId$
            for (const row$ of [...filter$.items$]) if (this.editableFilterBranch$(row$)) row$.delete()
            for (const row$ of this.rows$.filter.firstRow!.children) this.writeFilter$(row$, filter$.items$)
            result$.filter$ = filter$
        }
        if (this.changed$.has("order")) {
            const order$ = q_order.adjust_value$(this.initial$?.order$.toJSON("0") as MdJsonInstance<q_order>, this.root$)
            order$.user_setting_id$ ||= crypto.randomUUID()
            const positions$: number[] = []
            for (const [i$, row$] of [...order$.items$].entries()) {
                const item$ = row$[STORE_PATH].order_item$
                if (item$ && !locked$(item$.view_mode$) && this.find$("order", item$.field$)) {positions$.push(i$); row$.delete()}
            }
            for (const {entry$: e$} of this.rows$.order) if (e$.kind$ === "order") {
                const o$ = q_order_item.adjust_value$(e$.original$?.toJSON("0") as MdJsonInstance<q_order_item>, this.root$)
                o$.use$ = e$.enabled$; o$.field$ = e$.field$.path$
                o$.order_type$ = getRef$(q_sort_direction, (e$.descending$ ? q_sort_direction.desc$ : q_sort_direction.asc$).ref_guid_$)
                order$.items$.insert(positions$.shift() ?? order$.items$.length, {order_item$: o$})
            }
            result$.order$ = order$
        }
        if (editedGroups$ || (switchMode$ && this.rows$.group.length)) {
            const structure$ = q_setting_structure_item_collection.adjust_value$(this.initial$?.structure$.toJSON("0") as MdJsonInstance<q_setting_structure_item_collection>, this.root$)
            structure$.user_setting_id$ ||= crypto.randomUUID()
            if (editedGroups$) {
                const fields$: q_group_field[] = []
                for (const {entry$: e$} of this.rows$.group) if (e$.kind$ === "group") {
                    const f$ = q_group_field.adjust_value$(e$.original$?.toJSON("0") as MdJsonInstance<q_group_field>, this.root$)
                    f$.use$ = e$.enabled$
                    f$.field$ = e$.field$.path$
                    fields$.push(f$)
                }
                replaceListGroupingFields$(structure$, fields$)
            }
            // Suspend the whole grouping tree without changing any authored levels or their checkboxes.
            const roots$ = [...structure$.items$]
            let parent$ = roots$.find(r$ => r$[STORE_PATH].group$?.id$ === sys_ui_list_options.hierarchyGroupId$)
            if (!parent$ && useSourceHierarchy$ && roots$.length) {
                parent$ = structure$.items$.addFirst({group$: q_group.adjust_value$({id$: sys_ui_list_options.hierarchyGroupId$})})
                for (const row$ of roots$.reverse()) row$.parentRow = parent$
            }
            if (parent$) parent$.group$.use$ = !useSourceHierarchy$
            result$.structure$ = structure$
        }
        return result$
    }

    private writeFilter$(row$: Row<OptionsRow$>, target$: Rows<q_filter$items>, parentEnabled$ = true) {
        const e$ = row$.entry$
        const enabled$ = e$.enabled$ && parentEnabled$
        if (e$.kind$ === "logical") {
            const group$ = q_filter_item_group.adjust_value$(e$.original$?.toJSON("0") as MdJsonInstance<q_filter_item_group>, this.root$)
            group$.use$ = e$.enabled$; group$.group_type$ = getRef$(q_filter_items_group_type, e$.logical$.ref_guid_$)
            const added$ = target$.addLast({filter_item_group$: group$})
            for (const child$ of row$.children) this.writeFilter$(child$, added$.children, enabled$)
            return
        }
        if (e$.kind$ !== "condition") return
        const shape$ = comparisonShape$(e$.comparison$)
        try {
            const literal$ = (index$: number) => {
                try {return typedLiteral$(e$.values$[index$])}
                catch (error$) {if (enabled$) throw error$}
            }
            if (shape$ === "range") {
                const lo$ = literal$(0), hi$ = literal$(1)
                if (enabled$ && (lo$ == null || hi$ == null || lo$ > hi$)) throw new Error("The upper bound must be at least the lower bound.")
                const added$ = target$.addLast({filter_item_group$: q_filter_item_group.adjust_value$({use$: e$.enabled$,
                    user_setting_id$: e$.rangeId$ ?? ("list-range:" + crypto.randomUUID()), group_type$: q_filter_items_group_type.and_group$})})
                for (const [comparison$, value$] of [[q_comparison.greater_or_equal$, lo$], [q_comparison.less_or_equal$, hi$]] as const)
                    added$.addChild({filter_item$: q_filter_item.adjust_value$({use$: true, left_value$: e$.field$.path$,
                        comparison_type$: comparison$, ...(value$ === undefined ? {} : {right_value$: {value$}})}, this.root$)})
                return
            }
            const item$ = q_filter_item.adjust_value$(e$.original$?.toJSON("0") as MdJsonInstance<q_filter_item>, this.root$)
            item$.use$ = e$.enabled$; item$.left_value$ = e$.field$.path$
            item$.comparison_type$ = getRef$(q_comparison, (e$.comparison$ as q_comparison).ref_guid_$)
            if (shape$ === "none") delete item$[STORE_PATH].right_value$
            else if (shape$ === "list") {
                item$.right_value$ = q_filter_right_value.adjust_value$({values$: []}, this.root$)
                for (let i$ = 0; i$ < e$.values$.length; i$++) {
                    const value$ = literal$(i$)
                    if (value$ !== undefined) item$.right_value$.values$.addLast({value$})
                }
            } else if (e$.operand$ === "field") {
                if (e$.right$ && compatibleRightFields$(e$.field$, e$.right$, e$.comparison$))
                    item$.right_value$ = q_filter_right_value.adjust_value$({field$: e$.right$.path$}, this.root$)
                else if (enabled$) throw new Error("Choose a compatible field.")
                else delete item$[STORE_PATH].right_value$
            } else {
                const value$ = literal$(0)
                if (value$ !== undefined) item$.right_value$ = q_filter_right_value.adjust_value$({value$}, this.root$)
                else delete item$[STORE_PATH].right_value$
            }
            if (item$.user_setting_id$?.startsWith("quick:") && JSON.stringify(item$.toJSON("0")) !== JSON.stringify(e$.original$?.toJSON("0"))) {
                delete item$[STORE_PATH].user_setting_id$
                delete item$[STORE_PATH].presentation$
            }
            target$.addLast({filter_item$: item$})
        } catch (error$) { throw new Error(e$.field$.title$ + " — " + (error$ instanceof Error ? error$.message : String(error$))) }
    }
}
