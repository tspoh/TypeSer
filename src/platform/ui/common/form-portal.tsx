import {type MouseEvent as ReactMouseEvent, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure";
import {registerNativeUiTarget$} from "src/platform/runtime/ui-intent";
import type {Md_form} from "src/platform/metadata/metadata";
import {ui_enum_form_window_open_lock_mode} from "src/platform/ui/model/ui-enums";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import type {FormWindowRect, RuntimeForm} from "src/platform/ui/form/runtime-form";
import {useFormTitle$} from "src/platform/ui/form/form-title-runtime";
import {mergeThemeClassNames$, useOverlayThemeScope$} from "src/platform/ui/common/overlay-theme-scope";
import styles from "src/platform/styles/runtime-form.module.css";

type PortalManager = RuntimeForm<any> & {
    parameters$: Sys_ui_form_parameters & {object_forms_fullscreen$?: boolean}
    activate_form$(form: RuntimeForm<Md_form>): void
}

type FormPortalProps = {
    form$: RuntimeForm<Md_form>
    manager$: PortalManager
    visible$: boolean
    zIndex$: number
    boundary$?: HTMLElement
}

export function clampFormWindow(
    {left$, top$, width$, height$}: FormWindowRect,
    boundary$: Pick<DOMRect, "left" | "top" | "width" | "height">,
    enforceMinimumSize$ = true,
): FormWindowRect {
    const areaWidth$ = Math.max(1, boundary$.width)
    const areaHeight$ = Math.max(1, boundary$.height)
    width$ = Math.min(Math.max(enforceMinimumSize$ ? 280 : 1, width$), areaWidth$)
    height$ = Math.min(Math.max(enforceMinimumSize$ ? 80 : 1, height$), areaHeight$)
    left$ = Math.min(Math.max(boundary$.left, left$), Math.max(boundary$.left, boundary$.left + areaWidth$ - width$))
    top$ = Math.min(Math.max(boundary$.top, top$), Math.max(boundary$.top, boundary$.top + areaHeight$ - height$))
    return {left$, top$, width$, height$}
}

export function visibleBoundaryRect$(element$?: HTMLElement): Pick<DOMRect, "left" | "top" | "width" | "height"> {
    const viewportWidth$ = Math.max(1, window.innerWidth)
    const viewportHeight$ = Math.max(1, window.innerHeight)
    if (!element$) return {left: 0, top: 0, width: viewportWidth$, height: viewportHeight$}
    const rect$ = element$.getBoundingClientRect()
    const left$ = Math.max(0, Math.min(viewportWidth$, rect$.left))
    const top$ = Math.max(0, Math.min(viewportHeight$, rect$.top))
    const right$ = Math.max(left$, Math.min(viewportWidth$, rect$.right))
    const bottom$ = Math.max(top$, Math.min(viewportHeight$, rect$.bottom))
    if (right$ - left$ < 1 || bottom$ - top$ < 1) {
        return {left: 0, top: 0, width: viewportWidth$, height: viewportHeight$}
    }
    return {left: left$, top: top$, width: right$ - left$, height: bottom$ - top$}
}

export function FormPortal({form$, manager$, visible$, zIndex$, boundary$}: FormPortalProps) {
    const parameters = form$.parameters$ as Sys_ui_form_parameters
    const fullscreen = manager$.parameters$.object_forms_fullscreen$ === true && parameters.main$ !== undefined && !form$.embedded_object_$
    const layout = form$.layout_states_$
    const maximizable$ = !fullscreen && form$.Form$.maximizable$ !== false
    const fillsArea$ = fullscreen || maximizable$ && layout.maximized$
    const title = useFormTitle$(form$)
    const close$ = () => form$.request_close_$(undefined, {confirm_choice_draft$: true})
    if (!layout.rect$) throw new Error(`Missing floating form rectangle: ${form$.metadata_$.name}`)
    const boundaryRect = visibleBoundaryRect$(!fullscreen ? boundary$ : undefined)
    const autoSize = !fillsArea$ && (!layout.rect$.width$ || !layout.rect$.height$)
    // Keep a four-pixel inset around maximized windows.
    const insetX$ = autoSize ? Math.min(4, Math.max(0, (boundaryRect.width - 1) / 2)) : 0
    const insetY$ = autoSize ? Math.min(4, Math.max(0, (boundaryRect.height - 1) / 2)) : 0
    const availableWidth$ = boundaryRect.width - 2 * insetX$
    const availableHeight$ = boundaryRect.height - 2 * insetY$
    const rect = fillsArea$ ? {left$: boundaryRect.left, top$: boundaryRect.top, width$: boundaryRect.width, height$: boundaryRect.height}
        : autoSize ? layout.rect$ : clampFormWindow(layout.rect$, boundaryRect, false)
    const offset$ = useRef({x$: layout.rect$.left$ - boundaryRect.left - boundaryRect.width / 2,
        y$: layout.rect$.top$ - boundaryRect.top - boundaryRect.height / 2})
    const anchorX$ = boundaryRect.left + boundaryRect.width / 2 + offset$.current.x$
    const anchorY$ = boundaryRect.top + boundaryRect.height / 2 + offset$.current.y$
    // Percentage translations use the window's actual border box, including all visible tab panels.
    const center$ = (start$: number, size$: number, anchor$: number) =>
        `clamp(${start$ - anchor$}px, -50%, calc(${start$ + size$ - anchor$}px - 100%))`
    const formClassName = form$.Form$.class_name$
    const formThemeClassName$ = useOverlayThemeScope$(form$.Form$.theme_class_name$)
    const [rectVersion$, setRectVersion$] = useState(0)
    useLayoutEffect(() => {
        if (visible$) form$.refresh_fill_check_balloon_$()
    }, [form$, visible$, rectVersion$])
    useLayoutEffect(() => {
        if (!visible$) return
        let previousArea$ = ""
        const refresh$ = () => {
            const area$ = visibleBoundaryRect$(!fullscreen ? boundary$ : undefined)
            const areaKey$ = `${area$.left}/${area$.top}/${area$.width}/${area$.height}`
            if (previousArea$ !== areaKey$) setRectVersion$(version$ => version$ + 1)
            previousArea$ = areaKey$
        }
        const observer$ = new ResizeObserver(refresh$)
        if (boundary$) observer$.observe(boundary$)
        window.addEventListener("resize", refresh$)
        window.addEventListener("scroll", refresh$, {passive: true})
        refresh$()
        return () => { observer$.disconnect(); window.removeEventListener("resize", refresh$); window.removeEventListener("scroll", refresh$) }
    }, [form$, boundary$, visible$, fullscreen])
    const restoreAuto$ = useRef(false)
    const dragEnd$ = useRef<() => void>(undefined)
    useLayoutEffect(() => () => dragEnd$.current?.(), [visible$])
    if (!visible$) return null

    const currentRect = () => {
        const elementRect = layout.element$?.getBoundingClientRect()
        if (!elementRect) return {...layout.rect$!}
        return {
            left$: elementRect.left,
            top$: elementRect.top,
            width$: elementRect.width,
            height$: elementRect.height,
        }
    }

    const updateRect = (next: FormWindowRect, enforceMinimumSize$ = true) => {
        Object.assign(layout.rect$!, clampFormWindow(next, visibleBoundaryRect$(!fullscreen ? boundary$ : undefined), enforceMinimumSize$))
        setRectVersion$(version$ => version$ + 1)
    }
    const toggleMaximized$ = () => {
        // Content such as stretched table columns may acquire a new intrinsic width while maximized.
        if (!layout.maximized$) restoreAuto$.current = autoSize
        if (layout.maximized$ && restoreAuto$.current) {
            layout.rect$!.width$ = 0
            layout.rect$!.height$ = 0
        }
        layout.maximized$ = !layout.maximized$
        setRectVersion$(version$ => version$ + 1)
    }
    const sizeAction$ = layout.maximized$ ? "Restore form size" : "Maximize form"
    const trackDrag = (move: (event: MouseEvent) => void) => {
        dragEnd$.current?.()
        const stop = () => {
            removeEventListener("mousemove", move)
            removeEventListener("mouseup", stop)
            dragEnd$.current = undefined
        }
        dragEnd$.current = stop
        addEventListener("mousemove", move)
        addEventListener("mouseup", stop)
    }
    const beginDrag = (event: ReactMouseEvent) => {
        event.preventDefault()
        const startX = event.clientX
        const startY = event.clientY
        const start = currentRect()
        const move = (moveEvent: MouseEvent) => updateRect({
            ...start,
            left$: start.left$ + moveEvent.clientX - startX,
            top$: start.top$ + moveEvent.clientY - startY,
        }, false)
        trackDrag(move)
    }
    const beginResize = (event: ReactMouseEvent) => {
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        const start = currentRect()
        const move = (moveEvent: MouseEvent) => updateRect({
            ...start,
            width$: Math.min(boundaryRect.left + boundaryRect.width - start.left$, start.width$ + moveEvent.clientX - startX),
            height$: Math.min(boundaryRect.top + boundaryRect.height - start.top$, start.height$ + moveEvent.clientY - startY),
        })
        trackDrag(move)
    }

    const zIndex = 1000 + zIndex$ * 2
    const owner = parameters.owner$ as RuntimeForm<any> | undefined
    const ownerElement$ = owner?.layout_states_$?.element$
    const measuredOwnerRect = ownerElement$ ? visibleBoundaryRect$(ownerElement$) : undefined
    const ownerRect = measuredOwnerRect?.width && measuredOwnerRect.height ? measuredOwnerRect : boundaryRect
    const lockMode = parameters.window_opening_mode$ ?? ui_enum_form_window_open_lock_mode.auto$
    const lockWholeInterface = lockMode === ui_enum_form_window_open_lock_mode.lock_whole_interface$
    const lockOwner = lockMode === ui_enum_form_window_open_lock_mode.lock_owner$
    return createPortal(<>
        {visible$ && (lockWholeInterface || lockOwner) && <div className={styles.formLock} style={lockWholeInterface ? {
            zIndex,
            left: boundaryRect.left,
            top: boundaryRect.top,
            width: boundaryRect.width,
            height: boundaryRect.height,
        } : {
            zIndex,
            left: ownerRect?.left ?? 0,
            top: ownerRect?.top ?? boundaryRect.top,
            width: ownerRect?.width ?? boundaryRect.width,
            height: ownerRect?.height ?? boundaryRect.height,
        }}/>}
        <section inert={layout.blocked$} tabIndex={-1} ref={form$.set_layout_element_$} className={mergeThemeClassNames$(styles.formWindow, formThemeClassName$, formClassName, fullscreen ? styles.fullWindow : "", fillsArea$ ? styles.maximizedWindow : "")} onMouseDownCapture={() => manager$.activate_form$(form$)} style={{
            zIndex: zIndex + 1,
            left: autoSize ? anchorX$ : rect.left$,
            top: autoSize ? anchorY$ : rect.top$,
            width: autoSize ? rect.width$ || (!formClassName && form$.Form$.width$ > 0 ? Math.min(availableWidth$, 48 + 10 * form$.Form$.width$) : undefined) : rect.width$,
            height: autoSize ? rect.height$ || (!formClassName && form$.Form$.height$ > 0 ? Math.min(availableHeight$, 79 + 16 * form$.Form$.height$) : undefined) : rect.height$,
            minHeight: autoSize && !formClassName ? Math.min(80, availableHeight$) : undefined,
            maxWidth: autoSize && formClassName ? undefined : availableWidth$,
            maxHeight: autoSize && formClassName ? undefined : availableHeight$,
            transform: autoSize ? `translate(${center$(boundaryRect.left + insetX$, availableWidth$, anchorX$)}, ${center$(boundaryRect.top + insetY$, availableHeight$, anchorY$)})` : undefined,
        }}>
            <header className={layout.active$ || lockOwner || lockWholeInterface ? `${styles.header} ${styles.activeHeader}` : styles.header}
                    onMouseDown={fillsArea$ ? undefined : beginDrag} onDoubleClick={maximizable$ ? toggleMaximized$ : undefined}>
                <strong title={title}>{title}</strong>
                <div className={styles.windowControls} onMouseDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
                    {maximizable$ && <button type="button" aria-label={sizeAction$} aria-pressed={!!layout.maximized$} title={sizeAction$}
                        onMouseDown={event => event.preventDefault()} onClick={toggleMaximized$}>
                        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor">
                            <path d={layout.maximized$ ? "M5.5 3.5h7v7h-2 M3.5 5.5h7v7h-7z" : "M3.5 3.5h9v9h-9z"}/>
                        </svg>
                    </button>}
                    {form$.Form$.show_close_button$ !== false && <button type="button" aria-label="Close form" title="Close form"
                        ref={button$ => {
                            if (button$) return registerNativeUiTarget$(button$, {
                                form$, close_form$: true,
                                current_$: () => button$.isConnected && !button$.disabled && form$.Form$.show_close_button$ !== false &&
                                    !!button$.getClientRects().length && uiElementExposed$(button$),
                                activate_$: close$,
                            })
                        }}
                        onPointerDown={event$ => {
                            if (form$.layout_states_$.active_item$?.choice_draft_$?.()) event$.preventDefault()
                        }}
                        onClick={() => void close$()}>×</button>}
                </div>
            </header>
            <div className={styles.body} data-form-content>{form$.jsx_$}</div>
            {!fillsArea$ && form$.Form$.resizable$ !== false && <div className={styles.resizeHandle} aria-hidden onMouseDown={beginResize}/>}
        </section>
    </>, document.body, String(form$.open_id_$))
}
