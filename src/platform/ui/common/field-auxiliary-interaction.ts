import type {UiFieldAuxiliaryInteraction$, UiTreePressTarget$, UiValueTypeChoiceOption$} from "src/platform/ui/contracts/ui-interaction"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"
import type {Md_root} from "src/platform/metadata/metadata"
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction"

/** Buttons and type rows registered by one field renderer occurrence. */
export function createFieldAuxiliaryInteraction$(source$: {
    allowed_$(pending$?: boolean): boolean
    clear_allowed_$(): boolean
    clear_element_$(): HTMLButtonElement | null
    choice_element_$(): HTMLButtonElement | null
    type_element_$(): HTMLButtonElement | null
    clear_$(): void
    start_choice_$(): void
    open_types_$(): void
    options_context_$(): unknown
    options_$(): readonly {element$: HTMLDivElement; type$: Md_root}[]
    choose_$(type$: Md_root, element$: HTMLDivElement, current$: () => boolean): Promise<boolean>
}) {
    let live$ = true
    function button$(select$: () => HTMLButtonElement | null, activate$: () => void, allowed$: () => boolean = source$.allowed_$): UiTreePressTarget$<HTMLButtonElement> | undefined {
        const element$ = select$()
        if (!element$) return
        const current$ = () => live$ && select$() === element$ && allowed$() && uiElementAccessible$(element$)
        return {
            element$, get rect$() { return element$.getBoundingClientRect() },
            get accessible$() { return current$() },
            async activate_$(signal$) {
                if (signal$.aborted || !current$()) return false
                activate$()
                return !signal$.aborted && live$
            },
        }
    }
    const controller$: UiFieldAuxiliaryInteraction$ = {
        get_clear_$: () => button$(source$.clear_element_$, source$.clear_$, source$.clear_allowed_$),
        get_choose_$: () => button$(source$.choice_element_$, source$.start_choice_$),
        get_choose_type_$: () => button$(source$.type_element_$, source$.open_types_$),
        get_type_options_$() {
            if (!live$ || !source$.allowed_$()) return []
            const context$ = source$.options_context_$()
            return source$.options_$().map(({element$, type$}): UiValueTypeChoiceOption$ => {
                const current$ = (pending$ = false) => live$ && source$.allowed_$(pending$) &&
                    source$.options_context_$() === context$ && element$.isConnected &&
                    source$.options_$().some(option$ => option$.element$ === element$ && option$.type$ === type$)
                return {
                    element$, type$, get rect$() { return element$.getBoundingClientRect() },
                    get accessible$() { return current$() && uiElementAccessible$(element$) },
                    async activate_$(signal$) {
                        if (signal$.aborted || !current$() || !uiElementAccessible$(element$)) return false
                        return !!await awaitUiInteraction$(source$.choose_$(type$, element$, () => !signal$.aborted && current$(true)), signal$) && !signal$.aborted && live$
                    },
                }
            })
        },
    }
    return {controller$, dispose_$() { live$ = false }}
}
