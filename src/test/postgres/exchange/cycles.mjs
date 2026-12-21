import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync,writeFileSync} from 'node:fs';
import {lit} from './stand.mjs';
import {pair,third,ids,lab,json,admin} from './lab.mjs';
import {ok,refusal,runOnce,isolated} from './boundary.mjs';
import {exportRequest,importRequest} from './runtime.mjs';
import {openDriver} from './driver.mjs';
import {behind,orderedSQL} from './races.mjs';
import {partner,fields,manual,closePair,evidence,hash,queue,convert,unchanged,grantRight,noRight} from './checks.mjs';

export function emergency(a,b) {
    const result=closePair(a,b,'emergency');
    for (const e of [a,b]) e.check(`EXISTS(SELECT FROM a_exchange_channel WHERE channel_id=${lit(e.cycle)}
        AND stage='closed' AND closure->>'mode'='emergency' AND NOT closure?'choices')`);
    return result;
}

// A new transport cycle carries only registrations left by each side.
export async function reopen(a,b,{previous,contract,check=()=>{},beforeOpen=()=>{}}={}) {
    const old=a.cycle;
    const versions=[a,b].map(e=>e.state().version);
    ids(a,b);
    assert.notEqual(old,a.cycle);
    let aa,bb;
    for (const action of ['offer','agree','commit']) [aa,bb]=[a.setup(action,bb),b.setup(action,aa)];
    const [openA,openB]=[bb,aa];
    await beforeOpen(a,b,openA,openB);
    a.setup('open',openA);
    b.setup('open',openB);
    for (const [i,e] of [a,b].entries()) {
        const state=e.state();
        assert.equal(state.channel,e.cycle);
        assert.equal(state.version,(versions[i]+1)%2147483648);
        assert.deepEqual([state.ack,state.received,state.sent],[0,0,0]);
    }
    const files=openDriver(a,b,{contract,run:previous?.run,owner:previous?.owner});
    const {driver}=files;
    const first=await driver.issue('Initial',a.side);
    assert.deepEqual([first.n,first.ack],[1,0]);
    await check(driver,first);
    assert.equal((await driver.deliver(first)).status,'accepted');
    const second=await driver.issue('Receipt',b.side);
    const back=await driver.deliver(second);
    assert.equal(back.status,'accepted');
    if (JSON.parse(driver.read(second,'private').toString('utf8')).items.length)
        await driver.deliver(await driver.issue('Confirm',a.side));
    await driver.sweep();
    evidence(a,'T10 T23 T43 T57 fresh counters, carried registrations on new cycle',
        {old,channel:a.cycle,number:first.n,ack:first.ack,back});
    return files;
}

function closeSQL(e,op,action,receipt) {
    return `${lab}
        SELECT a_exchange_close(${admin},${e.p},${e.remote},${lit(e.cycle)},${lit(op)},'rotate',
            ${lit(action)},${lit(receipt)}::jsonb);`;
}

export async function rotation(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'A','Before');
        const before=openDriver(a,b);
        const {driver}=before;
        const first=await driver.issue('M1',a.side);
        const firstPath=driver.file(first);
        const bytes=driver.read(first,'private').toString('utf8');
        const oldById=exportRequest(a,first.id);
        const oldByNumber=exportRequest(a,first.id,1);
        const oldFresh=exportRequest(a);
        assert.equal(ok(await runOnce(a,oldById)),bytes);
        assert.equal(ok(await runOnce(a,oldByNumber)),bytes);
        assert.equal((await driver.deliver(first)).applied,1);
        const c1=await driver.issue('C1',b.side);
        const oldReply=driver.read(c1,'shared').toString('utf8');
        assert.deepEqual(JSON.parse(oldReply).items,[]);
        driver.relocate(c1,'shared','lost');
        const op=randomUUID();
        const close=(e,step,other=null,opts)=>e.closeCycle(op,'rotate',step,other,opts);
        for (const e of [a,b]) close(e,'drain');
        close(a,'freeze',close(b,'inspect'),{error:/exchange_close_mismatch/});
        assert.equal(a.state().ack,0);
        const restored=await driver.restore(c1);
        assert.equal(restored.toString('utf8'),oldReply);
        assert.equal((await driver.deliver(c1)).removed,1);
        for (const query of [oldById,oldByNumber]) refusal(await runOnce(a,query),'export_released');
        const ca=close(a,'inspect'),cb=close(b,'inspect');
        const mismatched=JSON.parse(cb);
        mismatched.payload.received=0;
        close(a,'freeze',JSON.stringify(mismatched),{error:/exchange_close_mismatch/});
        const fa=close(a,'freeze',cb),fb=close(b,'freeze',ca);
        const okA=close(a,'approve',fb);
        assert.equal(a.state().state,'frozen');
        assert.equal(b.state().state,'frozen');
        unchanged(a,'T24 T43 frozen counters between approvals',()=>a.export({error:/exchange_channel_inactive/}));
        // Closing transport does not freeze business data or manual registration.
        partner(a,'A','During freeze',x);
        const pending={table:'test_partner',keys:[{ref:x}]};
        manual(a,{...pending,erase:true});
        assert.deepEqual(queue(a,'test_partner'),[]);
        manual(a,pending);
        a.publish();
        assert.equal(close(a,'approve',fb),okA);
        const okB=close(b,'approve',fa);
        const {reply,saved}=await behind(a,'T16 T43 T57 finish vs old repeat',
            c=>c.query(closeSQL(a,op,'finish',okB)),oldByNumber);
        refusal(reply,'exchange_channel_inactive');
        assert.equal(saved,close(a,'finish',okB));
        const finished=close(b,'finish',okA);
        assert.equal(finished,close(b,'finish',okA));
        for (const e of [a,b]) {
            const s=e.state();
            assert.deepEqual([s.received,s.sent,s.state],[1,1,'closed']);
            const accepted=e===a;
            e.check(`EXISTS(SELECT FROM a_exchange_packet WHERE outgoing AND accepted=${accepted}
                AND (body IS NULL)=${accepted})`);
        }
        const [detached]=queue(a,'test_partner');
        assert.deepEqual([detached.ref$,detached.message_no$,detached.channel_id$],[x,null,null]);
        await driver.sweep();
        assert(!existsSync(firstPath));
        assert(c1.released && first.released);
        await reopen(a,b,{previous:before,check:async(d,newPack)=>{
            const newText=d.read(newPack,'shared').toString('utf8');
            assert.notEqual(newText,bytes);
            assert.equal(JSON.parse(newText).items.length,1);
            assert.notEqual(firstPath,d.file(newPack));
            assert.notEqual(newPack.id,first.id);
            await isolated(a,'T10 T24 T55 T57 old cycle cannot access new number 1',async()=>{
                for (const query of [oldByNumber,oldById,oldFresh,importRequest(oldReply)])
                    refusal(await runOnce(a,query),'exchange_wrong_channel');
                refusal(await runOnce(a,exportRequest(a,first.id,1)),'exchange_export_mismatch');
                assert.equal(ok(await runOnce(a,exportRequest(a,newPack.id))),newText);
            });
            await isolated(b,'T10 old first message with valid number',async()=>{
                refusal(await runOnce(b,importRequest(bytes)),'exchange_wrong_channel');
            });
            evidence(a,'T24 T43 T57 same contract and addresses, two #1 files',{old:hash(bytes),current:hash(newText)});
        }});
        partner(a,'A','After',x);
        assert.equal(b.import(a.export()).applied,1);
    });
}

const next={left:{numbers:'next'},right:{numbers:'next'}};

export async function unusable(t) {
    for (const loss of ['body','permission']) await pair(t,async(a,b)=>{
        const files=openDriver(a,b);
        const {driver}=files;
        const x=partner(a,'Invalid','Rejected');
        const first=await driver.issue('broken',a.side);
        const original=driver.read(first,'private');
        const old=original.toString('utf8');
        const send=()=>driver.deliver(first);
        b.flag('deny_request');
        await isolated(b,'T23 temporary admission denial in next',async()=>{
            await assert.rejects(send,{code:'exchange_access_denied'});
        });
        b.resetFlags('deny_request');
        if (loss==='body') {
            // A deterministic rule rejects this value, even after the source
            // has fixed its live row. Bytes of the old file cannot be edited.
            b.flag('on_write',{table:'test_partner',forbidden_description:'Rejected'});
            await isolated(b,'T23 rejected value in immutable message',async()=>{
                await assert.rejects(send,{code:'exchange_refused'});
            });
            partner(a,'Invalid','Corrected',x);
        } else partner(a,'Invalid','Still pending',x);
        const newer=await driver.issue('next',a.side);
        const target=driver.read(newer,'shared');
        assert.notEqual(hash(original),hash(target));
        const imports=driver.calls.import;
        writeFileSync(driver.file(first),target);
        await assert.rejects(send,{code:'file_changed'});
        assert.equal(driver.calls.import,imports);
        assert((await driver.restore(first)).equals(original));
        if (loss==='body') await assert.rejects(send,{code:'exchange_refused'});
        await assert.rejects(()=>driver.deliver(newer),error=>error.code==='exchange_number_gap'&&error.details.expected===1);
        if (loss==='permission') {
            noRight(a,'export');
            const n=driver.calls.import;
            for (const slot of [null,'shared','private']) {
                if (slot) driver.relocate(first,slot,'lost');
                await assert.rejects(send,{code:'exchange_access_denied'});
                assert.equal(driver.calls.import,n);
            }
        }
        assert.equal(a.state().ack,0);
        assert.equal(b.state().received,0);
        const extra=partner(b,'Surplus','Not in source');
        b.export();
        const {op}=emergency(a,b);
        for (const e of [a,b]) {
            assert.equal(e.state().state,'closed');
            e.export({error:loss==='permission' && e===a?/exchange_access_denied/:/exchange_channel_inactive/});
            const [saved]=queue(e,'test_partner');
            assert.deepEqual([saved.channel_id$,saved.message_no$],[null,null]);
        }
        a.check(`EXISTS(SELECT FROM a_exchange_channel WHERE channel_id=${lit(a.cycle)} AND stage='closed') AND
            EXISTS(SELECT FROM a_exchange_packet WHERE number=1 AND outgoing AND NOT accepted AND body=${lit(old)})`);
        assert.equal(a.state().ack,0);
        assert.equal(b.state().received,0);
        await driver.sweep();
        assert(first.released && newer.released);
        if (loss==='permission') grantRight(a,'export');
        evidence(a,'T23 T56 emergency after '+loss,{op,unaccepted:hash(original),
            attempts:first.attempts.map(v=>v.code),sent:a.state().sent});
        await reopen(a,b,{previous:files,check:async()=>refusal(await runOnce(b,importRequest(old)),'exchange_wrong_channel')});
        const other=convert(a,'test_partner',extra);
        a.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(other)} AND description$='Not in source')`);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(extra)}) AND EXISTS(SELECT FROM test_partner
            WHERE ref$=${lit(convert(b,'test_partner',x))} AND description$=${lit(loss==='body'?'Corrected':'Still pending')})`);
    },next);
}

export async function transient(t) {
    await pair(t,async(a,b)=>{
        partner(a,'Retry','Байт в байт');
        const {driver}=openDriver(a,b);
        const m=await driver.issue('data',a.side);
        const text=driver.read(m,'shared');
        b.flag('deny_request');
        await assert.rejects(()=>driver.deliver(m),{code:'exchange_access_denied'});
        b.resetFlags('deny_request');
        writeFileSync(driver.file(m),Buffer.concat([Buffer.from([255]),text]));
        await assert.rejects(()=>driver.deliver(m),{code:'file_changed'});
        assert.equal(driver.calls.import,1);
        assert((await driver.restore(m)).equals(text));
        assert.equal((await driver.deliver(m)).applied,1);
        assert.equal(b.state().received,1);
        assert.equal((await driver.deliver(await driver.issue('ack',b.side))).removed,1);
        await driver.sweep();
        assert(m.released && !existsSync(driver.file(m)));
        evidence(a,'T23 T42 next exact bytes after transient failure and damaged file',{hash:hash(text),calls:driver.calls});
    },next);
}

const removeSQL=e=>`SELECT pg_temp.delete_obj(${e.p},${lit(e.address)});`;
const setupSQL=(e,phase,other=null)=>`SELECT a_exchange_setup(${admin},${e.p},${lit(e.address)},
    ${lit(e.cycle)},${lit(e.op)},${lit(phase)},${other?lit(other)+'::jsonb':'NULL'});`;
const deletionBlocked=e=>e.run(removeSQL(e),{error:/exchange_node_in_use/});

export async function activation(t) {
    await pair(t,async(a,b)=>{
        ids(a,b);
        const auto=partner(a,'Auto');
        const explicit=a.write('manual_item',fields('Manual'));
        manual(a,{table:'manual_item',keys:[{ref:explicit}]});
        const initial=[[auto,'test_partner'],[explicit,'manual_item']];
        for (const [ref,table] of initial) {
            const [row]=queue(a,table);
            assert.deepEqual([row.ref$,row.channel_id$,row.message_no$],[ref,null,null]);
        }
        a.export({error:/exchange_wrong_channel/});
        const [offer]=await orderedSQL(a,'T16 T43 offer vs deletion',lab+setupSQL(a,'offer'),
            lab+removeSQL(a),{error:/exchange_node_in_use/});
        const response=b.setup('offer');
        assert.equal(offer,a.setup('offer'));
        const aa=a.setup('agree',response),bb=b.setup('agree',offer);
        const left=a.setup('commit',bb),right=b.setup('commit',aa);
        b.setup('open',left);
        const delayed=b.export();
        const [opened]=await orderedSQL(a,'T16 T43 first activation vs deletion',lab+setupSQL(a,'open',right),
            lab+removeSQL(a),{error:/exchange_node_in_use/});
        assert.equal(opened,a.setup('open',right));
        assert.deepEqual([a.state().received,a.state().sent],[0,0]);
        deletionBlocked(a);
        for (const [ref,table] of initial) {
            const [row]=queue(a,table);
            assert.deepEqual([row.ref$,row.channel_id$,row.message_no$],[ref,a.cycle,null]);
        }
        assert.equal(a.import(delayed).number,1);
        a.import(delayed,{error:/exchange_old_number/});
        assert.equal(b.import(a.export()).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        evidence(a,'T43 preserved local registrations, delayed first file',{state:a.state()});
    },{active:false});
}

export async function cancellation(t) {
    await pair(t,async(a,b)=>{
        ids(a,b);
        const x=a.setup('offer'),y=b.setup('offer');
        const p=a.setup('agree',y),q=b.setup('agree',x);
        const left=a.setup('cancel');
        deletionBlocked(a);
        deletionBlocked(b);
        a.setup('cancelled',q,{error:/exchange_contract_mismatch/});
        a.setup('offer',null,{error:/exchange_stale_setup/});
        const right=b.setup('cancel');
        const cancelled=a.setup('cancelled',right);
        assert.equal(a.state().state,'local');
        deletionBlocked(b);
        b.setup('cancelled',left);
        assert.equal(a.setup('cancelled',right),cancelled);
        a.setup('agree',y,{error:/exchange_stale_setup/});
        b.setup('commit',p,{error:/exchange_stale_setup/});
        assert.equal(a.remove(a.plan,a.address),'t');
        assert.equal(b.remove(b.plan,b.address),'t');
        assert.notEqual(a.node(a.peer),a.address);
        evidence(a,'T43 cancellation requires both parties and old activation cannot be replayed',{cycle:a.cycle});
    },{active:false});
    await pair(t,async(a,b)=>{
        ids(a,b);
        await orderedSQL(a,'T16 T43 deletion wins over new offer',lab+removeSQL(a),
            lab+setupSQL(a,'offer'),{error:/exchange_unknown_node/});
        a.check(`NOT EXISTS(SELECT FROM a_exchange_channel WHERE channel_id=${lit(a.cycle)})
            AND EXISTS(SELECT FROM a_exchange_peer WHERE state='retired' AND node_ref=${lit(a.address)})`);
    },{active:false});
}

export async function reconnect(t) {
    await pair(t,(a,b)=>third(a,async(c,d)=>{
        const x=partner(a,'X');
        const y=partner(a,'Y');
        const by=convert(b,'test_partner',y);
        for (const [local,remote] of [[a,b],[c,d]]) {
            assert.equal(remote.import(local.export()).applied,2);
            assert.equal(local.import(remote.export()).removed,2);
        }
        closePair(a,b,'disconnect');
        assert.equal(a.state().state,'closed');
        partner(a,'X','While away',x);
        unchanged(a,'T43 closed transport rejects new packets',()=>a.export({error:/exchange_channel_inactive/}));
        manual(a,{table:'test_partner',keys:[{ref:x}]});
        assert.equal(a.remove('test_partner',y),'t');
        const pending=queue(a,'test_partner');
        assert.deepEqual(pending.map(v=>v.node_ref$).sort(),[a.address,c.address,a.address,c.address].sort());
        assert(pending.every(v=>v.message_no$===null&&v.channel_id$===(v.node_ref$===a.address?null:c.cycle)));
        const update=d.import(c.export());
        assert.equal(update.deleted,1);
        assert.equal(c.import(d.export()).removed,2);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(by)})`);
        const old=a.cycle;
        await reopen(a,b);
        for (const e of [a,b,d]) e.check(`NOT EXISTS(SELECT FROM test_partner WHERE code$='Y')
            AND EXISTS(SELECT FROM test_partner WHERE code$='X' AND description$='While away')`);
        assert.equal(c.state().state,'active');
        partner(a,'X','Together',x);
        assert.deepEqual(queue(a,'test_partner').filter(r=>r.ref$===x).map(r=>r.node_ref$).sort(),
            [a.address,c.address].sort());
        evidence(a,'T43 disconnected peer catches deletion while third peer stayed active',
            {old,current:a.cycle,third:c.cycle,update});
    }));
}
