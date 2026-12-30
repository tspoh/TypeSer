import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
import {session,db,lit} from './stand.mjs';
import {at,facts,publication,use} from './publication.mjs';
import {materialize} from './materialize.mjs';
import {accountingTarget} from './migration.mjs';
import {preAccounting} from './released.mjs';
import {added,command,exact,migrationFile,params,runUpgrade,snapshot,usingSchema} from './migration-fixtures.mjs';

async function connected(t,callback) {
    const first=await session(t);
    try {
        const pid=Number(await first.query('SELECT pg_backend_pid();'));
        assert(Number.isSafeInteger(pid) && pid>0);
        await callback(first,pid);
    } finally {await first.close();}
}

// Pause the delivered psql file at the transaction boundary. This is only
// used for fault injection and for controlling which backend acquires first.
async function hold(c,settings) {
    const script=readFileSync(migrationFile(settings),'utf8').replaceAll('\r\n','\n');
    const cut=script.indexOf('\nCOMMIT;');
    assert(cut>script.indexOf('END\n$upgrade$;') && cut>0);
    const vars=Object.entries(settings).map(([key,value])=>{
        assert(/^[a-z0-9_]+$/.test(key) && /^[a-zA-Z0-9_.\/-]+$/.test(String(value)));
        return '\\set '+key+' '+value;
    });
    const label=settings.profile?'md_accounting_register':'md_exchange_plan';
    if(settings.profile)await c.query("SET typeser.environment='dev';");
    const status=await c.query(vars.join('\n')+'\n'+script.slice(0,cut)+`
        SELECT current_setting('typeser.upgrade_result')::json->>'action',
          count(*) FROM pg_enum WHERE enumtypid=${settings.type_oid} AND enumlabel=${lit(label)};`);
    assert.equal(status,'applied|1');
    return script.slice(cut);
}

async function waitFor(t,holder,waiter) {
    const predicate=typeof waiter==='number'?'a.pid='+waiter:'a.application_name='+lit(waiter);
    const start=Date.now();
    while(Date.now()-start<3500) {
        const observed=db(t,`SELECT json_build_object('holder',h.pid,'waiter',a.pid,'kind',w.locktype,
            'mode',w.mode,'key',ARRAY[w.classid,w.objid,w.objsubid::oid],'event',a.wait_event)
            FROM pg_locks w JOIN pg_stat_activity a ON w.pid=a.pid
            JOIN pg_locks h USING(locktype,database,classid,objid,objsubid)
            WHERE ${predicate} AND h.pid=${holder} AND h.granted AND NOT w.granted AND w.locktype='advisory'
              AND h.pid=ANY(pg_blocking_pids(w.pid)) AND a.wait_event_type='Lock';`);
        if(observed){
            const match=JSON.parse(observed);
            assert.equal(match.mode,'ExclusiveLock');
            console.log('Publication lock observed',JSON.stringify(match));
            return;
        }
        await pause(25);
    }
    assert.fail('No verified advisory lock wait');
}

async function blockedApply(t,settings,pid,release,expected) {
    const name='apply-'+randomUUID(),start=Date.now();
    const child=spawn('psql',command(t,settings),{windowsHide:true,env:{...process.env,PGAPPNAME:name}});
    let out='',error='';
    child.stdout.setEncoding('utf8').on('data',s=>out+=s);
    child.stderr.setEncoding('utf8').on('data',s=>error+=s);
    const done=new Promise((resolve,reject)=>{
        child.once('error',reject);
        child.once('close',resolve);
    });
    try {
        await waitFor(t,pid,name);
        await release();
    } finally {
        const code=await done;
        console.log('Waiter completed',settings.schema_oid,'exit',code,'elapsed ms',Date.now()-start);
    }
    if(expected instanceof RegExp) {
        assert.equal(await done,3);
        assert.match(error,expected);
        assert.equal(out,'');
        console.log('No success output',error.split('ERROR:').at(-1).trim().split('\n')[0]);
    } else {
        assert.equal(await done,0,error);
        const report=JSON.parse(out);
        assert.equal(report.action,expected);
        console.log('Waiter report',report.action,report.publication);
        return report;
    }
}

export async function migrationInterrupt(t,old=true) {
    const target=old===true?params:accountingTarget;
    const action=old===true?'append_exchange_plan':'append_accounting_register';
    await usingSchema(t,old,async s=>{
        const apply={...target(t,s),mode:'apply'};
        const before=snapshot(t,s,'before interruption');
        await connected(t,async c=>{
            await hold(c,apply);
            assert.equal(facts(t,s).labels,old===true?18:19);
            if(old!==true){
                // A writer cannot cross the enum change, even if it skips the publication lock.
                at(t,s,"SET lock_timeout='500ms'; UPDATE a_auth_user SET dba=dba;",{error:/lock timeout/});
            }
            await c.query('ROLLBACK;');
        });
        exact(before,snapshot(t,s,'DDL aborted before commit'));
        runUpgrade(t,target(t,s),action);
        // Discard the entire response. Recover from an independent connection,
        // without repeating the write or running the publication handlers.
        const lost=spawnSync('psql',command(t,apply),{windowsHide:true,stdio:['ignore','ignore','pipe'],timeout:60000});
        assert.equal(lost.status,0);
        assert.equal(lost.stdout,null);
        const result=runUpgrade(t,target(t,s),'already_updated');
        assert.equal(result.publication,0);
        added(before,snapshot(t,s,'response lost after commit'));
    });
    await usingSchema(t,old,async s=>{
        const config=target(t,s);
        runUpgrade(t,config,action);
        const apply={...config,mode:'apply'};
        const before=snapshot(t,s,'before lock timeout');
        await connected(t,async(c,pid)=>{
            await c.query(use(s)+`BEGIN;
                DO $$ BEGIN PERFORM pg_advisory_xact_lock(hashtext(current_database()),hashtext(current_schema())); END $$;`);
            await blockedApply(t,apply,pid,async()=>{},/lock timeout/);
            exact(before,snapshot(t,s,'timeout'));
            // Simulate a committed change of declarations between check and apply.
            await c.query(`INSERT INTO a_solution_scalar(type_id,domain_name,empty_value,wire_pattern)
                VALUES('1fffe','test_optional_scalar','','.*');`);
            await blockedApply(t,apply,pid,()=>c.query('COMMIT;'),/upgrade_incompatible_a_type_typ/);
        });
        const changed=snapshot(t,s,'after stale check');
        assert.equal(changed.data.a_solution_scalar[0],1);
        changed.data.a_solution_scalar=before.data.a_solution_scalar;
        exact(before,changed);
    });
}

export async function migrationRaces(t,old=true) {
    const target=old===true?params:accountingTarget;
    const next=old===true?preAccounting():false;
    const baseline=await materialize('solutions.demo/empty_template',{release:preAccounting()});
    const model=next?baseline:await materialize('solutions.demo/empty_template');
    // Same schema waits, another schema finishes while both sessions are
    // outstanding. Only the first commit can add a label.
    await usingSchema(t,old,s=>usingSchema(t,old,async neighbor=>{
        const apply={...target(t,s),mode:'apply'};
        const before=snapshot(t,s,'two upgraders');
        const independent=snapshot(t,neighbor,'unrelated');
        await connected(t,async(c,pid)=>{
            const finish=await hold(c,apply);
            const report=await blockedApply(t,apply,pid,async()=>{
                runUpgrade(t,{...target(t,neighbor),mode:'apply'},'applied');
                added(independent,snapshot(t,neighbor,'finished while other schema held'));
                assert.equal(facts(t,s).labels,old===true?18:19);
                const result=JSON.parse(await c.query(finish));
                assert.equal(result.action,'applied');
                console.log('First transaction',pid,result.action,result.publication);
            },'already_updated');
            assert.equal(report.publication,0);
        });
        added(before,snapshot(t,s,'both completed'));
    }));
    await usingSchema(t,old,async s=>{
        const payload=model.payload(s.name);
        publication(t,s,baseline.payload(s.name),{old});
        const apply={...target(t,s),mode:'apply'};
        const before=snapshot(t,s,'old published');
        await connected(t,async(c,pid)=>{
            const finish=await hold(c,apply);
            const evidence=await publication(t,s,payload,{old:next,interleave:sql=>connectedPublication(t,sql,async waiter=>{
                await waitFor(t,pid,waiter);
                const report=JSON.parse(await c.query(finish));
                assert.equal(report.action,'applied');
                assert.equal(report.publication,1);
                console.log('Upgrade before publication',pid,waiter,report.action,report.publication);
            })});
            assert.equal(evidence.post.version,2);
        });
        const middle=snapshot(t,s,'upgrade then publish');
        const labels=structuredClone(middle.labels.a_type_typ);
        if(old===true)assert.equal(labels.splice(18,1)[0][0],'md_exchange_plan');
        else assert.deepEqual(labels.splice(19,2).map(([name])=>name),['md_chart_of_accounts','md_accounting_register']);
        assert.deepEqual(labels,before.labels.a_type_typ);
        assert.deepEqual(middle.types.a_type_typ,before.types.a_type_typ);
        assert.deepEqual(middle.data.app_user,before.data.app_user);
        const evidence=await publication(t,s,payload,{old:next,interleave:async sql=>{
            const c=await session(t);
            try {
                const pid=Number(await c.query('SELECT pg_backend_pid();'));
                const result=await c.query(sql);
                const report=await blockedApply(t,apply,pid,()=>c.query('COMMIT;'),'already_updated');
                assert.equal(report.publication,3);
                console.log('Publication before upgrade',pid,result,report.action,report.publication);
                return result;
            } finally {await c.close();}
        }});
        assert.equal(evidence.post.version,3);
        const after=snapshot(t,s,'publish then upgrade');
        assert.deepEqual(after.labels.a_type_typ,middle.labels.a_type_typ);
        assert.deepEqual(after.data.app_user,middle.data.app_user);
        assert.deepEqual(after.data.a_auth_user,middle.data.a_auth_user);
        assert(facts(t,s).dba);
    });
}

async function connectedPublication(t,sql,release) {
    const c=await session(t);
    try {
        const pid=Number(await c.query('SELECT pg_backend_pid();'));
        const [result]=await Promise.all([c.query(sql),release(pid)]);
        await c.query('COMMIT;');
        return result;
    } finally {await c.close();}
}
