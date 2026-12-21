import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {mkdirSync,lstatSync,realpathSync,writeFileSync,appendFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import * as st from '../stand.mjs';
import * as lab from '../lab.mjs';
import * as ck from '../checks.mjs';
import * as pub from '../publication.mjs';
import {json} from '../lab.mjs';
import {lit} from '../stand.mjs';
import {fields} from '../checks.mjs';
import {edge} from './evidence.mjs';

export {st,lab,ck,pub,lit,json,edge};

export const stamp="(extract(epoch from clock_timestamp())*1000000)::bigint";
export const start="(extract(epoch from statement_timestamp())*1000000)::bigint";
export function results(name) {
    assert.match(name,/^[a-z0-9][a-z0-9_-]{0,60}$/);
    assert(!lstatSync('.local').isSymbolicLink());
    const root=resolve('.local','exchange-locks');
    mkdirSync(root,{recursive:true});
    assert.equal(realpathSync(root),root);
    const path=join(root,name);
    mkdirSync(path);
    assert.equal(realpathSync(path),path);
    const file=k=>{assert.match(k,/^[a-z0-9-]+$/);return join(path,k)};
    return {put:(k,v)=>writeFileSync(file(k)+'.json',JSON.stringify(v,null,2)+'\n',{flag:'wx'}),
        add:(k,v)=>appendFileSync(file(k)+'.jsonl',JSON.stringify(v)+'\n')};
}
export function preflight(){
    const t=st.preflight(false);
    assert(t.store.index && t.store.published.length===2 && t.store.invalidated.length===0);
    assert.deepEqual(Object.keys(t.oids).sort(),[...t.schemas].sort());
    const info=JSON.parse(st.db(t,`SELECT json_build_object('pg',current_setting('server_version'),
        'iso',current_setting('transaction_isolation'),'fsync',current_setting('fsync'),
        'role',current_user,'db',current_database(),'sync',current_setting('synchronous_commit'),
        'fullPages',current_setting('full_page_writes'),'wal',current_setting('wal_level'),
        'time',clock_timestamp(),'connections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()),'version',current_setting('server_version_num')::int,
        'other', (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND state<>'idle'))`));
    assert.equal(info.iso,'read committed');
    assert(info.version>=180000&&info.version<190000);
    assert.equal(info.other,0);
    for (const flag of [info.sync,info.fsync,info.fullPages]) assert.equal(flag,'on');
    assert.equal(info.role,t.user);
    assert.equal(info.db,t.database);
    return {t,info};
}
export async function connect(e,tag){
    const db=await st.session(e.t);
    try{
        assert.match(tag,/^[a-zA-Z0-9_]+$/);
        await db.query(pub.use(e.s)+`SET application_name='probe_${tag}';SET statement_timeout='35s';SET lock_timeout='24s';SET idle_in_transaction_session_timeout='40s';`);
        await db.query(lab.lab);
        await db.query(`CREATE FUNCTION pg_temp.lk_record(plan text,node uuid,obj uuid) RETURNS boolean LANGUAGE plpgsql AS $lk$
            DECLARE ctx a_ctx:=pg_temp.lab_ctx();
            BEGIN
                CALL a_exchange_record_changes(ctx,plan,ARRAY[node]::uuid[],'test_partner',jsonb_build_array(jsonb_build_object('ref',obj)));
                RETURN EXISTS(SELECT FROM test_partner$chngr WHERE node_ref$=node AND ref$=obj AND message_no$ IS NULL);
            END $lk$;
            CREATE FUNCTION pg_temp.guard_state() RETURNS jsonb LANGUAGE plpgsql AS $lk$
            DECLARE tab name; digest text; state jsonb:='{}';
            BEGIN
                -- The same probe runs against installations with and without
                -- the new witnesses. Include auxiliary tables even when empty.
                FOR tab IN SELECT relname FROM pg_class
                    WHERE relnamespace=current_schema()::regnamespace AND relkind='r'
                    AND relname IN ('a_change_witness','a_number_scope_lock','a_exchange_visibility','a_exchange_disclosure',
                        'a_hierarchy_membership','a_owner_membership','a_register_recorder_guard','a_register_master_guard')
                LOOP
                    EXECUTE format('SELECT encode(sha256(convert_to(
                        string_agg(to_jsonb(t)::text,chr(10) ORDER BY to_jsonb(t)::text COLLATE "C"),''UTF8'')),''hex'')
                        FROM %I.%I t',current_schema(),tab) INTO digest;
                    state:=state||jsonb_build_object(tab,digest);
                END LOOP;
                RETURN state;
            END $lk$;`);
        const data=JSON.parse(await db.query(`SELECT json_build_object('pid',pg_backend_pid(),'schema',current_schema()::regnamespace::oid::bigint,
            'plans',(select count(*) from a_exchange_plan_binding),'dba',(select count(*) from a_auth_user where dba and email='1@localhost'),
            'key',hashtextextended(current_database()||':'||current_schema()||':exchange',0)::text);`));
        assert.equal(data.dba,1);assert.equal(data.schema,e.s.oid);
        return {...data,...db,e};
    }catch(err){await db.close();throw err}
}
export async function withClients(e,n,task){
    const clients=[];
    try{
        for(let i=0;i<n;i++) clients.push(await connect(e,'c'+i));
        return await task(...clients);
    }finally{await Promise.all(clients.map(c=>c.close()))}
}
export function timed(expression){
    return `WITH measure AS MATERIALIZED (SELECT (${expression})::text AS value)
        SELECT json_build_object('start',${start},'end',${stamp},'value',value) FROM measure;`;
}
export async function operation(c,expr){
    return JSON.parse(await c.query(timed(expr)));
}
export function write(id,code,value,table='test_partner'){
    assert.match(table,/^[a-z_]+$/);
    const input=id?`${json(fields(code,value,id))} || jsonb_build_object('-16',(SELECT version$ FROM ${table} WHERE ref$=${lit(id)}))`:json(fields(code,value));
    return `pg_temp.write_obj(${lit(table)},${input},false)`;
}
export function setRows(id,value){
    return `pg_temp.group_rows('test_rates',${json([{1:id,2:'K',3:value}])},'write',false)`;
}
export function receive(e,wire){return `pg_temp.import_message(${e.p},${lit(wire)})`}
export function send(e,id){return ck.exportSQL(e,id?{filter:ck.pick('test_partner',id),dictionary:e.cachedDictionary}:{});}
export const record=(e,id)=>`pg_temp.lk_record(${e.p},${e.remote},${lit(id)})`;
export const check=(e,id)=>`a_exchange_is_change_recorded(pg_temp.lab_ctx(),${e.p},${e.remote},'test_partner',${json({ref:id})})`;
export async function release(c,commit=false){
    const values=await c.query(`SELECT ${stamp}; ${commit?'COMMIT':'ROLLBACK'}; SELECT ${stamp};`);
    const [release,done]=values.split(/\s+/).map(Number);
    assert(Number.isSafeInteger(release)&&done>=release);
    return {release,done};
}
export async function activeClients(t,task){
    return lab.pair(t,async(a,b)=>{
        const ids={},sub={};
        for(const code of ['X01','R01','Z01']){
            ids[code]=ck.partner(a,code,'v0');
            sub[code]=ck.convert(b,'test_partner',ids[code]);
        }
        const m1=a.export();
        assert.equal(b.import(m1).applied,3);
        const c1=b.export();
        assert.equal(a.import(c1).removed,3);
        assert.equal(ck.queue(a,'test_partner').length,0);
        assert.equal(b.value(write(sub.X01,'X01','from-SUB-LOCK')),sub.X01);
        const msg=b.export();
        assert.equal(JSON.parse(msg).items.length,1);
        assert.equal(JSON.parse(msg).items[0].data.description$,'from-SUB-LOCK');
        a.cachedDictionary=a.dictionary();
        await task({a,b,ids,sub,msg});
    });
}

// Observe the actual wait, not a preselected advisory key. pg_locks also
// exposes both halves of an int8 and both keys of a two-int advisory lock.
// Evaluate the clock after both samples. In a single SELECT list the
// timestamp could precede a wait that started during the probe itself.
export function watch(pids) {
    assert(pids.length>=2 && pids.every(Number.isSafeInteger));
    return `WITH activity AS MATERIALIZED (
        SELECT pid,state,wait_event_type kind,wait_event event,pg_blocking_pids(pid) blockers,
          (extract(epoch FROM query_start)*1e6)::bigint started
        FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND pid IN (${pids.join(',')})
    ), locks AS MATERIALIZED (
        SELECT pid,mode,granted,waitstart,locktype,
            jsonb_strip_nulls(jsonb_build_object('db',database,'rel',relation,'page',page,'tuple',tuple,
            'vxid',virtualxid,'xid',transactionid,'hi',classid,'lo',objid,'part',objsubid)) id
        FROM pg_locks WHERE pid IN (${pids.join(',')})
    ), observed AS MATERIALIZED (
      SELECT (SELECT jsonb_agg(to_jsonb(x)) FROM activity x) AS participants,
        coalesce((SELECT jsonb_agg(jsonb_build_object('pid',b.pid,'blocker',a.pid,
        'want',b.mode,'held',a.mode,'kind',b.locktype,'id',b.id,
        'since',(extract(epoch from b.waitstart)*1e6)::bigint))
        FROM locks b JOIN locks a ON b.locktype=a.locktype AND b.id=a.id AND a.granted AND a.pid<>b.pid
        JOIN activity x ON x.pid=b.pid AND a.pid=ANY(x.blockers)
        WHERE NOT b.granted),'[]') AS edges
    )
    SELECT jsonb_build_object('at',${stamp},'activity',participants,'edges',edges) FROM observed;`;
}

export async function startTx(c,isolation='read committed') {
    assert(['read committed','repeatable read','serializable'].includes(isolation));
    return Number(await c.query(`BEGIN ISOLATION LEVEL ${isolation}; SELECT ${stamp};`));
}

// Under a hold, time A's release in PG. Otherwise wait for either a real
// blocking edge or completion of B's transaction before finishing A.
export async function pairProbe(clients,left,right,{
    hold,commitA=false,commitB=false,prepare,afterLeft,isolation,rollbackB=()=>false
}={}) {
    const [a,b,o]=clients;
    const pids=[a.pid,b.pid,o.pid];
    assert.equal(new Set(pids).size,3);
    const sql=watch(pids.slice(0,2));
    const entry=await startTx(a,isolation);
    if(prepare)await prepare(a);
    const first=await operation(a,left);
    if(afterLeft)await afterLeft(a,first);
    let ending;
    if(hold){
        assert(Number.isInteger(hold) && hold>0 && !commitA);
        ending=a.query(`SELECT pg_sleep(${hold/1000});SELECT ${stamp};ROLLBACK;SELECT ${stamp};`).then(r=>{
            const [release,done]=r.trim().split(/\s+/).map(Number);
            return {release,done};
        });
        ending.catch(()=>{});
        await sleep(15);
    }
    let done=false;
    const task=(async()=>{
        const entry=await startTx(b,isolation);
        const got=await operation(b,right);
        const commit=commitB && !rollbackB(got.value);
        return {entry,...got,...await release(b,commit),commit};
    })().finally(()=>{done=true});
    task.catch(()=>{});
    const samples=[];
    let seen;
    try {
        while(!done) {
            const s=JSON.parse(await o.query(sql));
            samples.push(s);
            seen??=edge(s,b.pid,a.pid);
            if(seen && !hold)break;
            if(!done)await sleep(hold?25:5);
        }
        const A={entry,...first,...await (ending??release(a,commitA)),commit:commitA};
        const B=await task;
        const row={pids,schema:a.schema,key64:a.key,A,B,samples,seen,
            result:seen?'W':B.done<A.release?'P':'unproven'};
        assert(A.entry<=A.start && A.start<=A.end && A.end<=B.entry && B.entry<=B.start && B.start<A.release,
            'Operations did not overlap '+JSON.stringify({A,B}));
        assert(B.start<=B.end && B.end<=B.release && B.release<=B.done && A.release<=A.done);
        if(hold)assert(A.release-A.end>=hold*1000-3000);
        if(seen){
            assert(B.end>=A.release && seen.since>=B.start && seen.since<=A.release);
            row.waitLowerUs=Math.max(...samples.filter(s=>edge(s,b.pid,a.pid)).map(s=>s.at))-seen.since;
        }
        assert.notEqual(row.result,'unproven',JSON.stringify(row));
        return row;
    } catch (error) {
        if(!ending)await a.query('ROLLBACK;').catch(()=>{});
        await Promise.allSettled([task,ending]);
        throw error;
    }
}

export async function fingerprint(c) {
    const state=JSON.parse(await c.query(`SELECT pg_temp.lab_snapshot() || jsonb_build_object(
        'guards',pg_temp.guard_state(),
        'numbers',(SELECT jsonb_agg(to_jsonb(n) ORDER BY to_jsonb(n)::text) FROM a_object_number n),
        'scope',(SELECT count(*) FROM a_number_scope_lock),
        'contexts',(SELECT count(*) FROM a_exchange_context));`));
    assert.equal(state.contexts,0);
    return ck.hash(state);
}
