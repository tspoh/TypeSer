import {uiElementAccessible$, type UiButtonInteraction$, type UiButtonTarget$} from "src/platform/ui/contracts/ui-interaction"

/** One materialized button; simultaneous strip/popup instances retain separate registrations. */
export function createButtonInteraction$(activate$: (signal$: AbortSignal, current$: () => boolean) => Promise<boolean>) {
    const occurrences$ = new Set<UiButtonTarget$>()
    const controller$: UiButtonInteraction$ = {get_targets_$: () => [...occurrences$]}
    return {
        controller$,
        register_$(element$: HTMLButtonElement, in_menu$: boolean) {
            let live$ = true
            const target$: UiButtonTarget$ = {
                element$, in_menu$, get rect$() { return element$.getBoundingClientRect() },
                get accessible$() { return live$ && uiElementAccessible$(element$) },
                async activate_$(signal$) {
                    if (signal$.aborted || !target$.accessible$) return false
                    const result$ = await activate$(signal$, () => !signal$.aborted && target$.accessible$)
                    // A successful ordinary command may itself close/unmount this occurrence.
                    // activate$ checks current$ before dispatch; disposal afterwards is completion.
                    return !signal$.aborted && result$
                },
            }
            occurrences$.add(target$)
            return () => { live$ = false; occurrences$.delete(target$) }
        },
    }
}
