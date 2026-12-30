/**
 * Dual-engine verification suite for SKDI-04 (Balance & Periodization / SKDR-BAL-07).
 * Verifies BOTH TypeScript balance-engine.ts AND PostgreSQL 18 4800-skd-balance.sql
 * against the isolated SKD cluster (127.0.0.1:19432).
 */
import assert from "node:assert/strict"
import crypto from "node:crypto"
import {readFileSync} from "node:fs"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {build} from "vite"
import {loadSkdStand, runSkdSql} from "./skd-stand.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const ENGINE_TS = path.join(ROOT, "src/platform/skd/balance-engine.ts")
const ENGINE_SQL = path.join(ROOT, "src/sql/runtime/4800-skd-balance.sql")

// ---------------------------------------------------------------------------
// 0. Static boundary checks
// ---------------------------------------------------------------------------
const engineTsSource = readFileSync(ENGINE_TS, "utf8")
assert(!/configurator/i.test(engineTsSource.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")),
    "balance-engine.ts MUST NOT import or reference src/platform/configurator/")
const engineSqlSource = readFileSync(ENGINE_SQL, "utf8")
assert(!/ignore\s+nulls/i.test(engineSqlSource.replace(/--.*$/gm, "")),
    "4800-skd-balance.sql MUST NOT use IGNORE NULLS (unsupported in PG 18)")

// Bundle balance-engine.ts + expression.ts in memory (zero temp files)
async function loadModule(entry) {
    const bundle = await build({
        root: ROOT,
        configFile: false,
        envFile: false,
        logLevel: "error",
        build: {
            write: false,
            minify: false,
            target: "esnext",
            lib: {entry, formats: ["es"]},
        },
    })
    const code = [bundle].flat().flatMap(o => o.output).find(f => f.isEntry).code
    return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)
}
const tsEngine = await loadModule(ENGINE_TS)
const {compileReportForPublication$} = await loadModule(path.join(ROOT,"src/platform/skd/schema-compiler.ts"))
const {
    validateAndPlanBalance$,
    resolveBalanceFormula$,
    buildDefaultPairFormulas$,
    computeBalance$,
} = tsEngine

// ---------------------------------------------------------------------------
// 1. Setup isolated disposable schema in PG 18 (127.0.0.1:19432)
// ---------------------------------------------------------------------------
const stand = loadSkdStand()
const schema = `skd_bal_test_${crypto.randomBytes(6).toString("hex")}`
runSkdSql(`CREATE SCHEMA "${schema}";`, {t: stand})
// Install the same exact numeric evaluator that is used in published plans.
const runtime = readFileSync(path.join(ROOT, "src/sql/runtime/4700-skd-runtime.sql"), "utf8")
const evaluator = runtime.slice(runtime.indexOf("CREATE OR REPLACE FUNCTION a_skd_typed_null("),
    runtime.indexOf("CREATE OR REPLACE FUNCTION a_skd_new_opaque_token("))
assert(evaluator.includes("CREATE OR REPLACE FUNCTION a_skd_eval_agg("))
runSkdSql(evaluator + engineSqlSource, {schema, t: stand})

function pgValidate(fields, options = {}) {
    const f = JSON.stringify(fields).replace(/'/g, "''")
    const o = JSON.stringify(options).replace(/'/g, "''")
    const out = runSkdSql(
        `SELECT a_skd_validate_balance_roles('${f}'::jsonb, '${o}'::jsonb)::text;`,
        {schema, t: stand},
    )
    return JSON.parse(out)
}

function pgCompute(spec) {
    const s = JSON.stringify(spec).replace(/'/g, "''")
    const out = runSkdSql(
        `SELECT a_skd_compute_balance_stream('${s}'::jsonb)::text;`,
        {schema, t: stand},
    )
    return JSON.parse(out)
}

// ---------------------------------------------------------------------------
// Typed value helpers & assertion helpers
// ---------------------------------------------------------------------------
const d = raw => ({kind: "decimal", raw: String(raw)})
const s = raw => ({kind: "string", raw})
const dt = raw => ({kind: "date", raw})
const n = () => ({kind: "null", raw: null})

function field(name, {role = null, scalarKind = "string", ordinal = 1} = {}) {
    return {
        logicalId: ordinal,
        field: name,
        dataPath: name,
        title: name,
        valueType: scalarKind,
        scalarKind,
        ordinal,
        origin: null,
        role,
    }
}

function formula(dataPath, expression, scope = "*", scopeKind = "universal") {
    return {dataPath, expression, ast: null, scope, scopeKind}
}

function assertDecimal(actual, expectedRaw, label) {
    assert.ok(actual, `${label}: missing value`)
    assert.equal(actual.kind, "decimal", `${label}: expected kind=decimal got ${JSON.stringify(actual)}`)
    assert.equal(String(actual.raw), String(expectedRaw), `${label}: expected ${expectedRaw} got ${actual.raw}`)
}

function assertNull(actual, label) {
    assert.ok(actual, `${label}: missing value`)
    assert.equal(actual.kind, "null", `${label}: expected kind=null got ${JSON.stringify(actual)}`)
    assert.equal(actual.raw, null, `${label}: expected raw=null got ${actual.raw}`)
}

function findGroup(groups, fieldName, rawVal) {
    return groups.find(g => g.keys[fieldName]?.raw === rawVal)
}

function findTimeline(rows, wh, item, day) {
    return rows.find(r =>
        (wh === undefined || r.dims.Warehouse?.raw === wh) &&
        (item === undefined || r.dims.Item?.raw === item) &&
        r.periodKey === day,
    )
}

let passed = 0
let failed = 0
const results = []

function runTest(id, fn) {
    try {
        fn()
        passed++
        results.push({id, status: "PASS"})
    } catch (err) {
        failed++
        results.push({id, status: "FAIL", error: err.message})
        console.error(`FAIL ${id}: ${err.message}`)
    }
}

// ---------------------------------------------------------------------------
// Synthetic 8-row Ledger (B) matching SKDR-BAL verbatim:
//   Grand Totals: Qty 37 / 11 / 48, Cost 74 / 22 / 96
//   Warehouse A:  (A,I1) 17->20 (+3) on 01-28, 20->22 (+2) on 01-30 => Qty 17/5/22
//                 (A,I2) 13->10 (-3) on 01-28, 10->14 (+4) on 01-31 => Qty 13/1/14
//     -> A Sum(Closing)=36, Max(Closing)=22, Max(Turnover)=5
//     -> A(01-29) carried over: (A,I1)=20, (A,I2)=10 => Sum(Closing)=30, Max(Closing)=20, Sum(Turnover)=NULL
//   Warehouse B:  (B,I1) 7->10 (+3) on 01-30, 10->4 (-6) on 01-31 => Qty 7/-3/4
//                 (B,I2) 0->0 (0) on 01-28, 0->8 (+8) on 01-31 => Qty 0/8/8
//     -> B Sum(Closing)=12, Max(Closing)=8, Max(Turnover)=8
//     -> B(01-30): (B,I1)=10 (+3), (B,I2)=0 (NULL) => Sum(Closing)=10, Max(Closing)=10, Sum(Turnover)=3
//   Total rows = 8!
// ---------------------------------------------------------------------------
const LEDGER_B_FIELDS = [
    field("PeriodDay", {scalarKind: "date", ordinal: 1, role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
    field("Warehouse", {scalarKind: "string", ordinal: 2, role: {dimension: true}}),
    field("Item", {scalarKind: "string", ordinal: 3, role: {dimension: true}}),
    field("Opening", {scalarKind: "decimal", ordinal: 4, role: {balance: true, balanceType: "opening", balanceGroup: "Quantity"}}),
    field("Turnover", {scalarKind: "decimal", ordinal: 5, role: {turnover: true, balanceGroup: "Quantity"}}),
    field("Closing", {scalarKind: "decimal", ordinal: 6, role: {balance: true, balanceType: "closing", balanceGroup: "Quantity"}}),
    field("CostOpening", {scalarKind: "decimal", ordinal: 7, role: {balance: true, balanceType: "opening", balanceGroup: "Cost"}}),
    field("CostTurnover", {scalarKind: "decimal", ordinal: 8, role: {turnover: true, balanceGroup: "Cost"}}),
    field("CostClosing", {scalarKind: "decimal", ordinal: 9, role: {balance: true, balanceType: "closing", balanceGroup: "Cost"}}),
]

function bRow(day, wh, item, op, tr, cl) {
    return {
        values: {
            PeriodDay: dt(day),
            Warehouse: s(wh),
            Item: s(item),
            Opening: d(op),
            Turnover: d(tr),
            Closing: d(cl),
            CostOpening: d(op * 2),
            CostTurnover: d(tr * 2),
            CostClosing: d(cl * 2),
        },
    }
}

const LEDGER_B_ROWS = [
    bRow("2025-01-28", "A", "I1", 17, 3, 20),
    bRow("2025-01-30", "A", "I1", 20, 2, 22),
    bRow("2025-01-28", "A", "I2", 13, -3, 10),
    bRow("2025-01-31", "A", "I2", 10, 4, 14),
    bRow("2025-01-30", "B", "I1", 7, 3, 10),
    bRow("2025-01-31", "B", "I1", 10, -6, 4),
    bRow("2025-01-28", "B", "I2", 0, 0, 0),
    bRow("2025-01-31", "B", "I2", 0, 8, 8),
]
assert.equal(LEDGER_B_ROWS.length, 8, "Synthetic ledger B must have exactly 8 rows")

// ---------------------------------------------------------------------------
// Synthetic 7-movement Stock Ledger (R) matching SKDR-BAL verbatim:
//   2025-01-01..2025-05-31: opening 0, net turnover 109, closing 109
//   2025-01-08: +10 and -10 => decimal("0") turnover
//   2025-01-10: no movements => null turnover
// ---------------------------------------------------------------------------
const STOCK_R_FIELDS = [
    field("PeriodDay", {scalarKind: "date", ordinal: 1, role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
    field("Warehouse", {scalarKind: "string", ordinal: 2, role: {dimension: true}}),
    field("Item", {scalarKind: "string", ordinal: 3, role: {dimension: true}}),
    field("Opening", {scalarKind: "decimal", ordinal: 4, role: {balance: true, balanceType: "opening", balanceGroup: "Quantity"}}),
    field("Turnover", {scalarKind: "decimal", ordinal: 5, role: {turnover: true, balanceGroup: "Quantity"}}),
    field("Closing", {scalarKind: "decimal", ordinal: 6, role: {balance: true, balanceType: "closing", balanceGroup: "Quantity"}}),
]

function rRow(day, wh, item, op, tr, cl, exactTimestamp = null) {
    return {
        exactTimestamp,
        values: {
            PeriodDay: dt(day),
            Warehouse: s(wh),
            Item: s(item),
            Opening: d(op),
            Turnover: d(tr),
            Closing: d(cl),
        },
    }
}

const STOCK_R_ROWS = [
    rRow("2025-01-02", "WH-A", "Item-1", 0, 50, 50),
    rRow("2025-01-08", "WH-A", "Item-1", 50, 10, 60),
    rRow("2025-01-08", "WH-A", "Item-1", 60, -10, 50),
    rRow("2025-02-15", "WH-A", "Item-1", 50, 25, 75),
    rRow("2025-03-10", "WH-A", "Item-1", 75, 14, 89),
    rRow("2025-04-05", "WH-A", "Item-1", 89, 30, 119),
    rRow("2025-05-20", "WH-A", "Item-1", 119, -10, 109),
]
assert.equal(STOCK_R_ROWS.length, 7, "Synthetic stock ledger R must have exactly 7 movements")

try {
    // -----------------------------------------------------------------------
    // A. Validation hard failures (B30, B31, R34, R35, B45, B46, B02/R29)
    // -----------------------------------------------------------------------
    runTest("Hierarchy filters use the root aggregate and preserve direct movements", () => {
        const spec = {
            fields: STOCK_R_FIELDS, periodGrain:"day",
            rows: [rRow("2025-01-10","A","P",0,2,2), rRow("2025-01-10","B","P",0,5,5)],
            formulas: ["Opening","Turnover","Closing"].map(path => ({
                ...formula(path,"Sum("+path+")"), ast:{kind:"agg",fn:"sum",arg:{kind:"field",path}},
            })),
            validationOptions: {sourcePreAggregated:false,turnoverFieldMap:{Quantity:"Turnover"}},
            groupLevels: [{fields:["Warehouse"], groupType:"hierarchy", hierarchyParents:{B:{parent:"A"}}}],
        }
        const all = pgCompute(spec)
        assert.equal(all.ok,true,JSON.stringify(all.diagnostics))
        assert.equal(all.groups[0].children[0].keys.Warehouse.raw,"B")
        assert.equal(all.groups[0].leaf,true,"The parent also owns movements")
        const filtered = pgCompute({...spec,groupFilters:[{groupField:"Warehouse",field:"Turnover",op:"gt",value:d(6)}]})
        assert.equal(filtered.groups.length,1)
        assert.equal(filtered.groups[0].children.length,0)
        assertDecimal(filtered.overall.Turnover,7,"Grand total of retained subtree")
    })

    runTest("Independent source sums per key, period and pivot", () => {
        const flows = ["Inflow", "Outflow"]
        const fields = [...STOCK_R_FIELDS.slice(0,6), ...flows.map((name,i) =>
            field(name, {scalarKind:"decimal",ordinal:7+i}))]
        const row = (day,key,open,net,close,a,b) => ({values:{
            PeriodDay:dt("2025-01-"+day), Warehouse:s(key), Item:s("P"), Opening:d(open),
            Turnover:d(net), Closing:d(close), Inflow:d(a), Outflow:b==null?n():d(b),
        }})
        const rows = [row(10,"A",5,4,9,4,null),row(10,"A",9,-4,5,0,4),row(12,"B",1,0,1,0,null)]
        const spec = {fields,rows,formulas:["Opening","Turnover",...flows,"Closing"].map(path=>({
            ...formula(path,"Sum("+path+")"),ast:{kind:"agg",fn:"sum",arg:{kind:"field",path}},
        })), periodGrain:"day",calendarAddition:{grain:"day",begin:"2025-01-10",end:"2025-01-12"},
            validationOptions:{sourcePreAggregated:false,turnoverFieldMap:{Quantity:"Turnover"}},
            pivot:{rowFields:["Item"],colFields:["Warehouse"]},groupLevels:[{fields:["PeriodDay"]}]}
        for (const compute of [computeBalance$,pgCompute]) {
            const result = compute(structuredClone(spec))
            assert.equal(result.ok,true,JSON.stringify(result.diagnostics))
            const at=(key,day)=>findTimeline(result.timelineRows,key,"P","2025-01-"+day).values
            for (const v of [at("A",10),result.overall,result.pivot.cells[0].values,result.groups[0].values]) {
                assertDecimal(v.Inflow,4,"incoming")
                assertDecimal(v.Outflow,4,"outgoing")
                assertDecimal(v.Turnover,0,"net")
            }
            for (const k of flows) assertNull(at("A",11)[k],"gap")
            assertDecimal(at("B",12).Inflow,0,"real zero")
            assertNull(at("B",12).Outflow,"source null")
        }
        delete rows[0].values.Outflow
        assert.equal(computeBalance$(spec).ok,false)
        assert.throws(()=>pgCompute(spec),/Missing formula field Outflow/)
    })

    runTest("B30_missing_opening_role", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1}}),
            field("Opening", {scalarKind: "decimal", role: null}), // missing balance role!
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Quantity"}}),
        ]
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields)], ["PG", pgValidate(fields)]]) {
            assert.equal(res.ok, false, `${eng} B30 must fail`)
            assert.ok(res.diagnostics.some(x => x.severity === "error" && /Closing/.test(x.message) && x.field === "Closing"),
                `${eng} B30 error must name Closing: ${JSON.stringify(res.diagnostics)}`)
        }
        // Must also fail compute (never silently turn into plain Sum!)
        const spec = {fields, rows: [{values: {PeriodDay: dt("2025-01-01"), Opening: d(10), Closing: d(15)}}], formulas: [formula("Closing", "Sum(Closing)")]}
        assert.equal(computeBalance$(spec).ok, false, "TS B30 compute must fail")
        assert.equal(pgCompute(spec).ok, false, "PG B30 compute must fail")
    })

    runTest("B31_mismatched_balance_group", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1}}),
            field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Quantity"}}),
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Other"}}),
        ]
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields)], ["PG", pgValidate(fields)]]) {
            assert.equal(res.ok, false, `${eng} B31 must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "balance_group_mismatch" && /Closing/.test(x.message) && x.field === "Closing"),
                `${eng} B31 must report balance_group_mismatch naming Closing: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("R34_missing_closing_partner", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1}}),
            field("QuantityOpeningBalance", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Quantity"}}),
        ]
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields)], ["PG", pgValidate(fields)]]) {
            assert.equal(res.ok, false, `${eng} R34 must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "balance_closing_missing" && /QuantityOpeningBalance/.test(x.message)),
                `${eng} R34 must name QuantityOpeningBalance: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("R35_missing_opening_partner", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1}}),
            field("QuantityClosingBalance", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Quantity"}}),
        ]
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields)], ["PG", pgValidate(fields)]]) {
            assert.equal(res.ok, false, `${eng} R35 must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "balance_opening_missing" && /QuantityClosingBalance/.test(x.message)),
                `${eng} R35 must name QuantityClosingBalance: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("B45_period_numbering_gap", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 2, periodType: "main"}}),
            field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Q"}}),
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Q"}}),
        ]
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields)], ["PG", pgValidate(fields)]]) {
            assert.equal(res.ok, false, `${eng} B45 must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "period_numbering_invalid" && /PeriodDay/.test(x.message) && /dataset/i.test(x.message)),
                `${eng} B45 must name period/dataset: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("B46_inverted_period_nesting", () => {
        const fields = [
            field("PeriodMonth", {scalarKind: "date", role: {periodNumber: 1, periodType: "main", periodGrain: "month"}}),
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 2, periodType: "main", periodGrain: "day"}}),
            field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Q"}}),
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Q"}}),
        ]
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields)], ["PG", pgValidate(fields)]]) {
            assert.equal(res.ok, false, `${eng} B46 must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "period_nesting_inverted" && /PeriodMonth/.test(x.message) && /PeriodDay/.test(x.message)),
                `${eng} B46 must report period_nesting_inverted: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    // -----------------------------------------------------------------------
    // B. Period renumbering (R41, R44) & Hidden keys (B28, B29, R28) & B02/R29
    // -----------------------------------------------------------------------
    runTest("R41_R44_period_renumbering_after_elimination", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
            field("PeriodMonth", {scalarKind: "date", role: {periodNumber: 2, periodType: "main", periodGrain: "month", required: false}}),
            field("PeriodYear", {scalarKind: "date", role: {periodNumber: 3, periodType: "main", periodGrain: "year", required: false}}),
            field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Q"}}),
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Q"}}),
        ]
        const opts = {requestedPeriodFields: ["PeriodDay", "PeriodYear"]}
        for (const [eng, res] of [["TS", validateAndPlanBalance$(fields, opts)], ["PG", pgValidate(fields, opts)]]) {
            assert.equal(res.ok, true, `${eng} R41/R44 must succeed`)
            const day = res.periodFields.find(p => p.field === "PeriodDay")
            const month = res.periodFields.find(p => p.field === "PeriodMonth")
            const year = res.periodFields.find(p => p.field === "PeriodYear")
            assert.equal(day.effectiveNumber, 1, `${eng} Day=1`)
            assert.equal(day.kept, true)
            assert.equal(month.kept, false, `${eng} Month eliminated`)
            assert.equal(month.effectiveNumber, 0)
            assert.equal(year.effectiveNumber, 2, `${eng} Year renumbered 3 -> 2`)
            assert.equal(year.kept, true)
        }
    })

    runTest("B28_B29_R28_preserve_hidden_keys_and_pairs", () => {
        const opts = {selectedOutputFields: ["Warehouse", "Closing"]}
        for (const [eng, res] of [["TS", validateAndPlanBalance$(LEDGER_B_FIELDS, opts)], ["PG", pgValidate(LEDGER_B_FIELDS, opts)]]) {
            assert.equal(res.ok, true, `${eng}`)
            assert.ok(res.requiredHiddenFields.includes("Item"), `${eng} must keep hidden dimension Item`)
            assert.ok(res.requiredHiddenFields.includes("Opening"), `${eng} must keep hidden Opening`)
            assert.ok(res.requiredHiddenFields.includes("PeriodDay"), `${eng} must keep hidden PeriodDay`)
        }
    })

    runTest("B02_vs_R29_dimension_reduction_guard", () => {
        const optsFlat = {sourcePreAggregated: false, droppedDimensionKeys: ["Item"]}
        for (const [eng, res] of [["TS", validateAndPlanBalance$(LEDGER_B_FIELDS, optsFlat)], ["PG", pgValidate(LEDGER_B_FIELDS, optsFlat)]]) {
            assert.equal(res.ok, false, `${eng} B02 flat dataset must reject dropping dim key`)
            assert.ok(res.diagnostics.some(x => x.code === "balance_dimension_key_required" && x.field === "Item"))
        }
        const optsPre = {sourcePreAggregated: true, droppedDimensionKeys: ["Item"]}
        for (const [eng, res] of [["TS", validateAndPlanBalance$(LEDGER_B_FIELDS, optsPre)], ["PG", pgValidate(LEDGER_B_FIELDS, optsPre)]]) {
            assert.equal(res.ok, true, `${eng} R29 pre-aggregated VT must allow dropping dim key`)
            assert.ok(!res.dimensionKeys.includes("Item"))
        }
    })

    // -----------------------------------------------------------------------
    // C. Balance ledger B13-B22, B41/B42, B52, B53-B56
    // -----------------------------------------------------------------------
    const baseSpecB = {
        fields: LEDGER_B_FIELDS,
        rows: LEDGER_B_ROWS,
        calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-28", end: "2025-01-31", preserveExactBoundaries: false},
        groupLevels: [{fields: ["Warehouse"], nodeName: "WarehouseLevel"}, {fields: ["PeriodDay"], nodeName: "DayLevel"}],
    }

    runTest("B15_universal_sum_closing", () => {
        const spec = {...baseSpecB, formulas: [formula("Closing", "Sum(Closing)", "*", "universal")]}
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B15`)
            assertDecimal(res.overall.Closing, "48", `${eng} B15 Grand`)
            const a = findGroup(res.groups, "Warehouse", "A")
            const b = findGroup(res.groups, "Warehouse", "B")
            assertDecimal(a.values.Closing, "36", `${eng} B15 A`)
            assertDecimal(findGroup(a.children, "PeriodDay", "2025-01-29").values.Closing, "30", `${eng} B15 A(01-29)`)
            assertDecimal(b.values.Closing, "12", `${eng} B15 B`)
            assertDecimal(findGroup(b.children, "PeriodDay", "2025-01-30").values.Closing, "10", `${eng} B15 B(01-30)`)
        }
    })

    runTest("two items preserve complete keys in either grouping order", () => {
        for (const [outer,inner] of [["Warehouse","Item"],["Item","Warehouse"]]) {
            const spec = {
                ...baseSpecB,
                groupLevels: [{fields:[outer]},{fields:[inner]}],
                formulas: [formula("Closing","Sum(Closing)")],
            }
            const expected = outer==="Item" ? {I1:{A:22,B:4},I2:{A:14,B:8}} : {A:{I1:22,I2:14},B:{I1:4,I2:8}}
            for (const [eng,res] of [["TS",computeBalance$(spec)],["PG",pgCompute(spec)]]) {
                assert.equal(res.ok,true)
                assertDecimal(res.overall.Closing,"48",eng)
                for (const [key,children] of Object.entries(expected)) {
                    const parent = findGroup(res.groups,outer,key)
                    assertDecimal(parent.values.Closing,String(Object.values(children).reduce((x,y)=>x+y)),eng)
                    for (const [id,amount] of Object.entries(children))
                        assertDecimal(findGroup(parent.children,inner,id).values.Closing,String(amount),eng)
                }
            }
        }
    })

    runTest("B22_display_sort_desc_does_not_alter_balances", () => {
        const spec = {
            ...baseSpecB,
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
            displayOrder: [{field: "PeriodDay", dir: "desc"}],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B22`)
            assertDecimal(res.overall.Closing, "48", `${eng} B22 Grand`)
            const a = findGroup(res.groups, "Warehouse", "A")
            assert.equal(a.children[0].keys.PeriodDay.raw, "2025-01-31", `${eng} B22 sorted DESC`)
            assert.equal(a.children[a.children.length - 1].keys.PeriodDay.raw, "2025-01-28", `${eng} B22 ends 01-28`)
            assertDecimal(a.values.Closing, "36", `${eng} B22 A`)
            assertDecimal(findGroup(a.children, "PeriodDay", "2025-01-29").values.Closing, "30", `${eng} B22 A(01-29)`)
        }
    })

    runTest("B52_independent_balance_pairs_qty_and_cost", () => {
        const spec = {
            ...baseSpecB,
            formulas: buildDefaultPairFormulas$(validateAndPlanBalance$(LEDGER_B_FIELDS).pairs),
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B52`)
            assertDecimal(res.overall.Opening, "37", `${eng} B52 Qty Open`)
            assertDecimal(res.overall.Turnover, "11", `${eng} B52 Qty Turn`)
            assertDecimal(res.overall.Closing, "48", `${eng} B52 Qty Close`)
            assertDecimal(res.overall.CostOpening, "74", `${eng} B52 Cost Open`)
            assertDecimal(res.overall.CostTurnover, "22", `${eng} B52 Cost Turn`)
            assertDecimal(res.overall.CostClosing, "96", `${eng} B52 Cost Close`)
        }
    })

    runTest("B53_max_on_warehouse_inherited_plus_universal_sum", () => {
        const spec = {
            ...baseSpecB,
            formulas: [
                formula("Closing", "Max(Closing)", "Warehouse", "field_path"),
                formula("Closing", "Sum(Closing)", "*", "universal"),
            ],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B53`)
            const a = findGroup(res.groups, "Warehouse", "A")
            const b = findGroup(res.groups, "Warehouse", "B")
            assertDecimal(a.values.Closing, "22", `${eng} B53 A`)
            assertDecimal(findGroup(a.children, "PeriodDay", "2025-01-29").values.Closing, "20", `${eng} B53 A(01-29)`)
            assertDecimal(b.values.Closing, "8", `${eng} B53 B`)
            assertDecimal(findGroup(b.children, "PeriodDay", "2025-01-30").values.Closing, "10", `${eng} B53 B(01-30)`)
            assertDecimal(res.overall.Closing, "48", `${eng} B53 Grand`)
        }
    })

    runTest("B54_max_warehouse_sum_day_no_overall", () => {
        const spec = {
            ...baseSpecB,
            formulas: [
                formula("Closing", "Max(Closing)", "Warehouse", "field_path"),
                formula("Closing", "Sum(Closing)", "PeriodDay", "field_path"),
                // Node name MUST NOT match:
                formula("Closing", "Min(Closing)", "WarehouseLevel", "field_path"),
            ],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B54`)
            const a = findGroup(res.groups, "Warehouse", "A")
            const b = findGroup(res.groups, "Warehouse", "B")
            assertDecimal(a.values.Closing, "22", `${eng} B54 A`)
            assertDecimal(findGroup(a.children, "PeriodDay", "2025-01-29").values.Closing, "30", `${eng} B54 A(01-29)`)
            assertDecimal(b.values.Closing, "8", `${eng} B54 B`)
            assertDecimal(findGroup(b.children, "PeriodDay", "2025-01-30").values.Closing, "10", `${eng} B54 B(01-30)`)
            assertNull(res.overall.Closing, `${eng} B54 Grand must be NULL`)
        }
    })

    runTest("B55_max_warehouse_sum_day_plus_overall_sum", () => {
        const spec = {
            ...baseSpecB,
            formulas: [
                formula("Closing", "Max(Closing)", "Warehouse", "field_path"),
                formula("Closing", "Sum(Closing)", "PeriodDay", "field_path"),
                formula("Closing", "Sum(Closing)", "Overall", "overall"),
            ],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B55`)
            const a = findGroup(res.groups, "Warehouse", "A")
            const b = findGroup(res.groups, "Warehouse", "B")
            assertDecimal(a.values.Closing, "22", `${eng} B55 A`)
            assertDecimal(findGroup(a.children, "PeriodDay", "2025-01-29").values.Closing, "30", `${eng} B55 A(01-29)`)
            assertDecimal(b.values.Closing, "8", `${eng} B55 B`)
            assertDecimal(findGroup(b.children, "PeriodDay", "2025-01-30").values.Closing, "10", `${eng} B55 B(01-30)`)
            assertDecimal(res.overall.Closing, "48", `${eng} B55 Grand`)
        }
    })

    runTest("B54_B55_publication_compiler_to_PG", () => {
        for (const withOverall of [false,true]) for (const reverse of [false,true]) {
            const formulas = [
                formula("Closing", "Max(Closing)", "Warehouse", "field_path"),
                formula("Closing", "Sum(Closing)", "PeriodDay", "field_path"),
                ...(withOverall ? [formula("Closing", "Sum(Closing)", "Overall", "overall")] : []),
            ]
            if (reverse) formulas.reverse()
            const source={
                reportCode:"ledger",reportName:"Ledger",queryLanguage:"sql",
                queryText:"SELECT * FROM ledger",fields:LEDGER_B_FIELDS, totalFields:formulas,
                variants:[{name:"Summary",settings:{groupFields:["Warehouse","PeriodDay"],resources:["Closing"],
                    balanceConfig:{calendarAddition:baseSpecB.calendarAddition,formulas}}}],
            }
            const payload=compileReportForPublication$(source,{reportCode:"ledger",reportName:"Ledger"})
            const variant=payload.variants[0]
            assert(variant.balanceConfig.formulas.every(f=>f.ast?.kind==="agg"))
            const out=pgCompute({...variant.balanceConfig,rows:baseSpecB.rows,groupLevels:variant.groupFields.map(x=>({fields:[x]}))})
            assert.equal(out.ok,true)
            assertDecimal(findGroup(out.groups,"Warehouse","A").values.Closing,"22","published A")
            assertDecimal(findGroup(out.groups,"Warehouse","B").values.Closing,"8","published B")
            if(withOverall)assertDecimal(out.overall.Closing,"48","published overall")
            else assertNull(out.overall.Closing,"no overall definition")
        }
    })

    runTest("B56_max_turnover_warehouse_sum_day_no_overall", () => {
        const spec = {
            ...baseSpecB,
            formulas: [
                formula("Turnover", "Max(Turnover)", "Warehouse", "field_path"),
                formula("Turnover", "Sum(Turnover)", "PeriodDay", "field_path"),
            ],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B56`)
            const a = findGroup(res.groups, "Warehouse", "A")
            const b = findGroup(res.groups, "Warehouse", "B")
            assertDecimal(a.values.Turnover, "5", `${eng} B56 A`)
            assertNull(findGroup(a.children, "PeriodDay", "2025-01-29").values.Turnover, `${eng} B56 A(01-29) must be NULL`)
            assertDecimal(b.values.Turnover, "8", `${eng} B56 B`)
            assertDecimal(findGroup(b.children, "PeriodDay", "2025-01-30").values.Turnover, "3", `${eng} B56 B(01-30)`)
            assertNull(res.overall.Turnover, `${eng} B56 Grand must be NULL`)
        }
    })

    runTest("B41_B42_pivot_intersections_recomputed_from_slice", () => {
        const spec = {
            ...baseSpecB,
            groupLevels: [],
            pivot: {rowFields: ["Warehouse"], colFields: ["PeriodDay"]},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B41/B42`)
            assert.ok(res.pivot, `${eng} pivot present`)
            assertDecimal(res.pivot.grandTotals.Closing, "48", `${eng} pivot Grand`)
            const cellA29 = res.pivot.cells.find(c => c.rowKeys.Warehouse.raw === "A" && c.colKeys.PeriodDay.raw === "2025-01-29")
            const cellB30 = res.pivot.cells.find(c => c.rowKeys.Warehouse.raw === "B" && c.colKeys.PeriodDay.raw === "2025-01-30")
            assertDecimal(cellA29.values.Closing, "30", `${eng} pivot A x 01-29`)
            assertDecimal(cellB30.values.Closing, "10", `${eng} pivot B x 01-30`)
        }
    })

    runTest("two-item pivot: both margins, empty versus settled, carry and transpose", () => {
        const rows=[
            bRow("2025-01-28","A","I1",24,-6,18),
            bRow("2025-01-28","A","I2",0,10,10),
            bRow("2025-01-31","A","I2",10,-10,0),
            bRow("2025-01-28","B","I1",20,0,20),
        ]
        const measures=["Opening","Turnover","Closing"]
        const triple=values=>measures.map(f=>values[f]?.raw==null?null:Number(values[f].raw))
        // Independent ledger: B carries 20 throughout. No B/I2 account exists.
        const margins={A:[24,-6,18],B:[20,0,20],I1:[44,-6,38],I2:[0,0,0]}
        const intersections={AI1:[24,-6,18],AI2:[0,0,0],BI1:[20,0,20],BI2:[null,null,null]}
        for(const [row,col] of [["Warehouse","Item"],["Item","Warehouse"]]) {
            const spec={...baseSpecB,rows,groupLevels:[{fields:[row]}],pivot:{rowFields:[row],colFields:[col]},
                displayOrder:[{field:"Closing",dir:"asc"}],
                formulas:measures.map(f=>formula(f,"Sum("+f+")","*","universal"))}
            for(const [engine,result] of [["TS",computeBalance$(spec)],["PG",pgCompute(spec)]]) {
                assert.equal(result.ok,true,engine)
                const p=result.pivot
                assert.equal(p.cells.length,4)
                assert.deepEqual(triple(p.grandTotals),[44,-6,38],engine+" grand")
                for(const [axis,headers] of [[row,p.rowHeaders],[col,p.colHeaders]]) {
                    assert.equal(headers.length,2)
                    assert.deepEqual(headers.map(h=>h.keys[axis].raw),axis==="Warehouse"?["A","B"]:["I2","I1"])
                    if(axis===row)assert.deepEqual(result.groups.map(h=>h.keys[row].raw),headers.map(h=>h.keys[row].raw))
                    for(const h of headers)assert.deepEqual(triple(h.totals),margins[h.keys[axis].raw],engine+" "+h.key)
                }
                for(const c of p.cells) {
                    const keys={...c.rowKeys,...c.colKeys}
                    const key=keys.Warehouse.raw+keys.Item.raw
                    assert.deepEqual(triple(c.values),intersections[key],engine+" "+key)
                }
            }
        }
    })

    runTest("numeric resource order, secondary key and temporal boundaries", () => {
        const spec={...baseSpecB,rows:[
            bRow("2025-01-28","A","I1",20,-10,10),
            bRow("2025-01-29","A","I1",10,-8,2),
            bRow("2025-01-28","B","I1",0,10,10),
            bRow("2025-01-28","C","I1",1,1,2),
        ],groupLevels:[{fields:["Warehouse"]}],
        displayOrder:[{field:"Closing",dir:"asc"},{field:"Warehouse",dir:"desc"}],
        formulas:["Opening","Closing"].map(f=>formula(f,"Sum("+f+")","*","universal"))}
        for(const result of [computeBalance$(spec),pgCompute(spec)]) {
            assert.deepEqual(result.groups.map(g=>g.keys.Warehouse.raw),["C","A","B"])
            assertDecimal(result.overall.Opening,"21","opening")
            assertDecimal(result.overall.Closing,"14","closing")
        }
    })

    runTest("B13_B21_formula_resolver_field_path_only", () => {
        const fs = [
            formula("Closing", "Max(Closing)", "Warehouse", "field_path"),
            formula("Closing", "Min(Closing)", "WarehouseLevel", "field_path"),
            formula("Closing", "Sum(Closing)", "*", "universal"),
        ]
        assert.equal(resolveBalanceFormula$(fs, "Closing", ["Warehouse"], false).expression, "Max(Closing)")
        assert.equal(resolveBalanceFormula$(fs, "Closing", ["Warehouse", "PeriodDay"], false).expression, "Max(Closing)")
        // Grouping field path "Item" (even under a node named "WarehouseLevel") does NOT match "WarehouseLevel"
        assert.equal(resolveBalanceFormula$(fs, "Closing", ["Item"], false).expression, "Sum(Closing)")
        assert.equal(resolveBalanceFormula$(fs, "Closing", [], true).expression, "Sum(Closing)")
    })

    // -----------------------------------------------------------------------
    // D. Sparse gap fill & typed decimal("0") vs null (B36-B40, B50, B51)
    // -----------------------------------------------------------------------
    const gapFields = [
        field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
        field("Warehouse", {scalarKind: "string", role: {dimension: true}}),
        field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Q"}}),
        field("Turnover", {scalarKind: "decimal", role: {turnover: true, balanceGroup: "Q"}}),
        field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Q"}}),
    ]

    runTest("B36_zero_balance_gap_distinguishes_zero_from_null", () => {
        const spec = {
            fields: gapFields,
            rows: [
                {values: {PeriodDay: dt("2025-01-31"), Warehouse: s("A"), Opening: d(5), Turnover: d(-5), Closing: d(0)}},
                {values: {PeriodDay: dt("2025-02-03"), Warehouse: s("A"), Opening: d(0), Turnover: d(4), Closing: d(4)}},
            ],
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-31", end: "2025-02-03", preserveExactBoundaries: false},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B36`)
            for (const day of ["2025-02-01", "2025-02-02"]) {
                const r = findTimeline(res.timelineRows, "A", undefined, day)
                assertDecimal(r.values.Opening, "0", `${eng} B36 ${day} Opening`)
                assertNull(r.values.Turnover, `${eng} B36 ${day} Turnover must be NULL`)
                assertDecimal(r.values.Closing, "0", `${eng} B36 ${day} Closing`)
            }
        }
    })

    runTest("B37_B38_before_first_and_after_last_negative_tail", () => {
        const spec = {
            fields: gapFields,
            rows: [
                {values: {PeriodDay: dt("2025-02-02"), Warehouse: s("A"), Opening: d(12), Turnover: d(-19), Closing: d(-7)}},
            ],
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-02-01", end: "2025-02-04", preserveExactBoundaries: false},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B37/B38`)
            const before = findTimeline(res.timelineRows, "A", undefined, "2025-02-01")
            assertDecimal(before.values.Opening, "12", `${eng} B37 before first -> Opening 12`)
            assertNull(before.values.Turnover, `${eng} B37 turnover null`)
            assertDecimal(before.values.Closing, "12", `${eng} B37 closing 12`)
            const after = findTimeline(res.timelineRows, "A", undefined, "2025-02-04")
            assertDecimal(after.values.Opening, "-7", `${eng} B38 tail opening -7`)
            assertNull(after.values.Turnover, `${eng} B38 tail turnover null`)
            assertDecimal(after.values.Closing, "-7", `${eng} B38 tail closing -7`)
        }
    })

    runTest("B39_nonstrict_nearest_next_opening_100_and_strict_gap_error", () => {
        const base = {
            fields: gapFields,
            rows: [
                {values: {PeriodDay: dt("2025-01-31"), Warehouse: s("A"), Opening: d(20), Turnover: d(30), Closing: d(50)}},
                {values: {PeriodDay: dt("2025-02-05"), Warehouse: s("A"), Opening: d(100), Turnover: d(5), Closing: d(105)}},
            ],
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-31", end: "2025-02-05", preserveExactBoundaries: false},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(base)], ["PG", pgCompute(base)]]) {
            assert.equal(res.ok, true, `${eng} B39 non-strict`)
            for (const day of ["2025-02-01", "2025-02-02", "2025-02-03", "2025-02-04"]) {
                const r = findTimeline(res.timelineRows, "A", undefined, day)
                assertDecimal(r.values.Opening, "100", `${eng} B39 ${day} Opening=100`)
                assertNull(r.values.Turnover, `${eng} B39 ${day} Turnover=NULL`)
                assertDecimal(r.values.Closing, "100", `${eng} B39 ${day} Closing=100`)
            }
        }
        const strict = {...base, validationOptions: {enforceContinuity: true}}
        for (const [eng, res] of [["TS", computeBalance$(strict)], ["PG", pgCompute(strict)]]) {
            assert.equal(res.ok, false, `${eng} B39 strict must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "balance_continuity_gap"),
                `${eng} B39 strict must emit balance_continuity_gap: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("B40_strict_duplicate_key_diagnostic", () => {
        const strict = {
            fields: gapFields,
            rows: [
                {values: {PeriodDay: dt("2025-02-01"), Warehouse: s("A"), Opening: d(10), Turnover: d(5), Closing: d(15)}},
                {values: {PeriodDay: dt("2025-02-01"), Warehouse: s("A"), Opening: d(10), Turnover: d(5), Closing: d(15)}},
            ],
            validationOptions: {enforceContinuity: true},
            formulas: [formula("Turnover", "Sum(Turnover)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(strict)], ["PG", pgCompute(strict)]]) {
            assert.equal(res.ok, false, `${eng} B40 strict must fail`)
            assert.ok(res.diagnostics.some(x => x.code === "balance_duplicate_key"),
                `${eng} B40 strict must emit balance_duplicate_key: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("B50_B51_null_row_blocks_carry_over_and_preserves_zero_turnover", () => {
        const spec = {
            fields: gapFields,
            rows: [
                {values: {PeriodDay: dt("2025-01-31"), Warehouse: s("A"), Opening: d(10), Turnover: d(0), Closing: d(10)}},
                {values: {PeriodDay: dt("2025-02-02"), Warehouse: s("A"), Opening: n(), Turnover: d(0), Closing: n()}},
                {values: {PeriodDay: dt("2025-02-04"), Warehouse: s("A"), Opening: d(25), Turnover: d(1), Closing: d(26)}},
            ],
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-31", end: "2025-02-04", preserveExactBoundaries: false},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} B50/B51`)
            const d01 = findTimeline(res.timelineRows, "A", undefined, "2025-02-01")
            assertNull(d01.values.Opening, `${eng} B50 02-01 Opening must be NULL`)
            assertNull(d01.values.Turnover, `${eng} B50 02-01 Turnover must be NULL`)
            assertNull(d01.values.Closing, `${eng} B50 02-01 Closing must be NULL`)
            const d02 = findTimeline(res.timelineRows, "A", undefined, "2025-02-02")
            assertNull(d02.values.Opening, `${eng} B50 02-02 Opening must be NULL`)
            assertDecimal(d02.values.Turnover, "0", `${eng} B50 02-02 Turnover must be decimal("0")`)
            assertNull(d02.values.Closing, `${eng} B50 02-02 Closing must be NULL`)
            const d03 = findTimeline(res.timelineRows, "A", undefined, "2025-02-03")
            assertDecimal(d03.values.Opening, "25", `${eng} B51 02-03 Opening=25 from next row`)
            assertNull(d03.values.Turnover, `${eng} B51 02-03 Turnover=NULL`)
            assertDecimal(d03.values.Closing, "25", `${eng} B51 02-03 Closing=25`)
        }
    })

    // -----------------------------------------------------------------------
    // E. Stock Register 7-movement Ledger (R19, R24-R27, R38-R48)
    // -----------------------------------------------------------------------
    runTest("R19_zero_turnover_vs_null_gap_turnover", () => {
        const spec = {
            sourceKind: "register_balance_and_turnovers",
            fields: STOCK_R_FIELDS,
            rows: STOCK_R_ROWS,
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-01", end: "2025-01-12", preserveExactBoundaries: false},
            formulas: [formula("Turnover", "Sum(Turnover)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} R19`)
            const d08 = findTimeline(res.timelineRows, "WH-A", "Item-1", "2025-01-08")
            assertDecimal(d08.values.Turnover, "0", `${eng} R19 08.01 turnover must be decimal("0")`)
            assertDecimal(d08.values.Closing, "50", `${eng} R19 08.01 closing=50`)
            const d10 = findTimeline(res.timelineRows, "WH-A", "Item-1", "2025-01-10")
            assertNull(d10.values.Turnover, `${eng} R19 10.01 turnover must be NULL`)
            assertDecimal(d10.values.Closing, "50", `${eng} R19 10.01 closing=50`)
        }
    })

    runTest("R24_empty_source_does_not_fabricate_keys", () => {
        const spec = {
            sourceKind: "register_balance_and_turnovers",
            fields: STOCK_R_FIELDS,
            rows: [],
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-01", end: "2025-01-31", preserveExactBoundaries: true},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} R24`)
            assert.equal(res.observedKeys.length, 0, `${eng} R24 observedKeys empty`)
            assert.equal(res.calendarPeriods.length, 0, `${eng} R24 calendarPeriods empty`)
            assert.equal(res.timelineRows.length, 0, `${eng} R24 timelineRows empty`)
            assertNull(res.overall.Closing, `${eng} R24 overall Closing NULL`)
        }
    })

    runTest("R25_R27_movements_vs_boundaries_and_rls_filter", () => {
        const specMov = {
            sourceKind: "register_balance_and_turnovers",
            boundaryMode: "movements",
            fields: STOCK_R_FIELDS,
            rows: STOCK_R_ROWS,
            boundaryRows: [rRow("2025-01-01", "WH-B", "Item-2", 5, 0, 5)],
            calendarAddition: {field: "PeriodDay", grain: "month", begin: "2025-01-01", end: "2025-05-31", preserveExactBoundaries: false},
            formulas: [formula("Closing", "Sum(Closing)", "*", "universal")],
        }
        const specBoth = {...specMov, boundaryMode: "movements_and_boundaries"}
        for (const [eng, rMov, rBoth] of [
            ["TS", computeBalance$(specMov), computeBalance$(specBoth)],
            ["PG", pgCompute(specMov), pgCompute(specBoth)],
        ]) {
            assert.equal(rMov.observedKeys.length, 1, `${eng} R25 movements only -> 1 key`)
            assert.equal(rBoth.observedKeys.length, 2, `${eng} R26 movements_and_boundaries -> 2 keys`)
            assertDecimal(rBoth.overall.Closing, "114", `${eng} R26 109 + 5 = 114`)
        }
        // R27: RLS sourceFilter hides WH-A -> zero observed keys, no fabricated rows!
        const rlsTs = computeBalance$({...specMov, sourceFilter: r => r.values.Warehouse.raw !== "WH-A"})
        assert.equal(rlsTs.observedKeys.length, 0, "TS R27 RLS hides WH-A")
        assert.equal(rlsTs.timelineRows.length, 0, "TS R27 no fabricated rows after RLS")
    })

    runTest("R47_exact_boundary_timestamps_6_buckets", () => {
        const rowsWithBoundary = [
            rRow("2025-01-01", "WH-A", "Item-1", 0, 0, 0, "2025-01-01"),
            rRow("2025-01-07", "WH-A", "Item-1", 0, 50, 50, "2025-01-07"),
            rRow("2025-02-01", "WH-A", "Item-1", 50, 25, 75, "2025-02-01"),
            rRow("2025-03-01", "WH-A", "Item-1", 75, 14, 89, "2025-03-01"),
            rRow("2025-04-01", "WH-A", "Item-1", 89, 30, 119, "2025-04-01"),
            rRow("2025-05-01", "WH-A", "Item-1", 119, -10, 109, "2025-05-01"),
        ]
        const spec = {
            sourceKind: "register_balance_and_turnovers",
            fields: STOCK_R_FIELDS,
            rows: rowsWithBoundary,
            calendarAddition: {field: "PeriodDay", grain: "month", begin: "2025-01-01", end: "2025-05-31", preserveExactBoundaries: true},
            formulas: buildDefaultPairFormulas$(validateAndPlanBalance$(STOCK_R_FIELDS).pairs),
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} R47`)
            assert.deepEqual(res.calendarPeriods, [
                "2025-01-01",
                "2025-01-07",
                "2025-02-01",
                "2025-03-01",
                "2025-04-01",
                "2025-05-01",
            ], `${eng} R47 must keep 2025-01-01 and 2025-01-07 distinct (6 buckets)`)
            assertDecimal(res.overall.Opening, "0", `${eng} R47 Open`)
            assertDecimal(res.overall.Turnover, "109", `${eng} R47 Turn`)
            assertDecimal(res.overall.Closing, "109", `${eng} R47 Close`)
        }
    })

    runTest("R48_aligned_5_months_0_109_109", () => {
        const spec = {
            sourceKind: "register_balance_and_turnovers",
            fields: STOCK_R_FIELDS,
            rows: STOCK_R_ROWS,
            calendarAddition: {field: "PeriodDay", grain: "month", begin: "2025-01-01", end: "2025-05-31", preserveExactBoundaries: false},
            formulas: buildDefaultPairFormulas$(validateAndPlanBalance$(STOCK_R_FIELDS).pairs),
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} R48`)
            assert.deepEqual(res.calendarPeriods, [
                "2025-01-01",
                "2025-02-01",
                "2025-03-01",
                "2025-04-01",
                "2025-05-01",
            ], `${eng} R48 must produce exactly 5 aligned months`)
            assertDecimal(res.overall.Opening, "0", `${eng} R48 Open`)
            assertDecimal(res.overall.Turnover, "109", `${eng} R48 Turn`)
            assertDecimal(res.overall.Closing, "109", `${eng} R48 Close`)
        }
    })

    runTest("R38_R46_multi_level_period_order_coarsest_to_finest", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "integer", role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
            field("PeriodMonth", {scalarKind: "integer", role: {periodNumber: 2, periodType: "main", periodGrain: "month"}}),
            field("PeriodYear", {scalarKind: "integer", role: {periodNumber: 3, periodType: "main", periodGrain: "year"}}),
            field("Warehouse", {scalarKind: "string", role: {dimension: true}}),
            field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Q"}}),
            field("Turnover", {scalarKind: "decimal", role: {turnover: true, balanceGroup: "Q"}}),
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Q"}}),
        ]
        const spec = {
            fields,
            rows: [
                {values: {PeriodYear: {kind: "integer", raw: 2025}, PeriodMonth: {kind: "integer", raw: 2}, PeriodDay: {kind: "integer", raw: 1}, Warehouse: s("A"), Opening: d(15), Turnover: d(5), Closing: d(20)}},
                {values: {PeriodYear: {kind: "integer", raw: 2025}, PeriodMonth: {kind: "integer", raw: 1}, PeriodDay: {kind: "integer", raw: 31}, Warehouse: s("A"), Opening: d(10), Turnover: d(5), Closing: d(15)}},
            ],
            formulas: buildDefaultPairFormulas$(validateAndPlanBalance$(fields).pairs),
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} R38-R46`)
            assertDecimal(res.overall.Opening, "10", `${eng} chronological opening=10`)
            assertDecimal(res.overall.Turnover, "10", `${eng} turnover=10`)
            assertDecimal(res.overall.Closing, "20", `${eng} chronological closing=20`)
        }
    })

    // -----------------------------------------------------------------------
    // Wave 4: SKB-02 (Cyrillic/arbitrary names, zero English regexes), SKAZ-04, SKM-10, SKM-14
    // -----------------------------------------------------------------------
    runTest("Wave4_SKB02_cyrillic_field_names_zero_english_regex", () => {
        const fields = [
            field("ПериодДень", {scalarKind: "date", role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
            field("Склад", {scalarKind: "string", role: {dimension: true}}),
            field("СуммаНачОст", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Сумма"}}),
            field("СуммаОборот", {scalarKind: "decimal", role: {turnover: true, balanceGroup: "Сумма"}}),
            field("СуммаПриход", {scalarKind: "decimal"}),
            field("СуммаКонОст", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Сумма"}}),
        ]
        const spec = {
            fields,
            rows: [
                {values: {"ПериодДень": dt("2025-02-01"), "Склад": s("Основной"), "СуммаНачОст": d(100), "СуммаОборот": d(50), "СуммаПриход": d(70), "СуммаКонОст": d(150)}},
                {values: {"ПериодДень": dt("2025-02-03"), "Склад": s("Основной"), "СуммаНачОст": d(150), "СуммаОборот": d(-20), "СуммаПриход": d(0), "СуммаКонОст": d(130)}},
            ],
            calendarAddition: {field: "ПериодДень", grain: "day", begin: "2025-02-01", end: "2025-02-03", preserveExactBoundaries: false},
            formulas: [
                formula("СуммаНачОст", "Sum(СуммаНачОст)"),
                formula("СуммаОборот", "Sum(СуммаОборот)"),
                formula("СуммаПриход", "Sum(СуммаПриход)"),
                formula("СуммаКонОст", "Sum(СуммаКонОст)"),
            ],
            groupLevels: [{fields: ["Склад"]}],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} Cyrillic balance must succeed: ${JSON.stringify(res.diagnostics)}`)
            assert.equal(res.validation.pairs[0].turnoverField, "СуммаОборот", `${eng} explicit Cyrillic turnover linked`)
            assert.equal(res.validation.periodFields[0].grain, "day", `${eng} explicit Cyrillic period grain`)
            assertDecimal(res.overall["СуммаНачОст"], "100", `${eng} Cyrillic opening`)
            assertDecimal(res.overall["СуммаОборот"], "30", `${eng} Cyrillic turnover`)
            assertDecimal(res.overall["СуммаПриход"], "70", `${eng} Cyrillic receipt flow`)
            assertDecimal(res.overall["СуммаКонОст"], "130", `${eng} Cyrillic closing`)
            const gapRow = res.timelineRows.find(r => r.periodKey === "2025-02-02")
            assertDecimal(gapRow.values["СуммаНачОст"], "150", `${eng} gap carry-forward`)
            assertNull(gapRow.values["СуммаОборот"], `${eng} gap turnover null`)
            assertNull(gapRow.values["СуммаПриход"], `${eng} gap flow null`)
        }
    })

    runTest("Wave4_SKAZ04_missing_explicit_turnover_in_second_row_fails", () => {
        const spec = {
            fields: gapFields,
            rows: [
                {values: {PeriodDay: dt("2025-01-01"), Warehouse: s("A"), Opening: d(10), Turnover: d(5), Closing: d(15)}},
                // Second row omits explicitly assigned Turnover field!
                {values: {PeriodDay: dt("2025-01-02"), Warehouse: s("A"), Opening: d(15), Closing: d(25)}},
            ],
            formulas: [formula("Opening", "Sum(Opening)"), formula("Turnover", "Sum(Turnover)"), formula("Closing", "Sum(Closing)")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, false, `${eng} SKAZ-04 must fail when explicit turnover is missing in row 2`)
            assert.ok(res.diagnostics.some(x => x.code === "missing_turnover_field" && x.field === "Turnover"),
                `${eng} SKAZ-04 expected missing_turnover_field: ${JSON.stringify(res.diagnostics)}`)
        }
    })

    runTest("Wave4_SKM10_week_ten_days_half_year_uniform_and_calendar_limit", () => {
        for (const [grain, begin, end, rowDate, expectedPeriods] of [
            ["week", "2025-01-08", "2025-01-20", "2025-01-09", ["2025-01-06", "2025-01-13", "2025-01-20"]],
            ["ten_days", "2025-01-15", "2025-02-05", "2025-01-25", ["2025-01-11", "2025-01-21", "2025-02-01"]],
            ["half_year", "2025-03-10", "2026-02-01", "2025-08-15", ["2025-01-01", "2025-07-01", "2026-01-01"]],
        ]) {
            const fields = [
                field("P", {scalarKind: "date", role: {periodNumber: 1, periodType: "main", periodGrain: grain, required: true}}),
                field("W", {scalarKind: "string", role: {dimension: true}}),
                field("Op", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "G"}}),
                field("Tr", {scalarKind: "decimal", role: {turnover: true, balanceGroup: "G"}}),
                field("Cl", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "G"}}),
            ]
            const spec = {
                fields,
                rows: [{values: {P: dt(rowDate), W: s("W1"), Op: d(10), Tr: d(5), Cl: d(15)}}],
                calendarAddition: {field: "P", grain, begin, end, preserveExactBoundaries: false},
                formulas: [formula("Op", "Sum(Op)"), formula("Tr", "Sum(Tr)"), formula("Cl", "Sum(Cl)")],
            }
            for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
                assert.equal(res.ok, true, `${eng} SKM-10 ${grain}: ${JSON.stringify(res.diagnostics)}`)
                assert.deepEqual(res.calendarPeriods, expectedPeriods, `${eng} SKM-10 ${grain} periods mismatch`)
            }
        }
        // Calendar period limit enforcement
        const limitedSpec = {
            fields: gapFields,
            rows: [{values: {PeriodDay: dt("2025-01-01"), Warehouse: s("A"), Opening: d(1), Turnover: d(1), Closing: d(2)}}],
            calendarAddition: {field: "PeriodDay", grain: "day", begin: "2025-01-01", end: "2025-01-20", preserveExactBoundaries: false, maxCalendarPeriods: 5},
            formulas: [formula("Closing", "Sum(Closing)")],
        }
        for (const [eng, res] of [["TS", computeBalance$(limitedSpec)], ["PG", pgCompute(limitedSpec)]]) {
            assert.equal(res.ok, false, `${eng} SKM-10 must enforce maxCalendarPeriods`)
            assert.ok(res.diagnostics.some(x => x.code === "calendar_limit_exceeded"), `${eng} expected calendar_limit_exceeded`)
        }
    })

    runTest("Wave4_SKM14_pivot_delimiter_chars_pipe_and_equals", () => {
        const fields = [
            field("PeriodDay", {scalarKind: "date", role: {periodNumber: 1, periodType: "main", periodGrain: "day", required: true}}),
            field("Warehouse", {scalarKind: "string", role: {dimension: true}}),
            field("Item", {scalarKind: "string", role: {dimension: true}}),
            field("Opening", {scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "Q"}}),
            field("Turnover", {scalarKind: "decimal", role: {turnover: true, balanceGroup: "Q"}}),
            field("Closing", {scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "Q"}}),
        ]
        const spec = {
            fields,
            rows: [
                {values: {PeriodDay: dt("2025-01-01"), Warehouse: s("A|Item=string:B"), Item: s("X"), Opening: d(0), Turnover: d(10), Closing: d(10)}},
                {values: {PeriodDay: dt("2025-01-01"), Warehouse: s("A"), Item: s("B|X"), Opening: d(0), Turnover: d(20), Closing: d(20)}},
            ],
            pivot: {rowFields: ["Warehouse"], colFields: ["Item"]},
            formulas: [formula("Closing", "Sum(Closing)")],
        }
        for (const [eng, res] of [["TS", computeBalance$(spec)], ["PG", pgCompute(spec)]]) {
            assert.equal(res.ok, true, `${eng} SKM-14 pivot delimiter test`)
            assert.equal(res.pivot.rowHeaders.length, 2, `${eng} distinct row headers with | and =`)
            assert.equal(res.pivot.colHeaders.length, 2, `${eng} distinct col headers with | and =`)
            const cell1 = res.pivot.cells.find(c => c.rowKeys.Warehouse.raw === "A|Item=string:B" && c.colKeys.Item.raw === "X")
            const cell2 = res.pivot.cells.find(c => c.rowKeys.Warehouse.raw === "A" && c.colKeys.Item.raw === "B|X")
            assertDecimal(cell1.values.Closing, "10", `${eng} cell1 exact`)
            assertDecimal(cell2.values.Closing, "20", `${eng} cell2 exact`)
        }
    })
} finally {
    runSkdSql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`, {t: stand})
}

console.log(`check-skd-balance: ${passed} PASS, ${failed} FAIL (${results.length} tests)`)
if (failed > 0) {
    process.exit(1)
}
