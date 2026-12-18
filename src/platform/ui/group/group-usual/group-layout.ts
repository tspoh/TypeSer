import {useLayoutEffect, useRef, type CSSProperties, type RefObject} from "react"
import {keyNames$} from "src/platform/core/key-names"
import {md_string, type Md_root, type Md_string} from "src/platform/metadata/metadata"
import {getAttributeByPath} from "src/platform/ui/form/form-data-path"
import {formFieldParentAxis$, formFieldWidthPolicy$, isMarkdownInput$} from "src/platform/ui/form/form-field-width"
import {resolveFormHeight$, type FormHeightRole$} from "src/platform/ui/form/form-height-units"
import {effectiveFormScalePercent$, formGeometryWidthCssPixels$} from "src/platform/ui/form/form-width-units"
import {type sys_ui_f_item, sys_ui_f_field_label, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_tree} from "src/platform/ui/model/ui-items"
import {sys_ui_pages_mode, ui_enum_child_form_items_width as childWidth, ui_enum_item_height_control_variant as heightMode, ui_enum_child_form_items_group as grouping, ui_enum_form_item_title_location as titleLocation,
    ui_enum_items_and_titles_align_variant as titlesAlign, ui_enum_form_item_spacing as spacing, ui_enum_item_horizontal_location as horizontal, ui_enum_item_vertical_align as vertical, ui_enum_through_align, ui_enum_usual_group_behavior as behavior} from "src/platform/ui/model/ui-enums"

export type LayoutAxis$ = "horizontal" | "vertical"
type RegisterCaption$ = (element$: HTMLElement) => () => void
export type GroupLayoutContext$ = {axis$: LayoutAxis$, crossAlign$?: CSSProperties["alignItems"], titles$?: titleLocation, captionAlign$?: "left" | "right", childWeights$?: ReadonlyMap<object, number>, registerCaption_$?: RegisterCaption$}
type LayoutItem$ = {
    readonly parent$?: unknown
    metadata_$?: Md_root, class_name$?: string, child_items_$?: readonly LayoutItem$[], visible$?: boolean | null,
    horizontal_stretch$?: boolean | null, vertical_stretch$?: boolean | null, width$?: number, height$?: number,
    auto_max_width$?: boolean | null, auto_max_height$?: boolean | null, max_width$?: number, max_height$?: number,
    height_control_variant$?: heightMode, font$?: {size$?: number, scale$?: number},
    child_items_width$?: childWidth,
    password_mode$?: boolean | null, list_choice_mode$?: boolean | null, extended_edit$?: boolean | null,
    behavior$?: behavior, collapsed$?: boolean | null,
    group$?: grouping, pages_mode$?: sys_ui_pages_mode, multi_line$?: boolean | null, height_in_table_rows$?: number,
    horizontal_align$?: horizontal, horizontal_align_in_group$?: horizontal,
    vertical_align$?: vertical, vertical_align_in_group$?: vertical,
    child_items_horizontal_align$?: horizontal, child_items_vertical_align$?: vertical,
    horizontal_spacing$?: number | spacing, vertical_spacing$?: number | spacing,
    child_items_title_location$?: titleLocation, through_align$?: ui_enum_through_align,
    items_and_titles_align$?: boolean | null | titlesAlign, united$?: boolean | null,
    readonly form$?: unknown, bound_path_$?(key$: string): readonly string[] | undefined,
    attributes$?: {data_path$?: {value_type$?: Md_root} | null},
}
function kind$(item$: LayoutItem$, type$: Md_root) {
    return item$.metadata_$ === type$ || item$.metadata_$?.prototype instanceof type$
}

export function groupAxis$(item$: LayoutItem$): LayoutAxis$ {
    const group$ = item$.group$
    if (formFieldParentAxis$(item$) === "horizontal") return "horizontal"
    if ((!group$ || group$ === grouping.auto$ || group$ === grouping.empty_value_$) && kind$(item$, sys_ui_f_group_usual)) {
        const children$ = item$.child_items_$?.filter(child$ => child$.visible$ !== false)
        if (children$?.length && children$.every(child$ => kind$(child$, sys_ui_f_field_input))) return "horizontal"
    }
    return "vertical"
}

export function layoutStretch$(item$: LayoutItem$, axis$: LayoutAxis$): boolean {
    if (item$.visible$ === false || item$.class_name$) return false
    const explicit$ = axis$ === "horizontal" ? item$.horizontal_stretch$ : item$.vertical_stretch$
    if (typeof explicit$ === "boolean") return explicit$
    if (kind$(item$, sys_ui_f_group_command_bar)) return axis$ === "horizontal" && !item$.width$
    if (kind$(item$, sys_ui_f_group_usual)) {
        if (item$.behavior$ === behavior.pop_up$ || item$.behavior$ === behavior.collapsible$ && item$.collapsed$) return false
    }
    if (kind$(item$, sys_ui_f_tree)) return true
    if (kind$(item$, sys_ui_f_field_input)) {
        // The group is laid out before its inputs render, including inputs added to an open form.
        const path$ = item$.bound_path_$?.(keyNames$.data_path$)
        const attribute$ = path$?.length && path$[0] !== keyNames$.row$
            ? getAttributeByPath(item$.form$, path$) : item$.attributes$?.data_path$
        const type$: Md_root | undefined = attribute$?.value_type$
        const string$ = type$ && (type$ === md_string || type$.prototype instanceof md_string) ? type$ as Md_string : undefined
        const markdown$ = isMarkdownInput$(string$, item$)
        if (axis$ === "horizontal") return formFieldWidthPolicy$(type$, item$, markdown$).stretch$
        return markdown$ || (item$.multi_line$ ?? string$?.multi_line$ === true)
    }
    if (kind$(item$, sys_ui_f_field_label) && axis$ === "horizontal") {
        return formFieldWidthPolicy$(item$.attributes$?.data_path$?.value_type$, item$).stretch$
    }
    if (kind$(item$, sys_ui_f_group_pages)) {
        if (item$.pages_mode$ === sys_ui_pages_mode.only_tabs$) return false
        if (item$.pages_mode$ === sys_ui_pages_mode.single_page$) {
            const page$ = item$.child_items_$?.find(child$ => child$.visible$ !== false && kind$(child$, sys_ui_f_group_page))
            return !!page$ && layoutStretch$(page$, axis$)
        }
        return item$.child_items_$?.some(child$ => kind$(child$, sys_ui_f_group_page) && layoutStretch$(child$, axis$)) ?? false
    }
    if (kind$(item$, sys_ui_f_group_usual) || kind$(item$, sys_ui_f_group_page))
        return item$.child_items_$?.some(child$ => layoutStretch$(child$, axis$)) ?? false
    return false
}
function horizontalAlign$(value$?: horizontal) {
    if (value$ === horizontal.left$) return "flex-start"
    if (value$ === horizontal.right$) return "flex-end"
    if (value$ === horizontal.center$) return "center"
}
function verticalAlign$(value$?: vertical) {
    if (value$ === vertical.top$) return "flex-start"
    if (value$ === vertical.bottom$) return "flex-end"
    if (value$ === vertical.center$) return "center"
}
/** An authored class owns the complete outer box. Internal chrome is sized by its renderer. */
export function resolveFormItemLayout$(item$: LayoutItem$, parent$: GroupLayoutContext$, scale$?: number, role$: FormHeightRole$ = "group"): CSSProperties | undefined {
    if (item$.class_name$) return undefined
    const row$ = parent$.axis$ === "horizontal"
    const x$ = layoutStretch$(item$, "horizontal"), y$ = layoutStretch$(item$, "vertical")
    const alignX$ = horizontalAlign$(item$.horizontal_align_in_group$)
    const alignY$ = verticalAlign$(item$.vertical_align_in_group$)
    const main$ = row$ ? x$ : y$, cross$ = row$ ? y$ : x$
    const mainAlign$ = !main$ && (row$ ? alignX$ : alignY$)
    const ratio$ = item$.font$?.size$ ? item$.font$.size$ / 10 : (item$.font$?.scale$ || 100) / 100
    const width$ = formGeometryWidthCssPixels$(item$.width$, scale$)
    const height$ = resolveFormHeight$(item$.height$, scale$, role$, ratio$)
    const maxWidth$ = formGeometryWidthCssPixels$(item$.max_width$, scale$)
    const maxHeight$ = resolveFormHeight$(item$.max_height$, scale$, role$, ratio$)
    // A managed column can wrap its text without widening a floating window.
    // A CSS layout or a content-sized group needs the text's intrinsic width
    // first, otherwise a whole row of links can collapse to just the flex gap.
    const wrapLabel$ = role$ === "label" && !row$ && !width$ && !alignX$ &&
        item$.horizontal_stretch$ !== false && !item$.attributes$?.data_path$
    const owner$ = item$.parent$ as LayoutItem$ | undefined
    const intrinsicLabel$ = wrapLabel$ && !!owner$ && (!!owner$.class_name$ ||
        kind$(owner$, sys_ui_f_group_usual) && !owner$.width$ && !layoutStretch$(owner$, "horizontal"))
    const limitWidth$ = item$.auto_max_width$ === false && (x$ || !width$) ? maxWidth$ : undefined
    return {
        flexGrow: main$ ? parent$.childWeights$?.get(item$) ?? ((row$ ? item$.width$ : item$.height$) || 1) : 0, flexShrink: main$ ? 1 : 0, flexBasis: "auto",
        alignSelf: cross$ ? "stretch" : (row$ ? alignY$ : alignX$) ?? parent$.crossAlign$ ?? "flex-start",
        ...(mainAlign$ === "flex-end" || mainAlign$ === "center" ? row$ ? {marginInlineStart: "auto"} : {marginBlockStart: "auto"} : {}),
        ...(mainAlign$ === "flex-start" || mainAlign$ === "center" ? row$ ? {marginInlineEnd: "auto"} : {marginBlockEnd: "auto"} : {}),
        width: !row$ && (x$ || wrapLabel$ && !intrinsicLabel$) ? "100%" : x$ ? undefined : width$,
        ...(wrapLabel$ ? {contain: intrinsicLabel$ ? undefined : "inline-size", overflowWrap: "anywhere", minWidth: 0} : undefined),
        height: y$ || item$.height_control_variant$ === heightMode.use_content_height$ ? undefined : height$,
        maxWidth: limitWidth$ ?? (intrinsicLabel$ ? "100%" : undefined),
        maxHeight: item$.auto_max_height$ === false && (y$ || !height$) ? maxHeight$ : undefined,
    }
}
export function formItemLayout$(item$: sys_ui_f_item, role$?: FormHeightRole$) {
    if (item$.class_name$) return undefined
    const owner$ = item$.parent$ as LayoutItem$ | undefined
    const parent$ = {axis$: owner$ ? groupAxis$(owner$) : "vertical" as const}
    return resolveFormItemLayout$(item$, parent$, item$.form$.Form$.scale$, role$)
}
export function groupItemStyle$(item$: LayoutItem$, parent$: GroupLayoutContext$, scale$?: number): CSSProperties {
    return resolveFormItemLayout$(item$, parent$, scale$) ?? {}
}
export function tabBodyStyle$(item$: LayoutItem$, scale$?: number): CSSProperties {
    const style$ = groupItemStyle$(item$, {axis$: "horizontal",
        crossAlign$: item$.vertical_stretch$ === false || (item$.height$ ?? 0) > 0 ? "flex-start" : "stretch"}, scale$)
    // The panel clips its single child. Let an auto-sized body shrink as well
    // as grow, keeping any wide controls inside the body's own scroll area.
    if (!item$.class_name$ && item$.horizontal_stretch$ == null && !item$.width$ && !style$.marginInlineStart && !style$.marginInlineEnd) {
        style$.flexGrow = 1
        style$.flexShrink = 1
    }
    return style$
}
export function fieldCaptionDirection$(location$: titleLocation): CSSProperties["flexDirection"] {
    if (location$ === titleLocation.left$) return "row"
    if (location$ === titleLocation.right$) return "row-reverse"
    if (location$ === titleLocation.bottom$) return "column-reverse"
    return "column"
}
export function itemTextAlign$(item$: LayoutItem$): CSSProperties["textAlign"] {
    const alignment$ = horizontalAlign$(item$.horizontal_align$)
    return alignment$ === "flex-start" ? "left" : alignment$ === "flex-end" ? "right" : alignment$
}
function gap$(value$: number | spacing | undefined, scale$?: number) {
    if (value$ === undefined || value$ === spacing.auto$ || value$ === spacing.empty_value_$) value$ = spacing.half$
    if (value$ === spacing.none$) return 0
    const units$ = value$ === spacing.half$ ? 5 : value$ === spacing.single$ ? 10 :
        value$ === spacing.one_and_half$ ? 15 : value$ === spacing.double$ ? 20 : undefined
    return units$ === undefined ? undefined : Math.round(units$ * effectiveFormScalePercent$(scale$) / 100)
}
export function groupContentStyle$(item$: LayoutItem$, axis$ = groupAxis$(item$), defaultAlign$: "stretch" | "flex-start" = "flex-start", scale$?: number): CSSProperties {
    const row$ = axis$ === "horizontal"
    const x$ = horizontalAlign$(item$.child_items_horizontal_align$), y$ = verticalAlign$(item$.child_items_vertical_align$)
    return {display: "flex", flexDirection: row$ ? "row" : "column", flexWrap: "nowrap",
        justifyContent: row$ ? x$ : y$, alignItems: (row$ ? y$ : x$) ?? defaultAlign$,
        columnGap: gap$(item$.horizontal_spacing$, scale$), rowGap: gap$(item$.vertical_spacing$, scale$)}
}

// Each alignment scope owns its mounted labels. Shared measurements also work across nested groups.
function captionScope$(): RegisterCaption$ {
    const labels$ = new Set<HTMLElement>()
    let pending$ = false
    const update$ = () => {
        if (pending$) return
        pending$ = true
        queueMicrotask(() => {
            pending$ = false
            let largest$ = 0
            for (const label$ of labels$) largest$ = Math.max(largest$, label$.getBoundingClientRect().width)
            const width$ = `${Math.ceil(largest$)}px`
            for (const label$ of labels$) {
                const style$ = label$.parentElement?.style
                if (style$ && style$.getPropertyValue("--form-caption-width") !== width$) style$.setProperty("--form-caption-width", width$)
            }
        })
    }
    let observer$: ResizeObserver | undefined
    return element$ => {
        labels$.add(element$)
        observer$ ??= new ResizeObserver(update$)
        observer$.observe(element$)
        update$()
        return () => {
            observer$!.unobserve(element$)
            labels$.delete(element$)
            element$.parentElement?.style.removeProperty("--form-caption-width")
            update$()
        }
    }
}

export function useGroupContext$(item$: LayoutItem$, parent$: GroupLayoutContext$): GroupLayoutContext$ {
    const scope$ = useRef<RegisterCaption$ | undefined>(undefined)
    const axis$ = groupAxis$(item$)
    const location$ = item$.child_items_title_location$
    const titles$ = location$ && location$ !== titleLocation.auto$ && location$ !== titleLocation.empty_value_$ ? location$ : parent$.titles$
    const through$ = item$.through_align$ !== ui_enum_through_align.dont_use$
    let registerCaption_$ = through$ ? parent$.registerCaption_$ : undefined
    const align$ = item$.items_and_titles_align$
    const shared$ = align$ === true || !!align$ && typeof align$ !== "boolean" && align$ !== titlesAlign.none$ && align$ !== titlesAlign.auto$ && align$ !== titlesAlign.empty_value_$
    if (axis$ === "vertical" && (shared$ || item$.united$ || item$.through_align$ === ui_enum_through_align.use$)) {
        registerCaption_$ ??= scope$.current ??= captionScope$()
    }
    const crossAlign$ = axis$ === "horizontal" ? verticalAlign$(item$.child_items_vertical_align$) : horizontalAlign$(item$.child_items_horizontal_align$)
    const itemsRight$ = align$ === titlesAlign.items_right_titles_left$ || align$ === titlesAlign.items_right_titles_right$
    const explicit$ = item$.child_items_width$
    let childWeights$: Map<object, number> | undefined
    if (axis$ === "horizontal" && explicit$ && explicit$ !== childWidth.auto$ && explicit$ !== childWidth.empty_value_$) {
        childWeights$ = new Map()
        const visible$ = item$.child_items_$?.filter(child$ => child$.visible$ !== false && !child$.class_name$) ?? []
        const first$ = explicit$ === childWidth.left_widest$ ? 3 : explicit$ === childWidth.left_wide$ ? 2 : 1
        const rest$ = explicit$ === childWidth.left_narrowest$ ? 3 : explicit$ === childWidth.left_narrow$ ? 2 : 1
        visible$.forEach((child$, index$) => childWeights$!.set(child$, index$ === 0 ? first$ : rest$))
    }
    const captionAlign$ = shared$ ? align$ === titlesAlign.items_left_titles_right$ || align$ === titlesAlign.items_right_titles_right$ ? "right" : "left" : parent$.captionAlign$
    return {axis$, childWeights$, captionAlign$, crossAlign$: crossAlign$ ?? (axis$ === "vertical" && itemsRight$ ? "flex-end" : undefined), titles$, registerCaption_$}
}

export function useGroupCaption$(ref$: RefObject<HTMLElement | null>, layout$: GroupLayoutContext$, aligned$: boolean, visible$: boolean) {
    useLayoutEffect(() => {
        if (visible$ && aligned$ && ref$.current) return (layout$.registerCaption_$ ?? captionScope$())(ref$.current)
    }, [layout$.registerCaption_$, ref$, aligned$, visible$])
}
