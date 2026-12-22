import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {randomUUID} from 'node:crypto';
import {pair,activate} from './lab.mjs';
import {withClients} from './locks/probe.mjs';
import {preflight,lit} from './stand.mjs';
import {closePair,evidence} from './checks.mjs';

const levels=['READ COMMITTED','REPEATABLE READ','SERIALIZABLE'];

function measure(e,stage) {
    const tables=['a_change_witness','a_owner_membership','a_hierarchy_membership','a_register_master_guard',
        'a_exchange_key','a_exchange_channel','a_exchange_packet','a_exchange_fingerprint','a_exchange_disclosure',
        'a_exchange_visibility','a_exchange_departure','a_exchange_settlement','a_exchange_audit','test_partner$chngr'];
    const metrics=JSON.parse(e.sql(`SELECT pg_stat_clear_snapshot();
        WITH live(name,n) AS (${tables.map(name=>`SELECT '${name}',count(*) FROM ${name}`).join(' UNION ALL ')})
        SELECT jsonb_object_agg(name,jsonb_build_object('rows',n,'dead',s.n_dead_tup,
            'heap',pg_table_size(c.oid)-coalesce(pg_total_relation_size(NULLIF(c.reltoastrelid,0)),0),
            'toast',coalesce(pg_total_relation_size(NULLIF(c.reltoastrelid,0)),0),
            'indexes',pg_indexes_size(c.oid),'total',pg_total_relation_size(c.oid),
            'ins',s.n_tup_ins,'updates',s.n_tup_upd,'deletes',s.n_tup_del))
        FROM live JOIN pg_class c ON c.relname=live.name AND c.relnamespace=current_schema()::regnamespace
            JOIN pg_stat_user_tables s ON s.relid=c.oid;`));
    assert.equal(Object.keys(metrics).length,tables.length);
    for(const m of Object.values(metrics))assert.equal(m.total,m.heap+m.toast+m.indexes);
    const status=JSON.parse(e.value(`jsonb_build_object('seats',a_tx_last_seat(),'single',(SELECT count(*) FROM a_change_witness WHERE seat=-1),
        'range',(SELECT count(*) FROM a_change_witness WHERE seat>=0),'bodies',(SELECT jsonb_agg(to_jsonb(r)) FROM
        (SELECT outgoing,count(*) AS ids,count(body) AS bodies,sum(octet_length(body)) AS bytes,
            sum(pg_column_size(original_filter)) AS filter_size,sum(pg_column_size(summary)) AS summary_size FROM a_exchange_packet GROUP BY outgoing) r))`));
    evidence(e,'size '+stage,{metrics,status});
}
function report(e,label,times,info) {
    const ordered=times.toSorted((a,b)=>a-b);
    const at=p=>ordered[Math.ceil(p*ordered.length)-1];
    evidence(e,label,{n:times.length,min:ordered[0],median:at(.5),p95:at(.95),max:ordered.at(-1),times,...info});
}
async function probes(a) {
    const settings=JSON.parse(a.value(`jsonb_build_object('version',version(),'connections',current_setting('max_connections'),
        'workers',current_setting('max_worker_processes'),'vacuum',current_setting('autovacuum_worker_slots'),
        'wal',current_setting('max_wal_senders'),'last',a_tx_last_seat())`));
    evidence(a,'limits',settings);
    measure(a,'initial');
    // Allocate a bounded family of synthetic resources, separate from
    // actual object locks. Keep physical clients open to reuse their seats.
    await withClients(a,3,async(x,y,w)=>{
        const pair=[x,y];
        const keys=(i,n)=>`ARRAY(SELECT a_tx_key(1,'cost-probe',to_jsonb(j)) FROM generate_series(${i},${i+n-1}) j)`;
        for(const span of [false,true])for(const size of [8,64,256]) {
            const insert=`SELECT a_tx_mark(${keys(1,size)},${span});`;
            for(const repeat of [false,true]){
                await x.query(insert+' SELECT pg_stat_force_next_flush();');
                measure(a,'marks '+[span,size,repeat].join('/'));
            }
        }
        for(const iso of levels) {
            for(const span of [false,true])for(const count of [1,2])for(const held of [false,true]){
                const sql=`SELECT a_tx_check(${keys(1,8)},${span});`;
                const clients=pair.slice(0,count);
                const begin='BEGIN ISOLATION LEVEL '+iso+'; SELECT pg_current_snapshot();';
                const round=async(c,query)=>c.query(held?query:begin+query+'COMMIT;');
                if(held)await Promise.all(clients.map(c=>c.query(begin)));
                const times=[];
                let waits=0;
                for(let i=-2;i<10;i++){
                    const start=performance.now();
                    const running=Promise.all(clients.map(c=>round(c,sql)));
                    const waiting=w.query("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name IN ('probe_c0','probe_c1') AND wait_event_type='Lock';");
                    await running;
                    if(i>=0)times.push(performance.now()-start);
                    waits+=Number(await waiting);
                }
                if(held)await Promise.all(clients.map(c=>c.query('COMMIT;')));
                report(a,'checks',times,{iso,held,span,count,waits});
            }
        }
    });
    measure(a,'checked');
}

async function operations(a,b) {
    let id=0;
    await withClients(a,3,async(x,y,o)=>{
        for(const iso of levels){
            for(const count of [1,2]){
                const clients=[x,y].slice(0,count);
                const keys=await Promise.all(clients.map(c=>c.query(`SELECT pg_temp.write_obj('test_partner','{"-3":"P${++id}"}');`)));
                for(const mode of ['repeat','create','delete']){
                    const times=[];
                    let aborted=0,waits=0;
                    for(let round=-1;round<6;round++){
                        const jobs=clients.map((c,i)=>{
                            const ref=lit(keys[i]);
                            const write=mode==='repeat'?`pg_temp.write_obj('test_partner',
                                (SELECT jsonb_build_object('-1',ref$,'-16',version$,'-3',code$,'-2','edit${round}') FROM test_partner WHERE ref$=${ref}))`
                                :mode==='create'?`pg_temp.write_obj('test_partner','{"-3":"P${++id}"}')`
                                :`pg_temp.delete_obj('test_partner',${ref})`;
                            // Record serialization failures at statement or commit.
                            // Keep the same backend seat. Never resubmit the operation.
                            return [c,`BEGIN ISOLATION LEVEL ${iso};
\\set ON_ERROR_STOP off
SELECT ${write};
\\if :ERROR
\\echo FAILED :SQLSTATE
ROLLBACK;
\\else
COMMIT;
\\if :ERROR
\\echo FAILED :SQLSTATE
\\endif
\\endif
\\set ON_ERROR_STOP on`];
                        });
                        const begin=performance.now();
                        const p=Promise.all(jobs.map(([c,sql])=>c.query(sql)));
                        const wait=o.query("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name IN ('probe_c0','probe_c1') AND wait_event_type='Lock';");
                        const refs=await p;
                        if(round>=0)times.push(performance.now()-begin);
                        waits+=Number(await wait);
                        for(const [j,ref] of refs.entries()) {
                            if(ref.includes('FAILED')) {
                                assert.match(ref,/FAILED 40001$/);
                                aborted++;
                            } else if(mode==='create')keys[j]=ref;
                            else if(mode==='delete')assert.equal(ref,'t');
                            else assert.equal(ref,keys[j]);
                        }
                        if(mode==='delete'){
                            for(const [j,c] of clients.entries())keys[j]=await c.query(`SELECT pg_temp.write_obj('test_partner','{"-3":"P${++id}"}');`);
                        }
                    }
                    report(a,'object '+mode,times,{iso,count,waits,aborted});
                }
                await Promise.all(clients.map(c=>c.query('SELECT pg_stat_force_next_flush();')));
                measure(a,'objects '+iso+' '+count);
            }
        }
    });
    const timings={};
    function timed(label,task) {
        const start=performance.now();
        const result=task();
        (timings[label]??=[]).push(performance.now()-start);
        return result;
    }
    for(let i=0;i<5;i++){
        a.write('test_partner',{'-3':'F'+i,'-2':'Message '+i});
        const request=randomUUID();
        const packet=timed('issue',()=>a.export({request}));
        assert.equal(timed('reissue',()=>a.export({request})),packet);
        measure(a,'issued '+i);
        timed('apply',()=>b.import(packet));
        measure(b,'read '+i);
        const ack=b.export();
        timed('ack',()=>a.import(ack));
        a.export({request,error:/export_released/});
        measure(a,'ack '+i);
    }
    for(const [k,times] of Object.entries(timings))report(a,k,times.slice(1),{warmup:times[0]});
    closePair(a,b,'disconnect');
    measure(a,'closed');
    activate(a,b);
    measure(a,'reopened');
}

// Count INSERT/UPDATE/DELETE in the transaction. A post-commit count alone
// cannot show guards that the delete path creates and removes in one call.
async function membership(a) {
    const tables=['a_owner_membership','a_hierarchy_membership','a_register_master_guard'];
    const width=Number(a.value('a_tx_last_seat()'))+1;
    await withClients(a,1,async c=>{
        const counts=tables.map(t=>`jsonb_build_array(pg_stat_get_xact_tuples_inserted('${t}'::regclass),
            pg_stat_get_xact_tuples_updated('${t}'::regclass),pg_stat_get_xact_tuples_deleted('${t}'::regclass))`).join(',');
        const owner=await c.query(`SELECT pg_temp.write_obj('test_partner','{"-3":"OWNER"}');`);
        for(const iso of levels)for(const load of [false,true])for(const hierarchy of [false,true]){
            const table=hierarchy?'test_folder':'test_partner';
            const fields=hierarchy?{'-8':owner,'-7':false,'-3':'FOLDER'}:{'-3':'DELETE'};
            const times=[];
            let last;
            for(let i=-1;i<5;i++){
                const ref=await c.query(`SELECT pg_temp.write_obj('${table}',${lit(JSON.stringify(fields))});`);
                const start=performance.now();
                const result=await c.query(`BEGIN ISOLATION LEVEL ${iso};
                    SELECT jsonb_build_array(${counts});
                    SELECT pg_temp.delete_obj('${table}',${lit(ref)},${load});
                    SELECT jsonb_build_array(${counts}); COMMIT;`);
                if(i>=0)times.push(performance.now()-start);
                const [before,removed,metrics]=result.trim().split(/\r?\n/);
                assert.equal(removed,'t');
                // Session statistics can still include preceding committed work.
                const base=JSON.parse(before);
                last=JSON.parse(metrics).map((v,j)=>v.map((n,k)=>n-base[j][k]));
                const touches=last.map(([ins,upd])=>ins+upd);
                const expect=!load&&iso!=='READ COMMITTED'?width:0;
                assert.equal(touches[hierarchy?1:0],expect);
                assert.equal(touches[hierarchy?0:1],0);
                assert.equal(touches[2],hierarchy?0:2*expect);
            }
            report(a,'membership',times,{iso,load,table,tables,last,width});
        }
    });
    measure(a,'membership');
}

// One stream issues a message and gets an empty receipt. Two streams use
// opposite directions on the same channel with distinct logical keys.
// Run the legs in lockstep. Each client stays on its physical connection.
async function traffic(a,b) {
    const offer=JSON.parse(a.setup('offer'));
    evidence(a,'offer for protocol checks',{offer});
    await withClients(a,2,async(x,observer)=>withClients(b,1,async y=>{
        const actors=[x,y];
        let serial=0;
        const state=async(c,sql)=>c.query('SELECT '+sql+';');
        const issue=c=>`pg_temp.export_message(${c.e.p},${c.e.remote},${lit(c.e.cycle)},${lit(randomUUID())})`;
        for(const iso of levels)for(const held of [false,true])for(const count of [1,2]){
            const senders=actors.slice(0,count);
            const receivers=[y,x].slice(0,count);
            const samples={},waits={},delays={};
            const batch=async(phase,clients,commands,round)=>{
                const begin=performance.now();
                if(held){
                    await Promise.all(clients.map(c=>c.query(`BEGIN ISOLATION LEVEL ${iso}; SELECT pg_current_snapshot();`)));
                    await delay(25);
                }
                const start=performance.now();
                const running=Promise.all(clients.map((c,i)=>c.query(
                    (held?'':'BEGIN ISOLATION LEVEL '+iso+';')+'SELECT '+commands[i]+'; COMMIT;')));
                const pending=observer.query(`SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock'
                    AND pid IN (${clients.map(c=>c.pid).join(',')});`);
                const results=await running;
                if(round>=0){
                    (samples[phase]??=[]).push(performance.now()-start);
                    (delays[phase]??=[]).push(start-begin);
                }
                waits[phase]=(waits[phase]??0)+Number(await pending);
                return results;
            };
            for(let round=-1;round<5;round++){
                const codes=senders.map(()=> 'S'+(++serial));
                const refs=await batch('insert',senders,codes.map(code=>`pg_temp.write_obj('test_partner','{"-3":"${code}"}')`),round);
                const changed=await batch('update',senders,refs.map(ref=>`pg_temp.write_obj('test_partner',
                    (SELECT jsonb_build_object('-1',ref$,'-16',version$,'-3',code$,'-2','Changed') FROM test_partner WHERE ref$=${lit(ref)}))`),round);
                assert.deepEqual(changed,refs);
                for(const remove of [false,true]){
                    if(remove){
                        const removed=await batch('delete',senders,refs.map(ref=>`pg_temp.delete_obj('test_partner',${lit(ref)})`),round);
                        assert(removed.every(v=>v==='t'));
                    }
                    const messages=await batch(remove?'issue deletion':'issue object',senders,senders.map(issue),round);
                    for(const body of messages)assert(JSON.parse(body).items.some(row=>row.kind===(remove?'deletion':'object')));
                    const replies=await batch(remove?'read deletion':'read object',receivers,
                        messages.map(s=>`pg_temp.import_message('exchange_nodes',${lit(s)})`),round);
                    for(const reply of replies)assert.equal(JSON.parse(reply).status,'accepted');
                    if(count===1){
                        const ack=await state(y,issue(y));
                        assert.equal(JSON.parse(ack).items.length,0);
                        const [result]=await batch('ack',senders,[`pg_temp.import_message('exchange_nodes',${lit(ack)})`],round);
                        assert.equal(JSON.parse(result).status,'accepted');
                    }
                    if(iso===levels[0]&&!held&&count===1&&round===0)
                        evidence(a,'protocol packet',{message:JSON.parse(messages[0]),result:JSON.parse(replies[0])});
                }
            }
            for(const [phase,times] of Object.entries(samples))
                report(a,'traffic '+phase,times,{iso,held,count,waits:waits[phase],setup:delays[phase]});
            await Promise.all(actors.map(c=>c.query('SELECT pg_stat_force_next_flush();')));
            measure(a,'traffic '+[iso,held,count].join('/'));
        }
    }));
}

const t=preflight();
await pair(t,async(a,b)=>{
    await probes(a);
    await operations(a,b);
    await membership(a);
});
await pair(t,traffic);
assert.deepEqual(preflight(false).oids,t.oids);
