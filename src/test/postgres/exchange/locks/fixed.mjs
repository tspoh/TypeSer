import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import {attempt,pass,prepare,pair,gateTrigger,rejected} from './attempt.mjs';
import {controlModel,standalone,localTypes} from './controls.mjs';
import {predicates} from './isolation.mjs';
import {numberingModel} from './number-model.mjs';
import {dayCall,slices} from './periodic.mjs';
import {change} from './replacement.mjs';
import {queue,partner,secondUser,fields,exportSQL,convert} from '../checks.mjs';

const levels=['repeatable read','serializable','mixed'];
const table='test_partner';
const put=(n,f)=>`pg_temp.write_obj(${k.lit(n)},${k.json(f)})`;
const del=(n,id)=>`pg_temp.delete_obj(${k.lit(n)},${k.lit(id)})`;
const remove=(org,key)=>`pg_temp.group_rows('test_rates',${k.json([{1:org,2:key}])},'delete')`;
const tx=async(c,level,calls,commit,observer)=>{
    const entry=await k.startTx(c,level);
    const r=await k.operation(c,attempt(calls));
    const result=JSON.parse(r.value);
    const locks=observer?await predicates(observer,c.pid):undefined;
    return {entry,...r,result,locks,...await k.release(c,commit&&!result.state)};
};

// B takes a real data snapshot before A even starts. A commits, so waiting
// on an advisory lock cannot help B see the change. Check the failed attempt,
// then issue an explicit application call in a fresh transaction.
async function experiment(clients,out,observe,level,name,left,right,independent=false,denied=false){
    const [a,b,o]=clients;
    const reader=level==='mixed'?'serializable':level;
    const writer=level==='mixed'?'read committed':level;
    const entry=await k.startTx(b,reader);
    const snap=await b.query('SELECT pg_current_snapshot()::text FROM a_type_map LIMIT 1;');
    const diagnostic=async()=>Number(await o.query('SELECT count(*) FROM fixture_events;'));
    const startEvents=await diagnostic();
    const A=await tx(a,writer,left,true,independent&&level==='serializable'?o:null);
    const eventsAfterA=await diagnostic();
    pass(A.result);
    const before=await k.fingerprint(o);
    const r=await k.operation(b,attempt(right));
    const result=JSON.parse(r.value);
    const commit=!result.state&&independent;
    const B={entry,snap,...r,result,...await k.release(b,commit),commit};
    const after=await k.fingerprint(o);
    const observed=await diagnostic();
    const ssi=level==='serializable' && result.state==='40001' && /read.write dependencies among transactions/.test(result.message);
    const row={name,level,reader,writer,ssi,independent,denied,left,right,A,B,before,after,startEvents,eventsAfterA,observed};
    if(!commit)assert.equal(eventsAfterA,observed);
    if(!commit){
        assert.equal(after,before);
        row.fresh=await tx(b,reader,right,true);
    }
    out.add('fixed',row);
    console.log(level,name,independent?'independent':'conflict',result.state??'OK',row.fresh?.result.state??'OK');
    assert(A.entry>=B.entry && A.done<B.start);
    if(!observe) {
        if(independent && !ssi)pass(result);
        else assert.equal(result.state,'40001',JSON.stringify(result));
    }
    const final=commit?result:row.fresh.result;
    if(denied)rejected(final,denied);else pass(final);
    return [A.result.replies[0],final.replies[0],row];
}

async function numbers(clients,out,observe,level,tag){
    const [a,,o]=clients;
    const probe=(name,...args)=>experiment(clients,out,observe,level,'number.'+tag+'.'+name,...args);
    const year=2033+Number(tag.at(-1));
    const doc=(kind,m,code=0)=>put('probe_'+kind,{'-4':year+'-0'+m+'-01T10:00:00.000Z','-3':code});
    const number=async id=>Number(await o.query(`SELECT code_num::int FROM a_object_number WHERE object_ref=${k.lit(id)};`));
    const [first,second]=await probe('first',doc('left',1),doc('right',1));
    assert.deepEqual([await number(first),await number(second)],[1,2]);
    const [,,same]=await probe('next',doc('right',2,7),doc('left',2));
    assert.equal(await number(same.fresh.result.replies[0]),8);
    const top=await a.query(`SELECT ${doc('left',3,7)};`);
    const [,released]=await probe('last',del('probe_left',top),doc('right',3));
    assert.equal(await number(released),1);
    const [left,right]=await probe('months',doc('left',4),doc('right',5),true);
    assert.deepEqual([await number(left),await number(right)],[1,1]);
    const manual=key=>put('manual_item',fields(tag+key));
    await probe('explicit',manual('one'),manual('two'),true);
    await probe('collision',manual('taken'),manual('taken '),false,/already in use/);
    const x=await a.query(`SELECT ${manual('x')};`),y=await a.query(`SELECT ${manual('y')};`);
    await probe('unchanged',k.write(x,tag+'x','A','manual_item'),k.write(y,tag+'y','B','manual_item'),true);
    assert.equal(await o.query(`SELECT count(*) FROM manual_item WHERE ref$ IN (${k.lit(x)},${k.lit(y)}) AND version$=1;`),'2');
    const org='slices'+tag;
    await probe('slice',dayCall(12,23,org),dayCall(4,34,org));
    const sample=await slices(o,false);
    assert.equal(sample.test_calendar.rows.filter(x=>x.org$===org).length,2);
    await probe('separate',dayCall(9,31,org+'A'),dayCall(10,25,org+'B'),true);
    await slices(o,false);
}


async function grantFixtures(e,clients){
    const login=secondUser(e);
    assert.equal(login,'2@localhost');
    for(const c of clients)await c.query(`CREATE FUNCTION pg_temp.rights(disable boolean) RETURNS boolean LANGUAGE plpgsql AS $t$
        DECLARE ctx a_ctx:=pg_temp.lab_ctx();
        BEGIN
            CALL a_exchange_suspend(ctx,${e.p},${e.remote},${k.lit(e.cycle)},'2@localhost','record',disable);
            RETURN true;
        END $t$;
        CREATE FUNCTION pg_temp.for_actor(obj uuid) RETURNS boolean LANGUAGE plpgsql AS $t$
        DECLARE ctx a_ctx:=pg_temp.lab_ctx('2@localhost');
        BEGIN
            CALL a_exchange_record_changes(ctx,${e.p},ARRAY[${e.remote}]::uuid[],'test_partner',
                jsonb_build_array(jsonb_build_object('ref',obj)));
            RETURN true;
        END $t$;`);
}

async function permissionRace(clients,out,observe,ref){
    const [a,,o]=clients;
    const revoke='pg_temp.rights(true)';
    const register=`pg_temp.for_actor(${k.lit(ref)})`;
    await gateTrigger(o,'a_exchange_suspension','INSERT');
    await gateTrigger(o,'test_partner$chngr','INSERT');
    for(const first of [true,false])for(const commitA of [true,false]){
        const [l,r]=await pair(clients,out,'rights.'+first,...(first?[revoke,register]:[register,revoke]),'W',
            {observe,commitA,inside:true,category:'rights'});
        pass(l);
        if(first&&commitA)rejected(r,/exchange_access_denied/);else pass(r);
        if(!first||commitA)assert.equal(await a.query('SELECT pg_temp.rights(false);'),'t');
    }
    for(const level of levels){
        await experiment(clients,out,observe,level,'rights.'+level,revoke,register,false,/exchange_access_denied/);
        assert.equal(await a.query('SELECT pg_temp.rights(false);'),'t');
    }
}

async function exchange(clients,peer,out,observe,level,tag){
    const [a,,o]=clients;
    const e=a.e;
    const probe=(name,...args)=>experiment(clients,out,observe,level,'exchange.'+tag+'.'+name,...args);
    const send=()=>k.send(e);
    const name=tag+'new';
    const [x,onWire]=await probe('first-issue',k.write(null,name,name),send());
    assert.equal(JSON.parse(onWire).items.filter(i=>i.ref===x).length,1);
    assert.equal(peer.import(onWire).applied,1);
    const answer=peer.export();
    await probe('after-ack',k.receive(e,answer),k.record(e,x));
    assert.equal(queue(e,table)[0].message_no$,null);
    const current=e.export();
    assert.equal(peer.import(current).applied,1);
    const older=peer.export();
    await probe('old-ack',k.write(x,name,'newer'),k.receive(e,older));
    assert.equal(queue(e,table)[0].message_no$,null);
    assert.equal(peer.import(e.export()).applied,1);
    assert.equal(e.import(peer.export()).removed,1);
    const [,deleted]=await probe('gone',del(table,x),send());
    assert.equal(JSON.parse(deleted).items[0].kind,'deletion');
    assert.equal(peer.import(deleted).deleted,1);
    assert.equal(e.import(peer.export()).removed,1);
    await probe('separate',k.write(null,tag+'1','Z'),k.write(null,tag+'2','Y'),true);
    assert.equal(peer.import(e.export()).applied,2);
    assert.equal(e.import(peer.export()).removed,2);
    const dest=tag+'other';
    e.grant(dest);
    const [node,local]=await probe('new-recipient',put(e.plan,{'-3':dest}),k.write(null,tag+'3','added'));
    const rows=queue(e,table);
    assert.deepEqual(rows.map(r=>r.node_ref$).sort(),[node,e.address].sort());
    assert(rows.every(r=>r.ref$===local));
    await probe('lost-recipient',del(e.plan,node),k.write(null,tag+'4','removed'));
    assert.deepEqual(queue(e,table).map(r=>r.node_ref$),[e.address,e.address]);
    assert.equal(peer.import(e.export()).applied,2);
    assert.equal(e.import(peer.export()).removed,2);
    // This configuration explicitly keeps a local registration.
    e.flag('receive',{test_rates:{pending:{action:'ignore'},free:{action:'accept'}}});
    for(const kind of ['insert','delete','replace','aba']){
        const org=tag+kind;
        const initial=['delete','replace'].includes(kind);
        if(initial){
            await a.query(`SELECT ${change(org,'X',7)};`);
            assert.equal(peer.import(e.export()).applied,1);
            assert.equal(e.import(peer.export()).removed,1);
        }
        peer.rows('test_rates',[{1:org,2:'Z',3:13}]);
        const incoming=peer.export();
        const left={insert:change(org,'X',5),delete:remove(org,'X'),replace:change(org,'X',8),
            aba:[change(org,'X',42),remove(org,'X')]}[kind];
        const [,reply]=await probe('group.'+kind,left,k.receive(e,incoming));
        assert.equal(JSON.parse(reply).ignore,1);
        const state=await o.query(`SELECT coalesce(jsonb_agg(value$::int),'[]') FROM test_rates WHERE org$=${k.lit(org)};`);
        assert.deepEqual(JSON.parse(state),{insert:[5],delete:[],replace:[8],aba:[]}[kind]);
        assert.equal(peer.import(e.export()).applied,1);
        assert.equal(e.import(peer.export()).removed,1);
        assert.equal(queue(e,'test_rates').length,0);
    }
    e.resetFlags('receive');
}

async function run(clients,out,observe,peer){
    const [a,b,o]=clients;
    const e=a.e;
    await localTypes(...clients);
    await prepare(a,b);
    for(const [i,level] of levels.entries()){
        const tag=(peer?'A':'P')+i;
        await numbers(clients,out,observe,level,tag);
        if(peer){
            assert.equal(peer.import(e.export()).applied,3);
            assert.equal(e.import(peer.export()).removed,3);
            await exchange(clients,peer,out,observe,level,tag);
        }
        assert.equal(await o.query('SELECT count(*) FROM a_exchange_context;'),'0');
    }
    if(peer){
        const ref=partner(e,'rights');
        await grantFixtures(e,[a,b]);
        await permissionRace(clients,out,observe,ref);
        assert.equal(peer.import(e.export()).applied,1);
        assert.equal(e.import(peer.export()).removed,1);
        assert.deepEqual(queue(e,table),[]);
    }
}
export async function fixed(t,out,{observe,quick}){
    const model=(plans,remote=false)=>controlModel(plans,false,remote,{transform:numberingModel});
    if(!quick)await standalone(t,await model(false),false,e=>k.withClients(e,3,(...c)=>run(c,out,observe)));
    await k.lab.pair(t,(e,b)=>k.withClients(e,3,(...c)=>run(c,out,observe,b)),{
        left:{model:await model(true)},right:{model:await model(true,true)}});
}


// Revocation changes a suspension entry without changing the channel or
// incrementing a node version. A row lock on either is insufficient.
export async function revoked(t,out,{observe}){
    await k.lab.pair(t,(e,peer)=>k.withClients(e,3,async(a,b,o)=>{
        const login=secondUser(e);
        await prepare(a,b);
        await a.query(`CREATE FUNCTION pg_temp.suspend_for_test(cap text,disabled boolean)
            RETURNS boolean LANGUAGE plpgsql AS $f$
            DECLARE ctx a_ctx:=pg_temp.lab_ctx();
            BEGIN
                CALL a_exchange_suspend(ctx,${e.p},${e.remote},${k.lit(e.cycle)},${k.lit(login)},cap,disabled);
                RETURN true;
            END $f$;`);
        await b.query(`CREATE FUNCTION pg_temp.accept_for_test(body text)
            RETURNS jsonb LANGUAGE plpgsql AS $f$
            DECLARE ctx a_ctx:=pg_temp.lab_ctx(${k.lit(login)}); res a_result:=(false,'{}',false)::a_result; reply jsonb; session jsonb; peer uuid;
            BEGIN
                CALL a_exchange_read_message(ctx,${e.p},body,session,NULL,true);
                peer:=(session->>'sender')::uuid;
                IF (session->>'ack')::bigint>0 THEN
                    CALL a_exchange_delete_change_records(ctx,${e.p},ARRAY[peer],NULL,NULL,(session->>'ack')::bigint);
                END IF;
                CALL a_exchange_apply_items(ctx,res,${e.p},peer,body::jsonb->'items',reply);
                CALL a_exchange_end_read(${e.p},peer,(session->>'number')::bigint);
                IF res.failed THEN RAISE EXCEPTION 'Refused: %',res.msg; END IF;
                RETURN reply;
            END $f$;`);
        const check=async(name,cap,cmd)=>{
            const set=disabled=>`pg_temp.suspend_for_test(${k.lit(cap)},${disabled})`;
            for(const level of levels){
                await experiment([a,b,o],out,observe,level,name+'.'+level,set(true),cmd,false,/exchange_access_denied/);
                assert.equal(await a.query(`SELECT ${set(false)};`),'t');
            }
            return await b.query(`SELECT ${cmd};`);
        };
        const x=partner(e,'revocation');
        const issue=exportSQL(e,{login});
        const msg=await check('issue','export',issue);
        assert.equal(JSON.parse(msg).items[0].ref,x);
        const copy=await check('replay','export',issue);
        assert.equal(copy,msg);
        assert.equal(peer.import(msg).applied,1);
        const y=partner(peer,'receipt');
        const incoming=`pg_temp.accept_for_test(${k.lit(peer.export())})`;
        const reply=JSON.parse(await check('apply','import',incoming));
        assert.deepEqual([reply.applied,reply.removed],[1,1]);
        const next=partner(e,'acknowledge');
        assert.equal(peer.import(e.export()).applied,1);
        assert.equal(queue(e,table)[0].ref$,next);
        const ack=JSON.parse(await check('ack','ack',`pg_temp.accept_for_test(${k.lit(peer.export())})`));
        assert.equal(ack.removed,1);
        assert.deepEqual(queue(e,table),[]);
        assert.deepEqual(queue(peer,table),[]);
        assert.equal(await o.query(`SELECT count(*) FROM test_partner WHERE ref$=${k.lit(convert(e,table,y))};`),'1');
    }));
}
