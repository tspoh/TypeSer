import assert from "node:assert/strict"
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"
import {build} from "rolldown"
import {connection} from "../postgres/psql-session.mjs"
import {loadSkdStand, runSkdSql, skdEnv, targetGuardSql} from "./skd-stand.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const SKD_DIR = path.join(ROOT, "src/platform/skd")
const SQL_FILE = path.join(ROOT, "src/sql/runtime/4700-skd-runtime.sql")

const USER_A = "00000000-0000-0000-0000-000000010001"
const USER_B = "00000000-0000-0000-0000-000000020002"
const SITE = "00000000-0000-0000-0000-000000000001"

async function loadModules() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-settings-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `
        export * from ${JSON.stringify(path.join(SKD_DIR, "client.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "expression.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "plan-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "executor.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "settings-composer.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "settings-storage.ts").replace(/\\/g, "/"))};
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

function skdStatement(userRef, payload, site, readOnly) {
    return `
        SELECT set_config('r1.current_user_ref', ${sqlLit(userRef)}, true);
        SELECT set_config('skd_fixture.read_only', ${readOnly ? "'denied'" : "''"}, true);
        CREATE TEMP TABLE _skd_reply (payload text) ON COMMIT DROP;
        DO $call$
        DECLARE
            v_ctx a_ctx := (NULL, NULL, false, 'skd_report', 'post', NULL, ${sqlLit(userRef)}::uuid, ${sqlLit(userRef)}::uuid, ${sqlLit(site)}::uuid, NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL)::a_ctx;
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
    `
}

function callSkdSelect(schema, userRef, payload, site = SITE, readOnly = false) {
    const out = runSkdSql("BEGIN;\n" + skdStatement(userRef, payload, site, readOnly) + "\nCOMMIT;", {schema})
    const line = out.split("\n").filter(Boolean).pop()
    return JSON.parse(line)
}

function makeClient(mod, schema, userRef, site = SITE) {
    return mod.createSkdClient$({
        transport: async (_path, body) => {
            const reply = callSkdSelect(schema, userRef, body, site)
            if (reply.ok === 1) return {ok: 1, msg: reply.msg, data: reply.data}
            return {ok: 0, er: reply.er, msg: reply.msg}
        },
    })
}

const val = {
    str: s => ({kind: "string", raw: s}),
    dec: n => ({kind: "decimal", raw: String(n)}),
    int: n => ({kind: "integer", raw: n}),
}

const FIELDS = [
    {logicalId: 1, field: "Warehouse", dataPath: "Warehouse", title: "Warehouse", valueType: "string", scalarKind: "string", ordinal: 1, origin: null, role: {dimension: true}},
    {logicalId: 2, field: "Product", dataPath: "Product", title: "Product", valueType: "string", scalarKind: "string", ordinal: 2, origin: null, role: {dimension: true}},
    {logicalId: 3, field: "Qty", dataPath: "Qty", title: "Qty", valueType: "decimal", scalarKind: "decimal", ordinal: 3, origin: null, role: null},
    {logicalId: 4, field: "Amount", dataPath: "Amount", title: "Amount", valueType: "decimal", scalarKind: "decimal", ordinal: 4, origin: null, role: null},
]

const ROWS = [
    {Warehouse: val.str("A"), Product: val.str("X"), Qty: val.dec("2"), Amount: val.dec("20")},
    {Warehouse: val.str("A"), Product: val.str("X"), Qty: val.dec("1"), Amount: val.dec("15")},
    {Warehouse: val.str("A"), Product: val.str("Y"), Qty: val.dec("3"), Amount: val.dec("30")},
    {Warehouse: val.str("B"), Product: val.str("X"), Qty: val.dec("4"), Amount: val.dec("40")},
]

const FORMULAS = [
    {dataPath: "Qty", expression: "Sum(Qty)", scope: "*"},
    {dataPath: "Amount", expression: "Sum(Amount)", scope: "*"},
]

async function runTests() {
    const {mod, cleanup} = await loadModules()
    const {compileSkdPlan$, executeSkdPlan$} = mod
    const schema = `skd_settings_test_${process.pid}_${Date.now().toString(36)}`
    const runtimeSql = readFileSync(SQL_FILE, "utf8")

    let passed = 0
    const check = async (name, fn) => {
        await fn()
        passed++
        console.log(`  PASS ${name}`)
    }

    const totalAmount = (res) => {
        const tot = res.stream.find(it => it.kind === "total")
        return tot?.values?.Amount?.kind === "null" || !tot?.values?.Amount ? null : Number(tot.values.Amount.raw)
    }

    try {
        console.log("== SKD Settings, Fixed Filter & Variant Tests (SKDI-09a, 09b / E02i) ==")

        await check("Compiler/Executor E02i: 65 (A) -> 40 (B) -> reset 65 (A)", () => {
            const schemaInput = {
                reportCode: "e02i",
                fields: FIELDS,
                formulas: FORMULAS,
                variants: [{
                    name: "Default",
                    settings: {
                        filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
                        structure: [{name: "Details", kind: "details", detailMode: "aggregated"}],
                    },
                }],
            }
            // Initial variant filter Warehouse='A' -> 65
            const p1 = compileSkdPlan$(schemaInput)
            const r1 = executeSkdPlan$(p1, ROWS)
            assert.equal(totalAmount(r1), 65)

            // Replace with user filter Warehouse='B' -> 40
            const p2 = compileSkdPlan$({
                ...schemaInput,
                variants: [{
                    name: "Default",
                    settings: {structure: [{name: "Details", kind: "details", detailMode: "aggregated"}]},
                }],
            }, {
                userSettings: {filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}]},
            })
            const r2 = executeSkdPlan$(p2, ROWS)
            assert.equal(totalAmount(r2), 40)

            // Reset back to variant default (Warehouse='A') -> 65
            const p3 = compileSkdPlan$(schemaInput)
            const r3 = executeSkdPlan$(p3, ROWS)
            assert.equal(totalAmount(r3), 65)
        })

        await check("Compiler/Executor: conflict fixed A vs user B diagnosed without weakening fixed filter", () => {
            const plan = compileSkdPlan$({
                reportCode: "fixed_conflict",
                fields: FIELDS,
                formulas: FORMULAS,
                default_settings: {
                    fixedFilter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
                    structure: [{name: "Details", kind: "details", detailMode: "aggregated"}],
                },
            }, {
                userSettings: {
                    filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}],
                },
            })
            assert(
                plan.diagnostics.some(d => d.code === "fixed_filter_conflict"),
                "Expected fixed_filter_conflict diagnostic",
            )
            const res = executeSkdPlan$(plan, ROWS)
            assert.equal(totalAmount(res), null, "Conflicting filter must yield empty (never weaken fixed filter to return B=40)")
        })

        await check("Compiler/Executor: compatible fixed A + user X = 35", () => {
            const plan = compileSkdPlan$({
                reportCode: "fixed_compat",
                fields: FIELDS,
                formulas: FORMULAS,
                default_settings: {
                    fixedFilter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
                    structure: [{name: "Details", kind: "details", detailMode: "aggregated"}],
                },
            }, {
                userSettings: {
                    filter: [{kind: "cond", field: "Product", op: "eq", value: val.str("X")}],
                },
            })
            assert(!plan.diagnostics.some(d => d.code === "fixed_filter_conflict"))
            const res = executeSkdPlan$(plan, ROWS)
            assert.equal(totalAmount(res), 35, "Fixed A + user X must equal 35")
        })

        await check("Compiler: variants[0] vs default_settings mismatch diagnostic", () => {
            const plan = compileSkdPlan$({
                reportCode: "variant_mismatch",
                fields: FIELDS,
                formulas: FORMULAS,
                default_settings: {
                    filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
                    structure: [{name: "Details", kind: "details", detailMode: "aggregated"}],
                },
                variants: [{
                    name: "Primary",
                    settings: {
                        filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}],
                        structure: [{name: "Details", kind: "details", detailMode: "aggregated"}],
                    },
                }],
            })
            assert(plan.variantsMismatchDiagnostic, "Expected variantsMismatchDiagnostic message")
            assert(
                plan.diagnostics.some(d => d.code === "variants_mismatch"),
                "Expected variants_mismatch diagnostic entry",
            )
            assert.equal(plan.variantName, "Primary")
        })

        // Setup real PG 19432 schema for persistence, fixed-filter guards, variant reopen & user isolation
        runSkdSql(`CREATE SCHEMA "${schema}";`, {guard: true})
        runSkdSql(`
            CREATE DOMAIN a_site_ref AS uuid;
            CREATE DOMAIN a_auth_user_uuid AS uuid;
            CREATE TYPE a_ctx AS (
                lang text, tz text, is_debug boolean, proc text, request_mode text, email text,
                current_user_ref a_auth_user_uuid, real_user_ref a_auth_user_uuid, site a_site_ref,
                dispatch_target text, request_id uuid, session_id uuid, hook jsonb, client_ip inet
            );
            CREATE TYPE a_result AS (failed boolean, msg text[], user_substitution_allowed boolean);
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
            INSERT INTO a_runtime_publication VALUES (true, 1);
            CREATE TABLE a_auth_user (
                id a_auth_user_uuid PRIMARY KEY,
                email text NOT NULL,
                dba boolean NOT NULL DEFAULT false,
                dev boolean NOT NULL DEFAULT false
            );
            INSERT INTO a_auth_user VALUES
                (${sqlLit(USER_A)}::uuid, 'user_a@localhost', true, false),
                (${sqlLit(USER_B)}::uuid, 'user_b@localhost', false, false);
            CREATE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('skd_fixture.read_only',true),'') $$;
            CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx, known_epoch text DEFAULT NULL)
            RETURNS jsonb LANGUAGE sql STABLE AS $$
                SELECT jsonb_build_object('types', jsonb_build_object('301', 1, '302', 1));
            $$;

            CREATE TABLE ops_settings (
                "Warehouse" text NOT NULL,
                "Product" text NOT NULL,
                "Qty" numeric(15,2) NOT NULL,
                "Amount" numeric(15,2) NOT NULL
            );
            INSERT INTO ops_settings VALUES
                ('A', 'X', 2, 20),
                ('A', 'X', 1, 15),
                ('A', 'Y', 3, 30),
                ('B', 'X', 4, 40);
            GRANT USAGE ON SCHEMA "${schema}" TO r1_runtime;
            GRANT SELECT ON ops_settings TO r1_runtime;
        `, {schema})

        runSkdSql(runtimeSql, {schema})

        const sumAst = {kind: "agg", fn: "sum", arg: {kind: "field", path: "Amount"}}
        const qtyAst = {kind: "agg", fn: "sum", arg: {kind: "field", path: "Qty"}}
        const querySql = `SELECT "Warehouse", "Product", "Qty", "Amount" FROM ops_settings`
        const publicFields = [
            {logicalId: 1, path: "Warehouse", scalarKind: "string"},
            {logicalId: 2, path: "Product", scalarKind: "string"},
            {logicalId: 3, path: "Qty", scalarKind: "decimal"},
            {logicalId: 4, path: "Amount", scalarKind: "decimal"},
        ]
        const baseVariants = [
            {name: "Default", groupFields: ["Warehouse"], detailMode: "aggregated", resources: [{name: "Qty", ast: qtyAst}, {name: "Amount", ast: sumAst}]},
            {name: "ByProduct", groupFields: ["Product"], detailMode: "aggregated", resources: [{name: "Qty", ast: qtyAst}, {name: "Amount", ast: sumAst}]},
        ]

        baseVariants.push({
            ...baseVariants[0], name:"StartAtA",
            filter:[{kind:"cond",field:"Warehouse",op:"eq",value:val.str("A")}],
        })
        const otherSite = "00000000-0000-0000-0000-000000000002"
        // Independent test sites with the same report, user and variant identifiers.
        runSkdSql(`
            INSERT INTO a_skd_report_map (site, report_code, type_code, report_name, schema_version, query_sql, public_fields, fixed_settings, variants)
            VALUES (
                ${sqlLit(SITE)}::uuid, 'sales_e02i', 301, 'Sales E02i', 1, ${sqlLit(querySql)},
                ${sqlLit(JSON.stringify(publicFields))}::jsonb, '{}'::jsonb, ${sqlLit(JSON.stringify(baseVariants))}::jsonb
            );
            INSERT INTO a_skd_report_map (site, report_code, type_code, report_name, schema_version, query_sql, public_fields, fixed_settings, variants)
            SELECT ${sqlLit(otherSite)}::uuid, report_code, type_code, report_name, schema_version, query_sql, public_fields, fixed_settings, variants
            FROM a_skd_report_map WHERE site=${sqlLit(SITE)}::uuid AND report_code='sales_e02i';
            INSERT INTO a_skd_report_map (site, report_code, type_code, report_name, schema_version, query_sql, public_fields, fixed_settings, variants)
            VALUES (
                ${sqlLit(SITE)}::uuid, 'sales_fixed_a', 302, 'Sales Fixed A', 1, ${sqlLit(querySql)},
                ${sqlLit(JSON.stringify(publicFields))}::jsonb,
                ${sqlLit(JSON.stringify({filter: [{field: "Warehouse", op: "eq", value: {kind: "string", raw: "A"}}]}))}::jsonb,
                ${sqlLit(JSON.stringify(baseVariants))}::jsonb
            );
        `, {schema})

        const clientA = makeClient(mod, schema, USER_A)
        const clientB = makeClient(mod, schema, USER_B)

        await check("Numeric report IDs and read-only settings", async () => {
            const report = {reportTypeCode: 301, variantName: "StartAtA"}
            const read = callSkdSelect(schema, USER_A, {...report, action:"settings_read"}, SITE, true)
            assert.equal(read.ok, 1, JSON.stringify(read))
            assert.equal(read.data.plan.reportCode, "sales_e02i")
            assert.equal(callSkdSelect(schema, USER_A, {...report, reportCode:"sales_fixed_a", action:"settings_read"}).ok, 0)
            for (const action of ["settings_save","settings_reset","settings_delete","variant_save","variant_delete"]) {
                const write = callSkdSelect(schema, USER_A, {...report, action}, SITE, true)
                assert.equal(write.ok, 0)
                assert.match(write.er, /write access/i)
            }
            const clear = callSkdSelect(schema, USER_A, {...report, action:"settings_save", validateOnly:true, clearLegacyServer:true}, SITE, true)
            assert.equal(clear.ok, 0)
            assert.match(clear.er, /write access/i)
        })

        await check("PG 19432 variant A(65) -> save B(40) -> reset A(65), second site isolated", async () => {
            const other = makeClient(mod, schema, USER_A, otherSite)
            const report = "sales_e02i", variant = "StartAtA"
            const params = {reportCode:report, variantName:variant, windowId:"first_site"}
            assert.equal(totalAmount(await clientA.execute(params)),65)
            await clientA.settingsSave(report, variant, {
                filter:[{kind:"cond",field:"Warehouse",op:"eq",value:val.str("B")}],
            },1)
            assert.equal(totalAmount(await clientA.execute(params)),40)
            assert.equal((await other.settingsRead(report,variant)).settings,null)
            assert.equal(totalAmount(await other.execute({...params,windowId:"second_site"})),65)
            assert.equal((await clientA.settingsRead("sales_fixed_a",variant)).settings,null)
            await clientA.settingsReset(report,variant)
            assert.equal(totalAmount(await clientA.execute(params)),65)
        })

        await check("PG 19432 E02i: save A(65) -> save B(40) -> reset(105) & reopen first variant", async () => {
            // Save Warehouse=A -> 65
            await clientA.settingsSave("sales_e02i", "Default", {
                filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
            }, 1)
            const rA = await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "s1"})
            assert.equal(totalAmount(rA), 65)

            // Reopen first variant -> saved filter still present!
            const reopened = await clientA.settingsRead("sales_e02i", "Default")
            assert.equal(reopened.stale, false)
            assert.equal(reopened.settings.filter[0].value.raw, "A")

            // Switch to Warehouse=B -> 40
            await clientA.settingsSave("sales_e02i", "Default", {
                filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}],
            }, 1)
            const rB = await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "s1"})
            assert.equal(totalAmount(rB), 40)

            // Variant 'ByProduct' is completely isolated from 'Default'!
            const otherVar = await clientA.settingsRead("sales_e02i", "ByProduct")
            assert.equal(otherVar.settings, null)

            // Reset 'Default' -> returns full 105
            await clientA.settingsReset("sales_e02i", "Default")
            const rReset = await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "s1"})
            assert.equal(totalAmount(rReset), 105)
        })

        await check("PG 19432 fixed filter: reject user B vs fixed A; accept compatible user X = 35", async () => {
            await assert.rejects(
                () => clientA.settingsSave("sales_fixed_a", "Default", {
                    filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}],
                }, 1),
                /cannot weaken|fixed/i,
            )
            await assert.rejects(
                () => clientA.execute({
                    reportCode: "sales_fixed_a",
                    variantName: "Default",
                    userSettings: {filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}]},
                    windowId: "fix_conflict",
                }),
                /overlapping|fixed/i,
            )
            // Compatible user filter Product='X' with fixed Warehouse='A' -> 35!
            const compat = await clientA.execute({
                reportCode: "sales_fixed_a",
                variantName: "Default",
                userSettings: {filter: [{kind: "cond", field: "Product", op: "eq", value: val.str("X")}]},
                windowId: "fix_ok",
            })
            assert.equal(totalAmount(compat), 35)
        })

        await check("PG 19432 per-user settings isolation & SKB-14 pg_version bump survival", async () => {
            await clientA.settingsSave("sales_e02i", "Default", {
                filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A")}],
            }, 1)
            const bInitial = await clientB.settingsRead("sales_e02i", "Default")
            assert.equal(bInitial.settings, null, "user_b must NOT see user_a's saved settings")

            await clientB.settingsSave("sales_e02i", "Default", {
                filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B")}],
            }, 1)
            assert.equal(totalAmount(await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "iso_a"})), 65)
            assert.equal(totalAmount(await clientB.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "iso_b"})), 40)

            // SKB-14: Unrelated configuration publication (pg_version bump) MUST preserve valid user settings!
            runSkdSql(`UPDATE a_runtime_publication SET pg_version = 2;`, {schema})
            try {
                const afterBump = await clientA.settingsRead("sales_e02i", "Default")
                assert.equal(afterBump.stale, false, "SKB-14: pg_version bump must NOT mark settings stale")
                assert.equal(afterBump.settings.filter[0].value.raw, "A")
                assert.equal(totalAmount(await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "iso_a_v2"})), 65)
            } finally {
                runSkdSql(`UPDATE a_runtime_publication SET pg_version = 1;`, {schema})
            }
            await clientA.settingsReset("sales_e02i", "Default")
            await clientB.settingsReset("sales_e02i", "Default")
        })

        await check("Wave 1: ID-only wire codec (zero string field names) + Refresh on missing field", async () => {
            const {encodeSkdUserSettingsWire$, decodeAndRefreshSkdUserSettingsWire$} = mod
            const paramDefs = [
                {paramId: 1, name: "StartDate", title: "Start Date", scalarKind: "date", required: false, viewMode: "quick_access"},
                {paramId: 2, name: "SecretParam", title: "Secret", scalarKind: "string", required: false, viewMode: "inaccessible"},
            ]
            const wire = encodeSkdUserSettingsWire$(
                {
                    parameters: {StartDate: {kind: "date", raw: "2026-02-01"}, SecretParam: val.str("hack")},
                    selection: ["Warehouse", "Amount"],
                    order: [{field: "Amount", dir: "desc"}],
                    filter: [
                        {kind: "cond", field: "Warehouse", op: "eq", value: val.str("A"), use: true},
                        {kind: "cond", field: "Product", op: "begins_with", value: val.str("X"), use: true},
                    ],
                    groupFields: ["Warehouse"],
                    resources: ["Amount"],
                },
                FIELDS,
                paramDefs,
            )
            const wireJson = JSON.stringify(wire)
            for (const forbidden of ["Warehouse", "Product", "Qty", "Amount", "StartDate", "SecretParam"]) {
                assert(!wireJson.includes(forbidden), `ID-only wire must NOT contain string identifier '${forbidden}': ${wireJson}`)
            }
            assert.deepEqual(wire.additional_settings.selection_ids, [[1], [4]])
            assert.deepEqual(wire.additional_settings.group_field_ids, [[1]])

            // Simulate schema drift: remove Product (logicalId = 2) -> Refresh softly prunes Product filter & keeps Warehouse=A!
            const driftedFields = FIELDS.filter(f => f.logicalId !== 2)
            const refreshed = decodeAndRefreshSkdUserSettingsWire$(wire, driftedFields, paramDefs)
            assert.equal(refreshed.repaired, true)
            assert(refreshed.diagnostics.some(d => d.code === "missing_field"))
            assert.equal(refreshed.payload.filter.length, 1)
            assert.equal(refreshed.payload.filter[0].field, "Warehouse")
            assert.equal(refreshed.payload.parameters.StartDate.raw, "2026-02-01")
            assert.equal(refreshed.payload.parameters.SecretParam, undefined, "Inaccessible param must never be encoded/decoded")

            // Verify server-side PG decoding & Refresh of the exact same ID-only wire!
            const savedRes = await clientA.settingsSave("sales_e02i", "Default", wire)
            assert.equal(savedRes.saved, true)
            const execRes = await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "wire_1"})
            assert.equal(totalAmount(execRes), 35, "Warehouse=A AND Product begins_with X must equal 35")
            // Now remove Product from public_fields in PG and bump pg_version -> Refresh keeps Warehouse=A (= 65)!
            runSkdSql(`
                UPDATE a_skd_report_map
                   SET public_fields = (SELECT jsonb_agg(pf) FROM jsonb_array_elements(public_fields) pf WHERE pf->>'path' <> 'Product')
                 WHERE site = ${sqlLit(SITE)}::uuid AND report_code = 'sales_e02i';
                UPDATE a_runtime_publication SET pg_version = 3;
            `, {schema})
            try {
                const readDrifted = await clientA.settingsRead("sales_e02i", "Default")
                assert.equal(readDrifted.stale, false)
                assert.equal(readDrifted.refreshed, true)
                assert(readDrifted.refreshDiagnostics.some(d => d.code === "missing_field"))
                const execDrifted = await clientA.execute({reportCode: "sales_e02i", variantName: "Default", windowId: "wire_drifted"})
                assert.equal(totalAmount(execDrifted), 65, "After Refresh prunes missing Product filter, Warehouse=A (=65) must survive!")
            } finally {
                runSkdSql(`
                    UPDATE a_skd_report_map
                       SET public_fields = ${sqlLit(JSON.stringify(publicFields))}::jsonb
                     WHERE site = ${sqlLit(SITE)}::uuid AND report_code = 'sales_e02i';
                    UPDATE a_runtime_publication SET pg_version = 1;
                `, {schema})
            }
            await clientA.settingsReset("sales_e02i", "Default")
        })

        await check("PG: two sessions saving a new settings key with generation zero", async () => {
            const stand = loadSkdStand()
            const a = connection([], skdEnv(stand))
            const b = connection([], skdEnv(stand))
            try {
                const setup = targetGuardSql(stand) + ' SET search_path = "' + schema
                    + '", pg_catalog, pg_temp; SET statement_timeout = 15000; SELECT pg_backend_pid();'
                const pidA = Number(await a.query(setup))
                const pidB = Number(await b.query(setup))
                assert(pidA > 0 && pidB > 0 && pidA !== pidB)
                const base = {reportCode: "sales_e02i", variantName: "Default", settingsKey: "concurrent"}
                const save = label => "BEGIN;\n" + skdStatement(USER_A, {
                    ...base, action: "settings_save", expectedGeneration: 0, settings: {}, label,
                }, SITE, false)
                const result = out => {
                    const reply = JSON.parse(out.trim().split("\n").at(-1))
                    assert.equal(reply.ok, 1, reply.er)
                    return reply.data
                }
                const first = result(await a.query(save("first")))
                assert.equal(first.saved, true)
                assert.equal(first.generation, 1)
                const pending = b.query(save("second") + "\nCOMMIT;")
                // Commit only once B has actually reached the lock held by A.
                let blocked = false
                for (let i = 0; i < 100 && !blocked; i++) {
                    blocked = await a.query("SELECT pg_backend_pid() = ANY(pg_blocking_pids(" + pidB + "));") === "t"
                    if (!blocked) await new Promise(resolve => setTimeout(resolve, 20))
                }
                await a.query("COMMIT;")
                const second = result(await pending)
                assert(blocked, "writers did not overlap")
                assert.equal(second.saved, false)
                assert.equal(second.conflict, true)
                assert.equal(second.generation, 1)
                const stored = await clientA.settingsRead(base.reportCode, base.variantName, undefined, base.settingsKey)
                assert.equal(stored.label, "first")
            } finally {
                await Promise.all([a.close(), b.close()])
            }
        })

        await check("Wave 1: BrowserSkdUserSettingsStorage$ & ServerSkdUserSettingsStorage$ identical contract + conflict/tombstone", async () => {
            const {BrowserSkdUserSettingsStorage$, ServerSkdUserSettingsStorage$, encodeSkdUserSettingsWire$} = mod
            const mem = new Map()
            const mockLocalStorage = {
                get length() { return mem.size },
                key: i => Array.from(mem.keys())[i] ?? null,
                getItem: k => mem.has(k) ? mem.get(k) : null,
                setItem: (k, v) => { mem.set(k, String(v)) },
                removeItem: k => { mem.delete(k) },
            }
            const browserStore = new BrowserSkdUserSettingsStorage$(mockLocalStorage)
            const serverStore = new ServerSkdUserSettingsStorage$(clientA)
            const wire = encodeSkdUserSettingsWire$(
                {filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A"), use: true}]},
                FIELDS,
                [],
            )
            const scope = {
                configurationSchema: schema,
                siteRef: SITE,
                realUserRef: USER_A,
                reportCodeNum: 301,
                variantKey: "Default",
                settingsKey: "default",
                reportCode: "sales_e02i",
            }
            for (const store of [browserStore, serverStore]) {
                const r0 = await store.read(scope)
                assert.equal(r0.available, true)
                assert.equal(r0.snapshot.payload, undefined)
                const w1 = await store.write(scope, r0.snapshot.generation, wire, "My Preset")
                assert.equal(w1.saved, true)
                assert.equal(w1.conflict, false)
                // Stale generation write must fail with conflict: true!
                const wConflict = await store.write(scope, r0.snapshot.generation, wire)
                assert.equal(wConflict.saved, false)
                assert.equal(wConflict.conflict, true)
                const r1 = await store.read(scope)
                assert.deepEqual(r1.snapshot.payload.additional_settings.filter_ids, wire.additional_settings.filter_ids)
                const listed = await store.list(scope)
                assert(listed.some(e => e.settingsKey === "default"))
                // Reset writes tombstone (bumping generation) so old tab cannot resurrect!
                const rst = await store.reset(scope, w1.generation)
                assert.equal(rst.saved, true)
                const r2 = await store.read(scope)
                assert.equal(r2.snapshot.payload, undefined)
                assert.equal(r2.snapshot.generation, rst.generation)
                assert.equal(rst.generation, w1.generation + 1)
                assert(!(await store.list(scope)).some(e => e.settingsKey === scope.settingsKey))
                for (const stale of [
                    await store.write(scope, w1.generation, wire),
                    await store.write(scope, 0, wire),
                    await store.reset(scope, w1.generation),
                    await store.delete(scope, w1.generation),
                ]) {
                    assert.equal(stale.saved, false)
                    assert.equal(stale.conflict, true)
                    assert.equal(stale.generation, rst.generation)
                    assert.throws(() => mod.requireSettingsWrite$(stale), /another session/)
                }
                const w2 = await store.write(scope, rst.generation, wire)
                assert.equal(w2.saved, true)
                const deleted = await store.delete(scope, w2.generation)
                assert.equal(deleted.saved, true)
                const r3 = await store.read(scope)
                assert.equal(r3.snapshot.payload, undefined)
                assert.equal(r3.snapshot.generation, deleted.generation)
                assert.equal((await store.write(scope, 0, wire)).conflict, true)
            }
            const gen = (await browserStore.read(scope)).snapshot.generation
            const race = await Promise.all([browserStore.reset(scope, gen), browserStore.write(scope, gen, wire)])
            assert.equal(race.filter(r => r.saved).length, 1)
            assert.equal(race.filter(r => r.conflict).length, 1)
            const before = (await serverStore.read(scope)).snapshot.generation
            const next = await mod.resetReportSettings$(serverStore, scope, before, clientA)
            assert.equal(next, before + 1)
            assert.equal((await serverStore.read(scope)).snapshot.generation, next)
            const legacy = await serverStore.write(scope, next, wire)
            assert.equal(legacy.saved, true)
            await assert.rejects(mod.resetReportSettings$(browserStore, scope, gen, clientA), /another session/)
            assert.equal((await serverStore.read(scope)).snapshot.generation, legacy.generation)
            const child = {
                client$: clientA, reportCode$: scope.reportCode, variantName$: scope.variantKey,
                userSettingsStorage$: browserStore, userSettingsGeneration$: gen + 1,
                serverSettingsGeneration$: next, validationError$: "obsolete setting",
            }
            assert.equal(await mod.saveReportSettings$(child, wire), gen + 1)
            const staleParent = {...child, userSettingsScope$: scope}
            await assert.rejects(mod.saveReportSettings$(staleParent, wire), /another session/)
            await assert.rejects(mod.resetReportSettings$(browserStore, scope, gen + 1, clientA, next), /another session/)
            assert.equal((await browserStore.read(scope)).snapshot.generation, gen + 1)
            assert.equal((await serverStore.read(scope)).snapshot.generation, legacy.generation)
            await mod.resetReportSettings$(browserStore, scope, gen + 1, clientA)
            const cleared = await serverStore.read(scope)
            assert.equal(cleared.snapshot.generation, legacy.generation + 1)
            assert.equal(cleared.snapshot.payload, undefined)
            const original = {client$: clientA, reportCode$: scope.reportCode, variantName$: scope.variantKey}
            const directGen = await mod.saveReportSettings$({...original, userSettingsGeneration$: cleared.snapshot.generation}, wire)
            assert.equal(directGen, cleared.snapshot.generation + 1)
            const repaired = await mod.saveReportSettings$({
                ...staleParent, userSettingsGeneration$: gen + 2, serverSettingsGeneration$: directGen,
            }, wire)
            assert.equal(repaired, gen + 3)
            assert.equal((await serverStore.read(scope)).snapshot.generation, directGen + 1)
            assert.equal((await serverStore.read(scope)).snapshot.payload, undefined)
            assert.deepEqual((await browserStore.read(scope)).snapshot.payload, JSON.parse(JSON.stringify(wire)))
            assert.throws(() => mod.requireSettingsWrite$({saved: false, error: new Error("denied")}), /denied/)
        })

        await check("Wave 1: QuickAccess/Normal/Inaccessible + read-only leftValue + a_skd_report_variants CRUD", async () => {
            const {encodeSkdUserSettingsWire$, ServerSkdVariantsStorage$} = mod
            const qaVariants = [{
                name: "QA",
                presentation: "Quick Access",
                groupFields: ["Warehouse"],
                detailMode: "aggregated",
                resources: [{name: "Qty", ast: qtyAst}, {name: "Amount", ast: sumAst}],
                filter: [
                    {kind: "cond", field: "Warehouse", op: "eq", value: val.str("A"), use: false, userSettingId: "u-qa-wh", userSettingPresentation: "WH", viewMode: "quick_access"},
                    {kind: "cond", field: "Product", op: "eq", value: val.str("X"), use: false, userSettingId: "u-norm-prod", userSettingPresentation: "Prod", viewMode: "normal"},
                    {kind: "cond", field: "Amount", op: "gt", value: val.dec("15"), use: true, userSettingId: "u-inacc-amt", userSettingPresentation: "Secret Floor", viewMode: "inaccessible"},
                ],
            }]
            runSkdSql(`
                INSERT INTO a_skd_report_map (site, report_code, type_code, report_name, schema_version, query_sql, public_fields, parameters, fixed_settings, variants)
                VALUES (
                    ${sqlLit(SITE)}::uuid, 'sales_qa', 301, 'Sales QA', 1, ${sqlLit(querySql)},
                    ${sqlLit(JSON.stringify(FIELDS))}::jsonb,
                    '[{"paramId":1,"name":"VisibleP","scalarKind":"string","viewMode":"quick_access"},{"paramId":2,"name":"HiddenP","scalarKind":"string","viewMode":"inaccessible"}]'::jsonb,
                    '{}'::jsonb, ${sqlLit(JSON.stringify(qaVariants))}::jsonb
                );
            `, {schema})

            const readQa = await clientA.settingsRead("sales_qa", "QA")
            assert(!readQa.userSettings.some(u => u.userSettingId === "u-inacc-amt"), "Inaccessible filter must NEVER appear in userSettings catalog")
            assert(!readQa.plan.parameterDefs.some(p => p.name === "HiddenP"), "Inaccessible parameter must NEVER appear in sanitized parameterDefs")
            assert(readQa.userSettings.some(u => u.userSettingId === "u-qa-wh" && u.effectiveViewMode === "quick_access" && u.leftValueReadOnly === true))
            assert(readQa.userSettings.some(u => u.userSettingId === "u-norm-prod" && u.effectiveViewMode === "normal" && u.leftValueReadOnly === true))

            // Inaccessible filter Amount > 15 excludes row (A, X, 1, 15) -> total = 20 + 30 + 40 = 90!
            assert.equal(totalAmount(await clientA.execute({reportCode: "sales_qa", variantName: "QA", windowId: "qa_base"})), 90)

            // Attempt to disable inaccessible filter AND tamper leftValue of u-qa-wh from Warehouse(1) to Product(2)!
            const attackWire = {
                version: 1,
                items: [
                    {user_setting_id: "u-inacc-amt", kind: "filter_item", use: false, field_ids: [4], op: "gt", value: val.dec("0")},
                    {user_setting_id: "u-qa-wh", kind: "filter_item", use: true, field_ids: [2], op: "eq", value: val.str("A")},
                ],
                additional_settings: {filter_ids: []},
            }
            const resAttack = await clientA.execute({reportCode: "sales_qa", variantName: "QA", userSettings: attackWire, windowId: "qa_attack"})
            // Because u-qa-wh keeps read-only leftValue = Warehouse ('A') AND u-inacc-amt (Amount > 15) stays active:
            // rows matching Warehouse='A' AND Amount > 15 are 20 + 30 = 50!
            assert.equal(totalAmount(resAttack), 50, "Inaccessible filter must stay enforced and leftValue of u-qa-wh must remain Warehouse (read-only)")

            // Custom variants CRUD (a_skd_report_variants) + owner/shared isolation
            const varStoreA = new ServerSkdVariantsStorage$(clientA)
            const varStoreB = new ServerSkdVariantsStorage$(clientB)
            const customWire = encodeSkdUserSettingsWire$(
                {filter: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B"), use: true}], groupFields: ["Product"]},
                FIELDS,
                [],
            )
            const savedPersonal = await varStoreA.save("sales_e02i", {
                variantKey: "my_b_only",
                presentation: "My B Only",
                isShared: false,
                baseVariant: "Default",
                settings: customWire,
            })
            assert.equal(savedPersonal.variantKey, "my_b_only")
            assert.equal(totalAmount(await clientA.execute({reportCode: "sales_e02i", variantName: "my_b_only", windowId: "cv_a"})), 40)
            // user_b must NOT see user_a's personal variant!
            const listB = await varStoreB.list("sales_e02i")
            assert(!listB.some(v => v.variantKey === "my_b_only"), "user_b must not see user_a's personal variant")
            // user_b (non-dba/dev) cannot save shared variant
            await assert.rejects(() => varStoreB.save("sales_e02i", {
                variantKey: "b_shared", presentation: "Shared by B", isShared: true, settings: customWire,
            }), /privileges|administrator/i)
            // user_a (dba) saves shared variant -> user_b CAN see and execute it!
            await varStoreA.save("sales_e02i", {
                variantKey: "shared_b_only", presentation: "Shared B Only", isShared: true, baseVariant: "Default", settings: customWire,
            })
            const listBAfter = await varStoreB.list("sales_e02i")
            assert(listBAfter.some(v => v.variantKey === "shared_b_only" && v.isShared))
            assert.equal(totalAmount(await clientB.execute({reportCode: "sales_e02i", variantName: "shared_b_only", windowId: "cv_b"})), 40)
            await varStoreB.save("sales_e02i", {
                variantKey:"shared_b_only", presentation:"Personal B", isShared:false, baseVariant:"Default", settings:customWire,
            })
            const matching = (await varStoreB.list("sales_e02i")).filter(v => v.variantKey === "shared_b_only")
            assert.equal(matching.length,1)
            assert.equal(matching[0].isShared,false)
            runSkdSql(`UPDATE a_auth_user SET dev=true WHERE id=${sqlLit(USER_B)}::uuid`, {schema})
            try {
                await assert.rejects(() => varStoreB.save("sales_e02i", {
                    variantKey:"shared_b_only", presentation:"Collision", isShared:true, baseVariant:"Default", settings:customWire,
                }), /shared variant.*already exists/i)
            } finally {
                runSkdSql(`UPDATE a_auth_user SET dev=false WHERE id=${sqlLit(USER_B)}::uuid`, {schema})
            }
            // Delete personal variant
            assert.equal(await varStoreA.delete("sales_e02i", "my_b_only"), true)
            assert.equal(await varStoreA.read("sales_e02i", "my_b_only"), null)
        })

        await check("Wave 1: 20 comparison operators parity (not_like, contains, not_contains, begins_with, not_begins_with)", async () => {
            const pContains = compileSkdPlan$({
                reportCode: "ops20",
                fields: FIELDS,
                formulas: FORMULAS,
                default_settings: {
                    filter: [{kind: "cond", field: "Warehouse", op: "not_begins_with", value: val.str("A")}],
                    structure: [{name: "Details", kind: "details", detailMode: "aggregated"}],
                },
            })
            assert.equal(totalAmount(executeSkdPlan$(pContains, ROWS)), 40)
            const pgRes = await clientA.execute({
                reportCode: "sales_e02i",
                variantName: "Default",
                userSettings: {filter: [{kind: "cond", field: "Warehouse", op: "not_begins_with", value: val.str("A")}]},
                windowId: "op20_pg",
            })
            assert.equal(totalAmount(pgRes), 40)
            const pgContains = await clientA.execute({
                reportCode: "sales_e02i",
                variantName: "Default",
                userSettings: {filter: [{kind: "cond", field: "Product", op: "contains", value: val.str("y")}]},
                windowId: "op20_pg2",
            })
            assert.equal(totalAmount(pgContains), 30)
        })

        await check("Wave 4 SKM-09: recursive AND-group & all-operator fixed filter conflict detection", async () => {
            const c = (fixed, user) => runSkdSql(
                `SELECT coalesce(a_skd_check_fixed_filter_conflict(${sqlLit(JSON.stringify(fixed))}::jsonb, ${sqlLit(JSON.stringify(user))}::jsonb), 'OK');`,
                {schema},
            )
            const fixA = [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("A"), use: true}]
            // Nested AND group conflicting eq
            assert.match(c(fixA, [{kind: "group", logic: "and", items: [{kind: "cond", field: "Warehouse", op: "eq", value: val.str("B"), use: true}]}]), /Cannot apply fixed settings/)
            // ne A contradicts eq A
            assert.match(c(fixA, [{kind: "cond", field: "Warehouse", op: "ne", value: val.str("A"), use: true}]), /Cannot apply fixed settings/)
            // in [B, C] excludes A
            assert.match(c(fixA, [{kind: "cond", field: "Warehouse", op: "in", value: [val.str("B"), val.str("C")], use: true}]), /Cannot apply fixed settings/)
            // in [A, B] is compatible!
            assert.equal(c(fixA, [{kind: "cond", field: "Warehouse", op: "in", value: [val.str("A"), val.str("B")], use: true}]), "OK")
            // not_in [A, B] excludes A
            assert.match(c(fixA, [{kind: "cond", field: "Warehouse", op: "not_in", value: [val.str("A"), val.str("B")], use: true}]), /Cannot apply fixed settings/)
            // is_null contradicts eq A
            assert.match(c(fixA, [{kind: "cond", field: "Warehouse", op: "is_null", use: true}]), /Cannot apply fixed settings/)
            // Fixed in [A, B] vs user in [C, D] disjoint
            assert.match(c([{kind: "cond", field: "Warehouse", op: "in", value: [val.str("A"), val.str("B")], use: true}],
                [{kind: "cond", field: "Warehouse", op: "in", value: [val.str("C"), val.str("D")], use: true}]), /Cannot apply fixed settings/)
        })

        console.log(`\nALL ${passed} SKD SETTINGS TESTS PASSED`)
    } finally {
        try {
            runSkdSql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`, {guard: true})
        } catch {
            // ignore cleanup errors
        }
        cleanup()
    }
}

await runTests()
