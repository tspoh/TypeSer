/** Conversions made on assignment. Query boundaries have a separate, checked domain. */
export function accountingPeriodAdjustment$(input$: number, length$: number): number {
    if (!Number.isInteger(length$) || length$ < 1 || length$ > 3) throw new Error("Period adjustment is unavailable")
    if (!Number.isFinite(input$)) throw new Error("Expected a finite period adjustment")
    const value$ = Math.trunc(input$)
    const limit$ = 10 ** length$
    return value$ < 0 || value$ >= limit$ ? limit$ - 1 : value$ || 0
}

function inputCharacter$(slot$: string | undefined, char$: string): boolean {
    return slot$ === "@" ? /[\p{L}\p{Nd} ]/u.test(char$) : /[\p{Nd} +\-]/u.test(char$)
}

function accountPart$(text$: string, width$: number): string {
    // The input mask works in UTF-16 positions. Keep each accepted letter in its original position.
    const part$ = text$.trim().replace(/./g, c$ => c$.toUpperCase().length === 1 ? c$.toUpperCase() : c$)
    return /^\p{Nd}/u.test(part$) ? part$.padStart(width$) : part$.padEnd(width$)
}

/** Compute an ordering key. The code itself and any explicit order are both preserved. */
export function accountingCodeOrder$(code$: string, mask$: string): string {
    // A full, already formatted code contributes only its input positions.
    const pattern$ = mask$.split("")
    if (code$.length === mask$.length && pattern$.every((c$, i$) => c$ === "@" || c$ === "#" || code$[i$] === c$)) {
        code$ = code$.split("").filter((_, i$) => pattern$[i$] === "@" || pattern$[i$] === "#").join("")
    }
    const parts$ = mask$.match(/@+|#+|[^@#]+/g) ?? []
    const result$: string[] = []
    let offset$ = 0
    let filled$ = false
    for (const [index$, part$] of parts$.entries()) {
        const next$ = parts$[index$ + 1]
        const slot$ = part$[0]
        if (slot$ !== "@" && slot$ !== "#") {
            const startsNumeric$ = filled$ && parts$[index$ - 1]?.[0] === "@" && next$?.[0] === "#"
            if (index$ > 0 && !startsNumeric$) {
                let scan$ = offset$
                while (scan$ < code$.length && !code$.startsWith(part$, scan$) && !inputCharacter$(next$?.[0], code$[scan$])) scan$++
                if (code$.startsWith(part$, scan$)) offset$ = scan$ + part$.length
            }
            result$.push(part$)
            continue
        }
        let text$ = ""
        while (offset$ < code$.length && text$.length < part$.length) {
            const char$ = code$[offset$]
            if (next$?.startsWith(char$)) break
            offset$++
            if (inputCharacter$(slot$, char$)) text$ += char$
        }
        filled$ = text$.length === part$.length
        result$.push(slot$ === "@" ? accountPart$(text$, part$.length) : text$.padEnd(part$.length))
    }

    // Empty intermediate subaccounts keep their place. Trailing optional groups disappear only after data.
    if (result$.some((value$, i$) => parts$[i$][0] === "@" ? value$.trim() : parts$[i$][0] !== "#" && /\p{L}/u.test(value$))) {
        for (let i$ = parts$.length - 1; i$ > 0 && parts$[i$][0] === "@" && !result$[i$].trim(); i$ -= 2) {
            result$.pop()
            if (parts$[i$ - 2]?.[0] !== "@") break
            result$.pop()
        }
    }
    return result$.join("")
}
