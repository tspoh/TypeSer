import assert from 'node:assert/strict';
import {copyFileSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';

function declaration(file,name) {
    const text=readFileSync(new URL('../../../'+file,import.meta.url),'utf8');
    const ast=parse(text,{sourceType:'module',plugins:['typescript']});
    const node=ast.program.body.map(n=>n.type==='ExportNamedDeclaration'?n.declaration:n).find(n=>n?.id?.name===name);
    assert.ok(node,name);return stripTypeScriptTypes(text.slice(node.start,node.end))+`\n(${name})`;
}
function deferred() {let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}

async function lifecycle(stage) {
    const events=[];const pending=deferred();let owner;let listener;let entered=false;
    class Paths {constructor(root){this.root=root;}file(relative){return relative;}mkdir(relative){return relative;}inputs(){return {};}dependencyPaths(){return {};}digest(){return 'fixture';}writeNew(){events.push('receipt');}}
    class Worker {
        constructor(paths,runId,job){this.paths=paths;this.runId=runId;this.job=job;this.done=false;}
        async start(){events.push('spawn:'+this.job.label);}
        hello(){events.push('hello');}
        async event(){if(stage===this.job.label){entered=true;await pending.promise;}return {event:'ready'};}
        async exit(){if(stage===this.job.label){entered=true;await pending.promise;}this.done=true;return {code:0};}
        async assertOwned(){return this.done?'exited':'running';}
        async stop(){if(this.job.protocol==='stdin'){events.push('java_admission_closed');throw new Error('stop_incomplete: journal_drain_unavailable');}this.done=true;return {event:'closed'};}
        snapshot(){return {exited:this.done?{code:0}:null};}
    }
    const registry={environments:{dev:{authoringPort:16002}},schemas:{empty:{targets:{dev:{}}},demo:{targets:{dev:{}}}},applications:{}};
    const tools={node:{executablePath:'node',directory:'node'},java:{executablePath:'java'},maven:{executablePath:'maven'},postgresql:{executablePath:'pg'}};
    const context={OwnedProcess:Worker,randomUUID:()=> '00000000-0000-0000-0000-000000000001',safeFailure:e=>e.message,existsSync:()=>false,
        setTimeout,clearTimeout,Promise,Error,process:{platform:'win32'},verifiedTools:()=>tools,ownedEnvironment:()=>({}),assertBuildSettings:()=>{},
        AppCatalog:class {combined={registry};},solutionInputs:()=>[],resolveApplication:()=>({app:{requestMode:'dba'},target:{entryPointId:16200}}),path,
        mavenBuildJob:()=>({job:{label:'maven',protocol:'exit'},artifactRelative:'jar',outputDirectory:'output',testClasses:'tests'})};
    const Coordinator=runInNewContext(declaration('src/tooling/quick-start.ts','LauncherCoordinator'),context);
    Coordinator.prototype.listen=async function(){events.push('lease');};
    Coordinator.prototype.save=function(){events.push('phase:'+this.phase);};
    const build=runInNewContext(declaration('src/tooling/quick-start.ts','buildProject'),context);
    const fakeProcess={argv:['node','host','fixture'],connected:true,once:(event,callback)=>{listener=callback;},send:(message,callback)=>{
        if(stage==='before-build'){entered=true;pending.promise.then(()=>callback());}else queueMicrotask(()=>callback());
    },disconnect(){this.connected=false;}};
    const host=runInNewContext(declaration('src/tooling/quick-start-host.ts','main'),{...context,process:fakeProcess,LauncherPaths:Paths,
        LauncherCoordinator:function(...args){owner=new Coordinator(...args);return owner;},preparedTarget:()=>({port:15432}),assertPortsFree:async()=>{},devPlan:()=>({ports:[],applications:[]}),
        buildProject:build,startOwnedPostgres:async()=>events.push('postgres'),javaJob:()=>({label:'java',protocol:'stdin'}),viteJobs:()=>[{label:'vite-one',protocol:'ipc'},{label:'vite-two',protocol:'ipc'}],
        observeFirstStart:async()=>{events.push('publication_workflow');return {status:'complete',code:'fixture'};}});
    await host();const completion=listener({root:'fixture',capability:'a'.repeat(64)});
    for(let i=0;i<100&&!entered;i++)await new Promise(r=>setTimeout(r,1));assert.equal(entered,true,stage);
    const stopped=owner.stop().then(()=>null,error=>error);
    assert.equal(owner.stopRequested,true);
    if(stage==='vite-one') {
        const error=await stopped;assert.match(error.message,/journal_drain_unavailable/);assert.equal(owner.phase,'stop_incomplete');
        assert.equal(events.includes('java_admission_closed'),true);pending.resolve();await completion;
    } else {pending.resolve();await completion;await stopped;}
    assert.equal(events.includes('spawn:vite-two'),false,stage);
    assert.equal(events.includes('publication_workflow'),false,stage);
    assert.notEqual(owner.phase,'prepared_running');assert.notEqual(owner.phase,'prepared_complete');
    if(['before-build','npm-ci','maven'].includes(stage)){assert.equal(events.includes('postgres'),false);assert.equal(events.includes('spawn:java'),false);assert.equal(events.includes('receipt'),false);assert.equal(owner.phase,'stopped');}
    else {assert.equal(owner.phase,'stop_incomplete');await assert.rejects(owner.stop(),/journal_drain_unavailable/);assert.equal(owner.phase,'stop_incomplete');}
    await assert.rejects(owner.add({label:'forbidden',protocol:'exit'}),/startup_cancelled/);assert.equal(events.includes('spawn:forbidden'),false);
    return {stage,phase:owner.phase,events};
}

async function orchestration(kind) {
    const snapshots=[];const opens=[];let stopped=false;let reads=0;
    const good=schema=>({confirmed:true,code:'confirmed_current',serverOutcome:'committed',sourceOutcome:'not_required',observedInRun:true,evidenceId:'known',database:{schema,revision:'1'}});
    const before=schema=>({...good(schema),confirmed:false,code:'not_attempted',observedInRun:false,serverOutcome:null,sourceOutcome:null});
    const registry={environments:{dev:{authoringPort:16002}},schemas:{empty:{targets:{dev:{}}},demo:{targets:{dev:{}}}}};
    const coordinator={runId:'run-public-id',paths:{root:'fixture',file:r=>r},firstStartUrls:[],assertStartup(){if(stopped)throw new Error('startup_cancelled');},async startup(operation){this.assertStartup();const result=await operation();this.assertStartup();return result;}};
    const observe=runInNewContext(declaration('src/tooling/launcher-first-start.ts','observeFirstStart'),{
        AppCatalog:class {combined={registry};},readLocalDevSettings:()=>({TYPESER_DEPLOY_TOKEN:'private-fixture-capability'}),
        resolveApplication:(r,e,key)=>({target:{entryPointId:key.startsWith('empty')?(key.endsWith('dba')?16200:16220):(key.endsWith('dba')?16300:16320)}}),
        openFirstStartUrl:async(c,url)=>{opens.push(url);assert.equal(url.includes('capability'),false);if(kind==='browser')throw new Error('unavailable');if(kind==='stop')stopped=true;},
        localHttpFetch:async(url,options)=>{
            assert.equal(url.includes('private-fixture-capability'),false);
            assert.ok(url.startsWith('http://localhost:'),url);
            if(url.includes('/api/root/')) {
                assert.equal(options.headers.Origin,'http://localhost:16002');
                reads++;let observations={empty:reads===1&&kind!=='reuse'?before('empty'):good('empty'),demo:reads===1&&kind!=='reuse'?before('demo'):good('demo')};
                if(kind==='unknown')observations={empty:before('empty'),demo:before('demo')};
                if(kind==='ts'&&reads>1)observations.demo={...good('demo'),confirmed:false,code:'source_committed_ts_sync_failed',sourceOutcome:'committed_ts_sync_failed'};
                if(kind==='refusal'&&reads>1)observations.demo={...before('demo'),serverOutcome:'rolled_back'};
                snapshots.push(observations);return {ok:true,json:async()=>({ok:1,runId:coordinator.runId,configurations:observations})};
            }
            return {status:200};
        },AbortSignal,Date,setTimeout,Error,Promise});
    if(kind==='stop'){await assert.rejects(observe(coordinator,10,1),/startup_cancelled/);assert.equal(opens.length,1);return {kind,opens:1};}
    const result=await observe(coordinator,5,1);
    if(['success','reuse'].includes(kind)){assert.equal(result.status,'complete');assert.equal(result.applications.length,2);assert.equal(result.applications.every(a=>a.runtime.http&&a.runtime.scenario==='not_verified'),true);}
    else assert.equal(result.status,'attention');
    if(kind==='reuse')assert.equal(opens.length,0);else assert.equal(opens.length,kind==='browser'?1:2);
    if(kind==='ts')assert.equal(result.applications[0].publication.serverOutcome,'committed');
    return {kind,status:result.status,code:result.code,opens:opens.length};
}

async function clientWait(kind) {
    let time=0;let requests=0;const progress=[];
    const wait=runInNewContext(declaration('src/tooling/quick-start.ts','waitForPreparedStart'),{
        Date:{now:()=>time},activeRun:async()=>({runId:'owned'}),controlRun:async(p,a,cap,operation)=>{assert.equal(operation,'status');requests++;return {phase:kind==='unknown'?'starting':['starting','building','observing_first_publication','prepared_complete'][Math.min(requests-1,3)],firstStartResult:{status:'complete'}};},
        setTimeout:callback=>{time++;queueMicrotask(callback);},Error,Promise});
    const result=await wait({},'private-fixture-capability',value=>progress.push(value),5,1);
    assert.equal(result.phase,kind==='unknown'?'start_outcome_unknown':'prepared_complete');assert.ok(requests>1);assert.ok(progress.length>0);
    return {kind:'client_'+kind,phase:result.phase,requests,progress};
}

async function acknowledgedClient() {
    const events=[];let message;
    class Paths {constructor(root){this.root=root;}mkdir(){}file(relative){return relative;}}
    const child={connected:true,once(name,callback){if(name==='message')message=callback;return this;},send(){queueMicrotask(()=>message({ok:true,root:'fixture',phase:'starting'}));},
        unref(){events.push('unref');},disconnect(){events.push('disconnect');this.connected=false;}};
    const command=runInNewContext(declaration('src/tooling/quick-start.ts','managedCommand'),{LauncherPaths:Paths,activeRun:async()=>null,
        verifiedTools:()=>({node:{executablePath:'node'}}),openSync:()=>3,closeSync:()=>events.push('log_closed'),spawn:()=>child,ownedEnvironment:()=>({}),randomUUID:()=> 'fixture',
        waitForPreparedStart:async()=>{assert.deepEqual(events,['unref','disconnect']);events.push('wait_result');return {phase:'prepared_complete',firstStartResult:{status:'complete'}};},setTimeout,clearTimeout,Error,Promise});
    const result=await command('fixture','start','a'.repeat(64),true);assert.equal(result.phase,'prepared_complete');assert.deepEqual(events,['unref','disconnect','wait_result','log_closed']);
    return {kind:'ack_is_not_completion',events};
}

async function powershellProgress(root) {
    if(process.platform!=='win32')throw new Error('Windows fixture required');
    const directory=mkdtempSync(path.join(root,'.local/verification/ps-progress-'));
    const file=path.join(directory,'progress.ps1'), node=path.join(directory,'node.exe');
    copyFileSync(process.execPath,node);
    const source=`& {
param([string]$Root,[string]$Node)
$ErrorActionPreference='Stop'
Import-Module ([IO.Path]::Combine($PSHOME,'Modules','Microsoft.PowerShell.Utility','Microsoft.PowerShell.Utility.psd1')) -Scope Local
$tokens=$null;$parseErrors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile([IO.Path]::Combine($Root,'scripts/toolchains/checkout.ps1'),[ref]$tokens,[ref]$parseErrors)
if($parseErrors.Count){throw 'PowerShell parse error'}
foreach($name in @('Fail','Assert-Physical','Quote-Argument','Invoke-ToolProcess','Invoke-Owned')) {
 $function=$ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true)
 . ([scriptblock]::Create($function.Extent.Text))
}
$code='process.stderr.write("TYPESER_PROGRESS {\\"phase\\":\\"building\\",\\"elapsedSeconds\\":0}\\nTYPESER_PROGRESS {\\"phase\\":\\"prepared_complete\\",\\"elapsedSeconds\\":1}\\n");process.stdout.write("{\\"complete\\":true}");'
$result=Invoke-Owned $Root $Node @('-e',$code) '' 15000 $true
if($result.code -ne 0){throw $result.stderr}
[Console]::Out.WriteLine($result.stdout)
} @args
`;
    writeFileSync(file,source,{flag:'wx'});
    const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',file,'-Root',root,'-Node',node],
        {cwd:root,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,PATH:path.join(process.env.SystemRoot,'System32'),
            PSExecutionPolicyPreference:process.env.PSExecutionPolicyPreference},stdio:['ignore','pipe','pipe']});
    let output='',errors='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>errors+=data);
    let timer;
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);timer=setTimeout(()=>{child.unref();reject(new Error('progress fixture timed out; no force stop'));},30000);}).finally(()=>clearTimeout(timer));
    assert.equal(code,0,errors);assert.equal(JSON.parse(output).complete,true);assert.match(errors,/TypeSer: building \(0 s\)/);assert.match(errors,/TypeSer: prepared_complete \(1 s\)/);
    return {kind:'actual_powershell_progress',exit:code,stderr:errors.trim()};
}

async function main() {
    const checks=[];
    for(const stage of ['before-build','npm-ci','maven','java','vite-one'])checks.push(await lifecycle(stage));
    for(const kind of ['success','reuse','browser','unknown','ts','refusal','stop'])checks.push(await orchestration(kind));
    const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
    checks.push(await clientWait('success'),await clientWait('unknown'),await acknowledgedClient(),await powershellProgress(root));
    writeFileSync(path.join(root,'.local/verification/launcher-startup-'+randomUUID()+'.json'),JSON.stringify({status:'PASS',database:'not_connected',realServicesStarted:0,checks},null,2),{flag:'wx'});
    console.log(JSON.stringify({status:'PASS',checks:checks.length,database:'not_connected',realServicesStarted:0}));
}
await main();
