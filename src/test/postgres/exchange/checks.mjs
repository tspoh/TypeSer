import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {lit} from './stand.mjs';
import {json} from './lab.mjs';

export const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
export function evidence(e,name,data={}) {
    const summary={run:e.t.run,schema:e.s.name,name,...data};
    appendFileSync('.local/exchange-cases.jsonl',JSON.stringify(summary)+'\n');
    console.log(name,JSON.stringify(data));
}

export function snapshot(e) {
    return JSON.parse(e.value('pg_temp.lab_snapshot()'));
}

// Keep a per-table digest to identify a partial effect on failure.
export function unchanged(e,name,task,observe=snapshot) {
    const before=observe(e);
    const result=task();
    const after=observe(e);
    evidence(e,name,{before:hash(before),after:hash(after)});
    assert.deepEqual(after,before,name);
    return result;
}
export const allowOnly=(e,...rights)=>e.run(`UPDATE a_exchange_acl SET rights=ARRAY[${rights.map(lit)}]::text[]
    WHERE actor=(pg_temp.lab_ctx()).current_user_ref AND plan_type_id=pg_temp.tid(${e.p}) AND peer_code=${lit(e.peer)};`);

export function noRight(e,right) {
    e.run(`UPDATE a_exchange_acl SET rights=array_remove(rights,${lit(right)})
        WHERE actor=(pg_temp.lab_ctx()).current_user_ref AND plan_type_id=pg_temp.tid(${e.p})
        AND peer_code=${lit(e.peer)};`);
}
export function grantRight(e,right) {
    e.run(`UPDATE a_exchange_acl SET rights=array_append(rights,${lit(right)})
        WHERE actor=(pg_temp.lab_ctx()).current_user_ref AND plan_type_id=pg_temp.tid(${e.p})
        AND peer_code=${lit(e.peer)} AND NOT ${lit(right)}=ANY(rights);`);
}

export function exportSQL(e,{request=randomUUID(),filter=null,retry=0,cycle=e.cycle,dictionary=filter?e.dictionary():null,login='1@localhost'}={}) {
    const arg=value=>value===null?'NULL':lit(value);
    return `pg_temp.export_message(${e.p},${e.remote},${arg(cycle)},${arg(request)},${filter===null?'NULL':json(filter)},
        ${retry},${arg(dictionary)},${lit(login)})`;
}

export function queue(e,table,where='true') {
    assert(/^[a-z_]+$/.test(table));
    return JSON.parse(e.value(`(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY key_id$,node_ref$),'[]')
        FROM ${table}$chngr q WHERE ${where})`));
}

export function closePair(l,r,purpose='rotate',op=randomUUID()) {
    for (const e of [l,r]) e.closeCycle(op,purpose,'drain');
    let aa=l.closeCycle(op,purpose,'inspect'),bb=r.closeCycle(op,purpose,'inspect');
    for (const act of ['freeze','approve','finish']) {
        [aa,bb]=[l.closeCycle(op,purpose,act,bb),r.closeCycle(op,purpose,act,aa)];
    }
    return {op,aa,bb};
}

export function createUser(e,login,description) {
    e.sql(`INSERT INTO a_auth_user (id,email,auth_vendor,auth_subject,name_from_vendor,version,dba,corp,dev,debug)
        VALUES (a_uuid_v7('0001'),${lit(login)},'debug',${lit(login.split('@')[0])},'Second actor',0,false,true,true,false);
        INSERT INTO a_auth_session (id,owner,site_id,token_hash,expire,version)
        SELECT a_uuid_v7('0002'),id,2,sha256(uuid_send(gen_random_uuid())),now()+interval '1 day',version
            FROM a_auth_user WHERE email=${lit(login)};
        INSERT INTO app_user(ref$,description$,version$) SELECT id,${lit(description)},0
            FROM a_auth_user WHERE email=${lit(login)};`);
}

export function secondUser(e,login='2@localhost',description='Owner') {
    createUser(e,login,description);
    e.grant(e.peer,e.plan,undefined,login);
    return login;
}

export function manualSQL(e,{erase=false,nodes=[e.address],plan=e.plan,table,keys,upTo,defaults=false}={}) {
    const args=['ctx',lit(plan),`ARRAY[${nodes.map(n=>n===null?'NULL':lit(n))}]::uuid[]`];
    if (!defaults || table!==undefined) args.push(table==null?'NULL':lit(table));
    if (!defaults || keys!==undefined) args.push(keys==null?'NULL':json(keys));
    if (!defaults && erase) args.push(upTo??'NULL');
    return `CALL a_exchange_${erase?'delete_change_records':'record_changes'}(${args.join(',')});`;
}
export function manual(e,options={}) {
    return e.run(`DO $manual$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); BEGIN
        ${manualSQL(e,options)}
        END $manual$;`,options.error?{error:options.error}:undefined);
}

export function cancelWrite(e,{request=randomUUID(),filter=null,pre='',post='',error}={}) {
    const select=filter===false?'':`CALL a_exchange_select_changes(${e.p},${e.remote},
        (head->>'message_no')::bigint,items,${filter===null?'NULL':json(filter)},(a_exchange_plan(${e.p})).dictionary);`;
    return e.run(`DO $cancel$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); head jsonb; items jsonb; BEGIN
        CALL a_exchange_begin_write(ctx,${e.p},${e.remote},${lit(e.cycle)},${lit(request)},head);
        ${pre}
        ${select}
        ${post}
        CALL a_exchange_cancel_write(${e.p},${e.remote});
        END $cancel$;`,error?{error}:undefined);
}

export function events(e,table,ref,op) {
    return JSON.parse(e.sql(`SELECT coalesce(jsonb_agg(details||jsonb_build_object('event',operation) ORDER BY seq),'[]')
        FROM fixture_events WHERE details->>'table'=${lit(table)}
        ${ref?' AND coalesce(details->>\'ref\',details->>\'recorder\')='+lit(ref):''}
        ${op?' AND operation='+lit(op):''};`));
}
export const convert=(e,table,ref)=>ref.slice(0,-4)+e.domains[table];
export const envelope=body=>JSON.parse(body);
export const pick=(table,...refs)=>[{type:table,...refs.length?{keys:refs.map(ref=>({ref}))}:{}}];
export function byRef(e,ref,table='test_partner') {
    return queue(e,table,'ref$='+lit(ref));
}
export function rowFor(e,ref,table) {
    return byRef(e,ref,table).find(q=>q.node_ref$===e.address);
}
export const fields=(code,description=code,ref,extra={})=>({'-1':ref,'-2':description,'-3':code,...extra});
export const partner=(e,code,description=code,ref,load=!!ref,extra={})=>e.write('test_partner',fields(code,description,ref,extra),load);

// A standalone transaction, with explicit SQL variables for every OUT value.
// The caller may inject a fault before the first item or before EndRead.
export function readPhases(e,body,{before='',after='',end=true,error}={}) {
    const wire=JSON.parse(body);
    return e.run(`DO $read$ DECLARE ctx a_ctx:=pg_temp.lab_ctx(); op jsonb; stats jsonb;
        res a_result:=(false,'{}',false)::a_result; sender uuid;
        BEGIN
            CALL a_exchange_begin_read(ctx,${e.p},${json(wire.header)},op);
            sender:=(op->>'sender')::uuid;
            ${before}
            CALL a_exchange_apply_items(ctx,res,${e.p},sender,${json(wire.items)},stats);
            IF res.failed OR stats->>'status'<>'accepted' THEN RAISE EXCEPTION 'Unexpected read status'; END IF;
            ${after}
            ${end?`CALL a_exchange_end_read(${e.p},sender,(op->>'number')::bigint);`:''}
        END $read$;`,error?{error}:undefined);
}
