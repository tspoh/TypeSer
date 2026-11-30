import type {Md_root} from "src/platform/metadata/metadata"
import {type TypeWidthTrace$, typeDefaultWidth$} from "src/platform/runtime/type-width-policy"
import {resolveFormWidth$} from "src/platform/ui/form/form-width-units"
import type {TableColumnRegionInput$} from "src/platform/ui/tree/table-column-layout"

export type TableFieldColumnWidthSettings$ = {
    readonly id$: string
    readonly title_floor_css_pixels$: number
    readonly value_type$?: Md_root
    readonly width$?: number
    readonly horizontal_stretch$?: boolean | null
    readonly auto_max_width$?: boolean | null
    readonly max_width$?: number
    readonly form_scale_percent$: number
    readonly cell_font_size_css_pixels$: number
    readonly role$: "ordinary" | "tree" | "check_box"
}

export type TableColumnWidthPolicy$ = TableColumnRegionInput$ & {
    readonly trace$: TypeWidthTrace$ | null
    readonly authored_mode$: "auto" | "explicit" | "service"
    readonly logical_width$: number | null
    readonly source$: "type_default" | "explicit_width" | "check_box_service" | "group"
}

function finiteNonNegative$(value$: number, name$: string) {
    if (!Number.isFinite(value$) || value$ < 0) throw new Error(`${name$} must be finite and non-negative`)
    return value$
}

function gridLogicalToCssPixels$(logicalWidth$: number, formScalePercent$: number) {
    return resolveFormWidth$(logicalWidth$, formScalePercent$, {kind$: "standard_font"},
        {scaled_css_pixels_at_100_percent$: 17})!.outer_css_pixels$
}

/** Resolves preferred/min/max once per materialized column; row values are deliberately not inputs. */
export function tableFieldColumnWidthPolicy$(settings$: TableFieldColumnWidthSettings$): TableColumnWidthPolicy$ {
    if (!settings$.id$) throw new Error("Table column width policy requires a stable non-empty item id")
    finiteNonNegative$(settings$.title_floor_css_pixels$, `${settings$.id$} title floor`)
    if (!Number.isFinite(settings$.form_scale_percent$) || settings$.form_scale_percent$ <= 0) {
        throw new Error(`${settings$.id$} form scale must be finite and positive`)
    }
    if (!Number.isFinite(settings$.cell_font_size_css_pixels$) || settings$.cell_font_size_css_pixels$ <= 0) {
        throw new Error(`${settings$.id$} cell font size must be finite and positive`)
    }
    if (settings$.role$ === "check_box") {
        const logicalWidth$ = finiteNonNegative$(settings$.width$ ?? 0, "Checkbox width")
        const fixed$ = logicalWidth$ > 0 && settings$.horizontal_stretch$ !== true
        const serviceWidth$ = Math.round((fixed$ ? Math.max(36, logicalWidth$ * 10) : 36) * settings$.form_scale_percent$ / 100)
        return {
            id$: settings$.id$,
            preferred_css_pixels$: fixed$ ? serviceWidth$ : Math.max(serviceWidth$, Math.ceil(settings$.title_floor_css_pixels$)),
            minimum_css_pixels$: serviceWidth$,
            maximum_css_pixels$: null,
            stretch$: settings$.horizontal_stretch$ === true,
            trace$: null,
            authored_mode$: "service",
            logical_width$: null,
            source$: "check_box_service",
        }
    }

    const authoredWidth$ = finiteNonNegative$(settings$.width$ ?? 0, `${settings$.id$} Width`)
    const maxWidth$ = finiteNonNegative$(settings$.max_width$ ?? 0, `${settings$.id$} MaxWidth`)
    const stableType$ = settings$.value_type$ && Number.isInteger(settings$.value_type$.code$) && settings$.value_type$.code$ !== 0
        ? settings$.value_type$ : undefined
    const trace$ = stableType$ ? typeDefaultWidth$(stableType$, {role$: "grid_column", boolean_mode$: "text"}) : null
    const logicalWidth$ = authoredWidth$ || trace$?.logical_width$ || 15
    const stretch$ = settings$.horizontal_stretch$ ?? trace$?.stretch$ === "horizontal"
    const logicalMaximum$ = stretch$ && settings$.auto_max_width$ === false && maxWidth$ > 0 ? maxWidth$ : null
    const effectiveLogicalWidth$ = logicalMaximum$ == null ? logicalWidth$ : Math.min(logicalWidth$, logicalMaximum$)
    // The hierarchy affordance occupies 1em in every first-column cell, including leaves.
    const hierarchyGutter$ = settings$.role$ === "tree" ? Math.ceil(settings$.cell_font_size_css_pixels$) : 0
    const convertedPreferred$ = gridLogicalToCssPixels$(effectiveLogicalWidth$, settings$.form_scale_percent$) + hierarchyGutter$
    const roleFloor$ = Math.round((settings$.role$ === "tree" ? 51 : 21) * settings$.form_scale_percent$ / 100)
    const preferred$ = Math.max(roleFloor$, convertedPreferred$, Math.ceil(settings$.title_floor_css_pixels$))
    const minimum$ = stretch$ ? Math.max(roleFloor$, Math.round(preferred$ * .75)) : preferred$
    const convertedMaximum$ = logicalMaximum$ == null ? null :
        Math.max(preferred$, gridLogicalToCssPixels$(logicalMaximum$, settings$.form_scale_percent$) + hierarchyGutter$, Math.ceil(settings$.title_floor_css_pixels$))
    return {
        id$: settings$.id$,
        preferred_css_pixels$: preferred$,
        minimum_css_pixels$: minimum$,
        maximum_css_pixels$: convertedMaximum$,
        stretch$,
        trace$,
        authored_mode$: authoredWidth$ ? "explicit" : "auto",
        logical_width$: effectiveLogicalWidth$,
        source$: authoredWidth$ ? "explicit_width" : "type_default",
    }
}

export function aggregateTableColumnWidthPolicies$(settings$: {
    readonly id$: string
    readonly mode$: "horizontal" | "vertical" | "in_cell"
    readonly title_floor_css_pixels$: number
    readonly children$: readonly TableColumnWidthPolicy$[]
}): TableColumnWidthPolicy$ {
    if (!settings$.children$.length) throw new Error(`Table column group ${settings$.id$} is empty`)
    const sum$ = settings$.mode$ !== "vertical"
    const preferredChildren$ = sum$ ? settings$.children$.reduce((value$, child$) => value$ + child$.preferred_css_pixels$, 0)
        : Math.max(...settings$.children$.map(child$ => child$.preferred_css_pixels$))
    const minimumChildren$ = sum$ ? settings$.children$.reduce((value$, child$) => value$ + child$.minimum_css_pixels$, 0)
        : Math.max(...settings$.children$.map(child$ => child$.minimum_css_pixels$))
    const finiteMaximums$ = settings$.children$.map(child$ => child$.maximum_css_pixels$)
    const maximumChildren$ = finiteMaximums$.some(maximum$ => maximum$ == null) ? null : sum$
        ? finiteMaximums$.reduce<number>((value$, maximum$) => value$ + maximum$!, 0)
        : Math.max(...finiteMaximums$ as number[])
    const preferred$ = Math.max(preferredChildren$, Math.ceil(settings$.title_floor_css_pixels$))
    const stretch$ = settings$.children$.some(child$ => child$.stretch$)
    return {
        id$: settings$.id$,
        preferred_css_pixels$: preferred$,
        minimum_css_pixels$: stretch$ ? Math.min(preferred$, minimumChildren$) : preferred$,
        maximum_css_pixels$: maximumChildren$ == null ? null : Math.max(preferred$, maximumChildren$),
        stretch$,
        trace$: null,
        authored_mode$: "auto",
        logical_width$: null,
        source$: "group",
    }
}

export function measureTableColumnHeaderFloor$(settings$: {
    readonly title$: string
    readonly font$: string
    readonly font_size_css_pixels$: number
    readonly document$: Document
}) {
    const canvas$ = settings$.document$.createElement("canvas")
    const context$ = canvas$.getContext("2d")
    if (!context$) return Math.ceil([...settings$.title$].length * settings$.font_size_css_pixels$ * .6 + settings$.font_size_css_pixels$ * .4 + 1)
    context$.font = settings$.font$
    return Math.ceil(context$.measureText(settings$.title$).width + settings$.font_size_css_pixels$ * .4 + 1)
}
