import type {HTMLAttributes, Ref} from "react";

export type PropsDiv = HTMLAttributes<HTMLDivElement> & {
    // c?: string
    hidden$?: unknown
    itemLabel$?: string
    ref?: Ref<HTMLDivElement>
}

export function Div({children, hidden$, itemLabel$, ...props}: PropsDiv) {
    if (hidden$) return null
    return <div {...props}>{children}</div>
}

export type PropsDialog = HTMLAttributes<HTMLDialogElement> & {
    c?: string
    ref?: Ref<HTMLDialogElement>
}

export function Dialog({children, c, className, ...props}: PropsDialog) {
    return <dialog {...props} className={c || className}>{children}</dialog>
}
