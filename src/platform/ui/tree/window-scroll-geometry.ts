/** Per-table geometry. The scrollbar covers the whole logical result, rows keep their pixel height. */
export class WindowScrollGeometry$ {
    private maximum$ = 0
    private physicalMaximum$ = 0
    private margin$ = 0
    private logical$ = 0
    private physical$ = 0
    private pending$?: number

    get compressed$() { return this.maximum$ > this.physicalMaximum$ }
    get position$() { return this.logical$ }
    get physicalHeight$() { return this.physicalMaximum$ + this.viewport$ }
    private viewport$ = 0

    configure$(totalPixels$: number, viewport$: number, budget$: number) {
        this.viewport$ = viewport$
        this.maximum$ = Math.max(0, totalPixels$ - viewport$)
        this.physicalMaximum$ = Math.max(0, Math.min(totalPixels$, budget$) - viewport$)
        // Uncompressed ends leave room for fixed-height visible rows and overscan spacers.
        this.margin$ = Math.min(viewport$ * 3, this.physicalMaximum$ / 3)
        this.logical$ = Math.max(0, Math.min(this.maximum$, this.logical$))
    }

    private map$(value$: number, from$: number, to$: number) {
        value$ = Math.max(0, Math.min(from$, value$))
        if (from$ === to$ || value$ <= this.margin$) return value$
        if (value$ >= from$ - this.margin$) return to$ - (from$ - value$)
        return this.margin$ + (value$ - this.margin$) * (to$ - 2 * this.margin$) / (from$ - 2 * this.margin$)
    }

    read$(physical$: number) {
        // Preserve exact keyboard positions despite browser scrollTop rounding.
        if (Math.abs(physical$ - this.physical$) > 0.5) {
            const mapped$ = this.physicalFor$(this.logical$) + physical$ - this.physical$
            this.logical$ = this.map$(mapped$, this.physicalMaximum$, this.maximum$)
        }
        this.physical$ = physical$
        return this.logical$
    }

    move$(delta$: number) { this.pending$ = (this.pending$ ?? this.logical$) + delta$ }
    take$() { const result$ = this.pending$; this.pending$ = undefined; return result$ }
    physicalFor$(logical$: number) { return this.map$(logical$, this.maximum$, this.physicalMaximum$) }
    applied$(logical$: number, physical$: number) {
        this.logical$ = Math.max(0, Math.min(this.maximum$, logical$))
        this.physical$ = physical$
    }
}

/** Measure the current engine; the one-million-pixel budget is a precision policy, not an engine limit. */
export function measureScrollBudget$(document$: Document): number {
    const probe$ = document$.createElement("div")
    probe$.style.cssText = "position:absolute;visibility:hidden;contain:strict;width:1px;height:1000000000px;left:0;top:0;pointer-events:none"
    document$.body.append(probe$)
    try { return Math.max(1, Math.min(1_000_000, probe$.getBoundingClientRect().height / 4)) }
    finally { probe$.remove() }
}
