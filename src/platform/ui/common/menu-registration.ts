import type {RefObject} from "react"

/** One mounted popup occurrence owns its buttons and child levels. */
export type MenuLevel$ = {
    closers$: Set<(closed$: boolean) => void>
    buttons$: Set<HTMLButtonElement>
    menu$: RefObject<HTMLDivElement | null>
    /** Menus where the anchor counts as an outside click share their portaled surfaces. */
    dismissRegions$?: Set<HTMLDivElement>
    portal_host$?: RefObject<HTMLElement | null>
    parent$: MenuLevel$ | null
}

export function menuButtons$(level$: MenuLevel$): HTMLButtonElement[] {
    const menu$ = level$.menu$.current
    if (!menu$?.isConnected) return []
    return [...level$.buttons$].filter(button$ => button$.isConnected && !button$.disabled &&
        menu$.contains(button$) && button$.getClientRects().length > 0)
        .sort((left$, right$) => left$ === right$ ? 0 : left$.compareDocumentPosition(right$) & 4 ? -1 : 1)
}

export function belongsToMenu$(level$: MenuLevel$ | null, element$: HTMLElement): boolean {
    for (let current$ = level$; current$; current$ = current$.parent$) {
        if (current$.menu$.current?.contains(element$)) return true
    }
    return false
}
