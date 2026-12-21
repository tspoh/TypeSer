import assert from 'node:assert/strict';
import {pair,third,ids,admin,json} from './lab.mjs';
import {lit} from './stand.mjs';
import {ok,accepted,refusal,isolated,runOnce} from './boundary.mjs';
import {exportRequest,importRequest} from './runtime.mjs';
import {closePair,queue,evidence,partner,unchanged,hash,exportSQL} from './checks.mjs';
import {emergency,reopen} from './cycles.mjs';

const MAX=2147483647;

// Seeding the version of a single disposable receiver replaces 2^31
// preliminary edits. Production transitions still go through the runtime.
function reserve(e,n) {
    assert(/^exchange_test_[0-9a-f]{32}$/.test(e.s.name)&&Number.isInteger(n)&&n>0&&n<100);
    e.sql(`UPDATE exchange_nodes SET version$=${MAX-n} WHERE ref$=${lit(e.address)};`);
    assert.equal(e.state().remaining,n);
}
function budget(e,writes,reads,restart=false) {
    return JSON.parse(e.value(`a_exchange_budget(${admin},${e.p},${e.remote},
        ${lit(e.cycle)},${writes},${reads},${restart})`));
}
function addresses(e) {
    unchanged(e,'T58 no unilateral address substitution',()=>{
        for (const ref of [e.self,e.address]) e.refuse(`pg_temp.write_obj(${e.p},
            ${json({'-1':ref,'-3':'Replacement'})},true)`,/exchange_node_protected/);
        e.refuse(`pg_temp.write_obj(${e.p},${json({'-3':e.peer})})`,/exchange_node_protected|duplicate|unique/i);
    });
}

export async function exhaustion(t) {
    for (const direction of ['write','read']) await pair(t,async(a,b)=>{
        const x=partner(a,'Pending');
        const request=exportRequest(a);
        if (direction==='write') reserve(a,1);
        const body=ok(await runOnce(a,request));
        assert.equal(b.import(body).applied,1);
        partner(b,'Reply');
        const response=b.export();
        if (direction==='read') {
            reserve(a,1);
            assert.equal(budget(a,0,1).sufficient,true);
            const ack=accepted(await runOnce(a,importRequest(response)));
            assert.equal(ack.removed,1);
            assert.equal(ack.applied,1);
            assert.equal(a.state().ack,1);
        }
        assert.equal(a.state().version,MAX);
        const forecast=budget(a,1,1);
        assert.deepEqual([forecast.needed,forecast.remaining,forecast.sufficient],[2,0,true]);
        assert.equal(budget(a,9999999999,0).sufficient,false);
        partner(a,'Pending','Later',x);
        addresses(a);
        await isolated(a,'T48 reissue, refusal and rollback at MAX '+direction,async()=>{
            if(direction==='write') {
                assert.equal(ok(await runOnce(a,request)),body);
                assert.equal(ok(await runOnce(a,exportRequest(a,request.value[3],1))),body);
            } else refusal(await runOnce(a,request),'export_released');
            a.run(`BEGIN; SELECT ${exportSQL(a)}; ROLLBACK;`);
            a.run(`BEGIN; SELECT pg_temp.import_message(${a.p},${lit(response)}); ROLLBACK;`);
        });
        assert.equal(a.state().version,MAX);
        assert.equal(queue(a,'test_partner')[0].message_no$,null);
        if(direction==='read'){
            const repeated=accepted(await runOnce(a,importRequest(response)));
            assert.equal(repeated.number,1);
            assert.equal(repeated.applied,1);
            assert.equal(a.state().version,0);
            assert.equal(a.state().ack,1);
        }
        const second=exportRequest(a);
        const next=ok(await runOnce(a,second));
        const issued=a.state();
        assert.equal(issued.version,direction==='write'?0:1);
        assert.equal(issued.sent,2);
        assert.equal(queue(a,'test_partner')[0].message_no$,2);
        assert.equal(ok(await runOnce(a,second)),next);
        assert.deepEqual(a.state(),issued);
        if(direction==='write'){
            assert.equal(issued.ack,0);
            a.check("NOT EXISTS(SELECT FROM test_partner WHERE code$='Reply')");
            const read=accepted(await runOnce(a,importRequest(response)));
            assert.deepEqual([read.applied,read.removed,read.ack],[1,0,1]);
            assert.equal(a.state().version,1);
            assert.equal(queue(a,'test_partner')[0].message_no$,2);
        }
        assert.equal(b.import(next).applied,1);
        const receipt=accepted(await runOnce(a,importRequest(b.export())));
        assert.deepEqual([receipt.ack,receipt.removed,a.state().version],[2,1,2]);
        assert.deepEqual(queue(a,'test_partner'),[]);
        addresses(a);
        // The final unacknowledged packet must survive emergency closure.
        reserve(a,1);
        partner(a,'Carry');
        const open=a.export();
        const queued=queue(a,'test_partner');
        assert.equal(queued.length,1);
        const state=a.state();
        assert.equal(state.version,MAX);
        const old=a.cycle;
        const decision=emergency(a,b);
        const closed=a.state();
        assert.equal(closed.version,MAX);
        assert.equal(closed.ack,state.ack);
        assert.equal(closed.received,state.received);
        assert.equal(closed.sent,state.sent);
        assert.equal(closed.state,'closed');
        const retained=()=>a.check(`EXISTS(SELECT FROM a_exchange_packet WHERE outgoing AND
            channel_id=${lit(old)} AND NOT accepted AND body=${lit(open)})`);
        retained();
        await reopen(a,b,{
            beforeOpen(){assert.equal(a.state().version,MAX);},
            check(driver,first){
                const [item]=JSON.parse(driver.read(first,'private').toString('utf8')).items;
                assert.equal(item.ref,queued[0].ref$);
                assert.equal(item.data.description$,'Carry');
                assert.equal(a.state().version,1);
            },
        });
        retained();
        assert.notEqual(a.cycle,old);
        assert.equal(a.state().ack,1);
        assert.deepEqual(queue(a,'test_partner'),[]);
        b.check("EXISTS(SELECT FROM test_partner WHERE code$='Carry')");
        evidence(a,'T48 T58 cyclic export, read, close at MAX and reopen '+direction,
            {state,issued,closed,forecast,decision:decision.op,bytes:hash(open),after:a.state()});
    },{left:{numbers:'any'},right:{numbers:'any'}});
}

export async function sufficient(t) {
    await pair(t,(a,b)=>third(a,async(r,c)=>{
        reserve(a,12);
        reserve(b,12);
        const target='test_nodes';
        a.rows(target,[{1:a.self,2:10}]);
        for (const [e,f] of [[a,b],[r,c]]) {
            const packet=e.export();
            const [item]=JSON.parse(packet).items;
            assert.deepEqual(item.filter.member$,{$node:{plan:a.plan,code:a.side}});
            assert.equal(f.import(packet).applied,1);
            assert.equal(e.import(f.export()).removed,1);
            f.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(f.address)} AND value$=10)`);
        }
        const old=a.cycle;
        const peers=r.state();
        const checkLinks=()=>a.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(a.self)} AND value$=10)
            AND EXISTS(SELECT FROM a_exchange_packet WHERE channel_id=${lit(old)} AND outgoing AND accepted)
            AND EXISTS(SELECT FROM a_exchange_node_map WHERE channel_id=${lit(old)}
                AND node_ref=${lit(a.self)} AND address='MAIN')`);
        const forecast=budget(a,1,1,true);
        assert.deepEqual([forecast.needed,forecast.remaining,forecast.sufficient],[3,10,true]);
        addresses(a);
        closePair(a,b,'rotate');
        assert.equal(a.state().version,MAX-10);
        checkLinks();
        await reopen(a,b);
        checkLinks();
        const after=a.state();
        assert(after.remaining>0 && after.remaining<=7);
        assert.deepEqual(r.state(),peers);
        assert.notEqual(after.channel,old);
        b.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(b.address)} AND value$=10)`);
        a.rows(target,[{1:a.self,2:20}]);
        for (const [e,f] of [[a,b],[r,c]]) {
            assert.equal(f.import(e.export()).applied,1);
            assert.equal(e.import(f.export()).removed,1);
            f.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(f.address)} AND value$=20)`);
        }
        assert.equal(budget(a,0,0).sufficient,true);
        closePair(a,b,'disconnect');
        assert.equal(a.state().state,'closed');
        assert.equal(a.state().version,after.version+2);
        assert.equal(r.state().state,'active');
        evidence(a,'T48 T58 planned rotation, node mapping, live third channel, planned disconnect',
            {forecast,after,third:r.state(),retired:a.state()});
    }));
    await pair(t,async(a,b)=>{
        reserve(a,2);
        const forecast=budget(a,1,1,true);
        assert.deepEqual([forecast.remaining,forecast.needed,forecast.sufficient],[2,3,true]);
        assert.equal(budget(a,0,0,true).sufficient,true);
        closePair(a,b,'rotate');
        ids(a,b);
        let aa,bb;
        for (const action of ['offer','agree','commit','open'])
            [aa,bb]=[a.setup(action,bb),b.setup(action,aa)];
        assert.equal(a.state().remaining,1);
        assert.equal(b.import(a.export()).number,1);
        const reply=b.export();
        assert.equal(a.state().version,MAX);
        assert.equal(JSON.parse(reply).items.length,0);
        assert.equal(a.import(reply).ack,1);
        assert.equal(a.state().version,0);
        assert.equal(a.state().remaining,MAX);
        assert.equal(b.import(a.export()).number,2);
        assert.equal(a.state().version,1);
        evidence(a,'T58 empty packets cross the boundary',{forecast,after:a.state()});
    });
}
