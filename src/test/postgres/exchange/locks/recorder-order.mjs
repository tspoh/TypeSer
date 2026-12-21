import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,failed,gateTrigger,midOperation,pass,prepare} from './attempt.mjs';
import {document,docType,docFields,stock,balance,there,all,checkRemovalItems} from '../sets.mjs';

// Local delete and incoming packet have different D and R(D) identities.
// Both change the same article. The incoming D also has the local code,
// which is legitimate in load mode. The two locks must be taken in one order.
export async function recorderOrder(t,out,{observe,quick}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await gateTrigger(o,'a_exchange_scope','INSERT','BEFORE','NEW.depth=1');
        let i=0;
        for(const inverse of (quick?[false]:[false,true]))for(const commitA of (quick?[true]:[false,true])){
            const tag='ACT'+ ++i;
            const d1=document(a,tag+'orig');
            a.sets(stock,d1,[balance(d1,11,tag)]);
            assert.equal(b.import(a.export()).applied,2);
            assert.equal(a.import(b.export()).removed,2);
            const rev=Number(a.sql(`SELECT version$ FROM test_document WHERE ref$=${k.lit(d1)};`));
            assert.equal(a.write(docType,{...docFields(tag,'left',d1),'-16':rev}),d1);
            const d2=document(b,tag,'right');
            b.sets(stock,d2,[balance(d2,29,tag)]);
            assert.notEqual(d1,there(a,d2));
            const wire=b.export();
            assert.equal(JSON.parse(wire).items.length,2);
            const del=`pg_temp.delete_obj('test_document',${k.lit(d1)})`,imp=k.receive(a,wire);
            const p=await midOperation(clients,attempt(inverse?imp:del),attempt(inverse?del:imp),{
                commitA,commitB:true,rollbackB:failed});
            const l=JSON.parse(p.A.value),r=JSON.parse(p.B.value);
            out.add('recorder-order',{name:tag,d1,d2,wire,inverse,commitA,expected:'W',inside:true,...p});
            console.log(tag,inverse,commitA,p.result,l.state||'OK',r.state||'OK',l.cycle??'',r.cycle??'');
            const removed=inverse?p.B.commit:p.A.commit;
            const accepted=inverse?p.A.commit:p.B.commit;
            if(!observe){
                pass(l);pass(r);
                assert.equal(p.result,'W');
                assert.equal(removed,inverse||commitA);
                assert.equal(accepted,!inverse||commitA);
            }
            const incoming=accepted?JSON.parse((inverse?l:r).replies[0]):a.import(wire);
            assert.equal(incoming.applied,2);
            const sending=a.export();
            const items=JSON.parse(sending).items;
            const count=removed?1+all.length:1;
            if(removed)checkRemovalItems(items,d1);
            else assert.deepEqual(items.map(i=>[i.type,i.ref]),[[docType,d1]]);
            assert.equal(items.length,count);
            const reply=b.import(sending);
            assert.deepEqual([reply.applied,reply.deleted,reply.removed],[removed?all.length:1,Number(removed),2]);
            const ack=a.import(b.export());
            assert.equal(ack.removed,count);
            for(const e of [a,b])e.check(`NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)
                AND NOT EXISTS(SELECT FROM a_exchange_work) AND NOT EXISTS(SELECT FROM test_document$chngr)
                ${all.map(type=>`AND NOT EXISTS(SELECT FROM ${type}$chngr)`).join(' ')}
                AND (SELECT count(*)=${removed?1:2} AND bool_and(n.code_text=d.code$) FROM test_document d
                    JOIN a_object_number n ON n.object_ref=d.ref$ WHERE d.code$=${k.lit(tag)})`);
            const snapshot=e=>JSON.parse(e.sql(`SELECT jsonb_build_object(
                'rows',(SELECT jsonb_agg(jsonb_build_array(d.note$,r.value$::integer) ORDER BY d.note$)
                    FROM test_stock r JOIN test_document d ON d.ref$=r.recorder$ WHERE article$=${k.lit(tag)}),
                'total',(SELECT sum(value$)::integer FROM test_stock$balance WHERE period$='3999-11-01' AND article$=${k.lit(tag)}));`));
            const actual=snapshot(a);
            assert.deepEqual(actual,snapshot(b));
            assert.deepEqual(actual,{rows:[...removed?[]:[['left',11]],['right',29]],total:removed?29:40});
            out.add('recorder-final',{tag,commitA,inverse,removed,accepted,incoming,items,reply,ack,actual});
        }
    }));
}
