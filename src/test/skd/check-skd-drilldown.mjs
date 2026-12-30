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

const USER_A = "00000000-0000-0000-0000-000000010001"
const USER_B = "00000000-0000-0000-0000-000000020002"
const SITE = "00000000-0000-0000-0000-000000000001"

async function loadModules() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-drill-"))
    const entryPath = path.join(tmp, "entry.ts")
    const bundlePath = path.join(tmp, "bundle.mjs")
    writeFileSync(entryPath, `
        export * from ${JSON.stringify(path.join(SKD_DIR, "client.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "expression.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "plan-compiler.ts").replace(/\\/g, "/"))};
        export * from ${JSON.stringify(path.join(SKD_DIR, "output-processor.ts").replace(/\\/g, "/"))};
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

/** Pure mirror of report-form.tsx's dispatchSkdDetailEvent$ without importing JSX/React metadata. */
function extractSkdActionDetail(details) {
    if (!details || typeof details !== "object" || Array.isArray(details)) return null
    if (details.skd_header$ === true && typeof details.field$ === "string" && details.field$) {
        return {skd_header$: true, kind$: "header", field$: details.field$}
    }
    if (typeof details.skd_action$ !== "string" || !details.skd_action$) return null
    const kind = details.kind$ === "open_value" ? "open_value" : "drill_down"
    return {
        skd_action$: details.skd_action$,
        kind$: kind,
        resource$: typeof details.resource$ === "string" ? details.resource$ : null,
        ref: typeof details.ref === "string" ? details.ref : undefined,
    }
}

async function dispatchDetail(event, handlers) {
    const action = extractSkdActionDetail(event.details$)
    if (!action) return "non_skd"
    event.standard_processing$ = false
    if (action.kind$ === "header") {
        await handlers.onHeaderOrder?.(action.field$, action)
        return "header_order"
    }
    if (action.kind$ === "open_value") {
        await handlers.onOpenValue(action.ref, action)
        return "open_value"
    }
    await handlers.onDrillDown(action)
    return "drill_down"
}

function sqlLit(s) {
    return `'${String(s).replace(/'/g, "''")}'`
}

function callSkdSelect(schema, userRef, payload) {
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

function makeClient(schema, userRef) {
    // Notice we invoke callSkdSelect directly (single roundtrip) with injectable transport
    return (mod) => mod.createSkdClient$({
        transport: async (_path, body) => {
            const payload = body && (body.action === "execute" || body.action === "drilldown")
                ? {...body, includeDeveloperDiagnostics: true}
                : body
            const reply = callSkdSelect(schema, userRef, payload)
            if (reply.ok === 1) return {ok: 1, msg: reply.msg, data: reply.data}
            return {ok: 0, er: reply.er, msg: reply.msg}
        },
    })
}

async function runTests() {
    const {mod, cleanup} = await loadModules()
    const schema = `skd_drill_test_${process.pid}_${Date.now().toString(36)}`
    const runtimeSql = readFileSync(SQL_FILE, "utf8")

    let passed = 0
    const check = async (name, fn) => {
        await fn()
        passed++
        console.log(`  PASS ${name}`)
    }

    const sumAmount = (rows) => rows.reduce((s, r) => s + Number(r.Amount?.raw ?? r.Amount ?? 0), 0)
    const opNos = (rows) => rows.map(r => Number(r.OpNo?.raw ?? r.OpNo)).sort((a, b) => a - b)

    const sumAst = {kind: "agg", fn: "sum", arg: {kind: "field", path: "Amount"}}
    const qtyAst = {kind: "agg", fn: "sum", arg: {kind: "field", path: "Qty"}}

    try {
        console.log("== SKD Drill-Down 2x2 Matrix & Lifecycle/Security Tests (SKDI-06c, 06d) ==")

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

            CREATE TABLE ops_data (
                "OpNo" integer PRIMARY KEY,
                "Warehouse" text NOT NULL,
                "Product" text NOT NULL,
                "DocDate" date NOT NULL,
                "Qty" numeric(15,2) NOT NULL,
                "Amount" numeric(15,2) NOT NULL,
                internal_secret text NOT NULL DEFAULT 'SECRET_VALUE'
            );
            INSERT INTO ops_data ("OpNo", "Warehouse", "Product", "DocDate", "Qty", "Amount") VALUES
                (1, 'A', 'X', '2026-01-10', 2, 20),
                (2, 'A', 'X', '2026-02-15', 1, 15),
                (3, 'A', 'Y', '2026-02-20', 3, 30),
                (4, 'B', 'X', '2026-02-25', 4, 40),
                (5, 'B', 'X', '2026-03-10', 99, 999);

            ALTER TABLE ops_data ENABLE ROW LEVEL SECURITY;
            -- USER_A sees all warehouses; USER_B sees ONLY Warehouse B!
            CREATE POLICY ops_rls_select ON ops_data FOR SELECT TO r1_runtime
                USING (
                    current_setting('r1.current_user_ref', true) = '${USER_A}'
                    OR (current_setting('r1.current_user_ref', true) = '${USER_B}' AND "Warehouse" = 'B')
                );
            GRANT USAGE ON SCHEMA "${schema}" TO r1_runtime;
            GRANT SELECT ON ops_data TO r1_runtime;
        `, {schema})

        runSkdSql(runtimeSql, {schema})

        // Unified capability function granting all reports except revoked_report (type_code 206)
        runSkdSql(`
            CREATE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
            CREATE OR REPLACE FUNCTION a_capabilities(ctx a_ctx, known_epoch text DEFAULT NULL)
            RETURNS jsonb LANGUAGE sql STABLE AS $$
                SELECT jsonb_build_object(
                    'types', jsonb_build_object(
                        '201', 1, '202', 1, '203', 1, '204', 1,
                        '205', 1, '206', 0, '207', 1, '208', 1, '209', 1
                    )
                );
            $$;
        `, {schema})

        const baseQuerySql = `
            SELECT "OpNo", "Warehouse", "Product", "DocDate", "Qty", "Amount"
            FROM ops_data
            WHERE "DocDate" <= coalesce(($1->>'endDate')::date, '2099-12-31'::date)
            ORDER BY "OpNo"
        `
        const publicFields = [
            {path: "OpNo", scalarKind: "integer"},
            {path: "Warehouse", scalarKind: "string"},
            {path: "Product", scalarKind: "string"},
            {path: "DocDate", scalarKind: "date"},
            {path: "Qty", scalarKind: "decimal"},
            {path: "Amount", scalarKind: "decimal"},
        ]
        const summaryVariant = {
            name: "Default",
            groupFields: ["Warehouse", "Product"],
            detailMode: "records",
            includeDetails: true,
            recordKeyFields: ["OpNo"],
            resources: [
                {name: "Qty", ast: qtyAst},
                {name: "Amount", ast: sumAst},
            ],
        }
        const pivotVariant = {
            name: "Default",
            pivot: {rowField: "Warehouse", colField: "Product"},
            resources: [
                {name: "Qty", ast: qtyAst},
                {name: "Amount", ast: sumAst},
            ],
        }
        const opsVariant = {
            name: "Default",
            groupFields: [],
            detailMode: "records",
            recordKeyFields: ["OpNo"],
            resources: [
                {name: "Qty", ast: qtyAst},
                {name: "Amount", ast: sumAst},
            ],
        }
        const summaryTargets = [{
            name: "ToOpsOther",
            presentation: "Operations",
            targetReport: "ops_other",
            mappings: [
                {sourceField: "Warehouse", targetField: "Warehouse"},
                {sourceField: "Product", targetField: "Product"},
                {sourceField: "OpNo", targetField: "OpNo"},
                {sourceField: "endDate", targetField: "endDate", isParameter: true},
            ],
        }]
        const opsReverseTargets = [{
            name: "BackToSummary",
            presentation: "Summary",
            targetReport: "summary_auto",
            mappings: [
                {sourceField: "Warehouse", targetField: "Warehouse"},
                {sourceField: "Product", targetField: "Product"},
                {sourceField: "OpNo", targetField: "OpNo"},
                {sourceField: "endDate", targetField: "endDate", isParameter: true},
            ],
        }]
        const badTargets = [{
            name: "CrossWrongPath",
            presentation: "Spoofed Secret Field",
            targetReport: "ops_other",
            mappings: [
                {sourceField: "Warehouse", targetField: "internal_secret"},
                {sourceField: "endDate", targetField: "endDate", isParameter:true},
            ],
        }]

        // Seed reports
        let nextTypeCode = 201
        const insertReport = (code, name, variants, targets, fixed = {}, hidden = []) => {
            const typeCode = nextTypeCode++
            runSkdSql(`
                INSERT INTO a_skd_report_map (
                    site, report_code, type_code, report_name, schema_version, query_sql,
                    public_fields, parameters, fixed_settings, drilldown_targets, variants, hidden_fields, row_limit, ttl_seconds
                ) VALUES (
                    ${sqlLit(SITE)}::uuid, ${sqlLit(code)}, ${typeCode}, ${sqlLit(name)}, 1, ${sqlLit(baseQuerySql)},
                    ${sqlLit(JSON.stringify(publicFields))}::jsonb,
                    '[{"name":"endDate","scalarKind":"date"}]'::jsonb,
                    ${sqlLit(JSON.stringify(fixed))}::jsonb,
                    ${sqlLit(JSON.stringify(targets))}::jsonb,
                    ${sqlLit(JSON.stringify(variants))}::jsonb,
                    ${sqlLit(JSON.stringify(hidden))}::jsonb,
                    1000, 3600
                );
            `, {schema})
        }
        insertReport("summary_auto", "Summary Auto", [summaryVariant], summaryTargets)
        insertReport("summary_explicit", "Summary Explicit", [summaryVariant], summaryTargets)
        insertReport("pivot_auto", "Pivot Auto", [pivotVariant], summaryTargets)
        insertReport("pivot_explicit", "Pivot Explicit", [pivotVariant], summaryTargets)
        insertReport("ops_other", "Operations Other", [opsVariant], opsReverseTargets)
        insertReport("revoked_report", "Revoked Report", [summaryVariant], [])
        insertReport("bad_mapping_report", "Bad Mapping Report", [summaryVariant], badTargets)
        insertReport("fixed_wh_a", "Fixed Warehouse A", [summaryVariant], [], {
            filter: [{field: "Warehouse", op: "eq", value: {kind: "string", raw: "A"}}],
        })

        const clientA = makeClient(schema, USER_A)(mod)
        const clientB = makeClient(schema, USER_B)(mod)
        const periodParams = {endDate: "2026-02-28"}

        // Execute summary_auto, summary_explicit, pivot_auto, pivot_explicit
        const sumAutoNoDiag = callSkdSelect(schema, USER_A, {action: "execute", reportCode: "summary_auto", parameters: periodParams, windowId: "m_nodiag"})
        assert.equal(sumAutoNoDiag.ok, 1)
        assert.equal(sumAutoNoDiag.data.rows.length, 0, "Regular execute without includeDeveloperDiagnostics must not return raw rows")
        const sumAuto = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "m_sum_auto"})
        const sumExpl = await clientA.execute({reportCode: "summary_explicit", parameters: periodParams, windowId: "m_sum_expl"})
        const pivAuto = await clientA.execute({reportCode: "pivot_auto", parameters: periodParams, windowId: "m_piv_auto"})
        const pivExpl = await clientA.execute({reportCode: "pivot_explicit", parameters: periodParams, windowId: "m_piv_expl"})

        const unwrap = v => (v && typeof v === "object" && "raw" in v ? v.raw : v)
        const findGroupTok = (stream, rowKey, field = "Amount") =>
            stream.find(it =>
                it.kind === "group_header"
                && Object.keys(rowKey).every(k => unwrap(it.rowKey?.[k]) === rowKey[k])
                && Object.keys(it.rowKey ?? {}).length === Object.keys(rowKey).length,
            )?.actions?.[field]?.token
        const findTotalTok = (stream, field = "Amount") =>
            stream.find(it => it.kind === "total")?.actions?.[field]?.token
        const findOpTok = (stream, opNo) =>
            stream.find(it => it.kind === "detail" && Number(it.values?.OpNo?.raw) === opNo)?.actions?._row?.token
        const findPivotTok = (stream, wh, prod, field = "Amount") =>
            stream.find(it =>
                it.kind === "pivot_row"
                && (it.axis === "both" || !it.axis)
                && unwrap(it.rowKey?.Warehouse) === wh
                && unwrap(it.colKey?.Product) === prod,
            )?.actions?.[field]?.token

        await check("2x2 Matrix (same_report + Wave 3 details_read -> FixedSettings execute): A, A/X, Grand, PivotBY, Op1, PivotAX", async () => {
            const configs = [
                {label: "auto", sum: sumAuto, piv: pivAuto},
                {label: "explicit", sum: sumExpl, piv: pivExpl},
            ]
            const openOtherViaDetailsRead = async (token, windowId, targetCode) => {
                const det = await clientA.detailsRead({actionToken: token, windowId})
                const fixedFilters = [
                    ...(det.activeFilters ?? []),
                    ...(det.groupKeys ?? []).map(gk =>
                        gk.value.kind === "null"
                            ? {kind: "cond", field: gk.field, op: "is_null"}
                            : {kind: "cond", field: gk.field, op: "eq", value: gk.value},
                    ),
                ]
                return clientA.execute({
                    reportCode: targetCode,
                    windowId: `child_${windowId}_${targetCode}`,
                    parameters: det.activeParameters,
                    fixedFilters,
                    fixedParameters: det.activeParameters,
                })
            }
            let matrixChecks = 0
            for (const cfg of configs) {
                const tokA = findGroupTok(cfg.sum.stream, {Warehouse: "A"})
                const tokAX = findGroupTok(cfg.sum.stream, {Warehouse: "A", Product: "X"})
                const tokGrand = findTotalTok(cfg.sum.stream)
                const tokOp1 = findOpTok(cfg.sum.stream, 1)
                const tokPivAX = findPivotTok(cfg.piv.stream, "A", "X")
                const tokPivBY = findPivotTok(cfg.piv.stream, "B", "Y")
                assert(tokA && tokAX && tokGrand && tokOp1 && tokPivAX && tokPivBY, `Missing tokens for ${cfg.label}`)

                for (const mode of ["same_report", "config_hook_details_read"]) {
                    const run = (tok, winId) => mode === "same_report"
                        ? clientA.drilldown({actionToken: tok, windowId: winId, targetKind: "same_report"})
                        : openOtherViaDetailsRead(tok, winId, "ops_other")

                    // 1. A -> ops 1-3 / 65
                    const rA = await run(tokA, cfg.sum.meta.windowId)
                    assert.deepEqual(opNos(rA.rows), [1, 2, 3], `${cfg.label}/${mode} A ops`)
                    assert.equal(sumAmount(rA.rows), 65)
                    matrixChecks++

                    // 2. A/X -> ops 1-2 / 35
                    const rAX = await run(tokAX, cfg.sum.meta.windowId)
                    assert.deepEqual(opNos(rAX.rows), [1, 2], `${cfg.label}/${mode} A/X ops`)
                    assert.equal(sumAmount(rAX.rows), 35)
                    matrixChecks++

                    // 3. Grand -> ops 1-4 / 105 (NO March OpNo 5!)
                    const rGrand = await run(tokGrand, cfg.sum.meta.windowId)
                    assert.deepEqual(opNos(rGrand.rows), [1, 2, 3, 4], `${cfg.label}/${mode} Grand ops (no March)`)
                    assert.equal(sumAmount(rGrand.rows), 105)
                    matrixChecks++

                    // 4. PivotBY -> 0 rows
                    const rBY = await run(tokPivBY, cfg.piv.meta.windowId)
                    assert.equal(rBY.rows.length, 0, `${cfg.label}/${mode} PivotBY must have 0 rows`)
                    matrixChecks++

                    // 5. Op1 -> 20
                    const rOp1 = await run(tokOp1, cfg.sum.meta.windowId)
                    assert.deepEqual(opNos(rOp1.rows), [1], `${cfg.label}/${mode} Op1`)
                    assert.equal(sumAmount(rOp1.rows), 20)

                    // 6. PivotAX -> 35
                    const rPivAX = await run(tokPivAX, cfg.piv.meta.windowId)
                    assert.deepEqual(opNos(rPivAX.rows), [1, 2], `${cfg.label}/${mode} PivotAX`)
                    assert.equal(sumAmount(rPivAX.rows), 35)
                }
            }
            assert.equal(matrixChecks, 16, "Expected 16 core matrix assertions (2x2 across contexts)")
        })

        await check("Wave 3 SKB-01/03/09: cross-report drilldown refused, details_read hides secret, childWindowId isolation & on_compose_result$", async () => {
            const tokAX = findGroupTok(sumAuto.stream, {Warehouse: "A", Product: "X"})

            // SKB-01: Platform drilldown MUST refuse cross-report targetReportCode!
            const crossAttempt = callSkdSelect(schema, USER_A, {
                action: "drilldown",
                actionToken: tokAX,
                targetReportCode: "ops_other",
                windowId: "m_sum_auto",
            })
            assert.equal(crossAttempt.ok, 0, "SKB-01: platform drilldown must refuse cross-report targetReportCode")
            assert.match(crossAttempt.er || "", /Cross-report|details_read/i)

            // SKB-09: details_read returns public keys & params and opens ops_other via execute(fixedFilters, fixedParameters)
            const detAX = await clientA.detailsRead({actionToken: tokAX, windowId: "m_sum_auto"})
            assert.equal(detAX.sourceReportCode, "summary_auto")
            assert.deepEqual(detAX.groupKeys.map(k => [k.field, k.value.raw]).sort(), [["Product", "X"], ["Warehouse", "A"]])
            assert.equal(detAX.activeParameters.endDate.raw, "2026-02-28")
            const opsRes = await clientA.execute({
                reportCode: "ops_other",
                windowId: "child_ops_w",
                parameters: detAX.activeParameters,
                fixedFilters: detAX.groupKeys.map(k => ({kind: "cond", field: k.field, op: "eq", value: k.value})),
                fixedParameters: detAX.activeParameters,
            })
            assert.deepEqual(opNos(opsRes.rows), [1, 2])
            assert.deepEqual(opsRes.plan.lockedParameters, ["endDate"], "SKM-16 #4: fixedParameters must lock parameter in sanitized plan")
            // Conflicting user filter against runtime fixedFilters MUST be rejected!
            await assert.rejects(
                () => clientA.execute({
                    reportCode: "ops_other",
                    windowId: "child_conflict_w",
                    parameters: detAX.activeParameters,
                    fixedFilters: [{kind: "cond", field: "Warehouse", op: "eq", value: {kind: "string", raw: "A"}}],
                    userSettings: {filter: [{kind: "cond", field: "Warehouse", op: "eq", value: {kind: "string", raw: "B"}}]},
                }),
                /conflict|fixed/i,
            )

            // Reverse transition Op2 -> summary_auto via details_read -> execute(fixedFilters)
            const tokOp2 = findOpTok(opsRes.stream, 2)
            assert(tokOp2, "Expected Op2 token in ops_other")
            const detOp2 = await clientA.detailsRead({actionToken: tokOp2, windowId: "child_ops_w"})
            const backRes = await clientA.execute({
                reportCode: "summary_auto",
                windowId: "child_back_w",
                parameters: detOp2.activeParameters,
                fixedFilters: detOp2.groupKeys.map(k => ({kind: "cond", field: k.field, op: "eq", value: k.value})),
                fixedParameters: detOp2.activeParameters,
            })
            assert.deepEqual(opNos(backRes.rows), [2], "Reverse transition via details_read must isolate Op2 only")
            assert.equal(sumAmount(backRes.rows), 15, "Op2 Amount must be 15")

            // details_read MUST NOT leak hidden fields (test with OpNo in hidden_fields)
            insertReport("hidden_key_rep", "Hidden Key Rep", [summaryVariant], [], {}, ["OpNo"])
            const hRes = await clientA.execute({reportCode: "hidden_key_rep", parameters: periodParams, windowId: "hid_w"})
            const hDetailTok = hRes.stream.find(it => it.kind === "detail")?.actions?._row?.token
            assert(hDetailTok, "Expected detail action token")
            const hDet = await clientA.detailsRead({actionToken: hDetailTok, windowId: "hid_w"})
            assert(!hDet.groupKeys.some(k => k.field === "OpNo"), "details_read must NEVER leak hidden field OpNo")

            // SKB-03: childWindowId isolation — closing child tab window MUST keep parent window & tokens alive!
            const pWin = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "parent_tab_w"})
            const pTok = findGroupTok(pWin.stream, {Warehouse: "A"})
            const cDrill = await clientA.drilldown({
                actionToken: pTok,
                windowId: "parent_tab_w",
                childWindowId: "child_tab_w",
                targetKind: "same_report",
            })
            assert.equal(sumAmount(cDrill.rows), 65)
            assert.deepEqual(cDrill.plan.lockedParameters, ["endDate"])
            await clientA.closeWindow("child_tab_w")
            // Parent token MUST still work after child tab closes!
            const pStillLive = await clientA.drilldown({actionToken: pTok, windowId: "parent_tab_w", targetKind: "same_report"})
            assert.equal(sumAmount(pStillLive.rows), 65, "Closing child tab window must NOT invalidate parent tab tokens")

            // SKB-09: Server-side on_compose_result$ hook (StandardProcessing = false custom stream)
            runSkdSql(`
                CREATE OR REPLACE FUNCTION custom_compose_hook(ctx a_ctx, in_payload jsonb)
                RETURNS jsonb LANGUAGE sql STABLE AS $$
                    SELECT jsonb_build_object(
                        'standardProcessing', false,
                        'rowCount', 1,
                        'stream', jsonb_build_array(
                            jsonb_build_object('seq', 1, 'kind', 'total', 'level', 0, 'nodeName', 'CustomHook', 'groupFields', '[]'::jsonb,
                                'values', jsonb_build_object('Amount', jsonb_build_object('kind', 'decimal', 'raw', '777')))
                        )
                    );
                $$;
                UPDATE a_skd_report_map
                   SET default_settings = default_settings || '{"onComposeResultHook":"custom_compose_hook"}'::jsonb
                 WHERE report_code = 'fixed_wh_a';
            `, {schema})
            const hookRes = await clientA.execute({reportCode: "fixed_wh_a", parameters: periodParams, windowId: "hook_w"})
            assert.equal(hookRes.stream[0].nodeName, "CustomHook")
            assert.equal(hookRes.stream[0].values.Amount.raw, "777")
            // A fresh drill-down must apply the current hook even if the parent predates it.
            runSkdSql(`UPDATE a_skd_report_map SET default_settings = default_settings ||
                '{"onComposeResultHook":"custom_compose_hook"}'::jsonb WHERE report_code='summary_auto'`, {schema})
            try {
                const drill = await clientA.drilldown({actionToken:pTok,windowId:"parent_tab_w",targetKind:"same_report"})
                assert.equal(drill.stream[0].values.Amount.raw, "777")
                assert.deepEqual(drill.rows, [])
                runSkdSql(`UPDATE a_skd_report_map SET hidden_fields='["Amount"]' WHERE report_code='summary_auto'`, {schema})
                await assert.rejects(() => clientA.drilldown({actionToken:pTok,windowId:"parent_tab_w",targetKind:"same_report"}),
                    /unavailable field|hidden|restricted/i)
                runSkdSql(`UPDATE a_skd_report_map SET hidden_fields='[]', default_settings = default_settings ||
                    '{"onComposeResultHook":"a_internal"}'::jsonb WHERE report_code='summary_auto'`, {schema})
                await assert.rejects(() => clientA.execute({reportCode:"summary_auto",parameters:periodParams}),/compose hook name/i)
            } finally {
                runSkdSql(`UPDATE a_skd_report_map SET hidden_fields='[]', default_settings=default_settings-'onComposeResultHook'
                    WHERE report_code='summary_auto'`, {schema})
            }
        })

        await check("Lifecycle: 2 open windows, close one (other stays live), edit w/o regen, re-execute", async () => {
            const w1 = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "life_w1"})
            const w2 = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "life_w2"})
            const t1 = findGroupTok(w1.stream, {Warehouse: "A"})
            const t2 = findGroupTok(w2.stream, {Warehouse: "A"})

            // Save user settings WITHOUT regenerating -> w1 and w2 displayed tokens MUST still work!
            await clientA.settingsSave("summary_auto", "Default", {
                filter: [{field: "Warehouse", op: "eq", value: {kind: "string", raw: "B"}}],
            }, 1)
            await assert.rejects(() => clientA.drilldown({actionToken: t1, windowId:"life_w2"}), /window/)
            const beforeClose1 = await clientA.drilldown({actionToken: t1, windowId: "life_w1", targetKind: "same_report"})
            assert.equal(sumAmount(beforeClose1.rows), 65)

            // Close ONLY w1 -> w1 fails, w2 stays live!
            await clientA.closeResult(w1.meta.resultId)
            await assert.rejects(() => clientA.drilldown({actionToken: t1, windowId: "life_w1", targetKind: "same_report"}))
            const stillLive2 = await clientA.drilldown({actionToken: t2, windowId: "life_w2", targetKind: "same_report"})
            assert.equal(sumAmount(stillLive2.rows), 65, "Closing w1 must NOT invalidate w2")

            // Reset settings and re-execute w2 -> old t2 invalidated, new token live!
            await clientA.settingsReset("summary_auto", "Default")
            const w2New = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "life_w2"})
            const t2New = findGroupTok(w2New.stream, {Warehouse: "A"})
            await assert.rejects(() => clientA.drilldown({actionToken: t2, windowId: "life_w2", targetKind: "same_report"}))
            assert.equal(sumAmount((await clientA.drilldown({actionToken: t2New, windowId: "life_w2", targetKind: "same_report"})).rows), 65)
        })

        await check("Lifecycle: expired TTL, schema version change, and live data mutation re-read", async () => {
            const wLive = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "live_win"})
            const tokA = findGroupTok(wLive.stream, {Warehouse: "A"})

            // Live data mutation: update OpNo 1 from 20 -> 25 -> drill-down re-reads live 70!
            runSkdSql(`UPDATE ops_data SET "Amount" = 25 WHERE "OpNo" = 1;`, {schema})
            try {
                const liveRes = await clientA.drilldown({actionToken: tokA, windowId: "live_win", targetKind: "same_report"})
                assert.equal(sumAmount(liveRes.rows), 70, "Drill-down must re-read live data (65 + 5 = 70)")
            } finally {
                runSkdSql(`UPDATE ops_data SET "Amount" = 20 WHERE "OpNo" = 1;`, {schema})
            }

            // Expire TTL
            runSkdSql(`UPDATE a_skd_result_instance SET expires_at = clock_timestamp() - interval '1 minute' WHERE result_id = ${sqlLit(wLive.meta.resultId)};`, {schema})
            await assert.rejects(() => clientA.drilldown({actionToken: tokA, windowId: "live_win", targetKind: "same_report"}), /invalid|expired/i)

            // Schema version bump invalidates existing action tokens
            const wVer = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "ver_win"})
            const tokVer = findGroupTok(wVer.stream, {Warehouse: "A"})
            runSkdSql(`UPDATE a_runtime_publication SET pg_version = 2;`, {schema})
            try {
                await assert.rejects(() => clientA.drilldown({actionToken: tokVer, windowId: "ver_win", targetKind: "same_report"}), /version/i)
            } finally {
                runSkdSql(`UPDATE a_runtime_publication SET pg_version = 1;`, {schema})
            }
        })

        await check("Security: spoofed token, revoked report, cross-report refused, contradictory filters empty", async () => {
            // Spoofed token
            const spoofed = "skd_" + "0".repeat(64)
            await assert.rejects(() => clientA.drilldown({actionToken: spoofed, targetKind: "same_report"}))
            await assert.rejects(() => clientA.detailsRead({actionToken: spoofed, windowId: "spoof_w"}))

            // Revoked report (on_read_report = false)
            await assert.rejects(() => clientA.execute({reportCode: "revoked_report", windowId: "rev_w"}))

            // Non-public runtime fixedFilter field refused on execute
            await assert.rejects(
                () => clientA.execute({
                    reportCode: "ops_other",
                    windowId: "bad_fixed_w",
                    parameters: periodParams,
                    fixedFilters: [{kind: "cond", field: "internal_secret", op: "eq", value: {kind: "string", raw: "x"}}],
                }),
                /not public|unknown|invalid/i,
            )

            // Cross-user details_read refused
            const wSum = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "unauth_w"})
            const tokSum = findGroupTok(wSum.stream, {Warehouse: "A"})
            await assert.rejects(() => clientB.detailsRead({actionToken: tokSum, windowId: "unauth_w"}))

            // Contradictory valid filters -> empty rows & null grand total (no fabricated 0)
            const wEmpty = await clientA.execute({
                reportCode: "summary_auto",
                parameters: periodParams,
                userSettings: {
                    filter: [
                        {field: "Amount", op: "gt", value: {kind: "decimal", raw: "1000"}},
                        {field: "Amount", op: "lt", value: {kind: "decimal", raw: "10"}},
                    ],
                },
                windowId: "empty_w",
            })
            assert.equal(wEmpty.rows.length, 0)
            const totItem = wEmpty.stream.find(it => it.kind === "total")
            assert.equal(totItem.values.Amount.kind, "null", "Empty result grand total must be null, never fabricated 0")
        })

        await check("Security: RLS user_b sees ONLY B=4/40; SKM-02 blocks raw rows for non-DBA; A unreachable", async () => {
            const bRes = await clientB.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "rls_b_win"})
            assert.equal(bRes.rows.length, 0, "SKM-02: non-DBA/non-dev user_b must NOT receive raw rows even with includeDeveloperDiagnostics=true")
            const bDetails = bRes.stream.filter(it => it.kind === "detail").map(it => it.values)
            assert.deepEqual(opNos(bDetails), [4], "user_b must see ONLY OpNo 4 (Warehouse B, no March, no A)")
            assert.equal(sumAmount(bDetails), 40)
            const totB = bRes.stream.find(it => it.kind === "total")
            assert.equal(Number(totB.values.Qty.raw), 4)
            assert.equal(Number(totB.values.Amount.raw), 40)

            // Export check: no A anywhere
            assert(!JSON.stringify(bRes.rows).includes('"A"'))
            assert(!JSON.stringify(bRes.stream).includes('"A"'))

            // Cross-user token attack: user_b trying to use user_a's token MUST fail!
            const aRes = await clientA.execute({reportCode: "summary_auto", parameters: periodParams, windowId: "rls_a_win"})
            const tokA = findGroupTok(aRes.stream, {Warehouse: "A"})
            await assert.rejects(() => clientB.drilldown({actionToken: tokA, windowId: "rls_a_win", targetKind: "same_report"}))
        })

        await check("Viewer link dispatch: non-SKD { ref: guid } untouched; SKD action & header cells intercepted", async () => {
            const guid = "12345678-1234-1234-1234-123456789abc"
            let called = null
            const handlers = {
                onDrillDown: async a => { called = {t: "drill_down", a} },
                onOpenValue: async (ref) => { called = {t: "open_value", ref} },
                onHeaderOrder: async (field) => { called = {t: "header_order", field} },
            }

            // Non-SKD object link `{ ref: guid }` -> untouched!
            const evNonSkd = {details$: {ref: guid}, cell$: {c: 1}, standard_processing$: true}
            assert.equal(await dispatchDetail(evNonSkd, handlers), "non_skd")
            assert.equal(evNonSkd.standard_processing$, true, "Non-SKD cell must keep standard_processing$=true")
            assert.equal(called, null)

            // Non-SKD bare UUID string -> untouched!
            const evUuid = {details$: guid, cell$: {c: 1}, standard_processing$: true}
            assert.equal(await dispatchDetail(evUuid, handlers), "non_skd")
            assert.equal(evUuid.standard_processing$, true)

            // SKD drill_down
            const evDrill = {details$: {skd_action$: "skd_abc", kind$: "drill_down", resource$: "Amount"}, cell$: {c: 1}, standard_processing$: true}
            assert.equal(await dispatchDetail(evDrill, handlers), "drill_down")
            assert.equal(evDrill.standard_processing$, false)
            assert.equal(called.t, "drill_down")

            // SKD column header double-click -> header_order (SKB-11)
            const evHdr = {details$: {skd_header$: true, field$: "Amount"}, cell$: {c: 1}, standard_processing$: true}
            assert.equal(await dispatchDetail(evHdr, handlers), "header_order")
            assert.equal(evHdr.standard_processing$, false)
            assert.equal(called.field, "Amount")

            // SKD open_value with genuine persistent ref
            const evVal = {details$: {skd_action$: "skd_val", kind$: "open_value", ref: guid}, cell$: {c: 1}, standard_processing$: true}
            assert.equal(await dispatchDetail(evVal, handlers), "open_value")
            assert.equal(evVal.standard_processing$, false)
            assert.equal(called.ref, guid)
        })

        console.log(`\nALL ${passed} SKD DRILLDOWN & SECURITY TESTS PASSED`)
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
