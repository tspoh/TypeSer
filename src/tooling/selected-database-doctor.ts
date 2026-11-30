import {createServer} from 'node:net';
import type {Server} from 'node:net';
import {existsSync,lstatSync,readFileSync} from 'node:fs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {LauncherPaths} from './launcher-paths.ts';
import {OwnedProcess} from './launcher-process.ts';
import type {WorkerJob,DoctorDescriptor,DoctorResult} from './launcher-process.ts';
import {runForegroundSelectedBuildWithContext} from './foreground-run.ts';
import type {ForegroundBuildContext,ForegroundBuildProgress} from './foreground-run.ts';
import {readSelectedBuildReceipt,javaBuildOutputPaths,ownedEnvironment} from './quick-start.ts';
import {parseRegisteredSelection,readStartupScope,sameStartupScope} from './startup-selection.ts';
import type {StartupSelection} from './startup-selection.ts';
import {runtimeRunScope,runtimeActionRequest} from './runtime-scope.ts';
import {readLocalDevSettingsSnapshot} from './local-settings.ts';

export type DoctorStage = 'preparation' | 'build' | 'lease' | 'settings' | 'input' | 'process' | 'completion';
export interface DoctorProgress {phase: 'checking' | 'checked' | 'stopping' | 'incomplete';code?: string;stage?: DoctorStage}
export interface DoctorOutcome {
    status: 'observed' | 'blocked' | 'incomplete';code: string;phase: string;message: string;
    nextAction: 'settings' | 'build' | 'check' | 'bootstrap' | null;
    cleanup: 'confirmed' | 'unconfirmed' | null;endpoint: {host: string;port: number;name: string} | null;
    quickStartReady: false;
}
export interface SetupDoctorResult {buildComplete: boolean;outcome: DoctorOutcome}

/** Owns exactly one finite doctor child. Its root pipe is a lease, never a control server. */
export class ForegroundDoctorOwner {
    readonly paths: LauncherPaths;
    readonly runId: string;
    readonly directory: string;
    private lease: Server | null = null;
    private acquired = false;
    private stopped = false;
    private failure: Error | null = null;
    private worker: OwnedProcess | null = null;
    private starting: Promise<OwnedProcess> | null = null;
    private finishing: Promise<void> | null = null;
    private readonly progress: (value: DoctorProgress)=>void;
    constructor(paths: LauncherPaths,progress: (value: DoctorProgress)=>void = ()=>{},runId=randomUUID()){
        if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId))throw new Error('invalid_run_identity');
        this.paths=paths;this.progress=progress;this.runId=runId;this.directory='.local/launcher/runs/'+runId;
    }
    assertStartup(): void {
        if(this.failure)throw this.failure;
        if(this.stopped||this.finishing)throw new Error('doctor_cancelled');
        this.worker?.assertForegroundHealthy();
    }
    requestStop(stage: DoctorStage = 'preparation'): void {
        if(this.stopped)return;this.stopped=true;this.worker?.cancelDoctorInput();this.progress({phase:'stopping',code:'doctor_cancelled',stage});
    }
    incomplete(error: unknown,stage: DoctorStage = 'process'): void {
        if(this.failure)return;
        this.failure=new Error(doctorFailure(error,null).code);this.stopped=true;this.worker?.cancelDoctorInput(false);
        this.progress({phase:'incomplete',code:this.failure.message,stage});
    }
    async acquire(): Promise<void> {
        this.assertStartup();
        if(this.lease||this.acquired)throw new Error('doctor_owner_already_started');
        if(existsSync(this.paths.file('.local/launcher/active.json')))throw new Error('active_state_exists');
        this.paths.mkdir('.local/launcher/runs');const server=createServer(socket=>socket.destroy());this.lease=server;
        await new Promise<void>((resolve,reject)=>{
            const refused=()=>reject(new Error('checkout_busy'));server.once('error',refused);
            server.listen(this.paths.pipe(),()=>{server.off('error',refused);resolve();});
        });
        server.on('error',()=>this.incomplete(new Error('doctor_lease_failed'),'lease'));this.acquired=true;this.assertStartup();
        if(existsSync(this.paths.file('.local/launcher/active.json')))throw new Error('active_state_exists');
        if(existsSync(this.paths.file(this.directory)))throw new Error('run_directory_exists');
        this.paths.mkdir(this.directory);
    }
    async start(job: WorkerJob): Promise<OwnedProcess> {
        this.assertStartup();
        if(!this.acquired||!this.lease?.listening||this.worker)throw new Error('doctor_owner_not_ready');
        if(job.protocol!=='doctor'||!job.doctor)throw new Error('foreground_doctor_only');
        const worker=new OwnedProcess(this.paths,this.runId,{...job,args:[...job.args],env:{...job.env},doctor:structuredClone(job.doctor)},
            {mode:'foreground-doctor',beforeSpawn:()=>this.assertStartup()});this.worker=worker;
        this.starting=Promise.resolve().then(async()=>{this.assertStartup();await worker.start(this.directory);this.assertStartup();return worker;});
        return this.starting;
    }
    async finish(): Promise<void> {
        if(this.finishing)return this.finishing;
        this.finishing=(async()=>{
            if(this.starting)await Promise.allSettled([this.starting]);
            if(this.worker)await this.worker.originalClose();
            if(this.lease?.listening)await new Promise<void>((resolve,reject)=>this.lease!.close(error=>error?reject(error):resolve()));
            this.acquired=false;
        })();return this.finishing;
    }
}

/** Fixed public failures only. Never use exception text, command output or a receipt as authority. */
export function doctorFailure(error: unknown,endpoint: DoctorOutcome['endpoint'],stage: DoctorStage = 'preparation'): DoctorOutcome {
    let code=error instanceof Error?error.message.split(':')[0]:'doctor_failed';
    const messages: Record<string,string>={
        build_required:'A current verified build is required. Start setup again and explicitly choose Build then check.',
        build_inputs_changed:'Build inputs changed. Start setup again and explicitly choose Build then check.',
        doctor_selected_scope_mismatch:'The selected configurations differ from this build. Choose matching configurations or build them explicitly.',
        doctor_selected_tools_mismatch:'The selected tools differ from this build. Choose matching tools or build explicitly.',
        doctor_build_context_invalid:'The current build handoff is invalid; this check was not started.',
        settings_required:'Prepare valid local settings explicitly, then choose a build and check.',
        settings_changed:'Local settings changed during the check. Review the file and check again explicitly.',
        checkout_busy:'Another operation owns this checkout. Wait for it to finish before another explicit attempt.',
        active_state_exists:'Retained launcher state prevents this check. Review the existing operation.',
        doctor_cancelled:'The operation was cancelled. Waiting for the original child to close; no next step is started.',
        foreground_stop_requested:'The operation was cancelled. Waiting for the original child to close; no next step is started.',
        doctor_timeout:'The doctor response timed out. Its original process must finish before this operation releases the checkout.',
        doctor_protocol_refused:'The doctor did not provide a valid finite response.',
        doctor_completion_unconfirmed:'The doctor process or its output completion could not be confirmed.',
        doctor_output_limit:'The doctor exceeded its output limit.',
        doctor_pipe_failed:'The doctor input or output channel failed.',
        doctor_delivery_unconfirmed:'Delivery of the doctor input could not be confirmed.',
        doctor_log_failed:'The doctor log could not be confirmed.',
        doctor_start_failed:'The doctor process could not be started.',
        owned_process_start_failed:'The selected child process could not be started.',
        doctor_lease_failed:'The checkout lease failed; the current operation is incomplete.',
        doctor_inputs_changed:'The captured doctor inputs changed during the check.',
        selected_scope_drift:'The selected configuration scope changed during this operation.',
        selected_intent_provider_mismatch:'The selected tools and validated provider no longer agree.',
        build_provider_identity_mismatch:'The current tool provider no longer matches the verified build.',
        build_provider_identity_drift:'An installed tool changed after validation.',
        selected_node_identity_mismatch:'The selected Node differs from the running launcher.',
        tool_version_mismatch:'An installed tool version does not match the project requirements.',
        tool_probe_failed:'An installed tool failed its version check.',
        tool_probe_refused:'The selected tools could not be checked.',
        tool_probe_outcome_unknown:'A tool check timed out; its original process must finish.',
        tool_probe_output_invalid:'A tool check exceeded its output limit.',
        foreground_child_exit_failed:'A build child did not finish successfully.',
        foreground_log_failed:'The build logs could not be confirmed.',
        foreground_pipe_failed:'A build process channel failed.',
        build_settings_obstructed:'Local build settings differ from the required configuration.',
        build_failed:'A selected build step failed.',
        doctor_io_failed:'A local doctor input or output operation failed.',
        doctor_failed:'The selected operation could not be confirmed.'
    };
    if(['selected_build_receipt_mismatch','selected_build_receipt_changed','build_source_drift'].includes(code))code='build_inputs_changed';
    if(code==='selected_build_output_required')code='build_required';
    if(!Object.hasOwn(messages,code))code=(error as NodeJS.ErrnoException)?.code?'doctor_io_failed':'doctor_failed';
    const blocked=['build_required','build_inputs_changed','settings_required','settings_changed','doctor_selected_scope_mismatch','doctor_selected_tools_mismatch','doctor_build_context_invalid'].includes(code);
    return {status:blocked?'blocked':'incomplete',code,phase:stage,message:messages[code],
        nextAction:['build_required','build_inputs_changed'].includes(code)?'build':['settings_required','settings_changed'].includes(code)?'settings':null,
        cleanup:null,endpoint:endpoint?{...endpoint}:null,quickStartReady:false};
}

/** Revalidate a live owning handoff before private IO, and again after acquiring the doctor lease. */
export function verifyDoctorBuild(paths: LauncherPaths,selection: StartupSelection,context: ForegroundBuildContext | null) {
    if(!context)throw new Error('build_required');
    if(!context.selected?.intent||!context.selected.provider||!context.receipt
        ||!context.receiptFile||context.receiptFile!=='.local/launcher/runs/'+context.receipt.runId+'/selected-build-receipt.json')
        throw new Error('doctor_build_context_invalid');
    if(!sameStartupScope(readStartupScope(paths,selection.configurations),context.selected.intent.scope))throw new Error('doctor_selected_scope_mismatch');
    for(const id of ['node','java','maven'] as const){
        const a=selection.tools[id],b=context.selected.intent.tools[id];
        if(typeof a!=='string'||typeof b!=='string'||path.win32.resolve(a).toLowerCase()!==path.win32.resolve(b).toLowerCase())
            throw new Error('doctor_selected_tools_mismatch');
    }
    const artifact=javaBuildOutputPaths(paths,'.local/launcher/runs/'+context.receipt.runId).artifactRelative;
    for(const relative of [context.receiptFile,artifact]){
        try{if(!lstatSync(paths.file(relative)).isFile())throw new Error('doctor_build_context_invalid');}
        catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')throw new Error('build_required');throw error;}
    }
    const current=readSelectedBuildReceipt(paths,context.receiptFile,context.selected);
    if(JSON.stringify(current)!==JSON.stringify(context.receipt))throw new Error('doctor_build_context_invalid');
    return current;
}

/** Check-only consumer. A missing live build returns before settings, a lease, a frame or any spawn. */
export async function checkForegroundSelectedDatabase(root: string,input: unknown,context: ForegroundBuildContext | null,
    progress: (value: DoctorProgress)=>void=()=>{},signal?: AbortSignal): Promise<DoctorOutcome> {
    const paths=new LauncherPaths(root);
    let endpoint: DoctorOutcome['endpoint']=null;
    let owner: ForegroundDoctorOwner | null=null;
    let stage: DoctorStage='preparation';
    let stopped=!!signal?.aborted;
    const stop=()=>{stopped=true;owner?.requestStop(stage);};
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    try{
        if(stopped)throw new Error('doctor_cancelled');
        const selection=parseRegisteredSelection(paths,input);
        if(!selection||selection.actions.length!==1||selection.actions[0]!=='check'||!selection.database)throw new Error('doctor_check_required');
        endpoint={...selection.database};
        stage='build';verifyDoctorBuild(paths,selection,context);
        owner=new ForegroundDoctorOwner(paths,progress);
        if(stopped)owner.requestStop(stage);
        owner.assertStartup();stage='lease';await owner.acquire();owner.assertStartup();
        let build=verifyDoctorBuild(paths,selection,context);
        owner.assertStartup();
        stage='settings';let snapshot;
        try{snapshot=readLocalDevSettingsSnapshot(paths.root);}catch{throw new Error('settings_required');}
        owner.assertStartup();
        stage='input';const run=runtimeRunScope(paths,{runId:owner.runId,configurations:selection.configurations,database:selection.database});
        const checkRequest=runtimeActionRequest(paths,run,randomUUID(),['check']),nonce=randomBytes(16).toString('hex');
        const framePath=owner.directory+'/selected-doctor-'+checkRequest.requestId+'.json';
        const artifactPath=path.relative(paths.root,build.artifact).replaceAll('\\','/');
        const receiptSha256=paths.digest(context!.receiptFile);
        const frame={format:1,kind:'selected-database-doctor',root:paths.root,runId:owner.runId,requestId:checkRequest.requestId,nonce,
            checkRequest,build:{receiptPath:context!.receiptFile,receiptSha256,buildRunId:build.runId},
            providerIdentity:build.providerIdentity,pinsetSha256:build.pinsetSha256,artifact:{path:artifactPath,sha256:build.artifactSha256},
            fullInputs:build.inputs,settingsSha256:snapshot.sha256};
        const bytes=Buffer.from(JSON.stringify(frame,null,2)+'\n','utf8');
        if(bytes.length>4194304||Object.keys(build.inputs).length>4096||Object.keys(build.inputs).some(p=>Buffer.byteLength(p,'utf8')>512))
            throw new Error('doctor_inputs_changed');
        owner.assertStartup();paths.writeNew(framePath,frame);
        const actual=readFileSync(paths.file(framePath));
        if(!actual.equals(bytes))throw new Error('doctor_inputs_changed');
        const frameSha256=createHash('sha256').update(actual).digest('hex');
        const descriptor: DoctorDescriptor={root:paths.root,runId:owner.runId,requestId:checkRequest.requestId,runScopeId:run.runScopeId,
            scopeId:run.scope.scopeId,registrySha256:run.scope.registrySha256,framePath,frameSha256,nonce,buildRunId:build.runId,
            receiptSha256,artifactSha256:build.artifactSha256,providerIdentity:build.providerIdentity,pinsetSha256:build.pinsetSha256,
            settingsSha256:snapshot.sha256,endpoint:{...selection.database}};
        build=verifyDoctorBuild(paths,selection,context);
        owner.assertStartup();
        if(readLocalDevSettingsSnapshot(paths.root).sha256!==snapshot.sha256)throw new Error('settings_changed');
        owner.assertStartup();stage='process';progress({phase:'checking',stage});owner.assertStartup();
        const worker=await owner.start({label:'database-doctor',executable:context!.selected.provider.tools.java.executablePath,
            args:['-Dtypeser.launcher.entry=database-doctor1','-Dtypeser.launcher.managed=true','-Dtypeser.launcher.run-id='+owner.runId,
                '-Dtypeser.project-root='+paths.root,'-Dspring.devtools.restart.enabled=false','-Djava.io.tmpdir='+paths.file('.local/tmp'),
                '-Duser.home='+paths.file('.local/toolchains/.home'),'-jar',build.artifact,'--spring.profiles.active=dev'],
            cwd:paths.root,env:ownedEnvironment(paths,context!.selected.provider.tools),protocol:'doctor',doctor:descriptor});
        owner.assertStartup();const result=await worker.checkDoctor();owner.assertStartup();stage='completion';
        if(result.code!=='cleanup_unconfirmed'){
            verifyDoctorBuild(paths,selection,context);
            owner.assertStartup();
            if(paths.digest(framePath)!==frameSha256||paths.digest(context!.receiptFile)!==receiptSha256)throw new Error('doctor_inputs_changed');
            try{if(readLocalDevSettingsSnapshot(paths.root).sha256!==snapshot.sha256)throw new Error();}
            catch{throw new Error('settings_changed');}
        }
        progress({phase:'checked',code:result.code,stage});
        owner.assertStartup();
        return {status:result.status,code:result.code,phase:result.phase,message:result.message,nextAction:result.nextAction,
            cleanup:result.cleanup,endpoint:{...result.endpoint},quickStartReady:false};
    }catch(error){
        const outcome=doctorFailure(error,endpoint,stage);
        if(outcome.status==='incomplete')owner?.incomplete(error,stage);
        return outcome;
    }finally{
        try{try{await owner?.finish();}catch{throw new Error('doctor_lease_failed');}}
        finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);}
    }
}

/** Explicit Build -> Check only; settings remain owned by setup, and build never receives a database. */
export async function runForegroundSelectedDoctor(root: string,input: unknown,
    progress: (value: ForegroundBuildProgress | DoctorProgress)=>void=()=>{},signal?: AbortSignal): Promise<SetupDoctorResult> {
    let buildComplete=false;let endpoint: DoctorOutcome['endpoint']=null;let stopped=!!signal?.aborted;let stage: DoctorStage='preparation';
    const stop=()=>{stopped=true;};
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    try{
        if(stopped)throw new Error('doctor_cancelled');
        const paths=new LauncherPaths(root),selection=parseRegisteredSelection(paths,input);
        if(!selection||!selection.actions.includes('check')||selection.actions.some(a=>!['check','build'].includes(a))||!selection.database)
            throw new Error('doctor_check_required');
        endpoint={...selection.database};let context: ForegroundBuildContext | null=null;
        if(selection.actions.includes('build')){
            stage='build';
            context=await runForegroundSelectedBuildWithContext(root,{...selection,actions:['build'],database:null},progress,signal);
            buildComplete=true;
        }
        if(stopped)throw new Error('doctor_cancelled');
        const outcome=await checkForegroundSelectedDatabase(root,{...selection,actions:['check']},context,progress,signal);
        return {buildComplete,outcome};
    }catch(error){return {buildComplete,outcome:doctorFailure(error,endpoint,stage)};}
    finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);}
}

