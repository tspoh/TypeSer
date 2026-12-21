import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {prepare,pair,pass,rejected,attempt} from './attempt.mjs';
import {change} from './replacement.mjs';
import {controlModel,localTypes,standalone} from './controls.mjs';
import {numberingModel} from './number-model.mjs';

async function conflicts(clients,peer,out,observe){
    const [a,b,o]=clients;
    await localTypes(a,b,o);
    await prepare(a,b);
    let i=0;
    for(const isolation of ['repeatable read','serializable'])for(const commitA of [true,false]){
        const month='2044-0'+(++i)+'-16T00:00:00Z';
        const doc=n=>`pg_temp.write_obj('probe_${n}',${k.json({'-4':month})})`;
        const org='K'+i;
        const code='H'+i;
        for(const [name,left,right] of [
            ['shared',doc('left'),doc('right')],
            ['group',change(org,'X',1),change(org,'X',2)],
            ...peer?[['issue',k.write(null,code,code),k.send(a.e)]]:[]
        ]){
            const key=(peer?'active':'plain')+'.'+isolation+'.'+name;
            // Empty exports need not see a future, still uncommitted first key.
            // For a conflicting export ensure the key was already pending.
            let id,edit;
            if(name==='issue'){
                id=k.ck.partner(a.e,code);
                edit=k.write(id,code,'edited');
            }
            const [l,r,p]=await pair(clients,out,key,edit??left,right,'W',
                {observe,commitA,isolation,category:'busy'});
            pass(l);
            let result=r;
            if(commitA){
                rejected(r,/serialize|snapshot|repeatable/i,['40001']);
                assert.equal(p.B.commit,false);
                await k.startTx(b,isolation);
                result=pass((await k.operation(b,attempt(right))).value);
                await k.release(b,true);
                out.add('busy-fresh',{key,result});
            }
            pass(result);
            if(name==='shared'){
                const id=result.replies[0];
                assert.equal(await o.query(`SELECT code_num FROM a_object_number WHERE object_ref=${k.lit(id)};`),commitA?'2':'1');
            }else if(name==='issue'){
                const wire=result.replies[0];
                const items=JSON.parse(wire).items;
                assert.equal(items.length,2);
                assert.equal(items.find(x=>x.ref===id).data.description$,commitA?'edited':code);
                assert.equal(peer.import(wire).applied,2);
                assert.equal(a.e.import(peer.export()).removed,2);
            }else{
                assert.equal(await o.query(`SELECT value$::int FROM test_rates WHERE org$=${k.lit(org)};`),'2');
            }
        }
    }
    assert.equal(await o.query('SELECT count(*) FROM a_exchange_context;'),'0');
}

export async function overlapping(t,out,{observe}){
    const model=(plans,remote=false)=>controlModel(plans,false,remote,{transform:numberingModel});
    await standalone(t,await model(false),false,e=>k.withClients(e,3,(...c)=>conflicts(c,null,out,observe)));
    await k.lab.pair(t,(e,b)=>k.withClients(e,3,(...c)=>conflicts(c,b,out,observe)),{
        left:{model:await model(true)},right:{model:await model(true,true)}});
}
