import {createServer} from 'node:net';
import type {Server} from 'node:net';
import {existsSync,readFileSync,lstatSync} from 'node:fs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {LauncherPaths} from './launcher-paths.ts';
import {OwnedProcess} from './launcher-process.ts';
import type {WorkerJob,WorkerEvent,SelectedJavaDescriptor,SelectedViteDescriptor} from './launcher-process.ts';
import type {SelectedTargetObservation} from './selected-target-probe.ts';
import type {RuntimeActionRequest} from './runtime-scope.ts';
import {probeSelectedTarget} from './selected-target-probe.ts';
import {runForegroundSelectedBuildWithContext} from './foreground-run.ts';
import type {ForegroundBuildContext} from './foreground-run.ts';
import {prepareSelectedLaunch,ownedEnvironment} from './quick-start.ts';
import {assertBuildProviderCurrent} from './toolchain-provider.ts';
import {parseRegisteredSelection,readStartupScope,sameStartupScope} from './startup-selection.ts';
import {selectedSource, solutionInputs, type RegistrySource} from './app-catalog.ts';
import {resolveApplication} from './app-registry.ts';
import {runtimeRunScope,runtimeActionRequest,assertRuntimeActionRequest} from './runtime-scope.ts';
import {readLocalDevSettingsSnapshot} from './local-settings.ts';

export interface SelectedJavaOutcome {complete:boolean;code:string;basis:'owned_process_exit'|null;quickStartReady:false}
export interface SelectedJavaProgress {phase:'preparing'|'probing'|'starting_java'|'java_component_started'|'stopping'|'incomplete'|'closed';code?:string}
export interface SelectedJavaHandle {readonly owner:ForegroundSelectedRun;stop():Promise<SelectedJavaOutcome>;finish():Promise<void>}
export interface SelectedViteProgress {phase:'starting_vite'|'vite_component_started';application:string;quickStartReady:false}
export type SelectedRuntimeProgress=SelectedJavaProgress|SelectedViteProgress;
export interface SelectedViteStartFrame {
    format:1;kind:'selected-start-input';root:string;runtimeRunId:string;startRequestId:string;nonce:string;
    startRequest:RuntimeActionRequest;build:{receiptPath:string;receiptSha256:string;buildRunId:string};providerIdentity:string;pinsetSha256:string;
    artifact:{path:string;sha256:string};fullInputs:Record<string,string>;expectedData:SelectedTargetObservation['expectedData'];
    targetObservation:{correlation:SelectedTargetObservation['correlation'];evidence:SelectedTargetObservation['evidence']};
}

/** The same creator-owned Java frame is read by the invocation and its IPC child. No adoption. */
export function readSelectedViteFrame(paths:LauncherPaths,d:SelectedJavaDescriptor):SelectedViteStartFrame {
    function fields(value:unknown,names:string[]):Record<string,unknown>{
        if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==names.length||Object.keys(value).some(name=>!names.includes(name)))throw new Error('selected_vite_frame_fields');
        return value as Record<string,unknown>;
    }
    function text(value:unknown,pattern:RegExp):string{if(typeof value!=='string'||!pattern.test(value))throw new Error('selected_vite_frame_value');return value;}
    const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/,sha=/^[a-f0-9]{64}$/;
    if(d.root!==paths.root||!uuid.test(d.runId)||!uuid.test(d.startRequestId)||!sha.test(d.frameSha256)||! /^[a-f0-9]{32}$/.test(d.nonce)
        ||d.framePath!=='.local/launcher/runs/'+d.runId+'/selected-start-'+d.startRequestId+'.json')throw new Error('selected_vite_frame_descriptor');
    const file=paths.file(d.framePath),before=lstatSync(file);
    if(!before.isFile()||before.size>4194304)throw new Error('selected_vite_frame_size');
    const bytes=readFileSync(file);paths.physical(file);
    if(bytes.length!==before.size||lstatSync(file).size!==before.size||createHash('sha256').update(bytes).digest('hex')!==d.frameSha256)throw new Error('selected_vite_frame_changed');
    let decoded:unknown;try{decoded=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new Error('selected_vite_frame_json');}
    const x=fields(decoded,['format','kind','root','runtimeRunId','startRequestId','nonce','startRequest','build','providerIdentity','pinsetSha256','artifact','fullInputs','expectedData','targetObservation']);
    if(x.format!==1||x.kind!=='selected-start-input'||x.root!==paths.root||x.runtimeRunId!==d.runId||x.startRequestId!==d.startRequestId||x.nonce!==d.nonce)throw new Error('selected_vite_frame_identity');
    const request=assertRuntimeActionRequest(paths,x.startRequest,d.runId);
    if(request.requestId!==d.startRequestId||request.actions.join(',')!=='start'||!request.run.database)throw new Error('selected_vite_frame_request');
    const build=fields(x.build,['receiptPath','receiptSha256','buildRunId']),artifact=fields(x.artifact,['path','sha256']);
    const receiptPath=text(build.receiptPath,/^\.local\//),receiptSha256=text(build.receiptSha256,sha),buildRunId=text(build.buildRunId,uuid);
    const artifactPath=text(artifact.path,/\.jar$/),artifactSha256=text(artifact.sha256,sha);
    if(buildRunId===d.runId||paths.digest(receiptPath)!==receiptSha256||paths.digest(artifactPath)!==artifactSha256)throw new Error('selected_vite_artifact_changed');
    const expected=fields(x.expectedData,['target','settingsSha256']),target=fields(expected.target,['database','databaseOid','systemIdentifier']);
    const database=text(target.database,/^[a-z_][a-z0-9_]{0,62}$/),databaseOid=text(target.databaseOid,/^[1-9][0-9]*$/),systemIdentifier=text(target.systemIdentifier,/^[1-9][0-9]*$/);
    if(database!==request.run.database.name)throw new Error('selected_vite_target_mismatch');
    const observed=fields(x.targetObservation,['correlation','evidence']),correlation=fields(observed.correlation,['root','runId','startRequestId','probeRequestId','frameSha256','nonce']),evidence=fields(observed.evidence,['path','sha256']);
    const probeRequestId=text(correlation.probeRequestId,uuid),probeSha256=text(correlation.frameSha256,sha),probeNonce=text(correlation.nonce,/^[a-f0-9]{32}$/);
    const evidencePath=text(evidence.path,/^\.local\//),evidenceSha256=text(evidence.sha256,sha);
    if(correlation.root!==paths.root||correlation.runId!==d.runId||correlation.startRequestId!==d.startRequestId
        ||evidencePath!=='.local/launcher/runs/'+d.runId+'/target-observation-'+probeRequestId+'.json'||paths.digest(evidencePath)!==evidenceSha256)throw new Error('selected_vite_observation_changed');
    if(!x.fullInputs||typeof x.fullInputs!=='object'||Array.isArray(x.fullInputs)||Object.keys(x.fullInputs).length>4096)throw new Error('selected_vite_frame_inputs');
    const names=request.run.scope.configurations, source=selectedSource(paths,names);
    const extra=solutionInputs(source,names);
    const inputs:Record<string,string>={};
    for(const [name,value] of Object.entries(x.fullInputs)){
        if(Buffer.byteLength(name)>512||!(name.startsWith('src/')||name.startsWith('solutions.demo/')||name.startsWith('scripts/')||name===source.file||extra.some(item=>name===item || name.startsWith(item+'/'))||['package.json','package-lock.json','pom.xml','common-resources/typeser-demo-apps.json','vite.config.ts','tsconfig.json','tsconfig.node.json'].includes(name))
            ||name.split('/').some(part=>['secrets','.local','.git','.planning','node_modules','target','dist'].includes(part)))throw new Error('selected_vite_frame_inputs');
        paths.file(name);inputs[name]=text(value,sha);
    }
    assertSelectedJavaSourceInputs(paths,inputs,source,names);
    return {format:1,kind:'selected-start-input',root:paths.root,runtimeRunId:d.runId,startRequestId:d.startRequestId,nonce:d.nonce,startRequest:request,
        build:{receiptPath,receiptSha256,buildRunId},providerIdentity:text(x.providerIdentity,sha),pinsetSha256:text(x.pinsetSha256,sha),artifact:{path:artifactPath,sha256:artifactSha256},fullInputs:inputs,
        expectedData:{target:{database,databaseOid,systemIdentifier},settingsSha256:text(expected.settingsSha256,sha)},
        targetObservation:{correlation:{root:paths.root,runId:d.runId,startRequestId:d.startRequestId,probeRequestId,frameSha256:probeSha256,nonce:probeNonce},evidence:{path:evidencePath,sha256:evidenceSha256}}};
}

/** Exactly one invocation's target probe and Java host; no process discovery or control service. */
export class ForegroundSelectedRun {
    readonly paths:LauncherPaths;
    readonly runId:string;
    readonly directory:string;
    private readonly capability:string;
    private readonly workers:OwnedProcess[]=[];
    private readonly starts=new Set<Promise<void>>();
    private readonly operations=new Set<Promise<unknown>>();
    private readonly vites:OwnedProcess[]=[];
    private readonly monitors=new Set<Promise<void>>();
    private javaDescriptor:SelectedJavaDescriptor|null=null;
    private javaReady=false;
    private viteStarted=false;
    private viteCleanup:Promise<void>|null=null;
    private lease:Server|null=null;
    private acquired=false;
    private acquiring:Promise<void>|null=null;
    private marker:string|null=null;
    private java:OwnedProcess|null=null;
    private stopIntent=false;
    private stopOperation:Promise<SelectedJavaOutcome>|null=null;
    private finishOperation:Promise<void>|null=null;
    private failure=false;
    private phase:SelectedJavaProgress['phase']='preparing';
    private result:SelectedJavaOutcome|null=null;
    private readonly progress:(value:SelectedJavaProgress)=>void;
    constructor(paths:LauncherPaths,progress:(value:SelectedJavaProgress)=>void=()=>{},runId=randomUUID()){
        if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId))throw new Error('selected_run_invalid');
        this.progress=progress;this.paths=paths;this.runId=runId;this.directory='.local/launcher/runs/'+runId;this.capability=randomBytes(32).toString('hex');
    }
    assertStartup():void{
        if(this.failure)throw new Error('selected_incomplete');
        if(this.stopIntent||this.finishOperation)throw new Error('selected_stop_requested');
    }
    requireDiagnosticOwner():void{this.assertStartup();this.requireLease();}
    /** Read-only admission for this exact running source and its original components. */
    requirePreparationObservation():void{
        this.requireDiagnosticOwner();
        const descriptor=this.javaDescriptor;
        if(!this.javaReady||!this.viteStarted||!this.java||!descriptor
                ||descriptor.root!==this.paths.root||descriptor.runId!==this.runId)throw new Error('selected_runtime_not_ready');
        this.java.assertSelectedReady();
        for(const worker of this.vites)worker.assertSelectedReady();
        const frame=readSelectedViteFrame(this.paths,descriptor);
        if(frame.expectedData.settingsSha256!==readLocalDevSettingsSnapshot(this.paths.root).sha256)throw new Error('selected_inputs_changed');
    }
    private requireLease():void{
        if(!this.acquired||!this.lease?.listening||this.marker===null
            ||readFileSync(this.paths.file('.local/launcher/active.json'),'utf8')!==this.marker)throw new Error('selected_ownership_unconfirmed');
    }
    private transition(phase:SelectedJavaProgress['phase'],code?:string):void{
        this.phase=phase;try{this.save();}catch{this.failure=true;this.progress({phase:'incomplete',code:'selected_state_unconfirmed'});}this.progress({phase,...(code?{code}:{})});
    }
    private save():void{
        if(!this.acquired)return;
        const snapshot={root:this.paths.root,runId:this.runId,format:2,phase:this.phase,
            result:this.result?{...this.result}:null,quickStartReady:false,workers:this.workers.map(worker=>worker.snapshot())};
        this.paths.updateRun(this.directory+'/state.json',snapshot);
    }
    acquire():Promise<void>{
        if(this.acquiring)return Promise.reject(new Error('selected_owner_already_started'));
        this.acquiring=this.acquireLease();return this.acquiring;
    }
    private async acquireLease():Promise<void>{
        this.assertStartup();
        if(this.lease||existsSync(this.paths.file('.local/launcher/active.json')))throw new Error('active_state_exists');
        this.paths.mkdir('.local/launcher/runs');const lease=createServer(socket=>socket.destroy());this.lease=lease;
        await new Promise<void>((resolve,reject)=>{
            lease.once('error',()=>reject(new Error('checkout_busy')));lease.listen(this.paths.pipe(),resolve);
        });
        this.acquired=true;
        lease.on('error',()=>{this.failure=true;this.requestStop();});
        try{
            this.assertStartup();
            if(existsSync(this.paths.file('.local/launcher/active.json'))||existsSync(this.paths.file(this.directory)))throw new Error('active_state_exists');
            this.paths.mkdir(this.directory);
            const marker={format:2,kind:'foreground-selected',root:this.paths.root,runId:this.runId,pipe:this.paths.pipe(),basis:'original_child_handle'};
            const expected=JSON.stringify(marker,null,2)+'\n';
            this.paths.writeNew('.local/launcher/active.json',marker);
            if(readFileSync(this.paths.file('.local/launcher/active.json'),'utf8')!==expected)throw new Error('selected_ownership_unconfirmed');
            this.marker=expected;this.requireLease();this.save();
        }catch(error){
            if(this.marker===null){
                if(lease.listening)await new Promise<void>(resolve=>lease.close(()=>resolve()));
                this.acquired=false;
            }
            throw error;
        }
    }
    async startup<T>(operation:()=>Promise<T>):Promise<T>{
        this.assertStartup();const pending=Promise.resolve().then(()=>{this.assertStartup();return operation();});
        this.operations.add(pending);
        try{const result=await pending;this.assertStartup();return result;}finally{this.operations.delete(pending);}
    }
    private async spawn(job:WorkerJob,beforeJava?:()=>void):Promise<OwnedProcess>{
        this.assertStartup();this.requireLease();
        const worker=new OwnedProcess(this.paths,this.runId,{...job,args:[...job.args],env:{...job.env}},
            {mode:'foreground-selected',beforeSpawn:()=>{this.assertStartup();this.requireLease();beforeJava?.();}});
        this.workers.push(worker);if(job.protocol==='stdin2')this.java=worker;
        const pending=Promise.resolve().then(()=>{this.assertStartup();return worker.start(this.directory);});
        this.starts.add(pending);
        try{await pending;return worker;}finally{this.starts.delete(pending);this.save();}
    }
    async add(job:WorkerJob):Promise<OwnedProcess>{
        if(job.protocol!=='diagnostic'||this.workers.length!==0)throw new Error('selected_probe_order_invalid');
        return this.startup(async()=>{
            this.transition('probing');const worker=await this.spawn(job);
            if(this.stopIntent)worker.cancelDiagnosticInput();
            this.assertStartup();await worker.checkTarget(this.capability);
            await worker.settleSelectedWrites();this.assertStartup();worker.targetObservation();this.save();return worker;
        });
    }
    async startJava(job:WorkerJob,beforeJava:()=>void):Promise<WorkerEvent>{
        if(typeof beforeJava!=='function'||job.protocol!=='stdin2'||this.java||this.workers.length!==1)throw new Error('selected_java_order_invalid');
        this.assertStartup();this.javaDescriptor=job.selected?{...job.selected}:null;this.transition('starting_java');
        const worker=await this.spawn(job,beforeJava);this.java=worker;
        void worker.originalClose().then(()=>{
            if(!this.stopIntent){this.failure=true;this.requestStop();}
        });
        // A stop arriving while spawn registered must queue control before waiting for ready.
        if(this.stopIntent){void this.stop();throw new Error('selected_stop_requested');}
        const ready=await worker.startSelected(this.capability);this.assertStartup();this.javaReady=true;this.transition('java_component_started');return ready;
    }
    private watchSelected(worker:OwnedProcess):void{
        const pending=worker.selectedUnconfirmed().then(()=>{if(!this.stopIntent)this.incomplete();});
        this.monitors.add(pending);void pending.then(()=>this.monitors.delete(pending),()=>{this.monitors.delete(pending);this.incomplete();});
    }
    async startViteApplications(execution:{nodeExecutable:string;env:NodeJS.ProcessEnv},beforeVite:()=>void,
                                progress:(value:SelectedViteProgress)=>void=()=>{}):Promise<void>{
        if(this.viteStarted||!this.javaReady||!this.java||!this.javaDescriptor||typeof beforeVite!=='function')throw new Error('selected_vite_order_invalid');
        this.assertStartup();this.requireLease();this.java.assertSelectedReady();this.viteStarted=true;this.watchSelected(this.java);
        return this.startup(async()=>{
            const descriptor={...this.javaDescriptor!},frame=readSelectedViteFrame(this.paths,descriptor),registry=selectedSource(this.paths,frame.startRequest.run.scope.configurations).registry;
            const applications=frame.startRequest.run.scope.applications.filter(key=>{
                const app=resolveApplication(registry,'dev',key);return app.app.authoring.start&&app.app.actions.includes('start')&&app.target.profiles.includes('dev');
            });
            for(const application of applications){
                this.assertStartup();this.requireLease();this.java!.assertSelectedReady();beforeVite();
                const current=readSelectedViteFrame(this.paths,descriptor);
                if(current.expectedData.settingsSha256!==readLocalDevSettingsSnapshot(this.paths.root).sha256)throw new Error('selected_inputs_changed');
                const app=resolveApplication(registry,'dev',application),selectedVite:SelectedViteDescriptor={...descriptor,application,port:app.target.entryPointId};
                progress({phase:'starting_vite',application,quickStartReady:false});
                const worker=new OwnedProcess(this.paths,this.runId,{label:'vite-'+application,protocol:'ipc2',executable:execution.nodeExecutable,
                    args:[this.paths.file('src/tooling/selected-vite-worker.ts')],cwd:this.paths.file(app.app.sourcePath),env:{...execution.env,NODE_ENV:'development'},selectedVite},
                    {mode:'foreground-selected',beforeSpawn:()=>{this.assertStartup();this.requireLease();this.java!.assertSelectedReady();beforeVite();readSelectedViteFrame(this.paths,descriptor);}});
                this.workers.push(worker);this.vites.push(worker);
                const starting=Promise.resolve().then(()=>{this.assertStartup();return worker.start(this.directory);});this.starts.add(starting);
                try{await starting;}finally{this.starts.delete(starting);this.save();}
                if(this.stopIntent)throw new Error('selected_stop_requested');
                this.watchSelected(worker);await worker.startSelectedVite(this.capability);this.assertStartup();this.java!.assertSelectedReady();beforeVite();
                readSelectedViteFrame(this.paths,descriptor);this.save();progress({phase:'vite_component_started',application,quickStartReady:false});
            }
        });
    }
    private closeVitesAfterJava():Promise<void>{
        if(this.viteCleanup)return this.viteCleanup;
        this.viteCleanup=(async()=>{
            if(this.java)await this.java.originalClose();
            for(const worker of [...this.vites].reverse()){
                try{await worker.stopSelectedVite(this.capability);}catch{this.failure=true;}
                await worker.originalClose();await worker.settleSelectedWrites();
            }
            await Promise.allSettled([...this.operations]);
        })();return this.viteCleanup;
    }
    requestStop():void{
        this.stopIntent=true;for(const worker of this.workers)if(worker.job.protocol==='diagnostic')worker.cancelDiagnosticInput();
        void this.stop().catch(()=>{this.failure=true;});
    }
    incomplete():void{this.failure=true;this.requestStop();}
    stop():Promise<SelectedJavaOutcome>{
        if(this.stopOperation)return this.stopOperation;
        this.stopIntent=true;
        for(const worker of this.workers)if(worker.job.protocol==='diagnostic')worker.cancelDiagnosticInput();
        this.stopOperation=Promise.resolve().then(async()=>{
            this.transition('stopping');
            if(this.acquiring)await Promise.allSettled([this.acquiring]);
            await Promise.allSettled([...this.starts]);
            let outcome:SelectedJavaOutcome={complete:false,code:'selected_cancelled',basis:null,quickStartReady:false};
            let javaComplete=false;
            try{
                if(this.java){
                    const closed=await this.java.stopSelected(this.capability);
                    javaComplete=closed.complete===true;if(!javaComplete)throw new Error();
                }
            }catch{this.failure=true;outcome={complete:false,code:'selected_stop_incomplete',basis:null,quickStartReady:false};}
            const cleanup=this.closeVitesAfterJava();
            if(javaComplete){
                try{await cleanup;if(!this.failure)outcome={complete:true,code:'selected_closed',basis:'owned_process_exit',quickStartReady:false};
                    else outcome={complete:false,code:'selected_stop_incomplete',basis:null,quickStartReady:false};}
                catch{this.failure=true;outcome={complete:false,code:'selected_stop_incomplete',basis:null,quickStartReady:false};}
            }
            this.result=outcome;
            this.transition(outcome.complete?'stopping':'incomplete',outcome.code);
            if(this.failure&&outcome.complete){outcome={complete:false,code:'selected_stop_incomplete',basis:null,quickStartReady:false};this.result=outcome;this.progress({phase:'incomplete',code:outcome.code});}
            // This may wait beyond the reported failure. It releases ownership, never upgrades outcome.
            void this.finish().catch(()=>{this.failure=true;});
            return {...outcome};
        });
        return this.stopOperation;
    }
    finish():Promise<void>{
        if(this.finishOperation)return this.finishOperation;
        this.finishOperation=(async()=>{
            await Promise.allSettled([...this.starts]);
            await Promise.allSettled([...this.operations]);
            await Promise.all(this.workers.map(worker=>worker.originalClose()));
            if(this.viteCleanup)await this.viteCleanup;
            await Promise.all(this.workers.map(worker=>worker.settleSelectedWrites()));
            await Promise.allSettled([...this.monitors]);
            if(this.workers.some(worker=>!worker.selectedWritesSettled()))throw new Error('selected_ownership_unconfirmed');
            let releaseFailed=false;
            if(this.marker!==null){
                // Result failure does not own OS handles. A changed/unknown barrier is never removed.
                try{this.requireLease();this.paths.removeActive(this.runId);this.marker=null;}
                catch{releaseFailed=true;}
            }
            this.phase='closed';
            try{this.save();}catch{releaseFailed=true;}
            if(this.lease?.listening)await new Promise<void>((resolve,reject)=>this.lease!.close(error=>error?reject(new Error('selected_lease_close_failed')):resolve()));
            this.acquired=false;this.progress({phase:'closed'});
            if(releaseFailed)throw new Error('selected_ownership_unconfirmed');
        })();
        return this.finishOperation;
    }
}

/** Internal only. Missing live build fails before settings IO, a lease or any child. */
export async function runForegroundSelectedJava(root:string,input:unknown,context:ForegroundBuildContext|null,
    progress:(value:SelectedJavaProgress)=>void=()=>{},signal?:AbortSignal):Promise<SelectedJavaHandle>{
    const paths=new LauncherPaths(root);
    const selection=parseRegisteredSelection(paths,input);
    if(!selection||selection.actions.length!==1||selection.actions[0]!=='start'||!selection.database)throw new Error('selected_start_required');
    if(!context)throw new Error('build_required');
    if(!sameStartupScope(readStartupScope(paths,selection.configurations),context.selected.intent.scope))throw new Error('selected_build_scope_mismatch');
    for(const id of ['node','java','maven'] as const)
        if(typeof selection.tools[id]!=='string'||path.win32.resolve(selection.tools[id]!).toLowerCase()!==path.win32.resolve(context.selected.intent.tools[id]).toLowerCase())
            throw new Error('selected_build_tools_mismatch');
    const owner=new ForegroundSelectedRun(paths,value=>{progress(value);if(value.phase==='closed')detach();});
    const stop=()=>owner.requestStop();
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    const detach=()=>{process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);};
    try{
        if(signal?.aborted)throw new Error('selected_stop_requested');
        await owner.acquire();
        return await owner.startup(async()=>{
            const run=runtimeRunScope(paths,{runId:owner.runId,configurations:selection.configurations,database:selection.database});
            const request=runtimeActionRequest(paths,run,randomUUID(),['start']);
            const prepared=prepareSelectedLaunch(paths,context.receiptFile,context.selected,request,owner.runId);
            if(JSON.stringify(prepared.build)!==JSON.stringify(context.receipt))throw new Error('selected_build_context_invalid');
            const settings=readLocalDevSettingsSnapshot(paths.root);
            const observed=await probeSelectedTarget(owner,context.selected,context.receiptFile,request);
            owner.assertStartup();
            const current=prepareSelectedLaunch(paths,context.receiptFile,context.selected,request,owner.runId);
            if(JSON.stringify(current)!==JSON.stringify(prepared)||readLocalDevSettingsSnapshot(paths.root).sha256!==settings.sha256
                ||observed.expectedData.settingsSha256!==settings.sha256)throw new Error('selected_inputs_changed');
            const build=prepared.build,startRequestId=request.requestId,nonce=randomBytes(16).toString('hex');
            const framePath=owner.directory+'/selected-start-'+startRequestId+'.json';
            const frame={format:1,kind:'selected-start-input',root:paths.root,runtimeRunId:owner.runId,startRequestId,nonce,startRequest:request,
                build:{receiptPath:context.receiptFile,receiptSha256:paths.digest(context.receiptFile),buildRunId:build.runId},
                providerIdentity:build.providerIdentity,pinsetSha256:build.pinsetSha256,
                artifact:{path:path.relative(paths.root,build.artifact).replaceAll('\\','/'),sha256:build.artifactSha256},fullInputs:build.inputs,
                expectedData:observed.expectedData,targetObservation:{correlation:observed.correlation,evidence:observed.evidence}};
            const bytes=Buffer.from(JSON.stringify(frame,null,2)+'\n');
            if(bytes.length>4194304||Object.keys(build.inputs).length>4096||Buffer.byteLength(paths.root)>4096
                ||Object.keys(build.inputs).some(name=>Buffer.byteLength(name)>512))throw new Error('selected_inputs_changed');
            owner.assertStartup();paths.writeNew(framePath,frame);
            if(!readFileSync(paths.file(framePath)).equals(bytes))throw new Error('selected_inputs_changed');
            const sha=createHash('sha256').update(bytes).digest('hex');
            await owner.startJava({label:'java',protocol:'stdin2',executable:context.selected.provider.tools.java.executablePath,
                cwd:paths.root,env:ownedEnvironment(paths,context.selected.provider.tools),
                selected:{root:paths.root,runId:owner.runId,startRequestId,framePath,frameSha256:sha,nonce},
                args:['-Dtypeser.launcher.entry=selected2','-Dtypeser.launcher.managed=true','-Dtypeser.launcher.run-id='+owner.runId,
                    '-Dtypeser.project-root='+paths.root,'-Dspring.devtools.restart.enabled=false','-Djava.io.tmpdir='+paths.file('.local/tmp'),
                    '-Duser.home='+paths.file('.local/toolchains/.home'),'-jar',build.artifact,'--spring.profiles.active=dev']},()=>{
                const fresh=prepareSelectedLaunch(paths,context.receiptFile,context.selected,request,owner.runId);
                if(JSON.stringify(fresh)!==JSON.stringify(prepared)||paths.digest(framePath)!==sha
                    ||readLocalDevSettingsSnapshot(paths.root).sha256!==settings.sha256)throw new Error('selected_inputs_changed');
            });
            owner.assertStartup();assertRuntimeActionRequest(paths,request,owner.runId);assertBuildProviderCurrent(paths,context.selected.provider);
            if(paths.digest(context.receiptFile)!==frame.build.receiptSha256||paths.digest(frame.artifact.path)!==frame.artifact.sha256
                ||readLocalDevSettingsSnapshot(paths.root).sha256!==settings.sha256)throw new Error('selected_inputs_changed');
            assertSelectedJavaSourceInputs(paths,build.inputs,selectedSource(paths,run.scope.configurations),run.scope.configurations);
            const finish=async()=>{try{await owner.finish();}finally{detach();}};
            return {owner,stop:()=>owner.stop(),finish};
        });
    }catch(error){
        owner.incomplete();try{await owner.stop();}finally{try{await owner.finish();}finally{detach();}}throw error;
    }
}

export async function buildAndRunForegroundSelectedJava(root:string,input:unknown,
    progress:(value:SelectedJavaProgress)=>void=()=>{},signal?:AbortSignal):Promise<SelectedJavaHandle>{
    const paths=new LauncherPaths(root),selection=parseRegisteredSelection(paths,input);
    if(!selection||selection.actions.join(',')!=='build,start'||!selection.database)throw new Error('selected_build_start_required');
    const controller=new AbortController();const stop=()=>controller.abort();
    const detach=()=>{process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);};
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    if(signal?.aborted)stop();
    let handed=false;
    try{
        const context=await runForegroundSelectedBuildWithContext(root,{...selection,actions:['build'],database:null},()=>{},controller.signal);
        if(controller.signal.aborted)throw new Error('selected_stop_requested');
        const handle=await runForegroundSelectedJava(root,{...selection,actions:['start']},context,value=>{progress(value);if(value.phase==='closed')detach();},controller.signal);
        handed=true;
        return {owner:handle.owner,stop:()=>handle.stop(),finish:async()=>{try{await handle.finish();}finally{detach();}}};
    }finally{if(!handed)detach();}
}

/** Internal Java-first runtime; public setup/CLI activation is a separate reviewed change. */
export async function runForegroundSelectedRuntime(root:string,input:unknown,context:ForegroundBuildContext|null,
    progress:(value:SelectedRuntimeProgress)=>void=()=>{},signal?:AbortSignal):Promise<SelectedJavaHandle>{
    const handle=await runForegroundSelectedJava(root,input,context,progress,signal);
    try{
        if(!context)throw new Error('build_required');
        const paths=handle.owner.paths,receiptSha256=paths.digest(context.receiptFile);
        await handle.owner.startViteApplications({nodeExecutable:context.selected.provider.tools.node.executablePath,env:ownedEnvironment(paths,context.selected.provider.tools)},()=>{
            handle.owner.assertStartup();assertBuildProviderCurrent(paths,context.selected.provider);
            if(paths.digest(context.receiptFile)!==receiptSha256)throw new Error('selected_inputs_changed');
        },progress);
        return handle;
    }catch(error){handle.owner.incomplete();try{await handle.stop();}finally{await handle.finish();}throw error;}
}

/** Compare only immutable names/bytes; selected authoring additions/removals remain ordinary edits. */
function assertSelectedJavaSourceInputs(paths:LauncherPaths,captured:Record<string,string>,source:RegistrySource,names:readonly string[]):void{
    const authoring=names.map(name=>source.registry.schemas[name].sourcePath);
    const immutable=(name:string)=>(source.manifests ?? [source.file]).includes(name) || !authoring.some(prefix=>name.startsWith(prefix+'/'));
    const current=paths.inputs(solutionInputs(source,names)),expected=Object.keys(captured).filter(immutable).sort(),actual=Object.keys(current).filter(immutable).sort();
    if(JSON.stringify(expected)!==JSON.stringify(actual)||expected.some(name=>current[name]!==captured[name]))throw new Error('selected_inputs_changed');
}
