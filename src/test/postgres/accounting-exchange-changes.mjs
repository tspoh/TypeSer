import assert from "node:assert/strict"
import {snapshot, verifyLedger, verifyPair} from "./accounting-exchange-state.mjs"

// A metadata change is not a replacement of a recorder set. Reconcile
// the two local projections without retransmitting the primary rows.
const changes = {
    swap: "a.ext_dimension_types$:=ARRAY[(a.ext_dimension_types$)[2],(a.ext_dimension_types$)[1]];",
    disable: "a.flag_qty$:=false;",
    enable: "a.flag_qty$:=true;",
    remove: "a.ext_dimension_types$:=ARRAY[(a.ext_dimension_types$)[1]];",
    offBalance: "a.off_balance$:=true;",
    balance: "a.off_balance$:=false;",
}

function chart(step,loading) {
    return `DO $account$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; a t_coa;
    BEGIN
        SELECT * INTO STRICT a FROM t_coa WHERE code$='41.08.1';
        ${changes[step]}
        CALL a_call_save_obj(ctx,res,a,NULL,${loading});
        IF res.failed THEN RAISE EXCEPTION 'Chart edit refused %',res.msg; END IF;
    END $account$;`
}

export async function metadataChanges(ab,ba,ac,ca,api) {
    const {items,confirm,unchanged,sqlHelpers} = api
    const a=ab.from, b=ab.to, c=ac.to
    assert.equal(ac.deliver(ac.issue()).applied,8)
    confirm(ca,8)
    verifyPair(a,c,"before-metadata")
    unchanged(a,"ordinary-off",()=>a.sql(sqlHelpers+chart("offBalance",false)),
        /Account with postings cannot be modified|Chart edit refused/)
    for (const [out,back,change] of [
        [ab,ba,"swap"],[ba,ab,"swap"],[ab,ba,"disable"],[ba,ab,"enable"],
        [ab,ba,"offBalance"],[ba,ab,"balance"],[ab,ba,"remove"]
    ]) {
        const first=state=>state.t_reg.find(r=>r.rn$===1)
        const before = first(snapshot(out.from,"before-"+change))
        out.from.sql(sqlHelpers+chart(change,change==="offBalance"||change==="balance"))
        const local = snapshot(out.from,"changed-"+change)
        verifyLedger(out.from,local)
        const m = first(local)
        if (change==="swap") {
            assert.deepEqual([m.ext_kind_dr2$,m.ext_val_dr2$],[before.ext_kind_dr1$,before.ext_val_dr1$])
            assert.deepEqual([m.ext_kind_dr1$,m.ext_val_dr1$],[before.ext_kind_dr2$,before.ext_val_dr2$])
        } else if (change==="remove") {
            assert.deepEqual([m.ext_kind_dr2$,m.ext_val_dr2$],[null,null])
            assert.deepEqual(m.ext_val_dr1$,before.ext_val_dr1$)
        } else if (change==="disable" || change==="enable") {
            assert.equal(m.qty_dr$,change==="disable" ? null : 0)
            if (change==="disable") assert.equal(before.qty_dr$,3.168)
        }
        const packet = out.issue()
        assert.deepEqual(items(packet).map(item=>item.type),["t_coa"])
        assert.equal(out.deliver(packet).applied,1)
        const [,after]=verifyPair(out.from,out.to,change)
        assert.equal(after.t_reg.length,3)
        assert.equal(after.t_simple.length,2)
        confirm(back,1)
    }
    console.log("Verified remote reordering, accounting flags, off-balance status and assignment removal with live sets")

    const edit = `DO $kind$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; k t_sc_types;
    BEGIN
        SELECT * INTO STRICT k FROM t_sc_types WHERE code$='DREF';
        SELECT type$ INTO STRICT k.type$ FROM t_sc_types WHERE code$='002';
        CALL a_call_save_obj(ctx,res,k);
        IF res.failed THEN RAISE EXCEPTION 'Kind refused %',res.msg; END IF;
    END $kind$;`
    const mismatch = /Accounting movement has an incompatible extra dimension value/
    unchanged(a,"incompatible-kind",()=>a.sql(sqlHelpers+"BEGIN;"+edit+"COMMIT;"),mismatch)
    a.sql(sqlHelpers+"BEGIN;"+edit+`
        DO $replace$
        DECLARE doc uuid;
        BEGIN
            SELECT ref$ INTO STRICT doc FROM t_doc WHERE code$='DOC-1';
            PERFORM pg_temp.movements('t_reg',doc,'[]');
            PERFORM pg_temp.movements('t_simple',doc,'[]');
        END $replace$; COMMIT;`)
    const local = snapshot(a,"new-definition")
    verifyLedger(a,local)
    assert.equal(local.t_reg.length+local.t_simple.length,0)
    const justType = ab.issue({filter:[{type:"t_sc_types"}]})
    assert.deepEqual(items(justType).map(x=>x.type),["t_sc_types"])
    unchanged(b,"kind-only",()=>ab.deliver(justType),mismatch)
    const direct = ab.issue()
    assert.deepEqual(items(direct).map(x=>x.type),["t_sc_types","t_reg","t_simple"])
    const extra = await api.receiveRace(ba,direct,mismatch)
    assert.equal(ab.deliver(direct).applied,3)
    verifyPair(a,b,"definition-first")
    confirm(ba,3)
    const reverse = ac.issue({filter:[[{type:"t_reg"},{type:"t_simple"}],[{type:"t_sc_types"},{type:"t_coa"}]]})
    assert.deepEqual(items(reverse).map(x=>x.type),["t_reg","t_reg","t_simple","t_sc_types","t_coa"])
    // A received a separately reissued empty set from B. That new key
    // has to be forwarded intact to C alongside the original recorder.
    const forwarded = items(reverse).filter(x=>x.type==="t_reg")
    for (const row of forwarded) {
        assert.deepEqual(row.rows,[])
        assert.equal(row.recorder_type,"t_doc")
    }
    assert.deepEqual(forwarded.map(x=>x.recorder).sort(),
        [local.t_doc[0].ref$,extra.slice(0,-4)+a.ids.t_doc.slice(-4)].sort())
    assert.equal(ac.deliver(reverse).applied,5)
    verifyPair(a,c,"sets-first")
    confirm(ca,5)
    console.log("Verified direct characteristic change, incompatible partial transfer, concurrent edit, both complete orders")
}
