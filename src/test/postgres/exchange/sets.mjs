import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {pair,json,lab} from './lab.mjs';
import {events,queue,convert,hash,unchanged,evidence,partner,pick} from './checks.mjs';
import {isolated,accepted,modify,refusal,runOnce} from './boundary.mjs';
import {importRequest,exportRequest} from './runtime.mjs';
import {orderedSQL} from './races.mjs';
import {actor} from './groups.mjs';

export const docType='test_document',info='test_movements',price='test_prices',stock='test_stock',sales='test_sales';
export const excluded='test_private_movements',all=[info,price,stock,sales];
export const when='2026-12-19T08:09:10.000Z';
export const docFields=(code,note=code,ref,posted=true)=>({'-1':ref,'-3':code,'-4':when,'-10':posted,1:note});
export const document=(e,code,note=code,ref,posted=true)=>e.write(docType,docFields(code,note,ref,posted),!!ref);
export const there=(e,d)=>convert(e,docType,d);
export const docKey=recorder=>({recorder_type:docType,recorder});
export const keySet=(table,d)=>({table,keys:[table===docType?{ref:d}:docKey(d)]});
// Use separate SelectChanges calls for references and record sets.
export function pickSets(d,...list) {
    const filters=list.map(type=>({type,keys:keySet(type,d).keys}));
    return {filter:list.includes(docType)&&list.length>1?filters.map(f=>[f]):filters};
}
export const pending=(e,type,d)=>queue(e,type,`node_ref$=${lit(e.address)}
    AND ${type===docType?'ref$':'recorder$'}=${lit(d)}`)[0];
export const body=file=>JSON.parse(file).items;
export const element=(file,type,d)=>body(file).find(i=>i.type===type&&(!d||(i.ref??i.recorder)===d));
export const summary=(file)=>body(file).map(i=>[i.type,i.kind,i.change_id,i.rows?.length]);
export const note=(e,d)=>e.sql(`SELECT note$ FROM test_document WHERE ref$=${lit(d)};`);
export const records=(e,type,d)=>JSON.parse(e.sql(`SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY rn$),'[]')
    FROM ${type} r WHERE recorder$=${lit(d)};`));
export const checkedRows=(doc,n=1,active=true)=>({'-14':doc,'-12':n,'-19':active});
export const movement=(doc,value,key=doc,n=1,active=true)=>({...checkedRows(doc,n,active),1:key,2:value});
export const salesRow=(doc,value,article='X',n=1,active=true)=>({...checkedRows(doc,n,active),'-13':when,1:article,2:value});
export const balance=(doc,value,article='X',n=1,debit=true,active=true)=>({
    ...salesRow(doc,value,article,n,active),'-11':debit
});
export const prices=(doc,value,day,n,article='X')=>({...checkedRows(doc,n),'-13':`2026-12-${day}T00:00:00.000Z`,1:article,2:value});
export function writeAll(e,d,v,key=d,article='X') {
    e.sets(info,d,[movement(d,v,key)]);
    e.sets(price,d,[prices(d,v+1,22,1,article),prices(d,v,10,2,article)]);
    e.sets(stock,d,[balance(d,v,article),balance(d,3,article,2,false),balance(d,123,article,3,true,false)]);
    e.sets(sales,d,[salesRow(d,v,article),salesRow(d,2,article,2),salesRow(d,100,article,3,false)]);
}
export function totals(e,d,v,article='X') {
    const actual=JSON.parse(e.sql(`SELECT json_build_object(
        'stock',(SELECT coalesce(sum(value$),0) FROM test_stock$balance WHERE period$='3999-11-01' AND article$=${lit(article)}),
        'sales',(SELECT coalesce(sum(value$),0) FROM test_sales$turnover WHERE period$='2026-12-01' AND article$=${lit(article)}),
        'first',(SELECT value$ FROM test_prices$slice_first WHERE article$=${lit(article)}),
        'last',(SELECT value$ FROM test_prices$slice_last WHERE article$=${lit(article)}),
        'info',(SELECT value$ FROM test_movements WHERE recorder$=${lit(d)}),
        'sizes',json_build_array(${all.map(type=>`(SELECT count(*) FROM ${type} WHERE recorder$=${lit(d)})`).join(',')})
        );`));
    assert.deepEqual(actual,v===null?{stock:0,sales:0,first:null,last:null,info:null,sizes:[0,0,0,0]}:
        {stock:v-3,sales:v+2,first:v,last:v+1,info:v,sizes:[1,2,3,3]});
    return actual;
}
export function setEvents(e,d,types=all) {
    return Object.fromEntries(types.map(n=>[n,events(e,n,d)]));
}
export function countEvents(e,d,n,types=all) {
    for (const [type,set] of Object.entries(setEvents(e,d,types))) {
        assert.equal(set.length,2*n,type+' emitted '+set.length+' events');
        assert.deepEqual(set.map(r=>r.event),Array(n).fill(['before_write','on_write']).flat());
    }
}
export function repeatTransfer(a,b,requested,verify) {
    const first=a.export();
    assert.equal(body(first).length,requested);
    const initial=b.import(first);
    verify(initial,first);
    const keep=b.value('pg_temp.lab_snapshot()');
    b.import(first,{error:/exchange_old_number/});
    assert.equal(b.value('pg_temp.lab_snapshot()'),keep);
    const second=a.export();
    assert.deepEqual(body(second),body(first));
    const prior=b.sql("SELECT count(*) FROM fixture_events;");
    assert.equal(b.import(second).applied,requested);
    assert.equal(Number(b.sql("SELECT count(*) FROM fixture_events;")),Number(prior)+2*requested);
    assert.equal(a.import(b.export()).removed,requested);
    return first;
}
export async function projections(t) {
    await pair(t,async(a,b)=>{
        const d=document(a,'Balance'),q=there(b,d);
        writeAll(a,d,10);
        const file=a.export();
        assert.deepEqual(body(file).map(i=>i.type),[docType,...all]);
        const again=a.export();
        assert.deepEqual(body(again),body(file));
        const rows=m=>m.items.find(i=>i.type===stock).rows;
        unchanged(b,'T14 T61 preserve explicit movement numbers, type and completeness',()=>{
            for (const [mutate,reason] of [
                [r=>r.reverse(),/exchange_row_order/],
                [r=>r[1].rn$=1,/exchange_row_order/],
                [r=>r[0].rn$=0,/exchange_row_order/],
                [r=>delete r[0].value$,/exchange_missing_field/],
                [r=>r[0].recorder$=convert(a,'test_partner',randomUUID()),/exchange_source_domain/]
            ]) b.import(modify(file,m=>mutate(rows(m))),{error:reason});
        });
        assert.equal(b.import(file).applied,5);
        assert.equal(b.import(again).applied,5);
        assert.equal(a.import(b.export()).removed,5);
        assert.equal(note(b,q),'Balance');
        assert.deepEqual(records(b,price,q).map(v=>v.value$),[11,10]);
        assert.deepEqual(records(b,stock,q).map(v=>[v.rn$,v.value$,v.is_debit$,v.active$]),
            [[1,10,true,true],[2,3,false,true],[3,123,true,false]]);
        totals(a,d,10);
        const first=totals(b,q,10);
        countEvents(b,q,2,[docType,...all]);
        document(a,'Balance','Updated',d);
        writeAll(a,d,15);
        repeatTransfer(a,b,5,r=>assert.equal(r.applied,5));
        assert.equal(note(b,q),'Updated');
        totals(a,d,15);
        const second=totals(b,q,15);
        countEvents(b,q,4,[docType,...all]);
        for (const type of all) a.sets(type,d,[]);
        repeatTransfer(a,b,4,(r,p)=>{
            assert.equal(r.applied,4);
            assert(body(p).every(i=>i.rows.length===0));
        });
        totals(a,d,null);
        const cleared=totals(b,q,null);
        countEvents(b,q,6);
        countEvents(b,q,4,[docType]);
        a.remove(docType,d);
        const packet=a.export();
        assert.equal(b.import(packet).deleted,1);
        assert.equal(note(b,q),'');
        assert.equal(a.import(b.export()).removed,body(packet).length);
        evidence(b,'T14 T15 T61 recorder sets in original order, projections and clear',{first,second,cleared});
    });
}

export async function setVisibility(t) {
    await pair(t,async(a,b)=>{
        const d=document(a,'Visibility'),k=document(a,'Another'),dest=there(b,d);
        a.sets(info,d,[movement(d,42),movement(d,711,k,2)]);
        const approved=exportRequest(a);
        for (const scope of ['Partial','NoMovements']) {
            actor(a,scope);
            await isolated(a,'T25 movement source '+scope,async()=>{
                const response=refusal(await runOnce(a,approved),'exchange_access_denied');
                assert(!JSON.stringify(response).includes(d));
            });
            assert.equal(a.state().sent,0);
            actor(a,'Owner');
        }
        const packet=a.export();
        assert.equal(element(packet,info).rows.length,2);
        assert.equal(b.import(packet).applied,3);
        assert.equal(a.import(b.export()).removed,3);
        assert.deepEqual(records(b,info,dest).map(r=>r.value$),[42,711]);
        a.sets(info,d,[]);
        const out=a.export();
        assert.equal(body(out).length,1);
        assert.deepEqual(element(out,info).rows,[]);
        for (const scope of ['Partial','NoMovements']) {
            actor(b,scope);
            await isolated(b,'T25 movement recipient '+scope,async()=>{
                const failed=refusal(await runOnce(b,importRequest(out)),'exchange_access_denied');
                assert(!JSON.stringify(failed).includes(dest));
            });
            assert.equal(b.state().received,1);
            assert.deepEqual(records(b,info,dest).map(r=>r.value$),[42,711]);
            actor(b,'Owner');
        }
        assert.equal(b.import(out).applied,1);
        assert.deepEqual(records(b,info,dest),[]);
        assert.equal(a.import(b.export()).removed,1);
        evidence(b,'T25 movements, hidden partial and full, no false empty set',{file:hash(packet),empty:hash(out)});
    });
}

const atKey=(e,k)=>e.sql(`SELECT recorder$ FROM test_movements WHERE key$=${lit(k)};`);
const replaceSQL=(d,k)=>lab+`SELECT pg_temp.movements('test_movements',${lit(d)},${json([movement(d,90,k)])});`;
export async function ownership(t) {
    for (const reverse of [false,true]) await pair(t,async(a,b)=>{
        const [x,y,z]=['A','B','C'].map(s=>document(a,s));
        const [u,v,w]=[x,y,z].map(d=>there(b,d));
        const set=(owner,key,value)=>a.sets(info,owner,key?[movement(owner,value,key)]:[]);
        const pack=()=>modify(a.export(),m=>m.items.sort((l,r)=>(l.recorder===x?1:-1)*(reverse?1:-1)));
        set(y,x,10);
        assert.equal(b.import(a.export()).applied,4);
        assert.equal(a.import(b.export()).removed,4);
        assert.equal(atKey(b,u),v);
        // One sender can send X without also freeing the same key at Y.
        // Keep both final rows, just as during a direct trusted load.
        a.sets(info,x,[movement(x,11,x)],'replace',true);
        const partial=a.export(pickSets(x,info));
        assert.deepEqual(body(partial).map(i=>[i.type,i.recorder]),[[info,x]]);
        const invalid=modify(partial,m=>{
            const rows=m.items[0].rows;
            rows.push({...rows[0],rn$:2,value$:12});
        });
        unchanged(b,'T28 a duplicate inside one replacement still fails',
            ()=>b.import(invalid,{error:/Record with these key fields exists|exchange_write_refused/}));
        assert.equal(b.import(partial).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        const occupied=owner=>records(b,info,owner).map(r=>[r.recorder$,r.key$,r.value$]);
        const saved=[occupied(u),occupied(v)];
        assert.deepEqual(saved,[[[u,u,11]],[[v,u,10]]]);
        assert.equal(pending(b,info,u),undefined);
        assert.equal(pending(b,info,v),undefined);
        unchanged(b,'T28 ordinary replacement still detects the other recorder',
            ()=>b.sql(replaceSQL(u,u),{error:/Record with these key fields exists/}));
        evidence(b,'T28 occupied key received without clearing another recorder',{partial:hash(partial),saved});
        set(x,null);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        const ordered=(message)=>{
            const expected=body(message).flatMap(i=>['before_write','on_write'].map(phase=>
                [there(b,i.recorder),phase,true,b.address]));
            const observed=events(b,info).slice(-4).map(r=>[r.recorder,r.event,r.load_mode,r.initial.sender]);
            assert.deepEqual(observed,expected);
            return observed;
        };
        set(y,null);
        set(x,x,11);
        const move=pack();
        assert.deepEqual(body(move).map(it=>it.recorder),reverse?[y,x]:[x,y]);
        assert.equal(b.import(move).applied,2);
        const moveEvents=ordered(move);
        assert.equal(a.import(b.export()).removed,2);
        assert.equal(atKey(b,u),u);
        assert.deepEqual(records(b,info,v),[]);
        countEvents(b,u,3,[info]);
        countEvents(b,v,2,[info]);

        set(y,y,20);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        set(x,null);
        set(y,x,12);
        set(x,y,21);
        const swap=pack();
        const [first,second]=body(swap).map(i=>there(b,i.recorder));
        b.flag('on_write',{table:info,ref:second,other_recorder:first,deny:true});
        unchanged(b,'T28 second set failed after first OnWrite',()=>b.import(swap,{error:/exchange_write_refused/}));
        b.check('(SELECT is_called AND last_value=1 FROM fixture_witness)');
        assert.equal(atKey(b,u),u);
        assert.equal(atKey(b,v),v);
        b.resetFlags();
        assert.equal(b.import(swap).applied,2);
        const swapEvents=ordered(swap);
        assert.equal(a.import(b.export()).removed,2);
        assert.equal(atKey(b,u),v);
        assert.equal(atKey(b,v),u);
        countEvents(b,u,4,[info]);
        countEvents(b,v,4,[info]);
        // Both writers target the same new key. The second must observe the
        // committed first owner, or become the only owner on rollback.
        const claimant=there(b,randomUUID());
        await orderedSQL(b,'T28 competing writers for K',replaceSQL(u,claimant),replaceSQL(w,claimant),
            {end:reverse?'ROLLBACK':'COMMIT',...reverse?{}:{error:/Record with these key fields exists/}});
        assert.equal(atKey(b,claimant),reverse?w:u);
        b.check(`NOT EXISTS(SELECT FROM test_movements GROUP BY key$ HAVING count(*)>1)`);
        evidence(b,'T28 B to A, swap and competing owners',{reverse,move:hash(move),swap:hash(swap),moveEvents,swapEvents});
    });
}

export function denyField(e,type,field='2',operation='write') {
    e.run(`DO $privilege$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); BEGIN
        INSERT INTO a_exchange_field_denial(plan_type_id,peer,actor,site,target_type_id,field_id,operation)
        VALUES(pg_temp.tid(${e.p}),${e.remote},ctx.current_user_ref,ctx.site,
            pg_temp.tid(${lit(type)}),${lit(field)},${lit(operation)});
    END $privilege$;`);
}
export function allowFields(e) {e.sql('DELETE FROM a_exchange_field_denial;');}

// An ordinary deletion registers every subscribed set, including those
// already empty. The configuration can select each unit independently.
function removeWithSets(e,d) {
    assert.equal(e.remove(docType,d),'t');
    totals(e,d,null);
    return Object.fromEntries([docType,...all].map(type=>{
        const row=pending(e,type,d);
        assert.equal(row.message_no$,null);
        return [type,row];
    }));
}

export function checkRemovalItems(items,d,selected=[docType,...all]) {
    assert.deepEqual(items.map(x=>x.type).sort(),selected.toSorted());
    for (const x of items) {
        if (x.type===docType) assert.deepEqual([x.kind,x.ref],['deletion',d]);
        else assert.deepEqual([x.kind,x.recorder,x.rows],['recorder_register_set',d,[]]);
    }
}

function checkRemoval(e,d,registered,wire,selected) {
    const items=body(wire);
    checkRemovalItems(items,d,selected);
    for (const x of items) assert.equal(x.change_id,registered[x.type].change_id$);
    for (const [type,row] of Object.entries(registered))
        assert.deepEqual(pending(e,type,d),selected.includes(type)?undefined:row);
}

export async function cascades(t) {
    for (const [explicit,setsFirst] of [[false,false],[true,false],[true,true]]) await pair(t,async(a,b)=>{
        const d=document(a,'Remove'),q=there(b,d);
        if (explicit) writeAll(a,d,10);
        const n=explicit?5:1;
        assert.equal(b.import(a.export()).applied,n);
        assert.equal(a.import(b.export()).removed,n);
        if (!explicit) {
            b.flag('before_write',{recipients:[{clear:true}]});
            writeAll(b,q,10);
            b.resetFlags();
            for (const kind of all) assert.deepEqual(queue(b,kind),[]);
        }
        b.sets(excluded,q,[movement(q,10)]);
        const original=totals(b,q,10);
        // Ordinary local removal clears existing movements. Loading the
        // deletion only writes the units the receiver chose to accept.
        const registered=removeWithSets(a,d);
        const deletion=setsFirst
            ?a.export({filter:[all.map(type=>({type})),[{type:docType}]]})
            :a.export(explicit?{}:pickSets(d,docType));
        assert.equal(body(deletion).findIndex(x=>x.type===docType),setsFirst?all.length:0);
        assert.equal(body(deletion).length,n);
        assert.equal(element(deletion,docType).kind,'deletion');
        denyField(b,stock);
        if (explicit) {
            for (const type of all) assert.deepEqual(element(deletion,type).rows,[]);
            unchanged(b,'T26 no right to clear an explicitly included register',()=>{
                b.import(deletion,{error:/exchange_access_denied/});
            });
            allowFields(b);
            b.flag('on_write',{table:sales,deny:true});
            unchanged(b,'T09 T26 explicit set rejected by handler',()=>{
                b.import(deletion,{error:/exchange_write_refused/});
            });
            b.resetFlags();
        }
        b.flag('before_delete',{table:docType,deny:true});
        unchanged(b,setsFirst?'T09 T26 deletion refused after sets, rollback':'T09 T26 deletion refused first, rollback',()=>{
            b.import(deletion,{error:/exchange_delete_refused/});
        });
        b.resetFlags();
        totals(b,q,10);
        const status=b.import(deletion);
        allowFields(b);
        assert.equal(status.deleted,1);
        assert.equal(status.applied,n-1);
        const actual=totals(b,q,explicit?null:10);
        countEvents(b,q,explicit?2:1);
        assert.equal(records(b,excluded,q).length,1);
        for (const type of all) {
            assert.deepEqual(queue(b,type),[]);
            if(explicit) for (const e of events(b,type,q).slice(-2)) {
                assert.equal(e.initial.sender,b.address);
                assert(e.load_mode);
            }
        }
        assert.deepEqual(queue(b,docType),[]);
        assert.equal(events(b,docType,q,'on_delete').length,1);
        assert.equal(a.import(b.export()).removed,n);
        checkRemoval(a,d,registered,deletion,explicit?[docType,...all]:[docType]);
        evidence(b,'T09 T13 T26 ordinary cascade and independent loaded sets',
            {explicit,setsFirst,status,original,actual,registered,items:body(deletion)});
    });
}

export async function setConflict(t) {
    for (const explicit of [false,true]) await pair(t,(a,b)=>{
        const d=document(a,'Conflict'),q=there(b,d);
        if (explicit) a.sets(stock,d,[balance(d,10)]);
        assert.equal(b.import(a.export()).applied,explicit?2:1);
        assert.equal(a.import(b.export()).removed,explicit?2:1);
        a.sets(stock,d,[balance(d,30)]);
        assert.equal(pending(a,docType,d),undefined);
        const prior=pending(a,stock,d);
        assert.equal(prior.message_no$,null);
        const registered=removeWithSets(b,q);
        const selected=explicit?[docType,stock]:[docType];
        const deletion=b.export(pickSets(q,...selected));
        assert.equal(body(deletion).length,explicit?2:1);
        a.flag('receive',{[docType]:{action:'accept'},[stock]:{action:'ignore'}});
        const stats=a.import(deletion);
        assert.equal(stats.deleted,1);
        assert.equal(stats.ignore,explicit?1:0);
        assert.deepEqual(pending(a,stock,d),prior);
        assert.equal(records(a,stock,d)[0].value$,30);
        a.check(`(SELECT sum(value$)=30 FROM test_stock$balance WHERE period$='3999-11-01')`);
        a.check(`NOT EXISTS(SELECT FROM test_document WHERE ref$=${lit(d)})`);
        const receipt=a.export(pickSets(d,docType));
        assert.deepEqual(body(receipt),[]);
        assert.equal(b.import(receipt).removed,selected.length);
        checkRemoval(b,q,registered,deletion,selected);
        assert.deepEqual(pending(a,stock,d),prior);
        evidence(a,'T26 accepted deletion with untouched local movement',{explicit,stats,prior,registered,items:body(deletion)});
    });
}

function nestedSet(table,recorder,rows=[],op='replace') {
    return {action:'set',table,recorder,rows,op,load:true};
}

export async function guardedDocument(t) {
    await pair(t,async(a,b)=>{
        const d=document(a,'Posting','At source'),q=there(b,d);
        a.sets(stock,d,[balance(d,10)]);
        assert.equal(b.import(a.export()).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        // An ordinary document handler may write its own register.
        const local=document(b,'Local');
        b.flag('on_write',{table:docType,ref:local,nested:[nestedSet(stock,local,[balance(local,4,'Local')])]});
        document(b,'Local','Posted here',local);
        b.resetFlags();
        assert.equal(records(b,stock,local)[0].value$,4);
        const x=partner(b,'ACK');
        assert.equal(a.import(b.export({filter:[{type:'test_partner'}]})).applied,1);
        b.sets(stock,q,[balance(q,30)]);
        const current=pending(b,stock,q);
        assert.equal(current.message_no$,null);
        document(a,'Posting','Only D',d);
        const only=a.export();
        assert.equal(body(only).length,1);
        assert.equal(JSON.parse(only).header.received_no,2);
        // A register omitted from the packet is available to trusted
        // handlers. It is not a hidden part of the document's data unit.
        b.flag('on_write',{table:docType,ref:q,nested:[nestedSet(stock,q,[balance(q,42)]),
            nestedSet(excluded,q,[movement(q,9)])],deny:true});
        unchanged(b,'T05 T09 rollback nested movements and receipt on document refusal',()=>{
            b.import(only,{error:/exchange_object_refused/});
        });
        assert.equal(note(b,q),'At source');
        assert.deepEqual(pending(b,stock,q),current);
        b.check(`EXISTS(SELECT FROM test_partner$chngr WHERE ref$=${lit(x)} AND message_no$=2)
            AND EXISTS(SELECT FROM test_stock$balance WHERE article$='X' AND value$=30 AND period$='3999-11-01')`);
        b.flag('on_write',{table:docType,ref:q,nested:[nestedSet(stock,q,[balance(q,42)]),
            nestedSet(stock,local,[balance(local,7,'Local')]),nestedSet(excluded,q,[movement(q,9)])]});
        const accepted=b.import(only);
        b.resetFlags();
        assert.equal(accepted.removed,1);
        assert.equal(accepted.applied,1);
        assert.equal(note(b,q),'Only D');
        assert.equal(records(b,stock,q)[0].value$,42);
        assert.equal(records(b,stock,local)[0].value$,7);
        assert.equal(records(b,excluded,q)[0].value$,9);
        assert.equal(events(b,stock,local).at(-1).initial.sender,null);
        assert.notEqual(pending(b,stock,q).change_id$,current.change_id$);
        assert.equal(pending(b,stock,local).message_no$,null);
        evidence(b,'T05 T09 T53 separate handlers for omitted sets and explicit ACK',{current:current.change_id$,accepted});
    });
}

// Two allowed application operations can affect the same data. Execute
// the hooks in message order, preserving a registration made after loading.
export async function bothDirections(t) {
    await pair(t,async(a,b)=>{
        let index=0;
        for (const op of ['docsecond','regsecond','clearsecond','docstock','stockdoc']) {
            for (const first of [true,false]) {
                const code='A'+(++index),other='B'+index;
                const d=document(a,code,'10'),q=there(b,d);
                document(b,code,'10',q);
                let payload,hook,subject,step,second;
                if (op.endsWith('second')) {
                    const x=document(a,other,'11');
                    second=there(b,x);
                    document(b,other,'11',second);
                    const opts={filter:(first?[d,x]:[x,d]).map(ref=>pick(docType,ref))};
                    payload=a.export(opts);
                    b.export({filter:pick(docType,q,second)});
                    assert(pending(b,docType,second).message_no$>0);
                    step=op==='docsecond'?{action:'save',table:docType,fields:docFields(other,'17',second),load:true}:
                        {action:op==='regsecond'?'record':'clear',table:docType,plan:b.plan,node:b.address,
                            keys:[{ref:second}]};
                    hook='on_write';
                    subject=docType;
                } else {
                    a.sets(stock,d,[balance(d,20,code)]);
                    b.sets(stock,q,[balance(q,10,code)]);
                    payload=a.export(first?pickSets(d,docType,stock):pickSets(d,stock,docType));
                    b.export(pickSets(q,docType,stock));
                    assert(pending(b,stock,q).message_no$>0);
                    if (op==='docstock') {
                        hook='on_write';
                        subject=docType;
                        step={...nestedSet(stock,q,[balance(q,37,code)]),load:false};
                    } else {
                        hook='before_write';
                        subject=stock;
                        step={action:'save',table:docType,fields:docFields(code,'16',q),load:true};
                    }
                }
                const packet=payload;
                assert.equal(body(packet).length,2);
                assert.equal(body(packet)[0].ref===d,first);
                const config={table:subject,ref:q,nested:[step]};
                b.flag(hook,{...config,deny:true});
                await isolated(b,'T05 T09 nested write then refusal '+op+' D first='+first,async()=>{
                    refusal(await runOnce(b,importRequest(packet)),'exchange_refused');
                });
                b.flag(hook,config);
                const result=accepted(await runOnce(b,importRequest(packet)));
                b.resetFlags();
                assert.equal(result.applied,2);
                assert.equal(note(b,q),op==='stockdoc'&&first?'16':'10');
                const pendingD=pending(b,docType,q);
                assert.equal(!!pendingD,op==='stockdoc'&&first);
                if (pendingD) assert.equal(pendingD.message_no$,null);
                const pendingOther=second?pending(b,docType,second):pending(b,stock,q);
                assert.equal(!!pendingOther,!first&&['docstock','docsecond','regsecond'].includes(op));
                if (pendingOther) assert.equal(pendingOther.message_no$,null);
                const saved=second?note(b,second):records(b,stock,q)[0].value$;
                assert.equal(saved,second?(op==='docsecond'&&!first?'17':'11'):op==='docstock'&&!first?37:20);
                evidence(b,'T05 T53 nested application in both orders',{op,first,items:summary(packet),
                    result,doc:note(b,q),saved,pendingD:!!pendingD,pendingOther:!!pendingOther});
            }
        }
    });
}

export async function movementOrder(t) {
    await pair(t,async(b,a)=>{
        const d=document(a,'Rows'),q=there(b,d);
        document(b,'Rows','Rows',q);
        const trace=[];
        const project=rows=>rows.map(r=>[r.article$,r.value$,r.rn$,r.active$,r.is_debit$]);
        const initial=[['Z',10,1,true,true],['B',20,2,true,true],['A',30,3,true,true]];
        const reduced=[initial[0],initial[2]];
        const current=e=>JSON.parse(e.sql(`SELECT jsonb_object_agg(article$,value$)
            FROM test_stock$balance WHERE period$='3999-11-01' AND value$<>0;`));
        a.sets(stock,d,initial.map(([key,value,n])=>balance(d,value,key,n)));
        for(const [i,expected] of [initial,reduced].entries()){
            if(i) a.sets(stock,d,[{'-14':d,'-12':2}],'delete');
            const totals=Object.fromEntries(expected.map(([key,value])=>[key,value]));
            const source=records(a,stock,d);
            assert.deepEqual(project(source),expected);
            assert.deepEqual(current(a),totals);
            const file=a.export(pickSets(d,stock));
            const {items,header}=JSON.parse(file);
            assert.equal(items.length,1);
            assert.equal(items[0].type,stock);
            assert.equal(header.message_no,i+1);
            assert.equal(header.received_no,0);
            assert.deepEqual(project(items[0].rows),expected);
            const response=b.import(file);
            assert.equal(response.applied,1);
            const saved=records(b,stock,q);
            assert.deepEqual(saved,source.map(r=>({...r,recorder$:q})));
            assert.deepEqual(current(b),totals);
            trace.push({source,packet:JSON.parse(file),response,saved,balances:current(b)});
        }
        assert.equal(a.import(b.export()).removed,1);
        assert.equal(pending(a,stock,d),undefined);
        evidence(b,'T14 T61 order, explicit line numbers and balances after deleting the middle row',{trace});
    });
}
