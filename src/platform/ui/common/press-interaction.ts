import type {UiTreePressTarget$} from "src/platform/ui/contracts/ui-interaction"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction"

/** Capture an exact registered occurrence; opening/closing its own UI may dispose it. */
export function registeredPressTarget$(element$: HTMLElement | null | undefined, current$: () => boolean,
    activate$: (signal$: AbortSignal) => boolean | Promise<boolean>): UiTreePressTarget$ | undefined {
    if (!element$) return
    const accessible$ = () => current$() && uiElementAccessible$(element$)
    return {element$, get rect$() { return element$.getBoundingClientRect() }, get accessible$() { return accessible$() },
        async activate_$(signal$) {
            if (signal$.aborted || !accessible$()) return false
            element$.focus({preventScroll:true})
            return !!await awaitUiInteraction$(activate$(signal$),signal$) && !signal$.aborted
        }}
}
