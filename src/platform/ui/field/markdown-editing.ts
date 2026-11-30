import {parseMarkdown, safeMarkdownAddress, type MarkdownNode} from "src/platform/ui/field/markdown-document"

/** Preserve the author's spelling for blocks that still serialize to their initial value. */
export type MarkdownOriginals = WeakMap<Element, {source: string, value: string}>

export function ancestor(node: Node, root: HTMLElement, tags: RegExp): HTMLElement | undefined {
    if (!root.contains(node)) return
    for (let element = node.nodeType === 1 ? node as HTMLElement : node.parentElement; element && element !== root; element = element.parentElement) {
        if (tags.test(element.tagName)) return element
    }
}

export function editorRange(editor: HTMLElement): Range | undefined {
    const selection = editor.ownerDocument.getSelection()
    if (!selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    if (editor.contains(range.commonAncestorContainer)) return range
}

export function setRange(range: Range) {
    const selection = range.startContainer.ownerDocument!.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
}

function editableNode(doc: Document, node: MarkdownNode): Node {
    if (typeof node === "string") return doc.createTextNode(node)
    const element = doc.createElement(node.tag)
    if (node.address) element.setAttribute("href", node.address)
    if (node.title) element.title = node.title
    if (node.start !== undefined) element.setAttribute("start", String(node.start))
    if (node.align) element.style.textAlign = node.align
    if (node.language) element.dataset.language = node.language
    for (const child of node.children) {
        if (child !== "") element.appendChild(editableNode(doc, child))
    }
    if (/^(p|li|th|td|pre|h[1-6])$/.test(node.tag) && !element.hasChildNodes()) element.appendChild(doc.createElement("br"))
    return element
}

export function markdownFragment(doc: Document, source: string, originals?: MarkdownOriginals): DocumentFragment {
    const fragment = doc.createDocumentFragment()
    for (const node of parseMarkdown(source, !!originals)) {
        const element = editableNode(doc, node)
        fragment.appendChild(element)
        if (originals && typeof node !== "string" && node.source !== undefined) {
            originals.set(element as Element, {source: node.source, value: blockMarkdown(element as HTMLElement)})
        }
    }
    return fragment
}

function escapeText(text: string): string {
    return text.replace(/\u00a0/g, " ").replace(/([\\`*[\]~])/g, "\\$1")
        .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
}

function escapeBlockStarts(text: string): string {
    return text.replace(/^( {0,3})(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|-{3,}(?=\s*$))/gm, "$1\\$2")
        .replace(/^( {0,3}\d{1,9})([.)])(?=\s)/gm, "$1\\$2")
}

function mark(text: string, delimiter: string): string {
    const core = text.trim()
    if (!core) return text
    const offset = text.indexOf(core)
    return text.slice(0, offset) + delimiter + core + delimiter + text.slice(offset + core.length)
}

function backticks(text: string, minimum: number): string {
    let length = minimum
    for (const run of text.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1)
    return "`".repeat(length)
}

function isBlock(node: Node): node is HTMLElement {
    return /^(DIV|P|SECTION|ARTICLE|MAIN|FIGURE|FIGCAPTION|H[1-6]|OL|UL|BLOCKQUOTE|PRE|HR|TABLE)$/.test(node.nodeName)
}

// Browsers split editable paragraphs and code lines with divs or brs. A final br
// supplies caret space in an empty line and does not itself represent another break.
function childrenText(parent: Node, read: (node: Node) => string): string {
    return Array.from(parent.childNodes, node => node.nodeName === "BR" && !node.nextSibling ? "" : read(node)).join("")
}

function literalText(node: Node): string {
    if (node.nodeType === 3) return node.textContent ?? ""
    if (node.nodeName === "BR") return "\n"
    return childrenText(node, child => (isBlock(child) && child.previousSibling ? "\n" : "") + literalText(child))
}

function endsWithFormatting(node: ChildNode | null): boolean {
    while (node instanceof HTMLElement) {
        if (/^(PRE|TABLE|H[1-6]|OL|UL|BLOCKQUOTE|HR|STRONG|B|EM|I|S|STRIKE|DEL|CODE|A)$/.test(node.tagName)) return true
        if (node.tagName === "SPAN" && (node.style.fontWeight === "bold" || Number(node.style.fontWeight) >= 600 ||
            node.style.fontStyle === "italic" || node.style.textDecorationLine.includes("line-through"))) return true
        node = node.lastChild
    }
    return false
}

/** Give the native caret a plain line it can reach by arrow, click or tap. */
export function syncWritingLine(editor: HTMLElement, editable: boolean) {
    const last = editor.lastChild
    if (last instanceof HTMLParagraphElement && last.hasAttribute("data-markdown-trailing")) {
        const empty = !last.textContent && !literalText(last)
        if (empty) {
            const needed = editable && (endsWithFormatting(last.previousSibling) || editorRange(editor)?.intersectsNode(last))
            if (!needed) { last.remove(); return }
        }
        const state = empty ? "empty" : "used"
        if (last.dataset.markdownTrailing !== state) last.dataset.markdownTrailing = state
    }
    if (editable && endsWithFormatting(last)) {
        const line = editor.ownerDocument.createElement("p")
        line.dataset.markdownTrailing = "empty"
        line.append(editor.ownerDocument.createElement("br"))
        editor.append(line)
    }
}

/** The first two Returns are native code newlines. On the third, remove those
 * newlines in one undoable edit and continue in a sibling paragraph. */
export function exitCodeOnEnter(editor: HTMLElement, event: InputEvent) {
    const caret = editorRange(editor)?.cloneRange()
    if (!caret?.collapsed) return
    const pre = ancestor(caret.startContainer, editor, /^PRE$/)
    if (!pre || !literalText(pre).endsWith("\n\n")) return
    const tail = caret.cloneRange()
    tail.selectNodeContents(pre)
    tail.setStart(caret.startContainer, caret.startOffset)
    if (literalText(tail.cloneContents())) return

    const selection = editor.ownerDocument.getSelection()!
    if (!selection.modify) return
    selection.modify("extend", "backward", "character")
    selection.modify("extend", "backward", "character")
    if (!pre.contains(selection.anchorNode) || !pre.contains(selection.focusNode) || selection.toString() !== "\n\n") {
        setRange(caret)
        return
    }
    // A final code block can also be the last item in a quote or a list.
    let block = pre
    while (!block.nextSibling && block.parentElement && block.parentElement !== editor) block = block.parentElement
    const next = (block.parentElement === editor ? block : pre).nextSibling
    const line = next instanceof HTMLParagraphElement && (!next.firstChild || next.childNodes.length === 1 && next.firstChild.nodeName === "BR") ? next : undefined
    const doc = editor.ownerDocument
    // Between existing blocks the new paragraph belongs to the same undo step as the removed newlines.
    const applied = line ? doc.execCommand("delete") : doc.execCommand("insertHTML", false, "<p><br></p>")
    if (!applied) { setRange(caret); return }
    event.preventDefault()
    const paragraph = line ?? pre.nextElementSibling
    if (paragraph instanceof HTMLParagraphElement) {
        caret.selectNodeContents(paragraph)
        caret.collapse(true)
        setRange(caret)
    }
}

function inlineMarkdown(node: Node): string {
    if (node.nodeType === 3) return escapeText(node.textContent ?? "")
    if (node.nodeType !== 1) return ""
    const element = node as HTMLElement
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|SVG|MATH)$/.test(element.tagName.toUpperCase())) return ""
    if (element.tagName === "BR") return "\n"
    if (element.tagName === "CODE") {
        const code = literalText(element).replace(/\n/g, " ")
        if (!code) return ""
        const fence = backticks(code, 1)
        const pad = /^`|`$/.test(code) || code.startsWith(" ") && code.endsWith(" ") && code.trim() ? " " : ""
        return fence + pad + code + pad + fence
    }
    const text = childrenText(element, inlineMarkdown)
    switch (element.tagName) {
        case "B": case "STRONG": return mark(text, "**")
        case "I": case "EM": return mark(text, "*")
        case "S": case "STRIKE": case "DEL": return mark(text, "~~")
        case "A": {
            const href = element.getAttribute("href")
            if (!href || !safeMarkdownAddress(href)) return text
            const title = element.title ? ' "' + element.title.replace(/"/g, "&quot;") + '"' : ""
            return "[" + text + "](" + href.replace(/[()]/g, "\\$&") + title + ")"
        }
        case "SPAN": {
            // Native editing can preserve active inline formatting on a span after a split.
            let result = element.hasAttribute("data-markdown-caret") ? text.replace("\u200b", "") : text
            if (element.style.fontWeight === "bold" || Number(element.style.fontWeight) >= 600) result = mark(result, "**")
            if (element.style.fontStyle === "italic") result = mark(result, "*")
            if (element.style.textDecorationLine.includes("line-through")) result = mark(result, "~~")
            return result
        }
        default: return text
    }
}

export function tableMarkdown(table: HTMLTableElement): string {
    const rows = Array.from(table.rows)
    if (!rows.length) return ""
    const row = (cells: string[]) => "| " + cells.join(" | ") + " |"
    const lines = rows.map(tr => row(Array.from(tr.cells, cell =>
        readMarkdown(cell).replace(/\n+/g, " ").replace(/\|/g, "\\|"))))
    const columns = Array.from(rows[0].cells, cell =>
        cell.style.textAlign === "center" ? ":---:" : cell.style.textAlign === "right" ? "---:" : "---")
    lines.splice(1, 0, row(columns))
    return lines.join("\n")
}

function blockMarkdown(element: HTMLElement): string {
    const tag = element.tagName
    if (tag === "HR") return "---"
    if (tag === "PRE") {
        const code = literalText(element)
        const fence = backticks(code, 3)
        return fence + (element.dataset.language ?? "") + "\n" + code + "\n" + fence
    }
    if (tag === "TABLE") return tableMarkdown(element as HTMLTableElement)
    if (tag === "UL" || tag === "OL") {
        let index = Number(element.getAttribute("start") ?? 1)
        return Array.from(element.children).filter(child => child.tagName === "LI").map(item => {
            const prefix = tag === "OL" ? index++ + ". " : "- "
            const indent = " ".repeat(prefix.length)
            return prefix + readMarkdown(item).replace(/\n/g, "\n" + indent)
        }).join("\n")
    }
    if (tag === "BLOCKQUOTE") return readMarkdown(element).split("\n").map(line => "> " + line).join("\n")
    if (/^H[1-6]$/.test(tag)) return "#".repeat(Number(tag[1])) + " " + childrenText(element, inlineMarkdown)
    return readMarkdown(element)
}

/** Read only the mounted editor's own content, including native inline text at its root. */
export function readMarkdown(parent: Node, originals?: MarkdownOriginals): string {
    const blocks: string[] = []
    let inline = ""
    for (const child of parent.childNodes) {
        if (isBlock(child)) {
            if (inline) blocks.push(escapeBlockStarts(inline))
            inline = ""
            const value = blockMarkdown(child)
            if (!value && child === parent.lastChild && child.tagName === "P" && child.hasAttribute("data-markdown-trailing")) continue
            const original = originals?.get(child)
            blocks.push(original?.value === value ? original.source : value)
        } else if (child.nodeName !== "BR" || child.nextSibling) {
            inline += inlineMarkdown(child)
        }
    }
    if (inline) blocks.push(escapeBlockStarts(inline))
    return blocks.join("\n\n")
}

/** A selection inside a text node also inherits the marks outside cloneContents(). */
export function copyMarkdown(editor: HTMLElement, range: Range): string {
    const fragment = range.cloneContents()
    let parent = range.commonAncestorContainer
    if (parent.nodeType !== 1) parent = parent.parentNode!
    for (; parent !== editor; parent = parent.parentNode!) {
        if (!/^(B|STRONG|I|EM|S|DEL|STRIKE|CODE|A|SPAN|PRE|UL|OL|TR|THEAD|TBODY|TABLE)$/.test(parent.nodeName)) break
        const wrapper = parent.cloneNode(false)
        wrapper.appendChild(fragment)
        fragment.appendChild(wrapper)
    }
    return readMarkdown(fragment)
}

export function clipboardMarkdown(doc: Document, data: DataTransfer): string {
    const markdown = data.getData("text/markdown")
    if (markdown) return markdown
    const plain = data.getData("text/plain")
    const html = data.getData("text/html")
    if (!html) return plain
    // The clipboard tree stays inert. Import only formatting that can be represented
    // by our Markdown writer, then build fresh editor nodes through the normal parser.
    const template = doc.createElement("template")
    template.innerHTML = html
    const walker = doc.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node as HTMLElement
        if (/^(B|STRONG|I|EM|S|STRIKE|DEL|A|CODE|PRE|H[1-6]|BLOCKQUOTE|OL|UL|TABLE|HR)$/.test(element.tagName) ||
            element.tagName === "SPAN" && (element.style.fontWeight === "bold" || Number(element.style.fontWeight) >= 600 ||
                element.style.fontStyle === "italic" || element.style.textDecorationLine.includes("line-through"))) {
            return readMarkdown(template.content) || plain
        }
    }
    return plain
}
