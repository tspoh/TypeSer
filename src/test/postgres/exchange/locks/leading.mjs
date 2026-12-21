import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,failed,gateTrigger,midOperation,pass,prepare} from './attempt.mjs';
import {route,routes} from './topology.mjs';

const table='test_partner',register='test_sort';
async function leadSetup(a,b,u,kind,tag){
    // A full export can encounter an independent group before its leading reference.
    const values=JSON.parse(await u.query(`WITH proposed AS MATERIALIZED (
        SELECT (left(uuidv7()::text,32)||right(pg_temp.tid('test_partner'),4))::uuid AS id,
            ${k.lit(tag)}||i::text AS org FROM generate_series(1,96) i
    ), keys AS (
        SELECT id,org,a_exchange_data_key(pg_temp.tid('test_partner'),jsonb_build_object('-1',id)) master,
            a_exchange_data_key(pg_temp.tid('test_sort'),jsonb_build_object('1',org)) g FROM proposed)
        SELECT json_build_object('id',id,'org',org,'master',master::text,'group',g::text)
        FROM keys WHERE master>g LIMIT 1;`));
    assert(BigInt(values.master)>BigInt(values.group));
    const {id,org}=values;
    assert.equal(k.ck.partner(a,tag,tag,id),id);
    const row=ref=>({1:org,2:ref,3:'K',4:1});
    a.rows(register,[row(id)]);
    assert.equal(await u.query(`SELECT ${route(a,[a.address],[id])};`),'t');
    for(const type of [register,table])assert.equal(k.ck.queue(a,type).length,1);
    const wire=a.export();
    assert.equal(JSON.parse(wire).items.length,2);
    assert.equal(b.import(wire).applied,2);
    assert.equal(a.import(b.export()).removed,2);
    assert.equal(await u.query(`SELECT ${k.write(id,tag+'new','changed')};`),id);
    let packet;
    if(kind==='send'){
        a.rows(register,[{...row(id),4:2}]);
    }else{
        const peer=k.ck.convert(b,table,id);
        b.rows(register,[{1:org,2:peer,3:'K'}],'delete');
        const replacement=k.ck.partner(b,tag+'new',tag+'next');
        assert.notEqual(peer,replacement);
        packet=b.export();
        const items=JSON.parse(packet).items;
        assert.equal(items.length,2);
        assert.deepEqual(items.find(r=>r.kind==='info_register_set').rows,[]);
        values.replacement=k.ck.convert(a,table,replacement);
    }
    return {values,packet};
}
export async function leading(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await routes(u,v);
        await gateTrigger(o,'a_exchange_scope','INSERT','BEFORE','NEW.depth=1');
        await gateTrigger(o,'test_sort$chngr','UPDATE','BEFORE','NEW.message_no$ IS NOT NULL');
        let i=0;
        for(const kind of ['send','receive'])for(const inverse of (quick?[false]:[false,true]))for(const commitA of (quick?[true]:[false,true])){
            const tag='LEAD'+ ++i;
            const {values,packet}=await leadSetup(a,b,u,kind,tag);
            const {org,id}=values;
            const erase=`pg_temp.delete_obj('test_partner',${k.lit(id)})`;
            const op=kind==='send'?k.send(a):k.receive(a,packet);
            const left=attempt(inverse?op:erase),right=attempt(inverse?erase:op);
            const p=await midOperation(clients,left,right,{commitA,commitB:true,rollbackB:failed});
            const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
            out.add('leading-order',{name:tag,kind,values,packet,inverse,commitA,expected:'W',inside:true,...p});
            console.log(tag,kind,inverse,commitA,p.result,l.state||'OK',r.state||'OK',l.cycle??'',r.cycle??'');
            const deleted=inverse?p.B.commit:p.A.commit;
            const transferred=inverse?p.A.commit:p.B.commit;
            if(!observe){
                pass(l);pass(r);
                assert.equal(p.result,'W');
                assert.equal(deleted,inverse||commitA);
                assert.equal(transferred,!inverse||commitA);
            }
            const returns=[];
            if(kind==='receive'){
                const initial=transferred?JSON.parse((inverse?l:r).replies[0]):a.import(packet);
                assert.equal(initial.status,'accepted');
                returns.push({initial});
            }
            function push(raw,expect){
                const items=JSON.parse(raw).items;
                const reply=b.import(raw);
                assert.equal(reply.status,'accepted');
                const ack=a.import(b.export());
                returns.push({items,reply,ack});
                if(expect!==undefined)assert.equal(ack.removed,expect);
            }
            if(kind==='send'&&transferred)push((inverse?l:r).replies[0],inverse&&deleted?0:2);
            if(kind==='receive'||!transferred||inverse&&deleted)push(a.export(),kind==='send'?2:undefined);
            if(kind==='receive'&&!observe){
                const [{initial},{reply,ack}]=returns;
                    // The default receiver writes the incoming empty set even on
                    // top of a pending deletion. Load preserves its registration.
                    const affected=Number(inverse!==commitA);
                    assert.deepEqual([initial.applied,initial.ignore,reply.removed,reply.deleted,ack.removed],
                        [2,0,2,Number(deleted),1+affected]);
            }
            const inspect=e=>JSON.parse(e.sql(`SELECT jsonb_build_array(
             (SELECT coalesce(jsonb_agg(jsonb_build_array(code$,description$) ORDER BY description$ COLLATE "C"),'[]') FROM test_partner WHERE code$=${k.lit(tag+'new')}),
             (SELECT coalesce(jsonb_agg(value$::int),'[]') FROM test_sort WHERE org$=${k.lit(org)}));`));
            const rows=inspect(a);
            const expected=[];
            if(!deleted)expected.push([tag+'new','changed']);
            if(kind==='receive')expected.push([tag+'new',tag+'next']);
            expected.sort((x,y)=>x[1]<y[1]?-1:1);
                for(const actual of [rows,inspect(b)])assert.deepEqual(actual,[expected,deleted||kind==='receive'?[]:[2]]);
            for(const e of [a,b])e.check(`NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)
                AND NOT EXISTS(SELECT FROM a_exchange_work) AND NOT EXISTS(SELECT FROM test_sort$chngr)
                AND NOT EXISTS(SELECT FROM test_partner$chngr)
                AND NOT EXISTS(SELECT FROM test_partner t FULL JOIN (SELECT * FROM a_object_number
                    WHERE type_id=pg_temp.tid('test_partner')) n ON n.object_ref=t.ref$
                    WHERE coalesce(n.code_text,t.code$)=${k.lit(tag+'new')} AND n.code_text IS DISTINCT FROM t.code$)`);
            out.add('leading-state',{tag,kind,inverse,commitA,deleted,transferred,rows,returns});
        }
    }));
}
