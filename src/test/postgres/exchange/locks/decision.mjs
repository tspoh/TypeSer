import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,failed,pass,prepare,gateTrigger,midOperation} from './attempt.mjs';

const table='test_partner';
function status(e){
    return {
        state:e.state(),
        queue:k.ck.queue(e,table),
        x:JSON.parse(e.sql("SELECT json_build_array(description$,version$) FROM test_partner WHERE code$='X01';")),
        calls:e.sql('SELECT count(*) FROM fixture_events;'),
        contexts:e.sql('SELECT count(*) FROM a_exchange_context;')
    };
}

// A previously empty sender slot. Stop after the receive decision and
// before applying X. In particular a final re-read must NEVER adopt an
// unrelated new id as the registration to consume.
export async function decision(t,out,{observe}){
    await k.activeClients(t,async({a,b,ids,sub,msg})=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await gateTrigger(o,'a_exchange_work','UPDATE','BEFORE',
            "NEW.outcome='applied' AND OLD.outcome IS NULL AND NEW.decision IS NULL");
        await v.query(`CREATE FUNCTION pg_temp.publish_intent() RETURNS uuid LANGUAGE plpgsql AS $test$
            BEGIN
                IF NOT ${k.record(a,ids.X01)} THEN RAISE EXCEPTION 'Expected a registration'; END IF;
                RETURN (SELECT change_id$ FROM test_partner$chngr WHERE ref$=${k.lit(ids.X01)});
            END $test$;`);
        let wire=msg;
        for(const commitB of [false,true]){
            const original=status(a);
            assert.deepEqual(original.queue,[]);
            const p=await midOperation(clients,attempt(k.receive(a,wire)),attempt('pg_temp.publish_intent()'),
                {commitA:true,commitB,rollbackB:failed});
            const after=status(a),r=JSON.parse(p.A.value);
            const [id]=pass(p.B.value).replies;
            assert.match(id,/^[0-9a-f-]{36}$/);
            const lost=commitB&&!after.queue.some(row=>row.change_id$===id);
            out.add('decisions',{commitB,original,after,id,lost,...p});
            console.log('New intent during decision',p.result,commitB,p.A.commit,r.state??'ok',lost);
            assert.equal(p.B.commit,commitB);
            assert.equal(after.contexts,'0');
            if(!observe){
                assert.equal(p.result,'P');
                assert(!lost);
                if(commitB){
                    assert(!p.A.commit);
                    assert.equal(r.state,'40001');
                    assert.match(r.message,/registration|decision/i);
                    assert.deepEqual({...after,queue:[]},original);
                    assert.equal(after.queue.length,1);
                    assert.equal(after.queue[0].message_no$,null);
                }
            }
            if(!p.A.commit){
                // Explicit new transaction. The now earlier registration is
                // subject to the normal 'accept' rule on this receiver.
                const repeat=a.import(wire);
                assert.equal(repeat.applied,1);
                out.add('decision-retry',{id,repeat,state:status(a)});
            }else assert.equal(JSON.parse(pass(r).replies[0]).applied,1);
            assert.deepEqual(k.ck.queue(a,table),[]);
            assert.equal(status(a).x[0],JSON.parse(wire).items[0].data.description$);
            assert.equal(b.import(a.export()).removed,1);
            if(!commitB){
                b.value(k.write(sub.X01,'X01','second'));
                wire=b.export();
            }
        }
    }));
}
