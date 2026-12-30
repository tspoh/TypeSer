import {sys_ui_f_button, sys_ui_f_group_command_bar, type sys_ui_f_item, type sys_ui_f_tree} from "src/platform/ui/model/ui-items"
import type {RuntimeForm, RuntimeItem} from "src/platform/ui/form/runtime-form"
import {effectiveShortcut$, matchesShortcut$, nativeTextKey$} from "src/platform/ui/common/shortcut"
import {closeAllPortals$, menuPortalOpen$} from "src/platform/ui/common/DropDownPortal"
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import {runUiIntent$} from "./ui-intent"

function itemAvailable$(item$: sys_ui_f_item, form$: RuntimeForm<any>) {
    for (let parent$ = item$; parent$ && !Object.is(parent$, form$.Form$); parent$ = parent$.parent$ as sys_ui_f_item) {
        if (parent$.visible$ === false || parent$.enabled$ === false) return false
        const cover$ = (parent$ as sys_ui_f_item & RuntimeItem<any>).coverRef$?.current
        if (cover$ && !uiElementExposed$(cover$)) return false
    }
    return true
}

/** Editor and popup handlers run first in the bubbling phase. Resolve remaining
 * commands from registered occurrences of this form only. */
export function dispatchFormShortcut$(event$: KeyboardEvent, form$: RuntimeForm<any>, shell$: () => boolean, scopeCurrent$: () => boolean) {
    const target$ = event$.target
    if (event$.defaultPrevented || event$.repeat || event$.isComposing || !(target$ instanceof HTMLElement) ||
        !form$.layout_states_$.visible$ || form$.layout_states_$.blocked$ || !uiElementExposed$(target$) ||
        ["Shift", "Control", "Alt", "Meta"].includes(event$.key)) return
    if (menuPortalOpen$()) {
        if (matchesShortcut$(event$, {key$: "Escape"})) { event$.preventDefault(); closeAllPortals$() }
        else if (matchesShortcut$(event$, {key$: "S", ctrl$: true}) || matchesShortcut$(event$, {key$: "F5"})) event$.preventDefault()
        return
    }
    if (matchesShortcut$(event$, {key$: "Escape"}) && Array.from(form$.native_popovers_$).some(p$ => p$.matches(":popover-open"))) return
    if (matchesShortcut$(event$, {key$: "Escape"}) && scopeCurrent$() && form$.dismiss_popup_$?.()) {
        event$.preventDefault()
        return
    }
    if (nativeTextKey$(target$, event$)) return
    const items$ = Object.values(form$.items$) as (sys_ui_f_item & RuntimeItem<any>)[]
    type Table$ = sys_ui_f_tree & RuntimeItem<any>
    const tables$ = items$.filter((item$): item$ is Table$ => !!(item$ as Table$).dispatch_table_shortcut_$)
    const table$ = tables$.find(item$ => item$.coverRef$?.current?.contains(target$) || item$.elementRef$?.current?.contains(target$))
        ?? tables$.find(item$ => item$ === form$.main_field_$)
    const tableCurrent$ = () => scopeCurrent$() && !!table$?.elementRef$.current?.isConnected && itemAvailable$(table$, form$) && uiElementExposed$(table$.elementRef$.current)
    const candidates$ = new Set<sys_ui_f_button>()
    const bars$: sys_ui_f_group_command_bar[] = []
    for (const item$ of items$) {
        if (item$.metadata_$ === sys_ui_f_group_command_bar || item$.metadata_$?.prototype instanceof sys_ui_f_group_command_bar) {
            const bar$ = item$ as unknown as sys_ui_f_group_command_bar
            if (!bar$.hidden$ && itemAvailable$(bar$, form$)) {
                bars$.push(bar$)
                for (const button$ of bar$.interaction_$?.get_buttons_$() ?? []) candidates$.add(button$)
            }
        } else if (item$.metadata_$ === sys_ui_f_button || item$.metadata_$?.prototype instanceof sys_ui_f_button) {
            const button$ = item$ as unknown as sys_ui_f_button
            if (item$.elementRef$?.current && !button$.on_table_action_panel_$?.()) candidates$.add(button$)
        }
    }
    const bound$ = new Set<string>()
    let formButton$: sys_ui_f_button | undefined
    const press$ = (button$: sys_ui_f_button, current$: () => boolean) => {
        event$.preventDefault()
        if (button$.resolve_activation_$?.()?.disabled === false) void button$.activate_button_$?.(undefined, () => scopeCurrent$() && current$())
    }
    for (const button$ of candidates$) {
        const context$ = button$.resolve_activation_$?.()
        if (!context$ || button$.visible$ === false || !itemAvailable$(button$.parent$ as sys_ui_f_item, form$)) continue
        const source$ = context$.commandSource$ as Table$ | undefined
        const owner$ = source$?.dispatch_table_shortcut_$ ? source$ : Object.is(source$, form$.Form$) ? undefined : button$.table_command_source_$?.(false)
        if (owner$ && owner$ !== table$) continue
        if (owner$ && button$.standard_command_key$) bound$.add(button$.standard_command_key$)
        if (!matchesShortcut$(event$, effectiveShortcut$(button$.shortcut$, context$.command$.shortcut$))) continue
        if (owner$ && tableCurrent$()) { press$(button$, () => tableCurrent$() && itemAvailable$(button$, form$)); return }
        if (!owner$ && !formButton$) formButton$ = button$
    }
    function pressGroup$(source$: object) {
        for (const bar$ of bars$) {
            const entries$ = () => bar$.interaction_$?.get_shortcut_groups_$?.() ?? []
            for (const entry$ of entries$()) {
                if (entry$.source$ !== source$) continue
                const option$ = entry$.group$.options$.find(o$ => matchesShortcut$(event$, effectiveShortcut$(o$.shortcut$, o$.command$.shortcut$)))
                if (!option$) continue
                const liveOption$ = () => entries$().find(e$ => e$.source$ === source$ && e$.group$.key$ === entry$.group$.key$)
                    ?.group$.options$.find(o$ => o$.key$ === option$.key$)
                event$.preventDefault()
                if (!option$.disabled$) void runUiIntent$(form$, () => scopeCurrent$() && itemAvailable$(bar$, form$) && (!Object.is(source$, table$) || tableCurrent$()), async () => {
                    const live$ = liveOption$()
                    if (!live$ || live$.disabled$ || !matchesShortcut$(event$, effectiveShortcut$(live$.shortcut$, live$.command$.shortcut$))) return false
                    await form$.execute_command_$(live$.command$, {item$: entry$.source$, command_source$: source$, current_source$: undefined, ctrl_key$: event$.ctrlKey})
                    return true
                })
                return true
            }
        }
        return false
    }
    if (table$ && tableCurrent$()) {
        if (table$.dispatch_table_shortcut_$?.(event$, tableCurrent$, bound$)) { event$.preventDefault(); return }
        if (pressGroup$(table$)) return
    }
    if (formButton$) { const button$ = formButton$; press$(button$, () => itemAvailable$(button$, form$)); return }
    if (pressGroup$(form$.Form$)) return
    if (matchesShortcut$(event$, {key$: "Escape"})) {
        event$.preventDefault()
        void runUiIntent$(form$, () => scopeCurrent$() && !menuPortalOpen$(), async () => { await form$.request_close_$(); return true })
        return
    }
    if (shell$() || form$.parameters$.main$ && matchesShortcut$(event$, {ctrl$: true, key$: "S"})) event$.preventDefault()
}
