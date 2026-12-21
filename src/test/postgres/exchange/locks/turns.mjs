import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {runtime,exportRequest,importRequest} from '../runtime.mjs';
import {ok,refusal,accepted,runOnce,modify} from '../boundary.mjs';
import {partner,queue,hash} from '../checks.mjs';
import {waitEdge} from './attempt.mjs';

async function connection(e,action){
    await runtime(e,async(call,c)=>{
        await c.query("SET statement_timeout='40s'; SET lock_timeout='23s';");
        const pid=Number(await c.query('SELECT pg_backend_pid();'));
        await action({...c,pid,call});
    });
}

// Pause the first read after admission and before item decoding. An
// invalid item rolls back its own import. The next message from that peer
// waits until rollback. Another peer must be able to export meanwhile.
async function prepare(o){
    await o.query(`CREATE FUNCTION pause_first_read() RETURNS trigger LANGUAGE plpgsql AS $gate$
        BEGIN
            IF current_setting('probe.pause_read',true)='first' THEN
                PERFORM pg_advisory_xact_lock(hashtext(current_schema()||':probe-read'),0);
            END IF;
            RETURN NEW;
        END $gate$;
        CREATE TRIGGER pause_first_read BEFORE UPDATE ON a_exchange_context
            FOR EACH ROW WHEN (NEW.phase='reading' AND OLD.phase IS DISTINCT FROM 'reading')
            EXECUTE FUNCTION pause_first_read();`);
}
export async function turns(t,out,{observe}){
    await k.lab.pair(t,(a,b)=>k.lab.third(b,async(route,remote)=>{
        const older=a.export();
        a.import(b.export());
        assert.equal(b.import(a.export()).ack,1);
        const ref=partner(a,'Hold');
        const proper=a.export();
        const next=a.export();
        const wrong=modify(proper,(_m,_h,item)=>{item.kind='invalid'});
        const previous=b.state();
        const branch=route.state();
        const key="hashtext(current_schema()||':probe-read'),0";
        await k.withClients(b,1,async o=>connection(b,async left=>connection(b,async right=>connection(route,async side=>{
            await prepare(o);
            await left.query("SET probe.pause_read='first';");
            const pids=[left.pid,right.pid,side.pid,o.pid];
            const samples=[],tasks=[];
            await o.query(`SELECT pg_advisory_lock(${key});`);
            async function submit(c,request,blocking){
                let done=false;
                const task=c.call(request).finally(()=>{done=true});
                tasks.push(task);
                task.catch(()=>{});
                const edge=await waitEdge(o,pids,c.pid,blocking,()=>done,samples);
                if(!edge)await task;
                return edge;
            }
            let gate,blocked,elsewhere,early;
            try{
                gate=await submit(left,importRequest(wrong),o.pid);
                assert(gate,'Invalid envelope must reach BeginRead');
                blocked=await submit(right,importRequest(next),left.pid);
                assert(blocked,'Following envelope must wait on the pair');
                elsewhere=await submit(side,exportRequest(route),left.pid);
                if(!elsewhere){
                    const earlyWire=ok(await tasks[2]);
                    early={at:Number(await o.query(`SELECT ${k.stamp};`)),hash:hash(earlyWire)};
                }
            }finally{
                assert.equal(await o.query(`SELECT pg_advisory_unlock(${key});`),'t');
                await Promise.allSettled(tasks);
            }
            const [first,second,third]=await Promise.all(tasks);
            const result=elsewhere?'W':'P';
            const message=ok(third);
            refusal(first,'exchange_invalid_item');
            const applied=accepted(second);
            assert.equal(applied.applied,1);
            out.add('turns',{previous,branch,gate,blocked,elsewhere,early,pids,samples,result,
                replies:[first.code,applied.status,hash(message)]});
            console.log('Invalid item and N+1',first.code,applied.status,'other pair',result);
            if(!observe)assert.equal(result,'P');
            assert.equal(JSON.parse(message).header.message_no,branch.sent+1);
            assert.equal(remote.import(message).applied,0);
            assert.equal(route.import(remote.export()).removed,0);
        }))));
        const n=JSON.parse(next).header.message_no;
        assert.equal(b.state().received,n);
        b.check(`NOT EXISTS(SELECT FROM a_exchange_packet WHERE NOT outgoing AND channel_id=${k.lit(b.cycle)}
            AND number=${n-1}) AND NOT EXISTS(SELECT FROM a_exchange_context)`);
        assert.equal(queue(b,'test_partner',`node_ref$=${b.remote}`).length,0);
        const delayed=accepted(await runOnce(b,importRequest(older)));
        assert.equal(delayed.ack,0);
        assert.equal(b.state().ack,previous.ack);
        assert.equal(b.state().received,n);
        const acceptedNext=accepted(await runOnce(b,importRequest(next)));
        assert.equal(acceptedNext.applied,1);
        assert.equal(b.state().received,n);
        assert.equal(a.import(b.export()).removed,1);
        assert.equal(queue(a,'test_partner').length,0);
        b.check(`EXISTS(SELECT FROM test_partner WHERE ref$=${k.lit(k.ck.convert(b,'test_partner',ref))})`);
        const onward=route.export();
        assert.equal(remote.import(onward).applied,1);
        assert.equal(route.import(remote.export()).removed,1);
        assert.equal(queue(b,'test_partner').length,0);
        out.put('receipt',{delayed,acceptedNext,original:b.state(),other:route.state()});
    },{numbers:'any'}),{left:{numbers:'any'},right:{numbers:'any'}});
}
