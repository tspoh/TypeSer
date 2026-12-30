// Run from the source checkout with the release commits, PostgreSQL 18 and Maven available.
// Only the cluster created by this process can be targeted.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync,unlinkSync} from 'node:fs';
import {createServer} from 'node:net';
import path from 'node:path';
import {cleanLibpqEnv,resolvePostgres18Binaries} from './run-demo-postgres-suite.mjs';
import {exact,runUpgrade,snapshot,usingSchema} from './exchange/migration-fixtures.mjs';
import {preAccounting} from './exchange/released.mjs';
import {accountingTarget,transition,migrationFresh,migrationData,migrationRestore,migrationJdbc,migrationRefusals} from './exchange/migration.mjs';
import {migrationInterrupt,migrationRaces} from './exchange/migration-races.mjs';
import {releaseUpgrade} from './exchange/plan-graph.mjs';
import {releaseCancellation} from './exchange/release-cancel.mjs';
import {accountingPublication,exchangeRestore} from './exchange/accounting-upgrade.mjs';
import {compatibility} from './exchange/publication.mjs';

async function freePort(host) {
    const server=createServer();
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,host,resolve));
    const port=server.address().port;
    await new Promise(resolve=>server.close(resolve));
    return port;
}

async function matrix(t) {
    for(const shared of [false,true]){
        await usingSchema(t,true,s=>{
            const before=snapshot(t,s,'before exchange');
            for(const mode of ['check','apply'])runUpgrade(t,{...accountingTarget(t,s),mode},/upgrade_incompatible_a_type_typ/);
            exact(before,snapshot(t,s,'exchange step required'));
            transition(t,s,shared);
            transition(t,s,shared,true);
        },shared);
        await usingSchema(t,preAccounting(),s=>{
            for(const profile of ['qa','prod']){
                const settings={...accountingTarget(t,s),profile};
                runUpgrade(t,settings,shared?'insert_before_shared_scalar':'append_accounting_register',
                    ['-c',"SET typeser.environment='"+profile+"'"]);
            }
            transition(t,s,shared,true);
        },shared);
    }
}

async function main(groups) {
    const tests={matrix,accountingPublication,exchangeRestore,migrationFresh,compatibility,migrationJdbc,migrationData,migrationRestore,
        migrationRefusals,migrationInterrupt,migrationRaces,releaseUpgrade,releaseCancellation,
        refusals:t=>migrationRefusals(t,preAccounting()),interruption:t=>migrationInterrupt(t,preAccounting()),
        races:t=>migrationRaces(t,preAccounting())};
    if(!groups.length)groups=Object.keys(tests);
    for(const key of groups)assert(Object.hasOwn(tests,key),'Unknown test '+key);
    const {psql,initdb,pgCtl,version}=resolvePostgres18Binaries();
    assert.match(version,/\b18\./);
    const host='127.0.0.1',run=randomUUID(),pgport=await freePort(host);
    const t={host,run,pgport,database:'accounting_test',user:'upgrade_owner',cluster:'upgrade_'+run.replaceAll('-','')};
    process.env.TYPESER_APPS_FILE=path.resolve('common-resources/typeser-demo-apps.json');
    const env=cleanLibpqEnv(process.env);
    for(const key of Object.keys(process.env))if(/^pg/i.test(key))delete process.env[key];
    if(path.isAbsolute(psql))process.env.PATH=path.dirname(psql)+path.delimiter+process.env.PATH;
    mkdirSync('.local',{recursive:true});
    assert.equal(realpathSync('.local'),path.resolve('.local'));
    const dir=mkdtempSync(path.resolve('.local','accounting-upgrade-'));
    const data=path.join(dir,'data'),pw=path.join(dir,'pw'),stand=path.join(dir,'stand.json');
    const password=randomBytes(24).toString('hex');
    const execute=(exe,args,options={})=>execFileSync(exe,args,{env,windowsHide:true,stdio:'pipe',...options});
    let started=false;
    try {
        writeFileSync(pw,password,{flag:'wx',mode:0o600});
        execute(initdb,['-D',data,'-U',t.user,'--no-locale','-E','UTF8','-A','scram-sha-256','--pwfile',pw]);
        unlinkSync(pw);
        execute(pgCtl,['-D',data,'-l',path.join(dir,'server.log'),'-w','-o',
            `-p ${pgport} -h ${host} -c cluster_name=${t.cluster} -c max_locks_per_transaction=512`,'start'],{stdio:'ignore'});
        started=true;
        Object.assign(process.env,{PGPASSWORD:password,PGCONNECT_TIMEOUT:'5',PGCLIENTENCODING:'UTF8',PGSSLMODE:'disable',PSQL:psql});
        const sql=(database,...args)=>execute(psql,['-XwqAt','-v','ON_ERROR_STOP=1','-h',host,'-p',String(pgport),
            '-U',t.user,'-d',database,...args],{env:process.env});
        sql('postgres','-c','CREATE ROLE r1_runtime NOLOGIN NOINHERIT','-c','CREATE DATABASE '+t.database);
        sql(t.database,'-f','src/sql/bootstrap/0100-app.sql');
        writeFileSync(stand,JSON.stringify(t),{flag:'wx',mode:0o600});
        process.env.TYPESER_UPGRADE_STAND=stand;
        console.log('Disposable',version,t.cluster,pgport);
        for(const group of groups){
            console.log('BEGIN',group);
            if(group==='exchangeRestore')await exchangeRestore(t,{dir,pgCtl,freePort});
            else await tests[group](t);
            console.log('PASS',group);
        }
    } finally {
        if(started)execute(pgCtl,['-D',data,'-w','-m','fast','stop'],{stdio:'ignore'});
        assert.equal(realpathSync(dir),dir);
        rmSync(dir,{recursive:true,force:true,maxRetries:3});
    }
}

await main(process.argv.slice(2));
