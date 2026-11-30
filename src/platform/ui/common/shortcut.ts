/** Metadata, menu captions and keyboard events share the same key names. */
export type Shortcut$ = {key$?: string, ctrl$?: boolean, alt$?: boolean, shift$?: boolean}
type KeyEvent$ = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">

function keyName$(key$: string) {
    switch (key$.toLowerCase()) {
        case "enter": return "Enter"
        case "tab": return "Tab"
        case "backspace": return "Backspace"
        case "pageup": return "PageUp"
        case "pagedown": return "PageDown"
        case "home": return "Home"
        case "end": return "End"
        case "arrowleft": return "ArrowLeft"
        case "arrowright": return "ArrowRight"
        case "arrowup": return "ArrowUp"
        case "arrowdown": return "ArrowDown"
        case "ins": case "insert": return "Insert"
        case "del": case "delete": return "Delete"
        case "esc": case "escape": return "Escape"
        case " ": case "space": return "Space"
        default: return key$.length === 1 || /^f\d+$/i.test(key$) ? key$.toUpperCase() : key$
    }
}

export function parseShortcut$(text$: string): Shortcut$ {
    const parts$ = text$.split("+").map(part$ => part$.trim().toLowerCase())
    return {key$: keyName$(parts$.pop()!), ctrl$: parts$.includes("ctrl") || parts$.includes("control"), alt$: parts$.includes("alt"), shift$: parts$.includes("shift")}
}

export function effectiveShortcut$(button$?: Shortcut$, command$?: Shortcut$) {
    return button$?.key$ ? button$ : command$?.key$ ? command$ : undefined
}

export function formatShortcut$(shortcut$?: Shortcut$, aria$ = false) {
    if (!shortcut$?.key$) return
    let key$ = keyName$(shortcut$.key$)
    if (!aria$ && key$ === "Insert") key$ = "Ins"
    if (!aria$ && key$ === "Delete") key$ = "Del"
    return [shortcut$.ctrl$ && (aria$ ? "Control" : "Ctrl"), shortcut$.alt$ && "Alt", shortcut$.shift$ && "Shift", key$].filter(Boolean).join("+")
}

export function shortcutTooltip$(label$: string | undefined, shortcut$?: Shortcut$) {
    const keys$ = formatShortcut$(shortcut$)
    return keys$ && label$ && !label$.endsWith(` (${keys$})`) ? `${label$} (${keys$})` : label$
}

export function matchesShortcut$(event$: KeyEvent$, shortcut$?: Shortcut$) {
    if (!shortcut$?.key$ || !!shortcut$.ctrl$ !== (event$.ctrlKey || event$.metaKey) ||
        !!shortcut$.alt$ !== event$.altKey || !!shortcut$.shift$ !== event$.shiftKey) return false
    const key$ = keyName$(shortcut$.key$)
    return keyName$(event$.key).toLowerCase() === key$.toLowerCase() ||
        !!shortcut$.ctrl$ && /^[A-Z]$/.test(key$) && !/^[a-z]$/i.test(event$.key) && event$.code === "Key" + key$
}

export function nativeTextKey$(target$: HTMLElement, event$: KeyEvent$) {
    if (!(target$.isContentEditable || target$ instanceof HTMLTextAreaElement || target$ instanceof HTMLSelectElement ||
        target$ instanceof HTMLInputElement && !["button", "checkbox", "radio", "submit", "reset"].includes(target$.type))) return false
    if (event$.altKey) return false
    if (event$.ctrlKey || event$.metaKey) return ["A", "C", "V", "X"].some(key$ => event$.key.toUpperCase() === key$ || event$.code === "Key" + key$)
    return event$.key.length === 1 || ["Delete", "Backspace", "Insert", "Enter"].includes(event$.key)
}
