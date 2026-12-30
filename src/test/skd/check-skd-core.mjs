import assert from "node:assert/strict"
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"
import {build} from "rolldown"
import {runSkdSql} from "./skd-stand.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const SKD_DIR = path.join(ROOT, "src/platform/skd")
const SQL_FILE = path.join(ROOT, "src/sql/runtime/4700-skd-runtime.sql")

async function loadSkdCore() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-core-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `
        export * from ${JSON.stringify(path.join(SKD_DIR, "expression.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "plan-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "schema-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "executor.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "details-process.ts").replace(/\\/g, "/"))};
    `, "utf8")
    try {
        await build({
            input: entryPath,
            output: {file: bundlePath, format: "esm"},
            logLevel: "silent",
        })
        const mod = await import(pathToFileURL(bundlePath).href)
        return {mod, cleanup: () => rmSync(tmp, {recursive: true, force: true})}
    } catch (err) {
        rmSync(tmp, {recursive: true, force: true})
        throw err
    }
}

const val = {
    str: s => ({kind: "string", raw: s}),
    dec: n => ({kind: "decimal", raw: String(n)}),
    int: n => ({kind: "integer", raw: n}),
    date: d => ({kind: "date", raw: d}),
}
const cond = (field, op, value) => ({kind: "cond", field, op, value})

function makeBaseFields({includeHiddenKey = true} = {}) {
    const fields = [
        {logicalId: 1, field: "Warehouse", dataPath: "Warehouse", title: "Warehouse", valueType: "string", scalarKind: "string", ordinal: 1, origin: null, role: {dimension: true}},
        {logicalId: 2, field: "Product", dataPath: "Product", title: "Product", valueType: "string", scalarKind: "string", ordinal: 2, origin: null, role: {dimension: true}},
        {logicalId: 3, field: "DocDate", dataPath: "DocDate", title: "Date", valueType: "date", scalarKind: "date", ordinal: 3, origin: null, role: {dimension: true}},
        {logicalId: 4, field: "Qty", dataPath: "Qty", title: "Qty", valueType: "decimal", scalarKind: "decimal", ordinal: 4, origin: null, role: null},
        {logicalId: 5, field: "Amount", dataPath: "Amount", title: "Amount", valueType: "decimal", scalarKind: "decimal", ordinal: 5, origin: null, role: null},
    ]
    if (includeHiddenKey) {
        fields.push({
            logicalId: 6, field: "OpNo", dataPath: "OpNo", title: "OpNo",
            valueType: "integer", scalarKind: "integer", ordinal: 6, origin: null, role: null, isHiddenKey: true,
        })
    }
    return fields
}

// 5 operations dataset: totals Qty=10, Amount=105, A=6/65, B=4/40, A/X=3/35, ProductOnly X=7/75 Y=3/30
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
    {dataPath: "Ratio", expression: "Sum(Amount) / Sum(Qty)", scope: "*"},
]

async function runTests() {
    const {mod, cleanup} = await loadSkdCore()
    const {compileSkdPlan$, executeSkdPlan$, parseSkdExpression$, isDecimalZero$} = mod

    let passed = 0
    const check = (name, fn) => {
        fn()
        passed++
        console.log(`  PASS ${name}`)
    }

    try {
        console.log("== SKD Core Compiler & Executor Tests (SKDI-02a, 03a, 03b) ==")

        check("Publication: level formulas in any order, path aliases, invalid definitions & SKB-04 periodAddition", () => {
            const report = name => JSON.parse(readFileSync(path.join(ROOT,"src/test/skd/fixture-app/reports",name+".skd.json"),"utf8"))
            const summary=report("skd_summary_report")
            const publish=source=>mod.compileReportForPublication$(source,{
                reportCode:source.reportCode,reportName:source.reportName,
            })
            const overall={name:"amount$",dataPath:"amount$",expression:"Max(amount$)",scope:"Overall",scopeKind:"overall"}
            const definitions=[...summary.totalFields,overall]
            for(const totalFields of [definitions,[...definitions].reverse()]){
                const source=structuredClone({...summary,totalFields})
                source.fields.find(f=>f.field==="warehouse$").dataPath="store$"
                source.fields.find(f=>f.field==="amount$").dataPath="revenue$"
                const payload=publish(source)
                for(const v of payload.variants.filter(v=>["Default","Pivot","CustomPivot","CustomLayout"].includes(v.name))){
                    const resource=v.resources.find(r=>r.dataPath==="revenue$")
                    assert.equal(resource.formulas.find(f=>f.scopeKind==="overall").ast.fn,"max")
                    assert.equal(resource.formulas.find(f=>f.scopeKind==="universal").ast.fn,"sum")
                    assert.equal(resource.formulas[0].ast.arg.path,"revenue$")
                    if(v.pivot)assert.equal(v.pivot.rowField,"store$")
                    else assert.equal(v.groupFields[0],"store$")
                }
                assert.equal("drilldown_targets" in payload, false, "SKB-01: published payload must NOT carry drilldown_targets")
            }
            for(const expression of ["Max(amount$","Sum(missing$)",""]){
                assert.throws(()=>publish({...summary,totalFields:[...summary.totalFields,{...overall,expression}]}),/invalid_formula|missing|Empty formula/i)
            }
            assert.throws(()=>publish({...summary,totalFields:[...definitions,overall]}),/Conflicting formulas/)
            // SKB-04: compileQuery object result supplies movementSourceSql directly without regex + structure periodAddition populates calendarAddition
            const stockBt = report("skd_stock_bt_report")
            const daily = structuredClone(stockBt)
            const vDaily = daily.variants.find(v => v.name === "Daily")
            if (vDaily?.settings?.balanceConfig) {
                delete vDaily.settings.balanceConfig.calendarAddition
                vDaily.settings.structure = [{
                    id: "g_period",
                    name: "Period",
                    kind: "group",
                    groupFields: ["period$"],
                    periodAddition: {field: "period$", grain: "day", begin: "2025-01-01", end: "2025-01-31"},
                }]
            }
            const pubBal = mod.compileReportForPublication$(daily, {
                reportCode: daily.reportCode,
                reportName: daily.reportName,
                compileQuery: (_lang, q) => ({sql: q, movementSourceSql: "/* ast-movement-sql */ SELECT 1"}),
            })
            const compDaily = pubBal.variants.find(v => v.name === "Daily")
            assert.equal(compDaily.balanceConfig.movementSourceSql, "/* ast-movement-sql */ SELECT 1")
            assert.equal(compDaily.balanceConfig.calendarAddition.grain, "day")
            assert.equal(compDaily.balanceConfig.calendarAddition.field, "period$")
        })

        check("Wave 3 SKB-11: DataCompositionDetailsProcess 6 actions (Filter eq/in, Order toggle, Group, ApplyAppearance, UserSettings vs Settings)", () => {
            const fields = makeBaseFields()
            const catalog = [
                {
                    userSettingId: "u-wh",
                    kind: "filter_item",
                    presentation: "Warehouse",
                    fieldPath: "Warehouse",
                    fieldIds: [1],
                    effectiveViewMode: "quick_access",
                    use: false,
                },
            ]
            // 1. Filter single value on field with matching UserSetting -> updates UserSettings!
            const f1 = mod.applyDetailsProcessAction$({
                action: "filter",
                field: "Warehouse",
                values: [val.str("A")],
                currentSettings: {},
                userSettingsCatalog: catalog,
                fields,
            })
            assert.equal(f1.target, "user_settings")
            assert.equal(f1.nextOverrides[0].userSettingId, "u-wh")
            assert.equal(f1.nextOverrides[0].op, "eq")
            assert.equal(f1.nextOverrides[0].value.raw, "A")

            // 2. Multi-select Filter -> `in` (in_list) targeting Settings when no matching UserSetting
            const f2 = mod.applyDetailsProcessAction$({
                action: "filter",
                field: "Product",
                values: [val.str("X"), val.str("Y"), val.str("X")],
                currentSettings: {},
                userSettingsCatalog: catalog,
                fields,
            })
            assert.equal(f2.target, "settings")
            assert.equal(f2.nextSettings.filter[0].op, "in")
            assert.equal(f2.nextSettings.filter[0].value.length, 2)

            // 3. Order toggles asc -> desc on header click
            const o1 = mod.applyDetailsProcessAction$({
                action: "order",
                field: "Amount",
                currentSettings: {},
                fields,
            })
            assert.deepEqual(o1.nextSettings.order, [{field: "Amount", dir: "asc"}])
            const o2 = mod.applyDetailsProcessAction$({
                action: "order",
                field: "Amount",
                currentSettings: o1.nextSettings,
                fields,
            })
            assert.deepEqual(o2.nextSettings.order, [{field: "Amount", dir: "desc"}])

            // 4. Group adds grouping level and disables pivot
            const g1 = mod.applyDetailsProcessAction$({
                action: "group",
                field: "Product",
                currentSettings: {groupFields: ["Warehouse"]},
                fields,
            })
            assert.equal(g1.target, "settings")
            assert.deepEqual(g1.nextSettings.groupFields, ["Warehouse", "Product"])
            assert.equal(g1.nextSettings.pivot, null)

            // 5. ApplyAppearance adds conditional highlight rule
            const a1 = mod.applyDetailsProcessAction$({
                action: "apply_appearance",
                field: "Warehouse",
                values: [val.str("A")],
                currentSettings: {},
                fields,
            })
            assert.equal(a1.nextSettings.appearance.length, 1)
            assert.equal(a1.nextSettings.appearance[0].filter[0].field, "Warehouse")
            assert.equal(a1.nextSettings.appearance[0].filter[0].op, "eq")
        })

        check("Summary & Operations 5-row dataset: 105, A=6/65, B=4/40, A/X=3/35, exact Ratio", () => {
            const plan = compileSkdPlan$({
                reportCode: "sales_summary",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [
                        {
                            name: "WarehouseGroup",
                            kind: "group",
                            groupFields: ["Warehouse"],
                            children: [
                                {name: "ProductGroup", kind: "group", groupFields: ["Product"]},
                            ],
                        },
                    ],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            assert.equal(res.meta.overflow, false)

            const total = res.stream.find(i => i.kind === "total")
            assert.equal(total.values.Qty.raw, "10")
            assert.equal(total.values.Amount.raw, "105")
            assert.equal(total.values.Ratio.raw, "10.5")

            const whFooters = res.stream.filter(i => i.kind === "group_footer" && i.nodeName === "WarehouseGroup")
            const whA = whFooters.find(i => i.values.Warehouse.raw === "A")
            const whB = whFooters.find(i => i.values.Warehouse.raw === "B")
            assert.equal(whA.values.Qty.raw, "6")
            assert.equal(whA.values.Amount.raw, "65")
            assert.equal(whA.values.Ratio.raw, "10.833333333333333333333333333")
            assert.equal(whB.values.Qty.raw, "4")
            assert.equal(whB.values.Amount.raw, "40")

            const prodFooters = res.stream.filter(i => i.kind === "group_footer" && i.nodeName === "ProductGroup")
            const ax = prodFooters.find(i => i.rowKey.Warehouse.raw === "A" && i.rowKey.Product.raw === "X")
            assert.equal(ax.values.Qty.raw, "3")
            assert.equal(ax.values.Amount.raw, "35")
            assert.equal(ax.values.Ratio.raw, "11.666666666666666666666666667")
        })

        check("ProductOnly grouping: X=7/75, Y=3/30, Total=105", () => {
            const plan = compileSkdPlan$({
                reportCode: "product_only",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{name: "ProductOnly", kind: "group", groupFields: ["Product"]}],
                },
            })
            const res = executeSkdPlan$(plan, FIVE_OPS)
            const footers = res.stream.filter(i => i.kind === "group_footer")
            assert.equal(footers.find(f => f.values.Product.raw === "X").values.Qty.raw, "7")
            assert.equal(footers.find(f => f.values.Product.raw === "X").values.Amount.raw, "75")
            assert.equal(footers.find(f => f.values.Product.raw === "Y").values.Qty.raw, "3")
            assert.equal(footers.find(f => f.values.Product.raw === "Y").values.Amount.raw, "30")
            assert.equal(res.stream.find(i => i.kind === "total").values.Amount.raw, "105")
        })

        check("records mode preserves ops 1 & 2 (20 & 15) with hidden OpNo vs aggregated mode (3/35)", () => {
            const recPlan = compileSkdPlan$({
                reportCode: "ops_records",
                fields: makeBaseFields({includeHiddenKey: true}),
                recordKeyFields: ["OpNo"],
                formulas: BASE_FORMULAS,
                default_settings: {
                    detailMode: "records",
                    structure: [{
                        name: "WH", kind: "group", groupFields: ["Warehouse"],
                        children: [{name: "PR", kind: "group", groupFields: ["Product"], children: [{name: "Det", kind: "details", detailMode: "records"}]}],
                    }],
                },
            })
            assert.equal(recPlan.hasReliableRecordKey, true)
            assert.ok(recPlan.hiddenDependencyFields.includes("OpNo"))
            const recRes = executeSkdPlan$(recPlan, FIVE_OPS)
            const axDetails = recRes.stream.filter(i => i.kind === "detail" && i.rowKey.Warehouse.raw === "A" && i.rowKey.Product.raw === "X")
            assert.equal(axDetails.length, 2)
            assert.deepEqual(axDetails.map(d => d.values.Amount.raw), ["20", "15"])
            assert.ok(!axDetails[0].columns.includes("OpNo"), "Hidden OpNo must NOT appear in visible columns")

            // Missing record key warns cleanly
            const noKeyPlan = compileSkdPlan$({
                reportCode: "ops_no_key",
                fields: makeBaseFields({includeHiddenKey: false}),
                default_settings: {
                    detailMode: "records",
                    structure: [{name: "Det", kind: "details", detailMode: "records"}],
                },
            })
            assert.equal(noKeyPlan.hasReliableRecordKey, false)
            assert.ok(noKeyPlan.diagnostics.some(d => d.code === "missing_record_key"))

            // Aggregated mode coalesces A/X into one row 3/35
            const aggPlan = compileSkdPlan$({
                reportCode: "ops_agg",
                fields: makeBaseFields({includeHiddenKey: true}),
                formulas: BASE_FORMULAS,
                default_settings: {
                    detailMode: "aggregated",
                    structure: [{name: "Det", kind: "details", detailMode: "aggregated", selection: ["Warehouse", "Product", "Qty", "Amount"]}],
                },
            })
            const aggRes = executeSkdPlan$(aggPlan, FIVE_OPS)
            const axAgg = aggRes.stream.find(i => i.kind === "detail" && i.values.Warehouse.raw === "A" && i.values.Product.raw === "X")
            assert.equal(axAgg.values.Qty.raw, "3")
            assert.equal(axAgg.values.Amount.raw, "35")
        })

        check("2D Pivot: empty B/Y preserves coords & null, transpose parity, DetailsDAG 2 parents", () => {
            const makePivotPlan = (rowField, colField) => compileSkdPlan$({
                reportCode: "pivot",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{
                        name: "Matrix", kind: "table",
                        rows: [{name: "Rows", kind: "group", groupFields: [rowField]}],
                        columns: [{name: "Cols", kind: "group", groupFields: [colField]}],
                    }],
                },
            })
            const res1 = executeSkdPlan$(makePivotPlan("Warehouse", "Product"), FIVE_OPS)
            const res2 = executeSkdPlan$(makePivotPlan("Product", "Warehouse"), FIVE_OPS)

            const byCell = res1.stream.find(i => i.kind === "pivot_row" && i.axis === "both" && i.rowKey.Warehouse.raw === "B" && i.colKey.Product.raw === "Y")
            assert.ok(byCell, "Empty intersection B/Y must be emitted")
            assert.equal(byCell.isEmptyIntersection, true)
            assert.equal(byCell.values.Amount.kind, "null")
            assert.equal(byCell.values.Amount.raw, null)

            const dagNode = res1.detailsGraph[byCell.detailNodeId]
            assert.equal(dagNode.kind, "intersection")
            assert.equal(dagNode.parentIds.length, 2, "Pivot cell DetailsDAG node must have 2 parents")

            // Transpose parity
            assert.equal(res1.stream.find(i => i.kind === "total").values.Amount.raw, "105")
            assert.equal(res2.stream.find(i => i.kind === "total").values.Amount.raw, "105")
            assert.equal(res1.stream.find(i => i.kind === "total").values.Ratio.raw, res2.stream.find(i => i.kind === "total").values.Ratio.raw)
        })

        check("Empty period (April) & unmatched Warehouse Z produce no fabricated 0", () => {
            const aprPlan = compileSkdPlan$({
                reportCode: "empty_apr",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    filter: [
                        cond("DocDate", "ge", val.date("2026-04-01")),
                        cond("DocDate", "le", val.date("2026-04-30")),
                    ],
                },
            })
            const aprRes = executeSkdPlan$(aprPlan, FIVE_OPS)
            assert.equal(aprRes.meta.rowCount, 0)
            assert.equal(aprRes.stream.find(i => i.kind === "total").values.Amount, undefined)

            const zPlan = compileSkdPlan$({
                reportCode: "wh_z",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {filter: [cond("Warehouse", "eq", val.str("Z"))]},
            })
            const zRes = executeSkdPlan$(zPlan, FIVE_OPS)
            assert.equal(zRes.meta.rowCount, 0)
            assert.equal(Object.keys(zRes.stream.find(i => i.kind === "total").values).length, 0)

            // Distinct decimal("0") vs null check on Op 5
            const detPlan = compileSkdPlan$({
                reportCode: "zero_vs_null",
                fields: makeBaseFields(),
                default_settings: {structure: [{name: "D", kind: "details", detailMode: "records"}]},
            })
            const detRes = executeSkdPlan$(detPlan, FIVE_OPS)
            const op5 = detRes.stream.find(i => i.kind === "detail" && i.values.Amount.raw === "0")
            assert.ok(isDecimalZero$(op5.values.Amount))
            assert.equal(op5.values.Amount.kind, "decimal")
        })

        check("Date range sums: 85 / 65 / 155", () => {
            const dateRows = [
                {Warehouse: val.str("A"), Product: val.str("X"), DocDate: val.date("2026-01-15"), Qty: val.dec("1"), Amount: val.dec("20")},
                {Warehouse: val.str("A"), Product: val.str("Y"), DocDate: val.date("2026-02-10"), Qty: val.dec("2"), Amount: val.dec("65")},
                {Warehouse: val.str("B"), Product: val.str("X"), DocDate: val.date("2026-03-10"), Qty: val.dec("3"), Amount: val.dec("70")},
            ]
            const runRange = (ge, le) => {
                const p = compileSkdPlan$({
                    reportCode: "dates",
                    fields: makeBaseFields(),
                    formulas: BASE_FORMULAS,
                    default_settings: {filter: [cond("DocDate", "ge", val.date(ge)), cond("DocDate", "le", val.date(le))]},
                })
                return executeSkdPlan$(p, dateRows).stream.find(i => i.kind === "total").values.Amount.raw
            }
            assert.equal(runRange("2026-01-01", "2026-02-28"), "85")
            assert.equal(runRange("2026-02-01", "2026-02-28"), "65")
            assert.equal(runRange("2026-01-01", "2026-03-31"), "155")
        })

        check("All 3 filter levels: dataset=40, nested Product keeps A=65/Total=105, top-level P11=65", () => {
            // Level 1: dataset Amount > 30 => 40
            const l1 = compileSkdPlan$({
                reportCode: "f1",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {filter: [cond("Amount", "gt", val.dec(30))]},
            })
            assert.equal(executeSkdPlan$(l1, FIVE_OPS).stream.find(i => i.kind === "total").values.Amount.raw, "40")

            // Level 2: nested Product Sum(Amount) > 30 hides A/Y while keeping A=65 & Total=105
            const l2 = compileSkdPlan$({
                reportCode: "f2",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{
                        name: "WH", kind: "group", groupFields: ["Warehouse"],
                        children: [{
                            name: "PR", kind: "group", groupFields: ["Product"],
                            groupFilter: [cond("Sum(Amount)", "gt", val.dec(30))],
                        }],
                    }],
                },
            })
            const r2 = executeSkdPlan$(l2, FIVE_OPS)
            const ayNode = r2.stream.find(i => i.kind === "group_footer" && i.nodeName === "PR" && i.rowKey.Warehouse.raw === "A" && i.rowKey.Product.raw === "Y")
            assert.equal(ayNode, undefined, "A/Y (30) must be hidden by Sum(Amount) > 30")
            const whA = r2.stream.find(i => i.kind === "group_footer" && i.nodeName === "WH" && i.rowKey.Warehouse.raw === "A")
            assert.equal(whA.values.Amount.raw, "65", "Parent A stays 65")
            assert.equal(r2.stream.find(i => i.kind === "total").values.Amount.raw, "105", "Grand total stays 105")

            // Level 3: top-level Warehouse Sum(Amount) > 50 => P11 Total = 65
            const l3 = compileSkdPlan$({
                reportCode: "f3",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    structure: [{
                        name: "WH", kind: "group", groupFields: ["Warehouse"],
                        groupFilter: [cond("Sum(Amount)", "gt", val.dec(50))],
                    }],
                },
            })
            const r3 = executeSkdPlan$(l3, FIVE_OPS)
            assert.equal(r3.stream.find(i => i.kind === "total").values.Amount.raw, "65")
        })

        check("Compiler: variant mismatch, fixed filter conflict, compatible merge (A/X=35), template & drilldown validation", () => {
            // Variant mismatch + fixed conflict
            const p1 = compileSkdPlan$({
                reportCode: "variants_test",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {filter: [cond("Warehouse", "eq", val.str("B"))]},
                variants: [{
                    name: "Main",
                    settings: {fixedFilter: [cond("Warehouse", "eq", val.str("A"))]},
                }],
            }, {
                userSettings: {filter: [cond("Warehouse", "eq", val.str("B"))]},
            })
            assert.ok(p1.variantsMismatchDiagnostic)
            assert.ok(p1.diagnostics.some(d => d.code === "fixed_filter_conflict"))
            // Fixed filter NOT weakened -> conjunction A AND B yields empty!
            assert.equal(executeSkdPlan$(p1, FIVE_OPS).meta.rowCount, 0)

            // Compatible fixed A + user X => 35
            const p2 = compileSkdPlan$({
                reportCode: "compat_test",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                variants: [{
                    name: "Main",
                    settings: {fixedFilter: [cond("Warehouse", "eq", val.str("A"))]},
                }],
            }, {
                userSettings: {filter: [cond("Product", "eq", val.str("X"))]},
            })
            assert.equal(executeSkdPlan$(p2, FIVE_OPS).stream.find(i => i.kind === "total").values.Amount.raw, "35")

            // Template binding validation (SKB-01: no platform drillDownTargets)
            const p3 = compileSkdPlan$({
                reportCode: "validation_test",
                fields: makeBaseFields(),
                templates: [{name: "T1", sections: [{name: "Header", parameters: [{name: "Count", required: true, expectedType: "integer"}]}]}],
                field_templates: [
                    {kind: "field", areaRole: "field", templateName: "T1", sectionName: "NoSuchSection", priority: 2, field: "Amount", parameters: []},
                    {kind: "field", areaRole: "field", templateName: "T1", sectionName: "Header", priority: 1, field: "Amount", parameters: []},
                    {kind: "field", areaRole: "field", templateName: "T1", sectionName: "Header", priority: 3, groupName: "WH", field: "Amount", parameters: [{name: "Count", expression: "Warehouse", isDetails: false, required: true}]},
                ],
            })
            assert.ok(p3.diagnostics.some(d => d.code === "unknown_template_section"))
            assert.ok(p3.diagnostics.some(d => d.code === "missing_template_parameter"))
            assert.ok(p3.diagnostics.some(d => d.code === "incompatible_template_parameter_type"))
            assert.equal(p3.templates[0].priority, 3)
            assert.equal("drillDownTargets" in p3, false)
        })

        check("rowLimit overflow omits fake grand total; >1000 rows totals & drilldown include beyond page 1", () => {
            const bigRows = []
            for (let i = 1; i <= 1250; i++) {
                bigRows.push({
                    OpNo: val.int(i),
                    Warehouse: val.str(i <= 600 ? "A" : "B"),
                    Product: val.str(i % 2 === 0 ? "X" : "Y"),
                    DocDate: val.date("2026-01-15"),
                    Qty: val.dec("1"),
                    Amount: val.dec("2"),
                })
            }
            const overflowPlan = compileSkdPlan$({reportCode: "big_ov", fields: makeBaseFields(), formulas: BASE_FORMULAS, rowLimit: 1000})
            const ovRes = executeSkdPlan$(overflowPlan, bigRows)
            assert.equal(ovRes.meta.overflow, true)
            assert.equal(ovRes.stream.find(i => i.kind === "total"), undefined, "Must NOT emit fake grand total on overflow")

            const fullPlan = compileSkdPlan$({
                reportCode: "big_ok", fields: makeBaseFields(), formulas: BASE_FORMULAS, rowLimit: 5000,
                default_settings: {structure: [{name: "WH", kind: "group", groupFields: ["Warehouse"]}]},
            })
            const fullRes = executeSkdPlan$(fullPlan, bigRows)
            assert.equal(fullRes.meta.overflow, false)
            assert.equal(fullRes.meta.rowCount, 1250)
            assert.equal(fullRes.stream.find(i => i.kind === "total").values.Amount.raw, "2500")
            const whB = fullRes.stream.find(i => i.kind === "group_footer" && i.rowKey.Warehouse.raw === "B")
            assert.equal(whB.values.Qty.raw, "650", "Must include all rows beyond page 1")
            assert.equal(whB.values.Amount.raw, "1300")
        })

        // -------------------------------------------------------------------
        // PostgreSQL 18 runtime SQL tests (4700-skd-runtime.sql)
        // -------------------------------------------------------------------
        console.log("== PG 18 Runtime SQL Tests (4700-skd-runtime.sql in skd_core_test) ==")
        const schema = "skd_core_test"
        const runtimeSql = readFileSync(SQL_FILE, "utf8")
        runSkdSql(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema};`)
        try {
            // Minimal prerequisite types/tables/proc matching runtime SQL contracts
            runSkdSql(`
                CREATE DOMAIN a_auth_user_uuid AS uuid CHECK (RIGHT(VALUE::text, 4) = '0001');
                CREATE DOMAIN a_site_ref AS uuid;
                CREATE TYPE a_ctx AS (
                    is_debug boolean,
                    proc text,
                    request_mode text,
                    email text,
                    current_user_ref a_auth_user_uuid,
                    real_user_ref a_auth_user_uuid,
                    site a_site_ref,
                    dispatch_target text,
                    request_id uuid,
                    session_id uuid,
                    hook jsonb,
                    client_ip inet
                );
                CREATE TYPE a_result AS (
                    failed boolean,
                    msg text[],
                    user_substitution_allowed boolean
                );
                CREATE PROCEDURE a_log_error(INOUT log text[], INOUT failed boolean, IN message text)
                LANGUAGE plpgsql AS $$
                BEGIN
                    failed := true;
                    log := array_append(coalesce(log, ARRAY[]::text[]), message);
                END;
                $$;
                CREATE TABLE a_runtime_publication (
                    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
                    pg_version bigint NOT NULL CHECK (pg_version > 0)
                );
                INSERT INTO a_runtime_publication VALUES (true, 7);
                CREATE TABLE a_auth_user (
                    id a_auth_user_uuid PRIMARY KEY,
                    email text NOT NULL,
                    dba boolean NOT NULL DEFAULT false,
                    dev boolean NOT NULL DEFAULT false
                );
                INSERT INTO a_auth_user VALUES
                    ('00000000-0000-0000-0000-000000010001', 'u1@t', true, false),
                    ('00000000-0000-0000-0000-000000020001', 'u2@t', false, false);
                CREATE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
                CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx, known_epoch text DEFAULT NULL)
                RETURNS jsonb LANGUAGE sql STABLE AS $$
                    SELECT jsonb_build_object('types', jsonb_build_object('111', 1));
                $$;

                -- Synthetic fact table with RLS enforcing r1_runtime isolation!
                CREATE TABLE skd_sales (
                    id integer PRIMARY KEY,
                    warehouse text NOT NULL,
                    product text NOT NULL,
                    qty numeric(15,3) NOT NULL,
                    amount numeric(15,2) NOT NULL,
                    owner_ref uuid NOT NULL
                );
                INSERT INTO skd_sales VALUES
                    (1, 'A', 'X', 2, 20, '00000000-0000-0000-0000-000000010001'),
                    (2, 'A', 'X', 1, 15, '00000000-0000-0000-0000-000000010001'),
                    (3, 'A', 'Y', 3, 30, '00000000-0000-0000-0000-000000010001'),
                    (4, 'B', 'X', 4, 40, '00000000-0000-0000-0000-000000010001'),
                    (5, 'B', 'Secret', 9, 999, '00000000-0000-0000-0000-000000020001');
                ALTER TABLE skd_sales ENABLE ROW LEVEL SECURITY;
                CREATE POLICY skd_sales_rls ON skd_sales FOR SELECT TO r1_runtime
                    USING (owner_ref = nullif(current_setting('r1.current_user_ref', true), '')::uuid);
                GRANT USAGE ON SCHEMA ${schema} TO r1_runtime;
                GRANT SELECT ON skd_sales TO r1_runtime;
            `, {schema})

            // Install 4700-skd-runtime.sql TWICE to verify idempotency!
            runSkdSql(runtimeSql, {schema})
            runSkdSql(runtimeSql, {schema})

            // Test a_execute_rls_skd_query (RLS enforced + overflow detection)
            const rlsOut = JSON.parse(runSkdSql(`
                SELECT set_config('r1.current_user_ref', '00000000-0000-0000-0000-000000010001', false);
                SELECT a_execute_rls_skd_query(
                    'SELECT warehouse, product, qty, amount FROM skd_sales ORDER BY id',
                    '${schema}',
                    '{}'::jsonb,
                    10
                )::text;
            `, {schema}).split("\n").pop())
            assert.equal(rlsOut.overflow, false)
            assert.equal(rlsOut.rows.length, 4, "RLS must hide user2's secret row (999)")

            const ovOut = JSON.parse(runSkdSql(`
                SELECT set_config('r1.current_user_ref', '00000000-0000-0000-0000-000000010001', false);
                SELECT a_execute_rls_skd_query(
                    'SELECT id FROM skd_sales ORDER BY id',
                    '${schema}',
                    '{}'::jsonb,
                    2
                )::text;
            `, {schema}).split("\n").pop())
            assert.equal(ovOut.overflow, true)
            assert.equal(ovOut.limit, 2)
            assert.equal(ovOut.rows, undefined)

            // SKM-04: '$200' string literal must NOT switch 1-param SQL to 2-param USING
            const dollarLitOut = JSON.parse(runSkdSql(`
                SELECT set_config('r1.current_user_ref', '00000000-0000-0000-0000-000000010001', false);
                SELECT a_execute_rls_skd_query(
                    $$SELECT '$200'::text AS label$, ($1->>'tag')::text AS tag$ -- $2 in comment$$,
                    '${schema}',
                    '{"tag":"ok"}'::jsonb,
                    10
                )::text;
            `, {schema}).split("\n").pop())
            assert.equal(dollarLitOut.overflow, false)
            assert.equal(dollarLitOut.rows[0].label$, "$200")
            assert.equal(dollarLitOut.rows[0].tag$, "ok")

            // SKM-05: 5,000 rows aggregation must run in O(N) (well under 1000ms)
            const tPerfStart = Date.now()
            const perfOut = JSON.parse(runSkdSql(`
                SELECT a_execute_rls_skd_query(
                    'SELECT g AS id$, ''row_'' || g AS label$ FROM generate_series(1, 5000) AS g',
                    '${schema}',
                    '{}'::jsonb,
                    10000,
                    1
                )::text;
            `, {schema}).split("\n").pop())
            const perfMs = Date.now() - tPerfStart
            assert.equal(perfOut.overflow, false)
            assert.equal(perfOut.rows.length, 5000)
            assert.equal(perfOut.rows[0].id$, 1)
            assert.equal(perfOut.rows[4999].id$, 5000)
            assert(perfMs < 1500, `Expected 5000-row O(N) query < 1500ms, took ${perfMs}ms`)

            // Evaluate compiled rules against the actual four visible rows. The single-axis
            // rule applies to descendants unless the full path has its own definition.
            const levelRules = [
                ["universal","*","Sum(amount)"], ["field_path","warehouse","Max(amount)"],
                ["field_path","warehouse.product","Min(amount)"], ["overall","Overall","Max(amount)"],
            ].map(([scopeKind,scope,expression])=>({scopeKind,scope,ast:parseSkdExpression$(expression)}))
            for(const formulas of [levelRules,levelRules.slice().reverse()]) {
                const result = JSON.parse(runSkdSql(`
                    WITH args AS (SELECT $rules$${JSON.stringify({formulas})}$rules$::jsonb AS r,
                         $rows$${JSON.stringify(rlsOut.rows)}$rows$::jsonb AS all_rows),
                    groups AS (SELECT *, jsonb_path_query_array(all_rows,'$[*] ? (@.warehouse == "A")') a,
                         jsonb_path_query_array(all_rows,'$[*] ? (@.product == "X")') x,
                         jsonb_path_query_array(all_rows,'$[*] ? (@.warehouse == "A" && @.product == "X")') ax FROM args)
                    SELECT jsonb_build_array(
                        a_skd_eval_agg(a_skd_resource_ast(r,ARRAY['warehouse']),a),
                        a_skd_eval_agg(a_skd_resource_ast(r,ARRAY['product']),x),
                        a_skd_eval_agg(a_skd_resource_ast(r,ARRAY['warehouse','product']),ax),
                        a_skd_eval_agg(a_skd_resource_ast(r,ARRAY['product','warehouse']),ax),
                        a_skd_eval_agg(a_skd_resource_ast(r,ARRAY['warehouse','other']),ax),
                        a_skd_eval_agg(a_skd_resource_ast(r,ARRAY[]::text[],true),all_rows)
                    ) FROM groups;
                `,{schema}))
                assert.deepEqual(result.map(x=>Number(x.raw)),[30,75,15,20,20,40])
            }

            // Test a_skd_eval_agg exact numeric matching expression.ts
            const ratioAst = JSON.stringify(parseSkdExpression$("Sum(Amount) / Sum(Qty)"))
            const pgEval = JSON.parse(runSkdSql(`
                SELECT jsonb_build_object(
                    'ax', a_skd_eval_agg('${ratioAst}'::jsonb, '[{"Amount":{"kind":"decimal","raw":"20"},"Qty":{"kind":"decimal","raw":"2"}},{"Amount":{"kind":"decimal","raw":"15"},"Qty":{"kind":"decimal","raw":"1"}}]'::jsonb),
                    'a',  a_skd_eval_agg('${ratioAst}'::jsonb, '[{"Amount":20,"Qty":2},{"Amount":15,"Qty":1},{"Amount":30,"Qty":3}]'::jsonb),
                    'all',a_skd_eval_agg('${ratioAst}'::jsonb, '[{"Amount":20,"Qty":2},{"Amount":15,"Qty":1},{"Amount":30,"Qty":3},{"Amount":40,"Qty":4}]'::jsonb),
                    'dz', a_skd_eval_agg('${ratioAst}'::jsonb, '[{"Amount":10,"Qty":0}]'::jsonb),
                    'emp',a_skd_eval_agg('${ratioAst}'::jsonb, '[]'::jsonb),
                    'z',  a_skd_eval_agg('{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"Amount"}}'::jsonb, '[{"Amount":{"kind":"decimal","raw":"0"}}]'::jsonb)
                )::text;
            `, {schema}))
            assert.equal(pgEval.ax.raw, "11.666666666666666666666666667")
            assert.equal(pgEval.a.raw, "10.833333333333333333333333333")
            assert.equal(pgEval.all.raw, "10.5")
            assert.equal(pgEval.dz.kind, "null")
            assert.equal(pgEval.emp.kind, "null")
            assert.equal(pgEval.z.kind, "decimal")
            assert.equal(pgEval.z.raw, "0")

            // Test a_call_skd_report full flow (execute, drilldown, user isolation, settings weakening guard)
            runSkdSql(`
                INSERT INTO a_skd_report_map (site, report_code, type_code, report_name, schema_version, query_sql, public_fields, fixed_settings, drilldown_targets)
                VALUES (
                    '00000000-0000-0000-0000-000000000001',
                    'sales_rep',
                    111,
                    'Sales Report',
                    7,
                    'SELECT warehouse, product, qty, amount FROM skd_sales ORDER BY id',
                    '[{"path":"warehouse"},{"path":"product"},{"path":"qty"},{"path":"amount"}]'::jsonb,
                    '{"filter":[{"field":"warehouse","op":"eq","value":{"kind":"string","raw":"A"}}]}'::jsonb,
                    '[{"name":"ToDetail","targetReport":"sales_rep","mappings":[{"sourceField":"warehouse","targetField":"warehouse"}]}]'::jsonb
                );
            `, {schema})

            const procRes = JSON.parse(runSkdSql(`
                SELECT set_config('r1.current_user_ref', '00000000-0000-0000-0000-000000010001', false);
                DO $$
                DECLARE
                    v_ctx a_ctx;
                    v_res a_result;
                    v_exec jsonb;
                    v_drill jsonb;
                    v_save_bad jsonb;
                    v_res_bad a_result;
                    v_bad_bool a_result;
                    v_bad_win a_result;
                    v_bad_ver a_result;
                    v_bad_out jsonb;
                    v_save_ok jsonb;
                    v_read jsonb;
                    v_other_ctx a_ctx;
                    v_other_res a_result;
                    v_other_drill jsonb;
                    v_close jsonb;
                BEGIN
                    v_ctx := ROW(false,'skd_report','www','u1@t','00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-000000000001',NULL,NULL,NULL,NULL,NULL)::a_ctx;
                    v_res := ROW(false, ARRAY[]::text[], false)::a_result;
                    CALL a_call_skd_report(v_ctx, v_res, '{"action":"execute","reportCode":"sales_rep","windowId":"w1","contextKeys":{"warehouse":"A"}}'::jsonb, v_exec);
                    IF v_res.failed THEN RAISE EXCEPTION 'execute failed: %', v_res.msg; END IF;

                    -- SKM-13: malformed JSON types/lengths return clean a_log_error instead of unhandled 22P02/23514
                    v_bad_bool := ROW(false, ARRAY[]::text[], false)::a_result;
                    CALL a_call_skd_report(v_ctx, v_bad_bool, '{"action":"execute","reportCode":"sales_rep","includeDeveloperDiagnostics":"notabool"}'::jsonb, v_bad_out);
                    v_bad_win := ROW(false, ARRAY[]::text[], false)::a_result;
                    CALL a_call_skd_report(v_ctx, v_bad_win, jsonb_build_object('action','execute','reportCode','sales_rep','windowId',repeat('x',200)), v_bad_out);
                    v_bad_ver := ROW(false, ARRAY[]::text[], false)::a_result;
                    CALL a_call_skd_report(v_ctx, v_bad_ver, '{"action":"settings_save","reportCode":"sales_rep","schemaVersion":"notanint","settings":{}}'::jsonb, v_bad_out);

                    -- Drilldown with same user succeeds and enforces fixed filter A
                    CALL a_call_skd_report(v_ctx, v_res, jsonb_build_object('action','drilldown','windowId','w1','sourceResultId',v_exec->'meta'->>'resultId','actionToken',v_exec->>'actionToken'), v_drill);
                    IF v_res.failed THEN RAISE EXCEPTION 'drilldown failed: %', v_res.msg; END IF;

                    -- Drilldown by OTHER user MUST fail!
                    v_other_ctx := ROW(false,'skd_report','www','u2@t','00000000-0000-0000-0000-000000020001','00000000-0000-0000-0000-000000020001','00000000-0000-0000-0000-000000000001',NULL,NULL,NULL,NULL,NULL)::a_ctx;
                    v_other_res := ROW(false, ARRAY[]::text[], false)::a_result;
                    CALL a_call_skd_report(v_other_ctx, v_other_res, jsonb_build_object('action','drilldown','windowId','w1','sourceResultId',v_exec->'meta'->>'resultId','actionToken',v_exec->>'actionToken'), v_other_drill);

                    -- Settings save weakening fixed filter MUST fail!
                    v_res_bad := ROW(false, ARRAY[]::text[], false)::a_result;
                    CALL a_call_skd_report(v_ctx, v_res_bad, '{"action":"settings_save","reportCode":"sales_rep","schemaVersion":7,"settings":{"filter":[{"field":"warehouse","op":"eq","value":"B"}]}}'::jsonb, v_save_bad);

                    -- Settings save compatible succeeds
                    CALL a_call_skd_report(v_ctx, v_res, '{"action":"settings_save","reportCode":"sales_rep","schemaVersion":7,"settings":{"filter":[{"field":"product","op":"eq","value":"X"}]}}'::jsonb, v_save_ok);
                    CALL a_call_skd_report(v_ctx, v_res, '{"action":"settings_read","reportCode":"sales_rep"}'::jsonb, v_read);
                    CALL a_call_skd_report(v_ctx, v_res, jsonb_build_object('action','close_result','resultId',v_exec->'meta'->>'resultId'), v_close);

                    PERFORM set_config('skd.test_out', jsonb_build_object(
                        'token', v_exec->>'actionToken',
                        'rawRowsLen', jsonb_array_length(v_exec->'rows'),
                        'execCount', (v_exec->'meta'->>'rowCount')::int,
                        'drillCount', (v_drill->>'rowCount')::int,
                        'otherUserFailed', v_other_res.failed,
                        'weakenFailed', v_res_bad.failed,
                        'badBoolFailed', v_bad_bool.failed,
                        'badWinFailed', v_bad_win.failed,
                        'badVerFailed', v_bad_ver.failed,
                        'saved', v_save_ok->'saved',
                        'readProd', v_read->'settings'->'filter'->0->>'field',
                        'closed', v_close->'closed'
                    )::text, false);
                END $$;
                SELECT current_setting('skd.test_out');
            `, {schema}).split("\n").pop())

            assert.match(procRes.token, /^skd_[0-9a-f]{64}$/)
            assert.equal(procRes.rawRowsLen, 0, "Default execute must not leak raw diagnostic rows")
            assert.equal(procRes.execCount, 3, "Fixed filter A yields 3 rows")
            assert.equal(procRes.drillCount, 3)
            assert.equal(procRes.otherUserFailed, true, "Cross-user token reuse must be rejected")
            assert.equal(procRes.weakenFailed, true, "Weakening fixed filter must be rejected")
            assert.equal(procRes.badBoolFailed, true, "SKM-13: invalid includeDeveloperDiagnostics must fail cleanly")
            assert.equal(procRes.badWinFailed, true, "SKM-13: oversized windowId must fail cleanly")
            assert.equal(procRes.badVerFailed, true, "SKM-13: invalid schemaVersion must fail cleanly")
            assert.equal(procRes.saved, true)
            assert.equal(procRes.readProd, "product")
            assert.equal(procRes.closed, true)

            // Wave 4 SKM-08 & SKM-15 checks (TS + PG parity)
            assert.equal(mod.SkdDecimal$.parse(".5").toString(), "0.5", "SKM-15: .5 must parse cleanly")
            assert.equal(mod.SkdDecimal$.parse("1.").toString(), "1", "SKM-15: 1. must parse cleanly")
            const cdAst = parseSkdExpression$("Count(Distinct x)")
            const cdRows = [{x: val.int(1)}, {x: val.dec("1.0")}, {x: val.dec("1.00")}, {x: val.dec("-0.0")}, {x: val.int(0)}]
            assert.equal(mod.evalAggExpr$(cdAst, cdRows).raw, 2, "SKM-15 TS: Count(Distinct) must normalize 1/1.0/1.00 and 0/-0.0")

            // SKM-15 TS LIKE /s newline + escaped \% and groupFilter evaluated on group totals (not row 0!)
            const w4Plan = compileSkdPlan$({
                reportCode: "w4_like_gf",
                fields: makeBaseFields(),
                formulas: BASE_FORMULAS,
                default_settings: {
                    filter: [{kind: "cond", field: "Product", op: "like", value: val.str("line1%100\\%"), use: true}],
                    structure: [{
                        name: "WH",
                        kind: "group",
                        groupFields: ["Warehouse"],
                        groupFilter: [{kind: "cond", field: "Amount", op: "gt", value: val.dec("50"), use: true}],
                    }],
                },
            })
            const w4Rows = [
                {OpNo: val.int(1), Warehouse: val.str("A"), Product: val.str("line1\n100%"), Qty: val.dec("2"), Amount: val.dec("20")},
                {OpNo: val.int(2), Warehouse: val.str("A"), Product: val.str("line1\n100%"), Qty: val.dec("3"), Amount: val.dec("45")},
                {OpNo: val.int(3), Warehouse: val.str("A"), Product: val.str("line1\n100X"), Qty: val.dec("9"), Amount: val.dec("99")}, // must NOT match escaped \%
                {OpNo: val.int(4), Warehouse: val.str("B"), Product: val.str("line1\n100%"), Qty: val.dec("1"), Amount: val.dec("40")},
            ]
            const w4Res = executeSkdPlan$(w4Plan, w4Rows)
            assert.equal(w4Res.stream.find(s => s.kind === "total").values.Amount.raw, "65", "SKM-15: TS LIKE newline+escape & groupFilter on group total (A=65 > 50, B=40 excluded)")

            // SKM-08 & SKM-15 PG checks: '001' <> '1' for strings, NaN/Infinity rejected, Count(Distinct) numeric normalization
            const w4Pg = JSON.parse(runSkdSql(`
                SELECT jsonb_build_object(
                    'nanNull', a_skd_json_to_numeric('{"kind":"decimal","raw":"NaN"}'::jsonb) IS NULL,
                    'infNull', a_skd_json_to_numeric('{"kind":"decimal","raw":"Infinity"}'::jsonb) IS NULL,
                    'str001Eq1', a_skd_row_matches_filter_item(
                        '{"code":{"kind":"string","raw":"001"}}'::jsonb,
                        '{"kind":"cond","field":"code","op":"eq","value":{"kind":"string","raw":"1"}}'::jsonb
                    ),
                    'str001Eq001', a_skd_row_matches_filter_item(
                        '{"code":{"kind":"string","raw":"001"}}'::jsonb,
                        '{"kind":"cond","field":"code","op":"eq","value":{"kind":"string","raw":"001"}}'::jsonb
                    ),
                    'pgCountDistinct', (a_skd_eval_agg(
                        '{"kind":"agg","fn":"count_distinct","arg":{"kind":"field","path":"x"}}'::jsonb,
                        '[{"x":{"kind":"integer","raw":1}},{"x":{"kind":"decimal","raw":"1.00"}},{"x":{"kind":"decimal","raw":"-0.0"}},{"x":{"kind":"integer","raw":0}}]'::jsonb
                    )->>'raw')::int
                )::text;
            `, {schema}).split("\n").pop())
            assert.equal(w4Pg.nanNull, true, "SKM-08: NaN must be rejected by a_skd_json_to_numeric")
            assert.equal(w4Pg.infNull, true, "SKM-08: Infinity must be rejected by a_skd_json_to_numeric")
            assert.equal(w4Pg.str001Eq1, false, "SKM-08: string '001' must NOT equal string '1'")
            assert.equal(w4Pg.str001Eq001, true, "SKM-08: string '001' must equal string '001'")
            assert.equal(w4Pg.pgCountDistinct, 2, "SKM-15 PG: Count(Distinct) must normalize numeric values")

            passed += 5
            console.log("  PASS PG18 4700-skd-runtime.sql idempotency, RLS query, overflow, exact AST eval, a_call_skd_report + Wave 4 SKM-08/SKM-15")
        } finally {
            runSkdSql(`DROP SCHEMA IF EXISTS ${schema} CASCADE;`)
        }

        console.log(`\nALL check-skd-core.mjs CHECKS PASSED (${passed} test groups)`)
    } finally {
        cleanup()
    }
}

runTests().catch(err => {
    console.error("FAIL:", err)
    process.exit(1)
})
