import type {CSSProperties, Dispatch, ReactNode, RefObject, SetStateAction} from "react"
import {useLayoutEffect, useRef} from "react"
import {createPortal} from "react-dom"
import styles from "src/platform/ui/common/buttons.module.css"
import {rootDiv} from "src/platform/auth/pre-helpers";
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import {matchesShortcut$, parseShortcut$} from "src/platform/ui/common/shortcut"
import {menuButtons$, type MenuLevel$} from "src/platform/ui/common/menu-registration"
import {mergeThemeClassNames$, useOverlayThemeScope$} from "src/platform/ui/common/overlay-theme-scope"

type Close = Dispatch<SetStateAction<boolean>>
const closeFns = new Set<Close>()

export function menuPortalOpen$() { return closeFns.size > 0 }

export function closeAllPortals$() {
    for (const close of closeFns) close(true)
}

type Props = {point$?: {x: number; y: number}, children: ReactNode, elementRef$: RefObject<HTMLElement|null>, returnFocusRef$: RefObject<HTMLElement|null>, setClosed$: Close, openSide$?: boolean, registered_menu_ref$?: RefObject<HTMLDivElement | null>, level$: MenuLevel$}

export function DropDownPortal$({point$, children, elementRef$, returnFocusRef$, setClosed$, openSide$ = false, registered_menu_ref$, level$}: Props) {
    const menuRef = useRef<HTMLDivElement|null>(null)
    const portalHost = level$.portal_host$?.current
    const overlayThemeClass$ = useOverlayThemeScope$()
    useLayoutEffect(() => {
        if (!registered_menu_ref$) return
        registered_menu_ref$.current = menuRef.current
        return () => { registered_menu_ref$.current = null }
    }, [registered_menu_ref$])
    useLayoutEffect(() => {
        const menu = menuRef.current
        if (!menu) return
        // Keep focus inside the host, but measure against the viewport even in a transformed form.
        if (portalHost) menu.showPopover?.()
        const viewport = window.visualViewport
        const fit = () => {
            const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0
            const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight
            menu.style.maxWidth = Math.max(0, width - 8) + "px"
            if (openSide$) menu.style.maxHeight = Math.max(0, height - 8) + "px"
            // Two adjacent menus may not fit on a phone. Allow them to overlap
            // just enough to keep every command inside the visual viewport.
            menu.style.translate = ""
            const rect = menu.getBoundingClientRect()
            const x = Math.max(left + 4, Math.min(rect.left, left + width - rect.width - 4)) - rect.left
            const y = Math.max(top + 4, Math.min(rect.top, top + height - rect.height - 4)) - rect.top
            if (x || y) menu.style.translate = x + "px " + y + "px"
        }
        fit()
        const sizes = new ResizeObserver(fit)
        sizes.observe(menu)
        viewport?.addEventListener("resize", fit)
        return () => { sizes.disconnect(); viewport?.removeEventListener("resize", fit) }
    }, [openSide$, portalHost])
    useLayoutEffect(() => {
        const anchor$ = elementRef$.current
        const closeHidden$ = () => {
            if (!anchor$ || !uiElementExposed$(anchor$)) setClosed$(true)
        }
        // A menu is portaled outside its tab. Close it when the owning panel is hidden.
        const visibility$ = new MutationObserver(closeHidden$)
        for (let owner$ = anchor$; owner$; owner$ = owner$.parentElement)
            visibility$.observe(owner$, {attributes: true, attributeFilter: ["inert", "hidden"]})
        closeHidden$()
        const closeOutside = (event: PointerEvent) => {
            const target = event.target
            if (!(target instanceof Node) || elementRef$.current?.contains(target) || menuRef.current?.contains(target)) return
            setClosed$(true)
        }
        document.addEventListener("pointerdown", closeOutside)
        const closeScrolled$ = (event$: Event) => {
            if (event$.target instanceof Node && (menuRef.current?.contains(event$.target) || level$.portal_host$?.current?.contains(event$.target))) return
            if (!point$ && anchor$ && event$.target instanceof Element && !event$.target.contains(anchor$)) return
            setClosed$(true)
        }
        const closeResized$ = () => setClosed$(true)
        window.addEventListener("resize", closeResized$)
        window.addEventListener("scroll", closeScrolled$, true)
        closeFns.add(setClosed$)
        const focusFrame$ = requestAnimationFrame(() => {
            if (!elementRef$.current?.isConnected || !uiElementExposed$(elementRef$.current) || level$.menu$.current !== menuRef.current) return
            const buttons$ = menuButtons$(level$)
            const defaultButton$ = buttons$.find(button$ => button$.dataset.defaultCandidate !== undefined)
            for (const button$ of buttons$) button$.toggleAttribute("data-default", button$ === defaultButton$)
            ;(defaultButton$ ?? buttons$[0])?.focus()
        })
        return () => {
            visibility$.disconnect()
            cancelAnimationFrame(focusFrame$)
            document.removeEventListener("pointerdown", closeOutside)
            window.removeEventListener("scroll", closeScrolled$, true)
            window.removeEventListener("resize", closeResized$)
            closeFns.delete(setClosed$)
        }
    }, [elementRef$, setClosed$, level$, point$])

    const navigate$ = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing) return
        const buttons$ = menuButtons$(level$)
        const match$ = buttons$.find(button$ => {
            const keys$ = button$.getAttribute("aria-keyshortcuts")
            return keys$ && matchesShortcut$(event, parseShortcut$(keys$))
        })
        if (match$ && event.key !== "Escape") {
            event.preventDefault()
            event.stopPropagation()
            if (elementRef$.current && uiElementExposed$(elementRef$.current)) match$.click()
            return
        }
        const current$ = Math.max(buttons$.indexOf(document.activeElement as HTMLButtonElement), 0)
        let next$: number | undefined
        if (event.key === "ArrowDown") next$ = (current$ + 1) % buttons$.length
        else if (event.key === "ArrowUp") next$ = (current$ + buttons$.length - 1) % buttons$.length
        else if (event.key === "Home") next$ = 0
        else if (event.key === "End") next$ = buttons$.length - 1
        else if (event.key === "Escape" || openSide$ && event.key === "ArrowLeft") {
            event.preventDefault()
            event.stopPropagation()
            setClosed$(true)
            const returnFocus$ = returnFocusRef$.current
            ;(returnFocus$?.isConnected ? returnFocus$ : elementRef$.current)?.focus()
            return
        }
        if (!buttons$.length) return
        if (next$ === undefined) return
        event.preventDefault()
        event.stopPropagation()
        buttons$[next$].focus()
    }

    const element = elementRef$.current
    if (!element) return null
    const {right, left, top, bottom, width} = point$ ? {left: point$.x, right: point$.x, top: point$.y, bottom: point$.y, width: 0} : element.getBoundingClientRect()
    const openRight = window.innerWidth - right >= left
    const openBottom = window.innerHeight - bottom >= top
    const style: CSSProperties = openSide$
        ? {top: top - 5, ...(openRight ? {left: right - 2} : {right: window.innerWidth - left - 2})}
        : {minWidth: width, ...(openBottom ? {top: bottom} : {bottom: window.innerHeight - top}), ...(openRight ? {left} : {right: window.innerWidth - right})}
    style.maxHeight = Math.max(32, (openBottom ? window.innerHeight - bottom : top) - 8)
    style.overflowY = "auto"
    return createPortal(<div ref={menuRef} popover={portalHost ? "manual" : undefined}
        className={mergeThemeClassNames$(styles.dropdownMenu, overlayThemeClass$)} style={style} role="menu"
        onKeyDown={navigate$} onPointerDown={event => event.stopPropagation()}>{children}</div>, portalHost ?? rootDiv)
}
