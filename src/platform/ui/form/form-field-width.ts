import {type Md_root, type Md_string, sys_string_mode} from "src/platform/metadata/metadata"
import {ui_enum_child_form_items_group} from "src/platform/ui/model/ui-enums"
import {type TypeWidthTrace$, typeDefaultWidth$} from "src/platform/runtime/type-width-policy"
import {type FormWidthBasis$, resolveFormWidth$} from "src/platform/ui/form/form-width-units"

export type FormFieldWidthPolicy$ = {
    readonly trace$: TypeWidthTrace$ | null
    readonly authored_mode$: "auto" | "explicit" | "stretch_weight"
    readonly stretch$: boolean
    readonly stretch_weight$: number
    readonly preferred_logical_width$: number
    readonly min_logical_width$: number
    readonly max_logical_width$: number | null
}

export type FormFieldWidthStages$ = FormFieldWidthPolicy$ & {
    readonly text_area_css_pixels$: number
    readonly preferred_outer_css_pixels$: number
    readonly min_outer_css_pixels$: number
    readonly max_outer_css_pixels$: number | null
    readonly buttons_count$: number
    readonly buttons_css_pixels$: number
}

export type FormFieldAxisStyle$ = {
    readonly width: number | "100%"
    readonly minWidth: number
    readonly maxWidth?: number
    readonly alignSelf?: "stretch"
    readonly flexGrow: number
    readonly flexShrink: number
    readonly flexBasis: number | "auto"
}

export type FormFieldParentAxis$ = "horizontal" | "vertical"

export function isMarkdownInput$(type$: Md_string | undefined, settings$: {
    readonly password_mode$?: boolean | null
    readonly list_choice_mode$?: boolean | null
    readonly extended_edit$?: boolean | null
}) {
    return !!type$ && !settings$.password_mode$ && !settings$.list_choice_mode$ &&
        (settings$.extended_edit$ ?? type$.mode$ === sys_string_mode.markdown$)
}

export function formFieldWidthPolicy$(type$: Md_root | undefined, settings$: {
    readonly width$?: number
    readonly horizontal_stretch$?: boolean | null
    readonly auto_max_width$?: boolean | null
    readonly max_width$?: number
}, markdownEditor$ = false): FormFieldWidthPolicy$ {
    const stableType$ = type$ && Number.isInteger(type$.code$) && type$.code$ !== 0 ? type$ : undefined
    const trace$ = stableType$ ? typeDefaultWidth$(stableType$, {role$: "field_input", boolean_mode$: "text"}) : null
    const authoredWidth$ = settings$.width$ ?? 0
    const maxWidth$ = settings$.max_width$ ?? 0
    if (!Number.isFinite(authoredWidth$) || authoredWidth$ < 0) throw new Error("Field Width must be a finite non-negative number")
    if (!Number.isFinite(maxWidth$) || maxWidth$ < 0) throw new Error("Field MaxWidth must be a finite non-negative number")
    const explicit$ = authoredWidth$ > 0
    const autoMarkdown$ = markdownEditor$ && !explicit$
    const stretch$ = settings$.horizontal_stretch$ ?? (autoMarkdown$ || trace$?.stretch$ === "horizontal")
    const authoredMode$ = !explicit$ ? "auto" : stretch$ ? "stretch_weight" : "explicit"
    // Give the formatting toolbar and prose room to share the same responsive editor.
    const automaticMax$ = autoMarkdown$ ? 76 : 40
    const unconstrainedPreferred$ = authoredMode$ === "explicit" ? authoredWidth$
        : autoMarkdown$ ? automaticMax$ : trace$?.logical_width$ ?? 15
    // An explicit maximum is active only when automatic maximum is disabled. A fixed explicit Width
    // ignores both maxima; a stretched explicit Width is a layout weight, not a pixel/logical clamp.
    const maxLogical$ = authoredMode$ === "explicit" ? null
        : settings$.auto_max_width$ === false ? maxWidth$ || null : automaticMax$
    const preferred$ = maxLogical$ == null ? unconstrainedPreferred$ : Math.min(unconstrainedPreferred$, maxLogical$)
    const minimum$ = Math.min(6, preferred$)
    if (maxLogical$ != null && maxLogical$ < minimum$) throw new Error("Field MaxWidth cannot be smaller than the effective minimum")
    return {
        trace$,
        authored_mode$: authoredMode$,
        stretch$,
        stretch_weight$: authoredMode$ === "stretch_weight" ? authoredWidth$ : stretch$ ? 1 : 0,
        preferred_logical_width$: preferred$,
        min_logical_width$: minimum$,
        max_logical_width$: maxLogical$,
    }
}

export function resolveFormFieldWidth$(policy$: FormFieldWidthPolicy$, settings$: {
    readonly effective_form_scale_percent$: number
    readonly basis$?: FormWidthBasis$
    readonly buttons_count$?: number
    readonly buttons_css_pixels$?: number
}): FormFieldWidthStages$ {
    const buttonsCount$ = settings$.buttons_count$ ?? 0
    const buttonsPixels$ = settings$.buttons_css_pixels$ ?? 0
    if (!Number.isInteger(buttonsCount$) || buttonsCount$ < 0) throw new Error("Field button count must be a non-negative integer")
    if (!Number.isFinite(buttonsPixels$) || buttonsPixels$ < 0) throw new Error("Field button width must be finite and non-negative")
    const decorations$ = {scaled_css_pixels_at_100_percent$: 10, separator_css_pixels$: buttonsCount$ + 1}
    const convert$ = (logical$: number) => resolveFormWidth$(logical$, settings$.effective_form_scale_percent$,
        settings$.basis$ ?? {kind$: "standard_font"}, decorations$)!.outer_css_pixels$
    const textArea$ = convert$(policy$.preferred_logical_width$)
    return {
        ...policy$,
        text_area_css_pixels$: textArea$,
        preferred_outer_css_pixels$: textArea$ + buttonsPixels$,
        min_outer_css_pixels$: convert$(policy$.min_logical_width$) + buttonsPixels$,
        max_outer_css_pixels$: policy$.max_logical_width$ == null ? null : convert$(policy$.max_logical_width$) + buttonsPixels$,
        buttons_count$: buttonsCount$,
        buttons_css_pixels$: buttonsPixels$,
    }
}

export function formFieldParentAxis$(parent$: {readonly group$?: ui_enum_child_form_items_group} | undefined): FormFieldParentAxis$ {
    const group$ = parent$?.group$
    return group$ === ui_enum_child_form_items_group.horizontal$ ||
        group$ === ui_enum_child_form_items_group.always_horizontal$ ||
        group$ === ui_enum_child_form_items_group.horizontal_if_possible$ ? "horizontal" : "vertical"
}

export function formFieldAxisStyle$(width$: Pick<FormFieldWidthStages$, "stretch$" | "stretch_weight$" |
    "preferred_outer_css_pixels$" | "min_outer_css_pixels$" | "max_outer_css_pixels$">,
    parent_axis$: FormFieldParentAxis$): FormFieldAxisStyle$ {
    if (width$.stretch$ && parent_axis$ === "horizontal") return {
        width: width$.preferred_outer_css_pixels$,
        minWidth: width$.min_outer_css_pixels$,
        ...(width$.max_outer_css_pixels$ == null ? undefined : {maxWidth: width$.max_outer_css_pixels$}),
        flexGrow: width$.stretch_weight$,
        flexShrink: 1,
        flexBasis: width$.preferred_outer_css_pixels$,
    }
    return {
        width: width$.stretch$ ? "100%" : width$.preferred_outer_css_pixels$,
        minWidth: width$.min_outer_css_pixels$,
        ...(width$.max_outer_css_pixels$ == null ? undefined : {maxWidth: width$.max_outer_css_pixels$}),
        alignSelf: width$.stretch$ ? "stretch" : undefined,
        flexGrow: 0,
        flexShrink: 0,
        flexBasis: "auto",
    }
}
