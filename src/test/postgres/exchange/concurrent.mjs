import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {session,lit} from './stand.mjs';
import {pair,third,another,lab,json} from './lab.mjs';
import {exportRequest,importRequest,runtime} from './runtime.mjs';
import {ok,refusal,accepted} from './boundary.mjs';
import {evidence,partner,fields,rowFor,hash,queue,secondUser,convert,exportSQL,manualSQL,pick} from './checks.mjs';
import {connected,blocked,contest,behind,orderedSQL,parallelSQL,pairGate} from './races.mjs';

const table='test_partner';
const send=(e,opts)=>lab+'SELECT '+exportSQL(e,opts)+';';
const receive=(e,body)=>lab+`SELECT pg_temp.import_message(${e.p},${lit(body)});`;
const change=(ref,text)=>lab+`SELECT pg_temp.write_obj('test_partner',${json(fields('X',text,ref))},true);`;
const contents=(wire,ref)=>JSON.parse(wire).items.find(i=>i.ref===ref)?.data?.description$;
const num=body=>JSON.parse(body).header.message_no;
const value=(e,x)=>e.value(`(SELECT description$ FROM test_partner WHERE ref$=${lit(x)})`);

export async function identifiers(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'X','v1');
        const request=exportRequest(a);
        const [one,two]=(await contest(a,'T16 shared export ID',request,request)).map(ok);
        assert.equal(one,two);
        assert.equal(num(one),1);
        assert.equal(a.state().sent,1);
        const [m2,m3]=(await contest(a,'T16 independent exports',exportRequest(a),exportRequest(a))).map(ok);
        assert.deepEqual([num(m2),num(m3)],[2,3]);
        assert.deepEqual(JSON.parse(m2).items,JSON.parse(one).items);
        const key=randomUUID();
        const {saved,reply}=await behind(a,'T16 rollback then same intent',c=>c.query(send(a,{request:key})),
            exportRequest(a,key),'ROLLBACK');
        assert.equal(num(saved),4);
        assert.equal(ok(reply),saved);
        assert.equal(a.export({request:key}),saved);
        const filtered={request:randomUUID(),filter:pick(table,x)};
        const user=secondUser(a);
        const [m5]=await orderedSQL(a,'T16 different actor after issue',send(a,filtered),send(a,{...filtered,login:user}),
            {error:/exchange_export_mismatch/});
        const unfiltered={request:randomUUID()};
        const [m6]=await orderedSQL(a,'T16 incompatible filter',send(a,unfiltered),
            send(a,{...filtered,request:unfiltered.request}),{error:/exchange_export_mismatch/});
        assert.deepEqual([num(m5),num(m6)],[5,6]);
        assert.equal(a.state().sent,6);
        assert.equal(b.import(m6).applied,1);
        const back=b.export();
        const [archive,receipt]=await contest(a,'T16 replay wins vs ACK',request,importRequest(back));
        assert.equal(ok(archive),one);
        assert.equal(accepted(receipt).removed,1);
        partner(a,'X','v2',x);
        const newId=randomUUID();
        const sent=a.export({request:newId});
        assert.equal(b.import(sent).applied,1);
        const [ack,released]=await contest(a,'T16 ACK wins vs replay',importRequest(b.export()),exportRequest(a,newId));
        assert.equal(accepted(ack).removed,1);
        refusal(released,'export_released');
        assert.deepEqual(queue(a,table),[]);
        assert.equal(a.state().sent,7);
        evidence(a,'T16 identity and archive sequence',{original:hash(one),rollback:hash(saved),latest:hash(sent),final:a.state()});
    });
}

export async function orderingWrites(t) {
    await pair(t,(a,b)=>third(a,async(route,remote)=>{
        const x=partner(a,'X','1'),y=convert(b,table,x);
        const [m1,ref]=await orderedSQL(a,'T16 export vs edit',send(a),change(x,'2'));
        assert.equal(ref,x);
        assert.equal(contents(m1,x),'1');
        assert.equal(value(a,x),'2');
        assert.equal(rowFor(a,x).message_no$,null);
        const [m2,s1]=await parallelSQL(a,'T16 same schema different nodes',send(a),send(route));
        assert.deepEqual([num(m2),num(s1)],[2,1]);
        assert.deepEqual([contents(m2,x),contents(s1,x)],['2','2']);
        assert.equal(remote.import(s1).applied,1);
        assert.equal(route.import(remote.export()).removed,1);
        assert.equal(b.import(m1).applied,1);
        const ack=b.export();
        // The current registration first appeared in message 2. Receipt 1
        // cannot remove it and must not take its queue key.
        assert.equal(rowFor(a,x).message_no$,2);
        const [,answer]=await parallelSQL(a,'T16 edit and older disjoint receipt',change(x,'3'),receive(a,ack));
        assert.equal(JSON.parse(answer).removed,0);
        assert.equal(rowFor(a,x).message_no$,null);
        assert.equal(value(a,x),'3');
        const [received,changed]=await orderedSQL(b,'T16 import before local edit',receive(b,m2),change(y,'local'));
        assert.equal(JSON.parse(received).applied,1);
        assert.equal(changed,y);
        assert.equal(rowFor(b,y).message_no$,null);
        assert.equal(value(b,y),'local');
        const c2=b.export();
        a.flag('receive',{[table]:{pending:{action:'ignore'}}});
        const [m3,conflict]=await contest(a,'T16 simultaneous send and receive',exportRequest(a),importRequest(c2));
        const next=ok(m3);
        assert.equal(contents(next,x),'3');
        assert.equal(JSON.parse(next).header.received_no,1);
        assert.equal(accepted(conflict).ignore,1);
        assert.equal(rowFor(a,x).message_no$,3);
        assert.equal(b.import(next).applied,1);
        const c3=b.export();
        const [acceptedAck,newEdit]=await orderedSQL(a,'T16 ACK before edit',receive(a,c3),change(x,'4'));
        assert.equal(JSON.parse(acceptedAck).removed,1);
        assert.equal(newEdit,x);
        assert.equal(rowFor(a,x).message_no$,null);
        const m4=a.export();
        const [,overridden]=await orderedSQL(b,'T16 local write before incoming accept',change(y,'prior'),receive(b,m4));
        assert.equal(JSON.parse(overridden).applied,1);
        assert.equal(value(b,y),'4');
        assert.equal(rowFor(b,y),undefined);
        assert.equal(a.import(b.export()).removed,1);
        assert.equal(remote.import(route.export()).applied,1);
        assert.equal(route.import(remote.export()).removed,1);
        assert.equal(value(remote,convert(remote,table,x)),'4');
        assert.deepEqual(queue(a,table),[]);
        evidence(a,'T16 serialized data, transit, replay and receipts',
            {sha:[m1,m2,next,m4].map(hash),state:a.state(),other:route.state()});
    }));
    for (const end of ['COMMIT','ROLLBACK']) await pair(t,async(a,b)=>{
        const x=partner(a,'X','numbered');
        assert.equal(b.import(a.export()).applied,1);
        const ack=b.export();
        assert.equal(rowFor(a,x).message_no$,1);
        const [,outcome]=await orderedSQL(a,'T16 edit before covering receipt',change(x,'new'),receive(a,ack),{end});
        assert.equal(JSON.parse(outcome).removed,end==='COMMIT'?0:1);
        if (end==='COMMIT') {
            assert.equal(rowFor(a,x).message_no$,null);
            assert.equal(contents(a.export(),x),'new');
        } else {
            assert.equal(rowFor(a,x),undefined);
            assert.equal(value(a,x),'numbered');
        }
    });
}

export async function opposite(a,b,m1,s1) {
    const replies=[];
    await connected(a,async(lockA,pa)=>connected(b,async(lockB,pb)=>{
        await lockA.query(pairGate(a));
        await lockB.query(pairGate(b));
        const observer=await session(a.t);
        const edges=[];
        try {
            await runtime(a,async(left,ca)=>runtime(b,async(right,cb)=>{
                const p1=Number(await ca.query('SELECT pg_backend_pid();'));
                const p2=Number(await cb.query('SELECT pg_backend_pid();'));
                const tasks=[left(importRequest(s1)),right(importRequest(m1))];
                tasks.forEach(p=>p.catch(()=>{}));
                try {
                    edges.push(await blocked(observer,p1,[pa]),await blocked(observer,p2,[pb]));
                } finally {
                    await Promise.all([lockA.query('COMMIT;'),lockB.query('COMMIT;')]);
                }
                replies.push(...(await Promise.all(tasks)).map(accepted));
            }));
            evidence(a,'T11 T16 simultaneous crossed files',{edges,replies});
        } finally {await observer.close();}
    }));
    return replies;
}

export async function writers(t) {
    for (const order of ['MAIN','SUB','both','send_back']) await pair(t,async(a,b)=>{
        a.flag('receive',{'*':{pending:{action:'ignore',send_back:order==='send_back'}}});
        const x=partner(a,'X','0'),y=partner(a,'Y','0'),z=partner(a,'Z','0');
        const local=ref=>convert(b,table,ref);
        const row=(org,n)=>({1:org,2:'K',3:n});
        const rates='test_rates';
        a.rows(rates,[row('G',1),row('H',1)]);
        assert.equal(b.import(a.export()).applied,5);
        assert.equal(a.import(b.export()).removed,5);
        partner(a,'X','10',x);
        partner(b,'X','20',local(x));
        a.remove(table,y);
        partner(b,'Y','20',local(y));
        partner(a,'Z','10',z);
        b.remove(table,local(z));
        a.rows(rates,[row('G')],'delete');
        a.rows(rates,[row('H',10)]);
        b.rows(rates,[row('G',20)]);
        b.rows(rates,[row('H')],'delete');
        const normal=partner(b,'Solo','uncontested');
        const m=a.export(),s=b.export();
        assert.equal(JSON.parse(m).items.length,5);
        assert.equal(JSON.parse(s).items.length,6);
        const prior=[...queue(a,table),...queue(a,rates)];
        assert.equal(prior.length,5);
        const current=()=>[...queue(a,table),...queue(a,rates)];
        let ack,sub;
        if (order==='both') [ack,sub]=await opposite(a,b,m,s);
        else if (order==='SUB') {
            sub=b.import(m); ack=a.import(s);
        } else {
            ack=a.import(s); sub=b.import(m);
        }
        assert.deepEqual([ack.applied,ack.ignore,ack.send_back],[1,5,order==='send_back'?5:0]);
        assert.equal(sub.deleted,1);
        assert.equal(sub.applied,4);
        assert.equal(value(a,convert(a,table,normal)),'uncontested');
        // A registration already exists. Ignore with SendBack keeps its
        // original number, including for deletions and empty groups.
        assert.deepEqual(current(),prior);
        const returned=a.export();
        assert.equal(JSON.parse(returned).items.length,5);
        const answer=b.import(returned);
        assert.deepEqual([answer.applied,answer.deleted_noop,answer.ignore],[4,1,0]);
        assert.equal(a.import(b.export()).removed,5);
        for (const e of [a,b]) {
            assert.deepEqual(queue(e,rates),[]);
            assert.deepEqual(queue(e,table),[]);
            e.check(`(SELECT count(*)=2 FROM test_partner WHERE code$ IN ('X','Z') AND description$='10')
                AND NOT EXISTS(SELECT FROM test_partner WHERE code$='Y')
                AND (SELECT count(*)=1 FROM test_rates) AND EXISTS(SELECT FROM test_rates WHERE org$='H' AND value$=10)`);
        }
        partner(b,'X','30',local(x));
        const ordinary=a.import(b.export());
        assert.equal(ordinary.applied,1);
        assert.equal(value(a,x),'30');
        assert.equal(b.import(a.export()).removed,1);
        for (const e of [a,b]) assert.deepEqual(queue(e,table),[]);
        evidence(a,'T11 T16 simultaneous changes, deletion and empty sets '+order,
            {ack,sub,answer,ordinary,first:[hash(m),hash(s)],stored:value(a,x)});
    });
}

export async function nodeVsRegistration(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'X');
        for (const before of [true,false]) {
            const node=another(a,before?'TEMPX':'TEMPY');
            const manual=lab+`DO $r$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); BEGIN
                ${manualSQL(node,{table,keys:[{ref:x}]})} END $r$;`;
            const remove=lab+`SELECT pg_temp.delete_obj(${node.p},${lit(node.address)});`;
            if (before) await orderedSQL(a,'T16 register before node removal',manual,remove);
            else await orderedSQL(a,'T16 local node removed before registration',remove,manual,{error:/exchange_unknown_node/});
            assert.deepEqual(queue(a,table).map(v=>v.node_ref$),[a.address]);
            a.check(`NOT EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(node.address)})`);
        }
        assert.equal(b.import(a.export()).applied,1);
    });
}
