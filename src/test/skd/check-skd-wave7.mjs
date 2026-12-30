/**
 * Wave 7 Comprehensive Verification & Benchmark Suite (UNF-SKD-01 through UNF-SKD-06).
 *
 * Verifies:
 *   1. UNF-SKD-02: SELECT ALLOWED / ВЫБРАТЬ РАЗРЕШЕННЫЕ for accumulation/turnover/info registers,
 *      catalogs, documents — TS compiler + PG 18 RLS isolation (ДвижениеТоваров scenario).
 *   2. UNF-SKD-01: SKD Charts (bar, stacked_bar, line, pie, funnel) — TS executor, pure SVG
 *      string emitter, output-processor (Print drawing + XLSX numeric table + stripExportDetails$),
 *      and live PG 18 chart stream + real action-token details_read & drilldown.
 *   3. UNF-SKD-03: Embedded / headless SKD schemas outside Reports/ navigation — client
 *      executeSkdReportHeadless$ + server SQL API a_skd_execute_report under full RLS/capabilities.
 *   4. UNF-SKD-04: FunctionalOptions hook (q_schema_parameter.functional_options_parameter$,
 *      a_capabilities(ctx)->'functional_options', Refresh(CheckAvailability) in TS & PG).
 *   5. UNF-SKD-05: MXL (<document>) & SKD (<dcsat:AreaTemplate>) -> .tsdoc.json converter tested
 *      with synthetic XML templates and a composeSpreadsheetDocument$ bindings round-trip.
 *   6. UNF-SKD-06: 6 UNF Report Archetypes benchmark on 10,000–35,000 rows (107K rows total)
 *      in isolated PG 18 with EXPLAIN (ANALYZE, BUFFERS) and server UserSettings storage round-trip.
 */
import assert from "node:assert/strict"
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {build} from "rolldown"
import {runSkdSql} from "./skd-stand.mjs"

const ROOT = process.cwd()
const SCHEMA = "skd_wave7_test"
const SITE = "00000000-0000-0000-0000-000000020066"
const ADMIN = "10000000-0000-0000-0000-000000000001"
const USER_B = "10000000-0000-0000-0000-000000000002"
const EMPTY_REF = "00000000-0000-0000-0000-000000000069"

async function loadModules() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-w7-"))
    const entry = path.join(tmp, "entry.ts")
    const outFile = path.join(tmp, "bundle.mjs")
    writeFileSync(entry, [
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/query/register-query-compiler.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/plan-compiler.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/executor.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/output-processor.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/chart-svg.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/client.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/settings-composer.ts"))}`,
        `export * from ${JSON.stringify(path.join(ROOT, "src/platform/skd/mxl-converter.ts"))}`,
    ].join("\n"))
    await build({
        input: entry,
        output: {file: outFile, format: "esm", codeSplitting: false},
        resolve: {alias: {src: path.join(ROOT, "src")}},
        logLevel: "silent",
    })
    const mod = await import(pathToFileURL(outFile).href)
    return {mod, cleanup: () => rmSync(tmp, {recursive: true, force: true})}
}

function sqlLit(val) {
    return `'${String(val).replace(/'/g, "''")}'`
}

function callSkd(userRef, reqObj) {
    const res = runSkdSql(`
        BEGIN;
        SELECT set_config('r1.current_user_ref', ${sqlLit(userRef)}, true);
        CREATE TEMP TABLE _w7_reply (payload text) ON COMMIT DROP;
        DO $call$
        DECLARE
            v_ctx a_ctx := (NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(userRef)}::uuid, ${sqlLit(userRef)}::uuid, ${sqlLit(SITE)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx;
            v_res a_result := (false, ARRAY[]::text[], false)::a_result;
            v_out jsonb;
        BEGIN
            CALL a_call_skd_report(v_ctx, v_res, ${sqlLit(JSON.stringify(reqObj))}::jsonb, v_out);
            INSERT INTO _w7_reply VALUES (jsonb_build_object(
                'failed', coalesce(v_res.failed, false),
                'msg', coalesce(to_jsonb(v_res.msg), '[]'::jsonb),
                'data', v_out
            )::text);
        END;
        $call$;
        SELECT payload FROM _w7_reply;
        COMMIT;
    `, {schema: SCHEMA})
    const line = res.split("\n").filter(Boolean).at(-1)
    return JSON.parse(line)
}

function setupPgSchema() {
    runSkdSql(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE; CREATE SCHEMA "${SCHEMA}";`)
    runSkdSql(`
        CREATE DOMAIN a_site_ref AS uuid;
        CREATE DOMAIN a_auth_user_uuid AS uuid;
        CREATE TYPE a_ctx AS (
            action_ref uuid, action_name text, is_dev boolean, endpoint text, http_method text,
            trace_id text, real_user_ref uuid, current_user_ref uuid, site uuid,
            session_id uuid, req_id uuid, corr_id uuid, locale text, client_ip text
        );
        CREATE TYPE a_result AS (failed boolean, msg text[], has_warning boolean);
        CREATE PROCEDURE a_log_error(INOUT msg text[], INOUT failed boolean, IN err text)
        LANGUAGE plpgsql AS $$ BEGIN failed := true; msg := array_append(coalesce(msg, ARRAY[]::text[]), err); END; $$;
        CREATE TABLE a_runtime_publication (singleton boolean PRIMARY KEY DEFAULT true, pg_version bigint NOT NULL DEFAULT 1);
        INSERT INTO a_runtime_publication VALUES (true, 1);
        CREATE TABLE a_auth_user (id uuid PRIMARY KEY, dba boolean DEFAULT false, dev boolean DEFAULT false);
        INSERT INTO a_auth_user VALUES
            (${sqlLit(ADMIN)}::uuid, true, true),
            (${sqlLit(USER_B)}::uuid, false, false);
        CREATE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
        CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx) RETURNS jsonb LANGUAGE sql STABLE AS $$
            SELECT jsonb_build_object(
                'types', jsonb_build_object(
                    '30465', 1, '701', 1, '702', 1, '703', 1, '704', 1,
                    '711', 1, '712', 1, '713', 1, '714', 1, '715', 1, '716', 1
                ),
                'functional_options', jsonb_build_object(
                    'UseMultiWarehouse', false,
                    'UseCurrency', true
                )
            );
        $$;
        CREATE TABLE a_type_map (
            sites uuid[] NOT NULL DEFAULT ARRAY[${sqlLit(SITE)}::uuid],
            id text PRIMARY KEY, type_name text NOT NULL, t_typ text NOT NULL, typ text NOT NULL,
            reference_family boolean DEFAULT false, reference_type_ids text[]
        );
        CREATE TABLE a_type_field_map (
            owner_id text NOT NULL, field_id text NOT NULL, field_name text NOT NULL,
            field_typ text NOT NULL, field_type_id text, field_type_t_typ text, field_type_typ text,
            PRIMARY KEY (owner_id, field_id)
        );
        GRANT USAGE ON SCHEMA "${SCHEMA}" TO r1_runtime;
    `, {schema: SCHEMA})
    runSkdSql(
        readFileSync(path.join(ROOT, "src/sql/runtime/4700-skd-runtime.sql"), "utf8")
        + "\n"
        + readFileSync(path.join(ROOT, "src/sql/runtime/4800-skd-balance.sql"), "utf8"),
        {schema: SCHEMA},
    )
}

async function run() {
    console.log("== Wave 7 Comprehensive Suite (UNF-SKD-01 through UNF-SKD-06) ==")
    const {mod, cleanup} = await loadModules()
    try {
        // -------------------------------------------------------------------
        // 1. UNF-SKD-02: SELECT ALLOWED / ВЫБРАТЬ РАЗРЕШЕННЫЕ (TS compiler)
        // -------------------------------------------------------------------
        const field = (name, kind, typeName, typeId = typeName) => ({name, kind, typeName, typeId})
        const stockFields = [
            field("period$", "s", "sys_timestamp"),
            field("recorder$", "s", "doc_ref"),
            field("rn$", "s", "sys_integer"),
            field("active$", "s", "sys_bool"),
            field("is_debit$", "s", "sys_bool"),
            field("warehouse$", "d", "sys_string100"),
            field("quantity$", "r", "sys_integer"),
        ]
        const regModel = [
            {id: "10001", name: "stock_goods", kind: "md_accumulation_register", attributes: stockFields},
            {id: "50001", name: "stock_goods$balance", kind: "md_accumulation_register", attributes: stockFields.filter(f => ["period$", "warehouse$", "quantity$"].includes(f.name))},
            {id: "10002", name: "sales_turn", kind: "md_turnover_register", attributes: stockFields.filter(f => f.name !== "is_debit$")},
            {id: "60002", name: "sales_turn$turnover", kind: "md_turnover_register", attributes: stockFields.filter(f => ["period$", "warehouse$", "quantity$"].includes(f.name))},
            {id: "10003", name: "item_prices", kind: "md_info_register", periodicity: "day", attributes: stockFields},
            {id: "10004", name: "cat_items", kind: "md_catalog", attributes: [field("ref$", "s", "uuid"), field("code$", "d", "sys_string100"), field("description$", "d", "sys_string100")]},
            {id: "10005", name: "doc_sales", kind: "md_document", attributes: [field("ref$", "s", "uuid"), field("number$", "d", "sys_string100")]},
        ]
        const regParams = [
            {name: "b", typeName: "sys_register_boundary", typeId: "sys_register_boundary", required: false},
            {name: "e", typeName: "sys_register_boundary", typeId: "sys_register_boundary", required: false},
        ]
        const allowedAccum = mod.compileRegisterQuery$(
            "SELECT ALLOWED r.warehouse$, r.quantity_opening_balance$, r.quantity_turnover$, r.quantity_closing_balance$ FROM AccumulationRegister.stock_goods.BalanceAndTurnovers(&b, &e, Month, Movements) AS r",
            SCHEMA, regParams, regModel,
        )
        assert(!/\bALLOWED\b/i.test(allowedAccum.query), "ALLOWED keyword must be stripped in PG SQL")
        assert.equal(allowedAccum.functions.length, 1)
        assert.match(allowedAccum.functions[0].sql, /SECURITY INVOKER/)

        const allowedRu = mod.compileRegisterQuery$(
            "ВЫБРАТЬ РАЗРЕШЕННЫЕ r.warehouse$, r.quantity_turnover$ ИЗ РегистрНакопления.stock_goods.Обороты(&b, &e, Месяц) КАК r",
            SCHEMA, regParams, regModel,
        )
        assert.equal(allowedRu.functions.length, 1)

        const allowedTurnover = mod.compileRegisterQuery$(
            "SELECT ALLOWED r.warehouse$, r.quantity$ FROM TurnoverRegister.sales_turn.Turnovers(&b, &e, Month) AS r",
            SCHEMA, regParams, regModel,
        )
        assert.equal(allowedTurnover.functions.length, 1)

        const allowedInfo = mod.compileRegisterQuery$(
            "SELECT ALLOWED r.warehouse$, r.quantity$ FROM InformationRegister.item_prices.SliceLast(&b) AS r",
            SCHEMA, regParams, regModel,
        )
        assert.equal(allowedInfo.functions.length, 1)

        const allowedCat = mod.compileRegisterQuery$(
            "SELECT ALLOWED c.code$, c.description$ FROM Catalog.cat_items AS c",
            SCHEMA, [], regModel,
        )
        assert.match(allowedCat.query, /FROM "cat_items" AS c/)

        const allowedDoc = mod.compileRegisterQuery$(
            "SELECT ALLOWED d.number$ FROM Document.doc_sales AS d",
            SCHEMA, [], regModel,
        )
        assert.match(allowedDoc.query, /FROM "doc_sales" AS d/)

        const allowedDirectReg = mod.compileRegisterQuery$(
            "SELECT ALLOWED m.warehouse$, m.quantity$ FROM AccumulationRegister.stock_goods AS m",
            SCHEMA, [], regModel,
        )
        assert.match(allowedDirectReg.query, /FROM "stock_goods" AS m/)

        assert.throws(
            () => mod.compileRegisterQuery$("SELECT c.code$ FROM Catalog.cat_items AS c", SCHEMA, [], regModel),
            /no virtual register calls/i,
        )
        console.log("  PASS UNF-SKD-02 (TS): SELECT ALLOWED / ВЫБРАТЬ РАЗРЕШЕННЫЕ on AccumulationRegister, TurnoverRegister, InformationRegister, Catalog, Document")

        // -------------------------------------------------------------------
        // 2. UNF-SKD-01: SKD Charts (TS Executor + Pure SVG + Print/XLSX)
        // -------------------------------------------------------------------
        for (const chartType of ["bar", "stacked_bar", "line", "pie", "funnel"]) {
            const chartPlan = mod.compileSkdPlan$({
                reportCode: `w7_chart_${chartType}`,
                reportName: `Chart ${chartType}`,
                fields: [
                    {logicalId: 1, field: "month$", dataPath: "month$", title: "Month", valueType: "string", scalarKind: "string", ordinal: 1, origin: null, role: null},
                    {logicalId: 2, field: "channel$", dataPath: "channel$", title: "Channel", valueType: "string", scalarKind: "string", ordinal: 2, origin: null, role: null},
                    {logicalId: 3, field: "revenue$", dataPath: "revenue$", title: "Revenue", valueType: "decimal", scalarKind: "decimal", ordinal: 3, origin: null, role: null},
                ],
                total_fields: [{dataPath: "revenue$", expression: "Sum(revenue$)", scope: "*"}],
                default_settings: {
                    structure: [{
                        name: `Sales_${chartType}`,
                        kind: "chart",
                        chartConfig: {
                            chartType,
                            pointField: "month$",
                            seriesField: chartType === "pie" || chartType === "funnel" ? null : "channel$",
                            valueFields: ["revenue$"],
                            title: `Sales (${chartType})`,
                            showLegend: true,
                            showValues: true,
                        },
                    }],
                },
            })
            const execRes = mod.executeSkdPlan$(chartPlan, [
                {month$: "2026-01", channel$: "Online", revenue$: "1200"},
                {month$: "2026-01", channel$: "Retail", revenue$: "800"},
                {month$: "2026-02", channel$: "Online", revenue$: "1500"},
                {month$: "2026-02", channel$: "Retail", revenue$: "950"},
            ])
            const chartItem = execRes.stream.find(it => it.kind === "chart")
            assert(chartItem?.chartData, `Expected chart stream item for ${chartType}`)
            assert.equal(chartItem.chartData.chartType, chartType)
            assert(chartItem.chartData.data.length >= 2, `Expected chart data points for ${chartType}`)
            assert(Object.keys(chartItem.actions ?? {}).length === chartItem.chartData.data.length, "Every chart datum must carry a drill-down action token")

            const svg = mod.renderChartSvgString$(chartItem.chartData)
            assert(svg.startsWith("<svg ") && svg.endsWith("</svg>"), `Valid SVG expected for ${chartType}`)
            assert(!svg.includes("skd_action$"), "SVG export must never leak internal action tokens")
            if (chartType === "bar" || chartType === "stacked_bar") assert(svg.includes("<rect "))
            if (chartType === "line") assert(svg.includes("<polyline ") && svg.includes("<circle "))
            if (chartType === "pie") assert(svg.includes("<path "))
            if (chartType === "funnel") assert(svg.includes("<polygon "))

            const doc = mod.composeSpreadsheetDocument$(chartPlan, execRes.stream, {title: `Chart ${chartType}`})
            assert.equal(doc.drawings.length, 1, `Expected embedded SVG drawing for Print (${chartType})`)
            assert(doc.drawings[0].source?.startsWith("data:image/svg+xml"), "Chart drawing must be SVG data URI")
            const numericCells = doc.rows.flatMap(r => r.cells).filter(c => c.value?.kind === "number")
            assert(numericCells.length >= 2, `Expected numeric XLSX summary cells for ${chartType}`)
            const cleanDoc = mod.stripExportDetails$(doc)
            assert(cleanDoc.rows.every(r => r.cells.every(c => c.details === undefined)), "stripExportDetails$ must sanitize chart cells")
        }
        console.log("  PASS UNF-SKD-01 (TS): bar, stacked_bar, line, pie, funnel SVG + drill tokens + Print drawing + XLSX numeric table")

        // SKV2-02: Prevent SVG attribute injection via series.color
        const evilColor = 'red" onload="alert(1)'
        assert.equal(mod.chartSeriesColor$(0, evilColor), mod.SKD_CHART_PALETTE$[0], "SKV2-02: evil color must fall back to safe palette")
        assert.equal(mod.chartSeriesColor$(1, "url(javascript:alert(1))"), mod.SKD_CHART_PALETTE$[1])
        assert.equal(mod.chartSeriesColor$(0, "#0ea5e9"), "#0ea5e9")
        assert.equal(mod.chartSeriesColor$(0, "steelblue"), "steelblue")
        const injectedSvg = mod.renderChartSvgString$({
            chartType: "bar",
            title: 'Test "Chart" <1>',
            pointField: "m$",
            seriesField: "s$",
            valueFields: ["v$"],
            showLegend: true,
            showValues: true,
            points: [{key: "P1", label: "P1"}],
            series: [{key: "S1", label: "S1", valueField: "v$", color: evilColor}],
            data: [{seriesKey: "S1", seriesLabel: "S1", pointKey: "P1", pointLabel: "P1", valueField: "v$", value: {kind: "decimal", raw: "10"}, numericValue: 10, actionKey: "0:0"}],
        })
        assert(!/onload\s*=/i.test(injectedSvg), `SKV2-02: SVG must not contain injected onload attribute: ${injectedSvg}`)
        assert(!injectedSvg.includes('alert(1)'), "SKV2-02: SVG must not contain injected script payload")
        console.log("  PASS SKV2-02 (TS): chartSeriesColor$ + renderChartSvgString$ blocks SVG attribute injection")

        // -------------------------------------------------------------------
        // 3. UNF-SKD-03: Client Headless API (executeSkdReportHeadless$)
        // -------------------------------------------------------------------
        const headlessCalls = []
        const headlessRes = await mod.executeSkdReportHeadless$({
            reportCode: "w7_pulse_widget",
            variantName: "Default",
            transport: async (_p, body) => {
                headlessCalls.push(body.action)
                if (body.action === "execute") {
                    return {
                        ok: 1,
                        data: {
                            meta: {resultId: "r1", windowId: String(body.windowId), reportCode: "w7_pulse_widget", variantName: "Default", schemaVersion: 1, rowCount: 1, overflow: false, rowLimit: 50000, effectiveParameters: {}, effectiveFilters: [], expiresAt: "2026-12-31T00:00:00Z"},
                            stream: [{
                                seq: 1, kind: "chart", level: 0, nodeName: "Pulse", groupFields: ["stage$"], values: {},
                                chartData: {chartType: "funnel", title: "Conversion", pointField: "stage$", valueFields: ["cnt$"], showLegend: false, showValues: true, points: [{key: "Leads", label: "Leads"}], series: [{key: "cnt$", label: "Count", valueField: "cnt$"}], data: [{seriesKey: "cnt$", seriesLabel: "Count", pointKey: "Leads", pointLabel: "Leads", valueField: "cnt$", value: {kind: "integer", raw: 42}, numericValue: 42, actionKey: "0:0"}]},
                                actions: {"0:0": {token: "tok_funnel_1", kind: "drill_down", resourceField: "cnt$"}},
                            }],
                        },
                    }
                }
                return {ok: 1, data: {closed: true, windowId: body.windowId}}
            },
        })
        assert.deepEqual(headlessCalls, ["execute", "close_window"], "Headless execute must auto-close temporary window")
        assert.equal(headlessRes.charts.length, 1)
        assert.equal(headlessRes.charts[0].chart.chartType, "funnel")
        console.log("  PASS UNF-SKD-03 (TS): executeSkdReportHeadless$ extracts charts & auto-closes temporary window")

        // -------------------------------------------------------------------
        // 4. UNF-SKD-04: FunctionalOptions Refresh(CheckAvailability) in TS
        // -------------------------------------------------------------------
        const foFields = [
            {logicalId: 1, pathIds: [1], field: "item$", dataPath: "item$", title: "Item", valueType: "string", scalarKind: "string", ordinal: 1, origin: null, role: null},
            {logicalId: 2, pathIds: [2], field: "warehouse$", dataPath: "warehouse$", title: "Warehouse", valueType: "string", scalarKind: "string", ordinal: 2, origin: null, role: null, functionalOptions: ["UseMultiWarehouse"]},
            {logicalId: 3, pathIds: [3], field: "currency$", dataPath: "currency$", title: "Currency", valueType: "string", scalarKind: "string", ordinal: 3, origin: null, role: null, functionalOptions: ["UseCurrency"]},
        ]
        const foParams = [
            {paramId: 1, name: "WarehouseFilter", title: "Warehouse", scalarKind: "string", functionalOptionsParameter: "UseMultiWarehouse"},
            {paramId: 2, name: "CurrencyFilter", title: "Currency", scalarKind: "string", functionalOptionsParameter: "UseCurrency"},
        ]
        const foWire = {
            version: 1,
            items: [
                {user_setting_id: "param:1", kind: "parameter", use: true, param_id: 1, value: {kind: "string", raw: "Main"}},
                {user_setting_id: "param:2", kind: "parameter", use: true, param_id: 2, value: {kind: "string", raw: "RUB"}},
            ],
            additional_settings: {
                selection_ids: [[1], [2], [3]],
            },
        }
        const foDecoded = mod.decodeAndRefreshSkdUserSettingsWire$(foWire, foFields, foParams, [], {
            mode: "check_availability",
            functionalOptions: {UseMultiWarehouse: false, UseCurrency: true},
        })
        assert.deepEqual(foDecoded.payload.selection, ["item$", "currency$"], "Disabled UseMultiWarehouse field must be pruned")
        assert.equal(foDecoded.payload.parameters?.WarehouseFilter, undefined, "Disabled functional_options_parameter$ must be pruned")
        assert.equal(foDecoded.payload.parameters?.CurrencyFilter?.raw, "RUB", "Enabled functional_options_parameter$ must survive")
        assert(foDecoded.diagnostics.filter(d => d.code === "functional_option_disabled").length === 2, "Expected 2 functional_option_disabled diagnostics")
        console.log("  PASS UNF-SKD-04 (TS): Refresh(CheckAvailability) filters disabled functional_options_parameter$ & emits diagnostics")

        // -------------------------------------------------------------------
        // 5. Area templates carry both layout and parameter expressions.
        const area = mod.convertSkdAreaTemplatesXml$(
            `<template xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:a="urn:skd">
                <name>Totals</name><template><item xsi:type="a:TableRow"><tableCell>
                <item><value xsi:type="a:Parameter">Amount</value></item><columnSpan>2</columnSpan>
                </tableCell></item></template><parameter><name>Amount</name>
                <expression>Sum(Amount)</expression></parameter></template>`)
        const amount = area.template.sections.Totals.rows[0].cells[0]
        assert.equal(amount.parameter, "Amount")
        assert.equal(amount.col_span, 2)
        assert.equal(area.sectionParams.Totals[0].expression, "Sum(Amount)")

        // Round-trip MXL -> TemplateJson -> composeSpreadsheetDocument$ (Field + GroupHeader + Group + TotalFields)
        const syntheticMxl = `<?xml version="1.0" encoding="UTF-8"?>
<document xmlns="urn:spreadsheet" xmlns:v8="urn:core" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <columns><size>3</size><columnsItem><index>0</index><column><formatIndex>1</formatIndex></column></columnsItem></columns>
  <rowsItem><index>0</index><row>
    <c><c><f>2</f><tl><v8:item><v8:lang>ru</v8:lang><v8:content>Группа:</v8:content></v8:item></tl></c></c>
    <c><c><f>3</f><parameter>GroupTitle</parameter></c></c>
    <c><c><f>4</f><parameter>GroupAmt</parameter></c></c>
  </row></rowsItem>
  <rowsItem><index>1</index><row>
    <c><c><f>2</f><tl><v8:item><v8:lang>ru</v8:lang><v8:content>ИТОГО MXL</v8:content></v8:item></tl></c></c>
    <c><c><f>1</f></c></c>
    <c><c><f>4</f><parameter>GrandAmt</parameter></c></c>
  </row></rowsItem>
  <namedItem xsi:type="NamedItemCells"><name>GroupRow</name><area><type>Rows</type><beginRow>0</beginRow><endRow>0</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>
  <namedItem xsi:type="NamedItemCells"><name>OverallFoot</name><area><type>Rows</type><beginRow>1</beginRow><endRow>1</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>
  <font height="10" bold="true"/>
  <format><width>120</width></format>
  <format><font>0</font><backColor>#EEF2FF</backColor></format>
  <format><font>0</font><fillType>Parameter</fillType></format>
  <format><font>0</font><horizontalAlignment>Right</horizontalAlignment><fillType>Parameter</fillType><format><v8:item><v8:lang>ru</v8:lang><v8:content>ЧДЦ=2</v8:content></v8:item></format></format>
</document>`
        const convTpl = mod.convertMxlToTemplateJson$(syntheticMxl, {title: "MxlBound"})
        const mxlPlan = mod.compileSkdPlan$({
            reportCode: "w7_mxl_bind",
            reportName: "MXL Binding Check",
            fields: [
                {logicalId: 1, field: "dept$", dataPath: "dept$", title: "Dept", valueType: "string", scalarKind: "string", ordinal: 1, origin: null, role: null},
                {logicalId: 2, field: "amt$", dataPath: "amt$", title: "Amount", valueType: "decimal", scalarKind: "decimal", ordinal: 2, origin: null, role: null},
            ],
            total_fields: [{dataPath: "amt$", expression: "Sum(amt$)", scope: "*"}],
            templates: [{name: "MxlTpl", sections: [{name: "GroupRow"}, {name: "OverallFoot"}]}],
            group_templates: [
                {
                    kind: "group", areaRole: "header", templateName: "MxlTpl", sectionName: "GroupRow", priority: 2, groupFields: ["dept$"],
                    parameters: [
                        {name: "GroupTitle", expression: "dept$", isDetails: false, required: false},
                        {name: "GroupAmt", expression: "amt$", isDetails: true, detailsField: "amt$", required: false},
                    ],
                },
                {
                    kind: "group", areaRole: "overall_footer", templateName: "MxlTpl", sectionName: "OverallFoot", priority: 1,
                    parameters: [{name: "GrandAmt", expression: "amt$", isDetails: false, required: false}],
                },
            ],
            default_settings: {
                structure: [{name: "ByDept", kind: "group", groupFields: ["dept$"], totalsPlacement: "begin"}],
            },
        })
        const mxlExec = mod.executeSkdPlan$(mxlPlan, [
            {dept$: "Sales", amt$: "250.5"},
            {dept$: "Sales", amt$: "49.5"},
            {dept$: "Ops", amt$: "100"},
        ])
        const mxlDoc = mod.composeSpreadsheetDocument$(mxlPlan, mxlExec.stream, {templates: {MxlTpl: convTpl}})
        const mxlTexts = mxlDoc.rows.flatMap(r => r.cells.map(c => c.text ?? ""))
        assert(mxlTexts.includes("Группа:") && mxlTexts.includes("Sales") && mxlTexts.includes("300.00"), `Expected MXL GroupRow output: ${JSON.stringify(mxlTexts)}`)
        assert(mxlTexts.includes("ИТОГО MXL") && mxlTexts.includes("400.00"), `Expected MXL OverallFoot output: ${JSON.stringify(mxlTexts)}`)

        // SKV2-06: Invalid XML numeric entities (no RangeError) + bounded sparse indexTo (no OOM)
        const evilEntityMxl = `<?xml version="1.0" encoding="UTF-8"?>
<document xmlns="urn:spreadsheet" xmlns:v8="urn:core" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <columns><size>1</size></columns>
  <rowsItem><index>0</index><indexTo>200000</indexTo><row>
    <c><c><f>0</f><tl><v8:item><v8:lang>ru</v8:lang><v8:content>Safe &#x99999999; &#9999999999; &#x41F;</v8:content></v8:item></tl></c></c>
  </row></rowsItem>
  <namedItem xsi:type="NamedItemCells"><name>SingleRow</name><area><type>Rows</type><beginRow>0</beginRow><endRow>0</endRow><beginColumn>-1</beginColumn><endColumn>-1</endColumn></area></namedItem>
</document>`
        const tMxl0 = performance.now()
        const boundedTpl = mod.convertMxlToTemplateJson$(evilEntityMxl, {title: "Bounded"})
        const mxlMs = Math.round(performance.now() - tMxl0)
        assert.equal(boundedTpl.sections.SingleRow.rows.length, 1, "SKV2-06: namedItem 1-row area must produce exactly 1 row")
        assert(boundedTpl.sections.SingleRow.rows[0].cells[0].text.includes("П"), "SKV2-06: valid hex entity &#x41F; must still decode to Cyrillic П")
        assert(boundedTpl.sections.SingleRow.rows[0].cells[0].text.includes("&#x99999999;"), "SKV2-06: invalid codepoint must remain safe literal without RangeError")
        assert(mxlMs < 500, `SKV2-06: sparse indexTo=200000 must finish quickly, took ${mxlMs}ms`)
        console.log(`  PASS UNF-SKD-05 + SKV2-06: MXL converter safe against invalid XML codepoints & sparse indexTo=200000 (${mxlMs}ms)`)

        // -------------------------------------------------------------------
        // 6. PG 18 Live Tests (UNF-SKD-01, 02, 03, 04) + UNF-SKD-06 Benchmark (107K rows)
        // -------------------------------------------------------------------
        setupPgSchema()

        // 6A: UNF-SKD-02 PG RLS + UNF-SKD-01 PG Chart + UNF-SKD-03 SQL API + UNF-SKD-04 FunctionalOptions
        runSkdSql(`
            CREATE TABLE w7_stock_moves (
                id serial PRIMARY KEY,
                warehouse$ text NOT NULL,
                item$ text NOT NULL,
                qty$ numeric(15,2) NOT NULL,
                amount$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_stock_moves(warehouse$, item$, qty$, amount$) VALUES
                ('W1', 'ItemA', 10, 200.00),
                ('W2', 'ItemA', 5, 100.00),
                ('W1', 'ItemB', 4, 80.00);
            ALTER TABLE w7_stock_moves ENABLE ROW LEVEL SECURITY;
            ALTER TABLE w7_stock_moves FORCE ROW LEVEL SECURITY;
            CREATE POLICY w7_stock_rls ON w7_stock_moves FOR SELECT TO r1_runtime USING (
                current_setting('r1.current_user_ref', true) = '${ADMIN}'
                OR warehouse$ = 'W2'
            );
            GRANT SELECT ON w7_stock_moves TO r1_runtime;

            INSERT INTO a_skd_report_map(site, report_code, type_code, report_name, query_sql, public_fields, parameters, fixed_settings, templates, row_limit, ttl_seconds, enabled, variants, default_settings, hidden_fields)
            VALUES
            -- UNF-SKD-02: SELECT ALLOWED report (ДвижениеТоваров-style RLS)
            (
                '${SITE}', 'w7_allowed_stock', 701, 'Stock Movements (ALLOWED)',
                'SELECT warehouse$, item$, qty$, amount$ FROM w7_stock_moves',
                '[{"logicalId":1,"pathIds":[1],"field":"warehouse$","dataPath":"warehouse$","title":"Warehouse","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"item$","dataPath":"item$","title":"Item","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"qty$","dataPath":"qty$","title":"Qty","scalarKind":"decimal"},
                  {"logicalId":4,"pathIds":[4],"field":"amount$","dataPath":"amount$","title":"Amount","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","presentation":"Default","queryLanguage":"sql","compiledSql":"SELECT warehouse$, item$, qty$, amount$ FROM w7_stock_moves","groupFields":["warehouse$"],"detailMode":"aggregated","includeDetails":false,"selection":["warehouse$","qty$","amount$"],"resources":[{"name":"qty$","dataPath":"qty$","expression":"Sum(qty$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"qty$"}}},{"name":"amount$","dataPath":"amount$","expression":"Sum(amount$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amount$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- UNF-SKD-01: PG Chart report with bar chart + server-minted drilldown tokens
            (
                '${SITE}', 'w7_chart_sales', 702, 'Sales Chart',
                'SELECT warehouse$, item$, qty$, amount$ FROM w7_stock_moves',
                '[{"logicalId":1,"pathIds":[1],"field":"warehouse$","dataPath":"warehouse$","title":"Warehouse","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"item$","dataPath":"item$","title":"Item","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"amount$","dataPath":"amount$","title":"Amount","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","presentation":"Sales Bar","queryLanguage":"sql","compiledSql":"SELECT warehouse$, item$, amount$ FROM w7_stock_moves","groupFields":["warehouse$"],"detailMode":"records","includeDetails":true,"selection":["warehouse$","item$","amount$"],"chartConfig":{"chartType":"bar","pointField":"warehouse$","seriesField":"item$","valueFields":["amount$"],"title":"Sales by Warehouse","showLegend":true,"showValues":true},"resources":[{"name":"amount$","dataPath":"amount$","expression":"Sum(amount$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amount$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- UNF-SKD-03: Headless embedded widget (ПульсБизнеса, non-navigation)
            (
                '${SITE}', 'w7_pulse_widget', 703, 'Business Pulse Widget',
                'SELECT warehouse$, amount$ FROM w7_stock_moves',
                '[{"logicalId":1,"pathIds":[1],"field":"warehouse$","dataPath":"warehouse$","title":"Warehouse","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"amount$","dataPath":"amount$","title":"Amount","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","presentation":"Default","queryLanguage":"sql","compiledSql":"SELECT warehouse$, amount$ FROM w7_stock_moves","groupFields":["warehouse$"],"detailMode":"aggregated","includeDetails":false,"selection":["warehouse$","amount$"],"resources":[{"name":"amount$","dataPath":"amount$","expression":"Sum(amount$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amount$"}}}]}]'::jsonb,
                '{"includeInInterface":false}'::jsonb, '[]'::jsonb
            ),
            -- UNF-SKD-04: FunctionalOptions guarded parameter & field
            (
                '${SITE}', 'w7_func_opts', 704, 'Functional Options Report',
                'SELECT warehouse$, item$, amount$ FROM w7_stock_moves',
                '[{"logicalId":1,"pathIds":[1],"field":"item$","dataPath":"item$","title":"Item","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"warehouse$","dataPath":"warehouse$","title":"Warehouse","scalarKind":"string","functionalOptions":["UseMultiWarehouse"]},
                  {"logicalId":3,"pathIds":[3],"field":"amount$","dataPath":"amount$","title":"Amount","scalarKind":"decimal","functionalOptions":["UseCurrency"]}]'::jsonb,
                '[{"paramId":1,"name":"WarehouseParam","title":"Warehouse","scalarKind":"string","functionalOptionsParameter":"UseMultiWarehouse"},
                  {"paramId":2,"name":"CurrencyParam","title":"Currency","scalarKind":"string","functionalOptionsParameter":"UseCurrency"}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","presentation":"Default","queryLanguage":"sql","compiledSql":"SELECT warehouse$, item$, amount$ FROM w7_stock_moves","groupFields":["item$"],"detailMode":"aggregated","includeDetails":false,"selection":["item$","amount$"],"resources":[{"name":"amount$","dataPath":"amount$","expression":"Sum(amount$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amount$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            );
        `, {schema: SCHEMA})

        // Verify UNF-SKD-02 RLS on PG 18
        const rAdmin = callSkd(ADMIN, {action: "execute", reportCode: "w7_allowed_stock", windowId: "w7_rls_a"})
        assert.equal(rAdmin.failed, false)
        const adminTot = rAdmin.data.stream.find(s => s.kind === "total")?.values?.amount$?.raw
        assert.equal(Number(adminTot), 380, `Admin must see 380, got ${adminTot}`)
        const rUserB = callSkd(USER_B, {action: "execute", reportCode: "w7_allowed_stock", windowId: "w7_rls_b"})
        assert.equal(rUserB.failed, false)
        const userBTot = rUserB.data.stream.find(s => s.kind === "total")?.values?.amount$?.raw
        assert.equal(Number(userBTot), 100, `USER_B RLS SELECT ALLOWED must silently filter to W2=100, got ${userBTot}`)
        console.log("  PASS UNF-SKD-02 (PG 18 RLS): ADMIN=380, USER_B silently filtered to W2=100")

        // Verify UNF-SKD-01 Chart stream + server action token details_read & drilldown
        const chartExec = callSkd(ADMIN, {action: "execute", reportCode: "w7_chart_sales", windowId: "w7_chart_w"})
        assert.equal(chartExec.failed, false, `Chart execute failed: ${JSON.stringify(chartExec.msg)}`)
        const pgChart = chartExec.data.stream.find(s => s.kind === "chart")
        assert(pgChart?.chartData, "PG must emit kind='chart' stream item")
        assert.equal(pgChart.chartData.chartType, "bar")
        const w1ItemA = pgChart.chartData.data.find(d => d.pointLabel === "W1" && d.seriesLabel === "ItemA")
        assert(w1ItemA && w1ItemA.numericValue === 200, `Expected W1/ItemA=200 in PG chart data: ${JSON.stringify(pgChart.chartData.data)}`)
        const barToken = pgChart.actions?.[w1ItemA.actionKey]?.token
        assert(barToken, "Expected server-minted action token on PG chart datum")
        const chartDetails = callSkd(ADMIN, {action: "details_read", actionToken: barToken, windowId: "w7_chart_w"})
        assert.equal(chartDetails.failed, false)
        assert.equal(chartDetails.data.resourceField, "amount$")
        assert(chartDetails.data.groupKeys.some(k => k.field === "warehouse$" && k.value?.raw === "W1"))
        const chartDrill = callSkd(ADMIN, {action: "drilldown", actionToken: barToken, windowId: "w7_chart_w", childWindowId: "w7_chart_child"})
        assert.equal(chartDrill.failed, false)
        const drillTot = chartDrill.data.stream.find(s => s.kind === "total")?.values?.amount$?.raw
        assert.equal(Number(drillTot), 200, `Chart bar click drilldown must narrow to W1/ItemA=200, got ${drillTot}`)
        console.log("  PASS UNF-SKD-01 (PG 18): chart stream + bar action token -> details_read & drilldown (W1/ItemA=200)")

        // Verify UNF-SKD-03 server SQL API a_skd_execute_report
        const sqlHeadlessAdmin = JSON.parse(runSkdSql(`
            SELECT set_config('r1.current_user_ref', ${sqlLit(ADMIN)}, false);
            SELECT a_skd_execute_report(
                (NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(ADMIN)}::uuid, ${sqlLit(ADMIN)}::uuid, ${sqlLit(SITE)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx,
                'w7_pulse_widget', 'Default', '{}'::jsonb
            )::text;
        `, {schema: SCHEMA}).split("\n").filter(Boolean).at(-1))
        assert.equal(Number(sqlHeadlessAdmin.stream.find(s => s.kind === "total")?.values?.amount$?.raw), 380)
        const sqlHeadlessUserB = JSON.parse(runSkdSql(`
            SELECT set_config('r1.current_user_ref', ${sqlLit(USER_B)}, false);
            SELECT a_skd_execute_report(
                (NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(USER_B)}::uuid, ${sqlLit(USER_B)}::uuid, ${sqlLit(SITE)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx,
                'w7_pulse_widget', 'Default', '{}'::jsonb
            )::text;
        `, {schema: SCHEMA}).split("\n").filter(Boolean).at(-1))
        assert.equal(Number(sqlHeadlessUserB.stream.find(s => s.kind === "total")?.values?.amount$?.raw), 100)
        console.log("  PASS UNF-SKD-03 (PG 18 SQL API): a_skd_execute_report enforces full RLS (ADMIN=380, USER_B=100)")

        // Verify UNF-SKD-04 FunctionalOptions via a_capabilities(ctx) -> plan.fields / plan.parameterDefs
        const capsSnap = JSON.parse(runSkdSql(`
            SELECT a_capabilities((NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(ADMIN)}::uuid, ${sqlLit(ADMIN)}::uuid, ${sqlLit(SITE)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx)::text;
        `, {schema: SCHEMA}))
        assert.equal(capsSnap.functional_options?.UseMultiWarehouse, false)
        assert.equal(capsSnap.functional_options?.UseCurrency, true)
        const foPlanRes = callSkd(ADMIN, {action: "settings_read", reportCode: "w7_func_opts", variantName: "Default"})
        assert.equal(foPlanRes.failed, false)
        const foFieldNames = foPlanRes.data.plan.fields.map(f => f.dataPath)
        const foParamNames = foPlanRes.data.plan.parameterDefs.map(p => p.name)
        assert(!foFieldNames.includes("warehouse$"), `Disabled UseMultiWarehouse field must be hidden from plan: ${foFieldNames}`)
        assert(foFieldNames.includes("item$") && foFieldNames.includes("amount$"))
        assert(!foParamNames.includes("WarehouseParam"), `Disabled UseMultiWarehouse param must be hidden from plan: ${foParamNames}`)
        assert(foParamNames.includes("CurrencyParam"))
        console.log("  PASS UNF-SKD-04 (PG 18): a_capabilities(ctx)->functional_options hides UseMultiWarehouse field & parameter cleanly")

        // -------------------------------------------------------------------
        // 6B. SKV2-01: Server-side functional_options enforcement (execute / settings_save / variant_save / settings_read / fields_expand)
        // -------------------------------------------------------------------
        const foBypassExec = callSkd(ADMIN, {
            action: "execute",
            reportCode: "w7_func_opts",
            variantName: "Default",
            windowId: "w7_fo_bypass",
            includeDeveloperDiagnostics: true,
            parameters: {WarehouseParam: "W2", CurrencyParam: "RUB"},
            userSettings: {
                selection: ["item$", "warehouse$", "amount$"],
                groupFields: ["warehouse$"],
                filter: [{kind: "cond", field: "warehouse$", op: "eq", value: "W2", use: true}],
            },
        })
        assert.equal(foBypassExec.failed, false, `SKV2-01 execute should softly strip disabled FO items: ${JSON.stringify(foBypassExec.msg)}`)
        const foStreamJson = JSON.stringify(foBypassExec.data.stream)
        assert(!foStreamJson.includes('"warehouse$"'), `SKV2-01: disabled field warehouse$ leaked into stream: ${foStreamJson}`)
        assert(!JSON.stringify(foBypassExec.data.rows).includes('"warehouse$"'), "SKV2-01: disabled field warehouse$ leaked into diagnostic rows")
        const foTotalAmt = foBypassExec.data.stream.find(s => s.kind === "total")?.values?.amount$?.raw
        assert.equal(Number(foTotalAmt), 380, `SKV2-01: disabled filter on warehouse$ must NOT filter rows (expected 380, got ${foTotalAmt})`)
        assert(!("WarehouseParam" in (foBypassExec.data.meta.effectiveParameters ?? {})), `SKV2-01: disabled WarehouseParam leaked into effectiveParameters: ${JSON.stringify(foBypassExec.data.meta.effectiveParameters)}`)
        assert.equal(foBypassExec.data.meta.effectiveParameters?.CurrencyParam?.raw, "RUB")
        const foExecDiags = foBypassExec.data.meta.refreshDiagnostics ?? []
        assert(foExecDiags.some(d => d.code === "functional_option_disabled" && d.functionalOption === "UseMultiWarehouse"), `SKV2-01: expected functional_option_disabled diagnostic on execute, got ${JSON.stringify(foExecDiags)}`)

        // settings_save MUST fail-closed on disabled field or parameter (both wire and legacy flat!)
        const foSaveWire = callSkd(ADMIN, {
            action: "settings_save",
            reportCode: "w7_func_opts",
            variantName: "Default",
            settingsKey: "fo_blocked_wire",
            settings: {
                version: 1,
                items: [{user_setting_id: "param:1", kind: "parameter", use: true, param_id: 1, value: {kind: "string", raw: "W1"}}],
                additional_settings: {selection_ids: [[1], [2], [3]]},
            },
        })
        assert.equal(foSaveWire.failed, true, "SKV2-01: settings_save with wire disabled field/param MUST fail-closed")
        const foSaveFlat = callSkd(ADMIN, {
            action: "settings_save",
            reportCode: "w7_func_opts",
            variantName: "Default",
            settingsKey: "fo_blocked_flat",
            settings: {selection: ["item$", "warehouse$", "amount$"]},
        })
        assert.equal(foSaveFlat.failed, true, "SKV2-01: settings_save with flat disabled field MUST fail-closed")
        const foVarSave = callSkd(ADMIN, {
            action: "variant_save",
            reportCode: "w7_func_opts",
            variantKey: "fo_blocked_var",
            presentation: "Blocked Variant",
            baseVariant: "Default",
            settings: {version: 1, items: [], additional_settings: {selection_ids: [[1], [2]]}},
        })
        assert.equal(foVarSave.failed, true, "SKV2-01: variant_save with disabled field MUST fail-closed")

        // settings_read with previously saved wire settings referencing disabled field/param must report functional_option_disabled
        runSkdSql(`
            INSERT INTO a_skd_user_settings(user_ref, site, report_code, variant_name, settings_key, generation, label, schema_version, settings)
            VALUES (
                ${sqlLit(ADMIN)}::uuid, ${sqlLit(SITE)}::uuid, 'w7_func_opts', 'Default', 'legacy_fo_saved', 1, 'Legacy FO', 1,
                '{"version":1,"items":[{"user_setting_id":"param:1","kind":"parameter","use":true,"param_id":1,"value":{"kind":"string","raw":"W1"}}],"additional_settings":{"selection_ids":[[1],[2],[3]]}}'::jsonb
            );
        `, {schema: SCHEMA})
        const foReadSaved = callSkd(ADMIN, {
            action: "settings_read",
            reportCode: "w7_func_opts",
            variantName: "Default",
            settingsKey: "legacy_fo_saved",
        })
        assert.equal(foReadSaved.failed, false)
        assert.equal(foReadSaved.data.refreshed, true)
        const foReadDiags = foReadSaved.data.refreshDiagnostics ?? []
        assert(foReadDiags.filter(d => d.code === "functional_option_disabled" && d.functionalOption === "UseMultiWarehouse").length >= 2, `SKV2-01: settings_read must report functional_option_disabled for both param and field, got ${JSON.stringify(foReadDiags)}`)
        assert(!foReadSaved.data.settings.selection.includes("warehouse$"))
        assert(!("WarehouseParam" in (foReadSaved.data.settings.parameters ?? {})))

        // fields_expand MUST refuse expanding a ref field disabled by functional_options
        runSkdSql(`
            UPDATE a_skd_report_map
               SET public_fields = public_fields || '[{"logicalId":4,"pathIds":[4],"field":"wh_ref$","dataPath":"wh_ref$","title":"WH Ref","scalarKind":"ref","valueTypeHexId":"17701","valueRole":"attr_ref","expandable":true,"functionalOptions":["UseMultiWarehouse"]}]'::jsonb
             WHERE site = ${sqlLit(SITE)}::uuid AND report_code = 'w7_func_opts';
        `, {schema: SCHEMA})
        const foExpand = callSkd(ADMIN, {action: "fields_expand", reportCode: "w7_func_opts", pathIds: [4]})
        assert.equal(foExpand.failed, true, "SKV2-01: fields_expand on disabled functional_options ref field MUST fail")
        console.log("  PASS SKV2-01 (PG 18): functional_options enforced across execute, settings_save, variant_save, settings_read, and fields_expand")

        // -------------------------------------------------------------------
        // 6C. SKV2-05: Chart CalculatedField labels, NULL-bucket is_null drilldown, and O(N) perf on 3,000 rows x 60 pts x 4 series
        // -------------------------------------------------------------------
        runSkdSql(`
            CREATE TABLE w7_chart_edge (
                id int PRIMARY KEY,
                grp_code$ text,
                tier_code$ text,
                amt$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_chart_edge VALUES
                (1, NULL,   'GOLD',   150.00),
                (2, 'G1',   'GOLD',   250.00),
                (3, 'G2',   'SILVER', 100.00);
            GRANT SELECT ON w7_chart_edge TO r1_runtime;

            CREATE TABLE w7_chart_perf (
                id int PRIMARY KEY,
                pt$ text NOT NULL,
                ser$ text NOT NULL,
                amt$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_chart_perf
            SELECT i, 'P' || lpad((((i - 1) % 60) + 1)::text, 2, '0'), 'S' || ((((i - 1) / 60) % 4) + 1), (i % 100)::numeric
              FROM generate_series(1, 3000) i;
            GRANT SELECT ON w7_chart_perf TO r1_runtime;

            INSERT INTO a_skd_report_map(site, report_code, type_code, report_name, query_sql, public_fields, parameters, fixed_settings, templates, row_limit, ttl_seconds, enabled, variants, default_settings, hidden_fields)
            VALUES
            (
                '${SITE}', 'w7_chart_skv205', 701, 'Chart Edge Cases',
                'SELECT id, grp_code$, tier_code$, amt$ FROM w7_chart_edge',
                '[{"logicalId":1,"pathIds":[1],"field":"grp_code$","dataPath":"grp_code$","title":"Group","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"tier_code$","dataPath":"tier_code$","title":"Tier","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"calc_tier$","dataPath":"calc_tier$","title":"CalcTier","scalarKind":"string","isCalculated":true,"calcExpression":"tier_code$","calcAst":{"kind":"field","path":"tier_code$"}},
                  {"logicalId":4,"pathIds":[4],"field":"amt$","dataPath":"amt$","title":"Amount","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[
                  {"name":"CalcAxis","queryLanguage":"sql","compiledSql":"SELECT id, grp_code$, tier_code$, amt$ FROM w7_chart_edge","groupFields":["calc_tier$"],"detailMode":"records","includeDetails":true,"selection":["calc_tier$","amt$"],"chartConfig":{"chartType":"bar","pointField":"calc_tier$","valueFields":["amt$"],"title":"By Calc Tier"},"resources":[{"name":"amt$","dataPath":"amt$","expression":"Sum(amt$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amt$"}}}]},
                  {"name":"NullAxis","queryLanguage":"sql","compiledSql":"SELECT id, grp_code$, tier_code$, amt$ FROM w7_chart_edge","groupFields":["grp_code$"],"detailMode":"records","includeDetails":true,"selection":["grp_code$","amt$"],"chartConfig":{"chartType":"bar","pointField":"grp_code$","valueFields":["amt$"],"title":"By Group (with NULL)"},"resources":[{"name":"amt$","dataPath":"amt$","expression":"Sum(amt$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amt$"}}}]}
                ]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            (
                '${SITE}', 'w7_chart_perf3k', 701, 'Chart Perf 3K',
                'SELECT pt$, ser$, amt$ FROM w7_chart_perf',
                '[{"logicalId":1,"pathIds":[1],"field":"pt$","dataPath":"pt$","title":"Point","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"ser$","dataPath":"ser$","title":"Series","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"amt$","dataPath":"amt$","title":"Amount","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT pt$, ser$, amt$ FROM w7_chart_perf","groupFields":[],"detailMode":"aggregated","includeDetails":false,"selection":["pt$","ser$","amt$"],"chartConfig":{"chartType":"bar","pointField":"pt$","seriesField":"ser$","valueFields":["amt$"],"title":"3K x 60 x 4 Perf"},"resources":[{"name":"amt$","dataPath":"amt$","expression":"Sum(amt$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amt$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            );
        `, {schema: SCHEMA})

        // 1) CalculatedField as pointField -> clean "GOLD" label without {"kind":...,"raw":...}
        const calcChartExec = callSkd(ADMIN, {action: "execute", reportCode: "w7_chart_skv205", variantName: "CalcAxis", windowId: "w7_c_calc"})
        assert.equal(calcChartExec.failed, false, `CalcAxis failed: ${JSON.stringify(calcChartExec.msg)}`)
        const calcChart = calcChartExec.data.stream.find(s => s.kind === "chart")?.chartData
        assert(calcChart, "Expected chart item in CalcAxis")
        const goldPt = calcChart.data.find(d => d.pointLabel === "GOLD")
        assert(goldPt && goldPt.numericValue === 400, `SKV2-05: Expected GOLD=400 without raw JSON wrapper, got ${JSON.stringify(calcChart.data)}`)
        assert(!JSON.stringify(calcChart.points).includes('"raw"'), `SKV2-05: CalculatedField point labels leaked raw JSON: ${JSON.stringify(calcChart.points)}`)

        // 2) NULL bucket -> drilldown via __NULL__ token generates is_null and returns the 1 NULL row (amount=150)
        const nullChartExec = callSkd(ADMIN, {action: "execute", reportCode: "w7_chart_skv205", variantName: "NullAxis", windowId: "w7_c_null"})
        assert.equal(nullChartExec.failed, false)
        const nullChartItem = nullChartExec.data.stream.find(s => s.kind === "chart")
        const nullDatum = nullChartItem?.chartData?.data?.find(d => d.pointKey === "__NULL__")
        assert(nullDatum && nullDatum.numericValue === 150, `SKV2-05: Expected __NULL__ bucket = 150, got ${JSON.stringify(nullChartItem?.chartData?.data)}`)
        const nullTok = nullChartItem.actions?.[nullDatum.actionKey]?.token
        assert(nullTok, "SKV2-05: Expected minted action token for __NULL__ bucket")
        const nullDrill = callSkd(ADMIN, {action: "drilldown", actionToken: nullTok, windowId: "w7_c_null", childWindowId: "w7_c_null_child"})
        assert.equal(nullDrill.failed, false, `SKV2-05: __NULL__ drilldown failed: ${JSON.stringify(nullDrill.msg)}`)
        assert.equal(nullDrill.data.rowCount, 1, `SKV2-05: __NULL__ drilldown must return 1 NULL row via is_null, got ${nullDrill.data.rowCount}`)
        assert(nullDrill.data.appliedFilters.some(f => f.field === "grp_code$" && f.op === "is_null"), `SKV2-05: expected is_null filter in appliedFilters: ${JSON.stringify(nullDrill.data.appliedFilters)}`)

        // 3) Performance on 3,000 rows x 60 points x 4 series (240 cells) in PG 18
        const tChart0 = performance.now()
        const perfChartExec = callSkd(ADMIN, {action: "execute", reportCode: "w7_chart_perf3k", variantName: "Default", windowId: "w7_c_perf"})
        const chartPerfMs = Math.round(performance.now() - tChart0)
        assert.equal(perfChartExec.failed, false, `SKV2-05 perf chart failed: ${JSON.stringify(perfChartExec.msg)}`)
        const perfChart = perfChartExec.data.stream.find(s => s.kind === "chart")
        assert.equal(perfChart?.chartData?.points?.length, 60)
        assert.equal(perfChart?.chartData?.series?.length, 4)
        assert.equal(perfChart?.chartData?.data?.length, 240)
        assert.equal(Object.keys(perfChart?.actions ?? {}).length, 240)
        assert(chartPerfMs < 3000, `SKV2-05: 3K x 60 x 4 chart took ${chartPerfMs}ms (expected fast linear single-pass execution)`)

        // Bonus: verify a_skd_execute_report(..., in_auto_close => true) leaves 0 residual result instances
        const residualAfterAutoClose = Number(runSkdSql(`
            SELECT set_config('r1.current_user_ref', ${sqlLit(ADMIN)}, false);
            SELECT a_skd_execute_report(
                (NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(ADMIN)}::uuid, ${sqlLit(ADMIN)}::uuid, ${sqlLit(SITE)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx,
                'w7_pulse_widget', 'Default', '{}'::jsonb, NULL, NULL, 'w7_autoclose_test', true
            ) IS NOT NULL;
            SELECT count(*) FROM a_skd_result_instance WHERE window_id = 'w7_autoclose_test';
        `, {schema: SCHEMA}).split("\n").filter(Boolean).at(-1))
        assert.equal(residualAfterAutoClose, 0, "a_skd_execute_report with in_auto_close=true must not leave result_instance rows behind")
        console.log(`  PASS SKV2-05 (PG 18): CalculatedField label="GOLD", __NULL__ drilldown (1 row via is_null), 3K x 60 x 4 chart (${chartPerfMs}ms), in_auto_close=true`)

        // -------------------------------------------------------------------
        // 7. UNF-SKD-06: 6 UNF Archetypes Benchmark (10K–35K+ rows, 107K total)
        //    + EXPLAIN (ANALYZE, BUFFERS) + server storage E2E
        // -------------------------------------------------------------------
        console.log("  Seeding 107,000 benchmark rows across 6 UNF report archetypes in PG 18...")
        runSkdSql(`
            -- Reference catalog for hierarchy + dot-walk (200 items in 20 folders + EmptyRef root)
            CREATE TABLE w7_cat_partner (
                ref$ uuid PRIMARY KEY,
                parent$ uuid NOT NULL,
                is_group$ boolean NOT NULL,
                code$ text NOT NULL,
                description$ text NOT NULL,
                region$ text NOT NULL
            );
            INSERT INTO w7_cat_partner(ref$, parent$, is_group$, code$, description$, region$)
            SELECT
                ('30000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid,
                '${EMPTY_REF}'::uuid,
                true,
                'GRP-' || g,
                'Group ' || g,
                CASE WHEN g % 2 = 0 THEN 'North' ELSE 'South' END
            FROM generate_series(1, 20) g;
            INSERT INTO w7_cat_partner(ref$, parent$, is_group$, code$, description$, region$)
            SELECT
                ('30000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid,
                ('30000000-0000-0000-0000-' || lpad(((i - 1) % 20 + 1)::text, 12, '0'))::uuid,
                false,
                'P-' || i,
                'Partner ' || i,
                CASE WHEN i % 2 = 0 THEN 'North' ELSE 'South' END
            FROM generate_series(1, 200) i;
            CREATE INDEX idx_w7_partner_parent ON w7_cat_partner(parent$);
            GRANT SELECT ON w7_cat_partner TO r1_runtime;

            INSERT INTO a_type_map(id, type_name, t_typ, typ)
            VALUES ('17701', 'w7_cat_partner', 't', 'md_catalog')
            ON CONFLICT (id) DO NOTHING;
            INSERT INTO a_type_field_map(owner_id, field_id, field_name, field_typ, field_type_id, field_type_t_typ, field_type_typ) VALUES
                ('17701', '-1', 'ref$', 'f', '17701', 'f', 'md_catalog'),
                ('17701', '-6', 'parent$', 'f', '17701', 'f', 'md_catalog'),
                ('17701', '-7', 'is_group$', 'f', '0000', 'p', 'md_boolean'),
                ('17701', '-3', 'code$', 'f', '0000', 'p', 'md_string'),
                ('17701', '-2', 'description$', 'f', '0000', 'p', 'md_string'),
                ('17701', '1', 'region$', 'f', '0000', 'p', 'md_string');

            -- 1. ОСВ (35,000 accounting entries across 50 accounts)
            CREATE TABLE w7_bench_osv (
                id int PRIMARY KEY,
                period$ date NOT NULL,
                account_code$ text NOT NULL,
                account_kind$ int NOT NULL,
                debit$ numeric(15,2) NOT NULL,
                credit$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_bench_osv
            SELECT i, date '2026-01-01' + (i % 180),
                   lpad(((i % 50) + 10)::text, 2, '0'),
                   (i % 3),
                   round(((i % 97) * 12.50)::numeric, 2),
                   round(((i % 89) * 11.25)::numeric, 2)
            FROM generate_series(1, 35000) i;
            CREATE INDEX idx_w7_osv_acc ON w7_bench_osv(account_code$, period$);
            GRANT SELECT ON w7_bench_osv TO r1_runtime;

            -- 2. ДвижениеТоваров (20,000 stock movements across 200 items, union + dot-walk + hierarchy)
            CREATE TABLE w7_bench_goods_in (
                id int PRIMARY KEY,
                partner_ref$ uuid NOT NULL,
                warehouse$ text NOT NULL,
                qty_in$ numeric(15,2) NOT NULL,
                qty_out$ numeric(15,2) NOT NULL
            );
            CREATE TABLE w7_bench_goods_out (
                id int PRIMARY KEY,
                partner_ref$ uuid NOT NULL,
                warehouse$ text NOT NULL,
                qty_in$ numeric(15,2) NOT NULL,
                qty_out$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_bench_goods_in
            SELECT i,
                   ('30000000-0000-0000-0001-' || lpad(((i - 1) % 200 + 1)::text, 12, '0'))::uuid,
                   'WH-' || ((i % 5) + 1),
                   ((i % 20) + 1)::numeric, 0::numeric
            FROM generate_series(1, 10000) i;
            INSERT INTO w7_bench_goods_out
            SELECT i,
                   ('30000000-0000-0000-0001-' || lpad(((i - 1) % 200 + 1)::text, 12, '0'))::uuid,
                   'WH-' || ((i % 5) + 1),
                   0::numeric, ((i % 15) + 1)::numeric
            FROM generate_series(1, 10000) i;
            GRANT SELECT ON w7_bench_goods_in, w7_bench_goods_out TO r1_runtime;

            -- 3. ВаловаяПрибыль (15,000 sales rows -> calculated margin + 2D Pivot)
            CREATE TABLE w7_bench_profit (
                id int PRIMARY KEY,
                manager$ text NOT NULL,
                category$ text NOT NULL,
                revenue$ numeric(15,2) NOT NULL,
                cost$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_bench_profit
            SELECT i, 'Mgr-' || ((i % 12) + 1), 'Cat-' || ((i % 6) + 1),
                   round((((i % 80) + 20) * 15.0)::numeric, 2),
                   round((((i % 80) + 20) * 9.5)::numeric, 2)
            FROM generate_series(1, 15000) i;
            CREATE INDEX idx_w7_profit_mc ON w7_bench_profit(manager$, category$);
            GRANT SELECT ON w7_bench_profit TO r1_runtime;

            -- 4. Деньги (15,000 cash movements -> StandardPeriod + bar chart)
            CREATE TABLE w7_bench_cash (
                id int PRIMARY KEY,
                period$ date NOT NULL,
                account$ text NOT NULL,
                flow_kind$ text NOT NULL,
                amount$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_bench_cash
            SELECT i, date '2026-01-01' + (i % 90),
                   'Cash-' || ((i % 4) + 1),
                   CASE WHEN i % 2 = 0 THEN 'Inflow' ELSE 'Outflow' END,
                   CASE WHEN i % 2 = 0 THEN ((i % 50) + 10) * 100.00 ELSE -((i % 40) + 5) * 90.00 END
            FROM generate_series(1, 15000) i;
            CREATE INDEX idx_w7_cash_p ON w7_bench_cash(period$, account$);
            GRANT SELECT ON w7_bench_cash TO r1_runtime;

            -- 5. Взаиморасчеты (12,000 AR rows -> in_hierarchy + rightField overdue + server CA)
            CREATE TABLE w7_bench_ar (
                id int PRIMARY KEY,
                partner_ref$ uuid NOT NULL,
                debt$ numeric(15,2) NOT NULL,
                credit_limit$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_bench_ar
            SELECT i,
                   ('30000000-0000-0000-0001-' || lpad(((i - 1) % 200 + 1)::text, 12, '0'))::uuid,
                   ((i % 100) * 250.00)::numeric,
                   ((i % 80) * 200.00)::numeric
            FROM generate_series(1, 12000) i;
            CREATE INDEX idx_w7_ar_p ON w7_bench_ar(partner_ref$);
            GRANT SELECT ON w7_bench_ar TO r1_runtime;

            -- 6. ДоходыИРасходы (10,000 P&L rows -> DataSetLinks + HierarchyOnly + server storage)
            CREATE TABLE w7_bench_pl_fact (
                id int PRIMARY KEY,
                article_ref$ uuid NOT NULL,
                fact_amt$ numeric(15,2) NOT NULL
            );
            CREATE TABLE w7_bench_pl_plan (
                article_ref$ uuid PRIMARY KEY,
                plan_amt$ numeric(15,2) NOT NULL
            );
            INSERT INTO w7_bench_pl_fact
            SELECT i,
                   ('30000000-0000-0000-0001-' || lpad(((i - 1) % 200 + 1)::text, 12, '0'))::uuid,
                   ((i % 50) * 100.00)::numeric
            FROM generate_series(1, 10000) i;
            INSERT INTO w7_bench_pl_plan
            SELECT ('30000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid,
                   (i * 1000.00)::numeric
            FROM generate_series(1, 200) i;
            GRANT SELECT ON w7_bench_pl_fact, w7_bench_pl_plan TO r1_runtime;

            ANALYZE w7_cat_partner, w7_bench_osv, w7_bench_goods_in, w7_bench_goods_out, w7_bench_profit, w7_bench_cash, w7_bench_ar, w7_bench_pl_fact, w7_bench_pl_plan;

            INSERT INTO a_skd_report_map(site, report_code, type_code, report_name, query_sql, public_fields, parameters, fixed_settings, templates, row_limit, ttl_seconds, enabled, variants, default_settings, hidden_fields)
            VALUES
            -- 1. ОСВ
            (
                '${SITE}', 'w7_unf_osv', 711, 'ОСВ (35K)',
                'SELECT account_code$, sum(debit$) AS debit$, sum(credit$) AS credit$ FROM w7_bench_osv GROUP BY account_code$',
                '[{"logicalId":1,"pathIds":[1],"field":"account_code$","dataPath":"account_code$","title":"Account","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"debit$","dataPath":"debit$","title":"Debit","scalarKind":"decimal"},
                  {"logicalId":3,"pathIds":[3],"field":"credit$","dataPath":"credit$","title":"Credit","scalarKind":"decimal"},
                  {"logicalId":4,"pathIds":[4],"field":"net_balance$","dataPath":"net_balance$","title":"Net","scalarKind":"decimal","isCalculated":true,"calcExpression":"debit$ - credit$","calcAst":{"kind":"binary","op":"-","left":{"kind":"field","path":"debit$"},"right":{"kind":"field","path":"credit$"}}}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT account_code$, sum(debit$) AS debit$, sum(credit$) AS credit$ FROM w7_bench_osv GROUP BY account_code$","groupFields":["account_code$"],"detailMode":"aggregated","includeDetails":false,"selection":["account_code$","debit$","credit$","net_balance$"],"resources":[{"name":"debit$","dataPath":"debit$","expression":"Sum(debit$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"debit$"}}},{"name":"credit$","dataPath":"credit$","expression":"Sum(credit$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"credit$"}}},{"name":"net_balance$","dataPath":"net_balance$","expression":"Sum(net_balance$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"net_balance$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- 2. ДвижениеТоваров (DataSetUnion + dot-walk + Hierarchy on 20K rows -> aggregated by partner/warehouse)
            (
                '${SITE}', 'w7_unf_goods', 712, 'ДвижениеТоваров (20K)',
                'SELECT partner_ref$, warehouse$, qty_in$, qty_out$ FROM w7_bench_goods_in',
                '[{"logicalId":1,"pathIds":[1],"field":"partner_ref$","dataPath":"partner_ref$","title":"Partner","scalarKind":"ref","valueTypeHexId":"17701","valueRole":"attr_ref","expandable":true},
                  {"logicalId":2,"pathIds":[2],"field":"warehouse$","dataPath":"warehouse$","title":"Warehouse","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"qty_in$","dataPath":"qty_in$","title":"In","scalarKind":"decimal"},
                  {"logicalId":4,"pathIds":[4],"field":"qty_out$","dataPath":"qty_out$","title":"Out","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT partner_ref$, warehouse$, qty_in$, qty_out$ FROM w7_bench_goods_in","dataSets":[{"kind":"union","name":"Moves","items":[{"kind":"query","name":"In","compiledSql":"SELECT partner_ref$, warehouse$, sum(qty_in$) AS qty_in$, 0::numeric AS qty_out$ FROM w7_bench_goods_in GROUP BY partner_ref$, warehouse$"},{"kind":"query","name":"Out","compiledSql":"SELECT partner_ref$, warehouse$, 0::numeric AS qty_in$, sum(qty_out$) AS qty_out$ FROM w7_bench_goods_out GROUP BY partner_ref$, warehouse$"}]}],"groupFields":["partner_ref$"],"groupTypes":{"partner_ref$":"hierarchy"},"detailMode":"aggregated","includeDetails":false,"selection":["partner_ref$","partner_ref$.region$","qty_in$","qty_out$"],"resources":[{"name":"qty_in$","dataPath":"qty_in$","expression":"Sum(qty_in$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"qty_in$"}}},{"name":"qty_out$","dataPath":"qty_out$","expression":"Sum(qty_out$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"qty_out$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- 3. ВаловаяПрибыль (15K -> CalculatedFields margin + 2D Pivot)
            (
                '${SITE}', 'w7_unf_profit', 713, 'ВаловаяПрибыль (15K)',
                'SELECT manager$, category$, sum(revenue$) AS revenue$, sum(cost$) AS cost$ FROM w7_bench_profit GROUP BY manager$, category$',
                '[{"logicalId":1,"pathIds":[1],"field":"manager$","dataPath":"manager$","title":"Manager","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"category$","dataPath":"category$","title":"Category","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"revenue$","dataPath":"revenue$","title":"Revenue","scalarKind":"decimal"},
                  {"logicalId":4,"pathIds":[4],"field":"cost$","dataPath":"cost$","title":"Cost","scalarKind":"decimal"},
                  {"logicalId":5,"pathIds":[5],"field":"margin$","dataPath":"margin$","title":"Margin","scalarKind":"decimal","isCalculated":true,"calcExpression":"revenue$ - cost$","calcAst":{"kind":"binary","op":"-","left":{"kind":"field","path":"revenue$"},"right":{"kind":"field","path":"cost$"}}}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT manager$, category$, sum(revenue$) AS revenue$, sum(cost$) AS cost$ FROM w7_bench_profit GROUP BY manager$, category$","pivot":{"rowField":"manager$","colField":"category$"},"selection":["manager$","category$","revenue$","margin$"],"resources":[{"name":"revenue$","dataPath":"revenue$","expression":"Sum(revenue$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"revenue$"}}},{"name":"margin$","dataPath":"margin$","expression":"Sum(margin$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"margin$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- 4. Деньги (15K -> StandardPeriod + Bar Chart)
            (
                '${SITE}', 'w7_unf_cash', 714, 'Деньги (15K)',
                'SELECT account$, flow_kind$, sum(amount$) AS amount$ FROM w7_bench_cash WHERE ($1->>''StartDate'' IS NULL OR period$ >= ($1->>''StartDate'')::date) AND ($1->>''EndDate'' IS NULL OR period$ <= ($1->>''EndDate'')::date) GROUP BY account$, flow_kind$',
                '[{"logicalId":1,"pathIds":[1],"field":"account$","dataPath":"account$","title":"Account","scalarKind":"string"},
                  {"logicalId":2,"pathIds":[2],"field":"flow_kind$","dataPath":"flow_kind$","title":"Flow","scalarKind":"string"},
                  {"logicalId":3,"pathIds":[3],"field":"amount$","dataPath":"amount$","title":"Amount","scalarKind":"decimal"}]'::jsonb,
                '[{"paramId":1,"name":"ReportPeriod","title":"Period","scalarKind":"standard_period"},
                  {"paramId":2,"name":"StartDate","title":"Start","scalarKind":"date","expression":"&ReportPeriod.StartDate"},
                  {"paramId":3,"name":"EndDate","title":"End","scalarKind":"date","expression":"&ReportPeriod.EndDate"}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT account$, flow_kind$, sum(amount$) AS amount$ FROM w7_bench_cash WHERE ($1->>''StartDate'' IS NULL OR period$ >= ($1->>''StartDate'')::date) AND ($1->>''EndDate'' IS NULL OR period$ <= ($1->>''EndDate'')::date) GROUP BY account$, flow_kind$","groupFields":["account$"],"detailMode":"aggregated","includeDetails":false,"selection":["account$","flow_kind$","amount$"],"chartConfig":{"chartType":"stacked_bar","pointField":"account$","seriesField":"flow_kind$","valueFields":["amount$"],"title":"Cash Flows","showLegend":true,"showValues":false},"resources":[{"name":"amount$","dataPath":"amount$","expression":"Sum(amount$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"amount$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- 5. Взаиморасчеты (12K -> in_hierarchy + rightField + server CA)
            (
                '${SITE}', 'w7_unf_ar', 715, 'Взаиморасчеты (12K)',
                'SELECT partner_ref$, sum(debt$) AS debt$, max(credit_limit$) AS credit_limit$ FROM w7_bench_ar GROUP BY partner_ref$',
                '[{"logicalId":1,"pathIds":[1],"field":"partner_ref$","dataPath":"partner_ref$","title":"Partner","scalarKind":"ref","valueTypeHexId":"17701","valueRole":"attr_ref","expandable":true},
                  {"logicalId":2,"pathIds":[2],"field":"debt$","dataPath":"debt$","title":"Debt","scalarKind":"decimal"},
                  {"logicalId":3,"pathIds":[3],"field":"credit_limit$","dataPath":"credit_limit$","title":"Limit","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT partner_ref$, sum(debt$) AS debt$, max(credit_limit$) AS credit_limit$ FROM w7_bench_ar GROUP BY partner_ref$","groupFields":["partner_ref$"],"detailMode":"aggregated","includeDetails":false,"selection":["partner_ref$","debt$","credit_limit$"],"filter":[{"kind":"cond","field":"partner_ref$","op":"in_hierarchy","value":{"kind":"ref","raw":"30000000-0000-0000-0000-000000000001"},"use":true},{"kind":"cond","field":"debt$","op":"gt","rightField":"credit_limit$","use":true}],"appearance":[{"use":true,"fields":["debt$"],"filter":[{"kind":"cond","field":"debt$","op":"gt","rightField":"credit_limit$","use":true}],"style":{"textColor":"#dc2626","bold":true}}],"resources":[{"name":"debt$","dataPath":"debt$","expression":"Sum(debt$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"debt$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            ),
            -- 6. ДоходыИРасходы (10K -> DataSetLinks + HierarchyOnly + server storage round-trip)
            (
                '${SITE}', 'w7_unf_pl', 716, 'ДоходыИРасходы (10K)',
                'SELECT article_ref$, sum(fact_amt$) AS fact_amt$ FROM w7_bench_pl_fact GROUP BY article_ref$',
                '[{"logicalId":1,"pathIds":[1],"field":"article_ref$","dataPath":"article_ref$","title":"Article","scalarKind":"ref","valueTypeHexId":"17701","valueRole":"attr_ref","expandable":true},
                  {"logicalId":2,"pathIds":[2],"field":"fact_amt$","dataPath":"fact_amt$","title":"Fact","scalarKind":"decimal"},
                  {"logicalId":3,"pathIds":[3],"field":"plan_amt$","dataPath":"plan_amt$","title":"Plan","scalarKind":"decimal"}]'::jsonb,
                '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, 50000, 1800, true,
                '[{"name":"Default","queryLanguage":"sql","compiledSql":"SELECT article_ref$, sum(fact_amt$) AS fact_amt$ FROM w7_bench_pl_fact GROUP BY article_ref$","dataSets":[{"kind":"query","name":"Fact","compiledSql":"SELECT article_ref$, sum(fact_amt$) AS fact_amt$ FROM w7_bench_pl_fact GROUP BY article_ref$"},{"kind":"query","name":"Plan","compiledSql":"SELECT article_ref$, plan_amt$ FROM w7_bench_pl_plan"}],"dataSetLinks":[{"sourceDataSet":"Fact","destinationDataSet":"Plan","sourceExpression":"article_ref$","destinationExpression":"article_ref$","required":false}],"groupFields":["article_ref$"],"groupTypes":{"article_ref$":"hierarchy_only"},"detailMode":"aggregated","includeDetails":false,"selection":["article_ref$","fact_amt$","plan_amt$"],"resources":[{"name":"fact_amt$","dataPath":"fact_amt$","expression":"Sum(fact_amt$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"fact_amt$"}}},{"name":"plan_amt$","dataPath":"plan_amt$","expression":"Sum(plan_amt$)","ast":{"kind":"agg","fn":"sum","arg":{"kind":"field","path":"plan_amt$"}}}]}]'::jsonb,
                '{}'::jsonb, '[]'::jsonb
            );
        `, {schema: SCHEMA})

        const archetypeSpecs = [
            {code: "w7_unf_osv", label: "1. ОСВ (35K)", params: {}, explainSql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT account_code$, sum(debit$), sum(credit$) FROM w7_bench_osv GROUP BY account_code$"},
            {code: "w7_unf_goods", label: "2. ДвижениеТоваров (20K union+dotwalk+hier)", params: {}, explainSql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT partner_ref$, warehouse$, sum(qty_in$) FROM w7_bench_goods_in GROUP BY partner_ref$, warehouse$"},
            {code: "w7_unf_profit", label: "3. ВаловаяПрибыль (15K calc+pivot)", params: {}, explainSql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT manager$, category$, sum(revenue$), sum(cost$) FROM w7_bench_profit GROUP BY manager$, category$"},
            {code: "w7_unf_cash", label: "4. Деньги (15K stdPeriod+chart)", params: {ReportPeriod: {kind: "standard_period", raw: "custom", startDate: "2026-01-01", endDate: "2026-03-31"}}, explainSql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT account$, flow_kind$, sum(amount$) FROM w7_bench_cash WHERE period$ BETWEEN date '2026-01-01' AND date '2026-03-31' GROUP BY account$, flow_kind$"},
            {code: "w7_unf_ar", label: "5. Взаиморасчеты (12K in_hier+rightField+CA)", params: {}, explainSql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT partner_ref$, sum(debt$), max(credit_limit$) FROM w7_bench_ar GROUP BY partner_ref$"},
            {code: "w7_unf_pl", label: "6. ДоходыИРасходы (10K links+hierOnly+srvStorage)", params: {}, explainSql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT f.article_ref$, sum(f.fact_amt$), max(p.plan_amt$) FROM w7_bench_pl_fact f LEFT JOIN w7_bench_pl_plan p USING(article_ref$) GROUP BY f.article_ref$"},
        ]

        const benchSummary = []
        for (const spec of archetypeSpecs) {
            const t0 = performance.now()
            const r = callSkd(ADMIN, {action: "execute", reportCode: spec.code, windowId: `w7_${spec.code}`, parameters: spec.params})
            const totalMs = Math.round(performance.now() - t0)
            assert.equal(r.failed, false, `${spec.label} failed: ${JSON.stringify(r.msg)}`)
            assert(r.data.stream.length >= 2, `${spec.label} returned empty stream`)

            // Archetype-specific assertions
            if (spec.code === "w7_unf_goods") {
                const groups = r.data.stream.filter(s => s.kind === "group_header")
                assert(groups.some(g => g.values?.partner_ref$?.presentation === "Group 1"), "Expected hierarchy folder Group 1")
                assert(!JSON.stringify(r.data.stream).includes(EMPTY_REF), "EmptyRef must not appear as phantom hierarchy node")
            }
            if (spec.code === "w7_unf_profit") {
                assert(r.data.stream.some(s => s.kind === "pivot_row" && s.axis === "both"), "Expected 2D pivot cells for ВаловаяПрибыль")
                const tot = r.data.stream.find(s => s.kind === "total")
                assert(Number(tot?.values?.margin$?.raw) > 0, "Expected positive calculated margin")
            }
            if (spec.code === "w7_unf_cash") {
                const ch = r.data.stream.find(s => s.kind === "chart")
                assert(ch?.chartData?.chartType === "stacked_bar", "Expected stacked_bar chart in Деньги")
            }
            if (spec.code === "w7_unf_ar") {
                const arGroups = r.data.stream.filter(s => s.kind === "group_header")
                assert(arGroups.length > 0 && arGroups.length <= 10, `Expected <=10 overdue partners in Group 1 hierarchy, got ${arGroups.length}`)
                assert(arGroups.some(g => g.serverAppearance === true && g.appearance?.debt$?.textColor === "#dc2626"), "Expected server Conditional Appearance red highlight on overdue debt")
            }
            if (spec.code === "w7_unf_pl") {
                const plGroups = r.data.stream.filter(s => s.kind === "group_header")
                assert.equal(plGroups.length, 20, `HierarchyOnly must emit ONLY 20 folders, got ${plGroups.length}`)
                const tot = r.data.stream.find(s => s.kind === "total")
                assert(Number(tot?.values?.plan_amt$?.raw) > 0 && Number(tot?.values?.fact_amt$?.raw) > 0, "Expected linked Fact + Plan totals")
            }

            const expText = runSkdSql(spec.explainSql, {schema: SCHEMA})
            const execMatch = /Execution Time:\s*([0-9.]+)\s*ms/.exec(expText)
            const bufMatch = /shared hit=(\d+)(?:\s+read=(\d+))?/.exec(expText)
            benchSummary.push({
                label: spec.label,
                skdTotalMs: totalMs,
                sqlExecMs: execMatch ? Number(execMatch[1]) : null,
                buffersHit: bufMatch ? Number(bufMatch[1]) : null,
                streamItems: r.data.stream.length,
            })
            console.log(`    ${spec.label}: SKD total=${totalMs}ms | SQL EXPLAIN=${execMatch?.[1] ?? "?"}ms | buffers hit=${bufMatch?.[1] ?? "?"} | stream=${r.data.stream.length}`)
        }

        // Verify server UserSettings storage round-trip (reports_user_settings_storage$: "server") on ДоходыИРасходы
        const srvSave = callSkd(ADMIN, {
            action: "settings_save",
            reportCode: "w7_unf_pl",
            variantName: "Default",
            settingsKey: "default",
            settings: {
                version: 1,
                items: [],
                additional_settings: {
                    selection_ids: [[1], [2], [3]],
                    group_field_ids: [[1]],
                    group_type_ids: [{field_ids: [1], group_type: "hierarchy_only"}],
                },
            },
        })
        assert.equal(srvSave.failed, false, `Server storage settings_save failed: ${JSON.stringify(srvSave.msg)}`)
        const srvRead = callSkd(ADMIN, {action: "settings_read", reportCode: "w7_unf_pl", variantName: "Default", settingsKey: "default"})
        assert.equal(srvRead.failed, false)
        assert.equal(srvRead.data.wireSettings?.additional_settings?.group_type_ids?.[0]?.group_type, "hierarchy_only")
        const srvReset = callSkd(ADMIN, {action: "settings_reset", reportCode: "w7_unf_pl", variantName: "Default", settingsKey: "default"})
        assert.equal(srvReset.failed, false)
        console.log("  PASS UNF-SKD-06 (Server storage): settings_save -> settings_read -> settings_reset ID-only wire verified")

        console.log("  PASS UNF-SKD-06: 6 UNF archetypes benchmarked (107K rows) in isolated PG 18")

        console.log("ALL WAVE 7 (UNF-SKD-01 through UNF-SKD-06) CHECKS PASSED!")
    } finally {
        cleanup()
        try {
            runSkdSql(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE;`)
        } catch { /* ignore cleanup error */ }
    }
}

run().catch(err => {
    console.error("WAVE 7 CHECK FAILED:", err)
    process.exit(1)
})
