import assert from 'node:assert/strict';
import {transition} from './migration.mjs';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {pair,ids,activate,admin,modelFiles} from './lab.mjs';
import {released} from './released.mjs';
import {graphModel} from './plan-graph.mjs';
import {change,modelFrom,original} from './generation.mjs';
import {closePair,evidence,hash,queue,unchanged} from './checks.mjs';

function refused(e,action,input,reason='exchange_contract_mismatch') {
    unchanged(e,action+' refused on '+e.side+' '+reason,()=>
        e.setup(action,input,{error:new RegExp('^\\s*'+reason+'\\s*$','m')}));
}

function replay(e,action,input,output) {
    const same=input===null?null:JSON.stringify(JSON.parse(input));
    if(input!==null)assert.notEqual(same,input);
    unchanged(e,action+' replay on '+e.side,()=>assert.equal(e.setup(action,same),output));
}

function cycleState(e,cycle=e.cycle) {
    return JSON.parse(e.value(`(SELECT jsonb_build_object(
        'cycle',to_jsonb(c),
        'map',(SELECT jsonb_agg(to_jsonb(m) ORDER BY plan_type_id,address)
            FROM a_exchange_node_map m WHERE m.channel_id=c.channel_id),
        'steps',(SELECT jsonb_object_agg(step,details)
            FROM a_exchange_settlement s WHERE s.channel_id=c.channel_id),
        'audit',(SELECT jsonb_agg(to_jsonb(a) ORDER BY recorded_at,operation)
            FROM a_exchange_audit a WHERE a.channel_id=c.channel_id),
        'packets',(SELECT jsonb_agg(to_jsonb(p) ORDER BY outgoing,number)
            FROM a_exchange_packet p WHERE p.channel_id=c.channel_id),
        'fingerprints',(SELECT jsonb_agg(to_jsonb(f) ORDER BY outgoing,number)
            FROM a_exchange_fingerprint f WHERE f.channel_id=c.channel_id))
        FROM a_exchange_channel c WHERE c.channel_id=${lit(cycle)})`));
}

function identity(e) {
    return JSON.parse(e.value(`(SELECT jsonb_build_object('schema',current_schema()::regnamespace::oid::int,
        'node',b.this_node,'peer',a_exchange_node_by_code(${e.p},${lit(e.peer)}),'contract',b.contract_id,
        'history',h.descriptor,'grants',(SELECT jsonb_agg(to_jsonb(g) ORDER BY peer_code,actor)
            FROM a_exchange_acl g WHERE g.plan_type_id=b.plan_type_id))
        FROM a_exchange_plan_binding b JOIN a_exchange_contract h USING(plan_type_id,contract_id)
        WHERE b.plan_table_name=${e.p})`));
}

function rollback(e,action,input) {
    const output=unchanged(e,'rollback '+action,()=>e.run(`BEGIN;
        SELECT a_exchange_setup(${admin},${e.p},${e.remote},${lit(e.cycle)},${lit(e.op)},
            ${lit(action)},${input===null?'NULL':lit(input)+'::jsonb'});
        ROLLBACK;`));
    assert.equal(JSON.parse(output).stage,action==='cancel'?'cancelling':'cancelled');
    return output;
}

// Exercise the same endpoints through rejection, cancellation, publication,
// opening and delivery. The second path starts with a closed, used channel.
export async function releaseCancellation(t) {
    const plan='other_nodes';
    const left={plan,model:await graphModel('MAIN',{release:true})};
    const right={plan,model:await graphModel('SUB',{release:true})};
    const main=await graphModel('MAIN'),sub=await graphModel('SUB');
    for(const upgradeFirst of [false,true])await pair(t,(a,b)=>{
        const peers=[a,b];
        const register=label=>{
            const vat=a.write('manual_item',{'-2':'Outside '+label});
            const ref=a.write('test_partner',{'-2':label,1:vat});
            return {vat,ref};
        };
        if(upgradeFirst){
            activate(a,b);
            register('History');
            assert.equal(b.import(a.export()).applied,1);
            assert.equal(a.import(b.export()).removed,1);
            closePair(a,b,'disconnect');
        }
        transition(t,a.s,false,true);
        a.publish(main.payload(a.s.name));
        const {vat,ref}=register('Pending');
        const saved=peers.map(e=>({status:e.state(),identity:identity(e)}));
        const previous=saved[0].status.channel;
        const archived=previous && peers.map(e=>cycleState(e,previous));
        if(upgradeFirst)for(const [i,row] of saved.entries()){
            assert.equal(row.status.state,'closed');
            assert.equal(row.status.channel,previous);
            assert(row.status.sent>0 && row.status.received>0);
            assert(archived[i].packets.length && archived[i].fingerprints.length);
        }
        const pending=()=>queue(a,'test_partner',`node_ref$=${lit(a.address)}`);
        const [change]=pending();
        assert.deepEqual([change.ref$,change.message_no$,change.channel_id$],[ref,null,null]);
        assert(change.change_id$);
        ids(a,b);
        const old=a.cycle,op=a.op;
        const x=a.setup('offer'),y=b.setup('offer');
        const one=JSON.parse(x),two=JSON.parse(y);
        assert.notDeepEqual(one.descriptor,two.descriptor);
        assert.notDeepEqual(Object.keys(one.domains).sort(),Object.keys(two.domains).sort());
        for(const [e,input] of [[a,y],[b,x]]){
            refused(e,'agree',input);
            const {cycle,map}=cycleState(e);
            assert.deepEqual([cycle.stage,cycle.remote_node,cycle.remote_domains,map],['preparing',null,null,null]);
        }
        const upgrade=()=>{
            const before=cycleState(b);
            transition(t,b.s,false,true);
            b.publish(sub.payload(b.s.name));
            assert.deepEqual(cycleState(b),before);
            assert.deepEqual(JSON.parse(b.value(`(a_exchange_plan(${b.p})).descriptor`)),one.descriptor);
        };
        if(upgradeFirst){
            upgrade();
            replay(a,'offer',null,x);
            replay(b,'offer',null,y);
        }
        const l=a.setup('cancel'),r=b.setup('cancel');
        assert.equal(hash(JSON.parse(l).descriptor)===hash(JSON.parse(r).descriptor),upgradeFirst);
        assert.deepEqual(JSON.parse(r).domains,two.domains);
        replay(a,'cancel',null,l);
        const result=a.setup('cancelled',r);
        replay(a,'cancelled',r,result);
        assert.equal(b.state().state,'cancelling');
        if(!upgradeFirst){
            refused(b,'cancelled',l); // The released peer still checks compatibility.
            upgrade();
        }
        replay(b,'cancel',null,r);
        const done=b.setup('cancelled',l);
        replay(b,'cancelled',l,done);
        const cancelled=peers.map((e,i)=>{
            assert.deepEqual(e.state(),saved[i].status);
            assert.deepEqual(identity(e),saved[i].identity);
            const info=cycleState(e),c=info.cycle;
            assert.deepEqual([c.stage,c.prior_state,c.op_id,c.remote_node,c.remote_domains,info.map],
                ['cancelled',saved[i].status.state,op,null,null,null]);
            assert.deepEqual(Object.keys(info.steps).sort(),['setup/cancel','setup/cancelled','setup/offer']);
            assert.equal(info.audit.length,3);
            assert.deepEqual(info.steps['setup/cancelled'].input,JSON.parse(i?l:r));
            return info;
        });
        assert.deepEqual(pending(),[change]);
        const channel=activate(a,b);
        assert.notEqual(channel,old);
        assert.notEqual(a.op,op);
        for(const [i,e] of peers.entries()){
            assert.equal(e.state().version,(saved[i].status.version+Number(upgradeFirst))%2147483648);
            assert.deepEqual(identity(e),saved[i].identity);
        }
        assert.deepEqual(pending(),[{...change,channel_id$:channel}]);
        refused(a,'cancelled',r,'exchange_setup_phase');
        replay(Object.assign(Object.create(a),{cycle:old,op}),'cancelled',r,result);
        const packet=a.export(),{header,items}=JSON.parse(packet);
        assert.equal(header.message_no,1);
        assert.deepEqual(items.map(item=>[item.ref,item.change_id]),[[ref,change.change_id$]]);
        assert.equal(b.import(packet).applied,1);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(ref)} AND description$='Pending' AND vat$=${lit(vat)})`);
        const ack=b.export();
        assert.equal(JSON.parse(ack).header.received_no,1);
        assert.equal(a.import(ack).removed,1);
        assert.deepEqual(pending(),[]);
        for(const [i,e] of peers.entries()){
            assert.deepEqual(cycleState(e,old),cancelled[i]);
            if(previous)assert.deepEqual(cycleState(e,previous),archived[i]);
            assert.equal(e.state().channel,channel);
        }
        evidence(a,'same nodes after cancelled setup',{released,upgradeFirst,previous,old,op,channel,
            change,offer:[hash(x),hash(y)],cancel:[hash(l),hash(r)],saved:saved.map(s=>s.status),
            archive:hash(archived),packet:hash(packet),receipt:hash(ack)});
    },{left,right,old:released,active:false});

    // After agree the saved receipt must still match the current descriptor.
    // The same input works before publication and fails after the graph changes.
    await pair(t,(a,b)=>{
        ids(a,b);
        const x=a.setup('offer'),y=b.setup('offer');
        a.setup('agree',y);
        b.setup('agree',x);
        a.setup('cancel');
        const r=b.setup('cancel'),offer=JSON.parse(r);
        const bound=cycleState(a);
        assert.equal(bound.cycle.remote_node,offer.node);
        assert.deepEqual(bound.cycle.remote_domains,offer.domains);
        rollback(a,'cancelled',r);
        transition(t,a.s,false,true);
        a.publish(main.payload(a.s.name));
        const current=JSON.parse(a.value(`(a_exchange_plan(${a.p})).descriptor`));
        assert.notDeepEqual(current,offer.descriptor);
        assert.deepEqual(cycleState(a),bound);
        refused(a,'cancelled',r);
        transition(t,b.s,false,true);
        b.publish(sub.payload(b.s.name));
        replay(b,'cancel',null,r);
        refused(a,'cancelled',r);
        assert.deepEqual(cycleState(a),bound);
        evidence(a,'prepared cancellation across publication',{cycle:a.cycle,receipt:hash(r),
            prior:Object.keys(offer.descriptor.types).length,current:Object.keys(current.types).length});
    },{left,right,old:released,active:false});
}

function tamper(text,edit) {
    const reply=JSON.parse(text);
    edit(reply);
    return JSON.stringify(reply);
}

function malformedCancellation(a,left,right) {
    const bad=(edit,code)=>refused(a,'cancelled',tamper(right,edit),code);
    refused(a,'cancelled',null);
    refused(a,'cancelled',left);
    for(const key of ['channel','operation'])bad(r=>r[key]=randomUUID());
    for(const key of ['from','to','contract'])bad(r=>r[key]+='X');
    for(const key of ['descriptor','node','numbers','domains'])bad(r=>delete r[key]);
    bad(r=>r.stage='prepared');
    bad(r=>r.numbers='unknown');
    bad(r=>r.node=123);
    bad(r=>r.node='00000000-0000-0000-0000-000000000000','exchange_invalid_uuid');
    bad(r=>r.descriptor=[]);
    bad(r=>r.descriptor.types=[]);
    bad(r=>r.descriptor.types.test_partner={});
    bad(r=>r.descriptor.types.test_partner.fields=[]);
    bad(r=>r.descriptor.types.test_partner.fields.vat$=false);
    const fields=JSON.parse(right).descriptor.types.test_wire.fields;
    assert.deepEqual(fields.partner$.members,['test_partner']);
    bad(r=>r.descriptor.types.test_wire.fields.partner$.members='test_partner');
    bad(r=>r.descriptor.types.test_wire.fields.partner$.members=[null]);
    bad(r=>r.descriptor.types.test_wire.fields.partner$.target=7);
    bad(r=>r.descriptor.types.test_wire.fields.partner$.target='bad name');
    bad(r=>r.descriptor.types.test_wire.fields.partner$.main_filter='false');
    bad(r=>r.descriptor.types.test_wire.fields.partner$.main_filter=null);
    bad(r=>r.descriptor.types.test_wire.fields.partner$.role={});
    bad(r=>r.descriptor.types.test_embedded.fields.selected$.choices={});
    bad(r=>r.descriptor.types.test_embedded.fields.selected$.choices=['bad name']);
    bad(r=>r.descriptor.types.test_embedded.fields.mode$.values=[true]);
    bad(r=>r.descriptor.types.test_ref.members='test_partner');
    bad(r=>r.descriptor.types.test_partner.predefined=[42]);
    bad(r=>r.descriptor.types.amount.constraints='check');
    bad(r=>r.domains=[]);
    bad(r=>r.domains.test_partner='ABCD');
    bad(r=>r.domains.test_partner=1234);
    bad(r=>r.domains.test_partner=r.domains.test_wire);
    bad(r=>r.domains['bad name']='abcd');
    bad(r=>delete r.addresses,'exchange_address_mismatch');
    bad(r=>r.addresses[r.descriptor.plan]=[r.from],'exchange_address_mismatch');
    bad(r=>r.addresses[r.descriptor.plan]=[r.from,r.to,r.to],'exchange_address_mismatch');
    bad(r=>r.addresses[r.descriptor.plan]=[r.from,r.to,1],'exchange_address_mismatch');
}

export async function cancelTransitions(t) {
    // Same domain names, one different scalar shape. Neither peer agreed.
    const source=change(original,'precision$: 2','precision$: 3');
    const model=await modelFrom(source,modelFiles({side:'SUB',alternate:false}));
    await pair(t,(a,b)=>{
        ids(a,b);
        const x=a.setup('offer'),y=b.setup('offer');
        const one=JSON.parse(x),two=JSON.parse(y);
        assert.notEqual(one.descriptor.types.amount.base,two.descriptor.types.amount.base);
        assert.deepEqual(Object.keys(one.domains).sort(),Object.keys(two.domains).sort());
        refused(a,'agree',y);
        refused(b,'agree',x);
        const first=rollback(a,'cancel',null);
        const l=a.setup('cancel');
        assert.equal(l,first);
        replay(a,'cancel',null,l);
        refused(a,'cancelled',y);
        refused(b,'cancelled',l,'exchange_setup_phase');
        const r=b.setup('cancel');
        malformedCancellation(a,l,r);
        // A different peer with only record permission cannot use either
        // control step, even with a valid operation and a real receipt.
        const restricted=a.node('RESTRICTED');
        a.grant('RESTRICTED',a.plan,['record']);
        for(const action of ['cancel','cancelled']){
            const input=action==='cancel'?'NULL':lit(r)+'::jsonb';
            unchanged(a,action+' requires configure',()=>a.refuse(
                `a_exchange_setup(${admin},${a.p},${lit(restricted)},${lit(a.cycle)},${lit(a.op)},${lit(action)},${input})`,
                /exchange_access_denied/));
        }
        const before=rollback(a,'cancelled',r);
        const out=a.setup('cancelled',r);
        assert.equal(out,before);
        replay(a,'cancelled',r,out);
        refused(a,'cancelled',tamper(r,o=>o.node=randomUUID()),'exchange_stale_setup');
        refused(a,'cancel',y,'exchange_stale_setup');
        b.setup('cancelled',l);
        for(const e of [a,b]){
            assert.equal(e.state().state,'local');
            assert.equal(cycleState(e).audit.length,3);
        }
        evidence(a,'cancelled differing shapes with identical domain names',{cycle:a.cycle,offers:[hash(x),hash(y)]});
    },{active:false,right:{model}});

    await pair(t,(a,b)=>{
        let previous;
        for(const both of [false,true]){
            ids(a,b);
            const x=a.setup('offer'),y=b.setup('offer');
            a.setup('agree',y);
            if(both)b.setup('agree',x);
            assert.equal(a.state().state,'prepared');
            assert.equal(b.state().state,both?'prepared':'preparing');
            const l=a.setup('cancel'),r=b.setup('cancel');
            if(previous)refused(a,'cancelled',previous);
            for(const [e,receipt] of both?[[a,r],[b,l]]:[[a,r]]){
                const bound=cycleState(e);
                const offer=JSON.parse(receipt);
                assert.deepEqual(bound.cycle.remote_domains,offer.domains);
                assert.equal(bound.cycle.remote_node,offer.node);
                assert(bound.map.length>=2);
                refused(e,'cancelled',tamper(receipt,o=>o.node=randomUUID()));
                refused(e,'cancelled',tamper(receipt,o=>delete o.domains.test_partner));
                refused(e,'cancelled',tamper(receipt,({domains:d})=>
                    [d.test_partner,d.test_wire]=[d.test_wire,d.test_partner]));
                refused(e,'cancelled',tamper(receipt,o=>o.descriptor.types.amount.base='numeric(4,2)'));
                assert.deepEqual(cycleState(e),bound);
            }
            a.setup('cancelled',r);
            b.setup('cancelled',l);
            assert.equal(a.state().state,'local');
            assert.equal(b.state().state,'local');
            previous=r;
            evidence(a,'prepared cancellation',{cycle:a.cycle,both});
        }
        ids(a,b);
        let x=a.setup('offer'),y=b.setup('offer');
        [x,y]=[a.setup('agree',y),b.setup('agree',x)];
        const c=a.setup('commit',y);
        refused(a,'cancel',null,'exchange_setup_phase');
        refused(a,'cancelled',previous,'exchange_setup_phase');
        const d=b.setup('commit',x);
        refused(b,'cancel',null,'exchange_setup_phase');
        a.setup('open',d);
        b.setup('open',c);
        for(const e of [a,b]){
            refused(e,'cancel',null,'exchange_setup_phase');
            refused(e,'cancelled',previous,'exchange_setup_phase');
            assert.equal(e.state().state,'active');
        }
    },{active:false});
}
