import type {ButtonHTMLAttributes, FocusEvent, KeyboardEvent, ReactNode, Ref, RefObject} from "react"
import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from "react"
import {flushSync} from "react-dom"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {UiMenuInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction"
import {Icon} from "@iconify/react/offline"
import chevronRight from "@iconify-icons/mdi/chevron-right"
import chevronDown from "@iconify-icons/mdi/chevron-down"
import bell from "@iconify-icons/bi/bell-fill"
import circle from "@iconify-icons/bi/info-circle"
import checkIcon from "@iconify-icons/mdi/check"
import accountCircle from "@iconify-icons/mdi/account-circle"
import {closeAllPortals$, DropDownPortal$} from "src/platform/ui/common/DropDownPortal"
import {Link$} from "src/platform/ui/common/Link"
import {ui_enum_button_representation} from "src/platform/ui/model/ui-enums"
import type {IconifyIcon} from "@iconify/types"
import styles from "src/platform/ui/common/buttons.module.css"
import {type Shortcut$, formatShortcut$, shortcutTooltip$} from "./shortcut"
import {belongsToMenu$, type MenuLevel$} from "src/platform/ui/common/menu-registration"

const Scope = createContext<MenuLevel$ | null>(null)
export function useInCorpMenu$() { return useContext(Scope) !== null }

/** Shared by dynamic lists and report cells. Each invocation owns its menu levels. */
export function ContextMenuPopup$({anchor$, point$, returnFocus$, close$, dismissOnAnchor$, label$, testId$, children}: {
    anchor$: HTMLElement
    point$?: {x: number; y: number}
    returnFocus$: HTMLElement | null
    close$: () => void
    dismissOnAnchor$?: boolean
    label$?: string
    testId$?: string
    children: ReactNode
}) {
    const anchorRef$ = useMemo(() => ({current: anchor$}), [anchor$])
    const focusRef$ = useMemo(() => ({current: returnFocus$}), [returnFocus$])
    const level$ = useMemo<MenuLevel$>(() => ({
        buttons$: new Set(), closers$: new Set(), menu$: {current: null}, parent$: null,
        dismissRegions$: dismissOnAnchor$ ? new Set() : undefined,
    }), [dismissOnAnchor$])
    return <DropDownPortal$ point$={point$} elementRef$={anchorRef$} returnFocusRef$={focusRef$}
        setClosed$={close$} level$={level$} registered_menu_ref$={level$.menu$} label$={label$} testId$={testId$}>
        <Scope.Provider value={level$}>{children}</Scope.Provider>
    </DropDownPortal$>
}

export type MenuVisualProps = {shortcut$?: Shortcut$, picture$?: IconifyIcon|string, checked$?: boolean, label$?: ReactNode, buttonRepresentation$?: ui_enum_button_representation, showInAllActionOnly$?: boolean, link$?: string, isDefault$?: boolean, tooltip$?: string, openOnFocus$?: boolean, closeAction$?: () => void, close_owner_$?: RuntimeForm<any>, portal_host$?: RefObject<HTMLElement | null>}

function useMenuButtonRef$(targetRef$: Ref<HTMLButtonElement> | undefined) {
    const level$ = useContext(Scope)
    const current$ = useRef<HTMLButtonElement | null>(null)
    return useCallback((element$: HTMLButtonElement | null) => {
        if (current$.current) level$?.buttons$.delete(current$.current)
        current$.current = element$
        if (element$) level$?.buttons$.add(element$)
        if (typeof targetRef$ === "function") targetRef$(element$)
        else if (targetRef$) targetRef$.current = element$
    }, [level$, targetRef$])
}

/** Raw menu consumers keep their markup while registering the exact occurrence. */
export function RegisteredMenuButton$({ref, onPointerMove, ...props$}: ButtonHTMLAttributes<HTMLButtonElement> & {ref?: Ref<HTMLButtonElement>}) {
    const ownRef$ = useRef<HTMLButtonElement | null>(null)
    const register$ = useMenuButtonRef$(ownRef$)
    const setRef$ = useCallback((element$: HTMLButtonElement | null) => {
        register$(element$)
        if (typeof ref === "function") ref(element$)
        else if (ref) ref.current = element$
    }, [register$, ref])
    useLayoutEffect(() => {
        const element$ = ownRef$.current
        if (!element$) return
        return registerNativeUiTarget$(element$, {
            current_$: () => ownRef$.current === element$ && element$.isConnected && !element$.disabled && !!element$.getClientRects().length && uiElementExposed$(element$),
            activate_$: signal$ => {if (signal$.aborted || element$.disabled) return false; element$.click(); return true},
        })
    }, [])
    return <button {...props$} ref={setRef$} onPointerMove={event$ => {
        if (!event$.currentTarget.disabled) event$.currentTarget.focus()
        onPointerMove?.(event$)
    }}/>
}

function CloseAction$({action$, owner$, buttonRef$}: {
    action$: () => void, owner$?: RuntimeForm<any>, buttonRef$: RefObject<HTMLButtonElement | null>
}) {
    const closeRef$ = useRef<HTMLSpanElement | null>(null)
    const actionRef$ = useRef(action$)
    actionRef$.current = action$
    // A dialog can be owned by the list but mounted under the workspace manager.
    const subscribe$ = useCallback((notify$: () => void) => {
        const removeOwner$ = owner$?.subscribe_child_forms_$(notify$)
        const removeManager$ = owner$?.layout_states_$.manager$?.subscribe_child_forms_$(notify$)
        return () => { removeOwner$?.(); removeManager$?.() }
    }, [owner$])
    const blocked$ = () => owner$?.layout_states_$.blocked$ === true
    const disabled$ = useSyncExternalStore(subscribe$, blocked$)
    useLayoutEffect(() => {
        const element$ = closeRef$.current
        if (!element$) return
        const current$ = () => closeRef$.current === element$ && element$.isConnected && !buttonRef$.current?.disabled &&
            !blocked$() && uiElementExposed$(element$)
        return registerNativeUiTarget$(element$, {
            form$: owner$, close_form$: !!owner$, current_$: current$,
            activate_$: signal$ => {
                if (signal$.aborted || !current$()) return false
                closeAllPortals$()
                actionRef$.current()
                return true
            },
        })
    }, [owner$, buttonRef$])
    return <span
        ref={closeRef$}
        className={styles.closeAction}
        aria-label="Close"
        aria-disabled={disabled$ || undefined}
        title={disabled$ ? "Close the open dialog first" : "Close"}
        onPointerDown={event$ => {
            event$.stopPropagation()
            if (disabled$ || blocked$() || owner$?.layout_states_$.active_item$?.choice_draft_$?.()) event$.preventDefault()
        }}
        onClick={event$ => {
            event$.stopPropagation()
            if (disabled$ || blocked$() || buttonRef$.current?.disabled) return
            closeAllPortals$()
            action$()
        }}
    >×</span>
}

export function useCorpSubMenu({showInAllActionOnly$, isDefault$, picture$, checked$, label$, buttonRepresentation$, link$, tooltip$, shortcut$, openOnFocus$, closeAction$, close_owner_$, portal_host$, ...props}: MenuVisualProps, children?: ReactNode, elementRef?: RefObject<HTMLButtonElement|null>, interactionRef$?: RefObject<UiMenuInteraction$ | null>) {
    const siblings = useContext(Scope)
    const [closed, setClosed] = useState(true)
    const [childClosers] = useState(() => new Set<(closed: boolean) => void>())
    const ownButtonRef = useRef<HTMLButtonElement|null>(null)
    const buttonRef = elementRef ?? ownButtonRef
    const returnFocusRef = useRef<HTMLElement|null>(null)
    const pointerFocusRef = useRef(false)
    const timer = useRef<number|null>(null)
    const menuRef$ = useRef<HTMLDivElement | null>(null)
    const childLevel$ = useRef<MenuLevel$>({closers$: childClosers, buttons$: new Set(), menu$: menuRef$, parent$: siblings})
    childLevel$.current.parent$ = siblings
    childLevel$.current.dismissRegions$ = siblings?.dismissRegions$
    childLevel$.current.portal_host$ = siblings?.portal_host$ ?? portal_host$
    const registerButton$ = useMenuButtonRef$(buttonRef)
    useLayoutEffect(() => {
        const element$ = buttonRef.current
        if (!children || !element$) return
        return registerNativeUiTarget$(element$, {
            current_$: () => buttonRef.current === element$ && element$.isConnected && !element$.disabled && !!element$.getClientRects().length && uiElementExposed$(element$),
            activate_$: signal$ => {if (signal$.aborted) return false; closeSiblings(); setClosed(false); return true},
        })
    }, [siblings, !!children])
    useLayoutEffect(() => {
        if (!interactionRef$) return
        const handle$: UiMenuInteraction$ = {
            get trigger$() { return buttonRef.current },
            get menu$() { return menuRef$.current },
            open$: !closed,
            // The registered action checks portal ownership on its next layout turn.
            open_$: () => flushSync(() => { closeSiblings(); setClosed(false) }),
            close_$: () => setClosed(true),
        }
        interactionRef$.current = handle$
        return () => { if (interactionRef$.current === handle$) interactionRef$.current = null }
    })
    useEffect(() => {
        if (!siblings) return
        siblings.closers$.add(setClosed)
        return () => { siblings.closers$.delete(setClosed) }
    }, [siblings])
    useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current) }, [])

    const closeSiblings = () => { for (const close of siblings?.closers$ ?? []) if (close !== setClosed) close(true) }
    const result: Record<string, unknown> = {...props}
    if (shortcut$?.key$) result["aria-keyshortcuts"] = formatShortcut$(shortcut$, true)
    result.ref = registerButton$
    const pointerMove$ = result.onPointerMove as ((event$: React.PointerEvent<HTMLButtonElement>) => void) | undefined
    result.onPointerMove = (event$: React.PointerEvent<HTMLButtonElement>) => {
        if (siblings && !event$.currentTarget.disabled) event$.currentTarget.focus()
        pointerMove$?.(event$)
    }
    result.tabIndex = siblings ? 0 : result.tabIndex ?? -1
    if (siblings && !result.role) {
        result.role = checked$ === undefined ? "menuitem" : "menuitemcheckbox"
        if (checked$ !== undefined) { result["aria-checked"] = checked$; delete result["aria-pressed"] }
    }
    let dropdown: ReactNode
    if (children) {
        result["aria-haspopup"] = "menu"
        result["aria-expanded"] = !closed
        result.onPointerDown = () => { pointerFocusRef.current = true }
        result.onKeyDown = (event$: KeyboardEvent<HTMLButtonElement>) => {
            if (event$.key !== (siblings ? "ArrowRight" : "ArrowDown")) return
            event$.preventDefault()
            event$.stopPropagation()
            closeSiblings()
            setClosed(false)
        }
        result.onClick = () => {
            pointerFocusRef.current = false
            closeSiblings()
            setClosed(value => siblings ? false : !value)
        }
        if (openOnFocus$) {
            const onFocus$ = result.onFocus as ((event$: FocusEvent<HTMLButtonElement>) => void) | undefined
            result.onFocus = (event$: FocusEvent<HTMLButtonElement>) => {
                onFocus$?.(event$)
                if (event$.relatedTarget instanceof HTMLElement && !belongsToMenu$(childLevel$.current, event$.relatedTarget)) {
                    returnFocusRef.current = event$.relatedTarget
                }
                if (!pointerFocusRef.current && event$.currentTarget.matches(":focus-visible") &&
                    !(event$.relatedTarget instanceof HTMLElement && belongsToMenu$(childLevel$.current, event$.relatedTarget))) {
                    closeSiblings()
                    setClosed(false)
                }
            }
        }
        if (!closed) {
            result["data-open"] = true
            dropdown = <DropDownPortal$ elementRef$={buttonRef} returnFocusRef$={returnFocusRef} setClosed$={setClosed} openSide$={!!siblings} registered_menu_ref$={menuRef$} level$={childLevel$.current}><Scope.Provider value={childLevel$.current}>{children}</Scope.Provider></DropDownPortal$>
        }
    }
    if (siblings && children) {
        result.onPointerEnter = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = window.setTimeout(() => { closeSiblings(); setClosed(false) }, 300) }
        result.onPointerLeave = () => { if (timer.current !== null) clearTimeout(timer.current) }
    }
    const filler = siblings ? <div/> : null
    const resolvedPicture = picture$ === "bell" ? bell : picture$ === "circle" ? circle : picture$
    const showIcon = !!resolvedPicture && (buttonRepresentation$ !== ui_enum_button_representation.text$ || !!siblings)
    const showText = !!siblings || buttonRepresentation$ === ui_enum_button_representation.text$ || buttonRepresentation$ === ui_enum_button_representation.picture_and_text$ || (!showIcon && buttonRepresentation$ !== ui_enum_button_representation.picture$)
    if (!showText && typeof label$ === "string" && !result["aria-label"]) result["aria-label"] = label$
    let icon = showIcon
        ? typeof resolvedPicture === "string" && /^(?:https?:\/\/|data:image\/|blob:|\/)/.test(resolvedPicture)
            ? <span className={styles.pictureImage} aria-hidden="true">
                <Icon icon={accountCircle}/>
                <img src={resolvedPicture} alt="" onError={event$ => { event$.currentTarget.hidden = true }}/>
            </span>
            : <Icon icon={resolvedPicture}/>
        : filler
    let label = showText ? (label$ || " ") : filler
    if (link$ && showIcon) icon = <Link$ to$={link$} tabIndex={-1}>{icon}</Link$>
    if (link$ && showText) label = <Link$ to$={link$} tabIndex={-1}>{label}</Link$>
    if (closeAction$) label = <span className={styles.closeLabel}>{label}</span>
    const tailContent$ = children ? <Icon icon={siblings ? chevronRight : chevronDown}/>
        : checked$ !== undefined ? <span className={styles.checkSlot} aria-hidden="true"><Icon icon={checkIcon} visibility={checked$ ? "visible" : "hidden"}/></span>
        : siblings ? <div/> : filler
    const closeAction = closeAction$ && <CloseAction$ action$={closeAction$} owner$={close_owner_$} buttonRef$={buttonRef}/>
    if (isDefault$) result["data-default-candidate"] = true
    if (closeAction$) result["data-close-action"] = true
    return {in_menu$: !!siblings, show$: !showInAllActionOnly$ || !!siblings, children$: <>{icon}{label}{siblings && <kbd className={styles.shortcut} aria-hidden="true">{formatShortcut$(shortcut$)}</kbd>}{tailContent$}{closeAction}</>, dropdown$: dropdown, buttonProps$: result, title: shortcutTooltip$(tooltip$ || ((!showText || shortcut$?.key$) && typeof label$ === "string" ? label$ : undefined), shortcut$)}
}
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure"
import {registerNativeUiTarget$} from "src/platform/runtime/ui-intent"
