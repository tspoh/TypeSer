import assert from "node:assert/strict"
import {accountingPublication} from "./accounting-model.mjs"

// A missing selection in a reference union is a different analytical
// key from a selected empty reference, and from an ordinary reference.
export function unionRegisterDimensions(source) {
    const model = source.replace("export class configuration extends md_metadata", `
import {attr_ref_union, md_ref_union} from "src/platform/metadata/metadata"
export class t_party extends md_ref_union {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.admin$, app_site.site1$], code$: 471, description$: "Party"}),
        types$: () => [t_dept, t_doc],
    }
}
export class configuration extends md_metadata`)
    return ["t_sales","t_accum","t_facts"].reduce((s, name) => {
        const first = s.indexOf("export class " + name + " extends ")
        const last = s.indexOf("\n}", first)
        assert(first > 0 && last > first)
        const composite = name === "t_facts" ?
            "analytic$: {role:attr_scalar_ref_union, type:t_sc_val, code$:8, info_register_kind$:sys_info_register_field_kind.dimension$}," : ""
        const revised = s.slice(first,last)
            .replace("declare amount$", (composite ? "declare analytic$: any\n    " : "")+"declare detail$: any\n    declare amount$")
            .replace("amount$: {role:", `detail$: {role:attr_ref_union, type:t_party, code$:7, info_register_kind$:sys_info_register_field_kind.dimension$},
            ${composite}
            amount$: {role:`)
            .replace("periodicity$:sys_info_register_periodicity.recorder_position$,",
                "periodicity$:sys_info_register_periodicity.recorder_position$, enable_totals_slice_first$:true, enable_totals_slice_last$:true,")
        assert(revised.includes("detail$: {role:"))
        return s.slice(0,first) + revised + s.slice(last)
    }, model)
}

export function checkUnionTotals(a, shared) {
    const publish = () => a.sql(accountingPublication(a.owner.name, a.payload))
    const keys = () => a.sql(`SELECT count(*) FROM pg_constraint c JOIN pg_index i ON i.indexrelid=c.conindid
        JOIN a_type_map t ON t.class_oid=c.conrelid AND t.t_typ='t'
        WHERE t.type_name IN ('t_sales$turnover','t_accum$balance','t_facts$slice_first','t_facts$slice_last')
            AND c.contype='u' AND i.indnullsnotdistinct AND c.conname='pk_'||t.id;`)
    assert.equal(keys(), "4", a.sql(`SELECT f.owner_name,f.field_type_t_typ,c.contype FROM a_type_field_map f
        LEFT JOIN pg_constraint c ON c.conrelid=f.class_oid AND c.contype IN ('p','u')
        WHERE f.field_name='detail$' ORDER BY f.owner_id;`))
    // Reproduce the old catalog on this disposable schema and publish the
    // very same metadata twice. Only the first publication needs repair.
    a.sql(`ALTER TABLE t_sales$turnover DROP CONSTRAINT pk_${a.ids.t_sales$turnover},
        ADD CONSTRAINT pk_${a.ids.t_sales$turnover} PRIMARY KEY (period$,dept$,detail$);`)
    assert.equal(keys(), "3")
    publish()
    assert.equal(keys(), "4")
    const relation = () => a.sql("SELECT 't_sales$turnover'::regclass::oid;")
    const oid = relation()
    publish()
    assert.equal(relation(), oid)
    assert.equal(keys(), "4")
    const result = a.sql(shared + `DO $test$
    DECLARE
        ctx a_ctx:=pg_temp.lab_ctx();
        res a_result:=(false,'{}',false);
        sale t_sales; sales t_sales[];
        stock t_accum; stocks t_accum[];
        fact t_facts; facts t_facts[];
        reg text;
        rid text;
    BEGIN
        SELECT ref$ INTO STRICT sale.recorder$ FROM t_doc WHERE code$='DOC-1';
        SELECT ref$ INTO STRICT sale.dept$ FROM t_dept WHERE code$='D';
        sale.period$:='2025-03-01';
        sale.rn$:=1; sale.active$:=true; sale.amount$:=11;
        sales:=ARRAY[sale];
        stock:=jsonb_populate_record(NULL::t_accum,to_jsonb(sale));
        stock.is_debit$:=true;
        stocks:=ARRAY[stock];
        fact:=jsonb_populate_record(NULL::t_facts,to_jsonb(sale));
        facts:=ARRAY[fact];
        CALL a_call_save_register_set(ctx,res,sale.recorder$,sales,'replace');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,stocks,'replace');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,facts,'replace');
        IF res.failed THEN RAISE EXCEPTION 'Undefined dimension %',res.msg; END IF;

        sale.rn$:=2; sale.amount$:=13; sale.period$:='2025-03-02';
        stock.rn$:=2; stock.amount$:=13; stock.period$:=sale.period$;
        fact.rn$:=2; fact.amount$:=13; fact.period$:=sale.period$;
        sales:=ARRAY[sale]; stocks:=ARRAY[stock]; facts:=ARRAY[fact];
        CALL a_call_save_register_set(ctx,res,sale.recorder$,sales,'append');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,stocks,'append');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,facts,'append');
        IF res.failed OR (SELECT amount$ FROM t_sales$turnover WHERE detail$ IS NULL) IS DISTINCT FROM 24
           OR (SELECT amount$ FROM t_accum$balance WHERE period$='3999-11-01' AND detail$ IS NULL) IS DISTINCT FROM 24
           OR (SELECT amount$ FROM t_facts$slice_first) IS DISTINCT FROM 11
           OR (SELECT amount$ FROM t_facts$slice_last) IS DISTINCT FROM 13
        THEN RAISE EXCEPTION 'Append and winners %',res.msg; END IF;
        sale.rn$:=3;
        sale.detail$:=a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_dept' AND t_typ='t'));
        sale.amount$:=31;
        sales:=ARRAY[sale];
        sale.rn$:=4; sale.detail$:=sale.dept$; sale.amount$:=37;
        sales:=array_append(sales,sale);
        CALL a_call_save_register_set(ctx,res,sale.recorder$,sales,'append');
        IF res.failed OR (SELECT count(*) FROM t_sales$turnover)<>3
           OR (SELECT amount$ FROM t_sales$turnover WHERE detail$ IS NULL) IS DISTINCT FROM 24
           OR (SELECT amount$ FROM t_sales$turnover WHERE detail$=sale.dept$) IS DISTINCT FROM 37
        THEN RAISE EXCEPTION 'Unselected vs empty vs ordinary %',res.msg; END IF;

        FOREACH reg IN ARRAY ARRAY['t_sales','t_accum','t_facts'] LOOP
            SELECT id INTO STRICT rid FROM a_type_map WHERE type_name=reg AND t_typ='t';
            CALL a_call_rebuild_register_auxiliary(rid,NULL);
        END LOOP;
        IF (SELECT count(*) FROM t_sales$turnover)<>3 OR (SELECT amount$ FROM t_sales$turnover WHERE detail$ IS NULL) IS DISTINCT FROM 24
           OR (SELECT amount$ FROM t_accum$balance WHERE period$='3999-11-01') IS DISTINCT FROM 24
           OR (SELECT amount$ FROM t_facts$slice_first) IS DISTINCT FROM 11
           OR (SELECT amount$ FROM t_facts$slice_last) IS DISTINCT FROM 13
        THEN RAISE EXCEPTION 'Full recomputation mismatch'; END IF;
        sale.rn$:=1; sale.detail$:=NULL; sale.amount$:=29; sales:=ARRAY[sale];
        stock.rn$:=1; stock.amount$:=17; stocks:=ARRAY[stock];
        fact.rn$:=1; fact.amount$:=23; facts:=ARRAY[fact];
        CALL a_call_save_register_set(ctx,res,sale.recorder$,sales,'replace');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,stocks,'replace');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,facts,'replace');
        IF res.failed OR (SELECT amount$ FROM t_sales$turnover) IS DISTINCT FROM 29
           OR (SELECT amount$ FROM t_accum$balance WHERE period$='3999-11-01') IS DISTINCT FROM 17
           OR (SELECT amount$ FROM t_facts$slice_first) IS DISTINCT FROM 23
           OR (SELECT amount$ FROM t_facts$slice_last) IS DISTINCT FROM 23
        THEN RAISE EXCEPTION 'Replacement %',res.msg; END IF;
        sales:='{}'; stocks:='{}'; facts:='{}';
        CALL a_call_save_register_set(ctx,res,sale.recorder$,sales,'replace');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,stocks,'replace');
        CALL a_call_save_register_set(ctx,res,sale.recorder$,facts,'replace');
        IF res.failed OR EXISTS (SELECT FROM t_sales$turnover) OR EXISTS (SELECT FROM t_accum$balance WHERE amount$<>0)
           OR EXISTS (SELECT FROM t_facts$slice_first) OR EXISTS (SELECT FROM t_facts$slice_last)
        THEN RAISE EXCEPTION 'Stale auxiliary rows %',res.msg; END IF;
    END $test$;
    SELECT 'ok';`)
    assert.equal(result,"ok")
    console.log("PASS unselected and empty union keys, append, replacement, rebuild, cleanup and legacy publication")
}
