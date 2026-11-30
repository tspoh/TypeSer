export type TableColumnRegionInput$ = {
    readonly id$: string
    readonly preferred_css_pixels$: number
    readonly minimum_css_pixels$: number
    readonly maximum_css_pixels$?: number | null
    readonly stretch$: boolean
}

export type TableColumnRegionResult$ = TableColumnRegionInput$ & {
    readonly actual_css_pixels$: number
}

export type TableColumnLayoutResult$ = {
    readonly columns$: readonly TableColumnRegionResult$[]
    readonly available_css_pixels$: number
    readonly preferred_table_css_pixels$: number
    readonly actual_table_css_pixels$: number
    readonly unused_css_pixels$: number
    readonly overflow_css_pixels$: number
}

function finiteNonNegativeInteger$(value$: number, name$: string) {
    if (!Number.isFinite(value$) || value$ < 0 || !Number.isInteger(value$)) {
        throw new Error(`${name$} must be a finite non-negative CSS pixel integer`)
    }
    return value$
}

function normalizedColumns$(columns$: readonly TableColumnRegionInput$[]) {
    return columns$.map(column$ => {
        const preferred$ = finiteNonNegativeInteger$(column$.preferred_css_pixels$, `${column$.id$} preferred width`)
        const minimum$ = finiteNonNegativeInteger$(column$.minimum_css_pixels$, `${column$.id$} minimum width`)
        const maximum$ = column$.maximum_css_pixels$ == null ? null :
            finiteNonNegativeInteger$(column$.maximum_css_pixels$, `${column$.id$} maximum width`)
        if (!column$.id$) throw new Error("Table column layout requires a stable non-empty column id")
        if (minimum$ > preferred$) throw new Error(`${column$.id$} minimum width exceeds preferred width`)
        if (maximum$ != null && maximum$ < preferred$) throw new Error(`${column$.id$} maximum width is below preferred width`)
        return {...column$, preferred_css_pixels$: preferred$, minimum_css_pixels$: minimum$, maximum_css_pixels$: maximum$}
    })
}

/**
 * Distribute the available width proportionally across eligible columns.
 * Columns at their maximum leave
 * the remaining region to unsaturated stretch columns and never change fixed columns.
 */
export function layoutTableColumnRegions$(
    inputColumns$: readonly TableColumnRegionInput$[],
    availableCssPixels$: number,
): TableColumnLayoutResult$ {
    const available$ = finiteNonNegativeInteger$(availableCssPixels$, "Table client width")
    const columns$ = normalizedColumns$(inputColumns$)
    const preferredTotal$ = columns$.reduce((sum$, column$) => sum$ + column$.preferred_css_pixels$, 0)
    let widths$ = columns$.map(column$ => column$.preferred_css_pixels$)
    const saturated$ = new Set<number>()
    const fillAllColumns$ = !columns$.some(column$ => column$.stretch$)

    for (;;) {
        const currentTotal$ = widths$.reduce((sum$, width$) => sum$ + width$, 0)
        const deficit$ = available$ < currentTotal$
        let fixedTotal$ = 0
        let currentCandidateTotal$ = 0
        const candidateIndexes$: number[] = []
        columns$.forEach((column$, index$) => {
            const width$ = widths$[index$]
            if ((column$.stretch$ || fillAllColumns$) && !saturated$.has(index$) && (!deficit$ || width$ >= column$.minimum_css_pixels$)) {
                candidateIndexes$.push(index$)
                currentCandidateTotal$ += width$
            } else fixedTotal$ += width$
        })
        if (!candidateIndexes$.length || currentCandidateTotal$ <= 0 || available$ <= fixedTotal$) break
        candidateIndexes$.sort((left$, right$) => widths$[left$] - widths$[right$] || left$ - right$)

        let remainingAvailable$ = available$
        let remainingCurrent$ = Math.round(currentTotal$)
        let saturatedThisPass$ = false
        for (const index$ of candidateIndexes$) {
            const availableCandidateRegion$ = remainingAvailable$ - fixedTotal$
            const currentCandidateRegion$ = remainingCurrent$ - fixedTotal$
            if (availableCandidateRegion$ <= 0 || currentCandidateRegion$ <= 0) continue
            const oldWidth$ = widths$[index$]
            let nextWidth$ = Math.round(oldWidth$ * availableCandidateRegion$ / currentCandidateRegion$)
            if (nextWidth$ !== oldWidth$ && nextWidth$ < columns$[index$].minimum_css_pixels$) nextWidth$ = oldWidth$
            const maximum$ = columns$[index$].maximum_css_pixels$
            if (!deficit$ && maximum$ != null && nextWidth$ > maximum$) {
                nextWidth$ = maximum$
                saturated$.add(index$)
                saturatedThisPass$ = true
            }
            widths$[index$] = nextWidth$
            remainingAvailable$ -= nextWidth$
            remainingCurrent$ -= oldWidth$
        }
        if (!saturatedThisPass$) break
        columns$.forEach((column$, index$) => {
            if (!saturated$.has(index$)) widths$[index$] = column$.preferred_css_pixels$
        })
    }

    const actualTotal$ = widths$.reduce((sum$, width$) => sum$ + width$, 0)
    return {
        columns$: columns$.map((column$, index$) => ({...column$, actual_css_pixels$: widths$[index$]})),
        available_css_pixels$: available$,
        preferred_table_css_pixels$: preferredTotal$,
        actual_table_css_pixels$: actualTotal$,
        unused_css_pixels$: Math.max(0, available$ - actualTotal$),
        overflow_css_pixels$: Math.max(0, actualTotal$ - available$),
    }
}
