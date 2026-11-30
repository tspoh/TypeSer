import type {TableColumnLayoutResult$, TableColumnRegionResult$} from "src/platform/ui/tree/table-column-layout"

export type TableColumnResizeTransition$ = {
    readonly layout$: TableColumnLayoutResult$
    readonly applied_delta_css_pixels$: number
}

function finiteWidth$(value$: number, name$: string) {
    if (!Number.isFinite(value$) || value$ < 0) throw new Error(`${name$} must be a finite non-negative CSS pixel value`)
    return value$
}

function resizeMinimum$(index$: number, hierarchyIndex$: number, scale$: number) {
    return Math.round((index$ === hierarchyIndex$ ? 51 : 21) * scale$ / 100)
}

function resizedLayout$(source$: TableColumnLayoutResult$, widths$: readonly number[]): TableColumnLayoutResult$ {
    const columns$ = source$.columns$.map((column$, index$): TableColumnRegionResult$ => ({
        ...column$,
        actual_css_pixels$: widths$[index$],
    }))
    const actual$ = widths$.reduce((sum$, width$) => sum$ + width$, 0)
    return {
        ...source$,
        columns$,
        actual_table_css_pixels$: actual$,
        unused_css_pixels$: Math.max(0, source$.available_css_pixels$ - actual$),
        overflow_css_pixels$: Math.max(0, actual$ - source$.available_css_pixels$),
    }
}

function restoreAvailableWidth$(source$: TableColumnLayoutResult$, widths$: number[]) {
    let missing$ = source$.available_css_pixels$ - widths$.reduce((sum$, width$) => sum$ + width$, 0)
    if (missing$ <= 0) return
    // Preserve the active/manual offsets and let the final region absorb a
    // container-growth deficit, just as ordinary drag does in an exact-fit
    // table. Earlier columns participate only after a later region reaches
    // the upper guard.
    for (let index$ = widths$.length - 1; index$ >= 0 && missing$ > 0; index$--) {
        const grow$ = Math.min(missing$, 4096 - widths$[index$])
        widths$[index$] += grow$
        missing$ -= grow$
    }
}

/**
 * Resizing a column divider:
 * ordinary drag changes the column to the left of the divider and, while the
 * table exactly fills its viewport, compensates through the final column;
 * Ctrl keeps the sum of the left column and its immediate right neighbour.
 */
export function resizeTableColumnBoundary$(
    source$: TableColumnLayoutResult$,
    leftIndex$: number,
    pointerDeltaCssPixels$: number,
    ctrl$: boolean,
    hierarchyIndex$: number,
    scale$ = 100,
): TableColumnResizeTransition$ {
    if (!Number.isInteger(leftIndex$) || leftIndex$ < 0 || leftIndex$ >= source$.columns$.length) {
        throw new Error("Table resize requires an existing left column")
    }
    if (!Number.isFinite(pointerDeltaCssPixels$)) throw new Error("Table resize pointer delta must be finite")
    const widths$ = source$.columns$.map(column$ => finiteWidth$(column$.actual_css_pixels$, `${column$.id$} actual width`))
    const rightIndex$ = leftIndex$ + 1
    const lastIndex$ = widths$.length - 1
    const pairedCtrl$ = ctrl$ && rightIndex$ < widths$.length
    const left$ = widths$[leftIndex$]
    let minimumDelta$ = resizeMinimum$(leftIndex$, hierarchyIndex$, scale$) - left$
    let maximumDelta$ = 4096 - left$
    if (pairedCtrl$) {
        const right$ = widths$[rightIndex$]
        minimumDelta$ = Math.max(minimumDelta$, right$ - 4096)
        maximumDelta$ = Math.min(maximumDelta$, right$ - resizeMinimum$(rightIndex$, hierarchyIndex$, scale$))
    }
    let applied$ = Math.max(minimumDelta$, Math.min(maximumDelta$, pointerDeltaCssPixels$))
    const total$ = widths$.reduce((sum$, width$) => sum$ + width$, 0)
    let lastDelta$ = 0
    if (!pairedCtrl$ && leftIndex$ !== lastIndex$) {
        const last$ = widths$[lastIndex$]
        if (total$ <= source$.available_css_pixels$ + .001) {
            lastDelta$ = Math.max(resizeMinimum$(lastIndex$, hierarchyIndex$, scale$) - last$,
                Math.min(4096 - last$, -applied$))
            // A full last column may limit active-column shrink; growing the
            // active column may still create horizontal overflow after the
            // last column reaches its minimum.
            if (applied$ < 0 && lastDelta$ < -applied$) applied$ = -lastDelta$
        } else if (total$ + applied$ < source$.available_css_pixels$) {
            lastDelta$ = Math.min(4096 - last$, source$.available_css_pixels$ - total$ - applied$)
            if (total$ + applied$ + lastDelta$ < source$.available_css_pixels$)
                applied$ = source$.available_css_pixels$ - total$ - lastDelta$
        }
    } else if (!pairedCtrl$) {
        minimumDelta$ = Math.max(minimumDelta$, source$.available_css_pixels$ - total$)
        applied$ = Math.max(minimumDelta$, Math.min(maximumDelta$, pointerDeltaCssPixels$))
    }
    widths$[leftIndex$] = left$ + applied$
    if (pairedCtrl$) widths$[rightIndex$] -= applied$
    else if (lastDelta$) widths$[lastIndex$] += lastDelta$
    return {layout$: resizedLayout$(source$, widths$), applied_delta_css_pixels$: applied$}
}

export function applyTableColumnWidthOffsets$(
    source$: TableColumnLayoutResult$,
    offsets$: ReadonlyMap<string, number>,
    hierarchyIndex$: number,
    scale$ = 100,
): TableColumnLayoutResult$ {
    if (!offsets$.size || !source$.columns$.length) return source$
    let changed$ = false
    const widths$ = source$.columns$.map((column$, index$) => {
        const offset$ = offsets$.get(column$.id$) ?? 0
        if (!Number.isFinite(offset$)) throw new Error(`${column$.id$} resize offset must be finite`)
        changed$ ||= offset$ !== 0
        return Math.max(resizeMinimum$(index$, hierarchyIndex$, scale$), Math.min(4096, column$.actual_css_pixels$ + offset$))
    })
    restoreAvailableWidth$(source$, widths$)
    return changed$ ? resizedLayout$(source$, widths$) : source$
}
