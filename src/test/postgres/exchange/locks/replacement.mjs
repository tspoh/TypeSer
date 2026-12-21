import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {entry,rates} from '../groups.mjs';
import {pair,prepare,gateTrigger,localFlags,attempt,pass,rejected} from './attempt.mjs';

export const change=(org,key,value)=>`pg_temp.group_rows('test_rates',${k.json([entry(org,key,value)])})`;
export const edit=(org,key,value,desired)=>`pg_temp.edit_info('test_rates',${k.json(entry(org,key))},${k.json({1:desired,3:value})})`;
export const rewrite=org=>({before_write:{table:rates,rewrite:'key',org}});
const wire=(org$,key_code$,value$)=>({org$,key_code$,value$});
async function state(c){
    return JSON.parse(await c.query(`SELECT jsonb_build_object(
        'rows',(SELECT coalesce(jsonb_agg(r ORDER BY org$ COLLATE "C",key_code$),'[]') FROM test_rates r),
        'queue',(SELECT coalesce(jsonb_agg(q ORDER BY org$ COLLATE "C"),'[]') FROM test_rates$chngr q),
        'context',(SELECT count(*) FROM a_exchange_context),'before',(SELECT count(*) FROM fixture_events WHERE operation='before_write'),
        'witness',(SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_witness),
        'work',(SELECT count(*) FROM a_exchange_work));`));
}

async function roundtrip(out,name,clients,other,expected,queued){
    const [a,,o]=clients;
    const e=a.e;
    const original=await state(o);
    assert.deepEqual(original.rows,expected);
    assert.equal(original.context,0);
    assert.deepEqual(original.queue.map(x=>x.org$),queued);
    for(const q of original.queue)assert.deepEqual([q.node_ref$,q.message_no$],[e.address,null]);
    const back=e.export();
    const items=JSON.parse(back).items;
    assert.deepEqual(items.map(i=>i.filter.org$).sort(),queued);
    for(const item of items){
        assert.equal(item.type,rates);
        assert.deepEqual(item.rows,expected.filter(x=>x.org$===item.filter.org$));
    }
    const receipt=other.e.import(back);
    assert.equal(receipt.applied,queued.length);
    const ack=e.import(other.e.export());
    assert.equal(ack.removed,queued.length);
    const ending=[await state(o),await state(other)];
    out.add('group-results',{name,original,receipt,ack,ending});
    for(const x of ending){
        assert.deepEqual(x.rows,expected);
        assert.deepEqual([x.queue,x.context,x.work],[[],0,0]);
    }
}

async function overlap(clients,other,out,observe,kind,importFirst,commitA,id){
    const [c,,o]=clients;
    const a=c.e,b=other.e;
    const org='G'+String(id).padStart(3,'0');
    const name='I02.'+kind+'.'+(importFirst?'incoming':'local')+'.'+org;
    const old=[entry(org,'X',10),entry(org,'Y',20)];
    const initial=kind==='absent'?[]:old;
    if(initial.length){
        b.rows(rates,initial);
        assert.equal(a.import(b.export()).applied,1);
        assert.equal(b.import(a.export()).removed,1);
    }
    const base=await state(o);
    assert.deepEqual(base.queue,[]);
    const otherRows=base.rows.filter(x=>x.org$!==org);
    const clear=kind==='clear';
    if(clear)b.rows(rates,[entry(org,'X'),entry(org,'Y')],'delete');
    else b.rows(rates,[entry(org,'Y',41)]);
    const incoming=b.export();
    const message=JSON.parse(incoming);
    assert.equal(message.items.length,1);
    const map=rows=>rows.map(r=>wire(org,r[2],r[3]));
    const replacement=clear?[]:kind==='absent'?[entry(org,'Y',41)]:[old[0],entry(org,'Y',41)];
    assert.deepEqual(message.items[0].rows,map(replacement));
    const x=kind==='editor'?'X':kind==='same'?'Y':'Z';
    const apply=k.receive(a,incoming);
    const local=kind==='editor'?edit(org,x,31):change(org,x,31);
    const [first,second]=await pair(clients,out,name,...(importFirst?[apply,local]:[local,apply]),'W',
        {observe,commitA,inside:true,category:'replacement'});
    const [received,written]=importFirst?[first,second]:[second,first];
    pass(written);
    const stats=JSON.parse(pass(received).replies[0]);
    const accept=importFirst||!commitA;
    assert.equal(stats[accept?'applied':'ignore'],1);
    // On rollback the packet remains admissible. The receiving configuration
    // explicitly ignores it if it finds a committed concurrent registration.
    if(importFirst && !commitA)assert.equal(a.import(incoming).ignore,1);
    const keep=importFirst||commitA;
    const target=initial.slice();
    if(importFirst && commitA || !importFirst && !commitA)target.splice(0,target.length,...replacement);
    if(keep){
        const index=target.findIndex(r=>r[2]===x);
        if(index<0)target.push(entry(org,x,31));else target[index]=entry(org,x,31);
    }
    const expected=[...otherRows,...map(target)];
    await roundtrip(out,name,clients,other,expected,keep?[org]:[]);
}

export async function replacement(t,out,{observe,quick}){
    await k.lab.pair(t,async(a,b)=>{
        localFlags(a);
        a.flag('receive',{test_rates:{pending:{action:'ignore'},free:{action:'accept'}}});
        await k.withClients(b,1,other=>k.withClients(a,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);
            for(const event of ['INSERT','UPDATE','DELETE'])await gateTrigger(o,rates,event);
            let id=0;
            for(const kind of quick?['editor','clear']:['editor','same','insert','clear','absent']){
                for(const commitA of quick?[true]:[true,false])for(const first of [false,true])
                    await overlap(clients,other,out,observe,kind,first,commitA,++id);
            }
        }));
    });
}

function keyOrder(a,b){
    const x=[a.org$,a.key_code$].join(':');
    const y=[b.org$,b.key_code$].join(':');
    return x<y?-1:x>y?1:0;
}
async function move(clients,other,out,observe,kind,commitA,id) {
    const [a,b,o]=clients;
    const name='I03.'+kind+'.'+id;
    const n='H'+String(id).padStart(3,'0');
    const origin=n+'A',source=n+'B',dest=n+'C';
    const cross=kind==='cross';
    const deny=kind==='deny';
    const same=kind==='same'||deny;
    const k2=cross?'Y':'X';
    const flagsA={...rewrite(cross?source:dest),...deny?{on_write:{table:rates,deny:true}}:{}};
    const flagsB=rewrite(cross?origin:same?dest:n+'D');
    const initial=[entry(origin,'X',10),entry(source,k2,20)];
    if(kind==='occupied')initial.push(entry(dest,'Y',35));
    a.e.rows(rates,initial);
    assert.equal(other.e.import(a.e.export()).applied,initial.length);
    assert.equal(a.e.import(other.e.export()).removed,initial.length);
    const before=await state(o);
    const left=edit(origin,'X',30,n+'Unused1');
    const right=edit(source,k2,40,n+'Unused2');
    const [first,second,p]=await pair(clients,out,name,left,right,cross||same?null:'P',
        {observe,commitA,inside:true,flagsA,flagsB,category:'moves'});
    if(deny)rejected(first,/Fixture refused change/);else pass(first);
    let result=second;
    let retries=0;
    if(second.state==='40001'){
        assert(cross||same);
        retries++;
        const interim=await state(o);
        assert(interim.rows.some(x=>x.org$===source && x.key_code$===k2 && x.value$===20));
        result=JSON.parse(await b.query('SELECT '+attempt(right,flagsB)+';'));
        out.add('move-retries',{name,interim,result});
    }else if(same||cross)assert.equal(p.result,'W');
    const conflict=commitA&&same;
    if(conflict)rejected(result,/key is already in use/);else pass(result);
    const end=await state(o);
    const count=Number(commitA)+Number(!conflict);
    assert.equal(end.before-before.before,count);
    assert(end.witness-before.witness>=2 && end.witness-before.witness<=2+retries);
    const expected=before.rows,queued=new Set();
    function transfer(key,org,to,value){
        const r=expected.find(x=>x.org$===org && x.key_code$===key);
        assert(r);
        r.org$=to;r.value$=value;
        queued.add(org);queued.add(to);
    }
    if(commitA)transfer('X',origin,flagsA.before_write.org,30);
    if(!conflict)transfer(k2,source,flagsB.before_write.org,40);
    await roundtrip(out,name,clients,other,expected.sort(keyOrder),[...queued].sort());
}

async function badIncoming(clients,other,out){
    const [a,,o]=clients;
    const org='Incoming';
    const peer=other.e;
    peer.rows(rates,[entry(org,'X',62)]);
    const packet=peer.export();
    const before=await k.fingerprint(o),events=await state(o);
    const apply=k.receive(a.e,packet);
    await k.startTx(a);
    const result=JSON.parse((await k.operation(a,attempt(apply,rewrite('Moved')))).value);
    await k.release(a);
    const after=await k.fingerprint(o),post=await state(o);
    out.add('move-refusal',{before,after,result,events,post});
    rejected(result,/exchange_write_refused/);
    assert.equal(before,after);
    assert.deepEqual(post,{...events,witness:events.witness+1});
    assert.equal(a.e.import(packet).applied,1);
    assert.equal(peer.import(a.e.export()).removed,1);
    const expected=[...events.rows,wire(org,'X',62)];
    assert.deepEqual((await state(o)).rows,expected);
    assert.deepEqual((await state(other)).rows,expected);
}

export async function moves(t,out,{observe}){
    await k.lab.pair(t,async(a,b)=>{
        localFlags(a);
        await k.withClients(b,1,other=>k.withClients(a,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);
            await gateTrigger(o,rates,'UPDATE');
            // Count even handler calls in an aborted subtransaction. No table
            // row common to the transactions is modified by this diagnostic.
            await o.query(`CREATE FUNCTION probe_invoked() RETURNS trigger LANGUAGE plpgsql AS $t$
                BEGIN PERFORM nextval('fixture_witness'); RETURN NEW; END $t$;
                CREATE TRIGGER invoked BEFORE INSERT ON fixture_events
                FOR EACH ROW WHEN (NEW.operation='before_write') EXECUTE FUNCTION probe_invoked();`);
            let id=0;
            for(const kind of ['free','occupied','same','cross','deny'])
                for(const commitA of kind==='deny'?[false]:[true,false])await move(clients,other,out,observe,kind,commitA,++id);
            await badIncoming(clients,other,out);
        }));
    });
}
