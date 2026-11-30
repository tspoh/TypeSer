import {effectiveFormScalePercent$} from "src/platform/ui/form/form-width-units"

export type FormHeightRole$ = "input" | "label" | "button" | "picture" | "group" | "table" | "header"

/** CSS pixels measured at the outside of an individual control. Table data rows have their own fixed pitch. */
export function resolveFormHeight$(rows$: number | undefined, scale$?: number, role$: FormHeightRole$ = "group", fontRatio$ = 1) {
    if (rows$ === undefined || rows$ === 0) return undefined
    if (!Number.isFinite(rows$) || rows$ < 0 || !Number.isFinite(fontRatio$) || fontRatio$ <= 0)
        throw new Error("Form height and font ratio must be finite and positive")
    const scale = effectiveFormScalePercent$(scale$) / 100
    const line = Math.round(16 * scale * fontRatio$)
    const first = Math.round(24 * scale * fontRatio$) + 1
    const pitch = first + 2 + Math.round(3 * fontRatio$)
    switch (role$) {
        case "input": return first + (rows$ - 1) * pitch
        case "label": return rows$ * line + 2
        case "button": return Math.max(Math.round(27 * scale), rows$ * line + Math.round(9 * scale))
        case "picture": return rows$ * Math.round(27 * scale) - Math.round(7 * scale)
        case "table": return Math.max(first + Math.round(13 * scale) - Math.round(4 * (scale - 1)), rows$ * pitch + 3)
        case "header": return Math.round(31 * scale) + (rows$ - 1) * Math.round(18 * scale)
        case "group": return rows$ * line
    }
}
