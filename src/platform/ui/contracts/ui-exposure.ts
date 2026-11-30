/** Inactive panels participate in layout. Their descendants must never become interaction targets. */
export function uiElementExposed$(element$: HTMLElement): boolean {
    for (let current$: HTMLElement | null = element$; current$; current$ = current$.parentElement) {
        if (current$.inert || current$.hidden) return false
    }
    const visibility$ = getComputedStyle(element$).visibility
    return visibility$ !== "hidden" && visibility$ !== "collapse"
}
