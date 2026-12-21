import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {pair,prepare,gateTrigger,localFlags,pass,rejected} from './attempt.mjs';
import {docType,info,excluded,all,checkRemovalItems,document,movement,records,there} from '../sets.mjs';
import {partner,fields,queue} from '../checks.mjs';

export const putSet=(type,d,key=d)=>`pg_temp.movements(${k.lit(type)},${k.lit(d)},${k.json([movement(d,71,key)])})`;
export const deletion=d=>`pg_temp.delete_obj('test_document',${k.lit(d)})`;
async function drain(e,b){
    const wire=e.export(),envelope=JSON.parse(wire);
    const reply=b.import(wire),ack=e.import(b.export());
    assert.equal(ack.removed,envelope.items.length);
    assert.equal(reply.applied+reply.deleted,envelope.items.length);
    for(const table of [docType,...all,'test_partner'])assert.equal(queue(e,table).length,0);
    return {items:envelope.items,reply,ack};
}
async function recorder(clients,b,out,observe,first,commitA,type,n,occupied=false){
    const e=clients[0].e;
    const code='rec'+n;
    // Choose an identity for which hashing both as peers would put R(D)
    // before D. Deletion will reach the real cascade while B waits for D.
    const ref=occupied?e.value(`(WITH ids AS MATERIALIZED (
        SELECT (left(uuidv7()::text,32)||right(pg_temp.tid('test_document'),4))::uuid d FROM generate_series(1,128)
    ) SELECT d FROM ids WHERE a_tx_key(30,'data:'||pg_temp.tid(${k.lit(type)}),jsonb_build_object('-14',d))
        <a_tx_key(30,'data:'||pg_temp.tid('test_document'),jsonb_build_object('-1',d)) LIMIT 1)`):undefined;
    if(occupied)assert(ref);
    const d=document(e,code,code,ref);
    if(occupied){
        assert.equal(d,ref);
        e.sets(type,d,[movement(d,12)]);
        assert.equal(records(e,type,d).length,1);
    }
    await drain(e,b);
    const x=putSet(type,d);
    const y=deletion(d);
    const name='recorder.'+type+'.'+first+'.'+n;
    const [l,r]=await pair(clients,out,name,...(first?[x,y]:[y,x]),'W',
        {observe,commitA,inside:true,category:'cascades'});
    pass(l);
    const gone=first||commitA;
    if(!first&&commitA)rejected(r,/recorder was deleted/);else pass(r);
    const expected=gone?0:1;
    assert.equal(records(e,type,d).length,expected);
    e.check(`(SELECT count(*)=${expected} FROM test_document WHERE ref$=${k.lit(d)}) AND NOT EXISTS(SELECT FROM a_exchange_context)`);
    const result=await drain(e,b);
    assert.equal(result.reply.deleted,Number(gone));
    if(gone)checkRemovalItems(result.items,d);
    else assert.deepEqual(result.items.map(x=>x.type),type===excluded?[]:[type]);
    assert.equal(records(b,type,there(b,d)).length,type===excluded?0:expected);
    b.check(`(SELECT count(*)=${expected} FROM test_document WHERE ref$=${k.lit(there(b,d))})`);
    out.add('cascade-result',{name,d,commitA,expected,occupied,...result});
}

async function owners(clients,b,out,observe,reverse,commitA,n){
    const e=clients[0].e;
    const d1=document(e,'First'+n),d2=document(e,'Second'+n),key=document(e,'Key'+n);
    await drain(e,b);
    const [x,y]=reverse?[d2,d1]:[d1,d2];
    const name='logical.'+n;
    const [l,r]=await pair(clients,out,name,putSet(info,x,key),putSet(info,y,key),'W',
        {observe,commitA,inside:true,category:'cascades'});
    pass(l);
    if(commitA)rejected(r,/Record with these key fields exists/);else pass(r);
    const winner=commitA?x:y;
    e.check(`(SELECT count(*)=1 AND bool_and(recorder$=${k.lit(winner)}) FROM test_movements WHERE key$=${k.lit(key)})`);
    const result=await drain(e,b);
    assert.equal(result.reply.applied,1);
    assert.equal(records(b,info,there(b,winner))[0].key$,there(b,key));
    out.add('cascade-result',{name,commitA,winner,...result});
}

async function nested(clients,b,out,observe,first,kind,n){
    const e=clients[0].e;
    const a='outer'+n,z='child'+n,t='other'+n;
    const parent=partner(e,a),child=partner(e,z),other=partner(e,t);
    await drain(e,b);
    const independent=kind==='independent';
    const deny=kind==='deny';
    const flags={before_write:{ref:parent,nested:[{action:'save',table:'test_partner',
        fields:fields(z,'inside',child,{'-16':0})}]},...deny?{on_write:{ref:parent,deny:true}}:{}};
    const overlay=k.write(parent,a,'parent');
    const change=independent?k.write(other,t,'outside'):k.write(child,z,'outside');
    const name='nested.'+kind+'.'+first;
    const [l,r,p]=await pair(clients,out,name,...(first?[overlay,change]:[change,overlay]),independent?'P':'W',
        {observe,inside:true,commitA:!(first&&deny),category:'cascades',...first?{flagsA:flags}:{flagsB:flags}});
    const [outer,plain]=first?[l,r]:[r,l];
    const saved=independent || first&&!deny;
    if(saved)pass(outer);else rejected(outer,deny?/Fixture refused change/:/version|changed|modified|stale/i);
    if(!first||!saved||independent)pass(plain);else rejected(plain,/version|changed|modified|stale/i);
    const planned=[[a,saved?'parent':a,Number(saved)],[z,saved?'inside':'outside',1],[t,independent?'outside':t,Number(independent)]];
    const state=JSON.parse(e.sql(`SELECT json_agg(json_build_array(code$,description$,version$) ORDER BY code$)
        FROM test_partner WHERE ref$ IN (${[parent,child,other].map(k.lit).join(',')});`));
    assert.deepEqual(state,planned.sort(([x],[y])=>x.localeCompare(y,'en')));
    const result=await drain(e,b);
    assert.equal(result.reply.applied,saved?independent?3:2:1);
    for(const [code,value] of planned)b.check(`EXISTS(SELECT FROM test_partner WHERE code$=${k.lit(code)} AND description$=${k.lit(value)})`);
    if(first&&deny)assert(!p.A.commit);
    e.check('NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)');
    out.add('nested-result',{name,state,...result});
}

export async function cascaded(t,out,{observe}){
    await k.lab.pair(t,async(e,b)=>{
        localFlags(e);
        await k.withClients(e,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);
            await gateTrigger(o,docType,'DELETE');
            for(const type of [info,excluded])await gateTrigger(o,type,'INSERT');
            let n=0;
            for(const first of [true,false])for(const commitA of [true,false]){
                for(const type of [info,excluded])await recorder(clients,b,out,observe,first,commitA,type,++n);
                await owners(clients,b,out,observe,first,commitA,++n);
            }
            await gateTrigger(o,'fixture_events','INSERT','BEFORE',"NEW.operation='on_write' AND NEW.details->>'table'='test_partner'");
            for(const first of [true,false])for(const kind of ['independent','intersect'])await nested(clients,b,out,observe,first,kind,++n);
            await nested(clients,b,out,observe,true,'deny',++n);
        });
    });
}

export async function occupied(t,out,{observe}){
    await k.lab.pair(t,(e,b)=>k.withClients(e,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await gateTrigger(o,docType,'DELETE');
        for(const type of [info,excluded])await gateTrigger(o,type,'INSERT');
        let n=0;
        for(const first of [false,true])for(const commitA of [true,false])for(const type of [info,excluded]){
            await recorder(clients,b,out,observe,first,commitA,type,++n,true);
        }
    }));
}
