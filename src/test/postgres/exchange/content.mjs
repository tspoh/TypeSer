import assert from 'node:assert/strict';
import {pair,modelFiles,another,json} from './lab.mjs';
import {original,init,md,change,modelFrom} from './generation.mjs';
import {lit} from './stand.mjs';
import {closePair,evidence,fields,hash,manual,noRight,grantRight,partner,queue,snapshot,unchanged} from './checks.mjs';
import {selectLocal} from './registration.mjs';
import {document,balance,stock,docType,keySet,body} from './sets.mjs';
import {entry,rates} from './groups.mjs';
import {exportRequest,importRequest} from './runtime.mjs';
import {translated} from './translation.mjs';
import {accepted,ok,refusal,runOnce,isolated} from './boundary.mjs';

const T='test_partner', U='manual_item';
const member=(target,mode='allow')=>'            {type$: '+target+', auto_record$: sys_auto_change_record.'+mode+'$},';
const manualEntry=member(U,'deny');

export function composition({side='MAIN',omit=[],other=[],deny=false,reverse=false,narrow=false,fail=''}={}) {
    const files=modelFiles({side});
    const initial=files.get(md)??original;
    files.delete(md);
    const start=initial.indexOf('export type Other_nodes =');
    assert(start>0);
    let first=change(initial.slice(0,start),manualEntry,member(U));
    for (const type of omit) first=change(first,member(type),'');
    if (deny) first=change(first,member(T),member(T,'deny'));
    if (reverse) first=change(first,member(T)+'\n'+member(U),member(U)+'\n'+member(T));
    let second=initial.slice(start);
    for (const type of other) second=change(second,member(type,type===rates?'deny':'allow'),'');
    if (fail) files.set(init,files.get(init)+fail);
    if (narrow) {
        first=first.replace(/^.*(?:known|selected)\$:.*\n/gm,'');
        second=change(second,member(rates,'deny'),[member(docType),member(stock),member(rates)].join('\n'));
    }
    return modelFrom(first+second,files);
}

export const publish=(e,model)=>e.publish(model.payload(e.s.name));
const inPlan=(e,table=T)=>queue(e,table).filter(row=>row.node_ref$===e.address);
const keys=(e,table=T)=>inPlan(e,table).map(row=>[row.ref$,row.message_no$]).sort();
const register=(e,ref,opts={})=>manual(e,{table:T,keys:[{ref}],...opts});
const writeU=(e,code)=>e.write(U,fields(code));
const expectRefs=(packet,...refs)=>assert.deepEqual(body(packet).map(i=>i.ref).sort(),refs.sort());
const protectedState=e=>Object.fromEntries(Object.entries(snapshot(e)).filter(([k])=>
    /^(?:a_exchange_(?:peer|channel|packet|fingerprint|key|acl|contract|name|visibility)|exchange_nodes|other_nodes|test_partner|manual_item|test_document|test_stock|test_rates)$/.test(k)));
function explain(a) {
    const plan=a.sql(`BEGIN;
        SET LOCAL enable_seqscan=off;
        EXPLAIN (COSTS OFF) DELETE FROM test_partner$chngr WHERE plan_type_id$='10084';
        ROLLBACK;`);
    assert.match(plan,/a_exchange_number_1006f/);
    evidence(a,'EXC-06 index eligibility for the selective purge',{plan,normal:a.sql(
        "EXPLAIN (COSTS OFF) DELETE FROM test_partner$chngr WHERE plan_type_id$='10084';")});
}

export async function contentMembership(t) {
    const full=await composition(),off=await composition({omit:[T]}),deny=await composition({deny:true});
    const none=await composition({omit:[T],other:[T]}),reversed=await composition({reverse:true});
    const altered=await modelFrom(change(change(original,member(rates),''),
        'sys_info_register_field_kind.dimension$, main_filter$: false},\n            value$: {role: attr_scalar, type: amount, code$: 3,',
        'sys_info_register_field_kind.dimension$, main_filter$: true},\n            value$: {role: attr_scalar, type: amount, code$: 3,'));
    const abort=await composition({omit:[T],fail:"\nDO $content$ BEGIN RAISE EXCEPTION 'content_abort'; END $content$;\n"});
    await pair(t,async(a,b)=>{
        const q=another(a,'REMOTE','other_nodes'),x=another(a,'EXTRA');
        const confirmed=partner(a,'C100');
        b.import(a.export());
        assert.equal(a.import(b.export()).removed,1);
        const issued=partner(a,'C101'),updated=partner(a,'C102'),kept=writeU(a,'U101');
        const msg=a.export();
        expectRefs(msg,issued,updated,kept);
        selectLocal(q,7);
        selectLocal(x,8);
        partner(a,'C102','Again',updated,false);
        const fresh=partner(a,'C103');
        assert.deepEqual(keys(a),[[issued,2],[updated,null],[fresh,null]].sort());
        assert.deepEqual(keys(q),[[confirmed,7],[issued,7],[updated,null],[fresh,null]].sort());
        assert.deepEqual(keys(x),[[confirmed,8],[issued,8],[updated,null],[fresh,null]].sort());
        const recorded=`a_exchange_is_change_recorded(pg_temp.lab_ctx(),${a.p},${a.remote},'test_partner',${json({ref:issued})})`;
        a.check(recorded);
        const shared=queue(a,T),other=queue(a,U),stable=protectedState(a);
        const table=()=>a.sql("SELECT 'test_partner'::regclass::oid;");
        const oid=table(),dictionary=a.dictionary();
        const rejected=(model,error,stage)=>{
            const record=unchanged(a,'EXC-06 rollback '+stage,()=>a.publish(model.payload(a.s.name),{error}));
            assert.equal(record.stopped,stage);
            assert.deepEqual(record.pre,record.post);
            assert.deepEqual(queue(a,T),shared);
        };
        rejected(altered,/exchange_pending_content: .*test_rates/,'conf-save');
        rejected({payload(schema){
            const payload=off.payload(schema);
            payload.exchange_operations[0].operation='unsupported';
            return payload;
        }},/exchange_bad_operation/,'conf-save');
        rejected(abort,/content_abort/,'finalize');
        assert.equal(a.export({request:null,retry:2}),msg);
        explain(a);
        publish(a,off);
        assert.deepEqual(protectedState(a),stable);
        assert.equal(table(),oid);
        assert.equal(a.dictionary(),dictionary);
        const remaining=shared.filter(row=>row.node_ref$===q.address);
        assert.deepEqual(queue(a,T),remaining);
        assert.deepEqual(queue(a,U),other);
        unchanged(a,'EXC C4 excluded item and replay cannot disclose data',()=>{
            register(a,issued,{error:/exchange_type_not_in_plan/});
            a.export({request:null,retry:2,error:/exchange_access_denied/});
        });
        a.check('NOT '+recorded);
        noRight(a,'read');
        a.refuse(recorded,/exchange_access_denied/);
        grantRight(a,'read');
        const outside=partner(a,'C104');
        assert.deepEqual(keys(a),[]);
        assert.deepEqual(keys(x),[]);
        assert.equal(keys(q).length,5);
        expectRefs(a.export(),kept);
        publish(a,deny);
        assert.deepEqual(keys(a),[]);
        const m=partner(a,'C105');
        assert.deepEqual(keys(a),[]);
        register(a,outside);
        assert.deepEqual(keys(a),[[outside,null]]);
        expectRefs(a.export(),kept,outside);
        const manualQueue=queue(a,T);
        publish(a,full);
        assert.deepEqual(queue(a,T),manualQueue);
        const newest=partner(a,'C106');
        assert.deepEqual(keys(a),[[outside,4],[newest,null]].sort());
        const before=queue(a,T);
        for(const model of [deny,full,reversed,reversed]) {
            publish(a,model);
            assert.deepEqual(queue(a,T),before);
        }
        const reversedFile=a.export();
        assert.equal(body(reversedFile)[0].type,U);
        expectRefs(reversedFile,kept,outside,newest);
        assert(!body(reversedFile).some(i=>i.ref===m));
        assert.equal(a.export({request:null,retry:2}),msg);
        publish(a,none);
        a.check("to_regclass('test_partner$chngr') IS NULL");
        const offData=partner(a,'C107');
        assert.equal(table(),oid);
        publish(a,full);
        assert.deepEqual(queue(a,T),[]);
        register(q,offData);
        assert.deepEqual(keys(q),[[offData,null]]);
        assert.deepEqual(keys(x),[]);
        expectRefs(a.export(),kept);
        assert.equal(a.export({request:null,retry:2}),msg);
        evidence(a,'EXC C1-C5, two plans, two P recipients, new first numbers and no backfill',
            {before:shared,after:remaining,kept:other,manualQueue,packet:hash(msg),oid,dictionary});
    },{left:{model:full},right:{model:await composition({side:'SUB'})}});
}

export async function contentTypes(t) {
    const full=await composition({narrow:true});
    const excluded=new Map();
    for(const type of [T,U,docType,stock,rates]) excluded.set(type,await composition({narrow:true,omit:[type]}));
    const side=await composition({narrow:true,side:'SUB'});
    const extend=(e,offer)=>JSON.parse(e.value(`a_exchange_extend(pg_temp.lab_ctx(),${e.p},${e.remote},${lit(e.cycle)},
        ${offer?lit(JSON.stringify(offer))+'::jsonb':'NULL'})`));
    const checkOffers=(a,b)=>{
        const one=extend(a),two=extend(b);
        assert.deepEqual(one.descriptor,two.descriptor);
        extend(a,two);
        extend(b,one);
        return one;
    };
    await pair(t,async(a,b)=>{
        const q=another(a,'REMOTE','other_nodes');
        const first=checkOffers(a,b);
        publish(a,excluded.get(T));
        assert.deepEqual(keys(a),[]);
        const u=writeU(a,'U1');
        publish(a,full);
        publish(a,excluded.get(T));
        expectRefs(a.export(),u);
        publish(a,full);
        publish(a,excluded.get(U));
        assert(!extend(a).descriptor.types[U]);
        unchanged(a,'EXC unequal offers',()=>a.refuse(
            `a_exchange_extend(pg_temp.lab_ctx(),${a.p},${a.remote},${lit(a.cycle)},${lit(JSON.stringify(extend(b)))}::jsonb)`,
            /exchange_contract_mismatch/));
        publish(b,await composition({narrow:true,side:'SUB',omit:[U]}));
        const removed=checkOffers(a,b);
        assert.equal(removed.domains[U],first.domains[U]);
        a.check("to_regclass('manual_item$chngr') IS NULL");
        publish(a,full);
        publish(b,side);
        assert.deepEqual(checkOffers(a,b).descriptor,first.descriptor);
        assert.deepEqual(keys(a,U),[]);
        const put=(n)=>{
            const ref=document(a,'D'+n);
            a.sets(stock,ref,[balance(ref,n,'A'),balance(ref,n+1,'B',2)]);
            a.rows(rates,[entry('G'+n,'A',n),entry('G'+n,'B',n+1)]);
            return ref;
        };
        for(const [i,type] of [docType,stock,rates].entries()){
            const n=i*10+1;
            const ref=put(n);
            const sent=a.export();
            selectLocal(q,11+i);
            const fresh=put(n+1);
            const key=type===rates?'org$':type===stock?'recorder$':'ref$';
            const row=(v,id)=>v.find(r=>r[key]===id);
            const before=queue(a,type),onlyQ=before.filter(r=>r.node_ref$===q.address);
            const main=inPlan(a,type);
            assert.equal(row(main,type===rates?'G'+n:ref).message_no$,JSON.parse(sent).header.message_no);
            assert.equal(row(main,type===rates?'G'+(n+1):fresh).message_no$,null);
            const untouched=[docType,stock,rates].filter(k=>k!==type).map(k=>[k,queue(a,k)]);
            const witness=protectedState(a);
            publish(a,excluded.get(type));
            assert.deepEqual(witness,protectedState(a));
            assert.deepEqual(queue(a,type),onlyQ);
            for(const [k,v] of untouched)assert.deepEqual(queue(a,k),v);
            if(type===rates){
                // The shared queue must keep its first numbers for a late Q receipt.
                const open=onlyQ.filter(row=>row.message_no$===null);
                assert.deepEqual(open.map(row=>row.org$),['G22']);
                assert(onlyQ.some(row=>row.org$==='G21'&&row.message_no$===13));
                manual(q,{erase:true,upTo:13});
                assert.deepEqual(queue(a,rates),open);
                selectLocal(q,14);
                const selected=queue(q,rates);
                assert.deepEqual(selected,[{...open[0],message_no$:14}]);
                publish(a,full);
                assert.deepEqual(queue(a,rates),selected);
                publish(a,excluded.get(type));
                assert.deepEqual(queue(a,rates),selected);
                manual(q,{erase:true,upTo:14});
                assert.deepEqual(queue(a,rates),[]);
                evidence(a,'EXC Q independent filter, preserved numbers across removal and return',{onlyQ,open,selected});
            }
            const during=put(n+2);
            assert.deepEqual(inPlan(a,type),[]);
            manual(a,{...type===rates?{table:rates,keys:[{filter:{org$:'G'+n}}]}:keySet(type,ref),
                error:/exchange_type_not_in_plan/});
            const probe=type===rates?{filter:{org$:'G'+n}}:keySet(type,ref).keys[0];
            a.check(`NOT a_exchange_is_change_recorded(pg_temp.lab_ctx(),${a.p},${a.remote},${lit(type)},${json(probe)})`);
            const out=body(a.export());
            assert(!out.some(i=>i.type===type));
            for(const [k] of untouched)assert(out.some(i=>i.type===k));
            publish(a,full);
            assert.deepEqual(inPlan(a,type),[]);
            const after=put(n+3);
            const items=body(a.export()).filter(i=>i.type===type);
            assert.equal(items.length,1);
            if(type===rates)assert.deepEqual(items[0].filter,{org$:'G'+(n+3)});
            else assert.equal(items[0][type===stock?'recorder':'ref'],after);
            if(type!==docType)assert.equal(items[0].rows.length,2);
            evidence(a,'EXC C4/C5 '+type,{before,onlyQ,during,items});
        }
    },{left:{model:full},right:{model:side}});
    await pair(t,(a,b)=>{
        const bare=checkOffers(a,b);
        assert(bare.descriptor.types[T] && !bare.descriptor.types[T].content);
        assert(!bare.descriptor.types[U] && !bare.domains[U]);
        partner(a,'Earlier');
        publish(a,full);
        publish(b,side);
        const added=checkOffers(a,b);
        assert.equal(added.descriptor.types[T].content,'ref');
        assert.equal(added.domains[T],bare.domains[T]);
        assert(added.domains[U]);
        assert.deepEqual(keys(a),[]);
        const x=partner(a,'Added'),y=writeU(a,'Added');
        const packet=a.export();
        expectRefs(packet,x,y);
        assert.equal(b.import(packet).applied,2);
        assert.equal(a.import(b.export()).removed,2);
    },{left:{model:await composition({narrow:true,omit:[T,U]})},
        right:{model:await composition({narrow:true,side:'SUB',omit:[T,U]})}});
    await pair(t,(a,b)=>{
        closePair(a,b,'disconnect');
        publish(a,excluded.get(T));
        publish(a,full);
        const id=partner(a,'Closed');
        assert.deepEqual(keys(a),[[id,null]]);
        publish(a,excluded.get(T));
        assert.deepEqual(queue(a,T),[]);
        assert.equal(a.state().state,'closed');
    },{left:{model:full},right:{model:side}});
}

export async function contentTransit(t) {
    const full=await translated({contract:'partners/1'});
    const off=await translated({contract:'partners/1',omitPartner:true});
    for (const senderFirst of [true,false]) await pair(t,async(a,b)=>{
        const send=async(e,req=exportRequest(e))=>ok(await runOnce(e,req));
        const read=async(e,msg)=>accepted(await runOnce(e,importRequest(msg)));
        const x=partner(a,'C101','Initial');
        const link=()=>a.write('test_wire',{'-2':'Still linked',9:x});
        const y=link();
        const req=exportRequest(a);
        const outstanding=await send(a,req);
        const {header,items}=JSON.parse(outstanding);
        assert.equal(header.contract_id,'partners/1');
        assert.deepEqual(items.map(i=>i.type),['business','container_data']);
        assert.equal(items[1].data.client$,x);
        const first=senderFirst?a:b,side=senderFirst?'left':'right';
        const d=first.dictionary();
        publish(first,off[side].model);
        assert.equal(first.dictionary(),d);
        const wire=JSON.parse(first.value(`(a_exchange_plan(${first.p})).descriptor`));
        assert(wire.types.business && !wire.types.business.content && !wire.types.business.fields);
        if(senderFirst){
            await isolated(a,'EXC C6 cannot return the old archive while outside P',async()=>
                refusal(await runOnce(a,req),'exchange_access_denied'));
        } else {
            await isolated(b,'EXC C6 recipient excludes first, no partial import',async()=>
                refusal(await runOnce(b,importRequest(outstanding)),'exchange_out_of_plan'));
            assert.equal(await send(a,req),outstanding);
            publish(b,full.right.model);
        }
        assert.equal((await read(b,outstanding)).applied,2);
        await isolated(b,'EXC C6 previous number',async()=>
            refusal(await runOnce(b,importRequest(outstanding)),'exchange_old_number'));
        const receipt=await send(b);
        if(senderFirst) publish(a,full.left.model);
        noRight(a,'read');
        await isolated(a,'EXC replay refused with read revoked',async()=>
            refusal(await runOnce(a,req),'exchange_access_denied'));
        grantRight(a,'read');
        assert.equal(await send(a,req),outstanding);
        assert.equal(await send(a,exportRequest(a,req.value[3],1)),outstanding);
        partner(a,'C101','Later',x,false);
        const later=inPlan(a);
        assert.equal(later.length,1);
        assert.equal(later[0].message_no$,null);
        assert.notEqual(later[0].change_id$,items[0].change_id);
        const ack=await read(a,receipt);
        assert.equal(ack.removed,1);
        assert.deepEqual(inPlan(a),later);
        assert.deepEqual(inPlan(a,'test_wire'),[]);
        const next=await send(a);
        expectRefs(next,x);
        assert.equal((await read(b,next)).applied,1);
        await read(a,await send(b));
        publish(a,off.left.model);
        publish(b,off.right.model);
        const z=link();
        const remaining=await send(a);
        expectRefs(remaining,z);
        assert.equal(body(remaining)[0].data.client$,x);
        assert.equal((await read(b,remaining)).applied,1);
        assert.equal((await read(a,await send(b))).removed,1);
        assert.equal(a.state().channel,a.cycle);
        assert.equal(a.state().sent,3);
        evidence(a,'EXC C6 partners/1, '+(senderFirst?'sender':'receiver')+' first',
            {x,y,z,header,original:hash(outstanding),receipt:hash(receipt),later,ack,next:hash(next),remaining:hash(remaining)});
    },full);
}
