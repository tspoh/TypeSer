import {AppCatalog, selectedSource, solutionInputs} from '../../tooling/app-catalog.ts';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {readRegistry,resolveApplication} from '../../tooling/app-registry.ts';
import {parseStartupSelection,selectedBuildIntent,assertSelectedBuildIntentCurrent,sameStartupScope} from '../../tooling/startup-selection.ts';
import {classifySelectedTool,physicalToolFile,toolFileDigest,mavenArguments,buildProviderIdentity} from '../../tooling/toolchain-provider.ts';
import {sameProcess} from '../../tooling/launcher-process.ts';
import {runtimeRunScope,runtimeActionRequest,assertRuntimeActionRequest,runtimeActivationPlan} from '../../tooling/runtime-scope.ts';

async function main(){
    assert.equal(process.argv.length,2,'Autonomous source check accepts no live target');
    const source=new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.equal(source.root,fs.realpathSync(process.cwd()));source.dependencyPaths();
    const base='.local/verification/selected-build-'+randomUUID();source.mkdir(base);
    const checks=[],inputs=source.inputs();
    const pins=source.read('scripts/toolchains/windows-x64.json').tools;
    function write(paths,relative,content){const parent=path.posix.dirname(relative);if(parent!=='.')paths.mkdir(parent);fs.writeFileSync(paths.file(relative),content,{flag:'wx',mode:0o600});}
    function fixture(name,full=false){
        const root=source.mkdir(base+'/'+name);const paths=new LauncherPaths(source.root);
        if(full){for(const relative of Object.keys(inputs))write({mkdir:r=>{const value=path.join(root,r);fs.mkdirSync(value,{recursive:true});assert.equal(fs.realpathSync(value),value);return value;},file:r=>{const value=path.resolve(root,r);assert.ok(value.startsWith(root+path.sep));return value;}},relative,fs.readFileSync(paths.file(relative)));}
        else for(const relative of ['pom.xml','common-resources/typeser-demo-apps.json','scripts/toolchains/windows-x64.json']){const file=path.resolve(root,relative);assert.ok(file.startsWith(root+path.sep));fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,fs.readFileSync(paths.file(relative)),{flag:'wx'});}
        const result=new LauncherPaths(root);result.mkdir('.local/toolchains/.home');
        for(const [name,value]of [['npm-user.npmrc',''],['npm-global.npmrc',''],['maven-settings.xml','<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>']])write(result,'.local/toolchains/.home/'+name,value);
        if(full){for(const name of ['vite','typescript','@babel/parser','react','react-dom','terser']){write(result,'node_modules/'+name+'/package.json',JSON.stringify({name,main:'index.js'}));write(result,'node_modules/'+name+'/index.js','// Synthetic resolution fixture; never imported or executed.\n');}}
        return result;
    }
    function tools(paths,managed=[]){
        const selected={};
        for(const id of ['node','java','maven']){
            const pin=pins.find(pin=>pin.id===id),directory=managed.includes(id)?'.local/toolchains/'+pin.directory:'.local/verification/explicit-'+id;
            const files=id==='node'?['node.exe','node_modules/npm/bin/npm-cli.js','node_modules/npm/package.json']:id==='java'?['bin/java.exe','bin/javac.exe']:['bin/mvn.cmd','bin/m2.conf',pin.bootstrapJar];
            for(const file of files)write(paths,directory+'/'+file,'Synthetic tool input; never execute this file.\n');
            if(managed.includes(id))paths.writeNew(directory+'/.installation.json',{purpose:'synthetic-version-boundary-only',pinsetHash:paths.digest('scripts/toolchains/windows-x64.json'),archiveChecksum:pin.checksum,id,version:pin.version,files:files.map(file=>({path:file,sha256:paths.digest(directory+'/'+file)}))});
            selected[id]=paths.file(directory+'/'+(id==='node'?'node.exe':id==='java'?'bin/java.exe':'bin/mvn.cmd'));
        }
        return selected;
    }
    function declarations(file,names){
        const text=fs.readFileSync(source.file(file),'utf8'),ast=parse(text,{sourceType:'module',plugins:['typescript']});
        const nodes=ast.program.body.map(node=>node.type==='ExportNamedDeclaration'?node.declaration:node).filter(node=>names.includes(node?.id?.name));
        assert.deepEqual(new Set(nodes.map(node=>node.id.name)),new Set(names));return stripTypeScriptTypes(nodes.map(node=>text.slice(node.start,node.end)).join('\n'));
    }
    function snapshotFixture(paths){
        const result=[];
        function walk(relative){
            for(const entry of fs.readdirSync(relative?paths.file(relative):paths.root,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
                const file=relative?relative+'/'+entry.name:entry.name;
                if(entry.isDirectory()){result.push([file,'directory']);walk(file);}
                else result.push([file,paths.digest(file)]);
            }
        }
        walk('');return JSON.stringify(result);
    }
    function world(paths,selected,scenario={}){
        const jobs=[],probes=[],events=[],runs=new Set();let releasePause;const paused=new Promise(resolve=>releasePause=resolve);let pauseEntered=false;
        class Worker{
            constructor(owner,runId,job){this.paths=owner;this.job=job;this.done=false;runs.add(runId);}
            async start(){jobs.push(this.job);events.push('spawn:'+this.job.label);}
            async exit(){if(scenario.pause===this.job.label){pauseEntered=true;await paused;}if(scenario.fail===this.job.label){this.done=true;return{code:1};}
                if(this.job.label==='maven-package'){const output=this.job.args.find(arg=>arg.startsWith('-Dbuild.typeser.directory=')).slice('-Dbuild.typeser.directory='.length);const relative=path.relative(this.paths.root,output).replaceAll('\\','/');this.paths.mkdir(relative);this.paths.mkdir(relative+'/test-classes');write(this.paths,relative+'/typeser-host.jar','Synthetic child artifact, not a Java application.\n');}
                if(scenario.driftAfter===this.job.label){
                    if(scenario.drift==='source')fs.appendFileSync(this.paths.file('src/tooling/startup-selection.ts'),'\n// Synthetic source drift.\n');
                    if(scenario.drift==='provider')fs.appendFileSync(selected.java,'Synthetic provider drift');
                    if(scenario.drift==='settings')fs.appendFileSync(this.paths.file('.local/toolchains/.home/maven-settings.xml'),'\n');
                    if(scenario.drift==='registry'){const registry=this.paths.read('common-resources/typeser-demo-apps.json');registry.schemas.demo_typeser.name+=' changed';fs.writeFileSync(this.paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(registry));}
                }
                this.done=true;return{code:0};}
            async assertOwned(){return this.done?'exited':'running';}async stop(){this.done=true;return{event:'closed'};}
            snapshot(){return{label:this.job.label,exited:this.done?{code:0}:null};}
        }
        const processBoundary={platform:'win32',arch:'x64',pid:99999,execPath:selected.node,env:{SystemRoot:'C:\\SyntheticWindows',WINDIR:'C:\\SyntheticWindows'}};
        const spawn=(executable,args)=>{
            probes.push({executable,args});const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdout.destroy=()=>{};child.stderr.destroy=()=>{};child.unref=()=>events.push('probe-unref');child.kill=()=>{throw new Error('Force kill forbidden');};
            queueMicrotask(()=>{
                if(scenario.policy){child.emit('error',new Error('PRIVATE-PROBE-MARKER'));return;}
                if(scenario.unknown)return;
                let output='',errors='',label;
                if(scenario.overflow)output='x'.repeat(65537);
                else if(path.basename(executable).toLowerCase()==='node.exe'){label=args[0]==='--version'?'node':'npm';output=label==='node'?'v'+pins.find(p=>p.id==='node').runtimeVersion+'\n':pins.find(p=>p.id==='node').npmVersion+'\n';}
                else if(path.basename(executable).toLowerCase()==='javac.exe'){label='javac';output='javac '+pins.find(p=>p.id==='java').runtimeVersion+'\n';}
                else if(args[0]==='-version'){label='java';errors='openjdk version "'+pins.find(p=>p.id==='java').runtimeVersion+'"\nOpenJDK 64-Bit Server VM\n';}
                else{label='maven';assert.equal(args.at(-1),'--version');assert.ok(args.includes('-s')&&args.includes('-gs'));output='Apache Maven '+pins.find(p=>p.id==='maven').runtimeVersion+' (synthetic)\n';}
                if(typeof scenario.badVersionAt==='string'&&scenario.badVersionAt===label){output='unknown PRIVATE-PROBE-MARKER';errors='';}
                child.stdout.emit('data',Buffer.from(output));child.stderr.emit('data',Buffer.from(errors));child.emit('close',0);
            });return child;
        };
        const server=()=>{const value=new EventEmitter();value.listen=(_pipe,callback)=>queueMicrotask(callback);value.close=callback=>queueMicrotask(callback);return value;};
        const groups=[['src/tooling/launcher-paths.ts',['verifiedManagedTool','verifiedTools']],
            ['src/tooling/toolchain-provider.ts',['probeBuildTool','assertBuildProviderCurrent','validateBuildProvider']],
            ['src/tooling/quick-start.ts',['ownedEnvironment','assertBuildSettings','capabilityMatches','safeFailure','LauncherCoordinator','activeRun','javaJob','javaBuildOutputPaths','sameRecordedValue','assertSelectedBuildContext','readSelectedBuildReceipt','prepareSelectedLaunch','mavenBuildJob','buildProject','selectedBuildCommand']]];
        const names=groups.flatMap(([,names])=>names);
        const environment={...fs,path,createHash,randomUUID,timingSafeEqual,Buffer,TextDecoder,structuredClone,Error,Promise,Set,Map,URL,LauncherPaths,
            process:processBoundary,OwnedProcess:Worker,AppCatalog,selectedSource,solutionInputs,readRegistry,resolveApplication,selectedBuildIntent,assertSelectedBuildIntentCurrent,
            classifySelectedTool,physicalToolFile,toolFileDigest,mavenArguments,buildProviderIdentity,sameStartupScope,assertRuntimeActionRequest,runtimeActivationPlan,spawn,createServer:server,
            processIdentity:async()=>({pid:99999,parentPid:1,created:'fixture',executable:selected.node,commandLine:'fixture'}),sameProcess,
            setTimeout:scenario.unknown?(callback,ms)=>{if(ms===10000){queueMicrotask(callback);return 0;}return setTimeout(callback,ms);}:setTimeout,clearTimeout};
        const api=runInNewContext(groups.map(([file,names])=>declarations(file,names)).join('\n')+'\n({'+names.join(',')+'})',environment);
        return{api,jobs,probes,events,runs,paused:()=>pauseEntered,release:()=>releasePause()};
    }
    const pure=fixture('scope');const selected=tools(pure);const input=configurations=>({actions:['build'],configurations,tools:selected,database:null});
    const applications = Object.entries(pure.read('common-resources/typeser-demo-apps.json').applications);
    for(const configurations of [['empty_template'], ['demo_typeser'], ['demo_typeser','empty_template']]){
        const selectedSites = applications.filter(([, app]) => configurations.includes(app.schema) && app.targets.dev);
        const apps = selectedSites.length, builds = selectedSites.filter(([, app]) => app.actions.includes('publish')).length;
        const intent=selectedBuildIntent(pure,input(configurations));assert.equal(intent.scope.applications.length,apps);assert.equal(intent.javascriptApplications.length,builds);assert.ok(sameStartupScope(intent.scope,structuredClone(intent.scope)));assert.equal(intent.database,'not_used');
        for(const field of ['root','environment','registrySha256','scopeId'])assert.equal(sameStartupScope(intent.scope,{...intent.scope,[field]:'different'}),false);
        assert.equal(intent.javascriptApplications.includes('demo_typeser.integration'),configurations.includes('demo_typeser'));checks.push({case:'registry-derived scope',configurations,apps,builds});
    }
    assert.equal(selectedBuildIntent(pure,null),null);
    for(const actions of [['check'],['settings'],['start'],['first-publication'],['build','start'],['build','settings'],['bootstrap'],['build','bootstrap']])assert.throws(()=>selectedBuildIntent(pure,{...input(['empty_template']),actions}),/selected_actions_not_implemented/);
    for(const value of [{...input(['empty_template']),password:'PRIVATE-INPUT-MARKER'},{...input(['empty_template']),database:{host:'localhost',port:5432,name:'a',password:'PRIVATE-INPUT-MARKER'}},input(['empty_template','empty_template']),input(['absent'])])assert.throws(()=>selectedBuildIntent(pure,value),error=>!error.message.includes('PRIVATE-INPUT-MARKER'));
    checks.push({case:'cancel, unsupported/mixed, duplicate, unknown and credential input refusals',pass:true});
    {
        const registry=readRegistry(pure.file('common-resources/typeser-demo-apps.json'));
        for(const configurations of [['empty_template'],['demo_typeser'],['empty_template','demo_typeser']]){
            const value={...input(configurations),actions:['start','bootstrap'],tools:{node:null,java:null,maven:null},database:{host:'localhost',port:5432,name:'typeser_dev'}};
            assert.deepEqual(parseStartupSelection(value,registry),{...value,configurations:[...configurations].sort()});
        }
        assert.equal(parseStartupSelection(null,registry),null);
        const text=fs.readFileSync(source.file('scripts/toolchains/checkout.ps1'),'utf8');
        const read=text.slice(text.indexOf('    function Read-StartupSelection('),text.indexOf('    function Get-SelectionToolSpelling('));
        const plan=text.slice(text.indexOf('    function New-StartupPlan('),text.indexOf('    function New-SelectedBuildSettings('));
        for(const body of [read,plan]){
            assert.match(body,/\$actionNames\s*=\s*@\('check','settings','build','bootstrap','start','first-publication'\)/);
            assert.match(body,/\$needsDatabase\s*=\s*@\(\$actions \| Where-Object \{ \$_ -cin @\('check','settings','bootstrap','start','first-publication'\)/);
        }
        assert.match(plan,/\(\$id -ceq 'java' -and \(\$actions -ccontains 'first-publication' -or \$actions -ccontains 'bootstrap'\)\)/);
        assert.match(plan,/\$_ -cin @\('check','build','start'\)/);
        const apply=text.slice(text.indexOf('    function Apply-StartupSelection('),text.indexOf('    function New-Settings('));
        assert.match(apply,/\$context.actions.Count -ne 1 -or \$context.actions\[0\] -cne 'build'/);
        checks.push({case:'C1 explicit bootstrap parsing and PS plan source wiring; Java and DB metadata without bootstrap-only Maven or execution',configurations:3,powerShellBodiesExecuted:false});
    }
    {
        const paths=fixture('entry-refusal-before-effects'),choice=tools(paths),state=world(paths,choice),before=snapshotFixture(paths);
        const selection={...input(['empty_template']),tools:choice},capability='a'.repeat(64);
        assert.equal((await state.api.selectedBuildCommand(paths.root,{format:1,capability,selection:null})).status,'cancelled');
        for(const actions of [['check'],['settings'],['start'],['first-publication'],['build','start'],['build','settings'],['bootstrap'],['build','bootstrap']]){
            await assert.rejects(state.api.selectedBuildCommand(paths.root,{format:1,capability,selection:{...selection,actions}}),/selected_actions_not_implemented/);
        }
        for(const malformed of [{...selection,password:'PRIVATE-INPUT-MARKER'},{...selection,database:{host:'localhost',port:5432,name:'fixture',password:'PRIVATE-INPUT-MARKER'}}]){
            await assert.rejects(state.api.selectedBuildCommand(paths.root,{format:1,capability,selection:malformed}),error=>/selection_invalid/.test(error.message)&&!error.message.includes('PRIVATE-INPUT-MARKER'));
        }
        assert.equal(snapshotFixture(paths),before);assert.equal(state.probes.length,0);assert.equal(state.jobs.length,0);assert.equal(state.events.length,0);
        assert.equal(fs.existsSync(paths.file('secrets/launcher-control.key')),false);assert.equal(fs.existsSync(paths.file('.local/launcher')),false);
        checks.push({case:'actual command cancellation and invalid/unsupported selections before key, probes, lease or filesystem effects',cases:11,probes:0,jobs:0});
    }
    for(const managed of [[],['node'],['java','maven']]){
        const paths=fixture('provider-'+managed.join('-')),choice=tools(paths,managed),intent=selectedBuildIntent(paths,{...input(['empty_template']),tools:choice});const state=world(paths,choice);
        const provider=await state.api.validateBuildProvider(paths,intent,value=>state.api.ownedEnvironment(paths,value));
        assert.equal(state.probes.length,5);for(const id of ['node','java','maven'])assert.equal(provider.provenance[id].kind,managed.includes(id)?'managed':'existing');
        state.api.assertBuildProviderCurrent(paths,provider);const file=choice.java;fs.appendFileSync(file,'drift');assert.throws(()=>state.api.assertBuildProviderCurrent(paths,provider),/build_provider_identity_drift|installation_modified/);
        checks.push({case:'actual validated per-tool provider and drift refusal',managed,probes:5});
    }
    for(const label of ['node','npm','java','javac','maven']){
        const paths=fixture('bad-version-'+label),choice=tools(paths),state=world(paths,choice,{badVersionAt:label});
        await assert.rejects(state.api.validateBuildProvider(paths,selectedBuildIntent(paths,{...input(['empty_template']),tools:choice}),value=>state.api.ownedEnvironment(paths,value)),error=>/tool_version_mismatch/.test(error.message)&&!error.message.includes('PRIVATE-PROBE-MARKER'));assert.equal(state.probes.length,['node','npm','java','javac','maven'].indexOf(label)+1);assert.equal(state.jobs.length,0);checks.push({case:'wrong version refused by actual probe owner',label,probes:state.probes.length});
    }
    for(const [name,scenario,expected]of [['policy',{policy:true},/tool_probe_refused/],['unknown',{unknown:true},/tool_probe_outcome_unknown/],['overflow',{overflow:true},/tool_probe_output_invalid/]]){
        const paths=fixture('refuse-'+name),choice=tools(paths),state=world(paths,choice,scenario),intent=selectedBuildIntent(paths,{...input(['empty_template']),tools:choice});
        await assert.rejects(state.api.validateBuildProvider(paths,intent,value=>state.api.ownedEnvironment(paths,value)),error=>expected.test(error.message)&&!error.message.includes('PRIVATE-PROBE-MARKER'));assert.equal(state.jobs.length,0);checks.push({case:'actual provider refusal '+name,jobs:0});
    }
    for(const missing of ['npm','compiler','bootstrap']){
        const paths=fixture('missing-'+missing),choice=tools(paths),state=world(paths,choice);const file=missing==='npm'?path.join(path.dirname(choice.node),'node_modules/npm/bin/npm-cli.js'):missing==='compiler'?path.join(path.dirname(choice.java),'javac.exe'):path.join(path.dirname(path.dirname(choice.maven)),pins.find(p=>p.id==='maven').bootstrapJar);fs.unlinkSync(file);
        await assert.rejects(state.api.validateBuildProvider(paths,selectedBuildIntent(paths,{...input(['empty_template']),tools:choice}),value=>state.api.ownedEnvironment(paths,value)),/selected_tool_missing/);assert.equal(state.probes.length,0);checks.push({case:'missing layout '+missing,probes:0});
    }
    for(const badReceipt of [false,true]){
        const paths=fixture('managed-refusal-'+badReceipt),choice=tools(paths,['node']),pin=pins.find(p=>p.id==='node'),receipt=paths.file('.local/toolchains/'+pin.directory+'/.installation.json');
        if(badReceipt)fs.writeFileSync(receipt,'{}');else fs.unlinkSync(receipt);const state=world(paths,choice);
        await assert.rejects(state.api.validateBuildProvider(paths,selectedBuildIntent(paths,{...input(['empty_template']),tools:choice}),value=>state.api.ownedEnvironment(paths,value)),/installation_unverified/);assert.equal(state.probes.length,0);checks.push({case:'managed receipt terminal refusal',badReceipt,probes:0});
    }
    assert.throws(()=>classifySelectedTool(pure.root,'node',pure.file('.local/toolchains/.home/node.exe'),pins),/managed_tool_path_mismatch/);
    assert.throws(()=>classifySelectedTool(pure.root,'node','C:/other/.local/toolchains/node-24.18.0/node.exe',pins),/foreign_managed_tool_namespace/);
    const linked=pure.file('.local/verification/link');fs.symlinkSync(path.dirname(selected.node),linked,'junction');try{assert.throws(()=>physicalToolFile(path.join(linked,'node.exe')),/selected_tool_linked_path/);}finally{fs.unlinkSync(linked);}checks.push({case:'managed namespace, foreign layout and links refused',pass:true});
    for(const configurations of [['empty_template'],['demo_typeser'],['empty_template','demo_typeser']]){
        const paths=fixture('build-'+configurations.join('-'),true),choice=tools(paths),state=world(paths,choice);paths.mkdir('secrets');write(paths,'secrets/launcher-control.key','a'.repeat(64));
        const receipt=await state.api.selectedBuildCommand(paths.root,{format:1,capability:'a'.repeat(64),selection:{...input(configurations),tools:choice}});
        assert.equal(receipt.format,3);assert.equal(receipt.kind,'selected-build');assert.equal(receipt.quickStartReady,false);assert.equal(receipt.database,'not_connected');assert.equal(receipt.publication,'not_performed');
        const expected=selectedBuildIntent(paths,{...input(configurations),tools:choice}).javascriptApplications;
        assert.deepEqual(state.jobs.filter(job=>job.label.startsWith('build-')).map(job=>job.label.slice(6)),expected);
        assert.equal(state.jobs.filter(job=>job.label==='typecheck').length,1);assert.equal(state.jobs.filter(job=>job.label==='typecheck-tooling').length,1);
        const java=state.jobs.find(job=>job.label==='maven-package');assert.ok(java);assert.equal(java.cwd,paths.root);assert.equal(java.args.at(-1),'package');assert.ok(!java.args.some(arg=>/skipTests|maven.test.skip/.test(arg)));
        assert.ok(state.jobs.every(job=>job.protocol==='exit'));assert.ok(!fs.existsSync(paths.file('.local/launcher/active.json')));
        const run=receipt.runId;assert.throws(()=>state.api.javaJob(paths,{},run,'.local/launcher/runs/'+run+'/selected-build-receipt.json'),/build_receipt_path_invalid/);
        const oldName='.local/launcher/runs/'+run+'/build-receipt.json';paths.writeNew(oldName,receipt);assert.throws(()=>state.api.javaJob(paths,{},run,oldName),/build_receipt_mismatch/);
        {
            const intent=selectedBuildIntent(paths,{...input(configurations),tools:choice});
            const provider=await state.api.validateBuildProvider(paths,intent,value=>state.api.ownedEnvironment(paths,value));
            const context={intent,provider},receiptFile='.local/launcher/runs/'+run+'/selected-build-receipt.json';
            const runtimeId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
            const runtime=runtimeRunScope(paths,{runId:runtimeId,configurations,database:{host:'localhost',port:5432,name:'typeser_dev'}});
            const start=runtimeActionRequest(paths,runtime,requestId,['start']);assert.notEqual(run,runtimeId);
            const counters=()=>JSON.stringify({jobs:state.jobs.length,probes:state.probes.length,events:state.events.length});
            const effectsBefore=counters(),fixtureBefore=snapshotFixture(paths),plain=value=>JSON.parse(JSON.stringify(value));
            const result=state.api.prepareSelectedLaunch(paths,receiptFile,context,start,runtimeId);
            assert.deepEqual(plain(result.build),plain(receipt));assert.deepEqual(plain(result.runtime),start);
            assert.equal(result.execution,'not_started');assert.equal(result.quickStartReady,false);
            assert.equal(result.nodeApplications.length, applications.filter(([, app]) => configurations.includes(app.schema) && app.targets.dev).length);
            assert.deepEqual(plain(result.javascriptBuilds),expected);assert.equal(snapshotFixture(paths),fixtureBefore);assert.equal(counters(),effectsBefore);
            const freshDirectory='.local/launcher/runs/88888888-8888-4888-8888-888888888888';
            assert.equal(fs.existsSync(paths.file(freshDirectory)),false);const fresh=state.api.javaBuildOutputPaths(paths,freshDirectory);
            assert.equal(fresh.artifactRelative,freshDirectory+'/java-output/typeser-host.jar');assert.equal(fs.existsSync(paths.file(freshDirectory)),false);
            assert.throws(()=>state.api.mavenBuildJob({paths,directory:'.local/launcher/runs/'+run},provider.tools,{},paths.root),/build_output_exists/);
            checks.push({case:'C2 actual producer strict format3 and independent expected context; different runtime/build IDs, pure fresh output calculation and no reader effects',configurations});
            if(configurations.length===1&&configurations[0]==='empty_template'){
                const original=fs.readFileSync(paths.file(receiptFile)),originalReceipt=plain(receipt),intentBefore=JSON.stringify(intent),providerBefore=JSON.stringify(provider),requestBefore=JSON.stringify(start);
                const rewrite=value=>fs.writeFileSync(paths.file(receiptFile),JSON.stringify(value));
                function reordered(value){if(Array.isArray(value))return value.map(reordered);if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).reverse().map(([key,item])=>[key,reordered(item)]));return value;}
                rewrite(reordered(originalReceipt));const orderedResult=state.api.prepareSelectedLaunch(paths,receiptFile,context,start,runtimeId);assert.deepEqual(plain(orderedResult),plain(result));fs.writeFileSync(paths.file(receiptFile),original);
                let captured;const observed=new Proxy(paths,{get(target,key){if(key==='read')return relative=>{const value=target.read(relative);if(relative===receiptFile)captured=value;return value;};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
                const isolated=state.api.readSelectedBuildReceipt(observed,receiptFile,context),rawBefore=JSON.stringify(captured),other=state.api.prepareSelectedLaunch(paths,receiptFile,context,start,runtimeId),otherBefore=JSON.stringify(other);
                isolated.tools.node.files[Object.keys(isolated.tools.node.files)[0]]='changed';isolated.scope.configurations.push('changed');isolated.inputs[Object.keys(isolated.inputs)[0]]='changed';
                result.runtime.run.scope.applications.push('changed');result.runtime.run.database.port=1;result.build.tools.java.versions.java='changed';result.build.buildSettings['npm-user.npmrc']='changed';result.build.dependencyPaths.react='changed';result.nodeApplications.pop();result.javascriptBuilds.reverse();
                assert.equal(JSON.stringify(intent),intentBefore);assert.equal(JSON.stringify(provider),providerBefore);assert.equal(JSON.stringify(start),requestBefore);assert.equal(JSON.stringify(captured),rawBefore);assert.equal(JSON.stringify(other),otherBefore);assert.deepEqual(plain(state.api.prepareSelectedLaunch(paths,receiptFile,context,start,runtimeId)),plain(other));
                assert.equal(counters(),effectsBefore);checks.push({case:'C2 unordered JSON maps accepted without identity restamping; nested result/input/raw-receipt isolation',pass:true});
                const edits=[
                    value=>value.format=2,value=>value.format='3',value=>value.kind='other',value=>value.quickStartReady=true,
                    value=>value.root=source.root,value=>value.runId=runtimeId,value=>value.outputDirectory=paths.root,value=>value.testClasses=paths.root,
                    value=>value.artifact='C:/PRIVATE-RECEIPT-MARKER.jar',value=>value.artifactSha256='0'.repeat(64),
                    value=>value.npmUserConfig='C:/PRIVATE-RECEIPT-MARKER',value=>value.npmGlobalConfig=paths.root,value=>value.mavenSettings=paths.root,value=>value.mavenRepository=paths.root,
                    value=>value.inputs[Object.keys(value.inputs)[0]]='0'.repeat(64),value=>value.inputs['secrets/PRIVATE-RECEIPT-MARKER']='0'.repeat(64),
                    value=>value.tools.node.files['C:/PRIVATE-RECEIPT-MARKER']='0'.repeat(64),value=>value.tools.java.versions.java='changed',value=>value.tools.java.kind='managed',
                    value=>value.providerIdentity='0'.repeat(64),value=>value.pinsetSha256='0'.repeat(64),value=>value.dependencyPaths.react='C:/PRIVATE-RECEIPT-MARKER',
                    value=>value.dependencyPaths.extra='C:/PRIVATE-RECEIPT-MARKER',value=>delete value.dependencyPaths.react,
                    value=>value.javascriptBuilds.reverse(),value=>value.javascriptBuilds.push('demo_typeser.integration'),value=>value.scope.configurations=['demo_typeser'],
                    value=>value.publication='performed',value=>value.database='typeser_dev',value=>value.buildSettings['npm-user.npmrc']='0'.repeat(64),
                    value=>value.buildSettings.extra='PRIVATE-RECEIPT-MARKER',value=>value.password='PRIVATE-RECEIPT-MARKER',value=>delete value.inputs
                ];
                for(const edit of edits){const changed=structuredClone(originalReceipt);edit(changed);rewrite(changed);assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),error=>/selected_build_receipt_mismatch/.test(error.message)&&!error.message.includes('PRIVATE-RECEIPT-MARKER'));}
                fs.writeFileSync(paths.file(receiptFile),original);
                for(const invalid of [oldName,'../selected-build-receipt.json',receiptFile.replace('.local/','xlocal/')])assert.throws(()=>state.api.readSelectedBuildReceipt(paths,invalid,context),/selected_build_receipt_path_invalid/);
                assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,null),/selected_build_context_required/);
                assert.throws(()=>state.api.prepareSelectedLaunch(paths,receiptFile,context,start,'33333333-3333-4333-8333-333333333333'),/runtime_run_mismatch/);
                assert.throws(()=>state.api.prepareSelectedLaunch(paths,receiptFile,context,runtimeActionRequest(paths,runtime,requestId,['bootstrap']),runtimeId),/selected_start_request_required/);
                const targetless=runtimeActionRequest(paths,runtimeRunScope(paths,{runId:runtimeId,configurations,database:null}),requestId,['start']);assert.throws(()=>state.api.prepareSelectedLaunch(paths,receiptFile,context,targetless,runtimeId),/database_selection_required/);
                const demo=runtimeActionRequest(paths,runtimeRunScope(paths,{runId:runtimeId,configurations:['demo_typeser'],database:runtime.database}),requestId,['start']);assert.throws(()=>state.api.prepareSelectedLaunch(paths,receiptFile,context,demo,runtimeId),/selected_launch_scope_mismatch/);
                checks.push({case:'C2 closed 23-field receipt, unsafe paths compared only, significant array order, action/target/scope/run prerequisites',receiptTamperCases:edits.length});
                const jar=fs.readFileSync(receipt.artifact);fs.appendFileSync(receipt.artifact,'tampered');assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/selected_build_receipt_mismatch/);fs.writeFileSync(receipt.artifact,jar);
                fs.unlinkSync(receipt.artifact);assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/selected_build_output_required/);fs.writeFileSync(receipt.artifact,jar);
                const outputBackup=receipt.outputDirectory+'-fixture-original';assert.ok(outputBackup.startsWith(paths.root+path.sep));fs.renameSync(receipt.outputDirectory,outputBackup);fs.symlinkSync(outputBackup,receipt.outputDirectory,'junction');
                try{assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/linked_path/);}finally{fs.unlinkSync(receipt.outputDirectory);fs.renameSync(outputBackup,receipt.outputDirectory);}
                const settingsFile=paths.file('.local/toolchains/.home/maven-settings.xml'),settingsBytes=fs.readFileSync(settingsFile);fs.appendFileSync(settingsFile,'changed');assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/build_settings_obstructed/);fs.writeFileSync(settingsFile,settingsBytes);
                write(paths,'.npmrc','PRIVATE-RECEIPT-MARKER');try{assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),error=>/unexpected_project_settings/.test(error.message)&&!error.message.includes('PRIVATE-RECEIPT-MARKER'));}finally{fs.unlinkSync(paths.file('.npmrc'));}
                const sourceFile=paths.file('src/tooling/startup-selection.ts'),sourceBytes=fs.readFileSync(sourceFile);fs.appendFileSync(sourceFile,'\n');assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/selected_build_receipt_mismatch/);fs.writeFileSync(sourceFile,sourceBytes);
                const registryFile=paths.file('common-resources/typeser-demo-apps.json'),registryBytes=fs.readFileSync(registryFile);fs.appendFileSync(registryFile,'\n');assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/selected_scope_drift/);fs.writeFileSync(registryFile,registryBytes);
                const pinFile=paths.file('scripts/toolchains/windows-x64.json'),pinBytes=fs.readFileSync(pinFile);fs.appendFileSync(pinFile,'\n');assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/build_provider_identity_mismatch/);fs.writeFileSync(pinFile,pinBytes);
                for(const id of ['java','maven']){
                    const alternate=paths.file('.local/verification/alternate-'+id),relative=path.relative(paths.root,alternate).replaceAll('\\','/');
                    const files=id==='java'?['bin/java.exe','bin/javac.exe']:['bin/mvn.cmd','bin/m2.conf',pins.find(pin=>pin.id==='maven').bootstrapJar];
                    for(const file of files)write(paths,relative+'/'+file,'Synthetic alternate tool; never executed.\n');
                    const choices={...choice,[id]:path.join(alternate,id==='java'?'bin/java.exe':'bin/mvn.cmd')},alternateIntent=selectedBuildIntent(paths,{...input(configurations),tools:choices});
                    const alternateProvider=await state.api.validateBuildProvider(paths,alternateIntent,value=>state.api.ownedEnvironment(paths,value));state.api.assertBuildProviderCurrent(paths,alternateProvider);
                    assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,{intent,provider:alternateProvider}),/selected_intent_provider_mismatch/);
                }
                const providerBytes=fs.readFileSync(choice.java);fs.appendFileSync(choice.java,'changed');assert.throws(()=>state.api.readSelectedBuildReceipt(paths,receiptFile,context),/build_provider_identity_drift/);fs.writeFileSync(choice.java,providerBytes);
                let jarReads=0;const changing=new Proxy(paths,{get(target,key){if(key==='digest')return relative=>{const digest=target.digest(relative);if(relative.endsWith('/typeser-host.jar')&&++jarReads===1)fs.appendFileSync(receipt.artifact,'changed after hash');return digest;};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
                try{assert.throws(()=>state.api.readSelectedBuildReceipt(changing,receiptFile,context),/selected_build_receipt_changed/);}finally{fs.writeFileSync(receipt.artifact,jar);}
                checks.push({case:'C2 artifact/layout/link/source/registry/settings/pinset/provider guards and mixed independently-valid intent/provider refusal; no retry or rebuild',mixedContexts:2});
            }
        }
        for(const envelope of [{format:1,capability:'a'.repeat(64),selection:null},...['start','first-publication'].map(action=>({format:1,capability:'a'.repeat(64),selection:{...input(configurations),tools:choice,actions:[action]}}))]){
            const before=state.probes.length;if(envelope.selection===null)assert.equal((await state.api.selectedBuildCommand(paths.root,envelope)).status,'cancelled');else await assert.rejects(state.api.selectedBuildCommand(paths.root,envelope),/selected_actions_not_implemented/);assert.equal(state.probes.length,before);
        }
        const cli=spawnSync(process.execPath,[paths.file('scripts/typeser.mjs'),'selected-build'],{cwd:paths.root,input:JSON.stringify({format:1,capability:'a'.repeat(64),selection:{...input(configurations),tools:choice,actions:['start']}}),encoding:'utf8',windowsHide:true});assert.equal(cli.status,1,cli.stderr);assert.equal(JSON.parse(cli.stdout).code,'selected_actions_not_implemented');
        const bootstrapCli=spawnSync(process.execPath,[paths.file('scripts/typeser.mjs'),'selected-build'],{cwd:paths.root,input:JSON.stringify({format:1,capability:'a'.repeat(64),selection:{...input(configurations),tools:choice,actions:['bootstrap']}}),encoding:'utf8',windowsHide:true});assert.equal(bootstrapCli.status,1,bootstrapCli.stderr);assert.equal(JSON.parse(bootstrapCli.stdout).code,'selected_actions_not_implemented');
        checks.push({case:'actual selected-build command, shared buildProject/coordinator and Java receipt gates',configurations,browserBuilds:expected,childJobs:state.jobs.length,actualCliUnsupportedExit:cli.status});
    }
    for(const pause of ['npm-ci','maven-package']){
        const paths=fixture('cancel-'+pause,true),choice=tools(paths),state=world(paths,choice,{pause});const intent=selectedBuildIntent(paths,{...input(['empty_template']),tools:choice}),provider=await state.api.validateBuildProvider(paths,intent,value=>state.api.ownedEnvironment(paths,value));
        const coordinator=new state.api.LauncherCoordinator(paths,'a'.repeat(64));paths.mkdir(coordinator.directory);
        const building=state.api.buildProject(coordinator,{intent,provider}).then(()=>null,error=>error);for(let count=0;count<100&&!state.paused();count++)await new Promise(resolve=>setTimeout(resolve,1));assert.ok(state.paused());const stopping=coordinator.stop();state.release();assert.match((await building).message,/startup_cancelled/);await stopping;assert.equal(fs.existsSync(paths.file(coordinator.directory+'/selected-build-receipt.json')),false);checks.push({case:'actual shared selected pipeline cancellation',pause,receiptWritten:false});
    }
    for(const fail of ['npm-ci','maven-package']){
        const paths=fixture('failed-child-'+fail,true),choice=tools(paths),state=world(paths,choice,{fail});paths.mkdir('secrets');write(paths,'secrets/launcher-control.key','a'.repeat(64));
        await assert.rejects(state.api.selectedBuildCommand(paths.root,{format:1,capability:'a'.repeat(64),selection:{...input(['empty_template']),tools:choice}}),/build_failed/);
        assert.equal(state.jobs.at(-1).label,fail);if(fail==='npm-ci')assert.equal(state.jobs.length,1);for(const run of state.runs)assert.equal(fs.existsSync(paths.file('.local/launcher/runs/'+run+'/selected-build-receipt.json')),false);checks.push({case:'failed build child has no continuation or receipt',fail,jobs:state.jobs.length});
    }
    for(const [drift,after,expected]of [['source','maven-package',/build_source_drift/],['registry','typecheck',/selected_scope_drift/],['provider','typecheck',/build_provider_identity_drift/],['settings','npm-ci',/build_settings_obstructed/]]){
        const paths=fixture('pipeline-drift-'+drift,true),choice=tools(paths),state=world(paths,choice,{drift,driftAfter:after});paths.mkdir('secrets');write(paths,'secrets/launcher-control.key','a'.repeat(64));
        await assert.rejects(state.api.selectedBuildCommand(paths.root,{format:1,capability:'a'.repeat(64),selection:{...input(['empty_template']),tools:choice}}),expected);
        assert.equal(state.jobs.at(-1).label,after);for(const run of state.runs)assert.equal(fs.existsSync(paths.file('.local/launcher/runs/'+run+'/selected-build-receipt.json')),false);checks.push({case:'identity drift refuses without success receipt',drift,after});
    }
    for(const relative of ['src/tooling/startup-selection.ts','src/tooling/toolchain-provider.ts','src/tooling/launcher-paths.ts','src/tooling/quick-start.ts']){
        const ast=parse(fs.readFileSync(source.file(relative),'utf8'),{sourceType:'module',plugins:['typescript']});assert.equal(ast.program.body.some(node=>node.type==='VariableDeclaration'||node.type==='ExportNamedDeclaration'&&node.declaration?.type==='VariableDeclaration'),false,relative);
    }
    checks.push({case:'no module/global variables including const in all affected owners',pass:true});
    const evidence=base+'/result.json';source.writeNew(evidence,{status:'PASS',checks,fixtureRoot:source.file(base),actualSourceDeclarations:true,
        replacedBoundaries:['OS identity/socket','tool version child handles','build child handles/artifacts'],syntheticToolInputsAndReceiptsOnly:true,realSelectedToolsVerified:false,realBuildPerformed:false,
        powerShellBodyExecuted:false,liveJavaOrDatabase:false,realProcessesOrPortsQueried:false,sql:'not_executed',liveAcceptance:false});
    console.log(JSON.stringify({status:'PASS',checks:checks.length,evidence:source.file(evidence),liveAcceptance:false}));
}
await main();
