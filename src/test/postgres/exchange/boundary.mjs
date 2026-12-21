import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pair,json} from './lab.mjs';
import {runtime,exportRequest,importRequest} from './runtime.mjs';
import {lit} from './stand.mjs';
import {accepted as readReply,Refusal} from './files.mjs';
import {evidence,snapshot,hash,partner,queue,convert,events,noRight,grantRight,secondUser,closePair} from './checks.mjs';

export const ordinary={trigger_id:3,value:{}};
export const ok=res=>{
    assert.equal(res.ok,1,res.code??'Runtime refusal');
    assert.equal(res.observed.locked,true);
    assert(!res.$pg_hook);
    return res.data[1];
};
export function refusal(res,code) {
    assert.equal(res.ok,0,code);
    assert.equal(res.code,code);
    assert.equal(res.data,undefined);
    assert.equal(res.$pg_hook,undefined);
    assert.deepEqual(res.msg.map(s=>[s.slice(0,2),JSON.parse(s.slice(2)).text]),[['e:','typeser-exchange/2 '+code]]);
    assert.throws(()=>readReply(res),e=>e instanceof Refusal && e.code===code);
    return res;
}
export const accepted=res=>JSON.parse(ok(res));

const admissions=e=>Number(e.value("(SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_admissions)"));
export const hooks=e=>e.sql(`SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY operation_id)::text,'empty'),'UTF8')),'hex')
    FROM a_hook_operation t;
    SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY hook_id)::text,'empty'),'UTF8')),'hex')
    FROM a_hook t;`);
export async function isolated(e,name,task,observe=snapshot) {
    const before=observe(e);
    const prev=hooks(e);
    await task();
    const after=observe(e);
    const next=hooks(e);
    evidence(e,name,{before:hash(before),after:hash(after),hooks:prev===next});
    assert.deepEqual(after,before,name);
    assert.equal(next,prev,name);
}
function noAdmissionData(e) {
    e.check(`NOT EXISTS(SELECT FROM fixture_events WHERE operation='admit')
        AND NOT EXISTS(SELECT FROM test_partner WHERE code$='ADMIT')
        AND NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)`);
}

export async function replayBoundary(t) {
    await pair(t,async(a,b)=>{
        for (const e of [a,b]) e.flag('admission_write');
        const x=partner(a,'X','secret');
        const req=exportRequest(a);
        let body,second;
        await runtime(a,async call=>{
            const counter=admissions(a);
            body=ok(await call(req));
            assert.equal(admissions(a),counter+1);
            noAdmissionData(a);
            await isolated(a,'T55 EX7-08 exact replay, admitted again',async()=>{
                assert.equal(ok(await call(req)),body);
                assert.equal(admissions(a),counter+2);
            });
            noAdmissionData(a);
            second=ok(await call(exportRequest(a)));
        });
        const ref=convert(b,'test_partner',x);
        await runtime(b,async call=>{
            const counter=admissions(b);
            const sent=JSON.parse(body);
            sent.header.message_no=5;
            const fifth=importRequest(JSON.stringify(sent),'any');
            assert.equal(accepted(await call(fifth)).applied,1);
            const applied=events(b,'test_partner',ref);
            assert.equal(applied.length,2);
            assert.equal(accepted(await call(fifth)).applied,1);
            assert.equal(accepted(await call(importRequest(body))).applied,1);
            assert.equal(b.state().received,5);
            assert.equal(events(b,'test_partner',ref).length,6);
            await isolated(b,'T10 T55 repeated Any still checks admission',async()=>{
                b.flag('deny_request');
                refusal(await call(fifth),'exchange_access_denied');
                b.resetFlags('deny_request');
            });
            assert.equal(admissions(b),counter+4);
            noAdmissionData(b);
            const later=JSON.parse(second);
            later.header.message_no=6;
            assert.equal(accepted(await call(importRequest(JSON.stringify(later)))).applied,1);
            assert.equal(admissions(b),counter+5);
            assert.equal(events(b,'test_partner',ref).length,8);
            noAdmissionData(b);
            assert.equal(b.state().received,6);
            evidence(b,'T55 EX7-08 admission count vs. application events',{admissions:5,events:8});
        });
    },{left:{numbers:'any'},right:{numbers:'any'}});
}

// A real ordinary continuation without a network request. A not_sent receipt
// exercises both published phases without invoking a transport.
async function ordinaryControl(e,call,c) {
    const operation=randomUUID();
    const req={...ordinary,operation_id:operation};
    e.flag('ordinary','yield');
    const first=await call(req);
    const hook=first.$pg_hook?.hook_id;
    assert(hook && first.$pg_hook.operation_id===operation);
    const claim=await call(req,{hook,claim:true});
    assert.equal(claim.claimed,true);
    const transport={outcome:'not_sent',status:null,headers:[],body_base64:'',elapsed_ms:0};
    const receipt=JSON.parse(await c.query(`CALL a_hook_record_receipt(${lit(hook)},${lit(claim.receipt_token)},
        ${json(transport)},NULL);`));
    assert.equal(receipt.first_receipt,true);
    const completed=await call(req,{hook,claim:false,transport});
    assert.equal(ok(completed),'ordinary');
    const old=hooks(e);
    assert.equal(ok(await call(req)),'ordinary');
    assert.equal(hooks(e),old);
    e.resetFlags('ordinary');
    return {operation,hook,pid:first.observed.pid};
}

async function barred(e,call,request,control,label) {
    const before=admissions(e);
    const expected=['exchange_operation_id_forbidden','exchange_hook_forbidden'];
    await isolated(e,'T55 '+label+' saved ordinary result isolated from exchange and both hook phases',async()=>{
        for (const operation_id of [null,control.operation,control.operation])
            refusal(await call({...request,operation_id}),expected[0]);
        for (const claim of [true,false]) {
            for (const hook of [control.hook,randomUUID()])
                refusal(await call(request,{hook,claim}),expected[1]);
        }
    });
    assert.equal(admissions(e),before+7);
}

async function atomicChecks(e,call,request,direction) {
    const modes={commit:'exchange_atomic_required',rollback:'exchange_atomic_required',
        commit_api:'exchange_atomic_required',rollback_api:'exchange_atomic_required',deny:'exchange_refused',
        error:'exchange_refused',yield:'exchange_hook_forbidden',caught:'exchange_forbidden_continuation'};
    const tag='after_'+direction;
    await isolated(e,'T04 T09 T55 EX7-01 '+tag+' nested boundaries, hook, swallowed error, late refusal',async()=>{
        for (const [mode,expected] of Object.entries(modes)) {
            e.flag(tag,mode);
            refusal(await call(request),expected);
            e.resetFlags(tag);
        }
        e.flag('alter_output');
        refusal(await call(request),'exchange_incomplete_operation');
        e.resetFlags('alter_output');
        if (direction==='import') {
            e.flag('unfinished');
            refusal(await call(request),'exchange_invalid_phase');
            e.resetFlags('unfinished');
            for (const mode of ['yield','caught']) {
                e.flag('on_write',{table:'test_partner',boundary:mode});
                refusal(await call(request),'exchange_forbidden_continuation');
                e.resetFlags('on_write');
            }
        }
        for (const mode of ['yield','caught','commit','rollback']) {
            e.flag('during_admission',mode);
            const result=await call(request);
            assert.equal(result.ok,0);
            assert(!result.data && !result.$pg_hook);
            assert(['exchange_hook_forbidden','exchange_forbidden_continuation','exchange_access_denied',
                'exchange_atomic_required','exchange_refused'].includes(result.code),result.code);
            e.resetFlags('during_admission');
        }
    });
    noAdmissionData(e);
    e.check('NOT EXISTS(SELECT FROM a_hook) AND NOT EXISTS(SELECT FROM a_hook_operation)');
}

export async function atomic(t) {
    await pair(t,async(a,b)=>{
        // Make ACK=1 remove a numbered, unrelated registration before the
        // nested handler runs. A partial rollback would be observable here.
        partner(b,'ACK','Pending');
        assert.equal(a.import(b.export()).applied,1);
        const pending=queue(b,'test_partner');
        assert.equal(pending.length,1);
        const x=partner(a,'X','confidential'),bx=convert(b,'test_partner',x);
        const exportReq=exportRequest(a);
        let body,previous;
        await runtime(a,async(call,c)=>{
            await atomicChecks(a,call,exportReq,'export');
            const result=await call(exportReq);
            body=ok(result);
            assert.equal(JSON.parse(body).header.received_no,1);
            previous=await ordinaryControl(a,call,c);
            assert.equal(previous.pid,result.observed.pid);
            await barred(a,call,exportReq,previous,'export');
            a.flag('ordinary','commit_api');
            assert.equal(ok(await call(ordinary)),'ordinary');
            a.resetFlags('ordinary');
        });
        const importReq=importRequest(body);
        await runtime(b,async(call,c)=>{
            await atomicChecks(b,call,importReq,'import');
            assert.deepEqual(queue(b,'test_partner'),pending);
            assert.equal(b.state().ack,0);
            assert.equal(events(b,'test_partner',bx).length,0);
            const result=await call(importReq);
            const summary=accepted(result);
            assert.equal(summary.removed,1);
            assert.equal(summary.applied,1);
            const control=await ordinaryControl(b,call,c);
            assert.equal(control.pid,result.observed.pid);
            await barred(b,call,importReq,control,'import');
            eCheck(b);
            evidence(b,'T55 EX7-01 controls share connection with rejected calls and final success',
                {pid:control.pid,ack:summary.ack,events:events(b,'test_partner',bx).length});
        });

        assert.equal(a.import(b.export()).ack,1);
        const userVersion=a.sql("SELECT version FROM a_auth_user WHERE email='1@localhost';");
        await runtime(a,async(call,c)=>{
            refusal(await call(exportReq),'export_released');
            await barred(a,call,exportReq,previous,'released');
            noRight(a,'export');
            refusal(await call(exportReq),'exchange_access_denied');
            await barred(a,call,exportReq,previous,'revoked');
            assert.equal(a.sql("SELECT version FROM a_auth_user WHERE email='1@localhost';"),userVersion);
            grantRight(a,'export');
            a.publish();
            await barred(a,call,exportReq,previous,'republished');
            closePair(a,b,'disconnect');
            await barred(a,call,exportReq,previous,'closed');
            refusal(await call(exportReq),'exchange_channel_inactive');
            await ordinaryControl(a,call,c);
        });
    });
}

function eCheck(e) {
    e.check(`NOT EXISTS(SELECT FROM a_exchange_context) AND NOT EXISTS(SELECT FROM a_exchange_scope)
        AND NOT EXISTS(SELECT FROM a_hook_operation WHERE status='pending')
        AND NOT EXISTS(SELECT FROM a_hook WHERE status<>'consumed')`);
}

function repeated(raw,key,a,b) {
    const same=JSON.stringify(key)+':'+JSON.stringify(a);
    assert.equal(raw.indexOf(same),raw.lastIndexOf(same));
    assert(raw.includes(same));
    const other=JSON.stringify(key)+':'+JSON.stringify(b);
    return [raw.replace(same,()=>same+','+other),raw.replace(same,()=>other+','+same)];
}

async function outerDuplicates(e,call,req,pairs) {
    const before=admissions(e);
    const raw=JSON.stringify(req);
    const variants=[...repeated(raw,'trigger_id',req.trigger_id,3),
        ...repeated(raw,'value',req.value,{}),...pairs.flatMap(([k,v])=>repeated(raw,k,req.value[k],v))];
    await isolated(e,'T62 raw request trigger '+req.trigger_id+' both orders '+variants.length+' inputs',async()=>{
        for (const variant of variants) refusal(await call(variant),'exchange_invalid_json');
    });
    assert.equal(admissions(e),before);
    assert.equal(ok(await call('{"trigger_id":3,"trigger_id":3,"value":{"1":"x","1":"y"}}')),'ordinary');
}

export async function raw(t) {
    await pair(t,async(a,b)=>{
        const req=exportRequest(a,randomUUID(),0);
        partner(a,'Raw');
        let body;
        await runtime(a,async call=>{
            await outerDuplicates(a,call,req,[['4',7],['3',randomUUID()],['2',randomUUID()],['1',a.peer]]);
            assert.equal(a.state().sent,0);
            body=ok(await call(req));
            assert.equal(JSON.parse(body).header.message_no,1);
        });
        await runtime(b,async call=>{
            const req=importRequest(body,'greater');
            await outerDuplicates(b,call,req,[['1','{}'],['2','next']]);
            const raw=JSON.stringify(JSON.parse(body));
            const inner=[...repeated(raw,'items',JSON.parse(body).items,[]),
                ...repeated(raw,'message_no',1,2),...repeated(raw,'description$','Raw','Other')];
            await isolated(b,'T62 inner message duplicate keys',async()=>{
                for (const v of inner) refusal(await call(importRequest(v)),'exchange_invalid_json');
            });
            assert.equal(b.state().received,0);
            assert.equal(accepted(await call(req)).applied,1);
        });
    });
}

export async function parameters(t) {
    const nil='00000000-0000-0000-0000-000000000000';
    const invalid='exchange_invalid_parameters';
    const modes=[null,1,'1','',true,[],{},' ',' next','next ','Next','NEXT','unknown'];
    await pair(t,async(a,b)=>{
        const x=partner(a,'X','MAIN'),bx=convert(b,'test_partner',x);
        partner(b,'X','SUB',bx);
        const req=exportRequest(a,randomUUID(),0);
        let body,second;
        const request=change=>({...req,value:{...req.value,...change}});
        await runtime(a,async call=>{
            await isolated(a,'T41 T57 retry and UUID raw types before first issue',async()=>{
                for (const v of [null,'1',true,-1,1.5,10000000000,[],{}])
                    refusal(await call(request({4:v})),'exchange_invalid_number');
                for (const v of [null,undefined,1,true,{},[]]) for (const k of [1,2,3])
                    refusal(await call(request({[k]:v})),invalid);
                for (const v of ['',nil,'x',a.cycle.toUpperCase()]) for (const k of [2,3])
                    refusal(await call(request({[k]:v})),'exchange_invalid_uuid');
                for (const v of ['','   ']) refusal(await call(request({1:v})),invalid);
                refusal(await call(request({2:randomUUID()})),'exchange_wrong_channel');
                refusal(await call(request({5:0})),invalid);
            });
            body=ok(await call(req));
            assert.equal(JSON.parse(body).header.message_no,1);
            await isolated(a,'T41 T57 retry by known number without ID, zero and corresponding ID',async()=>{
                assert.equal(ok(await call(request({4:undefined}))),body);
                for (const v of [nil,undefined,req.value[3]]) assert.equal(ok(await call(request({4:1,3:v}))),body);
                refusal(await call(request({4:1,3:null})),invalid);
                refusal(await call(request({4:1,3:'bad'})),'exchange_invalid_uuid');
                refusal(await call(request({4:1,3:randomUUID()})),'exchange_export_mismatch');
                refusal(await call(request({4:2})),'exchange_no_archive');
            });
            second=ok(await call(exportRequest(a)));
            assert.equal(JSON.parse(second).header.message_no,2);
            refusal(await call(request({4:2})),'exchange_export_mismatch');
        });

        const fromB=b.export();
        a.flag('receive',{test_partner:{action:'ignore'}});
        await runtime(b,async call=>{
            await isolated(b,'T41 raw modes and body type rejected before conversion',async()=>{
                for (const v of modes) refusal(await call(importRequest('!',v)),'exchange_mode_denied');
                for (const v of [null,undefined,0,true,[],{}]) refusal(await call(importRequest(v)),invalid);
                for (const mode of ['greater','any']) refusal(await call(importRequest(body,mode)),'exchange_mode_denied');
                for(const action of ['accept','ignore','send_back','fixture_item(a_ctx,jsonb)',null]) {
                    const forged=importRequest(body,'next');
                    forged.value[3]=action;
                    refusal(await call(forged),invalid);
                }
                for (const key of ['handler','source_role','send_back','action','conflict_mode']) {
                    const forged=modify(body,m=>m[key]='accept');
                    refusal(await call(importRequest(forged)),'exchange_invalid_envelope');
                }
                assert.equal(refusal(await call(importRequest(second)),'exchange_number_gap').expected,1);
            });
            assert.equal(accepted(await call(importRequest(body))).applied,1);
            assert.equal(accepted(await call(importRequest(second,'next'))).applied,1);
        });
        await runtime(a,async call=>{
            assert.equal(accepted(await call(importRequest(fromB))).ignore,1);
            const req=importRequest(b.export());
            assert.equal(accepted(await call(req)).ack,2);
        });
        assert.equal(accepted(await runOnce(b,importRequest(a.export(),'next'))).status,'accepted');
        assert.equal(a.sql("SELECT description$ FROM test_partner WHERE code$='X';"),'MAIN');
        assert.equal(b.sql("SELECT description$ FROM test_partner WHERE code$='X';"),'MAIN');
        evidence(a,'T41 next when omitted and supplied, decision comes from the configuration',a.state());
    },{left:{numbers:'next'},right:{numbers:'next'}});
    await pair(t,async(a,b)=>{
        assert.equal(accepted(await runOnce(a,importRequest(b.export(),'any'))).status,'accepted');
        assert.equal(accepted(await runOnce(b,importRequest(a.export(),'any'))).status,'accepted');
        evidence(a,'T41 explicitly authorized any');
    },{left:{numbers:'any'},right:{numbers:'any'}});
}

export async function runOnce(e,request,options) {
    let output;
    await runtime(e,async call=>{output=await call(request,options);});
    return output;
}

function directAccess(e) {
    const stat=JSON.parse(e.sql(`SELECT json_build_object(
        'routines',count(*),'bypass',count(*) FILTER(WHERE has_function_privilege('r1_runtime',p.oid,'EXECUTE')),
        'tables',(SELECT count(*) FROM pg_class t WHERE relnamespace=current_schema()::regnamespace
            AND relkind='r' AND (relname ~ '^a_exchange_' OR relname LIKE '%$chngr')
            AND has_table_privilege('r1_runtime',t.oid,'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')))
        FROM pg_proc p WHERE p.pronamespace=current_schema()::regnamespace AND
        (p.proname ~ '^a_exchange_' OR p.proname IN ('a_custom_trigger_dispatch','fixture_item') OR
         p.proname IN (SELECT procedure_name FROM a_exchange_operation));`));
    assert(stat.routines>100);
    assert.equal(stat.bypass,0);
    assert.equal(stat.tables,0);
    for (const cmd of ['SELECT * FROM a_exchange_plan_binding','SELECT * FROM test_partner$chngr',
        'DELETE FROM a_exchange_packet','UPDATE a_exchange_channel SET received=0',
        'SELECT a_exchange_this_node(\'exchange_nodes\')','CALL a_exchange_clear_recipients()'])
        e.sql('BEGIN; SET LOCAL ROLE r1_runtime; '+cmd+'; ROLLBACK;',{error:/permission denied/});
    evidence(e,'T07 effective private privileges and direct role checks',stat);
}

export function permissions(e,login,rights) {
    e.sql(`UPDATE a_exchange_acl a SET rights=ARRAY[${rights.map(lit)}]::text[]
        FROM a_auth_user u WHERE a.actor=u.id AND u.email=${lit(login)} AND a.peer_code=${lit(e.peer)}
        AND a.plan_type_id=(a_exchange_plan(${e.p})).plan_type_id;`);
}

export function modify(body,mutate) {
    const message=JSON.parse(body);
    mutate(message,message.header,message.items[0]);
    return JSON.stringify(message);
}

export async function access(t) {
    await pair(t,async(a,b)=>{
        const login=secondUser(a);
        const plain=secondUser(a,'3@localhost');
        permissions(a,plain,[]);
        directAccess(a);
        const newAddress=a.node('B');
        const fake={$exchange:{load_mode:true,auto_fill:false,sender:a.address,
            recipients:[],plan:a.plan,key:'ignored'}};
        const suffix=a.domains.test_partner;
        const message={1:'00000000-0000-0000-0000-00000000'+suffix,2:{'-3':'A','-2':'Classified'},3:[],4:randomUUID(),6:fake};
        const reply=await runOnce(a,message,{proc:'save_obj'});
        assert.equal(reply.ok,1);
        const ref=reply[1]['-1'];
        const [event]=events(a,'test_partner',ref);
        assert.deepEqual(event.params,fake);
        assert.equal(event.initial.sender,null);
        assert.equal(event.initial.load_mode,false);
        assert.deepEqual(event.initial.recipients.toSorted(),[a.address,newAddress].sort());
        const request=exportRequest(a);
        let body;
        await runtime(a,async call=>{
            await isolated(a,'T07 T55 authentication, site, direction, address and grant',async()=>{
                for (const options of [{site:1},{invalid:true},{login:plain}])
                    refusal(await call(request,options),'exchange_access_denied');
                refusal(await call({...request,value:{...request.value,1:'B'}},{login}),'exchange_access_denied');
                // An export has fields outside the import signature.
                refusal(await call({...request,trigger_id:2},{login}),'exchange_invalid_parameters');
                refusal(await call({trigger_id:2,value:{...request.value,4:1}},{login}),'exchange_invalid_parameters');
                refusal(await call({...request,value:{...request.value,2:b.op}},{login}),'exchange_wrong_channel');
            });
            body=ok(await call(request,{login}));
            assert.equal(JSON.parse(body).items[0].data.description$,'Classified');
            await isolated(a,'T07 another valid user cannot read saved body',async()=>{
                refusal(await call(request),'exchange_export_mismatch');
                refusal(await call(request,{login:plain}),'exchange_access_denied');
            });
            permissions(a,login,['export']);
            await isolated(a,'T07 archive after read revocation',async()=>{
                refusal(await call(request,{login}),'exchange_access_denied');
                refusal(await call(exportRequest(a,randomUUID()),{login}),'exchange_access_denied');
            });
            permissions(a,login,['read','export']);
            assert.equal(ok(await call(request,{login})),body);
        });
        const ruser=secondUser(b);
        const req=importRequest(body);
        await runtime(b,async call=>{
            const options={login:ruser};
            const denied=async(mutate,code)=>refusal(await call(importRequest(modify(body,mutate)),options),code);
            await isolated(b,'T07 forged envelope and out-of-scope metadata',async()=>{
                await denied((m,h)=>h.to='Elsewhere','exchange_address_mismatch');
                await denied((m,h)=>h.from='Elsewhere','exchange_address_mismatch');
                await denied((m,h)=>h.exchange_plan='other_nodes','exchange_address_mismatch');
                await denied((m,h)=>h.contract_id='unexpected','exchange_address_mismatch');
                await denied((m,h)=>h.channel_id=randomUUID(),'exchange_wrong_channel');
                await denied((m,h,i)=>i.kind='unknown','exchange_invalid_item');
                await denied((m,h,i)=>i.type='test_private_movements','exchange_out_of_plan');
                await denied((m,h,i)=>i.data.hidden$=true,'exchange_extra_field');
                await denied((m,h,i)=>delete i.data.description$,'exchange_missing_field');
                refusal(await call(req,{site:1}),'exchange_access_denied');
                refusal(await call(req,{invalid:true}),'exchange_access_denied');
            });
            b.sql(`UPDATE app_user SET description$='Hidden' WHERE ref$=(SELECT id FROM a_auth_user WHERE email=${lit(ruser)});`);
            await isolated(b,'T07 hidden node',async()=>refusal(await call(req,options),'exchange_access_denied'));
            b.sql(`UPDATE app_user SET description$='Owner' WHERE ref$=(SELECT id FROM a_auth_user WHERE email=${lit(ruser)});`);
            assert.equal(accepted(await call(req,options)).applied,1);
        });
        a.publish();
        directAccess(a);
        evidence(a,'T07 field 6 is not trusted, non-debug actor, new and repeat publication',{ref,state:a.state()});
    });
}

export async function ackRights(t) {
    await pair(t,async(a,b)=>{
        const login=secondUser(b);
        const ordinary=secondUser(b,'3@localhost');
        permissions(b,ordinary,[]);
        const without=['import','read','write','absent'];
        permissions(b,login,without);
        const empty=a.export();
        partner(a,'One');
        const data=a.export();
        const failed='exchange_access_denied';
        await runtime(b,async call=>{
            const request=(text,who=login)=>call(importRequest(text),{login:who});
            await isolated(b,'T07 zero ACK both rights required for empty; unauthorized and opposite direction',async()=>{
                refusal(await request(empty),failed);
                for (const body of [empty,data]) refusal(await request(body,ordinary),failed);
                refusal(await request(modify(data,(m,h)=>[h.from,h.to]=[h.to,h.from])),'exchange_address_mismatch');
            });
            const ok0=accepted(await request(data));
            assert.equal(ok0.ack,0);
            assert.equal(ok0.applied,1);
            partner(b,'Back');
            assert.equal(a.import(b.export()).applied,1);
            const m3=a.export();
            assert.equal(JSON.parse(m3).header.received_no,1);
            assert.deepEqual(JSON.parse(m3).items,[]);
            partner(a,'Two');
            const m4=a.export();
            await isolated(b,'T07 T09 A1 blocks empty and nonempty before application',async()=>{
                for (const body of [m3,m4]) for (const who of [login,ordinary]) refusal(await request(body,who),failed);
            });
            permissions(b,login,['ack','read','write']);
            await isolated(b,'T07 ack alone never imports',async()=>{
                for (const body of [m3,m4]) refusal(await request(body),failed);
            });
            permissions(b,login,[...without,'ack']);
            assert.equal(accepted(await request(m3)).removed,1);
            const ok1=accepted(await request(m4));
            assert.equal(ok1.applied,1);
            assert.equal(ok1.ack,1);
            permissions(b,login,without);
            await isolated(b,'T07 old A1 rechecked after revocation',async()=>{
                for (const body of [m3,m4]) refusal(await request(body),failed);
            });
            partner(a,'Three');
            const smaller=modify(a.export(),(m,h)=>h.received_no=0);
            await isolated(b,'T07 unauthorized user cannot submit an older receipt',async()=>refusal(await request(smaller,ordinary),failed));
            const valid=accepted(await request(smaller));
            const state=b.state();
            assert.equal(valid.applied,2);
            assert.equal(state.received,5);
            assert.equal(state.ack,1);
            assert.equal(state.state,'active');
            b.check("EXISTS(SELECT FROM test_partner WHERE code$='Three')");
            evidence(b,'T07 T09 nonempty A0 cannot release files or reduce the ACK watermark',{ok0,ok1,state});
        });
    });
}
