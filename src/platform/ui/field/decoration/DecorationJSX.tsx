import {FormattedStringJSX, type FormattedString$, type UrlProcessing$} from "./formatted-string";
import type {sys_ui_f_decoration} from "src/platform/ui/model/ui-items";
import {Link$, type LinkProps} from "src/platform/ui/common/Link";

/** Runtime-only opt-in bridge to the owning manager's router. */
export type DecorationLinkProps$ = {
    onNavigate$?: LinkProps["onNavigate$"]
    target$?: LinkProps["target"]
    rel$?: LinkProps["rel"]
    download$?: string | boolean
}

type DecorationProps$ = Pick<Partial<sys_ui_f_decoration>,
    "visible$" | "title$" | "tooltip$" | "link$" | "onClick$"
> & DecorationLinkProps$ & {formatted_title$?: FormattedString$; item$?: sys_ui_f_decoration; on_url_processing$?: UrlProcessing$; style?: React.CSSProperties; className?: string; cover_ref_$?: (element$: HTMLElement | null) => void}

export function DecorationJSX({
    visible$,
    formatted_title$, item$, on_url_processing$,
    title$,
    tooltip$,
    link$,
    onClick$,
    onNavigate$,
    target$,
    rel$,
    download$,
    className,
    cover_ref_$,
    style,
}: DecorationProps$) {
    if (visible$ === false) return null
    if (formatted_title$) return <span ref={cover_ref_$} className={className} style={style} title={tooltip$}>
        <FormattedStringJSX parts$={formatted_title$} item$={item$} onNavigate$={onNavigate$} on_url_processing$={on_url_processing$}/>
    </span>
    if (link$ && onNavigate$) return <Link$
        ref={cover_ref_$}
        className={className} style={style}
        to$={link$}
        title={tooltip$}
        aria-disabled={false}
        onClick={onClick$}
        onNavigate$={onNavigate$}
        target={target$}
        rel={rel$}
        download={download$}
    >{title$}</Link$>
    if (link$ || onClick$) return <a
        ref={cover_ref_$}
        className={className} style={style}
        href={link$ || undefined}
        title={tooltip$}
        aria-disabled={!link$}
        onClick={onClick$}
        target={target$}
        rel={rel$}
        download={download$}
    >{title$}</a>
    return <span ref={cover_ref_$} className={className} style={style} title={tooltip$}>{title$}</span>
}
