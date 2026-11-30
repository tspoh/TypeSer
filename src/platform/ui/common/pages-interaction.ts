import type {sys_ui_f_group_page} from "src/platform/ui/model/ui-items"
import {nextUiLayout$, uiTargetAccessible$, type UiMenuLayoutInteraction$, type UiPagesInteraction$, type UiPagesTarget$} from "src/platform/ui/contracts/ui-tabs-interaction"

/** One mounted pages occurrence. Every action resolves current registered handles. */
export function createPagesInteraction$<Page$ extends object = sys_ui_f_group_page>(source$: {
    layout_$(): UiMenuLayoutInteraction$ | null
    strip_$(page$: Page$): HTMLButtonElement | null
    strip_clip_$(page$: Page$): HTMLElement | null
    entry_$(page$: Page$): HTMLButtonElement | null
    permits_$(page$: Page$): boolean
    activate_$(page$: Page$, signal$: AbortSignal, menu_entry$?: boolean): Promise<boolean>
}) {
    let live$ = true
    let ownedMenu$: {trigger$: HTMLButtonElement; element$: HTMLDivElement | null; signal$: AbortSignal; abort_$(): void} | undefined
    const valid$ = (signal$: AbortSignal) => live$ && !signal$.aborted
    const ownsMenu$ = () => {
        const menu$ = source$.layout_$()?.menu$
        return !!ownedMenu$ && menu$?.trigger$ === ownedMenu$.trigger$ &&
            (!ownedMenu$.element$ || menu$.open$ && menu$.menu$ === ownedMenu$.element$)
    }
    const close$ = () => {
        if (!ownedMenu$) return
        const previous$ = ownedMenu$, closeOwned$ = ownsMenu$()
        ownedMenu$ = undefined
        previous$.signal$.removeEventListener("abort", previous$.abort_$)
        if (closeOwned$) source$.layout_$()?.menu$?.close_$()
    }
    const open$ = async (signal$: AbortSignal): Promise<boolean> => {
        if (!valid$(signal$)) return false
        const menu$ = source$.layout_$()?.menu$
        if (ownedMenu$ && !ownsMenu$()) close$()
        if (!menu$ || menu$.open$ && (!ownsMenu$() || ownedMenu$?.signal$ !== signal$) ||
            !menu$.trigger$ || !uiTargetAccessible$(menu$.trigger$)) return false
        if (!menu$.open$) {
            ownedMenu$ = {trigger$: menu$.trigger$, element$: null, signal$, abort_$: close$}
            signal$.addEventListener("abort", close$, {once: true})
            menu$.open_$()
        }
        // React commits the existing portal and its registered entries on this turn.
        if (!await nextUiLayout$(signal$) || !valid$(signal$)) { close$(); return false }
        const element$ = menu$.menu$
        if (!ownsMenu$() || !element$) { close$(); return false }
        ownedMenu$!.element$ = element$
        return true
    }
    const tab$ = (page$: Page$, menuEntry$: boolean): UiPagesTarget$ | undefined => {
        if (!live$ || !source$.permits_$(page$)) return
        const layout$ = source$.layout_$()
        const element$ = menuEntry$ ? source$.entry_$(page$) : source$.strip_$(page$)
        const clip$ = menuEntry$ ? layout$?.menu$?.menu$ : source$.strip_clip_$(page$)
        if (!element$ || menuEntry$ && !clip$) return
        return {
            element$, get rect$() { return element$.getBoundingClientRect() }, get accessible$() { return live$ && uiTargetAccessible$(element$, clip$) },
            async activate_$(signal$) {
                if (!valid$(signal$)) { close$(); return false }
                const current$ = tab$(page$, menuEntry$)
                if (current$?.element$ !== element$ || !current$.accessible$) return false
                if (menuEntry$ && !ownsMenu$()) return false
                try {
                    const result$ = await source$.activate_$(page$, signal$, menuEntry$)
                    return valid$(signal$) && result$
                } finally { if (menuEntry$) close$() }
            },
        }
    }
    const controller$: Omit<UiPagesInteraction$, "get_tab_$" | "reveal_entry_$"> & {
        get_tab_$(page$: Page$): UiPagesTarget$ | undefined
        reveal_entry_$(page$: Page$, signal$: AbortSignal): Promise<UiPagesTarget$ | undefined>
    } = {
        get_tab_$: page$ => tab$(page$, false),
        get_all_tabs_$() {
            const element$ = source$.layout_$()?.menu$?.trigger$
            if (!live$ || !element$) return
            const current$ = () => live$ && source$.layout_$()?.menu$?.trigger$ === element$ && uiTargetAccessible$(element$)
            return {element$, get rect$() { return element$.getBoundingClientRect() }, get accessible$() { return current$() },
                activate_$: signal$ => current$() ? open$(signal$) : Promise.resolve(false)}
        },
        open_all_tabs_$: open$,
        async reveal_entry_$(page$, signal$) {
            if (!valid$(signal$) || !ownsMenu$() || !source$.permits_$(page$)) return
            const entry$ = source$.entry_$(page$)
            const menu$ = source$.layout_$()?.menu$?.menu$
            if (!entry$ || !menu$ || !menu$.contains(entry$)) return
            // Only the owning portal scrolls; window scrolling would normally close menus.
            const entryRect$ = entry$.getBoundingClientRect(), menuRect$ = menu$.getBoundingClientRect()
            if (entryRect$.top < menuRect$.top) menu$.scrollTop -= menuRect$.top - entryRect$.top
            else if (entryRect$.bottom > menuRect$.bottom) menu$.scrollTop += entryRect$.bottom - menuRect$.bottom
            if (!await nextUiLayout$(signal$) || !valid$(signal$)) return
            return tab$(page$, true)
        },
        close_all_tabs_$: close$,
    }
    return {controller$, dispose_$() { close$(); live$ = false }}
}
