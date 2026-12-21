import assert from 'node:assert/strict';
import {json,pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {evidence,noRight,grantRight,partner,secondUser,unchanged} from './checks.mjs';
import {accepted,refusal,isolated} from './boundary.mjs';
import {runtime,importRequest} from './runtime.mjs';

const levels=['any','greater','next'];
function expectation(channel,selected,n){
    if(selected!=null&&(!levels.includes(selected)||levels.indexOf(selected)<levels.indexOf(channel)))return 'exchange_mode_denied';
    const mode=selected??channel;
    if(n<=1&&mode!=='any')return 'exchange_old_number';
    if(n>2&&mode==='next')return 'exchange_number_gap:2';
    return 'accepted';
}
function settings(e){
    return JSON.parse(e.sql(`SELECT jsonb_build_object('channel',number_mode,'number',received,
        'audit',(SELECT count(*) FROM a_exchange_audit WHERE operation='numbers'),
        'sessions',(SELECT count(*) FROM a_exchange_context))
        FROM a_exchange_channel WHERE channel_id=${lit(e.cycle)};`));
}

function direct(e,body,channel,selected,options={}) {
    const {header,items}=JSON.parse(body);
    const n=header.message_no;
    const decision=expectation(channel,selected,n);
    const expected=options.error??(decision!=='accepted'?new RegExp(decision):null);
    const statement=`BEGIN;
        DO $trial$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); info jsonb; sender uuid; stats jsonb;
            res a_result:=(false,'{}',false)::a_result;
        BEGIN
            CALL a_exchange_begin_read(ctx,${e.p},${json(header)},info,${lit(channel)},
                ${selected==null?'NULL':lit(selected)});
            sender:=(info->>'sender')::uuid;
            ASSERT sender=${lit(e.address)} AND (info->>'number')::bigint=${n};
            ASSERT (a_exchange_phase('reading')).allowed_mode=${lit(channel)};
            ASSERT (a_exchange_phase('reading')).read_mode=${lit(selected??channel)};
            ${options.before??''}
            CALL a_exchange_prepare_read(ctx,${e.p},sender,${json(items)});
            ASSERT (a_exchange_phase('prepared')).read_mode=${lit(selected??channel)};
            ${options.cancel?`CALL a_exchange_cancel_read(${e.p},sender);`:`
            CALL a_exchange_apply_items(ctx,res,${e.p},sender,${json(items)},stats);
            ASSERT (a_exchange_phase('applied')).read_mode=${lit(selected??channel)};
            ASSERT stats->>'status'='accepted';
            ${options.after??''}
            CALL a_exchange_end_read(${e.p},sender,${n});
            ASSERT (SELECT received=greatest(1,${n}) FROM a_exchange_channel WHERE channel_id=${lit(e.cycle)});
            `}
            ASSERT NOT EXISTS (SELECT FROM a_exchange_context WHERE pid=pg_backend_pid());
        END $trial$; ROLLBACK;`;
    e.run(statement,expected?{error:expected}:undefined);
    return {selected,n,decision};
}

export async function readModes(t) {
    for(const channel of levels)await pair(t,async(a,b)=>{
        partner(a,'Modes');
        const first=a.export(),second=a.export(),gap=a.export();
        const configured=settings(b);
        assert.equal(configured.channel,channel);
        assert.equal(b.import(first).number,1);
        const state=settings(b);
        assert.deepEqual(state,{...configured,number:1,sessions:0});
        const observations=[];
        unchanged(b,'T10 one-operation modes, cancellation, end and rollback '+channel,()=>{
            for(const selected of [null,...levels,'unknown'])for(const body of [first,second,gap])
                observations.push(direct(b,body,channel,selected));
            direct(b,second,channel,'next',{cancel:true});
            direct(b,second,channel,'next',{before:"sender:=a_exchange_this_node('exchange_nodes');",error:/exchange_invalid_phase/});
            const flip=`CALL a_exchange_set_number_mode(ctx,${b.p},sender,${lit(b.cycle)},${lit(channel==='any'?'next':'any')});`;
            for(const section of ['before','after'])direct(b,second,channel,'next',{[section]:flip,error:/exchange_mode_denied/});
        });
        assert.deepEqual(settings(b),state);
        const login=secondUser(b,'2@localhost','Hidden');
        noRight(b,'configure');
        noRight(b,'close');
        b.flag('read_mode','next');
        const linked=[];
        await runtime(b,async call=>{
            const send=(body,claim,extra)=>call(importRequest(body,claim),extra);
            await isolated(b,'T10 external claim is still exact '+channel,async()=>{
                for(const mode of levels)if(mode!==channel)refusal(await send(second,mode),'exchange_mode_denied');
                const extra=importRequest(second,channel);
                extra.value[3]='any';
                refusal(await call(extra),'exchange_invalid_parameters');
                refusal(await send(second,channel,{login}),'exchange_access_denied');
                for(const [message,code] of [[first,'exchange_old_number'],[gap,'exchange_number_gap']])
                    refusal(await send(message,channel),code);
                assert.equal(refusal(await send(gap,channel),'exchange_number_gap').expected,2);
            });
            b.flag('replace_claim',channel);
            await isolated(b,'T10 changing the raw claim is refused',async()=>{
                refusal(await send(second),'exchange_invalid_parameters');
            });
            b.resetFlags('replace_claim');
            for(const right of channel==='any'?['import','any']:['import']){
                noRight(b,right);
                await isolated(b,'T10 strict operation preserves '+right,async()=>{
                    refusal(await send(second,channel),'exchange_access_denied');
                });
                grantRight(b,right);
            }
            for(const selected of levels.slice(0,levels.indexOf(channel))){
                b.flag('read_mode',selected);
                refusal(await send(second,channel),'exchange_mode_denied');
            }
            b.flag('read_mode','next');
            b.flag('before_write',{table:'test_partner',deny:true});
            await isolated(b,'T10 selected mode rollback on refused write',async()=>{
                refusal(await send(second,channel),'exchange_refused');
            });
            b.resetFlags('before_write');
            b.flag('restart_read');
            const applied=accepted(await send(second,channel));
            assert.equal(applied.number,2);
            assert.equal(applied.applied,1);
            linked.push(applied);
            b.resetFlags();
            assert.deepEqual(settings(b),{...state,number:2});
            if(channel==='any')assert.equal(accepted(await send(first)).number,1);
            else refusal(await send(first),'exchange_old_number');
            const fourth=a.export();
            if(channel==='next'){
                refusal(await send(fourth),'exchange_number_gap');
                assert.equal(accepted(await send(gap)).number,3);
            }
            assert.equal(accepted(await send(fourth)).number,4);
            // Message #5 contains an ACK, but still requires independent
            // authorization even when the configuration requests Next.
            const receipt=b.export();
            assert.equal(a.import(receipt).ack,4);
            const empty=a.export();
            assert.deepEqual(JSON.parse(empty).items,[]);
            b.flag('read_mode','next');
            noRight(b,'ack');
            await isolated(b,'T10 strictly ordered still needs ACK rights',async()=>{
                refusal(await send(empty,channel),'exchange_access_denied');
            });
            grantRight(b,'ack');
            const end=accepted(await send(empty));
            assert.equal(end.number,5);
            assert.equal(end.ack,1);
            linked.push(end);
        });
        const modes=JSON.parse(b.sql("SELECT jsonb_agg(details ORDER BY seq) FROM fixture_events WHERE operation='read_mode';"));
        assert.deepEqual(modes.map(v=>[v.claim,v.channel,v.effective,v.session.number]),[
            [channel,channel,'next',2],[null,channel,'next',5]]);
        assert.deepEqual(settings(b),{...state,number:5});
        evidence(b,'T10 configured vs requested vs operation',{channel,observations,modes,linked,state:settings(b)});
    },{left:{numbers:channel},right:{numbers:channel}});
}
