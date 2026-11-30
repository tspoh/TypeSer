import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import type {Sys_ui_auto_command_group, sys_ui_f_button, sys_ui_f_field, sys_ui_form_command} from "src/platform/ui/model/ui-items"
import type {md_object, md_persistent, Md_root} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import type {UiPagesTarget$} from "src/platform/ui/contracts/ui-tabs-interaction"
import type {q_search_condition, q_search_method} from "src/platform/query/dynamic-view"

/** Exact renderer-owned search controls. Paths are the projected typed field IDs. */
export type UiSearchActionsInteraction$ = {
    get_type_$(type$: Md_root): UiTreePressTarget$ | undefined
    get_boolean_$(value$: boolean | undefined): UiTreePressTarget$ | undefined
    get_clear_quick_$(): UiTreePressTarget$ | undefined
    get_menu_$(): UiTreePressTarget$ | undefined
    get_advanced_$(): UiTreePressTarget$ | undefined
    get_cancel_all_$(): UiTreePressTarget$ | undefined
    get_current_value_$(): UiTreePressTarget$ | undefined
    get_condition_$(path$: readonly number[]): UiTreePressTarget$ | undefined
    get_remove_$(path$: readonly number[]): UiTreePressTarget$ | undefined
    get_history_$(condition$: q_search_condition): UiTreePressTarget$ | undefined
}
export type UiSearchEditorInteraction$ = {
    get_field_$(path$: readonly number[]): UiTreePressTarget$ | undefined
    get_family_$(family$: string): UiTreePressTarget$ | undefined
    get_type_$(type$: Md_root): UiTreePressTarget$ | undefined
    get_method_$(method$: q_search_method): UiTreePressTarget$ | undefined
    get_boolean_$(value$: boolean | undefined): UiTreePressTarget$ | undefined
    get_input_$(): UiScalarInputInteraction$ | undefined
    get_choose_reference_$(): UiTreePressTarget$ | undefined
    get_empty_reference_$(): UiTreePressTarget$ | undefined
    get_find_$(): UiTreePressTarget$ | undefined
    get_cancel_$(): UiTreePressTarget$ | undefined
    get_result_$(): "applied" | "validation" | "cancelled" | "unavailable" | undefined
}

/** Renderer occurrence handles; outside metadata and persistence. */
export type UiButtonTarget$ = UiPagesTarget$ & {readonly in_menu$: boolean}
export type UiButtonInteraction$ = {get_targets_$(): readonly UiButtonTarget$[]}
export type UiScalarInputTarget$ = {
    readonly element$: HTMLInputElement | HTMLTextAreaElement | HTMLDivElement
    readonly rect$: DOMRect
    readonly accessible$: boolean
    /** Replace the scalar draft. An editable Markdown field accepts Markdown source. */
    edit_$(text$: string, signal$: AbortSignal): Promise<boolean>
    commit_$(signal$: AbortSignal): Promise<boolean>
}
export type UiScalarInputInteraction$ = {get_target_$(): UiScalarInputTarget$ | undefined}
export type UiReferenceChoiceOption$ = UiTreePressTarget$<HTMLDivElement> & {readonly value$: Ref<md_persistent>}
export type UiReferenceInputTarget$ = {
    readonly element$: HTMLInputElement | HTMLTextAreaElement
    readonly rect$: DOMRect
    readonly accessible$: boolean
    open_$(signal$: AbortSignal): Promise<boolean>
    search_$(text$: string, signal$: AbortSignal): Promise<boolean>
    get_options_$(): readonly UiReferenceChoiceOption$[]
    cancel_$(signal$: AbortSignal): Promise<boolean>
}
export type UiReferenceInputInteraction$ = {get_target_$(): UiReferenceInputTarget$ | undefined}
export type UiValueTypeChoiceOption$ = UiTreePressTarget$<HTMLDivElement> & {readonly type$: Md_root}
export type UiFieldAuxiliaryInteraction$ = {
    get_clear_$(): UiTreePressTarget$<HTMLButtonElement> | undefined
    get_choose_$(): UiTreePressTarget$<HTMLButtonElement> | undefined
    get_choose_type_$(): UiTreePressTarget$<HTMLButtonElement> | undefined
    get_type_options_$(): readonly UiValueTypeChoiceOption$[]
}
export type UiTreePressTarget$<Element$ extends HTMLElement = HTMLElement> = {
    readonly element$: Element$
    readonly rect$: DOMRect
    readonly accessible$: boolean
    activate_$(signal$: AbortSignal): Promise<boolean>
}
export type UiTreeRowTarget$<Row$> = UiTreePressTarget$<HTMLTableRowElement> & {
    readonly row$: Row$
    get_disclosure_$(): UiTreePressTarget$<HTMLDivElement> | undefined
}
export type UiTreeInteraction$<Row$> = {
    /** Includes offscreen rows in the current search result. */
    contains_row_$(row$: Row$): boolean
    /** Reveal acquires the rendered occurrence; its enclosing form may still clip it.
     * Consumers reveal that exact element and recheck accessible$ before activation. */
    get_row_$(row$: Row$): UiTreeRowTarget$<Row$> | undefined
    get_cell_$(row$: Row$, column$: UiTreeColumn$): UiTreeCellTarget$<Row$> | undefined
    reveal_row_$(row$: Row$, signal$: AbortSignal): Promise<UiTreeRowTarget$<Row$> | undefined>
    /** Current View order index; never a domain key or a synthetic row ID. */
    reveal_index_$(index$: number, signal$: AbortSignal): Promise<UiTreeRowTarget$<Row$> | undefined>
}
/** Event handlers are self-typed on materialized wrappers; identity and descriptor properties are sufficient here. */
export type UiTreeColumn$ = Pick<sys_ui_f_field, "metadata_$" | "name$" | "enabled$" | "visible$" | "read_only$">
export type UiTreeCellTarget$<Row$> = UiTreePressTarget$ & {
    readonly row$: Row$
    readonly column$: UiTreeColumn$
    /** Ordinary selection/edit entry; completion does not await the child form's close. */
    edit_$(signal$: AbortSignal): Promise<boolean>
}
export type UiCommandBarInteraction$ = {
    get_group_$(source$: md_object, key$: string): UiTreePressTarget$ | undefined
    get_group_option_$(source$: md_object, group$: string, key$: string): UiTreePressTarget$ | undefined
    get_shortcut_groups_$(): readonly {source$: md_object, group$: Sys_ui_auto_command_group}[]
    get_buttons_$(): readonly sys_ui_f_button[]
    get_button_$(button$: sys_ui_f_button): UiPagesTarget$ | undefined
    get_command_$(command$: sys_ui_form_command, source$?: md_object): UiPagesTarget$ | undefined
    get_all_actions_$(): UiPagesTarget$ | undefined
    open_all_actions_$(signal$: AbortSignal): Promise<boolean>
    reveal_button_$(button$: sys_ui_f_button, signal$: AbortSignal): Promise<UiPagesTarget$ | undefined>
    reveal_command_$(command$: sys_ui_form_command, signal$: AbortSignal, source$?: md_object): Promise<UiPagesTarget$ | undefined>
    close_all_actions_$(): void
}

/** Geometry of an explicitly registered element, clipped by its actual ancestors. */
export function uiElementVisibleRect$(element$: HTMLElement): DOMRect | undefined {
    if (!uiElementExposed$(element$) || !element$.isConnected || !element$.getClientRects().length || "disabled" in element$ && element$.disabled) return
    const rect$ = element$.getBoundingClientRect()
    let left$=Math.max(0,rect$.left),top$=Math.max(0,rect$.top),right$=Math.min(window.innerWidth,rect$.right),bottom$=Math.min(window.innerHeight,rect$.bottom)
    for(let parent$=element$.parentElement;parent$;parent$=parent$.parentElement){
        const style$=getComputedStyle(parent$),bounds$=parent$.getBoundingClientRect()
        if(style$.overflowX!=="visible"&&style$.overflowX!==""){left$=Math.max(left$,bounds$.left);right$=Math.min(right$,bounds$.right)}
        if(style$.overflowY!=="visible"&&style$.overflowY!==""){top$=Math.max(top$,bounds$.top);bottom$=Math.min(bottom$,bounds$.bottom)}
    }
    return right$-left$>=4&&bottom$-top$>=4?new DOMRect(left$,top$,right$-left$,bottom$-top$):undefined
}

export function uiElementAccessible$(element$: HTMLElement): boolean {
    if (!uiElementExposed$(element$) || !element$.isConnected || !element$.getClientRects().length ||
        "disabled" in element$ && element$.disabled) return false
    const rect$ = element$.getBoundingClientRect()
    if (rect$.width <= 0 || rect$.height <= 0 || rect$.left < -.5 || rect$.top < -.5 ||
        rect$.right > window.innerWidth + .5 || rect$.bottom > window.innerHeight + .5) return false
    for (let parent$ = element$.parentElement; parent$; parent$ = parent$.parentElement) {
        const style$ = getComputedStyle(parent$), bounds$ = parent$.getBoundingClientRect()
        if (style$.overflowX !== "visible" && style$.overflowX !== "" &&
            (rect$.left < bounds$.left - .5 || rect$.right > bounds$.right + .5)) return false
        if (style$.overflowY !== "visible" && style$.overflowY !== "" &&
            (rect$.top < bounds$.top - .5 || rect$.bottom > bounds$.bottom + .5)) return false
    }
    return true
}
