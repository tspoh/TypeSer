import {gAllOpenForms} from "src/platform/runtime/globals"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"

export type UiIntentState$ = {
    pending$?: object
    native_owner$?: HTMLElement
    pointer$?: {pointer_id$: number, target$: HTMLElement, released$: boolean, cancelled$: boolean, finish_$(event$: MouseEvent): void}
}

/** A renderer registration is an occurrence, never a selector or an arbitrary DOM retry. */
export type NativeUiGesture$ = Pick<MouseEvent, "button" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">
export type NativeUiTarget$ = {form$?: RuntimeForm<any>, close_form$?: boolean, current_$(): boolean, activate_$(signal$: AbortSignal, gesture$?: NativeUiGesture$): Promise<boolean> | boolean}
type RegisteredElement$ = HTMLElement & {r1_native_target_$?: NativeUiTarget$}
export function registerNativeUiTarget$(element$: HTMLElement, target$: NativeUiTarget$) {
    const registered$ = element$ as RegisteredElement$
    registered$.r1_native_target_$ = target$
    return () => {if (registered$.r1_native_target_$ === target$) delete registered$.r1_native_target_$}
}
export function nativeUiTarget$(element$: Element): {element$: HTMLElement, target$: NativeUiTarget$} | undefined {
    for (let current$: Element | null = element$; current$; current$ = current$.parentElement) {
        if (!(current$ instanceof HTMLElement)) continue
        const target$ = (current$ as RegisteredElement$).r1_native_target_$
        if (target$) return {element$: current$, target$}
    }
}
export function uiIntentState$(form$: RuntimeForm<any>): UiIntentState$ {
    return ((form$.layout_states_$.manager$ ?? form$) as RuntimeForm<any>).ui_intent_state_$
}
export function withNativeUiOwnership$<T>(form$: RuntimeForm<any>, element$: HTMLElement, action$: () => T): T {
    const state$ = uiIntentState$(form$), previous$ = state$.native_owner$
    state$.native_owner$ = element$
    try {return action$()} finally {state$.native_owner$ = previous$}
}

/** Synchronous admission leaves native event/default semantics intact. Only pending
 * admission needs a continuation, supplied by the concrete renderer/consumer. */
export function prepareUiIntent$(form$: RuntimeForm<any>, current$: () => boolean, element$?: HTMLElement, signal$?: AbortSignal, closeForm$ = false): boolean | Promise<boolean> {
    const state$ = uiIntentState$(form$), intent$ = {}
    state$.pending$ = intent$
    const alive$ = () => state$.pending$ === intent$ && !signal$?.aborted && current$() &&
        gAllOpenForms.has(form$) &&
        !form$.lifetime_signal_$.aborted && form$.layout_states_$.visible$ && !form$.render_state_$.failed$ && !form$.layout_states_$.blocked$ &&
        !(form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$
    if (!alive$()) return false
    const candidates$: {form$: RuntimeForm<any>, item$: NonNullable<RuntimeForm<any>["layout_states_$"]["active_item$"]>}[] = []
    const pending$: Promise<boolean>[] = []
    for (const candidate$ of gAllOpenForms as Set<RuntimeForm<any>>) {
        if (!candidate$.layout_states_$.visible$) continue
        // A blocked ancestor belongs to its child; its pending editor is not another departure.
        if (candidate$ !== form$ && candidate$.layout_states_$.blocked$) continue
        const item$ = candidate$.layout_states_$.active_item$
        if (!item$ || element$ && item$.contains_element_$?.(element$)) continue
        candidates$.push({form$: candidate$, item$})
        // Only the owner's explicit Close may defer its unselected reference to the discard question.
        if (closeForm$ && candidate$ === form$ && item$.choice_draft_$?.()) continue
        let result$: boolean | Promise<boolean> | undefined
        try {result$ = item$.try_deactivate_$?.()}
        catch (error$) {console.log("UI departure failed", error$); return false}
        if (result$ === false) return false
        if (result$ instanceof Promise) pending$.push(result$.then(value$ => value$, error$ => {
            console.log("UI departure failed", error$)
            return false
        }))
    }
    const accepted$ = () => alive$() && candidates$.every(candidate$ => gAllOpenForms.has(candidate$.form$) && candidate$.form$.layout_states_$.visible$ && !candidate$.form$.lifetime_signal_$.aborted &&
        candidate$.form$.layout_states_$.active_item$ === candidate$.item$)
    if (!pending$.length) return accepted$()
    const result$ = Promise.all(pending$).then(results$ => results$.every(Boolean) && accepted$())
    if (!signal$) return result$
    return new Promise(resolve$ => {
        const abort$ = () => {signal$.removeEventListener("abort", abort$); resolve$(false)}
        signal$.addEventListener("abort", abort$, {once: true})
        if (signal$.aborted) abort$()
        void result$.then(value$ => {signal$.removeEventListener("abort", abort$); resolve$(!signal$.aborted && value$)})
    })
}
export async function runUiIntent$(form$: RuntimeForm<any>, current$: () => boolean, action$: () => boolean | Promise<boolean>, signal$?: AbortSignal, element$?: HTMLElement, closeForm$ = false): Promise<boolean> {
    const admission$ = prepareUiIntent$(form$, current$, element$, signal$, closeForm$), state$ = uiIntentState$(form$), intent$ = state$.pending$
    const permitted$ = admission$ instanceof Promise ? await admission$ : admission$
    if (!permitted$ || state$.pending$ !== intent$ || signal$?.aborted || !current$() || !gAllOpenForms.has(form$) || form$.lifetime_signal_$.aborted || form$.layout_states_$.blocked$) return false
    // The command may legitimately close its own form after this dispatch boundary.
    return await (element$ ? withNativeUiOwnership$(form$, element$, action$) : action$())
}
