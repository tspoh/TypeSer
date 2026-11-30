import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import type {sys_ui_f_group_page} from "src/platform/ui/model/ui-items"

/** Ephemeral registered renderer handles; never metadata fields or persisted state. */
export type UiPagesTarget$ = {
    readonly element$: HTMLButtonElement
    readonly rect$: DOMRect
    readonly accessible$: boolean
    activate_$(signal$: AbortSignal): Promise<boolean>
}
export type UiPagesInteraction$ = {
    get_tab_$(page$: sys_ui_f_group_page): UiPagesTarget$ | undefined
    get_all_tabs_$(): UiPagesTarget$ | undefined
    open_all_tabs_$(signal$: AbortSignal): Promise<boolean>
    reveal_entry_$(page$: sys_ui_f_group_page, signal$: AbortSignal): Promise<UiPagesTarget$ | undefined>
    close_all_tabs_$(): void
}
export type UiMenuInteraction$ = {
    readonly trigger$: HTMLButtonElement | null
    readonly menu$: HTMLDivElement | null
    readonly open$: boolean
    open_$(): void
    close_$(): void
}
export type UiMenuLayoutInteraction$ = {
    readonly cover$?: HTMLDivElement | null
    readonly strip$: HTMLDivElement | null
    readonly menu$: UiMenuInteraction$ | null
}

/** A single cancellable layout turn; callers must recheck their occurrence after it. */
export function nextUiLayout$(signal$: AbortSignal): Promise<boolean> {
    return new Promise(resolve$ => {
        if (signal$.aborted) { resolve$(false); return }
        const finish$ = (result$: boolean) => {
            cancelAnimationFrame(frame$)
            signal$.removeEventListener("abort", abort$)
            resolve$(result$)
        }
        const abort$ = () => finish$(false)
        const frame$ = requestAnimationFrame(() => finish$(true))
        signal$.addEventListener("abort", abort$, {once: true})
    })
}

export function uiTargetAccessible$(element$: HTMLButtonElement, clip$?: HTMLElement | null): boolean {
    if (!uiElementExposed$(element$) || !element$.isConnected || element$.disabled || !element$.getClientRects().length) return false
    const rect$ = element$.getBoundingClientRect()
    if (rect$.width <= 0 || rect$.height <= 0 || rect$.top < 0 || rect$.left < 0 || rect$.bottom > window.innerHeight + .5 || rect$.right > window.innerWidth + .5) return false
    if (!clip$) return true
    const clipRect$ = clip$.getBoundingClientRect()
    return rect$.top >= clipRect$.top - .5 && rect$.left >= clipRect$.left - .5 && rect$.right <= clipRect$.right + .5 && rect$.bottom <= clipRect$.bottom + .5
}
