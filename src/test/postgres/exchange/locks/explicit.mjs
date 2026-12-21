import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {pass,prepare,gateTrigger,pair} from './attempt.mjs';
import {partner,convert} from '../checks.mjs';

// The public data-lock API takes multiple types in one call. A packet
// already owns every known write lock when its first INSERT is reached.
const adapter=`CREATE FUNCTION pg_temp.reserve(items jsonb) RETURNS boolean LANGUAGE plpgsql AS $test$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
BEGIN
    CALL a_call_data_lock(ctx,res,items);
    IF res.failed THEN RAISE EXCEPTION 'Data lock refused: %',res.msg; END IF;
    RETURN true;
END $test$;`;
export async function explicit(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        for(const db of [u,v])await db.query(adapter);
        for(const table of ['test_partner','test_rates'])await gateTrigger(o,table,'INSERT');
        const ids=JSON.parse(await o.query(`SELECT jsonb_object_agg(type_name,id) FROM a_type_map
            WHERE type_name IN ('test_rates','test_partner');`));
        let i=0;
        for(const inverse of [false,true])for(const commitA of (quick?[true]:[true,false])){
            for(const filter of ['partial','wide','different','batch']){
                const tag='E'+ ++i, key={1:tag,2:'K'};
                // The empty replacement still locks every old dimension.
                const clear=!commitA;
                const row={...key,3:i};
                if(clear){
                    b.rows('test_rates',[row]);
                    assert.equal(a.import(b.export()).applied,1);
                    assert.equal(b.import(a.export()).removed,1);
                }
                const id=convert(a,'test_partner',partner(b,tag));
                b.rows('test_rates',clear?[key]:[row],clear?'delete':'write');
                const wire=b.export(), items=JSON.parse(wire).items;
                assert.equal(items.length,2);
                assert.equal(items.find(v=>v.type==='test_rates').rows.length,Number(!clear));
                const regs={type_id:ids.test_rates,mode:filter==='partial'?'shared':'exclusive',
                    values:filter==='partial'?{1:tag}:filter==='wide'?{}:filter==='different'?{1:tag,2:'Other'}:key};
                const requests=[regs];
                if(filter==='batch')requests.push({type_id:ids.test_partner,mode:'exclusive',values:{'-1':id}});
                if(inverse)requests.reverse();
                const imp=k.receive(a,wire), lock=`pg_temp.reserve(${k.json(requests)})`;
                const [left,right,p]=await pair(clients,out,'locks.'+tag,...(inverse?[lock,imp]:[imp,lock]),
                    filter==='different'?'P':'W',{observe,commitA,inside:!inverse,category:'request'});
                assert.equal(pass(inverse?left:right).replies[0],'true');
                assert.equal(JSON.parse(pass(inverse?right:left).replies[0]).applied,2);
                if(!observe && filter==='wide')assert.equal(p.seen.kind,'relation');
                const count=()=>o.query(`SELECT (SELECT count(*) FROM test_partner WHERE ref$=${k.lit(id)}),
                    (SELECT count(*) FROM test_rates WHERE org$=${k.lit(tag)} AND value$=${i});`);
                const intermediate=await count();
                assert.equal(intermediate,!inverse&&!commitA?'0|1':'1|'+Number(!clear));
                if(!inverse&&!commitA)assert.equal(a.import(wire).applied,2);
                const final=await count();
                assert.equal(final,'1|'+Number(!clear));
                const ack=b.import(a.export());
                assert.equal(ack.removed,2);
                for(const e of [a,b])e.check('NOT EXISTS(SELECT FROM test_partner$chngr) AND NOT EXISTS(SELECT FROM test_rates$chngr) AND NOT EXISTS(SELECT FROM a_exchange_context)');
                out.add('request-state',{tag,filter,inverse,commitA,clear,requests,intermediate,final,ack});
            }
        }
    }));
}
