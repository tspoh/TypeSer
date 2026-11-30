import {createMdTsSourceContext$} from "src/platform/configurator/class-source";
import {effectiveFormScalePercent$, formLabelWidthCssPixels$, resolveFormWidth$} from "src/platform/ui/form/form-width-units"
import type {sys_ui_f_field_label, sys_ui_f_field_picture, sys_ui_font} from "src/platform/ui/model/ui-items"
import type {sys_ui_form} from "src/platform/ui/model/ui-forms"
import {STORE_PATH} from "src/platform/core/constants"

export function checkFormWidthUnits$() {
    const results$: string[] = []
    const assert$ = (condition$: unknown, name$: string) => {
        if (!condition$) throw new Error(name$)
        results$.push(name$)
    }
    const outer$ = (width$: number | undefined, scale$ = 100) => resolveFormWidth$(width$, scale$)?.outer_css_pixels$
    assert$(outer$(undefined) === undefined && outer$(0) === undefined, "Undefined and zero Width keep the Auto path")
    assert$([10, 20, 40].map(width$ => outer$(width$)).join(",") === "100,200,400", "Geometry Width 10/20/40 converts once at 100%")
    assert$(outer$(2.5) === 25, "The conversion boundary preserves an admissible fractional Width")
    assert$(effectiveFormScalePercent$(0, undefined) === 100, "Auto authored and user form scales resolve to 100%")
    assert$(effectiveFormScalePercent$(125, 80) === 100, "Authored and user form scales compose before conversion")
    assert$(outer$(20, effectiveFormScalePercent$(125, 80)) === 200, "Composed form scale is applied exactly once")
    const staged$ = resolveFormWidth$(20, 125, {kind$: "standard_font"}, {
        scaled_css_pixels_at_100_percent$: 10,
        measured_css_pixels$: 16,
        separator_css_pixels$: 2,
    })!
    assert$(staged$.content_css_pixels$ === 250 && staged$.scaled_decoration_css_pixels$ === 13 && staged$.outer_css_pixels$ === 281,
        "Content, scaled reserve, measured decoration and separators retain separate rounding stages")
    const custom$ = resolveFormWidth$(20, 100, {kind$: "custom_font", effective_ten_w_css_pixels$: 125, standard_ten_w_css_pixels$: 100}, {
        scaled_css_pixels_at_100_percent$: 10,
        separator_css_pixels$: 1,
    })!
    assert$(custom$.content_css_pixels$ === 250 && custom$.outer_css_pixels$ === 261, "Custom-font VY branch uses the measured ten-W ratio")
    assert$(resolveFormWidth$(20, 100, {kind$: "standard_font"}, {scaled_css_pixels_at_100_percent$: 10, separator_css_pixels$: 1})!.outer_css_pixels$ === 211,
        "Standard-font TextBox vector retains the editor reserve and final separator")
    assert$(formLabelWidthCssPixels$(20, 100, {show_data$: false}) === 200, "Ordinary label keeps the geometry branch")
    assert$(formLabelWidthCssPixels$(20, 100, {show_data$: true, use_standard_font_for_width_calculation$: true}) === 200,
        "ShowData label with standard width font uses QY")
    assert$(formLabelWidthCssPixels$(20, 100, {show_data$: true, use_standard_font_for_width_calculation$: false,
        effective_ten_w_css_pixels$: 125, standard_ten_w_css_pixels$: 100}) === 250,
        "ShowData label with custom font metrics uses VY")
    for (const invalid$ of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        let rejected$ = false
        try { resolveFormWidth$(invalid$, 100) } catch { rejected$ = true }
        assert$(rejected$, `Invalid logical Width is rejected: ${String(invalid$)}`)
    }
    for (const invalidScale$ of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        let rejected$ = false
        try { effectiveFormScalePercent$(invalidScale$) } catch { rejected$ = true }
        assert$(rejected$, `Invalid form scale is rejected: ${String(invalidScale$)}`)
    }
    return results$
}

export function checkFormWidthSerialization$(types$: {
    label$: typeof sys_ui_f_field_label,
    picture$: typeof sys_ui_f_field_picture,
    font$: typeof sys_ui_font,
    form$: typeof sys_ui_form,
}) {
    const {label$: sys_ui_f_field_label, picture$: sys_ui_f_field_picture, font$: sys_ui_font, form$: sys_ui_form} = types$
    const results$: string[] = []
    const assert$ = (condition$: unknown, name$: string) => {
        if (!condition$) throw new Error(name$)
        results$.push(name$)
    }
    const sameJson$ = (actual$: unknown, expected$: unknown): boolean => {
        if (actual$ === expected$) return true
        if (!actual$ || !expected$ || typeof actual$ !== "object" || typeof expected$ !== "object") return false
        if (Array.isArray(actual$) || Array.isArray(expected$)) {
            return Array.isArray(actual$) && Array.isArray(expected$) && actual$.length === expected$.length
                && actual$.every((value$, index$) => sameJson$(value$, expected$[index$]))
        }
        const actualKeys$ = Object.keys(actual$).sort()
        const expectedKeys$ = Object.keys(expected$).sort()
        return actualKeys$.length === expectedKeys$.length
            && actualKeys$.every((key$, index$) => key$ === expectedKeys$[index$]
                && sameJson$((actual$ as Record<string, unknown>)[key$], (expected$ as Record<string, unknown>)[key$]))
    }
    const fontFieldIds$ = {
        strikeout$: 1, name$: 2, scale$: 3, italic$: 4, underline$: 5, bold$: 6, size$: 7,
    } as const
    assert$(Object.entries(fontFieldIds$).every(([name$, code$]) =>
        sys_ui_font.fields_$[name$ as keyof typeof fontFieldIds$].code$ === code$), "Font field IDs match the independent stable map")
    assert$(sys_ui_f_field_label.fields_$.width$.code$ === 1 && sys_ui_f_field_label.fields_$.font$.code$ === 2,
        "Label Width and Font IDs match the independent class-local map")
    assert$(sys_ui_f_field_picture.fields_$.width$.code$ === 1 && sys_ui_f_field_picture.fields_$.font$.code$ === 2,
        "Picture Width and Font IDs match the independent class-local map")
    assert$(sys_ui_form.fields_$.scale$.code$ === 1, "Form Scale ID matches the independent class-local map")

    for (const width$ of [0, 10, 20, 40]) {
        const expectedWire$ = width$ ? {"1": width$} : {}
        const expectedTs$ = width$ ? `{width$: ${width$}}` : "{}"
        const label$ = sys_ui_f_field_label.adjust_value$({width$})
        const picture$ = sys_ui_f_field_picture.adjust_value$({width$})
        formLabelWidthCssPixels$(label$.width$, 125, {show_data$: false})
        resolveFormWidth$(picture$.width$, 125)
        assert$(label$.toJSON("TS", createMdTsSourceContext$()) === expectedTs$ && picture$.toJSON("TS", createMdTsSourceContext$()) === expectedTs$,
            `Width ${width$}: controlled TS serialization preserves the logical value`)
        assert$(sameJson$(label$.toJSON("0"), expectedWire$) && sameJson$(picture$.toJSON("0"), expectedWire$),
            `Width ${width$}: ID serialization matches the independent golden payload`)
        assert$(new sys_ui_f_field_label(expectedWire$).width$ === width$
            && new sys_ui_f_field_picture(expectedWire$).width$ === width$,
            `Width ${width$}: ID deserialization preserves the logical value and Auto`)
        assert$(label$.width$ === width$ && picture$.width$ === width$,
            `Width ${width$}: CSS conversion does not mutate the logical metadata value`)
    }

    const font$ = sys_ui_font.adjust_value$({
        strikeout$: true, name$: "Arial", scale$: 125, italic$: true, underline$: true, bold$: true, size$: 15,
    })
    Object.defineProperty(font$[STORE_PATH], Reflect.ownKeys({owner_item_version_updates_$: 1})[0], {
        value: new Set([() => undefined]), configurable: true, enumerable: false,
    })
    const expectedFontWire$ = {"1": true, "2": "Arial", "3": 125, "4": true, "5": true, "6": true, "7": 15}
    const expectedFontTs$ = `{strikeout$: true, name$: "Arial", scale$: 125, italic$: true, underline$: true, bold$: true, size$: 15}`
    const label$ = sys_ui_f_field_label.adjust_value$({width$: 20, font$})
    const picture$ = sys_ui_f_field_picture.adjust_value$({width$: 10, font$})
    const expectedLabelWire$ = {"1": 20, "2": expectedFontWire$}
    const expectedPictureWire$ = {"1": 10, "2": expectedFontWire$}
    assert$(label$.toJSON("TS", createMdTsSourceContext$()) === `{width$: 20, font$: ${expectedFontTs$}}`, "Custom label Font has stable controlled TS output")
    assert$(picture$.toJSON("TS", createMdTsSourceContext$()) === `{width$: 10, font$: ${expectedFontTs$}}`, "Custom picture Font has stable controlled TS output")
    assert$(sameJson$(label$.toJSON("0"), expectedLabelWire$) && sameJson$(picture$.toJSON("0"), expectedPictureWire$),
        "Label and picture ID payloads include the complete custom Font graph")
    const restoredLabel$ = new sys_ui_f_field_label(expectedLabelWire$)
    const restoredPicture$ = new sys_ui_f_field_picture(expectedPictureWire$)
    assert$(restoredLabel$.width$ === 20 && restoredPicture$.width$ === 10
        && sameJson$(restoredLabel$.font$.toJSON("0"), expectedFontWire$)
        && sameJson$(restoredPicture$.font$.toJSON("0"), expectedFontWire$),
        "Label and picture ID payloads deserialize with all custom Font values")
    assert$(!Object.keys(font$[STORE_PATH]).includes(Reflect.ownKeys({owner_item_version_updates_$: 1})[0] as string)
        && sameJson$(font$.toJSON("0"), expectedFontWire$),
        "Owner callbacks and non-metadata runtime state do not enter serialization")

    const form$ = sys_ui_form.adjust_value$({scale$: 125})
    const expectedFormWire$ = {"1": 125}
    assert$(form$.toJSON("TS", createMdTsSourceContext$()) === "{scale$: 125}" && sameJson$(form$.toJSON("0"), expectedFormWire$),
        "Form Scale has stable controlled TS and ID payloads")
    assert$(new sys_ui_form(expectedFormWire$).scale$ === 125,
        "Form Scale ID payload deserializes to the authored percentage")
    return results$
}
