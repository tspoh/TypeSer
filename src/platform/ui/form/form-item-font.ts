import type {CSSProperties} from "react"
import type {sys_ui_font} from "src/platform/ui/model/ui-items"

export type FormItemFont$ = Partial<Pick<sys_ui_font, "name$" | "size$" | "scale$" | "bold$" | "italic$" | "underline$" | "strikeout$">>

export function formItemFontStyle$(font$?: FormItemFont$): CSSProperties | undefined {
    if (!font$ || !font$.name$ && !font$.size$ && !font$.scale$ && !font$.bold$ && !font$.italic$ && !font$.underline$ && !font$.strikeout$) return
    return {
        ...(font$.name$ ? {fontFamily: font$.name$} : undefined),
        ...(font$.size$ ? {fontSize: `${font$.size$}pt`} : font$.scale$ ? {fontSize: `${font$.scale$}%`} : undefined),
        ...(font$.bold$ ? {fontWeight: "bold"} : undefined),
        ...(font$.italic$ ? {fontStyle: "italic"} : undefined),
        ...(font$.underline$ || font$.strikeout$ ? {textDecoration: `${font$.underline$ ? "underline" : ""} ${font$.strikeout$ ? "line-through" : ""}`.trim()} : undefined),
    }
}
