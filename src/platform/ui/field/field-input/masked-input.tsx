import {useLayoutEffect, useRef, type InputHTMLAttributes, type RefCallback} from "react";
import {editStringMask$, formatStringMask$, parseStringMask$} from "src/platform/ui/field/field-input/string-input-mask";

/** Transient editing state only; FieldInput owns draft, validation and typed-path commit. */
export function MaskedInput(props$: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
    mask$: string, text$: string, draft$: boolean, input_ref$: RefCallback<HTMLInputElement>,
    on_change$: (text$: string) => void, on_reject$: () => void,
}) {
    const {mask$, text$, draft$, input_ref$, on_change$, on_reject$, onKeyDown, onBlur, onCompositionStart, onCompositionEnd, ...inputProps$} = props$
    const input$ = useRef<HTMLInputElement | null>(null)
    const editor$ = useRef({composing$: false, compositionRejected$: false, pendingCaret$: undefined as number | undefined,
        undo$: [] as {text$: string, start$: number, end$: number}[], redo$: [] as {text$: string, start$: number, end$: number}[],
        observed$: text$, mask$, compositionStart$: undefined as {text$: string, start$: number, end$: number} | undefined})
    useLayoutEffect(() => {
        const state$ = editor$.current
        if (!draft$ || state$.mask$ !== mask$ || state$.observed$ !== text$) {
            state$.undo$ = []; state$.redo$ = []; state$.mask$ = mask$
        }
        state$.observed$ = text$
        const element$ = input$.current
        if (state$.pendingCaret$ !== undefined && element$ && element$ === document.activeElement) {
            element$.setSelectionRange(state$.pendingCaret$, state$.pendingCaret$)
        }
        state$.pendingCaret$ = undefined
    })
    function snapshot$() {
        return {text$: text$, start$: input$.current?.selectionStart ?? text$.length, end$: input$.current?.selectionEnd ?? text$.length}
    }
    function update$(next$: {text$: string, caret$: number, rejected$?: true}, previous$ = snapshot$()) {
        const state$ = editor$.current
        if (next$.rejected$) {
            state$.pendingCaret$ = previous$.start$
            on_reject$()
            return
        }
        if (next$.text$ !== previous$.text$) { state$.undo$.push(previous$); state$.redo$ = [] }
        state$.pendingCaret$ = next$.caret$
        state$.observed$ = next$.text$
        on_change$(next$.text$)
    }
    function history$(redo$: boolean) {
        const state$ = editor$.current
        const source$ = redo$ ? state$.redo$ : state$.undo$
        const target$ = redo$ ? state$.undo$ : state$.redo$
        const next$ = source$.pop()
        if (!next$) return
        target$.push(snapshot$()); state$.observed$ = next$.text$
        on_change$(next$.text$)
        state$.pendingCaret$ = next$.end$
    }
    return <input {...inputProps$} value={text$} ref={element$ => { input$.current = element$; input_ref$(element$) }}
        onChange={event$ => {
            if (props$.readOnly || props$.disabled) return
            const next$ = event$.currentTarget.value
            if (editor$.current.composing$) {
                if (parseStringMask$(mask$, next$, false) === undefined) { editor$.current.compositionRejected$ = true; on_reject$() }
                else { editor$.current.observed$ = next$; on_change$(next$) }
                return
            }
            let start$ = 0, oldEnd$ = text$.length, newEnd$ = next$.length
            while (start$ < oldEnd$ && start$ < newEnd$ && text$[start$] === next$[start$]) start$++
            while (oldEnd$ > start$ && newEnd$ > start$ && text$[oldEnd$ - 1] === next$[newEnd$ - 1]) { oldEnd$--; newEnd$-- }
            update$(editStringMask$(mask$, text$, start$, oldEnd$, next$.slice(start$, newEnd$)),
                {text$, start$: start$, end$: oldEnd$})
        }}
        onPaste={event$ => {
            if (props$.readOnly || props$.disabled) return
            event$.preventDefault()
            const previous$ = snapshot$()
            update$(editStringMask$(mask$, text$, previous$.start$, previous$.end$, event$.clipboardData.getData("text")), previous$)
        }}
        onCompositionStart={event$ => {
            editor$.current.composing$ = true; editor$.current.compositionRejected$ = false
            editor$.current.compositionStart$ = snapshot$(); onCompositionStart?.(event$)
        }}
        onCompositionEnd={event$ => {
            const state$ = editor$.current
            state$.composing$ = false
            const value$ = event$.currentTarget.value, digits$ = parseStringMask$(mask$, value$, false)
            if (state$.compositionRejected$ || digits$ === undefined) on_reject$()
            else {
                const next$ = formatStringMask$(mask$, digits$)
                update$({text$: next$, caret$: next$.length}, state$.compositionStart$)
            }
            state$.compositionStart$ = undefined
            onCompositionEnd?.(event$)
        }}
        onBlur={event$ => { editor$.current.composing$ = false; onBlur?.(event$) }}
        onKeyDown={event$ => {
            if (editor$.current.composing$ || event$.nativeEvent.isComposing || event$.keyCode === 229) return
            if (!props$.readOnly && !props$.disabled) {
                if ((event$.ctrlKey || event$.metaKey) && !event$.altKey && /^(z|y)$/i.test(event$.key)) {
                    event$.preventDefault(); event$.stopPropagation()
                    history$(event$.key.toLowerCase() === "y" || event$.shiftKey); return
                }
                if (!event$.ctrlKey && !event$.metaKey && !event$.altKey && (event$.key === "Backspace" || event$.key === "Delete")) {
                    event$.preventDefault()
                    const previous$ = snapshot$()
                    update$(editStringMask$(mask$, text$, previous$.start$, previous$.end$, "",
                        event$.key === "Backspace" ? "backward" : "forward"), previous$); return
                }
                if (!event$.ctrlKey && !event$.metaKey && !event$.altKey && event$.key.length === 1) {
                    event$.preventDefault()
                    const previous$ = snapshot$()
                    update$(editStringMask$(mask$, text$, previous$.start$, previous$.end$, event$.key), previous$); return
                }
            }
            onKeyDown?.(event$)
        }}/>
}
