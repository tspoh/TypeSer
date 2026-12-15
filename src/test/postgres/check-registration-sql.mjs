import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {physicalToolFile} from '../../tooling/toolchain-provider.ts';

/** Live, explicitly guarded, rollback-only fixture for the owning registration SQL. No bootstrap/reset. */
async function main(){
    const paths=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(paths.root,path.resolve(process.cwd()));
    const options=new Map();
    for(let i=2;i<process.argv.length;i+=2){const key=process.argv[i],value=process.argv[i+1];assert.ok(['--psql','--database','--cluster','--oid'].includes(key)&&value&&!options.has(key));options.set(key,value);}
    assert.equal(options.size,4,'Supply --psql, --database, --cluster and --oid for the disposable database');
    const database=options.get('--database');
    const port=process.env.PGPORT ?? '5432';
    assert.match(port,/^[1-9][0-9]{0,4}$/);
    assert.ok(Number(port)<=65535,'Invalid PostgreSQL port');
    assert.match(database,/^[a-z][a-z0-9_.-]{0,62}$/);
    assert.match(options.get('--cluster'),/^[1-9][0-9]{0,19}$/);assert.match(options.get('--oid'),/^[1-9][0-9]{0,9}$/);
    const executable=physicalToolFile(options.get('--psql'));assert.equal(path.win32.basename(executable).toLowerCase(),'psql.exe');
    const user=process.env.PGUSER,password=process.env.PGPASSWORD;assert.ok(user&&password&&user.length<=4096&&password.length<=4096);
    const directory='.local/verification/registration-sql-'+randomUUID();paths.mkdir(directory);const home=paths.mkdir(directory+'/home');
    const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:path.dirname(executable)+path.delimiter+path.join(process.env.SystemRoot,'System32'),
        USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,PGHOST:'localhost',PGPORT:port,PGDATABASE:database,PGUSER:user,PGPASSWORD:password,
        PGAPPNAME:'T2-registration-sql-fixture',PGCONNECT_TIMEOUT:'10',PGOPTIONS:'-c statement_timeout=10000 -c lock_timeout=5000',PGPASSFILE:path.join(home,'unused-passfile')};
    const sqlPath='src/sql/bootstrap/0200-register-applications.sql',sql=readFileSync(paths.file(sqlPath),'utf8');
    const hash=value=>createHash('sha256').update(value).digest('hex'),sqlSha256=hash(sql),inputBefore=paths.inputs(),checks=[],records=[],children=[];
    const check=(name,value=true)=>{assert.ok(value,name);checks.push(name);};
    const safe=value=>value.split(password).join('[database-password]').split(user).join('[database-user]');
    function start(name){
        const args=['-X','-w','-A','-t','-q','-h','localhost','-p',port,'-d',database,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
        const child=spawn(executable,args,{cwd:paths.root,env,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
        let stdout='',stderr='',failure=null;const waiters=new Set(),events=[],closed=Promise.withResolvers();
        const wake=()=>{for(const fn of [...waiters])fn();};
        child.stdout.on('data',bytes=>{if(Buffer.byteLength(stdout)+bytes.length>1048576)failure='fixture_output_limit';else stdout+=bytes.toString('utf8');wake();});
        child.stderr.on('data',bytes=>{if(Buffer.byteLength(stderr)+bytes.length>131072)failure='fixture_output_limit';else stderr+=bytes.toString('utf8');});
        child.once('error',()=>{failure='fixture_spawn_failed';wake();});
        const result={name,args,executable,executableSha256:hash(readFileSync(executable)),started:new Date().toISOString(),ended:false};
        child.stdin.on('error',()=>{if(!result.ended){failure='fixture_pipe_failed';wake();}});
        child.once('close',(code,signal)=>{Object.assign(result,{finished:new Date().toISOString(),code,signal,stdout:safe(stdout),stderr:safe(stderr),failure,ended:true});
            paths.writeNew(directory+'/'+name+'.json',result);records.push(result);closed.resolve(result);wake();});
        const api={send:text=>child.stdin.write(text),end:text=>{if(!child.stdin.destroyed&&!child.stdin.writableEnded)child.stdin.end(text);},closed:closed.promise,
            async tag(tag){return new Promise((resolve,reject)=>{
                const done=(error,value)=>{clearTimeout(timer);waiters.delete(scan);error?reject(error):resolve(value);};
                const scan=()=>{if(failure){done(new Error(failure));return;}const line=stdout.split(/\r?\n/).find(line=>line.startsWith('T2_REG_'+tag+' '));
                    if(line){try{done(null,JSON.parse(line.slice(('T2_REG_'+tag+' ').length)));}catch{done(new Error('fixture_output_invalid'));}}
                    else if(result.ended)done(new Error('fixture_stage_unconfirmed'));
                };
                const timer=setTimeout(()=>done(new Error('fixture_stage_timeout')),15000);waiters.add(scan);scan();
            })}};
        children.push(api);return api;
    }
    function guard(otherPid=0){
        assert.ok(Number.isSafeInteger(otherPid)&&otherPid>=0);
        return "DO $guard$ BEGIN IF current_database()<>'"+database+"' OR (SELECT oid::text FROM pg_database WHERE datname=current_database())<>'"+options.get('--oid')+"'"
            +" OR inet_server_port()<>"+port+" OR host(inet_server_addr()) NOT IN ('127.0.0.1','::1') OR (SELECT system_identifier::text FROM pg_control_system())<>'"+options.get('--cluster')+"' OR current_setting('server_version_num')::integer<>180006 OR pg_is_in_recovery()"
            +" OR NOT EXISTS(SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba WHERE d.datname=current_database() AND r.rolname=current_user)"
            +" OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND pid<>"+otherPid+")"
            +" OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='r1_runtime' AND NOT(rolsuper OR rolinherit OR rolcreaterole OR rolcreatedb OR rolcanlogin OR rolreplication OR rolbypassrls))"
            +" OR NOT pg_has_role(current_user,'r1_runtime','SET') THEN RAISE EXCEPTION 'registration_fixture_target_refused'; END IF; END; $guard$;\n";
    }
    function observation(tag){
        assert.match(tag,/^[a-z]+$/);
        return "SELECT 'T2_REG_"+tag+" '||json_build_object('database',current_database(),'oid',(SELECT oid::text FROM pg_database WHERE datname=current_database()),"
            +"'cluster',(SELECT system_identifier::text FROM pg_control_system()),'pid',pg_backend_pid(),'tx',pg_current_xact_id_if_assigned()::text,"
            +"'schemas',(SELECT coalesce(json_agg(json_build_object('id',id,'localNumber',local_number,'authOrigin',auth_origin) ORDER BY id),'[]'::json) FROM ONLY app.entity_schema),"
            +"'entries',(SELECT coalesce(json_agg(json_build_object('id',id,'siteId',site_id,'schema',schema,'requestMode',request_mode,'origin',origin,'deleted',deleted) ORDER BY id),'[]'::json) FROM ONLY app.entity_root_entry_point),"
            +"'locks',(SELECT count(*) FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='relation' AND mode='ShareRowExclusiveLock' AND granted AND relation IN ('app.entity_schema'::regclass,'app.entity_root_entry_point'::regclass)),"
            +"'tempInput',to_regclass('pg_temp.r1_registration_input') IS NOT NULL,"
            +"'role',(SELECT json_build_array(rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls) FROM pg_roles WHERE rolname='r1_runtime'),"
            +"'canSet',pg_has_role(current_user,'r1_runtime','SET'),'otherDatabases',(SELECT md5(coalesce(string_agg(oid::text||':'||datname||':'||datdba::text||':'||coalesce(datacl::text,''),'|' ORDER BY oid),'')) FROM pg_database WHERE datname<>current_database()))::text;\n";
    }
    async function observe(name,otherPid=0){
        const worker=start(name);worker.end('BEGIN READ ONLY;\n'+guard(otherPid)+observation('snapshot')+'ROLLBACK;\n');
        const value=await worker.tag('snapshot'),result=await worker.closed;assert.equal(result.code,0);assert.equal(result.signal,null);assert.equal(result.failure,null);return value;
    }
    const A='fixture_a',B='fixture_b',schemas=[{id:A,localNumber:1,authOrigin:null},{id:B,localNumber:2,authOrigin:null}];
    const entries=[{id:0,siteId:1,schema:null,requestMode:null,origin:null},{id:2010,siteId:1,schema:A,requestMode:'corp',origin:null},{id:2020,siteId:1,schema:B,requestMode:'corp',origin:null}];
    function input(requiredSchemas=[A,B],requiredEntries=[0,2010,2020],permittedSchemas=requiredSchemas,permittedEntries=requiredEntries){
        return{format:1,database,expectedSchemas:schemas,expectedEntries:entries,requiredSchemaIds:requiredSchemas,requiredEntryIds:requiredEntries,permittedInsertSchemaIds:permittedSchemas,permittedInsertEntryIds:permittedEntries};
    }
    function seed(ids){
        let text='';for(const id of ids){const row=schemas.find(row=>row.id===id);text+="INSERT INTO app.entity_schema(id,local_number,auth_origin) VALUES('"+row.id+"',"+row.localNumber+",NULL);\n";}
        for(const row of entries.filter(row=>ids.includes(row.schema)||ids.length===2&&row.id===0))
            text+="INSERT INTO app.entity_root_entry_point(id,site_id,schema,request_mode,origin) VALUES("+row.id+","+row.siteId+","+(row.schema?"'"+row.schema+"'":'NULL')+","+(row.requestMode?"'"+row.requestMode+"'":'NULL')+",NULL);\n";
        return text;
    }
    const cases=[
        {name:'equal',payload:input(),schemaIds:[A,B],entryIds:[0,2010,2020]},
        {name:'two-digit-numbers',payload:{...input(),expectedSchemas:[{...schemas[0],localNumber:10},{...schemas[1],localNumber:99}]},
            schemaIds:[A,B],entryIds:[0,2010,2020]},
        {name:'selected-subset',payload:input([A],[0,2010]),schemaIds:[A],entryIds:[0,2010]},
        {name:'permitted-proper-subset',payload:input([A,B],[0,2010,2020],[A],[0,2010]),seed:[B],schemaIds:[A,B],entryIds:[0,2010,2020]},
        {name:'permitted-empty',payload:input([A,B],[0,2010,2020],[],[]),seed:[A,B],schemaIds:[A,B],entryIds:[0,2010,2020]},
        {name:'invalid-schema-subset',payload:input([A],[0,2010],[A,B],[0,2010]),invalid:/P0001: Permitted insertion must be required by this registration input/},
        {name:'invalid-entry-subset',payload:input([A],[0,2010],[A],[0,2010,2020]),invalid:/P0001: Permitted insertion must be required by this registration input/},
        ...[0,100].map(localNumber=>({
            name:'invalid-number-'+localNumber,
            payload:{...input([A],[0,2010]),expectedSchemas:[schemas[0],{...schemas[1],localNumber}]},
            invalid:/P0001: Invalid expected schema fields/
        })),
        {name:'caller-failure',payload:input(),schemaIds:[A,B],entryIds:[0,2010,2020],callerFailure:true}
    ];
    let baseline=null,status='FAILED',failure=null,failureDetail=null;
    try{
        baseline=await observe('baseline');assert.deepEqual(baseline.schemas,[]);assert.deepEqual(baseline.entries,[]);assert.equal(baseline.tempInput,false);
        for(const test of cases){
            const worker=start(test.name),payload=JSON.stringify(test.payload).replaceAll("'","''");
            worker.send("BEGIN;\n"+guard()+"CREATE TEMP TABLE r1_registration_input(payload jsonb NOT NULL) ON COMMIT DROP;\n"
                +"INSERT INTO pg_temp.r1_registration_input VALUES('"+payload+"'::jsonb);\n"+(test.seed?seed(test.seed):'')+observation('before')+sql+'\n'+observation('after'));
            const before=await worker.tag('before');assert.ok(before.tx);assert.equal(before.tempInput,true);
            if(test.invalid){
                worker.end('ROLLBACK;\n');const result=await worker.closed;assert.notEqual(result.code,0);assert.equal(result.signal,null);
                assert.match(result.stderr,test.invalid);
                assert.ok(!result.stdout.includes('T2_REG_after '));check(test.name+' rejects the expected invalid input');
            }else{
                const after=await worker.tag('after');assert.equal(after.tx,before.tx);assert.equal(after.pid,before.pid);assert.equal(after.locks,2);assert.equal(after.tempInput,true);
                assert.deepEqual(after.schemas,test.payload.expectedSchemas.filter(row=>test.schemaIds.includes(row.id)));
                assert.deepEqual(after.entries,entries.filter(row=>test.entryIds.includes(row.id)).map(row=>({...row,deleted:false})));
                const outside=await observe(test.name+'-uncommitted',after.pid);assert.deepEqual(outside.schemas,[]);assert.deepEqual(outside.entries,[]);
                check(test.name+' preserves caller transaction, both locks and uncommitted visibility');
                worker.end(test.callerFailure?'SELECT 1/0;\n':'ROLLBACK;\n'+observation('rolledback'));
                const result=await worker.closed;assert.equal(result.signal,null);
                if(test.callerFailure){assert.notEqual(result.code,0);assert.match(result.stderr,/22012/);}
                else{assert.equal(result.code,0);const rolledback=await worker.tag('rolledback');assert.deepEqual(rolledback.schemas,[]);assert.deepEqual(rolledback.entries,[]);assert.equal(rolledback.tempInput,false);assert.equal(rolledback.locks,0);}
            }
            const outside=await observe(test.name+'-closed');assert.deepEqual(outside.schemas,[]);assert.deepEqual(outside.entries,[]);assert.deepEqual(outside.role,baseline.role);assert.equal(outside.canSet,baseline.canSet);assert.equal(outside.otherDatabases,baseline.otherDatabases);
            check(test.name+' leaves no persisted registrations or role/other-database drift');
        }
        assert.equal(hash(readFileSync(paths.file(sqlPath),'utf8')),sqlSha256);assert.deepEqual(paths.inputs(),inputBefore);status='PASS';
    }catch(error){failure=error instanceof Error&&/^[a-z_]+$/.test(error.message)?error.message:'registration_fixture_failed';failureDetail=error instanceof Error?{name:error.name,message:safe(error.message)}:null;}
    finally{
        for(const child of children)child.end('ROLLBACK;\n');
        await Promise.all(children.map(child=>child.closed));
        paths.writeNew(directory+'/result.json',{status,failure,failureDetail,checks,cases:cases.map(test=>({name:test.name,payload:test.payload})),sql:{path:sqlPath,sha256:sqlSha256},target:{host:'localhost',port:5432,database,cluster:options.get('--cluster'),oid:options.get('--oid')},baseline,
            records:records.map(record=>({name:record.name,code:record.code,signal:record.signal})),credentials:'process environment only; never argv/output',owningSqlExecuted:true,rollbackOnly:true,DDLBootstrap:false,reset:false,productSourceEdits:false});
    }
    console.log(JSON.stringify({status,checks:checks.length,cases:cases.length,report:paths.file(directory+'/result.json')}));if(status!=='PASS')process.exitCode=1;
}
main().catch(()=>{console.error('registration_fixture_setup_failed');process.exitCode=1;});

