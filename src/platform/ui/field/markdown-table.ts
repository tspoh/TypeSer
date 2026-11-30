import {ancestor, markdownFragment, setRange, tableMarkdown} from "src/platform/ui/field/markdown-editing"

export type TableAction = "insert" | "row-above" | "row-below" | "column-left" | "column-right" | "delete-row" | "delete-column" | "delete-table"

export function tableCell(editor: HTMLElement, range: Range): HTMLTableCellElement | undefined {
    const cell = ancestor(range.commonAncestorContainer, editor, /^(TD|TH)$/)
    if (cell instanceof HTMLTableCellElement) return cell
}

export function tableActionAllowed(action: TableAction, cell?: HTMLTableCellElement): boolean {
    if (action === "insert") return true
    if (!cell || !cell.isConnected) return false
    if (action === "row-above" || action === "delete-row") return cell.tagName === "TD"
    if (action === "delete-column") return (cell.parentElement as HTMLTableRowElement).cells.length > 1
    return true
}

export function editTable(editor: HTMLElement, range: Range, action: TableAction) {
    const doc = editor.ownerDocument
    const cell = tableCell(editor, range)
    if (!tableActionAllowed(action, cell)) return
    const existing = cell && ancestor(cell, editor, /^TABLE$/) as HTMLTableElement | undefined
    let row = 0, column = 0
    let source: string
    if (action === "insert") {
        range.collapse(false)
        // A pipe table is a block. Inserting inside one of these blocks would nest its markup.
        let block = ancestor(range.startContainer, editor, /^(TABLE|PRE|OL|UL)$/)
        while (block) {
            range.setStartAfter(block)
            range.collapse(true)
            block = ancestor(range.startContainer, editor, /^(TABLE|PRE|OL|UL)$/)
        }
        source = "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |"
    } else {
        if (!existing || !cell) return
        range.selectNode(existing)
        setRange(range)
        if (action === "delete-table") { doc.execCommand("delete"); return }
        const table = existing.cloneNode(true) as HTMLTableElement
        row = (cell.parentElement as HTMLTableRowElement).rowIndex
        column = cell.cellIndex
        const body = table.tBodies[0] ?? table.createTBody()
        switch (action) {
            case "row-above": case "row-below": {
                if (action === "row-below") row++
                const added = body.insertRow(row - 1)
                for (const header of table.rows[0].cells) added.insertCell().style.textAlign = header.style.textAlign
                break
            }
            case "column-left": case "column-right": {
                if (action === "column-right") column++
                for (const tr of table.rows) {
                    const added = doc.createElement(tr.rowIndex === 0 ? "th" : "td")
                    tr.insertBefore(added, tr.cells[column] ?? null)
                }
                break
            }
            case "delete-row":
                table.deleteRow(row)
                row = Math.min(row, table.rows.length - 1)
                break
            case "delete-column":
                for (const tr of table.rows) tr.deleteCell(column)
                column = Math.min(column, table.rows[0].cells.length - 1)
                break
        }
        source = tableMarkdown(table)
    }
    const before = new Set(editor.getElementsByTagName("table"))
    const template = doc.createElement("template")
    template.content.append(markdownFragment(doc, source))
    setRange(range)
    // Replace in one browser editing transaction so Undo also restores deleted cell contents.
    if (!doc.execCommand("insertHTML", false, template.innerHTML)) return
    const inserted = Array.from(editor.getElementsByTagName("table")).find(table => !before.has(table))
    const next = inserted?.rows[row]?.cells[column]
    if (next) {
        range.selectNodeContents(next)
        if (action !== "insert") range.collapse(true)
        setRange(range)
    }
}
