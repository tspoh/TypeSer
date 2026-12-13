import {type ButtonHTMLAttributes, type MouseEvent, type Ref, useCallback, useLayoutEffect, useRef} from "react"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import {closeAllPortals$} from "src/platform/ui/common/DropDownPortal"
import {type MenuVisualProps, useCorpSubMenu} from "src/platform/ui/common/useCorpSubMenu"
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import {registerNativeUiTarget$} from "src/platform/runtime/ui-intent"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"

export type CorpButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"|"onClick"|"title"> & MenuVisualProps & {
    onClick$?: (event$: MouseEvent<HTMLButtonElement>) => void
    keepMenuPortalOpenOnClick$?: boolean
    elementRef$?: Ref<HTMLButtonElement>
    register_interaction_$?: (element$: HTMLButtonElement, in_menu$: boolean) => () => void
    intent_form_$?: RuntimeForm<any>
    close_form_$?: boolean
    intent_action_$?: (signal$: AbortSignal, current$: () => boolean) => Promise<boolean>
}

export function CorpButton(this: RuntimeItem<CorpButtonProps>|void, {keepMenuPortalOpenOnClick$, onClick$, closeAction$, elementRef$, register_interaction_$, intent_form_$, intent_action_$, close_form_$, ...props}: CorpButtonProps) {
    const ownRef$ = useRef<HTMLButtonElement | null>(null)
    const intentAction$ = useRef({intent_action_$, keepMenuPortalOpenOnClick$})
    intentAction$.current = {intent_action_$, keepMenuPortalOpenOnClick$}
    const {show$, in_menu$, children$, buttonProps$, title} = useCorpSubMenu({...props, closeAction$}, undefined, ownRef$)
    const menuRef$ = buttonProps$.ref as (element$: HTMLButtonElement | null) => void
    const setRef$ = useCallback((element$: HTMLButtonElement | null) => {
        menuRef$(element$)
        if (typeof elementRef$ === "function") elementRef$(element$)
        else if (elementRef$) elementRef$.current = element$
    }, [elementRef$, menuRef$])
    useLayoutEffect(() => {
        if (show$ && ownRef$.current) return register_interaction_$?.(ownRef$.current, in_menu$)
    }, [show$, in_menu$, register_interaction_$])
    useLayoutEffect(() => {
        const element$ = ownRef$.current
        if (!show$ || !element$) return
        let live$ = true
        const remove$ = registerNativeUiTarget$(element$, {form$: intent_form_$, close_form$: close_form_$,
            current_$: () => live$ && ownRef$.current === element$ && element$.isConnected && !element$.disabled && !!element$.getClientRects().length && uiElementExposed$(element$),
            activate_$: signal$ => {
                if (!live$ || signal$.aborted || ownRef$.current !== element$ || element$.disabled) return false
                if (intentAction$.current.intent_action_$) {
                    const operation$ = intentAction$.current.intent_action_$(signal$, () => live$ && ownRef$.current === element$ && element$.isConnected && !element$.disabled)
                    if (!intentAction$.current.keepMenuPortalOpenOnClick$) closeAllPortals$()
                    return operation$
                }
                // Exact native button registration; document ownership covers this single click.
                element$.click()
                return true
            }})
        return () => {live$ = false; remove$()}
    }, [show$, intent_form_$, close_form_$])
    if (!show$) return null
    return <button {...buttonProps$} ref={setRef$} title={title} onClick={event$ => {
        if (!keepMenuPortalOpenOnClick$) closeAllPortals$()
        onClick$?.(event$)
    }}>{children$}</button>
}
