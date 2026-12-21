import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {pair,third,json} from './lab.mjs';
import {runtime,importRequest} from './runtime.mjs';
import {accepted,refusal,modify,isolated,runOnce} from './boundary.mjs';
import {convert,partner,fields,rowFor,queue,unchanged,events,evidence,hash,readPhases,noRight,grantRight,pick} from './checks.mjs';

const table='test_partner';
const local=(e,x)=>convert(e,table,x);
const data=(e,x)=>e.value(`(SELECT description$ FROM test_partner WHERE ref$=${lit(x)})`);
const proof=e=>Number(e.value('(SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_witness)'));
const reversed=wire=>modify(wire,m=>m.items.reverse());
const counters=e=>queue(e,table,`node_ref$=${lit(e.address)}`).map(q=>q.message_no$)
    .sort((x,y)=>(x??100)-(y??100));
const nested=(e,ref,action,code)=>action==='save'?
    {action,table,fields:fields(code,code,ref),load:true}:
    {action,table,keys:[{ref}],plan:e.plan,node:e.address};

async function rejectAfterNested(b,body,owner,key,code,reason) {
    await isolated(b,'T05 T09 nested '+reason,async()=>{
        await runtime(b,async call=>{
            for (const packet of [body,reversed(body)]) for (const action of ['save','record','clear','catch_record']) {
                b.flag('on_write',{table,ref:owner,deny:true,nested:[nested(b,key,action,code)]});
                const result=await call(importRequest(packet));
                assert.equal(result.ok,0,reason+' '+action);
                refusal(result,'exchange_refused');
                b.resetFlags('on_write');
            }
        });
    });
}

export async function rollback(t) {
    await pair(t,(a,b)=>third(b,async(route,c)=>{
        const one=partner(b,'R1');
        assert.equal(a.import(b.export()).applied,1);
        const two=partner(b,'R2');
        b.export();
        const pending=partner(b,'R3');
        assert.deepEqual(counters(b),[1,2,null]);
        const src=[partner(a,'X'),partner(a,'Y')];
        const body=a.export();
        const msg=JSON.parse(body);
        assert.equal(msg.header.received_no,1);
        assert.equal(msg.items.length,2);
        // Fail on the second delivered item. UUID text order does not
        // identify it. The witness requires the first row and the ACK.
        const order=msg.items.map(item=>item.ref);
        assert.deepEqual(order.toSorted(),src.toSorted());
        const [x,y]=order.map(ref=>local(b,ref));
        const byRef=ref=>msg.items.find(v=>local(b,v.ref)===ref).data.code$;
        unchanged(b,'T09 header abort and CancelRead before first item',()=>{
            readPhases(b,body,{before:"RAISE EXCEPTION 'failure_after_header';",error:/failure_after_header/});
            readPhases(b,body,{before:`CALL a_exchange_cancel_read(${b.p},sender); RETURN;`});
        });
        const witness=proof(b),attempts=[];
        await runtime(b,async call=>{
            const request=importRequest(body);
            await isolated(b,'T09 failed second item after actual write and ACK',async()=>{
                for (const config of [{deny:true},{boundary:'error'}]) {
                    b.flag('on_write',{table,ref:y,witness:x,...config});
                    refusal(await call(request),'exchange_refused');
                    b.resetFlags('on_write');
                    attempts.push(proof(b)-witness);
                }
                assert.deepEqual(attempts,[1,2]);
                refusal(await call(importRequest(modify(body,(_,h)=>h.to=h.to+'X'))),'exchange_address_mismatch');
                refusal(await call(importRequest(modify(body,m=>m.protocol='invalid'))),'exchange_invalid_envelope');
                refusal(await call(importRequest(body,'next')),'exchange_mode_denied');
            });
            noRight(b,'ack');
            await isolated(b,'T09 non-empty and empty positive ACK without grant',async()=>{
                refusal(await call(request),'exchange_access_denied');
                refusal(await call(importRequest(modify(body,m=>m.items=[]))),'exchange_access_denied');
            });
            grantRight(b,'ack');
        });
        await rejectAfterNested(b,body,x,y,byRef(y),'later unchanged value');
        await rejectAfterNested(b,body,y,x,byRef(x),'already written key');
        assert.equal(b.state().ack,0);
        assert.deepEqual(counters(b),[1,2,null]);
        const received=accepted(await runOnce(b,importRequest(body)));
        assert.deepEqual([received.number,received.ack,received.removed,received.applied],[1,1,1,2]);
        assert.deepEqual(counters(b),[2,null]);
        assert.equal(rowFor(b,one),undefined);
        assert.equal(rowFor(b,two).message_no$,2);
        assert.equal(rowFor(b,pending).message_no$,null);
        await isolated(b,'T09 same bytes cannot reapply',async()=>{
            refusal(await runOnce(b,importRequest(body)),'exchange_old_number');
        });
        const sent=route.export({filter:pick(table,x,y)});
        assert.equal(c.import(sent).applied,2);
        evidence(b,'T09 second item proven twice, same bytes later applied once',
            {sha:hash(body),order,attempts,witness:proof(b)-witness,received,remaining:counters(b),transit:hash(sent)});

        const z=partner(a,'Z');
        const newer=a.export();
        await rejectAfterNested(b,newer,local(b,z),y,byRef(y),'repeated item');
        const previous=events(b,table,y);
        const next=accepted(await runOnce(b,importRequest(newer)));
        assert.equal(next.applied,3);
        assert.equal(events(b,table,y).length,previous.length+2);
        evidence(b,'T05 T21 T66 replay and nested rollback',{next});
    }));
}

export async function ignored(t) {
    await pair(t,async(a,b)=>{
        const winner=partner(a,'Y','10');
        const original=rowFor(a,winner);
        a.flag('on_write',{table,recipients:[{node:a.address,plan:a.plan,include:false}]});
        partner(a,'Y','20',winner);
        a.resetFlags();
        assert.deepEqual(rowFor(a,winner),original);
        const y=local(b,winner);
        partner(b,'Y','SUB',y);
        const x=partner(b,'X');
        const body=b.export();
        a.flag('receive',{[table]:{pending:{action:'ignore'}}});
        await rejectAfterNested(a,body,local(a,x),winner,'Y','ignored');
        const result=accepted(await runOnce(a,importRequest(body)));
        assert.deepEqual([result.applied,result.ignore],[1,1]);
        assert.equal(data(a,winner),'20');
        assert.deepEqual(rowFor(a,winner),original);
        const back=a.export();
        const item=JSON.parse(back).items.find(v=>v.ref===winner);
        assert.equal(item.data.description$,'20');
        assert.equal(item.change_id,original.change_id$);
        assert.equal(b.import(back).applied,1);
        assert.equal(data(b,y),'20');
        assert.equal(a.import(b.export()).removed,1);
        evidence(a,'T06 T52 EX7-06 exclusion then ignore before first issue',{id:item.change_id,value:item.data.description$});
    });
}

// No transaction commands are hidden in the reader. Observe state in
// the same session at each phase, then inspect it from another session.
export async function phases(t) {
    await pair(t,(a,b)=>{
        const x=partner(a,'X','first'),y=convert(b,table,x);
        const view=e=>`jsonb_build_object('node',a_exchange_node_status(${e.p},${e.remote}),
            'pending',(SELECT jsonb_agg(message_no$) FROM test_partner$chngr WHERE node_ref$=${e.remote}),
            'received',(SELECT count(*) FROM a_exchange_packet WHERE NOT outgoing),
            'outgoing',(SELECT count(*) FROM a_exchange_packet WHERE outgoing),
            'data',(SELECT description$ FROM test_partner WHERE code$='Y'))`;
        const send=cancel=>JSON.parse(a.run(`CREATE FUNCTION pg_temp.issue() RETURNS jsonb LANGUAGE plpgsql AS $api$
            DECLARE ctx a_ctx:=pg_temp.lab_ctx(); stages jsonb; head jsonb; items jsonb; body text;
            BEGIN
                CALL a_exchange_begin_write(ctx,${a.p},${a.remote},${lit(a.cycle)},gen_random_uuid(),head);
                stages:=jsonb_build_object('begin',${view(a)},'header',head);
                CALL a_exchange_select_changes(${a.p},${a.remote},(head->>'message_no')::bigint,items);
                stages:=stages||jsonb_build_object('selection',${view(a)});
                body:=a_exchange_wire(head,items);
                ${cancel?`CALL a_exchange_cancel_write(${a.p},${a.remote});`:
                    `CALL a_exchange_end_write(${a.p},${a.remote},(head->>'message_no')::bigint,body);`}
                RETURN stages||jsonb_build_object('last',${view(a)},'body',body);
            END $api$; SELECT pg_temp.issue();`));
        const cancel=send(true);
        assert.equal(cancel.header.message_no,1);
        assert.equal(cancel.begin.node.sent,0);
        assert.deepEqual(cancel.begin.pending,[null]);
        assert.deepEqual(cancel.selection.pending,[1]);
        assert.deepEqual(cancel.last,cancel.selection);
        assert.equal(a.state().sent,0);
        assert.equal(rowFor(a,x).message_no$,1);
        const end=send(false);
        assert.deepEqual(end.begin,cancel.last);
        assert.equal(end.header.message_no,1);
        assert.equal(end.last.node.sent,1);
        assert.equal(end.last.outgoing,1);
        assert.equal(b.import(end.body).applied,1);
        assert.equal(data(b,y),'first');
        partner(b,'Y','answer');
        const body=b.export(),wire=JSON.parse(body);
        function read(phase,abort) {
            return JSON.parse(a.run(`BEGIN;
                CREATE FUNCTION pg_temp.read_steps() RETURNS jsonb LANGUAGE plpgsql AS $api$
                DECLARE ctx a_ctx:=pg_temp.lab_ctx(); stages jsonb; op jsonb; stats jsonb;
                    res a_result:=(false,'{}',false)::a_result; sender uuid;
                BEGIN
                    CALL a_exchange_begin_read(ctx,${a.p},${json(wire.header)},op);
                    sender:=(op->>'sender')::uuid;
                    stages:=jsonb_build_object('begin',${view(a)});
                    CALL a_exchange_delete_change_records(ctx,${a.p},ARRAY[sender],NULL,NULL,(op->>'ack')::bigint);
                    stages:=stages||jsonb_build_object('remove',${view(a)});
                    ${phase==='remove'?'':`CALL a_exchange_apply_items(ctx,res,${a.p},sender,${json(wire.items)},stats);
                    stages:=stages||jsonb_build_object('apply',${view(a)});`}
                    ${phase==='end'?`CALL a_exchange_end_read(${a.p},sender,(op->>'number')::bigint);`:
                        `CALL a_exchange_cancel_read(${a.p},sender);`}
                    RETURN stages||jsonb_build_object('last',${view(a)});
                END $api$;
                SELECT pg_temp.read_steps(); ${abort?'ROLLBACK':'COMMIT'};`));
        }
        const rollback=read('apply',true);
        assert.deepEqual(rollback.begin.pending,[1]);
        assert.equal(rollback.remove.pending,null);
        assert.equal(rollback.remove.data,null);
        assert.equal(rollback.apply.data,'answer');
        assert.deepEqual(rollback.last,rollback.apply);
        assert.deepEqual(JSON.parse(a.value(view(a))),rollback.begin);
        const removal=read('remove',false);
        assert.deepEqual(removal.last,rollback.remove);
        assert.deepEqual(JSON.parse(a.value(view(a))),removal.last);
        const applied=read('apply',false);
        assert.deepEqual(applied.last,rollback.apply);
        assert.deepEqual(JSON.parse(a.value(view(a))),applied.last);
        assert.equal(applied.last.node.received,0);
        assert.equal(applied.last.received,0);
        const finished=read('end',false);
        assert.equal(finished.last.node.received,1);
        assert.equal(finished.last.received,1);
        assert.equal(finished.last.node.ack,1);
        assert.deepEqual(JSON.parse(a.value(view(a))),finished.last);
        evidence(a,'T04 T09 distinct cancellation and outer rollback, explicit receipt removal',
            {cancel,end,wire,rollback,removal,applied,finished});
    });
}
