import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {OwnedProcess} from '../../tooling/launcher-process.ts';
import {ForegroundBuildOwner,runForegroundSelectedBuildWithContext} from '../../tooling/foreground-run.ts';
import {ForegroundBootstrapOwner,bootstrapForegroundSelectedDatabase} from '../../tooling/selected-database-bootstrap.ts';
import {readRegistry} from '../../tooling/app-registry.ts';
import {readStartupScope,sameStartupScope,selectedBuildIntent,parseRegisteredSelection} from '../../tooling/startup-selection.ts';
import {runtimeRunScope,runtimeActionRequest} from '../../tooling/runtime-scope.ts';
import {readLocalDevSettingsSnapshot} from '../../tooling/local-settings.ts';
import {javaBuildOutputPaths} from '../../tooling/quick-start.ts';
import {physicalToolFile} from '../../tooling/toolchain-provider.ts';

async function main(){
    assert.equal(process.argv.length,2,'Autonomous bootstrap check takes no live target');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));assert.equal(source.root,fs.realpathSync(process.cwd()));
    const base='.local/verification/bootstrap-node-'+randomUUID();source.mkdir(base);const before=source.inputs();
    const checks=[],owners=[],releases=[];
    const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:path.dirname(process.execPath),TEMP:source.mkdir(base+'/tmp'),TMP:source.file(base+'/tmp')};
    const hash=value=>createHash('sha256').update(value).digest('hex');
    const check=(name,value=true)=>{assert.ok(value,name);checks.push(name);};
    function write(paths,relative,value){paths.mkdir(path.posix.dirname(relative));fs.writeFileSync(paths.file(relative),value,{flag:'wx'});}
    function fixture(name,build=false){
        const root=source.mkdir(base+'/'+name);
        for(const relative of ['pom.xml','common-resources/typeser-demo-apps.json','scripts/toolchains/windows-x64.json']){
            const target=path.join(root,relative);assert.ok(target.startsWith(root+path.sep));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,fs.readFileSync(source.file(relative)),{flag:'wx'});
        }
        const paths=new LauncherPaths(root);
        for(const name of ['empty_template','demo_typeser'])write(paths,'solutions.demo/'+name+'/model.ts','synthetic '+name);
        if(!build)return{paths,selection:{actions:['bootstrap'],configurations:['empty_template'],tools:{node:process.execPath,java:null,maven:null},database:{host:'127.0.0.1',port:5544,name:'synthetic_db'}}};
        write(paths,'.local/fixture-tools/bin/java.exe','synthetic never executable');write(paths,'.local/fixture-tools/bin/mvn.cmd','synthetic never executable');
        const tools={node:process.execPath,java:paths.file('.local/fixture-tools/bin/java.exe'),maven:paths.file('.local/fixture-tools/bin/mvn.cmd')};
        const selection={actions:['bootstrap'],configurations:['empty_template'],tools,database:{host:'127.0.0.1',port:5544,name:'synthetic_db'}};
        const intent=selectedBuildIntent(paths,{...selection,actions:['build'],database:null}),runId=randomUUID(),directory='.local/launcher/runs/'+runId;
        const artifactRelative=directory+'/java-output/typeser-host.jar',receiptFile=directory+'/selected-build-receipt.json';
        write(paths,artifactRelative,'synthetic artifact, never executable');
        const inputs=Object.fromEntries(['pom.xml','common-resources/typeser-demo-apps.json','solutions.demo/empty_template/model.ts'].map(p=>[p,paths.digest(p)]));
        const provider={root:paths.root,identity:'b'.repeat(64),pinsetSha256:'c'.repeat(64),tools:{node:{executablePath:process.execPath,directoryPath:path.dirname(process.execPath)},java:{executablePath:tools.java,directoryPath:path.dirname(path.dirname(tools.java))},maven:{directoryPath:path.dirname(path.dirname(tools.maven))}}};
        const receipt={format:3,kind:'selected-build',runId,scope:intent.scope,artifact:paths.file(artifactRelative),artifactSha256:paths.digest(artifactRelative),
            inputs,providerIdentity:provider.identity,pinsetSha256:provider.pinsetSha256,quickStartReady:false};
        write(paths,receiptFile,JSON.stringify(receipt));
        write(paths,'secrets/dev-secrets.json',JSON.stringify({TYPESER_DATABASE_URL:'jdbc:postgresql://127.0.0.1:5544/synthetic_db',TYPESER_DATABASE_USER:'fixture-user',TYPESER_DATABASE_PASSWORD:'SYNTHETIC-SECRET',TYPESER_DEPLOY_TOKEN:'synthetic-token'}));
        return{paths,selection,context:{selected:{intent,provider},receipt,receiptFile}};
    }
    function declarations(file,names){
        const text=fs.readFileSync(source.file(file),'utf8'),ast=parse(text,{sourceType:'module',plugins:['typescript']});
        const nodes=ast.program.body.map(node=>node.type==='ExportNamedDeclaration'?node.declaration:node).filter(node=>names.includes(node?.id?.name));
        assert.deepEqual(new Set(nodes.map(node=>node.id.name)),new Set(names));
        return stripTypeScriptTypes(nodes.map(node=>text.slice(node.start,node.end)).join('\n'));
    }
    function descriptor(paths){
        const runId=randomUUID(),requestId=randomUUID();return{root:paths.root,runId,requestId,runScopeId:'1'.repeat(64),scopeId:'2'.repeat(64),registrySha256:'3'.repeat(64),
            framePath:'.local/launcher/runs/'+runId+'/selected-bootstrap-'+requestId+'.json',frameSha256:'4'.repeat(64),nonce:'a'.repeat(32),buildRunId:randomUUID(),
            receiptSha256:'5'.repeat(64),artifactSha256:'6'.repeat(64),providerIdentity:'7'.repeat(64),pinsetSha256:'8'.repeat(64),settingsSha256:'9'.repeat(64),
            endpoint:{host:'127.0.0.1',port:5544,name:'synthetic_db'}};
    }
    function response(d,code='bootstrap_completed'){
        const ok=code==='bootstrap_completed',cleanup=code==='cleanup_unconfirmed',schema=code==='schema_changed';
        return{event:'bootstrap_result1',version:1,root:d.root,runId:d.runId,requestId:d.requestId,runScopeId:d.runScopeId,scopeId:d.scopeId,registrySha256:d.registrySha256,
            frameSha256:d.frameSha256,nonce:d.nonce,buildRunId:d.buildRunId,receiptSha256:d.receiptSha256,artifactSha256:d.artifactSha256,providerIdentity:d.providerIdentity,
            pinsetSha256:d.pinsetSha256,settingsSha256:d.settingsSha256,endpoint:{...d.endpoint},status:ok?'ok':'not_ok',code,
            phase:ok?'complete':schema?'schemas':code==='jdbc_url_unsupported'?'settings':'observation',
            message:ok?'Selected bootstrap completed; runtime readiness is not verified.':cleanup?'Bootstrap cleanup could not be confirmed; continuation stopped without automatic retry.':
                schema?'An observation-missing schema appeared before creation; continuation stopped without adoption or retry.':
                'The selected bootstrap stage was not confirmed; continuation stopped without automatic retry.',
            target:ok||schema?{database:d.endpoint.name,databaseOid:'42',systemIdentifier:'123456789'}:null,
            confirmedStages:ok?['app_created','registrations_completed','schemas_completed']:schema?['app_created','registrations_completed']:[],
            runtimeStarted:false,quickStartReady:false,cleanup:cleanup?'unconfirmed':'confirmed'};
    }
    function child(){
        const value=new EventEmitter();value.pid=777777;value.stdout=new EventEmitter();value.stderr=new EventEmitter();value.stdin=new EventEmitter();value.inputs=[];
        value.stdin.end=line=>{value.inputs.push(line);};value.kill=()=>{throw new Error('kill forbidden');};value.unref=()=>{throw new Error('unref forbidden');};
        return value;
    }
    function processWorld(spawned,overrides={}){
        return runInNewContext(declarations('src/tooling/launcher-process.ts',['OwnedProcess'])+'\nOwnedProcess',
            {...fs,path,Buffer,TextDecoder,Promise,Error,Set,Map,structuredClone,process,setTimeout,clearTimeout,randomUUID,physicalToolFile,
                processIdentity:()=>{throw new Error('OS identity forbidden');},spawn:()=>spawned,...overrides});
    }
    function workerFixture(name,overrides={},guard=()=>{}){
        const {paths}=fixture(name),d=descriptor(paths),fake=child(),Type=processWorld(fake,overrides),directory='.local/launcher/runs/'+d.runId;paths.mkdir(directory);
        const worker=new Type(paths,d.runId,{label:'bootstrap-fixture',executable:process.execPath,args:[],cwd:paths.root,env,protocol:'bootstrap',bootstrap:d},{mode:'foreground-bootstrap',beforeSpawn:guard});
        return{paths,d,fake,worker,directory};
    }
    function eof(fake,code=0,signal=null){fake.stdout.emit('end');fake.stderr.emit('end');fake.emit('close',code,signal);}
    async function until(test,timeout=5000){const start=Date.now();while(!test()){assert.ok(Date.now()-start<timeout,'bounded fixture wait');await new Promise(resolve=>setTimeout(resolve,10));}}
    function flowWorld(f,options={}){
        const events=[],planned=[],state={privateReads:0,receiptReads:0,spawns:0,builds:0},sourceSelection=f.selection;
        class GuardPaths extends LauncherPaths {
            file(relative){if(relative==='secrets'||relative.startsWith('secrets/')){state.privateReads++;if(options.noSecrets)throw new Error('private IO forbidden');}return super.file(relative);}
        }
        class Adapter extends OwnedProcess {
            constructor(paths,runId,job,mode){
                planned.push(structuredClone(job));
                const d=job.bootstrap,code=options.code||'bootstrap_completed',result=response(d,code),release=paths.file('.local/release-bootstrap-'+randomUUID());
                if(options.held)releases.push(()=>fs.writeFileSync(release,'release'));
                const body="const fs=require('node:fs'),crypto=require('node:crypto');let input='';process.stdin.on('data',b=>input+=b);process.stdin.on('end',()=>{"+
                    "const p=input.split('\\t');if(p.length!==6||p[0]!=='BOOTSTRAP1'||p[1]!=="+JSON.stringify(d.runId)+"||p[2]!=="+JSON.stringify(d.requestId)+"||p[5]!=="+JSON.stringify(d.nonce+'\n')+")process.exit(81);"+
                    "const raw=fs.readFileSync(p[3]),frame=JSON.parse(raw);if(crypto.createHash('sha256').update(raw).digest('hex')!==p[4]||frame.kind!=='selected-database-bootstrap'||frame.bootstrapRequest.actions.join()!=='bootstrap'||JSON.stringify(frame).includes('SYNTHETIC-SECRET'))process.exit(82);"+
                    (options.protocolError?"process.stdout.write('PRIVATE MALFORMED OUTPUT\\n');":"process.stdout.write("+JSON.stringify('TYPESER_CONTROL '+JSON.stringify(result)+'\n')+");")+
                    (options.held?"const timer=setInterval(()=>{if(fs.existsSync("+JSON.stringify(release)+")){clearInterval(timer);process.stdout.write('',()=>process.stderr.write('',()=>process.exit(0)));}},10);setTimeout(()=>process.exit(89),30000).unref();":"process.stdout.write('',()=>process.stderr.write('',()=>process.exit(0)));")+"});";
                super(paths,runId,{...job,executable:process.execPath,args:['-e',body],env},mode);this.release=()=>fs.writeFileSync(release,'release');
            }
            async start(directory){await super.start(directory);state.spawns++;this.sent=0;const end=this.child.stdin.end.bind(this.child.stdin);this.child.stdin.end=(...args)=>{this.sent++;return end(...args);};if(options.onClose)this.child.once('close',()=>options.onClose(f));if(options.onSpawn)options.onSpawn(this);}
            checkBootstrap(){const result=super.checkBootstrap(options.timeout||65000);options.onInput?.(this);return result;}
        }
        const names=['ForegroundBootstrapOwner','bootstrapFailure','bootstrapForegroundSelectedDatabase','runForegroundSelectedBootstrap'];
        const api=runInNewContext(declarations('src/tooling/selected-database-doctor.ts',['verifyDoctorBuild'])+'\n'+declarations('src/tooling/selected-database-bootstrap.ts',names)+'\n({'+names.join(',')+'})',
            {...fs,path,createHash,randomBytes:(n)=>Buffer.alloc(n,10),randomUUID,Buffer,TextDecoder,Promise,Error,Set,Map,structuredClone,process,createServer,LauncherPaths:GuardPaths,OwnedProcess:Adapter,
                parseRegisteredSelection,readRegistry,readStartupScope,sameStartupScope,runtimeRunScope,runtimeActionRequest,javaBuildOutputPaths,ownedEnvironment:()=>env,
                readSelectedBuildReceipt:(paths,file,selected)=>{state.receiptReads++;assert.equal(file,f.context.receiptFile);assert.equal(selected,f.context.selected);options.onReceipt?.(state.receiptReads);return structuredClone(f.context.receipt);},
                readLocalDevSettingsSnapshot:root=>{state.privateReads++;if(options.noSecrets)throw new Error('private IO forbidden');return readLocalDevSettingsSnapshot(root);},
                runForegroundSelectedBuildWithContext:async(root,input,progress,signal)=>{
                    state.builds++;events.push('build');assert.equal(root,f.paths.root);assert.equal(input.database,null);assert.deepEqual([...input.actions],['build']);
                    options.onBuild?.(progress,signal);return f.context;
                }});
        return{api,state,planned,events};
    }
    try{
        check('real cold imports execute on installed strip-only Node',typeof ForegroundBootstrapOwner==='function'&&typeof bootstrapForegroundSelectedDatabase==='function'&&typeof runForegroundSelectedBuildWithContext==='function');
        for(const code of ['bootstrap_completed','database_authentication_failed','database_missing','cleanup_unconfirmed','database_query_failed','jdbc_url_unsupported','database_identity_unavailable','selected_bootstrap_required']){
            const f=workerFixture('wire-'+code+'-☃');await f.worker.start(f.directory);
            let settled=false;const pending=f.worker.checkBootstrap().then(value=>{settled=true;return value;});
            const bytes=Buffer.from('TYPESER_CONTROL '+JSON.stringify(response(f.d,code))+'\n','utf8');
            for(const byte of bytes)f.fake.stdout.emit('data',Buffer.from([byte]));
            f.fake.stdout.emit('end');f.fake.stderr.emit('end');await Promise.resolve();assert.equal(settled,false);
            f.fake.emit('close',0,null);const value=await pending;
            assert.equal(value.code,code);assert.equal(value.status,code==='bootstrap_completed'?'ok':'not_ok');assert.equal(value.quickStartReady,false);
            assert.equal(f.fake.inputs.length,1);assert.equal(f.fake.inputs[0],'BOOTSTRAP1\t'+f.d.runId+'\t'+f.d.requestId+'\t'+f.d.framePath+'\t'+f.d.frameSha256+'\t'+f.d.nonce+'\n');
            assert.equal(f.worker.identity,null);await f.worker.originalClose();
            check('strict UTF8 finite '+code+' waits EOF and original close; no OS identity');
        }
        for(const phase of ['app','registrations','schemas']){
            const f=workerFixture('write-identity-'+phase);await f.worker.start(f.directory);const pending=f.worker.checkBootstrap();
            const value=response(f.d,'database_identity_unavailable');value.phase=phase;value.target={database:f.d.endpoint.name,databaseOid:'42',systemIdentifier:'123456789'};
            value.confirmedStages=['app_created','registrations_completed'].slice(0,phase==='app'?0:phase==='registrations'?1:2);
            f.fake.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify(value)+'\n'));eof(f.fake);assert.equal((await pending).code,'database_identity_unavailable');
            check('reachable write identity failure remains exact not_ok at '+phase);
        }
        {
            const f=workerFixture('bounded-discarded-diagnostics');await f.worker.start(f.directory);
            f.fake.stderr.emit('data',Buffer.from('PRIVATE LOGGER BEFORE INPUT'));
            const pending=f.worker.checkBootstrap();f.fake.stderr.emit('data',Buffer.alloc(65000,65));
            f.fake.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify(response(f.d))+'\n'));eof(f.fake);assert.equal((await pending).status,'ok');
            assert.equal(fs.statSync(f.paths.file(f.directory+'/bootstrap-fixture.stderr.log')).size,0);
            check('bootstrap diagnostics drain before and after input with bounded bytes and no raw persistence');
        }
        {
            const f=workerFixture('stop-before-input');await f.worker.start(f.directory);f.worker.cancelBootstrapInput();
            await assert.rejects(f.worker.checkBootstrap(),/bootstrap_not_started/);assert.deepEqual(f.fake.inputs,[undefined]);eof(f.fake);await f.worker.originalClose();
            check('stop before finite delivery sends EOF without a BOOTSTRAP1 header');
        }
        for(const field of ['root','runId','requestId','runScopeId','scopeId','registrySha256','frameSha256','buildRunId','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256']){
            const f=workerFixture('correlation-'+field);await f.worker.start(f.directory);const pending=f.worker.checkBootstrap().then(()=>assert.fail('correlation admitted'),error=>error);
            const value=response(f.d);value[field]='different';f.fake.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify(value)+'\n'));eof(f.fake);assert.equal((await pending).message,'bootstrap_protocol_refused');
            check('bootstrap exact correlation '+field);
        }
        for(const kind of ['duplicate','unknown','tail','two-lines','nonce','endpoint','readiness','runtime','stage-count','stages-order','stages-unknown','cleanup-phase','cleanup-state','message','inherited-code','utf8','overflow','stderr','no-eof','exit','signal']){
            const f=workerFixture('refuse-'+kind);await f.worker.start(f.directory);const pending=f.worker.checkBootstrap().then(value=>({value}),error=>({error}));
            let value=response(f.d,kind.startsWith('cleanup')?'cleanup_unconfirmed':'bootstrap_completed');
            switch(kind){
                case 'unknown':value.extra='PRIVATE SENTINEL';break;case 'nonce':value.nonce='f'.repeat(32);break;case 'endpoint':value.endpoint.port++;break;
                case 'readiness':value.quickStartReady=true;break;case 'runtime':value.runtimeStarted=true;break;case 'stage-count':value.confirmedStages=[];break;case 'stages-order':value.confirmedStages.reverse();break;case 'stages-unknown':value.confirmedStages[0]='PRIVATE SENTINEL';break;
                case 'cleanup-phase':value.phase='connect';break;case 'cleanup-state':value.sqlState='08006';break;
                case 'message':value.message='PRIVATE SENTINEL';break;case 'inherited-code':value.code='constructor';break;
                default:if(kind.startsWith('sql-number'))value.sqlState=Number(kind.split('-').at(-1));
            }
            let text='TYPESER_CONTROL '+JSON.stringify(value)+'\n';
            if(kind==='duplicate')text=text.replace('{"event"','{"event":"PRIVATE SENTINEL","event"');
            if(kind==='tail')text+='PRIVATE SENTINEL';if(kind==='two-lines')text+=text;
            if(kind==='utf8')f.fake.stdout.emit('data',Buffer.from([0xc3,0x28]));
            else if(kind==='overflow')f.fake.stdout.emit('data',Buffer.alloc(1048576,65));
            else if(kind==='stderr')f.fake.stderr.emit('data',Buffer.alloc(65537,65));
            else f.fake.stdout.emit('data',Buffer.from(text,'utf8'));
            if(kind==='no-eof')f.fake.emit('close',0,null);else eof(f.fake,kind==='exit'?7:0,kind==='signal'?'SIGTERM':null);
            const result=await pending;assert.ok(result.error,kind);assert.ok(!result.value);await f.worker.originalClose();
            const out=fs.readFileSync(f.paths.file(f.directory+'/bootstrap-fixture.stdout.log')),err=fs.readFileSync(f.paths.file(f.directory+'/bootstrap-fixture.stderr.log'));
            assert.ok(out.length<=8192&&err.length<=64);assert.ok(!Buffer.concat([out,err]).toString().includes('PRIVATE SENTINEL'));
            check('finite bootstrap refuses '+kind+' and bounds retained/logged output');
        }
        for(const mode of ['default','exit']){
            const {paths}=fixture('mode-'+mode),d=descriptor(paths),job={label:'refused',executable:process.execPath,args:[],cwd:paths.root,env,protocol:'bootstrap',bootstrap:d};
            assert.throws(()=>new OwnedProcess(paths,d.runId,job,mode==='exit'?{mode:'foreground-exit',beforeSpawn(){}}:undefined),/foreground_(?:bootstrap_required|exit_only)/);
            assert.equal(fs.existsSync(paths.file('.local')),false);check('bootstrap rejected by '+mode+' mode before IO');
        }
        for(const kind of ['pipe','log','close','spawn']){
            const overrides=kind==='log'?{writeSync(){throw new Error('PRIVATE SENTINEL');}}:kind==='close'?{closeSync(fd){fs.closeSync(fd);throw new Error('PRIVATE SENTINEL');}}:kind==='spawn'?{spawn(){throw new Error('PRIVATE SENTINEL');}}:{};
            const f=workerFixture('failure-'+kind,overrides);
            if(kind==='spawn'){await assert.rejects(f.worker.start(f.directory),/bootstrap_start_failed/);assert.equal(await f.worker.originalClose(),null);}
            else{
                await f.worker.start(f.directory);const pending=f.worker.checkBootstrap().then(value=>({value}),error=>({error}));
                if(kind==='pipe')f.fake.stdout.emit('error',new Error('PRIVATE SENTINEL'));
                else f.fake.stdout.emit('data',Buffer.from('TYPESER_CONTROL '+JSON.stringify(response(f.d))+'\n'));
                eof(f.fake);const result=await pending;assert.ok(result.error);assert.ok(!result.error.message.includes('PRIVATE'));await f.worker.originalClose();
            }
            check('bootstrap '+kind+' failure latches before success and retains original close');
        }
        {
            let stopped=false,spawns=0;
            const f=workerFixture('stop-immediately-before-spawn',{physicalToolFile:file=>{stopped=true;return physicalToolFile(file);},spawn:()=>{spawns++;throw new Error('spawn forbidden');}},()=>{if(stopped)throw new Error('bootstrap_cancelled');});
            await assert.rejects(f.worker.start(f.directory),/bootstrap_cancelled/);assert.equal(await f.worker.originalClose(),null);assert.equal(spawns,0);
            check('synchronous stop at the final spawn guard prevents the bootstrap child');
        }
        {
            const f=workerFixture('timeout');await f.worker.start(f.directory);const pending=f.worker.checkBootstrap(15).then(()=>assert.fail('timeout admitted'),error=>error);
            assert.equal((await pending).message,'bootstrap_timeout');let closed=false;void f.worker.originalClose().then(()=>{closed=true;});
            f.worker.cancelBootstrapInput();f.worker.cancelBootstrapInput();f.fake.stdout.emit('data',Buffer.alloc(1048576,65));await Promise.resolve();assert.equal(closed,false);assert.equal(f.fake.inputs.length,1);
            eof(f.fake);await f.worker.originalClose();check('timeout/cancel sends stdin once, drains late bytes and waits original close');
        }
        for(const kind of ['missing','scope','tools','artifact','io','bug','post-acquire','synchronous-stop']){
            const f=fixture('flow-'+kind,kind!=='missing');let selection=f.selection,context=f.context||null;
            const options={noSecrets:true};
            if(kind==='scope')selection={...selection,configurations:['demo_typeser']};
            if(kind==='tools'){write(f.paths,'.local/other-tools/bin/java.exe','different synthetic physical tool');selection={...selection,tools:{...selection.tools,java:f.paths.file('.local/other-tools/bin/java.exe')}};}
            if(kind==='artifact')fs.renameSync(f.paths.file('.local/launcher/runs/'+context.receipt.runId+'/java-output/typeser-host.jar'),f.paths.file('.local/launcher/runs/'+context.receipt.runId+'/java-output/retained-fixture.jar'));
            if(kind==='io')options.onReceipt=()=>{const error=new Error('PRIVATE SENTINEL');error.code='EACCES';throw error;};
            if(kind==='bug')options.onReceipt=()=>{throw new Error('PRIVATE SENTINEL');};
            if(kind==='post-acquire')options.onReceipt=count=>{if(count===2)throw new Error('selected_build_receipt_mismatch');};
            if(kind==='synchronous-stop')options.onReceipt=()=>process.emit('SIGINT');
            const world=flowWorld(f,options),outcome=await world.api.bootstrapForegroundSelectedDatabase(f.paths.root,selection,context);
            const expected={missing:'build_required',scope:'bootstrap_selected_scope_mismatch',tools:'bootstrap_selected_tools_mismatch',artifact:'build_required',io:'bootstrap_io_failed',bug:'bootstrap_failed','post-acquire':'build_inputs_changed','synchronous-stop':'bootstrap_cancelled'}[kind];
            assert.equal(outcome.code,expected);assert.equal(world.state.privateReads,0);assert.equal(world.state.spawns,0);assert.equal(outcome.quickStartReady,false);
            if(kind==='missing')assert.equal(fs.existsSync(f.paths.file('.local')),false);
            check('pre-private '+kind+' has its exact outcome, without hidden build or spawn');
        }
        {
            const f=fixture('busy',true),held=new ForegroundBuildOwner(f.paths);owners.push(held);await held.acquire();
            const world=flowWorld(f,{noSecrets:true}),outcome=await world.api.bootstrapForegroundSelectedDatabase(f.paths.root,f.selection,f.context);
            assert.equal(outcome.code,'checkout_busy');assert.equal(world.state.privateReads,0);assert.equal(world.state.spawns,0);
            const other=new ForegroundBuildOwner(f.paths);owners.push(other);await assert.rejects(other.acquire(),/checkout_busy/);await other.finish();await held.finish();
            check('checkout_busy is preserved and never releases a competing owner lease');
        }
        for(const code of ['bootstrap_completed','database_authentication_failed','cleanup_unconfirmed']){
            const f=fixture('native-flow-'+code,true),world=flowWorld(f,{code,onClose:code==='cleanup_unconfirmed'?value=>fs.appendFileSync(value.paths.file('solutions.demo/empty_template/model.ts'),'changed'):undefined,
                onReceipt:code==='cleanup_unconfirmed'?count=>{if(count>=4)throw new Error('selected_build_receipt_mismatch');}:undefined});
            const outcome=await world.api.bootstrapForegroundSelectedDatabase(f.paths.root,f.selection,f.context);
            assert.equal(outcome.code,code);assert.equal(outcome.status,code==='bootstrap_completed'?'ok':'not_ok');assert.equal(world.state.spawns,1);
            assert.equal(outcome.quickStartReady,false);assert.equal(world.planned[0].executable,f.context.selected.provider.tools.java.executablePath);
            assert.ok(world.planned[0].args.includes('-Dtypeser.launcher.entry=database-bootstrap1'));
            assert.ok(!JSON.stringify(world.planned[0].args).includes('SYNTHETIC-SECRET'));
            const own=new ForegroundBuildOwner(f.paths);owners.push(own);await own.acquire();await own.finish();
            check('actual finite Node child adapter completes '+code+' with BOOTSTRAP1 frame and releases only after close');
        }
        for(const kind of ['source','settings','frame']){
            const f=fixture('completion-'+kind,true),options={onClose:value=>{
                if(kind==='source')value.context.receipt.artifactSha256='f'.repeat(64);
                else if(kind==='settings')fs.appendFileSync(value.paths.file('secrets/dev-secrets.json'),' ');
                else{const dirs=fs.readdirSync(value.paths.file('.local/launcher/runs'));for(const dir of dirs)if(dir!==value.context.receipt.runId)for(const name of fs.readdirSync(value.paths.file('.local/launcher/runs/'+dir)))if(name.startsWith('selected-bootstrap-'))fs.appendFileSync(value.paths.file('.local/launcher/runs/'+dir+'/'+name),' ');}
            }};
            if(kind==='source')options.onReceipt=count=>{if(count>=4)throw new Error('selected_build_receipt_mismatch');};
            const world=flowWorld(f,options),outcome=await world.api.bootstrapForegroundSelectedDatabase(f.paths.root,f.selection,f.context);
            assert.equal(outcome.code,kind==='source'?'build_inputs_changed':kind==='settings'?'settings_changed':'bootstrap_inputs_changed');
            assert.equal(outcome.phase,'completion');check('completion '+kind+' drift cannot remain observed');
        }
        for(const kind of ['protocol','timeout']){
            const f=fixture('held-'+kind,true),progress=[],world=flowWorld(f,{held:true,protocolError:kind==='protocol',timeout:kind==='timeout'?20:65000,onSpawn:worker=>{f.worker=worker;}});
            let returned=false;const pending=world.api.bootstrapForegroundSelectedDatabase(f.paths.root,f.selection,f.context,value=>progress.push(value)).then(value=>{returned=true;return value;});
            await until(()=>progress.some(value=>value.phase==='incomplete'));
            assert.equal(returned,false);assert.equal(progress.find(value=>value.phase==='incomplete').stage,'process');
            const competitor=new ForegroundBuildOwner(f.paths);owners.push(competitor);await assert.rejects(competitor.acquire(),/checkout_busy/);await competitor.finish();
            f.worker.release();const outcome=await pending;assert.equal(outcome.status,'incomplete');assert.equal(outcome.phase,'process');
            const next=new ForegroundBuildOwner(f.paths);owners.push(next);await next.acquire();await next.finish();
            check('known '+kind+' incomplete is visible while actual original close and lease are still pending');
        }
        {
            const f=fixture('cancel-after-eof',true),cancel=new AbortController(),progress=[];
            const world=flowWorld(f,{held:true,onInput:worker=>{f.worker=worker;cancel.abort();}});let returned=false;
            const pending=world.api.bootstrapForegroundSelectedDatabase(f.paths.root,f.selection,f.context,value=>progress.push(value),cancel.signal).then(value=>{returned=true;return value;});
            await until(()=>progress.some(value=>value.phase==='stopping'));assert.equal(returned,false);assert.equal(f.worker.sent,1);
            const competing=new ForegroundBuildOwner(f.paths);owners.push(competing);await assert.rejects(competing.acquire(),/checkout_busy/);await competing.finish();
            f.worker.release();const result=await pending;assert.equal(result.code,'bootstrap_completed');assert.equal(result.status,'ok');assert.equal(result.phase,'complete');assert.equal(f.worker.sent,1);
            check('abort after the one EOF keeps the original child and lease until close without resending');
        }
        {
            const f=fixture('cancel-without-build'),cancel=new AbortController();cancel.abort();const world=flowWorld(f,{noSecrets:true});
            const outcome=await world.api.bootstrapForegroundSelectedDatabase(f.paths.root,f.selection,null,()=>{},cancel.signal);
            assert.equal(outcome.code,'bootstrap_cancelled');assert.equal(world.state.privateReads,0);assert.equal(world.state.spawns,0);assert.equal(fs.existsSync(f.paths.file('.local')),false);
            check('cancellation before preparation is preserved instead of build_required');
        }
        for(const kind of ['check-only','explicit-build','stop-after-build']){
            const f=fixture('pipeline-'+kind,true),options=kind==='stop-after-build'?{noSecrets:true,onBuild:()=>process.emit('SIGINT')}:{},world=flowWorld(f,options);
            const input={...f.selection,actions:kind==='check-only'?['bootstrap']:['build','bootstrap']},value=await world.api.runForegroundSelectedBootstrap(f.paths.root,input);
            if(kind==='check-only'){assert.equal(value.outcome.code,'build_required');assert.equal(world.state.builds,0);assert.equal(world.state.spawns,0);assert.equal(world.state.privateReads,0);}
            else if(kind==='stop-after-build'){assert.equal(value.outcome.code,'bootstrap_cancelled');assert.equal(world.state.builds,1);assert.equal(world.state.spawns,0);assert.equal(world.state.privateReads,0);}
            else{assert.equal(value.outcome.status,'ok');assert.equal(world.state.builds,1);assert.equal(world.state.spawns,1);assert.equal(value.buildComplete,true);}
            check('pipeline '+kind+' keeps explicit build choice and live-only handoff');
        }
        assert.deepEqual(source.inputs(),before);
        source.writeNew(base+'/result.json',{status:'PASS',checks,boundaries:['cold installed Node imports','actual source classes with synthetic ChildProcess/IO adapters','finite native Node children responding as Java wire doubles','private/scope/provider/receipt seams are explicit fixtures','no Java/JAR execution, real build or PostgreSQL'],database:false,java:false,vite:false,build:false});
        console.log(JSON.stringify({status:'PASS',checks:checks.length,report:source.file(base+'/result.json')}));
    }finally{for(const release of releases)release();for(const owner of owners)await owner.finish();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});



