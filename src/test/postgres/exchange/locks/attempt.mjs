import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import * as k from './probe.mjs';

// All statements are test constants. Observe a failure on the originating
// connection and roll back the outer transaction. No retries here.
const helpers=`CREATE FUNCTION pg_temp.try_calls(calls jsonb, options jsonb)
    RETURNS jsonb LANGUAGE plpgsql AS $test$
    DECLARE stmt text; value text; replies jsonb:='[]'; trace text; note text; current_call integer:=0;
    BEGIN
        PERFORM set_config('probe.options',options::text,true);
        FOR stmt IN SELECT jsonb_array_elements_text(calls) LOOP
            current_call:=current_call+1;
            EXECUTE 'SELECT ('||stmt||')::text' INTO STRICT value;
            replies:=replies||jsonb_build_array(value);
        END LOOP;
        -- Reading all event rows here would create an unrelated SSI conflict.
        IF current_setting('transaction_isolation')='serializable' THEN
            RETURN jsonb_build_object('replies',replies);
        END IF;
        RETURN jsonb_build_object('replies',replies,'events',
            (SELECT coalesce(jsonb_agg(operation ORDER BY seq),'[]') FROM fixture_events WHERE writer=pg_current_xact_id()));
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS trace=PG_EXCEPTION_CONTEXT,note=PG_EXCEPTION_DETAIL;
        RETURN jsonb_build_object('state',SQLSTATE,'message',SQLERRM,'trace',left(trace,1400),
            'call',current_call,'cycle',CASE WHEN note LIKE 'Lock cycle, class %' THEN note END,
            'reason',CASE WHEN SQLSTATE='40001' AND note LIKE 'Reason code:%' THEN note END,'replies',replies);
    END $test$;
    CREATE FUNCTION pg_temp.dim_lock(n text, vals jsonb, mode text DEFAULT 'exclusive')
    RETURNS boolean LANGUAGE plpgsql AS $test$
    DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
    BEGIN
        CALL a_call_data_lock(ctx,res,jsonb_build_array(jsonb_build_object('type_id',pg_temp.tid(n),'values',vals,'mode',mode)));
        IF res.failed THEN RAISE EXCEPTION 'Data lock refused: %',res.msg; END IF;
        RETURN true;
    END $test$;`;

export const attempt=(calls,options={})=>`pg_temp.try_calls(${k.json([calls].flat())},${k.json(options)})`;
export const failed=v=>!!JSON.parse(v).state;
export function pass(value){
    const r=typeof value==='string'?JSON.parse(value):value;
    assert(!r.state,JSON.stringify(r));
    return r;
}
export function rejected(r,re,states=['P0001']){
    assert(states.includes(r.state),JSON.stringify(r));
    assert.match(r.message,re);
}
export async function prepare(...clients){
    for(const c of clients)await c.query(helpers);
}

// Both sessions use the regular configured handler. Permit different directions
// in the two calls without writing shared flag rows during the experiment.
export function localFlags(e) {
    e.sql(`CREATE OR REPLACE FUNCTION fixture_flag(option_name text) RETURNS jsonb LANGUAGE sql AS $t$
        SELECT coalesce(nullif(current_setting('probe.options',true),'')::jsonb->option_name,
                       (SELECT value FROM fixture_flags WHERE key=option_name))
    $t$;`);
}

export async function pair(clients,out,name,left,right,expected,opts={}){
    const {observe,commitA=true,commitB=true,flagsA,flagsB,inside,category='clashes',...more}=opts;
    const probe=inside?midOperation:k.pairProbe;
    const p=await probe(clients,attempt(left,flagsA),attempt(right,flagsB),{
        commitA,commitB,rollbackB:failed,...more});
    const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
    out.add(category,{name,expected,inside,left,right,flagsA,flagsB,...p});
    console.log(name,commitA?'COMMIT':'ROLLBACK',p.result,l.state||'OK',r.state||'OK',p.seen?.kind,p.seen?.id);
    if(!observe && expected)assert.equal(p.result,expected,name);
    if(commitA)pass(l);
    return [l,r,p];
}

// One observation session holds a separate session lock. Only A can visit
// the gate. B never takes or requests that lock. Observe both edges.
export async function gateTrigger(c,relation,event,timing='BEFORE',when='true') {
    assert(/^[a-z_$]+$/.test(relation) && /^(INSERT|DELETE|UPDATE)$/.test(event));
    assert(['BEFORE','AFTER'].includes(timing));
    await c.query(`CREATE OR REPLACE FUNCTION probe_pause() RETURNS trigger LANGUAGE plpgsql AS $t$
        BEGIN
            IF current_setting('probe.pause',true)='yes' THEN
                PERFORM pg_advisory_xact_lock(hashtext(current_schema()||':probe-pause'),0);
            END IF;
            RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
        END $t$;
        CREATE TRIGGER probe_pause_${event} ${timing} ${event} ON ${relation}
            FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION probe_pause();`);
}

export async function waitEdge(o,pids,from,to,finished,samples,ms=12500){
    const until=Date.now()+ms,query=k.watch(pids);
    while(Date.now()<until && !finished()){
        const s=JSON.parse(await o.query(query));
        samples.push(s);
        const edge=k.edge(s,from,to);
        if(edge)return edge;
        if(!finished())await delay(4);
    }
    assert(finished(),'No edge or result for '+from+', '+to);
}

export async function midOperation([a,b,o],left,right,{commitA,commitB,rollbackB,isolation}){
    const pids=[a.pid,b.pid,o.pid];
    const samples=[];
    const gate="hashtext(current_schema()||':probe-pause'),0";
    const unlock=async()=>assert.equal(await o.query(`SELECT pg_advisory_unlock(${gate});`),'t');
    let doneA=false,doneB=false,taskA,taskB,commenced=false;
    await o.query(`SELECT pg_advisory_lock(${gate});`);
    let held=true;
    try {
        const entry=await k.startTx(a,isolation);
        commenced=true;
        await a.query("SET LOCAL probe.pause='yes';");
        taskA=k.operation(a,left).finally(()=>{doneA=true});
        taskA.catch(()=>{});
        const atGate=await waitEdge(o,pids,a.pid,o.pid,()=>doneA,samples);
        if(!atGate)throw Error('A did not reach the gate '+JSON.stringify(await taskA).slice(0,500));
        taskB=(async()=>{
            const entry=await k.startTx(b,isolation);
            const r=await k.operation(b,right);
            const commit=commitB && !rollbackB(r.value);
            return {entry,...r,...await k.release(b,commit),commit};
        })().finally(()=>{doneB=true});
        taskB.catch(()=>{});
        const seen=await waitEdge(o,pids,b.pid,a.pid,()=>doneB,samples);
        const opened=Number(await o.query(`SELECT ${k.stamp};`));
        await unlock();held=false;
        const first=await taskA;
        const commit=commitA && !failed(first.value);
        const A={entry,...first,...await k.release(a,commit),commit};
        commenced=false;
        const B=await taskB;
        assert(A.start<=atGate.since && atGate.since<=B.entry && B.start<opened && opened<=A.end);
        assert(!samples.some(x=>k.edge(x,b.pid,o.pid)));
        if(!seen)assert(B.done<=opened,'B completed only after A continued');
        else assert(seen.since>=B.start && seen.since<=opened && B.end>=opened);
        return {pids,atGate,seen,opened,A,B,samples,result:seen?'W':'P',schema:a.schema};
    }finally{
        if(held)await unlock().catch(()=>{});
        if(commenced){
            await Promise.allSettled([taskA]);
            await a.query('ROLLBACK;').catch(()=>{});
        }
        await Promise.allSettled([taskB]);
    }
}
