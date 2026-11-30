/** Fixed ASCII-digit masks: 9 is a slot; punctuation is presentation only. */
export function stringMaskSlots$(mask$: string): number {
    if (!/^[9 ()+./-]+$/.test(mask$) || !mask$.includes("9")) throw new Error("Unsupported string input mask.")
    return [...mask$].filter(char$ => char$ === "9").length
}

export function formatStringMask$(mask$: string, digits$: string): string {
    if (!digits$) return ""
    if (!/^[0-9]+$/.test(digits$) || digits$.length > stringMaskSlots$(mask$)) return digits$
    let result$ = "", index$ = 0
    for (const char$ of mask$) {
        if (char$ === "9") {
            if (index$ === digits$.length) break
            result$ += digits$[index$++]
        } else result$ += char$
    }
    return result$
}

/** No permissive stripping: only raw digits or the exact own representation. */
export function parseStringMask$(mask$: string, text$: string, complete$ = true): string | undefined {
    const slots$ = stringMaskSlots$(mask$)
    if (text$ === "") return ""
    const digits$ = text$.replace(/[^0-9]/g, "")
    if (!digits$.length || digits$.length > slots$ || complete$ && digits$.length !== slots$) return undefined
    return text$ === digits$ || text$ === formatStringMask$(mask$, digits$) ? digits$ : undefined
}

export function stringMaskCaret$(mask$: string, digits$: string, count$: number): number {
    const text$ = formatStringMask$(mask$, digits$)
    let index$ = 0, seen$ = 0
    while (index$ < text$.length) {
        if (/[0-9]/.test(text$[index$])) {
            if (seen$ === count$) break
            seen$++
        }
        index$++
    }
    return index$
}

/** Edit by digit positions, so deleting a separator removes its adjacent digit. */
export function editStringMask$(mask$: string, text$: string, start$: number, end$: number,
    inserted$: string, deletion$: "backward" | "forward" | undefined = undefined): {text$: string, caret$: number, rejected$?: true} {
    const raw$ = parseStringMask$(mask$, text$, false)
    if (raw$ !== undefined && start$ === end$ && inserted$.length === 1 &&
        mask$[start$] !== "9" && mask$[start$] === inserted$) {
        return {text$, caret$: Math.min(start$ + 1, text$.length)}
    }
    const insertion$ = /^[0-9]*$/.test(inserted$) ? inserted$ : parseStringMask$(mask$, inserted$)
    if (raw$ === undefined || insertion$ === undefined) {
        if (start$ === end$ && deletion$) {
            if (deletion$ === "backward") start$ = Math.max(0, start$ - 1)
            else end$ = Math.min(text$.length, end$ + 1)
        }
        const candidate$ = text$.slice(0, start$) + inserted$ + text$.slice(end$)
        const recovered$ = parseStringMask$(mask$, candidate$, false)
        if (recovered$ !== undefined) {
            const count$ = candidate$.slice(0, start$ + inserted$.length).replace(/[^0-9]/g, "").length
            return {text$: formatStringMask$(mask$, recovered$), caret$: stringMaskCaret$(mask$, recovered$, count$)}
        }
        return {text$, caret$: start$, rejected$: true}
    }
    let from$ = text$.slice(0, start$).replace(/[^0-9]/g, "").length
    let to$ = text$.slice(0, end$).replace(/[^0-9]/g, "").length
    if (start$ === end$ && deletion$) {
        if (deletion$ === "backward") from$ = Math.max(0, from$ - 1)
        else to$ = Math.min(raw$.length, to$ + 1)
    }
    const next$ = raw$.slice(0, from$) + insertion$ + raw$.slice(to$)
    if (next$.length > stringMaskSlots$(mask$)) {
        return {text$, caret$: start$, rejected$: true}
    }
    return {text$: formatStringMask$(mask$, next$), caret$: stringMaskCaret$(mask$, next$, from$ + insertion$.length)}
}
