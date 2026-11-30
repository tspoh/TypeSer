export type MarkdownNode = string | MarkdownElement

export type MarkdownElement = {
    tag: string
    children: MarkdownNode[]
    address?: string
    title?: string
    language?: string
    start?: number
    align?: "left" | "center" | "right"
    /** The editor can retain the original spelling of untouched blocks. */
    source?: string
}

export function safeMarkdownAddress(address: string): boolean {
    if (!address || /[\s\\\u0000-\u001f\u007f]/u.test(address) || address.startsWith("//")) return false
    try { return ["http:", "https:", "mailto:"].includes(new URL(address, "https://markdown.invalid/").protocol) }
    catch { return false }
}

/** Keep unfinished delimiters as visible text while matching nested inline marks. */
function inline$(text: string, links = true): MarkdownNode[] {
    type Frame = {marker: string, children: MarkdownNode[]}
    const frames: Frame[] = [{marker: "", children: []}]
    const current = () => frames[frames.length - 1].children
    const tokens = /\\[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]|`+|\*+|_+|~~|\[/g
    const nextCodeRun = new Map<number, number>()
    if (text.includes("`")) {
        const lastRun = new Map<number, number>()
        for (const run of text.matchAll(/`+/g)) {
            const previous = lastRun.get(run[0].length)
            if (previous !== undefined) nextCodeRun.set(previous, run.index)
            lastRun.set(run[0].length, run.index)
        }
    }
    let offset = 0
    for (let match; (match = tokens.exec(text));) {
        const position = match.index, marker = match[0]
        if (position > offset) current().push(text.slice(offset, position))
        offset = tokens.lastIndex
        if (marker[0] === "\\") {
            current().push(marker.slice(1))
        } else if (marker[0] === "`") {
            const end = nextCodeRun.get(position)
            if (end === undefined) { current().push(marker); continue }
            let code = text.slice(offset, end).replace(/\n/g, " ")
            if (code.startsWith(" ") && code.endsWith(" ") && code.trim()) code = code.slice(1, -1)
            current().push({tag: "code", children: [code]})
            offset = tokens.lastIndex = end + marker.length
        } else if (marker === "[") {
            const link = links && /^\[((?:\\.|[^\\\[\]\n])*)\]\((<[^<>\n]+>|(?:\\.|[^\s()\\]|\([^\s()]*\))+)(?:[ \t]+"([^"\n]*)")?\)/.exec(text.slice(position))
            if (!link) { current().push(marker); continue }
            const address = link[2].replace(/^<|>$/g, "").replace(/\\([\\()])/g, "$1")
            const children = inline$(link[1], false)
            if (safeMarkdownAddress(address)) current().push({tag: "a", address, title: link[3], children})
            else current().push(...children)
            offset = tokens.lastIndex = position + link[0].length
        } else {
            const before = text[position - 1] || " ", after = text[offset] || " "
            const wordInterior = marker[0] === "_" && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after)
            let count = marker.length
            while (count && !wordInterior && !/\s/.test(before) && frames.length > 1) {
                const top = frames[frames.length - 1]
                if (top.marker[0] !== marker[0] || top.marker.length > count) break
                frames.pop()
                const tag = top.marker === "~~" ? "del" : top.marker.length === 2 ? "strong" : "em"
                current().push({tag, children: top.children})
                count -= top.marker.length
            }
            while (count && !wordInterior && !/\s/.test(after) && frames.length < 32) {
                const opening = marker.slice(0, Math.min(2, count))
                frames.push({marker: opening, children: []})
                count -= opening.length
            }
            if (count) current().push(marker.slice(0, count))
        }
    }
    if (offset < text.length) current().push(text.slice(offset))
    while (frames.length > 1) {
        const unmatched = frames.pop()!
        current().push(unmatched.marker, ...unmatched.children)
    }
    return current()
}

function tableCells$(line: string) {
    const cells: string[] = []
    let cell = "", ticks = 0
    const source = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
    for (let i = 0; i < source.length; i++) {
        const char = source[i]
        if (char === "\\" && source[i + 1] === "|") { cell += "|"; i++; continue }
        if (char === "`") {
            let end = i + 1
            while (source[end] === "`") end++
            if (!ticks || ticks === end - i) ticks = ticks ? 0 : end - i
            cell += source.slice(i, end)
            i = end - 1
        } else if (char === "|" && !ticks) {
            cells.push(cell.trim())
            cell = ""
        } else cell += char
    }
    cells.push(cell.trim())
    return cells
}

function blocks$(lines: string[], depth: number, keepSource: boolean): MarkdownNode[] {
    if (depth >= 24) return [lines.join("\n")]
    const result: MarkdownNode[] = []
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/
    const quote = /^ {0,3}> ?/
    const rule = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
    const list = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+)(.*)$/
    const blockStart = (line: string) => heading.test(line) || fence.test(line) || quote.test(line) || rule.test(line) || list.test(line)
    function tableAt(i: number) {
        if (!lines[i]?.includes("|") || !lines[i + 1]?.includes("-")) return
        const columns = tableCells$(lines[i + 1])
        if (columns.every(cell => /^:?-{3,}:?$/.test(cell)) && tableCells$(lines[i]).length === columns.length) return columns
    }
    let i = 0
    while (i < lines.length) {
        const start = i, line = lines[i++]
        if (!line.trim()) continue
        function add(node: MarkdownElement) {
            if (keepSource) node.source = lines.slice(start, i).join("\n")
            result.push(node)
        }
        const fenced = fence.exec(line)
        if (fenced) {
            const body: string[] = []
            const closing = new RegExp("^ {0,3}" + fenced[1][0] + "{" + fenced[1].length + ",}[ \\t]*$")
            while (i < lines.length && !closing.test(lines[i])) body.push(lines[i++])
            if (i < lines.length) i++
            add({tag: "pre", language: fenced[2].trim(), children: [body.join("\n")]})
            continue
        }
        const title = heading.exec(line)
        if (title) {
            add({tag: "h" + title[1].length, children: inline$(title[2].replace(/\s+#+\s*$/, ""))})
            continue
        }
        if (rule.test(line)) { add({tag: "hr", children: []}); continue }
        if (quote.test(line)) {
            const body = [line.replace(quote, "")]
            while (i < lines.length && quote.test(lines[i])) body.push(lines[i++].replace(quote, ""))
            add({tag: "blockquote", children: blocks$(body, depth + 1, false)})
            continue
        }
        const first = list.exec(line)
        if (first) {
            const ordered = first[2].length > 1
            const items: MarkdownNode[] = []
            let next: RegExpExecArray | null = first
            while (next && next[1] === first[1] && (next[2].length > 1) === ordered) {
                const indent = " ".repeat(next[0].length - next[4].length)
                const body = [next[4]]
                while (i < lines.length) {
                    if (lines[i].startsWith(indent)) { body.push(lines[i++].slice(indent.length)); continue }
                    if (!lines[i].trim() && lines[i + 1]?.startsWith(indent)) { body.push(lines[i++]); continue }
                    if (!lines[i].trim() || blockStart(lines[i])) break
                    body.push(lines[i++])
                }
                items.push({tag: "li", children: blocks$(body, depth + 1, false)})
                let after = i
                while (after < lines.length && !lines[after].trim()) after++
                next = after < lines.length && !rule.test(lines[after]) ? list.exec(lines[after]) : null
                if (next && next[1] === first[1] && (next[2].length > 1) === ordered) i = after + 1
            }
            add({tag: ordered ? "ol" : "ul", start: ordered ? parseInt(first[2], 10) : undefined, children: items})
            continue
        }
        const columns = tableAt(start)
        if (columns) {
            i++
            const renderRow = (cells: string[], header: boolean) => columns.map((column, n): MarkdownElement => {
                const align = column.endsWith(":") ? column.startsWith(":") ? "center" : "right" : "left"
                return {tag: header ? "th" : "td", align, children: inline$(cells[n] || "")}
            })
            const rows: MarkdownNode[] = []
            while (i < lines.length && lines[i].includes("|") && !blockStart(lines[i])) {
                rows.push({tag: "tr", children: renderRow(tableCells$(lines[i++]), false)})
            }
            add({tag: "table", children: [
                {tag: "thead", children: [{tag: "tr", children: renderRow(tableCells$(line), true)}]},
                {tag: "tbody", children: rows},
            ]})
            continue
        }
        const paragraph = [line]
        while (i < lines.length && lines[i].trim() && !blockStart(lines[i]) && !tableAt(i)) paragraph.push(lines[i++])
        add({tag: "p", children: inline$(paragraph.join("\n"))})
    }
    return result
}

export function parseMarkdown(text: string, keepSource = false): MarkdownNode[] {
    return blocks$(text.split(/\r\n?|\n/), 0, keepSource)
}
