import type {TableColumnLayoutResult$, TableColumnRegionResult$} from "src/platform/ui/tree/table-column-layout"
import {applyTableColumnWidthOffsets$, resizeTableColumnBoundary$} from "src/platform/ui/tree/table-column-resize"

export function checkTableColumnResize$() {
    const checks$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(name$)
        checks$.push(name$)
    }
    function fixture$(widths$: readonly number[], available$: number): TableColumnLayoutResult$ {
        const columns$: TableColumnRegionResult$[] = widths$.map((width$, index$) => ({
            id$: `c${index$}`,
            preferred_css_pixels$: width$,
            minimum_css_pixels$: width$,
            maximum_css_pixels$: null,
            stretch$: index$ > 0,
            actual_css_pixels$: width$,
        }))
        const total$ = widths$.reduce((sum$, width$) => sum$ + width$, 0)
        return {
            columns$,
            available_css_pixels$: available$,
            preferred_table_css_pixels$: total$,
            actual_table_css_pixels$: total$,
            unused_css_pixels$: Math.max(0, available$ - total$),
            overflow_css_pixels$: Math.max(0, total$ - available$),
        }
    }
    function vector$(name$: string, source$: TableColumnLayoutResult$, index$: number, delta$: number, ctrl$: boolean,
                     expected$: readonly number[], applied$: number, hierarchyIndex$ = 99) {
        const result$ = resizeTableColumnBoundary$(source$, index$, delta$, ctrl$, hierarchyIndex$)
        assert$(JSON.stringify(result$.layout$.columns$.map(column$ => column$.actual_css_pixels$)) === JSON.stringify(expected$) &&
            result$.applied_delta_css_pixels$ === applied$, name$)
        return result$.layout$
    }

    const base$ = fixture$([100, 200, 300], 600)
    vector$("B05-01 ordinary changes the left column at the expense of the last fill column", base$, 0, 80, false, [180, 200, 220], 80)
    vector$("B05-01 Ctrl keeps the left/right pair total", base$, 0, 80, true, [180, 120, 300], 80)
    vector$("B05-01 Ctrl redistribution is limited to the immediate right neighbour", base$, 0, 500, true, [279, 21, 300], 179)
    vector$("B05-01 the final divider has no synthetic neighbour", base$, 2, 80, true, [100, 200, 380], 80)
    vector$("B05-01 the final divider cannot shrink an exact-fit table", base$, 2, -80, true, [100, 200, 300], 0)
    vector$("B05-01 fixed/stretch identity does not change transition semantics", base$, 1, 50, true, [100, 250, 250], 50)

    for (const delta$ of [1, 2, 5, 80]) {
        const expected$ = 100 + delta$
        vector$(`B05-02 ordinary continuous delta ${delta$}`, base$, 0, delta$, false, [expected$, 200, 300 - delta$], delta$)
    }
    for (const delta$ of [-1, -2, -5]) {
        const expected$ = 100 + delta$
        vector$(`B05-02 ordinary continuous delta ${delta$}`, base$, 0, delta$, false, [expected$, 200, 300 - delta$], delta$)
    }
    vector$("B05-02 an overflowing table changes only the active column while overflow remains", fixture$([100, 200, 300], 500),
        0, -5, false, [95, 200, 300], -5)
    vector$("B05-02 fractional pointer coordinates are not snapped", base$, 0, 1.25, false, [101.25, 200, 298.75], 1.25)
    const first$ = vector$("B05-02 first drag is the next drag baseline", base$, 0, 20, false, [120, 200, 280], 20)
    vector$("B05-02 repeated drag accumulates", first$, 0, 30, false, [150, 200, 250], 30)

    const minimumBase$ = fixture$([100, 200, 300], 400)
    vector$("B05-03 ordinary minimum is 21 CSS px", base$, 0, -500, false, [21, 200, 379], -79)
    vector$("B05-03 hierarchy minimum is 51 CSS px", base$, 0, -500, false, [51, 200, 349], -49, 0)
    vector$("B05-03 Ctrl respects the right minimum", base$, 0, 500, true, [279, 21, 300], 179)
    vector$("B05-03 upper bound is 4096 CSS px and last-column minimum permits overflow", base$, 0, 5000, false, [4096, 200, 21], 3996)
    vector$("B05-03 Ctrl respects the right upper bound", fixture$([100, 4080], 4180), 0, -100, true, [84, 4096], -16)

    const ordinaryOffsets$ = new Map([["c0", 40], ["c2", -40]])
    const ordinaryApplied$ = applyTableColumnWidthOffsets$(base$, ordinaryOffsets$, 99)
    assert$(JSON.stringify(ordinaryApplied$.columns$.map(column$ => column$.actual_css_pixels$)) === JSON.stringify([140, 200, 260]),
        "B05-05 ordinary session offsets preserve the table total through the last column")
    const ctrlOffsets$ = new Map([["c0", 40], ["c1", -40]])
    const ctrlApplied$ = applyTableColumnWidthOffsets$(base$, ctrlOffsets$, 99)
    assert$(JSON.stringify(ctrlApplied$.columns$.map(column$ => column$.actual_css_pixels$)) === JSON.stringify([140, 160, 300]) &&
        ctrlApplied$.actual_table_css_pixels$ === base$.actual_table_css_pixels$,
        "B05-05 Ctrl session offsets preserve the pair and table totals")
    const resizedContainer$ = fixture$([150, 250, 400], 800)
    assert$(JSON.stringify(applyTableColumnWidthOffsets$(resizedContainer$, ctrlOffsets$, 99).columns$.map(column$ => column$.actual_css_pixels$)) ===
        JSON.stringify([190, 210, 400]), "B05-05 container relayout preserves offsets over the new automatic vector")
    assert$(applyTableColumnWidthOffsets$(base$, new Map([["removed", 500]]), 99) === base$,
        "B05-06 an override for a temporarily absent column does not alter the visible vector")
    const restored$ = applyTableColumnWidthOffsets$(minimumBase$, new Map([["c1", -500]]), 99)
    assert$(restored$.columns$[1].actual_css_pixels$ === 21, "B05-06 restored columns reapply a bounded session offset")
    const filled$ = applyTableColumnWidthOffsets$(base$, new Map([["c0", -40]]), 99)
    assert$(JSON.stringify(filled$.columns$.map(column$ => column$.actual_css_pixels$)) === JSON.stringify([60, 200, 340]) &&
        filled$.actual_table_css_pixels$ === base$.available_css_pixels$,
        "B05-05 container growth preserves the active offset and expands the last column")
    assert$(base$.columns$[0].preferred_css_pixels$ === 100 && base$.columns$[0].actual_css_pixels$ === 100,
        "B05-06 resize transitions do not mutate the T04 policy or source layout")
    return checks$
}
