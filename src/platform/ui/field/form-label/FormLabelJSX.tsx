import {formItemFontStyle$} from "src/platform/ui/form/form-item-font"
import {FormattedStringJSX} from "src/platform/ui/field/decoration/formatted-string"
import styles from "src/platform/styles/ui-impl.module.css"
import {resolveFormHeight$} from "src/platform/ui/form/form-height-units"
import {resolveFormItemLayout$, itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import {ui_enum_form_item_title_location as location, ui_enum_item_vertical_align as va} from "src/platform/ui/model/ui-enums"
import {useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from "react";
import type {sys_ui_f_field_label} from "src/platform/ui/model/ui-items";
import type {RuntimeItem} from "src/platform/ui/form/runtime-form";
import {md_string, md_union, sys_string_mode, type Md_string, type Md_union} from "src/platform/metadata/metadata";
import {MarkdownText} from "src/platform/ui/field/MarkdownText";
import {formLabelWidthCssPixels$, type FormLabelWidthBranch$} from "src/platform/ui/form/form-width-units";
import {formFieldAxisStyle$, formFieldWidthPolicy$} from "src/platform/ui/form/form-field-width";
import alignmentStyles from "src/platform/styles/value-alignment.module.css";

export {formItemFontStyle$} from "src/platform/ui/form/form-item-font"

function canvasFont$(style$: CSSStyleDeclaration) {
    return style$.font || `${style$.fontStyle} ${style$.fontWeight} ${style$.fontSize} ${style$.fontFamily}`
}

export function effectiveFormItemFontContext$(element$: HTMLElement, referenceElement$ = element$.parentElement) {
    if (!referenceElement$) throw new Error("Form item reference element is required for custom width")
    const referenceStyle$ = getComputedStyle(referenceElement$)
    const effectiveStyle$ = getComputedStyle(element$)
    return {reference_font$: canvasFont$(referenceStyle$), effective_font$: canvasFont$(effectiveStyle$)}
}

export function tenWFontMetrics$(fontContext$: ReturnType<typeof effectiveFormItemFontContext$>) {
    const context$ = document.createElement("canvas").getContext("2d")
    if (!context$) throw new Error("Canvas 2D context is required for custom label width")
    context$.font = fontContext$.reference_font$
    const standard$ = context$.measureText("WWWWWWWWWW").width
    context$.font = fontContext$.effective_font$
    return {standard_ten_w_css_pixels$: standard$, effective_ten_w_css_pixels$: context$.measureText("WWWWWWWWWW").width}
}

export function FormLabelJSX({item$, form_scale$, font_context_version$}: {
    item$: sys_ui_f_field_label,
    form_scale$: number | undefined,
    font_context_version$: string | undefined,
}) {
    const runtime$ = item$ as sys_ui_f_field_label & RuntimeItem<any>
    const parent$ = useContext(runtime$.form$.group_layout_context_$)
    const parentAxis$ = parent$.axis$
    const renderCount$ = useRef(0)
    renderCount$.current++
    const descriptor$ = runtime$.attributes$?.data_path$
    const valueType$ = descriptor$?.value_type$
    const font$ = item$.font$
    const fontStyle$ = useMemo(() => formItemFontStyle$(font$), [
        font$?.name$, font$?.size$, font$?.scale$, font$?.bold$, font$?.italic$, font$?.underline$, font$?.strikeout$,
    ])
    const useCustomFontMetrics$ = !item$.class_name$ && descriptor$ !== undefined && fontStyle$ !== undefined
    const [fontMetrics$, setFontMetrics$] = useState<(ReturnType<typeof effectiveFormItemFontContext$> & ReturnType<typeof tenWFontMetrics$> & {measurement_count$: number})>()
    useLayoutEffect(() => {
        if (!useCustomFontMetrics$) {
            if (fontMetrics$ !== undefined) setFontMetrics$(undefined)
            return
        }
        const element$ = runtime$.elementRef$.current
        if (!element$) return
        const fontContext$ = effectiveFormItemFontContext$(element$)
        if (fontMetrics$?.reference_font$ === fontContext$.reference_font$
            && fontMetrics$.effective_font$ === fontContext$.effective_font$) return
        setFontMetrics$({...fontContext$, ...tenWFontMetrics$(fontContext$), measurement_count$: (fontMetrics$?.measurement_count$ ?? 0) + 1})
    }, [fontStyle$, fontMetrics$, font_context_version$, runtime$, useCustomFontMetrics$])
    if (item$.visible$ === false) return null
    const widthBasis$: FormLabelWidthBranch$ = descriptor$ === undefined
        ? {show_data$: false}
        : fontStyle$ === undefined
            ? {show_data$: true, use_standard_font_for_width_calculation$: true}
            : {show_data$: true, use_standard_font_for_width_calculation$: false, ...fontMetrics$!}
    const widthPolicy$ = !descriptor$ || item$.class_name$ ? undefined : formFieldWidthPolicy$(valueType$, {
        width$: item$.width$,
        horizontal_stretch$: item$.horizontal_stretch$,
        auto_max_width$: item$.auto_max_width$,
        max_width$: item$.max_width$,
    })
    const metricsReady$ = !useCustomFontMetrics$ || fontMetrics$ !== undefined
    const convertWidth$ = (logical$: number) => formLabelWidthCssPixels$(logical$, form_scale$, widthBasis$)
    const preferredWidth$ = metricsReady$ ? convertWidth$(widthPolicy$?.preferred_logical_width$ ?? item$.width$) : undefined
    const labelWidthStages$ = widthPolicy$ && preferredWidth$ !== undefined ? {
        stretch$: widthPolicy$.stretch$,
        stretch_weight$: widthPolicy$.stretch_weight$,
        preferred_outer_css_pixels$: preferredWidth$,
        min_outer_css_pixels$: convertWidth$(widthPolicy$.min_logical_width$)!,
        max_outer_css_pixels$: widthPolicy$.max_logical_width$ == null ? null : convertWidth$(widthPolicy$.max_logical_width$)!,
    } : undefined
    const labelStyle$: CSSProperties | undefined = item$.class_name$ ? undefined : {
        ...fontStyle$, ...resolveFormItemLayout$(item$, parent$, form_scale$, "label"),
        ...(labelWidthStages$ ? formFieldAxisStyle$(labelWidthStages$, parentAxis$) : undefined),
        textAlign: itemTextAlign$(item$),
        alignContent: item$.vertical_align$ === va.bottom$ ? "end" : item$.vertical_align$ === va.center$ ? "center" : undefined,
    }
    const value$ = item$.data_path$
    const type$ = valueType$?.prototype instanceof md_union && typeof value$ === "string"
        ? item$.type_restriction$ ?? (valueType$ as Md_union).type_string_$ : valueType$
    const markdown$ = descriptor$ === undefined ? item$.markdown$ === true :
        (type$ === md_string || type$?.prototype instanceof md_string) &&
        (item$.markdown$ ?? (type$ as Md_string).mode$ === sys_string_mode.markdown$)
    const formatted$ = item$.formatted_value$ ?? (Array.isArray(value$) && value$.every(part$ => typeof part$ === "string" || typeof part$?.text$ === "string") ? value$ : undefined)
    const masked$ = item$.password_mode$ && typeof value$ === "string" && !!value$
    const text$ = markdown$ && descriptor$ === undefined
        ? typeof value$ === "string" && value$ ? value$ : item$.title$
        : value$ === undefined ? item$.title$ : valueType$?.format_value_$(value$) ?? String(value$ ?? "")
    const location$ = item$.title_location$
    const hasCaption$ = !!descriptor$ && !!item$.title$ && !!location$ && location$ !== location.none$ && location$ !== location.auto$ && location$ !== location.empty_value_$
    const caption$ = hasCaption$ && <span style={item$.class_name$ ? undefined : {display: location$ === location.top$ || location$ === location.bottom$ ? "block" : undefined, minHeight: resolveFormHeight$(item$.title_height$, form_scale$)}}>{item$.title$}</span>
    const captionAfter$ = location$ === location.right$ || location$ === location.bottom$
    const Tag$ = markdown$ ? "div" : "span"
    return <Tag$ ref={runtime$.set_element_$} id={item$.html_id$ || undefined} data-negative={item$.mark_negatives$ && typeof value$ === "number" && value$ < 0 ? "1" : undefined} className={`${styles.formLabel} ${valueType$ ? alignmentStyles[valueType$.horizontal_align_value_$(value$)] : ""} ${item$.class_name$ || ""}`} style={labelStyle$}
                 data-render-count={__IS_DEV__ ? renderCount$.current : undefined}
                 data-width-mode={__IS_DEV__ ? widthPolicy$?.authored_mode$ : undefined}
                 data-width-logical={__IS_DEV__ ? widthPolicy$?.preferred_logical_width$ : undefined}
                 data-font-measurement-count={__IS_DEV__ ? fontMetrics$?.measurement_count$ : undefined}>
        {!captionAfter$ && caption$}{masked$ ? "••••••••" : formatted$ ? <FormattedStringJSX parts$={formatted$} item$={item$}/> : markdown$ ? <MarkdownText text={text$ ?? ""} form$={runtime$.form$}/> : text$}{captionAfter$ && caption$}
    </Tag$>
}
