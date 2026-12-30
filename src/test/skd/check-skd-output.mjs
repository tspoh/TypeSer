import assert from "node:assert/strict"
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"
import {inflateRawSync} from "node:zlib"
import {build} from "rolldown"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const SKD_DIR = path.join(ROOT, "src/platform/skd")
const SHEET_DIR = path.join(ROOT, "src/platform/spreadsheet")
const TEMPLATE_PATH = path.join(ROOT, "src/test/skd/fixture-app/templates/skd_summary_template.tsdoc.json")

async function loadModules() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-output-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `
        export * from ${JSON.stringify(path.join(SKD_DIR, "expression.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "plan-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "executor.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "output-processor.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "chart-svg.ts").replace(/\\/g, "/"))};
        export {spreadsheetXlsx} from ${JSON.stringify(path.join(SHEET_DIR, "xlsx.ts").replace(/\\/g, "/"))};
        export {standaloneHtml, downloadableHtml} from ${JSON.stringify(path.join(SHEET_DIR, "output.ts").replace(/\\/g, "/"))};
    `, "utf8")
    try {
        await build({
            input: entryPath,
            output: {file: bundlePath, format: "esm", codeSplitting: false},
            logLevel: "silent",
        })
        const mod = await import(pathToFileURL(bundlePath).href)
        return {mod, cleanup: () => rmSync(tmp, {recursive: true, force: true})}
    } catch (err) {
        rmSync(tmp, {recursive: true, force: true})
        throw err
    }
}

/** Minimal ZIP reader using Node zlib to inspect generated XLSX XML files. */
function readZipEntries(arrayBuffer) {
    const buf = Buffer.from(arrayBuffer)
    assert.equal(buf.readUInt32LE(0), 0x04034b50, "Expected ZIP local file header signature")
    const entries = new Map()
    let offset = 0
    while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
        const method = buf.readUInt16LE(offset + 8)
        const compSize = buf.readUInt32LE(offset + 18)
        const nameLen = buf.readUInt16LE(offset + 26)
        const extraLen = buf.readUInt16LE(offset + 28)
        const nameStart = offset + 30
        const dataStart = nameStart + nameLen + extraLen
        const name = buf.subarray(nameStart, nameStart + nameLen).toString("utf8")
        const raw = buf.subarray(dataStart, dataStart + compSize)
        const data = method === 8 ? inflateRawSync(raw) : raw
        entries.set(name, data.toString("utf8"))
        offset = dataStart + compSize
    }
    return entries
}

const val = {
    str: s => ({kind: "string", raw: s}),
    dec: n => ({kind: "decimal", raw: String(n)}),
    int: n => ({kind: "integer", raw: n}),
    date: d => ({kind: "date", raw: d}),
}

const BASE_FIELDS = [
    {logicalId: 1, field: "Warehouse", dataPath: "Warehouse", title: "Warehouse", valueType: "string", scalarKind: "string", ordinal: 1, origin: null, role: {dimension: true}},
    {logicalId: 2, field: "Product", dataPath: "Product", title: "Product", valueType: "string", scalarKind: "string", ordinal: 2, origin: null, role: {dimension: true}},
    {logicalId: 3, field: "DocDate", dataPath: "DocDate", title: "Date", valueType: "date", scalarKind: "date", ordinal: 3, origin: null, role: {dimension: true}},
    {logicalId: 4, field: "Qty", dataPath: "Qty", title: "Qty", valueType: "decimal", scalarKind: "decimal", ordinal: 4, origin: null, role: null},
    {logicalId: 5, field: "Amount", dataPath: "Amount", title: "Amount", valueType: "decimal", scalarKind: "decimal", ordinal: 5, origin: null, role: null, appearance: {numberFormat: "NFD=2"}},
    {logicalId: 6, field: "OpNo", dataPath: "OpNo", title: "OpNo", valueType: "integer", scalarKind: "integer", ordinal: 6, origin: null, role: null, isHiddenKey: true},
]

const FIVE_OPS = [
    {OpNo: val.int(1), Warehouse: val.str("A"), Product: val.str("X"), DocDate: val.date("2026-01-10"), Qty: val.dec("2"), Amount: val.dec("20")},
    {OpNo: val.int(2), Warehouse: val.str("A"), Product: val.str("X"), DocDate: val.date("2026-02-15"), Qty: val.dec("1"), Amount: val.dec("15")},
    {OpNo: val.int(3), Warehouse: val.str("A"), Product: val.str("Y"), DocDate: val.date("2026-02-20"), Qty: val.dec("3"), Amount: val.dec("30")},
    {OpNo: val.int(4), Warehouse: val.str("B"), Product: val.str("X"), DocDate: val.date("2026-03-05"), Qty: val.dec("4"), Amount: val.dec("40")},
    {OpNo: val.int(5), Warehouse: val.str("B"), Product: val.str("X"), DocDate: val.date("2026-03-10"), Qty: val.dec("0"), Amount: val.dec("0")},
]

const BASE_FORMULAS = [
    {dataPath: "Qty", expression: "Sum(Qty)", scope: "*"},
    {dataPath: "Amount", expression: "Sum(Amount)", scope: "*"},
]

const DRILL_TARGETS = [
    {
        name: "ToOps",
        presentation: "Operations",
        targetReport: "ops_detail",
        mappings: [{sourceField: "Warehouse", targetField: "Warehouse"}],
    },
]

async function runTests() {
    const {mod, cleanup} = await loadModules()
    const {
        compileSkdPlan$,
        executeSkdPlan$,
        composeSpreadsheetDocument$,
        stripExportDetails$,
        SkdOutputError$,
        spreadsheetXlsx,
        standaloneHtml,
        downloadableHtml,
    } = mod

    const summaryTemplate = JSON.parse(readFileSync(TEMPLATE_PATH, "utf8"))
    const templates = {SummaryTpl: summaryTemplate}

    let passed = 0
    const check = async (name, fn) => {
        await fn()
        passed++
        console.log(`  PASS ${name}`)
    }

    try {
        console.log("== SKD Output Processor & Export Tests (SKDI-05b, 05c / E03, E03f) ==")

        await check("E03 field override (CUSTOM col beside Amount), auto neighbors & actions preserved, NFD=2 raw numeric", () => {
            let seq = 0
            const plan = compileSkdPlan$({
                reportCode: "sales_summary",
                reportName: "Sales Summary",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                field_templates: [{
                    kind: "field",
                    areaRole: "field",
                    templateName: "SummaryTpl",
                    sectionName: "CustomAmount",
                    priority: 2,
                    field: "Amount",
                    parameters: [{name: "SumValue", expression: "Amount", isDetails: true, detailsField: "Amount", required: true}],
                }],
                default_settings: {
                    structure: [{
                        name: "ByWhProd",
                        kind: "group",
                        groupFields: ["Warehouse"],
                        totalsPlacement: "begin",
                        children: [{
                            name: "Details",
                            kind: "details",
                            detailMode: "aggregated",
                            selection: ["Warehouse", "Product", "Qty", "Amount"],
                        }],
                    }],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS, {tokenFactory: () => `skd_tok_${++seq}`})
            const doc = composeSpreadsheetDocument$(plan, res.stream, {templates})

            const withCode = {...plan, templates: plan.templates.map(binding => ({...binding, templateCode: 912}))}
            const byCode = composeSpreadsheetDocument$(withCode, res.stream, {templates: {"912": summaryTemplate}})
            assert.deepEqual(byCode.rows, doc.rows, "Numeric template identity must preserve output and actions")

            // Find A/X aggregated detail row
            const axRow = doc.rows.find(r =>
                r.cells.some(c => c.text === "A") && r.cells.some(c => c.text === "X"),
            )
            assert(axRow, "Expected A/X row")
            // Auto neighbors preserved
            assert(axRow.cells.some(c => c.text === "A" && c.details?.skd_action$), "Warehouse auto neighbor keeps value & action")
            assert(axRow.cells.some(c => c.text === "X" && c.details?.skd_action$), "Product auto neighbor keeps value & action")
            assert(axRow.cells.some(c => c.value?.kind === "number" && c.value.raw === 3), "Qty auto neighbor keeps raw numeric 3")
            // CustomAmount expands into CUSTOM + Amount ("35.00" with raw === 35)
            assert(axRow.cells.some(c => c.text === "CUSTOM"), "Expected CUSTOM label beside Amount")
            const amtCell = axRow.cells.find(c => c.value?.kind === "number" && c.value.raw === 35)
            assert(amtCell, "Expected numeric Amount cell with raw === 35")
            assert.equal(amtCell.text, "35.00", "NFD=2 must format display text as 35.00")
            assert.equal(amtCell.value.raw, 35, "Underlying value.raw must remain numeric 35")
            // Action encoding rule: object with skd_action$, never bare UUID, never .ref
            assert.equal(typeof amtCell.details, "object")
            assert.match(amtCell.details.skd_action$, /^skd_tok_/)
            assert.equal(amtCell.details.kind$, "drill_down")
            assert.equal(amtCell.details.resource$, "Amount")
            assert.equal("ref" in amtCell.details, false, "Drill-down cell must NOT carry .ref")
            assert.equal("targets$" in amtCell.details, false, "SKB-01: Platform cell details must NOT carry targets$")
            const headerRow = doc.rows[0]
            assert(headerRow.cells.some(c => c.details?.skd_header$ === true && c.details?.field$ === "Amount"), "SKB-11: Column headers carry skd_header$/field$ for Order click")

            // Verify freeze_top_rows, repeat_rows, and row_groups
            assert.equal(doc.view_settings.fixed_top_rows, 1)
            assert.deepEqual(doc.page_settings.repeat_rows, {from: 1, to: 1})
            assert(doc.row_groups.length >= 2, "Expected row_groups for Warehouse A and B")
        })

        await check("Print preview and Excel retain nested groups with subtotals above or below the details", async () => {
            for (const totalsPlacement of ["begin", "end"]) {
                const plan = compileSkdPlan$({
                    reportCode: "nested_groups",
                    fields: BASE_FIELDS,
                    formulas: BASE_FORMULAS,
                    default_settings: {structure: [{
                        name: "Warehouses", kind: "group", groupFields: ["Warehouse"], totalsPlacement,
                        children: [{
                            name: "Products", kind: "group", groupFields: ["Product"], totalsPlacement,
                            children: [{name: "Rows", kind: "details", selection: ["DocDate", "Qty", "Amount"]}],
                        }],
                    }]},
                })
                const {stream} = executeSkdPlan$(plan, FIVE_OPS)
                const doc = composeSpreadsheetDocument$(plan, stream, {collapsedFromLevel: 2})
                const preview = stripExportDetails$(doc)
                assert(doc.rows.some(r => r.cells.some(c => c.details?.skd_action$)))
                assert(preview.rows.every(r => r.cells.every(c => !c.details && !c.details_parameter)))
                assert.deepEqual(preview.row_groups, doc.row_groups)
                const bottom = totalsPlacement === "end"
                const xml = readZipEntries(await spreadsheetXlsx(preview)).get("xl/worksheets/sheet1.xml")
                assert.equal(xml.match(/summaryBelow="([01])"/)?.[1], bottom ? "1" : "0")
                const rows = [...xml.matchAll(/<row [^>]*>/g)].map(m => m[0])
                assert.equal(preview.row_groups.length, 5)
                for (const group of preview.row_groups) {
                    assert.equal(group.summary_position, bottom ? "bottom" : "top")
                    const summary = rows[bottom ? group.end : group.start - 2]
                    assert(summary.includes(`outlineLevel="${group.level - 1}"`))
                    assert.equal(summary.includes('collapsed="1"'), group.level === 2)
                    if (group.level === 2) {
                        for (const row of rows.slice(group.start - 1, group.end)) {
                            assert(row.includes('outlineLevel="2"') && row.includes('hidden="1"'))
                        }
                    }
                }
            }
        })

        await check("E03 group_header priority: explicit node name (NAMED HEAD, p3) > field path (CUSTOM HEAD, p2) > auto", () => {
            const plan = compileSkdPlan$({
                reportCode: "priority_test",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                group_header_templates: [
                    {
                        kind: "group_header",
                        areaRole: "header",
                        templateName: "SummaryTpl",
                        sectionName: "CustomHead",
                        priority: 2,
                        groupFields: ["Warehouse"],
                        parameters: [],
                    },
                    {
                        kind: "group_header",
                        areaRole: "header",
                        templateName: "SummaryTpl",
                        sectionName: "NamedHead",
                        priority: 3,
                        groupName: "SpecialWh",
                        groupFields: ["Warehouse"],
                        parameters: [],
                    },
                ],
                default_settings: {
                    structure: [
                        {name: "SpecialWh", kind: "group", groupFields: ["Warehouse"], totalsPlacement: "begin"},
                        {name: "OtherWh", kind: "group", groupFields: ["Warehouse"], totalsPlacement: "begin"},
                    ],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            const doc = composeSpreadsheetDocument$(plan, res.stream, {templates})
            const texts = doc.rows.flatMap(r => r.cells.map(c => c.text))
            assert(texts.includes("NAMED HEAD"), "Explicit node name binding (priority 3) must emit NAMED HEAD")
            assert(texts.includes("CUSTOM HEAD"), "Field path binding (priority 2) must emit CUSTOM HEAD for non-named node")
            assert(texts.indexOf("NAMED HEAD") < texts.indexOf("CUSTOM HEAD"), "SpecialWh renders NAMED HEAD before OtherWh renders CUSTOM HEAD")
        })

        await check("E03 totalsPlacement='end' emits CUSTOM FOOT 65/40 at bottom & CUSTOM GRAND 10/105", () => {
            const plan = compileSkdPlan$({
                reportCode: "footer_test",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                group_templates: [
                    {
                        kind: "group",
                        areaRole: "footer",
                        templateName: "SummaryTpl",
                        sectionName: "CustomFoot",
                        priority: 2,
                        groupFields: ["Warehouse"],
                        parameters: [
                            {name: "Quantity", expression: "Qty", isDetails: false, required: true},
                            {name: "Amount", expression: "Amount", isDetails: false, required: true},
                        ],
                    },
                    {
                        kind: "group",
                        areaRole: "overall_footer",
                        templateName: "SummaryTpl",
                        sectionName: "CustomGrand",
                        priority: 3,
                        groupName: "Overall",
                        parameters: [
                            {name: "Quantity", expression: "Qty", isDetails: false, required: true},
                            {name: "Amount", expression: "Amount", isDetails: false, required: true},
                        ],
                    },
                ],
                default_settings: {
                    structure: [{
                        name: "WhGroup",
                        kind: "group",
                        groupFields: ["Warehouse"],
                        totalsPlacement: "end",
                        children: [{
                            name: "Details",
                            kind: "details",
                            detailMode: "aggregated",
                            selection: ["Warehouse", "Product", "Qty", "Amount"],
                        }],
                    }],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            const doc = composeSpreadsheetDocument$(plan, res.stream, {templates})
            const footRows = doc.rows.filter(r => r.cells.some(c => c.text === "CUSTOM FOOT"))
            assert.equal(footRows.length, 2, "Expected 2 CUSTOM FOOT rows (A and B)")
            assert(footRows[0].cells.some(c => c.value?.raw === 65), "Warehouse A footer must show 65")
            assert(footRows[1].cells.some(c => c.value?.raw === 40), "Warehouse B footer must show 40")
            assert(doc.row_groups.every(g => g.summary_position === "bottom"), "totalsPlacement=end row_groups use summary_position=bottom")

            const grandRow = doc.rows.at(-1)
            assert(grandRow.cells.some(c => c.text === "CUSTOM GRAND"), "Last row must be CUSTOM GRAND")
            assert(grandRow.cells.some(c => c.value?.raw === 10), "Grand total Qty must be 10")
            assert(grandRow.cells.some(c => c.value?.raw === 105), "Grand total Amount must be 105")

            // A wide footer and a multi-row grand total cannot be extended
            // inline. Keep their cells and show each unbound amount once.
            const partial = structuredClone(summaryTemplate)
            const {CustomFoot, CustomGrand} = partial.sections
            for (const section of [CustomFoot, CustomGrand]) {
                const row = section.rows[0]
                row.cells = row.cells.filter(c => c.parameter !== "Amount")
            }
            CustomFoot.col_widths_mm[0] = 200
            CustomGrand.rows.push({cells: [{c: 1, text: "second line"}]})
            const extra = composeSpreadsheetDocument$(plan, res.stream, {templates: {SummaryTpl: partial}})
            const foot = extra.rows.filter(r => r.cells.some(c => c.text === "CUSTOM FOOT"))
            const amounts = foot.map(r => extra.rows[r.r].cells.map(c => c.value?.raw))
            assert.deepEqual(amounts, [[65], [40]])
            assert.equal(extra.rows.at(-2).cells[0].text, "second line")
            assert.deepEqual(extra.rows.at(-1).cells.map(c => c.value?.raw), [105])
            assert.equal(extra.rows.length, doc.rows.length + 4)
        })

        await check("E03f Pivot CROSS cell emitted even on EMPTY B/Y intersection (null vs 0 preserved)", async () => {
            const plan = compileSkdPlan$({
                reportCode: "pivot_cross",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                total_fields_templates: [{
                    kind: "total_fields",
                    areaRole: "cross",
                    templateName: "SummaryTpl",
                    sectionName: "CrossCell",
                    priority: 1,
                    parameters: [
                        {name: "Quantity", expression: "Qty", isDetails: false, required: true},
                        {name: "Amount", expression: "Amount", isDetails: true, detailsField: "Amount", required: true},
                    ],
                }],
                default_settings: {
                    structure: [{
                        name: "Pivot",
                        kind: "table",
                        rows: [{name: "WhRows", kind: "group", groupFields: ["Warehouse"]}],
                        columns: [{name: "ProdCols", kind: "group", groupFields: ["Product"]}],
                    }],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            const doc = composeSpreadsheetDocument$(plan, res.stream, {templates})

            const rowA = doc.rows.find(r => r.cells[0]?.text === "A")
            const rowB = doc.rows.find(r => r.cells[0]?.text === "B")
            assert(rowA && rowB, "Expected pivot rows A and B")
            // A/X -> 3 / 35, A/Y -> 3 / 30
            assert.equal(rowA.cells.filter(c => c.text === "CROSS").length, 2, "Row A has CROSS for X and Y")
            assert(rowA.cells.some(c => c.value?.raw === 35))
            assert(rowA.cells.some(c => c.value?.raw === 30))
            // B/Y is EMPTY intersection: CROSS marker MUST still appear, and Amount must be null (no value, empty text)!
            assert.equal(rowB.cells.filter(c => c.text === "CROSS").length, 2, "Row B must emit CROSS even on EMPTY B/Y")
            // Columns for B/Y start at c=5 (CROSS), c=6 (Qty), c=7 (Amount)
            const byAmtCell = rowB.cells.find(c => c.c === 7)
            assert(byAmtCell, "Expected B/Y Amount cell")
            assert.equal(byAmtCell.value, undefined, "Empty B/Y intersection must NOT fabricate 0")
            assert.equal(byAmtCell.text, "")
            const xml = readZipEntries(await spreadsheetXlsx(stripExportDetails$(doc))).get("xl/worksheets/sheet1.xml")
            const rows = [...xml.matchAll(/<row r="(\d+)"[^>]*>(.*?)<\/row>/g)]
            const numbers = r => [...rows.find(m => Number(m[1]) === r.r)[2].matchAll(/t="n"><v>([^<]+)<\/v>/g)].map(m => Number(m[1]))
            // Two resources per populated intersection, then the two row totals.
            assert.deepEqual(numbers(rowA), [3, 35, 3, 30, 6, 65])
            assert.deepEqual(numbers(rowB), [4, 40, 4, 40])
        })

        await check("Decimal 0 vs null distinction preserved on OpNo 5 (0 -> raw 0, '0.00')", () => {
            const plan = compileSkdPlan$({
                reportCode: "zero_vs_null",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{
                        name: "Details",
                        kind: "details",
                        detailMode: "records",
                        selection: ["Warehouse", "Product", "Qty", "Amount"],
                    }],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            const doc = composeSpreadsheetDocument$(plan, res.stream, {templates})
            const zeroRow = doc.rows.find(r => r.cells.some(c => c.value?.kind === "number" && c.value.raw === 0 && c.text === "0.00"))
            assert(zeroRow, "OpNo 5 must emit numeric 0 formatted as '0.00', distinct from null")
        })

        await check("Conditional appearance applies ONLY to matching cells (Warehouse='A' -> Amount only)", () => {
            const plan = compileSkdPlan$({
                reportCode: "cond_appear",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{
                        name: "WhGroup",
                        kind: "group",
                        groupFields: ["Warehouse"],
                        totalsPlacement: "begin",
                    }],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            const doc = composeSpreadsheetDocument$(plan, res.stream, {
                conditionalAppearance: [{
                    presentation: "Highlight Warehouse A Amount",
                    filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
                    fields: ["Amount"],
                    style: {backColor: "#FFDC00", bold: true},
                }],
            })
            const rowA = doc.rows.find(r => r.cells.some(c => c.text === "A"))
            const rowB = doc.rows.find(r => r.cells.some(c => c.text === "B"))
            const totalRow = doc.rows.at(-1)
            const fmtOf = cell => doc.formats[cell.format ?? 0]

            const amtA = rowA.cells.find(c => c.value?.raw === 65)
            const qtyA = rowA.cells.find(c => c.value?.raw === 6)
            const amtB = rowB.cells.find(c => c.value?.raw === 40)
            const amtTotal = totalRow.cells.find(c => c.value?.raw === 105)

            assert.equal(fmtOf(amtA).back_color, "#FFDC00", "Warehouse A Amount cell must be highlighted")
            assert.notEqual(fmtOf(qtyA).back_color, "#FFDC00", "Warehouse A Qty cell must NOT be highlighted")
            assert.notEqual(fmtOf(amtB).back_color, "#FFDC00", "Warehouse B Amount cell must NOT be highlighted")
            assert.notEqual(fmtOf(amtTotal).back_color, "#FFDC00", "Grand Total Amount cell must NOT be highlighted")
        })

        await check("Broken templates fail BEFORE emitting document (unknown section, ambiguous, missing param, bad type)", () => {
            const baseInput = {
                reportCode: "broken_tpl",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                default_settings: {structure: [{name: "Details", kind: "details", detailMode: "aggregated"}]},
            }

            // 1. Unknown section
            const pUnknown = compileSkdPlan$({
                ...baseInput,
                field_templates: [{
                    kind: "field", areaRole: "field", templateName: "SummaryTpl",
                    sectionName: "DoesNotExist", priority: 2, field: "Amount", parameters: [],
                }],
            })
            assert.throws(
                () => composeSpreadsheetDocument$(pUnknown, [], {templates}),
                err => err instanceof SkdOutputError$ && err.code === "unknown_template_section" && /DoesNotExist/.test(err.message),
            )

            // 2. Ambiguous binding
            const pAmbig = compileSkdPlan$({
                ...baseInput,
                field_templates: [
                    {kind: "field", areaRole: "field", templateName: "SummaryTpl", sectionName: "CustomAmount", priority: 2, field: "Amount", parameters: []},
                    {kind: "field", areaRole: "field", templateName: "SummaryTpl", sectionName: "CustomAmount", priority: 2, field: "Amount", parameters: []},
                ],
            })
            assert.throws(
                () => composeSpreadsheetDocument$(pAmbig, [], {templates}),
                err => err instanceof SkdOutputError$ && err.code === "ambiguous_template_binding",
            )

            // 3. Missing required parameter
            const pMissingParam = compileSkdPlan$({
                ...baseInput,
                field_templates: [{
                    kind: "field", areaRole: "field", templateName: "SummaryTpl",
                    sectionName: "CustomAmount", priority: 2, field: "Amount", parameters: [],
                }],
            })
            assert.throws(
                () => composeSpreadsheetDocument$(pMissingParam, [], {
                    templates: {
                        SummaryTpl: {
                            template: summaryTemplate,
                            sectionMeta: {
                                CustomAmount: {
                                    name: "CustomAmount",
                                    parameters: [{name: "SumValue", required: true, expectedType: "decimal"}],
                                },
                            },
                        },
                    },
                }),
                err => err instanceof SkdOutputError$ && err.code === "missing_template_parameter" && /SumValue/.test(err.message),
            )

            // 4. Incompatible parameter type
            const pBadType = compileSkdPlan$({
                ...baseInput,
                field_templates: [{
                    kind: "field", areaRole: "field", templateName: "SummaryTpl",
                    sectionName: "CustomAmount", priority: 2, field: "Amount",
                    parameters: [{name: "SumValue", expression: "Warehouse", isDetails: false, required: true, expectedType: "decimal"}],
                }],
            })
            assert.throws(
                () => composeSpreadsheetDocument$(pBadType, [], {templates}),
                err => err instanceof SkdOutputError$ && err.code === "incompatible_template_parameter_type" && /SumValue/.test(err.message),
            )
        })

        await check("The entire category axis turns 45 degrees before shortening labels in both renderers", async () => {
            const full = "Riverside fulfilment centre"
            const narrow = "i".repeat(23)
            const wide = "W".repeat(12)
            for (const chartType of ["bar", "stacked_bar", "line"]) {
                const chart = {
                    chartType, series: [], data: [], showLegend: false, showValues: false,
                    points: [full, narrow, wide, "A & B <C>"].map((label, i) => ({key: String(i), label})),
                }
                const original = structuredClone(chart)
                const printable = mod.renderChartSvgString$(chart)
                const horizontal = mod.buildChartGeometry$(chart)
                assert.equal(horizontal.axis.anchor, "middle")
                assert.equal(horizontal.padBottom, 44)
                assert(horizontal.axis.labels.every(l => l.transform === undefined))
                assert(!printable.includes("rotate("))
                assert(printable.includes(`>${full}</text>`))
                assert(printable.includes(">A &amp; B &lt;C&gt;</text>"))
                // At the same width, 23 narrow glyphs fit but 12 wide ones need the tilt.
                const narrowOnly = {...chart, points: [chart.points[1]]}
                const wideOnly = {...chart, points: [chart.points[2]]}
                assert.equal(mod.buildChartGeometry$(narrowOnly, 168).axis.anchor, "middle")
                assert.equal(mod.buildChartGeometry$(wideOnly, 168).axis.anchor, "end")
                const {axis, padBottom} = mod.buildChartGeometry$(chart, 408)
                assert.equal(axis.step, 80)
                assert.equal(axis.anchor, "end")
                assert(padBottom > horizontal.padBottom)
                assert.deepEqual(axis.labels.map(l => l.text), chart.points.map(p => p.label))
                const svg = mod.renderChartSvgString$(chart, 408)
                for (const label of axis.labels) {
                    assert.equal(label.transform, `rotate(-45 ${label.x} ${axis.y})`)
                    assert(svg.includes(`transform="${label.transform}"`))
                }
                for (const label of axis.labels.slice(0, 3)) assert(svg.includes(`>${label.text}</text>`))
                const single = {...chart, points: [chart.points[0]]}
                const small = mod.buildChartGeometry$(single, 160)
                assert.equal(small.padLeft + small.axis.step + small.padRight, 160)
                assert.equal(small.axis.labels[0].text, full)
                assert.equal(small.axis.anchor, "end")
                assert.deepEqual(chart, original)
            }
        })

        await check("Rotated labels are bounded by the left edge and the height above the legend", async () => {
            const long = "W".repeat(20)
            const chart = {
                chartType: "bar", title: "Warehouses", series: [], data: [],
                points: ["a", "b"].map(key => ({key, label: long})),
            }
            const {axis} = mod.buildChartGeometry$(chart, 248)
            assert.match(axis.labels[0].text, /^W+…$/)
            assert.equal(axis.labels[1].text, long)
            const legend = {...chart, showLegend: true}
            const g = mod.buildChartGeometry$(legend, 248)
            assert.equal(g.axis.labels[0].text, axis.labels[0].text)
            assert.match(g.axis.labels[1].text, /^W+…$/)
            assert(g.plotH >= 100)
            assert(g.axis.y + (g.axis.labels[1].text.length - 1) * 9.44 * Math.SQRT1_2 + 8 < g.height - 25)
            const short = mod.buildChartGeometry$(legend, 248, 240)
            assert(short.axis.labels[1].text.length < g.axis.labels[1].text.length)
            assert(short.plotH >= 100)
            assert.equal(mod.buildChartGeometry$(legend, 248, 400).axis.labels[1].text, long)
        })

        await check("Shortening a warehouse caption never changes the summary, drill-down point or value", async () => {
            const names = [
                "Harbour distribution centre", "North warehouse", "Riverside fulfilment centre",
                "South warehouse", "West cross-dock", "East transit hub", "West cold storage", "Восточный склад приёмки №3",
                "Центральный склад временного хранения готовой продукции северного филиала",
            ]
            const plan = compileSkdPlan$({
                reportCode: "chart_labels", reportName: "Sales by warehouse",
                fields: BASE_FIELDS, formulas: BASE_FORMULAS,
                default_settings: {structure: [{name: "Chart", kind: "chart",
                    chartConfig: {chartType: "bar", pointField: "Warehouse", valueFields: ["Amount"]},
                }]},
            })
            for (const size of [1, 5, 8, 9]) {
                const rows = names.slice(0, size).map((label, i) => ({
                    ...FIVE_OPS[0], Warehouse: val.str(label), OpNo: val.int(i + 1),
                }))
                const {stream} = executeSkdPlan$(plan, rows)
                const chart = stream.find(item => item.kind === "chart").chartData
                const doc = composeSpreadsheetDocument$(plan, stream)
                const svg = decodeURIComponent(doc.drawings[0].source.split(",")[1])
                const {labels, anchor} = mod.buildChartGeometry$(chart).axis
                assert.equal(anchor, size <= 5 ? "middle" : "end")
                assert.equal(svg.match(/transform="rotate\(-45 /g)?.length ?? 0, size <= 5 ? 0 : size)
                for (const [index, point] of chart.points.entries()) {
                    const caption = labels[index].text
                    if (point.label === names[8]) assert.match(caption, /^Центральный.*…$/)
                    else assert.equal(caption, point.label)
                    assert(svg.includes(`>${caption}</text>`))
                    const [name, amount] = doc.rows[index + 2].cells
                    assert.equal(name.value.raw, point.label)
                    assert.equal(Number(amount.value.raw), 20)
                    assert.equal(chart.data.find(d => d.pointKey === point.key).pointLabel, point.label)
                }
                assert.deepEqual(chart.points.map(p => p.label).sort(), names.slice(0, size).sort())
            }
        })

        await check("Axis ellipses preserve graphemes and fit even in very dense charts", async () => {
            const clusters = ["е\u0308", "👨‍👩‍👧", "📦"]
            const chart = {
                chartType: "bar", series: [], data: [],
                points: clusters.map((s, i) => ({key: String(i), label: s.repeat(60)})),
            }
            const {labels} = mod.buildChartGeometry$(chart, 358).axis
            for (const [i, {text}] of labels.entries()) {
                assert(text.endsWith("…"))
                const prefix = text.slice(0, -1)
                assert(prefix.length > 0 && prefix.length < chart.points[i].label.length)
                assert.equal(prefix, clusters[i].repeat(prefix.length / clusters[i].length))
            }
            chart.points = Array.from({length: 80}, (_, i) => ({key: String(i), label: "Main warehouse"}))
            const dense = mod.buildChartGeometry$(chart).axis
            assert(dense.labels.every(l => l.text === "…" && l.textLength > 0 && l.textLength < dense.step))
            for (const chartType of ["pie", "funnel"]) {
                assert.deepEqual(mod.buildChartGeometry$({...chart, chartType}).axis.labels, [])
            }
        })

        await check("An interactive chart reserves its own print row above the numeric summary", async () => {
            const plan = compileSkdPlan$({
                reportCode: "chart_rows", reportName: "Warehouse chart",
                fields: BASE_FIELDS, formulas: BASE_FORMULAS,
                default_settings: {structure: [
                    {name: "Chart", kind: "chart", chartConfig: {
                        chartType: "bar", pointField: "Warehouse", valueFields: ["Amount", "Qty"],
                        showLegend: true, showValues: true,
                    }},
                    {name: "Groups", kind: "group", groupFields: ["Warehouse"]},
                ]},
            })
            const {stream} = executeSkdPlan$(plan, FIVE_OPS)
            const doc = composeSpreadsheetDocument$(plan, stream)
            assert.equal(doc.drawings.length, 1)
            const picture = doc.drawings[0]
            assert.equal(picture.id, mod.skdChartDrawingId$(0))
            const row = doc.rows[picture.anchor.top_row - 1]
            assert(row.height_mm >= picture.anchor.height_mm)
            assert.equal(row.cells.length, 1)
            assert.equal(row.cells[0].value, undefined)
            assert.deepEqual(doc.rows[row.r].cells.map(c => c.text), ["Warehouse", "Amount", "Qty"])
            assert.equal(doc.rows[row.r + 1].cells[1].value.kind, "number")
            assert(doc.rows[row.r + 1].cells[1].details.skd_action$)
            assert(!doc.view_settings.fixed_top_rows)
            assert(doc.page_settings.repeat_rows.from > row.r + 2)
            const clean = stripExportDetails$(doc)
            const html = await standaloneHtml([clean])
            assert.equal((html.match(/<img /g) ?? []).length, 1)
            assert(!html.includes("skd_action$"))
            // SVG rasterization requires a browser. Exercise the numeric worksheet independently in Node.
            const sheet = readZipEntries(await spreadsheetXlsx({...clean, drawings: []})).get("xl/worksheets/sheet1.xml")
            const totals = [...sheet.matchAll(/<row r="[34]"[^>]*>(.*?)<\/row>/g)]
                .map(row => [...row[1].matchAll(/t="n"><v>([^<]+)<\/v>/g)].map(v => Number(v[1])))
            assert.deepEqual(totals, [[65, 6], [40, 4]])
        })

        await check("Export sanitization: XLSX & HTML contain NO skd_action$ or opaque tokens, XLSX has numeric cells", async () => {
            const secretToken = "skd_secret_opaque_deadbeef0123456789"
            const plan = compileSkdPlan$({
                reportCode: "export_test",
                reportName: "Export Verification",
                fields: BASE_FIELDS,
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{name: "WhGroup", kind: "group", groupFields: ["Warehouse"], totalsPlacement: "begin"}],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS, {tokenFactory: () => secretToken})
            const rawDoc = composeSpreadsheetDocument$(plan, res.stream, {templates})
            assert(JSON.stringify(rawDoc).includes("skd_action$"), "In-memory viewer doc carries skd_action$")

            const cleanDoc = stripExportDetails$(rawDoc)
            assert(!JSON.stringify(cleanDoc).includes("skd_action$"), "stripExportDetails$ removes skd_action$")
            assert(!JSON.stringify(cleanDoc).includes(secretToken), "stripExportDetails$ removes opaque token")

            const xlsxBuf = await spreadsheetXlsx(cleanDoc)
            const zip = readZipEntries(xlsxBuf)
            assert(zip.has("xl/worksheets/sheet1.xml"), "XLSX must include sheet1.xml")
            assert(zip.has("xl/sharedStrings.xml"), "XLSX must include sharedStrings.xml")
            const sheetXml = zip.get("xl/worksheets/sheet1.xml")
            assert(/t="n"><v>65<\/v>/.test(sheetXml), "XLSX must store Amount=65 as numeric cell")
            assert(/t="n"><v>105<\/v>/.test(sheetXml), "XLSX must store Grand Total=105 as numeric cell")
            for (const [entryName, text] of zip.entries()) {
                assert(!text.includes("skd_action$"), `XLSX entry ${entryName} must NOT leak skd_action$`)
                assert(!text.includes(secretToken), `XLSX entry ${entryName} must NOT leak opaque token`)
            }

            const typed = structuredClone(cleanDoc)
            typed.rows = [{...typed.rows[0],r:1,cells:[
                {c:1,text:""}, {c:2,text:"",value:{kind:"string",raw:""}},
                {c:3,value:{kind:"number",raw:0}}, {c:4,value:{kind:"date",raw:"2025-01-08T09:00:00"}},
            ]}]
            const typedXml = readZipEntries(await spreadsheetXlsx(stripExportDetails$(typed))).get("xl/worksheets/sheet1.xml")
            assert.match(typedXml, /<c r="A1" s="\d+"\/>/)
            assert.match(typedXml, /<c r="B1" s="\d+" t="s">/)
            assert.match(typedXml, /<c r="C1" s="\d+" t="n"><v>0<\/v>/)
            assert.match(typedXml, /<c r="D1" s="\d+" t="n"><v>45665\.375<\/v>/)

            const html = await standaloneHtml([cleanDoc])
            assert(!html.includes("skd_action$"), "standaloneHtml must NOT leak skd_action$")
            assert(!html.includes(secretToken), "standaloneHtml must NOT leak opaque token")

            const dlHtml = await downloadableHtml([cleanDoc])
            assert(!dlHtml.includes("skd_action$"), "downloadableHtml must NOT leak skd_action$")
            assert(!dlHtml.includes(secretToken), "downloadableHtml must NOT leak opaque token")
        })

        console.log(`\nALL ${passed} SKD OUTPUT TESTS PASSED`)
    } finally {
        cleanup()
    }
}

await runTests()
