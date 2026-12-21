import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {modes} from './controls.mjs';
import * as k from './probe.mjs';
import {stamp,lit} from './probe.mjs';
import * as ck from '../checks.mjs';

export async function load(t,out,{quick,observe}){
    for(const reversed of [true,false])for(const free of [true,false]){
        await modes(t,free,reversed,(e,peer,label)=>stage(e,peer,label,{quick,observe,out,reversed,free}));
    }
}

async function stage(e,peer,label,{quick,observe:collect,out,reversed,free}){
    const order=reversed?'reverse':'forward';
    const unique=!free;
    const prefix=order+'-'+(free?'free':'fixed');
    const batch=quick?8:128, cycles=quick?1:3, iterations=quick?3:32;
    const setup=`CREATE FUNCTION pg_temp.lk_save(p jsonb) RETURNS uuid LANGUAGE plpgsql AS $lk$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); r a_result:=(false,'{}',false)::a_result; v jsonb; typ text;
    BEGIN
        SELECT id INTO STRICT typ FROM a_type_map WHERE type_name='manual_item' AND t_typ='t';
        CALL a_call_json_save_obj(ctx,r,typ,p,v,NULL,NULL,false);
        IF r.failed OR v->>'-1' IS NULL THEN RAISE EXCEPTION 'Item refused: %',r.msg; END IF;
        RETURN (v->>'-1')::uuid;
    END $lk$;`;
    const percentile=(v,q)=>[...v].sort((a,b)=>a-b)[Math.ceil(v.length*q)-1];
    async function save(c,id,sequence){
        const expr=`pg_temp.lk_save(jsonb_build_object('-1',${lit(id.ref)},'-2',${lit(sequence)},'-3',${lit(id.code)},'-16',${id.version}))`;
        const answer=await c.query(`BEGIN; SELECT ${stamp}; ${k.timed(expr)} COMMIT; SELECT ${stamp};`);
        const [s,v,e]=answer.split('\n');
        const row=JSON.parse(v);
        assert.equal(row.value,id.ref);
        id.version++;id.value=sequence;
        assert(Number(s)<=row.start&&row.end<=Number(e));
        return [Number(s),row.start,row.end,Number(e)];
    }
    async function checkState(c,ids,hasPlan){
        const actual=JSON.parse(await c.query(`SELECT json_agg(json_build_array(code$,version$,description$) ORDER BY code$)
            FROM manual_item WHERE code$ LIKE 'LK%';`));
        assert.deepEqual(actual,ids.map(id=>[id.code,id.version,id.value]));
        if(hasPlan) assert.equal(await c.query('SELECT count(*) FROM manual_item$chngr;'),'0');
        return actual;
    }
    const active=!!peer;
    await k.withClients(e,6,async(...clients)=>{
        const workers=clients.slice(0,4),load=clients[4],observer=clients[5];
        const policy=JSON.parse(await observer.query("SELECT json_build_array(auto_numbering,check_unique,numbering_scope,numbering_series_id,cardinality(before_write)) FROM a_type_map WHERE type_name='manual_item';"));
        assert.deepEqual(policy.slice(0,2),[false,!free]);
        const ids=[];
        for(const [i,w] of workers.entries()){
            assert.equal(w.plans,label==='plain'?0:2);
            await w.query(setup);
            const code='LK'+i;
            const ref=await w.query(`SELECT pg_temp.lk_save(${k.json(ck.fields(code,'seed'))});`);
            const version=Number(await w.query(`SELECT version$ FROM manual_item WHERE ref$=${lit(ref)};`));
            ids.push({ref,version,code,value:'seed'});
        }
        const initial=await checkState(observer,ids,label!=='plain');
        for(let n=0;n<(quick?1:5);n++)await Promise.all(workers.map((w,i)=>save(w,ids[i],'warmup'+n)));
        if(reversed){
            for(const hold of quick?[160]:[400,900,1400]){
                const edit=i=>`pg_temp.lk_save(${k.json(ck.fields(ids[i].code,'rollback',ids[i].ref,{'-16':ids[i].version}))})`;
                const before=await k.fingerprint(observer);
                const probe=await k.pairProbe([workers[0],workers[1],observer],edit(0),edit(1),{hold});
                assert.equal(probe.A.value,ids[0].ref);
                assert.equal(probe.B.value,ids[1].ref);
                const after=await k.fingerprint(observer);
                const seriesKeys=JSON.parse(await observer.query(`SELECT coalesce(jsonb_agg(
                    hashtextextended(current_schema()||':numbering:'||series_id||':'||scope_key,0)::text),'[]')
                    FROM a_number_scope_lock WHERE series_id=${lit(policy[3])};`));
                out.add('controls',{label,policy,seriesKeys,hold,before,after,...probe});
                assert.equal(before,after);
                if(!collect)assert.equal(probe.result,'P');
                await checkState(observer,ids,label!=='plain');
            }
        }
        async function loop(ordinal,width,withLoad=false){
            const tag=label+'-'+ordinal+'-'+width+(withLoad?'-import':'');
            const events=[];
            let body,importPromise,firstOverlap,alive=false,running=true;
            if(withLoad){
                const prefix='bulk'+ordinal+'-';
                const total=peer.run(`SELECT count(pg_temp.write_obj('test_partner',jsonb_build_object('-2','inbound','-3',${lit(prefix)}||i)))
                    FROM generate_series(1,${batch}) g(i);`);
                assert.equal(Number(total),batch);
                body=peer.export();
                assert.equal(JSON.parse(body).items.length,batch);
            }
            const one=async(w,i,n)=>{
                const row=await save(w,ids[i],tag+'-'+n);
                events.push([i,...row]);
            };
            const run=async(w,i,from,to)=>{for(let n=from;n<to;n++)await one(w,i,n)};
            if(withLoad){
                // A real DML relation lock on the receiving side marks entry
                // into application. The probe neither pauses nor gates writers.
                importPromise=(async()=>{
                    const r=await load.query(`BEGIN; SELECT ${stamp}; ${k.timed(k.receive(e,body))} COMMIT; SELECT ${stamp};`);
                    const [s,v,f]=r.split('\n'),val=JSON.parse(v),data=JSON.parse(val.value);
                    assert.equal(data.applied,batch); assert.equal(data.status,'accepted');
                    return {entry:Number(s),start:val.start,end:val.end,done:Number(f),applied:data.applied,bytes:Buffer.byteLength(body)};
                })();
                alive=true;
                importPromise.then(()=>alive=false,()=>alive=false);
                const gate=`SELECT json_build_object('at',${stamp},'starting',EXISTS(
                    SELECT FROM pg_locks l JOIN pg_stat_activity s USING(pid)
                    WHERE pid=${load.pid} AND state='active' AND s.datname=current_database()
                      AND l.relation='test_partner'::regclass AND l.locktype='relation'
                      AND l.mode='RowExclusiveLock' AND l.granted));`;
                while(alive){
                    const signal=JSON.parse(await observer.query(gate));
                    if(signal.starting){firstOverlap=signal;break}
                    await sleep(2);
                }
                assert(firstOverlap,'No DML overlap');
            }
            const watch=k.watch([load.pid,...workers.map(w=>w.pid)]);
            const blockers=[];
            const hits=new Set();
            const countEdges=async()=>{
                let reads=0;
                while(running){
                    const sample=JSON.parse(await observer.query(watch));
                    reads++;
                    if(sample.edges.length)blockers.push(sample);
                    for(const w of workers)if(k.edge(sample,w.pid,load.pid))hits.add(w.pid);
                    if(running)await sleep(alive?7:19);
                }
                return reads;
            };
            const all=workers.slice(0,width).map((w,i)=>run(w,i,0,iterations));
            const runningWrites=Promise.all([importPromise,...all]).finally(()=>{running=false});
            const [[imported],reads]=await Promise.all([runningWrites,countEdges()]);
            assert.equal(events.length,width*iterations);
            const start=Math.min(...events.map(x=>x[1])),end=Math.max(...events.map(x=>x[4]));
            const ms=events.map(x=>(x[4]-x[1])/1000);
            const state=await checkState(observer,ids,label!=='plain');
            if(withLoad){
                const applied=Number(await observer.query(`SELECT count(*) FROM test_partner WHERE code$ LIKE 'bulk${ordinal}-%' AND description$='inbound';`));
                assert.equal(applied,batch);
                assert.equal(await observer.query("SELECT count(*) FROM test_partner$chngr;"),'0');
                const ack=e.export();
                assert.equal(JSON.parse(ack).items.length,0);
                assert.equal(peer.import(ack).removed,batch);
                assert.equal(ck.queue(peer,'test_partner').length,0);
                imported.acknowledged=applied;
                assert(imported.start<=firstOverlap.at && firstOverlap.at<=imported.end);
                imported.pid=load.pid;
                imported.overlap=firstOverlap.at;
                imported.first=workers.map((w,i)=>{
                    const [,entry,start,end,done]=events.find(row=>row[0]===i);
                    return {pid:w.pid,entry,start,end,done,ms:(done-entry)/1000,wait:hits.has(w.pid)};
                });
            }
            const stats={tag,order,unique,policy,label:withLoad?'import':label,width,n:events.length,tps:events.length*1e6/(end-start),
                p50:percentile(ms,.5),p95:percentile(ms,.95),max:Math.max(...ms),imported,reads,
                pids:workers.slice(0,width).map(w=>w.pid)};
            out.add('rounds',{...stats,events,blockers,state});
            console.log(prefix,tag,stats.tps.toFixed(1),'tps',stats.p95.toFixed(1),'p95',stats.max.toFixed(1),'max',imported?.applied??'',hits.size);
            if(imported){
                for(const f of imported.first)assert(f.start>imported.start && f.start<imported.end);
                if(!collect){
                    assert.equal(hits.size,0);
                    assert(imported.first.every(x=>x.done<imported.end),'Expected independent commits within import');
                }
            }
        }
        for(let r=0;r<cycles;r++){
            for(const width of r%2===0?[1,4]:[4,1])await loop(r,width);
        }
        if(active)for(let r=0;r<cycles;r++)await loop(r,4,true);
        out.put('check-'+prefix+'-'+label,{initial,final:await checkState(observer,ids,label!=='plain'),policy,plans:load.plans,oid:load.schema,
            channels:Number(await observer.query("SELECT count(*) FROM a_exchange_channel WHERE stage='active';"))});
    });
}
