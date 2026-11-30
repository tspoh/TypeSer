import {createServer} from 'node:net';
import type {Server} from 'node:net';
import {existsSync,lstatSync,readFileSync} from 'node:fs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {LauncherPaths} from './launcher-paths.ts';
import {OwnedProcess} from './launcher-process.ts';
import type {WorkerJob,BootstrapDescriptor} from './launcher-process.ts';
import {runForegroundSelectedBuildWithContext} from './foreground-run.ts';
import type {ForegroundBuildContext,ForegroundBuildProgress} from './foreground-run.ts';
import {ownedEnvironment} from './quick-start.ts';
import {verifyDoctorBuild} from './selected-database-doctor.ts';
import {parseRegisteredSelection} from './startup-selection.ts';
import type {StartupSelection} from './startup-selection.ts';
import {runtimeRunScope,runtimeActionRequest} from './runtime-scope.ts';
import {readLocalDevSettingsSnapshot} from './local-settings.ts';

export type BootstrapStage = 'preparation' | 'build' | 'lease' | 'settings' | 'input' | 'process' | 'completion';
export interface BootstrapProgress {phase: 'bootstrapping' | 'bootstrapped' | 'stopping' | 'incomplete';code?: string;stage?: BootstrapStage}
export interface BootstrapOutcome {
    status: 'ok' | 'not_ok' | 'incomplete';code: string;phase: string;message: string;
    confirmedStages: string[];
    cleanup: 'confirmed' | 'unconfirmed' | null;endpoint: {host: string;port: number;name: string} | null;
    runtimeStarted: false; quickStartReady: false;
}
export interface SetupBootstrapResult {buildComplete: boolean;outcome: BootstrapOutcome}

/** Owns exactly one finite bootstrap child. Its root pipe is a lease, never a control server. */
export class ForegroundBootstrapOwner {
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
    private readonly progress: (value: BootstrapProgress)=>void;
    constructor(paths: LauncherPaths,progress: (value: BootstrapProgress)=>void = ()=>{},runId=randomUUID()){
        if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId))throw new Error('invalid_run_identity');
        this.paths=paths;this.progress=progress;this.runId=runId;this.directory='.local/launcher/runs/'+runId;
    }
    assertCompletion(): void {
        if(this.failure)throw this.failure;
        this.worker?.assertForegroundHealthy();
    }
    assertStartup(): void {
        this.assertCompletion();
        if(this.stopped||this.finishing)throw new Error('bootstrap_cancelled');
        this.worker?.assertForegroundHealthy();
    }
    requestStop(stage: BootstrapStage = 'preparation'): void {
        if(this.stopped)return;this.stopped=true;this.worker?.cancelBootstrapInput();this.progress({phase:'stopping',code:'bootstrap_cancelled',stage});
    }
    incomplete(error: unknown,stage: BootstrapStage = 'process'): void {
        if(this.failure)return;
        this.failure=new Error(bootstrapFailure(error,null).code);this.stopped=true;this.worker?.cancelBootstrapInput(false);
        this.progress({phase:'incomplete',code:this.failure.message,stage});
    }
    async acquire(): Promise<void> {
        this.assertStartup();
        if(this.lease||this.acquired)throw new Error('bootstrap_owner_already_started');
        if(existsSync(this.paths.file('.local/launcher/active.json')))throw new Error('active_state_exists');
        this.paths.mkdir('.local/launcher/runs');const server=createServer(socket=>socket.destroy());this.lease=server;
        await new Promise<void>((resolve,reject)=>{
            const refused=()=>reject(new Error('checkout_busy'));server.once('error',refused);
            server.listen(this.paths.pipe(),()=>{server.off('error',refused);resolve();});
        });
        server.on('error',()=>this.incomplete(new Error('bootstrap_lease_failed'),'lease'));this.acquired=true;this.assertStartup();
        if(existsSync(this.paths.file('.local/launcher/active.json')))throw new Error('active_state_exists');
        if(existsSync(this.paths.file(this.directory)))throw new Error('run_directory_exists');
        this.paths.mkdir(this.directory);
    }
    async start(job: WorkerJob): Promise<OwnedProcess> {
        this.assertStartup();
        if(!this.acquired||!this.lease?.listening||this.worker)throw new Error('bootstrap_owner_not_ready');
        if(job.protocol!=='bootstrap'||!job.bootstrap)throw new Error('foreground_bootstrap_only');
        const worker=new OwnedProcess(this.paths,this.runId,{...job,args:[...job.args],env:{...job.env},bootstrap:structuredClone(job.bootstrap)},
            {mode:'foreground-bootstrap',beforeSpawn:()=>this.assertStartup()});this.worker=worker;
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
export function bootstrapFailure(error: unknown,endpoint: BootstrapOutcome['endpoint'],stage: BootstrapStage = 'preparation'): BootstrapOutcome {
    let code=error instanceof Error?error.message.split(':')[0].replace(/^doctor_/,'bootstrap_'):'bootstrap_failed';
    const messages: Record<string,string>={
        bootstrap_action_required:'Choose an explicit bootstrap action with a matching verified build.',
        bootstrap_not_started:'The finite bootstrap job was not delivered.',
        bootstrap_descriptor_invalid:'The captured bootstrap request is invalid.',
        build_required:'A current verified build is required. Start setup again and explicitly choose Build then bootstrap.',
        build_inputs_changed:'Build inputs changed. Start setup again and explicitly choose Build then bootstrap.',
        bootstrap_selected_scope_mismatch:'The selected configurations differ from this build. Choose matching configurations or build them explicitly.',
        bootstrap_selected_tools_mismatch:'The selected tools differ from this build. Choose matching tools or build explicitly.',
        bootstrap_build_context_invalid:'The current build handoff is invalid; this bootstrap was not started.',
        settings_required:'Prepare valid local settings explicitly, then choose a build and bootstrap.',
        settings_changed:'Local settings changed during bootstrap. Review the file and retry bootstrap explicitly after review.',
        checkout_busy:'Another operation owns this checkout. Wait for it to finish before another explicit attempt.',
        active_state_exists:'Retained launcher state prevents this bootstrap. Review the existing operation.',
        bootstrap_cancelled:'The operation was cancelled. Waiting for the original child to close; no next step is started.',
        foreground_stop_requested:'The operation was cancelled. Waiting for the original child to close; no next step is started.',
        bootstrap_timeout:'The bootstrap response timed out. Its original process must finish before this operation releases the checkout.',
        bootstrap_protocol_refused:'The bootstrap did not provide a valid finite response.',
        bootstrap_completion_unconfirmed:'The bootstrap process or its output completion could not be confirmed.',
        bootstrap_output_limit:'The bootstrap exceeded its output limit.',
        bootstrap_pipe_failed:'The bootstrap input or output channel failed.',
        bootstrap_delivery_unconfirmed:'Delivery of the bootstrap input could not be confirmed.',
        bootstrap_log_failed:'The bootstrap log could not be confirmed.',
        bootstrap_start_failed:'The bootstrap process could not be started.',
        owned_process_start_failed:'The selected child process could not be started.',
        bootstrap_lease_failed:'The checkout lease failed; the current operation is incomplete.',
        bootstrap_inputs_changed:'The captured bootstrap inputs changed during bootstrap.',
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
        bootstrap_io_failed:'A local bootstrap input or output operation failed.',
        bootstrap_failed:'The selected operation could not be confirmed.'
    };
    if(['selected_build_receipt_mismatch','selected_build_receipt_changed','build_source_drift'].includes(code))code='build_inputs_changed';
    if(code==='selected_build_output_required')code='build_required';
    if(!Object.hasOwn(messages,code))code=(error as NodeJS.ErrnoException)?.code?'bootstrap_io_failed':'bootstrap_failed';
    const blocked=['build_required','build_inputs_changed','settings_required','settings_changed','bootstrap_selected_scope_mismatch','bootstrap_selected_tools_mismatch','bootstrap_build_context_invalid'].includes(code);
    return {status:blocked?'not_ok':'incomplete',code,phase:stage,message:messages[code],
        confirmedStages:[],cleanup:null,endpoint:endpoint?{...endpoint}:null,runtimeStarted:false,quickStartReady:false};
}

/** Bootstrap-only consumer. A missing live build returns before settings, a lease, a frame or any spawn. */
export async function bootstrapForegroundSelectedDatabase(root: string,input: unknown,context: ForegroundBuildContext | null,
    progress: (value: BootstrapProgress)=>void=()=>{},signal?: AbortSignal): Promise<BootstrapOutcome> {
    const paths=new LauncherPaths(root);
    let endpoint: BootstrapOutcome['endpoint']=null;
    let owner: ForegroundBootstrapOwner | null=null;
    let stage: BootstrapStage='preparation';
    let stopped=!!signal?.aborted;
    const stop=()=>{stopped=true;owner?.requestStop(stage);};
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    try{
        if(stopped)throw new Error('bootstrap_cancelled');
        const selection=parseRegisteredSelection(paths,input);
        if(!selection||selection.actions.length!==1||selection.actions[0]!=='bootstrap'||!selection.database)throw new Error('bootstrap_action_required');
        endpoint={...selection.database};
        stage='build';verifyDoctorBuild(paths,selection,context);
        owner=new ForegroundBootstrapOwner(paths,progress);
        if(stopped)owner.requestStop(stage);
        owner.assertStartup();stage='lease';await owner.acquire();owner.assertStartup();
        let build=verifyDoctorBuild(paths,selection,context);
        owner.assertStartup();
        stage='settings';let snapshot;
        try{snapshot=readLocalDevSettingsSnapshot(paths.root);}catch{throw new Error('settings_required');}
        owner.assertStartup();
        stage='input';const run=runtimeRunScope(paths,{runId:owner.runId,configurations:selection.configurations,database:selection.database});
        const bootstrapRequest=runtimeActionRequest(paths,run,randomUUID(),['bootstrap']),nonce=randomBytes(16).toString('hex');
        const framePath=owner.directory+'/selected-bootstrap-'+bootstrapRequest.requestId+'.json';
        const artifactPath=path.relative(paths.root,build.artifact).replaceAll('\\','/');
        const receiptSha256=paths.digest(context!.receiptFile);
        const frame={format:1,kind:'selected-database-bootstrap',root:paths.root,runId:owner.runId,requestId:bootstrapRequest.requestId,nonce,
            bootstrapRequest,build:{receiptPath:context!.receiptFile,receiptSha256,buildRunId:build.runId},
            providerIdentity:build.providerIdentity,pinsetSha256:build.pinsetSha256,artifact:{path:artifactPath,sha256:build.artifactSha256},
            fullInputs:build.inputs,settingsSha256:snapshot.sha256};
        const bytes=Buffer.from(JSON.stringify(frame,null,2)+'\n','utf8');
        if(bytes.length>4194304||Object.keys(build.inputs).length>4096||Object.keys(build.inputs).some(p=>Buffer.byteLength(p,'utf8')>512))
            throw new Error('bootstrap_inputs_changed');
        owner.assertStartup();paths.writeNew(framePath,frame);
        const actual=readFileSync(paths.file(framePath));
        if(!actual.equals(bytes))throw new Error('bootstrap_inputs_changed');
        const frameSha256=createHash('sha256').update(actual).digest('hex');
        const descriptor: BootstrapDescriptor={root:paths.root,runId:owner.runId,requestId:bootstrapRequest.requestId,runScopeId:run.runScopeId,
            scopeId:run.scope.scopeId,registrySha256:run.scope.registrySha256,framePath,frameSha256,nonce,buildRunId:build.runId,
            receiptSha256,artifactSha256:build.artifactSha256,providerIdentity:build.providerIdentity,pinsetSha256:build.pinsetSha256,
            settingsSha256:snapshot.sha256,endpoint:{...selection.database}};
        build=verifyDoctorBuild(paths,selection,context);
        owner.assertStartup();
        if(readLocalDevSettingsSnapshot(paths.root).sha256!==snapshot.sha256)throw new Error('settings_changed');
        owner.assertStartup();stage='process';progress({phase:'bootstrapping',stage});owner.assertStartup();
        const worker=await owner.start({label:'database-bootstrap',executable:context!.selected.provider.tools.java.executablePath,
            args:['-Dtypeser.launcher.entry=database-bootstrap1','-Dtypeser.launcher.managed=true','-Dtypeser.launcher.run-id='+owner.runId,
                '-Dtypeser.project-root='+paths.root,'-Dspring.devtools.restart.enabled=false','-Djava.io.tmpdir='+paths.file('.local/tmp'),
                '-Duser.home='+paths.file('.local/toolchains/.home'),'-jar',build.artifact,'--spring.profiles.active=dev'],
            cwd:paths.root,env:ownedEnvironment(paths,context!.selected.provider.tools),protocol:'bootstrap',bootstrap:descriptor});
        owner.assertStartup();const result=await worker.checkBootstrap();owner.assertCompletion();stage='completion';
        if(result.code!=='cleanup_unconfirmed'){
            verifyDoctorBuild(paths,selection,context);
            owner.assertCompletion();
            if(paths.digest(framePath)!==frameSha256||paths.digest(context!.receiptFile)!==receiptSha256)throw new Error('bootstrap_inputs_changed');
            try{if(readLocalDevSettingsSnapshot(paths.root).sha256!==snapshot.sha256)throw new Error();}
            catch{throw new Error('settings_changed');}
        }
        progress({phase:'bootstrapped',code:result.code,stage});owner.assertCompletion();
        return {status:result.status,code:result.code,phase:result.phase,message:result.message,confirmedStages:[...result.confirmedStages],
            cleanup:result.cleanup,endpoint:{...result.endpoint},runtimeStarted:false,quickStartReady:false};
    }catch(error){
        const outcome=bootstrapFailure(error,endpoint,stage);
        if(outcome.status==='incomplete')owner?.incomplete(error,stage);
        return outcome;
    }finally{
        try{try{await owner?.finish();}catch{throw new Error('bootstrap_lease_failed');}}
        finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);}
    }
}

/** Explicit Build -> Bootstrap only; settings remain owned by setup, and build never receives a database. */
export async function runForegroundSelectedBootstrap(root: string,input: unknown,
    progress: (value: ForegroundBuildProgress | BootstrapProgress)=>void=()=>{},signal?: AbortSignal): Promise<SetupBootstrapResult> {
    let buildComplete=false;let endpoint: BootstrapOutcome['endpoint']=null;let stopped=!!signal?.aborted;let stage: BootstrapStage='preparation';
    const stop=()=>{stopped=true;};
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    try{
        if(stopped)throw new Error('bootstrap_cancelled');
        const paths=new LauncherPaths(root),selection=parseRegisteredSelection(paths,input);
        if(!selection||!selection.actions.includes('bootstrap')||selection.actions.some(a=>!['bootstrap','build'].includes(a))||!selection.database)
            throw new Error('bootstrap_action_required');
        endpoint={...selection.database};let context: ForegroundBuildContext | null=null;
        if(selection.actions.includes('build')){
            stage='build';
            context=await runForegroundSelectedBuildWithContext(root,{...selection,actions:['build'],database:null},progress,signal);
            buildComplete=true;
        }
        if(stopped)throw new Error('bootstrap_cancelled');
        const outcome=await bootstrapForegroundSelectedDatabase(root,{...selection,actions:['bootstrap']},context,progress,signal);
        return {buildComplete,outcome};
    }catch(error){return {buildComplete,outcome:bootstrapFailure(error,endpoint,stage)};}
    finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);}
}



