import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {snapshot, verifyLedger, verifyPair} from "./accounting-exchange-state.mjs"

// A posted document is a separate exchange unit. Its handler exists only
// on the writing side of a local post, never on receipt of the three units.
export function postedDocument(source) {
    const begin = source.indexOf("export class t_doc ")
    const end = source.indexOf("export class trigger ",begin)
    assert(begin>=0 && end>begin)
    const doc = source.slice(begin,end).replace("declare code$:", "declare posted$: boolean;\n    declare code$:")
        .replace("instanceFields$: () => ({","instanceFields$: () => ({posted$: {role: attr_standard, type: sys_bool}, ")
    return source.slice(0,begin)+doc+source.slice(end)
}

export function postingTriggers(add) {
    for (const phase of ["posting","undo_posting"]) {
        add("doc_"+phase,phase,["t_doc"],`--<<MD
-- Trigger type: ${phase}
DROP PROCEDURE IF EXISTS event_doc_${phase} CASCADE;
CREATE PROCEDURE event_doc_${phase}(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_document_post_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
DECLARE d t_doc; m t_reg; s t_simple; ss t_simple[]; cr uuid;
BEGIN
    IF NOT a_reference_admin(ctx) THEN RAISE EXCEPTION 'Accounting fixture permission denied'; END IF;
    d := object_row;
    INSERT INTO ax_exchange_events(event,detail) VALUES ('${phase}',to_jsonb(d));
    ${phase==="posting" ? `
    SELECT ref$ INTO STRICT m.dept_bal$ FROM t_dept WHERE code$='D';
    SELECT ref$ INTO STRICT m.account_dr$ FROM t_coa WHERE code$='41.08.1';
    SELECT ref$ INTO STRICT cr FROM t_coa WHERE code$='80';
    m.period$:=d.date$; m.period_adjustment$:=5; m.active$:=true; m.rn$:=0;
    m.account_cr$:=cr; m.amount$:=(write_ctx.params->>'amount')::numeric;
    m.tag_dr$:='posted'; m.tag_cr$:='period';
    CALL a_document_set_records(write_ctx,ARRAY[m],true,true);
    s.active$:=true; s.rn$:=0; s.period$:=d.date$; s.record_type$:=0;
    s.account$:=m.account_dr$; s.amount_s$:=m.amount$;
    ss:=ARRAY[s]; s.record_type$:=1;
    SELECT ref$ INTO STRICT s.account$ FROM t_coa WHERE code$='41';
    CALL a_document_set_records(write_ctx,array_append(ss,s),true,true);` : ""}
END;
$body$ LANGUAGE plpgsql;
`)
    }
}

const save = (code,mode,month,amount) => `DO $local$
DECLARE
    ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; d t_doc;
BEGIN
    SELECT * INTO d FROM t_doc WHERE code$='${code}';
    IF NOT FOUND THEN
        d.version$:=0; d.code$:='${code}'; d.is_deleted$:=false; d.posted$:=false;
    END IF;
    d.date$:=make_timestamp(2025,${month},19,11,12,13);
    CALL a_call_save_obj(ctx,res,d,'{"document_write_mode":"${mode}","amount":${amount}}'::jsonb,false);
    IF res.failed OR d.ref$ IS NULL THEN RAISE EXCEPTION 'Document write failed: %',res.msg; END IF;
END $local$;`

const phases = s => s.ax_exchange_events.filter(e=>["posting","undo_posting"].includes(e.event)).map(e=>e.event)
const units = ["t_doc","t_reg","t_simple"]
const sets = units.slice(1)
function rowsFor(state,ref) {
    return units.map((name,i)=>state[name].filter(r=>r[i?"recorder$":"ref$"]===ref))
}
function checkDoc(state, code, month, amount) {
    const doc = state.t_doc.find(d=>d.code$===code)
    assert(doc,code)
    assert.equal(doc.posted$,!!amount)
    assert.equal(doc.date$,`2025-0${month}-19T11:12:13`)
    const [,main,simple] = rowsFor(state,doc.ref$)
    assert.equal(main.length,amount?1:0)
    assert.equal(simple.length,amount?2:0)
    if (amount) {
        assert.equal(main[0].amount$,amount)
        assert.equal(main[0].period_adjustment$,5)
        assert.deepEqual(simple.map(s=>s.record_type$).sort(),[0,1])
        for (const s of simple) assert.equal(s.amount_s$,amount)
        for (const s of main.concat(simple)) assert.equal(s.period$,doc.date$)
    }
    return doc.ref$
}

export function postedCases(a,b,c,api) {
    const {configure,activate,sqlHelpers,confirm,items,save:write,pending} = api
    configure([a,b,c])
    const [ab,ba] = activate(a,b)
    const [ac,ca]=activate(a,c)
    activate(b,c)
    write(a,"t_dept",{"-3":"D","-2":"Department"})
    a.sql(sqlHelpers+api.seed)
    assert.equal(ab.deliver(ab.issue()).applied,8)
    confirm(ba,8)
    verifyPair(a,b,"baseline")
    if (api.scenario==="--links") return api.checkLocalLinks(a,b,c,ab,ba,api)
    if (api.scenario==="--writes") return api.checkWriteModes(a,sqlHelpers)
    if (api.scenario==="--cascade") return cascades(ab,ba,api)
    if (api.scenario==="--changes") return api.metadataChanges(ab,ba,ac,ca,api)
    for (const [step,out,back,mode,month,amount] of [
        ["post",ab,ba,"post",1,33.01],
        ["repost",ba,ab,"post",3,44.02],
        ["undo",ab,ba,"undo",3,0]
    ]) {
        const earlier = phases(snapshot(out.to,step+"-earlier"))
        out.from.sql(sqlHelpers+save("D1",mode,month,amount))
        const local = snapshot(out.from,step+"-local")
        verifyLedger(out.from,local)
        checkDoc(local,"D1",month,amount)
        assert.equal(phases(local).at(-1),amount?"posting":"undo_posting")
        for (const t of units) assert.equal(pending(local,out.to.label,t).length,1)
        const file = out.issue()
        const received = items(file)
        assert.deepEqual(received.map(t=>t.type).sort(),units)
        for (const t of received.filter(t=>sets.includes(t.type)))
            assert.equal(t.rows.length,amount ? t.type==="t_simple"?2:1 : 0)
        assert.equal(out.deliver(file).applied,3)
        const [,remote] = verifyPair(out.from,out.to,step)
        checkDoc(remote,"D1",month,amount)
        assert.deepEqual(phases(remote),earlier)
        for (const t of units) assert.equal(pending(remote,out.from.label,t).length,0)
        confirm(back,3)
    }
    console.log("Verified local post, reverse repost with new period, undo and independent receipt of document and both sets")
    for (const peer of [a,b]) peer.sql(resolution)
    collisionBatch(ab,ba,false,api)
    collisionBatch(ba,ab,true,api)
}

// The recipient's configuration decides on each unit. Keep ignore separate
// from send_back. Never construct a live document from a lone arriving set.
const resolution = `
CREATE FUNCTION ax_resolve(ctx a_ctx, e jsonb) RETURNS jsonb LANGUAGE plpgsql AS $handler$
DECLARE
    rules jsonb:=current_setting('r1.test_decisions')::jsonb;
    doc text:=coalesce(e#>>'{key,-1}',e#>>'{key,-14}');
    chosen jsonb:=rules->left(doc,32);
BEGIN
    IF NOT a_reference_admin(ctx) OR chosen IS NULL OR e->>'direction'<>'receive'
        OR e->>'target' NOT IN ('t_doc','t_reg','t_simple') THEN RAISE EXCEPTION 'Unexpected conflict %',e; END IF;
    INSERT INTO ax_exchange_events(event,detail) VALUES('conflict',e||jsonb_build_object('choice',chosen));
    RETURN chosen;
END $handler$;
REVOKE ALL ON FUNCTION ax_resolve(a_ctx,jsonb) FROM PUBLIC,r1_runtime;`

const policy = {
    accept:{action:"accept"},
    ignore:{action:"ignore"},
    acceptReturn:{action:"accept",send_back:true},
    ignoreReturn:{action:"ignore",send_back:true},
}

function decide(direction, file, matrix, api, edits) {
    const choice = r => edits ? policy.ignore : policy[r.operation]
    const instructions = Object.fromEntries(matrix.map(r=>[r.ref.slice(0,-4),choice(r)]))
    const status = JSON.parse(direction.to.sql(api.sqlHelpers+`
        SET "r1.test_decisions"=${api.quote(JSON.stringify(instructions))};
        SELECT pg_temp.import_message('t_nodes',${api.quote(file)},NULL,true,'ax_resolve(a_ctx,jsonb)'::regprocedure);
    `))
    const state = snapshot(direction.to,edits?"received-changes":"received-deletions")
    const calls = state.ax_exchange_events.filter(e=>e.event==="conflict")
        .sort((a,b)=>a.seq-b.seq).slice(-api.items(file).length)
    assert.equal(calls.length,api.items(file).length)
    for (const {detail:e} of calls) {
        const ref = e.key["-14"] ?? e.key["-1"]
        const row = matrix.find(r=>r.ref.slice(0,-4)===ref.slice(0,-4))
        assert(row)
        assert.deepEqual(e.choice,choice(row))
        assert.equal(!!e.registration,edits || row.edited.includes(e.target))
    }
    assert.equal(status.ignore,calls.filter(x=>x.detail.choice.action==="ignore").length)
    assert.equal(status.send_back,calls.filter(x=>x.detail.choice.send_back).length)
    verifyLedger(direction.to,state)
    return state
}

function changeSet(ref) {
    return `DO $main$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; m t_reg; batch t_reg[];
    BEGIN
        SELECT * INTO STRICT m FROM t_reg WHERE recorder$='${ref}';
        m.amount$:=67.89;
        batch:=ARRAY[m];
        CALL a_call_save_register_set(ctx,res,m.recorder$,batch,'replace');
        IF res.failed THEN RAISE EXCEPTION 'Movement change failed %',res.msg; END IF;
    END $main$;`
}

function deny(direction,operation,api,file=null) {
    const {from,node} = direction
    const field = `target_type_id=pg_temp.tid('t_reg') AND peer=${node}
        AND plan_type_id=pg_temp.tid('t_nodes') AND operation='${operation}'`
    from.sql(api.sqlHelpers+`DO $deny$
        DECLARE ctx a_ctx:=pg_temp.lab_ctx();
        BEGIN
            INSERT INTO a_exchange_field_denial(plan_type_id,peer,actor,site,target_type_id,field_id,operation)
            SELECT pg_temp.tid('t_nodes'),${node},ctx.current_user_ref,ctx.site,f.owner_id,f.id,'${operation}'
            FROM a_exchange_field f WHERE f.owner_id=pg_temp.tid('t_reg') AND f.name='amount$';
            IF NOT FOUND THEN RAISE EXCEPTION 'No field'; END IF;
        END $deny$;`)
    api.unchanged(from,"denied-"+operation,()=>file ? file() : direction.issue(),/exchange_access_denied/)
    assert.equal(from.sql(api.sqlHelpers+`DELETE FROM a_exchange_field_denial WHERE ${field} RETURNING 1;`),"1")
}

function validateConflict(data,r,ref,alive) {
    const [docs,main,simple] = rowsFor(data,ref)
    if (!alive) {
        assert.deepEqual([docs,main,simple],[[],[],[]])
        return
    }
    assert.deepEqual([docs.length,main.length,simple.length],[1,1,2])
    assert.equal(docs[0].posted$,true)
    assert.equal(docs[0].date$.slice(5,7), r.variant==="document"?"02":r.variant==="both"?"04":"01")
    assert.equal(main[0].amount$,r.variant==="document"?56.78:r.variant==="both"?78.91:67.89)
    for (const row of [...main,...simple]) assert.equal(row.period$.slice(5,7),r.variant==="both"?"04":"01")
    for (const row of simple) assert.equal(row.amount_s$,r.variant==="both"?78.91:56.78)
}

function collisionBatch(remove,modify,editsFirst,api) {
    const {sqlHelpers,items,pending,registration,confirm} = api
    const a=remove.from, b=modify.from
    const matrix=[]
    for (const operation of Object.keys(policy)) for (const variant of ["document","movement","both"]) {
        const code = a.label+"-"+String(matrix.length+1)
        const edited = variant==="both" ? units : [variant==="document" ? "t_doc" : "t_reg"]
        matrix.push({operation,variant,code,edited})
    }
    a.sql(sqlHelpers+"BEGIN;\n"+matrix.map(r=>save(r.code,"post",1,56.78)).join("\n")+"\nCOMMIT;")
    verifyLedger(a,snapshot(a,"new-posts"))
    const sent = remove.issue()
    assert.equal(remove.deliver(sent).applied,3*matrix.length)
    confirm(modify,3*matrix.length)
    const [left,right] = verifyPair(a,b,"before-conflict")
    for (const r of matrix) {
        r.ref=checkDoc(left,r.code,1,56.78)
        r.remote=checkDoc(right,r.code,1,56.78)
        assert.equal(r.ref.slice(0,-4),r.remote.slice(0,-4))
    }
    const removed = a.sql(sqlHelpers+"BEGIN;\n"+matrix.map(r=>
        `SELECT pg_temp.delete_obj('t_doc','${r.ref}');`).join("\n")+"\nCOMMIT;")
    assert.deepEqual(removed.split(/\r?\n/),matrix.map(()=>"t"))
    b.sql(sqlHelpers+"BEGIN;\n"+matrix.map(r=>r.variant==="movement"?changeSet(r.remote):
        r.variant==="both"?save(r.code,"post",4,78.91):save(r.code,"save",2,0)).join("\n")+"\nCOMMIT;")
    const deleted = snapshot(a,"deleted"), changed = snapshot(b,"changed")
    verifyLedger(a,deleted)
    verifyLedger(b,changed)
    const queued = (state,node,t,ref) => pending(state,node,t).find(q=>(q.ref$??q.recorder$)===ref)
    for (const r of matrix) {
        validateConflict(deleted,r,r.ref,false)
        validateConflict(changed,r,r.remote,true)
        for (const t of units) {
            assert(queued(deleted,b.label,t,r.ref))
            assert.equal(!!queued(changed,a.label,t,r.remote),r.edited.includes(t))
        }
    }
    deny(remove,"read",api)
    const tombstones = remove.issue(editsFirst?{filter:[sets.map(type=>({type})),[{type:"t_doc"}]]}:{})
    const edits = modify.issue()
    assert.equal(items(edits).length,matrix.reduce((n,r)=>n+r.edited.length,0))
    assert.equal(items(tombstones).length,3*matrix.length)
    assert.equal(items(tombstones).findIndex(x=>x.type==="t_doc"),editsFirst?2*matrix.length:0)
    for (const x of items(tombstones)) {
        if (x.type==="t_doc") assert.equal(x.kind,"deletion")
        else assert.deepEqual(x.rows,[])
    }
    deny(modify,"write",api,()=>remove.deliver(tombstones))
    api.unchanged(b,"after-delete",()=>remove.deliver(tombstones,null,
        editsFirst?"object_before_delete":"records_on_write"),/exchange_(delete|write)_refused|Accounting fixture rejected/)
    const deliverEdits = ()=>decide(modify,edits,matrix,api,true)
    const deliverDeletes = ()=>decide(remove,tombstones,matrix,api,false)
    const [atA,atB] = editsFirst?[deliverEdits(),deliverDeletes()]:[deliverDeletes(),deliverEdits()].reverse()
    assert.deepEqual(phases(atA),phases(deleted))
    assert.deepEqual(phases(atB),phases(changed))
    for (const r of matrix) {
        const rule = policy[r.operation]
        validateConflict(atA,r,r.ref,false)
        validateConflict(atB,r,r.remote,rule.action==="ignore")
        for (const t of units) {
            assert(queued(atA,b.label,t,r.ref))
            const anticipated = !!(rule.send_back || rule.action==="ignore" && r.edited.includes(t))
            assert.equal(!!queued(atB,a.label,t,r.remote),anticipated)
            assert(queued(atB,"C",t,r.remote))
        }
    }

    // Ignoring a peer's deletion does not register the untouched units.
    // The configuration explicitly includes them before returning a live
    // document. Do this before acknowledging the earlier partial file.
    for (const r of matrix.filter(r=>r.operation==="ignore")) for (const t of units) {
        if (r.edited.includes(t)) continue
        const key = t==="t_doc" ? {ref:r.remote} : {recorder_type:"t_doc",recorder:r.remote}
        registration(modify,t,key,false)
    }
    const reply = modify.issue()
    assert.equal(items(reply).length,3*matrix.filter(r=>r.operation!=="accept").length)
    const result = modify.deliver(reply)
    assert.equal(result.deleted_noop,3)
    assert.equal(result.applied,24)
    const [finalA,finalB] = verifyPair(a,b,"resolved")
    for (const r of matrix) {
        const live = policy[r.operation].action==="ignore"
        validateConflict(finalA,r,r.ref,live)
        validateConflict(finalB,r,r.remote,live)
    }
    assert.deepEqual(phases(finalA),phases(deleted))
    confirm(remove,items(reply).length)
    const [cleanA,cleanB] = verifyPair(a,b,"ack-conflicts")
    for (const t of units) {
        assert.deepEqual(pending(cleanA,b.label,t),[])
        assert.deepEqual(pending(cleanB,a.label,t),[])
    }
    console.log("Verified",matrix.length,"collisions",a.label,editsFirst?"changes first":"deletions first")
}

function rotate(direction,reply,api) {
    const op = randomUUID()
    const close = (out,action,other=null) => out.from.sql(api.sqlHelpers+`
        SELECT a_exchange_close(pg_temp.lab_ctx(),'t_nodes',${out.node},'${out.id}','${op}',
            'rotate','${action}',${api.quote(other)}::jsonb);`)
    let l=null, r=null
    for (const step of ["drain","inspect","freeze","approve","finish"])
        [l,r] = [close(direction,step,step==="inspect"?null:r),close(reply,step,step==="inspect"?null:l)]
    const [next,back] = api.activate(direction.from,direction.to)
    assert.notEqual(next.id,direction.id)
    return [next,back]
}

function cascades(ab,ba,api) {
    const a=ab.from, b=ba.from
    const {configure,activate,sqlHelpers,confirm,items,pending,unchanged} = api
    configure([a,b],"t_partial")
    const [partial,receipt]=activate(a,b,"t_partial")
    a.sql(sqlHelpers+save("PARTIAL","post",2,71.57))
    const initial = ab.issue()
    assert.equal(ab.deliver(initial).applied,3)
    confirm(ba,3)
    const [left,right] = verifyPair(a,b,"before-link")
    const ref = checkDoc(left,"PARTIAL",2,71.57)
    const remote = checkDoc(right,"PARTIAL",2,71.57)
    assert.deepEqual(pending(left,"B","t_simple","t_partial"),[])
    assert.equal(partial.deliver(partial.issue()).applied,2)
    confirm(receipt,2)
    verifyPair(a,b,"partial-overlap")
    assert.equal(a.sql(sqlHelpers+`SELECT pg_temp.delete_obj('t_doc','${ref}');`),"t")
    const gone = snapshot(a,"cascade")
    verifyLedger(a,gone)
    validateConflict(gone,{},ref,false)
    for (const t of units) {
        assert.equal(pending(gone,"B",t,"t_partial").length,t==="t_simple"?0:1)
        assert.equal(pending(gone,"B",t).length,1)
    }
    const standalone = partial.issue({filter:[{type:"t_doc"}]})
    assert.deepEqual(items(standalone).map(x=>x.kind),["deletion"])
    assert.equal(partial.deliver(standalone).deleted,1)
    const only = snapshot(b,"without-sets")
    verifyLedger(b,only)
    assert.deepEqual(rowsFor(only,remote).map(x=>x.length),[0,1,2])
    assert.deepEqual(rowsFor(only,remote).slice(1),rowsFor(right,remote).slice(1))
    confirm(receipt,1)
    const clear = partial.issue()
    assert.deepEqual(items(clear).map(x=>[x.type,x.rows]),[["t_reg",[]]])
    assert.equal(partial.deliver(clear).applied,1)
    const second = snapshot(b,"outside-plan")
    verifyLedger(b,second)
    assert.deepEqual(rowsFor(second,remote).map(x=>x.length),[0,0,2])
    assert.deepEqual(rowsFor(second,remote)[2],rowsFor(right,remote)[2])
    confirm(receipt,1)
    const full = ab.issue()
    const end = ab.deliver(full)
    assert.equal(end.deleted_noop,1)
    assert.equal(end.applied,2)
    // The receipt in another plan registered the deletion for A.
    // An accepted clear consumes that set's registration. A no-op deletion
    // leaves the independent registration for the original recipient.
    const waiting=snapshot(b,"noop-in-full")
    assert.deepEqual(pending(waiting,"A","t_doc"),pending(second,"A","t_doc"))
    for (const t of sets) assert.deepEqual(pending(waiting,"A",t),[])
    const reverse = ba.issue()
    assert.deepEqual(items(reverse).map(x=>[x.type,x.kind]),[["t_doc","deletion"]])
    const back = ba.deliver(reverse)
    assert.equal(back.removed,3)
    assert.equal(back.deleted_noop,1)
    confirm(ab,1)
    const [,final]=verifyPair(a,b,"explicit-clear")
    for (const t of units) assert.deepEqual(pending(final,"A",t),[])
    validateConflict(final,{},remote,false)
    assert.deepEqual(phases(final),phases(right))
    console.log("Verified ordinary document cascade, loaded deletion only, omitted register and explicit clears")

    // The second post changes the same key between receipt and ACK.
    // Carry precisely these newer registrations across a transport rotation.
    b.sql(sqlHelpers+save("SECOND","post",2,81.22))
    const posted = ba.issue()
    assert.equal(ba.deliver(posted).applied,3)
    const [old] = verifyPair(b,a,"late-start")
    const returned = ab.issue()
    b.sql(sqlHelpers+save("SECOND","post",3,81.23))
    assert.equal(ab.deliver(returned).removed,0)
    const fresh = snapshot(b,"carried")
    verifyLedger(b,fresh)
    for (const t of units) {
        const [now]=pending(fresh,"A",t)
        assert.equal(now.message_no$,null)
        assert.notEqual(now.change_id$,pending(old,"A",t)[0].change_id$)
    }
    const [next,reply] = rotate(ba,ab,api)
    unchanged(a,"old-channel",()=>next.deliver(posted),/exchange_(wrong_channel|channel_mismatch|old_number)/)
    const newFile = next.issue()
    assert.equal(items(newFile).length,3)
    const accepted = next.deliver(newFile)
    assert.equal(accepted.number,1)
    assert.equal(accepted.ack,0)
    confirm(reply,3)
    const [done,remoteDone]=verifyPair(b,a,"cycle-end")
    for (const state of [done,remoteDone]) {
        checkDoc(state,"SECOND",3,81.23)
        assert.equal(state.a_exchange_channel.find(x=>x.channel_id===ba.id).stage,"closed")
        assert.equal(state.a_exchange_channel.find(x=>x.channel_id===next.id).stage,"active")
        assert(state.a_exchange_packet.some(x=>x.channel_id===ba.id))
    }
    for (const t of units) assert.deepEqual(pending(done,"A",t),[])
    console.log("Verified later write before ACK, rotation with carried keys, old packet refusal and new counters")
}
