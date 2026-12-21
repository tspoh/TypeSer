import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import * as k from './probe.mjs';
import {prepare,attempt,localFlags,pass} from './attempt.mjs';
import {edit,rewrite} from './replacement.mjs';
import {entry} from '../groups.mjs';

const gate="hashtext(current_schema()||':handlers'),1";
const lock=(g,x)=>`pg_temp.dim_lock('test_rates',${k.json({1:g,2:x})})`;
const rendezvous='pg_temp.at_boundary()';

// Shared gates for the contenders, exclusive only for the observer. Both
// sessions already hold their initial, mutually independent keys. Neither
// can know the other's next key from the first operation.
async function concurrent([a,b,o],out,name,attempts){
    const done=[false,false];
    const pids=[a.pid,b.pid,o.pid];
    const query=k.watch(pids);
    let barrier;
    await o.query(`SELECT pg_advisory_lock(${gate});`);
    const tasks=[a,b].map(async(c,i)=>{
        try {
            const entry=await k.startTx(c);
            await c.query("SET LOCAL probe.sync='on';");
            const answer=await k.operation(c,attempt(...attempts[i]));
            const result=JSON.parse(answer.value);
            const commit=!result.state;
            return {pid:c.pid,entry,...answer,...await k.release(c,commit),result,commit};
        }finally{done[i]=true}
    });
    tasks.forEach(task=>task.catch(()=>{}));
    try{
        const end=Date.now()+8000;
        while(!done.some(Boolean) && Date.now()<=end){
            const sample=JSON.parse(await o.query(query));
            if([a,b].every(c=>k.edge(sample,c.pid,o.pid))){
                barrier=sample;
                break;
            }
            await delay(5);
        }
    }finally{
        await o.query(`SELECT pg_advisory_unlock(${gate});`);
        await Promise.allSettled(tasks);
    }
    const replies=await Promise.all(tasks);
    out.add('dynamic',{name,pids,barrier,attempts,replies});
    console.log(name,...replies.map(r=>r.result.state??'OK'));
    assert(barrier,JSON.stringify(replies).slice(0,800));
    for(const r of replies)assert.equal(k.edge(barrier,r.pid,o.pid).want,'ShareLock');
    return replies;
}

async function facts(c,tag){
    return JSON.parse(await c.query(`SELECT json_build_object(
        'calls',(SELECT count(*) FROM fixture_events WHERE operation='before_write'),
        'witness',(SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_witness),
        'rows',(SELECT json_agg(json_build_array(org$,key_code$,value$) ORDER BY key_code$) FROM test_rates
                WHERE org$ LIKE ${k.lit(tag+'%')}),
        'queue',(SELECT coalesce(json_agg(org$ ORDER BY org$),'[]') FROM test_rates$chngr),
        'contexts',(SELECT count(*) FROM a_exchange_context));`));
}

async function handlers(clients,b,out,observe,tag){
    const [u,v,o]=clients;
    const a=u.e;
    const groups=[tag+'A',tag+'B'];
    const keys=['X','Y'];
    a.rows('test_rates',[entry(groups[0],'X',10),entry(groups[1],'Y',20)]);
    assert.equal(b.import(a.export()).applied,2);
    assert.equal(a.import(b.export()).removed,2);
    const before=await facts(o,tag);
    const attempts=groups.map((g,i)=>[edit(g,keys[i],31+i,tag+'D'+i),rewrite(groups[1-i])]);
    const replies=await concurrent(clients,out,'handlers.'+tag,attempts);
    const interim=await facts(o,tag);
    const ok=replies.filter(r=>r.commit).length;
    assert.equal(interim.witness-before.witness,2);
    assert.equal(interim.calls-before.calls,ok);
    assert.equal(interim.contexts,0);
    assert.deepEqual(interim.rows,groups.map((g,i)=>replies[i].commit?[groups[1-i],keys[i],31+i]:[g,keys[i],10+10*i]));
    assert.deepEqual(interim.queue,ok?groups:[]);
    const retries=[];
    for(const [i,r] of replies.entries())if(!r.commit){
        if(!observe){
            assert.equal(r.result.state,'40001',r.result.message);
            assert.match(r.result.cycle,/^Lock cycle, class [0-9]+, mode [SX]\.$/);
        }
        const c=i?v:u;
        const entry=await k.startTx(c);
        const answer=await k.operation(c,attempt(...attempts[i]));
        const result=pass(answer.value);
        retries.push({entry,...answer,result,...await k.release(c,true)});
    }
    assert(retries.length>0);
    const settled=await facts(o,tag);
    assert.equal(settled.witness-before.witness,2+retries.length);
    assert.equal(settled.calls-before.calls,2);
    assert.deepEqual(settled.rows,[[groups[1],'X',31],[groups[0],'Y',32]]);
    assert.deepEqual(settled.queue,groups);
    const packet=a.export();
    const delivered=b.import(packet);
    assert.equal(delivered.applied,2);
    const ack=a.import(b.export());
    assert.equal(ack.removed,2);
    assert.deepEqual(k.ck.queue(a,'test_rates'),[]);
    const peer=JSON.parse(b.sql(`SELECT json_agg(json_build_array(org$,key_code$,value$) ORDER BY key_code$)
        FROM test_rates WHERE org$ LIKE ${k.lit(tag+'%')};`));
    assert.deepEqual(peer,settled.rows);
    out.add('handler-checks',{tag,before,interim,retries,settled,delivered,ack,peer});
}

async function explicit(clients,out,observe,tag){
    const ids=[tag+'L',tag+'R'];
    const calls=ids.map((g,i)=>[[lock(g,'K'),rendezvous,lock(ids[1-i],'K')]]);
    const replies=await concurrent(clients,out,'explicit.'+tag,calls);
    assert(replies.some(r=>!r.commit));
    for(const [i,r] of replies.entries())if(!r.commit){
        if(!observe){
            assert.equal(r.result.state,'40001',r.result.message);
            assert.match(r.result.cycle,/^Lock cycle, class [0-9]+, mode [SX]\.$/);
        }
        const c=clients[i];
        const entry=await k.startTx(c);
        const answer=await k.operation(c,attempt([lock(ids[i],'K'),lock(ids[1-i],'K')]));
        assert.deepEqual(pass(answer.value).replies,['true','true']);
        out.add('explicit-retry',{tag,i,entry,...answer,...await k.release(c,true)});
    }
}

export async function dynamic(t,out,{observe,quick}){
    await k.lab.pair(t,async(a,b)=>{
        localFlags(a);
        await k.withClients(a,3,async(...clients)=>{
            const [u,v,o]=clients;
            await prepare(u,v);
            for(const c of [u,v])await c.query(`CREATE FUNCTION pg_temp.at_boundary() RETURNS boolean LANGUAGE plpgsql AS $t$
                BEGIN PERFORM pg_advisory_xact_lock_shared(${gate}); RETURN true; END $t$;`);
            await o.query(`CREATE FUNCTION probe_handler() RETURNS trigger LANGUAGE plpgsql AS $t$
                BEGIN
                    PERFORM nextval('fixture_witness');
                    IF current_setting('probe.sync',true)='on' THEN
                        PERFORM pg_advisory_xact_lock_shared(${gate});
                    END IF;
                    RETURN NEW;
                END $t$;
                CREATE TRIGGER invoked BEFORE INSERT ON fixture_events
                FOR EACH ROW WHEN (NEW.operation='before_write') EXECUTE FUNCTION probe_handler();`);
            for(let i=0;i<(quick?1:6);i++){
                const tag='D'+String(i).padStart(2,'0');
                await handlers(clients,b,out,observe,tag);
                await explicit(clients,out,observe,tag);
            }
        });
    });
}
