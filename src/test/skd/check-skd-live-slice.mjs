import assert from "node:assert/strict"
import crypto from "node:crypto"
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"
import {build} from "rolldown"
import {runSkdSql} from "./skd-stand.mjs"
import {checkBoundaries,checkCalendar,checkPrecision} from "./skd-calendar-cases.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const SKD_DIR = path.join(ROOT, "src/platform/skd")
const SCHEMA = "skd_test"
const APP_ORIGIN = "http://localhost:19221"
const DBA_ORIGIN = "http://localhost:19201"
const SUMMARY_TEMPLATE = JSON.parse(readFileSync(path.join(ROOT, "src/test/skd/fixture-app/templates/skd_summary_template.tsdoc.json"), "utf8"))

async function loadOutputProcessor() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-live-op-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `export {composeSpreadsheetDocument$, stripExportDetails$} from ${JSON.stringify(path.join(SKD_DIR, "output-processor.ts").replace(/\\/g, "/"))};\n`, "utf8")
    try {
        await build({input: entryPath, output: {file: bundlePath, format: "esm", codeSplitting: false}, logLevel: "silent"})
        return await import(pathToFileURL(bundlePath).href)
    } finally {
        rmSync(tmp, {recursive: true, force: true})
    }
}

function mintDevCookie(origin, entryPointId, siteId, email, sessSuffix) {
    const token = crypto.randomBytes(24).toString("base64url")
    const tokenHashHex = crypto.createHash("sha256").update(token, "utf8").digest("hex")
    const originHash = crypto.createHash("sha256").update(origin, "utf8").digest("hex")
    const cookieName = `R1_SESSION_${SCHEMA}_${entryPointId}_${originHash}`
    const sessId = `90000000-0000-0000-0000-${sessSuffix}0002`
    runSkdSql(`
        DELETE FROM a_auth_session WHERE id = '${sessId}';
        INSERT INTO a_auth_session (id, owner, site_id, token_hash, expire, version)
        SELECT '${sessId}', id, ${siteId}, decode('${tokenHashHex}', 'hex'), clock_timestamp() + interval '1 hour', version
          FROM a_auth_user WHERE email = '${email}';
    `, {schema: SCHEMA})
    return `${cookieName}=${token}`
}

async function postJson(url, body, cookie = null) {
    const headers = {"Content-Type": "application/json", "Origin": new URL(url).origin}
    if (cookie) headers["Cookie"] = cookie
    const res = await fetch(url, {method: "POST", headers, body: JSON.stringify(body)})
    const text = await res.text()
    let json
    try { json = JSON.parse(text) } catch { throw new Error(`Non-JSON response from ${url} (${res.status}): ${text.slice(0, 400)}`) }
    return {status: res.status, headers: res.headers, json}
}

function requireCleanAccount() {
    assert.equal(runSkdSql(`SELECT count(*) FROM a_skd_user_settings WHERE settings <> 'null'::jsonb AND site='00000000-0000-0000-0000-000000020066'
        AND user_ref=(SELECT id FROM a_auth_user WHERE email='1@localhost') AND report_code IN ('skd_summary_report','skd_operations_report','skd_stock_bt_report','skd_ledger_report','skd_require_begin','skd_require_end')`,
        {schema:SCHEMA}),"0","Use a clean fixture account")
}

function valRaw(obj, field) {
    const v = obj?.values?.[field]
    if (!v || typeof v !== "object") return v
    return v.kind === "null" ? null : v.raw
}

function keyRaw(obj, field) {
    const v = obj?.[field]
    if (!v || typeof v !== "object") return v
    return v.kind === "null" ? null : v.raw
}

function docGrid(doc) {
    return doc.rows.map(r => {
        const map = new Map()
        for (const c of r.cells) map.set(c.c, c)
        return map
    })
}

async function run() {
    const {composeSpreadsheetDocument$, stripExportDetails$} = await loadOutputProcessor()
    console.log("== Live SKD Vertical Slice Gate v2 (SKDN-01–07b · Java 19002 + PG 19432 + skd_test) ==")
    requireCleanAccount()

    const reportCount = Number(runSkdSql("SELECT count(*)::int FROM a_skd_report_map WHERE enabled AND site::text = (SELECT min(site::text) FROM a_skd_report_map);", {schema: SCHEMA}))
    console.log(`  a_skd_report_map enabled reports (per site): ${reportCount}`)
    assert(reportCount >= 7, `Expected >=7 published reports in a_skd_report_map, got ${reportCount}`)

    const pgVer = Number(runSkdSql("SELECT pg_version::bigint FROM a_runtime_publication LIMIT 1;", {schema: SCHEMA}))
    console.log(`  Published pg_version: ${pgVer}`)
    assert(pgVer >= 1)

    const appCookie = mintDevCookie(APP_ORIGIN, 19220, 2, "1@localhost", "00000001")
    const dbaCookie = mintDevCookie(DBA_ORIGIN, 19200, 1, "1@localhost", "00000002")
    const api = async (payload, restricted=false) => {
        const result = await postJson(APP_ORIGIN+"/api/runtime/skd_report"+(restricted?"?by_user=user_b%40localhost":""),payload,appCookie)
        assert.equal(result.json.ok,1,JSON.stringify(result.json.msg))
        return result.json
    }
    const total = (res,field="amount$") => valRaw(res.stream.find(s=>s.kind==="total"),field)
    const operations = res => res.stream.filter(s=>s.kind==="detail").map(d=>Number(valRaw(d,"op_no$"))).sort((a,b)=>a-b)
    const FIXTURE_CROSS_MAPS = {
        "skd_summary_report->skd_operations_report": {
            fields: {warehouse$: "warehouse$", product$: "item$", amount$: "amount$", op_no$: "op_no$"},
            params: {StartDate: "StartDate", EndDate: "EndDate"},
        },
        "skd_operations_report->skd_summary_report": {
            fields: {warehouse$: "warehouse$", item$: "product$", amount$: "amount$", op_no$: "op_no$"},
            params: {StartDate: "StartDate", EndDate: "EndDate"},
        },
        "skd_join_demo_report->skd_operations_report": {
            fields: {warehouse$: "warehouse$", product_title$: "item$", amount$: "amount$", op_no$: "op_no$"},
            params: {StartDate: "StartDate", EndDate: "EndDate"},
        },
        "skd_stock_bt_report->skd_register_balance_report": {
            fields: {period$: "period$", warehouse$: "warehouse$", product$: "product$"},
            params: {begin: "begin", end: "end"},
        },
        "skd_require_begin->skd_register_balance_report": {
            fields: {period$: "period$", warehouse$: "warehouse$", product$: "product$"},
            params: {begin: "begin", end: "end"},
        },
        "skd_require_end->skd_register_balance_report": {
            fields: {period$: "period$", warehouse$: "warehouse$", product$: "product$"},
            params: {begin: "begin", end: "end"},
        },
        "skd_ledger_report->skd_ledger_entries": {
            fields: {period$: "period$", account_code$: "account_code$"},
            params: {begin: "begin", end: "end"},
        },
    }
    const remapExpr = (expr, fieldMap) => {
        if (expr.kind === "group") return {...expr, items: expr.items.map(it => remapExpr(it, fieldMap))}
        const target = fieldMap[expr.field]
        if (!target) throw new Error(`Unmappable filter field: ${expr.field}`)
        return {...expr, field: target}
    }
    const hasMoveAction = act => Boolean(act?.hasMovement && ["turnover", "closing"].includes(act?.balanceRole))
    const drill = async (report, row, field, targetReportCode, restricted = false) => {
        if (!targetReportCode) {
            return api({
                action: "drilldown",
                actionToken: row.actions[field].token,
                drillMode: "details",
                windowId: report.meta.windowId,
                sourceResultId: report.meta.resultId,
            }, restricted)
        }
        // Wave 3 configuration hook protocol: details_read -> remap -> target execute(fixedFilters, fixedParameters)
        const details = await api({
            action: "details_read",
            actionToken: row.actions[field].token,
            windowId: report.meta.windowId,
            sourceResultId: report.meta.resultId,
        }, restricted)
        const mapping = FIXTURE_CROSS_MAPS[`${details.sourceReportCode}->${targetReportCode}`]
        assert(mapping, `Missing fixture cross-report mapping for ${details.sourceReportCode}->${targetReportCode}`)
        const fixedFilters = (details.activeFilters ?? []).map(f => remapExpr(f, mapping.fields))
        const periodField = details.periodBounds?.periodField
        for (const gk of details.groupKeys ?? []) {
            if (periodField && gk.field === periodField) continue
            const tgt = mapping.fields[gk.field]
            assert(tgt, `Unmappable cell key ${gk.field} -> ${targetReportCode}`)
            fixedFilters.push(gk.value.kind === "null"
                ? {kind: "cond", field: tgt, op: "is_null"}
                : {kind: "cond", field: tgt, op: "eq", value: gk.value})
        }
        const fixedParameters = {}
        for (const [k, v] of Object.entries(details.activeParameters ?? {})) {
            if (!v) continue
            const tgt = mapping.params[k]
            if (tgt) fixedParameters[tgt] = v
        }
        const execRes = await api({
            action: "execute",
            reportCode: targetReportCode,
            variantName: "Default",
            windowId: `${report.meta.windowId}_child_${targetReportCode}`,
            parameters: fixedParameters,
            fixedFilters,
            fixedParameters,
        }, restricted)
        return {
            ...execRes,
            resultId: execRes.meta.resultId,
            targetReportCode,
            variantName: execRes.meta.variantName,
            appliedFilters: execRes.meta.effectiveFilters,
            appliedParameters: execRes.meta.effectiveParameters,
            rowCount: execRes.meta.rowCount,
            _fixedFilters: fixedFilters,
            _fixedParameters: fixedParameters,
        }
    }
    await checkBoundaries({api,drill,valRaw,keyRaw,pgVer})
    if(process.argv.includes("--boundaries"))return
    await checkCalendar({api,drill,valRaw,keyRaw})
    await checkPrecision({api,drill,valRaw,pgVer})
    if(process.argv.includes("--calendar"))return
    const february = {StartDate:"2026-02-01",EndDate:"2026-02-28"}
    const summary = {reportCode:"skd_summary_report",variantName:"Default"}
    const runSummary = {action:"execute",...summary,windowId:"gate_filters",parameters:february}
    const dateValues = Object.fromEntries(Object.entries(february).map(([name,raw])=>[name,{kind:"date",raw}]))
    const condition = (field,op,raw,groupField) => ({field,op,kind:"cond",use:true,groupField,
        value:{kind:field==="amount$"?"decimal":"string",raw}})

    // -----------------------------------------------------------------------
    // SKDN-01a/b: Sanitized plan, join pruning, records vs aggregated, 3-level, overflow
    // -----------------------------------------------------------------------
    const execSum = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_summary_report",
        variantName: "Default",
        windowId: "gate_win_1",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execSum.json.ok, 1, `Execute Summary failed: ${JSON.stringify(execSum.json)}`)
    assert(execSum.json.plan && typeof execSum.json.plan === "object", "Expected authoritative sanitized plan")
    assert.equal(execSum.json.plan.querySql, undefined, "querySql MUST NOT leak in end-user plan")
    assert.equal(JSON.stringify(execSum.json.plan).includes("SELECT "), false, "SQL text MUST NOT leak in plan")
    assert.equal((execSum.json.rows ?? []).length, 0, "Raw diagnostic rows MUST be empty by default")
    assert.equal(execSum.json.stream[0].kind, "header", "Stream must begin with header item")
    assert(!execSum.json.plan.fields.some(f => f.dataPath === "ref$"), "Hidden field ref$ must not appear in plan.fields")

    // records mode keeps 2 detail rows for A/X (op_no$ = 1, 2)
    const axDetails = execSum.json.stream.filter(s => s.kind === "detail" && keyRaw(s.rowKey, "warehouse$") === "A" && keyRaw(s.rowKey, "product$") === "X")
    assert.equal(axDetails.length, 2, `Expected 2 record details for A/X, got ${axDetails.length}`)
    assert.deepEqual(axDetails.map(d => Number(valRaw(d, "op_no$"))).sort((a, b) => a - b), [1, 2])
    const totSum = execSum.json.stream.find(s => s.kind === "total")
    assert.equal(valRaw(totSum, "amount$"), "105")
    assert.equal(valRaw(totSum, "quantity$"), "10")

    // aggregated detail mode collapses A/X to 1 detail row
    const execAgg = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_summary_report",
        variantName: "AggregatedDetail",
        windowId: "gate_win_agg",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execAgg.json.ok, 1)
    const axAggDetails = execAgg.json.stream.filter(s => s.kind === "detail" && keyRaw(s.rowKey, "warehouse$") === "A" && keyRaw(s.rowKey, "product$") === "X")
    assert.equal(axAggDetails.length, 1, `Expected 1 aggregated detail row for A/X, got ${axAggDetails.length}`)
    assert.equal(valRaw(axAggDetails[0], "quantity$"), "3")
    assert.equal(valRaw(axAggDetails[0], "amount$"), "35")

    // ThreeLevel grouping: warehouse$ -> product$ -> operation_date$
    const exec3 = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_summary_report",
        variantName: "ThreeLevel",
        windowId: "gate_win_3lvl",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(exec3.json.ok, 1)
    const lvl3Nodes = exec3.json.stream.filter(s => s.kind === "group_header" && s.level === 3)
    assert(lvl3Nodes.length >= 4, `Expected >=4 level-3 date groups, got ${lvl3Nodes.length}`)

    // Optional join pruning verification on skd_join_demo_report
    const execNoJoin = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_join_demo_report",
        variantName: "WithoutJoin",
        windowId: "gate_win_j1",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execNoJoin.json.ok, 1)
    const j1 = execNoJoin.json.plan.joins.find(j => j.rightAlias === "w")
    const j2 = execNoJoin.json.plan.joins.find(j => j.rightAlias === "p")
    assert.equal(j1?.pruned, true, `Expected optional join w pruned in WithoutJoin, got ${JSON.stringify(j1)}`)
    assert.equal(j2?.pruned, true, `Expected unused optional join p pruned in WithoutJoin (SKB-01 no drillDownTargets), got ${JSON.stringify(j2)}`)
    assert.equal(valRaw(execNoJoin.json.stream.find(s => s.kind === "total"), "amount$"), "105")

    const execWithJoin = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_join_demo_report",
        variantName: "WithJoin",
        windowId: "gate_win_j2",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execWithJoin.json.ok, 1)
    assert.equal(execWithJoin.json.plan.joins.find(j => j.rightAlias === "w")?.pruned, false)
    assert.equal(valRaw(execWithJoin.json.stream.find(s => s.kind === "total"), "amount$"), "105")

    // Five fixture operations exceed the published limit of four. February fits exactly.
    {
        const ovf = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_variantless_report",
            windowId: "gate_win_ovf",
            parameters: {},
        }, appCookie)
        assert.equal(ovf.json.ok, 1)
        assert.equal(ovf.json.meta.overflow, true, "Expected overflow=true when 5 rows exceed limit=4")
        assert(ovf.json.meta.overflowMessage, "Expected clear overflowMessage")
        assert.equal(ovf.json.stream.length, 0, "Overflow MUST emit empty stream (no fake grand total!)")

        const narrowed = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_variantless_report",
            windowId: "gate_win_ovf_ok",
            parameters: {},
            userSettings: {filter: [{kind: "cond", field: "warehouse$", op: "eq", value: {kind: "string", raw: "B"}, use: true}]},
        }, appCookie)
        assert.equal(narrowed.json.ok, 1)
        assert.equal(narrowed.json.meta.overflow, false, "Post-filter 1 row must NOT overflow limit=4")
        assert.equal(valRaw(narrowed.json.stream.find(s => s.kind === "total"), "amount$"), "40")
    }
    console.log("  PASS SKDN-01a/b: sanitized plan, join pruning (w pruned, p kept), records vs aggregated, 3-level, post-filter overflow")

    // -----------------------------------------------------------------------
    // SKDN-02a/b/c: Drill-down preserves active filters, unmappable refusal, RLS, two windows
    // -----------------------------------------------------------------------
    const execX = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_summary_report",
        variantName: "Default",
        windowId: "gate_win_x",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
        userSettings: {filter: [{kind: "cond", field: "product$", op: "eq", value: {kind: "string", raw: "X"}, use: true}]},
    }, appCookie)
    assert.equal(execX.json.ok, 1)
    assert.equal(valRaw(execX.json.stream.find(s => s.kind === "total"), "amount$"), "75")
    const cells35 = execX.json.stream.filter(s => s.kind === "group_header" && valRaw(s, "amount$") === "35")
    assert.equal(cells35.length, 2, `Expected exactly 2 group cells with 35 (A and A/X), got ${cells35.length}`)
    for (const c of cells35) {
        // Same-report drill-down
        const ddSame = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "drilldown",
            actionToken: c.actions.amount$.token,
            drillMode: "details",
            windowId: "gate_win_x",
        }, appCookie)
        assert.equal(ddSame.json.ok, 1)
        const sameOps = ddSame.json.stream.filter(s => s.kind === "detail").map(d => Number(valRaw(d, "op_no$"))).sort((a, b) => a - b)
        assert.deepEqual(sameOps, [1, 2], `Same-report drill from ${c.nodeName} must yield [1,2], got ${JSON.stringify(sameOps)}`)

        // Cross-report transition via Wave 3 details_read -> FixedSettings execute (SKB-01 / SKB-09)
        const ddOther = await drill(execX.json, c, "amount$", "skd_operations_report")
        const otherOps = ddOther.stream.filter(s => s.kind === "detail").map(d => Number(valRaw(d, "op_no$"))).sort((a, b) => a - b)
        assert.deepEqual(otherOps, [1, 2], `Cross-report drill from ${c.nodeName} must yield [1,2], got ${JSON.stringify(otherOps)}`)
    }
    // Grand Total 75 -> ops [1, 2, 4]
    const totXTok = execX.json.stream.find(s => s.kind === "total").actions.amount$.token
    const ddTotX = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "drilldown",
        actionToken: totXTok,
        drillMode: "details",
        windowId: "gate_win_x",
    }, appCookie)
    assert.deepEqual(ddTotX.json.stream.filter(s => s.kind === "detail").map(d => Number(valRaw(d, "op_no$"))).sort((a, b) => a - b), [1, 2, 4])

    // Repeat with `ne` (product$ ne Y -> 75) and `like` (product$ like X% -> 75)
    for (const flt of [
        {kind: "cond", field: "product$", op: "ne", value: {kind: "string", raw: "Y"}, use: true},
        {kind: "cond", field: "product$", op: "like", value: {kind: "string", raw: "X%"}, use: true},
    ]) {
        const res = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_summary_report",
            variantName: "Default",
            windowId: "gate_win_op",
            parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
            userSettings: {filter: [flt]},
        }, appCookie)
        assert.equal(res.json.ok, 1)
        assert.equal(valRaw(res.json.stream.find(s => s.kind === "total"), "amount$"), "75", `Expected 75 for ${flt.op}`)
        const whA = res.json.stream.find(s => s.kind === "group_header" && s.level === 1 && keyRaw(s.rowKey, "warehouse$") === "A")
        const ddA = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "drilldown",
            actionToken: whA.actions.amount$.token,
            drillMode: "details",
            windowId: "gate_win_op",
        }, appCookie)
        assert.deepEqual(ddA.json.stream.filter(s => s.kind === "detail").map(d => Number(valRaw(d, "op_no$"))).sort((a, b) => a - b), [1, 2])
    }

    // Unmappable active filter refusal BEFORE querying target report (configuration hook refuses operation_date$)
    const execUnmap = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_summary_report",
        variantName: "Default",
        windowId: "gate_win_unmap",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
        userSettings: {filter: [{kind: "cond", field: "operation_date$", op: "eq", value: {kind: "date", raw: "2026-02-02"}, use: true}]},
    }, appCookie)
    assert.equal(execUnmap.json.ok, 1)
    await assert.rejects(
        () => drill(execUnmap.json, execUnmap.json.stream.find(s => s.kind === "total"), "amount$", "skd_operations_report"),
        /Unmappable filter field: operation_date\$/i,
        "Expected cross-report transition with unmappable active filter to be refused",
    )

    // Two windows + close_window isolation
    const win1 = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "execute", reportCode: "skd_summary_report", variantName: "Default", windowId: "gate_iso_1", parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"}}, appCookie)
    const win2 = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "execute", reportCode: "skd_summary_report", variantName: "Default", windowId: "gate_iso_2", parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"}}, appCookie)
    const closeW1 = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_iso_1"}, appCookie)
    assert.equal(closeW1.json.ok, 1)
    const win1Tok = win1.json.stream.find(s => s.kind === "total").actions.amount$.token
    const win2Tok = win2.json.stream.find(s => s.kind === "total").actions.amount$.token
    assert.equal((await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "drilldown", actionToken: win1Tok, windowId:'gate_iso_1', drillMode: "details"}, appCookie)).json.ok, 0, "Closed window token must fail")
    assert.equal((await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "drilldown", actionToken: win2Tok, windowId:'gate_iso_2', drillMode: "details"}, appCookie)).json.ok, 1, "Other window token must stay alive")

    // RLS user_b + cross-user token theft refused
    const execUserB = await postJson(`${APP_ORIGIN}/api/runtime/skd_report?by_user=user_b%40localhost`, {
        action: "execute",
        reportCode: "skd_summary_report",
        variantName: "Default",
        windowId: "gate_win_b",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execUserB.json.ok, 1)
    assert.equal(valRaw(execUserB.json.stream.find(s => s.kind === "total"), "amount$"), "40")
    assert.equal(execUserB.json.stream.find(s => keyRaw(s.rowKey, "warehouse$") === "A"), undefined)
    const theft = await postJson(`${APP_ORIGIN}/api/runtime/skd_report?by_user=user_b%40localhost`, {
        action: "drilldown",
        actionToken: totXTok,
        targetReportCode: "skd_operations_report",
    }, appCookie)
    assert.equal(theft.json.ok, 0)
    console.log("  PASS SKDN-02a/b/c: two 35 cells -> [1,2], total 75 -> [1,2,4], ne/like=75, unmappable refused, two-window close isolation, RLS user_b")

    // -----------------------------------------------------------------------
    // SKDN-03a/b: Variantless, Primary-first, validation, variant isolation, effectiveSettings
    // -----------------------------------------------------------------------
    const execPrimary = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_named_first_report",
        windowId: "gate_win_prim",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execPrimary.json.ok, 1)
    assert.equal(execPrimary.json.meta.variantName, "Primary")
    assert.equal(valRaw(execPrimary.json.stream.find(s => s.kind === "total"), "amount$"), "105")

    const execVless = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute",
        reportCode: "skd_variantless_report",
        windowId: "gate_win_vless",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execVless.json.ok, 1)
    assert.equal(valRaw(execVless.json.stream.find(s => s.kind === "total"), "amount$"), "105")
    assert(execVless.json.stream.some(s => s.kind === "group_header" && s.nodeName === "product$"))

    // Reject unknown field & bogus operator
    assert.equal((await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Default",
        userSettings: {filter: [{kind: "cond", field: "nonexistent$", op: "eq", value: {kind: "string", raw: "X"}, use: true}]},
    }, appCookie)).json.ok, 0)
    assert.equal((await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "settings_save", reportCode: "skd_summary_report", variantName: "Default",
        settings: {filter: [{kind: "cond", field: "product$", op: "bogus_op", value: {kind: "string", raw: "X"}, use: true}]},
    }, appCookie)).json.ok, 0)

    // settings_read returns effectiveSettings including Pivot axes
    const srPivot = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "settings_read", reportCode: "skd_summary_report", variantName: "Pivot",
    }, appCookie)
    assert.equal(srPivot.json.ok, 1)
    assert.equal(srPivot.json.effectiveSettings.pivot.rowField, "warehouse$")
    assert.equal(srPivot.json.effectiveSettings.pivot.colField, "product$")

    // Variant isolation + reset only selected variant
    await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "settings_save", reportCode: "skd_summary_report", variantName: "Default",
        settings: {filter: [{kind: "cond", field: "product$", op: "eq", value: {kind: "string", raw: "X"}, use: true}]},
        schemaVersion: pgVer,
    }, appCookie)
    const defSaved = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Default", windowId: "gate_win_iso_d",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(valRaw(defSaved.json.stream.find(s => s.kind === "total"), "amount$"), "75")
    const poIso = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "ProductOnly", windowId: "gate_win_iso_po",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(valRaw(poIso.json.stream.find(s => s.kind === "total"), "amount$"), "105")
    await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "settings_reset", reportCode: "skd_summary_report", variantName: "Default"}, appCookie)
    console.log("  PASS SKDN-03a/b: Primary-first, variantless, invalid field/op rejected, effectiveSettings.pivot, variant isolation")
    for (const [label,settings,value,numbers] of [
        ["record",{filter:[condition("amount$","gt","30")]},"40",[4]],
        ["product",{groupFilters:[condition("amount$","gt","30","product$")]},"105",[1,2,3,4]],
        ["warehouse",{groupFilters:[condition("amount$","gt","50","warehouse$")]},"65",[1,2,3]],
        ["X",{filter:[condition("product$","eq","X")]},"75",[1,2,4]],
        ["other operator",{groupFilters:[condition("amount$","le","50","warehouse$")]},"40",[4]],
    ]){
        const result=await api({...runSummary,userSettings:settings})
        assert.equal(total(result),value,label)
        if(label==="product")assert(!result.stream.some(s=>s.kind==="group_header" && keyRaw(s.rowKey,"product$")==="Y"))
        for(const target of [undefined,"skd_operations_report"]){
            const details=await drill(result,result.stream.find(r=>r.kind==="total"),"amount$",target)
            assert.deepEqual(operations(details),numbers,label)
            assert.equal(total(details),value)
        }
        console.log("  PASS",label,value,numbers)
    }
    for(const rowField of ["warehouse$","product$"]){
        const pivot={rowField,colField:rowField==="product$"?"warehouse$":"product$"}
        const grouped=await api({...runSummary,variantName:"Pivot",userSettings:{
            pivot,groupFilters:[condition("amount$","gt","50","warehouse$")],
        }})
        assert.equal(total(grouped),"65")
        for(const target of [undefined,"skd_operations_report"]){
            const details=await drill(grouped,grouped.stream.find(s=>s.kind==="total"),"amount$",target)
            assert.deepEqual(operations(details),[1,2,3])
        }
    }
    const receiver={reportCode:"skd_operations_report",variantName:"Default"}
    for(const wh of ["A","B","A"]){
        await api({...summary,action:"settings_save",schemaVersion:pgVer,settings:{filter:[condition("warehouse$","eq",wh)]}})
        try {
            const selected=await api(runSummary)
            assert.equal(total(selected),wh==="A"?"65":"40")
            if(wh!=="A")continue
            await api({...receiver,action:"settings_save",schemaVersion:pgVer,settings:{filter:[condition("op_no$","eq","2")]}})
            let child
            try {
                child=await drill(selected,selected.stream.find(s=>s.kind==="total"),"amount$",receiver.reportCode)
                assert.deepEqual(operations(child),[2])
            } finally {
                await api({...receiver,action:"settings_reset"})
            }
            const reset=await api({...runSummary,...receiver,windowId:child.meta.windowId,fixedFilters:child._fixedFilters,fixedParameters:child._fixedParameters,parameters:child._fixedParameters})
            assert.deepEqual(operations(reset),[1,2,3])
        } finally {
            await api({...summary,action:"settings_reset"})
        }
    }
    console.log("  PASS P11 on either axis, receiver narrowing/reset, 65→40→65")
    const conflicting=await api({...runSummary,userSettings:{filter:[condition("product$","eq","X"),condition("product$","eq","Y")]}})
    assert.equal(conflicting.meta.rowCount,0)
    const b=await api(runSummary,true)
    for(const target of [undefined,"skd_operations_report"]){
        const restricted=await drill(b,b.stream.find(s=>s.kind==="total"),"amount$",target,true)
        assert.deepEqual(operations(restricted),[4])
        assert.equal(total(restricted),"40")
    }
    await api({...summary,action:"settings_save",schemaVersion:pgVer,settings:{parameters:dateValues}})
    try {
        const saved=await api({...runSummary,parameters:undefined})
        assert.equal(total(saved),"105")
        for(const [key,date] of Object.entries(february))assert.equal(saved.meta.effectiveParameters[key].raw,date)
        assert.equal(total(await api({...runSummary,parameters:{EndDate:null}})),"155")
        assert.equal(total(await api({...runSummary,parameters:undefined,variantName:"ProductOnly"})),"155")
        const p11=condition("amount$","gt","50","warehouse$")
        await api({...summary,action:"settings_save",schemaVersion:pgVer,settings:{parameters:dateValues,groupFilters:[p11]}})
        const grouped=await api({...runSummary,parameters:undefined})
        assert.equal(total(grouped),"65")
        const groupTotal=grouped.stream.find(s=>s.kind==="total")
        const child=await drill(grouped,groupTotal,"amount$","skd_operations_report")
        const regenerated=await api({...runSummary,reportCode:"skd_operations_report",
            windowId:child.meta.windowId,
            fixedFilters:child._fixedFilters,fixedParameters:child._fixedParameters,
            parameters:{EndDate:"2026-03-01",StartDate:null}})
        assert.deepEqual(operations(regenerated),[1,2,3])
        assert.equal(total(regenerated),"65")
        assert.equal(regenerated.meta.effectiveParameters.EndDate.raw,"2026-02-28")
        for(const bad of [{windowId:"gate_unknown"},{windowId:runSummary.windowId,sourceResultId:regenerated.meta.resultId}]){
            const denied=await postJson(APP_ORIGIN+"/api/runtime/skd_report",{action:"drilldown",...bad,actionToken:groupTotal.actions.amount$.token},appCookie)
            assert.notEqual(denied.json.ok,1)
        }
        const old=await api({...runSummary,parameters:undefined})
        assert.equal(total(old),"65")
        const stale=await postJson(APP_ORIGIN+"/api/runtime/skd_report",{action:"drilldown",windowId:runSummary.windowId,actionToken:groupTotal.actions.amount$.token},appCookie)
        assert.notEqual(stale.json.ok,1)
    } finally {
        await api({...summary,action:"settings_reset"})
    }
    assert.equal(total(await api({...runSummary,parameters:undefined})),"155")
    console.log("  PASS saved dates, explicit clear, P11 reload, locked child, wrong window/result, stale action, B-only and Reset")

    // -----------------------------------------------------------------------
    // SKDN-04a/b/c: Pivot (normal + transposed) & Ratio & empty period & 155
    // -----------------------------------------------------------------------
    const execPivot = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Pivot", windowId: "gate_win_pivot",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(execPivot.json.ok, 1)
    assert(execPivot.json.stream.some(s => s.kind === "pivot_header"))
    assert(execPivot.json.stream.some(s => s.kind === "pivot_row" && s.axis === "row"))
    assert(execPivot.json.stream.some(s => s.kind === "pivot_row" && s.axis === "column"))
    const pBY = execPivot.json.stream.find(s => s.kind === "pivot_row" && s.axis === "both" && keyRaw(s.rowKey, "warehouse$") === "B" && keyRaw(s.colKey, "product$") === "Y")
    assert(pBY && pBY.isEmptyIntersection === true && pBY.values.amount$.kind === "null")
    const ddBY = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "drilldown", actionToken: pBY.actions.amount$.token, windowId:"gate_win_pivot", drillMode: "details"}, appCookie)
    assert.equal(ddBY.json.ok, 1)
    assert.equal(ddBY.json.rowCount, 0, "Empty B/Y intersection drill-down must return 0 ops")

    const pivotDoc = composeSpreadsheetDocument$(execPivot.json.plan, execPivot.json.stream, {title: "Pivot"})
    function verifyMatrix(doc, transposed) {
        const grid = docGrid(doc)
        for (const [wh, product, quantity, amount] of [
            ["A","X",3,35],["A","Y",3,30],["B","X",4,40],["B","Y",null,null],
            ["A","Total",6,65],["B","Total",4,40],["Total","X",7,75],["Total","Y",3,30],["Total","Total",10,105],
        ]) {
            const [row, column] = transposed ? [product,wh] : [wh,product]
            const base = [...grid[0].values()].find(c => c.text === column)
            const line = grid.slice(2).find(r => r.get(1)?.text === (row === "Total" ? "Grand Total" : row))
            assert(base && line, `Missing pivot header ${row}/${column}`)
            for (const [label, expected] of [["Quantity",quantity],["Amount",amount]]) {
                const header = [...grid[1].values()].find(c => c.c >= base.c && c.c < base.c + base.col_span && c.text === label)
                const cell = line.get(header.c)
                if (expected == null) { assert.equal(cell.value, undefined); assert.equal(cell.text,""); continue }
                assert.equal(Number(cell.value.raw), expected)
                assert.equal(cell.text, label === "Amount" ? expected.toFixed(2) : String(expected))
                assert(cell.details)
            }
        }
    }
    verifyMatrix(pivotDoc,false)

    // Transposed Pivot (product$ rows x warehouse$ cols)
    const execPivotT = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Pivot", windowId: "gate_win_pivot_t",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
        userSettings: {pivot: {rowField: "product$", colField: "warehouse$"}},
    }, appCookie)
    const pDocT = composeSpreadsheetDocument$(execPivotT.json.plan, execPivotT.json.stream, {title: "Pivot Transposed"})
    verifyMatrix(pDocT,true)

    // Ratio + empty period + Feb+Mar = 155
    const execRatio = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Ratio", windowId: "gate_win_ratio",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    assert.equal(valRaw(execRatio.json.stream.find(s => s.kind === "group_header" && s.level === 2 && keyRaw(s.rowKey, "warehouse$") === "A" && keyRaw(s.rowKey, "product$") === "X"), "ratio$"), "11.666666666666666666666666667")
    assert.equal(valRaw(execRatio.json.stream.find(s => s.kind === "total"), "ratio$"), "10.5")
    const execEmpty = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Default", windowId: "gate_win_empty",
        parameters: {StartDate: "2027-01-01", EndDate: "2027-01-31"},
    }, appCookie)
    assert.equal(execEmpty.json.stream.find(s => s.kind === "total").values.amount$.kind, "null")
    const execAll = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "Default", windowId: "gate_win_all",
        parameters: {},
    }, appCookie)
    assert.equal(valRaw(execAll.json.stream.find(s => s.kind === "total"), "amount$"), "155")
    console.log("  PASS SKDN-04a/b/c: Pivot (normal + transposed), B/Y empty=0 ops, Ratio 11.666.. & 10.5, empty=null, Feb+Mar=155")

    // -----------------------------------------------------------------------
    // SKDN-05a: Real md_template CustomLayout & CustomPivot + stripExportDetails$
    // -----------------------------------------------------------------------
    const execCustom = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "CustomLayout", windowId: "gate_win_cust",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    const customDoc = composeSpreadsheetDocument$(execCustom.json.plan, execCustom.json.stream, {
        templates: {"skd_summary_report$summary_template": SUMMARY_TEMPLATE},
    })
    const customText = customDoc.rows.flatMap(r => r.cells.map(c => c.text ?? "")).join(" | ")
    assert(customText.includes("NAMED HEAD"), "Expected NAMED HEAD winning priority 3")
    assert(!customText.includes("CUSTOM HEAD"), "CUSTOM HEAD must lose to NAMED HEAD")
    assert(customText.includes("CUSTOM FOOT"), "Expected CUSTOM FOOT row")
    assert(customText.includes("CUSTOM GRAND"), "Expected CUSTOM GRAND row")
    assert(customText.includes("65.00") && customText.includes("40.00") && customText.includes("105.00"))
    const cleanCustom = stripExportDetails$(customDoc)
    assert(!JSON.stringify(cleanCustom).includes("skd_action$"), "Export MUST strip all skd_action$ tokens")

    const execCP = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_summary_report", variantName: "CustomPivot", windowId: "gate_win_cp",
        parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
    }, appCookie)
    const cpDoc = composeSpreadsheetDocument$(execCP.json.plan, execCP.json.stream, {
        templates: {"skd_summary_report$summary_template": SUMMARY_TEMPLATE},
    })
    verifyMatrix(cpDoc,false)
    assert(cpDoc.rows.flatMap(r => r.cells.map(c => c.text ?? "")).filter(t => t === "CROSS").length >= 4, "Expected CROSS template on all 4 pivot intersections incl. empty B/Y")
    console.log("  PASS SKDN-05a: CustomLayout (NAMED HEAD/CUSTOM FOOT/CUSTOM GRAND), CustomPivot (CROSS on B/Y), stripExportDetails$")

    // -----------------------------------------------------------------------
    // SKDN-06a/b: Balance & Periodization (May 91/18/109 -> 71/20/18 -> +24/-6, MovementsOnly 0/18/18, Jan 100/-9/91 & 08.01=0 vs 10.01=null)
    // -----------------------------------------------------------------------
    const btMay = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_stock_bt_report", variantName: "Default", windowId: "gate_win_bt_may",
        parameters: {begin: "2025-05-16T00:00:00", end: "2025-05-19T23:59:59"},
    }, appCookie)
    assert.equal(btMay.json.ok, 1, `BT May failed: ${JSON.stringify(btMay.json)}`)
    assert.equal(JSON.stringify(btMay.json.stream).includes("balanceResult"), false, "Internal balanceResult dump must NOT leak")
    const btMayTot = btMay.json.stream.find(s => s.kind === "total")
    assert.equal(valRaw(btMayTot, "quantity_opening_balance$"), "91")
    assert.equal(valRaw(btMayTot, "quantity_turnover$"), "18")
    assert.equal(valRaw(btMayTot, "quantity_closing_balance$"), "109")
    const whNorth = btMay.json.stream.find(s => s.kind === "group_header" && keyRaw(s.rowKey, "warehouse$") === "North warehouse")
    const whSouth = btMay.json.stream.find(s => s.kind === "group_header" && keyRaw(s.rowKey, "warehouse$") === "South warehouse")
    const whWest = btMay.json.stream.find(s => s.kind === "group_header" && keyRaw(s.rowKey, "warehouse$") === "West cold storage")
    assert.equal(valRaw(whNorth, "quantity_closing_balance$"), "71")
    assert.equal(valRaw(whSouth, "quantity_closing_balance$"), "20")
    assert.equal(valRaw(whWest, "quantity_closing_balance$"), "18")
    assert(String(valRaw(whNorth, "status$")).includes("Carry-forward"))
    assert(String(valRaw(whSouth, "status$")).includes("Carry-forward"))

    const ddWest = await drill(btMay.json, whWest, "quantity_closing_balance$", "skd_register_balance_report")
    const westTot = ddWest.stream.find(s => s.kind === "total")
    assert.equal(valRaw(westTot, "receipt_qty$"), "24")
    assert.equal(valRaw(westTot, "expense_qty$"), "6")
    assert.equal(valRaw(westTot, "signed_qty$"), "18")

    const btMov = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_stock_bt_report", variantName: "MovementsOnly", windowId: "gate_win_bt_mov",
        parameters: {begin: "2025-05-16T00:00:00", end: "2025-05-19T23:59:59"},
    }, appCookie)
    assert.equal(btMov.json.ok, 1)
    const btMovTot = btMov.json.stream.find(s => s.kind === "total")
    assert.equal(valRaw(btMovTot, "quantity_opening_balance$"), "0")
    assert.equal(valRaw(btMovTot, "quantity_turnover$"), "18")
    assert.equal(valRaw(btMovTot, "quantity_closing_balance$"), "18")

    const btJan = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
        action: "execute", reportCode: "skd_stock_bt_report", variantName: "Daily", windowId: "gate_win_bt_jan",
        parameters: {begin: "2025-01-07T00:00:00", end: "2025-01-12T23:59:59"},
    }, appCookie)
    assert.equal(btJan.json.ok, 1)
    const btJanTot = btJan.json.stream.find(s => s.kind === "total")
    assert.equal(valRaw(btJanTot, "quantity_opening_balance$"), "100")
    assert.equal(valRaw(btJanTot, "quantity_turnover$"), "-9")
    assert.equal(valRaw(btJanTot, "quantity_closing_balance$"), "91")
    const janDays = btJan.json.stream.filter(s => s.kind === "group_header")
    assert(janDays.some(d => String(keyRaw(d.rowKey, "period$")).startsWith("2025-01-08") && d.values.quantity_turnover$?.kind === "decimal" && d.values.quantity_turnover$?.raw === "0"), "Expected numeric 0 on 2025-01-08")
    assert(janDays.some(d => String(keyRaw(d.rowKey, "period$")).startsWith("2025-01-10") && d.values.quantity_turnover$?.kind === "null" && d.values.quantity_turnover$?.raw === null), "Expected null on gap day 2025-01-10")
    console.log("  PASS SKDN-06a/b: May 91/18/109 -> 71/20/18 -> +24/-6, MovementsOnly 0/18/18, Jan 100/-9/91 (08.01=0, 10.01=null)")
    const may=btMay.json
    const nested=await drill(may,btMayTot,"quantity_closing_balance$")
    assert.deepEqual(nested.stream.filter(s=>s.kind==="group_header").map(r=>valRaw(r,"quantity_closing_balance$")).sort(),["18","20","71"])
    const west=nested.stream.find(r=>r.kind==="group_header" && keyRaw(r.rowKey,"warehouse$")==="West cold storage")
    for(const target of [undefined,"skd_register_balance_report"]){
        const result=await drill({meta:{windowId:may.meta.windowId,resultId:nested.resultId}},west,"quantity_turnover$",target)
        const details=result.stream.filter(r=>r.kind==="detail")
        if(target)assert.deepEqual(details.map(r=>Number(valRaw(r,"signed_qty$"))).sort((a,b)=>a-b),[-6,24])
        else {
            assert.deepEqual(["opening_balance","turnover","closing_balance"].map(f=>total(result,"quantity_"+f+"$")),["0","18","18"])
            assert(details.some(r=>String(valRaw(r,"period$")).startsWith("2025-05-19") && valRaw(r,"quantity_turnover$")==="0"))
        }
    }
    for(const still of [whNorth,whSouth])assert.equal(hasMoveAction(still.actions.quantity_turnover$),false)
    const jan=btJan.json
    const field="quantity_turnover$"
    const lines=jan.stream.filter(r=>String(keyRaw(r.rowKey,"period$")).startsWith("2025-01-08") && ["group_header","detail"].includes(r.kind))
    assert.equal(lines.length,3)
    for(const line of lines) {
        const expected=Number(valRaw(line,field))
        const debits=expected===0?[-20,20]:[expected]
        for(const target of [undefined,"skd_register_balance_report"]){
            const result=await drill(jan,line,field,target)
            const details=result.stream.filter(r=>r.kind==="detail")
            const value=target?"signed_qty$":field
            assert.deepEqual(details.map(r=>Number(valRaw(r,value))).sort((a,b)=>a-b),debits)
            for(const d of details){
                assert(String(valRaw(d,"period$")).startsWith("2025-01-08"))
                assert.equal(valRaw(d,"warehouse$"),Number(valRaw(d,value))<0?"North warehouse":"South warehouse")
                assert.equal(valRaw(d,"product$"),"Control SKU")
            }
            assert.equal(total(result,value),String(expected))
        }
    }
    const gap=janDays.find(r=>String(keyRaw(r.rowKey,"period$")).startsWith("2025-01-10"))
    assert.equal(hasMoveAction(gap.actions[field]),false)
    const gapDetail=await drill(jan,gap,field)
    assert.equal(total(gapDetail,field),null)
    assert.equal(total(gapDetail,"quantity_closing_balance$"),"91")
    assert(gapDetail.stream.filter(r=>r.kind==="detail").every(r=>valRaw(r,field)===null && valRaw(r,"period$")==="2025-01-10"))
    console.log("  PASS May nested 109, West 0/18/18 and +24/-6, Jan 8 both routes 0=[-20,20], North=[-20], South=[20], Jan 10 gap")
    const byWh=condition("amount$","gt","50","warehouse$")
    const persisted={resources:["quantity$"],groupFilters:[byWh],parameters:dateValues}
    const writeSettings=(which,settings)=>api({...which,action:"settings_save",settings,schemaVersion:pgVer})
    const readSettings=which=>api({...which,action:"settings_read"})
    await writeSettings(summary,persisted)
    try {
        for(const [settings,problem] of [
            ...["something",null].map(detailMode=>[{detailMode},/detailMode.*records.*aggregated/i]),
            ...["other",0,null].map(includeDetails=>[{includeDetails},/includeDetails.*true.*false/i]),
            ...["off",1,null].map(showGrandTotal=>[{showGrandTotal},/showGrandTotal.*true.*false/i]),
            ...["other",null].map(totalsPlacement=>[{totalsPlacement},/totalsPlacement.*begin.*end.*none/i]),
            [{selection:["missing$"]},/selection.*missing.*remove/i],
            [{order:[{field:"missing$",dir:"asc"}]},/order.*missing.*choose/i],
            [{order:[{field:"amount$",dir:"sideways"}]},/sideways.*amount.*Asc/i],
            [{groupFields:["product$","product$"]},/duplicate.*product.*remove/i],
            [{groupFields:["missing$"],pivot:{rowField:"warehouse$",colField:"product$"}},/missing.*select/i],
            [{...persisted,groupFields:["product$"]},/warehouse/],
            [{...persisted,pivot:{rowField:"product$",colField:"operation_date$"}},/warehouse|axis/],
            [{...persisted,pivot:{rowField:"product$"}},/axes/],
            [{...persisted,pivot:{rowField:"product$",colField:"product$"}},/different/],
            [{...persisted,pivot:{rowField:"unknown$",colField:"warehouse$"}},/unknown/],
            [{...persisted,resources:["op_no$"]},/op_no/],
            [{groupFilters:[{...byWh,op:"like"}]},/LIKE/],
            [{groupFilters:[{...byWh,value:{kind:"string",raw:"50"}}]},/decimal/],
            [{groupFilters:[{...byWh,op:"bad"}]},/operator/],
            [{groupFilters:[{...byWh,field:"bad$"}]},/bad/],
        ]) {
            for(const req of [{...summary,action:"settings_save",settings,schemaVersion:pgVer},{...runSummary,userSettings:settings}]) {
                const {json}=await postJson(APP_ORIGIN+"/api/runtime/skd_report",req,appCookie)
                assert.equal(json.ok,0,JSON.stringify(settings))
                assert.match(JSON.stringify(json.msg),problem)
                assert.doesNotMatch(JSON.stringify(json.msg),/Unknown DB Error/)
                assert.deepEqual((await readSettings(summary)).settings,persisted)
                const unchanged=await api({...runSummary,parameters:undefined})
                assert.deepEqual(operations(unchanged),[1,2,3])
                assert.deepEqual(unchanged.stream.filter(r=>r.kind==="group_header" && r.nodeName==="warehouse$")
                    .map(r=>keyRaw(r.rowKey,"warehouse$")),["A"])
                assert.equal(total(unchanged,"quantity$"),"6")
            }
        }
        console.log("  PASS SKAT-05 save + execute reject invalid detailMode, includeDetails, showGrandTotal, totalsPlacement (including null). A, 6 and operations 1-3 preserved after every rejection.")
        for(const hide of [persisted,{...persisted,resources:["amount$","quantity$"],selection:["op_no$","warehouse$","product$","quantity$"]}]) {
            await writeSettings(summary,hide)
            const report=await api({...runSummary,parameters:undefined})
            assert(!report.stream[0].columns.includes("amount$"))
            assert.equal(total(report,"quantity$"),"6")
            assert.deepEqual(operations(report),[1,2,3])
            for(const target of [undefined,"skd_operations_report"]) {
                const child=await drill(report,report.stream.find(r=>r.kind==="total"),"quantity$",target)
                assert.deepEqual(operations(child),[1,2,3])
            }
        }
    } finally { await api({...summary,action:"settings_reset"}) }
    for (const [settings,expected] of [
        [{filter:[condition("amount$","gt","50")],groupFields:["product$"]},[]],
        [{groupFilters:[{...byWh,use:false}],groupFields:["product$"]},[1,2,3,4]],
        [{groupFilters:[byWh]},[1,2,3]],
    ]){
        const report=await api({...runSummary,userSettings:settings})
        assert.deepEqual(operations(report),expected)
        if(expected.length) for(const target of [undefined,"skd_operations_report"]){
            const child=await drill(report,report.stream.find(r=>r.kind==="total"),"amount$",target)
            assert.deepEqual(operations(child),expected)
        }
    }
    console.log("  PASS unavailable level, missing/invalid axes, field/operator/type and op_no refused on save + execute, previous settings intact. Hidden Amount [1,2,3] both routes")
    const stock={reportCode:"skd_stock_bt_report",variantName:"Default"}
    const request={...stock,action:"execute",windowId:"gate_balance",parameters:{begin:"2025-05-16T00:00:00",end:"2025-05-19T23:59:59"}}
    const [opening,turnover,closing]=["quantity_opening_balance$","quantity_turnover$","quantity_closing_balance$"]
    const triple=report=>[opening,turnover,closing].map(f=>total(report,f))
    const stockFilter=(f,n,g="warehouse$")=>({...condition(f,"gt",String(n),g),value:{kind:"decimal",raw:String(n)}})
    const onlyNorth={groupFilters:[stockFilter(closing,50)]}
    const movements="skd_register_balance_report"
    const signed=res=>res.stream.filter(r=>r.kind==="detail").map(r=>Number(valRaw(r,"signed_qty$"))).sort((a,b)=>a-b)
    await writeSettings(stock,onlyNorth)
    try {
        assert.deepEqual((await readSettings(stock)).settings,onlyNorth)
        const report=await api(request)
        assert.deepEqual(triple(report),["71","0","71"])
        const group=report.stream.filter(r=>r.kind==="group_header")
        assert.equal(group.length,1)
        assert.equal(keyRaw(group[0].rowKey,"warehouse$"),"North warehouse")
        assert.equal(hasMoveAction(group[0].actions[closing]), false)
        const child=await drill(report,group[0],closing)
        assert.deepEqual(triple(child),["71","0","71"])
        const refreshed=await api({...request,drillResultId:child.resultId})
        assert.deepEqual(triple(refreshed),["71","0","71"])
        await writeSettings(stock,{groupFilters:[stockFilter(turnover,999)]})
        assert(!(await api(request)).stream.some(r=>r.kind!=="header"))
    } finally { await api({...stock,action:"settings_reset"}) }
    // The fixture restricts Summary to B, while the register policy permits all warehouses.
    const restrictedMay=await api({...request,userSettings:onlyNorth},true)
    assert.deepEqual(triple(restrictedMay),["71","0","71"])
    const restrictedNorth=restrictedMay.stream.find(r=>r.kind==="group_header")
    assert.deepEqual(triple(await drill(restrictedMay,restrictedNorth,closing,undefined,true)),["71","0","71"])
    const nestedMay=await api({...request,userSettings:{groupFields:["warehouse$","product$"],
        groupFilters:[stockFilter(closing,50,"product$")]}})
    assert.deepEqual(triple(nestedMay),["91","18","109"])
    const headers=nestedMay.stream.filter(r=>r.kind==="group_header")
    assert.equal(headers.filter(h=>keyRaw(h.rowKey,"warehouse$")).length,3)
    assert.deepEqual(headers.filter(h=>keyRaw(h.rowKey,"product$")).map(h=>valRaw(h,closing)),["71"])
    console.log("  PASS limited account 71 on permitted register, nested Product >50 preserves 3 warehouse totals and 109")
    const slice=await api({...request,variantName:"Daily",parameters:{begin:"2025-05-17T12:00:00",end:"2025-05-17T13:00:00"}})
    const dailyWest=slice.stream.find(r=>r.kind==="detail"&&keyRaw(r.rowKey,"warehouse$")==="West cold storage")
    assert.deepEqual(triple(slice),["115","-6","109"])
    assert.deepEqual([opening,turnover,closing].map(f=>valRaw(dailyWest,f)),["24","-6","18"])
    assert.equal(hasMoveAction(dailyWest.actions[opening]),false)
    const openState=await drill(slice,dailyWest,opening)
    assert(!openState.stream[0].columns.includes(closing))
    assert.equal(total(openState,opening),"24")
    assert.deepEqual(triple(await drill(slice,dailyWest,closing)),["24","-6","18"])
    for(const f of [turnover,closing]) {
        const moved=await drill(slice,dailyWest,f,movements)
        assert.deepEqual(signed(moved),[-6])
        assert.match(String(valRaw(moved.stream.find(r=>r.kind==="detail"),"period$")),/12:45/)
    }
    assert(!openState.stream.find(r=>r.kind==="detail").actions[opening])
    const gridSettings={order:[{field:"warehouse$",dir:"desc"}],pivot:{rowField:"warehouse$",colField:"product$"}}
    for(const pivot of [gridSettings.pivot,{rowField:"product$",colField:"warehouse$"}]) {
        const report=await api({...request,userSettings:{...gridSettings,pivot}})
        assert.deepEqual(triple(report),["91","18","109"])
        const intersections=report.stream.filter(r=>r.kind==="pivot_row"&&r.axis==="both")
        const key=(r,name)=>keyRaw({...r.rowKey,...r.colKey},name)
        assert.deepEqual(intersections.map(r=>key(r,"warehouse$")),["West cold storage","South warehouse","North warehouse"])
        const line=intersections[0]
        assert.equal(key(line,"product$"),"Control SKU")
        assert.deepEqual(signed(await drill(report,line,turnover,movements)),[-6,24])
        assert.deepEqual(triple(await drill(report,line,closing)),["0","18","18"])
        const filtered=await api({...request,userSettings:{...onlyNorth,pivot}})
        assert.deepEqual(triple(filtered),["71","0","71"])
    }
    const filteredWest=await api({...request,userSettings:{groupFilters:[stockFilter(turnover,10)]}})
    assert.deepEqual(triple(filteredWest),["0","18","18"])
    const moved=await drill(filteredWest,filteredWest.stream.find(r=>r.kind==="total"),turnover,movements)
    assert.deepEqual(signed(moved),[-6,24])
    assert.deepEqual(signed(await api({...request,reportCode:movements,windowId:moved.meta.windowId,fixedFilters:moved._fixedFilters,fixedParameters:moved._fixedParameters,parameters:moved._fixedParameters})),[-6,24])
    console.log("  PASS May filter 71/0/71 and empty; Daily opening 24, 12:45 -6, closing 18. Both pivot orientations + both routes, regenerated West [-6,24]")

    // -----------------------------------------------------------------------
    const dailyRequest={...request,variantName:"Daily",
        parameters:{begin:"2025-01-06T00:00:00",end:"2025-01-10T23:59:00"}}
    const negative={groupFilters:[{...stockFilter(turnover,0,"period$"),op:"lt"}]}
    const detailsOf=result=>result.stream.filter(r=>r.kind==="detail")
    const reloadChild=(parent,child,target)=>child._fixedFilters
        ? api({...parent,windowId:child.meta.windowId,reportCode:target??child.targetReportCode??stock.reportCode,variantName:child.variantName,fixedFilters:child._fixedFilters,fixedParameters:child._fixedParameters,parameters:child._fixedParameters,userSettings:undefined})
        : api({...parent,reportCode:target??stock.reportCode,variantName:child.variantName,drillResultId:child.resultId,parameters:undefined,userSettings:undefined})
    // A missing override inherits the profile. Only an explicit null opens that side.
    const january7={begin:"2025-01-07T00:00",end:"2025-01-07T23:59"}
    const timestamps=values=>Object.fromEntries(Object.entries(values).map(([k,raw])=>[k,{kind:raw===null?"null":"timestamp",raw}]))
    const dailyBase={...dailyRequest,parameters:undefined}
    const assertRefused=async (base,parameters,problem)=>{
        const before=(await readSettings(base)).settings
        for(const req of [
            {...base,action:"settings_save",settings:{parameters},schemaVersion:pgVer},
            {...base,userSettings:{parameters}},{...base,parameters},
        ]){
            const {json}=await postJson(APP_ORIGIN+"/api/runtime/skd_report",req,appCookie)
            assert.equal(json.ok,0,JSON.stringify(parameters))
            assert.match(JSON.stringify(json.msg),problem)
            assert.doesNotMatch(JSON.stringify(json.msg),/Unknown DB Error|2200[78]/)
            assert.deepEqual((await readSettings(base)).settings,before)
            assert.deepEqual(triple(await api(base)),["100","-8","92"])
        }
    }
    const grand=report=>report.stream.find(r=>r.kind==="total")
    try {
        for(const [dates,expected,posted] of [
            [january7,[100,-8,92],[-8]],
            [{...january7,begin:null},[0,92,92],[-8,100]],
            [{...january7,end:null},[100,9,109],[-20,-8,-6,-1,20,24]],
            [{begin:null,end:null},[0,109,109],[-20,-8,-6,-1,20,24,100]],
        ]){
            const parameters=timestamps(dates)
            await writeSettings(dailyBase,{parameters})
            assert.deepEqual((await readSettings(dailyBase)).settings.parameters,parameters)
            const report=await api(dailyBase)
            assert.deepEqual(report.meta.effectiveParameters,parameters)
            assert.deepEqual(triple(report).map(Number),expected)
            const child=await drill(report,grand(report),turnover,movements)
            for(const res of [child,await reloadChild(dailyBase,child,movements)]) assert.deepEqual(signed(res),posted)
        }
        await writeSettings(dailyBase,{parameters:{begin:january7.begin}})
        assert.equal(total(await api(dailyBase),turnover),"9")
        await writeSettings(dailyBase,{parameters:{end:january7.end}})
        await writeSettings(dailyBase,{showGrandTotal:true})
        assert.deepEqual((await readSettings(dailyBase)).settings.parameters,january7)
        assert.equal(total(await api({...dailyBase,parameters:{end:null}}),turnover),"9")
        assert.equal(total(await api({...dailyBase,userSettings:{parameters:{begin:null}}}),turnover),"92")
        for(const [params,problem] of [
            [{begin:"bad"},/timestamp.*Begin/],[{end:"2025-02-30T10:10"},/timestamp.*End/],
            [{begin:{kind:"decimal",raw:january7.begin}},/Begin.*timestamp/],
            [{begin:"2025-01-08T00:00"},/period.*later/],
        ]) await assertRefused(dailyBase,params,problem)
        const exact={begin:"2025-01-07T09:00:00.000000",end:"2025-01-07T09:00:00.000000"}
        await writeSettings(dailyBase,{parameters:exact})
        const single=await api(dailyBase)
        assert.deepEqual(single.meta.effectiveParameters,timestamps(exact))
        assert.equal(total(single,turnover),"-8")
        await assertRefused(dailyBase,{begin:"2025-01-07T09:00:00.000001"},/period.*later/)
    } finally { await api({...dailyBase,action:"settings_reset"}) }
    for(const key of ["begin","end"]){
        const base={...request,reportCode:"skd_require_"+key,parameters:undefined}
        try {
            assert.equal(total(await api(base),turnover),"-8")
            const other=key==="begin"?"end":"begin"
            await writeSettings(base,{parameters:{[other]:null}})
            assert.equal(total(await api(base),turnover),key==="begin"?"9":"92")
            await writeSettings(base,{parameters:timestamps(january7)})
            for(const empty of [null,{kind:"null",raw:null},""]){
                await assertRefused(base,{[key]:empty},new RegExp(key+" is required","i"))
            }
        } finally { await api({...base,action:"settings_reset"}) }
    }
    console.log("  PASS SKAU-02 stock -8,92,9,109 including Movements and reload. Required Begin/End, defaults, partial changes, null, legacy, equal times, invalid date/type/order rejected, saved day intact")
    const flowChecks=[]
    for(const [variantName,date,warehouse,values,lines] of [
        ["AccountFlows",null,null,[0,805,60,745,745],[480,300,60,240,720]],
        ["StockFlows",null,"North warehouse",[0,100,29,71,71],[100,0,8,-8,92]],
        ["StockFlows","2025-05-17","West cold storage",[0,24,6,18,18],[0,24,6,18,18]],
        ["DailyFlows",null,"South warehouse",[0,null,null,null,0],[0,null,null,null,0]],
    ]){
        const acc=variantName==="AccountFlows",daily=variantName==="DailyFlows"
        const reportCode=acc?"skd_ledger_report":"skd_stock_bt_report"
        const fields=(acc?["opening_balance","turnover_dt","turnover_ct","turnover","closing_balance"]:
            ["opening_balance","receipt","expense","turnover","closing_balance"]).map(k=>(acc?"amount_":"quantity_")+k+"$")
        const amounts=row=>fields.map(f=>{
            const val=row.values[f]
            assert.equal(val.kind,val.raw==null?"null":"decimal")
            return val.raw==null?null:Number(val.raw)
        })
        const selected=date??"2025-01-07"
        const input={action:"execute",variantName,reportCode,windowId:"gate_flows",
            parameters:{begin:(date??"2025-01-06")+"T00:00",end:daily?null:(date??"2025-01-10")+"T23:59"},
            userSettings:daily?{filter:[{kind:"cond",field:"period$",op:"le",value:{kind:"date",raw:"2025-01-10"}}]}:{}}
        const parent=await api(input)
        const source=parent.stream.find(r=>acc?r.kind==="group_header":daily?
            r.kind==="detail"&&valRaw(r,"warehouse$")===warehouse&&valRaw(r,"period$")===selected:
            r.axis==="both"&&keyRaw(r.colKey,"warehouse$")===warehouse)
        assert.deepEqual(amounts(source),values)
        if(daily){
            assert.equal(hasMoveAction(source.actions[closing]),false)
            assert.deepEqual(amounts(parent.stream.find(r=>r.kind==="group_header"&&keyRaw(r.rowKey,"period$")==="2025-01-08")),[92,20,20,0,92])
        }
        for(const f of daily?[closing]:fields.slice(1,3)){
            const child=await drill(parent,source,f)
            for(const result of [child,await api({action:"execute",windowId:input.windowId,
                reportCode,variantName,drillResultId:child.resultId})]){
                const rows=detailsOf(result)
                assert.equal(rows.length,date||daily?1:5)
                for(const r of rows){
                    assert.equal(valRaw(r,acc?"account_code$":"warehouse$"),acc?"41":warehouse)
                    if(!acc)assert.equal(valRaw(r,"product$"),"Control SKU")
                }
                assert.deepEqual(amounts(rows.find(r=>valRaw(r,"period$")===selected)),lines)
                assert.deepEqual(amounts(grand(result)),values)
                flowChecks.push({input,f,source:source.values,details:rows.map(r=>r.values),total:grand(result).values})
            }
        }
    }
    await api({action:"close_window",windowId:"gate_flows"})
    if(process.env.SKD_EVIDENCE_DIR)writeFileSync(path.join(process.env.SKD_EVIDENCE_DIR,"flows.json"),JSON.stringify(flowChecks,null,2))
    console.log("  PASS independent debit, credit, receipt and expense, gaps and reload",flowChecks.length)

    const ledger={...request,reportCode:"skd_ledger_report",parameters:undefined}
    try {
        const target="skd_ledger_entries"
        for(const [dates,expected,entries] of [
            [january7,[480,240,720],[300,-60]],
            [{...january7,begin:null},[0,720,720],[480,300,-60]],
            [{...january7,end:null},[480,265,745],[300,-60,25]],
            [{begin:null,end:null},[0,745,745],[480,300,-60,25]],
            [{begin:january7.begin,end:"2025-01-07T13:59:59.999999"},[480,300,780],[300]],
            [{begin:"2025-01-07T09:00:00.000001",end:"2025-01-07T14:00:00"},[780,-60,720],[-60]],
        ]){
            const parameters=timestamps(dates)
            await writeSettings(ledger,{parameters})
            const report=await api(ledger)
            assert.deepEqual(report.meta.effectiveParameters,parameters)
            assert.deepEqual([opening,turnover,closing].map(f=>Number(total(report,f.replace("quantity","amount")))),expected)
            const child=await drill(report,grand(report),"amount_turnover$",target)
            for(const result of [child,await reloadChild(ledger,child,target)]){
                assert.deepEqual(result.appliedParameters??result.meta.effectiveParameters,parameters)
                assert.deepEqual(detailsOf(result).map(r=>Number(valRaw(r,"signed_amount$"))),entries)
                assert.equal(Number(total(result,"signed_amount$")),expected[1])
            }
        }
    } finally { await api({...ledger,action:"settings_reset"}) }
    console.log("  PASS SKAU-02 account 41: 480/240/720 (+300,-60), open periods 720,265,745 and fractional start 780/-60/720. Parameters, entries, reload")

    // Compare signed detail rows, including both movements on the zero-net day.
    const dateCond=(op,day)=>({kind:"cond",field:"period$",op,value:{kind:"date",raw:"2025-01-"+day}})
    const allDays=[100,-8,-20,20,-1]
    for(const [op,day,values] of [
        ["eq","07",[-8]],["ne","07",[100,-20,20,-1]],["lt","07",[100]],
        ["le","07",[100,-8]],["gt","07",[-20,20,-1]],["ge","07",allDays.slice(1)],
        ["lt","08",[100,-8]],["ne","08",[100,-8,-1]],
        ["in",["07","09"],[-8,-1]],["not_in",["08"],[100,-8,-1]],
    ]){
        const item=Array.isArray(day)?{field:"period$",op,value:day.map(d=>dateCond("eq",d).value)}:dateCond(op,day)
        const saved={parameters:dailyRequest.parameters,filter:[item]}
        const expected=[...values].sort((a,b)=>a-b)
        const sum=values.reduce((s,v)=>s+v,0)
        try {
            await writeSettings(dailyBase,saved)
            assert.deepEqual((await readSettings(dailyBase)).settings,saved)
            const report=await api(dailyBase)
            assert.deepEqual(report.meta.effectiveParameters,timestamps(dailyRequest.parameters))
            assert.equal(Number(total(report,turnover)),sum,op)
            const admitted=["06","07","08","09","10"].filter(d=>({
                eq:d===day,ne:d!==day,lt:d<day,le:d<=day,gt:d>day,ge:d>=day,
                in:day.includes(d),not_in:!day.includes(d),
            })[op])
            assert.deepEqual(report.stream.filter(r=>r.kind==="group_header")
                .map(r=>keyRaw(r.rowKey,"period$").slice(-2)),admitted,op)
            assert.deepEqual(detailsOf(report).map(r=>valRaw(r,turnover)).filter(v=>v!=null)
                .map(Number).sort((a,b)=>a-b),expected,op)
            for(const target of [undefined,movements]){
                const child=await drill(report,grand(report),turnover,target)
                for(const res of [child,await reloadChild(dailyBase,child,target)]){
                    if(target) assert.deepEqual(signed(res),expected,op)
                    else {
                        const warehouses=res.stream.filter(r=>r.kind==="group_header")
                        const totals=Object.fromEntries(warehouses.filter(r=>valRaw(r,turnover)!=null)
                            .map(r=>[keyRaw(r.rowKey,"warehouse$"),Number(valRaw(r,turnover))]))
                        const south=values.includes(20)?20:0
                        assert.deepEqual(totals,{"North warehouse":sum-south,...(south?{"South warehouse":south}:{})})
                    }
                    assert.equal(Number(total(res,target?"signed_qty$":turnover)),sum)
                }
            }
            console.log("  PASS SKAU-01",op,day,sum,"both drills + reload",expected)
        } finally { await api({...dailyBase,action:"settings_reset"}) }
    }
    const rawDay={field:"period$",op:"eq",value:"2025-01-07"}
    assert.equal(total(await api({...dailyRequest,userSettings:{filter:[rawDay]}}),turnover),"-8")
    const exactMovement={...request,reportCode:movements,parameters:dailyRequest.parameters}
    for(const [op,expected] of [["eq",[]],["ne",allDays],["lt",[100,-8]],["le",[100,-8]],["gt",[-20,20,-1]],["ge",[-20,20,-1]]]){
        const filter=[{...rawDay,op,value:{kind:"timestamp",raw:"2025-01-07T09:00:00.000001"}}]
        assert.deepEqual(signed(await api({...exactMovement,userSettings:{filter}})),[...expected].sort((a,b)=>a-b))
    }
    console.log("  PASS SKAU-01 raw day, timestamp 09:00:00.000001 on movements, six comparisons")
    const verifyDays=async parent=>{
        const report=await api(parent)
        assert.equal(report.meta.rowCount,2)
        const days=report.stream.filter(r=>r.kind==="group_header")
        assert.deepEqual(days.map(r=>keyRaw(r.rowKey,"period$")),["2025-01-07","2025-01-09"])
        assert.equal(total(report,turnover),"-9")
        const expected=[["2025-01-07",-8],["2025-01-09",-1]]
        for(const [row,moves] of [[days[0],expected.slice(0,1)],[days[1],expected.slice(1)],[report.stream.find(r=>r.kind==="total"),expected]]) {
            for(const target of [undefined,movements]){
                const child=await drill(report,row,turnover,target)
                assert(child.appliedFilters.every(f=>f && typeof f==="object"))
                for(const result of [child,await reloadChild(parent,child,target)]){
                    assert.equal(result.meta?.rowCount??result.rowCount,moves.length)
                    const period=result.appliedParameters??result.meta.effectiveParameters
                    if(moves.length===1){
                        assert.equal(period.begin.raw,moves[0][0]+"T00:00:00")
                        assert.equal(period.end.raw,moves[0][0]+"T23:59:59.999999")
                    }
                    assert((result.appliedFilters??result.meta.effectiveFilters).some(f=>f.periodGrain==="day"))
                    const measure=target?"signed_qty$":turnover
                    assert.equal(Number(total(result,measure)),moves.reduce((s,[,v])=>s+v,0))
                    const entries=detailsOf(result)
                    if(!target)assert(entries.every(r=>moves.some(([day])=>valRaw(r,"period$")===day)))
                    const relevant=target?entries:entries.filter(r=>valRaw(r,measure)!==null)
                    assert.deepEqual(relevant.map(r=>["period$","warehouse$","product$",measure].map(k=>String(valRaw(r,k)))),
                        moves.map(([date,qty])=>[date+(target?"T09:00:00":""),"North warehouse","Control SKU",String(qty)]))
                }
            }
        }
    }
    await verifyDays({...dailyRequest,userSettings:negative})
    await writeSettings(dailyRequest,negative)
    try {
        assert.deepEqual((await readSettings(dailyRequest)).settings,negative)
        await verifyDays(dailyRequest)
    } finally { await api({...dailyRequest,action:"settings_reset"}) }
    const entire=await api(dailyRequest)
    for(const [day,place,state] of [["07","South","0"],["10","North","71"]]){
        const r=detailsOf(entire).find(r=>valRaw(r,"period$")==="2025-01-"+day&&valRaw(r,"warehouse$")===place+" warehouse")
        for(const f of [opening,closing]){
            const child=await drill(entire,r,f)
            assert(child.appliedFilters.every(x=>x&&typeof x==="object"))
            for(const result of [child,await reloadChild(dailyRequest,child)]){
                assert.deepEqual(triple(result),[state,null,state])
                assert.equal(detailsOf(result).length,1)
                const detail=detailsOf(result)[0]
                assert.match(valRaw(detail,"status$"),/no movements/i)
                assert.equal(valRaw(detail,"period$"),"2025-01-"+day)
                assert.equal(valRaw(detail,"warehouse$"),place+" warehouse")
                assert.equal(hasMoveAction(detail.actions[turnover]),false)
            }
        }
    }
    const emptyReport=await api({...dailyRequest,userSettings:{filter:[condition("warehouse$","eq","No such place")]}})
    assert.equal(emptyReport.meta.rowCount,0)
    assert(emptyReport.meta.effectiveFilters.every(Boolean))
    assert(emptyReport.stream.every(r=>r.kind==="header"))
    console.log("  PASS SKAR-01/02/08 saved and explicit dates, both routes + Generate 07 North 09:00 -8, 09 North 09:00 -1, total -9. South 0/null/0 and North 71/null/71, empty, terminal 24")

    for(const pivot of [null,gridSettings.pivot,{rowField:"product$",colField:"warehouse$"}]){
        for(const [order,expected] of [
            [[{field:closing,dir:"asc"}],["West","South","North"]],
            [[{field:turnover,dir:"desc"},{field:"warehouse$",dir:"asc"}],["West","North","South"]],
            [[{field:"warehouse$",dir:"desc"}],["West","South","North"]],
        ]){
            const report=await api({...request,userSettings:{order,pivot}})
            const lines=report.stream.filter(r=>pivot?r.kind==="pivot_row"&&r.axis==="both":r.kind==="group_header")
            assert.deepEqual(lines.map(r=>keyRaw({...r.rowKey,...r.colKey},"warehouse$").split(" ")[0]),expected)
            assert.deepEqual(triple(report),["91","18","109"])
        }
    }
    const verifyDetailMode=async (records,userSettings)=>{
        const report=await api({...request,userSettings})
        const expected=records?"records":"aggregated"
        assert.equal(report.plan.detailMode,expected)
        assert.equal(report.plan.includeDetails,records)
        assert.equal(detailsOf(report).length,records?9:0)
        assert.deepEqual(triple(report),["91","18","109"])
        if(!userSettings)assert.equal((await readSettings(stock)).effectiveSettings.detailMode,expected)
    }
    await verifyDetailMode(false)
    await verifyDetailMode(true,{detailMode:"records"})
    await verifyDetailMode(true,{includeDetails:true})
    await writeSettings(stock,{detailMode:"records",includeDetails:false})
    try {
        await verifyDetailMode(false)
        await verifyDetailMode(true,{detailMode:"records"})
        await writeSettings(stock,{detailMode:"records"})
        await verifyDetailMode(true)
        await verifyDetailMode(false,{detailMode:"aggregated"})
    } finally { await api({...stock,action:"settings_reset"}) }
    await verifyDetailMode(false)
    console.log("  PASS SKAT-03 default, legacy and Reset aggregated, direct Records nine rows, grouped totals 91/18/109")
    await writeSettings(stock,{groupFields:[],pivot:null,detailMode:"records",includeDetails:false})
    try{
        assert.equal((await readSettings(stock)).effectiveSettings.includeDetails,true)
        const flat=await api(request)
        assert(detailsOf(flat).length>0)
        assert(!flat.stream.some(s=>s.kind.startsWith("group_")))
        assert.deepEqual(triple(flat),["91","18","109"])
        for(const bad of [{detailMode:"aggregated",groupFields:[]},{groupFields:[opening]},
            {pivot:{rowField:turnover,colField:"product$"}},{pivot:{rowField:"warehouse$",colField:closing}}]){
            const {json}=await postJson(APP_ORIGIN+"/api/runtime/skd_report",{...stock,action:"settings_save",settings:bad,schemaVersion:pgVer},appCookie)
            assert.equal(json.ok,0)
            assert.match(JSON.stringify(json.msg),/Structure/)
            assert.deepEqual((await readSettings(stock)).effectiveSettings.groupFields,[])
            assert(!(await api(request)).stream.some(s=>s.kind.startsWith("group_")))
        }
    }finally{await api({...stock,action:"settings_reset"})}
    assert.equal((await api(request)).stream.filter(s=>s.kind==="group_header").length,3)
    for(const totalsPlacement of ["begin","none","end"]){
        const report=await api({...runSummary,userSettings:{groupFields:["amount$"],resources:["quantity$"],totalsPlacement}})
        const nodes=report.stream.filter(r=>r.kind==="group_header")
        assert.deepEqual(nodes.map(r=>Number(valRaw(r,"amount$"))),[15,20,30,40])
        const totals=totalsPlacement==="begin"?nodes:report.stream.filter(r=>r.kind==="group_footer")
        assert.deepEqual(totals.map(r=>Number(valRaw(r,"quantity$"))),totalsPlacement==="none"?[]:[1,2,3,4])
        assert.equal(total(report,"quantity$"),"10")
        assert.equal(total(report,"amount$"),undefined)
    }
    console.log("  PASS SKAR-03/04/05/07 three orders on groups + both axes, flat Records + Reset, keys and totals, refused saves + re-execution")
    // SKDN-07b: Live DBA Describe + invalid alias '$' hint
    // -----------------------------------------------------------------------
    const badDesc = await postJson(`${DBA_ORIGIN}/api/dba/skd-describe`, {
        draftId: "live-gate-bad", seq: 1, expectedPgVersion: pgVer, language: "sql",
        queryText: "SELECT quantity$ * 2 AS review_qty FROM skd_operation",
        queryHash: "bad-hash-1",
    }, dbaCookie)
    assert.equal(badDesc.json.ok, 1)
    assert.equal(badDesc.json.code, "error")
    assert(String(badDesc.json.error?.message ?? "").includes('ending with "$"'), `Expected '$' alias hint in error: ${JSON.stringify(badDesc.json)}`)

    const goodDesc = await postJson(`${DBA_ORIGIN}/api/dba/skd-describe`, {
        draftId: "live-gate-good", seq: 2, expectedPgVersion: pgVer, language: "sql",
        queryText: "SELECT op_no$, warehouse$, quantity$ * 2 AS review_qty$ FROM skd_operation WHERE date$ >= $1",
        queryHash: "good-hash-1",
        parameters: [{name: "StartDate", sqlType: "date"}],
    }, dbaCookie)
    assert.equal(goodDesc.json.ok, 1)
    assert.equal(goodDesc.json.fields[2].name, "review_qty$")
    assert.equal(Number(runSkdSql("SELECT pg_version::bigint FROM a_runtime_publication LIMIT 1;", {schema: SCHEMA})), pgVer)
    console.log("  PASS SKDN-07b: Live DBA Describe invalid alias '$' hint + valid review_qty$ (pg_version unchanged)")

    // Wave 0 live assertions: SKM-11, SKM-02, SKB-07 (report capabilities + print template)
    {
        // SKM-11: a_skd_report_map.schema_version matches a_runtime_publication.pg_version
        const mismatched = Number(runSkdSql(
            `SELECT count(*)::int FROM a_skd_report_map m CROSS JOIN a_runtime_publication p WHERE p.singleton AND m.schema_version <> p.pg_version;`,
            {schema: SCHEMA},
        ))
        assert.equal(mismatched, 0, "SKM-11: a_skd_report_map.schema_version must match a_runtime_publication.pg_version")

        // SKM-02: non-DBA/non-dev user_b (both direct session and by_user) requesting includeDeveloperDiagnostics=true on ProductOnly gets zero raw rows
        const userBCookie = mintDevCookie(APP_ORIGIN, 19220, 2, "user_b@localhost", "00000003")
        for (const [label, url, cookie] of [
            ["by_user", `${APP_ORIGIN}/api/runtime/skd_report?by_user=user_b%40localhost`, appCookie],
            ["direct", `${APP_ORIGIN}/api/runtime/skd_report`, userBCookie],
        ]) {
            const diagDenied = await postJson(url, {
                action: "execute",
                reportCode: "skd_summary_report",
                variantName: "ProductOnly",
                windowId: `gate_win_skm02_${label}`,
                parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
                includeDeveloperDiagnostics: true,
            }, cookie)
            assert.equal(diagDenied.json.ok, 1)
            assert.equal((diagDenied.json.rows ?? []).length, 0, `SKM-02 (${label}): ordinary user_b must receive empty rows even when includeDeveloperDiagnostics=true`)
        }

        // SKB-07: denied user cannot read report; allowed users can; report print template works via a_call_print_template
        const deniedRes = await postJson(`${APP_ORIGIN}/api/runtime/skd_report?by_user=user_denied%40localhost`, {
            action: "execute",
            reportCode: "skd_summary_report",
            variantName: "Default",
            windowId: "gate_win_skb07_denied",
            parameters: {StartDate: "2026-02-01", EndDate: "2026-02-28"},
        }, appCookie)
        assert.equal(deniedRes.json.ok, 0, "SKB-07: user_denied@localhost must be denied report execution")

        // Report print template read/save/restore via a_call_print_template (code 110 owned by skd_summary_report code 111)
        const tplReadAdmin = await postJson(`${APP_ORIGIN}/api/runtime/print_template`, {
            action: "read", code: 110, variant: "default",
        }, appCookie)
        assert.equal(tplReadAdmin.json.ok, 1, `SKB-07: admin read of report print template failed: ${JSON.stringify(tplReadAdmin.json)}`)
        assert.equal(tplReadAdmin.json.data?.editable, true)

        const tplReadUserB = await postJson(`${APP_ORIGIN}/api/runtime/print_template?by_user=user_b%40localhost`, {
            action: "read", code: 110, variant: "default",
        }, appCookie)
        assert.equal(tplReadUserB.json.ok, 1, `SKB-07: user_b read of report print template failed: ${JSON.stringify(tplReadUserB.json)}`)
        assert.equal(tplReadUserB.json.data?.editable, false)

        const tplReadDenied = await postJson(`${APP_ORIGIN}/api/runtime/print_template?by_user=user_denied%40localhost`, {
            action: "read", code: 110, variant: "default",
        }, appCookie)
        assert.equal(tplReadDenied.json.ok, 0, "SKB-07: user_denied must be denied report print template")

        const tplSaveAdmin = await postJson(`${APP_ORIGIN}/api/runtime/print_template`, {
            action: "save", code: 110, variant: "wave0_probe", source: SUMMARY_TEMPLATE,
        }, appCookie)
        assert.equal(tplSaveAdmin.json.ok, 1, `SKB-07: admin save of report print template failed: ${JSON.stringify(tplSaveAdmin.json)}`)
        const tplRestoreAdmin = await postJson(`${APP_ORIGIN}/api/runtime/print_template`, {
            action: "restore", code: 110, variant: "wave0_probe",
        }, appCookie)
        assert.equal(tplRestoreAdmin.json.ok, 1, `SKB-07: admin restore of report print template failed: ${JSON.stringify(tplRestoreAdmin.json)}`)
        console.log("  PASS Wave 0 live gates: SKM-11 version sync, SKM-02 diagnostics gate, SKB-07 report capabilities & print template")
    }

    // Wave 2 live assertions: attr_ref lazy tree expansion, strict md_union prohibition, deduplicated LEFT OUTER JOIN under RLS + EXPLAIN
    {
        const exp1 = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "fields_expand", reportCode: "skd_ref_tree_report", pathIds: [2],
        }, appCookie)
        assert.equal(exp1.json.ok, 1, `Wave 2 fields_expand [2] failed: ${JSON.stringify(exp1.json)}`)
        assert(exp1.json.children.some(c => c.dataPath === "warehouse_ref$.code$"))
        assert(exp1.json.children.some(c => c.dataPath === "warehouse_ref$.parent$" && c.expandable === true))

        const exp2 = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "fields_expand", reportCode: "skd_ref_tree_report", pathIds: [2, -6],
        }, appCookie)
        assert.equal(exp2.json.ok, 1)
        assert(exp2.json.children.some(c => c.dataPath === "warehouse_ref$.parent$.description$"))

        // Expanding union field [3] MUST be refused!
        const expUnion = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "fields_expand", reportCode: "skd_ref_tree_report", pathIds: [3],
        }, appCookie)
        assert.equal(expUnion.json.ok, 0, "Wave 2: fields_expand on md_union must be rejected")
        assert.match(JSON.stringify(expUnion.json.msg), /union/i)

        // Execute with 3 dot-walk paths sharing prefixes [2] and [2,-6] using strictly numeric IDs!
        const dotWire = {
            version: 1,
            items: [],
            additional_settings: {
                selection_ids: [[1], [2, -3], [2, -6, -3], [2, -6, -2], [4]],
                order_ids: [{field_ids: [1], dir: "asc"}],
                detail_mode: "records",
                include_details: true,
            },
        }
        const dotAdmin = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w2_admin",
            userSettings: dotWire,
            includeDeveloperDiagnostics: true,
            includeExplain: true,
        }, appCookie)
        assert.equal(dotAdmin.json.ok, 1, `Wave 2 execute failed: ${JSON.stringify(dotAdmin.json)}`)
        assert.equal(dotAdmin.json.meta.derefJoinPlan.length, 2, "Wave 2: expected exactly 2 deduplicated LEFT JOINs")
        const explainText = (dotAdmin.json.meta.explainPlan ?? []).join("\n")
        assert.equal((explainText.match(/Left Join/g) ?? []).length, 2, `Wave 2 EXPLAIN must show 2 Left Joins:\n${explainText}`)
        const adminDetails = dotAdmin.json.stream.filter(it => it.kind === "detail")
        assert.equal(adminDetails.length, 3)
        assert.equal(Number(dotAdmin.json.stream.find(it => it.kind === "total").values.amount$.raw), 175)
        assert.equal(adminDetails.find(d => d.values.code$.raw === "RE-1").values["warehouse_ref$.parent$.description$"].raw, "Central Region")
        assert.equal(adminDetails.find(d => d.values.code$.raw === "RE-3").values["warehouse_ref$.code$"].kind, "null")

        // RLS under user_b: wh_a and Central Region are hidden by skd_warehouse RLS, yet ALL 3 fact rows (175) stay preserved!
        const userBCookie = mintDevCookie(APP_ORIGIN, 19220, 2, "user_b@localhost", "00000004")
        const dotUserB = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w2_userb",
            userSettings: dotWire,
        }, userBCookie)
        assert.equal(dotUserB.json.ok, 1)
        const bDetails = dotUserB.json.stream.filter(it => it.kind === "detail")
        assert.equal(bDetails.length, 3, "Wave 2 RLS: LEFT OUTER JOIN must preserve all 3 fact rows for user_b")
        assert.equal(Number(dotUserB.json.stream.find(it => it.kind === "total").values.amount$.raw), 175)
        assert.equal(bDetails.find(d => d.values.code$.raw === "RE-1").values["warehouse_ref$.code$"].kind, "null")
        assert.equal(bDetails.find(d => d.values.code$.raw === "RE-2").values["warehouse_ref$.code$"].raw, "B")
        assert.equal(bDetails.find(d => d.values.code$.raw === "RE-2").values["warehouse_ref$.parent$.description$"].kind, "null")

        // Union ID-path [3, -3] MUST be explicitly rejected!
        const unionReq = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w2_union",
            userSettings: {version: 1, items: [], additional_settings: {selection_ids: [[1], [3, -3]]}},
        }, appCookie)
        assert.equal(unionReq.json.ok, 0, "Wave 2: union dot-path [3, -3] must be rejected")
        assert.match(JSON.stringify(unionReq.json.msg), /union/i)

        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_win_w2_admin"}, appCookie).catch(() => {})
        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_win_w2_userb"}, userBCookie).catch(() => {})
        console.log("  PASS Wave 2 live gates: lazy attr_ref expansion, md_union rejected, EXPLAIN 2 deduplicated LEFT JOINs, RLS preserves 175 with NULL")
    }

    // -----------------------------------------------------------------------
    // Wave 3 Live Gates: SKB-01 cross-report refusal, SKB-03 childWindowId, SKB-09 details_read, SKAZ-03 Receipt/Credit filter
    // -----------------------------------------------------------------------
    {
        // 1. SKB-01: Platform drilldown MUST refuse cross-report targetReportCode!
        const w3Sum = await api({action: "execute", reportCode: "skd_summary_report", variantName: "Default", windowId: "gate_win_w3_sum", parameters: february})
        const w3ATok = w3Sum.stream.find(s => s.kind === "group_header" && keyRaw(s.rowKey, "warehouse$") === "A").actions.amount$.token
        const crossRefused = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "drilldown",
            actionToken: w3ATok,
            targetReportCode: "skd_operations_report",
            windowId: "gate_win_w3_sum",
        }, appCookie)
        assert.equal(crossRefused.json.ok, 0, "SKB-01: platform drilldown must refuse cross-report targetReportCode")
        assert.equal("drillDownTargets" in w3Sum.plan, false, "SKB-01: sanitized plan must NOT expose drillDownTargets")

        // 2. SKB-03: childWindowId isolation — closing child tab window keeps parent tab tokens alive!
        const childRes = await api({
            action: "drilldown",
            actionToken: w3ATok,
            drillMode: "details",
            windowId: "gate_win_w3_sum",
            childWindowId: "gate_win_w3_child",
        })
        assert.deepEqual(operations(childRes), [1, 2, 3])
        assert(Array.isArray(childRes.plan.lockedParameters) && childRes.plan.lockedParameters.includes("StartDate"), "SKM-16 #4: child plan locks StartDate")
        await api({action: "close_window", windowId: "gate_win_w3_child"})
        const stillLiveParent = await api({action: "drilldown", actionToken: w3ATok, drillMode: "details", windowId: "gate_win_w3_sum"})
        assert.deepEqual(operations(stillLiveParent), [1, 2, 3], "SKB-03: closing child tab window must keep parent tab tokens live")

        // 3. SKB-09: details_read on detail row never leaks hidden ref$
        const w3DetailTok = w3Sum.stream.find(s => s.kind === "detail")?.actions?._row?.token
        const w3Details = await api({action: "details_read", actionToken: w3DetailTok, windowId: "gate_win_w3_sum"})
        assert(!w3Details.groupKeys.some(k => k.field === "ref$"), "SKB-09: details_read must never leak hidden ref$")

        // 4. SKAZ-03: Receipt vs Expense on Stock B&T (StockFlows) & Debit vs Credit on Ledger (AccountFlows) via details_read -> directional record filter!
        const w3Bt = await api({
            action: "execute",
            reportCode: "skd_stock_bt_report",
            variantName: "StockFlows",
            windowId: "gate_win_w3_bt",
            parameters: {begin: "2025-05-16T00:00:00", end: "2025-05-19T23:59:59"},
            userSettings: {pivot: null, groupFields: ["warehouse$"]},
        })
        const westRow = w3Bt.stream.find(s => s.kind === "group_header" && keyRaw(s.rowKey, "warehouse$") === "West cold storage")
        assert(westRow?.actions?.quantity_receipt$?.token, `Expected quantity_receipt$ action on StockFlows West row: ${JSON.stringify(westRow)}`)
        const recDet = await api({action: "details_read", actionToken: westRow.actions.quantity_receipt$.token, windowId: "gate_win_w3_bt"})
        assert.equal(recDet.resourceField, "quantity_receipt$")
        const recOnly = await api({
            action: "execute",
            reportCode: "skd_register_balance_report",
            variantName: "Default",
            windowId: "gate_win_w3_rec",
            parameters: recDet.activeParameters,
            fixedParameters: recDet.activeParameters,
            fixedFilters: [
                ...recDet.groupKeys.map(k => ({kind: "cond", field: k.field, op: "eq", value: k.value})),
                {kind: "cond", field: "receipt_qty$", op: "gt", value: {kind: "decimal", raw: "0"}},
            ],
        })
        assert.deepEqual(recOnly.stream.filter(r => r.kind === "detail").map(r => Number(valRaw(r, "signed_qty$"))), [24], "SKAZ-03: Receipt drill-down shows ONLY +24 receipt movement")

        const w3Led = await api({
            action: "execute",
            reportCode: "skd_ledger_report",
            variantName: "AccountFlows",
            windowId: "gate_win_w3_led",
            parameters: {begin: "2025-01-07T00:00:00", end: "2025-01-08T23:59:59"},
        })
        const ledTot = w3Led.stream.find(s => s.kind === "total")
        assert(ledTot?.actions?.amount_turnover_ct$?.token, `Expected amount_turnover_ct$ action on AccountFlows total: ${JSON.stringify(ledTot)}`)
        const ctDet = await api({action: "details_read", actionToken: ledTot.actions.amount_turnover_ct$.token, windowId: "gate_win_w3_led"})
        assert.equal(ctDet.resourceField, "amount_turnover_ct$")
        const ctOnly = await api({
            action: "execute",
            reportCode: "skd_ledger_entries",
            variantName: "Default",
            windowId: "gate_win_w3_ct",
            parameters: ctDet.activeParameters,
            fixedParameters: ctDet.activeParameters,
            fixedFilters: [{kind: "cond", field: "signed_amount$", op: "lt", value: {kind: "decimal", raw: "0"}}],
        })
        assert.deepEqual(ctOnly.stream.filter(r => r.kind === "detail").map(r => Number(valRaw(r, "signed_amount$"))), [-60], "SKAZ-03: Credit drill-down shows ONLY -60 credit entry")

        for (const w of ["gate_win_w3_sum", "gate_win_w3_bt", "gate_win_w3_rec", "gate_win_w3_led", "gate_win_w3_ct"]) {
            await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: w}, appCookie).catch(() => {})
        }
        console.log("  PASS Wave 3 live gates: SKB-01 cross-report refused, SKB-03 childWindowId isolation, SKB-09 details_read, SKAZ-03 Receipt (+24) & Credit (-60)")

        // -------------------------------------------------------------------
        // Wave 4 Live Gates: SKAZ-01 (dynamic Receipt/Expense in Default + groupFilter) & SKAZ-02 (MovementsOnly blocks unavailable Receipt before Save)
        // -------------------------------------------------------------------
        const w4Dyn = await api({
            action: "execute",
            reportCode: "skd_stock_bt_report",
            variantName: "Default",
            windowId: "gate_win_w4_dyn",
            parameters: {begin: "2025-05-16T00:00:00", end: "2025-05-19T23:59:59"},
            userSettings: {
                resources: ["quantity_opening_balance$", "quantity_receipt$", "quantity_expense$", "quantity_turnover$", "quantity_closing_balance$"],
                groupFilters: [{kind: "cond", groupField: "warehouse$", field: "quantity_receipt$", op: "gt", value: {kind: "decimal", raw: "20"}, use: true}],
            },
        })
        const w4Tot = w4Dyn.stream.find(s => s.kind === "total")
        assert.equal(valRaw(w4Tot, "quantity_receipt$"), "24", "SKAZ-01: dynamically added quantity_receipt$ must compute in Default")
        assert.equal(valRaw(w4Tot, "quantity_expense$"), "6", "SKAZ-01: dynamically added quantity_expense$ must compute in Default")
        assert.equal(w4Dyn.stream.filter(s => s.kind === "group_header").length, 1, "SKAZ-01: groupFilter on dynamic quantity_receipt$ > 20 admits only West")

        // SKAZ-02: MovementsOnly queryText omits quantity_receipt$/quantity_expense$ -> excluded from resourceCatalog & refused BEFORE Save!
        const movRead = await api({action: "settings_read", reportCode: "skd_stock_bt_report", variantName: "MovementsOnly"})
        assert(!movRead.resourceCatalog.some(r => r.name === "quantity_receipt$"), "SKAZ-02: unavailable quantity_receipt$ must be absent from MovementsOnly resourceCatalog")
        const movBadSave = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_save",
            reportCode: "skd_stock_bt_report",
            variantName: "MovementsOnly",
            schemaVersion: pgVer,
            settings: {resources: ["quantity_receipt$"]},
        }, appCookie)
        assert.notEqual(movBadSave.json.ok, 1, "SKAZ-02: MovementsOnly must refuse unavailable quantity_receipt$ BEFORE saving")
        const movBadFilter = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_save",
            reportCode: "skd_stock_bt_report",
            variantName: "MovementsOnly",
            schemaVersion: pgVer,
            settings: {filter: [{kind: "cond", field: "quantity_receipt$", op: "gt", value: {kind: "decimal", raw: "0"}, use: true}]},
        }, appCookie)
        assert.notEqual(movBadFilter.json.ok, 1, "SKAZ-02: MovementsOnly must refuse filter on unavailable quantity_receipt$ BEFORE saving")
        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_win_w4_dyn"}, appCookie).catch(() => {})
        console.log("  PASS Wave 4 live gates: SKAZ-01 dynamic Receipt/Expense + groupFilter in Default, SKAZ-02 MovementsOnly rejects unavailable fields before Save")

        // -------------------------------------------------------------------
        // Wave 5 Live Gates: SKB-08 server-side Conditional Appearance on unselected dot-walk field under RLS
        // -------------------------------------------------------------------
        const w5CaWire = {
            version: 1,
            items: [],
            additional_settings: {
                selection_ids: [[1], [4]], // code$, amount$ ONLY — warehouse_ref$.parent$.description$ is NOT selected!
                order_ids: [{field_ids: [1], dir: "asc"}],
                detail_mode: "records",
                include_details: true,
                appearance_ids: [{
                    presentation: "Central Region dot-walk highlight",
                    use: true,
                    field_ids: [[4]],
                    filter_ids: [{kind: "cond", field_ids: [2, -6, -2], op: "eq", value: {kind: "string", raw: "Central Region"}}],
                    style: {bold: true, backColor: "#DCFCE7"},
                }],
            },
        }
        const w5Admin = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w5_ca_admin",
            userSettings: w5CaWire,
        }, appCookie)
        assert.equal(w5Admin.json.ok, 1, `SKB-08 live CA execute failed: ${JSON.stringify(w5Admin.json)}`)
        const w5Details = w5Admin.json.stream.filter(it => it.kind === "detail")
        assert.equal(w5Details.length, 3)
        const re1 = w5Details.find(d => d.values.code$.raw === "RE-1")
        const re3 = w5Details.find(d => d.values.code$.raw === "RE-3")
        assert.equal(re1.serverAppearance, true, "SKB-08: stream row must mark serverAppearance=true")
        assert.equal(re1.appearance?.amount$?.backColor, "#DCFCE7", "SKB-08: server-side CA matched unselected dot-walk field for RE-1")
        assert.equal(re1.appearance?.amount$?.bold, true)
        assert.equal(re3.appearance?.amount$, undefined, "SKB-08: RE-3 (NULL warehouse) must NOT receive Central Region highlight")

        // Under user_b RLS: Central Region is hidden -> RE-1 must NOT match Central Region highlight (no RLS leak via CA!)
        const w5UserBCookie = mintDevCookie(APP_ORIGIN, 19220, 2, "user_b@localhost", "00000004")
        const w5UserB = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w5_ca_userb",
            userSettings: w5CaWire,
        }, w5UserBCookie)
        assert.equal(w5UserB.json.ok, 1)
        const re1B = w5UserB.json.stream.filter(it => it.kind === "detail").find(d => d.values.code$.raw === "RE-1")
        assert.equal(re1B.appearance?.amount$, undefined, "SKB-08 RLS: hidden Central Region must NOT leak through conditional appearance for user_b")

        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_win_w5_ca_admin"}, appCookie).catch(() => {})
        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_win_w5_ca_userb"}, w5UserBCookie).catch(() => {})
        console.log("  PASS Wave 5 live gates: SKB-08 server-side Conditional Appearance on unselected dot-walk field + zero RLS side-channel leak")

        // -------------------------------------------------------------------
        // Wave 6 Live Gates (SKV-04, SKV-06, SKV-07, SKV-11#3, SKV-12):
        //   - Real TypeSer skd_warehouse EmptyRef hierarchy (ZERO phantom 00000000-...-0069 root!)
        //   - settings_read resolves browser wireSettings dot-walk pathIds [2,-6,-2] & blocks union [3,-3]
        //   - True in_hierarchy under Admin & user_b RLS + rightField comparison
        //   - Server UserSettings storage mode (settings_save -> settings_read -> execute -> settings_reset)
        // -------------------------------------------------------------------
        const WH_ROOT_ID = "10000000-0000-0000-0000-000000000069"
        const WH_EMPTY_ID = "00000000-0000-0000-0000-000000000069"

        // 1. SKV-04 + SKV-11#3: Real catalog hierarchy via numeric ID-only group_type_ids (NO phantom EmptyRef!)
        const w6Hier = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w6_hier",
            userSettings: {
                version: 1,
                items: [],
                additional_settings: {
                    selection_ids: [[2], [4]],
                    group_field_ids: [[2]],
                    group_type_ids: [{field_ids: [2], group_type: "hierarchy"}],
                    detail_mode: "aggregated",
                    include_details: false,
                },
            },
        }, appCookie)
        assert.equal(w6Hier.json.ok, 1, `SKV-04 live hierarchy execute failed: ${JSON.stringify(w6Hier.json)}`)
        const w6Headers = w6Hier.json.stream.filter(it => it.kind === "group_header")
        assert(!w6Headers.some(h => h.values.warehouse_ref$?.raw === WH_EMPTY_ID && h.level === 1 && w6Headers.some(c => c.values.warehouse_ref$?.raw === WH_ROOT_ID && c.level > 1)),
            "SKV-04: EmptyRef parent$ must NEVER become a phantom parent folder above Central Region!")
        const rootHdr = w6Headers.find(h => h.values.warehouse_ref$?.raw === WH_ROOT_ID)
        assert(rootHdr && rootHdr.level === 1, `SKV-04: Central Region must be at level 1, got ${JSON.stringify(w6Headers.map(h => ({lvl: h.level, v: h.values.warehouse_ref$})))}`)
        assert.equal(Number(rootHdr.values.amount$.raw), 150, "SKV-04: Central Region hierarchy sum = RE-1(100) + RE-2(50) = 150")

        // 2. SKV-06: settings_read with client browser wireSettings resolves [2,-6,-2] into plan.fields & rejects union [3,-3] safely!
        const w6ReadDot = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_read",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            wireSettings: {
                version: 1,
                items: [],
                additional_settings: {selection_ids: [[1], [2, -6, -2], [4]]},
            },
        }, appCookie)
        assert.equal(w6ReadDot.json.ok, 1, `SKV-06 settings_read failed: ${JSON.stringify(w6ReadDot.json)}`)
        assert(
            w6ReadDot.json.plan.fields.some(f => f.dataPath === "warehouse_ref$.parent$.description$" && JSON.stringify(f.pathIds) === "[2,-6,-2]"),
            "SKV-06: settings_read MUST include resolved dot-walk descriptor [2,-6,-2] in plan.fields!",
        )
        const w6ReadUnion = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_read",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            wireSettings: {
                version: 1,
                items: [],
                additional_settings: {selection_ids: [[1], [3, -3], [4]]},
            },
        }, appCookie)
        assert.equal(w6ReadUnion.json.ok, 1, "SKV-06: union path in stale client wire must degrade softly with diagnostic")
        assert(!w6ReadUnion.json.plan.fields.some(f => String(f.dataPath).startsWith("subject_union$.")), "SKV-06: md_union path MUST NOT appear in plan.fields")

        // 3. SKV-07: Live HTTP in_hierarchy under Admin & user_b RLS + rightField comparison!
        const w6InHAdmin = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w6_inh_admin",
            userSettings: {
                version: 1,
                items: [],
                additional_settings: {
                    selection_ids: [[1], [4]],
                    detail_mode: "records",
                    include_details: true,
                    filter_ids: [
                        {kind: "cond", field_ids: [2], op: "in_hierarchy", value: {kind: "ref", raw: WH_ROOT_ID}},
                        {kind: "cond", field_ids: [4], op: "ge", right_field_ids: [4]},
                    ],
                },
            },
        }, appCookie)
        assert.equal(w6InHAdmin.json.ok, 1, `SKV-07 live in_hierarchy+rightField failed: ${JSON.stringify(w6InHAdmin.json)}`)
        assert.deepEqual(
            w6InHAdmin.json.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw).sort(),
            ["RE-1", "RE-2"],
            "SKV-07: in_hierarchy(Central Region) must match RE-1 & RE-2 (excluding RE-3)",
        )
        const w6InHUserB = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "execute",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            windowId: "gate_win_w6_inh_userb",
            userSettings: {
                version: 1,
                items: [],
                additional_settings: {
                    selection_ids: [[1], [4]],
                    detail_mode: "records",
                    include_details: true,
                    filter_ids: [{kind: "cond", field_ids: [2], op: "in_hierarchy", value: {kind: "ref", raw: WH_ROOT_ID}}],
                },
            },
        }, w5UserBCookie)
        assert.equal(w6InHUserB.json.ok, 1)
        assert.deepEqual(
            w6InHUserB.json.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw),
            [],
            "SKV-07 RLS: Central Region itself is hidden from user_b -> 0 descendant rows leaked",
        )

        // 4. SKV-12: Server UserSettings storage adapter contract (settings_save -> settings_read -> execute -> settings_reset)
        const srvWire = {
            version: 1,
            items: [],
            additional_settings: {
                selection_ids: [[1], [2, -6, -2], [4]],
                order_ids: [{field_ids: [1], dir: "desc"}],
                detail_mode: "records",
                include_details: true,
            },
        }
        const srvSave = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_save",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            settingsKey: "server_mode_probe",
            settings: srvWire,
        }, appCookie)
        assert.equal(srvSave.json.ok, 1, `SKV-12 server settings_save failed: ${JSON.stringify(srvSave.json)}`)
        const srvRead = await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_read",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            settingsKey: "server_mode_probe",
        }, appCookie)
        assert.equal(srvRead.json.ok, 1)
        assert.deepEqual(srvRead.json.wireSettings.additional_settings.selection_ids, [[1], [2, -6, -2], [4]])
        assert(srvRead.json.plan.fields.some(f => f.dataPath === "warehouse_ref$.parent$.description$"))
        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {
            action: "settings_reset",
            reportCode: "skd_ref_tree_report",
            variantName: "Default",
            settingsKey: "server_mode_probe",
        }, appCookie)

        for (const w of ["gate_win_w6_hier", "gate_win_w6_inh_admin"]) {
            await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: w}, appCookie).catch(() => {})
        }
        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: "gate_win_w6_inh_userb"}, w5UserBCookie).catch(() => {})
        console.log("  PASS Wave 6 live gates: SKV-04 real EmptyRef hierarchy, SKV-06 settings_read wire dot-walk + md_union guard, SKV-07 in_hierarchy+rightField+RLS, SKV-12 server storage mode")
    }

    // Clean up test windows & admin settings
    for (const w of ["gate_filters","gate_win_1", "gate_win_agg", "gate_win_3lvl", "gate_win_j1", "gate_win_j2", "gate_win_ovf", "gate_win_ovf_ok", "gate_win_x", "gate_win_op", "gate_win_unmap", "gate_iso_2", "gate_win_b", "gate_win_prim", "gate_win_vless", "gate_win_iso_d", "gate_win_iso_po", "gate_win_pivot", "gate_win_pivot_t", "gate_win_ratio", "gate_win_empty", "gate_win_all", "gate_win_cust", "gate_win_cp", "gate_win_bt_may", "gate_win_bt_mov", "gate_win_bt_jan", "gate_win_skm02_by_user", "gate_win_skm02_direct", "gate_win_skb07_denied"]) {
        await postJson(`${APP_ORIGIN}/api/runtime/skd_report`, {action: "close_window", windowId: w}, appCookie).catch(() => {})
    }
    requireCleanAccount()
    console.log("ALL LIVE SKD VERTICAL SLICE GATE v2 CHECKS PASSED!")
}

run().catch(err => {
    console.error("LIVE GATE FAILED:", err)
    process.exit(1)
})
