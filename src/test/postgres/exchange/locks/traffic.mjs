import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {pair} from '../lab.mjs';
import {queue,fields} from '../checks.mjs';
import {json,withClients,stamp,timed,watch} from './probe.mjs';

export async function traffic(t,out,{quick,observe}){
    await pair(t,async(a,b)=>withClients(a,5,async(...all)=>{
        const writers=all.slice(0,4),o=all[4];
        const pids=writers.map(c=>c.pid);
        const sql=watch(pids);
        const steps=quick?3:32;
        const codes=writers.map((_,i)=>'Load-'+i);
        const refs=codes.map(code=>a.write('test_partner',fields(code,'init')));
        const initial=JSON.parse(await o.query(`SELECT json_agg(version$ ORDER BY code$)
            FROM test_partner WHERE code$ LIKE 'Load-%';`));
        const state=(endpoint,objects)=>JSON.parse(endpoint.sql(objects?
            `SELECT json_agg(json_build_array(code$,description$,version$) ORDER BY code$)
             FROM test_partner WHERE code$ LIKE 'Load-%';`:
            `SELECT json_agg(json_build_array(org$,value$) ORDER BY org$) FROM test_rates;`));
        for(const objects of [true,false]){
            const table=objects?'test_partner':'test_rates';
            const versions=[...initial];
            const values=[0,0,0,0];
            const save=async(c,i)=>{
                const value=++values[i];
                const call=objects?`pg_temp.write_obj('test_partner',${json(fields(codes[i],String(value),refs[i],{'-16':versions[i]++}))})`:
                    `pg_temp.group_rows('test_rates',${json([{1:codes[i],2:'K'+i,3:value}])})`;
                const result=await c.query(`BEGIN; SELECT ${stamp}; ${timed(call)} COMMIT; SELECT ${stamp};`);
                const [first,answer,last]=result.split('\n');
                const r=JSON.parse(answer);
                if(objects)assert.equal(r.value,refs[i]);
                else assert.equal(JSON.parse(r.value)[0][3],value);
                return [i,Number(first),r.start,r.end,Number(last)];
            };
            for(let n=0;n<5;n++)await Promise.all(writers.map(save));
            for(let round=0;round<(quick?1:6);round++){
                const events=[],blockers=[];
                const loop=async(c,i)=>{
                    for(let n=0;n<steps;n++)events.push(await save(c,i));
                };
                let running=true;
                const trace=async()=>{
                    while(running){
                        const sample=JSON.parse(await o.query(sql));
                        if(sample.edges.length)blockers.push(sample);
                        if(running)await sleep(12);
                    }
                };
                await Promise.all([Promise.all(writers.map(loop)).finally(()=>{running=false}),trace()]);
                const start=Math.min(...events.map(x=>x[1])),end=Math.max(...events.map(x=>x[4]));
                const times=events.map(r=>(r[4]-r[1])/1000).sort((x,y)=>x-y);
                const tps=events.length*1e6/(end-start);
                assert.equal(events.length,4*steps);
                const expected=codes.map((v,i)=>objects?[v,String(values[i]),versions[i]]:[v,values[i]]);
                assert.deepEqual(state(a,objects),expected);
                const pending=queue(a,table);
                assert.equal(pending.length,4);
                assert(pending.every(p=>p.node_ref$===a.address && p.message_no$===null));
                const packet=a.export();
                const ids=JSON.parse(packet).items.map(i=>i.change_id).sort();
                assert.deepEqual(ids,pending.map(p=>p.change_id$).sort());
                assert.equal(b.import(packet).applied,4);
                assert.equal(a.import(b.export()).removed,4);
                assert.deepEqual(queue(a,table),[]);
                assert.deepEqual(queue(b,table),[]);
                assert.deepEqual(state(b,objects).map(r=>r.slice(0,2)),expected.map(r=>r.slice(0,2)));
                const writes=Number(await o.query(`SELECT count(*) FROM fixture_events WHERE operation='before_write' AND details->>'table'='${table}';`));
                assert.equal(writes,4*((objects?1:0)+5+(round+1)*steps));
                const p95=times[Math.ceil(times.length*.95)-1];
                out.add('traffic',{table,round,pids,tps,p95,events,blockers,writes,expected,ids});
                console.log(table,round,tps.toFixed(1),'tps',p95.toFixed(2),'p95',blockers.length,'wait observations');
                if(!observe)assert.deepEqual(blockers,[]);
            }
        }
    }));
}
