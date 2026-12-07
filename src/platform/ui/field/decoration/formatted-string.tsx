import type {MouseEvent as ReactMouseEvent} from "react"
import type {sys_ui_color, sys_ui_f_item} from "src/platform/ui/model/ui-items"
import {formItemFontStyle$, type FormItemFont$} from "src/platform/ui/form/form-item-font"
import {Link$} from "src/platform/ui/common/Link"

export type FormattedStringPart$ = {
    readonly text$: string
    readonly font$?: FormItemFont$
    readonly text_color$?: string | Pick<sys_ui_color, "r$" | "g$" | "b$">
    readonly back_color$?: string | Pick<sys_ui_color, "r$" | "g$" | "b$">
    readonly link$?: string
    readonly tooltip$?: string
    readonly onClick$?: (event$: MouseEvent, link$?: string) => void
}
export type FormattedString$ = readonly (string | FormattedStringPart$)[]
export type UrlProcessing$ = (event$: {item$: sys_ui_f_item, url$: string, standard_processing$: boolean}) => void
export function formattedString$(...parts$: FormattedString$): FormattedString$ { return parts$ }
export function formattedStringText$(parts$: FormattedString$) { return parts$.map(part$ => typeof part$ === "string" ? part$ : part$.text$).join("") }

function color$(value$: FormattedStringPart$["text_color$"]) {
    return typeof value$ === "object" ? "rgb(" + value$.r$ + " " + value$.g$ + " " + value$.b$ + ")" : value$
}

export function FormattedStringJSX({parts$, item$, onNavigate$, on_url_processing$}: {parts$: FormattedString$, item$?: sys_ui_f_item,
    onNavigate$?: (url$: string) => void, on_url_processing$?: UrlProcessing$}) {
    return <>{parts$.map((part$, index$) => {
        if (typeof part$ === "string") return <span key={index$}>{part$}</span>
        const {link$, onClick$} = part$
        const props$ = {title: part$.tooltip$, style: {...formItemFontStyle$(part$.font$), color: color$(part$.text_color$), backgroundColor: color$(part$.back_color$)}}
        function click$(event$: ReactMouseEvent) {
            onClick$?.(event$.nativeEvent, link$)
            if (link$ && item$) {
                const processing$ = {item$, url$: link$, standard_processing$: !event$.nativeEvent.defaultPrevented}
                on_url_processing$?.(processing$)
                if (!processing$.standard_processing$ || event$.nativeEvent.defaultPrevented) event$.preventDefault()
            }
        }
        if (link$) {
            const url$ = URL.parse(link$, window.location.href)
            if (url$ && ["http:", "https:", "mailto:", "tel:"].includes(url$.protocol)) {
                if (url$.origin === window.location.origin && onNavigate$) return <Link$ key={index$} {...props$} to$={url$.pathname + url$.search + url$.hash} onNavigate$={onNavigate$} onClick={click$}>{part$.text$}</Link$>
                return <a key={index$} {...props$} href={url$.href} onClick={click$}>{part$.text$}</a>
            }
        }
        return link$ || part$.onClick$ ? <button key={index$} {...props$} type="button" onClick={click$}>{part$.text$}</button> : <span key={index$} {...props$}>{part$.text$}</span>
    })}</>
}
