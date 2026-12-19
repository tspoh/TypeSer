import {flushSync} from "react-dom"
import {createRoot} from "react-dom/client"
import {MarkdownEditor} from "src/platform/ui/field/field-input/MarkdownEditor"

function run() {
    const root = createRoot(document.getElementById("fixture")!)
    let editor: HTMLDivElement
    let value = "## Draft\n\n+ __bold__ text\n\n| Head |\n| ---: |\n| Cell |\n\n~~~ts\nconst n = 1\n~~~"
    let source = false
    const attach = (element: HTMLDivElement | HTMLTextAreaElement | null) => { if (element instanceof HTMLDivElement) editor = element }
    function render(readOnly = false) {
        root.render(<MarkdownEditor text$={value} input_ref$={attach} aria-labelledby="name"
            source_mode$={source} on_source_mode$={mode => { source = mode; render() }} on_clear$={readOnly ? undefined : () => { value = ""; render() }}
            on_change$={next => { value = next; render() }} on_composition$={() => {}} disabled={false} readOnly={readOnly}/>)
    }
    function expect(condition: boolean, message: string) {
        if (!condition) throw new Error(message)
    }
    function select(node: Node, start: number, end: number) {
        editor.focus()
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, end)
        const selection = document.getSelection()!
        selection.removeAllRanges()
        selection.addRange(range)
    }
    const type = (text: string) => flushSync(() => document.execCommand("insertText", false, text))
    function clipboard(type: "copy" | "paste", data: DataTransfer) {
        flushSync(() => editor.dispatchEvent(new ClipboardEvent(type, {bubbles: true, cancelable: true, clipboardData: data})))
    }
    function selectionBar() {
        return Array.from(editor.parentElement!.children).find(element => element.getAttribute("role") === "toolbar")
    }
    function selectionButton(title: string) {
        const button = Array.from(selectionBar()!.getElementsByTagName("button")).find(action => action.title === title)
        if (!button) throw new Error("Missing selection action " + title)
        return button
    }
    function contextMenu() {
        const rect = document.getSelection()!.getRangeAt(0).getBoundingClientRect()
        const event = new MouseEvent("contextmenu", {button: 2, clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true})
        flushSync(() => editor.dispatchEvent(event))
        return event
    }
    function pressKey(target: Element, key: string, shiftKey = false) {
        const event = new KeyboardEvent("keydown", {key, shiftKey, bubbles: true, cancelable: true})
        flushSync(() => target.dispatchEvent(event))
        return event
    }
    function action(owner: Element, name: string) {
        const button = Array.from(owner.getElementsByTagName("button")).find(b => b.title === name || b.textContent?.trim() === name)
        if (!button || button.disabled) throw new Error("Missing enabled command " + name)
        flushSync(() => button.dispatchEvent(new PointerEvent("pointerdown", {pointerType: "mouse", bubbles: true})))
        flushSync(() => button.click())
        return button
    }
    try {
        flushSync(() => render())
        expect(editor!.isContentEditable && editor!.firstElementChild?.tagName === "H2", "Missing editable heading")
        const initial = value
        const pre = editor!.getElementsByTagName("pre")[0]
        const writingLine = pre.nextElementSibling as HTMLParagraphElement
        expect(writingLine.tagName === "P" && writingLine.dataset.markdownTrailing === "empty" && value === initial,
            "A terminal code block must have a plain caret position outside the stored Markdown")
        select(writingLine, 0, 0)
        type("After the snippet")
        expect(value === initial + "\n\nAfter the snippet" && writingLine.textContent === "After the snippet" && !writingLine.childElementCount,
            "Typing on the trailing line must preserve the fenced block and start unformatted text")
        flushSync(() => document.execCommand("undo"))
        expect(value === initial, "Undoing the paragraph text must restore the exact original Markdown")
        select(pre.firstChild!, pre.textContent!.length, pre.textContent!.length)
        for (let i = 0; i < 2; i++) flushSync(() => document.execCommand("insertParagraph"))
        expect(pre.contains(document.getSelection()!.anchorNode), "Two Returns must keep the caret inside code")
        const thirdReturn = new InputEvent("beforeinput", {inputType: "insertParagraph", bubbles: true, cancelable: true})
        flushSync(() => editor!.dispatchEvent(thirdReturn))
        expect(thirdReturn.defaultPrevented && writingLine.contains(document.getSelection()!.anchorNode) && value === initial,
            "A third Return, including from a software keyboard, must consume the two blank code lines and move outside")
        type("Next paragraph")
        expect(value === initial + "\n\nNext paragraph", "Text after the third Return must serialize outside the original fence")
        flushSync(() => document.execCommand("undo"))
        expect(value === initial, "Undo must remove only the new text")
        select(writingLine, 0, 0)
        flushSync(() => document.execCommand("insertParagraph"))
        type("After a blank line")
        expect(value === initial + "\n\n\n\nAfter a blank line", "An intentionally empty paragraph must remain in the Markdown")
        value = "~~~ts\ncode\n~~~\n\nFollowing paragraph"
        flushSync(() => render())
        const middle = editor!.getElementsByTagName("pre")[0]
        select(middle.firstChild!, 4, 4)
        for (let i = 0; i < 2; i++) flushSync(() => document.execCommand("insertParagraph"))
        const withCodeNewlines = value
        flushSync(() => editor!.dispatchEvent(new InputEvent("beforeinput", {inputType: "insertParagraph", bubbles: true, cancelable: true})))
        type("Between")
        const withParagraph = value
        expect(value.endsWith("\n\nBetween\n\nFollowing paragraph"), "Exiting code must preserve the following paragraph")
        for (let i = 0; i < 2; i++) flushSync(() => document.execCommand("undo"))
        expect(value === withCodeNewlines, "Undo must remove the inserted paragraph and restore the code newlines")
        for (let i = 0; i < 2; i++) flushSync(() => document.execCommand("redo"))
        expect(value === withParagraph, "Redo must restore the plain paragraph and its text")
        value = initial
        flushSync(() => render())
        const cell = editor!.getElementsByTagName("td")[0].firstChild!
        select(cell, 0, 4)
        type("Edited")
        expect(value.includes("| Edited |") && value.includes("+ __bold__ text") && value.endsWith("~~~"),
            "Cell edits must preserve other blocks' source")
        const strong = editor!.getElementsByTagName("strong")[0]
        select(strong.firstChild!, 0, 4)
        type("word")
        expect(strong.textContent === "word" && value.includes("**word**"), "Edits inside a mark must keep its format")
        select(strong.firstChild!, 0, 4)
        const copied = new DataTransfer()
        clipboard("copy", copied)
        expect(copied.getData("text/markdown") === "**word**", "Copying styled text must retain the surrounding mark")
        select(editor!, 0, editor!.childNodes.length)
        const pasted = new DataTransfer()
        pasted.setData("text/plain", "## New\n\n> A **quote**.\n\n| A |\n| --- |\n| B |")
        clipboard("paste", pasted)
        expect(Array.from(editor!.children, node => node.tagName).join() === "H2,BLOCKQUOTE,TABLE,P" &&
            (editor!.lastElementChild as HTMLElement).dataset.markdownTrailing === "empty",
            "A full-field paste must replace the old block structure")
        expect(value === pasted.getData("text/plain"), "Pasted formatting must round-trip to Markdown")
        flushSync(() => document.execCommand("undo"))
        expect(value.includes("| Edited |") && value.includes("**word**") && !value.includes("\u200b"), "Paste must be undoable")
        select(editor!, 0, editor!.childNodes.length)
        const rich = new DataTransfer()
        rich.setData("text/plain", "Copied text")
        rich.setData("text/html", '<article><p><strong class="foreign">Copied</strong> text</p></article>')
        clipboard("paste", rich)
        expect(value === "**Copied** text" && !editor!.innerHTML.includes("foreign"), "Rich paste must import only supported formatting")
        value = "Start "
        flushSync(() => render())
        select(editor!.firstElementChild!.firstChild!, 6, 6)
        type("**bold*")
        const closeMark = new InputEvent("beforeinput", {inputType: "insertText", data: "*", bubbles: true, cancelable: true})
        flushSync(() => editor!.dispatchEvent(closeMark))
        type(" next")
        expect(closeMark.defaultPrevented && value === "Start **bold** next", "Typing after a closed mark must continue in plain text")
        value = "one two three"
        flushSync(() => render())
        const line = editor!.firstElementChild!
        select(line.firstChild!, 4, 4)
        editor!.dispatchEvent(new PointerEvent("pointerdown", {pointerType: "mouse", button: 2, bubbles: true}))
        expect(!contextMenu().defaultPrevented && !selectionBar(), "A caret must keep the native context menu")
        select(line.firstChild!, 4, 7)
        expect(contextMenu().defaultPrevented && !!selectionBar(), "Right-click must open formatting for selected text")
        flushSync(() => selectionButton("Bold").click())
        expect(value === "one **two** three" && document.getSelection()!.toString() === "two", "Bold must apply only to the selected word")
        expect(pressKey(editor!, "Escape").defaultPrevented && !selectionBar(), "Escape must dismiss formatting before the field handles it")
        pressKey(editor!, "F10", true)
        expect(document.activeElement === selectionButton("Bold"), "Shift+F10 must focus the toolbar")
        pressKey(document.activeElement!, "ArrowRight")
        expect(document.activeElement === selectionButton("Italic"), "Arrow keys must move between formatting actions")
        pressKey(document.activeElement!, "Escape")
        expect(document.activeElement === editor! && document.getSelection()!.toString() === "two", "Escape must restore keyboard focus and selection")
        editor!.dispatchEvent(new PointerEvent("pointerdown", {pointerType: "touch", isPrimary: true, bubbles: true}))
        select(line.firstChild!, 0, 3)
        flushSync(() => document.dispatchEvent(new Event("selectionchange")))
        expect(!!selectionBar(), "Touch selection must open formatting without a contextmenu event")
        expect(!contextMenu().defaultPrevented, "Touch formatting must allow the system selection menu")
        select(line.lastChild!, 1, 6)
        flushSync(() => document.dispatchEvent(new Event("selectionchange")))
        document.getSelection()!.collapseToEnd()
        flushSync(() => selectionButton("Italic").click())
        expect(value === "one **two** *three*", "Tapping an action must format the range adjusted with the handles")

        value = '+ __Untouched__\n\n| Task | Status |\n| --- | :---: |\n| A \\| B | [**Ready**](/review "Review status") |'
        flushSync(() => render())
        const frame = editor!.parentElement!
        // Floating forms center their content with a transform and clip overflow.
        frame.style.cssText = "margin-inline: 2rem; transform: translateY(1rem); overflow: hidden"
        const table = () => editor.getElementsByTagName("table")[0]
        const menu = () => Array.from(frame.getElementsByTagName("div")).filter(d => d.getAttribute("role") === "menu").at(-1)!
        function open(name: string) {
            const button = action(frame.firstElementChild!, name).getBoundingClientRect()
            const popup = menu().getBoundingClientRect()
            expect((Math.abs(popup.top - button.bottom) < 1 || Math.abs(popup.bottom - button.top) < 1) &&
                (Math.abs(popup.left - button.left) < 1 || Math.abs(popup.right - button.right) < 1),
                name + " must open against its button in a translated form")
            expect(menu().contains(document.elementFromPoint(popup.left + popup.width / 2, popup.bottom - 4)),
                name + " must remain reachable outside the form")
        }
        function pick(node: Node) {
            select(node, 0, 0)
            flushSync(() => document.dispatchEvent(new Event("selectionchange")))
        }
        pick(table().rows[1].cells[0].firstChild!)
        open("Open all actions")
        const item = action(menu(), "Table").getBoundingClientRect()
        const submenu = menu().getBoundingClientRect()
        expect(submenu.top < item.bottom && submenu.bottom > item.top &&
            menu().contains(document.elementFromPoint(submenu.left + submenu.width / 2, submenu.top + 8)),
            "The nested Table menu must open beside its row and accept clicks outside the form")
        action(menu(), "Insert column right")
        expect(table().rows[0].cells.length === 3 && value.includes("A \\| B") && value.startsWith("+ __Untouched__"),
            "Table commands must preserve escaped pipes and other blocks' original source")
        open("Table"); action(menu(), "Insert row below")
        type("Added")
        expect(table().rows.length === 3 && value.includes("Added") && table().rows[2].cells[2].style.textAlign === "center", "A new row must be editable and preserve alignment")
        open("Table"); action(menu(), "Delete row")
        expect(table().rows.length === 2, "Delete row must affect the current row")
        flushSync(() => document.execCommand("undo"))
        expect(table().rows.length === 3 && value.includes("Added"), "Undo must restore deleted table data")

        const linked = editor!.getElementsByTagName("a")[0]
        pick(linked.getElementsByTagName("strong")[0].firstChild!)
        open("Link"); action(menu(), "Edit link")
        const dialog = frame.getElementsByTagName("dialog")[0], address = dialog.getElementsByTagName("input")[0]
        expect(dialog.open && address.value === "/review", "Editing a link must open its existing address")
        address.select(); type("javascript:invalid"); action(dialog, "Apply")
        expect(dialog.open && address.getAttribute("aria-invalid") === "true", "Invalid link addresses must keep the dialog open")
        address.focus(); address.select(); type("/release"); action(dialog, "Apply")
        expect(value.includes('[**Ready**](/release "Review status")') || value.includes('**[Ready](/release "Review status")**'),
            "Changing an address must preserve the link title, text and formatting")
        pick(editor!.getElementsByTagName("a")[0].firstChild!)
        open("Link"); action(menu(), "Remove link")
        expect(!editor!.getElementsByTagName("a").length && value.includes("**Ready**"), "Removing a link must keep its formatted text")

        expect(!frame.textContent?.includes("Edit Markdown source"), "Source mode must only appear in All actions")
        const original = value
        open("Open all actions"); action(menu(), "Edit Markdown source")
        const raw = frame.getElementsByTagName("textarea")[0]
        expect(raw.value === original && document.activeElement === raw, "Switching to source must expose the exact draft in the focused field")
        raw.setSelectionRange(raw.value.length, raw.value.length)
        type("\n\n### From source")
        open("Open all actions"); action(menu(), "Visual editor")
        expect(editor!.getElementsByTagName("h3")[0]?.textContent === "From source" && value.startsWith("+ __Untouched__"),
            "Source edits must render on switching back and preserve untouched markup")
        open("Open all actions"); action(menu(), "Clear")
        expect(!value && !editor!.textContent, "The Clear menu action must clear the field value")
        value = "### External"
        flushSync(() => render(true))
        expect(!editor!.isContentEditable && editor!.firstElementChild?.tagName === "H3" && editor!.childElementCount === 1,
            "A read-only field must show the external content without the writing prompt")
        expect(editor!.parentElement!.getElementsByTagName("button").length === 0, "A read-only editor must not expose formatting actions")
        document.getElementById("result")!.textContent = "PASS formatted and source editing, typing after code, clipboard, undo, context and touch commands, tables, links, Clear, external updates and read-only mode"
    } finally {
        root.unmount()
    }
}

try { run() }
catch (error) {
    document.getElementById("result")!.textContent = String(error)
    throw error
}
