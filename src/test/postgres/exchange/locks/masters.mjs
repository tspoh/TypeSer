import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {pair,pass,prepare,gateTrigger} from './attempt.mjs';
import {group} from './periodic.mjs';

const master='test_partner',register='test_sort';
function snapshot(e,tag){
    return JSON.parse(e.sql(`SELECT jsonb_build_array(
        (SELECT description$ FROM test_partner WHERE code$=${k.lit(tag)}),
        (SELECT jsonb_agg(value$::integer ORDER BY key_code$) FROM test_sort WHERE org$=${k.lit(tag)}),
        (SELECT count(*) FROM test_sort$chngr WHERE org$=${k.lit(tag)}),
        (SELECT count(*) FROM a_exchange_context),
        (SELECT count(*) FROM a_exchange_work));`));
}

// A concurrent master deletion reaches the whole group. Test both
// unconditional replacement and a configured decision to ignore a group
// that has a local registration. A load keeps such a registration.
export async function masters(t,out,{observe,filter}){
    await k.lab.pair(t,(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await gateTrigger(o,'a_exchange_work','INSERT','BEFORE',"NEW.tag='info_register_set'");
        await gateTrigger(o,master,'DELETE');
        await gateTrigger(o,register,'INSERT');
        let i=0;
        for(const keep of [true,false])for(const reverse of [false,true])
            for(const commitA of [true,false])for(const erase of [true,false]){
            const tag='M'+String(++i).padStart(2,'0');
            if(filter&&!filter.has(tag))continue;
            const peer=k.ck.partner(b,tag),id=k.ck.convert(a,master,peer);
            const row=(ref,v)=>({1:tag,2:ref,3:'K',4:v});
            b.rows(register,[row(peer,1)]);
            a.resetFlags('receive');
            assert.equal(a.import(b.export()).applied,2);
            assert.equal(b.import(a.export()).removed,2);
            if(!erase)assert.equal(b.value(k.write(peer,tag,'new')),peer);
            b.rows(register,[row(peer,2)]);
            const wire=b.export();
            if(keep)a.flag('receive',{test_sort:{pending:{action:'ignore'},free:{action:'accept'}}});
            const incoming=k.receive(a,wire);
            const local=erase?`pg_temp.delete_obj('test_partner',${k.lit(id)})`:group(register,row(id,3));
            const [l,r]=await pair(clients,out,tag,...(reverse?[local,incoming]:[incoming,local]),'W',
                {observe,commitA,inside:true,category:'master-race'});
            const reply=JSON.parse(pass(reverse?r:l).replies[0]);
            pass(reverse?l:r);
            const interim=snapshot(a,tag);
            const retry=!reverse&&!commitA?a.import(wire):null;
            const updates=!reverse||commitA;
            const absent=erase&&updates;
            const localCount=updates?1+Number(erase):0;
            const receivedLast=reverse?commitA:!commitA;
            const kept=receivedLast&&keep;
            assert.equal((retry??reply).ignore,Number(kept));
            const values=receivedLast&&!keep?[2]:absent?null:[updates?3:2];
            assert.deepEqual(interim.slice(2),[Number(updates),0,0]);
            const returning=a.export();
            assert.equal(JSON.parse(returning).items.length,localCount);
            const done=b.import(returning);
            assert.equal(done.removed,1+Number(!erase));
            const ack=a.import(b.export());
            assert.equal(ack.removed,localCount);
            const final=[snapshot(a,tag),snapshot(b,tag)];
            for(const [j,e] of [a,b].entries()){
                assert.deepEqual(final[j],[absent?null:erase?tag:'new',values,0,0,0]);
                if(values)e.check(`EXISTS(SELECT FROM test_sort WHERE org$=${k.lit(tag)}
                    AND partner$=${k.lit(j?peer:id)} AND value$=${values[0]})`);
                assert.deepEqual(k.ck.queue(e,master),[]);
                assert.deepEqual(k.ck.queue(e,register),[]);
            }
            out.add('master-end',{tag,keep,reverse,commitA,erase,interim,reply,retry,done,ack,final});
        }
    }));
}
