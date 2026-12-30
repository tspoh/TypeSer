/**
 * SpreadsheetDocument MXL & SKD AreaTemplate XML -> TypeSer `.tsdoc.json` (`TemplateJson`) Converter (UNF-SKD-05).
 *
 * Pure TypeScript with ZERO external dependencies.
 * Supports:
 * 1. Standalone MXL templates (`<document>`):
 *    - `<columns>` & column `<formatIndex>` widths (converted from MXL units to mm)
 *    - `<rowsItem>` (`<index>`, `<indexTo>`, `<row>`, `<c>`, `<i>`, `<f>`, `<tl>`, `<parameter>`, `<detailParameter>`)
 *    - `<merge>` (`<r>`, `<c>`, `<w>`, `<h>` -> `col_span` / `row_span`)
 *    - `<namedItem>` (`Rows`, `Columns`, `Rectangle` -> named `Section`s & `col_areas`)
 *    - `<font>`, `<line>`, `<format>` (bold, italic, underline, strikeout, size_pt, borders, colors, alignments, `ЧДЦ=n` / `NFD=n`)
 * 2. Embedded SKD `<template>` XML (`<dcsat:AreaTemplate>` with `<dcsat:TableRow>`, `<dcsat:tableCell>`,
 *    `<dcscor:Parameter>`, `<v8:LocalStringType>`, and `<parameter>` bindings).
 */
import type {
    Border,
    Edge,
    EdgeStyle,
    Font,
    Section,
    Style,
    TemplateCell,
    TemplateJson,
} from "../spreadsheet/schema"
import type {SkdTemplateParamPlan$} from "./types"

// ---------------------------------------------------------------------------
// Minimal Pure-TS XML AST Parser (ZERO external dependencies)
// ---------------------------------------------------------------------------

interface XmlNode {
    tag: string
    localName: string
    attrs: Record<string, string>
    children: XmlNode[]
    text: string
}

function unescapeXml(s: string): string {
    const safeCodePoint = (cp: number, raw: string): string => {
        if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) return raw
        try {
            return String.fromCodePoint(cp)
        } catch {
            return raw
        }
    }
    return s
        .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => safeCodePoint(parseInt(hex, 16), m))
        .replace(/&#(\d+);/g, (m, dec) => safeCodePoint(parseInt(dec, 10), m))
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
}

function stripPrefix(tag: string): string {
    const idx = tag.indexOf(":")
    return idx >= 0 ? tag.slice(idx + 1) : tag
}

function parseXml(xml: string): XmlNode {
    const src = xml.replace(/^\uFEFF/, "")
    const root: XmlNode = {tag: "__root__", localName: "__root__", attrs: {}, children: [], text: ""}
    const stack: XmlNode[] = [root]
    let pos = 0
    const len = src.length

    while (pos < len) {
        const lt = src.indexOf("<", pos)
        if (lt < 0) {
            const tail = src.slice(pos)
            if (tail) stack[stack.length - 1].text += unescapeXml(tail)
            break
        }
        if (lt > pos) {
            stack[stack.length - 1].text += unescapeXml(src.slice(pos, lt))
        }
        if (src.startsWith("<!--", lt)) {
            const end = src.indexOf("-->", lt + 4)
            pos = end < 0 ? len : end + 3
            continue
        }
        if (src.startsWith("<![CDATA[", lt)) {
            const end = src.indexOf("]]>", lt + 9)
            const body = end < 0 ? src.slice(lt + 9) : src.slice(lt + 9, end)
            stack[stack.length - 1].text += body
            pos = end < 0 ? len : end + 3
            continue
        }
        if (src.startsWith("<?", lt) || src.startsWith("<!", lt)) {
            const end = src.indexOf(">", lt + 2)
            pos = end < 0 ? len : end + 1
            continue
        }
        // Find closing '>' outside attribute quotes
        let gt = lt + 1
        let inQuote: string | null = null
        while (gt < len) {
            const ch = src[gt]
            if (inQuote) {
                if (ch === inQuote) inQuote = null
            } else if (ch === '"' || ch === "'") {
                inQuote = ch
            } else if (ch === ">") {
                break
            }
            gt++
        }
        if (gt >= len) break

        const inner = src.slice(lt + 1, gt).trim()
        pos = gt + 1
        if (!inner) continue

        if (inner.startsWith("/")) {
            if (stack.length > 1) stack.pop()
            continue
        }

        const selfClosing = inner.endsWith("/")
        const body = selfClosing ? inner.slice(0, -1).trim() : inner
        const spaceIdx = body.search(/\s/)
        const tag = spaceIdx < 0 ? body : body.slice(0, spaceIdx)
        const attrText = spaceIdx < 0 ? "" : body.slice(spaceIdx + 1)
        const attrs: Record<string, string> = {}
        const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
        let m: RegExpExecArray | null
        while ((m = attrRe.exec(attrText)) !== null) {
            attrs[m[1]] = unescapeXml(m[2] ?? m[3] ?? "")
        }

        const node: XmlNode = {
            tag,
            localName: stripPrefix(tag),
            attrs,
            children: [],
            text: "",
        }
        stack[stack.length - 1].children.push(node)
        if (!selfClosing) stack.push(node)
    }

    return root.children[0] ?? root
}

function childOf(node: XmlNode | undefined, localName: string): XmlNode | undefined {
    return node?.children.find(c => c.localName === localName)
}

function childrenOf(node: XmlNode | undefined, localName: string): XmlNode[] {
    return node ? node.children.filter(c => c.localName === localName) : []
}

function textOf(node: XmlNode | undefined, localName: string): string | undefined {
    const ch = childOf(node, localName)
    return ch ? ch.text.trim() : undefined
}

function numOf(node: XmlNode | undefined, localName: string): number | undefined {
    const t = textOf(node, localName)
    if (t === undefined || t === "") return undefined
    const n = Number(t)
    return Number.isFinite(n) ? n : undefined
}

function extractLocalizedText(node: XmlNode | undefined, preferredLang = "ru"): string | undefined {
    if (!node) return undefined
    const items = childrenOf(node, "item")
    if (items.length === 0) {
        const direct = node.text.trim()
        return direct || undefined
    }
    const preferred = items.find(it => (textOf(it, "lang") ?? "").toLowerCase() === preferredLang.toLowerCase())
    const chosen = preferred ?? items[0]
    return textOf(chosen, "content") ?? chosen.text.trim()
}

// ---------------------------------------------------------------------------
// MXL Format / Font / Border Helpers
// ---------------------------------------------------------------------------

function mapLineStyle(lineNode: XmlNode | undefined, color?: string): Edge | undefined {
    if (!lineNode) return undefined
    const styleText = (textOf(lineNode, "style") ?? "Solid").toLowerCase()
    const width = Number(lineNode.attrs.width ?? "1")
    let edgeStyle: EdgeStyle = "thin"
    if (styleText.includes("none")) edgeStyle = "none"
    else if (styleText.includes("double")) edgeStyle = "double"
    else if (styleText.includes("dash")) edgeStyle = "dashed"
    else if (styleText.includes("dot")) edgeStyle = "dotted"
    else if (width >= 3) edgeStyle = "thick"
    else if (width >= 2) edgeStyle = "medium"
    else edgeStyle = "thin"
    return color && color.startsWith("#") ? {style: edgeStyle, color} : edgeStyle
}

function parseColor(raw: string | undefined): string | undefined {
    if (!raw) return undefined
    const trimmed = raw.trim()
    if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed
    return undefined
}

function mapHAlign(raw: string | undefined): Style["h_align"] {
    const s = (raw ?? "").toLowerCase()
    if (s === "left") return "left"
    if (s === "center") return "center"
    if (s === "right") return "right"
    if (s === "justify") return "justify"
    return undefined
}

function mapVAlign(raw: string | undefined): Style["v_align"] {
    const s = (raw ?? "").toLowerCase()
    if (s === "top") return "top"
    if (s === "center") return "center"
    if (s === "bottom") return "bottom"
    return undefined
}

function parseNumberFormat(raw: string | undefined): Style["format"] | undefined {
    if (!raw) return undefined
    const m = /(?:ЧДЦ|NFD)\s*=\s*(\d+)/i.exec(raw)
    if (m) return {decimals: Number(m[1]), number_format: raw}
    return {number_format: raw}
}

/** MXL width unit is ~0.264583 mm (72 units ≈ 19 mm, 117 ≈ 31 mm). */
function mxlWidthToMm(w: number | undefined, fallback = 28): number {
    if (!w || !Number.isFinite(w) || w <= 0) return fallback
    return Math.round(w * 0.264583 * 10) / 10
}

/** MXL row height is in 1/3 pt (~0.117 mm; 54..69 ≈ 6.5..8 mm). */
function mxlHeightToMm(h: number | undefined): number | undefined {
    if (!h || !Number.isFinite(h) || h <= 0) return undefined
    return Math.max(4, Math.round(h * 0.117 * 10) / 10)
}

interface ParsedMxlCell {
    c0: number
    formatIdx: number
    text?: string
    parameter?: string
    detailsParameter?: string
}

interface ParsedMxlFormat {
    style: Style
    width?: number
    height?: number
    fillType?: string
}

// ---------------------------------------------------------------------------
// Public Converters
// ---------------------------------------------------------------------------

export interface ConvertMxlOptions$ {
    title?: string
    lang?: string
    defaultColWidthMm?: number
}

/**
 * Converts a SpreadsheetDocument MXL XML (`<document>`) into a canonical
 * TypeSer `TemplateJson` (`.tsdoc.json`) ready for `output-processor.ts`.
 */
export function convertMxlToTemplateJson$(
    xml: string,
    options: ConvertMxlOptions$ = {},
): TemplateJson {
    const lang = options.lang ?? "ru"
    const defaultColW = options.defaultColWidthMm ?? 28
    const docNode = parseXml(xml)

    // Auto-dispatch if an embedded SKD <template> / <dcsat:AreaTemplate> XML was passed directly
    if (docNode.localName === "template" || docNode.localName === "DataCompositionSchema") {
        return convertSkdAreaTemplatesXml$(xml, options).template
    }

    // 1. Parse <line> and <font> tables (0-indexed in MXL)
    const lines = childrenOf(docNode, "line")
    const fonts: Font[] = childrenOf(docNode, "font").map(f => {
        const font: Font = {}
        if (f.attrs.faceName) font.family = f.attrs.faceName
        const h = Number(f.attrs.height)
        if (Number.isFinite(h) && h > 0) font.size_pt = h
        if (f.attrs.bold === "true") font.bold = true
        if (f.attrs.italic === "true") font.italic = true
        if (f.attrs.underline === "true") font.underline = true
        if (f.attrs.strikeout === "true") font.strikeout = true
        return font
    })

    // 2. Parse <format> table (1-indexed in MXL `<f>` references!)
    const formats: ParsedMxlFormat[] = childrenOf(docNode, "format").map(fn => {
        const style: Style = {}
        const fontIdx = numOf(fn, "font")
        if (fontIdx !== undefined && fonts[fontIdx] && Object.keys(fonts[fontIdx]).length > 0) {
            style.font = {...fonts[fontIdx]}
        }
        const bColor = parseColor(textOf(fn, "borderColor"))
        const border: Border = {}
        const allIdx = numOf(fn, "border")
        if (allIdx !== undefined && lines[allIdx]) border.all = mapLineStyle(lines[allIdx], bColor)
        const leftIdx = numOf(fn, "leftBorder")
        if (leftIdx !== undefined && lines[leftIdx]) border.left = mapLineStyle(lines[leftIdx], bColor)
        const topIdx = numOf(fn, "topBorder")
        if (topIdx !== undefined && lines[topIdx]) border.top = mapLineStyle(lines[topIdx], bColor)
        const rightIdx = numOf(fn, "rightBorder")
        if (rightIdx !== undefined && lines[rightIdx]) border.right = mapLineStyle(lines[rightIdx], bColor)
        const botIdx = numOf(fn, "bottomBorder")
        if (botIdx !== undefined && lines[botIdx]) border.bottom = mapLineStyle(lines[botIdx], bColor)
        if (Object.keys(border).length > 0) style.border = border

        const tc = parseColor(textOf(fn, "textColor"))
        if (tc) style.text_color = tc
        const bc = parseColor(textOf(fn, "backColor"))
        if (bc) style.back_color = bc
        const ha = mapHAlign(textOf(fn, "horizontalAlignment"))
        if (ha) style.h_align = ha
        const va = mapVAlign(textOf(fn, "verticalAlignment"))
        if (va) style.v_align = va
        const indent = numOf(fn, "indent")
        if (indent !== undefined && indent > 0) style.indent = indent
        const fillType = textOf(fn, "fillType")
        if (fillType) {
            const fl = fillType.toLowerCase()
            if (fl === "parameter") style.contains_value = "parameter"
            else if (fl === "template") style.contains_value = "template"
            else if (fl === "text") style.contains_value = "text"
        }
        const fmtStr = extractLocalizedText(childOf(fn, "format"), lang)
        const parsedFmt = parseNumberFormat(fmtStr)
        if (parsedFmt) style.format = parsedFmt

        return {
            style,
            width: numOf(fn, "width"),
            height: numOf(fn, "height"),
            fillType,
        }
    })

    // 3. Parse column count & widths
    const colsNode = childOf(docNode, "columns")
    let totalCols = numOf(colsNode, "size") ?? 0
    const colFormatIdx = new Map<number, number>()
    for (const ci of childrenOf(colsNode, "columnsItem")) {
        const idx = numOf(ci, "index")
        const fIdx = numOf(childOf(ci, "column"), "formatIndex")
        if (idx !== undefined && fIdx !== undefined) {
            colFormatIdx.set(idx, fIdx)
            if (idx + 1 > totalCols) totalCols = idx + 1
        }
    }

    // Pre-scan <namedItem> & document height so huge sparse trailing indexTo ranges never cause OOM (SKV2-06)
    const MAX_MXL_ROWS = 50_000
    const rawNamedItems: {name: string; type: string; br: number; er: number; bc: number; ec: number}[] = []
    let maxNamedRow = -1
    for (const ni of childrenOf(docNode, "namedItem")) {
        const name = textOf(ni, "name")
        const area = childOf(ni, "area")
        if (!name || !area) continue
        const type = (textOf(area, "type") ?? "").toLowerCase()
        const br = numOf(area, "beginRow") ?? -1
        const er = numOf(area, "endRow") ?? -1
        const bc = numOf(area, "beginColumn") ?? -1
        const ec = numOf(area, "endColumn") ?? -1
        rawNamedItems.push({name, type, br, er, bc, ec})
        if ((type === "rows" || type === "rectangle") && er >= 0 && er > maxNamedRow) {
            maxNamedRow = er
        }
    }
    const docHeight = numOf(docNode, "height") ?? numOf(docNode, "vgRows")
    const maxRowCap = maxNamedRow >= 0
        ? Math.min(maxNamedRow, MAX_MXL_ROWS - 1)
        : (docHeight !== undefined && docHeight > 0 ? Math.min(docHeight - 1, MAX_MXL_ROWS - 1) : MAX_MXL_ROWS - 1)

    // 4. Parse rows (0-indexed row & col) with bounded indexTo expansion
    const rowMap = new Map<number, {heightMm?: number; cells: ParsedMxlCell[]}>()
    let maxRow = -1
    for (const ri of childrenOf(docNode, "rowsItem")) {
        const rStart = numOf(ri, "index")
        if (rStart === undefined || rStart < 0 || rStart > maxRowCap) continue
        const rawEnd = numOf(ri, "indexTo") ?? rStart
        const rEnd = Math.min(Math.max(rawEnd, rStart), maxRowCap)
        const rowEl = childOf(ri, "row")
        if (textOf(rowEl, "empty") === "true") {
            if (rEnd > maxRow) maxRow = rEnd
            continue
        }
        const rowFmtIdx = numOf(rowEl, "formatIndex")
        const rowHeightMm = rowFmtIdx ? mxlHeightToMm(formats[rowFmtIdx - 1]?.height) : undefined
        const cells: ParsedMxlCell[] = []
        let nextCol = 0
        for (const outerC of childrenOf(rowEl, "c")) {
            const explicitCol = numOf(outerC, "i")
            const c0 = explicitCol !== undefined ? explicitCol : nextCol
            nextCol = c0 + 1
            if (c0 + 1 > totalCols) totalCols = c0 + 1
            const innerC = childOf(outerC, "c") ?? outerC
            const fIdx = numOf(innerC, "f") ?? 0
            const tl = extractLocalizedText(childOf(innerC, "tl"), lang)
            const parameter = textOf(innerC, "parameter")
            const detailsParameter = textOf(innerC, "detailParameter")
            cells.push({
                c0,
                formatIdx: fIdx,
                ...(tl !== undefined ? {text: tl} : {}),
                ...(parameter ? {parameter} : {}),
                ...(detailsParameter ? {detailsParameter} : {}),
            })
        }
        const rowEntry = {heightMm: rowHeightMm, cells}
        for (let r = rStart; r <= rEnd; r++) {
            rowMap.set(r, rowEntry)
            if (r > maxRow) maxRow = r
        }
    }

    // 5. Parse <merge> spans (0-indexed r, c; w = extra cols, h = extra rows)
    const mergeMap = new Map<string, {colSpan: number; rowSpan: number}>()
    for (const mn of childrenOf(docNode, "merge")) {
        const r = numOf(mn, "r")
        const c = numOf(mn, "c")
        if (r === undefined || c === undefined) continue
        const w = numOf(mn, "w") ?? 0
        const h = numOf(mn, "h") ?? 0
        mergeMap.set(`${r}:${c}`, {colSpan: w + 1, rowSpan: h + 1})
    }

    // 6. Build column widths array (mm)
    const defaultFmtIdx = numOf(docNode, "defaultFormatIndex") ?? 0
    const defaultWidthMm = mxlWidthToMm(formats[defaultFmtIdx - 1]?.width, defaultColW)
    const allColWidths: number[] = Array.from({length: Math.max(1, totalCols)}, (_, c0) => {
        const fIdx = colFormatIdx.get(c0)
        return fIdx ? mxlWidthToMm(formats[fIdx - 1]?.width, defaultWidthMm) : defaultWidthMm
    })

    // 7. Build <namedItem> areas (Rows, Columns, Rectangle) from pre-scanned metadata
    const colAreas: Record<string, [number, number]> = {}
    const rowOrRectAreas: {name: string; r1: number; r2: number; c1: number; c2: number}[] = []
    for (const {name, type, br, er, bc, ec} of rawNamedItems) {
        if (type === "columns" && bc >= 0 && ec >= bc) {
            colAreas[name] = [bc + 1, ec + 1]
        } else if (type === "rows" && br >= 0 && er >= br) {
            rowOrRectAreas.push({name, r1: br, r2: Math.min(er, MAX_MXL_ROWS - 1), c1: 0, c2: Math.max(0, totalCols - 1)})
        } else if (type === "rectangle" && br >= 0 && er >= br && bc >= 0 && ec >= bc) {
            rowOrRectAreas.push({name, r1: br, r2: Math.min(er, MAX_MXL_ROWS - 1), c1: bc, c2: ec})
        }
    }

    // Named style catalog (deduplicated non-empty MXL format styles)
    const styles: Record<string, Style> = {}
    const formatToStyleName = new Map<number, string>()
    formats.forEach((fmt, idx) => {
        if (Object.keys(fmt.style).length > 0) {
            const name = `f_${idx + 1}`
            styles[name] = fmt.style
            formatToStyleName.set(idx + 1, name)
        }
    })

    const buildSection = (r1: number, r2: number, c1: number, c2: number, includeColAreas: boolean): Section => {
        const secWidths = allColWidths.slice(c1, c2 + 1)
        const secRows: Section["rows"] = []
        for (let r0 = r1; r0 <= r2; r0++) {
            const entry = rowMap.get(r0)
            const outCells: TemplateCell[] = []
            let inferredH = entry?.heightMm
            for (const cell of entry?.cells ?? []) {
                if (cell.c0 < c1 || cell.c0 > c2) continue
                const fmt = cell.formatIdx > 0 ? formats[cell.formatIdx - 1] : undefined
                if (!inferredH && fmt?.height) inferredH = mxlHeightToMm(fmt.height)
                const styleName = cell.formatIdx > 0 ? formatToStyleName.get(cell.formatIdx) : undefined
                const merge = mergeMap.get(`${r0}:${cell.c0}`)
                const tc: TemplateCell = {
                    c: cell.c0 - c1 + 1,
                    ...(styleName ? {style: styleName} : {}),
                    ...(cell.text !== undefined ? {text: cell.text} : {}),
                    ...(cell.parameter ? {parameter: cell.parameter} : {}),
                    ...(cell.detailsParameter ? {details_parameter: cell.detailsParameter} : {}),
                    ...(fmt?.style.contains_value ? {contains_value: fmt.style.contains_value} : {}),
                    ...(merge && merge.colSpan > 1 ? {col_span: Math.min(merge.colSpan, c2 - cell.c0 + 1)} : {}),
                    ...(merge && merge.rowSpan > 1 ? {row_span: Math.min(merge.rowSpan, r2 - r0 + 1)} : {}),
                }
                // Skip completely blank unstyled padding cells unless they carry content/parameter/span/style
                if (tc.text !== undefined || tc.parameter || tc.details_parameter || tc.style || tc.col_span || tc.row_span) {
                    outCells.push(tc)
                }
            }
            secRows.push({
                r: r0 - r1 + 1,
                ...(inferredH ? {height_mm: inferredH} : {}),
                cells: outCells,
            })
        }
        return {
            col_widths_mm: secWidths.length > 0 ? secWidths : [defaultWidthMm],
            rows: secRows,
            ...(includeColAreas && Object.keys(colAreas).length > 0 ? {col_areas: colAreas} : {}),
        }
    }

    const sections: Record<string, Section> = {}
    if (rowOrRectAreas.length > 0) {
        for (const area of rowOrRectAreas) {
            sections[area.name] = buildSection(area.r1, area.r2, area.c1, area.c2, area.c1 === 0 && area.c2 === Math.max(0, totalCols - 1))
        }
    } else if (maxRow >= 0) {
        sections["Default"] = buildSection(0, maxRow, 0, Math.max(0, totalCols - 1), true)
    }

    return {
        schema_version: 1,
        kind: "template",
        ...(options.title ? {title: options.title} : {}),
        ...(Object.keys(styles).length > 0 ? {styles} : {}),
        sections,
    }
}

export interface ConvertedSkdAreaTemplates$ {
    template: TemplateJson
    sectionParams: Record<string, SkdTemplateParamPlan$[]>
}

/**
 * Converts SKD embedded `<template>` blocks (`<dcsat:AreaTemplate>`) from a
 * `DataCompositionSchema` XML into a `TemplateJson` plus extracted `SkdTemplateParamPlan$[]`.
 */
export function convertSkdAreaTemplatesXml$(
    xml: string,
    options: ConvertMxlOptions$ = {},
): ConvertedSkdAreaTemplates$ {
    const lang = options.lang ?? "ru"
    const defaultColW = options.defaultColWidthMm ?? 34
    const root = parseXml(xml)
    const templateNodes = root.localName === "template" ? [root] : childrenOf(root, "template")
    const sections: Record<string, Section> = {}
    const sectionParams: Record<string, SkdTemplateParamPlan$[]> = {}

    for (const tplNode of templateNodes) {
        const secName = textOf(tplNode, "name") ?? `Area_${Object.keys(sections).length + 1}`
        const areaNode = childOf(tplNode, "template") ?? tplNode
        const rowNodes = childrenOf(areaNode, "item").filter(it => (it.attrs["xsi:type"] ?? "").endsWith("TableRow"))
        let maxCols = 1
        const secRows: Section["rows"] = []
        rowNodes.forEach((rn, rIdx) => {
            const cells: TemplateCell[] = []
            const cellNodes = childrenOf(rn, "tableCell")
            if (cellNodes.length > maxCols) maxCols = cellNodes.length
            cellNodes.forEach((cn, cIdx) => {
                const fieldItem = childOf(cn, "item")
                const valNode = childOf(fieldItem, "value")
                const valType = valNode?.attrs["xsi:type"] ?? ""
                const tc: TemplateCell = {c: cIdx + 1}
                if (valType.endsWith("Parameter") && valNode?.text.trim()) {
                    tc.parameter = valNode.text.trim()
                    tc.contains_value = "parameter"
                } else if (valNode) {
                    const txt = extractLocalizedText(valNode, lang)
                    if (txt !== undefined) {
                        tc.text = txt
                        tc.contains_value = "text"
                    }
                }
                const mergeW = numOf(cn, "columnSpan")
                const mergeH = numOf(cn, "rowSpan")
                if (mergeW && mergeW > 1) tc.col_span = mergeW
                if (mergeH && mergeH > 1) tc.row_span = mergeH
                cells.push(tc)
            })
            secRows.push({r: rIdx + 1, height_mm: 6.5, cells})
        })

        const params: SkdTemplateParamPlan$[] = []
        for (const pNode of childrenOf(tplNode, "parameter")) {
            const pName = textOf(pNode, "name")
            if (!pName) continue
            const pType = pNode.attrs["xsi:type"] ?? ""
            const isDetails = pType.includes("Details")
            const expr = textOf(pNode, "expression") ?? pName
            params.push({
                name: pName,
                expression: expr,
                isDetails,
                required: false,
            })
        }

        sections[secName] = {
            col_widths_mm: Array.from({length: maxCols}, () => defaultColW),
            rows: secRows,
        }
        sectionParams[secName] = params
    }

    return {
        template: {
            schema_version: 1,
            kind: "template",
            ...(options.title ? {title: options.title} : {}),
            sections,
        },
        sectionParams,
    }
}
