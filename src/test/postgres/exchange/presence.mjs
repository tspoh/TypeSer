import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {pair} from './lab.mjs';
import {hash,evidence,queue,events,unchanged,partner,pick,manual,noRight,grantRight,snapshot} from './checks.mjs';
import {refusal,accepted,runOnce,isolated,ok} from './boundary.mjs';
import {importRequest,exportRequest} from './runtime.mjs';
import {docType,stock,info,document,body,there,pending,element,keySet,pickSets,
    balance,movement,records,denyField,allowFields} from './sets.mjs';
import {openDriver,childIssue} from './driver.mjs';

export const strict={left:{numbers:'next'},right:{numbers:'next'}};

// A new receiver need not first receive a document. Do not query either
// installation for a document with the generated recorder UUID.
export async function offlineMovements(t) {
    await pair(t,async(a,b)=>{
        const d=there(a,randomUUID()),dest=there(b,d);
        let io=openDriver(a,b);
        const traces=[];
        const disconnect=()=>{
            io.offline.add(b.side);
            traces.push(io.log);
        };
        for (const right of ['import','export']) noRight(b,right);
        const saved=snapshot(b);
        disconnect();
        a.sets(stock,d,[balance(d,10)],'replace',true);
        const one=await io.driver.issue('onlyR',a.side,{sourceOnly:true});
        const original=io.driver.read(one,'shared').toString();
        assert.deepEqual(body(original).map(i=>i.type),[stock]);
        assert.equal(one.n,1);
        a.publish();
        const y=partner(a,'Y');
        const intent={filter:pick('test_partner',y),dictionary:a.dictionary()};
        const record=io.driver.intent('filteredY',a.side,intent);
        const child=childIssue(io,'filteredY');
        assert.equal(child.issued.id,record.id);
        assert.equal(child.issued.n,one.n+1);
        assert(child.log.some(([side,action])=>side===a.side&&action==='filtered'));
        traces.push(child.log);
        io=io.resume();
        disconnect();
        const packs=io.record.transfers;
        const two=io.driver.read(packs.filteredY,'shared').toString();
        assert.deepEqual(body(two).map(i=>i.type),['test_partner']);
        assert.equal(element(two,'test_partner').ref,y);
        const replay=await io.driver.issue('onlyR',a.side,{sourceOnly:true});
        assert.equal(io.driver.read(replay,'shared').toString(),original);
        const unfiltered=await io.driver.issue('full',a.side,{sourceOnly:true});
        assert.equal(unfiltered.n,one.n+2);
        const full=io.driver.read(unfiltered,'shared').toString();
        assert.deepEqual(body(full),[...body(two),...body(original)]);
        const outbound=traces.flat();
        assert(outbound.every(([side])=>side===a.side));
        assert.deepEqual(snapshot(b),saved);
        io.offline.clear();
        for (const right of ['import','export']) grantRight(b,right);
        denyField(a,stock,'2','read');
        await assert.rejects(()=>io.driver.deliver(replay),e=>e.code==='exchange_access_denied');
        assert.equal(io.driver.calls.import,0);
        allowFields(a);
        assert.equal((await io.driver.deliver(replay)).applied,1);
        assert.equal((await io.driver.deliver(packs.filteredY)).applied,1);
        assert.equal((await io.driver.deliver(unfiltered)).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        await io.driver.sweep();
        assert(Object.values(packs).every(p=>p.released));
        const stored=records(b,stock,dest);
        assert.deepEqual(stored.map(r=>[r.recorder$,r.value$,r.active$]),[[dest,10,true]]);
        evidence(a,'T54 offline movement, filtered Y and unfiltered re-selection without SUB access',
            {sourceCalls:outbound,child:child.pid,first:JSON.parse(original),second:JSON.parse(two),
                full:JSON.parse(full),stored,run:io.run});
    },strict);
}

// Acknowledging a file containing a deliberately ignored element clears
// the numbered registration when requested. It never triggers a repair.
export async function noInference(t) {
    await pair(t,async(a,b)=>{
        const d=document(a,'Separate'),q=there(b,d);
        a.sets(stock,d,[balance(d,21)]);
        b.flag('receive',{[docType]:{action:'ignore'}});
        b.flag('observe_items');
        const original=ok(await runOnce(a,exportRequest(a)));
        const out=accepted(await runOnce(b,importRequest(original)));
        assert.deepEqual([out.applied,out.ignore,out.send_back],[1,1,0]);
        assert.equal(events(b,docType,q).length,0);
        const response=b.export();
        assert.deepEqual(body(response),[]);
        assert.equal(a.import(response).removed,2);
        assert.deepEqual(queue(a,stock),[]);
        assert.deepEqual(queue(a,docType),[]);
        a.sets(stock,d,[balance(d,22)]);
        const changed=a.export();
        assert.deepEqual(body(changed).map(i=>i.type),[stock]);
        assert.equal(b.import(changed).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        const saved=records(b,stock,q);
        assert.deepEqual(saved.map(r=>[r.recorder$,r.value$]),[[q,22]]);
        evidence(a,'T26 T54 ACK after ignored document, independent movement accepted',
            {first:JSON.parse(original),response:JSON.parse(response).header,out,changed:JSON.parse(changed),saved});
    },strict);
}

// Per-item OnSend actions are applied after SelectChanges. A reject rolls
// back that selection, including changes to first numbers and the event log.
export async function sendEvents(t) {
    await pair(t,async(a,b)=>{
        const d=document(a,'Sent'),q=there(b,d);
        a.sets(stock,d,[balance(d,10)]);
        a.sets(info,d,[movement(d,20)]);
        const first=a.export();
        assert.equal(b.import(first).applied,3);
        assert.equal(a.import(b.export()).removed,3);
        document(a,'Sent','Current',d);
        a.sets(stock,d,[balance(d,30)]);
        a.sets(info,d,[movement(d,40)]);
        a.flag('observe_items');
        const req=exportRequest(a);
        a.flag('send',{[stock]:{action:'refuse'}});
        await isolated(a,'T09 item refusal on export',async()=>{
            for(let i=0;i<2;i++) refusal(await runOnce(a,req),'exchange_item_refused');
        });
        const choices={[docType]:{action:'delete'},[stock]:{action:'delete'},[info]:{action:'ignore'}};
        a.flag('send',choices);
        const sent=ok(await runOnce(a,req));
        assert.equal(element(sent,docType).kind,'deletion');
        assert.deepEqual(element(sent,stock).rows,[]);
        assert.equal(body(sent).length,2);
        for(const table of [docType,info,stock]) assert.equal(pending(a,table,d).message_no$,2);
        const observed=JSON.parse(a.sql("SELECT jsonb_agg(details ORDER BY seq) FROM fixture_events WHERE operation='item';"));
        assert.equal(observed.length,3);
        for(const ev of observed) {
            assert.deepEqual([ev.plan,ev.node,ev.number,ev.direction],[a.plan,a.address,2,'send']);
            assert.deepEqual(ev.choice,choices[ev.target]);
            assert.deepEqual(ev.data,ev.local);
            assert.equal(ev.registration.number,2);
            assert.equal(ev.key[ev.target===docType?'-1':'-14'],d);
        }
        assert.equal(ok(await runOnce(a,req)),sent);
        assert.equal(a.sql("SELECT count(*) FROM fixture_events WHERE operation='item';"),'3');
        b.flag('receive',{[docType]:{action:'refuse'}});
        await isolated(b,'T09 item refusal on read',async()=>{
            for(let i=0;i<2;i++) refusal(await runOnce(b,importRequest(sent)),'exchange_item_refused');
        });
        b.flag('receive',{[docType]:{action:'ignore'},[stock]:{action:'accept'}});
        const result=accepted(await runOnce(b,importRequest(sent)));
        assert.deepEqual([result.ignore,result.applied],[1,1]);
        assert.deepEqual(records(b,stock,q),[]);
        assert.deepEqual(records(b,info,q).map(r=>r.value$),[20]);
        assert.equal(a.import(b.export()).removed,3);
        evidence(a,'T05 T09 configured send delete, ignore and refusal',{sent:JSON.parse(sent),observed,result});
    });
}

export async function isolatedSets(t) {
    await pair(t,(a,b)=>{
        const d=document(a,'Mixed'),q=there(b,d);
        a.sets(stock,d,[balance(d,10)]);
        a.sets(info,d,[movement(d,20)]);
        const sent=a.export(pickSets(d,docType,stock));
        assert.deepEqual(body(sent).map(i=>i.type),[docType,stock]);
        assert.equal(b.import(sent).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        assert.equal(pending(a,info,d).message_no$,null);
        // Load deletes D without clearing sets. Re-register just R1:
        // the packet contains one deletion and two independent nonempty sets.
        assert.equal(a.remove(docType,d,true),'t');
        manual(a,keySet(stock,d));
        const batch=a.export();
        assert.equal(element(batch,docType).kind,'deletion');
        assert.deepEqual([info,stock].map(n=>element(batch,n).rows.length),[1,1]);
        b.flag('receive',{[info]:{action:'accept'},[stock]:{action:'ignore',send_back:true}});
        const result=b.import(batch);
        assert.deepEqual([result.deleted,result.applied,result.ignore,result.send_back],[1,1,1,1]);
        assert.deepEqual(queue(b,docType),[]);
        assert.deepEqual(queue(b,info),[]);
        assert.equal(pending(b,stock,q).message_no$,null);
        const back=b.export();
        assert.deepEqual(body(back).map(i=>i.type),[stock]);
        assert.equal(a.import(back).applied,1);
        assert.equal(b.import(a.export()).removed,1);
        for(const [e,ref] of [[a,d],[b,q]]) {
            assert.equal(records(e,stock,ref)[0].value$,10);
            assert.equal(records(e,info,ref)[0].value$,20);
        }
        evidence(b,'T26 T54 load deletion with two nonempty sets, per-item return',
            {batch:JSON.parse(batch),result,back:JSON.parse(back)});
    },strict);
}
