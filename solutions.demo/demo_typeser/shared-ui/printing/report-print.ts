import {formatNumber$, type NumberFormat$} from "src/platform/core/format";
import {openPrintPreview$} from "src/platform/spreadsheet/preview-form";
import type {Cell, DocumentJson, Row} from "src/platform/spreadsheet/schema";
import {referenceWindow$} from "src/platform/ui/form/reference-tools";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";

const PRINT_NUMBER_FORMAT$: NumberFormat$ = {group_separator$: ",", decimal_separator$: "."}

export interface TabularReportColumn$ {
    readonly title$: string
    readonly widthMm$: number
    readonly kind$?: "text" | "qty" | "money" | "pct" | "integer"
}

export interface TabularReportRow$ {
    readonly cells$: readonly (string | number | null)[]
    readonly style$?: "body" | "section" | "total"
}

/** Build a fast printable / Excel XLSX spreadsheet directly in O(N) time for reports of any size. */
export async function printTabularReport$(
    form$: RuntimeForm<any>,
    title$: string,
    subtitle$: string,
    columns$: readonly TabularReportColumn$[],
    rows$: readonly TabularReportRow$[],
) {
    const widths$ = columns$.map(col$ => col$.widthMm$)
    const lastCol$ = columns$.length
    const gridColumns$: Record<number, number> = {}
    widths$.forEach((w$, idx$) => { gridColumns$[idx$ + 1] = w$ })

    // Pre-interned fonts, borders, and formats — zero per-row cloning or JSON interning.
    const fonts$: DocumentJson["fonts"] = [
        {family: "Arial", size_pt: 9},                         // 0: base
        {family: "Arial", size_pt: 14, bold: true},            // 1: title
        {family: "Arial", size_pt: 9, bold: true},             // 2: bold
    ]
    const borders$: DocumentJson["borders"] = [
        {},                                                    // 0: none
        {bottom: "medium"},                                    // 1: head
        {bottom: {style: "thin", color: "#D0DCD9"}},           // 2: body
        {bottom: "thin"},                                      // 3: section
        {top: "thin", bottom: "medium"},                       // 4: total
    ]
    const formats$: DocumentJson["formats"] = [
        {font: 0, border: 0, v_align: "center"},                                                                    // 0: base
        {font: 1, border: 0, v_align: "center", text_color: "#17494C"},                                             // 1: title
        {font: 0, border: 0, v_align: "center", text_color: "#4B5C5A"},                                             // 2: subtitle
        {font: 2, border: 1, v_align: "center", back_color: "#DEF0EC"},                                             // 3: head text
        {font: 2, border: 1, v_align: "center", back_color: "#DEF0EC", h_align: "right"},                           // 4: head num
        {font: 0, border: 2, v_align: "center", text_placement: "wrap"},                                            // 5: body text
        {font: 0, border: 2, v_align: "center", text_placement: "wrap", h_align: "right", format: {decimals: 3}},   // 6: body qty
        {font: 0, border: 2, v_align: "center", text_placement: "wrap", h_align: "right", format: {decimals: 2}},   // 7: body money/pct
        {font: 2, border: 3, v_align: "center", back_color: "#F1F7F6"},                                             // 8: section text
        {font: 2, border: 3, v_align: "center", back_color: "#F1F7F6", h_align: "right", format: {decimals: 2}},    // 9: section money
        {font: 2, border: 4, v_align: "center", back_color: "#DEF0EC"},                                             // 10: total text
        {font: 2, border: 4, v_align: "center", back_color: "#DEF0EC", h_align: "right", format: {decimals: 2}},    // 11: total money
        {font: 0, border: 2, v_align: "center", h_align: "right", format: {decimals: 0}}, // 12: integer
    ]

    const colKinds$ = columns$.map(col$ => col$.kind$ ?? "text")
    const docRows$: Row[] = [
        {
            r: 1,
            height_mm: 10,
            column_format_set_id: 0,
            cells: [{c: 1, col_span: lastCol$, format: 1, text: title$, value: {kind: "string", raw: title$}}],
        },
        {
            r: 2,
            height_mm: 7,
            column_format_set_id: 0,
            cells: [{c: 1, col_span: lastCol$, format: 2, text: subtitle$, value: {kind: "string", raw: subtitle$}}],
        },
        {
            r: 3,
            height_mm: 8,
            column_format_set_id: 0,
            cells: columns$.map((col$, idx$): Cell => ({
                c: idx$ + 1,
                format: colKinds$[idx$] !== "text" ? 4 : 3,
                text: col$.title$,
                value: {kind: "string", raw: col$.title$},
            })),
        },
    ]

    for (let i$ = 0; i$ < rows$.length; i$++) {
        const row$ = rows$[i$]
        const rowStyle$ = row$.style$ ?? "body"
        const heightMm$ = rowStyle$ === "total" ? 8 : rowStyle$ === "section" ? 7 : 6
        const cells$: Cell[] = []
        for (let idx$ = 0; idx$ < lastCol$; idx$++) {
            const val$ = row$.cells$[idx$]
            const kind$ = colKinds$[idx$]
            const format$ = rowStyle$ === "total"
                ? (kind$ === "money" ? 11 : 10)
                : rowStyle$ === "section"
                    ? (kind$ === "money" ? 9 : 8)
                    : (kind$ === "money" || kind$ === "pct" ? 7 : kind$ === "qty" ? 6 : kind$ === "integer" ? 12 : 5)
            if (val$ === null || val$ === undefined) {
                cells$.push({c: idx$ + 1, format: format$, text: ""})
            } else if (typeof val$ === "number") {
                const decimals$ = kind$ === "qty" ? 3 : kind$ === "integer" ? 0 : 2
                cells$.push({
                    c: idx$ + 1,
                    format: format$,
                    text: formatNumber$(val$, decimals$, PRINT_NUMBER_FORMAT$),
                    value: {kind: "number", raw: val$},
                })
            } else {
                const text$ = String(val$)
                cells$.push({
                    c: idx$ + 1,
                    format: format$,
                    text: text$,
                    value: {kind: "string", raw: text$},
                })
            }
        }
        docRows$.push({r: i$ + 4, height_mm: heightMm$, column_format_set_id: 0, cells: cells$})
    }

    const docJson$: DocumentJson = {
        schema_version: 1,
        kind: "document",
        title: title$,
        page_settings: {
            paper_size: "a4",
            orientation: widths$.reduce((a$, b$) => a$ + b$, 0) > 190 ? "landscape" : "portrait",
            margins_mm: {top: 10, right: 10, bottom: 10, left: 10},
            fit_to_page: true,
            repeat_rows: {from: 3, to: 3},
            footer: {enabled: true, left: "TypeSer Warehouse", right: "[&Page] / [&Pages]"},
        },
        view_settings: {
            read_only: true,
            fixed_top_rows: 3,
            fixed_left_cols: 0,
        },
        fonts: fonts$,
        borders: borders$,
        formats: formats$,
        column_format_sets: [{default_col_width_mm: 20, columns: gridColumns$}],
        rows: docRows$,
        drawings: [],
        named_areas: [],
        row_groups: [],
        column_groups: [],
        vertical_breaks: [],
    }

    await openPrintPreview$({...referenceWindow$(form$), title$: title$, sheets$: [{document: docJson$}]})
}
