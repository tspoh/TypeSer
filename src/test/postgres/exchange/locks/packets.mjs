import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {partner,convert,exportSQL,pick,queue,hash} from '../checks.mjs';
import * as k from './probe.mjs';
import {pair,prepare,pass,gateTrigger} from './attempt.mjs';

const table='test_partner';
const item=body=>JSON.parse(body).items;
const answer=value=>JSON.parse(pass(value).replies[0]);
const clear=e=>{
    assert.deepEqual(queue(e,table),[]);
    e.check('NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_work)');
};

async function archive(t,out,observe) {
    await k.lab.pair(t,async(a,b)=>k.withClients(a,3,async(...clients)=>{
        const [u,v]=clients;
        await prepare(u,v);
        let serial=0;
        for(const reverse of [false,true])for(const same of [true,false])for(const commitA of [true,false]){
            const tag='A'+ ++serial;
            const x=partner(a,tag+'x'),y=partner(a,tag+'y');
            const request=randomUUID();
            const options={request,filter:pick(table,x)};
            const first=a.export(options);
            const n=JSON.parse(first).header.message_no;
            assert.deepEqual(item(first).map(q=>q.ref),[x]);
            const replay=exportSQL(a,commitA?options:{request:null,retry:n});
            const ref=same?x:y;
            const write=k.write(ref,tag+(same?'x':'y'),'edited');
            const [left,right]=await pair(clients,out,'archive.'+tag,...(reverse?[write,replay]:[replay,write]),same?'W':'P',
                {observe,commitA,category:'archive'});
            assert.equal(pass(reverse?right:left).replies[0],first);
            assert.equal(pass(reverse?left:right).replies[0],ref);
            assert.equal(a.state().sent,n);
            assert.equal(a.export(options),first);
            const changed=!reverse||commitA;
            const rows=queue(a,table);
            const pending=rows.find(r=>r.ref$===x);
            assert.equal(pending.message_no$,changed&&same?null:n);
            assert.equal(pending.change_id$===item(first)[0].change_id,!(changed&&same));
            assert.equal(b.import(first).applied,1);
            assert.equal(a.import(b.export()).removed,Number(!(changed&&same)));
            const next=a.export();
            assert.equal(item(next).length,1+Number(changed&&same));
            assert.equal(b.import(next).applied,item(next).length);
            assert.equal(a.import(b.export()).removed,item(next).length);
            clear(a);clear(b);
            for(const e of [a,b]){
                const actual=e.sql(`SELECT description$ FROM test_partner WHERE ref$=${k.lit(convert(e,table,ref))};`);
                assert.equal(actual,changed?'edited':tag+(same?'x':'y'));
            }
            out.add('replayed',{tag,same,reverse,commitA,n,rows,digest:hash(first),state:a.state()});
        }
    }));
}

async function crossing(t,out,observe){
    await k.lab.pair(t,(a,b)=>k.lab.third(a,async(route,c)=>k.withClients(a,3,async(...clients)=>{
        const [u,v,o]=clients;
        await prepare(u,v);
        await gateTrigger(o,table,'INSERT');
        for(const commitA of [true,false])for(const reverse of [false,true]){
            const tag='B'+Number(commitA)+Number(reverse);
            const codes=[tag+'0',tag+'1'];
            const make=(e,flip)=>{
                const ids=[partner(e,tag+'X'),partner(e,tag+'Y')].sort();
                for(const [i,ref] of ids.entries()){
                    const code=codes[flip?1-i:i];
                    assert.equal(e.value(k.write(ref,code,e.side)),ref);
                }
                // The lexical UUID assignment is also the order required
                // on the wire. An unfiltered issue can reorder both lists.
                const wire=e.export({filter:pick(table,...ids)});
                assert.deepEqual(item(wire).map(v=>v.ref),ids);
                return wire;
            };
            const main=make(b,false),other=make(c,true);
            const order=wire=>item(wire).map(v=>v.data.code$);
            assert.deepEqual([order(main),order(other)],[codes,codes.toReversed()]);
            assert.equal(new Set([...item(main),...item(other)].map(v=>v.ref)).size,4);
            const l=k.receive(a,main),r=k.receive(route,other);
            const [left,right]=await pair(clients,out,'codes.'+tag,...(reverse?[r,l]:[l,r]),'W',
                {observe,commitA,inside:true,category:'crossing'});
            for(const current of [left,right])assert.equal(answer(current).applied,2);
            if(!commitA)assert.equal((reverse?route:a).import(reverse?other:main).applied,2);
            const transits=[];
            for(const [here,peer] of [[a,b],[route,c]]){
                const wire=here.export();
                const items=item(wire);
                assert.equal(items.length,2);
                const receipt=peer.import(wire);
                assert.deepEqual([receipt.applied,receipt.removed],[2,2]);
                assert.equal(here.import(peer.export()).removed,2);
                transits.push({id:here.address,items:items.map(i=>[i.ref,i.change_id]),receipt});
            }
            for(const e of [a,b,c]){
                const actual=JSON.parse(e.sql(`SELECT json_agg(json_build_array(code$,description$,n.code_text) ORDER BY code$,description$)
                    FROM test_partner p JOIN a_object_number n ON n.object_ref=p.ref$ WHERE code$ IN (${codes.map(k.lit)});`));
                assert.deepEqual(actual,codes.flatMap(code=>['BRANCH','SUB'].map(name=>[code,name,code])));
                clear(e);
            }
            out.add('transit',{tag,commitA,reverse,transits,origin:[main,other].map(hash),states:[a,route,b,c].map(e=>e.state())});
        }
    })));
}

export async function packets(t,out,{observe}){
    await archive(t,out,observe);
    await crossing(t,out,observe);
}
