import {useId, useLayoutEffect, useRef, useState} from "react"
import {safeMarkdownAddress} from "src/platform/ui/field/markdown-document"
import {ancestor, markdownFragment, readMarkdown, setRange} from "src/platform/ui/field/markdown-editing"
import styles from "src/platform/ui/field/markdown.module.css"

export function linkAt(editor: HTMLElement, range: Range): HTMLAnchorElement | undefined {
    let node = range.commonAncestorContainer
    if (node === range.startContainer && node === range.endContainer && range.endOffset === range.startOffset + 1 && node.nodeType === 1) {
        node = node.childNodes[range.startOffset]
    }
    const link = ancestor(node, editor, /^A$/)
    if (link instanceof HTMLAnchorElement) return link
}

export type LinkDraft = {range: Range, link?: HTMLAnchorElement}

export function applyLink(editor: HTMLElement, draft: LinkDraft, address: string, label: string) {
    if (!safeMarkdownAddress(address) || !editor.contains(draft.range.commonAncestorContainer)) return
    const doc = editor.ownerDocument, range = draft.range.cloneRange()
    const existing = draft.link && editor.contains(draft.link) ? draft.link : undefined
    if (existing) range.selectNode(existing)
    editor.focus({preventScroll: true})
    setRange(range)
    if (!existing && !range.collapsed && range.toString() === label) {
        doc.execCommand("createLink", false, address)
    } else {
        const anchor = doc.createElement("a")
        anchor.setAttribute("href", address)
        if (existing?.title) anchor.title = existing.title
        if (existing && existing.textContent === label) {
            // Native createLink drops the title on an existing anchor. Rebuild its
            // inline marks through the same Markdown parser used by the field.
            const inline = markdownFragment(doc, readMarkdown(existing)).firstElementChild
            if (inline) anchor.append(...inline.childNodes)
        }
        if (!anchor.hasChildNodes()) anchor.textContent = label || address
        doc.execCommand("insertHTML", false, anchor.outerHTML)
    }
}

export function MarkdownLinkDialog({draft, onApply, onCancel}: {
    draft: LinkDraft, onApply: (address: string, label: string) => void, onCancel: () => void,
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const titleId = useId(), errorId = useId()
    const [address, setAddress] = useState(draft.link?.getAttribute("href") ?? "")
    const [label, setLabel] = useState(draft.link?.textContent ?? draft.range.toString())
    const [invalid, setInvalid] = useState(false)
    useLayoutEffect(() => { dialog.current!.showModal() }, [])
    function cancel() { dialog.current!.close(); onCancel() }
    return <dialog className={styles.linkDialog} ref={dialog} aria-labelledby={titleId}
        onCancel={event => { event.preventDefault(); cancel() }}>
        <form onSubmit={event => {
            event.preventDefault()
            const href = address.trim()
            if (!safeMarkdownAddress(href)) { setInvalid(true); return }
            dialog.current!.close()
            onApply(href, label)
        }}>
            <strong id={titleId}>{draft.link ? "Edit link" : "Insert link"}</strong>
            <label>Address<input autoFocus type="text" inputMode="url" autoCapitalize="none" spellCheck={false}
                value={address} aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
                onChange={event => { setAddress(event.target.value); setInvalid(false) }}/></label>
            {invalid && <span id={errorId} role="alert">Enter a web address, a mailto address or a relative path.</span>}
            <label>Link text<input type="text" value={label} onChange={event => setLabel(event.target.value)}/></label>
            <div><button type="button" onClick={cancel}>Cancel</button><button type="submit">Apply</button></div>
        </form>
    </dialog>
}
