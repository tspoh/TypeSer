import type {AnchorHTMLAttributes, MouseEvent, Ref} from "react"
import {useCallback, useLayoutEffect, useRef} from "react"
import {registerNativeUiTarget$} from "src/platform/runtime/ui-intent"
import {requestedUserFromUrl$, withNavigationContext$, withRequestedUser$} from "src/platform/auth/requested-user"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
    ref?: Ref<HTMLAnchorElement>
    to$: string
    label$?: string
    inherit_query$?: boolean
    onNavigate$?: (to$: string) => void
    closing_form_$?: () => RuntimeForm<any> | undefined
}

export function Link$({to$, label$, inherit_query$ = true, children, onClick, onNavigate$, closing_form_$, ref, ...props}: LinkProps) {
    const href$ = inherit_query$ ? withNavigationContext$(to$) : withRequestedUser$(to$)
    const ownRef$ = useRef<HTMLAnchorElement | null>(null)
    const setRef$ = useCallback((element$: HTMLAnchorElement | null) => {
        ownRef$.current = element$
        if (typeof ref === "function") ref(element$)
        else if (ref) ref.current = element$
    }, [ref])
    useLayoutEffect(() => {
        const element$ = ownRef$.current
        if (!element$) return
        return registerNativeUiTarget$(element$, {
            get form$() { return closing_form_$?.() },
            get close_form$() { return !!this.form$ },
            current_$: () => ownRef$.current === element$ && element$.isConnected && element$.getAttribute("href") === href$ && !!element$.getClientRects().length,
            activate_$: (signal$, gesture$) => {
                if (signal$.aborted) return false
                if (gesture$) element$.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true, ...gesture$}))
                else element$.click()
                return true
            },
        })
    }, [href$, closing_form_$])
    function onClick$(event$: MouseEvent<HTMLAnchorElement>) {
        onClick?.(event$)
        if (event$.defaultPrevented || event$.button !== 0 || event$.altKey || event$.ctrlKey || event$.metaKey || event$.shiftKey) return
        if (!to$.startsWith("/") || props.download !== undefined && props.download !== false || props.target && props.target !== "_self") return
        const url$ = new URL(href$, window.location.href)
        if (url$.origin !== window.location.origin || !onNavigate$) return
        if (requestedUserFromUrl$(url$) !== requestedUserFromUrl$()) return
        event$.preventDefault()
        onNavigate$(`${url$.pathname}${url$.search}${url$.hash}`)
    }

    return <a {...props} ref={setRef$} href={href$} onClick={onClick$}>{children || label$ || to$}</a>
}
