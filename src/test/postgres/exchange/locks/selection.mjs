import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import * as k from './probe.mjs';
import {modes} from './modes.mjs';
import {deletions} from './deletion.mjs';
import {pair,prepare,gateTrigger,pass} from './attempt.mjs';
import {queue,partner,pick,exportSQL,rowFor} from '../checks.mjs';

const table='test_partner';
const names=body=>JSON.parse(body).items.map(i=>i.data?.description$??i.kind).sort();
const fmt=(prefix,i)=>prefix+String(i).padStart(3,'0');

async function snapshot(c){
    return JSON.parse(await c.query(`SELECT jsonb_build_object(
        'state',a_exchange_node_status(${c.e.p},${c.e.remote}),
        'rows',(SELECT jsonb_agg(to_jsonb(r) ORDER BY ref$) FROM test_partner r WHERE predefined_name$ IS NULL),
        'queue',(SELECT coalesce(jsonb_agg(to_jsonb(q)||jsonb_build_object('generation',k.generation)
            ORDER BY ref$,node_ref$),'[]') FROM test_partner$chngr q JOIN a_exchange_key k ON k.key_id=q.key_id$),
        'disclosures',(SELECT jsonb_agg(jsonb_build_array(d.key_id,d.generation,d.number,p.accepted,p.body IS NULL)
            ORDER BY key_id,number) FROM a_exchange_disclosure d JOIN a_exchange_packet p USING(channel_id,number) WHERE p.outgoing),
        'visibility',(SELECT jsonb_agg(jsonb_build_array(key_id,generation) ORDER BY key_id) FROM a_exchange_visibility),
        'pending',(SELECT count(*) FROM a_exchange_work),
        'contexts',(SELECT count(*) FROM a_exchange_context));`));
}
function clean(s){
    assert.deepEqual([s.queue,s.pending,s.contexts],[[],0,0]);
}
async function issue(clients,b,out,observe,kind,commitA,id) {
    const [a,,o]=clients;
    const e=a.e;
    const x=fmt('X',id),y=fmt('Y',id);
    const refX=partner(e,x);
    const newKey=kind==='new';
    const refY=newKey?null:partner(e,y);
    const filtered=kind==='filter'||kind==='numbered';
    const previous=kind==='numbered'?e.export({filter:pick(table,refY)}):null;
    if(previous)assert.deepEqual(names(previous),[y]);
    const request=randomUUID();
    const args={request,filter:filtered?pick(table,refX):null};
    const send=exportSQL(e,args);
    const save=k.write(refY,y,y+' changed');
    const before=await snapshot(o);
    const expected=filtered||newKey?'P':'W';
    const reverse=kind==='writer';
    const [l,r]=await pair(clients,out,'select.'+kind+id,...(reverse?[save,send]:[send,save]),expected,
        {observe,inside:true,commitA,category:'selection'});
    const reply=pass(reverse?r:l).replies[0];
    const edited=pass(reverse?l:r).replies[0];
    if(!newKey)assert.equal(edited,refY);
    const rows=expected==='P'?[x]:[x,reverse&&commitA?y+' changed':y];
    assert.deepEqual(names(reply),rows);
    const head=JSON.parse(reply).header;
    assert.equal(head.message_no,before.state.sent+1);
    const after=await snapshot(o);
    const pending=after.queue.find(q=>q.ref$===edited);
    const originally=before.queue.find(q=>q.ref$===edited);
    assert.equal(pending.message_no$,reverse?head.message_no:null);
    if(originally){
        if(reverse&&!commitA)assert.equal(pending.change_id$,originally.change_id$);
        else assert.notEqual(pending.change_id$,originally.change_id$);
    }
    if(previous){
        assert(!JSON.parse(reply).items.some(i=>i.ref===refY));
        assert.equal(before.queue.find(v=>v.ref$===refY).change_id$,JSON.parse(previous).items[0].change_id);
        assert.equal(originally.message_no$,head.message_no-1);
    }
    const delivered=reverse||commitA;
    assert.equal(after.state.sent,before.state.sent+Number(delivered));
    let firstAck;
    if(delivered){
        assert.equal(e.export(args),reply);
        assert.equal(b.import(reply).applied,rows.length);
        firstAck=e.import(b.export());
        assert.equal(firstAck.removed,reverse?2:1);
        if(!reverse)assert.equal(rowFor(e,edited).change_id$,pending.change_id$);
    }
    if(!reverse){
        const next=e.export();
        assert.deepEqual(names(next),[...delivered?[]:[x],y+' changed']);
        assert.equal(JSON.parse(next).items.find(i=>i.ref===edited).change_id,pending.change_id$);
        assert.equal(b.import(next).applied,delivered?1:2);
        assert.equal(e.import(b.export()).removed,delivered?1:2);
    }
    const end=await snapshot(o);
    out.add('select-checks',{id,kind,commitA,before,after,firstAck,end});
    clean(end);
    b.check(`EXISTS(SELECT FROM test_partner WHERE code$=${k.lit(x)} AND description$=${k.lit(x)}) AND
        EXISTS(SELECT FROM test_partner WHERE code$=${k.lit(y)} AND description$=${k.lit(reverse&&!commitA?y:y+' changed')})`);
}

async function receipt(clients,b,out,observe,erase,ackFirst,commitA,id){
    const [a,,o]=clients;
    const e=a.e;
    const code=fmt('R',id);
    const ref=partner(e,code);
    const wire=e.export(),original=JSON.parse(wire);
    const repeat=e.export({request:null,retry:original.header.message_no});
    assert.equal(wire,repeat);
    const newer=e.export();
    assert.deepEqual(JSON.parse(newer).items,original.items);
    assert.equal(b.import(newer).applied,1);
    const answer=b.export();
    const before=await snapshot(o);
    const old=before.queue[0];
    assert.equal(old.message_no$,original.header.message_no);
    const ack=k.receive(e,answer);
    const edit=erase?`pg_temp.delete_obj('test_partner',${k.lit(ref)})`:k.write(ref,code,'changed');
    const name='ack.'+(ackFirst?'first.':'last.')+(erase?'delete':'save')+id;
    const [l,r]=await pair(clients,out,name,...(ackFirst?[ack,edit]:[edit,ack]),'W',
        {observe,inside:true,commitA,category:'selection'});
    const [received,written]=ackFirst?[l,r]:[r,l];
    assert.equal(pass(written).replies[0],erase?'true':ref);
    assert.equal(JSON.parse(pass(received).replies[0]).removed,Number(ackFirst||!commitA));
    if(ackFirst&&!commitA)assert.equal(e.import(answer).removed,0);
    const after=await snapshot(o);
    const prior=after.disclosures.filter(v=>v[0]===old.key_id$);
    assert.deepEqual(prior,[old.message_no$,old.message_no$+1].map(n=>[old.key_id$,old.generation,n,true,true]));
    assert.deepEqual(after.visibility.find(v=>v[0]===old.key_id$),[old.key_id$,old.generation]);
    assert.equal(after.state.ack,JSON.parse(newer).header.message_no);
    const changed=ackFirst||commitA;
    if(changed){
        const q=after.queue[0];
        assert.equal(q.key_id$,old.key_id$);
        assert.notEqual(q.change_id$,old.change_id$);
        assert.equal(q.message_no$,null);
        assert(q.generation>old.generation);
        e.import(answer,{error:/exchange_old_number/});
        assert.deepEqual((await snapshot(o)).queue,after.queue);
        const next=e.export();
        assert.deepEqual(names(next),[erase?'deletion':'changed']);
        assert.equal(JSON.parse(next).items[0].change_id,q.change_id$);
        assert.equal(b.import(next)[erase?'deleted':'applied'],1);
        assert.equal(e.import(b.export()).removed,1);
    }
    const end=await snapshot(o);
    clean(end);
    const live=erase&&changed?[]:[changed?'changed':code];
    for(const d of [e,b]){
        const actual=d.sql(`SELECT description$ FROM test_partner WHERE code$=${k.lit(code)};`);
        assert.equal(actual,live.join(''));
        assert.equal(queue(d,table).length,0);
    }
    out.add('ack-checks',{name,commitA,before,after,end});
}

export async function selection(t,out,{observe,quick}){
    await k.lab.pair(t,async(e,b)=>k.withClients(e,3,async(...clients)=>{
        const [u,v,o]=clients;
        if(!observe)await modes(clients,out);
        await prepare(u,v);
        await gateTrigger(o,table+'$chngr','UPDATE','BEFORE','NEW.message_no$ IS NOT NULL');
        await gateTrigger(o,table+'$chngr','DELETE');
        await gateTrigger(o,table,'UPDATE');
        await gateTrigger(o,table,'DELETE');
        let i=0;
        for(const commitA of quick?[true]:[true,false]){
            for(const kind of ['filter','new','both','numbered','writer'])
                await issue(clients,b,out,observe,kind,commitA,++i);
            for(const del of [false,true])for(const first of [true,false])
                await receipt(clients,b,out,observe,del,first,commitA,++i);
        }
    }));
    if(!observe)await deletions(t,out);
}
