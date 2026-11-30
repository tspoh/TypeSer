import {useLayoutEffect, useRef, useState, type ReactNode, type RefObject} from "react"
import {uiElementVisibleRect$} from "src/platform/ui/contracts/ui-interaction"
import {editorRange, setRange} from "src/platform/ui/field/markdown-editing"
import styles from "src/platform/ui/field/markdown.module.css"

type SelectionTarget = {range: Range, touch: boolean, line?: number, keyboard?: boolean}

function wordAtPoint(editor: HTMLElement, x: number, y: number): Range | undefined {
    const doc = editor.ownerDocument
    const position = doc.caretPositionFromPoint?.(x, y)
    const caret = position ? undefined : doc.caretRangeFromPoint?.(x, y)
    const node = position?.offsetNode ?? caret?.startContainer
    const offset = position?.offset ?? caret?.startOffset
    if (node?.nodeType !== Node.TEXT_NODE || !editor.contains(node) || offset === undefined) return
    const words = new Intl.Segmenter(undefined, {granularity: "word"}).segment(node.textContent!)
    for (const index of [offset, offset - 1]) {
        const word = words.containing(index)
        if (!word?.isWordLike) continue
        const range = doc.createRange()
        range.setStart(node, word.index)
        range.setEnd(node, word.index + word.segment.length)
        if (Array.from(range.getClientRects()).some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) return range
    }
}

function positionToolbar(bar: HTMLElement, editor: HTMLElement, target: SelectionTarget) {
    const win = editor.ownerDocument.defaultView!
    const viewport = win.visualViewport
    const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0
    const width = viewport?.width ?? win.innerWidth, height = viewport?.height ?? win.innerHeight
    const rect = target.line === undefined ? target.range.getBoundingClientRect() :
        target.range.getClientRects()[target.line] ?? target.range.getBoundingClientRect()
    const field = uiElementVisibleRect$(editor)
    if (!field) { bar.style.visibility = "hidden"; return }
    const left = Math.max(rect.left, field.left, x), right = Math.min(rect.right, field.right, x + width)
    const top = Math.max(rect.top, field.top, y), bottom = Math.min(rect.bottom, field.bottom, y + height)
    if (right <= left || bottom <= top) { bar.style.visibility = "hidden"; return }
    bar.style.visibility = "visible"
    bar.style.maxWidth = Math.max(0, width - 16) + "px"
    bar.style.maxHeight = Math.max(0, height - 16) + "px"
    const box = bar.getBoundingClientRect(), gap = target.touch ? 24 : 8
    const above = top - y - 8, below = y + height - bottom - 8
    // Leave room below mobile selection handles and prefer the opposite side from the native callout.
    const belowSelection = target.touch ? below >= box.height + gap || below >= above :
        above < box.height + gap && below > above
    bar.style.left = Math.max(x + 8, Math.min((left + right - box.width) / 2, x + width - box.width - 8)) + "px"
    bar.style.top = Math.max(y + 8, Math.min(belowSelection ? bottom + gap : top - gap - box.height, y + height - box.height - 8)) + "px"
}

export function MarkdownSelectionToolbar({editorRef, children}: {
    editorRef: RefObject<HTMLDivElement | null>, children: (selection: Range, host: RefObject<HTMLDivElement | null>) => ReactNode,
}) {
    const barRef = useRef<HTMLDivElement>(null)
    const portal = useRef<HTMLDivElement>(null)
    const touch = useRef(false)
    const [target, setTarget] = useState<SelectionTarget>()

    useLayoutEffect(() => {
        const editor = editorRef.current!
        const doc = editor.ownerDocument, frame = editor.parentElement!
        const listeners = new AbortController()
        const options = {signal: listeners.signal}
        touch.current = doc.defaultView!.matchMedia("(pointer: coarse)").matches
        let press: {x: number, y: number, time: number} | undefined
        function selectionChanged() {
            if (barRef.current?.contains(doc.activeElement)) return
            const range = editorRange(editor)
            if (!range || range.collapsed) { setTarget(undefined); return }
            setTarget(current => {
                if (!touch.current && !current) return
                if (current && current.range.startContainer === range.startContainer && current.range.startOffset === range.startOffset &&
                    current.range.endContainer === range.endContainer && current.range.endOffset === range.endOffset) return current
                return {range: range.cloneRange(), touch: touch.current}
            })
        }
        function start() { doc.addEventListener("selectionchange", selectionChanged, options) }
        function stop() {
            press = undefined
            doc.removeEventListener("selectionchange", selectionChanged)
            setTarget(undefined)
        }
        function pointerDown(event: PointerEvent) {
            touch.current = event.pointerType === "touch" || event.pointerType === "pen"
            press = event.pointerType === "touch" && event.isPrimary ? {x: event.clientX, y: event.clientY, time: event.timeStamp} : undefined
            start()
        }
        function pointerMove(event: PointerEvent) {
            if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) press = undefined
        }
        function cancelPress() { press = undefined }
        function touchEnd(event: TouchEvent) {
            const held = press
            press = undefined
            if (!held || event.touches.length || !event.cancelable || event.timeStamp - held.time < 550) return
            const native = editorRange(editor)
            if (native && !native.collapsed) return
            // Some mobile browsers only place a caret on release. Leave native word
            // selection and handle dragging alone whenever the browser supplied them.
            const word = wordAtPoint(editor, held.x, held.y)
            if (!word) return
            event.preventDefault()
            editor.focus({preventScroll: true})
            setRange(word)
            selectionChanged()
        }
        function contextMenu(event: PointerEvent) {
            const range = editorRange(editor)
            if (!range || range.collapsed) return
            if (event.pointerType === "touch" || event.pointerType === "pen") touch.current = true
            if (touch.current) { selectionChanged(); return }
            if (event.shiftKey) { setTarget(undefined); return }
            const line = Array.from(range.getClientRects()).findIndex(rect => event.clientX >= rect.left && event.clientX <= rect.right &&
                event.clientY >= rect.top && event.clientY <= rect.bottom)
            if (line < 0 && (event.clientX || event.clientY)) return
            event.preventDefault()
            event.stopPropagation()
            start()
            setTarget({range: range.cloneRange(), touch: false, line: line < 0 ? undefined : line})
        }
        function menuKey(event: KeyboardEvent) {
            if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
            const range = editorRange(editor)
            if (!range || range.collapsed) return
            event.preventDefault()
            event.stopPropagation()
            touch.current = false
            setTarget({range: range.cloneRange(), touch: false, keyboard: true})
        }
        function focusOut(event: FocusEvent) {
            if (!barRef.current?.contains(event.relatedTarget as Node | null) && event.relatedTarget !== editor) stop()
        }
        editor.addEventListener("focus", start, options)
        editor.addEventListener("pointerdown", pointerDown, options)
        editor.addEventListener("pointermove", pointerMove, options)
        editor.addEventListener("pointercancel", cancelPress, options)
        editor.addEventListener("touchend", touchEnd, {...options, passive: false})
        editor.addEventListener("contextmenu", contextMenu, options)
        editor.addEventListener("keydown", menuKey, options)
        frame.addEventListener("focusout", focusOut, options)
        if (doc.activeElement === editor) start()
        return () => listeners.abort()
    }, [editorRef])

    useLayoutEffect(() => {
        const bar = barRef.current, editor = editorRef.current
        if (!bar || !editor || !target) return
        const doc = editor.ownerDocument, win = doc.defaultView!
        const listeners = new AbortController()
        const options = {signal: listeners.signal}, capture = {...options, capture: true}
        bar.showPopover?.()
        const place = () => positionToolbar(bar, editor, target)
        let frame: number | undefined
        const schedule = () => {
            if (frame === undefined) frame = win.requestAnimationFrame(() => { frame = undefined; place() })
        }
        place()
        if (target.keyboard) bar.getElementsByTagName("button")[0]?.focus({preventScroll: true})
        const outside = (event: PointerEvent) => {
            const node = event.target as Node
            if (!bar.contains(node) && !editor.contains(node)) { touch.current = false; setTarget(undefined) }
        }
        const escape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.isComposing) return
            if (portal.current?.contains(doc.activeElement)) return
            if (doc.activeElement !== editor && !bar.contains(doc.activeElement)) return
            event.preventDefault()
            event.stopPropagation()
            touch.current = false
            if (bar.contains(doc.activeElement)) {
                editor.focus({preventScroll: true})
                if (!target.range.collapsed && editor.contains(target.range.commonAncestorContainer)) setRange(target.range)
            }
            setTarget(undefined)
        }
        doc.addEventListener("pointerdown", outside, capture)
        doc.addEventListener("keydown", escape, capture)
        doc.addEventListener("scroll", schedule, capture)
        win.addEventListener("resize", schedule, options)
        win.visualViewport?.addEventListener("resize", schedule, options)
        win.visualViewport?.addEventListener("scroll", schedule, options)
        const sizes = new ResizeObserver(schedule)
        sizes.observe(editor)
        sizes.observe(bar)
        return () => {
            listeners.abort()
            sizes.disconnect()
            if (frame !== undefined) win.cancelAnimationFrame(frame)
        }
    }, [target, editorRef])

    return target && <div ref={barRef} popover="manual" role="toolbar" aria-label="Selection formatting"
        className={styles.selectionToolbar} onPointerDown={event => event.preventDefault()}
        onKeyDown={event => {
            if (portal.current?.contains(event.target as Node)) return
            const buttons = Array.from(event.currentTarget.getElementsByTagName("button")).filter(button => !button.disabled && uiElementVisibleRect$(button))
            const index = buttons.indexOf(event.target as HTMLButtonElement)
            if (index < 0) return
            let next: number
            switch (event.key) {
                case "ArrowRight": next = (index + 1) % buttons.length; break
                case "ArrowLeft": next = (index + buttons.length - 1) % buttons.length; break
                case "Home": next = 0; break
                case "End": next = buttons.length - 1; break
                default: return
            }
            event.preventDefault()
            event.stopPropagation()
            buttons[next].focus({preventScroll: true})
        }}>{children(target.range, portal)}<div ref={portal}/></div>
}
