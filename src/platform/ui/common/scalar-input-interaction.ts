import type {UiScalarInputInteraction$, UiScalarInputTarget$} from "src/platform/ui/contracts/ui-interaction"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"

/** Cancellation stops waiting; the caller must also guard the actual delayed mutation. */
export function awaitUiInteraction$<Value$>(operation$: PromiseLike<Value$> | Value$, signal$: AbortSignal): Promise<Value$ | undefined> {
    if (signal$.aborted) return Promise.resolve(undefined)
    return new Promise((resolve$, reject$) => {
        const aborted$ = () => { cleanup$(); resolve$(undefined) }
        const cleanup$ = () => signal$.removeEventListener("abort", aborted$)
        signal$.addEventListener("abort", aborted$, {once: true})
        Promise.resolve(operation$).then(value$ => { cleanup$(); resolve$(signal$.aborted ? undefined : value$) }, error$ => {
            cleanup$(); reject$(error$)
        })
    })
}

export function createScalarInputInteraction$(source$: {
    element_$(): UiScalarInputTarget$["element$"] | null
    allowed_$(pending_commit$?: boolean): boolean
    enter_$(current$: () => boolean): boolean | Promise<boolean>
    edit_$(text$: string): boolean
    commit_$(current$: () => boolean): boolean | Promise<boolean>
}) {
    let live$ = true
    const element$ = source$.element_$()
    if (!element$) throw new Error("Scalar input interaction requires a mounted input")
    const current$ = () => live$ && source$.element_$() === element$ && source$.allowed_$() && uiElementAccessible$(element$)
    const target$: UiScalarInputTarget$ = {
        element$, get rect$() { return element$.getBoundingClientRect() },
        get accessible$() { return current$() },
        async edit_$(text$, signal$) {
            const active$ = () => !signal$.aborted && current$()
            if (!active$() || !await awaitUiInteraction$(source$.enter_$(active$), signal$) || !active$()) return false
            element$.focus({preventScroll: true})
            return active$() && source$.edit_$(text$) && !signal$.aborted && live$
        },
        async commit_$(signal$) {
            // Pending state can legitimately make the input read-only during this operation.
            const active$ = () => live$ && !signal$.aborted && source$.element_$() === element$ &&
                element$.isConnected && source$.allowed_$(true)
            if (!current$() || !active$()) return false
            return !!await awaitUiInteraction$(source$.commit_$(active$), signal$) && active$()
        },
    }
    const controller$: UiScalarInputInteraction$ = {get_target_$: () => live$ ? target$ : undefined}
    return {controller$, dispose_$() { live$ = false }}
}
