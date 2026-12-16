import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {createHash, randomUUID, randomBytes, timingSafeEqual} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {AppCatalog,registryDigest} from '../../tooling/app-catalog.ts';
import {readLocalDevSettings} from '../../tooling/local-settings.ts';

/** Load the actual declarations; only OS and child boundaries are supplied by the fixture. */
function declarations(source, file, names) {
    const text=fs.readFileSync(source.file(file),'utf8');
    const ast=parse(text,{sourceType:'module',plugins:['typescript']});
    const nodes=ast.program.body.map(node=>node.type==='ExportNamedDeclaration'?node.declaration:node)
        .filter(node=>names.includes(node?.id?.name));
    assert.deepEqual(new Set(nodes.map(node=>node.id.name)),new Set(names));
    return stripTypeScriptTypes(nodes.map(node=>text.slice(node.start,node.end)).join('\n'));
}

function fixture(source, base, name) {
    const directory=source.mkdir(base+'/'+name);
    fs.writeFileSync(path.join(directory,'pom.xml'),'<project/>\n',{flag:'wx'});
    fs.mkdirSync(path.join(directory, 'common-resources'));
    fs.copyFileSync(source.file('common-resources/typeser-demo-apps.json'),path.join(directory,'common-resources/typeser-demo-apps.json'));
    const paths=new LauncherPaths(directory);
    paths.mkdir('scripts/toolchains');paths.mkdir('src/tooling');paths.mkdir('secrets');paths.mkdir('.local/postgres');
    fs.copyFileSync(source.file('src/tooling/launcher-process.ps1'),paths.file('src/tooling/launcher-process.ps1'));
    fs.copyFileSync(source.file('scripts/toolchains/windows-x64.json'),paths.file('scripts/toolchains/windows-x64.json'));
    const pins=paths.read('scripts/toolchains/windows-x64.json');
    for(const pin of pins.tools) {
        // Synthetic OS installation input, never a usable or accepted real tool installation.
        const files=pin.id==='postgresql'?['bin/postgres.exe','bin/pg_ctl.exe','bin/pg_controldata.exe','bin/initdb.exe','bin/psql.exe','bin/createdb.exe']:[pin.executable];
        const directory='.local/toolchains/'+pin.directory;paths.mkdir(directory);
        for(const relative of files) {
            const parent=path.posix.dirname(relative);if(parent!=='.')paths.mkdir(directory+'/'+parent);
            fs.writeFileSync(paths.file(directory+'/'+relative),'synthetic source-check placeholder; never execute\n',{flag:'wx'});
        }
        paths.writeNew(directory+'/.installation.json',{pinsetHash:paths.digest('scripts/toolchains/windows-x64.json'),
            archiveChecksum:pin.checksum,id:pin.id,version:pin.version,files:files.map(file=>({path:file,sha256:paths.digest(directory+'/'+file)}))});
    }
    const target={format:2,root:paths.root,host:'127.0.0.1',port:16432,database:'typeser',owner:'typeser_owner',runtimeRole:'r1_runtime',
        dataDirectory:paths.file('.local/postgres/data'),registrySha256:paths.digest('common-resources/typeser-demo-apps.json')};
    paths.writeNew('.local/postgres/target.json',target);
    paths.writeNew('secrets/dev-secrets.json',{TYPESER_DATABASE_URL:`jdbc:postgresql://${target.host}:${target.port}/${target.database}`,
        TYPESER_DATABASE_USER:target.owner,TYPESER_DATABASE_PASSWORD:'synthetic-password-not-real',TYPESER_DEPLOY_TOKEN:'synthetic-token-not-real'});
    for(const file of ['secrets/postgres-initdb.pw','secrets/postgres.pgpass'])fs.writeFileSync(paths.file(file),'synthetic; never execute\n',{flag:'wx'});
    return {paths,target,pins};
}

function runtime(source, item, scenario={}) {
    const {paths,pins}=item;const runId=randomUUID();const capability='c'.repeat(64);
    const node=pins.tools.find(pin=>pin.id==='node');
    const processBoundary={platform:'win32',pid:98765,execPath:paths.file('.local/toolchains/'+node.directory+'/'+node.executable),
        env:{SystemRoot:'C:\\SyntheticWindows',WINDIR:'C:\\SyntheticWindows',COMSPEC:'C:\\SyntheticWindows\\System32\\cmd.exe'}};
    const calls=[];const trace=[];const children=[];const identities=new Map();let controlPolicyFailure=false;
    identities.set(processBoundary.pid,{pid:processBoundary.pid,parentPid:1,created:'1',executable:processBoundary.execPath,commandLine:'synthetic coordinator'});
    const closed=(child,code=0,signal=null)=>{
        if(child.fixtureClosed)return;child.fixtureClosed=true;identities.delete(child.pid);
        child.emit('exit',code,signal);child.emit('close',code,signal);
    };
    const server=()=>{
        const value=new EventEmitter();value.listen=(_address,callback)=>{queueMicrotask(callback);return value;};
        value.close=callback=>{queueMicrotask(()=>callback?.());return value;};return value;
    };
    const spawn=(executable,args,options)=>{
        calls.push({kind:'spawn',executable,args:[...args],cwd:options.cwd});
        const child=new EventEmitter();child.pid=1000000+children.length;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.connected=true;
        child.unref=()=>trace.push('unref');child.disconnect=()=>{child.connected=false;};child.kill=()=>{throw new Error('fixture_forbids_force_kill');};
        children.push(child);identities.set(child.pid,{pid:child.pid,parentPid:processBoundary.pid,created:String(child.pid),executable,commandLine:args.join(' ')});
        const emit=(message)=>child.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify({root:paths.root,runId,...message})+'\n'));
        const requests=[];child.fixtureRequests=requests;
        child.stdin={write(text){
            if(text.startsWith('HELLO\t')){queueMicrotask(()=>emit({event:'ready'}));return true;}
            assert.ok(text.startsWith('STOP\t'));const requestId=text.trim().split('\t')[2];trace.push('stop:java');requests.push(requestId);
            if(scenario.retryOrLate) {
                if(requests.length===1) {
                    if(scenario.retryOrLate==='retry')queueMicrotask(()=>emit({event:'stop_result',requestId,complete:false,journalComplete:false,reason:'fixture_busy'}));
                } else {
                    queueMicrotask(()=>emit({event:'stop_result',requestId:requests[0],complete:true,journalComplete:true}));
                    setTimeout(()=>{emit({event:'stop_result',requestId,complete:true,journalComplete:true});closed(child);},5);
                }
                return true;
            }
            const message={event:'stop_result',requestId,complete:true,journalComplete:true};
            Object.assign(message,scenario.reply??{});
            if(scenario.missingJournal)delete message.journalComplete;
            if(scenario.wrongRequest)message.requestId=randomUUID();
            if(scenario.nullRequest)message.requestId=null;
            if(scenario.wrongRoot)message.root=paths.root+'-foreign';
            if(scenario.wrongRun)message.runId=randomUUID();
            queueMicrotask(()=>{
                if(!scenario.noAck)emit(message);
                if(scenario.malformedThenValid)emit({event:'stop_result',requestId,complete:true,journalComplete:true});
                if(!scenario.keepRunning)closed(child,scenario.exitCode??0,scenario.signal??null);
            });return true;
        }};
        child.send=message=>{
            assert.equal(message.command,'stop');trace.push('stop:vite');
            queueMicrotask(()=>{child.emit('message',{event:'closed',root:paths.root,runId});closed(child);});
        };
        const name=path.basename(executable).toLowerCase();
        setImmediate(()=>{
            if(args[0]==='fixture-java')return;
            if(args[0]==='fixture-vite'){child.emit('message',{event:'ready',root:paths.root,runId});return;}
            if(name==='powershell.exe'){child.emit('error',new Error('synthetic policy refusal'));return;}
            if(name==='postgres.exe') {
                fs.writeFileSync(paths.file('.local/postgres/data/postmaster.pid'),String(child.pid)+'\n',{flag:'wx'});
                child.stderr.emit('data',Buffer.from('database system is ready to accept connections\n'));return;
            }
            if(name==='initdb.exe'){paths.mkdir('.local/postgres/data');fs.writeFileSync(paths.file('.local/postgres/data/PG_VERSION'),'18\n',{flag:'wx'});}
            let output='';
            if(name==='pg_controldata.exe')output='Database system identifier: 123\n';
            if(name==='psql.exe'&&args.includes('-c')) {
                const sql=args[args.indexOf('-c')+1];
                if(sql.includes('pg_control_system()'))output=scenario.liveIdentity??'123';
                else if(sql.includes("current_user='typeser_owner'"))output=scenario.roleSafety??'fresh_owner';
                else if(sql.includes('FROM pg_roles'))output=scenario.roleSafety??'safe';
                else if(sql.includes('SELECT oid::text'))output=scenario.databaseOid??'42';
            }
            if(output)child.stdout.emit('data',Buffer.from(output));closed(child);
        });
        return child;
    };
    const execFile=(executable,args,options,callback)=>{
        calls.push({kind:'execFile',executable,args:[...args]});
        assert.equal(options.windowsHide,true);
        queueMicrotask(()=>{
            if(path.basename(executable).toLowerCase()==='powershell.exe') {
                assert.ok(args.includes('-File'));assert.ok(!args.includes('-ExecutionPolicy'));assert.ok(!args.includes('Bypass'));
                if(controlPolicyFailure){callback(new Error('synthetic policy refusal'),'');return;}
                const last=args.at(-1);const value=last==='-ListPorts'?{ports:scenario.occupiedPorts??[]}:identities.get(Number(last))??null;
                callback(null,JSON.stringify(value));return;
            }
            if(path.basename(executable).toLowerCase()==='pg_controldata.exe'){callback(null,'Database system identifier: 123\n');return;}
            assert.equal(path.basename(executable).toLowerCase(),'pg_ctl.exe');assert.equal(args[0],'stop');
            assert.equal(args[args.indexOf('-m')+1],'smart');trace.push('stop:postgres');
            const pg=children.find(child=>identities.get(child.pid)?.executable.endsWith('postgres.exe'));
            assert.ok(pg);closed(pg);callback(null,'');
        });
    };
    const environment={...fs,path,createHash,randomUUID,randomBytes,timingSafeEqual,readLocalDevSettings,AppCatalog,registryDigest,LauncherPaths,Buffer,TextDecoder,URL,
        Error,Promise,Set,Map,process:processBoundary,spawn,execFile,createServer:server,setTimeout,clearTimeout};
    const groups=[
        ['src/tooling/launcher-paths.ts',['verifiedManagedTool','verifiedTools']],
        ['src/tooling/launcher-process.ts',['readOsProbe','processIdentity','listeningPorts','sameProcess','OwnedProcess']],
        ['src/tooling/quick-start.ts',['assertPortsFree','ownedEnvironment','safeFailure','capabilityMatches','LauncherCoordinator']],
        ['src/tooling/owned-postgres.ts',['preparedTarget','assertNewCluster','record','postgresEnvironment','startOwnedPostgres']],
        ['src/tooling/launcher-first-start.ts',['openFirstStartUrl']]
    ];
    const names=groups.flatMap(([,names])=>names);
    const api=runInNewContext(groups.map(([file,names])=>declarations(source,file,names)).join('\n')+'\n({'+names.join(',')+'})',environment);
    const tools=api.verifiedTools(paths);
    const coordinator=new api.LauncherCoordinator(paths,capability,runId);
    const javaJob={label:'java',executable:tools.java.executablePath,args:['fixture-java'],cwd:paths.root,env:{},protocol:'stdin'};
    return {api,coordinator,paths,tools,runId,capability,calls,trace,children,identities,javaJob,
        policyFailure(value){controlPolicyFailure=value;},
        async cleanup(){for(const child of children)closed(child);if(coordinator.identity)await coordinator.finish();},
        close(child,code=0,signal=null){closed(child,code,signal);}};
}

async function main() {
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    const base='.local/verification/os02-launcher-source-'+randomUUID();source.mkdir(base);const checks=[];
    const check=async(name,run)=>{await run();checks.push({name,status:'PASS'});};
    for(const file of ['src/tooling/owned-postgres.ts','src/tooling/quick-start.ts','src/tooling/quick-start-host.ts','src/tooling/launcher-process.ts','src/tooling/launcher-first-start.ts','src/test/launcher/check-launcher-source.mjs']) {
        const ast=parse(fs.readFileSync(source.file(file),'utf8'),{sourceType:'module',plugins:file.endsWith('.ts')?['typescript']:[]});
        assert.equal(ast.program.body.some(n=>n.type==='VariableDeclaration'||n.type==='ExportNamedDeclaration'&&n.declaration?.type==='VariableDeclaration'),false,file);
    }
    await check('no new module-level variables',async()=>{});
    for(const variant of ['valid','empty_template','legacy','wal-field','unknown-field','null','array','root','port','data-escape','registry','dirty','linked','ownership']) {
        await check('target '+variant+' is read-only before execution',async()=>{
            const item=fixture(source,base,'target-'+variant);const {paths,target}=item;
            if(variant==='empty_template')paths.mkdir('.local/postgres/data');
            if(variant==='legacy')target.format=1;
            if(variant==='wal-field')target.logicalWalPrepared=true;
            if(variant==='unknown-field')target.extra=true;
            if(variant==='root')target.root+='-foreign';
            if(variant==='port')target.port=5432;
            if(variant==='data-escape')target.dataDirectory=source.file(base);
            if(variant==='registry')fs.writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),'{"drift":true}');
            if(variant==='dirty'){paths.mkdir('.local/postgres/data');fs.writeFileSync(paths.file('.local/postgres/data/keep'),'retain');}
            if(variant==='ownership')paths.writeNew('.local/postgres/ownership.json',{format:1,root:'foreign'});
            if(variant==='linked'){const elsewhere=source.mkdir(base+'/link-target');fs.symlinkSync(elsewhere,target.dataDirectory,'junction');}
            const descriptor=variant==='null'?null:variant==='array'?[]:target;
            fs.writeFileSync(paths.file('.local/postgres/target.json'),JSON.stringify(descriptor));
            const before=fs.readFileSync(paths.file('.local/postgres/target.json'));
            const world=runtime(source,item);
            if(['valid','empty_template'].includes(variant))world.api.assertNewCluster(paths,world.api.preparedTarget(paths));
            else if(['dirty','linked','ownership'].includes(variant))assert.throws(()=>world.api.assertNewCluster(paths,world.api.preparedTarget(paths)),/pgdata_not_empty|linked_path|cluster_ownership_exists/);
            else await assert.rejects(world.api.startOwnedPostgres(world.coordinator,ports=>world.api.assertPortsFree(paths,ports)),/prepared_target_invalid/);
            assert.deepEqual(fs.readFileSync(paths.file('.local/postgres/target.json')),before);assert.equal(world.calls.length,0);
            if(variant==='dirty')assert.equal(fs.readFileSync(paths.file('.local/postgres/data/keep'),'utf8'),'retain');
        });
    }
    await check('linked checkout and restricted ancestors are rejected before traversal',async()=>{
        const item=fixture(source,base,'linked-checkout-target');const link=source.file(base+'/linked-checkout');
        fs.symlinkSync(item.paths.root,link,'junction');assert.throws(()=>new LauncherPaths(link),/linked_path/);
        assert.equal(item.paths.file('.pnpm-store/file'),path.join(item.paths.root,'.pnpm-store','file'));
    });
    await check('legacy nested target is not adopted from format-1 ownership',async()=>{
        const item=fixture(source,base,'legacy-owner');const world=runtime(source,item);
        item.paths.writeNew('.local/postgres/ownership.json',{format:1,root:item.paths.root,runId:randomUUID(),phase:'ready',
            target:{...item.target,format:1,logicalWalPrepared:true},systemIdentifier:'123',databaseOid:'42'});
        const before=fs.readFileSync(item.paths.file('.local/postgres/ownership.json'));
        await assert.rejects(world.api.startOwnedPostgres(world.coordinator,ports=>world.api.assertPortsFree(item.paths,ports)),/partial_or_foreign_cluster/);
        assert.deepEqual(fs.readFileSync(item.paths.file('.local/postgres/ownership.json')),before);assert.equal(world.calls.length,0);
    });
    for(const scenario of [{},{roleSafety:'unsafe'},{liveIdentity:'999'},{occupiedPorts:[16432]}]) {
        await check('actual start job '+JSON.stringify(scenario),async()=>{
            const item=fixture(source,base,'start-'+checks.length);const world=runtime(source,item,scenario);await world.coordinator.listen();
            try {
                const operation=()=>world.api.startOwnedPostgres(world.coordinator,ports=>world.api.assertPortsFree(item.paths,ports));
                if(Object.keys(scenario).length)await assert.rejects(operation(),/prepared_role_or_server_state_unsafe|connected_cluster_identity_mismatch|foreign_port_occupied/);
                else {
                    const record=await operation();assert.equal(record.target.format,2);assert.equal(record.phase,'ready');
                    const init=world.calls.find(call=>path.basename(call.executable)==='initdb.exe');assert.ok(init);
                    assert.ok(init.args.some((arg,i)=>arg==='-c'&&init.args[i+1]==='max_locks_per_transaction=128'));
                    const postgres=world.calls.find(call=>path.basename(call.executable)==='postgres.exe');assert.ok(postgres);
                    assert.ok(!postgres.args.some(arg=>arg.includes('wal_level')));
                    const ownerQuery=world.calls.find(call=>call.args.some(arg=>arg.includes("current_user='typeser_owner'")));
                    assert.ok(ownerQuery.args.some(arg=>arg.includes('NOT pg_is_in_recovery()')));assert.ok(!ownerQuery.args.some(arg=>arg.includes('wal_level')));
                }
                if(scenario.occupiedPorts)assert.equal(world.calls.some(call=>call.kind==='spawn'),false);
            } finally {await world.cleanup();}
        });
    }
    await check('ready ownership format-1 binds the exact format-2 target without bootstrap replay',async()=>{
        const item=fixture(source,base,'ready-owner');item.paths.mkdir('.local/postgres/data');
        fs.writeFileSync(item.paths.file('.local/postgres/data/PG_VERSION'),'18\n',{flag:'wx'});
        item.paths.writeNew('.local/postgres/ownership.json',{format:1,root:item.paths.root,runId:randomUUID(),phase:'ready',target:item.target,systemIdentifier:'123',databaseOid:'42'});
        const before=fs.readFileSync(item.paths.file('.local/postgres/ownership.json'));const world=runtime(source,item);await world.coordinator.listen();
        try {
            await world.api.startOwnedPostgres(world.coordinator,ports=>world.api.assertPortsFree(item.paths,ports));
            assert.deepEqual(fs.readFileSync(item.paths.file('.local/postgres/ownership.json')),before);
            assert.ok(!world.calls.some(call=>/initdb|createdb/.test(call.executable)||call.args.includes('-f')));
            assert.ok(!world.calls.some(call=>call.args.some(arg=>arg.includes('max_locks_per_transaction'))));
            const query=world.calls.find(call=>call.args.some(arg=>arg.includes('FROM pg_roles')));
            assert.ok(query.args.some(arg=>arg.includes("pg_has_role(current_user,'r1_runtime','SET')")&&arg.includes('rolbypassrls')));
        } finally {await world.cleanup();}
    });
    await check('OS probe refusal is not a free port or an absent process',async()=>{
        const item=fixture(source,base,'policy');const world=runtime(source,item);world.policyFailure(true);
        await assert.rejects(world.api.assertPortsFree(item.paths,[16432]),/os_probe_unavailable/);
        await assert.rejects(world.api.processIdentity(item.paths,1234),/os_probe_unavailable/);
        assert.equal(world.calls.some(call=>call.kind==='spawn'),false);
    });
    const cases=[
        ['both-true',{},true],['journal-missing',{missingJournal:true},false],['journal-false',{reply:{journalComplete:false}},false],
        ['journal-string',{reply:{journalComplete:'true'}},false],['journal-null',{reply:{journalComplete:null}},false],
        ['complete-false',{reply:{complete:false,journalComplete:false}},false],['complete-false-journal-true',{reply:{complete:false}},false],
        ['wrong-root',{wrongRoot:true},false],['wrong-run',{wrongRun:true},false],['wrong-request',{wrongRequest:true},false],
        ['null-request',{nullRequest:true},false],['no-ack',{noAck:true},false],['bad-exit',{exitCode:2},false],
        ['malformed-then-valid',{missingJournal:true,malformedThenValid:true},false]
    ];
    for(const [name,scenario,success] of cases) {
        await check('actual running and exited stdin stop '+name,async()=>{
            const item=fixture(source,base,'ack-'+name);const world=runtime(source,item,scenario);item.paths.mkdir('.local/logs');
            const worker=new world.api.OwnedProcess(item.paths,world.runId,world.javaJob);await worker.start('.local/logs');worker.hello(world.capability);await worker.event('ready',1000);
            try {
                if(success){const ack=await worker.stop(world.capability,100);assert.equal(ack.journalComplete,true);assert.equal((await worker.stop(world.capability,100)).complete,true);}
                else {await assert.rejects(worker.stop(world.capability,100));await assert.rejects(worker.stop(world.capability,100));}
                assert.equal(world.trace.filter(value=>value==='stop:java').length,1);
            } finally {await world.cleanup();}
        });
    }
    await check('owner EOF/null request cannot acknowledge a never-requested stop',async()=>{
        const item=fixture(source,base,'eof');const world=runtime(source,item);item.paths.mkdir('.local/logs');
        const worker=new world.api.OwnedProcess(item.paths,world.runId,world.javaJob);await worker.start('.local/logs');
        const child=world.children[0];child.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify({event:'stop_result',root:item.paths.root,runId:world.runId,requestId:null,complete:true,journalComplete:true})+'\n'));
        world.close(child);await assert.rejects(worker.stop(world.capability,50),/process_exited_without_close_ack/);await world.cleanup();
    });
    for(const behavior of ['retry','late']) {
        await check('actual manual retry and stale reply correlation '+behavior,async()=>{
            const item=fixture(source,base,'correlation-'+behavior);const world=runtime(source,item,{retryOrLate:behavior});item.paths.mkdir('.local/logs');
            const worker=new world.api.OwnedProcess(item.paths,world.runId,world.javaJob);await worker.start('.local/logs');worker.hello(world.capability);await worker.event('ready',1000);
            try {
                await assert.rejects(worker.stop(world.capability,15),behavior==='retry'?/stop_incomplete/:/owned_process_timeout/);
                const ack=await worker.stop(world.capability,100);const requests=world.children[0].fixtureRequests;
                assert.equal(requests.length,2);assert.notEqual(requests[0],requests[1]);assert.equal(ack.requestId,requests[1]);assert.equal(ack.journalComplete,true);
                assert.equal(worker.events.filter(event=>event.event==='stop_result').at(-2).requestId,requests[0]);
            } finally {await world.cleanup();}
        });
    }
    await check('changed OS identity cannot gain stop authority',async()=>{
        const item=fixture(source,base,'identity-changed');const world=runtime(source,item);item.paths.mkdir('.local/logs');
        const worker=new world.api.OwnedProcess(item.paths,world.runId,world.javaJob);await worker.start('.local/logs');
        const child=world.children[0];world.identities.set(child.pid,{...world.identities.get(child.pid),created:'999'});
        try {await assert.rejects(worker.stop(world.capability,50),/process_identity_changed/);assert.equal(child.fixtureRequests.length,0);}
        finally {await world.cleanup();}
    });
    for(const success of [false,true]) {
        await check('actual coordinator Java Vite PG order '+success,async()=>{
            const item=fixture(source,base,'coordinator-'+success);const world=runtime(source,item,success?{}:{reply:{complete:false,journalComplete:false},keepRunning:true});
            await world.coordinator.listen();
            try {
                await world.api.startOwnedPostgres(world.coordinator,ports=>world.api.assertPortsFree(item.paths,ports));
                await world.coordinator.add(world.javaJob);
                await world.coordinator.add({label:'vite',executable:world.tools.node.executablePath,args:['fixture-vite'],cwd:item.paths.root,env:{},protocol:'ipc'});
                if(success){await world.coordinator.stop();assert.equal(world.coordinator.phase,'stopped');assert.deepEqual(world.trace.filter(value=>value.startsWith('stop:')),['stop:java','stop:vite','stop:postgres']);}
                else {await assert.rejects(world.coordinator.stop(),/stop_incomplete/);assert.equal(world.coordinator.phase,'stop_incomplete');assert.deepEqual(world.trace.filter(value=>value.startsWith('stop:')),['stop:java']);}
                assert.equal(world.coordinator.snapshot().quickStartReady,false);
            } finally {await world.cleanup();}
        });
    }
    await check('browser policy refusal has no alternate host or second open',async()=>{
        const item=fixture(source,base,'browser-policy');const world=runtime(source,item);const url='http://localhost:15201/?first_start='+world.runId;
        world.coordinator.firstStartUrls=[url];await assert.rejects(world.api.openFirstStartUrl(world.coordinator,url),/browser_handler_unavailable/);
        assert.equal(world.calls.filter(call=>call.kind==='spawn').length,1);
        assert.ok(world.calls[0].args.includes('-File'));assert.ok(!world.calls[0].args.includes('Bypass'));await world.cleanup();
    });
    const evidence=base+'/result.json';source.writeNew(evidence,{status:'PASS',checks,fixtureRoot:source.file(base),
        actualSourceDeclarations:true,replacedBoundaries:['OS process/port probe','child spawn/handles','socket bind'],
        syntheticToolReceiptsOnly:true,realOsProcessesOrPortsQueried:false,realChildrenSpawned:false,powerShellOrPgOrJavaOrBrowserExecuted:false,
        database:'not_connected',sql:'not_executed',liveAcceptance:false});
    console.log(JSON.stringify({status:'PASS',checks:checks.length,evidence:source.file(evidence),fixtureRoot:source.file(base),liveAcceptance:false}));
}

void main().catch(error=>{console.error(error);process.exitCode=1;});
