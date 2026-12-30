/**
 * Wave 5 Verification Suite: Trial balance parity (SKB-12, SKB-13, SKB-08).
 *
 * Verifies BOTH pure TypeScript SKD runtime modules AND live PostgreSQL 18 runtime SQL
 * (4700-skd-runtime.sql + 4800-skd-balance.sql) in an isolated disposable schema:
 *   1. SKB-12: sys_standard_period presets + custom interval, parameter.expression
 *              (&Period.StartDate / &Период.ДатаОкончания / BeginOfPeriod / EndOfPeriod),
 *              useRestriction hidden & tamper-proof, availableValues enforced.
 *   2. SKB-13A: Accounting ОСВ roles (account, accountField, accountTypeExpression,
 *               accountingBalanceType = Debit | Credit) with expanded Active-Passive
 *               balances (60 = 60.01 + 60.02, 62 = 62.01 + 62.02, 68.90 multi-subconto)
 *               and collapsed Active/Passive balances (01, 02, 10), verified against
 *               fixed reference balances.
 *   3. SKB-13B: Hierarchical groupings (Hierarchy & HierarchyOnly) in TS & PG
 *               (both explicit hierarchyParents & RLS table lookup via a_type_map).
 *   4. SKB-13C: CalculatedFields compiled to safe AST and evaluated per row BEFORE
 *               row filters, grouping, and aggregation in TS & PG.
 *   5. SKB-13D: DataSetUnion (UNF ДвижениеТоваров pattern), DataSetLinks (LEFT & INNER
 *               + linkCondition), and DataSetObject in TS & PG under RLS.
 *   6. SKB-08: Server-side Conditional Appearance evaluated on full pre-sanitization
 *              rows (hidden fields & unselected dot-walk fields) without leaking hidden
 *              field values or predicates, plus lazy md_template verification.
 */
import assert from "node:assert/strict"
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"
import {build, rolldown} from "rolldown"
import {runInNewContext} from "node:vm"
import {runSkdSql} from "./skd-stand.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const SKD_DIR = path.join(ROOT, "src/platform/skd")
const SQL_RUNTIME = path.join(ROOT, "src/sql/runtime/4700-skd-runtime.sql")
const SQL_BALANCE = path.join(ROOT, "src/sql/runtime/4800-skd-balance.sql")

const USER_ADMIN = "00000000-0000-0000-0000-000000010001"
const USER_B = "00000000-0000-0000-0000-000000020001"
const SITE = "00000000-0000-0000-0000-000000000001"

const WH_ROOT = "10000000-0000-0000-0000-000000000069"
const WH_A = "10000000-0000-0000-0000-000000010069"
const WH_B = "10000000-0000-0000-0000-000000020069"

async function checkReportTemplates() {
    const bundle = await rolldown({
        input: "virtual:report-templates",
        resolve: {alias: {src: path.join(ROOT, "src")}},
        plugins: [{
            name: "report-templates",
            resolveId(id) { if (id === "virtual:report-templates") return "\0templates" },
            load(id) {
                if (id === "\0templates") return `
                    export {collectReportTemplates$} from "src/platform/skd/report-form"
                    export {md_template} from "src/platform/metadata/metadata"`
            },
        }],
        treeshake: {moduleSideEffects: false},
        moduleTypes: {".css": "empty", ".svg": "empty", ".png": "empty"},
        logLevel: "silent",
    })
    try {
        const {output} = await bundle.generate({format: "iife", name: "Templates", codeSplitting: false})
        const {collectReportTemplates$, md_template} = runInNewContext(output[0].code + "\nTemplates", {console})
        const loaded = []
        class Own extends md_template {
            static code$ = 301
            static source$() { loaded.push(301); return {title: "Own"} }
        }
        class Extra extends md_template {
            static code$ = 302
            static source$() { loaded.push(302); return {title: "Extra"} }
        }
        class Sibling extends md_template {
            static source$() { assert.fail("The report must not load another report's template") }
        }
        const inherited = Object.create({templates_$: {Sibling}})
        inherited.children = {Own}
        assert.deepEqual(Object.keys(collectReportTemplates$(inherited)), ["301"])
        const templates = collectReportTemplates$({children: {Own}, templates_$: {Own, Extra}})
        assert.deepEqual(Object.keys(templates), ["301", "302"])
        assert.equal(templates[302].title, "Extra")
        assert.deepEqual(loaded, [301, 301, 302])
    } finally {
        await bundle.close()
    }
}

async function loadModules() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-wave5-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `
        export * from ${JSON.stringify(path.join(SKD_DIR, "standard-period.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "dataset-engine.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "balance-engine.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "schema-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "plan-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "executor.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "output-processor.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "expression.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "settings-composer.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "client.ts").replace(/\\/g, "/"))};
    `, "utf8")
    try {
        await build({
            input: entryPath,
            resolve: {alias: {src: path.join(ROOT, "src")}},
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

function sqlLit(s) {
    return `'${String(s).replace(/'/g, "''")}'`
}

function callSkd(schema, userRef, payload) {
    const out = runSkdSql(`
        BEGIN;
        SELECT set_config('r1.current_user_ref', ${sqlLit(userRef)}, true);
        CREATE TEMP TABLE _skd_reply (payload text) ON COMMIT DROP;
        DO $call$
        DECLARE
            v_ctx a_ctx := (NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(userRef)}::uuid, ${sqlLit(userRef)}::uuid, ${sqlLit(SITE)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx;
            v_res a_result := (false, ARRAY[]::text[], false)::a_result;
            v_out jsonb;
        BEGIN
            CALL a_call_skd_report(v_ctx, v_res, ${sqlLit(JSON.stringify(payload))}::jsonb, v_out);
            INSERT INTO _skd_reply VALUES (
                jsonb_build_object(
                    'ok', CASE WHEN v_res.failed THEN 0 ELSE 1 END,
                    'msg', coalesce(v_res.msg, ARRAY[]::text[]),
                    'er', CASE WHEN v_res.failed THEN coalesce(v_res.msg[1], 'failed') ELSE NULL END,
                    'data', v_out
                )::text
            );
        END;
        $call$;
        SELECT payload FROM _skd_reply;
        COMMIT;
    `, {schema})
    const line = out.split("\n").filter(Boolean).pop()
    return JSON.parse(line)
}

const d = raw => ({kind: "decimal", raw: String(raw)})
const s = raw => ({kind: "string", raw})
const dt = raw => ({kind: "date", raw})
const n = () => ({kind: "null", raw: null})

function fld(name, {role = null, scalarKind = "string", ordinal = 1, isHiddenKey = false} = {}) {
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
        ...(isHiddenKey ? {isHiddenKey: true} : {}),
    }
}

async function runTests() {
    const {mod, cleanup} = await loadModules()
    const schema = `skd_wave5_test_${process.pid}_${Date.now().toString(36)}`
    const runtimeSql = readFileSync(SQL_RUNTIME, "utf8")
    const balanceSql = readFileSync(SQL_BALANCE, "utf8")
    let passed = 0
    const check = async (name, fn) => {
        await fn()
        passed++
        console.log(`  PASS ${name}`)
    }

    try {
        console.log("== Wave 5: Trial balance parity (SKB-12, SKB-13, SKB-08) ==")

        // -------------------------------------------------------------------
        // 1. Setup isolated PG 18 schema with full runtime + balance SQL + RLS
        // -------------------------------------------------------------------
        runSkdSql(`CREATE SCHEMA "${schema}";`)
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
            INSERT INTO a_runtime_publication VALUES (true, 7);
            CREATE TABLE a_auth_user (id uuid PRIMARY KEY, dba boolean DEFAULT false, dev boolean DEFAULT false);
            INSERT INTO a_auth_user VALUES
                (${sqlLit(USER_ADMIN)}::uuid, true, true),
                (${sqlLit(USER_B)}::uuid, false, false);
            CREATE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
            CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx) RETURNS jsonb LANGUAGE sql STABLE AS $$
                SELECT '{"types":{"105":1,"112":1,"128":1,"901":1,"902":1,"903":1,"904":1,"905":1,"906":1,"907":1}}'::jsonb;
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
            INSERT INTO a_type_map(id, type_name, t_typ, typ) VALUES
                ('10069', 'skd_warehouse', 't', 'md_catalog');
            INSERT INTO a_type_field_map(owner_id, field_id, field_name, field_typ, field_type_id, field_type_t_typ, field_type_typ) VALUES
                ('10069', '-1', 'ref$', 'f', '10069', 'f', 'md_catalog'),
                ('10069', '-4', 'parent$', 'f', '10069', 'f', 'md_catalog'),
                ('10069', '-6', 'code$', 'f', '0000', 'p', 'md_string'),
                ('10069', '-7', 'description$', 'f', '0000', 'p', 'md_string');

            -- Hierarchical warehouse catalog with RLS
            CREATE TABLE skd_warehouse (
                ref$ uuid PRIMARY KEY,
                parent$ uuid REFERENCES skd_warehouse(ref$),
                is_folder$ boolean NOT NULL DEFAULT false,
                code$ text NOT NULL,
                description$ text NOT NULL,
                owner_user$ uuid
            );
            INSERT INTO skd_warehouse VALUES
                (${sqlLit(WH_ROOT)}::uuid, NULL, true, 'ROOT', 'HQ Root', NULL),
                (${sqlLit(WH_A)}::uuid, ${sqlLit(WH_ROOT)}::uuid, false, 'WH-A', 'Alpha Warehouse', ${sqlLit(USER_ADMIN)}::uuid),
                (${sqlLit(WH_B)}::uuid, ${sqlLit(WH_ROOT)}::uuid, false, 'WH-B', 'Beta Restricted', ${sqlLit(USER_B)}::uuid);
            ALTER TABLE skd_warehouse ENABLE ROW LEVEL SECURITY;
            CREATE POLICY skd_wh_rls ON skd_warehouse FOR SELECT TO r1_runtime USING (
                current_setting('r1.current_user_ref', true) = ${sqlLit(USER_ADMIN)}
                OR owner_user$ IS NULL
                OR owner_user$::text = current_setting('r1.current_user_ref', true)
            );

            -- Sales / movements tables for SKB-12, SKB-13, SKB-08
            CREATE TABLE skd_sales (
                code$ text PRIMARY KEY,
                doc_date$ date NOT NULL,
                region$ text NOT NULL,
                warehouse_ref$ uuid,
                account_type$ text NOT NULL,
                revenue$ numeric(18,2) NOT NULL,
                cost$ numeric(18,2) NOT NULL
            );
            INSERT INTO skd_sales VALUES
                ('S-1', '2025-03-05', 'North', ${sqlLit(WH_A)}::uuid, 'balance', 200.00, 120.00),
                ('S-2', '2025-03-18', 'South', ${sqlLit(WH_B)}::uuid, 'off_balance', 100.00, 90.00),
                ('S-3', '2025-04-02', 'North', ${sqlLit(WH_A)}::uuid, 'balance', 300.00, 150.00);

            -- Multi-dataset tables for UNF ДвижениеТоваров DataSetUnion & DataSetLinks
            CREATE TABLE skd_receipts (
                item$ text NOT NULL,
                warehouse$ text NOT NULL,
                qty_in$ numeric(18,2) NOT NULL,
                owner_user$ uuid
            );
            INSERT INTO skd_receipts VALUES
                ('SKU-1', 'Main', 50.00, NULL),
                ('SKU-2', 'Main', 30.00, ${sqlLit(USER_ADMIN)}::uuid);
            ALTER TABLE skd_receipts ENABLE ROW LEVEL SECURITY;
            CREATE POLICY skd_rcpt_rls ON skd_receipts FOR SELECT TO r1_runtime USING (
                current_setting('r1.current_user_ref', true) = ${sqlLit(USER_ADMIN)}
                OR owner_user$ IS NULL
                OR owner_user$::text = current_setting('r1.current_user_ref', true)
            );

            CREATE TABLE skd_expenses (
                item$ text NOT NULL,
                warehouse$ text NOT NULL,
                qty_out$ numeric(18,2) NOT NULL
            );
            INSERT INTO skd_expenses VALUES
                ('SKU-1', 'Main', 12.00),
                ('SKU-3', 'Branch', 5.00);

            CREATE TABLE skd_item_prices (
                item_code$ text PRIMARY KEY,
                unit_price$ numeric(18,2) NOT NULL,
                category$ text NOT NULL
            );
            INSERT INTO skd_item_prices VALUES
                ('SKU-1', 10.00, 'Hardware'),
                ('SKU-2', 25.00, 'Software');

            GRANT USAGE ON SCHEMA "${schema}" TO r1_runtime;
            GRANT SELECT ON skd_warehouse, skd_sales, skd_receipts, skd_expenses, skd_item_prices TO r1_runtime;
        `, {schema})
        runSkdSql(runtimeSql + "\n" + balanceSql, {schema})

        // -------------------------------------------------------------------
        // 2. SKB-12: sys_standard_period, parameter.expression, useRestriction, availableValues
        // -------------------------------------------------------------------
        await check("SKB-12 TS: standard_period presets, custom range, parameter.expression, useRestriction & availableValues", () => {
            const tm = mod.resolveStandardPeriodBounds$("this_month", "2025-03-19")
            assert.equal(tm.startDate, "2025-03-01")
            assert.equal(tm.endDate, "2025-03-31")
            assert.equal(tm.startTimestamp, "2025-03-01T00:00:00")
            assert.equal(tm.endTimestamp, "2025-03-31T23:59:59.999")

            const lm = mod.resolveStandardPeriodBounds$("ПрошлыйМесяц", "2025-03-19")
            assert.equal(lm.startDate, "2025-02-01")
            assert.equal(lm.endDate, "2025-02-28")

            const lq = mod.resolveStandardPeriodBounds$("last_quarter", "2025-03-19")
            assert.equal(lq.startDate, "2024-10-01")
            assert.equal(lq.endDate, "2024-12-31")

            const paramDefs = [
                {name: "period$", scalarKind: "standard_period", defaultValue: mod.encodeStandardPeriodTypedValue$({variant: "this_month"})},
                {name: "start_date$", scalarKind: "date", useRestriction: true, expression: "&period$.StartDate"},
                {name: "end_date$", scalarKind: "date", useRestriction: true, expression: "&period$.EndDate"},
                {name: "ru_end$", scalarKind: "timestamp", useRestriction: true, expression: "&period$.ДатаОкончания"},
                {name: "month_start$", scalarKind: "date", useRestriction: true, expression: 'BeginOfPeriod(&end_date$, "Month")'},
                {
                    name: "region$",
                    scalarKind: "string",
                    availableValues: [
                        {value: s("North"), presentation: "North"},
                        {value: s("South"), presentation: "South"},
                    ],
                },
            ]
            for (const dates of [
                {startDate: "2025-02-29"}, {endDate: "2024-04-31"}, {startDate: "0000-01-01"}, {endDate: "bad"},
            ]) {
                const period$ = mod.encodeStandardPeriodTypedValue$({variant: "custom", ...dates})
                assert.equal(mod.resolveStandardPeriodBounds$(period$), null)
                const invalid = mod.resolveReportParameters$(paramDefs, {userParameters: {period$}}, "2025-03-19")
                assert.match(invalid.errors[0], /standard period/i)
                assert.equal(invalid.parameters.start_date$.raw, null)
                assert.equal(invalid.parameters.end_date$.raw, null)
            }
            assert.equal(mod.resolveStandardPeriodBounds$("today", "2025-02-29"), null)
            assert.equal(mod.parseStandardPeriodValue$("constructor"), null)
            // User attempts to tamper with useRestriction=true start_date$ -> MUST be ignored!
            const okRes = mod.resolveReportParameters$(paramDefs, {
                userParameters: {
                    period$: mod.encodeStandardPeriodTypedValue$({variant: "custom", startDate: "2025-03-01", endDate: "2025-03-31"}),
                    start_date$: dt("1999-01-01"),
                    region$: s("North"),
                },
            }, "2025-03-19")
            assert.equal(okRes.errors.length, 0)
            assert.equal(okRes.parameters.start_date$.raw, "2025-03-01")
            assert.equal(okRes.parameters.end_date$.raw, "2025-03-31")
            assert.equal(okRes.parameters.ru_end$.raw, "2025-03-31T23:59:59.999")
            assert.equal(okRes.parameters.month_start$.raw, "2025-03-01")

            // SKV-11#2: Unrestricted parameter with expression preserves explicit user value, evaluates expression when omitted!
            const unrestrDefs = [
                {name: "period$", scalarKind: "standard_period", defaultValue: mod.encodeStandardPeriodTypedValue$({variant: "custom", startDate: "2025-03-01", endDate: "2025-03-31"})},
                {name: "opt_end$", scalarKind: "date", useRestriction: false, expression: "&period$.EndDate"},
            ]
            const exprWhenOmitted = mod.resolveReportParameters$(unrestrDefs, {}, "2025-03-19")
            assert.equal(exprWhenOmitted.parameters.opt_end$.raw, "2025-03-31")
            const userWinsUnrestricted = mod.resolveReportParameters$(unrestrDefs, {userParameters: {opt_end$: dt("2025-03-15")}}, "2025-03-19")
            assert.equal(userWinsUnrestricted.parameters.opt_end$.raw, "2025-03-15", "SKV-11#2: explicit user value must NOT be overwritten when useRestriction=false")

            // Invalid availableValues choice -> error!
            const badRes = mod.resolveReportParameters$(paramDefs, {
                userParameters: {region$: s("West")},
            }, "2025-03-19")
            assert.equal(badRes.errors.length, 1)
            assert.match(badRes.errors[0], /availableValues/i)
        })

        await check("SKB-12 PG: standard_period + server parameter.expression + useRestriction tamper protection + availableValues", () => {
            // Direct PG parity check on a_skd_resolve_standard_period
            const pgPeriod = JSON.parse(runSkdSql(
                `SELECT a_skd_resolve_standard_period('"last_quarter"'::jsonb, DATE '2025-03-19')::text;`,
                {schema},
            ))
            assert.equal(pgPeriod.startDate, "2024-10-01")
            assert.equal(pgPeriod.endDate, "2024-12-31")
            for (const [variant, ref] of [
                ["this_month", "0001-02-01"], ["last_month", "0100-01-02"], ["this_week", "0099-12-31"],
                ["FromBeginningOfThisMonth", "2024-02-29"], ["FromBeginningOfThisQuarter", "2025-05-17"],
                ["FromBeginningOfThisYear", "2025-12-31"], [{variant: "custom", startDate: " ", endDate: "2024-02-29"}, "2024-01-01"],
            ]) {
                const sql = "SELECT a_skd_resolve_standard_period(" + sqlLit(JSON.stringify(variant))
                    + "::jsonb, DATE " + sqlLit(ref) + ");"
                assert.deepEqual(mod.resolveStandardPeriodBounds$(variant, ref), JSON.parse(runSkdSql(sql, {schema})))
            }
            runSkdSql(`DO $test$
                BEGIN
                    PERFORM a_skd_resolve_standard_period('{"variant":"custom","startDate":"2025-02-29"}'::jsonb);
                    RAISE EXCEPTION 'Invalid calendar date accepted';
                EXCEPTION WHEN SQLSTATE 'P2001' THEN
                    IF SQLERRM NOT LIKE 'Invalid standard_period startDate%' THEN RAISE; END IF;
                END;
            $test$;`, {schema})

            const pub = mod.compileReportForPublication$({
                reportCode: "r_skb12",
                reportName: "SKB-12 Standard Period",
                queryLanguage: "sql",
                queryText: `SELECT code$, doc_date$, region$, revenue$ FROM skd_sales
                    WHERE ($1->>'start_date$' IS NULL OR doc_date$ >= ($1->>'start_date$')::date)
                      AND ($1->>'end_date$' IS NULL OR doc_date$ <= ($1->>'end_date$')::date)
                      AND ($1->>'region$' IS NULL OR region$ = $1->>'region$')`,
                fields: [
                    fld("code$", {ordinal: 1}),
                    fld("doc_date$", {scalarKind: "date", ordinal: 2}),
                    fld("region$", {ordinal: 3}),
                    fld("revenue$", {scalarKind: "decimal", ordinal: 4}),
                ],
                parameters: [
                    {paramId: 1, name: "period$", title: "Period", scalarKind: "standard_period", defaultValue: mod.encodeStandardPeriodTypedValue$({variant: "custom", startDate: "2025-03-01", endDate: "2025-03-31"})},
                    {paramId: 2, name: "start_date$", title: "Start Date", scalarKind: "date", useRestriction: true, expression: "&period$.StartDate"},
                    {paramId: 3, name: "end_date$", title: "End Date", scalarKind: "date", useRestriction: true, expression: "&period$.EndDate"},
                    {
                        paramId: 4, name: "region$", title: "Region", scalarKind: "string",
                        availableValues: [
                            {value: s("North"), presentation: "North"},
                            {value: s("South"), presentation: "South"},
                        ],
                    },
                ],
                totalFields: [{name: "revenue$", dataPath: "revenue$", expression: "Sum(revenue$)"}],
                variants: [{
                    name: "Default",
                    settings: {selection: ["code$", "doc_date$", "region$", "revenue$"], resources: ["revenue$"], detailMode: "records"},
                }],
            }, {reportCode: "r_skb12", reportName: "SKB-12 Standard Period"})

            runSkdSql(`
                INSERT INTO a_skd_report_map(
                    site, report_code, type_code, report_name, query_sql, public_fields,
                    parameters, fixed_settings, templates, template_defs, variants, default_settings, hidden_fields
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, 'r_skb12', 901, 'SKB-12 Standard Period',
                    ${sqlLit(pub.query_sql)}, ${sqlLit(JSON.stringify(pub.public_fields))}::jsonb,
                    ${sqlLit(JSON.stringify(pub.parameters))}::jsonb, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ${sqlLit(JSON.stringify(pub.variants))}::jsonb, '{}'::jsonb, '[]'::jsonb
                );
            `, {schema})

            // Execute with custom March period + attacker attempting to tamper start_date$ to 1990-01-01
            const res = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skb12",
                parameters: {
                    period$: mod.encodeStandardPeriodTypedValue$({variant: "custom", startDate: "2025-03-01", endDate: "2025-03-31"}),
                    start_date$: dt("1990-01-01"),
                    region$: s("North"),
                },
            })
            assert.equal(res.ok, 1, `Expected ok=1, got ${JSON.stringify(res)}`)
            // useRestriction params MUST NOT appear in sanitized plan.parameterDefs or plan.userSettings!
            const exposedParamNames = res.data.plan.parameterDefs.map(p => p.name)
            assert.deepEqual(exposedParamNames, ["period$", "region$"])
            const userSettingParamNames = res.data.plan.userSettings.map(u => u.paramName)
            assert.deepEqual(userSettingParamNames, ["period$", "region$"])
            // Tamper ignored: only March + North row (S-1: 200) returned, NOT April row (S-3: 300)!
            const details = res.data.stream.filter(it => it.kind === "detail")
            assert.equal(details.length, 1)
            assert.equal(details[0].values.code$.raw, "S-1")
            assert.equal(res.data.meta.effectiveParameters.start_date$.raw, "2025-03-01")
            assert.equal(res.data.meta.effectiveParameters.end_date$.raw, "2025-03-31")

            // Invalid availableValues rejected with explicit error!
            const bad = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skb12",
                parameters: {region$: s("InvalidRegion")},
            })
            assert.equal(bad.ok, 0)
            assert.match(bad.er, /available values/i)

            // SKV-03: fixedParameters overrides useRestriction=true + parameter.expression WITHOUT clobbering sibling user parameters!
            const skv03 = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skb12",
                parameters: {
                    period$: mod.encodeStandardPeriodTypedValue$({variant: "custom", startDate: "2025-03-01", endDate: "2025-03-31"}),
                    region$: s("South"),
                },
                fixedParameters: {
                    start_date$: dt("2025-01-15"),
                },
            })
            assert.equal(skv03.ok, 1, `SKV-03 fixedParameters execute failed: ${JSON.stringify(skv03)}`)
            assert.equal(skv03.data.meta.effectiveParameters.start_date$.raw, "2025-01-15", "SKV-03: fixedParameters must win over useRestriction & expression")
            assert.equal(skv03.data.meta.effectiveParameters.region$.raw, "South", "SKV-03: sibling user parameter region$ must NOT be clobbered by defaults")
            assert.equal(skv03.data.meta.effectiveParameters.end_date$.raw, "2025-03-31")

            // SKV-11#1 PG: StandardPeriod endTimestamp uses millisecond precision T23:59:59.999
            assert.equal(pgPeriod.endTimestamp, "2024-12-31T23:59:59.999")
        })

        // -------------------------------------------------------------------
        // 3. SKB-13A: Accounting ОСВ Roles (Active / Passive / Active-Passive Expanded Balances)
        //    Expected debit and credit balances by account.
        // -------------------------------------------------------------------
        await check("SKB-13A TS & PG: ОСВ expanded balances match the reference totals (60 = 60.01 + 60.02, 62, 68.90, 01, 02, 10)", () => {
            const osvFields = [
                fld("account$", {ordinal: 1, role: {dimension: true, account: true, accountTypeExpression: "account_kind$"}}),
                fld("subconto$", {ordinal: 2, role: {dimension: true}}),
                fld("account_kind$", {ordinal: 3, scalarKind: "integer"}),
                fld("period$", {ordinal: 4, scalarKind: "date", role: {periodNumber: 1, periodGrain: "month"}}),
                fld("open_dt$", {ordinal: 5, scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "amount", accountingBalanceType: "debit", accountField: "account$"}}),
                fld("open_ct$", {ordinal: 6, scalarKind: "decimal", role: {balance: true, balanceType: "opening", balanceGroup: "amount", accountingBalanceType: "credit", accountField: "account$"}}),
                fld("turn_dt$", {ordinal: 7, scalarKind: "decimal"}),
                fld("turn_ct$", {ordinal: 8, scalarKind: "decimal"}),
                fld("close_dt$", {ordinal: 9, scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "amount", accountingBalanceType: "debit", accountField: "account$"}}),
                fld("close_ct$", {ordinal: 10, scalarKind: "decimal", role: {balance: true, balanceType: "closing", balanceGroup: "amount", accountingBalanceType: "credit", accountField: "account$"}}),
            ]

            // Reference balances + 68.90 Active-Passive multi-subconto + 10 Active with negative subconto
            const osvRows = [
                // 01 Active (kind=0): Closing Dr 1753000.00
                {values: {account$: s("01"), subconto$: s("_"), account_kind$: {kind: "integer", raw: 0}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("1753000.00"), turn_ct$: d("0"), close_dt$: d("1753000.00"), close_ct$: n()}},
                // 02 Passive (kind=1): Closing Cr 275615.45
                {values: {account$: s("02"), subconto$: s("_"), account_kind$: {kind: "integer", raw: 1}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("0"), turn_ct$: d("275615.45"), close_dt$: n(), close_ct$: d("275615.45")}},
                // 60.01 Passive (kind=1), child of 60: Closing Cr 7313238.78
                {values: {account$: s("60.01"), subconto$: s("Supplier1"), account_kind$: {kind: "integer", raw: 1}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("19846991.91"), turn_ct$: d("27160230.69"), close_dt$: n(), close_ct$: d("7313238.78")}},
                // 60.02 Active (kind=0), child of 60: Closing Dr 4417666.00
                {values: {account$: s("60.02"), subconto$: s("Supplier1"), account_kind$: {kind: "integer", raw: 0}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("17274658.93"), turn_ct$: d("12856992.93"), close_dt$: d("4417666.00"), close_ct$: n()}},
                // 62.01 Active (kind=0), child of 62: Closing Dr 454348.08
                {values: {account$: s("62.01"), subconto$: s("Customer1"), account_kind$: {kind: "integer", raw: 0}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("36020668.34"), turn_ct$: d("35566320.26"), close_dt$: d("454348.08"), close_ct$: n()}},
                // 62.02 Passive (kind=1), child of 62: Closing Cr 2554126.80
                {values: {account$: s("62.02"), subconto$: s("Customer1"), account_kind$: {kind: "integer", raw: 1}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("25564538.30"), turn_ct$: d("28118665.10"), close_dt$: n(), close_ct$: d("2554126.80")}},
                // 68.90 Active-Passive (kind=2), two subconto counterparties -> EXPANDED Dr 500 & Cr 200!
                {values: {account$: s("68.90"), subconto$: s("BudgetA"), account_kind$: {kind: "integer", raw: 2}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("500"), turn_ct$: d("0"), close_dt$: d("500"), close_ct$: n()}},
                {values: {account$: s("68.90"), subconto$: s("BudgetB"), account_kind$: {kind: "integer", raw: 2}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("0"), turn_ct$: d("200"), close_dt$: n(), close_ct$: d("200")}},
                // 10 Active (kind=0), two subconto warehouses (Dr 100 and Dr -30 red reversal) -> COLLAPSED Dr 70, Cr null!
                {values: {account$: s("10"), subconto$: s("W1"), account_kind$: {kind: "integer", raw: 0}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("100"), turn_ct$: d("0"), close_dt$: d("100"), close_ct$: n()}},
                {values: {account$: s("10"), subconto$: s("W2"), account_kind$: {kind: "integer", raw: 0}, period$: dt("2024-08-01"), open_dt$: n(), open_ct$: n(), turn_dt$: d("0"), turn_ct$: d("30"), close_dt$: d("-30"), close_ct$: n()}},
            ]

            const osvParents = {
                "60": {parent: null, title: "60 Settlements with suppliers", isFolder: true},
                "60.01": {parent: "60", title: "60.01 Settlements with suppliers"},
                "60.02": {parent: "60", title: "60.02 Advances paid"},
                "62": {parent: null, title: "62 Settlements with customers", isFolder: true},
                "62.01": {parent: "62", title: "62.01 Settlements with customers"},
                "62.02": {parent: "62", title: "62.02 Advances received"},
                "68": {parent: null, title: "68 Taxes and duties", isFolder: true},
                "68.90": {parent: "68", title: "68.90 Single tax account"},
                "01": {parent: null, title: "01 Fixed assets"},
                "02": {parent: null, title: "02 Depreciation"},
                "10": {parent: null, title: "10 Materials"},
            }

            const formulas = ["open_dt$", "open_ct$", "turn_dt$", "turn_ct$", "close_dt$", "close_ct$"].map(f => ({
                dataPath: f,
                expression: `Sum(${f})`,
                ast: mod.parseSkdExpression$(`Sum(${f})`),
                scope: "*",
                scopeKind: "universal",
            }))

            const spec = {
                sourceKind: "ledger_dataset",
                boundaryMode: "movements",
                fields: osvFields,
                rows: osvRows,
                formulas,
                groupLevels: [{fields: ["account$"], groupType: "hierarchy", hierarchyParents: osvParents}],
            }

            const tsRes = mod.computeBalance$(spec)
            assert.equal(tsRes.ok, true, `TS ОСВ failed: ${JSON.stringify(tsRes.diagnostics)}`)
            assert.equal(tsRes.validation.accountingGroups.length, 1)

            const pgRes = JSON.parse(runSkdSql(
                `SELECT a_skd_compute_balance_stream(${sqlLit(JSON.stringify(spec))}::jsonb)::text;`,
                {schema},
            ))
            assert.equal(pgRes.ok, true, `PG ОСВ failed: ${JSON.stringify(pgRes.diagnostics)}`)

            const findAcc = (nodes, code) => {
                for (const node of nodes) {
                    if (node.keys.account$?.raw === code) return node
                    const deep = findAcc(node.children ?? [], code)
                    if (deep) return deep
                }
                return null
            }

            for (const [label, res] of [["TS", tsRes], ["PG", pgRes]]) {
                // Active 01 -> Dr 1753000, Cr null
                const n01 = findAcc(res.groups, "01")
                assert.equal(n01.values.close_dt$.raw, "1753000", `${label} 01 close_dt`)
                assert.equal(n01.values.close_ct$.kind, "null", `${label} 01 close_ct`)

                // Passive 02 -> Dr null, Cr 275615.45
                const n02 = findAcc(res.groups, "02")
                assert.equal(n02.values.close_dt$.kind, "null", `${label} 02 close_dt`)
                assert.equal(n02.values.close_ct$.raw, "275615.45", `${label} 02 close_ct`)

                // Parent 60 (60.01 Passive + 60.02 Active) -> EXPANDED Dr 4417666 AND Cr 7313238.78!
                const n60 = findAcc(res.groups, "60")
                assert.equal(n60.values.close_dt$.raw, "4417666", `${label} 60 expanded close_dt`)
                assert.equal(n60.values.close_ct$.raw, "7313238.78", `${label} 60 expanded close_ct`)
                assert.equal(n60.children.length, 2, `${label} 60 has 60.01 & 60.02 children`)

                // Parent 62 (62.01 + 62.02) -> EXPANDED Dr 454348.08 AND Cr 2554126.8!
                const n62 = findAcc(res.groups, "62")
                assert.equal(n62.values.close_dt$.raw, "454348.08", `${label} 62 expanded close_dt`)
                assert.equal(n62.values.close_ct$.raw, "2554126.8", `${label} 62 expanded close_ct`)

                // Active-Passive 68.90 with 2 subconto -> EXPANDED Dr 500 AND Cr 200!
                const n6890 = findAcc(res.groups, "68.90")
                assert.equal(n6890.values.close_dt$.raw, "500", `${label} 68.90 expanded close_dt`)
                assert.equal(n6890.values.close_ct$.raw, "200", `${label} 68.90 expanded close_ct`)

                // Active 10 with Dr 100 and Dr -30 -> COLLAPSED Dr 70, Cr null!
                const n10 = findAcc(res.groups, "10")
                assert.equal(n10.values.close_dt$.raw, "70", `${label} 10 collapsed close_dt`)
                assert.equal(n10.values.close_ct$.kind, "null", `${label} 10 collapsed close_ct`)

                // Grand Total (Overall) -> EXPANDED Dr = 1753000 + 4417666 + 454348.08 + 500 + 70 = 6625584.08
                //                          EXPANDED Cr = 275615.45 + 7313238.78 + 2554126.80 + 200 = 10143181.03
                assert.equal(res.overall.close_dt$.raw, "6625584.08", `${label} Overall expanded close_dt`)
                assert.equal(res.overall.close_ct$.raw, "10143181.03", `${label} Overall expanded close_ct`)
            }

            // Also verify default ОСВ netted parent balances (expandBalance: false on Active-Passive parents 60 & 62):
            // 60: 7,313,238.78 Cr - 4,417,666.00 Dr = 2,895,572.78 Cr
            // 62: 2,554,126.80 Cr - 454,348.08 Dr   = 2,099,778.72 Cr
            const nettedParents = {
                ...osvParents,
                "60": {...osvParents["60"], accountKind: 2, expandBalance: false},
                "62": {...osvParents["62"], accountKind: 2, expandBalance: false},
            }
            const netSpec = {...spec, groupLevels: [{fields: ["account$"], groupType: "hierarchy", hierarchyParents: nettedParents}]}
            const tsNet = mod.computeBalance$(netSpec)
            const pgNet = JSON.parse(runSkdSql(`SELECT a_skd_compute_balance_stream(${sqlLit(JSON.stringify(netSpec))}::jsonb)::text;`, {schema}))
            for (const [label, res] of [["TS-UNF-Net", tsNet], ["PG-UNF-Net", pgNet]]) {
                const n60Net = findAcc(res.groups, "60")
                assert.equal(n60Net.values.close_dt$.kind, "null", `${label} 60 netted close_dt`)
                assert.equal(n60Net.values.close_ct$.raw, "2895572.78", `${label} 60 netted close_ct matches the reference total`)
                const n62Net = findAcc(res.groups, "62")
                assert.equal(n62Net.values.close_dt$.kind, "null", `${label} 62 netted close_dt`)
                assert.equal(n62Net.values.close_ct$.raw, "2099778.72", `${label} 62 netted close_ct matches the reference total`)
            }

            // Also verify HierarchyOnly emits ONLY parent folders (60, 62, 68) and omits leaf-only accounts!
            const hoSpec = {...spec, groupLevels: [{fields: ["account$"], groupType: "hierarchy_only", hierarchyParents: osvParents}]}
            const tsHo = mod.computeBalance$(hoSpec)
            const pgHo = JSON.parse(runSkdSql(`SELECT a_skd_compute_balance_stream(${sqlLit(JSON.stringify(hoSpec))}::jsonb)::text;`, {schema}))
            assert.deepEqual(tsHo.groups.map(g => g.keys.account$.raw), ["60", "62", "68"])
            assert.deepEqual(pgHo.groups.map(g => g.keys.account$.raw), ["60", "62", "68"])
            assert.equal(pgHo.groups[0].values.close_dt$.raw, "4417666")
            assert.equal(pgHo.groups[0].values.close_ct$.raw, "7313238.78")
        })

        // -------------------------------------------------------------------
        // 4. SKB-13B & SKB-13C: CalculatedFields + Hierarchy / HierarchyOnly via RLS a_type_map
        // -------------------------------------------------------------------
        await check("SKB-13B & 13C TS & PG: CalculatedFields evaluated before filter/group/agg + Hierarchy/HierarchyOnly under RLS", () => {
            const rawSchema = {
                reportCode: "r_calc_hier",
                reportName: "Calculated & Hierarchy Demo",
                queryLanguage: "sql",
                queryText: "SELECT code$, warehouse_ref$, revenue$, cost$ FROM skd_sales",
                fields: [
                    fld("code$", {ordinal: 1}),
                    {...fld("warehouse_ref$", {scalarKind: "ref", ordinal: 2, role: {dimension: true}}), valueTypeHexId: "10069"},
                    fld("revenue$", {scalarKind: "decimal", ordinal: 3}),
                    fld("cost$", {scalarKind: "decimal", ordinal: 4}),
                ],
                calculatedFields: [
                    {dataPath: "margin$", title: "Margin", expression: "revenue$ - cost$", scalarKind: "decimal"},
                ],
                totalFields: [
                    {name: "revenue$", dataPath: "revenue$", expression: "Sum(revenue$)"},
                    {name: "margin$", dataPath: "margin$", expression: "Sum(margin$)"},
                ],
                variants: [
                    {
                        name: "Hierarchy",
                        settings: {
                            selection: ["warehouse_ref$", "revenue$", "margin$"],
                            groupFields: ["warehouse_ref$"],
                            groupTypes: {warehouse_ref$: "hierarchy"},
                            detailMode: "aggregated",
                            includeDetails: false,
                            resources: ["revenue$", "margin$"],
                            totalsPlacement: "begin",
                        },
                    },
                    {
                        name: "HierarchyOnlyFiltered",
                        settings: {
                            selection: ["warehouse_ref$", "margin$"],
                            groupFields: ["warehouse_ref$"],
                            groupTypes: {warehouse_ref$: "hierarchy_only"},
                            filter: [{kind: "cond", field: "margin$", op: "gt", value: d("50")}],
                            detailMode: "aggregated",
                            includeDetails: false,
                            resources: ["margin$"],
                            totalsPlacement: "begin",
                        },
                    },
                ],
            }
            const pub = mod.compileReportForPublication$(rawSchema, {reportCode: "r_calc_hier", reportName: "Calculated & Hierarchy Demo"})

            // TS execution check: calculated field margin$ + hierarchy
            const tsPlan = mod.compileSkdPlan$({
                reportCode: "r_calc_hier",
                fields: pub.public_fields,
                formulas: [{dataPath: "margin$", expression: "Sum(margin$)"}],
                default_settings: {
                    structure: [{
                        name: "WarehouseHier",
                        kind: "group",
                        groupFields: ["warehouse_ref$"],
                        groupType: "hierarchy",
                        totalsPlacement: "begin",
                    }],
                    filter: [{kind: "cond", field: "margin$", op: "gt", value: d("50")}],
                },
            })
            const tsExec = mod.executeSkdPlan$(tsPlan, [
                {code$: "S-1", warehouse_ref$: WH_A, revenue$: 200, cost$: 120}, // margin=80 (kept)
                {code$: "S-2", warehouse_ref$: WH_B, revenue$: 100, cost$: 90},  // margin=10 (filtered OUT by calculated field!)
                {code$: "S-3", warehouse_ref$: WH_A, revenue$: 300, cost$: 150}, // margin=150 (kept)
            ], {
                hierarchyParents: {
                    warehouse_ref$: {
                        [WH_ROOT]: {parent: null, title: "HQ Root", isFolder: true},
                        [WH_A]: {parent: WH_ROOT, title: "Alpha Warehouse"},
                        [WH_B]: {parent: WH_ROOT, title: "Beta Restricted"},
                    },
                },
            })
            const tsHeaders = tsExec.stream.filter(it => it.kind === "group_header")
            assert.equal(tsHeaders.length, 2) // HQ Root -> Alpha Warehouse (Beta filtered out by margin$ > 50!)
            assert.equal(tsHeaders[0].values.warehouse_ref$.raw, WH_ROOT)
            assert.equal(tsHeaders[0].values.margin$.raw, "230")
            assert.equal(tsHeaders[1].values.warehouse_ref$.raw, WH_A)
            assert.equal(tsHeaders[1].values.margin$.raw, "230")

            // PG execution check: auto-lookup hierarchy from skd_warehouse via a_type_map under RLS!
            runSkdSql(`
                INSERT INTO a_skd_report_map(
                    site, report_code, type_code, report_name, query_sql, public_fields,
                    parameters, fixed_settings, templates, template_defs, variants, default_settings, hidden_fields
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, 'r_calc_hier', 902, 'Calculated & Hierarchy Demo',
                    ${sqlLit(pub.query_sql)}, ${sqlLit(JSON.stringify(pub.public_fields))}::jsonb,
                    '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ${sqlLit(JSON.stringify(pub.variants))}::jsonb, '{}'::jsonb, '[]'::jsonb
                );
            `, {schema})

            // Variant 1 (Hierarchy): Admin sees HQ Root (margin 80+10+150=240) with children Alpha (230) & Beta (10)!
            const pgHier = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_calc_hier", variantName: "Hierarchy"})
            assert.equal(pgHier.ok, 1, `PG Hierarchy failed: ${JSON.stringify(pgHier)}`)
            const pgHeaders = pgHier.data.stream.filter(it => it.kind === "group_header")
            assert.equal(pgHeaders.length, 3)
            assert.equal(pgHeaders[0].values.warehouse_ref$.raw, WH_ROOT)
            assert.equal(pgHeaders[0].values.warehouse_ref$.presentation, "HQ Root")
            assert.equal(pgHeaders[0].values.margin$.raw, "240")
            assert.equal(pgHeaders[0].values.revenue$.raw, "600")
            assert.equal(pgHeaders[0].level, 1)
            assert.equal(pgHeaders[1].level, 2)
            assert.equal(pgHeaders[2].level, 2)

            // Variant 2 (HierarchyOnly + CalculatedField filter margin$ > 50):
            // Only HQ Root emitted (no leaf nodes), and S-2 (margin 10) filtered out -> HQ Root margin = 230!
            const pgHo = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_calc_hier", variantName: "HierarchyOnlyFiltered"})
            assert.equal(pgHo.ok, 1, `PG HierarchyOnly failed: ${JSON.stringify(pgHo)}`)
            const pgHoHeaders = pgHo.data.stream.filter(it => it.kind === "group_header")
            assert.equal(pgHoHeaders.length, 1)
            assert.equal(pgHoHeaders[0].values.warehouse_ref$.raw, WH_ROOT)
            assert.equal(pgHoHeaders[0].values.margin$.raw, "230")

            const rootOnly = callSkd(schema, USER_ADMIN, {
                action:"execute", reportCode:"r_calc_hier", variantName:"Hierarchy",
                userSettings:{groupFilters:[{groupField:"warehouse_ref$",field:"revenue$",op:"gt",value:d(550)}]},
            })
            assert.equal(rootOnly.ok, 1, JSON.stringify(rootOnly))
            assert.deepEqual(rootOnly.data.stream.filter(it => it.kind === "group_header")
                .map(it => it.values.warehouse_ref$.raw), [WH_ROOT])
            assert.equal(rootOnly.data.stream.find(it => it.kind === "total").values.revenue$.raw, "600")
        })

        await check("Hierarchy: keep direct rows, skip empty details and preserve depth under a subtree", () => {
            const hierarchyParents = {
                bucket: {root: {parent: null, isFolder: true}, leaf: {parent: "root"}},
                item: {all: {parent: null, isFolder: true}, A: {parent: "all"}, B: {parent: "all"}},
            }
            const variant = (name, groupFields, detailMode = "aggregated", groupTypes = {bucket: "hierarchy"}) => ({
                name,
                settings: {
                    selection: ["bucket", "item", "amount"], groupFields, detailMode, includeDetails: true,
                    resources: ["amount"], totalsPlacement: "end",
                    ...(groupFields.length ? {groupTypes, hierarchyParents} : {}),
                },
            })
            const pub = mod.compileReportForPublication$({
                queryLanguage: "sql", queryText: "SELECT bucket, item, amount FROM skd_direct_rows",
                fields: [fld("bucket"), fld("item", {ordinal: 2}), fld("amount", {ordinal: 3, scalarKind: "decimal"})],
                totalFields: [{name: "amount", dataPath: "amount", expression: "Sum(amount)"}],
                recordKeyFields: ["item"],
                variants: [
                    variant("Flat", []), variant("Tree", ["bucket"]),
                    variant("Folders", ["bucket"], "aggregated", {bucket: "hierarchy_only"}),
                    variant("Nested", ["bucket", "item"], "records", {bucket: "hierarchy", item: "hierarchy"}),
                    variant("Aggregated", ["bucket", "item"]), variant("Records", ["bucket", "item"], "records"),
                ],
            }, {reportCode: "r_direct", reportName: "Direct rows"})
            runSkdSql(`
                CREATE TABLE skd_direct_rows(bucket text, item text PRIMARY KEY, amount numeric);
                GRANT SELECT ON skd_direct_rows TO r1_runtime;
                INSERT INTO a_skd_report_map(site, report_code, type_code, report_name, query_sql, public_fields, variants)
                VALUES (${sqlLit(SITE)}, 'r_direct', 907, 'Direct rows', ${sqlLit(pub.query_sql)},
                        ${sqlLit(JSON.stringify(pub.public_fields))}, ${sqlLit(JSON.stringify(pub.variants))});
            `, {schema})
            const execute = variantName => {
                const reply = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_direct", variantName})
                assert.equal(reply.ok, 1, JSON.stringify(reply.msg))
                return reply.data
            }
            const levels = (stream, kind) => stream.filter(x => x.kind === kind).map(x => x.level)
            const details = stream => stream.filter(x => x.kind === "detail").map(x => [x.level, x.values.amount.raw])
            const total = stream => stream.find(x => x.kind === "total").values.amount.raw
            const checkActions = ({meta, stream, actionToken}) => {
                const count = runSkdSql(`SELECT count(*) FROM a_skd_result_action WHERE result_id = ${sqlLit(meta.resultId)}`, {schema})
                assert.ok(actionToken)
                const rowActions = stream.flatMap(row => Object.values(row.actions ?? {}).map(action => action.token))
                assert.equal(Number(count), new Set([actionToken, ...rowActions]).size)
            }

            const empty = execute("Flat")
            assert.equal(empty.meta.rowCount, 0)
            assert.deepEqual(details(empty.stream), [])
            assert.equal(total(empty.stream), null)
            checkActions(empty)

            runSkdSql("INSERT INTO skd_direct_rows VALUES ('leaf','A',5)", {schema})
            const tree = execute("Tree")
            assert.deepEqual(details(tree.stream), [[3, "5"]])
            checkActions(tree)
            assert.deepEqual(details(execute("Flat").stream), [[1, "5"]])
            assert.deepEqual(levels(execute("Folders").stream, "group_header"), [1])

            runSkdSql("INSERT INTO skd_direct_rows VALUES ('root','B',8)", {schema})
            assert.deepEqual(details(execute("Tree").stream), [[3, "5"], [2, "8"]])
            assert.deepEqual(details(execute("Folders").stream), [])
            const nested = execute("Nested").stream
            assert.deepEqual(levels(nested, "group_header"), [1, 2, 3, 4, 2, 3])
            assert.deepEqual(details(nested), [[5, "5"], [4, "8"]])
            for (const detailMode of ["aggregated", "records"]) {
                const pg = execute(detailMode === "records" ? "Records" : "Aggregated")
                const plan = mod.compileSkdPlan$({
                    reportCode: "r_direct", fields: pub.public_fields, recordKeyFields: ["item"],
                    formulas: [{dataPath: "amount", expression: "Sum(amount)"}],
                    default_settings: {detailMode, structure: [{
                        name: "Bucket", kind: "group", groupFields: ["bucket"], groupType: "hierarchy", totalsPlacement: "end",
                        children: [{
                            name: "Item", kind: "group", groupFields: ["item"], totalsPlacement: "end",
                            children: [{name: "Details", kind: "details", detailMode, selection: ["bucket", "item", "amount"]}],
                        }],
                    }]},
                })
                const ts = mod.executeSkdPlan$(plan, [
                    {bucket: "leaf", item: "A", amount: 5}, {bucket: "root", item: "B", amount: 8},
                ], {hierarchyParents})
                for (const [engine, {stream}] of Object.entries({pg, ts})) {
                    const context = `${engine} ${detailMode}`
                    for (const kind of ["group_open", "group_header"]) assert.deepEqual(levels(stream, kind), [1, 2, 3, 2], context)
                    for (const kind of ["group_footer", "group_close"]) assert.deepEqual(levels(stream, kind), [3, 2, 2, 1], context)
                    assert.deepEqual(details(stream), [[4, "5"], [3, "8"]], context)
                    assert.equal(total(stream), "13", context)
                }
            }
        })

        // -------------------------------------------------------------------
        // 5. SKB-13D: DataSetUnion (UNF ДвижениеТоваров), DataSetLinks (LEFT & INNER), DataSetObject
        // -------------------------------------------------------------------
        await check("SKB-13D TS & PG: DataSetUnion (UNF ДвижениеТоваров) + DataSetLinks (LEFT/INNER) + DataSetObject under RLS", () => {
            // Pure TS multi-dataset test
            const tsUnionLinked = mod.executeDataSetPlan$(
                [
                    {
                        kind: "union",
                        name: "Movements",
                        items: [
                            {kind: "query", name: "Receipts", queryText: "SELECT ..."},
                            {kind: "query", name: "Expenses", queryText: "SELECT ..."},
                        ],
                    },
                    {kind: "object", name: "PriceList", objectName: "ext_prices"},
                ],
                [
                    {
                        sourceDataSet: "Movements",
                        destinationDataSet: "PriceList",
                        sourceExpression: "item$",
                        destinationExpression: "item_code$",
                        required: false,
                    },
                ],
                {
                    queryRowsByName: {
                        Receipts: [{item$: "SKU-1", warehouse$: "Main", qty_in$: 50}, {item$: "SKU-2", warehouse$: "Main", qty_in$: 30}],
                        Expenses: [{item$: "SKU-1", warehouse$: "Main", qty_out$: 12}, {item$: "SKU-3", warehouse$: "Branch", qty_out$: 5}],
                    },
                    objectDataSets: {
                        ext_prices: [{item_code$: "SKU-1", unit_price$: 10}, {item_code$: "SKU-2", unit_price$: 25}],
                    },
                },
            )
            assert.equal(tsUnionLinked.length, 4)
            // Unmatched SKU-3 preserved on LEFT OUTER JOIN with unit_price$ = null; Receipts branch has qty_out$ = null!
            const sku3 = tsUnionLinked.find(r => r.item$.raw === "SKU-3")
            assert.equal(sku3.qty_in$.kind, "null")
            assert.equal(sku3.qty_out$.raw, "5")
            assert.equal(sku3.unit_price$.kind, "null")

            // INNER JOIN (required: true) drops unmatched SKU-3!
            const tsInner = mod.executeDataSetPlan$(
                [
                    {kind: "object", name: "Moves", objectName: "moves"},
                    {kind: "object", name: "Prices", objectName: "ext_prices"},
                ],
                [{sourceDataSet: "Moves", destinationDataSet: "Prices", sourceExpression: "item$", destinationExpression: "item_code$", required: true}],
                {
                    objectDataSets: {
                        moves: [{item$: "SKU-1", qty$: 10}, {item$: "SKU-3", qty$: 5}],
                        ext_prices: [{item_code$: "SKU-1", unit_price$: 10}],
                    },
                },
            )
            assert.equal(tsInner.length, 1)
            assert.equal(tsInner[0].item$.raw, "SKU-1")

            // PG live execution: DataSetUnion (skd_receipts + skd_expenses under RLS!) + DataSetLinks (LEFT & INNER) + DataSetObject!
            const pub = mod.compileReportForPublication$({
                reportCode: "r_multids",
                reportName: "UNF Stock Movements Union",
                queryLanguage: "sql",
                queryText: "SELECT 1",
                fields: [
                    fld("item$", {ordinal: 1, role: {dimension: true}}),
                    fld("warehouse$", {ordinal: 2}),
                    fld("qty_in$", {scalarKind: "decimal", ordinal: 3}),
                    fld("qty_out$", {scalarKind: "decimal", ordinal: 4}),
                    fld("unit_price$", {scalarKind: "decimal", ordinal: 5}),
                    fld("category$", {ordinal: 6}),
                ],
                totalFields: [
                    {name: "qty_in$", dataPath: "qty_in$", expression: "Sum(qty_in$)"},
                    {name: "qty_out$", dataPath: "qty_out$", expression: "Sum(qty_out$)"},
                ],
                variants: [
                    {
                        name: "UnionLeftLink",
                        settings: {
                            dataSets: [
                                {
                                    kind: "union",
                                    name: "Movements",
                                    items: [
                                        {kind: "query", name: "Receipts", queryText: "SELECT item$, warehouse$, qty_in$ FROM skd_receipts"},
                                        {kind: "query", name: "Expenses", queryText: "SELECT item$, warehouse$, qty_out$ FROM skd_expenses"},
                                    ],
                                },
                                {kind: "query", name: "Prices", queryText: "SELECT item_code$, unit_price$, category$ FROM skd_item_prices"},
                            ],
                            dataSetLinks: [{
                                sourceDataSet: "Movements",
                                destinationDataSet: "Prices",
                                sourceExpression: "item$",
                                destinationExpression: "item_code$",
                                required: false,
                            }],
                            selection: ["item$", "warehouse$", "qty_in$", "qty_out$", "unit_price$", "category$"],
                            resources: ["qty_in$", "qty_out$"],
                            detailMode: "records",
                        },
                    },
                    {
                        name: "ObjectInnerLink",
                        settings: {
                            dataSets: [
                                {kind: "object", name: "ExtMoves", objectName: "ext_moves"},
                                {kind: "query", name: "Prices", queryText: "SELECT item_code$, unit_price$, category$ FROM skd_item_prices"},
                            ],
                            dataSetLinks: [{
                                sourceDataSet: "ExtMoves",
                                destinationDataSet: "Prices",
                                sourceExpression: "item$",
                                destinationExpression: "item_code$",
                                required: true,
                                linkCondition: "category$ = 'Hardware'",
                            }],
                            selection: ["item$", "qty_in$", "unit_price$", "category$"],
                            resources: ["qty_in$"],
                            detailMode: "records",
                        },
                    },
                ],
            }, {reportCode: "r_multids", reportName: "UNF Stock Movements Union"})

            runSkdSql(`
                INSERT INTO a_skd_report_map(
                    site, report_code, type_code, report_name, query_sql, public_fields,
                    parameters, fixed_settings, templates, template_defs, variants, default_settings, hidden_fields
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, 'r_multids', 903, 'UNF Stock Movements Union',
                    ${sqlLit(pub.query_sql)}, ${sqlLit(JSON.stringify(pub.public_fields))}::jsonb,
                    '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ${sqlLit(JSON.stringify(pub.variants))}::jsonb, '{}'::jsonb, '[]'::jsonb
                );
            `, {schema})

            // Admin sees all 4 union rows (SKU-1 in 50, SKU-2 in 30, SKU-1 out 12, SKU-3 out 5) + LEFT JOIN prices
            const pgAdmin = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_multids", variantName: "UnionLeftLink"})
            assert.equal(pgAdmin.ok, 1, `PG UnionLeftLink failed: ${JSON.stringify(pgAdmin)}`)
            const adminDetails = pgAdmin.data.stream.filter(it => it.kind === "detail")
            assert.equal(adminDetails.length, 4)
            const adminTotal = pgAdmin.data.stream.find(it => it.kind === "total")
            assert.equal(adminTotal.values.qty_in$.raw, "80")
            assert.equal(adminTotal.values.qty_out$.raw, "17")
            const pgSku3 = adminDetails.find(r => r.values.item$.raw === "SKU-3")
            assert.equal(pgSku3.values.qty_in$.kind, "null")
            assert.equal(pgSku3.values.unit_price$.kind, "null")

            // USER_B under RLS: SKU-2 receipt (owned by Admin) is hidden -> only 3 union rows, qty_in = 50!
            const pgUserB = callSkd(schema, USER_B, {action: "execute", reportCode: "r_multids", variantName: "UnionLeftLink"})
            assert.equal(pgUserB.ok, 1)
            assert.equal(pgUserB.data.stream.filter(it => it.kind === "detail").length, 3)
            assert.equal(pgUserB.data.stream.find(it => it.kind === "total").values.qty_in$.raw, "50")

            // SKV-02: Unprivileged USER_B (and even Admin) MUST NOT be allowed to spoof DataSetObject via HTTP client payload!
            const spoofAttempt = callSkd(schema, USER_B, {
                action: "execute",
                reportCode: "r_multids",
                variantName: "ObjectInnerLink",
                objectDataSets: {
                    ext_moves: [{item$: "SKU-1", qty_in$: 999999}],
                },
            })
            assert.equal(spoofAttempt.ok, 0, "SKV-02: client-supplied objectDataSets must be rejected fail-closed by default")
            assert.match(spoofAttempt.er, /objectDataSets|on_compose_result/i)

            // Trusted server-side on_compose_result$ hook supplies DataSetObject rows cleanly (and client cannot override it!)
            runSkdSql(`
                CREATE OR REPLACE FUNCTION skd_hook_ext_moves(ctx a_ctx, in_req jsonb)
                RETURNS jsonb LANGUAGE sql STABLE AS $$
                    SELECT jsonb_build_object(
                        'standardProcessing', true,
                        'objectDataSets', jsonb_build_object(
                            'ext_moves', jsonb_build_array(
                                jsonb_build_object('item$', 'SKU-1', 'qty_in$', 7),
                                jsonb_build_object('item$', 'SKU-2', 'qty_in$', 9),
                                jsonb_build_object('item$', 'SKU-999', 'qty_in$', 11)
                            )
                        )
                    );
                $$;
                UPDATE a_skd_report_map
                   SET default_settings = default_settings || jsonb_build_object('onComposeResultHook', 'skd_hook_ext_moves')
                 WHERE report_code = 'r_multids';
            `, {schema})

            // DataSetObject from trusted server hook + INNER JOIN + linkCondition (category$ = 'Hardware'): only SKU-1 survives!
            const pgObj = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_multids",
                variantName: "ObjectInnerLink",
            })
            assert.equal(pgObj.ok, 1, `PG ObjectInnerLink via server hook failed: ${JSON.stringify(pgObj)}`)
            const objDetails = pgObj.data.stream.filter(it => it.kind === "detail")
            assert.equal(objDetails.length, 1)
            assert.equal(objDetails[0].values.item$.raw, "SKU-1")
            assert.equal(objDetails[0].values.qty_in$.raw, "7")
            assert.equal(objDetails[0].values.unit_price$.raw, "10")
            assert.equal(objDetails[0].values.category$.raw, "Hardware")

            // Even with server hook enabled, client-supplied objectDataSets is STILL rejected when not allowlisted!
            const spoofWithHook = callSkd(schema, USER_B, {
                action: "execute",
                reportCode: "r_multids",
                variantName: "ObjectInnerLink",
                objectDataSets: {ext_moves: [{item$: "SKU-1", qty_in$: 888888}]},
            })
            assert.equal(spoofWithHook.ok, 0, "SKV-02: client objectDataSets still refused even when server hook exists")
        })

        // -------------------------------------------------------------------
        // 6. SKB-08: Server-side Conditional Appearance on hidden & unselected dot-walk fields
        //    + zero hidden leakage + lazy md_template verification
        // -------------------------------------------------------------------
        await check("SKB-08 PG & OutputProcessor: Server-side Conditional Appearance on hidden & dot-walk fields without leaking hidden values", async () => {
            const pub = mod.compileReportForPublication$({
                reportCode: "r_skb08",
                reportName: "Server CA Security Test",
                queryLanguage: "sql",
                queryText: "SELECT code$, warehouse_ref$, account_type$, revenue$ FROM skd_sales",
                hiddenFields: ["account_type$"],
                fields: [
                    fld("code$", {ordinal: 1}),
                    {...fld("warehouse_ref$", {scalarKind: "ref", ordinal: 2}), valueTypeHexId: "10069"},
                    fld("account_type$", {ordinal: 3, isHiddenKey: true}),
                    fld("revenue$", {scalarKind: "decimal", ordinal: 4}),
                ],
                totalFields: [{name: "revenue$", dataPath: "revenue$", expression: "Sum(revenue$)"}],
                variants: [{
                    name: "Default",
                    settings: {
                        // Note: neither account_type$ (hidden) nor warehouse_ref$.parent$.description$ (dot-walk) is in selection!
                        selection: ["code$", "revenue$"],
                        order: [{field: "code$", dir: "asc"}],
                        resources: ["revenue$"],
                        detailMode: "records",
                        appearance: [
                            {
                                presentation: "Off-balance highlight (hidden field!)",
                                use: true,
                                fields: [],
                                filter: [{kind: "cond", field: "account_type$", op: "eq", value: s("off_balance")}],
                                style: {backColor: "#FEF3C7", italic: true},
                            },
                            {
                                presentation: "HQ Root dot-walk highlight",
                                use: true,
                                fields: ["revenue$"],
                                filter: [{kind: "cond", field: "warehouse_ref$.parent$.description$", op: "eq", value: s("HQ Root")}],
                                style: {bold: true, textColor: "#047857"},
                            },
                        ],
                    },
                }],
            }, {reportCode: "r_skb08", reportName: "Server CA Security Test"})

            runSkdSql(`
                INSERT INTO a_skd_report_map(
                    site, report_code, type_code, report_name, query_sql, public_fields,
                    parameters, fixed_settings, templates, template_defs, variants, default_settings, hidden_fields
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, 'r_skb08', 904, 'Server CA Security Test',
                    ${sqlLit(pub.query_sql)}, ${sqlLit(JSON.stringify(pub.public_fields))}::jsonb,
                    '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ${sqlLit(JSON.stringify(pub.variants))}::jsonb, '{}'::jsonb, ${sqlLit(JSON.stringify(pub.hidden_fields))}::jsonb
                );
            `, {schema})

            const res = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_skb08"})
            assert.equal(res.ok, 1, `PG SKB-08 failed: ${JSON.stringify(res)}`)

            // 1. ZERO leakage of hidden field account_type$ in plan, effectiveSettings.appearance, or stream values!
            const serializedPlan = JSON.stringify(res.data.plan)
            assert(!serializedPlan.includes("account_type$"), "Hidden field account_type$ MUST NOT leak into plan or effectiveSettings.appearance")
            const details = res.data.stream.filter(it => it.kind === "detail")
            assert.equal(details.length, 3)
            for (const row of details) {
                assert.equal("account_type$" in row.values, false, "Hidden field MUST NOT appear in stream row values")
                assert.equal(row.serverAppearance, true, "Stream row must carry serverAppearance=true")
            }

            // 2. S-2 has account_type$='off_balance' -> received row-wide '*' style (#FEF3C7, italic) AND dot-walk revenue$ bold/#047857!
            const s1 = details.find(r => r.values.code$.raw === "S-1")
            const s2 = details.find(r => r.values.code$.raw === "S-2")
            assert.equal(s1.appearance?.["*"], undefined, "S-1 (balance) must NOT get off_balance row highlight")
            assert.equal(s1.appearance?.revenue$?.textColor, "#047857", "S-1 dot-walk CA on unselected warehouse_ref$.parent$.description$ applied")
            assert.equal(s1.appearance?.revenue$?.bold, true)
            assert.equal(s2.appearance?.["*"]?.backColor, "#FEF3C7", "S-2 (off_balance hidden field!) got server-computed row backColor")
            assert.equal(s2.appearance?.["*"]?.italic, true)
            assert.equal(s2.appearance?.revenue$?.textColor, "#047857")

            // 3. Compose Spreadsheet DocumentJson -> styles applied to rendered cells!
            const doc = mod.composeSpreadsheetDocument$(res.data.plan, res.data.stream, {
                conditionalAppearance: res.data.plan.effectiveSettings.appearance,
            })
            const s2Row = doc.rows.find(r => r.cells.some(c => c.text === "S-2"))
            assert(s2Row, "S-2 rendered in spreadsheet")
            const s2CodeCell = s2Row.cells.find(c => c.text === "S-2")
            const s2RevCell = s2Row.cells.find(c => c.text === "100")
            const codeFmt = doc.formats[s2CodeCell.format]
            const revFmt = doc.formats[s2RevCell.format]
            assert.equal(codeFmt.back_color, "#FEF3C7")
            assert.equal(doc.fonts[codeFmt.font].italic, true)
            assert.equal(revFmt.back_color, "#FEF3C7")
            assert.equal(revFmt.text_color, "#047857")
            assert.equal(doc.fonts[revFmt.font].bold, true)
            assert.equal(doc.fonts[revFmt.font].italic, true)

            // 4. Verify lazy md_template loading invariant in app-manager.tsx (no sibling scan!)
            const appMgrSrc = readFileSync(path.join(ROOT, "src/platform/runtime/app-manager.tsx"), "utf8")
            assert(!appMgrSrc.includes("receiverSchemas$"), "app-manager.tsx must NOT scan sibling report schemas/templates")
            assert(appMgrSrc.includes("collectReportTemplates$(reportClass$)"))
            await checkReportTemplates()
        })

        // -------------------------------------------------------------------
        // 7. Wave 6 SKV-04 & SKV-07: Real TypeSer is_group$ + EmptyRef parent$,
        //    in_hierarchy / not_in_hierarchy / in_list_by_hierarchy (TS + PG RLS), rightField & paramName
        // -------------------------------------------------------------------
        await check("SKV-04 & SKV-07 TS & PG: real is_group$ + EmptyRef hierarchy (no phantom root) + true in_hierarchy/rightField/paramName", () => {
            const EMPTY_CAT = "00000000-0000-0000-0000-000000000070"
            const CAT_ROOT = "70000000-0000-0000-0000-000000000070"
            const CAT_SUB = "70000000-0000-0000-0000-000000010070"
            const CAT_ITEM1 = "70000000-0000-0000-0000-000000020070"
            const CAT_ITEM2 = "70000000-0000-0000-0000-000000030070"
            const CAT_OTHER = "70000000-0000-0000-0000-000000040070"

            runSkdSql(`
                CREATE TABLE skd_real_cat (
                    ref$ uuid PRIMARY KEY,
                    parent$ uuid NOT NULL,
                    description$ text NOT NULL,
                    is_group$ boolean NOT NULL DEFAULT false,
                    owner_user$ uuid
                );
                INSERT INTO skd_real_cat (ref$, parent$, description$, is_group$, owner_user$) VALUES
                    ('${CAT_ROOT}',  '${EMPTY_CAT}', 'Real Root Folder', true,  NULL),
                    ('${CAT_SUB}',   '${CAT_ROOT}',  'Sub Folder',       true,  NULL),
                    ('${CAT_ITEM1}', '${CAT_SUB}',   'Deep Item 1',      false, NULL),
                    ('${CAT_ITEM2}', '${CAT_ROOT}',  'Direct Item 2',    false, '${USER_ADMIN}'),
                    ('${CAT_OTHER}', '${EMPTY_CAT}', 'Outside Item',     false, NULL);

                ALTER TABLE skd_real_cat ENABLE ROW LEVEL SECURITY;
                ALTER TABLE skd_real_cat FORCE ROW LEVEL SECURITY;
                CREATE POLICY skd_real_cat_rls ON skd_real_cat FOR SELECT TO r1_runtime
                    USING (owner_user$ IS NULL OR owner_user$ = nullif(current_setting('r1.current_user_ref', true), '')::uuid);

                CREATE TABLE skd_real_facts (
                    code$ text PRIMARY KEY,
                    cat_ref$ uuid NOT NULL,
                    revenue$ numeric(15,2) NOT NULL,
                    cost$ numeric(15,2) NOT NULL
                );
                INSERT INTO skd_real_facts VALUES
                    ('F-1', '${CAT_ITEM1}', 300, 120),
                    ('F-2', '${CAT_ITEM2}', 100, 150),
                    ('F-3', '${CAT_OTHER}', 500, 100);

                INSERT INTO a_type_map (id, type_name, t_typ, typ) VALUES ('10070', 'skd_real_cat', 't', 'md_catalog');
                GRANT SELECT ON skd_real_cat, skd_real_facts TO r1_runtime;
            `, {schema})

            const pub = mod.compileReportForPublication$({
                reportCode: "r_skv04_07",
                reportName: "Real TypeSer Hierarchy & Filters",
                queryLanguage: "sql",
                queryText: "SELECT code$, cat_ref$, revenue$, cost$ FROM skd_real_facts",
                fields: [
                    fld("code$", {ordinal: 1}),
                    {...fld("cat_ref$", {scalarKind: "ref", ordinal: 2, role: {dimension: true}}), valueTypeHexId: "10070"},
                    fld("revenue$", {scalarKind: "decimal", ordinal: 3}),
                    fld("cost$", {scalarKind: "decimal", ordinal: 4}),
                ],
                parameters: [
                    {paramId: 1, name: "min_rev$", title: "Min Rev", scalarKind: "decimal", defaultValue: d("0")},
                ],
                totalFields: [{name: "revenue$", dataPath: "revenue$", expression: "Sum(revenue$)"}],
                variants: [
                    {
                        name: "RealHierarchy",
                        settings: {
                            selection: ["cat_ref$", "revenue$"],
                            groupFields: ["cat_ref$"],
                            groupTypes: {cat_ref$: "hierarchy"},
                            resources: ["revenue$"],
                            detailMode: "aggregated",
                            includeDetails: false,
                            totalsPlacement: "begin",
                        },
                    },
                    {
                        name: "RealHierarchyOnly",
                        settings: {
                            selection: ["cat_ref$", "revenue$"],
                            groupFields: ["cat_ref$"],
                            groupTypes: {cat_ref$: "hierarchy_only"},
                            resources: ["revenue$"],
                            detailMode: "aggregated",
                            includeDetails: false,
                            totalsPlacement: "begin",
                        },
                    },
                ],
            }, {reportCode: "r_skv04_07", reportName: "Real TypeSer Hierarchy & Filters"})

            runSkdSql(`
                INSERT INTO a_skd_report_map(
                    site, report_code, type_code, report_name, query_sql, public_fields,
                    parameters, fixed_settings, templates, template_defs, variants, default_settings, hidden_fields
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, 'r_skv04_07', 905, 'Real TypeSer Hierarchy & Filters',
                    ${sqlLit(pub.query_sql)}, ${sqlLit(JSON.stringify(pub.public_fields))}::jsonb,
                    ${sqlLit(JSON.stringify(pub.parameters))}::jsonb, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ${sqlLit(JSON.stringify(pub.variants))}::jsonb, '{}'::jsonb, '[]'::jsonb
                );
            `, {schema})

            // SKV-04: Level 1 must be Real Root Folder & Outside Item — ZERO phantom EmptyRef folder!
            const hRes = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_skv04_07", variantName: "RealHierarchy"})
            assert.equal(hRes.ok, 1, `SKV-04 execute failed: ${JSON.stringify(hRes)}`)
            const headers = hRes.data.stream.filter(it => it.kind === "group_header")
            assert(!headers.some(h => h.values.cat_ref$.raw === EMPTY_CAT), "SKV-04: EmptyRef parent$ must NEVER appear as a phantom root folder!")
            const lvl1 = headers.filter(h => h.level === 1).map(h => h.values.cat_ref$.raw)
            assert(lvl1.includes(CAT_ROOT), "SKV-04: Real Root Folder must sit at level 1")
            assert(lvl1.includes(CAT_OTHER), "SKV-04: Outside Item must sit at level 1")
            assert.equal(headers.find(h => h.values.cat_ref$.raw === CAT_ROOT).values.revenue$.raw, "400")

            // SKV-04: HierarchyOnly detects real is_group$=true folders (Real Root Folder + Sub Folder ONLY, no leaf items!)
            const hoRes = callSkd(schema, USER_ADMIN, {action: "execute", reportCode: "r_skv04_07", variantName: "RealHierarchyOnly"})
            assert.equal(hoRes.ok, 1)
            const hoKeys = hoRes.data.stream.filter(it => it.kind === "group_header").map(h => h.values.cat_ref$.raw)
            assert.deepEqual(hoKeys, [CAT_ROOT, CAT_SUB], "SKV-04: HierarchyOnly must emit only is_group$=true folders")

            // SKV-07 PG: True in_hierarchy(CAT_ROOT) finds 2-hop descendant F-1 (CAT_ITEM1 -> CAT_SUB -> CAT_ROOT) AND F-2 (CAT_ITEM2 -> CAT_ROOT)!
            const inH = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skv04_07",
                variantName: "RealHierarchy",
                userSettings: {
                    groupFields: [],
                    detailMode: "records",
                    includeDetails: true,
                    filter: [{kind: "cond", field: "cat_ref$", op: "in_hierarchy", value: {kind: "ref", raw: CAT_ROOT}}],
                },
            })
            assert.equal(inH.ok, 1, `SKV-07 in_hierarchy failed: ${JSON.stringify(inH)}`)
            const inHCodes = inH.data.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw).sort()
            assert.deepEqual(inHCodes, ["F-1", "F-2"], "SKV-07: in_hierarchy must include multi-level descendants")

            // SKV-07 PG RLS: Under USER_B, CAT_ITEM2 is hidden by skd_real_cat RLS -> in_hierarchy(CAT_ROOT) returns ONLY F-1!
            const inHUserB = callSkd(schema, USER_B, {
                action: "execute",
                reportCode: "r_skv04_07",
                variantName: "RealHierarchy",
                userSettings: {
                    groupFields: [],
                    detailMode: "records",
                    includeDetails: true,
                    filter: [{kind: "cond", field: "cat_ref$", op: "in_hierarchy", value: {kind: "ref", raw: CAT_ROOT}}],
                },
            })
            assert.equal(inHUserB.ok, 1)
            assert.deepEqual(inHUserB.data.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw), ["F-1"])

            // SKV-07 PG: not_in_hierarchy(CAT_ROOT) returns ONLY F-3!
            const notInH = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skv04_07",
                variantName: "RealHierarchy",
                userSettings: {
                    groupFields: [],
                    detailMode: "records",
                    includeDetails: true,
                    filter: [{kind: "cond", field: "cat_ref$", op: "not_in_hierarchy", value: {kind: "ref", raw: CAT_ROOT}}],
                },
            })
            assert.equal(notInH.ok, 1)
            assert.deepEqual(notInH.data.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw), ["F-3"])

            // SKV-07 PG: rightField (revenue$ > cost$) AND paramName (revenue$ >= &min_rev$)!
            const rfRes = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skv04_07",
                variantName: "RealHierarchy",
                parameters: {min_rev$: d("350")},
                userSettings: {
                    groupFields: [],
                    detailMode: "records",
                    includeDetails: true,
                    filter: [
                        {kind: "cond", field: "revenue$", op: "gt", rightField: "cost$"},
                        {kind: "cond", field: "revenue$", op: "ge", paramName: "min_rev$"},
                    ],
                },
            })
            assert.equal(rfRes.ok, 1, `SKV-07 rightField+paramName failed: ${JSON.stringify(rfRes)}`)
            assert.deepEqual(rfRes.data.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw), ["F-3"])

            // SKV-07 TS: in_hierarchy / not_in_hierarchy parity in executeSkdPlan$
            const tsPlan = mod.compileSkdPlan$({
                reportCode: "r_skv07_ts",
                fields: pub.public_fields,
                formulas: [{dataPath: "revenue$", expression: "Sum(revenue$)"}],
                default_settings: {
                    structure: [{name: "Details", kind: "details", detailMode: "records", selection: ["code$", "cat_ref$", "revenue$"]}],
                    filter: [{kind: "cond", field: "cat_ref$", op: "in_hierarchy", value: {kind: "ref", raw: CAT_ROOT}}],
                },
            })
            const tsRes = mod.executeSkdPlan$(tsPlan, [
                {code$: "F-1", cat_ref$: CAT_ITEM1, revenue$: 300, cost$: 120},
                {code$: "F-2", cat_ref$: CAT_ITEM2, revenue$: 100, cost$: 150},
                {code$: "F-3", cat_ref$: CAT_OTHER, revenue$: 500, cost$: 100},
            ], {
                hierarchyParents: {
                    cat_ref$: {
                        [CAT_ROOT]: {parent: null, isFolder: true},
                        [CAT_SUB]: {parent: CAT_ROOT, isFolder: true},
                        [CAT_ITEM1]: {parent: CAT_SUB, isFolder: false},
                        [CAT_ITEM2]: {parent: CAT_ROOT, isFolder: false},
                        [CAT_OTHER]: {parent: null, isFolder: false},
                    },
                },
            })
            assert.deepEqual(tsRes.stream.filter(it => it.kind === "detail").map(d => d.values.code$.raw).sort(), ["F-1", "F-2"])
        })

        // -------------------------------------------------------------------
        // 8. Wave 6 SKV-05 & SKV-08: Multi-Dataset dot-walk + drilldown + sourceDataSet +
        //    AST keys + fail-closed linkCondition + ID-only userSettingId + 10K-row O(N) PG benchmark!
        // -------------------------------------------------------------------
        await check("SKV-05 & SKV-08 TS & PG: DataSetUnion+dotwalk+drilldown, sourceDataSet, AST keys, fail-closed linkCondition, param:N ID & 10K O(N)", () => {
            // 8A. SKV-05 TS: sourceDataSet NOT at dataSets[0] + AST sourceExpression + compound linkCondition + fail-closed invalid condition
            const tsReordered = mod.executeDataSetPlan$(
                [
                    {kind: "object", name: "Prices", objectName: "prices"},
                    {kind: "object", name: "Moves", objectName: "moves"},
                ],
                [{
                    sourceDataSet: "Moves",
                    destinationDataSet: "Prices",
                    sourceExpression: "code_num$ * 10",
                    destinationExpression: "price_key$",
                    required: true,
                    linkCondition: "category$ = 'Hardware' AND unit_price$ >= 10",
                }],
                {
                    objectDataSets: {
                        prices: [
                            {price_key$: 10, unit_price$: 15, category$: "Hardware"},
                            {price_key$: 20, unit_price$: 5, category$: "Hardware"},
                            {price_key$: 30, unit_price$: 25, category$: "Software"},
                        ],
                        moves: [
                            {item$: "A", code_num$: 1, qty$: 4},
                            {item$: "B", code_num$: 2, qty$: 7},
                            {item$: "C", code_num$: 3, qty$: 9},
                        ],
                    },
                },
            )
            assert.equal(tsReordered.length, 1, "SKV-05 TS: sourceDataSet + AST key + compound linkCondition keeps only A")
            assert.equal(tsReordered[0].item$.raw, "A")
            assert.equal(tsReordered[0].unit_price$.raw, "15")

            assert.throws(
                () => mod.executeDataSetPlan$(
                    [{kind: "object", name: "A", objectName: "a"}, {kind: "object", name: "B", objectName: "b"}],
                    [{sourceDataSet: "A", destinationDataSet: "B", sourceExpression: "k$", destinationExpression: "k$", linkCondition: "GARBAGE SYNTAX ???"}],
                    {objectDataSets: {a: [{k$: 1}], b: [{k$: 1}]}},
                ),
                /Unsupported DataSetLink condition/i,
                "SKV-05 TS: malformed linkCondition MUST fail closed!",
            )

            // 8B. SKV-05 PG: DataSetUnion with warehouse_ref$ -> dot-walk (warehouse_ref$.parent$.description$) + drilldown + sourceDataSet + fail-closed linkCondition!
            runSkdSql(`
                CREATE TABLE skd_u_in  (item$ text, warehouse_ref$ uuid, qty_in$ numeric(15,2));
                CREATE TABLE skd_u_out (item$ text, warehouse_ref$ uuid, qty_out$ numeric(15,2));
                INSERT INTO skd_u_in  VALUES ('SKU-1', '${WH_A}', 50), ('SKU-2', '${WH_B}', 30);
                INSERT INTO skd_u_out VALUES ('SKU-1', '${WH_A}', 12);
                GRANT SELECT ON skd_u_in, skd_u_out TO r1_runtime;
            `, {schema})

            const pubUnionDot = mod.compileReportForPublication$({
                reportCode: "r_skv05_union_dot",
                reportName: "SKV-05 Multi-Dataset Dot-Walk & Drilldown",
                queryLanguage: "sql",
                queryText: "SELECT 1",
                fields: [
                    fld("item$", {ordinal: 1, role: {dimension: true}}),
                    {...fld("warehouse_ref$", {scalarKind: "ref", ordinal: 2, role: {dimension: true}}), valueTypeHexId: "10069"},
                    fld("qty_in$", {scalarKind: "decimal", ordinal: 3}),
                    fld("qty_out$", {scalarKind: "decimal", ordinal: 4}),
                    fld("unit_price$", {scalarKind: "decimal", ordinal: 5}),
                    fld("category$", {ordinal: 6}),
                ],
                totalFields: [
                    {name: "qty_in$", dataPath: "qty_in$", expression: "Sum(qty_in$)"},
                    {name: "qty_out$", dataPath: "qty_out$", expression: "Sum(qty_out$)"},
                ],
                variants: [
                    {
                        name: "UnionDotGrouped",
                        settings: {
                            // Prices placed FIRST to verify sourceDataSet: "Movements" is honored!
                            dataSets: [
                                {kind: "query", name: "Prices", queryText: "SELECT item_code$, unit_price$, category$ FROM skd_item_prices"},
                                {
                                    kind: "union",
                                    name: "Movements",
                                    items: [
                                        {kind: "query", name: "InBranch", queryText: "SELECT item$, warehouse_ref$, qty_in$ FROM skd_u_in"},
                                        {kind: "query", name: "OutBranch", queryText: "SELECT item$, warehouse_ref$, qty_out$ FROM skd_u_out"},
                                    ],
                                },
                            ],
                            dataSetLinks: [{
                                sourceDataSet: "Movements",
                                destinationDataSet: "Prices",
                                sourceExpression: "item$",
                                destinationExpression: "item_code$",
                                required: false,
                                linkCondition: "unit_price$ >= 10 AND category$ <> 'Obsolete'",
                            }],
                            selection: ["item$", "warehouse_ref$.parent$.description$", "qty_in$", "qty_out$", "unit_price$"],
                            groupFields: ["item$"],
                            resources: ["qty_in$", "qty_out$"],
                            detailMode: "aggregated",
                            includeDetails: false,
                        },
                    },
                    {
                        name: "BadLinkCond",
                        settings: {
                            dataSets: [
                                {kind: "query", name: "InBranch", queryText: "SELECT item$, qty_in$ FROM skd_u_in"},
                                {kind: "query", name: "Prices", queryText: "SELECT item_code$, unit_price$ FROM skd_item_prices"},
                            ],
                            dataSetLinks: [{
                                sourceDataSet: "InBranch",
                                destinationDataSet: "Prices",
                                sourceExpression: "item$",
                                destinationExpression: "item_code$",
                                linkCondition: "BROKEN ??? EXPRESSION",
                            }],
                            selection: ["item$", "qty_in$"],
                            resources: ["qty_in$"],
                            detailMode: "records",
                        },
                    },
                ],
            }, {reportCode: "r_skv05_union_dot", reportName: "SKV-05 Multi-Dataset Dot-Walk & Drilldown"})

            runSkdSql(`
                INSERT INTO a_skd_report_map(
                    site, report_code, type_code, report_name, query_sql, public_fields,
                    parameters, fixed_settings, templates, template_defs, variants, default_settings, hidden_fields
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, 'r_skv05_union_dot', 906, 'SKV-05 Multi-Dataset Dot-Walk & Drilldown',
                    ${sqlLit(pubUnionDot.query_sql)}, ${sqlLit(JSON.stringify(pubUnionDot.public_fields))}::jsonb,
                    '[]'::jsonb, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb,
                    ${sqlLit(JSON.stringify(pubUnionDot.variants))}::jsonb, '{}'::jsonb, '[]'::jsonb
                );
            `, {schema})

            // Execute grouped DataSetUnion with dot-walk under Admin
            const uDotRes = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skv05_union_dot",
                variantName: "UnionDotGrouped",
                windowId: "w_skv05_dot",
            })
            assert.equal(uDotRes.ok, 1, `SKV-05 DataSetUnion+dot-walk failed: ${JSON.stringify(uDotRes)}`)
            const sku1Grp = uDotRes.data.stream.find(it => it.kind === "group_header" && it.values.item$?.raw === "SKU-1")
            assert(sku1Grp, "SKV-05: SKU-1 group must exist")
            assert.equal(sku1Grp.values.qty_in$.raw, "50")
            assert.equal(sku1Grp.values.qty_out$.raw, "12")

            // Drilldown into SKU-1 group on DataSetUnion -> MUST return 2 union rows with dot-walk warehouse_ref$.parent$.description$ = 'HQ Root'!
            const drillTok = sku1Grp.actions._row.token
            const uDrill = callSkd(schema, USER_ADMIN, {
                action: "drilldown",
                actionToken: drillTok,
                windowId: "w_skv05_dot",
                childWindowId: "w_skv05_dot_child",
                drillMode: "details",
            })
            assert.equal(uDrill.ok, 1, `SKV-05 DataSetUnion drilldown failed: ${JSON.stringify(uDrill)}`)
            const drillDetails = uDrill.data.stream.filter(it => it.kind === "detail")
            assert.equal(drillDetails.length, 2, "SKV-05: SKU-1 drilldown must show both union rows (50 in, 12 out)")
            assert.equal(drillDetails[0].values["warehouse_ref$.parent$.description$"].raw, "HQ Root")

            // Fail-closed malformed linkCondition on PG
            const badLc = callSkd(schema, USER_ADMIN, {
                action: "execute",
                reportCode: "r_skv05_union_dot",
                variantName: "BadLinkCond",
            })
            assert.equal(badLc.ok, 0, "SKV-05 PG: malformed linkCondition MUST fail closed!")
            assert.match(badLc.er, /Unsupported DataSetLink condition/i)

            // 8C. SKV-08: Unified numeric ID-only fallback userSettingId ('param:1') across TS & PG (independent of param name!)
            const tsUidA = mod.extractUserSettingsItems$([{paramId: 1, name: "alpha$", scalarKind: "string"}], [], [])[0].userSettingId
            const tsUidB = mod.extractUserSettingsItems$([{paramId: 1, name: "renamed_minified$", scalarKind: "string"}], [], [])[0].userSettingId
            assert.equal(tsUidA, "param:1")
            assert.equal(tsUidB, "param:1", "SKV-08: fallback userSettingId MUST NOT depend on string param name")

            // 8D. SKV-08 + SKV-04 + SKV-05: 10,000-row O(N) PG benchmark (prepare_report_rows, execute_dataset_plan, resolve_hierarchy_parents)
            const benchJson = runSkdSql(`
                CREATE TABLE _b_hier (ref$ uuid PRIMARY KEY, parent$ uuid NOT NULL, description$ text, is_group$ boolean);
                INSERT INTO _b_hier
                SELECT ('80000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid,
                       CASE WHEN g <= 20 THEN '00000000-0000-0000-0000-000000000080'::uuid
                            ELSE ('80000000-0000-0000-0000-' || lpad(to_hex(((g - 1) % 20) + 1), 12, '0'))::uuid END,
                       'Node ' || g,
                       (g <= 20)
                  FROM generate_series(1, 200) g;
                INSERT INTO a_type_map (id, type_name, t_typ, typ) VALUES ('10080', '_b_hier', 't', 'md_catalog') ON CONFLICT DO NOTHING;

                CREATE TABLE _b_branch1 (k$ int, node$ uuid, qty$ numeric(15,2));
                CREATE TABLE _b_branch2 (k$ int, node$ uuid, qty2$ numeric(15,2));
                CREATE TABLE _b_lookup  (k$ int, price$ numeric(15,2));
                INSERT INTO _b_branch1 SELECT (g % 500) + 1, ('80000000-0000-0000-0000-' || lpad(to_hex(((g - 1) % 200) + 1), 12, '0'))::uuid, g::numeric FROM generate_series(1, 5000) g;
                INSERT INTO _b_branch2 SELECT (g % 500) + 1, ('80000000-0000-0000-0000-' || lpad(to_hex(((g - 1) % 200) + 1), 12, '0'))::uuid, g::numeric FROM generate_series(1, 5000) g;
                INSERT INTO _b_lookup  SELECT g, (g * 1.5)::numeric FROM generate_series(1, 500) g;
                GRANT SELECT ON _b_hier, _b_branch1, _b_branch2, _b_lookup TO r1_runtime;

                DO $bench$
                DECLARE
                    v_rep a_skd_report_map%ROWTYPE;
                    v_var jsonb;
                    t0 timestamptz;
                    t1 timestamptz;
                    t2 timestamptz;
                    t3 timestamptz;
                    v_ds_rows jsonb;
                    v_ds_ov boolean;
                    v_ds_err text;
                    v_filt jsonb;
                    v_hist jsonb;
                    v_cf jsonb;
                    v_hmap jsonb;
                BEGIN
                    v_rep.row_limit := 50000;
                    v_rep.public_fields := jsonb_build_array(
                        jsonb_build_object('field','k$','dataPath','k$','scalarKind','integer'),
                        jsonb_build_object('field','node$','dataPath','node$','scalarKind','ref','valueTypeHexId','10080'),
                        jsonb_build_object('field','qty$','dataPath','qty$','scalarKind','decimal'),
                        jsonb_build_object('field','qty2$','dataPath','qty2$','scalarKind','decimal'),
                        jsonb_build_object('field','price$','dataPath','price$','scalarKind','decimal')
                    );
                    v_rep.fixed_settings := '{}'::jsonb;
                    v_var := jsonb_build_object(
                        'dataSets', jsonb_build_array(
                            jsonb_build_object('kind','union','name','U','items',jsonb_build_array(
                                jsonb_build_object('kind','query','name','B1','compiledSql','SELECT k$, node$, qty$ FROM _b_branch1'),
                                jsonb_build_object('kind','query','name','B2','compiledSql','SELECT k$, node$, qty2$ FROM _b_branch2')
                            )),
                            jsonb_build_object('kind','query','name','L','compiledSql','SELECT k$, price$ FROM _b_lookup')
                        ),
                        'dataSetLinks', jsonb_build_array(
                            jsonb_build_object('sourceDataSet','U','destinationDataSet','L','sourceExpression','k$','destinationExpression','k$','required',false)
                        )
                    );

                    t0 := clock_timestamp();
                    SELECT out_rows, out_overflow, out_error INTO v_ds_rows, v_ds_ov, v_ds_err
                      FROM a_skd_execute_dataset_plan(v_var, v_rep, '{}'::jsonb, 50000, '{}'::jsonb);
                    t1 := clock_timestamp();
                    IF v_ds_err IS NOT NULL OR v_ds_ov THEN RAISE EXCEPTION 'bench ds failed: % ov=%', v_ds_err, v_ds_ov; END IF;

                    SELECT filtered, history, calendar_filters INTO v_filt, v_hist, v_cf
                      FROM a_skd_prepare_report_rows(
                          v_ds_rows, v_rep, '{}'::jsonb,
                          jsonb_build_array(jsonb_build_object('kind','cond','field','price$','op','gt','value',jsonb_build_object('kind','decimal','raw','10'))),
                          '{}'::jsonb
                      );
                    t2 := clock_timestamp();

                    v_hmap := a_skd_resolve_hierarchy_parents(ARRAY['10080']::text[], 'node$', v_filt, '{}'::jsonb, v_rep);
                    t3 := clock_timestamp();

                    CREATE TEMP TABLE _bench_out(j jsonb);
                    INSERT INTO _bench_out VALUES (jsonb_build_object(
                        'dsCount', jsonb_array_length(v_ds_rows),
                        'filtCount', jsonb_array_length(v_filt),
                        'hierCount', (SELECT count(*) FROM jsonb_object_keys(v_hmap)),
                        'datasetMs', round(extract(epoch from (t1 - t0)) * 1000),
                        'prepareMs', round(extract(epoch from (t2 - t1)) * 1000),
                        'hierMs', round(extract(epoch from (t3 - t2)) * 1000)
                    ));
                END $bench$;
                SELECT j::text FROM _bench_out;
            `, {schema})
            const bench = JSON.parse(benchJson)
            console.log(`    [10K PG Benchmark] ds=${bench.dsCount} rows (${bench.datasetMs}ms), prepare=${bench.filtCount} rows (${bench.prepareMs}ms), hier=${bench.hierCount} nodes (${bench.hierMs}ms)`)
            assert.equal(bench.dsCount, 10000)
            assert(bench.filtCount > 9000)
            assert.equal(bench.hierCount, 200)
            assert(bench.datasetMs < 5000, `SKV-05 10K dataset union+hash-join too slow: ${bench.datasetMs}ms`)
            assert(bench.prepareMs < 5000, `SKV-08 10K prepare_report_rows too slow: ${bench.prepareMs}ms`)
            assert(bench.hierMs < 2000, `SKV-04 10K resolve_hierarchy_parents too slow: ${bench.hierMs}ms`)

            // 8E. SKV2-03 + SKV2-04: Cyrillic linkCondition, arithmetic LHS, doubled '' quote, nested {kind:"null",raw:null}, and Cyrillic paramName
            const skv2ResJson = runSkdSql(`
                CREATE TABLE _skv2_src (id int, a int, b int, "Категория" text, note text, opt_val jsonb);
                CREATE TABLE _skv2_dst (id int, tag text);
                INSERT INTO _skv2_src VALUES
                    (1, 3, 4, 'А', 'O''Brien', '{"kind":"null","raw":null}'::jsonb),
                    (2, 1, 2, 'А', 'O''Brien', '{"kind":"null","raw":null}'::jsonb),
                    (3, 5, 5, 'Б', 'Other',   '{"kind":"null","raw":null}'::jsonb);
                INSERT INTO _skv2_dst VALUES (1, 'ok1'), (2, 'ok2'), (3, 'ok3');
                GRANT SELECT ON _skv2_src, _skv2_dst TO r1_runtime;

                DO $skv2$
                DECLARE
                    v_rep a_skd_report_map%ROWTYPE;
                    v_var jsonb;
                    v_rows jsonb;
                    v_ov boolean;
                    v_err text;
                    v_val_ok text;
                    v_val_bad text;
                    v_match_yes boolean;
                    v_match_no boolean;
                    v_pub jsonb;
                BEGIN
                    v_rep.row_limit := 1000;
                    v_rep.fixed_settings := '{}'::jsonb;
                    v_var := jsonb_build_object(
                        'dataSets', jsonb_build_array(
                            jsonb_build_object('kind','query','name','S','compiledSql','SELECT id, a, b, "Категория", note, opt_val FROM _skv2_src'),
                            jsonb_build_object('kind','query','name','D','compiledSql','SELECT id, tag FROM _skv2_dst')
                        ),
                        'dataSetLinks', jsonb_build_array(
                            jsonb_build_object(
                                'sourceDataSet', 'S',
                                'destinationDataSet', 'D',
                                'sourceExpression', 'id',
                                'destinationExpression', 'id',
                                'required', true,
                                'linkCondition', 'Категория = ''А'' AND a + b > 5 AND note = ''O''''Brien'''
                            )
                        )
                    );
                    SELECT out_rows, out_overflow, out_error INTO v_rows, v_ov, v_err
                      FROM a_skd_execute_dataset_plan(v_var, v_rep, '{}'::jsonb, 1000, '{}'::jsonb);
                    IF v_err IS NOT NULL OR v_ov THEN
                        RAISE EXCEPTION 'SKV2-03 execute_dataset_plan failed: % ov=%', v_err, v_ov;
                    END IF;

                    -- SKV2-04: Cyrillic paramName validation and evaluation
                    v_pub := jsonb_build_array(
                        jsonb_build_object('field','wh$','dataPath','wh$','scalarKind','string')
                    );
                    v_val_ok := a_skd_validate_filters(
                        jsonb_build_array(jsonb_build_object('kind','cond','field','wh$','op','eq','paramName','Склад','use',true)),
                        v_pub
                    );
                    v_val_bad := a_skd_validate_filters(
                        jsonb_build_array(jsonb_build_object('kind','cond','field','wh$','op','eq','paramName','Склад;DROP','use',true)),
                        v_pub
                    );
                    v_match_yes := a_skd_row_matches_filter_item(
                        jsonb_build_object('wh$', 'Основной'),
                        jsonb_build_object('kind','cond','field','wh$','op','eq','paramName','Склад','use',true),
                        jsonb_build_object('Склад', 'Основной')
                    );
                    v_match_no := a_skd_row_matches_filter_item(
                        jsonb_build_object('wh$', 'Резервный'),
                        jsonb_build_object('kind','cond','field','wh$','op','eq','paramName','Склад','use',true),
                        jsonb_build_object('Склад', 'Основной')
                    );

                    CREATE TEMP TABLE _skv2_out(j jsonb);
                    INSERT INTO _skv2_out VALUES (jsonb_build_object(
                        'rows', v_rows,
                        'cyrParamErr', v_val_ok,
                        'badParamErr', v_val_bad,
                        'matchYes', v_match_yes,
                        'matchNo', v_match_no
                    ));
                END $skv2$;
                SELECT j::text FROM _skv2_out;
            `, {schema})
            const skv2 = JSON.parse(skv2ResJson)
            assert.equal(skv2.rows.length, 1, `SKV2-03: Expected exactly 1 row matching Cyrillic + arithmetic + escaped quote linkCondition, got ${JSON.stringify(skv2.rows)}`)
            assert.equal(skv2.rows[0].id, 1)
            assert.equal(skv2.rows[0].tag, "ok1")
            assert.equal(skv2.rows[0].note, "O'Brien")
            assert.equal(skv2.rows[0].opt_val?.kind, "null")
            assert.equal("raw" in (skv2.rows[0].opt_val ?? {}), true, `SKV2-03: nested {kind:"null", raw:null} must keep "raw" key intact! Got: ${JSON.stringify(skv2.rows[0].opt_val)}`)
            assert.equal(skv2.rows[0].opt_val?.raw, null)
            assert.equal(skv2.cyrParamErr, null, `SKV2-04: Cyrillic paramName "Склад" must be accepted, got error: ${skv2.cyrParamErr}`)
            assert(typeof skv2.badParamErr === "string" && /Invalid filter parameter name/i.test(skv2.badParamErr), `SKV2-04: Injection paramName must be rejected: ${skv2.badParamErr}`)
            assert.equal(skv2.matchYes, true)
            assert.equal(skv2.matchNo, false)
        })

        console.log(`\nALL WAVE 5 CHECKS PASSED (${passed}/${passed})!`)
    } finally {
        runSkdSql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`)
        cleanup()
    }
}

await runTests()
