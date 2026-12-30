import assert from "node:assert/strict"
import {rmSync} from "node:fs"
import {compileRegisterQuery$} from "../../platform/configurator/register-query-compiler.ts"
import {accountingPublication, buildSyntheticModel} from "./accounting-model.mjs"

// Compare the full projected tuples of all five published queries under
// the same role, both with valid totals and after invalidating the projection.
export function checkAccountingReadPolicies(sql, schema, dba, plans, register) {
    assert.match(schema, /^[a-z0-9_]+$/)
    assert.match(register,/^1[a-f0-9]{4}$/)
    assert.match(dba, /^[0-9a-f-]{36}$/)
    const setup = statement => `
        SET search_path=${schema},pg_catalog,pg_temp;
        BEGIN ISOLATION LEVEL REPEATABLE READ;
        SET LOCAL lock_timeout='3s';
        -- Add a one-kind account to the data covering zero and two kinds.
        DO $seed$
        DECLARE ctx a_ctx; outcome a_result; row_ t_reg; list t_reg[];
        BEGIN
            ctx.current_user_ref := '${dba}'; ctx.real_user_ref := ctx.current_user_ref;
            ctx.site := a_runtime_site_ref(1::smallint);
            SELECT r.* INTO STRICT row_ FROM t_reg r JOIN t_doc d ON d."ref$"=r."recorder$" WHERE d."code$"='DOC-2';
            SELECT "ref$" INTO STRICT row_."account_dr$" FROM t_coa WHERE "code$"='72';
            row_."rn$" := 2;
            SELECT "ref$" INTO STRICT row_."ext_kind_dr1$" FROM t_sc_types WHERE "code$"='005';
            row_."ext_val_dr1$" := jsonb_populate_record(NULL::t_sc_val,jsonb_build_object('t',row_."period$"));
            list := ARRAY[row_];
            outcome.failed := false;
            CALL a_call_save_register_set(ctx,outcome,row_."recorder$",list,'append');
            IF outcome.failed THEN RAISE EXCEPTION 'Setup failed %',outcome.msg; END IF;
        END $seed$;
        CALL a_accounting_set_min_and_max_totals_periods('${register}',timestamp '2025-02-01',timestamp '2025-04-01');
        ${statement}
        SET LOCAL ROLE r1_runtime;
        SET LOCAL "r1.current_user_ref"='${dba}';
    `
    const results = plans.map(({op,allowed}) =>
        `'${op}', (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY to_jsonb(d)), '[]') FROM (${allowed.query}) d)`)
    const counts = ["ed","at0","at1","at2","ct"].map(s => `'${s}', (SELECT count(*) FROM "t_reg$${s}")`)
    const read = (statement, checkQueries=true) => JSON.parse(sql(`
        ${setup(statement)}
        SELECT jsonb_build_object(
            'journal',(SELECT count(*) FROM t_reg),
            'storage',jsonb_build_object(${counts.join(",")}),
            'queries',jsonb_build_object(${checkQueries ? results.join(",") : ""}));
        ROLLBACK;`))
    const before = read("")
    console.log("Policy control", before.journal, before.storage)
    assert(before.journal > 0 && Object.values(before.storage).every(count => count > 0))
    const noTotals = (state, label) => {
        for (const key of ["at0","at1","at2","ct"]) assert.equal(state.storage[key], 0, label + "/" + key)
    }
    const validateFallback = (state, label) => {
        assert.equal(state.journal, before.journal, label)
        assert.equal(state.storage.ed, before.storage.ed, label)
        noTotals(state,label)
        assert.deepEqual(state.queries,before.queries,label)
    }

    const define = `CREATE FUNCTION check_dept() RETURNS boolean LANGUAGE sql STABLE RETURN true;
        CREATE FUNCTION allow_dept() RETURNS boolean LANGUAGE sql STABLE RETURN check_dept();
        CREATE POLICY dept_function ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime USING(allow_dept());
        CALL a_call_conf_publish_accounting_policies_and_rebuild();`
    assert.deepEqual(read(define),before)
    for (const name of ["allow_dept", "check_dept"]) {
        const replace = `CREATE OR REPLACE FUNCTION ${name}() RETURNS boolean LANGUAGE sql STABLE RETURN 1=1;`
        validateFallback(read(define + replace),name)
    }
    validateFallback(read(`UPDATE a_accounting_register_binding
        SET enable_totals_splitting=NOT enable_totals_splitting WHERE table_name='t_reg';`),"binding")
    validateFallback(read(`CREATE POLICY detail_only ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime
        USING ("recorder$" IS NOT NULL); CALL a_call_conf_publish_accounting_policies_and_rebuild();`),"recorder")
    for (const action of [
        "CREATE POLICY deny_read ON t_reg AS RESTRICTIVE FOR SELECT TO r1_runtime USING(false);",
        "DROP POLICY a_rls_211 ON t_reg;",
    ]) {
        const hidden = read(action)
        noTotals(hidden,action)
        assert.equal(hidden.storage.ed,0,action)
        assert.equal(hidden.journal,0,action)
        for (const rows of Object.values(hidden.queries)) assert.deepEqual(rows,[],action)
    }
    const tampered = read(`DO $sql$
        DECLARE p text;
        BEGIN
            SELECT policy_name INTO STRICT p FROM a_accounting_policy_projection
             WHERE aux_rel='t_reg$at0' AND policy_name LIKE 'a_acc_rls_%';
            EXECUTE format('ALTER POLICY %I ON t_reg$at0 USING (true)', p);
        END $sql$;`)
    assert.equal(tampered.storage.at0,0)
    assert.deepEqual(tampered.queries,before.queries)

    const limited = `REVOKE SELECT ON t_reg FROM r1_runtime;
        GRANT SELECT("rn$","recorder$","dept_bal$") ON t_reg TO r1_runtime;`
    const restricted = read(limited,false)
    noTotals(restricted,"fields")
    assert.equal(restricted.storage.ed,0,"Key-only access must not expose the values of extra dimensions")
    for (const {allowed,op} of plans) {
        assert.throws(() => sql(setup(limited) + allowed.query + "; ROLLBACK;"), /permission denied/, op)
    }
    assert.deepEqual(read(""),before)
    console.log("Verified direct ED, AT0-2, CT, policy dependencies, fallback tuples and column restrictions")
}

// One open register and one restricted register share a chart. Re-publish in
// both directions on the same populated schema, including an invalid payload.
export async function checkUnrestrictedAccounting(sql, schema, original, restore) {
    const model = await buildSyntheticModel(schema, false, ({trigger}) => {
        const values = trigger.spec_$.values$
        trigger.spec_$.values$ = () => {
            const result = values()
            for (const name of ["t_reg$select$","t_coa$select$"]) {
                const item = result[name]
                item.handler$ = item.handler$.split("--MD>>")[0] + "--MD>>\nUSING (true);\n"
            }
            return result
        }
    })
    try {
        const find = (built, name) => built.registerQueryTypes.find(t => t.name === name).accounting
        assert.equal(find(model,"t_reg").unconditionalRead, true)
        assert(!find(model,"t_simple").unconditionalRead)
        assert(!find(original,"t_reg").unconditionalRead)
        const probes = [
            ["Balance", "t.account$, t.amount_balance$"],
            ["Turnovers", "t.account$, t.amount_turnover_dt$"],
            ["BalanceAndTurnovers", "t.account$, t.amount_turnover_dt$"],
            ["DrCrTurnovers", "t.account_dr$, t.amount_turnover$"],
            ["RecordsWithExtDimensions", "t.recorder$, t.amount$"],
            ["", "t.recorder$, t.amount$"],
        ]
        function buildQueries(built) {
            return probes.map(([op, fields]) => ["","ALLOWED "].map(mode =>
                compileRegisterQuery$(`SELECT ${mode}${fields} FROM AccountingRegister.t_reg${op ? "."+op+"()" : ""} t`,
                    schema, [], built.registerQueryTypes)))
        }
        const full = buildQueries(model)
        const changed = buildQueries(original)
        for (const q of full.flat()) for (const fn of q.functions) {
            assert(!fn.accessQuery)
            assert.doesNotMatch(fn.sql,/a_accounting_require_scope/)
        }
        assert(changed.every(pair => pair[0].functions[0].accessQuery))
        const publish = (payload, pairs) => accountingPublication(schema, {...payload,register_functions:[
            ...payload.register_functions,...pairs.flatMap(pair => pair.flatMap(q => q.functions)),
        ]})
        const open = publish(model.payload,full)
        const locked = publish(original.payload,changed)
        const asReader = `SET LOCAL ROLE r1_runtime;
            SET LOCAL r1.current_user_ref='00000000-0000-4000-8000-000000000001';
            SET LOCAL r1.test_dept='00000000-0000-4000-8000-000000000002';`
        const stmt = q => `SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)), '[]') FROM (${q.query}) x;`
        // Publication creates transaction-local tables. Commit the first
        // publication on this disposable schema before testing the second.
        sql(open)
        const routes = JSON.parse(sql(`
            SELECT jsonb_object_agg(b.table_name,o.unfiltered_totals)
            FROM a_accounting_register_binding b JOIN a_accounting_register_options o USING (type_id);`))
        assert.deepEqual(routes,{t_reg:["at","at0","at_ext","ct"],t_simple:null})
        assert.equal(sql(`SELECT count(*) FROM a_accounting_policy_eligibility
                           WHERE register_oid='t_reg'::regclass;`), "0")
        const replies = sql(`BEGIN;
            ${open}
            ${asReader}
            ${full.flat().map(stmt).join("\n")}
            RESET ROLE;
            ROLLBACK;`).split(/\r?\n/).map(x => JSON.parse(x))
        assert.equal(replies.length,12)
        for (let j=0; j<12; j+=2) {
            assert(replies[j].length>0,probes[j/2][0])
            assert.deepEqual(replies[j],replies[j+1])
        }
        assert.throws(() => sql(`BEGIN; ${locked} ${asReader} ${stmt(changed[0][0])} ROLLBACK;`),
            /Accounting register access denied/)
        for (const action of [
            "DROP POLICY a_rls_211 ON t_reg;",
            "ALTER POLICY a_rls_211 ON t_reg USING(false);",
            "CREATE POLICY block ON t_coa AS RESTRICTIVE FOR SELECT TO r1_runtime USING(false);",
            "REVOKE SELECT ON t_reg FROM r1_runtime;",
        ]) {
            const invalid = structuredClone(model.payload)
            invalid.rls_policies.at(-1).sql += "\n"+action
            assert.throws(() => sql("BEGIN;\n" + publish(invalid,full) + "\nROLLBACK;"), /Unconditional accounting read/)
        }
        const late = structuredClone(model.payload)
        late.configuration_saved.push({file_name:"late-on_configuration_saved.sql",
            sql:"ALTER POLICY a_rls_209 ON t_coa USING (false);"})
        assert.throws(() => sql("BEGIN;\n" + publish(late,full) + "\nROLLBACK;"), /Unconditional accounting read/)
        sql(restore)
        assert.equal(sql("SELECT count(*) FROM a_accounting_register_options WHERE unfiltered_totals IS NOT NULL;"),"0")
        console.log("Verified unconditional reads, journal, publication changes and five invalid grants")
    } finally {
        rmSync(model.tmpDir, {recursive:true, force:true})
    }
}
