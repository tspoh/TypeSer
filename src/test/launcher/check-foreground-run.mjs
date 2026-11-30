import {AppCatalog,selectedSource,solutionInputs} from '../../tooling/app-catalog.ts';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {OwnedProcess,processIdentity} from '../../tooling/launcher-process.ts';
import {ForegroundBuildOwner} from '../../tooling/foreground-run.ts';
import {prepareBuildSettings,assertBuildSettings,safeFailure} from '../../tooling/quick-start.ts';
import {selectedBuildIntent,assertSelectedBuildIntentCurrent} from '../../tooling/startup-selection.ts';
import {readRegistry,resolveApplication} from '../../tooling/app-registry.ts';
import {physicalToolFile,mavenArguments} from '../../tooling/toolchain-provider.ts';

async function main(){
    assert.equal(process.argv.length,2,'Autonomous check accepts no live target');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));assert.equal(source.root,fs.realpathSync(process.cwd()));
    const base='.local/verification/foreground-build-'+randomUUID(),inputs=source.inputs();source.mkdir(base);
    const checks=[],owners=[],releases=[];const systemRoot=process.env.SystemRoot;
    const env={SystemRoot:systemRoot,WINDIR:systemRoot,PATH:path.dirname(process.execPath),TEMP:source.mkdir(base+'/tmp'),TMP:source.file(base+'/tmp')};
    function write(paths,relative,value){const parent=path.posix.dirname(relative);if(parent!=='.')paths.mkdir(parent);fs.writeFileSync(paths.file(relative),value,{flag:'wx'});}
    function fixture(name,full=false){
        const root=source.mkdir(base+'/'+name);
        for(const relative of full?Object.keys(inputs):['pom.xml','common-resources/typeser-demo-apps.json','scripts/toolchains/windows-x64.json']){
            const target=path.join(root,relative);assert.ok(target.startsWith(root+path.sep));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,fs.readFileSync(source.file(relative)),{flag:'wx'});
        }
        return new LauncherPaths(root);
    }
    function owner(paths,progress=()=>{},Type=ForegroundBuildOwner){const value=new Type(paths,progress);owners.push(value);return value;}
    function job(paths,label,body){return{label,executable:process.execPath,args:['-e',body],cwd:paths.root,env,protocol:'exit'};}
    function held(paths,label,extra='',onRelease=''){
        paths.mkdir('.local');const release=paths.file('.local/release-'+randomUUID()),ready=paths.file('.local/ready-'+randomUUID());releases.push(release);
        const body="const fs=require('node:fs');"+extra+"fs.writeFileSync("+JSON.stringify(ready)+",'ready');const poll=setInterval(()=>{if(fs.existsSync("+JSON.stringify(release)+")){clearInterval(poll);"+onRelease+"process.stdout.write('',()=>process.stderr.write('',()=>process.exit(0)));}},10);setTimeout(()=>process.exit(19),30000).unref();";
        return{job:job(paths,label,body),ready,release:()=>fs.writeFileSync(release,'release')};
    }
    async function until(test,timeout=5000){const start=Date.now();while(!test()){assert.ok(Date.now()-start<timeout,'bounded fixture wait');await new Promise(resolve=>setTimeout(resolve,10));}}
    async function competing(paths){const other=owner(paths);await assert.rejects(other.acquire(),/checkout_busy/);await other.finish();}
    function declarations(file,names){
        const text=fs.readFileSync(source.file(file),'utf8'),ast=parse(text,{sourceType:'module',plugins:['typescript']});
        const nodes=ast.program.body.map(node=>node.type==='ExportNamedDeclaration'?node.declaration:node).filter(node=>names.includes(node?.id?.name));
        assert.deepEqual(new Set(nodes.map(node=>node.id.name)),new Set(names));
        return stripTypeScriptTypes(nodes.map(node=>text.slice(node.start,node.end)).join('\n'));
    }
    function world(overrides={}){
        const context={...fs,path,createHash,randomUUID,Buffer,TextDecoder,Promise,Error,Set,Map,structuredClone,process,createServer,spawn,
            setTimeout,clearTimeout,physicalToolFile,LauncherPaths,safeFailure,
            processIdentity:()=>{throw new Error('OS probe forbidden by fixture');},...overrides};
        return runInNewContext(declarations('src/tooling/launcher-process.ts',['OwnedProcess'])+'\n'+declarations('src/tooling/foreground-run.ts',['ForegroundBuildOwner'])+'\n({OwnedProcess,ForegroundBuildOwner})',context);
    }
    function fakeChild(code=0,signal=null,error=false){
        const child=new EventEmitter();child.pid=123456;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=new EventEmitter();child.stdin.end=()=>{};
        child.kill=()=>{throw new Error('force kill forbidden');};child.unref=()=>{throw new Error('unref forbidden');};
        queueMicrotask(()=>{if(error)child.emit('error',new Error('synthetic spawn error'));child.emit('close',code,signal);});return child;
    }
    try{
        // Any accidental default OS probe fails before starting PowerShell.
        delete process.env.SystemRoot;
        await assert.rejects(processIdentity(source,process.pid),/unsupported_identity_probe/);checks.push('default OS identity guard remains active without launching a probe');
        for(const protocol of ['ipc','stdin','diagnostic','postgres']){
            const paths=fixture('invalid-'+protocol);
            assert.throws(()=>new OwnedProcess(paths,randomUUID(),{...job(paths,'refused',''),protocol},{mode:'foreground-exit',beforeSpawn:()=>{}}),/foreground_exit_only/);
            assert.equal(fs.existsSync(paths.file('.local')),false);
        }
        checks.push('foreground rejects every non-exit protocol before IO');
        {
            const paths=fixture('cancel-before-acquire'),run=owner(paths);run.requestStop();await assert.rejects(run.acquire(),/foreground_stop_requested/);assert.equal(fs.existsSync(paths.file('.local')),false);await run.finish();checks.push('stop before acquire creates no lease or child');
        }
        {
            const paths=fixture('lease'),run=owner(paths);await run.acquire();await competing(paths);await run.finish();const next=owner(paths);await next.acquire();await next.finish();checks.push('competing owner cannot acquire or release the current root lease');
        }
        {
            const paths=fixture('active-state');write(paths,'.local/launcher/active.json','unrelated retained state');const before=paths.digest('.local/launcher/active.json'),run=owner(paths);await assert.rejects(run.acquire(),/active_state_exists/);await run.finish();assert.equal(paths.digest('.local/launcher/active.json'),before);checks.push('existing active state refused without reading or replacing it');
        }
        {
            const paths=fixture('external-executable'),run=owner(paths);await run.acquire();assert.throws(()=>paths.physical(process.execPath),/path_outside_checkout/);
            const worker=await run.add(job(paths,'early',"process.stdout.write('owned stdout');process.stderr.write('owned stderr');"));
            assert.deepEqual(await worker.exit(5000),{code:0,signal:null});assert.deepEqual(await worker.originalClose(),{code:0,signal:null});assert.equal(worker.identity,null);
            await assert.rejects(worker.assertOwned(),/foreground_original_handle_only/);await assert.rejects(worker.stop('x'),/foreground_exit_wait_only/);
            assert.equal(fs.readFileSync(paths.file(run.directory+'/early.stdout.log'),'utf8'),'owned stdout');await run.finish();checks.push('real early exit from external executable retains original completion and logs without OS identity');
        }
        {
            const paths=fixture('exit-failure'),run=owner(paths);await run.acquire();const pending=run.add(job(paths,'bad','process.exit(7);'));
            let worker;try{worker=await pending;await assert.rejects(worker.exit(5000),/foreground_child_exit_failed/);}catch(error){assert.match(error.message,/foreground_child_exit_failed/);}
            await assert.rejects(run.add(job(paths,'later',"throw new Error('must not execute')")),/foreground_child_exit_failed/);await run.finish();checks.push('real nonzero child blocks later work');
        }
        {
            const paths=fixture('start-failure'),run=owner(paths);await run.acquire();
            await assert.rejects(run.add({...job(paths,'missing',''),executable:paths.file('.local/intentionally-missing.exe')}),/selected_tool_missing/);
            assert.throws(()=>run.assertStartup(),/selected_tool_missing/);
            await assert.rejects(run.add(job(paths,'later',"throw new Error('must not execute')")),/selected_tool_missing/);
            await run.finish();assert.equal(fs.existsSync(paths.file(run.directory+'/missing.stdout.log')),false);checks.push('no-child start failure remains latched and prevents later work');
        }
        {
            const paths=fixture('stop-before-spawn'),run=owner(paths);await run.acquire();const pending=run.add(job(paths,'never',"throw new Error('must not execute')"));run.requestStop();await assert.rejects(pending,/foreground_stop_requested/);await run.finish();assert.equal(fs.existsSync(paths.file(run.directory+'/never.stdout.log')),false);checks.push('registered worker stop before spawn performs no child IO');
        }
        {
            const paths=fixture('stop-during-build'),run=owner(paths);await run.acquire();const item=held(paths,'held');let later=false;
            const operation=run.startup(async()=>{const worker=await run.add(item.job);await worker.exit(5000);});const settled=operation.then(()=>null,error=>error);
            await until(()=>fs.existsSync(item.ready));run.requestStop();run.requestStop();const ending=run.finish().then(()=>{later=true;});await competing(paths);assert.equal(later,false);item.release();assert.match((await settled).message,/foreground_stop_requested/);await ending;assert.equal(later,true);checks.push('duplicate stop during real build waits original close and rejects late completion');
        }
        {
            const paths=fixture('probe-limit'),run=owner(paths);await run.acquire();const result=await run.probe(job(paths,'unused',"process.stdout.write('x'.repeat(40000));process.stderr.write('y'.repeat(25536));"));assert.equal(result.code,0);assert.equal(result.stdout.length+result.stderr.length,65536);await run.finish();checks.push('real tool probe accepts exactly 65536 combined bytes after close');
        }
        for(const mode of ['overflow','timeout']){
            const paths=fixture('probe-'+mode),progress=[],run=owner(paths,value=>progress.push(value));await run.acquire();
            const item=held(paths,'unused',mode==='overflow'?"process.stdout.write('x'.repeat(40000));process.stderr.write('y'.repeat(25537));":'',mode==='overflow'?"process.stdout.write('late stdout'.repeat(1000));process.stderr.write('late stderr'.repeat(1000));":'');
            const result=run.probe(item.job).then(()=>null,error=>error);await until(()=>fs.existsSync(item.ready));
            await until(()=>progress.some(value=>value.phase==='incomplete'),mode==='timeout'?12000:5000);
            assert.match((await result).message,mode==='timeout'?/tool_probe_outcome_unknown/:/tool_probe_output_invalid/);
            const diskBytes=()=>['stdout','stderr'].reduce((sum,suffix)=>sum+fs.statSync(paths.file(run.directory+'/tool-probe-1.'+suffix+'.log')).size,0);
            const memoryBytes=()=>{const captured=run.workers[0].captured;return [...captured.stdout,...captured.stderr].reduce((sum,buffer)=>sum+buffer.length,0);};
            const before=diskBytes();assert.ok(before<=65536);assert.ok(memoryBytes()<=65536);
            let done=false;const ending=run.finish().then(()=>{done=true;});await competing(paths);assert.equal(done,false);item.release();await ending;assert.equal(progress.at(-1).phase,'incomplete');
            assert.ok(diskBytes()<=65536);assert.ok(memoryBytes()<=65536);if(mode==='overflow'){assert.equal(before,65536);assert.equal(diskBytes(),before);assert.equal(memoryBytes(),65536);}
            checks.push('real '+mode+' probe keeps combined disk/memory bounded, drains late chunks and retains lease until original close');
        }
        for(const scenario of ['signal','spawn-error','log-write','log-close']){
            const paths=fixture('fault-'+scenario);let closes=0;
            const boundary=world({spawn:scenario==='signal'?()=>fakeChild(0,'SIGTERM'):scenario==='spawn-error'?()=>fakeChild(-1,null,true):spawn,
                ...(scenario==='log-write'?{writeSync:()=>{throw new Error('owned fixture log failure');}}:{}),
                ...(scenario==='log-close'?{closeSync:fd=>{fs.closeSync(fd);if(++closes===1)throw new Error('owned fixture close failure');}}:{})});
            const run=owner(paths,()=>{},boundary.ForegroundBuildOwner);await run.acquire();
            await assert.rejects((async()=>{const worker=await run.add(job(paths,'fault',"process.stdout.write('log');"));await worker.exit(5000);})(),/foreground_child_exit_failed|owned_process_start_failed|foreground_log_failed/);
            await assert.rejects(run.add(job(paths,'later','')),/foreground_child_exit_failed|owned_process_start_failed|foreground_log_failed/);await run.finish();checks.push('actual worker refuses '+scenario+' without successful continuation');
        }
        {
            const paths=fixture('legacy-mode');write(paths,'.local/tool.exe','synthetic file, never executed');let probes=0;
            const boundary=world({spawn:()=>fakeChild(),processIdentity:()=>{probes++;throw new Error('legacy OS guard');}});
            const worker=new boundary.OwnedProcess(paths,randomUUID(),{...job(paths,'legacy',''),executable:paths.file('.local/tool.exe')});paths.mkdir('.local/logs');
            await assert.rejects(worker.start('.local/logs'),/legacy OS guard/);assert.equal(probes,1);checks.push('default legacy worker still requires its OS identity guard');
        }
        {
            const paths=fixture('build-settings');write(paths,'.local/toolchains/.home/maven-settings.xml','different retained settings');const before=paths.digest('.local/toolchains/.home/maven-settings.xml');
            assert.throws(()=>prepareBuildSettings(paths),/build_settings_obstructed/);assert.equal(fs.existsSync(paths.file('.local/toolchains/.home/npm-user.npmrc')),false);assert.equal(paths.digest('.local/toolchains/.home/maven-settings.xml'),before);checks.push('all existing build settings checked before any missing file is created');
        }
        {
            const paths=fixture('build-settings-create');prepareBuildSettings(paths);assertBuildSettings(paths);const before=paths.digest('.local/toolchains/.home/maven-settings.xml');prepareBuildSettings(paths);assert.equal(paths.digest('.local/toolchains/.home/maven-settings.xml'),before);assert.equal(fs.existsSync(paths.file('secrets')),false);checks.push('canonical build settings created and reused without dev secrets');
        }
        // Shared build decisions execute real finite Node children at the execution boundary.
        // npm, browser output and Java artifact here are synthetic; this is not a Maven/frontend build.
        for(const scenario of ['empty_template','demo_typeser','both','source-drift','scope-drift','stop-build']){
            const paths=fixture('pipeline-'+scenario,true);prepareBuildSettings(paths);const configurations=scenario==='demo_typeser'?['demo_typeser']:scenario==='both'?['empty_template','demo_typeser']:['empty_template'];
            const selected={node:process.execPath,java:paths.file('.local/tool/java/bin/java.exe'),maven:paths.file('.local/tool/maven/bin/mvn.cmd')};
            const intent=selectedBuildIntent(paths,{actions:['build'],configurations,tools:selected,database:null});
            const provider={tools:{node:{executablePath:process.execPath,directoryPath:path.dirname(process.execPath),npmCliPath:paths.file('.local/npm-cli.js')},java:{executablePath:selected.java,directoryPath:paths.file('.local/tool/java')},maven:{directoryPath:paths.file('.local/tool/maven'),bootstrapJar:'boot/fixture.jar'}},provenance:{fixture:'execution boundary only'},identity:'fixture-provider',pinsetSha256:paths.digest('scripts/toolchains/windows-x64.json')};
            const progress=[],run=owner(paths,value=>progress.push(value));await run.acquire();const jobs=[];let versionChecks=0;
            const api=runInNewContext(declarations('src/tooling/quick-start.ts',['ownedEnvironment','javaBuildOutputPaths','mavenBuildJob','buildProject'])+'\n({buildProject})',
                {AppCatalog,selectedSource,solutionInputs,paths,process:{env:{SystemRoot:systemRoot,WINDIR:systemRoot}},path,existsSync:fs.existsSync,readRegistry,resolveApplication,mavenArguments,assertBuildSettings,
                    assertSelectedBuildIntentCurrent,assertBuildProviderCurrent:()=>{versionChecks++;},Error,Object,JSON});
            const execution={paths,runId:run.runId,directory:run.directory,assertStartup:()=>run.assertStartup(),transition:phase=>run.transition(phase),startup:operation=>run.startup(operation),
                add:async planned=>{
                    jobs.push(planned);let body='';
                    if(planned.label==='npm-ci')body="const fs=require('node:fs'),path=require('node:path');for(const name of ['vite','typescript','@babel/parser','react','react-dom','terser']){const dir=path.join(process.cwd(),'node_modules',name);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name,main:'index.js'}));fs.writeFileSync(path.join(dir,'index.js'),'// synthetic resolution fixture');}";
                    if(planned.label==='maven-package'){
                        const output=planned.args.find(value=>value.startsWith('-Dbuild.typeser.directory=')).slice('-Dbuild.typeser.directory='.length);
                        body="const fs=require('node:fs'),path=require('node:path');const out="+JSON.stringify(output)+";fs.mkdirSync(path.join(out,'test-classes'),{recursive:true});fs.writeFileSync(path.join(out,'typeser-host.jar'),'synthetic build artifact');";
                        if(scenario==='source-drift')body+="fs.appendFileSync('src/tooling/startup-selection.ts','\\n// controlled fixture drift\\n');";
                    }
                    if(planned.label==='typecheck'&&scenario==='scope-drift')body="const fs=require('node:fs');const r=JSON.parse(fs.readFileSync('common-resources/typeser-demo-apps.json'));r.schemas.empty_template.name+=' changed';fs.writeFileSync('common-resources/typeser-demo-apps.json',JSON.stringify(r));";
                    if(planned.label==='typecheck'&&scenario==='stop-build'){const item=held(paths,'typecheck');const worker=await run.add(item.job);await until(()=>fs.existsSync(item.ready));run.requestStop();item.release();return worker;}
                    return run.add(job(paths,planned.label,body));
                }};
            const result=await api.buildProject(execution,{intent,provider}).then(value=>({value}),error=>({error}));
            const receipt=paths.file(run.directory+'/selected-build-receipt.json');
            if(['source-drift','scope-drift','stop-build'].includes(scenario)){assert.ok(result.error);assert.equal(fs.existsSync(receipt),false);if(scenario==='stop-build')assert.equal(jobs.at(-1).label,'typecheck');}
            else{
                assert.equal(result.error,undefined);assert.equal(result.value.format,3);assert.equal(result.value.kind,'selected-build');assert.equal(result.value.database,'not_connected');assert.equal(result.value.quickStartReady,false);
                assert.deepEqual([...result.value.javascriptBuilds],intent.javascriptApplications);assert.deepEqual(jobs.slice(0,3).map(value=>value.label),['npm-ci','typecheck','typecheck-tooling']);assert.equal(jobs.at(-1).label,'maven-package');assert.ok(jobs.at(-1).args.includes('package'));assert.equal(fs.existsSync(paths.file('secrets')),false);assert.ok(versionChecks>1);
            }
            await run.finish();checks.push('shared selected build '+scenario+' uses foreground children and preserves receipt boundary');
        }
        // The real build-only entry, with validation/build consumers supplied at their existing seams.
        for(const scenario of ['before-start','during-probe','after-probe']){
            const paths=fixture('entry-'+scenario);const selected={node:process.execPath,java:paths.file('.local/java/bin/java.exe'),maven:paths.file('.local/maven/bin/mvn.cmd')};const input={actions:['build'],configurations:['empty_template'],tools:selected,database:null};
            const cancellation=new AbortController();if(scenario==='before-start')cancellation.abort();let buildCalls=0,secretReads=0;const progress=[];
            class NoSecretPaths extends LauncherPaths{file(relative){if(relative==='secrets'||relative.startsWith('secrets/')){secretReads++;throw new Error('dev secrets forbidden');}return super.file(relative);}}
            const item=scenario==='during-probe'?held(paths,'probe'):null;
            const entry=runInNewContext(declarations('src/tooling/foreground-run.ts',['runForegroundSelectedBuildWithContext','runForegroundSelectedBuild'])+'\nrunForegroundSelectedBuild',
                {LauncherPaths:NoSecretPaths,selectedBuildIntent,ForegroundBuildOwner,prepareBuildSettings,ownedEnvironment:()=>env,process,Error,
                    validateBuildProvider:async(_paths,_intent,_environment,probe)=>{await probe(item?.job??job(paths,'unused',''));if(scenario==='after-probe')cancellation.abort();return{};},
                    buildProject:async()=>{buildCalls++;throw new Error('build must not start');},readSelectedBuildReceipt:()=>{throw new Error('receipt must not be read');}});
            const result=entry(paths.root,input,value=>progress.push(value),cancellation.signal).then(()=>null,error=>error);
            if(item){await until(()=>fs.existsSync(item.ready));process.emit('SIGINT');await until(()=>progress.some(value=>value.phase==='stopping'));await competing(paths);item.release();}
            assert.ok(await result);assert.equal(buildCalls,0);assert.equal(secretReads,0);assert.equal(fs.existsSync(paths.file('secrets')),false);if(scenario==='before-start')assert.equal(fs.existsSync(paths.file('.local/launcher')),false);
            checks.push('actual build-only entry '+scenario+' preserves lifetime and never reads dev secrets');
        }
        for(const kind of ['context','legacy','finish-failure']){
            const paths=fixture('handoff-'+kind),finished=Promise.withResolvers(),entered=Promise.withResolvers();let visible=false,secretReads=0,selectedCapture=null;
            const provider={identity:'synthetic-live-provider'},receipt={format:3,kind:'selected-build',quickStartReady:false};
            class NoSecretPaths extends LauncherPaths{file(relative){if(relative==='secrets'||relative.startsWith('secrets/')){secretReads++;throw new Error('dev secrets forbidden');}return super.file(relative);}}
            class FinishOwner{
                constructor(paths){this.paths=paths;this.runId=randomUUID();this.directory='.local/launcher/runs/'+this.runId;}
                async acquire(){} assertStartup(){} requestStop(){} incomplete(){}
                async finish(){entered.resolve();await finished.promise;if(kind==='finish-failure')throw new Error('fixture_finish_failed');}
            }
            const api=runInNewContext(declarations('src/tooling/foreground-run.ts',['runForegroundSelectedBuildWithContext','runForegroundSelectedBuild'])+'\n({runForegroundSelectedBuildWithContext,runForegroundSelectedBuild})',
                {LauncherPaths:NoSecretPaths,selectedBuildIntent,ForegroundBuildOwner:FinishOwner,prepareBuildSettings:()=>{},ownedEnvironment:()=>env,process,Error,
                    validateBuildProvider:async()=>provider,buildProject:async()=>{},readSelectedBuildReceipt:(_paths,_file,selected)=>{selectedCapture={selected,file:_file};return receipt;}});
            const selection={actions:['build'],configurations:['empty_template'],tools:{node:process.execPath,java:paths.file('.local/java/bin/java.exe'),maven:paths.file('.local/maven/bin/mvn.cmd')},database:null};
            const operation=(kind==='legacy'?api.runForegroundSelectedBuild:api.runForegroundSelectedBuildWithContext)(paths.root,selection).then(value=>{visible=true;return{value};},error=>({error}));
            try{await entered.promise;await Promise.resolve();assert.equal(visible,false);}
            finally{finished.resolve();}
            const outcome=await operation;
            if(kind==='finish-failure')assert.match(outcome.error.message,/fixture_finish_failed/);
            else if(kind==='legacy')assert.equal(outcome.value,receipt);
            else{assert.equal(outcome.value.receipt,receipt);assert.equal(outcome.value.selected.intent,selectedCapture.selected.intent);assert.equal(outcome.value.selected.provider,provider);assert.equal(outcome.value.receiptFile,selectedCapture.file);}
            assert.equal(secretReads,0);checks.push('live build handoff '+kind+' is visible only after finish; receipt-only API preserved');
        }
        assert.deepEqual(source.inputs(),inputs);
        const result={status:'PASS',checks,boundaries:{realOwnNodeChildren:true,actualCommonBuildWithExecutionAdapters:true,realMavenOrFrontendBuild:false,realSignalClose:false,physicalKeyboardCtrlC:false,signalHandlerEvent:true,osProbeExecuted:false,database:false,javaRuntime:false,viteActivation:false}};
        const output=source.file(base+'/result.json');fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:result.status,checks:checks.length,result:output,boundaries:result.boundaries}));
    }finally{
        if(systemRoot===undefined)delete process.env.SystemRoot;else process.env.SystemRoot=systemRoot;
        for(const release of releases)fs.writeFileSync(release,'release');
        const results=await Promise.allSettled(owners.map(value=>value.finish()));for(const result of results)if(result.status==='rejected')throw result.reason;
    }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
