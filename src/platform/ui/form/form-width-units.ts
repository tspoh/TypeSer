export type FormWidthUnits$ = number & {readonly __form_width_units$: "form_width_units"}
export type FormWidthCssPixels$ = number & {readonly __form_width_css_pixels$: "form_width_css_pixels"}

export type FormWidthBasis$ =
    | {kind$: "geometry"}
    | {kind$: "standard_font"}
    | {kind$: "custom_font", effective_ten_w_css_pixels$: number, standard_ten_w_css_pixels$: number}

export type FormWidthConversion$ = {
    logical_form_units$: FormWidthUnits$
    content_css_pixels$: FormWidthCssPixels$
    scaled_decoration_css_pixels$: FormWidthCssPixels$
    measured_decoration_css_pixels$: FormWidthCssPixels$
    separator_css_pixels$: FormWidthCssPixels$
    outer_css_pixels$: FormWidthCssPixels$
}

export type FormLabelWidthBranch$ =
    | {show_data$: false}
    | {show_data$: true, use_standard_font_for_width_calculation$: true}
    | {
        show_data$: true,
        use_standard_font_for_width_calculation$: false,
        effective_ten_w_css_pixels$: number,
        standard_ten_w_css_pixels$: number,
    }

function finiteNonNegative$(value$: number, name$: string) {
    if (!Number.isFinite(value$) || value$ < 0) throw new Error(`${name$} must be a finite non-negative number`)
    return value$
}

function effectiveScalePart$(value$: number | undefined, name$: string) {
    if (value$ === undefined || value$ === 0) return 100
    if (!Number.isFinite(value$) || value$ < 0) throw new Error(`${name$} must be a finite positive number or Auto`)
    return value$
}

/** Combines the authored and user form scales. Browser zoom and devicePixelRatio are deliberately not inputs. */
export function effectiveFormScalePercent$(authoredScale$: number | undefined, userScale$?: number) {
    return effectiveScalePart$(authoredScale$, "Authored form scale") * effectiveScalePart$(userScale$, "User form scale") / 100
}

/**
 * Converts a logical metadata Width to browser CSS pixels at the single form-runtime boundary.
 * Geometry and font metrics use separate scales. Decorations are rounded separately so
 * fractional pixels at one stage do not change the next. Zero/undefined is Auto and produces no CSS width.
 */
export function resolveFormWidth$(
    logicalWidth$: number | undefined,
    effectiveFormScalePercent$: number,
    basis$: FormWidthBasis$ = {kind$: "geometry"},
    decorations$: {
        scaled_css_pixels_at_100_percent$?: number,
        measured_css_pixels$?: number,
        separator_css_pixels$?: number,
    } = {},
): FormWidthConversion$ | undefined {
    if (logicalWidth$ === undefined || logicalWidth$ === 0) return undefined
    finiteNonNegative$(logicalWidth$, "Logical form width")
    if (!Number.isFinite(effectiveFormScalePercent$) || effectiveFormScalePercent$ <= 0) {
        throw new Error("Effective form scale must be a finite positive number")
    }
    const fontRatio$ = basis$.kind$ !== "custom_font" ? 1 :
        finiteNonNegative$(basis$.effective_ten_w_css_pixels$, "Effective ten-W font width") /
        finiteNonNegative$(basis$.standard_ten_w_css_pixels$, "Standard ten-W font width")
    if (!Number.isFinite(fontRatio$) || fontRatio$ <= 0) throw new Error("Font width ratio must be a finite positive number")
    const scaledDecorationAt100$ = finiteNonNegative$(decorations$.scaled_css_pixels_at_100_percent$ ?? 0, "Scaled decoration")
    const measuredDecoration$ = finiteNonNegative$(decorations$.measured_css_pixels$ ?? 0, "Measured decoration")
    const separator$ = finiteNonNegative$(decorations$.separator_css_pixels$ ?? 0, "Separator")
    const content$ = Math.round(logicalWidth$ * 10 * effectiveFormScalePercent$ * fontRatio$ / 100) as FormWidthCssPixels$
    const scaledDecoration$ = Math.round(scaledDecorationAt100$ * effectiveFormScalePercent$ / 100) as FormWidthCssPixels$
    const outer$ = (content$ + scaledDecoration$ + measuredDecoration$ + separator$) as FormWidthCssPixels$
    return {
        logical_form_units$: logicalWidth$ as FormWidthUnits$,
        content_css_pixels$: content$,
        scaled_decoration_css_pixels$: scaledDecoration$,
        measured_decoration_css_pixels$: measuredDecoration$ as FormWidthCssPixels$,
        separator_css_pixels$: separator$ as FormWidthCssPixels$,
        outer_css_pixels$: outer$,
    }
}

export function formGeometryWidthCssPixels$(logicalWidth$: number | undefined, authoredFormScale$: number | undefined) {
    return resolveFormWidth$(logicalWidth$, effectiveFormScalePercent$(authoredFormScale$))?.outer_css_pixels$
}

export function formLabelWidthCssPixels$(
    logicalWidth$: number | undefined,
    authoredFormScale$: number | undefined,
    branch$: FormLabelWidthBranch$,
) {
    const basis$: FormWidthBasis$ = !branch$.show_data$ || branch$.use_standard_font_for_width_calculation$
        ? {kind$: "geometry"}
        : {
            kind$: "custom_font",
            effective_ten_w_css_pixels$: branch$.effective_ten_w_css_pixels$,
            standard_ten_w_css_pixels$: branch$.standard_ten_w_css_pixels$,
        }
    return resolveFormWidth$(logicalWidth$, effectiveFormScalePercent$(authoredFormScale$), basis$)?.outer_css_pixels$
}
