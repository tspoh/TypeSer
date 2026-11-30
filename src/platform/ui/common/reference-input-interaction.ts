import type {UiReferenceInputInteraction$, UiReferenceInputTarget$, UiReferenceChoiceOption$} from "src/platform/ui/contracts/ui-interaction"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"
import type {md_persistent} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction"

/** One mounted reference input and its actual dropdown options, never a value setter. */
export function createReferenceInputInteraction$(source$: {
    element_$(): HTMLInputElement | HTMLTextAreaElement | null
    context_$(): unknown
    allowed_$(pending$?: boolean): boolean
    enter_$(current$: () => boolean): boolean | Promise<boolean>
    open_$(): boolean
    search_$(text$: string): boolean
    options_context_$(): unknown
    options_$(): readonly {element$: HTMLDivElement; value$: Ref<md_persistent>}[]
    choose_$(value$: Ref<md_persistent>, element$: HTMLDivElement, current$: () => boolean): Promise<boolean>
    cancel_$(): boolean
}) {
    let live$ = true
    const element$ = source$.element_$(), context$ = source$.context_$()
    if (!element$) throw new Error("Reference interaction requires a mounted input")
    const current$ = (pending$ = false) => live$ && source$.element_$() === element$ &&
        source$.context_$() === context$ && source$.allowed_$(pending$) && element$.isConnected
    const active$ = (signal$: AbortSignal) => !signal$.aborted && current$() && uiElementAccessible$(element$)
    const enter$ = async (signal$: AbortSignal) => active$(signal$) &&
        !!await awaitUiInteraction$(source$.enter_$(() => active$(signal$)), signal$) && active$(signal$)
    const target$: UiReferenceInputTarget$ = {
        element$, get rect$() { return element$.getBoundingClientRect() },
        get accessible$() { return current$() && uiElementAccessible$(element$) },
        async open_$(signal$) { return await enter$(signal$) && source$.open_$() && active$(signal$) },
        async search_$(text$, signal$) { return await enter$(signal$) && source$.search_$(text$) && active$(signal$) },
        get_options_$() {
            if (!current$()) return []
            const optionsContext$ = source$.options_context_$()
            return source$.options_$().map(({element$: optionElement$, value$}): UiReferenceChoiceOption$ => {
                const same$ = () => source$.options_$().some(option$ => option$.element$ === optionElement$ && option$.value$ === value$)
                const optionCurrent$ = (pending$ = false) => current$(pending$) && source$.options_context_$() === optionsContext$ && same$() && optionElement$.isConnected
                return {
                    element$: optionElement$, value$,
                    get rect$() { return optionElement$.getBoundingClientRect() },
                    get accessible$() { return optionCurrent$() && uiElementAccessible$(optionElement$) },
                    async activate_$(signal$) {
                        if (signal$.aborted || !optionCurrent$() || !uiElementAccessible$(optionElement$)) return false
                        const valid$ = () => !signal$.aborted && optionCurrent$(true)
                        // Successful ordinary choice closes/unmounts the option itself.
                        return !!await awaitUiInteraction$(source$.choose_$(value$, optionElement$, valid$), signal$) &&
                            !signal$.aborted && live$ && source$.context_$() === context$
                    },
                }
            })
        },
        async cancel_$(signal$) { return active$(signal$) && source$.cancel_$() && !signal$.aborted },
    }
    const controller$: UiReferenceInputInteraction$ = {get_target_$: () => live$ ? target$ : undefined}
    return {controller$, dispose_$() { live$ = false }}
}
