import assert from "node:assert/strict"
import {accountingSession} from "./accounting-stand.mjs"

// These objects and dispatchers live only in the caller's synthetic schema.
// Test user-defined objects so predefined identity checks cannot mask a failure.
const setup = `
CREATE OR REPLACE FUNCTION a_before_delete_trigger_dispatch(
    in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx
) RETURNS a_result LANGUAGE plpgsql AS $f$
DECLARE code text;
BEGIN
    EXECUTE format('SELECT "code$" FROM %s',in_write_ctx.old_data_rel) INTO STRICT code;
    IF in_trigger_name IS DISTINCT FROM 'accounting_delete_test' OR code NOT IN ('AXDEP','AXTYPE','AXVAL')
        OR NOT EXISTS (SELECT FROM a_auth_user WHERE id=in_ctx.current_user_ref AND dba)
    THEN RAISE EXCEPTION 'Not an authorized test deletion'; END IF;
    RETURN in_result;
END $f$;
UPDATE a_type_map SET before_delete=ARRAY['accounting_delete_test']
    WHERE type_name IN ('t_coa','t_sc_types','t_dept');

CREATE FUNCTION ax_context() RETURNS a_ctx LANGUAGE plpgsql AS $f$
DECLARE ctx a_ctx;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref;
    ctx.site:=a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(ctx);
    RETURN ctx;
END $f$;

CREATE TABLE ax_refs(account uuid,kind uuid,val uuid,doc uuid);
DO $seed$
DECLARE
    ctx a_ctx:=ax_context(); res a_result;
    a t_coa; k t_sc_types; d t_dept; sub t_coa$ext_dimension_types; doc uuid;
BEGIN
    res.failed:=false;
    d."code$":='AXVAL'; d."description$":='User department'; d."version$":=0;
    CALL a_call_save_obj(ctx,res,d);
    IF res.failed THEN RAISE EXCEPTION 'Department: %',res.msg; END IF;
    SELECT "type$" INTO STRICT k."type$" FROM t_sc_types WHERE "code$"='001';
    k."code$":='AXTYPE'; k."description$":='User kind'; k."version$":=0;
    CALL a_call_save_obj(ctx,res,k);
    IF res.failed THEN RAISE EXCEPTION 'Kind: %',res.msg; END IF;
    a."parent$":=a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_coa'));
    a."is_deleted$":=false; a."version$":=0; a."account_type$":=0; a."off_balance$":=false;
    a."flag_qty$":=true; a."description$":='Test account'; a."code$":='AXDEP'; a."order$":='AXDEP';
    sub."ext_dimension_type$":=k."ref$"; sub."turnovers_only$":=false; sub."predefined$":=false;
    sub."sum_flag$":=true; sub."qty_flag$":=true;
    a."ext_dimension_types$":=ARRAY[sub];
    CALL a_call_save_obj(ctx,res,a);
    IF res.failed THEN RAISE EXCEPTION 'Account: %',res.msg; END IF;
    SELECT ('01234567-89ab-7000-8000-00000abc'||right("ref$"::text,4))::uuid INTO STRICT doc
        FROM t_doc WHERE "code$"='DOC-1';
    INSERT INTO ax_refs VALUES(a."ref$",k."ref$",d."ref$",doc);
END $seed$;

CREATE PROCEDURE ax_movements(target text, loading boolean, enabled boolean DEFAULT true, other_doc boolean DEFAULT false)
LANGUAGE plpgsql AS $f$
DECLARE
    ctx a_ctx:=ax_context(); res a_result; refs ax_refs;
    m t_reg; s t_simple; data t_reg[]:='{}'; entries t_simple[]:='{}';
BEGIN
    SELECT * INTO STRICT refs FROM ax_refs;
    IF other_doc THEN refs.doc:=overlay(refs.doc::text placing 'e' from 32 for 1)::uuid; END IF;
    res.failed:=false;
    IF target='simple' THEN
        SELECT * INTO STRICT s FROM t_simple WHERE "rn$"=1;
        s."account$":=refs.account; s."recorder$":=refs.doc; s."active$":=enabled;
        s."ext_kind1$":=refs.kind; s."ext_val1$":=jsonb_populate_record(NULL::t_sc_val,jsonb_build_object('r',refs.val));
        s."flag_tag$":=''; s."qty_s$":=0; s."amount_s$":=79;
        entries:=ARRAY[s];
        s."rn$":=2; s."record_type$":=1;
        entries:=array_append(entries,s);
    ELSIF target='main' THEN
        SELECT r.* INTO STRICT m FROM t_reg r JOIN t_doc d ON d."ref$"=r."recorder$" WHERE d."code$"='DOC-2';
        m."account_dr$":=refs.account; m."recorder$":=refs.doc; m."active$":=enabled;
        m."amount$":=79; m."qty_dr$":=2;
        m."ext_kind_dr1$":=refs.kind;
        m."ext_val_dr1$":=jsonb_populate_record(NULL::t_sc_val,jsonb_build_object('r',refs.val));
        data:=ARRAY[m];
    ELSIF target<>'clear' THEN RAISE EXCEPTION 'Unexpected register %',target; END IF;
    IF target<>'simple' THEN CALL a_call_save_register_set(ctx,res,refs.doc,data,'replace',NULL,loading); END IF;
    IF target<>'main' THEN CALL a_call_save_register_set(ctx,res,refs.doc,entries,'replace',NULL,loading); END IF;
    IF res.failed THEN RAISE EXCEPTION 'Movement %: %',target,res.msg; END IF;
END $f$;

CREATE PROCEDURE ax_change(target text, loading boolean, restore boolean DEFAULT false)
LANGUAGE plpgsql AS $f$
DECLARE
    ctx a_ctx:=ax_context(); res a_result; refs ax_refs;
    a t_coa; k t_sc_types; sub t_coa$ext_dimension_types;
BEGIN
    SELECT * INTO STRICT refs FROM ax_refs;
    res.failed:=false;
    IF target='type' THEN
        SELECT * INTO STRICT k FROM t_sc_types WHERE "ref$"=refs.kind;
        SELECT "type$" INTO STRICT k."type$" FROM t_sc_types WHERE "code$"=CASE WHEN restore THEN '001' ELSE '002' END;
        CALL a_call_save_obj(ctx,res,k,NULL,loading);
    ELSE
        SELECT * INTO STRICT a FROM t_coa WHERE "ref$"=refs.account;
        IF target='off' THEN a."off_balance$":=NOT restore;
        ELSIF target='flag' THEN a."flag_qty$":=restore;
        ELSIF target='order' THEN
            IF restore THEN
                a."ext_dimension_types$":=ARRAY[(a."ext_dimension_types$")[2]];
            ELSE
                sub:=(a."ext_dimension_types$")[1];
                SELECT "ref$" INTO STRICT sub."ext_dimension_type$" FROM t_sc_types WHERE "code$"='002';
                a."ext_dimension_types$":=array_prepend(sub,a."ext_dimension_types$");
            END IF;
        ELSIF target='assignment' THEN
            sub."ext_dimension_type$":=refs.kind; sub."turnovers_only$":=false; sub."predefined$":=false;
            sub."sum_flag$":=true; sub."qty_flag$":=true;
            a."ext_dimension_types$":=CASE WHEN restore THEN ARRAY[sub] ELSE ARRAY[]::t_coa$ext_dimension_types[] END;
        ELSE RAISE EXCEPTION 'Unexpected change %',target;
        END IF;
        CALL a_call_save_obj(ctx,res,a,NULL,loading);
    END IF;
    IF res.failed THEN RAISE EXCEPTION 'Editing %: %',target,res.msg; END IF;
END $f$;

CREATE PROCEDURE ax_remove(target text, loading boolean)
LANGUAGE plpgsql AS $f$
DECLARE
    ctx a_ctx:=ax_context(); res a_result; refs ax_refs;
    a t_coa; k t_sc_types; d t_dept; done boolean;
BEGIN
    SELECT * INTO STRICT refs FROM ax_refs;
    res.failed:=false;
    IF target='account' THEN
        SELECT * INTO STRICT a FROM t_coa WHERE "ref$"=refs.account;
        CALL a_call_delete_obj(ctx,res,a,done,loading);
    ELSIF target='kind' THEN
        SELECT * INTO STRICT k FROM t_sc_types WHERE "ref$"=refs.kind;
        CALL a_call_delete_obj(ctx,res,k,done,loading);
    ELSIF target='value' THEN
        SELECT * INTO STRICT d FROM t_dept WHERE "ref$"=refs.val;
        CALL a_call_delete_obj(ctx,res,d,done,loading);
    ELSE RAISE EXCEPTION 'Unexpected object %',target; END IF;
    IF res.failed OR done IS NOT TRUE THEN RAISE EXCEPTION 'Deletion of %: %',target,res.msg; END IF;
END $f$;`

const snapshot = `SELECT jsonb_build_array(
    (SELECT to_jsonb(a) FROM t_coa a, ax_refs x WHERE a."ref$"=x.account),
    (SELECT to_jsonb(k) FROM t_sc_types k, ax_refs x WHERE k."ref$"=x.kind),
    (SELECT to_jsonb(d) FROM t_dept d, ax_refs x WHERE d."ref$"=x.val),
    (SELECT to_jsonb(a) FROM a_accounting_account_meta a, ax_refs x WHERE a.account_ref=x.account),
    (SELECT to_jsonb(a) FROM a_accounting_account_ext_dim a, ax_refs x WHERE a.account_ref=x.account),
    ${["t_reg", "t_simple"].flatMap(t => ["", "$ed", "$at0", "$at1", "$at2", ...(t === "t_reg" ? ["$ct"] : [])]
        .map(s => `(SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "${t}${s}" r)`)).join(",\n    ")}
);`

const blocked = /Accounting movements still reference (?:the account|the extra dimension type)/
const clear = load => `CALL ax_movements('clear',${load});`
const remove = (key, load) => `CALL ax_remove('${key}',${load});`

// Confirm the actual wait, then release the blocker. A fixed snapshot
// must abort on a stale witness even when it saw no dependent movements.
async function competingCommit(sql, db, owner, first, second, isolation, refusal) {
    const a = await accountingSession(db, owner)
    let b
    try {
        b = await accountingSession(db, owner)
        const caller = Number(await a.query("BEGIN; SELECT pg_backend_pid();"))
        const waiter = Number(await b.query(`BEGIN ISOLATION LEVEL ${isolation}; SELECT pg_backend_pid();`))
        assert(Number.isInteger(caller) && Number.isInteger(waiter) && caller > 0 && waiter > 0 && waiter !== caller)
        await a.query(first)
        const rejected = b.query(second + "\nCOMMIT;").then(() => null, error => error)
        const deadline = Date.now() + 5000
        let waited = false
        while (Date.now() < deadline) {
            if (sql(`SELECT ${caller}=ANY(pg_blocking_pids(${waiter}));`) === "t") {
                waited = true
                break
            }
        }
        await a.query("COMMIT;")
        const error = await rejected
        if (refusal) assert.match(error?.message ?? "accepted", refusal, `${isolation} ${second}${error?.message ?? ""}`)
        else assert.equal(error, null, error?.message)
        assert(waited, "No competing transaction observed")
    } finally {
        await a.close()
        await b?.close()
    }
}

export async function checkAccountingDependencies(sql, db, owner, meta) {
    sql("BEGIN;\n" + setup + "\nCOMMIT;")
    const hidden = sql(`SELECT "ref$" FROM t_dept WHERE "code$"='D2';`)
    let checked = 0
    for (const load of [false, true]) {
        sql(`CALL ax_movements('main',${load});`)
        const baseline = sql(snapshot)
        const off = `CALL ax_change('off',${load});`
        if (load) {
            assert.equal(sql(`BEGIN; ${off} SET CONSTRAINTS ALL IMMEDIATE;
                SELECT a."off_balance$" AND r."amount$"=79 AND r."qty_dr$"=2
                FROM ax_refs x JOIN t_coa a ON a."ref$"=x.account JOIN t_reg r ON r."recorder$"=x.doc;
                ROLLBACK;`), "t")
        } else {
            assert.throws(() => sql(off), /Account with postings cannot be modified/)
        }
        assert.equal(sql(`BEGIN;
            CALL ax_change('assignment',${load});
            SELECT r."ext_kind_dr1$" IS NULL AND r."ext_val_dr1$" IS NOT DISTINCT FROM NULL
                AND NOT EXISTS(SELECT FROM t_reg$ed ed WHERE ed."recorder$"=x.doc)
                AND r."qty_dr$"=2 AND r."amount$"=79
            FROM t_reg r JOIN ax_refs x ON r."recorder$"=x.doc;
            CALL ax_change('assignment',${load},true);
            SELECT r."ext_kind_dr1$"=x.kind AND (r."ext_val_dr1$").r=a_accounting_empty_uuid(right(x.val::text,4))
                AND r."qty_dr$"=2 AND r."amount$"=79
            FROM t_reg r JOIN ax_refs x ON r."recorder$"=x.doc;
            ROLLBACK;`).replaceAll("\r", ""), "t\nt")
        const change = `CALL ax_change('type',${load});`
        assert.throws(() => sql(`BEGIN; ${change} COMMIT;`), /Accounting movement has an incompatible extra dimension value/)
        for (const seq of [change + clear(load), clear(load) + change]) {
            sql(`BEGIN; ${seq} SET CONSTRAINTS ALL IMMEDIATE; ROLLBACK;`)
        }
        assert.equal(sql(snapshot), baseline)
        sql(clear(load))
        for (const reg of ["main", "simple"]) {
            for (const active of [false, true]) {
                sql(`CALL ax_movements('${reg}',${load},${active});`)
                const expected = sql(snapshot)
                const table = reg === "main" ? "t_reg" : "t_simple"
                const count = `SELECT count(*) FROM ${table} r JOIN ax_refs x ON x.doc=r."recorder$";`
                assert.equal(sql(count), reg === "main" ? "1" : "2")
                if (reg === "main") {
                    assert.equal(sql(`BEGIN;
                        SET LOCAL ROLE r1_runtime;
                        SET LOCAL "r1.current_user_ref"='${meta.dba}';
                        SET LOCAL "r1.test_dept"='${hidden}';
                        SELECT count(*) FROM t_reg WHERE "amount$"=79;
                        ROLLBACK;`), "0", "The user must not see the dependent row")
                }
                for (const key of ["account", "kind"]) {
                    const deletion = remove(key, load)
                    assert.throws(() => sql(`BEGIN;
                        SET LOCAL "r1.test_dept"='${hidden}';
                        ${deletion}
                        SET LOCAL ROLE r1_runtime;
                        COMMIT;`), blocked, `${key}/${reg}/${active}/${load}`)
                    assert.equal(sql(snapshot), expected, "Failed commit changed the ledger")
                    // Force the real commit constraints, then roll back so each
                    // ordering starts from an identical fixture.
                    for (const sequence of [deletion + clear(load), clear(load) + deletion]) {
                        assert.equal(sql(`BEGIN; ${sequence} SET CONSTRAINTS ALL IMMEDIATE; ${count} ROLLBACK;`), "0")
                        assert.equal(sql(snapshot), expected)
                    }
                    checked += 3
                }
                assert.equal(sql(`BEGIN; ${remove("value", load)} SET CONSTRAINTS ALL IMMEDIATE; ${count} ROLLBACK;`),
                    reg === "main" ? "1" : "2", "Deleting a value must not cascade")
                assert.equal(sql(snapshot), expected)
                checked++
                sql(clear(load))
            }
        }
    }
    for (const [isolation, target, load] of [
        ["READ COMMITTED", "account", false],
        ["READ COMMITTED", "kind", true],
        ["REPEATABLE READ", "account", true],
        ["SERIALIZABLE", "kind", false],
    ]) {
        await competingCommit(sql, db, owner, `CALL ax_movements('main',${load});`, remove(target, load),
            isolation, isolation === "READ COMMITTED" ? blocked : /could not serialize/)
        assert.equal(sql('SELECT count(*) FROM t_reg, ax_refs x WHERE "recorder$"=x.doc;'), "1")
        sql(clear(load))
    }
    let races = 0
    for (const load of [false, true]) {
        for (const [edit, failure, kept] of [
            ["type", /Accounting movement has an incompatible extra dimension value/],
            ["off", load ? null : /Account with postings cannot be modified/, 'a."off_balance$"'],
            ["flag", null, 'r."qty_dr$" IS NULL AND NOT a."flag_qty$"'],
            ["assignment", null, 'r."ext_kind_dr1$" IS NULL AND NOT EXISTS (SELECT FROM t_reg$ed e WHERE e."recorder$"=x.doc)'],
            ["order", null, `r."ext_kind_dr2$"=x.kind AND (r."ext_val_dr2$").r=x.val
                AND EXISTS (SELECT FROM t_reg$ed e WHERE e."recorder$"=x.doc AND e."kind$"=x.kind AND (e."val$").r=x.val)
                AND EXISTS (SELECT FROM t_reg$at2 t WHERE t."account$"=x.account AND (t."val2$").r=x.val AND t."amount$"=79)`],
        ]) {
            await competingCommit(sql, db, owner, "CALL ax_movements('main',false);",
                `CALL ax_change('${edit}',${load});`, "READ COMMITTED", failure)
            const valid = failure ? 'r."ext_kind_dr1$"=x.kind AND (r."ext_val_dr1$").r=x.val' : kept
            assert.equal(sql(`SELECT r."amount$"=79 AND (${valid})
                FROM t_reg r JOIN ax_refs x ON r."recorder$"=x.doc JOIN t_coa a ON a."ref$"=x.account;`), "t", edit)
            sql(clear(load))
            if (!failure) sql(`CALL ax_change('${edit}',${load},true);`)
            races++
        }
    }
    console.log(`Verified ${races} concurrent account or characteristic edits after the movement writer committed`)
    sql("CALL ax_movements('main',false);")
    await competingCommit(sql, db, owner, `
        ${remove("account", false)}
        ${remove("kind", true)}
        ${clear(true)}
        ${remove("value", false)}`,
        "CALL ax_movements('main',true,true,true);", "READ COMMITTED", /Accounting metadata changed concurrently/)
    const after = JSON.parse(sql(snapshot))
    assert.deepEqual(after.slice(0, 5), Array(5).fill(null))
    assert.equal(sql(`SELECT count(*) FROM t_reg, ax_refs x WHERE "recorder$"=x.doc;`), "0")
    sql(`DROP PROCEDURE ax_movements, ax_remove, ax_change;
        DROP FUNCTION ax_context;
        DROP TABLE ax_refs;
        UPDATE a_type_map SET before_delete='{}' WHERE before_delete=ARRAY['accounting_delete_test'];`)
    console.log(`Verified ${checked} dependency checks and 5 races including a committed coordinated deletion`)
}
