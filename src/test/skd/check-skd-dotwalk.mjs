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

const USER_ADMIN = "00000000-0000-0000-0000-000000010001"
const USER_B = "00000000-0000-0000-0000-000000020001"
const SITE = "00000000-0000-0000-0000-000000000001"

const WH_ROOT = "10000000-0000-0000-0000-000000000069"
const WH_EMPTY = "00000000-0000-0000-0000-000000000069"
const WH_A = "10000000-0000-0000-0000-000000010069"
const WH_B = "10000000-0000-0000-0000-000000020069"

async function loadModules() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-dotwalk-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `
        export * from ${JSON.stringify(path.join(SKD_DIR, "client.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "query-analyzer.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "settings-composer.ts").replace(/\\/g, "/"))};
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

function makeClient(mod, schema, userRef) {
    return mod.createSkdClient$({
        transport: async (_path, body) => {
            const reply = callSkd(schema, userRef, body)
            if (reply.ok === 1) return {ok: 1, msg: reply.msg, data: reply.data}
            return {ok: 0, er: reply.er, msg: reply.msg}
        },
    })
}

async function runTests() {
    const {mod, cleanup} = await loadModules()
    const schema = `skd_dotwalk_test_${process.pid}_${Date.now().toString(36)}`
    const runtimeSql = readFileSync(SQL_FILE, "utf8")
    let passed = 0
    const check = async (name, fn) => {
        await fn()
        passed++
        console.log(`  PASS ${name}`)
    }

    try {
        console.log("== Wave 2: SKD attr_ref Dot-Walk Tree, Strict md_union Prohibition & Auto-LEFT JOIN under RLS ==")

        await check("TS buildDerefGraph$ rejects union and embedded traversal", () => {
            assert.throws(
                () => mod.buildDerefGraph$(
                    [{path: "subject_union$.code$", usedBy: "select"}],
                    {
                        defaultRootTable: "skd_ref_entry",
                        refResolver: (_owner, field) => field === "subject_union$"
                            ? {targetTable: null, targetTypeId: null, isReference: false, isUnion: true}
                            : null,
                    },
                ),
                /union/i,
            )
            assert.throws(
                () => mod.buildDerefGraph$(
                    [{path: "embedded_box$.width$", usedBy: "select"}],
                    {
                        defaultRootTable: "skd_ref_entry",
                        refResolver: (_owner, field) => field === "embedded_box$"
                            ? {targetTable: null, targetTypeId: null, isReference: false, isEmbedded: true}
                            : null,
                    },
                ),
                /embedded/i,
            )
        })

        // Setup standalone PG 18 schema with realistic a_type_map, a_type_field_map, RLS skd_warehouse (parent$), skd_ref_entry (NULL + empty + RLS-hidden + visible)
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
                (${sqlLit(USER_ADMIN)}::uuid, 'admin@localhost', true, true),
                (${sqlLit(USER_B)}::uuid, 'user_b@localhost', false, false);
            CREATE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
            CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx, known_epoch text DEFAULT NULL)
            RETURNS jsonb LANGUAGE sql STABLE AS $$
                SELECT jsonb_build_object('types', jsonb_build_object('133', 1, '105', 1));
            $$;

            -- Minimal a_type_map & a_type_field_map matching 1700-mode-conf-refresh-type.sql
            CREATE TABLE a_type_map (
                sites uuid[] NOT NULL DEFAULT ARRAY[${sqlLit(SITE)}::uuid],
                t_typ text NOT NULL,
                typ text NOT NULL,
                id text PRIMARY KEY,
                type_name text NOT NULL,
                reference_type_ids text[] NOT NULL DEFAULT '{}',
                reference_family boolean NOT NULL DEFAULT false
            );
            CREATE TABLE a_type_field_map (
                owner_id text NOT NULL,
                field_typ text NOT NULL,
                field_id text NOT NULL,
                field_name text NOT NULL,
                field_type_id text NOT NULL,
                field_type_t_typ text,
                field_type_typ text,
                field_type_name text,
                attnum smallint NOT NULL,
                PRIMARY KEY (owner_id, field_id)
            );
            INSERT INTO a_type_map (t_typ, typ, id, type_name, reference_type_ids, reference_family) VALUES
                ('t', 'md_catalog', '10069', 'skd_warehouse', ARRAY['10069'], false),
                ('f', 'md_catalog', '0069', 'skd_warehouse$_ref', ARRAY['10069'], false),
                ('t', 'md_catalog', '1006a', 'skd_product', ARRAY['1006a'], false),
                ('u', 'md_ref_union', '20083', 'skd_any_ref_union$r', ARRAY['10069','1006a'], false),
                ('d', 'md_string', '0001', 'sys_string100', '{}', false);

            INSERT INTO a_type_field_map (owner_id, field_typ, field_id, field_name, field_type_id, field_type_t_typ, field_type_typ, field_type_name, attnum) VALUES
                ('10069', 's', '-1', 'ref$', '0069', 'f', 'md_catalog', 'skd_warehouse$_ref', 1),
                ('10069', 's', '-3', 'code$', '0001', 'd', 'md_string', 'sys_string100', 2),
                ('10069', 's', '-2', 'description$', '0001', 'd', 'md_string', 'sys_string100', 3),
                ('10069', 's', '-6', 'parent$', '0069', 'f', 'md_catalog', 'skd_warehouse$_ref', 4),
                ('10069', 'a', '10', 'alt_union$', '20083', 'u', 'md_ref_union', 'skd_any_ref_union$r', 5);

            CREATE TABLE skd_warehouse (
                ref$ uuid PRIMARY KEY,
                code$ text NOT NULL,
                description$ text NOT NULL,
                parent$ uuid
            );
            INSERT INTO skd_warehouse VALUES
                (${sqlLit(WH_ROOT)}::uuid, 'ROOT', 'Central Region', ${sqlLit(WH_EMPTY)}::uuid),
                (${sqlLit(WH_A)}::uuid, 'A', 'Warehouse A', ${sqlLit(WH_ROOT)}::uuid),
                (${sqlLit(WH_B)}::uuid, 'B', 'Warehouse B', ${sqlLit(WH_ROOT)}::uuid);

            -- RLS on skd_warehouse: user_b can ONLY see Warehouse B (cannot see A or Central Region!)
            ALTER TABLE skd_warehouse ENABLE ROW LEVEL SECURITY;
            CREATE POLICY wh_rls ON skd_warehouse FOR SELECT TO r1_runtime
                USING (
                    current_setting('r1.current_user_ref', true) = ${sqlLit(USER_ADMIN)}
                    OR code$ = 'B'
                );

            CREATE TABLE skd_ref_entry (
                code$ text NOT NULL,
                warehouse_ref$ uuid,
                subject_union$ uuid,
                amount$ numeric(15,2) NOT NULL
            );
            INSERT INTO skd_ref_entry VALUES
                ('RE-1', ${sqlLit(WH_A)}::uuid, ${sqlLit(WH_A)}::uuid, 100),
                ('RE-2', ${sqlLit(WH_B)}::uuid, ${sqlLit(WH_B)}::uuid, 50),
                ('RE-3', NULL, NULL, 25),
                ('RE-4', ${sqlLit(WH_EMPTY)}::uuid, NULL, 10);

            GRANT USAGE ON SCHEMA "${schema}" TO r1_runtime;
            GRANT SELECT ON skd_warehouse, skd_ref_entry TO r1_runtime;
        `, {schema})

        runSkdSql(runtimeSql, {schema})

        const publicFields = [
            {logicalId: 1, field: "code$", dataPath: "code$", path: "code$", title: "Code", scalarKind: "string", kind: "string", valueRole: "attr_standard", expandable: false},
            {logicalId: 2, field: "warehouse_ref$", dataPath: "warehouse_ref$", path: "warehouse_ref$", title: "Warehouse Ref", scalarKind: "ref", kind: "ref", valueRole: "attr_ref", valueTypeId: 105, valueTypeHexId: "10069", expandable: true},
            {logicalId: 3, field: "subject_union$", dataPath: "subject_union$", path: "subject_union$", title: "Subject Union", scalarKind: "ref", kind: "ref", valueRole: "attr_ref_union", isUnion: true, expandable: false},
            {logicalId: 4, field: "amount$", dataPath: "amount$", path: "amount$", title: "Amount", scalarKind: "decimal", kind: "decimal", valueRole: "attr_scalar", expandable: false},
        ]
        const sumAst = {kind: "agg", fn: "sum", arg: {kind: "field", path: "amount$"}}
        const variants = [{
            name: "Default",
            presentation: "Default",
            selection: ["code$", "amount$"],
            groupFields: [],
            detailMode: "records",
            includeDetails: true,
            resources: [{name: "amount$", dataPath: "amount$", title: "Amount", ast: sumAst}],
        }]

        runSkdSql(`
            INSERT INTO a_skd_report_map (site, report_code, type_code, report_name, schema_version, query_sql, public_fields, fixed_settings, variants)
            VALUES (
                ${sqlLit(SITE)}::uuid, 'skd_ref_tree', 133, 'Ref Tree', 1,
                'SELECT code$, warehouse_ref$, subject_union$, amount$ FROM skd_ref_entry',
                ${sqlLit(JSON.stringify(publicFields))}::jsonb,
                '{}'::jsonb,
                ${sqlLit(JSON.stringify(variants))}::jsonb
            );
        `, {schema})

        const clientAdmin = makeClient(mod, schema, USER_ADMIN)
        const clientB = makeClient(mod, schema, USER_B)

        await check("PG fields_expand lazily expands attr_ref -> parent$ and marks nested union non-expandable", async () => {
            const lvl1 = await clientAdmin.fieldsExpand("skd_ref_tree", [2])
            const codeChild = lvl1.children.find(c => c.dataPath === "warehouse_ref$.code$")
            const parentChild = lvl1.children.find(c => c.dataPath === "warehouse_ref$.parent$")
            const nestedUnion = lvl1.children.find(c => c.dataPath === "warehouse_ref$.alt_union$")
            assert(codeChild && codeChild.expandable === false)
            assert.deepEqual(codeChild.pathIds, [2, -3])
            assert(parentChild && parentChild.expandable === true)
            assert.deepEqual(parentChild.pathIds, [2, -6])
            assert(nestedUnion && nestedUnion.isUnion === true && nestedUnion.expandable === false, "Nested union attribute must NOT be expandable")

            const lvl2 = await clientAdmin.fieldsExpand("skd_ref_tree", [2, -6])
            const parentDesc = lvl2.children.find(c => c.dataPath === "warehouse_ref$.parent$.description$")
            assert(parentDesc && parentDesc.scalarKind === "string")
            assert.deepEqual(parentDesc.pathIds, [2, -6, -2])

            // Expanding root union OR nested union MUST be rejected by server!
            await assert.rejects(() => clientAdmin.fieldsExpand("skd_ref_tree", [3]), /union/i)
            await assert.rejects(() => clientAdmin.fieldsExpand("skd_ref_tree", [2, 10]), /union/i)
        })

        await check("Report access does not grant access to a reference outside this site", async () => {
            runSkdSql(`UPDATE a_type_map SET sites='{}' WHERE id='10069'`, {schema})
            try {
                await assert.rejects(() => clientAdmin.fieldsExpand("skd_ref_tree", [2]))
                await assert.rejects(() => clientAdmin.execute({
                    reportCode: "skd_ref_tree", windowId: "cross_site_ref",
                    userSettings: {selection: ["warehouse_ref$.code$"]},
                }))
            } finally {
                runSkdSql(`UPDATE a_type_map SET sites=ARRAY[${sqlLit(SITE)}::uuid] WHERE id='10069'`, {schema})
            }
        })

        await check("PG deduplicated LEFT OUTER JOIN via EXPLAIN + NULL/EmptyRef preservation (Admin = 185)", async () => {
            // Request 3 dot-walk paths sharing prefixes [2] and [2,-6]:
            // [2, -3] (warehouse_ref$.code$), [2, -6, -3] (warehouse_ref$.parent$.code$), [2, -6, -2] (warehouse_ref$.parent$.description$)
            const idOnlyWire = {
                version: 1,
                items: [],
                additional_settings: {
                    selection_ids: [[1], [2, -3], [2, -6, -3], [2, -6, -2], [4]],
                    order_ids: [{field_ids: [2, -3], dir: "asc"}, {field_ids: [1], dir: "asc"}],
                    group_field_ids: [[2, -6, -2]],
                    detail_mode: "records",
                    include_details: true,
                },
            }
            const res = await clientAdmin.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: idOnlyWire,
                windowId: "dw_admin",
                includeDeveloperDiagnostics: true,
                includeExplain: true,
            })
            // 1. Verify deduplicated join plan has EXACTLY 2 joins ([2] and [2,-6]), NOT 3 or 4!
            assert.equal(res.meta.derefJoinPlan.length, 2, `Expected exactly 2 deduplicated LEFT JOINs, got ${JSON.stringify(res.meta.derefJoinPlan)}`)
            // 2. Verify real PG 18 EXPLAIN (COSTS OFF) has EXACTLY 2 Left Joins!
            const explainText = (res.meta.explainPlan ?? []).join("\n")
            const leftJoinMatches = explainText.match(/Left Join/g) ?? []
            assert.equal(leftJoinMatches.length, 2, `Expected exactly 2 Left Join nodes in PG EXPLAIN:\n${explainText}`)
            // 3. Verify all 4 rows (including NULL and EmptyRef!) are preserved: 100 + 50 + 25 + 10 = 185!
            const grand = res.stream.find(it => it.kind === "total")
            assert.equal(Number(grand.values.amount$.raw), 185)
            const details = res.stream.filter(it => it.kind === "detail")
            assert.equal(details.length, 4, "NULL and EmptyRef rows MUST be preserved by LEFT OUTER JOIN")
            const re1 = details.find(d => d.values.code$.raw === "RE-1")
            const re3 = details.find(d => d.values.code$.raw === "RE-3")
            const re4 = details.find(d => d.values.code$.raw === "RE-4")
            assert.equal(re1.values["warehouse_ref$.code$"].raw, "A")
            assert.equal(re1.values["warehouse_ref$.parent$.code$"].raw, "ROOT")
            assert.equal(re1.values["warehouse_ref$.parent$.description$"].raw, "Central Region")
            assert.equal(re3.values["warehouse_ref$.code$"].kind, "null", "NULL ref row must have null child attribute")
            assert.equal(re4.values["warehouse_ref$.code$"].kind, "null", "EmptyRef row must have null child attribute")
        })

        await check("PG RLS on joined tables: user_b preserves ALL fact rows (185) while hiding A and Central Region as NULL", async () => {
            const idOnlyWire = {
                version: 1,
                items: [],
                additional_settings: {
                    selection_ids: [[1], [2, -3], [2, -6, -2], [4]],
                    detail_mode: "records",
                    include_details: true,
                },
            }
            const resB = await clientB.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: idOnlyWire,
                windowId: "dw_user_b",
            })
            const grandB = resB.stream.find(it => it.kind === "total")
            assert.equal(Number(grandB.values.amount$.raw), 185, "RLS-hidden joined warehouse MUST NOT drop fact rows (LEFT OUTER JOIN)")
            const detailsB = resB.stream.filter(it => it.kind === "detail")
            assert.equal(detailsB.length, 4)
            const re1B = detailsB.find(d => d.values.code$.raw === "RE-1")
            const re2B = detailsB.find(d => d.values.code$.raw === "RE-2")
            assert.equal(re1B.values["warehouse_ref$.code$"].kind, "null", "RLS-hidden warehouse A must be NULL for user_b")
            assert.equal(re1B.values["warehouse_ref$.parent$.description$"].kind, "null", "RLS-hidden Central Region must be NULL for user_b")
            assert.equal(re2B.values["warehouse_ref$.code$"].raw, "B", "Visible warehouse B must be shown for user_b")
            assert.equal(re2B.values["warehouse_ref$.parent$.description$"].kind, "null", "Warehouse B's RLS-hidden parent Central Region must be NULL for user_b")
        })

        await check("PG Filter & DrillDown on dot-walk path + strict server rejection of union dot-paths & depth > 6", async () => {
            // Filter by warehouse_ref$.parent$.code$ = 'ROOT' -> RE-1 (100) + RE-2 (50) = 150!
            const filtered = await clientAdmin.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: {
                    version: 1,
                    items: [],
                    additional_settings: {
                        filter_ids: [{kind: "cond", field_ids: [2, -6, -3], op: "eq", value: {kind: "string", raw: "ROOT"}, use: true}],
                        selection_ids: [[1], [2, -3], [4]],
                    },
                },
                windowId: "dw_flt",
            })
            assert.equal(Number(filtered.stream.find(it => it.kind === "total").values.amount$.raw), 150)

            // Reject union path by ID array [3, -3] AND by dotted string "subject_union$.code$"!
            await assert.rejects(() => clientAdmin.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: {version: 1, items: [], additional_settings: {selection_ids: [[1], [3, -3]]}},
                windowId: "dw_union_id",
            }), /union/i)

            await assert.rejects(() => clientAdmin.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: {selection: ["code$", "subject_union$.code$"]},
                windowId: "dw_union_str",
            }), /union/i)

            await assert.rejects(() => clientAdmin.settingsSave("skd_ref_tree", "Default", {
                version: 1, items: [], additional_settings: {filter_ids: [{kind: "cond", field_ids: [3, -3], op: "eq", value: {kind: "string", raw: "A"}}]},
            }), /union/i)

            // Reject nested union path [2, 10, -3] (warehouse_ref$.alt_union$.code$)
            await assert.rejects(() => clientAdmin.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: {version: 1, items: [], additional_settings: {selection_ids: [[1], [2, 10, -3]]}},
                windowId: "dw_nested_union",
            }), /union/i)

            // Reject excessive cycle depth (> 6 hops: [2, -6, -6, -6, -6, -6, -3])
            await assert.rejects(() => clientAdmin.execute({
                reportCode: "skd_ref_tree",
                variantName: "Default",
                userSettings: {selection: ["warehouse_ref$.parent$.parent$.parent$.parent$.parent$.code$"]},
                windowId: "dw_depth",
            }), /depth/i)
        })

        console.log(`\nALL ${passed} WAVE 2 DOT-WALK & AUTO-LEFT JOIN TESTS PASSED`)
    } finally {
        try { runSkdSql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`, {guard: true}) } catch { /* ignore */ }
        cleanup()
    }
}

await runTests()
