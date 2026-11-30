import {useCallback, useLayoutEffect, useRef, useState, type ClipboardEvent, type HTMLAttributes, type KeyboardEvent, type RefObject} from "react"
import {parseMarkdown} from "src/platform/ui/field/markdown-document"
import {ancestor, clipboardMarkdown, copyMarkdown, editorRange, exitCodeOnEnter, markdownFragment, readMarkdown, setRange, syncWritingLine, type MarkdownOriginals} from "src/platform/ui/field/markdown-editing"
import {editTable, tableCell} from "src/platform/ui/field/markdown-table"
import {applyLink, linkAt, MarkdownLinkDialog, type LinkDraft} from "src/platform/ui/field/field-input/MarkdownLinkDialog"
import {MarkdownCommandBar} from "src/platform/ui/field/field-input/MarkdownCommandBar"
import {MarkdownSelectionToolbar} from "src/platform/ui/field/field-input/MarkdownSelectionToolbar"
import styles from "src/platform/ui/field/markdown.module.css"

type EditorProps = Pick<HTMLAttributes<HTMLElement>, "id" | "className" | "aria-labelledby" | "aria-invalid" | "aria-describedby" |
    "aria-controls" | "aria-expanded" | "onBlur" | "onKeyDown"> & {
    text$: string
    input_ref$: (element: HTMLDivElement | HTMLTextAreaElement | null) => void
    source_mode$: boolean
    on_source_mode$: (source: boolean) => void
    on_clear$?: () => void
    clear_disabled$?: boolean
    clear_ref$?: RefObject<HTMLButtonElement | null>
    on_change$: (value: string) => void
    on_composition$: (active: boolean) => void
    readOnly: boolean
    disabled: boolean
}

function restoreCaret(editor: HTMLElement, offset: number) {
    const doc = editor.ownerDocument
    const range = doc.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    const walker = doc.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const length = node.textContent!.length
        if (offset <= length) {
            range.setStart(node, offset)
            range.collapse(true)
            break
        }
        offset -= length
    }
    setRange(range)
}

// An empty span has no caret position in Blink/WebKit. Mark the spacer so it never
// enters the value, including when the browser restores it during native undo.
function caretSpan(doc: Document) {
    const span = doc.createElement("span")
    span.dataset.markdownCaret = ""
    span.textContent = "\u200b"
    return span
}

function insertMarkdown(editor: HTMLElement, source: string, endMark = false) {
    const doc = editor.ownerDocument
    const range = editorRange(editor)
    if (!range || !source) return
    const wholeEditor = !endMark && !range.collapsed && range.toString() === editor.textContent
    if (!wholeEditor && ancestor(range.startContainer, editor, /^(PRE|CODE)$/)) {
        doc.execCommand("insertText", false, source)
        return
    }
    const fragment = markdownFragment(doc, source)
    const first = fragment.firstElementChild
    if (wholeEditor && fragment.hasChildNodes()) {
        // Start and finish in neutral inline text so a full-document paste cannot
        // inherit the old first heading or list. Undo restores the original nodes.
        const start = caretSpan(doc), end = caretSpan(doc)
        editor.prepend(start)
        editor.append(end)
        range.setStart(start.firstChild!, 0)
        range.setEnd(end.firstChild!, 1)
        setRange(range)
    } else if (fragment.childNodes.length === 1 && first?.tagName === "P") {
        // A partial inline paste keeps the destination paragraph, heading or cell.
        if (!first.childElementCount) {
            doc.execCommand("insertText", false, first.textContent ?? "")
            return
        }
        first.replaceWith(...Array.from(first.childNodes))
        if (endMark) fragment.append(caretSpan(doc))
    }
    if (!fragment.hasChildNodes()) { doc.execCommand("insertText", false, source); return }
    const template = doc.createElement("template")
    template.content.append(fragment)
    // Only nodes built by the Markdown parser enter the undoable browser command.
    doc.execCommand("insertHTML", false, template.innerHTML)
}

/** Recognize a completed Markdown shortcut at a collapsed caret before inserting its last character. */
function applyShortcut(editor: HTMLElement, character: string, consume: () => void): boolean {
    if (![" ", "*", "_", "~", "`", ")", "\n"].includes(character)) return false
    const range = editorRange(editor)
    if (!range?.collapsed || range.startContainer.nodeType !== 3 || ancestor(range.startContainer, editor, /^(PRE|CODE)$/)) return false
    const node = range.startContainer, before = node.textContent!.slice(0, range.startOffset)
    const doc = editor.ownerDocument
    if (character === " " || character === "\n") {
        const fence = character === "\n" && /^(?:`{3,}|~{3,})([\w.+#-]*)$/.exec(before)
        if (character === "\n" ? !fence : !/^(#{1,6}|[-*+]|1[.)]|>)$/.test(before)) return false
        const block = ancestor(node, editor, /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|TD|TH)$/) ?? editor
        if (block.firstChild !== node || !/^(P|DIV)$/.test(block.tagName)) return false
        consume()
        range.setStart(node, 0)
        setRange(range)
        doc.execCommand("delete")
        if (fence) {
            doc.execCommand("formatBlock", false, "pre")
            const caret = editorRange(editor)
            const pre = caret && ancestor(caret.startContainer, editor, /^PRE$/)
            if (pre && fence[1]) pre.dataset.language = fence[1]
        } else if (before.startsWith("#")) doc.execCommand("formatBlock", false, "h" + before.length)
        else if (before === ">") doc.execCommand("formatBlock", false, "blockquote")
        else doc.execCommand(before.startsWith("1") ? "insertOrderedList" : "insertUnorderedList")
        return true
    }
    let token: string
    if (character === ")") {
        const start = before.lastIndexOf("[")
        if (start < 0 || before[start - 1] === "\\") return false
        token = before.slice(start) + character
        const [block] = parseMarkdown(token)
        if (typeof block !== "object" || !block.children.some(child => typeof child !== "string" && child.tag === "a") ||
            block.children.some(child => typeof child === "string" && child.length)) return false
    } else {
        const match = /(?:^|[\s(])((\*\*|__|~~|`|\*|_)(\S(?:[^\n]*?\S)?)\2)$/.exec(before + character)
        if (!match || match[3].startsWith(match[2][0]) || match[3].endsWith(match[2][0]) || match[3].includes(match[2])) return false
        token = match[1]
    }
    consume()
    range.setStart(node, range.endOffset - token.length + 1)
    setRange(range)
    insertMarkdown(editor, token, true)
    return true
}

export function MarkdownEditor({text$, input_ref$, on_change$, on_composition$, source_mode$, on_source_mode$, on_clear$, clear_disabled$, clear_ref$, readOnly, disabled,
    onBlur, onKeyDown, className, ...attributes}: EditorProps) {
    const editorRef = useRef<HTMLDivElement>(null)
    const sourceRef = useRef<HTMLTextAreaElement>(null)
    const host = useRef<HTMLDivElement>(null)
    const attach = useCallback((element: HTMLDivElement | HTMLTextAreaElement | null) => {
        editorRef.current = element instanceof HTMLDivElement ? element : null
        sourceRef.current = element instanceof HTMLTextAreaElement ? element : null
        input_ref$(element)
    }, [input_ref$])
    const originalBlocks = useRef<MarkdownOriginals>(new WeakMap())
    const lastText = useRef<string>(undefined)
    const composing = useRef(false)
    const savedSelection = useRef<Range>(undefined)
    const [pressed, setPressed] = useState<string[]>([])
    const [context, setContext] = useState<{cell?: HTMLTableCellElement, inLink: boolean, literal: boolean}>({inLink: false, literal: false})
    const [draft, setDraft] = useState<LinkDraft>()
    const switching = useRef(false)
    const editable = !disabled && !readOnly
    const source = source_mode$

    // The browser owns the descendants, caret and undo history between external value changes.
    // Run after each render because an edit hook can return the very same prop as before.
    useLayoutEffect(() => {
        const editor = editorRef.current
        if (!editor) { lastText.current = undefined; return }
        if (composing.current || lastText.current === text$) return
        const range = editorRange(editor)
        let offset: number | undefined
        if (range && editor === editor.ownerDocument.activeElement) {
            const prefix = range.cloneRange()
            prefix.selectNodeContents(editor)
            prefix.setEnd(range.endContainer, range.endOffset)
            offset = prefix.toString().length
        }
        editor.replaceChildren(markdownFragment(editor.ownerDocument, text$, originalBlocks.current))
        syncWritingLine(editor, editable)
        lastText.current = text$
        savedSelection.current = undefined
        setContext(current => current.cell || current.inLink || current.literal ? {inLink: false, literal: false} : current)
        setDraft(undefined)
        if (offset !== undefined) { restoreCaret(editor, offset); remember() }
    })

    useLayoutEffect(() => {
        if (!switching.current) return
        switching.current = false
        const input = source ? sourceRef.current : editorRef.current
        input?.focus({preventScroll: true})
    }, [source])

    useLayoutEffect(() => {
        const editor = editorRef.current
        if (!editor) return
        syncWritingLine(editor, editable)
        if (!editable) return
        function beforeInput(event: InputEvent) {
            if (!event.cancelable || event.isComposing || composing.current) return
            if (event.inputType === "insertParagraph") exitCodeOnEnter(editor!, event)
            else if (event.inputType === "insertText" && event.data) {
                applyShortcut(editor!, event.data, () => event.preventDefault())
            }
        }
        editor.addEventListener("beforeinput", beforeInput)
        return () => editor.removeEventListener("beforeinput", beforeInput)
    }, [editable, source])

    function remember() {
        const editor = editorRef.current!
        const range = editorRange(editor)
        if (!range) return
        savedSelection.current = range.cloneRange()
        const cell = tableCell(editor, range), inLink = !!linkAt(editor, range)
        const literal = !!ancestor(range.commonAncestorContainer, editor, /^(PRE|CODE)$/)
        setContext(current => current.cell === cell && current.inLink === inLink && current.literal === literal ? current : {cell, inLink, literal})
        const doc = editor.ownerDocument
        const next = ["bold", "italic", "strikeThrough", "insertUnorderedList", "insertOrderedList"]
            .filter(command => doc.queryCommandState(command))
        next.push(doc.queryCommandValue("formatBlock").toLowerCase())
        setPressed(current => current.join(" ") === next.join(" ") ? current : next)
    }

    function changed() {
        const editor = editorRef.current!
        if (!composing.current) syncWritingLine(editor, editable)
        const value = readMarkdown(editor, originalBlocks.current)
        if (value !== lastText.current) {
            lastText.current = value
            on_change$(value)
        }
        remember()
    }

    function activeRange(selection?: Range) {
        const editor = editorRef.current
        if (!editor || !editable || composing.current) return
        const range = selection ?? (editor.ownerDocument.activeElement === editor ? editorRange(editor) : undefined) ?? savedSelection.current
        editor.focus({preventScroll: true})
        if (range && editor.contains(range.commonAncestorContainer)) setRange(range.cloneRange())
        else if (!editorRange(editor)) restoreCaret(editor, 0)
        return editorRange(editor)?.cloneRange()
    }

    function format(command: string, block?: string, selection?: Range) {
        if (!activeRange(selection)) return
        const editor = editorRef.current!
        const doc = editor.ownerDocument
        const value = block && doc.queryCommandValue("formatBlock").toLowerCase() === block ? "p" : block
        doc.execCommand(command, false, value)
        remember()
    }

    function startLink(selection?: Range) {
        const range = activeRange(selection), editor = editorRef.current
        if (!range || !editor || ancestor(range.commonAncestorContainer, editor, /^(PRE|CODE)$/)) return
        setDraft({range, link: linkAt(editor, range)})
    }

    function closeLink() {
        setDraft(undefined)
        if (draft) activeRange(draft.range)
    }

    function keyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
        const mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase()
        if (editable && mod && !event.shiftKey && !event.altKey && (key === "b" || key === "i")) {
            event.preventDefault()
            event.stopPropagation()
            format(key === "b" ? "bold" : "italic")
        } else if (editable && mod && !event.shiftKey && !event.altKey && key === "k") {
            event.preventDefault()
            event.stopPropagation()
            startLink()
        } else if (key === "enter" && !mod) {
            // Native Enter splits the current paragraph/list item. Shift+Enter inserts a line break.
            event.stopPropagation()
            if (editable && !event.shiftKey && applyShortcut(event.currentTarget, "\n", () => event.preventDefault())) {
                changed()
            }
        } else onKeyDown?.(event)
    }

    function copy(event: ClipboardEvent<HTMLDivElement>) {
        const editor = event.currentTarget
        const range = editorRange(editor)
        if (!range || range.collapsed) return
        const markdown = copyMarkdown(editor, range)
        const template = editor.ownerDocument.createElement("template")
        template.content.append(markdownFragment(editor.ownerDocument, markdown))
        event.clipboardData.setData("text/plain", editor.ownerDocument.getSelection()!.toString())
        event.clipboardData.setData("text/markdown", markdown)
        event.clipboardData.setData("text/html", template.innerHTML)
        event.preventDefault()
        if (editable && event.type === "cut") editor.ownerDocument.execCommand("delete")
    }

    function commandBar(portal: RefObject<HTMLElement | null>, selection?: Range) {
        return <MarkdownCommandBar {...context} host={portal} pressed={pressed} editable={editable} source={source}
            format={(command, block) => format(command, block, selection)}
            editTable={action => {
                const range = activeRange(selection)
                if (range) { editTable(editorRef.current!, range, action); changed() }
            }}
            editLink={() => startLink(selection)}
            removeLink={() => {
                const range = activeRange(selection), editor = editorRef.current
                const link = range && editor && linkAt(editor, range)
                if (!range || !link) return
                range.selectNodeContents(link)
                setRange(range)
                link.ownerDocument.execCommand("unlink")
                changed()
            }}
            clearValue={on_clear$} clearDisabled={clear_disabled$} clearRef={selection ? undefined : clear_ref$}
            toggleSource={() => {
                if (composing.current) return
                switching.current = true
                on_source_mode$(!source)
            }}/>
    }

    return <div className={styles.editorFrame} onPointerDownCapture={event => {
        const editor = editorRef.current
        if (editor && editor.ownerDocument.activeElement === editor && !editor.contains(event.target as Node)) remember()
    }} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.(event)
    }}>
        {(editable || on_clear$) && commandBar(host)}
        {source ? <textarea {...attributes} ref={attach} value={text$} className={styles.sourceEditor + " " + (className ?? "")}
            readOnly={readOnly} disabled={disabled} spellCheck={false} rows={1} onChange={event => on_change$(event.target.value)}
            onCompositionStart={() => { composing.current = true; on_composition$(true) }}
            onCompositionEnd={() => { composing.current = false; on_composition$(false) }}
            onKeyDown={event => {
                if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) event.stopPropagation()
                else onKeyDown?.(event)
            }}/> : <div {...attributes} ref={attach} className={styles.markdown + " " + styles.editor + " " + (className ?? "")}
            role="textbox" aria-multiline="true" aria-readonly={readOnly || undefined} aria-disabled={disabled || undefined}
            aria-keyshortcuts="Control+B Meta+B Control+I Meta+I Control+K Meta+K Control+Enter Meta+Enter Shift+F10"
            tabIndex={disabled ? -1 : 0} contentEditable={editable} onInput={changed} onSelect={remember}
            onKeyDown={keyDown} onCopy={copy} onCut={copy}
            onCompositionStart={() => { composing.current = true; on_composition$(true) }}
            onCompositionEnd={() => { composing.current = false; on_composition$(false); changed() }}
            onPaste={event => {
                event.preventDefault()
                if (!editable) return
                const editor = event.currentTarget, range = editorRange(editor)
                const code = range && ancestor(range.startContainer, editor, /^(PRE|CODE)$/)
                const source = code ? event.clipboardData.getData("text/plain") : clipboardMarkdown(editor.ownerDocument, event.clipboardData)
                insertMarkdown(editor, source)
            }}
            onDrop={event => event.preventDefault()}
            onClick={event => {
                if (ancestor(event.target as Node, event.currentTarget, /^A$/)) event.preventDefault()
            }}/>}
        {editable && !source && <MarkdownSelectionToolbar editorRef={editorRef}>{(range, portal) => commandBar(portal, range)}</MarkdownSelectionToolbar>}
        <div ref={host}/>
        {editable && !source && draft && <MarkdownLinkDialog draft={draft} onCancel={closeLink} onApply={(address, label) => {
            const editor = editorRef.current
            if (!editor) return
            setDraft(undefined)
            applyLink(editor, draft, address, label)
            changed()
        }}/>}
    </div>
}
