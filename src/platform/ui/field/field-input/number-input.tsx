import {MAX_SAFE_NUMBER_DIGITS$} from "src/platform/core/format";
import type {FocusEventHandler, InputHTMLAttributes, KeyboardEventHandler, RefObject} from "react";
import {useLayoutEffect, useRef} from "react";

export type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onBeforeInput" | "onChange" | "value"> & {
    digit_count$: number
    precision$: number
    unsigned$?: boolean
    group_separator$?: string
    decimal_separator$?: string
    group_size$?: number
    presentation_of_zero$?: string
    value$: string
    dirty$: boolean
    mark_negatives$?: boolean
    /** Retain an optional draft verbatim; the typed consumer validates before committing. */
    preserve_draft$?: boolean
    allow_empty$?: boolean
    input_ref$?: (element$: HTMLInputElement | null) => void
    interaction_ref_$?: RefObject<{replace_$(text$: string): boolean} | undefined>
    on_change$: (text$: string) => void
    on_focus$?: FocusEventHandler<HTMLInputElement>
    on_blur$?: FocusEventHandler<HTMLInputElement>
    on_key_down$?: KeyboardEventHandler<HTMLInputElement>
}

type NumericParts = {negative$: boolean, integer$: string, fraction$: string}

function assertFormat$(props$: NumberInputProps) {
    const {digit_count$, precision$, group_separator$ = ",", decimal_separator$ = ".", group_size$ = 3} = props$
    if (!Number.isInteger(digit_count$) || digit_count$ < 1 || digit_count$ > MAX_SAFE_NUMBER_DIGITS$) throw new Error(`digit_count$ must be an integer between 1 and ${MAX_SAFE_NUMBER_DIGITS$}: ${digit_count$}`)
    if (!Number.isInteger(precision$) || precision$ < 0 || precision$ > digit_count$) {
        throw new Error(`precision$ must be an integer between 0 and digit_count$: ${precision$}`)
    }
    if (group_separator$.length > 1) throw new Error(`group_separator$ must contain zero or one character: ${group_separator$}`)
    if (decimal_separator$.length !== 1) throw new Error(`decimal_separator$ must contain exactly one character: ${decimal_separator$}`)
    if (group_separator$ === decimal_separator$) throw new Error("group_separator$ and decimal_separator$ must be different")
    if (!Number.isInteger(group_size$) || group_size$ < 1) throw new Error(`group_size$ must be a positive integer: ${group_size$}`)
}

function parseNumericText$(text$: string, props$: NumberInputProps): NumericParts | undefined {
    const {group_separator$ = ",", decimal_separator$ = ".", precision$, unsigned$ = false} = props$
    let source$ = text$.trim()
    if (group_separator$) source$ = source$.split(group_separator$).join("")
    if (decimal_separator$ !== ".") source$ = source$.replace(decimal_separator$, ".")
    const negative$ = source$.startsWith("-")
    if (negative$) source$ = source$.slice(1)
    if ((unsigned$ && negative$) || source$.includes("-") || !/^\d*(?:\.\d*)?$/.test(source$)) return undefined
    const [sourceInteger$ = "", sourceFraction$ = ""] = source$.split(".")
    const integer$ = sourceInteger$.replace(/^0+(?=\d)/, "") || "0"
    const fraction$ = precision$ ? sourceFraction$.slice(0, precision$).padEnd(precision$, "0") : ""
    return {negative$, integer$, fraction$}
}

function canonicalText$(parts$: NumericParts, precision$: number) {
    return `${parts$.negative$ ? "-" : ""}${parts$.integer$}${precision$ ? `.${parts$.fraction$}` : ""}`
}

function publishableText$(parts$: NumericParts, precision$: number) {
    const text$ = canonicalText$(parts$, precision$)
    if (!/^-?\d+(?:\.\d+)?$/.test(text$) || !Number.isFinite(Number(text$))) {
        throw new Error(`NumberInput produced an invalid canonical number: ${text$}`)
    }
    return text$
}

function formatParts$(parts$: NumericParts, props$: NumberInputProps) {
    const {group_separator$ = ",", decimal_separator$ = ".", group_size$ = 3, precision$} = props$
    const groups$: string[] = []
    for (let end$ = parts$.integer$.length; end$ > 0; end$ -= group_size$) {
        groups$.unshift(parts$.integer$.slice(Math.max(0, end$ - group_size$), end$))
    }
    const integer$ = group_separator$ ? groups$.join(group_separator$) : parts$.integer$
    return `${parts$.negative$ ? "-" : ""}${integer$}${precision$ ? `${decimal_separator$}${parts$.fraction$}` : ""}`
}

function isZero$(parts$: NumericParts) {
    return /^0+$/.test(parts$.integer$) && (!parts$.fraction$ || /^0+$/.test(parts$.fraction$))
}

function usedDigits$(parts$: NumericParts, precision$: number) {
    return (parts$.integer$ === "0" ? 0 : parts$.integer$.length) + precision$
}

function canonicalOffset$(display$: string, displayOffset$: number, groupSeparator$: string) {
    let result$ = 0
    for (let index$ = 0; index$ < Math.min(displayOffset$, display$.length); index$++) {
        if (!groupSeparator$ || display$[index$] !== groupSeparator$) result$++
    }
    return result$
}

function displayOffset$(display$: string, canonicalOffset$: number, groupSeparator$: string) {
    let canonicalIndex$ = 0
    for (let index$ = 0; index$ < display$.length; index$++) {
        if (!groupSeparator$ || display$[index$] !== groupSeparator$) {
            if (canonicalIndex$ === canonicalOffset$) return index$
            canonicalIndex$++
        }
    }
    return display$.length
}

export function NumberInput(props$: NumberInputProps) {
    const state_caret_position$ = useRef(0)
    const state_select_all$ = useRef(false)
    const caret_frame$ = useRef(0)
    const element_ref$ = useRef<HTMLInputElement | null>(null)
    assertFormat$(props$)
    const {
        digit_count$,
        precision$,
        unsigned$ = false,
        group_separator$ = ",",
        decimal_separator$ = ".",
        group_size$ = 3,
        presentation_of_zero$,
        value$,
        dirty$, mark_negatives$,
        preserve_draft$,
        allow_empty$,
        input_ref$,
        interaction_ref_$,
        on_change$,
        on_focus$,
        on_blur$,
        on_key_down$,
        ...inputProps$
    } = props$
    const effectiveProps$ = {digit_count$, precision$, unsigned$, group_separator$, decimal_separator$, group_size$} as NumberInputProps
    // Owner values are canonical; only DOM text uses the presentation separators.
    const parts$ = parseNumericText$(value$, {...effectiveProps$, group_separator$: "", decimal_separator$: "."}) ?? parseNumericText$("0", effectiveProps$)!
    const negative$ = mark_negatives$ && (dirty$ ? value$.startsWith("-") : Number(value$) < 0) ? "1" : undefined
    const formatted$ = formatParts$(parts$, effectiveProps$)
    const display$ = allow_empty$ && !value$ ? "" :
        !dirty$ && presentation_of_zero$ !== undefined && isZero$(parts$) ? presentation_of_zero$ : formatted$

    function applyCaret$(input$: HTMLInputElement, caretPosition$ = state_caret_position$.current) {
        if (document.activeElement !== input$) return
        state_caret_position$.current = caretPosition$
        if (state_select_all$.current) {
            input$.select()
            return
        }
        const currentParts$ = parseNumericText$(input$.value, effectiveProps$) ?? parts$
        const signLength$ = currentParts$.negative$ ? 1 : 0
        const canonicalPosition$ = caretPosition$ >= 0
            ? signLength$ + Math.max(0, currentParts$.integer$.length - caretPosition$)
            : signLength$ + currentParts$.integer$.length + 1 + Math.min(precision$, -caretPosition$ - 1)
        const displayPosition$ = displayOffset$(input$.value, canonicalPosition$, group_separator$)
        input$.setSelectionRange(displayPosition$, displayPosition$)
    }

    function setCaret$(input$: HTMLInputElement, caretPosition$ = state_caret_position$.current) {
        state_caret_position$.current = caretPosition$
        applyCaret$(input$, caretPosition$)
        cancelAnimationFrame(caret_frame$.current)
        caret_frame$.current = requestAnimationFrame(() => applyCaret$(input$))
    }

    useLayoutEffect(() => {
        if (element_ref$.current && !preserve_draft$) applyCaret$(element_ref$.current)
        if (interaction_ref_$) interaction_ref_$.current = {replace_$(text$) {
            const input$ = element_ref$.current
            if (!input$ || !input$.isConnected || inputProps$.readOnly || inputProps$.disabled) return false
            if (preserve_draft$) { on_change$(text$); return true }
            if (allow_empty$ && !text$.trim()) { on_change$(""); setCaret$(input$, 0); return true }
            const nextParts$ = parseNumericText$(text$, effectiveProps$)
            if (!nextParts$ || usedDigits$(nextParts$, precision$) > digit_count$) return false
            publishEdit$(input$, nextParts$, precision$ ? -(precision$ + 1) : 0)
            return true
        }}
        return () => {
            cancelAnimationFrame(caret_frame$.current)
            if (interaction_ref_$) interaction_ref_$.current = undefined
        }
    })

    if (preserve_draft$) return <input {...inputProps$} data-negative={negative$} inputMode="decimal" value={value$}
        ref={element$ => { element_ref$.current = element$; input_ref$?.(element$) }}
        onChange={event$ => on_change$(event$.currentTarget.value)} onFocus={on_focus$} onBlur={on_blur$} onKeyDown={on_key_down$}/>

    function updateCaretStatus$(input$: HTMLInputElement) {
        const start$ = input$.selectionStart ?? 0
        const end$ = input$.selectionEnd ?? start$
        if (start$ === 0 && end$ === input$.value.length) {
            state_caret_position$.current = 0
            state_select_all$.current = true
            return
        }
        if (start$ !== end$) return
        state_select_all$.current = false
        const decimalDisplayPosition$ = input$.value.indexOf(decimal_separator$)
        if (precision$ && decimalDisplayPosition$ >= 0 && start$ > decimalDisplayPosition$) {
            const fractionPosition$ = Math.min(precision$, start$ - decimalDisplayPosition$ - 1)
            state_caret_position$.current = -(fractionPosition$ + 1)
            return
        }
        const signLength$ = input$.value.startsWith("-") ? 1 : 0
        const currentParts$ = parseNumericText$(input$.value, effectiveProps$) ?? parts$
        const integerPosition$ = canonicalOffset$(input$.value, start$, group_separator$) - signLength$
        state_caret_position$.current = Math.max(0, currentParts$.integer$.length - integerPosition$)
    }

    function publishEdit$(input$: HTMLInputElement, nextParts$: NumericParts, nextCaretPosition$: number, selectAll$ = false) {
        if (usedDigits$(nextParts$, precision$) > digit_count$) {
            input$.value = display$
            setCaret$(input$)
            return
        }
        state_select_all$.current = selectAll$
        // Selection events can run before React commits the new formatted value.
        const nextDisplay$ = formatParts$(nextParts$, effectiveProps$)
        if (input$.value !== nextDisplay$) input$.value = nextDisplay$
        setCaret$(input$, nextCaretPosition$)
        on_change$(publishableText$(nextParts$, precision$))
    }

    function applyEdit$(input$: HTMLInputElement, inputType$: string, data$: string | null) {
        const selectionStart$ = input$.selectionStart ?? 0
        const selectionEnd$ = input$.selectionEnd ?? selectionStart$
        const specialZeroPresentation$ = display$ !== formatted$
        const entireDisplaySelected$ = selectionStart$ === 0 && selectionEnd$ === display$.length
        const sourceDisplay$ = specialZeroPresentation$ ? formatted$ : display$
        let start$ = specialZeroPresentation$ && entireDisplaySelected$ ? 0 : canonicalOffset$(sourceDisplay$, selectionStart$, group_separator$)
        let end$ = specialZeroPresentation$ && entireDisplaySelected$ ? canonicalText$(parts$, precision$).length : canonicalOffset$(sourceDisplay$, selectionEnd$, group_separator$)
        const sourceCanonical$ = canonicalText$(parts$, precision$)
        const rawInserted$ = data$ ?? ""
        if (inputType$.startsWith("insert") && precision$ &&
            (rawInserted$ === decimal_separator$ || rawInserted$ === "." || rawInserted$ === ",")) {
            state_caret_position$.current = -1
            state_select_all$.current = false
            setCaret$(input$, -1)
            return
        }

        let inserted$ = rawInserted$
        if (group_separator$) inserted$ = inserted$.split(group_separator$).join("")
        if (decimal_separator$ !== ".") inserted$ = inserted$.replaceAll(decimal_separator$, ".")
        if (inputType$.startsWith("insert") && /[^\d.\-]/.test(inserted$)) {
            input$.value = display$
            setCaret$(input$)
            return
        }
        inserted$ = inserted$.replace(/[^\d.\-]/g, "")

        if (inputType$.startsWith("insert") && /^\d+$/.test(inserted$)) {
            const caretPosition$ = state_caret_position$.current
            if (caretPosition$ <= -1) {
                const fractionPosition$ = -caretPosition$ - 1
                if (fractionPosition$ >= precision$) return
                const insertedFraction$ = inserted$.slice(0, precision$ - fractionPosition$)
                const nextParts$ = {
                    ...parts$,
                    fraction$: parts$.fraction$.slice(0, fractionPosition$) + insertedFraction$ + parts$.fraction$.slice(fractionPosition$ + insertedFraction$.length),
                }
                publishEdit$(input$, nextParts$, -(fractionPosition$ + insertedFraction$.length + 1))
                return
            }
            if (entireDisplaySelected$) {
                const nextParts$ = parseNumericText$(`${parts$.negative$ ? "-" : ""}${inserted$}`, effectiveProps$)!
                publishEdit$(input$, nextParts$, 0)
                return
            }
            const integerPosition$ = Math.max(0, parts$.integer$.length - caretPosition$)
            const nextParts$ = {...parts$, integer$: parts$.integer$.slice(0, integerPosition$) + inserted$ + parts$.integer$.slice(integerPosition$)}
            publishEdit$(input$, nextParts$, caretPosition$)
            return
        }

        if (inputType$.startsWith("insert") && inserted$ === "-" && !unsigned$) {
            publishEdit$(input$, {...parts$, negative$: !parts$.negative$}, state_caret_position$.current, entireDisplaySelected$)
            return
        }

        if (inputType$ === "deleteContentBackward" && start$ === end$ && start$ > 0) start$--
        else if (inputType$ === "deleteContentForward" && start$ === end$ && end$ < sourceCanonical$.length) end$++
        else if (inputType$.startsWith("delete")) inserted$ = ""
        const candidate$ = sourceCanonical$.slice(0, start$) + inserted$ + sourceCanonical$.slice(end$)
        if (allow_empty$ && inputType$.startsWith("delete") && !candidate$) {
            on_change$("")
            setCaret$(input$, 0)
            return
        }
        const nextParts$ = parseNumericText$(candidate$, effectiveProps$)
        if (!nextParts$) return
        const nextCanonical$ = canonicalText$(nextParts$, precision$)
        const requestedCanonicalOffset$ = Math.min(nextCanonical$.length, start$ + inserted$.length)
        const integerEnd$ = (nextParts$.negative$ ? 1 : 0) + nextParts$.integer$.length
        const nextCaretPosition$ = requestedCanonicalOffset$ <= integerEnd$
            ? nextParts$.integer$.length - requestedCanonicalOffset$ + (nextParts$.negative$ ? 1 : 0)
            : -(Math.min(precision$, requestedCanonicalOffset$ - integerEnd$ - 1) + 1)
        publishEdit$(input$, nextParts$, nextCaretPosition$)
    }

    return <input
        {...inputProps$} data-negative={negative$}
        ref={element$ => {
            element_ref$.current = element$
            input_ref$?.(element$)
        }}
        value={display$}
        inputMode="decimal"
        onFocus={on_focus$}
        onBlur={on_blur$}
        onKeyDown={event$ => {
            if (!inputProps$.readOnly && !event$.ctrlKey && !event$.metaKey && !event$.altKey && event$.key.length === 1) {
                event$.preventDefault()
                applyEdit$(event$.currentTarget, "insertText", event$.key)
                return
            }
            on_key_down$?.(event$)
        }}
        onSelect={event$ => {
            inputProps$.onSelect?.(event$)
            updateCaretStatus$(event$.currentTarget)
        }}
        onBeforeInput={event$ => {
            if (inputProps$.readOnly) return
            const nativeEvent$ = event$.nativeEvent as InputEvent
            if (!nativeEvent$.inputType?.startsWith("insert") && !nativeEvent$.inputType?.startsWith("delete")) return
            event$.preventDefault()
            applyEdit$(event$.currentTarget, nativeEvent$.inputType, nativeEvent$.dataTransfer?.getData("text/plain") ?? nativeEvent$.data)
        }}
        onChange={event$ => {
            // Fallback for browsers/input methods that do not provide a cancellable beforeinput event.
            const input$ = event$.currentTarget
            const nextDisplay$ = input$.value
            if (allow_empty$ && !nextDisplay$) { on_change$(""); setCaret$(input$, 0); return }
            let prefixLength$ = 0
            while (prefixLength$ < display$.length && prefixLength$ < nextDisplay$.length && display$[prefixLength$] === nextDisplay$[prefixLength$]) prefixLength$++
            let suffixLength$ = 0
            while (suffixLength$ < display$.length - prefixLength$ && suffixLength$ < nextDisplay$.length - prefixLength$ &&
                display$[display$.length - suffixLength$ - 1] === nextDisplay$[nextDisplay$.length - suffixLength$ - 1]) suffixLength$++
            const insertedDisplay$ = nextDisplay$.slice(prefixLength$, nextDisplay$.length - suffixLength$)
            if (precision$ && (insertedDisplay$ === "." || insertedDisplay$ === ",")) {
                input$.value = display$
                state_caret_position$.current = -1
                state_select_all$.current = false
                setCaret$(input$, -1)
                return
            }
            const nextParts$ = parseNumericText$(nextDisplay$, effectiveProps$)
            if (nextParts$ && usedDigits$(nextParts$, precision$) <= digit_count$) {
                const selectionPosition$ = input$.selectionStart ?? nextDisplay$.length
                const decimalPosition$ = nextDisplay$.indexOf(decimal_separator$)
                const nextCaretPosition$ = precision$ && decimalPosition$ >= 0 && selectionPosition$ > decimalPosition$
                    ? -(Math.min(precision$, selectionPosition$ - decimalPosition$ - 1) + 1)
                    : Math.max(0, nextParts$.integer$.length - canonicalOffset$(nextDisplay$, selectionPosition$, group_separator$) + (nextParts$.negative$ ? 1 : 0))
                publishEdit$(input$, nextParts$, nextCaretPosition$)
            }
        }}
    />
}
