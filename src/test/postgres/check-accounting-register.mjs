import assert from "node:assert/strict"
import {checkUnrestrictedAccounting, checkAccountingReadPolicies} from "./accounting-read-policies.mjs"
import {wideModel, checkWideTotals} from "./accounting-wide.mjs"
import {checkAccountingDependencies} from "./accounting-dependencies.mjs"
import {checkAccountingRebuild} from "./accounting-rebuild.mjs"
import {checkAccountingParents, checkAccountingMissingRecorder, checkAccountingRecordEvents} from "./accounting-record-events.mjs"
import {rmSync} from "node:fs"
import {compileRegisterQuery$} from "../../platform/configurator/register-query-compiler.ts"
import {accountingPublication, buildSyntheticModel, installAccountingRuntime} from "./accounting-model.mjs"
import {accountingSession, accountingSql, accountingStand, createAccountingSchema, dropAccountingSchema} from "./accounting-stand.mjs"

function ql(v) {
    if (v === null || v === undefined) return "NULL"
    return `'${String(v).replaceAll("'", "''")}'`
}

function compileTempQuery(schema, types, sqlText, params) {
    const cParams = params.map(p => ({name: p.name, typeName: p.typeName, typeId: p.typeId, required: false, isList: !!p.isList}))
    const compiled = compileRegisterQuery$(sqlText, schema, cParams, types)
    const paramObj = {}
    for (const p of params) paramObj[p.name] = p.jsonVal
    const inlined = compiled.query.replaceAll("$2::jsonb", `(${ql(JSON.stringify(paramObj))}::jsonb)`)
    const domains = compiled.functions
        .filter(f => f.discriminatorName)
        .map(f => `CREATE DOMAIN pg_temp."${f.discriminatorName}" AS boolean;`)
        .join("\n")
    const scopes = compiled.functions.filter(f => f.accessQuery).map(f => `DO $test_scope$
        BEGIN
            INSERT INTO a_generated_register_domain_map(domain_name) VALUES (${ql(f.discriminatorName)}) ON CONFLICT DO NOTHING;
            IF EXISTS (SELECT FROM a_generated_register_domain_map WHERE domain_name=${ql(f.discriminatorName)} AND access_oid IS NULL) THEN
                CALL a_accounting_define_scope(${ql(f.discriminatorName)}, ${ql(f.accessQuery)});
            END IF;
        END $test_scope$;`).join("\n")
    let fnDefs = compiled.functions.map(f => f.sql).join("\n")
    let finalSql = inlined
    for (const f of compiled.functions) {
        fnDefs = fnDefs
            .replaceAll(`"${schema}"."${f.name}"`, `pg_temp."${f.name}"`)
            .replaceAll(`${schema}."${f.name}"`, `pg_temp."${f.name}"`)
            .replaceAll(`${schema}.${f.name}`, `pg_temp.${f.name}`)
        if (f.discriminatorName) {
            fnDefs = fnDefs
                .replaceAll(`"${schema}"."${f.discriminatorName}"`, `pg_temp."${f.discriminatorName}"`)
                .replaceAll(`${schema}."${f.discriminatorName}"`, `pg_temp."${f.discriminatorName}"`)
                .replaceAll(`::"${f.discriminatorName}"`, `::pg_temp."${f.discriminatorName}"`)
            finalSql = finalSql
                .replaceAll(`"${schema}"."${f.discriminatorName}"`, `pg_temp."${f.discriminatorName}"`)
                .replaceAll(`${schema}."${f.discriminatorName}"`, `pg_temp."${f.discriminatorName}"`)
                .replaceAll(`::"${f.discriminatorName}"`, `::pg_temp."${f.discriminatorName}"`)
        }
        finalSql = finalSql
            .replaceAll(`"${schema}"."${f.name}"`, `pg_temp."${f.name}"`)
            .replaceAll(`${schema}."${f.name}"`, `pg_temp."${f.name}"`)
            .replaceAll(`${schema}.${f.name}`, `pg_temp.${f.name}`)
            .replaceAll(`"${f.name}"(NULL::`, `pg_temp."${f.name}"(NULL::`)
    }
    return {fnDefs: `${domains}\n${scopes}\n${fnDefs}`, finalSql}
}

async function main() {
    const db = accountingStand()
    let modelTmpDir = null
    const owner = createAccountingSchema(db, {bootstrap: true})
    const schemaName = owner.name
    const sql = statement => accountingSql(db, owner, statement)
    try {
        console.log(`=== [1/4] Installing runtime SQL into isolated schema ${schemaName} (OID ${owner.oid}) ===`)
        installAccountingRuntime(sql)

        console.log(`=== [2/4] Publishing synthetic COA + AccountingRegister into ${schemaName} ===`)
        const built = await buildSyntheticModel(schemaName, false, undefined, {
            revise: source => source
                .replace("sys_timestamp, sys_trigger_type,", "sys_timestamp, sys_trigger_type, sys_field_indexing,")
                .replace('description$: "TagDr"', 'description$: "TagDr", indexing$: sys_field_indexing.with_additional_ordering$')
                .replace('description$: "FlagDeptCr"', 'description$: "FlagDeptCr", indexing$: sys_field_indexing.yes$'),
        })
        modelTmpDir = built.tmpDir
        const publication = payload => accountingPublication(schemaName, payload)
        const overloads = [
            "SELECT t.account$, t.amount_balance$ FROM AccountingRegister.t_reg.Balance() t",
            "SELECT t.account$, t.amount_splitted_balance_dr$ FROM AccountingRegister.t_reg.Balance() t",
        ].map(text => compileRegisterQuery$(text, schemaName, [], built.registerQueryTypes))
        const [first, second] = overloads.map(o => o.functions[0])
        assert.notEqual(first.discriminatorName, second.discriminatorName)
        const withFunctions = extra => publication({...built.payload,
            register_functions: [...built.payload.register_functions, ...extra]})
        // SELECT ALLOWED filters rows. The ordinary SELECT must refuse a
        // partial read even with no visible rows and even under count(*).
        const rights = [
            ["Balance", "t.account$, t.amount_balance$"],
            ["Turnovers", "t.account$, t.amount_turnover_dt$"],
            ["BalanceAndTurnovers", "t.account$, t.amount_turnover_dt$"],
            ["DrCrTurnovers", "t.account_dr$, t.amount_turnover$"],
            ["RecordsWithExtDimensions", "t.recorder$, t.amount$"],
        ].map(([op, fields]) => {
            const compile = mode => compileRegisterQuery$(
                `SELECT ${mode} ${fields} FROM AccountingRegister.t_reg.${op}() t`, schemaName, [], built.registerQueryTypes)
            const strict = compile(""), allowed = compile("ALLOWED")
            assert.notEqual(strict.functions[0].signature, allowed.functions[0].signature)
            assert(strict.functions[0].accessQuery)
            assert(!allowed.functions[0].accessQuery)
            return {op, strict, allowed}
        })
        const scopedPublication = withFunctions([first, second, first,
        ...rights.flatMap(({strict, allowed}) => [...strict.functions, ...allowed.functions])])
    sql(scopedPublication)
        const identities = [first,second].map(f => ql(f.signature)).join(",")
        const checked = sql(`
            SET search_path = ${schemaName},pg_catalog,pg_temp;
            SELECT count(*) FROM a_generated_register_function_map f
            JOIN pg_proc p ON p.oid=f.function_oid AND p.oid=to_regprocedure(f.function_identity)
            WHERE f.function_identity IN (${identities}) AND p.prosqlbody IS NOT NULL AND NOT p.prosecdef
                AND p.provolatile='s' AND has_function_privilege('r1_runtime',p.oid,'EXECUTE')
                AND EXISTS (SELECT FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid
                    AND d.refclassid='pg_class'::regclass AND d.refobjid='t_reg'::regclass);`)
        assert.equal(checked,"2")
        assert.throws(() => sql("BEGIN;\n"+withFunctions([first, {...first,sql:first.sql + "\n"}])+"\nROLLBACK;"),
            /Conflicting generated register overload/)
        assert.throws(() => sql("BEGIN;\n"+withFunctions([{...first,discriminatorName:"wrong_shape"}])+"\nROLLBACK;"),
            /Malformed generated register query-shape domain/)
        for (const request of overloads) {
            const count = sql(`BEGIN;
                SET LOCAL search_path = ${schemaName},pg_catalog,pg_temp;
                SET LOCAL ROLE r1_runtime;
                SELECT count(*) FROM (${request.query}) q;
                ROLLBACK;`)
            assert.equal(count, "0")
        }
        console.log("Verified configuration-level SQL overloads, permissions, conflicts and rollback")

        // Discover generated type IDs & catalog IDs
        const metaIds = JSON.parse(sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            SELECT json_build_object(
                'reg_id', (SELECT id FROM a_type_map WHERE type_name='t_reg' AND t_typ='t'),
                'simple_id', (SELECT id FROM a_type_map WHERE type_name='t_simple' AND t_typ='t'),
                'accum_id', (SELECT id FROM a_type_map WHERE type_name='t_accum' AND t_typ='t'),
                'coa_id', (SELECT id FROM a_type_map WHERE type_name='t_coa' AND t_typ='t'),
                'coa2_id', (SELECT id FROM a_type_map WHERE type_name='t_coa2' AND t_typ='t'),
                'dept_id', (SELECT id FROM a_type_map WHERE type_name='t_dept' AND t_typ='t'),
                'coa_ref', (SELECT id FROM a_type_map WHERE type_name='t_coa$_ref' AND t_typ='f'),
                'dept_ref', (SELECT id FROM a_type_map WHERE type_name='t_dept$_ref' AND t_typ='f'),
                'sc_ref', (SELECT id FROM a_type_map WHERE type_name='t_sc_types$_ref' AND t_typ='f'),
                'dba', (SELECT id FROM a_auth_user WHERE email='1@localhost' AND dba)
            )::text;
        `))

        // A register remembers the user's switch independently of the metadata.
        const splitState = `SELECT json_build_array(
            a_accounting_get_totals_state(${ql(metaIds.reg_id)})->'stored_use_splitter',
            a_accounting_get_totals_state(${ql(metaIds.reg_id)})->'splitting_mode',
            a_accounting_get_totals_state(${ql(metaIds.simple_id)})->'stored_use_splitter',
            a_accounting_get_totals_state(${ql(metaIds.simple_id)})->'splitting_mode');`
        const splitModes = sql(`BEGIN;
SET LOCAL search_path = ${schemaName}, pg_catalog, pg_temp;
${splitState}
CALL a_accounting_set_totals_splitting_mode(${ql(metaIds.reg_id)},false);
CALL a_accounting_set_totals_splitting_mode(${ql(metaIds.simple_id)},false);
${scopedPublication}
${splitState}
CALL a_accounting_set_totals_splitting_mode(${ql(metaIds.simple_id)},true);
${splitState}
ROLLBACK;`).split(/\r?\n/).map(line=>JSON.parse(line))
        assert.deepEqual(splitModes, [[true,true,true,false],[false,false,false,false],[false,false,true,false]])
        console.log("Verified stored and effective splitter switches before and after republication")

        console.log(`=== [3/4] Exercising COA checks, posting, slot permutation, all 5 VTs, boundary decode ===`)
        const emptyPosting = `
    empty_m."active$" := false; empty_m."period_adjustment$" := 0;
    empty_m."account_dr$" := a_accounting_empty_uuid(${ql(metaIds.coa_id)});
    empty_m."account_cr$" := a_accounting_empty_uuid(${ql(metaIds.coa_id)});
    empty_m."dept_bal$" := a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_dept' AND t_typ='t'));
    empty_m."flag_dept_dr$" := empty_m."dept_bal$"; empty_m."flag_dept_cr$" := empty_m."dept_bal$";
    empty_m."tag_dr$" := ''; empty_m."tag_cr$" := '';
    empty_m."amount$" := 0; empty_m."qty_dr$" := 0; empty_m."qty_cr$" := 0;
    empty_m."ext_kind_dr1$" := a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_sc_types' AND t_typ='t'));
    empty_m."ext_kind_dr2$" := empty_m."ext_kind_dr1$"; empty_m."ext_kind_cr1$" := empty_m."ext_kind_dr1$"; empty_m."ext_kind_cr2$" := empty_m."ext_kind_dr1$";
    empty_m."ext_val_dr1$" := empty_val; empty_m."ext_val_dr2$" := empty_val;
    empty_m."ext_val_cr1$" := empty_val; empty_m."ext_val_cr2$" := empty_val;`
        const seedAndCrud = `
SET search_path = ${schemaName}, pg_catalog, pg_temp;
DO $$
DECLARE
    ctx a_ctx; res a_result;
    dept1 t_dept; dept2 t_dept;
    bad_coa t_coa; ok_coa t_coa; removed boolean;
    doc1 t_doc; doc2 t_doc; doc3 t_doc;
    a10 uuid; a4101 uuid; a80 uuid; a001 uuid; k_dept uuid; k_note uuid;
    r_m t_reg; empty_m t_reg; rows_m t_reg[];
    original jsonb; invalid jsonb; received jsonb; stamp timestamp;
    empty_val t_sc_val := jsonb_populate_record(NULL::t_sc_val, '{}');
    dec record;
    cnt int;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);

    dept1 := NULL; dept1."code$" := 'D1'; dept1."description$" := 'Sales'; dept1."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, dept1);
    IF res.failed THEN RAISE EXCEPTION 'dept1 save failed: %', res.msg; END IF;

    dept2 := NULL; dept2."code$" := 'D2'; dept2."description$" := 'Ops'; dept2."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, dept2);
    IF res.failed THEN RAISE EXCEPTION 'dept2 save failed: %', res.msg; END IF;

    -- Programmatic assignment preserves the code independently from the input mask.
    BEGIN
    bad_coa := NULL; bad_coa."is_deleted$" := false; bad_coa."code$" := '41-01'; bad_coa."order$" := '41-01'; bad_coa."description$" := 'Bad';
    bad_coa."parent$" := a_accounting_empty_uuid(${ql(metaIds.coa_id)}); bad_coa."ext_dimension_types$" := '{}';
    bad_coa."account_type$" := 0; bad_coa."off_balance$" := false; bad_coa."flag_qty$" := false; bad_coa."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, bad_coa);
    IF res.failed OR NOT EXISTS (SELECT FROM t_coa WHERE "ref$"=bad_coa."ref$" AND "code$"='41-01' AND "order$"='41-01') THEN
        RAISE EXCEPTION 'Programmatic code assignment changed or failed: %', res.msg;
    END IF;

    ok_coa := NULL; ok_coa."is_deleted$" := false; ok_coa."code$" := '002'; ok_coa."order$" := '002'; ok_coa."description$" := 'OffTmp';
    ok_coa."parent$" := a_accounting_empty_uuid(${ql(metaIds.coa_id)}); ok_coa."ext_dimension_types$" := '{}';
    ok_coa."account_type$" := 0; ok_coa."off_balance$" := true; ok_coa."flag_qty$" := false; ok_coa."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, ok_coa);
    IF res.failed THEN RAISE EXCEPTION 'off-balance COA save failed: %', res.msg; END IF;
    IF NOT EXISTS (SELECT FROM t_coa WHERE "ref$"=ok_coa."ref$" AND "code$"='002' AND "off_balance$") THEN
        RAISE EXCEPTION 'Off-balance account did not round-trip';
    END IF;
    RAISE SQLSTATE 'ZX001';
    EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;

    SELECT "ref$" INTO STRICT a10 FROM t_coa WHERE "code$" = '10';
    SELECT "ref$" INTO STRICT a4101 FROM t_coa WHERE "code$" = '41.01';
    SELECT "ref$" INTO STRICT a80 FROM t_coa WHERE "code$" = '80';
    SELECT "ref$" INTO STRICT a001 FROM t_coa WHERE "code$" = '001';
    SELECT "ref$" INTO STRICT k_dept FROM t_sc_types WHERE "code$" = '001';
    SELECT "ref$" INTO STRICT k_note FROM t_sc_types WHERE "code$" = '002';

    doc1 := NULL; doc1."code$" := 'DOC-1'; doc1."date$" := timestamp '2025-02-10 10:00:00'; doc1."is_deleted$" := false; doc1."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, doc1);
    doc2 := NULL; doc2."code$" := 'DOC-2'; doc2."date$" := timestamp '2025-03-15 10:00:00'; doc2."is_deleted$" := false; doc2."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, doc2);
    doc3 := NULL; doc3."code$" := 'DOC-3'; doc3."date$" := timestamp '2025-03-15 10:00:00'; doc3."is_deleted$" := false; doc3."version$" := 0;
    res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, doc3);

${emptyPosting}

    -- Reject mismatched subconto type (number in note/string slot)
    r_m := empty_m; r_m."recorder$" := doc1."ref$"; r_m."rn$" := 1; r_m."period$" := timestamp '2025-02-10 10:00:00';
    r_m."active$" := true; r_m."account_dr$" := a4101; r_m."account_cr$" := a80;
    r_m."dept_bal$" := dept1."ref$"; r_m."amount$" := 100; r_m."qty_dr$" := 5;
    r_m."ext_kind_dr1$" := k_note; r_m."ext_val_dr1$" := jsonb_populate_record(NULL::t_sc_val, '{"n":123}');
    rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
    CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace');
    IF res.failed IS NOT TRUE OR position('Extra dimension value does not match type' in coalesce(res.msg::text,'')) = 0
        OR EXISTS (SELECT FROM t_reg WHERE "recorder$"=doc1."ref$") THEN
        RAISE EXCEPTION 'Expected typed rejection with no movement: %', res.msg;
    END IF;

    BEGIN
        r_m."ext_kind_dr1$" := empty_m."ext_kind_dr1$"; r_m."ext_val_dr1$" := empty_val;
        r_m."dept_bal$" := empty_m."dept_bal$";
        rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace');
        IF res.failed IS NOT TRUE OR position('dept_bal$' in coalesce(res.msg::text,'')) = 0
            OR EXISTS (SELECT FROM t_reg WHERE "recorder$"=doc1."ref$") THEN
            RAISE EXCEPTION 'Expected empty dimension rejection with no movement: %', res.msg;
        END IF;
        r_m."period_adjustment$" := -1;
        rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace', NULL, true);
        IF res.failed OR NOT EXISTS (SELECT FROM t_reg WHERE "recorder$"=doc1."ref$" AND "period_adjustment$"=99
              AND "dept_bal$"=empty_m."dept_bal$") THEN
            RAISE EXCEPTION 'Trusted load or period conversion failed: %', res.msg;
        END IF;
        IF NOT EXISTS (SELECT FROM t_reg WHERE "recorder$" = doc1."ref$"
              AND "ext_kind_dr1$" = k_dept AND ("ext_val_dr1$").r = empty_m."dept_bal$"
              AND "ext_kind_dr2$" = k_note AND ("ext_val_dr2$").s = ''
              AND "ext_kind_cr1$" IS NULL AND "ext_val_cr1$" IS NOT DISTINCT FROM NULL)
           OR (rows_m[1])."ext_kind_cr1$" IS NOT NULL
           OR (rows_m[1])."ext_val_cr1$" IS DISTINCT FROM NULL
           OR (SELECT count(*) FROM t_reg$ed WHERE "recorder$" = doc1."ref$") <> 2 THEN
            RAISE EXCEPTION 'Missing keys must acquire the declared single-type defaults, absent sides stay empty';
        END IF;
        r_m."ext_kind_dr1$" := k_note; r_m."ext_kind_dr2$" := k_dept;
        r_m."dept_bal$" := dept1."ref$";
        r_m."period_adjustment$" := 100;
        rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace');
        IF res.failed OR NOT EXISTS (SELECT FROM t_reg WHERE "recorder$"=doc1."ref$" AND "period_adjustment$"=99) THEN
            RAISE EXCEPTION 'Ordinary period conversion failed: %', res.msg;
        END IF;
        IF NOT EXISTS (SELECT FROM t_reg WHERE "recorder$" = doc1."ref$"
              AND "ext_kind_dr1$" = k_dept AND "ext_val_dr1$" IS NULL AND "ext_val_dr1$" IS DISTINCT FROM NULL
              AND "ext_kind_dr2$" = k_note AND "ext_val_dr2$" IS NULL AND "ext_val_dr2$" IS DISTINCT FROM NULL)
           OR (rows_m[1])."ext_kind_dr1$" IS DISTINCT FROM k_dept
           OR (rows_m[1])."ext_val_dr1$" IS NOT DISTINCT FROM NULL
           OR (SELECT count(*) FROM t_reg$ed WHERE "recorder$" = doc1."ref$" AND "val$" IS NULL
                 AND "val$" IS DISTINCT FROM NULL) <> 2 THEN
            RAISE EXCEPTION 'Explicitly undefined values must survive slot permutation';
        END IF;
        -- A typed zero, false and a real date must survive the wire round trip.
        SELECT "ref$" INTO STRICT r_m."account_dr$" FROM t_coa WHERE "code$"='71';
        SELECT "ref$" INTO STRICT r_m."account_cr$" FROM t_coa WHERE "code$"='72';
        r_m."ext_kind_dr1$" := empty_m."ext_kind_dr1$"; r_m."ext_kind_dr2$" := empty_m."ext_kind_dr2$";
        rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace');
        IF res.failed OR (rows_m[1]."ext_val_dr1$").n IS DISTINCT FROM 0 OR (rows_m[1]."ext_val_dr2$").b IS DISTINCT FROM false
           OR (rows_m[1]."ext_val_cr1$").t IS DISTINCT FROM timestamp '0001-01-01' THEN
            RAISE EXCEPTION 'Missing scalar defaults: %, %', res.msg, rows_m;
        END IF;
        r_m := rows_m[1];
        r_m."ext_val_dr1$" := jsonb_populate_record(NULL::t_sc_val, '{"n":-98765.43}');
        r_m."ext_val_dr2$" := jsonb_populate_record(NULL::t_sc_val, '{"b":true}');
        FOREACH stamp IN ARRAY ARRAY[timestamp '2024-12-31 23:59:58', timestamp '0001-01-01 13:24:56', timestamp '2025-02-01'] LOOP
            r_m."ext_val_cr1$" := jsonb_populate_record(NULL::t_sc_val, jsonb_build_object('t',stamp));
            rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
            CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace');
            IF res.failed OR (rows_m[1]."ext_val_dr1$").n IS DISTINCT FROM -98765.43 OR (rows_m[1]."ext_val_dr2$").b IS DISTINCT FROM true
               OR (rows_m[1]."ext_val_cr1$").t IS DISTINCT FROM stamp OR NOT EXISTS (
                   SELECT FROM t_reg$ed WHERE "recorder$"=doc1."ref$" AND ("val$").t = stamp) THEN
                RAISE EXCEPTION 'Scalar value lost: %, %', res.msg, rows_m;
            END IF;
        END LOOP;
        CALL a_call_json_register_set(ctx, res, ${ql(metaIds.reg_id)}, 'read', doc1."ref$", '[]', original);
        IF res.failed OR original #> '{0,8}' IS DISTINCT FROM '[2,-98765.43]'::jsonb
            OR original #> '{0,10}' IS DISTINCT FROM '[1,1]'::jsonb THEN
            RAISE EXCEPTION 'Scalar wire mismatch: %, %', res.msg, original;
        END IF;
        FOREACH invalid IN ARRAY ARRAY['[2,123.451]'::jsonb,'[2,"-123.454"]','[2,10000000000000]','[2,true]','[2,null]','[1,0]'] LOOP
            res := NULL; res.failed := false;
            CALL a_call_json_register_set(ctx, res, ${ql(metaIds.reg_id)}, 'replace', doc1."ref$",
                jsonb_set(original, '{0,8}', invalid), received);
            IF res.failed IS NOT TRUE OR NOT EXISTS (
                SELECT FROM t_reg WHERE "recorder$"=doc1."ref$" AND ("ext_val_dr1$").n = -98765.43
            ) THEN RAISE EXCEPTION 'Invalid scalar value accepted or changed the movement: %, %', invalid, res.msg; END IF;
        END LOOP;
        RAISE SQLSTATE 'ZX002';
    EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL; END;
    r_m := empty_m; r_m."recorder$" := doc1."ref$"; r_m."rn$" := 1; r_m."period$" := timestamp '2025-02-10 10:00:00';
    r_m."active$" := true; r_m."account_dr$" := a4101; r_m."account_cr$" := a80;
    r_m."amount$" := 100; r_m."qty_dr$" := 5;
    r_m."dept_bal$" := dept1."ref$";

    -- Save doc1 with swapped subconto order [note, dept] -> auto-normalizes to [dept, note]
    r_m."ext_kind_dr1$" := k_note; r_m."ext_val_dr1$" := jsonb_populate_record(NULL::t_sc_val, '{"s":"note-a"}');
    r_m."ext_kind_dr2$" := k_dept; r_m."ext_val_dr2$" := jsonb_populate_record(NULL::t_sc_val, jsonb_build_object('r',dept1."ref$"));
    rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
    CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_m, 'replace');
    IF res.failed THEN RAISE EXCEPTION 'doc1 save failed: %', res.msg; END IF;
    SELECT count(*) INTO cnt FROM t_reg WHERE "recorder$" = doc1."ref$" AND "ext_kind_dr1$" = k_dept AND ("ext_val_dr1$").r = dept1."ref$" AND "ext_kind_dr2$" = k_note;
    IF cnt <> 1 THEN RAISE EXCEPTION 'Expected slot reorder [dept, note]'; END IF;

    -- doc2 & doc3 share timestamp 2025-03-15 with period_adjustment 0 vs 1
    r_m := empty_m; r_m."recorder$" := doc2."ref$"; r_m."rn$" := 1; r_m."period$" := timestamp '2025-03-15 10:00:00';
    r_m."period_adjustment$" := 0; r_m."active$" := true; r_m."account_dr$" := a10; r_m."account_cr$" := a80;
    r_m."dept_bal$" := dept1."ref$"; r_m."tag_dr$" := 'T1'; r_m."amount$" := 40; r_m."qty_dr$" := 2;
    rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
    CALL a_call_save_register_set(ctx, res, doc2."ref$", rows_m, 'replace');
    IF res.failed THEN RAISE EXCEPTION 'doc2 save failed: %', res.msg; END IF;

    r_m."recorder$" := doc3."ref$"; r_m."period_adjustment$" := 1; r_m."dept_bal$" := dept2."ref$"; r_m."amount$" := 60; r_m."qty_dr$" := 3;
    rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
    CALL a_call_save_register_set(ctx, res, doc3."ref$", rows_m, 'replace');
    IF res.failed THEN RAISE EXCEPTION 'doc3 save failed: %', res.msg; END IF;

    -- Exercise the complete selection procedure with two adjustments at the same instant.
    DECLARE
        reg_id text := (SELECT id FROM a_type_map WHERE type_name='t_reg' AND t_typ='t');
        req jsonb := jsonb_build_object('type_id',reg_id,'mode','select','descending',false,
            'start',jsonb_build_object('period','2025-03-15T10:00:00Z','period_adjustment',0,'inclusive',true),
            'end',jsonb_build_object('period','2025-03-15T10:00:00Z','period_adjustment',1,'inclusive',true));
        selected jsonb;
        tag_id text;
        dept_id text;
    BEGIN
        SELECT field_id INTO STRICT tag_id FROM a_type_field_map WHERE owner_id=reg_id
            AND field_name='tag_dr$' AND indexing='WithAdditionalOrdering';
        SELECT field_id INTO STRICT dept_id FROM a_type_field_map WHERE owner_id=reg_id
            AND field_name='flag_dept_cr$' AND indexing='Yes';
        CALL a_call_accounting_records(ctx,res,req||jsonb_build_object('filter',jsonb_build_object('id',tag_id,'value','T1'),
            'order',tag_id,'descending',true),selected);
        ASSERT NOT res.failed AND jsonb_array_length(selected)=2
            AND (selected#>>'{0,-14}')::uuid=doc3.ref$ AND (selected#>>'{1,-14}')::uuid=doc2.ref$,selected::text;
        req:=req||jsonb_build_object('filter',jsonb_build_object('id',dept_id,'value',NULL));
        CALL a_call_accounting_records(ctx,res,jsonb_set(req,'{start,inclusive}','false'),selected);
        ASSERT NOT res.failed AND jsonb_array_length(selected)=1 AND (selected#>>'{0,-14}')::uuid=doc3.ref$,selected::text;
        CALL a_call_accounting_records(ctx,res,jsonb_set(req,'{end,inclusive}','false'),selected);
        ASSERT NOT res.failed AND jsonb_array_length(selected)=1 AND (selected#>>'{0,-14}')::uuid=doc2.ref$,selected::text;
    END;

    -- Decode query boundary with period_adjustment$ & empty recorder UUID (null and typed empty document ref)
    PERFORM set_config('r1.dec_in', (
        SELECT jsonb_build_object(
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period_adjustment$'), 1,
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), '00000000-0000-0000-0000-00000000' || right(doc1."ref$"::text, 4),
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'inclusive$'), true
        )::text
        FROM a_type_map bt WHERE bt.type_name = 'sys_accounting_boundary' AND bt.t_typ = 'c'
    ), false);
    SELECT * INTO dec FROM a_register_decode_query_boundary(
        ${ql(metaIds.reg_id)}, 'balance', 'accounting_boundary',
        current_setting('r1.dec_in')::jsonb
    );
    IF dec.out_period IS DISTINCT FROM timestamp '2025-03-15 10:00:00' OR dec.out_recorder IS NOT NULL OR dec.out_inclusive IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Unexpected decoded accounting boundary (typed empty ref): %', dec;
    END IF;
    PERFORM set_config('r1.dec_in', (
        SELECT jsonb_build_object(
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period_adjustment$'), 1,
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), null::jsonb,
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'inclusive$'), true
        )::text
        FROM a_type_map bt WHERE bt.type_name = 'sys_accounting_boundary' AND bt.t_typ = 'c'
    ), false);
    SELECT * INTO dec FROM a_register_decode_query_boundary(
        ${ql(metaIds.reg_id)}, 'balance', 'accounting_boundary',
        current_setting('r1.dec_in')::jsonb
    );
    IF dec.out_period IS DISTINCT FROM timestamp '2025-03-15 10:00:00' OR dec.out_recorder IS NOT NULL OR dec.out_inclusive IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Unexpected decoded accounting boundary (null ref): %', dec;
    END IF;
    -- ACC2-02: sys_register_boundary & sys_register_document_position MUST succeed on accounting register!
    SELECT * INTO dec FROM a_register_decode_query_boundary(
        ${ql(metaIds.reg_id)}, 'balance', 'boundary',
        (
            SELECT jsonb_build_object(
                (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
                (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), null::jsonb,
                (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'inclusive$'), true
            )
            FROM a_type_map bt WHERE bt.type_name = 'sys_register_boundary' AND bt.t_typ = 'c'
        )
    );
    IF dec.out_period IS DISTINCT FROM timestamp '2025-03-15 10:00:00' OR dec.out_recorder IS NOT NULL OR dec.out_inclusive IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Unexpected decoded sys_register_boundary on accounting register: %', dec;
    END IF;
    SELECT * INTO dec FROM a_register_decode_query_boundary(
        ${ql(metaIds.reg_id)}, 'balance', 'position',
        (
            SELECT jsonb_build_object(
                (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
                (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), doc2."ref$"::text
            )
            FROM a_type_map bt WHERE bt.type_name = 'sys_register_document_position' AND bt.t_typ = 'c'
        )
    );
    IF dec.out_period IS DISTINCT FROM timestamp '2025-03-15 10:00:00' OR dec.out_recorder IS DISTINCT FROM doc2."ref$" THEN
        RAISE EXCEPTION 'Unexpected decoded sys_register_document_position on accounting register: %', dec;
    END IF;
    -- ACC2-02: accounting_boundary MUST fail on non-accounting registers (e.g. md_accumulation_register)
    BEGIN
        PERFORM * FROM a_register_decode_query_boundary(
            ${ql(metaIds.accum_id)}, 'balance', 'accounting_boundary',
            current_setting('r1.dec_in')::jsonb
        );
        RAISE EXCEPTION 'Expected accounting_boundary rejection on non-accounting register';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%only valid for accounting registers%' THEN RAISE; END IF;
    END;
    BEGIN
        PERFORM * FROM a_register_decode_query_boundary(
            ${ql(metaIds.reg_id)}, 'balance', 'accounting_boundary',
            (
                SELECT jsonb_build_object(
                    (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
                    (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period_adjustment$'), 100,
                    (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), null::jsonb,
                    (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'inclusive$'), true
                )
                FROM a_type_map bt WHERE bt.type_name = 'sys_accounting_boundary' AND bt.t_typ = 'c'
            )
        );
        RAISE EXCEPTION 'Expected period_adjustment range failure';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%period_adjustment%' AND SQLERRM NOT LIKE '%range%' THEN RAISE; END IF;
    END;

    -- ACC2-02: End-to-end a_call_www_view_query with BOTH sys_accounting_boundary and sys_register_boundary on t_reg
    DECLARE
        ans_acc jsonb;
        ans_reg jsonb;
        val_j jsonb;
        req_j jsonb;
        acc_amt numeric;
        reg_amt numeric;
    BEGIN
        ctx.site := a_runtime_site_ref(2::smallint);
        ctx.is_debug := true;
        SELECT jsonb_build_object(
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period_adjustment$'), 1,
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), null::jsonb,
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'inclusive$'), true
        ) INTO STRICT val_j FROM a_type_map bt WHERE bt.type_name = 'sys_accounting_boundary' AND bt.t_typ = 'c';
        req_j := jsonb_build_object(
            '1', '00000000-0000-0000-0000-000100d7ffec',
            '2', '[[1],[2]]'::jsonb,
            '3', '{}'::jsonb, '4', '{}'::jsonb, '5', '{}'::jsonb,
            '8', jsonb_build_array(jsonb_build_array('at', jsonb_build_object('kind', 'boundary', 'value', val_j)))
        );
        res := NULL; res.failed := false; ans_acc := NULL;
        CALL a_call_www_view_query(ctx, res, req_j, ans_acc);
        IF res.failed THEN RAISE EXCEPTION 'WWW sys_accounting_boundary view failed: %', res.msg; END IF;
        SELECT sum((r->>3)::numeric) INTO acc_amt FROM jsonb_array_elements(ans_acc->'1') r WHERE (r->>3)::numeric > 0;
        IF acc_amt IS DISTINCT FROM 200 THEN RAISE EXCEPTION 'WWW sys_accounting_boundary (adj=1) expected positive sum 200 (100+40+60), got % (rows=%)', acc_amt, ans_acc->'1'; END IF;

        SELECT jsonb_build_object(
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'period$'), '2025-03-15T10:00:00',
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'recorder$'), null::jsonb,
            (SELECT field_id FROM a_type_field_map WHERE owner_id = bt.id AND field_name = 'inclusive$'), true
        ) INTO STRICT val_j FROM a_type_map bt WHERE bt.type_name = 'sys_register_boundary' AND bt.t_typ = 'c';
        req_j := jsonb_build_object(
            '1', '00000000-0000-0000-0000-000200d7ffec',
            '2', '[[1],[2]]'::jsonb,
            '3', '{}'::jsonb, '4', '{}'::jsonb, '5', '{}'::jsonb,
            '8', jsonb_build_array(jsonb_build_array('at', jsonb_build_object('kind', 'boundary', 'value', val_j)))
        );
        res := NULL; res.failed := false; ans_reg := NULL;
        CALL a_call_www_view_query(ctx, res, req_j, ans_reg);
        IF res.failed THEN RAISE EXCEPTION 'WWW sys_register_boundary view on accounting register failed: %', res.msg; END IF;
        SELECT sum((r->>3)::numeric) INTO reg_amt FROM jsonb_array_elements(ans_reg->'1') r WHERE (r->>3)::numeric > 0;
        IF reg_amt IS DISTINCT FROM 140 THEN RAISE EXCEPTION 'WWW sys_register_boundary (default adj=0) expected positive sum 140 (100+40), got % (rows=%)', reg_amt, ans_reg->'1'; END IF;
        ctx.site := a_runtime_site_ref(1::smallint);
    END;

    -- ACC2-06: Non-correspondence register (t_simple) with accounting_flag$ on balance=true dimension & resource
    DECLARE
        r_s t_simple;
        rows_s t_simple[];
        c_a10 t_coa;
        null_tag_cnt int;
        is_load boolean;
    BEGIN
        -- Reject non-empty flag_tag$ on a80 (flag_qty$ = false)
        r_s := NULL; r_s."recorder$" := doc1."ref$"; r_s."rn$" := 1; r_s."period$" := timestamp '2025-02-10 10:00:00';
        r_s."active$" := true; r_s."account$" := a80; r_s."record_type$" := 0;
        r_s."flag_tag$" := 'DISALLOWED'; r_s."amount_s$" := 10; r_s."qty_s$" := 0;
        r_s."ext_kind1$" := empty_m."ext_kind_dr1$"; r_s."ext_val1$" := empty_val;
        r_s."ext_kind2$" := empty_m."ext_kind_dr1$"; r_s."ext_val2$" := empty_val;
        rows_s := ARRAY[r_s]; res := NULL; res.failed := false; ctx.is_debug := true;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('flag_tag$' IN res.msg::text)=0 THEN RAISE EXCEPTION 'ACC2-06: expected non-empty flag_tag$ on flag_qty$=false account to fail'; END IF;

        -- Reject non-zero qty_s$ on a80 (flag_qty$ = false)
        r_s."flag_tag$" := ''; r_s."qty_s$" := 5;
        rows_s := ARRAY[r_s]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('qty_s$' IN res.msg::text)=0 THEN RAISE EXCEPTION 'ACC2-06: expected non-zero qty_s$ on flag_qty$=false account to fail'; END IF;

        -- Build two debit rows: a80 (flag_qty$=false, empty flag_tag$, qty_s$=0) + a10 (flag_qty$=true, flag_tag$='OK', qty_s$=3)
        r_s."qty_s$" := 0;
        rows_s := ARRAY[r_s];
        r_s."rn$" := 2; r_s."account$" := a10; r_s."flag_tag$" := 'OK'; r_s."amount_s$" := 25; r_s."qty_s$" := 3;
        rows_s := rows_s || r_s;
        -- Both rows are debits. They must fail even when inactive.
        rows_s[1]."active$" := false;
        rows_s[2]."active$" := false;
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('Accounts do not balance' IN res.msg::text)=0 THEN
            RAISE EXCEPTION 'Expected balance check on inactive rows: %',res.msg;
        END IF;
        rows_s[1]."active$" := true;
        FOREACH is_load IN ARRAY ARRAY[false,true] LOOP
            res := NULL; res.failed := false;
            CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace', NULL, is_load);
            IF NOT res.failed OR position('Active flags' IN res.msg::text)=0 THEN
                RAISE EXCEPTION 'Mixed activity, load %: %',is_load,res.msg;
            END IF;
        END LOOP;
        rows_s[2]."active$" := true;
        rows_s[2]."period$" := timestamp '0001-01-01';
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace', NULL, true);
        IF NOT res.failed OR position('Period cannot be empty' IN res.msg::text)=0 THEN
            RAISE EXCEPTION 'Empty period was accepted: %',res.msg;
        END IF;
        rows_s[2]."period$" := r_s."period$";
        -- Loading permits imbalance. Replacement must discard that contribution.
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace', NULL, true);
        IF res.failed OR cardinality(rows_s)<>2 THEN RAISE EXCEPTION 'Load: %',res.msg; END IF;
        r_s."rn$" := 3; r_s."record_type$" := 1;
        SELECT "ref$" INTO STRICT r_s."account$" FROM t_coa WHERE "code$"='41';
        rows_s := rows_s || r_s;
        r_s."rn$" := 4; r_s."flag_tag$" := ''; r_s."amount_s$" := 10; r_s."qty_s$" := 0;
        rows_s := rows_s || r_s;
        -- A disabled dimension is NULL, not an enabled empty value.
        -- Keep the resource and every other group key equal.
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('Accounts do not balance' IN res.msg::text)=0 THEN
            RAISE EXCEPTION 'Expected a balance error on a gated dimension, got %',res.msg;
        END IF;
        rows_s[4]."account$" := a80;
        -- The sum alone is insufficient. Move a credit across each grouping boundary.
        rows_s[3]."flag_tag$" := 'OTHER';
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('Accounts do not balance' IN res.msg::text)=0 THEN RAISE EXCEPTION 'Balance dimension'; END IF;
        rows_s[3]."flag_tag$" := 'OK'; rows_s[3]."period$" := r_s."period$" + interval '1 second';
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('Accounts do not balance' IN res.msg::text)=0 THEN RAISE EXCEPTION 'Balance second'; END IF;
        rows_s[3]."period$" := r_s."period$"; rows_s[3]."qty_s$" := 2;
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF NOT res.failed OR position('Accounts do not balance' IN res.msg::text)=0 THEN RAISE EXCEPTION 'Balance quantity'; END IF;
        rows_s[3]."qty_s$" := 3;
        res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'replace');
        IF res.failed THEN RAISE EXCEPTION 'ACC2-06: valid t_simple save failed: %', res.msg; END IF;
        IF rows_s[1]."flag_tag$" IS NOT NULL OR rows_s[1]."qty_s$" IS NOT NULL
            OR rows_s[2]."flag_tag$" IS DISTINCT FROM 'OK' OR rows_s[2]."qty_s$" IS DISTINCT FROM 3
        THEN RAISE EXCEPTION 'Availability of gated fields'; END IF;

        -- Verify t_simple$at0 masks flag_tag$ to NULL on a80 (flag_qty$=false) and keeps 'OK' on a10
        SELECT count(*) INTO null_tag_cnt FROM "t_simple$at0" WHERE "period$" = timestamp '3999-11-01' AND "account$" = a80 AND "flag_tag$" IS NULL;
        IF null_tag_cnt <> 1 THEN RAISE EXCEPTION 'ACC2-06: expected NULL flag_tag$ in t_simple$at0 for flag_qty$=false account, got %', null_tag_cnt; END IF;

        -- An off-balance debit needs no matching credit. Its local number
        -- starts at one; the stored number follows the four prior movements.
        r_s."rn$" := 1; r_s."record_type$" := 0; r_s."account$" := a001;
        rows_s := ARRAY[r_s]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'append');
        IF res.failed OR cardinality(rows_s)<>0 OR NOT EXISTS (
            SELECT FROM t_simple WHERE "recorder$"=doc1."ref$" AND "rn$"=5 AND "account$"=a001
        ) THEN RAISE EXCEPTION 'Ordinary append failed: %',res.msg; END IF;
        r_s."active$" := false; rows_s := ARRAY[r_s]; res := NULL; res.failed := false;
        CALL a_call_save_register_set(ctx, res, doc1."ref$", rows_s, 'append');
        IF NOT res.failed OR position('Active flags' IN res.msg::text)=0
            OR (SELECT count(*) FROM t_simple WHERE "recorder$"=doc1."ref$")<>5
        THEN RAISE EXCEPTION 'Append changed activity: %', res.msg; END IF;

        -- Disabling a used flag clears the affected fields on both kinds
        -- of register. Re-enabling it does not recover the old quantity.
        FOREACH is_load IN ARRAY ARRAY[false,true] LOOP
            BEGIN
                SELECT * INTO STRICT c_a10 FROM t_coa WHERE "ref$"=a10;
                c_a10."flag_qty$":=false;
                res:=NULL; res.failed:=false;
                CALL a_call_save_obj(ctx,res,c_a10,NULL,is_load);
                IF res.failed OR EXISTS (SELECT FROM t_simple WHERE "account$"=a10 AND ("flag_tag$" IS NOT NULL OR "qty_s$" IS NOT NULL))
                    OR EXISTS (SELECT FROM t_reg WHERE "account_dr$"=a10 AND "qty_dr$" IS NOT NULL)
                    OR EXISTS (SELECT FROM t_reg$at0 WHERE "account$"=a10 AND "qty$"<>0)
                THEN RAISE EXCEPTION 'Disabling accounting flag (load=%): %',is_load,res.msg; END IF;
                c_a10."flag_qty$":=true;
                CALL a_call_save_obj(ctx,res,c_a10,NULL,is_load);
                IF res.failed OR (SELECT sum("qty_dr$") FROM t_reg WHERE "account_dr$"=a10) IS DISTINCT FROM 0
                    OR (SELECT sum("amount$") FROM t_reg WHERE "account_dr$"=a10) IS DISTINCT FROM 100
                THEN RAISE EXCEPTION 'Re-enabling accounting flag (load=%): %',is_load,res.msg; END IF;
                RAISE SQLSTATE 'ZX001';
            EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
        END LOOP;
    END;
END $$;
ANALYZE t_coa, t_reg, "t_reg$ed", "t_reg$at0", "t_reg$at1", "t_reg$at2", "t_reg$ct",
    t_simple, "t_simple$ed", "t_simple$at0", "t_simple$at1", "t_simple$at2";
`
        sql(seedAndCrud)
        const checkAccess = (query, hide) => sql(`
            SET search_path = ${schemaName},pg_catalog,pg_temp;
            BEGIN;
            ${hide ? `CREATE POLICY a_hide_all ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime USING (false);
            CALL a_call_conf_publish_accounting_policies_and_rebuild();` : ""}
            SET LOCAL ROLE r1_runtime;
            SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
            SELECT count(*) FROM (${query}) data;
            ROLLBACK;`)
        for (const {op, strict, allowed} of rights) {
            const count = checkAccess(strict.query, false)
            assert(Number(count) > 0, op)
            assert.equal(checkAccess(allowed.query, false), count, op)
            assert.throws(() => checkAccess(strict.query, true), /Accounting register access denied/, op)
            assert.equal(checkAccess(allowed.query, true), "0", op)
        }
        assert.throws(() => sql(`SET search_path=${schemaName},pg_catalog,pg_temp; SET ROLE r1_runtime;
            SELECT a_accounting_require_scope('unregistered', ARRAY[]::text[]);`),
            /Accounting register access denied/)
        assert.throws(() => sql(`SET search_path=${schemaName},pg_catalog,pg_temp; SET ROLE r1_runtime;
            CALL a_accounting_define_scope('a_rq_shape_0000000000000000', 'SELECT 1::bigint');`),
            /permission denied for procedure/)
        console.log("Verified strict and ALLOWED reads of all five accounting tables")
        checkAccountingReadPolicies(sql, schemaName, metaIds.dba, rights, metaIds.reg_id)
        await checkUnrestrictedAccounting(sql, schemaName, built, scopedPublication)
        checkAccountingRecordEvents(sql)
        checkAccountingMissingRecorder(sql)
        // This check commits unrooted accounts. They must never change the
        // exact list of accounts used below in the visibility assertions.
        const other = createAccountingSchema(db, {bootstrap:true})
        try {
            const linked = statement => accountingSql(db, other, statement)
            installAccountingRuntime(linked)
            const fixture = await buildSyntheticModel(other.name)
            try {
                linked(accountingPublication(other.name, fixture.payload))
                checkAccountingParents(linked)
            } finally {
                rmSync(fixture.tmpDir, {recursive:true,force:true})
            }
        } finally {
            dropAccountingSchema(db,other)
        }
        await checkAccountingDependencies(sql, db, owner, metaIds)

        // Test all 5 compiled VTs via register-query-compiler
        const params = [
            {name: "p", typeName: "sys_timestamp", typeId: "sys_timestamp", jsonVal: "2025-04-01 00:00:00"},
            {name: "b", typeName: "sys_timestamp", typeId: "sys_timestamp", jsonVal: "2025-02-01 00:00:00"},
            {name: "e", typeName: "sys_timestamp", typeId: "sys_timestamp", jsonVal: "2025-04-30 00:00:00"},
            {name: "pos_b", typeName: "sys_accounting_boundary", typeId: "sys_accounting_boundary", jsonVal: '("2025-02-15 00:00:00",0,,t)'},
            {name: "pos_e", typeName: "sys_accounting_boundary", typeId: "sys_accounting_boundary", jsonVal: '("2025-04-15 00:00:00",0,,t)'},
            {name: "pa0", typeName: "sys_accounting_boundary", typeId: "sys_accounting_boundary", jsonVal: '("2025-03-15 10:00:00",0,,t)'},
            {name: "sc", typeName: "t_sc_types$_ref", typeId: metaIds.sc_ref, isList: true, jsonVal: `{${sql(`SET search_path=${schemaName}; SELECT (SELECT ref$ FROM t_sc_types WHERE code$='001')::text || ',' || (SELECT ref$ FROM t_sc_types WHERE code$='002')::text;`)}}`},
        ]
        // The interval check distinguishes Turnovers from the other interval VTs.
        for (const [operation, key] of [
            ["DrCrTurnovers", "account_dr$"], ["BalanceAndTurnovers", "account$"],
            ["RecordsWithExtDimensions", "account_dr$"], ["Turnovers", "account$"],
        ]) {
            const {fnDefs, finalSql} = compileTempQuery(schemaName, built.registerQueryTypes,
                `SELECT T.${key} FROM AccountingRegister.t_reg.${operation}(&e, &b) AS T`, params)
            const reversed = () => sql(`BEGIN;
                ${fnDefs}
                SET LOCAL ROLE r1_runtime;
                SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
                SELECT count(*) FROM (${finalSql}) q;
                ROLLBACK;`)
            if (operation === "Turnovers") assert.equal(reversed(), "0")
            else assert.throws(reversed, /Invalid accounting period: start exceeds end/)
        }
        // A one-sided posting contributes to the correspondence totals under
        // the typed empty account. Compare CT with details and a full rebuild.
        for (const periodicity of ["Month", "Recorder"]) {
            const {fnDefs, finalSql} = compileTempQuery(schemaName, built.registerQueryTypes,
                `SELECT T.account_dr$, T.account_cr$, T.amount_turnover$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, ${periodicity}, AccountDr = &off, , AccountCr = &blank) AS T`,
                [...params, ...["off", "blank"].map((name, i) => ({
                    name, typeId: metaIds.coa_ref, typeName: "t_coa$_ref",
                    jsonVal: sql(`SET search_path=${schemaName}; SELECT ${i ? `a_accounting_empty_uuid(${ql(metaIds.coa_id)})` : `ref$ FROM t_coa WHERE code$='001'`};`),
                }))])
            const result = sql(`
SET search_path = ${schemaName}, pg_catalog, pg_temp;
BEGIN;
CALL a_accounting_set_min_and_max_totals_periods(${ql(metaIds.reg_id)}, timestamp '2025-02-01', timestamp '2025-04-01');
DO $empty$
DECLARE
    ctx a_ctx; res a_result; d1 uuid;
    empty_m t_reg; data t_reg[];
    empty_val t_sc_val := jsonb_populate_record(NULL::t_sc_val, '{}');
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    SELECT "ref$" INTO STRICT d1 FROM t_doc WHERE "code$"='DOC-1';
${emptyPosting}
    SELECT "ref$" INTO STRICT empty_m."account_dr$" FROM t_coa WHERE "code$"='001';
    SELECT "ref$" INTO STRICT empty_m."dept_bal$" FROM t_dept ORDER BY "code$" LIMIT 1;
    empty_m."active$":=true;
    empty_m."recorder$":=d1;
    empty_m."period$":=timestamp '2025-03-15 10:00:00';
    empty_m."amount$":=123;
    empty_m."rn$":=1;
    data:=ARRAY[empty_m];
    res.failed:=false;
    CALL a_call_save_register_set(ctx,res,d1,data,'replace');
    IF res.failed THEN RAISE EXCEPTION 'Off-balance posting: %',res.msg; END IF;
    FOR pass IN 1..2 LOOP
        IF pass=2 THEN CALL a_accounting_recalc_totals(${ql(metaIds.reg_id)}); END IF;
        IF (SELECT sum("amount$") FROM t_reg$ct WHERE "account_dr$"=empty_m."account_dr$"
                AND "account_cr$"=empty_m."account_cr$") IS DISTINCT FROM 123 THEN
            RAISE EXCEPTION 'Missing off-balance CT, pass %',pass;
        END IF;
    END LOOP;
END
$empty$;
${fnDefs}
SET LOCAL ROLE r1_runtime;
SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
SELECT count(*), sum("amount_turnover$")::numeric(21,2) FROM (${finalSql}) q;
ROLLBACK;`)
            assert.equal(result.split(/\r?\n/).pop(), "1|123.00", periodicity)
        }

        // The DrCr lists only constrain positions used on the same side.
        // Types 001 and 003 belong to different accounts. No credit here uses either.
        const pair = sql(`SET search_path=${schemaName};
            SELECT array_agg("ref$" ORDER BY "code$") FROM t_sc_types WHERE "code$" IN ('001','003');`)
        const [dept, metric] = pair.slice(1, -1).split(",")
        const kinds = {typeName: "t_sc_types$_ref", typeId: metaIds.sc_ref, isList: true}
        params.push({...kinds, name: "mixed", jsonVal: pair},
            {...kinds, name: "reverse", jsonVal: `{${metric},${dept}}`})
        {
            const {fnDefs, finalSql} = compileTempQuery(schemaName, built.registerQueryTypes,
                "SELECT T.ext_dimension_dr1$, T.amount_turnover$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, Month) T", params)
            assert.throws(() => sql(`BEGIN;
                CALL a_accounting_set_totals_using(${ql(metaIds.reg_id)},false);
                ${fnDefs}
                SET LOCAL ROLE r1_runtime;
                SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
                SELECT * FROM (${finalSql}) q;`), /Use of totals disabled/)
        }
        const vtChecks = [
            // Both accounts contribute 100. Only the first has the requested pair of kinds.
            // Its second position suppresses amount but keeps quantity. This makes the
            // position relevant to the amount even without an explicit slot in the SELECT.
            ...["Month", "Recorder"].flatMap(period => [
                {
                    vt: `SELECT T.account_dr$, T.amount_turnover$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, ${period}, , &sc) T`,
                    verify: rows => assert.deepEqual(rows.map(r => Number(r.amount_turnover$)), [100]),
                },
                {
                    vt: `SELECT T.account_dr$, T.qty_turnover_dr$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, ${period}, , &sc) T`,
                    verify: rows => assert.equal(rows.reduce((sum, r) => sum + Number(r.qty_turnover_dr$), 0), 10),
                },
                {
                    vt: `SELECT T.account_dr$, T.qty_turnover_ct$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, ${period}) T`,
                    verify: rows => assert.deepEqual(rows, []),
                },
            ]),
            ...["Balance(&e)", "Turnovers(&b, &e, Month)", "BalanceAndTurnovers(&b, &e, Month)"].map(call => ({
                vt: `SELECT T.account$, T.ext_dimension1$, T.ext_dimension2$, T.qty_${call.startsWith("Balance(") ? "balance" : "turnover_dt"}$ FROM AccountingRegister.t_reg.${call} AS T`,
                verify: rows => {
                    assert(rows.some(r => r.ext_dimension1$?.r &&
                        (call.startsWith("Balance(") ? r.ext_dimension2$ === null : r.ext_dimension2$?.s === "note-a")),
                        `${call} must expose the account's positions: ${JSON.stringify(rows)}`)
                    assert(rows.some(r => r.ext_dimension1$ === null && r.ext_dimension2$ === null),
                        `${call} lost the accounts without subcontos`)
                },
            })),
            ...["Month", "Recorder"].flatMap(period => [
                ["account_dr$", "mixed", "mixed", 200],
                ["ext_dimension_dr1$", "mixed", "mixed", 100],
                ["ext_dimension_dr2$", "reverse", "mixed", 100],
                ["ext_dimension_dr2$", "mixed", "reverse", 0],
                ["ext_dimension_cr1$", "mixed", "mixed", 0],
                ["ext_dimension_dr1$, T.ext_dimension_dr2$", "mixed", "", 0],
            ].map(([fields, dr, cr, expected]) => ({
                vt: `SELECT T.${fields}, T.amount_turnover$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, ${period}, , &${dr}, , ${cr && "&" + cr}) AS T`,
                verify: rows => assert.equal(rows.reduce((total, r) => total + Number(r.amount_turnover$), 0),
                    expected, `${period} ${fields} ${dr} ${cr}`),
            }))),
            ...["Balance(&e, , &mixed)", "Turnovers(&b, &e, Month, , &mixed)",
                "BalanceAndTurnovers(&b, &e, Month, , , &mixed)"].map(call => ({
                vt: `SELECT T.account$ FROM AccountingRegister.t_reg.${call} AS T`,
                verify: rows => assert.deepEqual(rows, [], call),
            })),
            {
                name: "Balance at pa0 (respects period_adjustment=0 vs 1)",
                vt: "SELECT T.account$, T.amount_balance$ FROM AccountingRegister.t_reg.Balance(&pa0) AS T",
                verify: rows => {
                    assert(rows.some(r => Number(r.amount_balance$) === 40), `Expected a_10 amount=40 at adj=0, got ${JSON.stringify(rows)}`)
                },
            },
            {
                name: "Turnovers Day",
                vt: "SELECT T.period$, T.account$, T.amount_turnover$ FROM AccountingRegister.t_reg.Turnovers(&b, &e, Day) AS T",
                verify: rows => assert(rows.length >= 3),
            },
            {
                name: "BalanceAndTurnovers omitted Begin (0 open) & MovementsAndPeriodBoundaries",
                vt: "SELECT T.period$, T.account$, T.amount_opening_balance$, T.amount_turnover_dt$, T.amount_closing_balance$ FROM AccountingRegister.t_reg.BalanceAndTurnovers(&pos_b, &pos_e, Month, ДвиженияИГраницыПериода) AS T",
                verify: rows => assert(rows.some(r => String(r.period$).startsWith("2025-04-01"))),
            },
            {
                name: "BalanceAndTurnovers omitted Begin",
                vt: "SELECT T.period$, T.account$, T.amount_opening_balance$ FROM AccountingRegister.t_reg.BalanceAndTurnovers(, &pos_e, Month, ДвиженияИГраницыПериода) AS T",
                verify: rows => assert(rows.every(r => Number(r.amount_opening_balance$) === 0 || String(r.period$) > "2025-02-01")),
            },
            {
                name: "DrCrTurnovers w/ ExtDimensions + ExtDimensionAccountingFlag",
                vt: "SELECT T.account_dr$, T.ext_dimension_dr1$, T.ext_dimension_dr2$, T.amount_turnover$, T.qty_turnover_dr$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e, Auto, , &sc) AS T",
                verify: rows => {
                    assert(rows.some(r => Number(r.amount_turnover$) === 100 && r.ext_dimension_dr2$ === null), "sum_flag$=false on note must mask amount$ note slot to NULL")
                    assert(rows.some(r => Number(r.qty_turnover_dr$) === 5 && r.ext_dimension_dr2$ !== null), "qty_flag$=true on note must keep note slot on qty$")
                },
            },
            {
                name: "RecordsWithExtDimensions",
                vt: "SELECT T.period$, T.period_adjustment$, T.account_dr$, T.ext_dimension_dr1$ FROM AccountingRegister.t_reg.RecordsWithExtDimensions(&b, &e) AS T",
                verify: rows => assert.equal(rows.length, 3),
            },
        ]

        // Runtime list shape is checked even if a kind would not filter
        // movements. No projection can turn a malformed list into a valid one.
        for (const [call, field] of [
            ["DrCrTurnovers(&b, &e, Month, , &list)", "ext_dimension_dr2$"],
            ["DrCrTurnovers(&b, &e, Recorder, , , , &list)", "ext_dimension_cr2$"],
            ["Balance(&e, , &list)", "ext_dimension2$"],
            ["Turnovers(&b, &e, Month, , &list)", "ext_dimension2$"],
            ["BalanceAndTurnovers(&b, &e, Month, , , &list)", "ext_dimension2$"],
        ]) {
            const project = call.startsWith("DrCr") ? "account_dr$" : "account$"
            const runList = (column, jsonVal) => {
                const {fnDefs, finalSql} = compileTempQuery(schemaName, built.registerQueryTypes,
                    `SELECT T.${column} FROM AccountingRegister.t_reg.${call} AS T`,
                    [...params, {...kinds, name: "list", jsonVal}])
                return sql(`BEGIN;
                    ${fnDefs}
                    SET LOCAL ROLE r1_runtime;
                    SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
                    SELECT * FROM (${finalSql}) q;
                    ROLLBACK;`)
            }
            for (const arg of [`{${dept},${dept},${dept}}`, `{${dept},NULL}`]) {
                assert.throws(() => runList(project, arg), /Invalid extra dimension types parameter value/, call)
            }
            for (const arg of ["{}", `{${dept}}`]) {
                assert.throws(() => runList(field, arg), /Field not found .*ExtDimension/, call)
            }
        }

        for (const vc of vtChecks) {
            const {fnDefs, finalSql} = compileTempQuery(schemaName, built.registerQueryTypes, vc.vt, params)
            const rowsJson = sql(`
                SET search_path = ${schemaName}, pg_catalog, pg_temp;
                BEGIN;
                ${fnDefs}
                SET LOCAL ROLE r1_runtime;
                SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
                SELECT coalesce(jsonb_agg(q), '[]'::jsonb)::text FROM (${finalSql}) q;
                COMMIT;
            `)
            vc.verify(JSON.parse(rowsJson))
        }

        console.log(`=== [4/4] Verifying RLS isolation, fail-closed fallback & concurrent splitter$ ===`)
        // Unauthenticated r1_runtime sees 0 rows in COA caches; options SELECT denied
        const zeroCache = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            BEGIN; SET LOCAL ROLE r1_runtime; SET LOCAL "r1.current_user_ref" = '';
            SELECT (SELECT count(*) FROM a_accounting_account_meta) || '|' || (SELECT count(*) FROM a_accounting_account_ext_dim);
            COMMIT;
        `)
        assert.equal(zeroCache, "0|0")
        assert.throws(() => sql(`SET search_path = ${schemaName}, pg_catalog, pg_temp; BEGIN; SET LOCAL ROLE r1_runtime; SELECT count(*) FROM a_accounting_register_options; COMMIT;`), /permission denied/)

        // Non-projectable RLS fallback test (recorder$)
        const {fnDefs: fDefs, finalSql: fSql} = compileTempQuery(schemaName, built.registerQueryTypes,
            "SELECT ALLOWED T.account$, T.dept_bal$, T.amount_balance$ FROM AccountingRegister.t_reg.Balance(&p) AS T", params)
        const d1Id = sql(`SET search_path=${schemaName}; SELECT ref$ FROM t_dept WHERE code$='D1';`)
        const fbOut = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            BEGIN;
            CREATE POLICY a_pub_nonproj ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime USING (EXISTS (SELECT 1 FROM t_doc d WHERE d."ref$" = "recorder$"));
            CALL a_call_conf_publish_accounting_policies_and_rebuild();
            ${fDefs}
            SELECT set_config('r1.test_elig', (SELECT bool_and(eligible)::text FROM a_accounting_policy_eligibility WHERE register_type_id=${ql(metaIds.reg_id)}), true);
            SET LOCAL ROLE r1_runtime;
            SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
            SET LOCAL "r1.test_dept" = ${ql(d1Id)};
            SELECT current_setting('r1.test_elig')
                || '|' || coalesce((SELECT sum("amount_balance$")::numeric(21,2)::text FROM (${fSql}) q WHERE "amount_balance$" > 0), '0');
            ROLLBACK;
        `)
        assert.equal(fbOut.split(/\r?\n/).pop(), "false|140.00")

        // ACC2-04: RLS policy referencing accounting_flag-masked dimension (flag_dept_dr$) MUST NOT be projectable onto $ct;
        // non-flag non-balance dimension (tag_dr$) IS projectable onto $ct (and NOT onto $at*);
        // multi-COA with revoked SELECT on t_coa2 must NOT break r1_runtime reads of t_coa cache!
        const {fnDefs: drcrDefs, finalSql: drcrSql} = compileTempQuery(schemaName, built.registerQueryTypes,
            "SELECT ALLOWED T.account_dr$, T.account_cr$, T.amount_turnover$ FROM AccountingRegister.t_reg.DrCrTurnovers(&b, &e) AS T", params)
        const acc204Out = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            BEGIN;
            CREATE POLICY a_pub_flag_dim ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime
                USING ("flag_dept_dr$" = a_accounting_empty_uuid(${ql(metaIds.dept_id)}));
            CALL a_call_conf_publish_accounting_policies_and_rebuild();
            ${drcrDefs}
            SELECT set_config('r1.ct_elig_flag', (SELECT eligible::text FROM a_accounting_policy_eligibility WHERE register_type_id=${ql(metaIds.reg_id)} AND rel_kind='ct'), true);
            SET LOCAL ROLE r1_runtime;
            SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
            SELECT current_setting('r1.ct_elig_flag')
                || '|' || coalesce((SELECT sum("amount_turnover$")::numeric(21,2)::text FROM (${drcrSql}) q), '0');
            ROLLBACK;
        `)
        assert.equal(acc204Out.split(/\r?\n/).pop(), "false|200.00", "ACC2-04: flag_dept_dr$ policy must disqualify $ct and fall back to t_reg")

        const acc204TagAndMultiCoa = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            BEGIN;
            CREATE POLICY a_pub_tag_dim ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime USING ("tag_dr$"::text <> 'BLOCKED');
            REVOKE SELECT ON t_coa2 FROM r1_runtime;
            CALL a_call_conf_publish_accounting_policies_and_rebuild();
            SELECT set_config('r1.elig_pair', (
                (SELECT eligible::text FROM a_accounting_policy_eligibility WHERE register_type_id=${ql(metaIds.reg_id)} AND rel_kind='ct')
                || ':' ||
                (SELECT eligible::text FROM a_accounting_policy_eligibility WHERE register_type_id=${ql(metaIds.reg_id)} AND rel_kind='at0')
            ), true);
            SET LOCAL ROLE r1_runtime;
            SET LOCAL "r1.current_user_ref" = ${ql(metaIds.dba)};
            SELECT current_setting('r1.elig_pair')
                || '|' || (SELECT string_agg(code, ',' ORDER BY code COLLATE "C") FROM a_accounting_account_meta WHERE coa_type_id = ${ql(metaIds.coa_id)})
                || '|' || (SELECT count(*) FROM a_accounting_account_meta WHERE coa_type_id = ${ql(metaIds.coa2_id)});
            ROLLBACK;
        `)
        assert.equal(acc204TagAndMultiCoa.split(/\r?\n/).pop(), "true:false|001,10,41,41.01,71,72,80|0", "ACC2-04: non-flag tag_dr$ projectable on $ct only, and revoked t_coa2 must not break t_coa cache reads")

        // Null means no slot. An existing slot of type Undefined is a composite
        // with all members null. PostgreSQL's row IS NULL test conflates them.
        sql(`
            BEGIN;
            CREATE TABLE split_key_test (
                "period$" timestamp, "account$" uuid, "val1$" t_sc_val, "splitter$" integer,
                touches integer NOT NULL DEFAULT 0,
                UNIQUE NULLS NOT DISTINCT ("period$", "account$", "val1$", "splitter$")
            );
            INSERT INTO split_key_test ("period$","account$","val1$","splitter$")
            SELECT timestamp '2025-03-01', a."ref$",
                   CASE WHEN payload IS NULL THEN NULL ELSE jsonb_populate_record(NULL::t_sc_val,payload) END, bucket
            FROM (SELECT "ref$" FROM t_coa WHERE "code$"='41.01') a
            CROSS JOIN (VALUES (NULL::jsonb), ('{}'), ('{"s":""}'), ('{"s":"0"}'), ('{"b":false}'),
                              ('{"b":true}'), ('{"n":0}'), ('{"n":-98765.43}'), ('{"t":"2025-01-01T01:02:03"}')) vals(payload)
            CROSS JOIN (VALUES (9), (0)) ids(bucket);
            DO $probe$
            DECLARE
                sample split_key_test%ROWTYPE;
                updated split_key_test%ROWTYPE;
                stmt text;
                count_checked integer := 0;
            BEGIN
                IF has_function_privilege('r1_runtime',
                    'a_accounting_accumulate_sql(name,text[],text[],boolean,integer)', 'EXECUTE') THEN
                    RAISE EXCEPTION 'The runtime role can invoke a private query builder';
                END IF;
                stmt := a_accounting_accumulate_sql('split_key_test',
                    ARRAY['"period$"', '"account$"', '"val1$"'],ARRAY['touches'],true,0);
                FOR sample IN SELECT * FROM split_key_test t WHERE t."splitter$"=0 LOOP
                    sample.touches := 1;
                    EXECUTE 'WITH agg AS (SELECT ($1).*) ' || stmt || ' RETURNING *'
                      INTO STRICT updated USING sample;
                    IF updated IS DISTINCT FROM sample THEN
                        RAISE EXCEPTION 'Wrong splitter key %, got %',sample,updated;
                    END IF;
                    count_checked := count_checked + 1;
                END LOOP;
                IF count_checked <> 9 OR (SELECT count(*) FROM split_key_test)<>18
                   OR EXISTS (SELECT FROM split_key_test WHERE touches <> ("splitter$"=0)::integer) THEN
                    RAISE EXCEPTION 'Wrong key or partition';
                END IF;
                BEGIN
                    EXECUTE 'WITH agg AS (SELECT ($1)."period$", ($1)."account$", 1 AS touches) ' || stmt
                      USING sample;
                    RAISE EXCEPTION 'Missing dimension accepted';
                EXCEPTION WHEN undefined_column THEN
                    IF SQLERRM NOT LIKE '%val1$%' THEN RAISE; END IF;
                END;
            END $probe$;
            ROLLBACK;
        `)
        console.log("Verified nine distinct splitter keys including SQL null and Undefined")

        // Concurrent 2-session splitter$ writes
        const docIds = JSON.parse(sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            CALL a_accounting_set_totals_splitting_mode(${ql(metaIds.reg_id)}, true);
            DO $$
            DECLARE ctx a_ctx; res a_result; d1 t_doc; d2 t_doc;
            BEGIN
                SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
                ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(1::smallint); CALL a_set_user_context(ctx);
                d1 := NULL; d1."code$" := 'SP-1'; d1."date$" := timestamp '2025-04-05'; d1."is_deleted$" := false; d1."version$" := 0;
                res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, d1);
                d2 := NULL; d2."code$" := 'SP-2'; d2."date$" := timestamp '2025-04-05'; d2."is_deleted$" := false; d2."version$" := 0;
                res := NULL; res.failed := false; CALL a_call_save_obj(ctx, res, d2);
                PERFORM set_config('r1.sp_ids', json_build_array(d1."ref$", d2."ref$")::text, false);
            END $$;
            SELECT current_setting('r1.sp_ids');
        `))
        const c1 = await accountingSession(db, owner)
        let c2
        try {
            c2 = await accountingSession(db, owner)
            const postStmt = (docRef, amt) => `
                DO $$
                DECLARE ctx a_ctx; res a_result; r_m t_reg; rows_m t_reg[];
                    empty_val t_sc_val := jsonb_populate_record(NULL::t_sc_val, '{}');
                    a4101 uuid; a80 uuid; d1 uuid; kd uuid;
                BEGIN
                    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
                    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(1::smallint); CALL a_set_user_context(ctx);
                    SELECT "ref$" INTO STRICT a4101 FROM t_coa WHERE "code$"='41.01';
                    SELECT "ref$" INTO STRICT a80 FROM t_coa WHERE "code$"='80';
                    SELECT "ref$" INTO STRICT d1 FROM t_dept WHERE "code$"='D1';
                    SELECT "ref$" INTO STRICT kd FROM t_sc_types WHERE "code$"='001';
                    r_m := NULL; r_m."recorder$" := ${ql(docRef)}; r_m."rn$" := 1; r_m."period$" := timestamp '2025-04-05';
                    r_m."period_adjustment$" := 0; r_m."active$" := true; r_m."account_dr$" := a4101; r_m."account_cr$" := a80;
                    r_m."dept_bal$" := d1; r_m."flag_dept_dr$" := a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_dept' AND t_typ='t'));
                    r_m."flag_dept_cr$" := r_m."flag_dept_dr$"; r_m."tag_dr$" := ''; r_m."tag_cr$" := '';
                    r_m."amount$" := ${amt}; r_m."qty_dr$" := 1; r_m."qty_cr$" := 0;
                    r_m."ext_kind_dr1$" := kd; r_m."ext_val_dr1$" := jsonb_populate_record(NULL::t_sc_val, jsonb_build_object('r',d1));
                    r_m."ext_kind_dr2$" := a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_sc_types' AND t_typ='t'));
                    r_m."ext_val_dr2$" := empty_val; r_m."ext_kind_cr1$" := r_m."ext_kind_dr2$"; r_m."ext_val_cr1$" := empty_val;
                    r_m."ext_kind_cr2$" := r_m."ext_kind_dr2$"; r_m."ext_val_cr2$" := empty_val;
                    rows_m := ARRAY[r_m]; res := NULL; res.failed := false;
                    CALL a_call_save_register_set(ctx, res, ${ql(docRef)}, rows_m, 'replace');
                    IF res.failed THEN RAISE EXCEPTION 'Concurrent write failed: %', res.msg; END IF;
                END $$;
            `
            await c1.query("BEGIN; SET LOCAL lock_timeout = '5000';")
            await c1.query(postStmt(docIds[0], 250))
            await c2.query("BEGIN; SET LOCAL lock_timeout = '5000';")
            await c2.query(postStmt(docIds[1], 350))
            await Promise.all([c1.query("COMMIT;"), c2.query("COMMIT;")])
            const splitStats = sql(`
                SET search_path = ${schemaName}, pg_catalog, pg_temp;
                SELECT sum("amount$")::numeric(21,2)::text || '|' || count(DISTINCT "splitter$")::text
                FROM "t_reg$at2" WHERE "period$" = timestamp '3999-11-01' AND "account$" = (SELECT ref$ FROM t_coa WHERE code$='41.01');
            `)
            const [sAmt, sCnt] = splitStats.split("|")
            assert.equal(sAmt, "700.00")
            assert(Number(sCnt) >= 2, `Expected >=2 concurrent splitter$ buckets, got ${sCnt}`)
        } finally {
            await c1.close()
            await c2?.close()
        }

        // ACC2-03: Bounded recalc with in_to IS NULL when movements exist after opt.last_period must preserve 3999-11-01!
        const acc203Out = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            CALL a_accounting_set_max_totals_period(${ql(metaIds.reg_id)}, timestamp '2025-03-01');
            CALL a_accounting_recalc_totals_for_period(${ql(metaIds.reg_id)}, timestamp '2025-02-01', NULL);
            SELECT sum("amount$")::numeric(21,2)::text
              FROM "t_reg$at0"
             WHERE "period$" = timestamp '3999-11-01' AND "account$" = (SELECT ref$ FROM t_coa WHERE code$='41.01');
        `)
        assert.equal(acc203Out, "700.00", "ACC2-03: present totals 3999-11-01 must keep April movements >= last_period + 1 month")
        const acc203AfterLast = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            CALL a_accounting_recalc_totals_for_period(${ql(metaIds.reg_id)}, timestamp '2025-05-01', NULL);
            SELECT sum("amount$")::numeric(21,2)::text
              FROM "t_reg$at0"
             WHERE "period$" = timestamp '3999-11-01' AND "account$" = (SELECT ref$ FROM t_coa WHERE code$='41.01');
        `)
        assert.equal(acc203AfterLast, "700.00", "ACC2-03: recalc_totals_for_period with in_from > last_period and in_to IS NULL must preserve 3999-11-01")

        // ACC2-06: a_call_rebuild_register_auxiliary with non-null in_keys must rebuild both $ed and $at* (no silent no-op)
        const acc206Rebuild = sql(`
            SET search_path = ${schemaName}, pg_catalog, pg_temp;
            DELETE FROM "t_reg$ed";
            DELETE FROM "t_reg$at0";
            CALL a_call_rebuild_register_auxiliary(${ql(metaIds.reg_id)}, '[{"key":"trigger-full"}]'::jsonb);
            SELECT (SELECT count(*) FROM "t_reg$ed") || '|' || (SELECT count(*) FROM "t_reg$at0" WHERE "period$" = timestamp '3999-11-01');
        `)
        const [edAfter, at0After] = acc206Rebuild.split("|").map(Number)
        assert(edAfter > 0 && at0After > 0, `ACC2-06: expected non-null in_keys rebuild to restore $ed (${edAfter}) and $at0 (${at0After})`)

        // Changing the row type replaces t_coa. Its policy dependants must be
        // recreated in the same transaction, with the new table OID.
        const visible = user => sql(`
            BEGIN;
            SET LOCAL ROLE r1_runtime;
            SET LOCAL "r1.current_user_ref" = ${ql(user)};
            SELECT (SELECT count(*) FROM a_accounting_account_meta) || '|' ||
                   (SELECT count(*) FROM a_accounting_account_ext_dim);
            ROLLBACK;`)
        const chartState = () => sql(`
            SELECT jsonb_build_array(
                (SELECT jsonb_agg("ref$" ORDER BY "ref$") FROM t_coa),
                (SELECT md5(string_agg(t::text, '|' ORDER BY "recorder$", "rn$")) FROM t_reg t),
                (SELECT count(*) FROM "t_reg$ed"),
                (SELECT count(*) FROM a_accounting_coa_policy_projection))::text;`)
        const before = chartState(), scoped = visible(metaIds.dba)
        assert.ok(scoped.split("|").every(n => Number(n) > 0))
        assert.throws(() => sql(`
            BEGIN;
            CREATE POLICY a_acc_rls_independent ON "t_reg$ed" AS RESTRICTIVE FOR SELECT TO r1_runtime USING (false);
            CALL a_call_conf_publish_accounting_policies_and_rebuild();
            ROLLBACK;`), /has an independent policy a_acc_rls_independent/)
        assert.equal(visible(metaIds.dba), scoped)
        const oldTable = sql("SELECT 't_coa'::regclass::oid;")
        const evolved = await buildSyntheticModel(schemaName, true)
        try {
            sql(publication(evolved.payload))
            assert.notEqual(sql("SELECT 't_coa'::regclass::oid;"), oldTable)
            assert.equal(chartState(), before)
            assert.equal(visible(""), "0|0")
            assert.equal(visible(metaIds.dba), scoped)
            sql(publication(evolved.payload))
            assert.equal(chartState(), before)
            assert.equal(visible(""), "0|0")
            assert.equal(visible(metaIds.dba), scoped)

            checkAccountingRebuild(sql, publication, evolved.payload)

            // Upgrade a chart which previously had no row-level predefined marker.
            // The first kind is declared, the second was added in Enterprise.
            const spec = structuredClone(evolved.payload)
            const chart = spec.types.find(t => t.new_name === "t_coa")
            const kinds = spec.types.find(t => t.new_name === "t_sc_types")
            const named = (type, name) => type.predefined_values.find(v => v.name === name)
            const donor = named(chart, "a_41_01$")
            const acc = structuredClone(donor)
            acc.name = acc.fields[-15] = "a_99$"
            acc.ref = acc.ref.replace(/....(.{4})$/, "0008$1")
            acc.fields[-3] = "99"
            acc.fields[-2] = "Control"
            acc.fields[-29] = 2
            acc.fields[-6] = null
            acc.fields[2].pop()
            chart.predefined_values.push(acc)
            const get = () => JSON.parse(sql(`SELECT to_jsonb(t) FROM t_coa t WHERE "ref$"=${ql(acc.ref)};`))
            const save = () => sql(publication(spec))
            const status = () => get().ext_dimension_types$.map(row => [row.ext_dimension_type$, row.predefined$])
            const [dept, notes] = donor.fields[2].map(d => d[1])
            sql(`INSERT INTO t_coa SELECT (jsonb_populate_record(t, jsonb_build_object(
                'ref$', ${ql(acc.ref)}::uuid, 'code$', '99', 'description$', 'Control',
                'account_type$', 2, 'predefined_name$', 'a_99$',
                'ext_dimension_types$', (SELECT jsonb_agg(r.x || '{"predefined$":false}'::jsonb
                    ORDER BY r.n) FROM jsonb_array_elements(to_jsonb(t."ext_dimension_types$")) WITH ORDINALITY r(x,n))))).* FROM t_coa t WHERE "ref$"=${ql(donor.ref)};`)
            save()
            assert.deepEqual(status(), [[dept, true], [notes, false]])
            const restored = get()
            save()
            assert.deepEqual(get(), restored)

            sql(`UPDATE t_coa SET "code$"='U-99', "description$"='Enterprise', "order$"='USER', "account_type$"=1,
                "ext_dimension_types$"[1]."turnovers_only$"=true, "ext_dimension_types$"[1]."sum_flag$"=false
                WHERE "ref$"=${ql(acc.ref)};`)
            const edited = get()
            save()
            assert.deepEqual(get(), edited)
            const history = () => sql(`SELECT md5(string_agg(to_jsonb(d)::text, '|' ORDER BY d.type_id, d.ref))
                FROM a_accounting_predefined_defaults d;`)
            const baseline = history(), extended = chartState()
            assert.equal(sql(`SELECT has_table_privilege('r1_runtime',
                'a_accounting_predefined_defaults', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE');`), "f")
            // Adding a third kind can't silently evict the user row.
            acc.fields[2].push({...donor.fields[2][1], 1: named(kinds, "metrics$").ref})
            assert.throws(save, /exceeds MaxExtDimensionCount after merging user rows/)
            assert.equal(history(), baseline)
            assert.deepEqual(get(), edited)
            assert.equal(chartState(), extended)
            acc.fields[2].pop()
            acc.name = acc.fields[-15] = "a_99_renamed$"
            acc.fields[-3] = "98"
            acc.fields[-2] = "Revised"
            acc.fields[-28] = "98"
            acc.fields[-29] = 0
            acc.fields[-30] = 1
            acc.fields[2][0][4] = 0
            acc.fields[2].unshift(structuredClone(donor.fields[2][1]))
            const control = named(chart, "a_10$")
            control.fields[-2] = "New materials"
            const kind = named(kinds, "departments$")
            kind.fields[-2] = "New departments"
            save()
            const changed = get()
            assert.equal(changed.predefined_name$, acc.name)
            assert.equal(changed.code$, "U-99")
            assert.equal(changed.description$, "Enterprise")
            assert.equal(changed.order$, "USER")
            assert.equal(changed.account_type$, 0)
            assert.equal(changed.off_balance$, true)
            assert.deepEqual(status(), [[notes, true], [dept, true]])
            assert.deepEqual(changed.ext_dimension_types$[1], {...edited.ext_dimension_types$[0], qty_flag$: false})
            assert.equal(sql(`SELECT "description$" FROM t_coa WHERE "ref$"=${ql(control.ref)};`), "New materials")
            assert.equal(sql(`SELECT "description$" FROM t_sc_types WHERE "ref$"=${ql(kind.ref)};`), "New departments")
            acc.fields[2].pop()
            save()
            assert.deepEqual(status(), [[notes, true], [dept, false]])
            chart.predefined_values.pop()
            save()
            assert.deepEqual(status(), [[notes, false], [dept, false]])
            assert.equal(get().predefined_name$, null)
            assert.equal(get().is_deleted$, true)
            assert.equal(get().description$, "Enterprise")
            assert.equal(visible(""), "0|0")
        } finally {
            rmSync(evolved.tmpDir, {recursive: true, force: true})
        }

        assert.throws(() => sql(`SELECT a_conf_union_json((SELECT ext_dim_union_type_id FROM a_accounting_register_binding WHERE table_name='t_reg'), '{"s":"branch","n":1}'::jsonb);`),
            /Full union has more than one populated branch/)
        const wide = await buildSyntheticModel(schemaName, true, wideModel)
        try {
            console.log("Testing wide accounting register keys")
            sql(publication(wide.payload))
            // Upgrade the old partial index on populated wide tables.
            const wideState = () => sql(`SELECT jsonb_build_array(${["at0","at33","ct"].map(name=>
                `jsonb_build_array('t_reg$${name}'::regclass::oid,(SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM t_reg$${name} t))`
            ).join(",")});`)
            const oldWide = wideState()
            sql(`DO $upgrade$
            DECLARE h text; kind text;
            BEGIN
                SELECT hex INTO STRICT h FROM a_accounting_register_binding WHERE table_name='t_reg';
                FOREACH kind IN ARRAY ARRAY['at0','at33','ct'] LOOP
                    EXECUTE format('CREATE UNIQUE INDEX %I ON %I ("splitter$") WHERE "splitter$"<>0',
                        'acc_'||kind||'_'||h||'_split','t_reg$'||kind);
                END LOOP;
            END $upgrade$;`)
            const countIndexes = () => sql(`SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema()
              AND tablename IN ('t_reg$at0','t_reg$at33','t_reg$ct') AND indexname LIKE 'acc%split';`)
            assert.equal(countIndexes(),"3")
            sql(publication(wide.payload))
            assert.equal(countIndexes(),"0")
            assert.equal(wideState(),oldWide)
            sql(publication(wide.payload))
            assert.equal(wideState(),oldWide)
            // Hold the primary partition for another backend. Every new
            // key in the same movement must fit into the second partition.
            const partition = await accountingSession(db,owner)
            try {
                const held = await partition.query(`BEGIN;
                    SELECT pg_try_advisory_xact_lock(hashtext(current_schema() || ':accounting-partition:' || type_id),0)
                    FROM a_accounting_register_binding WHERE table_name='t_reg';`)
                assert.equal(held,"t")
                checkWideTotals(sql)
            } finally {
                await partition.close()
            }
        } finally {
            rmSync(wide.tmpDir, {recursive: true, force: true})
        }

        console.log(`check-accounting-register: ALL PUBLIC ACCOUNTING REGISTER CHECKS PASSED`)
    } finally {
        try {
            dropAccountingSchema(db, owner)
        } finally {
            if (modelTmpDir) rmSync(modelTmpDir, {recursive: true, force: true})
        }
    }
}

await main()
