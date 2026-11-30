import {parseRegisteredSelection} from '../../tooling/startup-selection.ts';
import {AppCatalog,registryDigest,selectedSource,solutionInputs} from '../../tooling/app-catalog.ts';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {createHash,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {readRegistry,resolveApplication} from '../../tooling/app-registry.ts';
import {readLocalDevSettings,readLocalDevSettingsSnapshot} from '../../tooling/local-settings.ts';

function source(file) {return fs.readFileSync(new URL('../../../'+file,import.meta.url),'utf8');}
function declarations(file,names) {
    const text=source(file),ast=parse(text,{sourceType:'module',plugins:['typescript']});
    const nodes=ast.program.body.map(n=>n.type==='ExportNamedDeclaration'?n.declaration:n).filter(n=>names.includes(n?.id?.name));
    assert.equal(nodes.length,names.length);
    return stripTypeScriptTypes(nodes.map(n=>text.slice(n.start,n.end)).join('\n'));
}
function deferred() {let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
function descriptor(root='C:\\synthetic-é') {
    const run='11111111-1111-4111-8111-111111111111',probe='44444444-4444-4444-8444-444444444444';
    return {root,runId:run,startRequestId:'22222222-2222-4222-8222-222222222222',probeRequestId:probe,
        buildRunId:'33333333-3333-4333-8333-333333333333',runScopeId:'a'.repeat(64),scopeId:'b'.repeat(64),
        registrySha256:'c'.repeat(64),framePath:'.local/launcher/runs/'+run+'/selected-probe-'+probe+'.json',
        frameSha256:'d'.repeat(64),nonce:'e'.repeat(32),receiptSha256:'1'.repeat(64),artifactSha256:'2'.repeat(64),
        providerIdentity:'3'.repeat(64),pinsetSha256:'4'.repeat(64),settingsSha256:'5'.repeat(64),
        endpoint:{host:'localhost',port:5432,name:'typeser_dev'}};
}
function result(d) {
    const {framePath,...binding}=d;
    return {event:'target_result2',version:2,...binding,status:'observed',code:'target_identity_observed',
        target:{database:d.endpoint.name,databaseOid:'42',systemIdentifier:'123456789'},
        diagnosticReadOnly:true,compatibilityObserved:true,cleanup:'confirmed',quickStartReady:false};
}
function wire(value) {return Buffer.from('TYPESER_CONTROL '+JSON.stringify(value)+'\n');}
function runtime(d,options={}) {
    const logs=[],commands=[],trace=[],fd=new Map();let next=1,worker,owner;
    const child=new EventEmitter();child.pid=897001;child.stdout=new EventEmitter();child.stderr=new EventEmitter();
    child.stdin=new EventEmitter();child.stdin.writableEnded=false;
    child.stdin.end=(text)=>{
        assert.equal(child.stdin.writableEnded,false,'one finite stdin end');child.stdin.writableEnded=true;
        commands.push(text===undefined?'EOF':text);trace.push(text===undefined?'EOF':'CHECK2');
        options.input?.(text,child,()=>worker,()=>owner);
    };
    const context={Buffer,TextDecoder,structuredClone,Set,Map,Promise,Error,JSON,Object,Number,String,RegExp,
        setTimeout,clearTimeout,path,randomUUID,
        process:{pid:77,platform:'win32',env:{SystemRoot:process.env.SystemRoot},execPath:'synthetic-node'},
        openSync:(file)=>{const id=next++;fd.set(id,file);return id;},closeSync:id=>trace.push('close-fd'),
        writeSync:(id,value)=>{assert.ok(fd.has(id));logs.push(Buffer.isBuffer(value)?value.toString('utf8'):value);},
        physicalToolFile:p=>p,spawn:()=>{trace.push('spawn');return child;},
        processIdentity:async()=>{
            trace.push('identity');
            if(options.identity)return options.identity();
            return {pid:child.pid,parentPid:77,created:'1',executable:'java',commandLine:'java -jar synthetic'};
        },sameProcess:()=>true,readFileSync:()=>{throw new Error('No real OS/state reads');},execFile:()=>{throw new Error('No OS command');}};
    const Owned=runInNewContext(declarations('src/tooling/launcher-process.ts',['OwnedProcess'])+'\nOwnedProcess;',context);
    const paths={root:d.root,physical:p=>p,file:p=>path.join(d.root,p)};
    const job={label:'target-probe',executable:'java',cwd:d.root,args:[],env:{},protocol:'diagnostic',diagnostic:d};
    worker=new Owned(paths,d.runId,job);
    return {worker,child,context,paths,job,logs,commands,trace,setOwner:value=>{owner=value;},Owned};
}
async function protocol(kind) {
    const d=descriptor(),f=runtime(d);await f.worker.start('logs');
    const pending=f.worker.checkTarget('f'.repeat(64),kind==='no-close'?5:1000).then(value=>({value}),error=>({error}));
    assert.equal(f.commands.length,1);assert.equal(f.commands[0].startsWith('CHECK2\t'),true);
    assert.equal(f.commands[0].includes('HELLO'),false);assert.equal(f.commands[0].includes('STOP'),false);
    const good=wire(result(d));const sentinel='SYNTHETIC_PRIVATE_SENTINEL';
    const send=b=>f.child.stdout.emit('data',Buffer.from(b));
    if(kind==='split') {
        const split=good.indexOf(Buffer.from('é'))+1;assert.ok(split>0);
        send(good.subarray(0,split));send(good.subarray(split));
    }else if(kind==='extra') {send(good);send(sentinel);}
    else if(kind==='bad-then-good') {send('TYPESER_CONTROL {"private":"'+sentinel+'"}\n');send(good);}
    else if(kind==='duplicate') {send(good);send(good);}
    else if(kind==='duplicate-key')send(good.toString().replace('"version":2','"version":2,"version":2'));
    else if(kind==='escaped-duplicate')send(good.toString().replace('"version":2','"version":2,"\\u0076ersion":2'));
    else if(kind==='unknown-key')send(wire({...result(d),[sentinel]:true}));
    else if(kind==='stale')send(wire({...result(d),nonce:'0'.repeat(32)}));
    else if(kind==='endpoint')send(wire({...result(d),endpoint:{...d.endpoint,port:5433}}));
    else if(kind==='numeric-id')send(wire({...result(d),target:{...result(d).target,databaseOid:42}}));
    else if(kind==='zero-id')send(wire({...result(d),target:{...result(d).target,databaseOid:'0'}}));
    else if(kind==='blocked-secret')send(wire({...result(d),status:'blocked',code:sentinel,target:null,diagnosticReadOnly:false,compatibilityObserved:false}));
    else if(kind==='stderr')f.child.stderr.emit('data',Buffer.from(sentinel));
    else if(kind==='malformed')send(Buffer.from([0xc3]));
    else if(kind==='long')send(Buffer.alloc(8193,65));
    else if(kind==='tail')send(Buffer.concat([good,Buffer.from(' ')]));
    else if(kind==='no-newline')send(good.subarray(0,-1));
    else if(kind==='stdin-error') {send(good);f.child.stdin.emit('error',new Error(sentinel));}
    else if(kind==='ipc') {send(good);f.child.emit('message',{...result(d),private:sentinel});}
    else if(kind!=='no-result')send(good);
    assert.throws(()=>f.worker.targetObservation(),/target_probe_refused/);
    assert.equal(f.worker.events.length,0);
    assert.equal(f.logs.join('').includes(sentinel),false);
    if(kind!=='no-close')f.child.emit('close',kind==='exit'?1:0,kind==='signal'?'SIGTERM':null);
    const outcome=await pending;
    if(['good','split'].includes(kind)) {
        assert.equal(outcome.error,undefined);assert.equal(outcome.value.target.databaseOid,'42');
        assert.equal(f.worker.targetObservation().target.systemIdentifier,'123456789');
    }else {
        assert.ok(outcome.error,kind);assert.throws(()=>f.worker.targetObservation(),/target_probe_refused/);
        if(kind==='no-close') {f.child.emit('close',0,null);assert.throws(()=>f.worker.targetObservation(),/target_probe_refused/);}
    }
    assert.equal(f.logs.join('').includes(sentinel),false);
    assert.equal(JSON.stringify(f.worker.snapshot()).includes(sentinel),false);
    assert.equal(f.logs.join('').includes('f'.repeat(64)),false);
    return {kind:'protocol_'+kind,status:'PASS',commands:1};
}
async function identityCancellation(kind) {
    const gate=deferred(),entered=deferred(),d=descriptor(),f=runtime(d,{identity:()=>{entered.resolve();return gate.promise;}});
    const started=f.worker.start('logs').then(()=>null,e=>e);
    await entered.promise;assert.equal(f.trace.includes('identity'),true);
    if(kind==='cancel') {
        f.worker.cancelDiagnosticInput();assert.deepEqual(f.commands,['EOF']);
        gate.resolve({pid:f.child.pid,parentPid:77,created:'1',executable:'java',commandLine:'synthetic'});
    }else if(kind==='null')gate.resolve(null);
    else gate.reject(new Error('SYNTHETIC_PRIVATE_SENTINEL'));
    await started;assert.deepEqual(f.commands,['EOF']);
    await assert.rejects(f.worker.checkTarget('f'.repeat(64)),/diagnostic_not_started/);
    f.child.emit('close',1,null);
    assert.equal((await f.worker.stop('f'.repeat(64))).event,'diagnostic_closed');
    assert.equal(f.logs.join('').includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
    return {kind:'identity_'+kind,status:'PASS'};
}
async function coordinatorStop(stage) {
    const d=descriptor(),gate=deferred(),entered=deferred(),input=deferred();
    const f=runtime(d,{identity:stage==='identity'?()=>{entered.resolve();return gate.promise;}:undefined,input:()=>input.resolve()});
    const context={...f.context,OwnedProcess:f.Owned,safeFailure:e=>e.message,existsSync:()=>false};
    const Coordinator=runInNewContext(declarations('src/tooling/quick-start.ts',['LauncherCoordinator'])+'\nLauncherCoordinator;',context);
    let stoppingBeforeInput;
    Coordinator.prototype.save=function(){
        if(stage==='before-input' && !stoppingBeforeInput && this.workers.some(w=>w.identity) && f.commands.length===0) {
            stoppingBeforeInput=Promise.resolve();
            stoppingBeforeInput=this.stop();
        }
    };
    const owner=new Coordinator(f.paths,'f'.repeat(64),d.runId);f.setOwner(owner);
    if(stage==='before-spawn'){await owner.stop();await assert.rejects(owner.add(f.job),/startup_cancelled/);assert.equal(f.trace.length,0);return {kind:'stop_'+stage,status:'PASS'};}
    const pending=owner.add(f.job).then(v=>({value:v}),error=>({error}));
    if(stage==='identity') {
        await entered.promise;
        const stopping=owner.stop();assert.deepEqual(f.commands,['EOF']);
        f.child.emit('close',1,null);
        gate.resolve({pid:f.child.pid,parentPid:77,created:'1',executable:'java',commandLine:'synthetic'});
        await pending;await stopping;
    }else if(stage==='before-input') {
        await input.promise;assert.deepEqual(f.commands,['EOF']);f.child.emit('close',1,null);
        await pending;await stoppingBeforeInput;
    }else {
        await input.promise;
        assert.equal(f.commands.length,1);assert.equal(f.commands[0].startsWith('CHECK2'),true);
        if(stage==='result')f.child.stdout.emit('data',wire(result(d)));
        const stopping=owner.stop().then(()=>null,e=>e);
        f.child.stdout.emit('data',stage==='result'?Buffer.alloc(0):wire(result(d)));
        f.child.emit('close',0,null);await pending;await stopping;
    }
    assert.equal(owner.stopRequested,true);assert.equal(f.commands.some(c=>c.startsWith('HELLO')||c.startsWith('STOP')),false);
    await assert.rejects(owner.add(f.job),/startup_cancelled/);
    return {kind:'stop_'+stage,status:'PASS'};
}
function settingsBuffer() {
    const values={TYPESER_DATABASE_URL:'jdbc:postgresql://localhost:5432/typeser_dev',TYPESER_DATABASE_USER:'synthetic',
        TYPESER_DATABASE_PASSWORD:'SYNTHETIC_PRIVATE_SENTINEL',TYPESER_DEPLOY_TOKEN:'SYNTHETIC_PRIVATE_SENTINEL'};
    const bytes=Buffer.from(JSON.stringify(values)+'\r\n');let reads=0;
    const settingsSource=declarations('src/tooling/local-settings.ts',['readLocalDevSettingsSnapshot','readLocalDevSettings'])
        .replaceAll('import.meta.url',JSON.stringify(new URL('../../tooling/local-settings.ts',import.meta.url).href));
    const api=runInNewContext(settingsSource+
        '\n({readLocalDevSettingsSnapshot,readLocalDevSettings});',{
        path,TextDecoder,createHash,readFileSync:()=>{reads++;return reads===1?bytes:Buffer.from('{}');},realpathSync:p=>p,lstatSync:()=>({isFile:()=>true})});
    const snapshot=api.readLocalDevSettingsSnapshot('C:\\synthetic');assert.equal(reads,1);
    assert.equal(snapshot.sha256,createHash('sha256').update(bytes).digest('hex'));
    assert.equal(snapshot.values.TYPESER_DATABASE_PASSWORD,values.TYPESER_DATABASE_PASSWORD);
    reads=0;const old=api.readLocalDevSettings('C:\\synthetic');assert.equal(reads,1);
    assert.equal(old.TYPESER_DATABASE_USER,'synthetic');old.TYPESER_DATABASE_USER='old mutable API';
    return {kind:'settings_same_buffer_and_delegation',status:'PASS'};
}
async function finiteDeliveryFailure() {
    const d=descriptor(),f=runtime(d);await f.worker.start('logs');let deliveries=0,eof=0;
    f.child.stdin.end=text=>{if(text===undefined){eof++;f.child.stdin.writableEnded=true;return;}deliveries++;throw new Error('SYNTHETIC_PRIVATE_SENTINEL');};
    await assert.rejects(f.worker.checkTarget('f'.repeat(64)),/diagnostic_delivery_unconfirmed/);
    await assert.rejects(f.worker.checkTarget('f'.repeat(64)),/diagnostic_not_started/);
    assert.equal(deliveries,1);assert.equal(eof,1);f.child.emit('close',0,null);
    assert.throws(()=>f.worker.targetObservation(),/target_probe_refused/);
    assert.equal(f.logs.join('').includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
    return {kind:'finite_delivery_failure_never_retries',status:'PASS'};
}
async function parentCase(sourcePaths,kind) {
    // The receipt/provider owners are real declarations. Only tool/OS/child boundaries are synthetic.
    const root=sourcePaths.mkdir('.local/verification/target-parent-'+randomUUID());
    for(const name of ['pom.xml','package.json','package-lock.json','vite.config.ts','tsconfig.json','tsconfig.node.json'])
        fs.writeFileSync(path.join(root,name),name==='pom.xml'?'<project/>':'{}\n',{flag:'wx'});
    fs.mkdirSync(path.join(root, 'common-resources'));
    fs.copyFileSync(sourcePaths.file('common-resources/typeser-demo-apps.json'),path.join(root,'common-resources/typeser-demo-apps.json'));
    const paths=new LauncherPaths(root);
    paths.mkdir('scripts/toolchains');paths.mkdir('solutions.demo/empty_template');paths.mkdir('src/platform');paths.mkdir('secrets');
    fs.copyFileSync(sourcePaths.file('scripts/toolchains/windows-x64.json'),paths.file('scripts/toolchains/windows-x64.json'));
    fs.writeFileSync(paths.file('src/platform/fixture.ts'),'immutable\n',{flag:'wx'});
    fs.writeFileSync(paths.file('solutions.demo/empty_template/model.ts'),'mutable\n',{flag:'wx'});
    paths.writeNew('secrets/dev-secrets.json',{TYPESER_DATABASE_URL:'jdbc:postgresql://localhost:5432/typeser_dev',
        TYPESER_DATABASE_USER:'fixture',TYPESER_DATABASE_PASSWORD:'SYNTHETIC_PRIVATE_SENTINEL',TYPESER_DEPLOY_TOKEN:'SYNTHETIC_PRIVATE_SENTINEL'});
    const tools={node:{directoryPath:paths.mkdir('synthetic-provider/node'),executablePath:'',npmCliPath:''},
        java:{directoryPath:paths.mkdir('synthetic-provider/java'),executablePath:''},
        maven:{directoryPath:paths.mkdir('synthetic-provider/maven'),bootstrapJar:'boot/plexus-classworlds-2.11.0.jar'}};
    tools.node.executablePath=path.join(tools.node.directoryPath,'node.exe');
    tools.node.npmCliPath=path.join(tools.node.directoryPath,'node_modules/npm/bin/npm-cli.js');
    tools.java.executablePath=path.join(tools.java.directoryPath,'bin/java.exe');
    const mavenExecutable=path.join(tools.maven.directoryPath,'bin/mvn.cmd');
    for(const p of [tools.node.executablePath,tools.node.npmCliPath,tools.java.executablePath,mavenExecutable,path.join(tools.maven.directoryPath,tools.maven.bootstrapJar)]){
        fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,'synthetic, never execute',{flag:'wx'});
    }
    paths.mkdir('.local/toolchains/.home');paths.mkdir('.local/tmp');
    for(const [p,b]of [['npm-user.npmrc',''],['npm-global.npmrc',''],['maven-settings.xml','<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>']])
        fs.writeFileSync(paths.file('.local/toolchains/.home/'+p),b,{flag:'wx'});
    const d=descriptor(root),f=runtime(d);
    const context={...f.context,process:{...f.context.process,execPath:tools.node.executablePath},...fs,createHash,randomUUID,randomBytes,timingSafeEqual,
        AppCatalog,registryDigest,parseRegisteredSelection,selectedSource,solutionInputs,readRegistry,resolveApplication,readLocalDevSettingsSnapshot,LauncherPaths,OwnedProcess:f.Owned,
        physicalToolFile:p=>p,verifiedManagedTool:()=>{throw new Error('No managed provider fixture');},safeFailure:e=>e.message};
    const code=[
        declarations('src/tooling/startup-selection.ts',['parseStartupSelection','scopeForRegistry','readStartupScope','selectedBuildIntent','assertSelectedBuildIntentCurrent','sameStartupScope']),
        declarations('src/tooling/runtime-scope.ts',['fields','uuid','identity','runtimeRunScope','assertRuntimeRunScope','runtimeActionRequest','assertRuntimeActionRequest','runtimeActivationPlan']),
        declarations('src/tooling/toolchain-provider.ts',['classifySelectedTool','physicalToolFile','toolFileDigest','buildProviderIdentity','assertBuildProviderCurrent']),
        declarations('src/tooling/quick-start.ts',['sameRecordedValue','assertSelectedBuildContext','javaBuildOutputPaths','readSelectedBuildReceipt','prepareSelectedLaunch','ownedEnvironment','assertBuildSettings','LauncherCoordinator']),
        declarations('src/tooling/selected-target-probe.ts',['probeSelectedTarget']),
        '\n({selectedBuildIntent,buildProviderIdentity,runtimeRunScope,runtimeActionRequest,probeSelectedTarget,LauncherCoordinator})'
    ].join('\n');
    const api=runInNewContext(code,context);
    const intent=api.selectedBuildIntent(paths,{actions:['build'],configurations:['empty_template'],tools:{node:tools.node.executablePath,java:tools.java.executablePath,maven:mavenExecutable},database:null});
    const provenance=Object.fromEntries(['node','java','maven'].map(id=>{
        const executablePath=id==='maven'?mavenExecutable:tools[id].executablePath;
        const checkedFile=id==='maven'?path.join(tools.maven.directoryPath,tools.maven.bootstrapJar):executablePath;
        return [id,{kind:'existing',id,executablePath,directoryPath:tools[id].directoryPath,files:{[checkedFile]:createHash('sha256').update(fs.readFileSync(checkedFile)).digest('hex')},versions:{synthetic:'never executed'}}];
    }));
    const provider={root,pinsetSha256:paths.digest('scripts/toolchains/windows-x64.json'),tools,provenance};provider.identity=api.buildProviderIdentity(provider);
    // Use the same actual OwnedProcess body in a context whose OS identity matches the synthetic Java executable.
    f.context.processIdentity=async()=>({pid:f.child.pid,parentPid:77,created:'1',executable:tools.java.executablePath,commandLine:'synthetic-java'});
    // VM global functions resolve from the shared object. Update its method rather than importing any provider.
    const Coordinator=api.LauncherCoordinator;
    Coordinator.prototype.save=function(){};
    const owner=new Coordinator(paths,'f'.repeat(64),d.runId);owner.server={listening:true};owner.activeWritten=true;owner.identity={pid:77};
    const directory=owner.directory;paths.mkdir(directory);
    const buildDir='.local/launcher/runs/'+d.buildRunId;paths.mkdir(buildDir+'/java-output/test-classes');
    const artifact=paths.file(buildDir+'/java-output/typeser-host.jar');fs.writeFileSync(artifact,'synthetic jar',{flag:'wx'});
    // dependencyPaths is an existing boundary, with synthetic declared package roots and no resolution fallback.
    const dependencyPaths=Object.fromEntries(['vite','typescript','@babel/parser','react','react-dom','terser'].map(x=>[x,paths.file('synthetic-provider/'+x.replaceAll('/','-'))]));
    paths.dependencyPaths=()=>({...dependencyPaths});
    const home=paths.file('.local/toolchains/.home');
    const receipt={format:3,root,runId:d.buildRunId,inputs:paths.inputs(),tools:provenance,dependencyPaths,
        npmUserConfig:path.join(home,'npm-user.npmrc'),npmGlobalConfig:path.join(home,'npm-global.npmrc'),mavenSettings:path.join(home,'maven-settings.xml'),
        mavenRepository:path.join(home,'repository'),javascriptBuilds:[...intent.javascriptApplications],outputDirectory:paths.file(buildDir+'/java-output'),
        testClasses:paths.file(buildDir+'/java-output/test-classes'),artifact,artifactSha256:paths.digest(buildDir+'/java-output/typeser-host.jar'),
        publication:'not_performed',database:'not_connected',kind:'selected-build',scope:intent.scope,providerIdentity:provider.identity,pinsetSha256:provider.pinsetSha256,
        quickStartReady:false,buildSettings:Object.fromEntries(['npm-user.npmrc','npm-global.npmrc','maven-settings.xml'].map(x=>[x,paths.digest('.local/toolchains/.home/'+x)]))};
    const receiptPath=buildDir+'/selected-build-receipt.json';paths.writeNew(receiptPath,receipt);
    const run=api.runtimeRunScope(paths,{runId:d.runId,configurations:['empty_template'],database:{host:'localhost',port:5432,name:'typeser_dev'}});
    const request=api.runtimeActionRequest(paths,run,d.startRequestId,['start']);
    if(kind==='before-frame')owner.stopIntent=true;
    if(kind==='no-lease')owner.activeWritten=false;
    f.child.stdin.end=(text)=>{
        assert.equal(f.child.stdin.writableEnded,false);f.child.stdin.writableEnded=true;f.commands.push(text===undefined?'EOF':text);
        if(text===undefined){f.child.emit('close',1,null);return;}
        const binding=owner.workers.at(-1).job.diagnostic;
        const currentFrame=fs.readFileSync(paths.file(binding.framePath),'utf8');
        assert.equal(currentFrame.includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
        assert.equal(JSON.stringify(owner.workers.at(-1).job.env).includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
        assert.equal(JSON.stringify(owner.workers.at(-1).job.args).includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
        f.child.stdout.emit('data',wire(result(binding)));
        if(kind==='settings')fs.appendFileSync(paths.file('secrets/dev-secrets.json'),' ');
        if(kind==='source')fs.appendFileSync(paths.file('src/platform/fixture.ts'),'changed');
        if(kind==='provider')fs.appendFileSync(tools.java.executablePath,'changed');
        if(kind==='registry')fs.appendFileSync(paths.file('common-resources/typeser-demo-apps.json'),' ');
        if(kind==='frame')fs.appendFileSync(paths.file(binding.framePath),' ');
        if(kind==='stop-after-result')owner.stopIntent=true;
        f.child.emit('close',0,null);
    };
    const pending=api.probeSelectedTarget(owner,{intent,provider},receiptPath,request,d.probeRequestId,d.nonce);
    if(kind==='good') {
        const observed=await pending;assert.equal(observed.expectedData.target.databaseOid,'42');assert.equal(observed.quickStartReady,false);
        assert.equal(fs.existsSync(paths.file(directory+'/selected-probe-'+d.probeRequestId+'.json')),false);
        assert.equal(JSON.stringify(observed).includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
    }else {
        await assert.rejects(pending,/selected_target_probe_refused|startup_cancelled/);
        if(['before-frame','no-lease'].includes(kind))assert.equal(f.commands.length,0);
        else assert.equal(fs.existsSync(paths.file(directory+'/selected-probe-'+d.probeRequestId+'.json')),true);
    }
    assert.equal(f.logs.join('').includes('SYNTHETIC_PRIVATE_SENTINEL'),false);
    return {kind:'parent_'+kind,status:'PASS',realProcesses:0};
}
async function startupSubset() {
    const file='src/test/launcher/check-launcher-startup.mjs',text=source(file);
    // Reuse the verified startup cases without invoking the separate PowerShell integration check.
    const names=['declaration','deferred','lifecycle','orchestration','clientWait','acknowledgedClient'];
    const context={assert,readFileSync:fs.readFileSync,stripTypeScriptTypes,runInNewContext,parse,path,
        process:{platform:process.platform},setTimeout,clearTimeout,queueMicrotask,Promise,Error,Date,AbortSignal,URL,
        declaration:(file,name)=>declarations(file,[name])+'\n('+name+')'};
    const code=declarations(file,names.filter(n=>n!=='declaration'))+'\n({lifecycle,orchestration,clientWait,acknowledgedClient})';
    const api=runInNewContext(code,context),checks=[];
    for(const x of ['before-build','npm-ci','maven','java','vite-one'])checks.push(await api.lifecycle(x));
    for(const x of ['success','reuse','browser','unknown','ts','refusal','stop'])checks.push(await api.orchestration(x));
    checks.push(await api.clientWait('success'),await api.clientWait('unknown'),await api.acknowledgedClient());
    assert.equal(checks.length,15);
    return {source:file,sourceSha256:createHash('sha256').update(text).digest('hex'),cases:15,checks,fullDriver:'NOT_RUN',powershellFixture:'NOT_RUN'};
}
async function main() {
    const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..'),paths=new LauncherPaths(root),checks=[];
    for(const kind of ['good','split','extra','bad-then-good','duplicate','duplicate-key','escaped-duplicate','unknown-key','stale','endpoint',
        'numeric-id','zero-id','blocked-secret','stderr','malformed','long','tail','no-newline','stdin-error','ipc','exit','signal','no-result','no-close'])
        checks.push(await protocol(kind));
    for(const kind of ['cancel','null','failure'])checks.push(await identityCancellation(kind));
    for(const stage of ['before-spawn','identity','before-input','input','result'])checks.push(await coordinatorStop(stage));
    checks.push(settingsBuffer(),await finiteDeliveryFailure());
    for(const kind of ['good','before-frame','no-lease','settings','source','provider','registry','frame','stop-after-result'])checks.push(await parentCase(paths,kind));
    const subset=await startupSubset();
    const evidence='.local/verification/selected-target-probe-'+randomUUID()+'.json';
    paths.writeNew(evidence,{status:'PASS',checks,startupSubset:subset,realProcesses:0,database:'not_connected',hostStarted:false});
    console.log(JSON.stringify({status:'PASS',diagnosticCases:checks.length,startupVmCases:15,oldStartupFull:'NOT_RUN',powershellFixture:'NOT_RUN',evidence}));
}
await main();
