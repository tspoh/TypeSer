import {spawn, execFile} from 'node:child_process';
import type {ChildProcess} from 'node:child_process';
import {closeSync, openSync, writeSync, readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {LauncherPaths} from './launcher-paths.ts';
import {physicalToolFile} from './toolchain-provider.ts';

export interface TargetProbeDescriptor {
    root: string; runId: string; startRequestId: string; probeRequestId: string; runScopeId: string; scopeId: string;
    registrySha256: string; framePath: string; frameSha256: string; nonce: string; buildRunId: string;
    receiptSha256: string; artifactSha256: string; providerIdentity: string; pinsetSha256: string; settingsSha256: string;
    endpoint: {host: string; port: number; name: string};
}
export interface TargetProbeResult extends WorkerEvent {
    event: 'target_result2'; version: 2; startRequestId: string; probeRequestId: string; runScopeId: string; scopeId: string;
    registrySha256: string; frameSha256: string; nonce: string; buildRunId: string; receiptSha256: string;
    artifactSha256: string; providerIdentity: string; pinsetSha256: string; status: 'observed' | 'blocked'; code: string;
    settingsSha256: string; endpoint: {host: string; port: number; name: string};
    target: {database: string; databaseOid: string; systemIdentifier: string} | null;
    diagnosticReadOnly: boolean; compatibilityObserved: boolean; cleanup: 'confirmed' | 'unconfirmed'; quickStartReady: false;
}


export interface DoctorDescriptor {
    root: string; runId: string; requestId: string; runScopeId: string; scopeId: string; registrySha256: string;
    framePath: string; frameSha256: string; nonce: string; buildRunId: string; receiptSha256: string;
    artifactSha256: string; providerIdentity: string; pinsetSha256: string; settingsSha256: string;
    endpoint: {host: string; port: number; name: string};
}
export interface DoctorResult {
    event: 'doctor_result1'; version: 1; root: string; runId: string; requestId: string; runScopeId: string; scopeId: string;
    registrySha256: string; frameSha256: string; nonce: string; buildRunId: string; receiptSha256: string;
    artifactSha256: string; providerIdentity: string; pinsetSha256: string; settingsSha256: string;
    endpoint: {host: string; port: number; name: string}; status: 'observed' | 'blocked'; code: string; phase: string;
    message: string; nextAction: 'settings' | 'build' | 'check' | 'bootstrap' | null; sqlState: string | null;
    target: {database: string; databaseOid: string; systemIdentifier: string} | null;
    diagnosticReadOnly: boolean; fullRegistrationSnapshotChecked: boolean; fullDdlSemanticsAttested: false;
    quickStartReady: false; cleanup: 'confirmed' | 'unconfirmed';
}
export interface ForegroundDoctorOptions {mode: 'foreground-doctor'; beforeSpawn: () => void}

export interface BootstrapDescriptor extends DoctorDescriptor {}
export interface BootstrapResult {
    event: 'bootstrap_result1'; version: 1; root: string; runId: string; requestId: string; runScopeId: string; scopeId: string;
    registrySha256: string; frameSha256: string; nonce: string; buildRunId: string; receiptSha256: string;
    artifactSha256: string; providerIdentity: string; pinsetSha256: string; settingsSha256: string;
    endpoint: {host: string;port: number;name: string}; target: {database: string;databaseOid: string;systemIdentifier: string} | null;
    status: 'ok' | 'not_ok'; code: string; phase: string; message: string; confirmedStages: string[];
    cleanup: 'confirmed' | 'unconfirmed'; runtimeStarted: false; quickStartReady: false;
}
export interface ForegroundBootstrapOptions {mode: 'foreground-bootstrap'; beforeSpawn: () => void}

export interface SelectedJavaDescriptor {
    root:string;runId:string;startRequestId:string;framePath:string;frameSha256:string;nonce:string;
}
export interface SelectedViteDescriptor extends SelectedJavaDescriptor {application:string;port:number}
export interface ForegroundSelectedOptions {mode:'foreground-selected';beforeSpawn:()=>void}
export interface ProcessIdentity {pid: number; parentPid: number; created: string; executable: string; commandLine: string}
export type WorkerEvent = {event: string; runId: string; root: string; [key: string]: unknown};
export interface WorkerJob {label: string; executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv; protocol: 'ipc' | 'stdin' | 'exit' | 'postgres' | 'diagnostic' | 'doctor' | 'bootstrap' | 'stdin2' | 'ipc2';
    selected?: SelectedJavaDescriptor;
    selectedVite?:SelectedViteDescriptor;
    diagnostic?: TargetProbeDescriptor;
    doctor?: DoctorDescriptor;
    bootstrap?: BootstrapDescriptor;
    postgres?: {controlExecutable: string; dataDirectory: string; systemIdentifier: string}}

export interface ForegroundExitOptions {
    mode: 'foreground-exit'; beforeSpawn: () => void; captureOutput?: boolean;
}

async function readOsProbe(paths: LauncherPaths, args: string[]): Promise<unknown> {
    if (process.platform !== 'win32' || !process.env.SystemRoot) throw new Error('unsupported_identity_probe');
    const executable = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const output = await new Promise<string>((resolve, reject) => {
        execFile(executable, ['-NoProfile','-NonInteractive','-File',paths.file('src/tooling/launcher-process.ps1'),...args],
            {windowsHide: true, timeout: 10000, maxBuffer: 131072}, (error, stdout) => {
                if (error) reject(new Error('os_probe_unavailable: no process control was attempted'));
                else resolve(stdout);
            });
    });
    try { return JSON.parse(output.replace(/^\uFEFF/, '')); } catch { throw new Error('os_probe_invalid'); }
}

export async function processIdentity(paths: LauncherPaths, pid: number): Promise<ProcessIdentity | null> {
    if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('invalid_pid');
    const value = await readOsProbe(paths,[String(pid)]) as ProcessIdentity | null;
    if (value !== null && (value.pid !== pid || !Number.isSafeInteger(value.parentPid) || !/^\d+$/.test(value.created)
        || !value.executable || typeof value.commandLine !== 'string')) throw new Error('identity_invalid');
    return value;
}

export async function listeningPorts(paths: LauncherPaths): Promise<number[]> {
    const value = await readOsProbe(paths,['-ListPorts']) as {ports: unknown};
    if (!value || Object.keys(value).join(',') !== 'ports' || !Array.isArray(value.ports)
        || value.ports.some(port => !Number.isSafeInteger(port) || port < 1 || port > 65535)) throw new Error('port_snapshot_invalid');
    return value.ports;
}

export function sameProcess(expected: ProcessIdentity, actual: ProcessIdentity | null): boolean {
    return actual !== null && expected.pid === actual.pid && expected.parentPid === actual.parentPid
        && expected.created === actual.created && expected.executable.toLowerCase() === actual.executable.toLowerCase()
        && expected.commandLine === actual.commandLine;
}

export class OwnedProcess {
    readonly job: WorkerJob;
    readonly runId: string;
    readonly paths: LauncherPaths;
    identity: ProcessIdentity | null = null;
    child: ChildProcess | null = null;
    private spawnedPid: number | null = null;
    readonly events: WorkerEvent[] = [];
    private readonly waiters = new Set<() => void>();
    private closed: {code: number | null; signal: NodeJS.Signals | null} | null = null;
    private failure: Error | null = null;
    private descriptors: number[] = [];
    private outputBuffer = '';
    private lastStopRequestId: string | null = null;
    private diagnostic: {descriptor: TargetProbeDescriptor; decoder: TextDecoder; stderrDecoder: TextDecoder;
        text: string; bytes: number; stderrBytes: number; result: TargetProbeResult | null; finalized: boolean} | null = null;
    private diagnosticCancelled = false;
    private diagnosticSent = false;
    private diagnosticEofAttempted = false;
    private readonly foreground: ForegroundExitOptions | ForegroundDoctorOptions | ForegroundBootstrapOptions | ForegroundSelectedOptions | null;
    private doctor: {descriptor: DoctorDescriptor; decoder: TextDecoder; text: string; bytes: number; stderrBytes: number;
        result: DoctorResult | null; stdoutEof: boolean; stderrEof: boolean; finalized: boolean} | null = null;
    private doctorSent = false;
    private doctorCancelled = false;
    private doctorEofAttempted = false;
    private bootstrap: {descriptor: BootstrapDescriptor; decoder: TextDecoder; text: string; bytes: number; stderrBytes: number;
        result: BootstrapResult | null; stdoutEof: boolean; stderrEof: boolean; finalized: boolean} | null = null;
    private bootstrapSent = false;
    private bootstrapCancelled = false;
    private bootstrapEofAttempted = false;
    private selectedChild:ChildProcess|null=null;
    private readonly selectedWrites=new Set<Promise<void>>();
    private selected:{descriptor:SelectedJavaDescriptor;decoder:TextDecoder;stderrDecoder:TextDecoder;text:string;
        consumed:WorkerEvent|null;ready:WorkerEvent|null;result:WorkerEvent|null;attempted:boolean;delivered:boolean;
        capability:string|null;stop:Promise<WorkerEvent>|null;stdinEnded:boolean;stdoutEof:boolean;stderrEof:boolean;ordinary:boolean}|null=null;
    private vite:{descriptor:SelectedViteDescriptor;decoder:TextDecoder;stderrDecoder:TextDecoder;
        consumed:WorkerEvent|null;ready:WorkerEvent|null;result:WorkerEvent|null;attempted:boolean;delivered:boolean;
        capability:string|null;stop:Promise<WorkerEvent>|null;stdoutEof:boolean;stderrEof:boolean}|null=null;
    private originalClosePromise: Promise<{code: number | null; signal: NodeJS.Signals | null} | null> | null = null;
    private captured: {stdout: Buffer[]; stderr: Buffer[]; bytes: number} | null = null;
    constructor(paths: LauncherPaths, runId: string, job: WorkerJob, foreground?: ForegroundExitOptions | ForegroundDoctorOptions | ForegroundBootstrapOptions | ForegroundSelectedOptions) {
        if (foreground !== undefined && foreground?.mode !== 'foreground-doctor' && foreground?.mode !== 'foreground-bootstrap' && foreground?.mode !== 'foreground-selected' && (!foreground || foreground.mode !== 'foreground-exit' || typeof foreground.beforeSpawn !== 'function'
            || foreground.captureOutput !== undefined && typeof foreground.captureOutput !== 'boolean'
            || job.protocol !== 'exit' || job.diagnostic !== undefined || job.postgres !== undefined || job.doctor !== undefined || job.bootstrap !== undefined)) throw new Error('foreground_exit_only');
        if (foreground?.mode === 'foreground-doctor' && (typeof foreground.beforeSpawn !== 'function'
            || Object.keys(foreground).some(key => !['mode','beforeSpawn'].includes(key))
            || job.protocol !== 'doctor' || !job.doctor || job.diagnostic !== undefined || job.postgres !== undefined || job.bootstrap !== undefined))
            throw new Error('foreground_doctor_only');
        if ((job.protocol === 'doctor' || job.doctor !== undefined) && foreground?.mode !== 'foreground-doctor')
            throw new Error('foreground_doctor_required');
        if (foreground?.mode === 'foreground-bootstrap' && (typeof foreground.beforeSpawn !== 'function'
            || Object.keys(foreground).some(key => !['mode','beforeSpawn'].includes(key))
            || job.protocol !== 'bootstrap' || !job.bootstrap || job.diagnostic !== undefined || job.postgres !== undefined || job.doctor !== undefined))
            throw new Error('foreground_bootstrap_only');
        if ((job.protocol === 'bootstrap' || job.bootstrap !== undefined) && foreground?.mode !== 'foreground-bootstrap')
            throw new Error('foreground_bootstrap_required');
        if(foreground?.mode==='foreground-selected'&&(typeof foreground.beforeSpawn!=='function'
            ||Object.keys(foreground).some(key=>!['mode','beforeSpawn'].includes(key))
            ||!['diagnostic','stdin2','ipc2'].includes(job.protocol)||job.doctor!==undefined||job.bootstrap!==undefined||job.postgres!==undefined
            ||job.protocol==='diagnostic'&&(!job.diagnostic||job.selected!==undefined||job.selectedVite!==undefined)
            ||job.protocol==='stdin2'&&(!job.selected||job.diagnostic!==undefined||job.selectedVite!==undefined)
            ||job.protocol==='ipc2'&&(!job.selectedVite||job.diagnostic!==undefined||job.selected!==undefined)))throw new Error('foreground_selected_only');
        if((job.protocol==='stdin2'||job.protocol==='ipc2'||job.selected!==undefined||job.selectedVite!==undefined)&&foreground?.mode!=='foreground-selected')throw new Error('foreground_selected_required');
        this.foreground = foreground ? {...foreground} : null;
        this.paths = paths; this.runId = runId; this.job = job;
        if (!/^[a-z][a-z0-9_.-]*$/.test(job.label)) throw new Error('worker_label_invalid');
    }
    async start(logDirectory: string): Promise<void> {
        if (this.foreground?.mode === 'foreground-selected') return this.startForegroundSelected(logDirectory);
        if (this.foreground?.mode === 'foreground-bootstrap') return this.startForegroundBootstrap(logDirectory);
        if (this.foreground?.mode === 'foreground-doctor') return this.startForegroundDoctor(logDirectory);
        if (this.foreground) return this.startForegroundExit(logDirectory);
        if (this.job.protocol === 'diagnostic') {
            this.prepareDiagnostic();
        } else this.paths.physical(this.job.executable);
        this.paths.physical(this.job.cwd);
        for (const suffix of ['stdout','stderr']) this.descriptors.push(openSync(this.paths.file(logDirectory + '/' + this.job.label + '.' + suffix + '.log'), 'wx', 0o600));
        const child = spawn(this.job.executable, this.job.args, {cwd: this.job.cwd, env: this.job.env, windowsHide: true,
            stdio: this.job.protocol === 'ipc' ? ['pipe','pipe','pipe','ipc'] : ['pipe','pipe','pipe']});
        this.child = child;
        if (this.job.protocol === 'diagnostic') {
            child.stdin!.on('error', () => {this.refuseDiagnostic();this.endDiagnosticPipe();});
            if (this.diagnosticCancelled) this.cancelDiagnosticInput();
        }
        child.stdout!.on('data', (data: Buffer) => {
            if (this.job.protocol === 'diagnostic') { this.readDiagnostic(data,false); return; }
            writeSync(this.descriptors[0], data);
            if (this.job.protocol === 'stdin') this.readControl(data.toString('utf8'));
        });
        child.stderr!.on('data', (data: Buffer) => {
            if (this.job.protocol === 'diagnostic') { this.readDiagnostic(data,true); return; }
            writeSync(this.descriptors[1], data);
            if (this.job.protocol === 'postgres') {
                this.outputBuffer = (this.outputBuffer + data.toString('utf8')).slice(-32768);
                if (this.outputBuffer.includes('database system is ready to accept connections') && !this.events.some(e => e.event === 'ready')) {
                    this.acceptEvent({event:'ready',root:this.paths.root,runId:this.runId});
                }
            }
        });
        child.on('message', message => this.acceptEvent(message));
        child.once('error', () => { if (this.job.protocol === 'diagnostic') this.cancelDiagnosticInput(); this.failure = new Error('owned_process_start_failed'); this.notify(); });
        child.once('close', (code, signal) => {
            this.closed = {code, signal};
            if (this.job.protocol === 'diagnostic') this.finishDiagnostic();
            for (const fd of this.descriptors) closeSync(fd);
            this.descriptors = []; this.notify();
        });
        try {
        await new Promise<void>((resolve, reject) => {
            if (child.pid) resolve();
            else { child.once('spawn', resolve); child.once('error', () => reject(new Error('owned_process_start_failed'))); }
        });
        this.spawnedPid = child.pid!;
        const identity = await processIdentity(this.paths, child.pid!);
        if (identity === null) {
            if (this.job.protocol === 'diagnostic') throw new Error('diagnostic_ownership_unconfirmed');
            // A short build command may have exited before the read-only OS probe. Its original
            // spawn handle can prove completion, but this grants no authority over a later PID.
            await this.exit(1000);
            return;
        }
        if (!identity || identity.parentPid !== process.pid || identity.executable.toLowerCase() !== this.job.executable.toLowerCase()) throw new Error('new_process_identity_mismatch');
        this.identity = identity;
        } catch (error) {
            if (this.job.protocol === 'diagnostic') {
                this.cancelDiagnosticInput(); this.refuseDiagnostic();
                throw new Error('diagnostic_ownership_unconfirmed');
            }
            throw error;
        }
    }
    private prepareDiagnostic():void {
        const d = this.job.diagnostic;
        if (!d || d.root !== this.paths.root || d.runId !== this.runId) throw new Error('diagnostic_descriptor_invalid');
        for (const k of ['runId','startRequestId','probeRequestId','buildRunId'] as const) if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(d[k])) throw new Error('diagnostic_descriptor_invalid');
        for (const k of ['runScopeId','scopeId','registrySha256','frameSha256','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256'] as const) if (!/^[a-f0-9]{64}$/.test(d[k])) throw new Error('diagnostic_descriptor_invalid');
        if (d.framePath!=='.local/launcher/runs/'+this.runId+'/selected-probe-'+d.probeRequestId+'.json'
            || !/^[a-f0-9]{32}$/.test(d.nonce) || !['localhost','127.0.0.1','::1'].includes(d.endpoint.host)
            || !Number.isSafeInteger(d.endpoint.port) || d.endpoint.port<1 || d.endpoint.port>65535
            || !/^[a-z_][a-z0-9_]{0,62}$/.test(d.endpoint.name)) throw new Error('diagnostic_descriptor_invalid');
        physicalToolFile(this.job.executable);
        this.diagnostic = {descriptor:structuredClone(d),decoder:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),
            stderrDecoder:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),text:'',bytes:0,stderrBytes:0,result:null,finalized:false};
    }


    private async startForegroundSelected(logDirectory:string):Promise<void>{
        if(this.job.protocol==='ipc2')return this.startForegroundSelectedVite(logDirectory);
        if(this.originalClosePromise)throw new Error('foreground_worker_already_started');
        const completion=Promise.withResolvers<{code:number|null;signal:NodeJS.Signals|null}|null>();
        this.originalClosePromise=completion.promise;
        try{
            physicalToolFile(this.job.executable);this.paths.physical(this.job.cwd);
            if(this.job.protocol==='diagnostic')this.prepareDiagnostic();
            else{
                const d=this.job.selected!;
                if(d.root!==this.paths.root||d.runId!==this.runId||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(d.startRequestId)
                    ||! /^[a-f0-9]{64}$/.test(d.frameSha256)||! /^[a-f0-9]{32}$/.test(d.nonce)
                    ||d.framePath!=='.local/launcher/runs/'+this.runId+'/selected-start-'+d.startRequestId+'.json')throw new Error('selected_descriptor_invalid');
                this.selected={descriptor:structuredClone(d),decoder:new TextDecoder('utf-8',{fatal:true}),stderrDecoder:new TextDecoder('utf-8',{fatal:true}),
                    text:'',consumed:null,ready:null,result:null,attempted:false,delivered:false,capability:null,stop:null,stdinEnded:false,stdoutEof:false,stderrEof:false,ordinary:false};
            }
            for(const suffix of ['stdout','stderr'])this.descriptors.push(openSync(this.paths.file(logDirectory+'/'+this.job.label+'.'+suffix+'.log'),'wx',0o600));
            (this.foreground as ForegroundSelectedOptions).beforeSpawn();
            const child=spawn(this.job.executable,this.job.args,{cwd:this.job.cwd,env:this.job.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
            this.child=child;this.selectedChild=child;
            const fail=()=>{this.failure??=new Error('selected_channel_failed');this.notify();};
            child.stdout!.on('data',(data:Buffer)=>{
                if(this.job.protocol==='diagnostic'){this.readDiagnostic(data,false);return;}
                this.selectedLog(0,data);this.readSelected(data,false);
            });
            child.stderr!.on('data',(data:Buffer)=>{
                if(this.job.protocol==='diagnostic'){this.readDiagnostic(data,true);return;}
                this.selectedLog(1,data);this.readSelected(data,true);
            });
            for(const stream of [child.stdin!,child.stdout!,child.stderr!])stream.on('error',fail);
            child.stdout!.once('end',()=>{if(this.selected)this.selected.stdoutEof=true;});
            child.stderr!.once('end',()=>{if(this.selected)this.selected.stderrEof=true;});
            child.on('message',fail);
            child.once('error',fail);
            child.once('close',(code,signal)=>{
                this.closed={code,signal};
                if(this.job.protocol==='diagnostic'){
                    try{this.finishDiagnostic();}catch{this.failure??=new Error('diagnostic_protocol_refused');}
                }else{
                    try{
                        const state=this.selected!;
                        if(!state.stdoutEof||!state.stderrEof||state.decoder.decode()!==''||state.stderrDecoder.decode()!==''||state.text.startsWith('TYPESER_CONTROL '))
                            throw new Error();
                    }catch{this.failure??=new Error('selected_channel_failed');}
                }
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure??=new Error('selected_log_failed');}
                this.descriptors=[];completion.resolve(this.closed);this.notify();
            });
            await new Promise<void>((resolve,reject)=>{
                if(child.pid)resolve();else{child.once('spawn',resolve);child.once('error',()=>reject(new Error('selected_spawn_failed')));}
            });
            this.spawnedPid=child.pid!;
            if(this.failure)throw this.failure;
        }catch{
            this.failure??=new Error('selected_spawn_failed');
            if(!this.selectedChild){
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure??=new Error('selected_log_failed');}
                this.descriptors=[];completion.resolve(null);
            }
            throw this.failure;
        }
    }
    private async startForegroundSelectedVite(logDirectory:string):Promise<void>{
        if(this.originalClosePromise)throw new Error('foreground_worker_already_started');
        const completion=Promise.withResolvers<{code:number|null;signal:NodeJS.Signals|null}|null>();this.originalClosePromise=completion.promise;
        try{
            physicalToolFile(this.job.executable);this.paths.physical(this.job.cwd);
            const d=this.job.selectedVite!;
            if(!d||Object.keys(d).length!==8||Object.keys(d).some(key=>!['root','runId','startRequestId','framePath','frameSha256','nonce','application','port'].includes(key))
                ||d.root!==this.paths.root||d.runId!==this.runId||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(d.startRequestId)
                ||! /^[a-f0-9]{64}$/.test(d.frameSha256)||! /^[a-f0-9]{32}$/.test(d.nonce)||! /^[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/.test(d.application)
                ||!Number.isInteger(d.port)||d.port<1024||d.port>65530||d.port%10!==0
                ||d.framePath!=='.local/launcher/runs/'+this.runId+'/selected-start-'+d.startRequestId+'.json')throw new Error('selected_vite_descriptor_invalid');
            this.vite={descriptor:structuredClone(d),decoder:new TextDecoder('utf-8',{fatal:true}),stderrDecoder:new TextDecoder('utf-8',{fatal:true}),
                consumed:null,ready:null,result:null,attempted:false,delivered:false,capability:null,stop:null,stdoutEof:false,stderrEof:false};
            for(const suffix of ['stdout','stderr'])this.descriptors.push(openSync(this.paths.file(logDirectory+'/'+this.job.label+'.'+suffix+'.log'),'wx',0o600));
            (this.foreground as ForegroundSelectedOptions).beforeSpawn();
            const child=spawn(this.job.executable,this.job.args,{cwd:this.job.cwd,env:this.job.env,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
            this.child=child;this.selectedChild=child;
            const fail=()=>{this.failure??=new Error('selected_vite_channel_failed');this.notify();};
            child.stdout!.on('data',(data:Buffer)=>{this.selectedLog(0,data);try{this.vite!.decoder.decode(data,{stream:true});}catch{fail();}});
            child.stderr!.on('data',(data:Buffer)=>{this.selectedLog(1,data);try{this.vite!.stderrDecoder.decode(data,{stream:true});}catch{fail();}});
            for(const stream of [child.stdout!,child.stderr!])stream.on('error',fail);
            child.stdout!.once('end',()=>{this.vite!.stdoutEof=true;});child.stderr!.once('end',()=>{this.vite!.stderrEof=true;});
            child.on('message',value=>this.acceptSelectedVite(value));child.once('error',fail);
            child.once('disconnect',()=>{if(this.closed===null&&!this.vite?.result)fail();});
            child.once('close',(code,signal)=>{
                this.closed={code,signal};
                try{const state=this.vite!;if(!state.stdoutEof||!state.stderrEof||state.decoder.decode()!==''||state.stderrDecoder.decode()!=='')throw new Error();}catch{fail();}
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure??=new Error('selected_log_failed');}
                this.descriptors=[];completion.resolve(this.closed);this.notify();
            });
            await new Promise<void>((resolve,reject)=>{if(child.pid)resolve();else{child.once('spawn',resolve);child.once('error',()=>reject(new Error('selected_vite_spawn_failed')));}});
            this.spawnedPid=child.pid!;if(this.failure)throw this.failure;
        }catch{
            this.failure??=new Error('selected_vite_spawn_failed');
            if(!this.selectedChild){for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure??=new Error('selected_log_failed');}this.descriptors=[];completion.resolve(null);}
            throw this.failure;
        }
    }
    private selectedIpcWrite(value:object):Promise<void>{
        const pending=new Promise<void>((resolve,reject)=>{
            const child=this.selectedChild,done=(error?:Error|null)=>{if(error){this.failure??=new Error('selected_vite_delivery_unconfirmed');this.notify();reject(this.failure);}else resolve();};
            try{if(!child?.connected||!child.send)throw new Error();child.send(value,done);}catch{done(new Error());}
        });
        this.selectedWrites.add(pending);void pending.then(()=>this.selectedWrites.delete(pending),()=>this.selectedWrites.delete(pending));return pending;
    }
    async startSelectedVite(capability:string,timeoutMs=60000):Promise<WorkerEvent>{
        const state=this.vite;
        if(!state||state.attempted||state.stop||this.closed!==null||this.failure||! /^[a-f0-9]{64}$/.test(capability))throw new Error('selected_vite_start_refused');
        state.attempted=true;state.capability=capability;
        await this.selectedDeadline(this.selectedIpcWrite({command:'start2',version:2,...state.descriptor,capability}),timeoutMs);
        state.delivered=true;
        const ready=await this.waitFor(()=>state.ready,timeoutMs,'vite_ready2');
        if(state.stop)throw new Error('selected_vite_start_cancelled');this.assertSelectedReady();return structuredClone(ready);
    }
    stopSelectedVite(capability:string,timeoutMs=45000):Promise<WorkerEvent>{
        const state=this.vite;if(!state)return Promise.reject(new Error('selected_vite_not_started'));if(state.stop)return state.stop;
        state.stop=Promise.resolve().then(async()=>{
            if(!state.attempted){
                if(this.closed!==null||this.failure||! /^[a-f0-9]{64}$/.test(capability))throw new Error('selected_vite_cancel_refused');
                state.capability=capability;this.lastStopRequestId=randomUUID();
                await this.selectedDeadline(this.selectedIpcWrite({command:'cancel2',version:2,...state.descriptor,capability,requestId:this.lastStopRequestId}),timeoutMs);
                const result=await this.waitFor(()=>state.result,timeoutMs,'vite_cancel_result2');
                if(this.failure||result.event!=='cancel_result2'||result.requestId!==this.lastStopRequestId||result.inputsRead!==false
                    ||result.complete!==false||result.serverClosed!==true||result.admissionDrained!==true||result.phase!=='awaiting_process_exit'
                    ||result.code!=='cancelled_before_input')throw new Error('selected_vite_cancel_incomplete');
                const closed=await this.selectedDeadline(this.originalClose(),timeoutMs);await this.selectedDeadline(this.settleSelectedWrites(),timeoutMs);
                if(this.failure||closed?.code!==0||closed.signal!==null)throw new Error('selected_vite_cancel_incomplete');
                return {event:'selected_vite_cancelled',version:2,root:this.paths.root,runId:this.runId,application:state.descriptor.application,
                    requestId:this.lastStopRequestId,complete:true,inputsRead:false,basis:'owned_process_exit',quickStartReady:false};
            }
            if(capability!==state.capability)throw new Error('selected_vite_control_refused');
            if(this.closed===null){this.lastStopRequestId=randomUUID();await this.selectedDeadline(this.selectedIpcWrite({command:'stop2',version:2,
                root:state.descriptor.root,runId:state.descriptor.runId,application:state.descriptor.application,startRequestId:state.descriptor.startRequestId,
                frameSha256:state.descriptor.frameSha256,nonce:state.descriptor.nonce,capability,requestId:this.lastStopRequestId}),timeoutMs);}
            const result=await this.waitFor(()=>state.result,timeoutMs,'vite_stop_result2');
            if(this.failure||this.lastStopRequestId===null||result.requestId!==this.lastStopRequestId||result.phase!=='awaiting_process_exit'
                ||result.complete!==false||result.serverClosed!==true||result.admissionDrained!==true)throw new Error('selected_vite_stop_incomplete');
            const closed=await this.selectedDeadline(this.originalClose(),timeoutMs);await this.selectedDeadline(this.settleSelectedWrites(),timeoutMs);
            if(this.failure||closed?.code!==0||closed.signal!==null)throw new Error('selected_vite_stop_incomplete');
            return {event:'selected_vite_process_closed',version:2,root:this.paths.root,runId:this.runId,application:state.descriptor.application,
                requestId:this.lastStopRequestId,complete:true,basis:'owned_process_exit',quickStartReady:false};
        });return state.stop;
    }
    assertSelectedReady():void{
        this.assertForegroundHealthy();
        const state=this.vite??this.selected;
        if(!state||!state.attempted||!state.delivered||!state.consumed||!state.ready||this.closed!==null)throw new Error('selected_component_not_ready');
    }
    selectedUnconfirmed():Promise<void>{
        if(this.foreground?.mode!=='foreground-selected')return Promise.reject(new Error('foreground_selected_required'));
        return new Promise(resolve=>{const wake=()=>{if(this.failure||this.closed!==null){this.waiters.delete(wake);resolve();}};this.waiters.add(wake);wake();});
    }
    private acceptSelectedVite(value:unknown):void{
        try{
            const state=this.vite,d=state?.descriptor;
            if(!state||!d||!state.attempted&&!state.stop||this.closed!==null||!value||typeof value!=='object'||Array.isArray(value)||Buffer.byteLength(JSON.stringify(value))>8192)throw new Error();
            const x=value as WorkerEvent;
            const keys=(extra:string[])=>{const names=['event','version','root','runId','application','startRequestId','frameSha256','nonce',...extra];
                if(Object.keys(x).length!==names.length||Object.keys(x).some(name=>!names.includes(name)))throw new Error();};
            if(x.version!==2||x.root!==d.root||x.runId!==d.runId||x.application!==d.application||x.startRequestId!==d.startRequestId||x.frameSha256!==d.frameSha256||x.nonce!==d.nonce)throw new Error();
            switch(x.event){
                case 'inputs_consumed2':keys(['requestId']);if(!state.attempted||state.consumed||state.ready||state.result||x.requestId!==d.startRequestId)throw new Error();state.consumed=x;break;
                case 'ready2':keys(['requestId','pid','port','quickStartReady']);if(!state.attempted||!state.consumed||state.ready||state.result||x.requestId!==d.startRequestId||x.pid!==this.selectedChild?.pid||x.port!==d.port||x.quickStartReady!==false)throw new Error();state.ready=x;break;
                case 'refused2':keys(['requestId','code','quickStartReady']);if(x.requestId!==d.startRequestId||x.quickStartReady!==false||!['startup_refused','input_refused','owner_channel_failed','invalid_control'].includes(String(x.code)))throw new Error();this.failure??=new Error('selected_vite_refused');break;
                case 'stop_result2':
                    keys(['requestId','complete','serverClosed','admissionDrained','phase','code','quickStartReady']);
                    if(!state.attempted||state.result||x.requestId!==null&&x.requestId!==this.lastStopRequestId||x.complete!==false||typeof x.serverClosed!=='boolean'||typeof x.admissionDrained!=='boolean'||x.quickStartReady!==false)throw new Error();
                    if(x.phase==='awaiting_process_exit'){if(x.requestId===null||x.serverClosed!==true||x.admissionDrained!==true||x.code!=='closed')throw new Error();}
                    else if(x.phase!=='incomplete'||!['startup_refused','input_refused','owner_channel_failed','invalid_control','close_failed','owner_disconnected'].includes(String(x.code)))throw new Error();
                    state.result=x;if(x.phase==='incomplete')this.failure??=new Error('selected_vite_stop_incomplete');break;
                case 'cancel_result2':
                    keys(['requestId','complete','inputsRead','serverClosed','admissionDrained','phase','code','quickStartReady']);
                    if(state.attempted||!state.stop||state.result||this.lastStopRequestId===null||x.requestId!==this.lastStopRequestId
                        ||x.complete!==false||x.inputsRead!==false||x.serverClosed!==true||x.admissionDrained!==true
                        ||x.phase!=='awaiting_process_exit'||x.code!=='cancelled_before_input'||x.quickStartReady!==false)throw new Error();
                    state.result=x;break;
                default:throw new Error();
            }
        }catch{this.failure??=new Error('selected_vite_protocol_refused');}
        this.notify();
    }
    private selectedLog(index:number,data:Buffer):void {
        try{let at=0;while(at<data.length){const n=writeSync(this.descriptors[index],data,at,data.length-at);if(n<1)throw new Error();at+=n;}}
        catch{this.failure??=new Error('selected_log_failed');this.notify();}
    }
    private selectedWrite(line:string,end=false):Promise<void>{
        const pending=new Promise<void>((resolve,reject)=>{
            const child=this.selectedChild;
            const done=(error?:Error|null)=>{if(error){this.failure??=new Error('selected_delivery_unconfirmed');this.notify();reject(this.failure);}else resolve();};
            try{if(!child?.stdin||child.stdin.writableEnded)throw new Error();
                if(end)child.stdin.end(line,()=>done());else child.stdin.write(line,done);
            }catch{done(new Error());}
        });
        this.selectedWrites.add(pending);
        void pending.then(()=>{this.selectedWrites.delete(pending);},()=>{this.selectedWrites.delete(pending);});
        return pending;
    }
    async settleSelectedWrites():Promise<void>{await Promise.allSettled([...this.selectedWrites]);}
    selectedWritesSettled():boolean{return this.selectedWrites.size===0;}
    private async selectedDeadline<T>(pending:Promise<T>,timeoutMs:number):Promise<T>{
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{return await Promise.race([pending,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{this.failure??=new Error('selected_outcome_unknown');this.notify();reject(this.failure);},timeoutMs);})]);}
        finally{clearTimeout(timer);}
    }
    async startSelected(capability:string,timeoutMs=60000):Promise<WorkerEvent>{
        const state=this.selected;
        if(!state||state.attempted||state.stdinEnded||this.closed||this.failure||! /^[a-f0-9]{64}$/.test(capability))throw new Error('selected_start_refused');
        state.attempted=true;state.capability=capability;
        const d=state.descriptor,line='START2\t'+d.runId+'\t'+capability+'\t'+d.framePath+'\t'+d.frameSha256+'\t'+d.nonce+'\n';
        if(Buffer.byteLength(line)>512||! /^[\x00-\x7f]+$/.test(line))throw new Error('selected_start_refused');
        await this.selectedDeadline(this.selectedWrite(line),timeoutMs);
        state.delivered=true;
        if(this.failure)throw this.failure;
        const ready=await this.waitFor(()=>state.ready,timeoutMs,'ready2');
        if(this.failure||this.closed!==null||!state.consumed)throw new Error('selected_start_refused');
        return structuredClone(ready);
    }
    stopSelected(capability:string,timeoutMs=45000):Promise<WorkerEvent>{
        const state=this.selected;
        if(!state)return Promise.reject(new Error('selected_not_started'));
        if(state.stop)return state.stop;
        state.stop=Promise.resolve().then(async()=>{
            if(!state.attempted){
                if(!this.closed&&!state.stdinEnded){state.stdinEnded=true;await this.selectedDeadline(this.selectedWrite('',true),timeoutMs);}
                await this.selectedDeadline(this.originalClose(),timeoutMs);
                throw new Error('selected_cancelled_before_input');
            }
            if(capability!==state.capability)throw new Error('selected_control_refused');
            if(this.closed===null){
                this.lastStopRequestId=randomUUID();
                await this.selectedDeadline(this.selectedWrite('STOP2\t'+capability+'\t'+this.lastStopRequestId+'\t'+state.descriptor.nonce+'\n'),timeoutMs);
            }
            const result=await this.waitFor(()=>state.result,timeoutMs,'stop_result2');
            if(this.failure||this.lastStopRequestId===null||result.requestId!==this.lastStopRequestId
                ||result.phase!=='awaiting_process_exit'||result.complete!==false||result.journalComplete!==true
                ||result.poolComponent!=='closed'||result.contextCloseReturned!==true)throw new Error('selected_stop_incomplete');
            const closed=await this.selectedDeadline(this.originalClose(),timeoutMs);
            await this.selectedDeadline(this.settleSelectedWrites(),timeoutMs);
            if(this.failure||closed?.code!==0||closed.signal!==null)throw new Error('selected_stop_incomplete');
            return {event:'selected_process_closed',root:this.paths.root,runId:this.runId,version:2,
                requestId:this.lastStopRequestId,nonce:state.descriptor.nonce,complete:true,basis:'owned_process_exit',journalComplete:true};
        });
        return state.stop;
    }
    private readSelected(data:Buffer,stderr:boolean):void{
        const state=this.selected;if(!state||this.failure)return;
        try{
            for(let at=0;at<data.length;at+=4096){
                const text=(stderr?state.stderrDecoder:state.decoder).decode(data.subarray(at,at+4096),{stream:true});
                if(stderr)continue;
                for(const c of text){
                    if(c==='\n'){
                        if(!state.ordinary&&state.text.startsWith('TYPESER_CONTROL ')){
                            const line=state.text.replace(/\r$/,'');
                            this.acceptSelected(this.selectedJson(line.slice(16)));
                        }
                        state.text='';state.ordinary=false;
                    }else if(!state.ordinary){
                        state.text+=c;
                        if(state.text.length<=16&&!'TYPESER_CONTROL '.startsWith(state.text)){state.ordinary=true;state.text='';}
                        else if(state.text.length>16&&Buffer.byteLength(state.text)+1>8192)throw new Error();
                    }
                }
            }
        }catch{this.failure??=new Error('selected_protocol_refused');this.notify();}
    }
    private selectedJson(text:string):unknown{
        let at=0;
        const ws=()=>{while(at<text.length&&/[\x20\t\r\n]/.test(text[at]))at++;};
        const string=():string=>{
            const start=at;if(text[at++]!=='"')throw new Error();
            while(at<text.length){const c=text[at++];if(c==='"')return JSON.parse(text.slice(start,at)) as string;
                if(c==='\\'){if(text[at++]==='u')at+=4;}else if(c.charCodeAt(0)<32)throw new Error();}
            throw new Error();
        };
        const value=(depth:number):void=>{
            if(depth>3)throw new Error();ws();
            if(text[at]==='{'){at++;ws();const keys=new Set<string>();if(text[at]==='}'){at++;return;}
                while(true){ws();const key=string();if(keys.has(key))throw new Error();keys.add(key);ws();if(text[at++]!==':')throw new Error();
                    value(depth+1);ws();const c=text[at++];if(c==='}')return;if(c!==',')throw new Error();}}
            if(text[at]==='"'){string();return;}
            const m=/^(?:null|true|false|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(text.slice(at));
            if(!m)throw new Error();at+=m[0].length;
        };
        value(0);ws();if(at!==text.length)throw new Error();return JSON.parse(text);
    }
    private acceptSelected(value:unknown):void{
        const state=this.selected!,d=state.descriptor;
        if(!state.attempted||!value||typeof value!=='object'||Array.isArray(value))throw new Error();
        const x=value as WorkerEvent;
        const keys=(extra:string[])=>{
            const allowed=['event','version','root','runId','nonce',...extra];
            if(Object.keys(x).length!==allowed.length||Object.keys(x).some(k=>!allowed.includes(k)))throw new Error();
        };
        if(x.version!==2||x.root!==d.root||x.runId!==d.runId||x.nonce!==d.nonce)throw new Error();
        switch(x.event){
            case 'inputs_consumed2':
                keys(['requestId','startRequestId','frameSha256']);
                if(state.consumed||state.ready||x.requestId!==d.startRequestId||x.startRequestId!==d.startRequestId||x.frameSha256!==d.frameSha256)throw new Error();
                state.consumed=x;break;
            case 'ready2':
                keys(['requestId','startRequestId','pid','quickStartReady']);
                if(!state.consumed||state.ready||x.requestId!==d.startRequestId||x.startRequestId!==d.startRequestId
                    ||!Number.isSafeInteger(x.pid)||Number(x.pid)<1||x.quickStartReady!==false)throw new Error();
                state.ready=x;break;
            case 'admission_closed2':case 'admission_drained2':
                keys(['requestId','journalComplete']);
                if(x.requestId!==null&&x.requestId!==this.lastStopRequestId||x.journalComplete!==false)throw new Error();break;
            case 'control_refused2':
                keys(['reason']);if(x.reason!=='invalid_capability_or_command')throw new Error();
                this.failure??=new Error('selected_control_refused');break;
            case 'stop_result2':{
                keys(['requestId','complete','journalComplete','poolComponent','contextCloseReturned','phase',...(x.phase==='incomplete'?['reason']:[])]);
                if(state.result||x.requestId!==null&&x.requestId!==this.lastStopRequestId||x.complete!==false
                    ||typeof x.journalComplete!=='boolean'||typeof x.contextCloseReturned!=='boolean'
                    ||!['closed','unconfirmed'].includes(String(x.poolComponent)))throw new Error();
                if(x.phase==='awaiting_process_exit'){
                    if(x.requestId===null||!x.journalComplete||x.poolComponent!=='closed'||!x.contextCloseReturned)throw new Error();
                }else if(x.phase!=='incomplete'||typeof x.reason!=='string'||!['in_flight_timeout','admission_wait_interrupted','journal_drain_unavailable','source_close_failed','source_close_unconfirmed','host_close_failed','owner_output_failed','owner_channel_closed','owner_channel_failed','invalid_control','component_close_unconfirmed','startup_refused'].includes(x.reason))throw new Error();
                state.result=x;if(x.requestId===null)this.failure??=new Error('selected_start_refused');break;
            }
            default:throw new Error();
        }
        this.notify();
    }

    private async startForegroundExit(logDirectory: string): Promise<void> {
        if (!this.foreground || this.foreground.mode !== 'foreground-exit' || this.job.protocol !== 'exit' || this.job.diagnostic !== undefined || this.job.postgres !== undefined) throw new Error('foreground_exit_only');
        this.foreground.beforeSpawn();
        if (this.originalClosePromise) throw new Error('foreground_worker_already_started');
        const completion = Promise.withResolvers<{code: number | null; signal: NodeJS.Signals | null} | null>();
        this.originalClosePromise = completion.promise;
        if (this.foreground.captureOutput) this.captured = {stdout:[],stderr:[],bytes:0};
        const failed = (code: string) => {this.failure ??= new Error(code);this.notify();};
        try {
            physicalToolFile(this.job.executable); this.paths.physical(this.job.cwd);
            for (const suffix of ['stdout','stderr']) this.descriptors.push(openSync(this.paths.file(logDirectory + '/' + this.job.label + '.' + suffix + '.log'),'wx',0o600));
            this.foreground.beforeSpawn();
            const child = spawn(this.job.executable,this.job.args,{cwd:this.job.cwd,env:this.job.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
            this.child = child;
            const consume = (index: number, data: Buffer) => {
                let accepted = data;
                if (this.captured) {
                    const remaining = 65536-this.captured.bytes;
                    const count = Math.min(remaining,data.length);
                    // Copy only the admitted prefix; a retained slice must not keep an oversized chunk alive.
                    accepted = Buffer.from(data.subarray(0,count));
                    this.captured.bytes += count;
                    if (count) (index === 0 ? this.captured.stdout : this.captured.stderr).push(accepted);
                    if (data.length > remaining) failed('tool_probe_output_invalid');
                }
                try {
                    let offset = 0;
                    while (offset < accepted.length) {
                        const written = writeSync(this.descriptors[index],accepted,offset,accepted.length-offset);
                        if (written < 1) throw new Error('short_log_write');
                        offset += written;
                    }
                } catch {failed('foreground_log_failed');}
            };
            child.stdout!.on('data',(data: Buffer) => consume(0,data));
            child.stderr!.on('data',(data: Buffer) => consume(1,data));
            child.stdout!.on('error',() => failed('foreground_pipe_failed'));
            child.stderr!.on('error',() => failed('foreground_pipe_failed'));
            child.stdin!.on('error',() => failed('foreground_pipe_failed'));
            child.once('error',() => failed('owned_process_start_failed'));
            child.once('close',(code,signal) => {
                this.closed = {code,signal};
                for (const fd of this.descriptors) try {closeSync(fd);} catch {this.failure ??= new Error('foreground_log_failed');}
                this.descriptors=[];completion.resolve(this.closed);this.notify();
            });
            // Finite build/probe commands have no interactive input protocol.
            child.stdin!.end();
            await new Promise<void>((resolve,reject) => {
                if (child.pid) resolve();
                else {child.once('spawn',resolve);child.once('error',() => reject(new Error('owned_process_start_failed')));}
            });
            this.spawnedPid = child.pid!;
            if (this.failure) throw this.failure;
        } catch (error) {
            this.failure ??= error instanceof Error ? error : new Error('foreground_worker_start_failed');
            if (!this.child) {
                for (const fd of this.descriptors) try {closeSync(fd);} catch {this.failure ??= new Error('foreground_log_failed');}
                this.descriptors=[];completion.resolve(null);
            }
            throw error;
        }
    }
    /** A failed waiter does not release the original child or its pipes. */
    async originalClose(): Promise<{code: number | null; signal: NodeJS.Signals | null} | null> {
        if (!this.foreground) throw new Error('foreground_worker_required');
        return this.originalClosePromise ? this.originalClosePromise : null;
    }
    assertForegroundHealthy(): void {
        if (!this.foreground) throw new Error('foreground_worker_required');
        if (this.failure) throw this.failure;
        if (this.closed && (this.closed.code !== 0 || this.closed.signal !== null)) throw new Error('foreground_child_exit_failed');
    }
    foregroundOutput(): {stdout: string; stderr: string} {
        this.assertForegroundHealthy();
        if (!this.captured || !this.closed) throw new Error('foreground_output_unconfirmed');
        return {stdout:Buffer.concat(this.captured.stdout).toString('utf8'),stderr:Buffer.concat(this.captured.stderr).toString('utf8')};
    }

    private failDoctor(code: string): void {
        this.failure ??= new Error(code);
        if (this.doctor) {this.doctor.result=null;this.doctor.text='';}
        this.cancelDoctorInput(false);this.notify();
    }
    /** EOF is the only operation on this original child's input; it grants no PID authority. */
    cancelDoctorInput(cancelled = true): void {
        if (this.foreground?.mode !== 'foreground-doctor') return;
        if (cancelled) {this.doctorCancelled=true;this.failure ??= new Error('doctor_cancelled');}
        if (this.child?.stdin && !this.doctorEofAttempted) {
            this.doctorEofAttempted=true;
            try {this.child.stdin.end();} catch {this.failure ??= new Error('doctor_delivery_unconfirmed');}
        }
        this.notify();
    }
    private async startForegroundDoctor(logDirectory: string): Promise<void> {
        if (this.foreground?.mode!=='foreground-doctor' || this.job.protocol!=='doctor') throw new Error('foreground_doctor_only');
        this.foreground.beforeSpawn();
        if(this.originalClosePromise)throw new Error('foreground_worker_already_started');
        const completion=Promise.withResolvers<{code: number | null;signal: NodeJS.Signals | null} | null>();
        this.originalClosePromise=completion.promise;
        try {
            const d=this.job.doctor;
            if(!d || d.root!==this.paths.root || d.runId!==this.runId)throw new Error('doctor_descriptor_invalid');
            for(const key of ['runId','requestId','buildRunId'] as const)
                if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(d[key]))throw new Error('doctor_descriptor_invalid');
            for(const key of ['runScopeId','scopeId','registrySha256','frameSha256','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256'] as const)
                if(!/^[a-f0-9]{64}$/.test(d[key]))throw new Error('doctor_descriptor_invalid');
            if(d.buildRunId===d.runId || d.framePath!=='.local/launcher/runs/'+d.runId+'/selected-doctor-'+d.requestId+'.json'
                || !/^[a-f0-9]{32}$/.test(d.nonce) || !['localhost','127.0.0.1','::1'].includes(d.endpoint.host)
                || !Number.isSafeInteger(d.endpoint.port) || d.endpoint.port<1 || d.endpoint.port>65535
                || !/^[a-z_][a-z0-9_]{0,62}$/.test(d.endpoint.name))throw new Error('doctor_descriptor_invalid');
            physicalToolFile(this.job.executable);this.paths.physical(this.job.cwd);
            this.doctor={descriptor:structuredClone(d),decoder:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),
                text:'',bytes:0,stderrBytes:0,result:null,stdoutEof:false,stderrEof:false,finalized:false};
            for(const suffix of ['stdout','stderr'])this.descriptors.push(openSync(this.paths.file(logDirectory+'/'+this.job.label+'.'+suffix+'.log'),'wx',0o600));
            this.foreground.beforeSpawn();
            if(this.doctorCancelled)throw new Error('doctor_cancelled');
            const child=spawn(this.job.executable,this.job.args,{cwd:this.job.cwd,env:this.job.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
            this.child=child;
            child.stdout!.on('data',(data: Buffer)=>this.readDoctor(data,false));
            child.stderr!.on('data',(data: Buffer)=>this.readDoctor(data,true));
            child.stdout!.once('end',()=>{this.doctor!.stdoutEof=true;});
            child.stderr!.once('end',()=>{this.doctor!.stderrEof=true;});
            for(const pipe of [child.stdout!,child.stderr!,child.stdin!])pipe.on('error',()=>this.failDoctor('doctor_pipe_failed'));
            child.once('error',()=>this.failDoctor('owned_process_start_failed'));
            child.once('close',(code,signal)=>{
                this.closed={code,signal};this.finishDoctor();
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure ??= new Error('doctor_log_failed');}
                this.descriptors=[];completion.resolve(this.closed);this.notify();
            });
            await new Promise<void>((resolve,reject)=>{
                if(child.pid)resolve();else{child.once('spawn',resolve);child.once('error',()=>reject(new Error('owned_process_start_failed')));}
            });
            this.spawnedPid=child.pid!;
            if(this.failure)throw this.failure;
        } catch(error) {
            this.failure ??= new Error(error instanceof Error && ['doctor_descriptor_invalid','doctor_cancelled'].includes(error.message)?error.message:'doctor_start_failed');
            this.cancelDoctorInput(false);
            if(!this.child){
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure ??= new Error('doctor_log_failed');}
                this.descriptors=[];completion.resolve(null);
            }
            throw this.failure;
        }
    }
    private readDoctor(data: Buffer,stderr: boolean): void {
        const d=this.doctor;
        // Even after refusal, handlers keep draining the original pipes without retention or disk growth.
        if(this.failure)return;
        if(!d || !this.doctorSent || d.finalized || (stderr?d.stderrEof:d.stdoutEof)){this.failDoctor('doctor_protocol_refused');return;}
        if(stderr){
            d.stderrBytes=Math.min(8193,d.stderrBytes+data.length);
            if(data.length)this.failDoctor('doctor_protocol_refused');
            return;
        }
        if(data.length>8192-d.bytes){this.failDoctor('doctor_output_limit');return;}
        d.bytes+=data.length;
        try{
            if(d.result && data.length)throw new Error();
            d.text+=d.decoder.decode(data,{stream:true});
            const end=d.text.indexOf('\n');if(end<0)return;
            if(end!==d.text.length-1 || !d.text.startsWith('TYPESER_CONTROL '))throw new Error();
            d.result=this.parseDoctor(d.text.slice(16,end));d.text='';
        }catch{this.failDoctor('doctor_protocol_refused');}
    }
    private parseDoctor(text: string): DoctorResult {
        // JSON.parse does not detect duplicate object keys. Validate the complete finite grammar first.
        let cursor=0;
        const whitespace=()=>{while (/[\x20\t\r\n]/.test(text[cursor] ?? '') && cursor<text.length) cursor++;};
        const string=(): string=>{
            const start=cursor;
            if(text[cursor++]!=='"')throw new Error();
            while(cursor<text.length) {
                const c=text[cursor++];
                if(c==='"')return JSON.parse(text.slice(start,cursor)) as string;
                if(c==='\\') { if(text[cursor++]==='u')cursor+=4; }
                else if(c.charCodeAt(0)<32)throw new Error();
            }
            throw new Error();
        };
        const value=(depth: number): void=>{
            if(depth>4)throw new Error();whitespace();
            if(text[cursor]==='{') {
                cursor++;whitespace();const keys=new Set<string>();
                if(text[cursor]==='}') {cursor++;return;}
                while(true) {
                    whitespace();const key=string();if(keys.has(key))throw new Error();keys.add(key);
                    whitespace();if(text[cursor++]!==':')throw new Error();value(depth+1);whitespace();
                    const c=text[cursor++];if(c==='}')return;if(c!==',')throw new Error();
                }
            }
            if(text[cursor]==='"') {string();return;}
            const match=/^(?:null|true|false|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(text.slice(cursor));
            if(!match)throw new Error();cursor+=match[0].length;
        };
        value(0);whitespace();if(cursor!==text.length)throw new Error();
        const input: unknown=JSON.parse(text);
        const fields=(x: unknown,keys: string[]): Record<string,unknown>=>{
            if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||!Object.keys(x).every(key=>keys.includes(key)))throw new Error();
            return x as Record<string,unknown>;
        };
        const x=fields(input,['event','version','root','runId','requestId','runScopeId','scopeId','registrySha256','frameSha256','nonce',
            'buildRunId','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256','endpoint','status','code','phase',
            'message','nextAction','sqlState','target','diagnosticReadOnly','fullRegistrationSnapshotChecked','fullDdlSemanticsAttested','quickStartReady','cleanup']);
        const d=this.doctor!.descriptor;
        for(const key of ['root','runId','requestId','runScopeId','scopeId','registrySha256','frameSha256','nonce','buildRunId',
            'receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256'] as const)if(x[key]!==d[key])throw new Error();
        const endpoint=fields(x.endpoint,['host','port','name']);
        if(endpoint.host!==d.endpoint.host||endpoint.port!==d.endpoint.port||endpoint.name!==d.endpoint.name
            ||x.event!=='doctor_result1'||x.version!==1||x.fullDdlSemanticsAttested!==false||x.quickStartReady!==false)throw new Error();
        const messages: Record<string,string>={
            core_snapshot_observed:'Connection and core metadata checks completed; runtime readiness is not verified.',
            doctor_check_required:'The database doctor requires exactly the check action.',
            build_inputs_changed:'Build inputs changed during the check; review the sources and build explicitly.',
            doctor_result_refused:'The database doctor did not produce a valid check result.',
            observation_limit_exceeded:'Read-only observation exceeds supported limits; explicit capacity review is required.',
            settings_required:'Prepare valid local settings with the settings action.',
            database_selection_required:'Select the existing local database.',
            database_target_mismatch:'The selected database differs from local settings or the connected target.',
            jdbc_url_unsupported:'This local JDBC URL form or its options are not supported.',
            database_authentication_failed:'Database authentication failed; review local settings.',
            database_missing:'The selected database does not exist; select an existing database or create it separately before checking again.',
            database_connection_failed:'Could not connect to the selected local PostgreSQL endpoint; review its availability and local settings.',
            database_permission_required:'The configured database user lacks a required diagnostic permission; review existing access explicitly.',
            infrastructure_missing:'Selected infrastructure is missing; bootstrap is a separate explicit action.',
            selected_bootstrap_required:'Selected infrastructure is missing; bootstrap is a separate explicit action.',
            infrastructure_partial:'Existing infrastructure differs; explicit reconciliation is required.',
            infrastructure_incompatible:'Existing infrastructure differs; explicit reconciliation is required.',
            registrations_mismatch:'Existing infrastructure differs; explicit reconciliation is required.',
            runtime_role_required:'The required pre-existing r1_runtime role is missing; review this prerequisite explicitly.',
            runtime_role_unsafe:'The pre-existing r1_runtime role has unsupported privileges; review its attributes explicitly.',
            runtime_set_permission_required:'The configured database user cannot SET the pre-existing r1_runtime role; review existing membership explicitly.',
            postgresql_18_required:'The selected target must be writable primary PostgreSQL 18 or newer.',
            primary_required:'The selected target must be writable primary PostgreSQL 18 or newer.',
            writable_target_required:'The selected target must be writable primary PostgreSQL 18 or newer.',
            diagnostic_read_only_required:'Read-only diagnostic protection could not be confirmed.',
            cleanup_unconfirmed:'Connection cleanup could not be confirmed.',
            settings_changed:'Local inputs changed during the check; review the selected action.',
            scope_changed:'Local inputs changed during the check; review the selected action.'
        };
        const generic=['check_failed','check_timeout','query_timeout','database_query_failed','database_identity_unavailable','connection_unavailable','fresh_connection_required'];
        if(typeof x.code!=='string'||(!Object.hasOwn(messages,x.code)&&!generic.includes(x.code)))throw new Error();
        if(x.message!==(Object.hasOwn(messages,x.code)?messages[x.code]:'The selected database check could not complete.'))throw new Error();
        const observed=x.status==='observed';
        const next=['settings_required','jdbc_url_unsupported','database_target_mismatch','database_authentication_failed'].includes(x.code)?'settings':
            x.code==='build_inputs_changed'?'build':['infrastructure_missing','selected_bootstrap_required'].includes(x.code)?'bootstrap':
            ['database_missing','cleanup_unconfirmed','infrastructure_partial','infrastructure_incompatible','registrations_mismatch','observation_limit_exceeded'].includes(x.code)?null:observed?null:'check';
        if(x.nextAction!==next||!['action','sources','settings','target','scope','connect','read_only','identity','role','infrastructure','registrations','schemas','identity_recheck','observation','complete','completion','cleanup'].includes(String(x.phase))
            ||x.sqlState!==null&&(typeof x.sqlState!=='string'||!['08001','08006','28P01','42501','57014','42P01','25006','3D000'].includes(x.sqlState)))throw new Error();
        if(x.code==='database_missing'&&(x.phase!=='connect'||x.sqlState!=='3D000'))throw new Error();
        if(x.code==='cleanup_unconfirmed'&&(x.phase!=='cleanup'||x.sqlState!==null))throw new Error();
        if(observed){
            const target=fields(x.target,['database','databaseOid','systemIdentifier']);
            if(x.code!=='core_snapshot_observed'||x.phase!=='complete'||x.sqlState!==null||x.cleanup!=='confirmed'
                ||x.diagnosticReadOnly!==true||x.fullRegistrationSnapshotChecked!==true||target.database!==d.endpoint.name
                ||typeof target.databaseOid!=='string'||!/^[1-9][0-9]{0,19}$/.test(target.databaseOid)
                ||typeof target.systemIdentifier!=='string'||!/^[1-9][0-9]{0,19}$/.test(target.systemIdentifier))throw new Error();
        }else if(x.status!=='blocked'||x.code==='core_snapshot_observed'||x.target!==null||x.diagnosticReadOnly!==false
            ||x.fullRegistrationSnapshotChecked!==false||x.cleanup!==(x.code==='cleanup_unconfirmed'?'unconfirmed':'confirmed'))throw new Error();
        return structuredClone(input) as DoctorResult;
    }
    private finishDoctor(): void {
        const d=this.doctor;
        try{
            if(!d||d.finalized||this.failure||!d.stdoutEof||!d.stderrEof||d.decoder.decode()!==''||d.text!==''||!d.result
                ||this.closed?.code!==0||this.closed.signal!==null)throw new Error();
            d.finalized=true;
        }catch{this.failDoctor(this.failure?'doctor_protocol_refused':'doctor_completion_unconfirmed');}
        if(!this.failure)try{
            let offset=0;const bytes=Buffer.from(JSON.stringify(d!.result)+'\n','utf8');
            while(offset<bytes.length){const count=writeSync(this.descriptors[0],bytes,offset,bytes.length-offset);if(count<1)throw new Error();offset+=count;}
        }catch{this.failDoctor('doctor_log_failed');}
        if(this.failure)try{writeSync(this.descriptors[1],'doctor_incomplete\n');}catch{this.failure ??= new Error('doctor_log_failed');}
    }
    async checkDoctor(timeoutMs=65000): Promise<DoctorResult> {
        const d=this.doctor;
        if(!d||this.foreground?.mode!=='foreground-doctor'||this.doctorCancelled||this.doctorSent||this.failure||this.closed||!this.child)
            throw new Error('doctor_not_started');
        const line='DOCTOR1\t'+this.runId+'\t'+d.descriptor.requestId+'\t'+d.descriptor.framePath+'\t'+d.descriptor.frameSha256+'\t'+d.descriptor.nonce+'\n';
        if(Buffer.byteLength(line,'ascii')>512||!/^[\x00-\x7f]+$/.test(line)){this.failDoctor('doctor_delivery_unconfirmed');throw this.failure;}
        this.doctorSent=true;this.doctorEofAttempted=true;
        try{this.child.stdin!.end(line);}catch{this.failDoctor('doctor_delivery_unconfirmed');throw this.failure;}
        return new Promise((resolve,reject)=>{
            const finish=(error?: Error,result?: DoctorResult)=>{clearTimeout(timer);this.waiters.delete(wake);error?reject(error):resolve(structuredClone(result!));};
            const wake=()=>{
                if(this.failure){finish(this.failure);return;}
                if(this.closed){if(d.finalized&&d.result)finish(undefined,d.result);else finish(new Error('doctor_completion_unconfirmed'));}
            };
            const timer=setTimeout(()=>{this.failDoctor('doctor_timeout');},timeoutMs);
            this.waiters.add(wake);wake();
        });
    }

    private failBootstrap(code: string): void {
        this.failure ??= new Error(code);
        if (this.bootstrap) {this.bootstrap.result=null;this.bootstrap.text='';}
        this.cancelBootstrapInput(false);this.notify();
    }
    /** EOF is the only operation on this original child's input; it grants no PID authority. */
    cancelBootstrapInput(cancelled = true): void {
        if (this.foreground?.mode !== 'foreground-bootstrap') return;
        if (cancelled) {this.bootstrapCancelled=true;if(!this.bootstrapSent)this.failure ??= new Error('bootstrap_cancelled');}
        if (this.child?.stdin && !this.bootstrapEofAttempted) {
            this.bootstrapEofAttempted=true;
            try {this.child.stdin.end();} catch {this.failure ??= new Error('bootstrap_delivery_unconfirmed');}
        }
        this.notify();
    }
    private async startForegroundBootstrap(logDirectory: string): Promise<void> {
        if (this.foreground?.mode!=='foreground-bootstrap' || this.job.protocol!=='bootstrap') throw new Error('foreground_bootstrap_only');
        this.foreground.beforeSpawn();
        if(this.originalClosePromise)throw new Error('foreground_worker_already_started');
        const completion=Promise.withResolvers<{code: number | null;signal: NodeJS.Signals | null} | null>();
        this.originalClosePromise=completion.promise;
        try {
            const d=this.job.bootstrap;
            if(!d || d.root!==this.paths.root || d.runId!==this.runId)throw new Error('bootstrap_descriptor_invalid');
            for(const key of ['runId','requestId','buildRunId'] as const)
                if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(d[key]))throw new Error('bootstrap_descriptor_invalid');
            for(const key of ['runScopeId','scopeId','registrySha256','frameSha256','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256'] as const)
                if(!/^[a-f0-9]{64}$/.test(d[key]))throw new Error('bootstrap_descriptor_invalid');
            if(d.buildRunId===d.runId || d.framePath!=='.local/launcher/runs/'+d.runId+'/selected-bootstrap-'+d.requestId+'.json'
                || !/^[a-f0-9]{32}$/.test(d.nonce) || !['localhost','127.0.0.1','::1'].includes(d.endpoint.host)
                || !Number.isSafeInteger(d.endpoint.port) || d.endpoint.port<1 || d.endpoint.port>65535
                || !/^[a-z_][a-z0-9_]{0,62}$/.test(d.endpoint.name))throw new Error('bootstrap_descriptor_invalid');
            physicalToolFile(this.job.executable);this.paths.physical(this.job.cwd);
            this.bootstrap={descriptor:structuredClone(d),decoder:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),
                text:'',bytes:0,stderrBytes:0,result:null,stdoutEof:false,stderrEof:false,finalized:false};
            for(const suffix of ['stdout','stderr'])this.descriptors.push(openSync(this.paths.file(logDirectory+'/'+this.job.label+'.'+suffix+'.log'),'wx',0o600));
            this.foreground.beforeSpawn();
            if(this.bootstrapCancelled)throw new Error('bootstrap_cancelled');
            const child=spawn(this.job.executable,this.job.args,{cwd:this.job.cwd,env:this.job.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
            this.child=child;
            child.stdout!.on('data',(data: Buffer)=>this.readBootstrap(data,false));
            child.stderr!.on('data',(data: Buffer)=>this.readBootstrap(data,true));
            child.stdout!.once('end',()=>{this.bootstrap!.stdoutEof=true;});
            child.stderr!.once('end',()=>{this.bootstrap!.stderrEof=true;});
            for(const pipe of [child.stdout!,child.stderr!,child.stdin!])pipe.on('error',()=>this.failBootstrap('bootstrap_pipe_failed'));
            child.once('error',()=>this.failBootstrap('owned_process_start_failed'));
            child.once('close',(code,signal)=>{
                this.closed={code,signal};this.finishBootstrap();
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure ??= new Error('bootstrap_log_failed');}
                this.descriptors=[];completion.resolve(this.closed);this.notify();
            });
            await new Promise<void>((resolve,reject)=>{
                if(child.pid)resolve();else{child.once('spawn',resolve);child.once('error',()=>reject(new Error('owned_process_start_failed')));}
            });
            this.spawnedPid=child.pid!;
            if(this.failure)throw this.failure;
        } catch(error) {
            this.failure ??= new Error(error instanceof Error && ['bootstrap_descriptor_invalid','bootstrap_cancelled'].includes(error.message)?error.message:'bootstrap_start_failed');
            this.cancelBootstrapInput(false);
            if(!this.child){
                for(const fd of this.descriptors)try{closeSync(fd);}catch{this.failure ??= new Error('bootstrap_log_failed');}
                this.descriptors=[];completion.resolve(null);
            }
            throw this.failure;
        }
    }
    private readBootstrap(data: Buffer,stderr: boolean): void {
        const d=this.bootstrap;
        // Even after refusal, handlers keep draining the original pipes without retention or disk growth.
        if(this.failure)return;
        if(!d || d.finalized || (stderr?d.stderrEof:d.stdoutEof)){this.failBootstrap('bootstrap_protocol_refused');return;}
        if(stderr){
            d.stderrBytes=Math.min(65537,d.stderrBytes+data.length);
            if(d.stderrBytes>65536)this.failBootstrap('bootstrap_output_limit');
            return;
        }
        if(!this.bootstrapSent){this.failBootstrap('bootstrap_protocol_refused');return;}
        if(data.length>8192-d.bytes){this.failBootstrap('bootstrap_output_limit');return;}
        d.bytes+=data.length;
        try{
            if(d.result && data.length)throw new Error();
            d.text+=d.decoder.decode(data,{stream:true});
            const end=d.text.indexOf('\n');if(end<0)return;
            if(end!==d.text.length-1 || !d.text.startsWith('TYPESER_CONTROL '))throw new Error();
            d.result=this.parseBootstrap(d.text.slice(16,end));d.text='';
        }catch{this.failBootstrap('bootstrap_protocol_refused');}
    }
    private parseBootstrap(text: string): BootstrapResult {
        // JSON.parse does not detect duplicate object keys. Validate the complete finite grammar first.
        let cursor=0;
        const whitespace=()=>{while (/[\x20\t\r\n]/.test(text[cursor] ?? '') && cursor<text.length) cursor++;};
        const string=(): string=>{
            const start=cursor;
            if(text[cursor++]!=='"')throw new Error();
            while(cursor<text.length) {
                const c=text[cursor++];
                if(c==='"')return JSON.parse(text.slice(start,cursor)) as string;
                if(c==='\\') { if(text[cursor++]==='u')cursor+=4; }
                else if(c.charCodeAt(0)<32)throw new Error();
            }
            throw new Error();
        };
        const value=(depth: number): void=>{
            if(depth>4)throw new Error();whitespace();
            if(text[cursor]==='{') {
                cursor++;whitespace();const keys=new Set<string>();
                if(text[cursor]==='}') {cursor++;return;}
                while(true) {
                    whitespace();const key=string();if(keys.has(key))throw new Error();keys.add(key);
                    whitespace();if(text[cursor++]!==':')throw new Error();value(depth+1);whitespace();
                    const c=text[cursor++];if(c==='}')return;if(c!==',')throw new Error();
                }
            }
            if(text[cursor]==='[') {
                cursor++;whitespace();if(text[cursor]===']'){cursor++;return;}
                while(true){value(depth+1);whitespace();const c=text[cursor++];if(c===']')return;if(c!==',')throw new Error();}
            }
            if(text[cursor]==='"') {string();return;}
            const match=/^(?:null|true|false|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(text.slice(cursor));
            if(!match)throw new Error();cursor+=match[0].length;
        };
        value(0);whitespace();if(cursor!==text.length)throw new Error();
        const input: unknown=JSON.parse(text);
        const fields=(x: unknown,keys: string[]): Record<string,unknown>=>{
            if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||!Object.keys(x).every(key=>keys.includes(key)))throw new Error();
            return x as Record<string,unknown>;
        };
        const x=fields(input,['event','version','root','runId','requestId','runScopeId','scopeId','registrySha256','frameSha256','nonce',
            'buildRunId','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256','endpoint','target',
            'status','code','phase','message','confirmedStages','cleanup','runtimeStarted','quickStartReady']);
        const d=this.bootstrap!.descriptor;
        for(const key of ['root','runId','requestId','runScopeId','scopeId','registrySha256','frameSha256','nonce','buildRunId',
            'receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256'] as const)if(x[key]!==d[key])throw new Error();
        const endpoint=fields(x.endpoint,['host','port','name']);
        if(endpoint.host!==d.endpoint.host||endpoint.port!==d.endpoint.port||endpoint.name!==d.endpoint.name
            ||x.event!=='bootstrap_result1'||x.version!==1||x.runtimeStarted!==false||x.quickStartReady!==false)throw new Error();
        const codes=['bootstrap_completed','bootstrap_action_required','bootstrap_inputs_changed','settings_changed','settings_required',
            'bootstrap_observation_refused','bootstrap_schema_unregistered','bootstrap_state_incompatible','bootstrap_stage_unconfirmed','bootstrap_result_unconfirmed',
            'jdbc_url_unsupported','database_identity_unavailable','selected_bootstrap_required',
            'schema_changed','cleanup_unconfirmed','scope_changed','connection_unavailable','fresh_connection_required','postgresql_18_required','primary_required',
            'writable_target_required','diagnostic_read_only_required','database_target_mismatch','registrations_mismatch','infrastructure_partial','infrastructure_incompatible',
            'observation_limit_exceeded','runtime_shape_incompatible','runtime_contract_missing','runtime_contract_incompatible','runtime_compatibility_unknown',
            'unpublished_dba1_required','runtime_role_required','runtime_role_unsafe','runtime_set_permission_required','query_timeout','database_authentication_failed',
            'database_permission_required','database_missing','database_connection_failed','database_query_failed','check_timeout'];
        if(typeof x.code!=='string'||!codes.includes(x.code)||!['inputs','settings','observation','app','registrations','schemas','verification','complete'].includes(String(x.phase)))throw new Error();
        const message=x.code==='bootstrap_completed'?'Selected bootstrap completed; runtime readiness is not verified.':
            x.code==='cleanup_unconfirmed'?'Bootstrap cleanup could not be confirmed; continuation stopped without automatic retry.':
            x.code==='schema_changed'?'An observation-missing schema appeared before creation; continuation stopped without adoption or retry.':
            'The selected bootstrap stage was not confirmed; continuation stopped without automatic retry.';
        if(x.message!==message||x.cleanup!==(x.code==='cleanup_unconfirmed'?'unconfirmed':'confirmed'))throw new Error();
        if(!Array.isArray(x.confirmedStages)||x.confirmedStages.length>3)throw new Error();
        const stages=[['app_created','app_existing'],['registrations_completed','registrations_existing'],['schemas_completed','schemas_existing']];
        for(let i=0;i<x.confirmedStages.length;i++)if(!stages[i].includes(x.confirmedStages[i]))throw new Error();
        if(x.target!==null){
            const target=fields(x.target,['database','databaseOid','systemIdentifier']);
            if(target.database!==d.endpoint.name||typeof target.databaseOid!=='string'||!/^[1-9][0-9]{0,19}$/.test(target.databaseOid)
                ||typeof target.systemIdentifier!=='string'||!/^[1-9][0-9]{0,19}$/.test(target.systemIdentifier))throw new Error();
        }
        if(x.status==='ok'){
            if(x.code!=='bootstrap_completed'||x.phase!=='complete'||x.target===null||x.confirmedStages.length!==3)throw new Error();
        }else if(x.status!=='not_ok'||x.code==='bootstrap_completed'||x.phase==='complete')throw new Error();
        if(['inputs','settings','observation'].includes(String(x.phase))&&x.confirmedStages.length!==0
            ||x.phase==='app'&&x.confirmedStages.length>1
            ||x.phase==='registrations'&&![1,2].includes(x.confirmedStages.length)
            ||x.phase==='schemas'&&![2,3].includes(x.confirmedStages.length)
            ||x.phase==='verification'&&x.confirmedStages.length!==3)throw new Error();
        if(['inputs','settings','observation'].includes(String(x.phase))&&x.target!==null)throw new Error();
        if(['app','registrations','schemas','verification','complete'].includes(String(x.phase))&&x.target===null)throw new Error();
        return structuredClone(input) as BootstrapResult;
    }
    private finishBootstrap(): void {
        const d=this.bootstrap;
        try{
            if(!d||d.finalized||this.failure||!d.stdoutEof||!d.stderrEof||d.decoder.decode()!==''||d.text!==''||!d.result
                ||this.closed?.code!==0||this.closed.signal!==null)throw new Error();
            d.finalized=true;
        }catch{this.failBootstrap(this.failure?'bootstrap_protocol_refused':'bootstrap_completion_unconfirmed');}
        if(!this.failure)try{
            let offset=0;const bytes=Buffer.from(JSON.stringify(d!.result)+'\n','utf8');
            while(offset<bytes.length){const count=writeSync(this.descriptors[0],bytes,offset,bytes.length-offset);if(count<1)throw new Error();offset+=count;}
        }catch{this.failBootstrap('bootstrap_log_failed');}
        if(this.failure)try{writeSync(this.descriptors[1],'bootstrap_incomplete\n');}catch{this.failure ??= new Error('bootstrap_log_failed');}
    }
    async checkBootstrap(timeoutMs=300000): Promise<BootstrapResult> {
        const d=this.bootstrap;
        if(!d||this.foreground?.mode!=='foreground-bootstrap'||this.bootstrapCancelled||this.bootstrapSent||this.failure||this.closed||!this.child)
            throw new Error('bootstrap_not_started');
        const line='BOOTSTRAP1\t'+this.runId+'\t'+d.descriptor.requestId+'\t'+d.descriptor.framePath+'\t'+d.descriptor.frameSha256+'\t'+d.descriptor.nonce+'\n';
        if(Buffer.byteLength(line,'ascii')>512||!/^[\x00-\x7f]+$/.test(line)){this.failBootstrap('bootstrap_delivery_unconfirmed');throw this.failure;}
        this.bootstrapSent=true;this.bootstrapEofAttempted=true;
        try{this.child.stdin!.end(line);}catch{this.failBootstrap('bootstrap_delivery_unconfirmed');throw this.failure;}
        return new Promise((resolve,reject)=>{
            const finish=(error?: Error,result?: BootstrapResult)=>{clearTimeout(timer);this.waiters.delete(wake);error?reject(error):resolve(structuredClone(result!));};
            const wake=()=>{
                if(this.failure){finish(this.failure);return;}
                if(this.closed){if(d.finalized&&d.result)finish(undefined,d.result);else finish(new Error('bootstrap_completion_unconfirmed'));}
            };
            const timer=setTimeout(()=>{this.failBootstrap('bootstrap_timeout');},timeoutMs);
            this.waiters.add(wake);wake();
        });
    }

    private refuseDiagnostic(): void {
        this.failure = new Error('diagnostic_protocol_refused');
        if (this.diagnostic) { this.diagnostic.result=null; this.diagnostic.text=''; }
        this.notify();
    }
    private readDiagnostic(data: Buffer, stderr: boolean): void {
        const d=this.diagnostic;
        if (!d || this.failure || d.finalized || !this.diagnosticSent) { this.refuseDiagnostic(); return; }
        try {
            if (stderr) {
                d.stderrBytes+=data.length;
                if (d.stderrBytes>8192) throw new Error();
                d.stderrDecoder.decode(data,{stream:true});
                if (data.length) this.refuseDiagnostic();
                return;
            }
            d.bytes+=data.length;
            if (d.bytes>8192 || d.result !== null && data.length!==0) throw new Error();
            d.text+=d.decoder.decode(data,{stream:true});
            const end=d.text.indexOf('\n');
            if (end<0) return;
            if (end!==d.text.length-1 || !d.text.startsWith('TYPESER_CONTROL ')) throw new Error();
            d.result=this.parseDiagnostic(d.text.slice(16,end));
            d.text='';
        } catch { this.refuseDiagnostic(); }
    }
    private parseDiagnostic(text: string): TargetProbeResult {
        // JSON.parse does not detect duplicate object keys. Validate the complete finite grammar first.
        let cursor=0;
        const whitespace=()=>{while (/[\x20\t\r\n]/.test(text[cursor] ?? '') && cursor<text.length) cursor++;};
        const string=(): string=>{
            const start=cursor;
            if(text[cursor++]!=='"')throw new Error();
            while(cursor<text.length) {
                const c=text[cursor++];
                if(c==='"')return JSON.parse(text.slice(start,cursor)) as string;
                if(c==='\\') { if(text[cursor++]==='u')cursor+=4; }
                else if(c.charCodeAt(0)<32)throw new Error();
            }
            throw new Error();
        };
        const value=(depth: number): void=>{
            if(depth>4)throw new Error();whitespace();
            if(text[cursor]==='{') {
                cursor++;whitespace();const keys=new Set<string>();
                if(text[cursor]==='}') {cursor++;return;}
                while(true) {
                    whitespace();const key=string();if(keys.has(key))throw new Error();keys.add(key);
                    whitespace();if(text[cursor++]!==':')throw new Error();value(depth+1);whitespace();
                    const c=text[cursor++];if(c==='}')return;if(c!==',')throw new Error();
                }
            }
            if(text[cursor]==='"') {string();return;}
            const match=/^(?:null|true|false|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(text.slice(cursor));
            if(!match)throw new Error();cursor+=match[0].length;
        };
        value(0);whitespace();if(cursor!==text.length)throw new Error();
        const input: unknown=JSON.parse(text);
        const fields=(x: unknown,keys: string[]): Record<string,unknown>=>{
            if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length
                ||!Object.keys(x).every(k=>keys.includes(k)))throw new Error();return x as Record<string,unknown>;
        };
        const x=fields(input,['event','version','root','runId','startRequestId','probeRequestId','runScopeId','scopeId','registrySha256',
            'frameSha256','nonce','buildRunId','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','status','code','settingsSha256',
            'endpoint','target','diagnosticReadOnly','compatibilityObserved','cleanup','quickStartReady']);
        const d=this.diagnostic!.descriptor;
        for(const key of ['root','runId','startRequestId','probeRequestId','runScopeId','scopeId','registrySha256','frameSha256','nonce',
            'buildRunId','receiptSha256','artifactSha256','providerIdentity','pinsetSha256','settingsSha256'] as const)if(x[key]!==d[key])throw new Error();
        if(x.event!=='target_result2'||x.version!==2||x.quickStartReady!==false)throw new Error();
        const endpoint=fields(x.endpoint,['host','port','name']);
        if(endpoint.host!==d.endpoint.host||endpoint.port!==d.endpoint.port||endpoint.name!==d.endpoint.name)throw new Error();
        if(x.status==='observed') {
            const target=fields(x.target,['database','databaseOid','systemIdentifier']);
            if(x.code!=='target_identity_observed'||x.diagnosticReadOnly!==true||x.compatibilityObserved!==true||x.cleanup!=='confirmed'
                ||target.database!==d.endpoint.name||typeof target.databaseOid!=='string'||! /^[1-9][0-9]{0,19}$/.test(target.databaseOid)
                ||typeof target.systemIdentifier!=='string'||! /^[1-9][0-9]{0,19}$/.test(target.systemIdentifier))throw new Error();
        } else if(x.status!=='blocked'||!['target_observation_refused','target_inputs_changed','cleanup_unconfirmed'].includes(String(x.code))
                ||x.target!==null||x.diagnosticReadOnly!==false||x.compatibilityObserved!==false
                ||x.cleanup!==(x.code==='cleanup_unconfirmed'?'unconfirmed':'confirmed'))throw new Error();
        return structuredClone(input) as TargetProbeResult;
    }
    private finishDiagnostic(): void {
        const d=this.diagnostic;
        try {
            if(!d || d.finalized || d.decoder.decode()!=='' || d.stderrDecoder.decode()!=='' || d.text!=='' || !d.result
                ||this.closed?.code!==0||this.closed.signal!==null)throw new Error();
            d.finalized=true;
            if(this.failure)throw new Error();
            this.events.push(d.result);
            writeSync(this.descriptors[0],JSON.stringify(d.result)+'\n');
        } catch {this.refuseDiagnostic();writeSync(this.descriptors[1],'diagnostic_protocol_refused\n');}
    }
    /** The parent owns this pipe even while OS identity is pending; EOF grants no process-control authority. */
    cancelDiagnosticInput(): void {
        if(this.job.protocol!=='diagnostic')return;
        this.diagnosticCancelled=true;
        if(!this.diagnosticSent) this.endDiagnosticPipe();
    }
    private endDiagnosticPipe(): void {
        const child=this.foreground?.mode==='foreground-selected'?this.selectedChild:this.child;
        if(child?.stdin && !child.stdin.writableEnded && !this.diagnosticEofAttempted) {
            this.diagnosticEofAttempted=true;
            try {if(this.foreground?.mode==='foreground-selected')void this.selectedWrite('',true).catch(()=>this.refuseDiagnostic());else child.stdin.end();} catch {this.refuseDiagnostic();}
        }
    }
    async checkTarget(capability: string, timeoutMs=65000): Promise<TargetProbeResult> {
        const d=this.diagnostic;
        if(!d || this.job.protocol!=='diagnostic'||this.diagnosticCancelled||this.diagnosticSent||this.failure||this.closed!==null
            ||this.foreground?.mode!=='foreground-selected'&&!this.identity||!this.child||! /^[a-f0-9]{64}$/.test(capability)) {this.cancelDiagnosticInput();throw new Error('diagnostic_not_started');}
        const line='CHECK2\t'+this.runId+'\t'+capability+'\t'+d.descriptor.framePath+'\t'+d.descriptor.frameSha256+'\t'+d.descriptor.nonce+'\n';
        if(Buffer.byteLength(line,'ascii')>512||! /^[\x00-\x7f]+$/.test(line)) {this.cancelDiagnosticInput();throw new Error('diagnostic_not_started');}
        this.diagnosticSent=true;
        try {
            if(this.foreground?.mode==='foreground-selected')await this.selectedDeadline(this.selectedWrite(line,true),timeoutMs);
            else this.child!.stdin!.end(line);
        }catch {this.refuseDiagnostic();this.endDiagnosticPipe();throw new Error('diagnostic_delivery_unconfirmed');}
        return new Promise((resolve,reject)=>{
            const finish=(error?: Error,result?: TargetProbeResult)=>{clearTimeout(timer);this.waiters.delete(wake);error?reject(error):resolve(structuredClone(result!));};
            const wake=()=>{
                if(this.failure) {finish(new Error('diagnostic_protocol_refused'));return;}
                if(this.closed!==null) {
                    if(!d.finalized||d.result?.status!=='observed'||this.closed.code!==0||this.closed.signal!==null||this.diagnosticCancelled)finish(new Error('target_probe_refused'));
                    else finish(undefined,d.result);
                }
            };
            const timer=setTimeout(()=>{this.waiters.delete(wake);this.refuseDiagnostic();finish(new Error('diagnostic_outcome_unknown'));},timeoutMs);
            this.waiters.add(wake);wake();
        });
    }
    targetObservation(): TargetProbeResult {
        if(this.failure||this.diagnosticCancelled||!this.diagnostic?.finalized||this.diagnostic.result?.status!=='observed'
                ||this.closed?.code!==0||this.closed.signal!==null)throw new Error('target_probe_refused');
        return structuredClone(this.diagnostic.result);
    }
    private readControl(text: string): void {
        this.outputBuffer += text;
        if (this.outputBuffer.length > 262144) { this.failure = new Error('control_line_too_long'); this.notify(); return; }
        let end: number;
        while ((end = this.outputBuffer.indexOf('\n')) >= 0) {
            const line = this.outputBuffer.slice(0, end).replace(/\r$/, '');
            this.outputBuffer = this.outputBuffer.slice(end + 1);
            if (line.startsWith('TYPESER_CONTROL ')) {
                try { this.acceptEvent(JSON.parse(line.slice(16))); }
                catch { this.failure = new Error('control_message_invalid'); this.notify(); }
            }
        }
    }
    private acceptEvent(value: unknown): void {
        if (this.job.protocol === 'diagnostic') {this.refuseDiagnostic();return;}
        if (!value || typeof value !== 'object') { this.failure = new Error('worker_message_invalid'); this.notify(); return; }
        const message = value as WorkerEvent;
        if (message.root !== this.paths.root || message.runId !== this.runId || typeof message.event !== 'string') {
            this.failure = new Error('worker_identity_mismatch'); this.notify(); return;
        }
        if (message.event === 'stop_result' && (typeof message.complete !== 'boolean'
            || this.job.protocol === 'stdin' && typeof message.journalComplete !== 'boolean'
            || message.requestId !== null && (typeof message.requestId !== 'string'
                || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(message.requestId)))) {
            this.failure = new Error('stop_response_invalid'); this.notify(); return;
        }
        this.events.push(message); this.notify();
    }
    private notify(): void { for (const wake of this.waiters) wake(); }
    async assertOwned(): Promise<'running' | 'exited'> {
        if (this.foreground) throw new Error('foreground_original_handle_only');
        if (!this.child || this.spawnedPid === null) throw new Error('unowned_process');
        // Completion belongs to the original spawn handle. A reused OS PID grants no authority.
        if (this.closed !== null) return 'exited';
        if (this.identity === null) {
            if (this.closed !== null) return 'exited';
            throw new Error('unowned_process');
        }
        const actual = await processIdentity(this.paths, this.identity.pid);
        if (actual === null && this.closed !== null) return 'exited';
        if (!sameProcess(this.identity, actual)) throw new Error('process_identity_changed: no stop or adoption');
        return 'running';
    }
    async event(name: string, timeoutMs: number): Promise<WorkerEvent> {
        return this.waitFor(() => this.events.find(event => event.event === name), timeoutMs, name);
    }
    async exit(timeoutMs: number): Promise<{code: number | null; signal: NodeJS.Signals | null}> {
        if (this.foreground) this.assertForegroundHealthy();
        const result = await this.waitFor(() => this.closed, timeoutMs, 'exit');
        if (this.foreground) this.assertForegroundHealthy();
        return result;
    }
    private async waitFor<T>(read: () => T | null | undefined, timeoutMs: number, phase: string): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const timer = setTimeout(() => { this.waiters.delete(wake); reject(new Error(`owned_process_timeout: ${this.job.label}/${phase}; retained without force kill`)); }, timeoutMs);
            const wake = () => {
                const value = read();
                if (value) { clearTimeout(timer); this.waiters.delete(wake); resolve(value); }
                else if (this.failure || this.closed !== null) { clearTimeout(timer); this.waiters.delete(wake); reject(this.failure ?? new Error(`owned_process_exited_before_${phase}`)); }
            };
            this.waiters.add(wake); wake();
        });
    }
    async stop(capability: string, timeoutMs = 45000): Promise<WorkerEvent> {
        if (this.foreground) throw new Error('foreground_exit_wait_only');
        if (this.job.protocol === 'diagnostic') {
            this.cancelDiagnosticInput();
            const closed=await this.exit(timeoutMs);
            if(closed.signal!==null || this.diagnosticSent && (this.failure||!this.diagnostic?.finalized||closed.code!==0))throw new Error('diagnostic_close_unconfirmed');
            return {event:'diagnostic_closed',root:this.paths.root,runId:this.runId,observationAccepted:false};
        }
        if (await this.assertOwned() === 'exited') {
            if (this.job.protocol === 'exit' && this.closed?.code === 0) return {event:'completed',root:this.paths.root,runId:this.runId};
            if (this.job.protocol === 'stdin') {
                const completed = this.events.find(e => e.event === 'stop_result' && e.root === this.paths.root && e.runId === this.runId
                    && e.requestId === this.lastStopRequestId && e.complete === true && e.journalComplete === true);
                if (this.failure || !completed || this.lastStopRequestId === null || this.closed?.code !== 0) throw new Error('process_exited_without_close_ack');
                return completed;
            }
            if (!this.events.some(e => e.event === 'closed') || this.closed?.code !== 0) throw new Error('process_exited_without_close_ack');
            return this.events.find(e => e.event === 'closed')!;
        }
        if (this.job.protocol === 'postgres') {
            const pg = this.job.postgres;
            if (!pg || !this.identity) throw new Error('postgres_owner_unproven');
            this.paths.physical(pg.controlExecutable); this.paths.physical(pg.dataDirectory);
            const pidFile = this.paths.physical(path.join(pg.dataDirectory,'postmaster.pid'));
            if (readFileSync(pidFile,'utf8').split(/\r?\n/)[0] !== String(this.identity.pid)) throw new Error('postgres_pid_marker_mismatch');
            const control = path.join(path.dirname(pg.controlExecutable),'pg_controldata.exe'); this.paths.physical(control);
            const output = await new Promise<string>((resolve,reject) => execFile(control,['-D',pg.dataDirectory],{env:this.job.env,windowsHide:true,timeout:10000},(e,out) => e ? reject(new Error('postgres_control_identity_unavailable')) : resolve(out)));
            if (/^Database system identifier:\s*(\d+)\s*$/m.exec(output)?.[1] !== pg.systemIdentifier) throw new Error('postgres_system_identifier_changed');
            await this.assertOwned();
            await new Promise<void>((resolve,reject) => execFile(pg.controlExecutable,['stop','-D',pg.dataDirectory,'-m','smart','-w','-t','30'],
                {env:this.job.env,windowsHide:true,timeout:40000},error => error ? reject(new Error('postgres_smart_stop_incomplete: server retained without force kill')) : resolve()));
            if ((await this.exit(10000)).code !== 0) throw new Error('postgres_close_exit_failed');
            const ack = {event:'closed',root:this.paths.root,runId:this.runId}; this.events.push(ack); return ack;
        }
        if (this.job.protocol === 'ipc') {
            this.child!.send({command:'stop', runId:this.runId, root:this.paths.root});
            const ack = await this.event('closed', timeoutMs);
            const exit = await this.exit(timeoutMs);
            if (exit.code !== 0) throw new Error('worker_close_exit_failed');
            return ack;
        }
        if (this.job.protocol === 'stdin') {
            const requestId = randomUUID();
            this.lastStopRequestId = requestId;
            this.child!.stdin!.write(`STOP\t${capability}\t${requestId}\n`);
            const outcome = await this.waitFor(() => this.events.find(event => event.event === 'stop_result' && event.requestId === requestId), timeoutMs, 'stop_result');
            if (this.failure || outcome.root !== this.paths.root || outcome.runId !== this.runId || outcome.requestId !== requestId
                || outcome.complete !== true || outcome.journalComplete !== true) throw new Error('stop_incomplete: ' + String(outcome.reason));
            const exit = await this.exit(timeoutMs);
            if (this.failure || exit.code !== 0) throw new Error('java_close_exit_failed');
            return outcome;
        }
        throw new Error('build_in_flight: no force kill is supported');
    }
    hello(capability: string): void {
        if (this.job.protocol !== 'stdin' || !/^[a-f0-9]{64}$/.test(capability)) throw new Error('invalid_control_handshake');
        this.child!.stdin!.write(`HELLO\t${this.runId}\t${capability}\n`);
    }
    snapshot(): unknown { if(this.vite)return {label:this.job.label,exited:this.closed,lastStopRequestId:this.lastStopRequestId,application:this.vite.descriptor.application,
        startAttempted:this.vite.attempted,consumed:this.vite.consumed,ready:this.vite.ready,result:this.vite.result,
        failure:this.failure?'selected_incomplete':null,pendingWrites:this.selectedWrites.size};if(this.selected)return {label:this.job.label,exited:this.closed,lastStopRequestId:this.lastStopRequestId,
        startAttempted:this.selected.attempted,consumed:this.selected.consumed,ready:this.selected.ready,result:this.selected.result,
        failure:this.failure?'selected_incomplete':null,pendingWrites:this.selectedWrites.size};return {label:this.job.label, spawnedPid:this.spawnedPid, identity:this.identity, exited:this.closed, lastStopRequestId:this.lastStopRequestId, events:this.events}; }
}

