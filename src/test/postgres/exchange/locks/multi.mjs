import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {pair,prepare,gateTrigger,pass,attempt,failed,localFlags} from './attempt.mjs';
import {route,routes} from './topology.mjs';
import {change} from './replacement.mjs';
import {partner,queue} from '../checks.mjs';

const table='test_partner';
function deliver(e,peer,n){
    const message=e.export(),items=JSON.parse(message).items;
    assert.equal(items.length,n);
    assert.equal(peer.import(message).applied,n);
    assert.equal(e.import(peer.export()).removed,n);
    return items;
}
async function firstKey(clients,out,observe,commitA,reverse,tag){
    const [,,o]=clients;
    const name='First'+tag;
    const count=()=>o.query(`SELECT count(*) FROM a_exchange_key WHERE target_type_id=pg_temp.tid('test_rates')
        AND val=${k.json({1:name})};`);
    assert.equal(await count(),'0');
    const [x,y]=reverse?[2,1]:[1,2];
    const [l,r]=await pair(clients,out,'first-key.'+tag,change(name,'K',x),change(name,'K',y),'W',
        {observe,inside:true,commitA,category:'multi'});
    pass(l);pass(r);
    assert.equal(await count(),'1');
    assert.equal(await o.query(`SELECT count(*),max(value$)::int FROM test_rates WHERE org$=${k.lit(name)};`),'1|'+y);
    const entries=queue(o.e,'test_rates',`org$=${k.lit(name)}`);
    assert.equal(entries.length,2);
    assert.equal(new Set(entries.map(q=>q.key_id$)).size,1);
    assert.equal(new Set(entries.map(q=>q.change_id$)).size,2);
}

async function orders(clients,targets,ids,out,observe) {
    const [a,,o]=clients;
    const e=a.e;
    const [x,y,z,w]=ids;
    const record=(ns,...keys)=>route(e,ns,keys);
    const reversed=targets.toReversed();
    const send=record(targets,x,y),back=record(reversed,y,x);
    for(const commitA of [true,false]){
        for(const [name,l,r,result] of [
            ['disjoint',send,record(reversed,w,z),'P'],
            ['shared',send,back,'W'],
            ['reverse',back,send,'W'],
            ['multiple.free',[record(targets,x),record(targets,y)],[record(reversed,w),record(reversed,z)],'P'],
            ['multiple.same',[record(targets,x),record(targets,y)],[record(reversed,y),record(reversed,x)],'W']
        ]){
            const [u,v]=await pair(clients,out,name,l,r,result,{commitA,observe,category:'multi'});
            pass(u);pass(v);
            assert(v.replies.every(x=>x==='true'));
            const q=queue(e,table);
            assert.equal(q.length,8);
            assert.equal(new Set(q.map(r=>r.change_id$)).size,8);
            for(const id of ids)assert.deepEqual(q.filter(i=>i.ref$===id).map(i=>i.node_ref$).sort(),targets.toSorted());
            assert(q.every(i=>i.message_no$===null));
            out.add('multi-checked',{name,commitA,q});
        }
    }
    for(const reverse of [false,true]){
        const rules=list=>({before_write:{table,recipients:[{clear:true},...list.map(node=>({node,plan:e.plan}))]}});
        const [l,r]=await pair(clients,out,'recipients.'+reverse,k.write(x,'A','changed'),k.write(y,'B','changed'),'P',
            {inside:true,observe,category:'multi',flagsA:rules(reverse?reversed:targets),flagsB:rules(reverse?targets:reversed)});
        pass(l);pass(r);
        assert.equal(queue(e,table).length,8);
    }
    assert.equal(await o.query('SELECT count(*) FROM a_exchange_context;'),'0');
}

async function contended(clients,targets,ids,out,observe,quick){
    const e=clients[0].e;
    const sessions=clients.slice(0,4),o=clients[4];
    const total=async()=>Number(await o.query("SELECT count(*) FROM a_exchange_audit WHERE operation='record';"));
    for(const dynamic of [false,true]){
        const baseline=await total();
        const rounds=quick?3:24;
        const results=await Promise.all(sessions.map(async(c,i)=>{
            const outcomes=[];
            for(let n=0;n<rounds;n++){
                const nodes=(i+n)%2?targets.toReversed():targets;
                const keys=(i+n)%2?ids.toReversed():ids;
                const expr=dynamic?keys.map(x=>route(e,nodes,[x])):route(e,nodes,keys);
                const entry=await k.startTx(c);
                const measured=await k.operation(c,attempt(expr));
                const commit=!failed(measured.value);
                const row={dynamic,pid:c.pid,i,n,nodes,keys,entry,...measured,...await k.release(c,commit),commit};
                out.add('contended',row);
                const r=JSON.parse(measured.value);
                if(!observe && r.state){
                    assert(dynamic && r.state==='40001',JSON.stringify(r));
                    assert.match(r.cycle,/^Lock cycle, class 50, mode X\.$/);
                    assert(r.call>=2);
                }
                outcomes.push(r.state??'00000');
            }
            return outcomes;
        }));
        const codes=results.flat();
        const committed=codes.filter(x=>x==='00000').length;
        const audit=(await total())-baseline;
        const packet={dynamic,audit,attempts:codes.length,committed,rolled:codes.length-committed,retries:0,
            codes:Object.fromEntries([...new Set(codes)].map(x=>[x,codes.filter(k=>k===x).length]))};
        out.add('outcomes',packet);
        console.log(packet);
        assert(committed>0);
        assert.equal(audit,committed*targets.length*(dynamic?ids.length:1));
        assert.equal(queue(e,table).length,8);
        if(!observe)assert(codes.every(x=>x==='00000'||(dynamic&&x==='40001')));
    }
}

export async function multi(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.lab.third(a,async(r,c)=>{
        localFlags(a);
        const ids=['A','B','C','D'].map(code=>partner(a,code));
        deliver(a,b,4);deliver(r,c,4);
        const targets=[a.address,r.address];
        await k.withClients(a,5,async(...clients)=>{
            const writers=clients.slice(0,4);
            const [u,v,,,o]=clients;
            const three=[u,v,o];
            await prepare(...writers);
            await routes(...writers);
            await gateTrigger(o,'a_exchange_key','INSERT');
            let tag=0;
            for(const commit of [true,false])for(const reverse of [false,true])
                await firstKey(three,out,observe,commit,reverse,++tag);
            for(const [one,two] of [[a,b],[r,c]]){
                const packet=deliver(one,two,4);
                assert.deepEqual(packet.map(i=>i.rows[0].value$),[2,1,2,1]);
            }
            await gateTrigger(o,table+'$chngr','INSERT');
            await orders(three,targets,ids,out,observe);
            await contended(clients,targets,ids,out,observe,quick);
            const pending=queue(a,table);
            const issued=[];
            for(const [one,two] of [[a,b],[r,c]]){
                const items=deliver(one,two,4);
                for(const item of items){
                    const row=pending.find(x=>x.ref$===item.ref && x.node_ref$===one.address);
                    assert.equal(row.change_id$,item.change_id);
                }
                two.check("(SELECT count(*)=2 FROM test_partner WHERE code$ IN ('A','B') AND description$='changed')");
                issued.push(items);
            }
            assert.deepEqual(queue(a,table),[]);
            assert.deepEqual(queue(a,'test_rates'),[]);
            out.put('issued',{pending,issued,first:a.state(),other:r.state()});
        });
    }));
}
