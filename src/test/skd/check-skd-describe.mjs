import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import crypto from "node:crypto"
import {readFileSync} from "node:fs"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {
    loadSkdStand,
    resolvePgBinaries,
    runSkdSql,
    skdEnv,
    targetGuardSql,
} from "./skd-stand.mjs"
import {
    SkdDescribeController$,
    computeSkdQueryHash$,
} from "../../platform/configurator/skd-describe-client.ts"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const stand = loadSkdStand()
const schema = `skd_desc_test_${crypto.randomBytes(4).toString("hex")}`
const dbaUserId = "00000000-0000-4000-8000-000000000001"
const normalUserId = "00000000-0000-4000-8000-000000000002"

function extractDynamicQueryOriginsSql() {
    const src = readFileSync(path.join(ROOT, "src/sql/runtime/1600-mode-dba.sql"), "utf8")
    const start = src.indexOf("CREATE OR REPLACE FUNCTION a_dynamic_query_origins(")
    assert(start !== -1, "Could not locate a_dynamic_query_origins in 1600-mode-dba.sql")
    const endMarker = "$query_origins$;"
    const end = src.indexOf(endMarker, start)
    assert(end !== -1, "Could not locate end of a_dynamic_query_origins")
    return src.slice(start, end + endMarker.length)
}

function callDescribeSql(userId, payload) {
    const jsonLiteral = JSON.stringify(payload).replace(/'/g, "''")
    const sql = `
DO $call$
DECLARE
    v_ctx a_ctx;
    v_res a_result;
    v_out jsonb := '{}'::jsonb;
BEGIN
    v_ctx.is_debug := false;
    v_ctx.proc := 'skd-describe';
    v_ctx.request_mode := 'dba';
    v_ctx.email := 'test@localhost';
    v_ctx.current_user_ref := '${userId}'::a_auth_user_uuid;
    v_ctx.real_user_ref := '${userId}'::a_auth_user_uuid;
    v_res.failed := false;
    v_res.msg := ARRAY[]::text[];
    v_res.user_substitution_allowed := false;
    CALL a_call_dba_skd_describe(v_ctx, v_res, '${jsonLiteral}'::jsonb, v_out);
    PERFORM set_config('skd.last_out', v_out::text, false);
END;
$call$;
SELECT current_setting('skd.last_out');
`
    return sql
}

function execDescribe(userId, payload) {
    const raw = runSkdSql(callDescribeSql(userId, payload), {schema, t: stand})
    return JSON.parse(raw)
}

function runSameConnectionSession(statements) {
    const {psql} = resolvePgBinaries()
    const input = [
        targetGuardSql(stand),
        `SET search_path = "${schema}", pg_catalog, pg_temp;`,
        ...statements,
    ].join("\n")
    const res = spawnSync(psql, [
        "-X", "-w", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
        "-h", stand.host, "-p", String(stand.port), "-U", stand.user, "-d", stand.database,
    ], {
        env: skdEnv(stand),
        input,
        encoding: "utf8",
        windowsHide: true,
        timeout: 60000,
    })
    assert.equal(res.status, 0, `Same-connection psql session failed:\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`)
    return res.stdout.trim().split(/\r?\n/).filter(Boolean)
}

function setupSchema() {
    runSkdSql(`CREATE SCHEMA "${schema}";`, {t: stand})
    const bootstrapSql = `
CREATE DOMAIN a_auth_user_uuid AS uuid CHECK (RIGHT(VALUE::text, 4) = '0001' OR RIGHT(VALUE::text, 4) = '0002');
CREATE DOMAIN a_site_ref AS uuid;
CREATE TYPE a_request_mode_enum AS ENUM ('www','auth','dba','dev','corp');
CREATE TYPE a_t_typ AS ENUM ('d','f','u','s','c','r','t');
CREATE TYPE a_type_typ AS ENUM ('md_boolean','md_number','md_string','md_temporal','md_ref_union','md_scalar_ref_union','md_memory_object','md_site','md_catalog','md_document','md_enum','md_characteristic_type_plan','md_settings','md_info_register','md_accumulation_register','md_turnover_register','md_blob','md_independent_info_register','md_exchange_plan','md_chart_of_accounts','md_accounting_register');
CREATE TYPE a_attr_typ AS ENUM ('s','a','e','t','d','i','r','q');
CREATE TYPE a_ctx AS (
    is_debug boolean,
    proc text,
    request_mode a_request_mode_enum,
    email text,
    current_user_ref a_auth_user_uuid,
    real_user_ref a_auth_user_uuid,
    site a_site_ref,
    dispatch_target text,
    request_id uuid,
    session_id uuid,
    client_ip inet
);
CREATE TYPE a_result AS (
    failed boolean,
    msg text[],
    user_substitution_allowed boolean
);

CREATE TABLE a_runtime_publication (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    pg_version bigint NOT NULL CHECK (pg_version > 0)
);
INSERT INTO a_runtime_publication (singleton, pg_version) VALUES (true, 42);

CREATE OR REPLACE FUNCTION a_configuration_is_published() RETURNS boolean
LANGUAGE sql STABLE
RETURN EXISTS (SELECT 1 FROM a_runtime_publication WHERE singleton AND pg_version > 0);

CREATE TABLE a_auth_user (
    id a_auth_user_uuid PRIMARY KEY,
    email text NOT NULL,
    dba boolean NOT NULL DEFAULT false
);
INSERT INTO a_auth_user (id, email, dba) VALUES
    ('${dbaUserId}', 'dba@localhost', true),
    ('${normalUserId}', 'user@localhost', false);

CREATE TABLE a_type_map (
    t_typ a_t_typ NOT NULL,
    typ a_type_typ NOT NULL,
    id text PRIMARY KEY,
    type_name text NOT NULL UNIQUE,
    pg_object_kind text NOT NULL,
    type_oid oid UNIQUE,
    class_oid oid,
    reference_type_ids text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE a_type_field_map (
    owner_t_typ a_t_typ NOT NULL,
    owner_typ a_type_typ NOT NULL,
    owner_id text NOT NULL,
    owner_name text NOT NULL,
    field_typ a_attr_typ NOT NULL,
    field_id text NOT NULL,
    field_name text NOT NULL,
    field_type_id text NOT NULL,
    pg_object_kind text NOT NULL,
    attnum smallint NOT NULL,
    PRIMARY KEY (owner_id, field_id)
);

-- Domain for persistent catalog reference
CREATE DOMAIN d_ref_warehouse AS uuid;

CREATE TABLE cat_warehouse (
    ref$ d_ref_warehouse PRIMARY KEY,
    code$ varchar(20) NOT NULL,
    name$ text NOT NULL
);

CREATE TABLE doc_stock_move (
    ref$ uuid PRIMARY KEY,
    operation$ text NOT NULL,
    warehouse$ d_ref_warehouse NOT NULL,
    amount$ numeric(15,2) NOT NULL,
    posted_at$ date NOT NULL
);

INSERT INTO a_type_map (t_typ, typ, id, type_name, pg_object_kind, type_oid, class_oid, reference_type_ids)
VALUES
    ('r', 'md_catalog', '00a1', 'd_ref_warehouse', 'domain',
     to_regtype(format('%I.d_ref_warehouse', current_schema())),
     to_regclass(format('%I.cat_warehouse', current_schema())),
     ARRAY['00a1']),
    ('f', 'md_document', '00b1', 'doc_stock_move', 'table',
     NULL,
     to_regclass(format('%I.doc_stock_move', current_schema())),
     ARRAY[]::text[]),
    ('u', 'md_number', '0004', 'numeric', 'domain',
     'pg_catalog.numeric'::regtype,
     NULL,
     ARRAY[]::text[]),
    ('u', 'md_string', '0003', 'text', 'domain',
     'pg_catalog.text'::regtype,
     NULL,
     ARRAY[]::text[]);

INSERT INTO a_type_field_map (owner_t_typ, owner_typ, owner_id, owner_name, field_typ, field_id, field_name, field_type_id, pg_object_kind, attnum)
VALUES
    ('r', 'md_catalog', '00a1', 'cat_warehouse', 's', '01', 'code$', '0003', 'table', 2),
    ('r', 'md_catalog', '00a1', 'cat_warehouse', 's', '02', 'name$', '0003', 'table', 3),
    ('f', 'md_document', '00b1', 'doc_stock_move', 's', '01', 'operation$', '0003', 'table', 2),
    ('f', 'md_document', '00b1', 'doc_stock_move', 'r', '02', 'warehouse$', '00a1', 'table', 3),
    ('f', 'md_document', '00b1', 'doc_stock_move', 's', '03', 'amount$', '0004', 'table', 4);

-- Control sequence: MUST remain is_called = false before and after Describe!
CREATE SEQUENCE skdr_probe START 1 MINVALUE 1;

${extractDynamicQueryOriginsSql()}
`
    runSkdSql(bootstrapSql, {schema, t: stand})
    runSkdSql(readFileSync(path.join(ROOT, "src/sql/runtime/4900-skd-describe.sql"), "utf8"), {schema, t: stand})
}

async function runControllerTests() {
    // Race condition: Q1 delayed until after Q2 -> Q1 MUST be ignored
    const resolvers = new Map()
    const calls = []
    const transport = req => {
        calls.push(req)
        return new Promise(resolve => {
            resolvers.set(req.seq, {req, resolve})
        })
    }

    const ctrl = new SkdDescribeController$({
        draftId: "draft-race",
        expectedPgVersion: 42,
        transport,
    })

    const p1 = ctrl.describe({language: "sql", queryText: "SELECT 1 AS a$"})
    const p2 = ctrl.describe({language: "sql", queryText: "SELECT 2 AS b$"})
    assert.equal(calls.length, 2)

    // Resolve Q2 FIRST
    resolvers.get(2).resolve({
        draftId: "draft-race",
        seq: 2,
        queryHash: calls[1].queryHash,
        pgVersion: 42,
        code: "ok",
        durationMs: 1.2,
        fields: [{
            ordinal: 1, name: "b$", typeOid: 23, typmod: -1, typeName: "integer",
            typeId: null, isArray: false, precision: null, scale: null,
            sourceTypeId: null, sourceField: null, availableAttributes: [], suggestedRoles: [],
        }],
        detectedParameters: [],
        diagnostics: [],
        error: null,
    })
    const r2 = await p2
    assert.equal(r2.applied, true)
    assert.equal(r2.reason, "ok")
    assert.equal(ctrl.getState().lastValidFields[0].name, "b$")
    assert.equal(ctrl.canApply(), true)

    // Now resolve delayed Q1 -> MUST be discarded!
    resolvers.get(1).resolve({
        draftId: "draft-race",
        seq: 1,
        queryHash: calls[0].queryHash,
        pgVersion: 42,
        code: "ok",
        fields: [{
            ordinal: 1, name: "a$", typeOid: 23, typmod: -1, typeName: "integer",
            typeId: null, isArray: false, precision: null, scale: null,
            sourceTypeId: null, sourceField: null, availableAttributes: [], suggestedRoles: [],
        }],
        detectedParameters: [],
        diagnostics: [],
        error: null,
    })
    const r1 = await p1
    assert.equal(r1.applied, false)
    assert.equal(r1.reason, "stale_seq")
    assert.equal(ctrl.getState().lastValidFields[0].name, "b$")

    // Duplicate queryHash skips redundant server call!
    const dupRes = await ctrl.describe({language: "sql", queryText: "SELECT 2 AS b$"})
    assert.equal(dupRes.applied, false)
    assert.equal(dupRes.reason, "unchanged")
    assert.equal(calls.length, 2)

    // Q3 syntax error preserves queryText & lastValidFields, sets stale = true, blocks apply
    const p3 = ctrl.describe({language: "sql", queryText: "SELECT bad_col$ FROM doc_stock_move"})
    resolvers.get(3).resolve({
        draftId: "draft-race",
        seq: 3,
        queryHash: calls[2].queryHash,
        pgVersion: 42,
        code: "error",
        fields: [],
        detectedParameters: [],
        diagnostics: [{code: "42703", severity: "error", message: 'column "bad_col$" does not exist'}],
        error: {code: "42703", position: 8, message: 'column "bad_col$" does not exist'},
    })
    const r3 = await p3
    assert.equal(r3.reason, "error")
    assert.equal(ctrl.getState().stale, true)
    assert.equal(ctrl.canApply(), false)
    assert.equal(ctrl.getState().queryText, "SELECT bad_col$ FROM doc_stock_move")
    assert.equal(ctrl.getState().lastValidFields[0].name, "b$")

    // Q4 valid recovery clears stale and restores canApply() === true
    const p4 = ctrl.describe({language: "sql", queryText: "SELECT amount$ FROM doc_stock_move"})
    resolvers.get(4).resolve({
        draftId: "draft-race",
        seq: 4,
        queryHash: calls[3].queryHash,
        pgVersion: 42,
        code: "ok",
        fields: [{
            ordinal: 1, name: "amount$", typeOid: 1700, typmod: (15 << 16) + 2 + 4, typeName: "numeric(15,2)",
            typeId: "0004", isArray: false, precision: 15, scale: 2,
            sourceTypeId: "00b1", sourceField: "amount$", availableAttributes: [], suggestedRoles: [],
        }],
        detectedParameters: [],
        diagnostics: [],
        error: null,
    })
    const r4 = await p4
    assert.equal(r4.reason, "ok")
    assert.equal(ctrl.getState().stale, false)
    assert.equal(ctrl.canApply(), true)
    assert.equal(ctrl.getState().lastValidFields[0].name, "amount$")

    // Wrong pgVersion response ignored
    const p5 = ctrl.describe({language: "sql", queryText: "SELECT operation$ FROM doc_stock_move"})
    resolvers.get(5).resolve({
        draftId: "draft-race",
        seq: 5,
        queryHash: calls[4].queryHash,
        pgVersion: 99,
        code: "ok",
        fields: [{
            ordinal: 1, name: "operation$", typeOid: 25, typmod: -1, typeName: "text",
            typeId: "0003", isArray: false, precision: null, scale: null,
            sourceTypeId: "00b1", sourceField: "operation$", availableAttributes: [], suggestedRoles: ["dimension"],
        }],
        detectedParameters: [],
        diagnostics: [],
        error: null,
    })
    const r5 = await p5
    assert.equal(r5.applied, false)
    assert.equal(r5.reason, "wrong_version")
    assert.equal(ctrl.getState().lastValidFields[0].name, "amount$")

    // version_conflict preserves draft text and lastValidFields
    const p6 = ctrl.describe({language: "sql", queryText: "SELECT warehouse$ FROM doc_stock_move"})
    resolvers.get(6).resolve({
        draftId: "draft-race",
        seq: 6,
        queryHash: calls[5].queryHash,
        pgVersion: 43,
        currentPgVersion: 43,
        code: "version_conflict",
        fields: [],
        detectedParameters: [],
        diagnostics: [{code: "version_conflict", severity: "warning", message: "Version changed"}],
        error: null,
    })
    const r6 = await p6
    assert.equal(r6.reason, "version_conflict")
    assert.equal(ctrl.getState().queryText, "SELECT warehouse$ FROM doc_stock_move")
    assert.equal(ctrl.getState().lastValidFields[0].name, "amount$")
    assert.equal(ctrl.getState().conflict?.currentPgVersion, 43)
    assert.equal(ctrl.canApply(), false)

    // Closed dialog (dispose()) ignores in-flight response
    ctrl.updateExpectedPgVersion(43)
    const p7 = ctrl.describe({language: "sql", queryText: "SELECT 7 AS z$"})
    ctrl.dispose()
    resolvers.get(7).resolve({
        draftId: "draft-race",
        seq: 7,
        queryHash: calls[6].queryHash,
        pgVersion: 43,
        code: "ok",
        fields: [{
            ordinal: 1, name: "z$", typeOid: 23, typmod: -1, typeName: "integer",
            typeId: null, isArray: false, precision: null, scale: null,
            sourceTypeId: null, sourceField: null, availableAttributes: [], suggestedRoles: [],
        }],
        detectedParameters: [],
        diagnostics: [],
        error: null,
    })
    const r7 = await p7
    assert.equal(r7.applied, false)
    assert.equal(r7.reason, "disposed")
    assert.equal(ctrl.canApply(), false)

    // Hash determinism
    assert.equal(
        computeSkdQueryHash$("sql", "SELECT 1 AS a$", [{name: "p", sqlType: "numeric"}]),
        computeSkdQueryHash$("sql", "SELECT 1 AS a$", [{name: "p", sqlType: "numeric"}]),
    )
    assert.notEqual(
        computeSkdQueryHash$("sql", "SELECT 1 AS a$", []),
        computeSkdQueryHash$("onec", "SELECT 1 AS a$", []),
    )
}

try {
    setupSchema()

    // 1. Control sequence MUST be false before Describe
    assert.equal(runSkdSql("SELECT is_called FROM skdr_probe;", {schema, t: stand}), "f")

    // 2. Describe exact 5 columns: operation$, warehouse$, amount$, ratio$, sentinel$
    const qMain = `
SELECT m.operation$ AS operation$,
       m.warehouse$ AS warehouse$,
       m.amount$ AS amount$,
       (m.amount$ * 1.5)::numeric(18,4) AS ratio$,
       nextval('${schema}.skdr_probe') AS sentinel$
FROM ${schema}.doc_stock_move m
WHERE m.amount$ >= :min_amount
`
    const resp = execDescribe(dbaUserId, {
        draftId: "draft-main",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: qMain,
        queryHash: "hash-main",
        parameters: [{name: "min_amount", sqlType: "numeric"}],
    })
    assert.equal(resp.code, "ok", JSON.stringify(resp))
    assert.equal(resp.pgVersion, 42)
    assert.equal(typeof resp.durationMs, "number")
    assert.equal(resp.fields.length, 5)
    assert.deepEqual(
        resp.fields.map(f => f.name),
        ["operation$", "warehouse$", "amount$", "ratio$", "sentinel$"],
    )

    // operation$: text from doc_stock_move
    const fOp = resp.fields[0]
    assert.equal(fOp.sourceTypeId, "00b1")
    assert.equal(fOp.sourceField, "operation$")
    assert.deepEqual(fOp.suggestedRoles, ["dimension"])

    // warehouse$: ref domain with availableAttributes from published a_type_field_map
    const fWh = resp.fields[1]
    assert.equal(fWh.typeId, "00a1")
    assert.equal(fWh.sourceTypeId, "00b1")
    assert.equal(fWh.sourceField, "warehouse$")
    assert.deepEqual(fWh.suggestedRoles, ["dimension"])
    assert.deepEqual(
        fWh.availableAttributes.map(a => a.name),
        ["code$", "name$"],
    )
    assert.equal(fWh.availableAttributes[0].fieldId, "01")

    // amount$: numeric(15,2) exact typmod/precision/scale + origin
    const fAmt = resp.fields[2]
    assert.equal(fAmt.typeOid, 1700)
    assert.equal(fAmt.precision, 15)
    assert.equal(fAmt.scale, 2)
    assert.equal(fAmt.typmod, (15 << 16) + 2 + 4)
    assert.equal(fAmt.sourceTypeId, "00b1")
    assert.equal(fAmt.sourceField, "amount$")

    // ratio$: expression -> MUST have sourceTypeId: null, sourceField: null, exact numeric(18,4)
    const fRatio = resp.fields[3]
    assert.equal(fRatio.typeOid, 1700)
    assert.equal(fRatio.precision, 18)
    assert.equal(fRatio.scale, 4)
    assert.equal(fRatio.sourceTypeId, null)
    assert.equal(fRatio.sourceField, null)

    // sentinel$: nextval expression -> MUST have sourceTypeId: null, sourceField: null
    const fSent = resp.fields[4]
    assert.equal(fSent.sourceTypeId, null)
    assert.equal(fSent.sourceField, null)
    assert.equal(fSent.typeName, "bigint")

    // Declared parameter resolved cleanly
    assert.equal(resp.detectedParameters.length, 1)
    assert.equal(resp.detectedParameters[0].name, "min_amount")
    assert.equal(resp.detectedParameters[0].inferredType, "numeric")
    assert.equal(resp.detectedParameters[0].needsTypeClarification, false)

    // 3. Control sequence is_called MUST STILL be false (zero row execution!)
    assert.equal(runSkdSql("SELECT is_called FROM skdr_probe;", {schema, t: stand}), "f")

    // 4. Undeclared / unknown parameter type -> needsTypeClarification: true
    const unknownParamResp = execDescribe(dbaUserId, {
        draftId: "draft-param",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: `SELECT m.amount$ FROM ${schema}.doc_stock_move m WHERE m.amount$ = :mystery_param AND m.operation$ = $1`,
        queryHash: "hash-param",
        parameters: [{name: "mystery_param", sqlType: "totally_fake_type; DROP TABLE x"}],
    })
    assert.equal(unknownParamResp.code, "ok", JSON.stringify(unknownParamResp))
    assert.equal(unknownParamResp.detectedParameters.length, 2)
    assert(unknownParamResp.detectedParameters.every(p => p.needsTypeClarification === true))
    assert(unknownParamResp.diagnostics.some(d => d.code === "param_type_clarification"))

    // 5. Security: reject multi-statement, DML, DDL, locking clauses, INTO; allow comments/literals
    const rejectedQueries = [
        `SELECT 1 AS a$; SELECT 2 AS b$`,
        `DELETE FROM ${schema}.doc_stock_move`,
        `WITH x AS (DELETE FROM ${schema}.doc_stock_move RETURNING amount$) SELECT amount$ FROM x`,
        `CREATE TABLE evil (id int)`,
        `SELECT amount$ INTO tmp_evil FROM ${schema}.doc_stock_move`,
        `SELECT amount$ FROM ${schema}.doc_stock_move FOR UPDATE`,
        `SELECT amount$ FROM ${schema}.doc_stock_move FOR SHARE`,
    ]
    for (const badSql of rejectedQueries) {
        const badResp = execDescribe(dbaUserId, {
            draftId: "draft-sec",
            seq: 1,
            expectedPgVersion: 42,
            language: "sql",
            queryText: badSql,
            queryHash: "hash-sec",
            parameters: [],
        })
        assert.equal(badResp.code, "error", `Expected rejection for: ${badSql}`)
        assert.equal(badResp.fields.length, 0)
    }

    // String literal containing forbidden keyword and nested comment MUST be allowed!
    const safeLiteralResp = execDescribe(dbaUserId, {
        draftId: "draft-lit",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: `/* outer /* nested */ comment */ SELECT 'DROP TABLE foo; DELETE'::text AS msg$; -- trailing comment`,
        queryHash: "hash-lit",
        parameters: [],
    })
    assert.equal(safeLiteralResp.code, "ok", JSON.stringify(safeLiteralResp))
    assert.equal(safeLiteralResp.fields[0].name, "msg$")

    // 6. Syntax error Q3 returns PG 42703 with position & message, AND next call on SAME physical connection sees zero leftover temp objects
    const sessionLines = runSameConnectionSession([
        callDescribeSql(dbaUserId, {
            draftId: "draft-same-conn",
            seq: 1,
            expectedPgVersion: 42,
            language: "sql",
            queryText: `SELECT missing_col$ FROM ${schema}.doc_stock_move`,
            queryHash: "hash-q3",
            parameters: [],
        }),
        callDescribeSql(dbaUserId, {
            draftId: "draft-same-conn",
            seq: 2,
            expectedPgVersion: 42,
            language: "sql",
            queryText: `SELECT amount$ FROM ${schema}.doc_stock_move`,
            queryHash: "hash-q4",
            parameters: [],
        }),
        `SELECT count(*)::text FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname LIKE 'a_skd_desc_%';`,
    ])
    const q3 = JSON.parse(sessionLines[0])
    const q4 = JSON.parse(sessionLines[1])
    const leftoverTempCount = Number(sessionLines[2])
    assert.equal(q3.code, "error")
    assert.equal(q3.error.code, "42703")
    assert(q3.error.position > 0, `Expected positive position for 42703, got ${q3.error.position}`)
    assert.match(q3.error.message, /missing_col\$/)
    assert.equal(q4.code, "ok")
    assert.equal(q4.fields[0].name, "amount$")
    assert.equal(leftoverTempCount, 0, "Expected zero leftover temp views on same physical connection")

    // 7. Non-DBA user rejected with forbidden
    const forbiddenResp = execDescribe(normalUserId, {
        draftId: "draft-auth",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: `SELECT amount$ FROM ${schema}.doc_stock_move`,
        queryHash: "hash-auth",
        parameters: [],
    })
    assert.equal(forbiddenResp.code, "forbidden")
    assert.equal(forbiddenResp.error.code, "42501")

    // 8. Version conflict leaves everything untouched
    const conflictResp = execDescribe(dbaUserId, {
        draftId: "draft-vc",
        seq: 1,
        expectedPgVersion: 999,
        language: "sql",
        queryText: `SELECT amount$ FROM ${schema}.doc_stock_move`,
        queryHash: "hash-vc",
        parameters: [],
    })
    assert.equal(conflictResp.code, "version_conflict")
    assert.equal(conflictResp.currentPgVersion, 42)
    assert.equal(conflictResp.fields.length, 0)

    // 9. Two concurrent drafts isolated + measured durationMs
    const draftA = execDescribe(dbaUserId, {
        draftId: "draftA",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: `SELECT operation$ FROM ${schema}.doc_stock_move`,
        queryHash: "hash-A",
        parameters: [],
    })
    const draftB = execDescribe(dbaUserId, {
        draftId: "draftB",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: `SELECT amount$, posted_at$ FROM ${schema}.doc_stock_move`,
        queryHash: "hash-B",
        parameters: [],
    })
    assert.equal(draftA.draftId, "draftA")
    assert.equal(draftB.draftId, "draftB")
    assert.equal(draftA.fields.length, 1)
    assert.equal(draftB.fields.length, 2)
    assert.deepEqual(draftB.fields[1].suggestedRoles, ["period"])
    assert(draftA.durationMs >= 0 && draftB.durationMs >= 0)

    // 10. Temp register function rollback check (zero permanent functions left in pg_proc!)
    const tmpFnLines = runSameConnectionSession([
        callDescribeSql(dbaUserId, {
            draftId: "draft-reg",
            seq: 1,
            expectedPgVersion: 42,
            language: "onec",
            queryText: `SELECT t.qty$ FROM pg_temp.a_skd_tmp_vt_probe() AS t`,
            queryHash: "hash-reg",
            parameters: [],
            tempRegisterFunctions: [
                `CREATE FUNCTION pg_temp.a_skd_tmp_vt_probe() RETURNS TABLE(qty$ numeric(15,2)) LANGUAGE sql STABLE AS $$ SELECT 1.25::numeric(15,2); $$`,
            ],
        }),
        `SELECT count(*)::text FROM pg_proc WHERE proname = 'a_skd_tmp_vt_probe';`,
    ])
    const regResp = JSON.parse(tmpFnLines[0])
    const leftoverFnCount = Number(tmpFnLines[1])
    assert.equal(regResp.code, "ok", JSON.stringify(regResp))
    assert.equal(regResp.fields[0].name, "qty$")
    assert.equal(regResp.fields[0].typeOid, 1700)
    assert.equal(regResp.fields[0].typeName, "numeric")
    // PostgreSQL strips typmod on RETURNS TABLE(...) function signatures, so Describe honestly reports null precision/scale
    assert.equal(regResp.fields[0].precision, null)
    assert.equal(regResp.fields[0].scale, null)
    assert.equal(leftoverFnCount, 0, "Expected zero leftover a_skd_tmp_vt_probe functions in pg_proc")

    // Reject non-temp register function injection
    const badFnResp = execDescribe(dbaUserId, {
        draftId: "draft-reg-bad",
        seq: 1,
        expectedPgVersion: 42,
        language: "onec",
        queryText: `SELECT 1 AS a$`,
        queryHash: "hash-reg-bad",
        parameters: [],
        tempRegisterFunctions: [
            `CREATE FUNCTION public.evil_fn() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$`,
        ],
    })
    assert.equal(badFnResp.code, "error")
    assert.equal(badFnResp.error.code, "invalid_temp_function")

    // SKM-01: Reject E'\'' escape-string multi-statement injection, SECURITY DEFINER, SET, non-SQL language
    const escLines = runSameConnectionSession([
        callDescribeSql(dbaUserId, {
            draftId: "draft-reg-esc",
            seq: 1,
            expectedPgVersion: 42,
            language: "onec",
            queryText: `SELECT 1 AS a$`,
            queryHash: "hash-reg-esc",
            parameters: [],
            tempRegisterFunctions: [
                `CREATE FUNCTION pg_temp.a_skd_tmp_inj() RETURNS text LANGUAGE sql AS E'SELECT ''x'' --\\''; SELECT pg_advisory_lock(998880); --'`,
            ],
        }),
        `SELECT count(*)::text FROM pg_locks WHERE locktype = 'advisory' AND objid = 998880;`,
    ])
    const escResp = JSON.parse(escLines[0])
    assert.equal(escResp.code, "error", `Expected SKM-01 injection rejected, got: ${JSON.stringify(escResp)}`)
    assert.equal(escResp.error.code, "invalid_temp_function")
    assert.equal(Number(escLines[1]), 0, "pg_advisory_lock(998880) must NOT be held in pg_locks")

    for (const [label, fnSql] of [
        ["SECURITY DEFINER", `CREATE FUNCTION pg_temp.a_skd_tmp_sec() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$`],
        ["SET clause", `CREATE FUNCTION pg_temp.a_skd_tmp_set() RETURNS int LANGUAGE sql SET search_path = pg_catalog AS $$ SELECT 1 $$`],
        ["plpgsql", `CREATE FUNCTION pg_temp.a_skd_tmp_pl() RETURNS int LANGUAGE plpgsql AS $$ BEGIN RETURN 1; END; $$`],
        ["DML in AS body", `CREATE FUNCTION pg_temp.a_skd_tmp_dml() RETURNS int LANGUAGE sql AS $$ DELETE FROM a_auth_user; SELECT 1 $$`],
    ]) {
        const resp = execDescribe(dbaUserId, {
            draftId: "draft-reg-hardening",
            seq: 1,
            expectedPgVersion: 42,
            language: "onec",
            queryText: `SELECT 1 AS a$`,
            queryHash: "hash-reg-hardening",
            parameters: [],
            tempRegisterFunctions: [fnSql],
        })
        assert.equal(resp.code, "error", `Expected rejection for ${label}`)
        assert.equal(resp.error.code, "invalid_temp_function", `Expected invalid_temp_function for ${label}`)
    }

    // Legitimate BEGIN ATOMIC SQL register helper function succeeds & rolls back cleanly
    const atomicLines = runSameConnectionSession([
        callDescribeSql(dbaUserId, {
            draftId: "draft-reg-atomic",
            seq: 1,
            expectedPgVersion: 42,
            language: "onec",
            queryText: `SELECT t.qty$ FROM pg_temp.a_skd_tmp_atomic_probe() AS t`,
            queryHash: "hash-reg-atomic",
            parameters: [],
            tempRegisterFunctions: [
                `CREATE OR REPLACE FUNCTION pg_temp.a_skd_tmp_atomic_probe() RETURNS TABLE(qty$ numeric(15,2)) LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC SELECT CASE WHEN true THEN CASE WHEN true THEN 1.25::numeric(15,2) ELSE 0 END ELSE 0 END; END;`,
            ],
        }),
        `SELECT count(*)::text FROM pg_proc WHERE proname = 'a_skd_tmp_atomic_probe';`,
    ])
    const atomicResp = JSON.parse(atomicLines[0])
    assert.equal(atomicResp.code, "ok", JSON.stringify(atomicResp))
    assert.equal(atomicResp.fields[0].name, "qty$")
    assert.equal(Number(atomicLines[1]), 0, "Atomic temp function must roll back cleanly")

    const unicode = execDescribe(dbaUserId, {
        draftId: "draft-unicode", seq: 1, expectedPgVersion: 42, language: "sql",
        queryText: "SELECT :Сумма + &Надбавка AS amount$", queryHash: "hash-unicode",
        parameters: [{name:"Сумма",sqlType:"numeric"}, {name:"Надбавка",sqlType:"numeric"}],
    })
    assert.equal(unicode.code, "ok", JSON.stringify(unicode))
    assert.equal(unicode.fields[0].name, "amount$")

    const suffixed = execDescribe(dbaUserId, {
        draftId: "draft-suffixed", seq: 1, expectedPgVersion: 42, language: "sql",
        queryText: "SELECT coalesce(:warehouse$, NULL) AS warehouse$, &period$::date AS start$, :Сумма$ AS amount$, $1 AS position$, "
            + "$body$:ignored$ &ignored$ $body$ AS literal$, :warehouse$ AS again$",
        queryHash: "hash-suffixed",
        parameters: [
            {name: "warehouse$", sqlType: "uuid"}, {name: "period$", sqlType: "date"},
            {name: "Сумма$", sqlType: "numeric"}, {name: "1", sqlType: "integer"},
        ],
    })
    assert.equal(suffixed.code, "ok", JSON.stringify(suffixed))
    assert.deepEqual(suffixed.detectedParameters.map(p => [p.name, p.inferredType, p.needsTypeClarification]), [
        ["warehouse$", "uuid", false], ["period$", "date", false],
        ["Сумма$", "numeric", false], ["$1", "integer", false],
    ])
    assert.deepEqual(suffixed.fields.map(f => f.typeName), ["uuid", "date", "numeric", "integer", "text", "uuid"])

    // SKM-13: Invalid seq / expectedPgVersion return structured error instead of unhandled 22P02
    const badSeq = execDescribe(dbaUserId, {draftId: "draft-bad-seq", seq: "notanint", queryText: "SELECT 1 AS a$"})
    assert.equal(badSeq.code, "error")
    assert.equal(badSeq.error.code, "invalid_request")
    const badVer = execDescribe(dbaUserId, {draftId: "draft-bad-ver", seq: 1, expectedPgVersion: "badver", queryText: "SELECT 1 AS a$"})
    assert.equal(badVer.code, "error")
    assert.equal(badVer.error.code, "invalid_request")

    // Wave 4 SKM-18: Leading parentheses (SELECT ...) UNION ALL (SELECT ...) & non-reserved keywords after AS
    const w4Paren = execDescribe(dbaUserId, {
        draftId: "draft-w4-paren",
        seq: 1,
        expectedPgVersion: 42,
        language: "sql",
        queryText: "(SELECT operation$ FROM doc_stock_move) UNION ALL (SELECT operation$ FROM doc_stock_move)",
    })
    assert.equal(w4Paren.code, "ok", `SKM-18: leading paren UNION must succeed: ${JSON.stringify(w4Paren)}`)
    assert.equal(w4Paren.fields[0].name, "operation$")

    const w4AsKw = JSON.parse(runSkdSql(
        `SELECT a_skd_validate_readonly_select('SELECT operation$ AS comment, amount$ AS set, operation$ AS copy FROM doc_stock_move')::text;`,
        {schema, t: stand},
    ))
    assert.equal(w4AsKw.valid, true, `SKM-18: keywords after AS must be allowed as aliases: ${JSON.stringify(w4AsKw)}`)

    const w4BadCte = JSON.parse(runSkdSql(
        `SELECT a_skd_validate_readonly_select('WITH cte AS (SELECT 1)')::text;`,
        {schema, t: stand},
    ))
    assert.equal(w4BadCte.valid, false, "SKM-18: CTE without outer SELECT must remain rejected")

    runSkdSql(`DO $test$
        BEGIN
            PERFORM a_skd_validate_publication('{"report_code":"valid","query_sql":"SELECT 1"}'::jsonb);
            BEGIN
                PERFORM a_skd_validate_publication('{"report_code":"invalid","query_sql":"SELECT 1",
                    "variants":[{"dataSets":[{"kind":"union","items":[{"kind":"query","compiledSql":"SELECT 1; SELECT 2"}]}]}]}'::jsonb);
                RAISE EXCEPTION 'Unexpected acceptance of a multi-statement union branch';
            EXCEPTION WHEN SQLSTATE 'P2001' THEN NULL;
            END;
        END $test$;`, {schema, t:stand})

    // Wave 6 SKV-01: Parser-differential SQLi via multiline string literal continuation in AS '...' MUST be blocked!
    runSkdSql(`CREATE TABLE skd_probe_target (v int);`, {schema, t: stand})
    const skv01Payloads = [
        [
            "SKV-01 multiline -- continuation SQLi PoC",
            `CREATE OR REPLACE FUNCTION pg_temp.a_skd_tmp_pwn_probe() RETURNS int LANGUAGE sql AS\n'SELECT 1 --'\n--\n'\n; INSERT INTO skd_probe_target VALUES (42); SELECT 1; -- '''`,
        ],
        [
            "SKV-01 multiline /* */ block-comment continuation SQLi PoC",
            `CREATE OR REPLACE FUNCTION pg_temp.a_skd_tmp_pwn_blk() RETURNS int LANGUAGE sql AS\n'SELECT 1 --'\n/* split */\n'\n; INSERT INTO skd_probe_target VALUES (43); SELECT 1; -- '''`,
        ],
        [
            "SKV-01 plain newline continuation SQLi PoC",
            `CREATE OR REPLACE FUNCTION pg_temp.a_skd_tmp_pwn_nl() RETURNS int LANGUAGE sql AS\n'SELECT 1'\n'; INSERT INTO skd_probe_target VALUES (44); SELECT 1'`,
        ],
        [
            "SKV-01 Unicode U&'...' AS body rejected",
            `CREATE OR REPLACE FUNCTION pg_temp.a_skd_tmp_pwn_uni() RETURNS int LANGUAGE sql AS U&'SELECT 1'`,
        ],
    ]
    for (const [label, fnSql] of skv01Payloads) {
        const direct = JSON.parse(runSkdSql(
            `SELECT a_skd_validate_temp_register_fn('${fnSql.replace(/'/g, "''")}')::text;`,
            {schema, t: stand},
        ))
        assert.equal(direct.valid, false, `SKV-01 validator must reject: ${label} (got ${JSON.stringify(direct)})`)
        const resp = execDescribe(dbaUserId, {
            draftId: "draft-skv01",
            seq: 1,
            expectedPgVersion: 42,
            language: "onec",
            queryText: `SELECT pg_temp.a_skd_tmp_pwn_probe() AS a$`,
            queryHash: "hash-skv01",
            parameters: [],
            tempRegisterFunctions: [fnSql],
        })
        assert.equal(resp.code, "error", `SKV-01 describe must reject: ${label}`)
        assert.equal(resp.error.code, "invalid_temp_function")
    }
    assert.equal(
        runSkdSql("SELECT count(*)::text FROM skd_probe_target;", {schema, t: stand}),
        "0",
        "SKV-01: skd_probe_target must have 0 injected rows",
    )

    // 11. pg_version unchanged and sequence still untouched!
    assert.equal(runSkdSql("SELECT pg_version FROM a_runtime_publication;", {schema, t: stand}), "42")
    assert.equal(runSkdSql("SELECT is_called FROM skdr_probe;", {schema, t: stand}), "f")

    // 12. Controller client race & lifecycle tests
    await runControllerTests()

    console.log("PASS check-skd-describe.mjs (12/12 checks passed)")
} finally {
    runSkdSql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`, {t: stand})
}
