import {createServer} from 'node:net';
import type {Server} from 'node:net';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {LauncherPaths} from './launcher-paths.ts';
import {OwnedProcess} from './launcher-process.ts';
import type {WorkerJob} from './launcher-process.ts';
import {buildProject,ownedEnvironment,prepareBuildSettings,readSelectedBuildReceipt,safeFailure} from './quick-start.ts';
import type {BuildExecutionOwner,SelectedBuildReceipt,SelectedBuildRequest} from './quick-start.ts';
import {selectedBuildIntent} from './startup-selection.ts';
import {validateBuildProvider} from './toolchain-provider.ts';
import type {ToolProbeJob,ToolProbeResult} from './toolchain-provider.ts';

export interface ForegroundBuildProgress {
    phase: 'validating_tools' | 'building' | 'built' | 'stopping' | 'incomplete';
    job?: string; code?: string;
}

/** Owns only this invocation's finite children. The root pipe is a lease, never a control service. */
export class ForegroundBuildOwner implements BuildExecutionOwner {
    readonly paths: LauncherPaths;
    readonly runId: string;
    readonly directory: string;
    private readonly workers: OwnedProcess[] = [];
    private readonly starts = new Set<Promise<void>>();
    private readonly operations = new Set<Promise<unknown>>();
    private lease: Server | null = null;
    private acquired = false;
    private stopIntent = false;
    private failure: Error | null = null;
    private finishOperation: Promise<void> | null = null;
    private finished = false;
    private probeNumber = 0;
    private readonly progress: (value: ForegroundBuildProgress) => void;
    constructor(paths: LauncherPaths, progress: (value: ForegroundBuildProgress) => void = () => {}, runId = randomUUID()) {
        if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId)) throw new Error('invalid_run_identity');
        this.paths=paths;this.progress=progress;this.runId=runId;this.directory='.local/launcher/runs/'+runId;
    }
    get stopRequested(): boolean {return this.stopIntent;}
    assertStartup(): void {
        if (this.failure) throw this.failure;
        if (this.stopIntent || this.finishOperation || this.finished) throw new Error('foreground_stop_requested');
        for (const worker of this.workers) worker.assertForegroundHealthy();
    }
    async acquire(): Promise<void> {
        this.assertStartup();
        if (this.lease || this.acquired) throw new Error('foreground_owner_already_started');
        if (existsSync(this.paths.file('.local/launcher/active.json'))) throw new Error('active_state_exists');
        this.paths.mkdir('.local/launcher/runs');
        const server=createServer(socket=>socket.destroy());this.lease=server;
        await new Promise<void>((resolve,reject)=>{
            const refused=()=>reject(new Error('checkout_busy'));
            server.once('error',refused);
            server.listen(this.paths.pipe(),()=>{server.off('error',refused);resolve();});
        });
        server.on('error',()=>this.incomplete(new Error('foreground_lease_failed')));
        this.acquired=true;this.assertStartup();
        if (existsSync(this.paths.file('.local/launcher/active.json'))) throw new Error('active_state_exists');
        if (existsSync(this.paths.file(this.directory))) throw new Error('run_directory_exists');
        this.paths.mkdir(this.directory);
    }
    requestStop(): void {
        if (this.stopIntent || this.finished) return;
        this.stopIntent=true;
        if (!this.failure) this.progress({phase:'stopping'});
    }
    incomplete(error: unknown): void {
        if (this.failure || error instanceof Error && error.message==='foreground_stop_requested') return;
        this.failure=new Error(safeFailure(error));this.stopIntent=true;
        this.progress({phase:'incomplete',code:this.failure.message});
    }
    transition(phase: string): void {
        this.assertStartup();
        if (phase!=='building' && phase!=='built') throw new Error('foreground_build_phase_invalid');
        this.progress({phase});
    }
    async startup<T>(operation: () => Promise<T>): Promise<T> {
        this.assertStartup();
        const pending=Promise.resolve().then(()=>{this.assertStartup();return operation();});this.operations.add(pending);
        try {const result=await pending;this.assertStartup();return result;}
        finally {this.operations.delete(pending);}
    }
    async add(job: WorkerJob): Promise<OwnedProcess> {return this.startJob(job,false);}
    private async startJob(job: WorkerJob, captureOutput: boolean): Promise<OwnedProcess> {
        this.assertStartup();
        if (!this.acquired || !this.lease?.listening) throw new Error('foreground_lease_required');
        if (job.protocol!=='exit' || job.diagnostic!==undefined || job.postgres!==undefined) throw new Error('foreground_exit_only');
        const worker=new OwnedProcess(this.paths,this.runId,{...job,args:[...job.args],env:{...job.env}},
            {mode:'foreground-exit',beforeSpawn:()=>this.assertStartup(),captureOutput});
        this.workers.push(worker);
        const started=Promise.resolve().then(()=>{this.assertStartup();return worker.start(this.directory);});this.starts.add(started);
        try {await started;this.assertStartup();this.progress({phase:captureOutput?'validating_tools':'building',job:job.label});return worker;}
        finally {this.starts.delete(started);}
    }
    async probe(job: ToolProbeJob): Promise<ToolProbeResult> {
        try {
            return await this.startup(async()=>{
                const worker=await this.startJob({...job,label:'tool-probe-'+(++this.probeNumber),protocol:'exit'},true);
                const result=await worker.exit(10000);
                const output=worker.foregroundOutput();
                return {code:result.code,...output};
            });
        } catch (error) {
            const failure=error instanceof Error && error.message.startsWith('owned_process_timeout:') ? new Error('tool_probe_outcome_unknown') : error;
            this.incomplete(failure);throw failure;
        }
    }
    async finish(): Promise<void> {
        if (this.finishOperation) return this.finishOperation;
        this.finishOperation=(async()=>{
            await Promise.allSettled([...this.starts]);
            await Promise.allSettled([...this.operations]);
            // This promise never uses waiter timeouts or a reconstructed process identity.
            await Promise.all(this.workers.map(worker=>worker.originalClose()));
            if (this.lease?.listening) await new Promise<void>((resolve,reject)=>this.lease!.close(error=>error?reject(error):resolve()));
            this.acquired=false;this.finished=true;
        })();
        return this.finishOperation;
    }
}

export interface ForegroundBuildContext {
    readonly selected: SelectedBuildRequest;
    readonly receipt: SelectedBuildReceipt;
    readonly receiptFile: string;
}

/** Live build handoff, returned only after the owning finite children and lease have closed. */
export async function runForegroundSelectedBuildWithContext(root: string, input: unknown,
    progress: (value: ForegroundBuildProgress) => void = () => {}, signal?: AbortSignal): Promise<ForegroundBuildContext> {
    const paths=new LauncherPaths(root);
    if (!input || typeof input!=='object' || Array.isArray(input) || (input as {database?: unknown}).database!==null) throw new Error('selected_build_database_unused');
    const intent=selectedBuildIntent(paths,input);
    if (!intent) throw new Error('selected_build_required');
    const owner=new ForegroundBuildOwner(paths,progress);
    const stop=()=>owner.requestStop();
    process.on('SIGINT',stop);process.on('SIGTERM',stop);signal?.addEventListener('abort',stop);
    if (signal?.aborted) stop();
    try {
        await owner.acquire();owner.assertStartup();
        prepareBuildSettings(paths);owner.assertStartup();
        progress({phase:'validating_tools'});
        const provider=await validateBuildProvider(paths,intent,tools=>ownedEnvironment(paths,tools),job=>owner.probe(job));
        owner.assertStartup();
        await buildProject(owner,{intent,provider});owner.assertStartup();
        const receipt=readSelectedBuildReceipt(paths,owner.directory+'/selected-build-receipt.json',{intent,provider});
        owner.assertStartup();return {selected:{intent,provider},receipt,receiptFile:owner.directory+'/selected-build-receipt.json'};
    } catch (error) {owner.incomplete(error);throw error;}
    finally {
        try {await owner.finish();}
        finally {process.off('SIGINT',stop);process.off('SIGTERM',stop);signal?.removeEventListener('abort',stop);}
    }
}

/** Independent receipt-only build API; it never reads private settings or connects to PostgreSQL. */
export async function runForegroundSelectedBuild(root: string, input: unknown,
    progress: (value: ForegroundBuildProgress) => void = () => {}, signal?: AbortSignal): Promise<SelectedBuildReceipt> {
    return (await runForegroundSelectedBuildWithContext(root,input,progress,signal)).receipt;
}

