import {createServer, createConnection} from 'node:net';
import type {Server, Socket} from 'node:net';
import {existsSync, lstatSync, readFileSync, openSync, closeSync, writeFileSync, fsyncSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import * as path from 'node:path';
import {LauncherPaths, verifiedTools} from './launcher-paths.ts';
import {OwnedProcess, processIdentity, sameProcess, listeningPorts} from './launcher-process.ts';
import type {ProcessIdentity, WorkerJob} from './launcher-process.ts';
import {AppCatalog, selectedSource, solutionInputs} from './app-catalog.ts';
import {resolveApplication} from './app-registry.ts';
import {readLocalDevSettings} from './local-settings.ts';
import type {FirstStartResult} from './launcher-first-start.ts';
import {selectedBuildIntent, assertSelectedBuildIntentCurrent, sameStartupScope, type SelectedBuildIntent} from './startup-selection.ts';
import {classifySelectedTool, validateBuildProvider, assertBuildProviderCurrent, mavenArguments, type BuildToolPaths, type ValidatedBuildProvider} from './toolchain-provider.ts';
import {assertRuntimeActionRequest, runtimeActivationPlan, type RuntimeActionRequest} from './runtime-scope.ts';

export interface ActiveRun {format: 1; root: string; runId: string; pipe: string; identity: ProcessIdentity}
export interface SelectedBuildRequest {intent: SelectedBuildIntent; provider: ValidatedBuildProvider}

/** The shared build needs execution and completion, not a detached coordinator or OS identity. */
export interface BuildExecutionOwner {
    readonly paths: LauncherPaths;
    readonly runId: string;
    readonly directory: string;
    assertStartup(): void;
    transition(phase: string, detail?: string): void;
    startup<T>(operation: () => Promise<T>): Promise<T>;
    add(job: WorkerJob): Promise<Pick<OwnedProcess,'exit'>>;
}

export interface SelectedBuildReceipt {
    format: 3; root: string; runId: string; inputs: Record<string,string>;
    tools: ValidatedBuildProvider['provenance']; dependencyPaths: Record<string,string>;
    npmUserConfig: string; npmGlobalConfig: string; mavenSettings: string; mavenRepository: string;
    javascriptBuilds: string[]; outputDirectory: string; testClasses: string; artifact: string; artifactSha256: string;
    publication: 'not_performed'; database: 'not_connected'; kind: 'selected-build'; scope: SelectedBuildIntent['scope'];
    providerIdentity: string; pinsetSha256: string; quickStartReady: false; buildSettings: Record<string,string>;
}

export interface SelectedLaunchPreparation {
    runtime: RuntimeActionRequest; build: SelectedBuildReceipt; nodeApplications: string[]; javascriptBuilds: string[];
    execution: 'not_started'; quickStartReady: false;
}

/** JSON values compare structurally; maps are unordered and arrays remain ordered. No identity hashing here. */
function sameRecordedValue(expected: unknown, actual: unknown): boolean {
    if (expected === actual) return true;
    if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length
        && expected.every((value,index) => sameRecordedValue(value,actual[index]));
    if (expected === null || actual === null || typeof expected !== 'object' || typeof actual !== 'object' || Array.isArray(actual)) return false;
    const left = expected as Record<string,unknown>, right = actual as Record<string,unknown>, keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right,key) && sameRecordedValue(left[key],right[key]));
}

/** Independent context is data from the owning validation flow, never reconstructed from a receipt. */
function assertSelectedBuildContext(paths: LauncherPaths, selected: SelectedBuildRequest): void {
    if (!selected?.intent || !selected.provider) throw new Error('selected_build_context_required');
    assertSelectedBuildIntentCurrent(paths,selected.intent);
    assertBuildProviderCurrent(paths,selected.provider);
    assertBuildSettings(paths);
    const pins = paths.read<{tools: Parameters<typeof classifySelectedTool>[3]}>('scripts/toolchains/windows-x64.json').tools;
    const equalPath = (left: string, right: string) => typeof left === 'string' && typeof right === 'string'
        && path.win32.resolve(left).toLowerCase() === path.win32.resolve(right).toLowerCase();
    for (const id of ['node','java','maven'] as const) {
        const choice = classifySelectedTool(paths.root,id,selected.intent.tools[id],pins), fact = selected.provider.provenance[id];
        if (fact.kind !== choice.kind || !equalPath(fact.executablePath,choice.executablePath)
            || !equalPath(fact.directoryPath,choice.directoryPath)
            || !equalPath(selected.provider.tools[id].directoryPath,choice.directoryPath)
            || id !== 'maven' && !equalPath(selected.provider.tools[id].executablePath,choice.executablePath)) {
            throw new Error('selected_intent_provider_mismatch');
        }
    }
    if (!equalPath(selected.provider.tools.node.npmCliPath,selected.intent.npmCli)
        || selected.provider.tools.maven.bootstrapJar !== pins.find(pin => pin.id === 'maven')?.bootstrapJar) {
        throw new Error('selected_intent_provider_mismatch');
    }
}

/** Shared calculation only; works before fresh output exists and creates no directories or job. */
export function javaBuildOutputPaths(paths: LauncherPaths, runDirectory: string): {outputDirectory: string; testClasses: string; artifactRelative: string} {
    if (!/^\.local\/launcher\/runs\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runDirectory)) {
        throw new Error('build_output_path_invalid');
    }
    return {outputDirectory:paths.file(runDirectory + '/java-output'), testClasses:paths.file(runDirectory + '/java-output/test-classes'),
        artifactRelative:runDirectory + '/java-output/typeser-host.jar'};
}

/** Strict format-3 data consistency only, not provider attestation, a lease or startup admission. */
export function readSelectedBuildReceipt(paths: LauncherPaths, receiptFile: string, selected: SelectedBuildRequest): SelectedBuildReceipt {
    const match = /^(\.local\/launcher\/runs\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}))\/selected-build-receipt\.json$/.exec(receiptFile);
    if (!match || !receiptFile.startsWith('.local/')) throw new Error('selected_build_receipt_path_invalid');
    assertSelectedBuildContext(paths,selected);
    const output = javaBuildOutputPaths(paths,match[1]);
    const own = {npmUserConfig:paths.file('.local/toolchains/.home/npm-user.npmrc'), npmGlobalConfig:paths.file('.local/toolchains/.home/npm-global.npmrc'),
        mavenSettings:paths.file('.local/toolchains/.home/maven-settings.xml'), mavenRepository:paths.file('.local/toolchains/.home/repository')};
    const value = paths.read<unknown>(receiptFile);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('selected_build_receipt_mismatch');
    const receipt = value as Record<string,unknown>;
    if (receipt.format !== 3 || receipt.kind !== 'selected-build' || receipt.quickStartReady !== false
        || receipt.root !== paths.root || receipt.runId !== match[2]
        || receipt.outputDirectory !== output.outputDirectory || receipt.testClasses !== output.testClasses
        || receipt.artifact !== paths.file(output.artifactRelative)
        || Object.entries(own).some(([key,expected]) => receipt[key] !== expected)) throw new Error('selected_build_receipt_mismatch');
    if (!existsSync(output.outputDirectory) || !lstatSync(output.outputDirectory).isDirectory()
        || !existsSync(output.testClasses) || !lstatSync(output.testClasses).isDirectory()
        || !existsSync(paths.file(output.artifactRelative)) || !lstatSync(paths.file(output.artifactRelative)).isFile()) {
        throw new Error('selected_build_output_required');
    }
    const names = selected.intent.scope.configurations;
    const extra = solutionInputs(selectedSource(paths,names),names);
    const inputs = paths.inputs(extra), dependencies = paths.dependencyPaths();
    const settings = () => Object.fromEntries(['npm-user.npmrc','npm-global.npmrc','maven-settings.xml']
        .map(name => [name,paths.digest('.local/toolchains/.home/' + name)]));
    const expected: SelectedBuildReceipt = {format:3,root:paths.root,runId:match[2],inputs,tools:selected.provider.provenance,dependencyPaths:dependencies,
        ...own,javascriptBuilds:selected.intent.javascriptApplications,outputDirectory:output.outputDirectory,testClasses:output.testClasses,
        artifact:paths.file(output.artifactRelative),artifactSha256:paths.digest(output.artifactRelative),publication:'not_performed',database:'not_connected',
        kind:'selected-build',scope:selected.intent.scope,providerIdentity:selected.provider.identity,pinsetSha256:selected.provider.pinsetSha256,
        quickStartReady:false,buildSettings:settings()};
    if (!sameRecordedValue(expected,value)) throw new Error('selected_build_receipt_mismatch');
    assertSelectedBuildContext(paths,selected);
    if (!sameRecordedValue(inputs,paths.inputs(extra)) || !sameRecordedValue(dependencies,paths.dependencyPaths())
        || !sameRecordedValue(expected.buildSettings,settings()) || expected.artifactSha256 !== paths.digest(output.artifactRelative)) {
        throw new Error('selected_build_receipt_changed');
    }
    return structuredClone(expected);
}

/** Returns copied plan data only. No WorkerJob, environment, executable command or target attestation. */
export function prepareSelectedLaunch(paths: LauncherPaths, receiptFile: string, selected: SelectedBuildRequest,
                                      startRequest: RuntimeActionRequest, expectedRuntimeRunId: string): SelectedLaunchPreparation {
    const runtime = assertRuntimeActionRequest(paths,startRequest,expectedRuntimeRunId);
    if (!sameRecordedValue(runtime.actions,['start'])) throw new Error('selected_start_request_required');
    const plan = runtimeActivationPlan(paths,runtime);
    if (!plan.databaseSelected) throw new Error('database_selection_required');
    const build = readSelectedBuildReceipt(paths,receiptFile,selected);
    if (!sameStartupScope(selected.intent.scope,runtime.run.scope) || !sameStartupScope(build.scope,runtime.run.scope)) {
        throw new Error('selected_launch_scope_mismatch');
    }
    return {runtime:structuredClone(runtime),build:structuredClone(build),nodeApplications:[...plan.nodeApplications],
        javascriptBuilds:[...build.javascriptBuilds],execution:'not_started',quickStartReady:false};
}

function capabilityMatches(expected: string, input: unknown): boolean {
    return typeof input === 'string' && /^[a-f0-9]{64}$/.test(input)
        && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(input, 'hex'));
}

export async function assertPortsFree(paths: LauncherPaths, ports: number[]): Promise<void> {
    for (const port of ports) if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('invalid_port');
    // One socket bind does not prove absence of other address-family/interface listeners.
    const occupied = new Set(await listeningPorts(paths));
    for (const port of ports) if (occupied.has(port)) throw new Error(`foreign_port_occupied: ${port}; no process was adopted or stopped`);
    const held: Server[] = [];
    try {
        for (const port of new Set(ports)) {
            const server = createServer();
            await new Promise<void>((resolve, reject) => {
                server.once('error', () => reject(new Error(`foreign_port_occupied: ${port}; no process was adopted or stopped`)));
                // Match the actual managed Vite/Java bind. Workers still use strictPort at launch.
                server.listen({host:'127.0.0.1', port, exclusive:true}, resolve);
            });
            held.push(server);
        }
    } finally { await Promise.all(held.map(server => new Promise<void>(resolve => server.close(() => resolve())))); }
}

export function devPlan(paths: LauncherPaths): {ports: number[]; applications: string[]} {
    const registry = new AppCatalog(paths).combined.registry;
    const environment = registry.environments.dev;
    if (!environment || environment.authoringProfile !== 'dev' || environment.runtimeProfile !== null) throw new Error('managed_dev_registry_required');
    const ports = [environment.authoringPort];
    const applications: string[] = [];
    for (const key of Object.keys(registry.applications)) {
        if (!registry.applications[key].targets.dev) continue;
        const resolved = resolveApplication(registry, 'dev', key);
        if (!resolved.app.actions.includes('start')) continue;
        applications.push(key);
        ports.push(resolved.target.entryPointId, resolved.target.entryPointId + 1);
        if (resolved.app.requestMode !== 'dba') ports.push(resolved.target.entryPointId + 2);
        paths.file(resolved.app.sourcePath + '/index.html');
    }
    return {ports, applications};
}

/** Per-root lease and per-run child handles. Disk PIDs alone never grant process ownership. */
export class LauncherCoordinator {
    readonly paths: LauncherPaths;
    readonly runId: string;
    readonly directory: string;
    readonly workers: OwnedProcess[] = [];
    readonly capability: string;
    identity: ProcessIdentity | null = null;
    phase = 'starting';
    detail = '';
    firstStartUrls: string[] = [];
    firstStartResult: FirstStartResult | null = null;
    firstStartWorkflow: (()=>Promise<FirstStartResult>) | null = null;
    private observation: Promise<void> | null = null;
    private server: Server | null = null;
    private stopOperation: Promise<void> | null = null;
    private stopIntent = false;
    private readonly startupTasks = new Set<Promise<unknown>>();
    private readonly spawnTasks = new Set<Promise<void>>();
    private readonly javaHandshakes = new Map<OwnedProcess,Promise<unknown>>();
    private activeWritten = false;
    private readonly sockets = new Set<Socket>();
    constructor(paths: LauncherPaths, capability: string, runId = randomUUID()) {
        if (!/^[a-f0-9]{64}$/.test(capability) || !/^[a-f0-9-]{36}$/.test(runId)) throw new Error('invalid_run_identity');
        this.paths = paths; this.capability = capability; this.runId = runId;
        this.directory = '.local/launcher/runs/' + runId;
    }
    get stopRequested(): boolean { return this.stopIntent; }
    /** Uses the existing lease state; constructing a coordinator alone does not own a diagnostic run. */
    requireDiagnosticOwner(): void {
        this.assertStartup();
        if (!this.server?.listening || !this.activeWritten || !this.identity) throw new Error('diagnostic_owner_required');
    }
    async observeFirstStart(): Promise<void> {
        this.assertStartup();
        if(this.observation)return this.observation;
        if(!this.firstStartWorkflow)throw new Error('first_start_workflow_missing');
        this.firstStartResult=null;this.transition('observing_first_publication');
        this.observation=(async()=>{
            const result=await this.firstStartWorkflow!();this.assertStartup();this.firstStartResult=result;
            this.transition(result.status==='complete'?'prepared_complete':'prepared_attention',result.code);
        })();
        try {await this.observation;} finally {this.observation=null;}
    }
    assertStartup(): void { if (this.stopIntent) throw new Error('startup_cancelled: stop has priority; no later stage was started'); }
    transition(phase: string, detail = ''): void { this.assertStartup(); this.phase = phase; this.detail = detail; this.save(); }
    fail(error: unknown): void { if (!this.stopIntent) { this.phase = 'failed'; this.detail = safeFailure(error); } this.save(); }
    async startup<T>(operation: () => Promise<T>): Promise<T> {
        this.assertStartup();
        const pending = Promise.resolve().then(() => { this.assertStartup(); return operation(); });
        this.startupTasks.add(pending);
        try { const result = await pending; this.assertStartup(); return result; }
        finally { this.startupTasks.delete(pending); }
    }
    private async settleStartup(pending: Promise<unknown>[]): Promise<void> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([Promise.allSettled(pending), new Promise<never>((_,reject) => {
                timer = setTimeout(() => reject(new Error('startup_in_flight: owned operations retained; no force kill')),45000);
            })]);
        } finally { clearTimeout(timer); }
    }
    async listen(): Promise<void> {
        this.paths.mkdir('.local/launcher/runs');
        this.server = createServer(socket => this.accept(socket));
        await new Promise<void>((resolve, reject) => {
            this.server!.once('error', () => reject(new Error('checkout_busy: root pipe already belongs to another instance; no adoption')));
            this.server!.listen(this.paths.pipe(), resolve);
        });
        try {
            if (existsSync(this.paths.file('.local/launcher/active.json'))) throw new Error('active_state_exists: inspect status; stale state is not overwritten');
            this.identity = await processIdentity(this.paths, process.pid);
            if (!this.identity) throw new Error('coordinator_identity_unavailable');
            if (existsSync(this.paths.file(this.directory))) throw new Error('run_directory_exists: retained without replacement');
            this.paths.mkdir(this.directory);
            const active: ActiveRun = {format:1, root:this.paths.root, runId:this.runId, pipe:this.paths.pipe(), identity:this.identity};
            this.paths.writeNew('.local/launcher/active.json', active);
            this.activeWritten = true;
            this.save();
        } catch (error) { await this.release(false); throw error; }
    }
    snapshot(): {root: string; runId: string; phase: string; detail: string; firstStartUrls: string[]; firstStartResult: FirstStartResult|null; quickStartReady: false; workers: unknown[]} {
        return {root:this.paths.root, runId:this.runId, phase:this.phase, detail:this.detail, firstStartUrls:this.firstStartUrls, firstStartResult:this.firstStartResult, quickStartReady:false, workers:this.workers.map(worker => worker.snapshot())};
    }
    save(): void { this.paths.updateRun(this.directory + '/state.json', this.snapshot()); }
    async status(): Promise<ReturnType<LauncherCoordinator['snapshot']> & {ownership: {label: string; state: string}[]}> {
        const ownership = await Promise.all(this.workers.map(async worker => {
            try { return {label:worker.job.label, state:await worker.assertOwned()}; }
            catch { return {label:worker.job.label, state:'unproven'}; }
        }));
        const snapshot = this.snapshot();
        if (['running','prepared_running','prepared_complete','prepared_attention','observing_first_publication'].includes(snapshot.phase) && ownership.some(worker => worker.state !== 'running' && this.workers.find(w => w.job.label === worker.label)?.job.protocol !== 'exit')) {
            snapshot.phase = 'incomplete'; snapshot.detail = 'owned_child_not_running_or_identity_unproven; no automatic restart or adoption';
        }
        return {...snapshot, ownership};
    }
    async add(job: WorkerJob, readyEvent = 'ready'): Promise<OwnedProcess> {
        return this.startup(async () => {
            this.assertStartup();
            const worker = new OwnedProcess(this.paths, this.runId, job);
            this.workers.push(worker); this.save();
            const spawned=worker.start(this.directory);this.spawnTasks.add(spawned);
            try { await spawned; } finally { this.spawnTasks.delete(spawned); }
            this.save();
            // Settle the already-spawned child's identity/handshake before stop controls it.
            if (job.protocol === 'diagnostic') {
                if (this.stopIntent) worker.cancelDiagnosticInput();
                this.assertStartup();
                await worker.checkTarget(this.capability);
                this.assertStartup();this.save();return worker;
            }
            if (job.protocol === 'stdin') worker.hello(this.capability);
            if (job.protocol !== 'exit') {
                const ready=worker.event(readyEvent,60000);
                if (job.protocol==='stdin') this.javaHandshakes.set(worker,ready);
                await ready;
            }
            this.save();
            return worker;
        });
    }
    async stop(): Promise<void> {
        if (this.phase === 'stopped') return;
        if (this.stopOperation) return this.stopOperation;
        this.stopIntent = true;
        for (const worker of this.workers) if (worker.job.protocol === 'diagnostic') worker.cancelDiagnosticInput();
        this.phase = 'stopping'; this.detail = ''; this.save();
        this.stopOperation = this.performStop();
        try { await this.stopOperation; }
        finally { this.stopOperation = null; }
    }
    private async performStop(): Promise<void> {
        try {
            await this.settleStartup([...this.spawnTasks]);
            // Identity registration settles first; Vite readiness must not delay closing Java admission.
            for (const worker of this.workers) await worker.assertOwned();
            for (const worker of this.workers.filter(w => w.job.protocol === 'stdin')) {
                const ready=this.javaHandshakes.get(worker);
                if (!ready) throw new Error('java_handshake_unproven: no process control was attempted');
                await this.settleStartup([ready]);
                await ready;
                await worker.stop(this.capability);
            }
            await this.settleStartup([...this.startupTasks]);
            for (const worker of this.workers.filter(w => w.job.protocol !== 'stdin' && w.job.protocol !== 'postgres').reverse()) await worker.stop(this.capability);
            // PostgreSQL smart stop is reachable only after real Java close acknowledgement and exit.
            for (const worker of this.workers.filter(w => w.job.protocol === 'postgres')) await worker.stop(this.capability);
            this.phase = 'stopped'; this.save();
        } catch (error) {
            this.phase = 'stop_incomplete'; this.detail = safeFailure(error); this.save(); throw error;
        }
    }
    async finish(): Promise<void> {
        if (this.workers.some(worker => !(worker.snapshot() as {exited: unknown}).exited)) throw new Error('live_owned_processes_retained');
        await this.release(true);
    }
    private async release(remove: boolean): Promise<void> {
        if (remove && this.activeWritten) { this.paths.removeActive(this.runId); this.activeWritten = false; }
        if (this.server) {
            const server = this.server; this.server = null;
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    }
    private accept(socket: Socket): void {
        this.sockets.add(socket);
        let input = '';
        socket.setTimeout(10000, () => socket.end());
        socket.on('close', () => this.sockets.delete(socket));
        socket.on('error', () => { /* A lost client does not own the coordinator or its children. */ });
        socket.on('data', (chunk: Buffer) => {
            input += chunk.toString('utf8');
            if (input.length > 8192) { socket.end(); return; }
            const end = input.indexOf('\n');
            if (end < 0) return;
            socket.removeAllListeners('data');
            void this.respond(socket, input.slice(0, end));
        });
    }
    private async respond(socket: Socket, line: string): Promise<void> {
        let nonce: unknown;
        let authorized = false;
        try {
            const request = JSON.parse(line) as {format: unknown; root: unknown; runId: unknown; capability: unknown; operation: unknown; nonce: unknown};
            nonce = request.nonce;
            if (Object.keys(request).sort().join(',') !== 'capability,format,nonce,operation,root,runId'
                || request.format !== 1 || request.root !== this.paths.root || request.runId !== this.runId
                || typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce)
                || !capabilityMatches(this.capability, request.capability) || !['status','start','stop'].includes(String(request.operation))) throw new Error('control_refused');
            authorized = true;
            if (request.operation === 'stop') { socket.setTimeout(0); await this.stop(); }
            if (request.operation==='start' && this.firstStartWorkflow && !this.stopIntent && !this.observation) {
                void this.observeFirstStart().catch(error=>this.fail(error));
            }
            socket.end(JSON.stringify({format:1, nonce, ok:true, ...await this.status()}) + '\n', () => {
                if (this.phase === 'stopped') void this.finish();
            });
        } catch (error) {
            const result = authorized ? this.snapshot() : {root:this.paths.root,runId:this.runId};
            socket.end(JSON.stringify({format:1, nonce, ok:false, code:safeFailure(error), ...result}) + '\n');
        }
    }
}

export function safeFailure(error: unknown): string {
    // Only messages constructed by this layer are public; child output stays in owned local logs.
    if (error instanceof Error && /^[a-z][a-z0-9_]*(?::[a-zA-Z0-9 ._\-/;]+)?$/.test(error.message)) return error.message;
    return 'launcher_failed: inspect this run local logs; no force kill or automatic retry was attempted';
}

export async function activeRun(paths: LauncherPaths): Promise<ActiveRun | null> {
    if (!existsSync(paths.file('.local/launcher/active.json'))) return null;
    const active = paths.read<ActiveRun>('.local/launcher/active.json');
    if (Object.keys(active).sort().join(',') !== 'format,identity,pipe,root,runId' || active.format !== 1 || active.root !== paths.root
        || !/^[a-f0-9-]{36}$/.test(active.runId) || active.pipe !== paths.pipe() || !active.identity
        || !active.identity.commandLine.includes(paths.root)) throw new Error('active_owner_mismatch: no stop or adoption');
    const actual = await processIdentity(paths, active.identity.pid);
    if (!sameProcess(active.identity, actual)) throw new Error('active_identity_stale: no stop or adoption; inspect retained state');
    return active;
}

export async function controlRun(paths: LauncherPaths, active: ActiveRun, capability: string, operation: 'start' | 'status' | 'stop'): Promise<Record<string, unknown>> {
    // Recheck immediately before connecting, not merely at the caller's earlier status lookup.
    if (!sameProcess(active.identity, await processIdentity(paths, active.identity.pid))) throw new Error('active_identity_stale');
    const nonce = randomBytes(16).toString('hex');
    return new Promise((resolve, reject) => {
        const socket = createConnection(active.pipe);
        let text = '';
        const timer = setTimeout(() => { socket.end(); reject(new Error('control_timeout: run retained; no force kill')); }, operation === 'stop' ? 100000 : 10000);
        socket.once('connect', () => socket.write(JSON.stringify({format:1, root:paths.root, runId:active.runId, capability, operation, nonce}) + '\n'));
        socket.on('data', (chunk: Buffer) => {
            text += chunk.toString('utf8');
            if (text.length > 1048576) { clearTimeout(timer); socket.destroy(); reject(new Error('control_response_too_large')); }
        });
        socket.once('error', () => { clearTimeout(timer); reject(new Error('owner_unreachable: state retained without adoption')); });
        socket.once('end', () => {
            clearTimeout(timer);
            try {
                const reply = JSON.parse(text);
                if (reply.format !== 1 || reply.nonce !== nonce || reply.root !== paths.root || reply.runId !== active.runId) throw new Error();
                resolve(reply);
            } catch { reject(new Error('control_response_invalid')); }
        });
    });
}

export function ownedEnvironment(paths: LauncherPaths, tools: Pick<BuildToolPaths,'node' | 'java'>): NodeJS.ProcessEnv {
    const home = paths.mkdir('.local/toolchains/.home');
    const temporary = paths.mkdir('.local/tmp');
    const env: NodeJS.ProcessEnv = {};
    for (const name of ['SystemRoot','WINDIR','COMSPEC']) if (process.env[name]) env[name] = process.env[name];
    env.PATH = [tools.node.directoryPath,path.join(tools.java.directoryPath,'bin'),path.join(process.env.SystemRoot!, 'System32')].join(path.delimiter);
    env.USERPROFILE = home; env.HOME = home; env.JAVA_HOME = tools.java.directoryPath;
    env.TEMP = temporary; env.TMP = temporary;
    env.APPDATA = paths.mkdir('.local/toolchains/.home/appdata'); env.LOCALAPPDATA = paths.mkdir('.local/toolchains/.home/localappdata');
    env.NPM_CONFIG_USERCONFIG = paths.file('.local/toolchains/.home/npm-user.npmrc');
    env.NPM_CONFIG_GLOBALCONFIG = paths.file('.local/toolchains/.home/npm-global.npmrc');
    env.NPM_CONFIG_CACHE = paths.mkdir('.local/toolchains/.home/npm-cache');
    env.NPM_CONFIG_UPDATE_NOTIFIER = 'false'; env.MAVEN_USER_HOME = home;
    return env;
}

export function assertBuildSettings(paths: LauncherPaths): void {
    for (const file of ['.npmrc','.mvn']) {
        if (existsSync(paths.file(file))) throw new Error('unexpected_project_settings: project npmrc or mvn config would override the managed build; retained without reading or replacement');
    }
    for (const [file, expected] of [['npm-user.npmrc',''],['npm-global.npmrc',''],['maven-settings.xml','<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>']]) {
        const own = paths.file('.local/toolchains/.home/' + file);
        if (!existsSync(own) || readFileSync(own,'utf8') !== expected) throw new Error('build_settings_obstructed: managed settings must match the public empty configuration; retained without replacement');
    }
}

/** Public empty build settings only. No dev settings, tool installation or replacement. */
export function prepareBuildSettings(paths: LauncherPaths): void {
    for (const file of ['.npmrc','.mvn']) {
        if (existsSync(paths.file(file))) throw new Error('unexpected_project_settings');
    }
    const missing: {file: string; content: string}[] = [];
    for (const [name,content] of [['npm-user.npmrc',''],['npm-global.npmrc',''],['maven-settings.xml','<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>']]) {
        const file = paths.file('.local/toolchains/.home/' + name);
        if (existsSync(file)) {
            if (!lstatSync(file).isFile() || readFileSync(file,'utf8') !== content) throw new Error('build_settings_obstructed');
        } else missing.push({file,content});
    }
    paths.mkdir('.local/toolchains/.home');
    for (const {file,content} of missing) {
        paths.physical(file);
        const fd = openSync(file,'wx',0o600);
        try {writeFileSync(fd,content,'utf8');fsyncSync(fd);}
        finally {closeSync(fd);}
    }
    assertBuildSettings(paths);
}

export function viteJobs(paths: LauncherPaths, tools: ReturnType<typeof verifiedTools>, runId: string): WorkerJob[] {
    paths.dependencyPaths();
    const catalog = new AppCatalog(paths);
    const registry = catalog.combined.registry;
    return devPlan(paths).applications.map(key => {
        const app = resolveApplication(registry, 'dev', key);
        return {label:key, executable:tools.node.executablePath, args:[paths.file('src/tooling/vite-worker.ts'),runId,key],
            cwd:paths.file(app.app.sourcePath), protocol:'ipc', env:{...ownedEnvironment(paths,tools), TYPESER_MANAGED_RUN:runId,
                TYPESER_APPS_FILE:paths.file(catalog.applications.get(key)!.file), TYPESER_ENVIRONMENT:'dev', TYPESER_APPLICATION:key, TYPESER_PUBLISH:'0'}};
    });
}

/** Produces the owned Java command only; a separately verified database target must admit its execution. */
export function javaJob(paths: LauncherPaths, tools: ReturnType<typeof verifiedTools>, runId: string, receiptFile: string): WorkerJob {
    if (!/^\.local\/launcher\/runs\/[a-f0-9-]{36}\/build-receipt\.json$/.test(receiptFile)) throw new Error('build_receipt_path_invalid');
    const receipt = paths.read<{format: number; root: string; runId: string; outputDirectory: string; testClasses: string; artifact: string; artifactSha256: string; inputs: Record<string, string>}>(receiptFile);
    const directory = receiptFile.slice(0, -'/build-receipt.json'.length);
    const artifactRelative = directory + '/java-output/typeser-host.jar';
    const artifact = paths.file(artifactRelative);
    const source = new AppCatalog(paths).combined;
    const extra = solutionInputs(source,Object.keys(source.registry.schemas).filter(name=>source.registry.schemas[name].targets.dev));
    if (receipt.format !== 2 || receipt.runId !== directory.split('/').at(-1) || receipt.root !== paths.root
        || receipt.outputDirectory !== paths.file(directory + '/java-output') || receipt.testClasses !== paths.file(directory + '/java-output/test-classes')
        || receipt.artifact !== artifact || receipt.artifactSha256 !== paths.digest(artifactRelative)
        || JSON.stringify(receipt.inputs) !== JSON.stringify(paths.inputs(extra))) throw new Error('build_receipt_mismatch: rebuild before starting runtime');
    return {label:'java',executable:tools.java.executablePath,cwd:paths.root,protocol:'stdin',env:ownedEnvironment(paths,tools),
        args:['-Dtypeser.launcher.managed=true','-Dtypeser.launcher.run-id=' + runId,'-Dspring.devtools.restart.enabled=false',
            '-Djava.io.tmpdir=' + paths.file('.local/tmp'),'-Duser.home=' + paths.file('.local/toolchains/.home'),'-jar',artifact,'--spring.profiles.active=dev']};
}

/** The existing POM output property selects a new, never reused directory for this run. */
export function mavenBuildJob(coordinator: Pick<BuildExecutionOwner,'paths'|'directory'>, tools: BuildToolPaths, env: NodeJS.ProcessEnv,
                              projectDirectory: string): {job: WorkerJob; outputDirectory: string; testClasses: string; artifactRelative: string} {
    const paths = coordinator.paths;
    const project = paths.physical(projectDirectory);
    const {outputDirectory,testClasses,artifactRelative} = javaBuildOutputPaths(paths,coordinator.directory);
    if (existsSync(outputDirectory)) throw new Error('build_output_exists: a new run output is required; nothing was cleaned or overwritten');
    if (tools.maven.bootstrapJar === undefined) throw new Error('pinset_invalid');
    return {outputDirectory, testClasses, artifactRelative,
        job:{label:'maven-package',executable:tools.java.executablePath,cwd:project,env,protocol:'exit',
            args:mavenArguments(paths,tools,project,'package',outputDirectory)}};
}

export async function buildProject(coordinator: BuildExecutionOwner, selected?: SelectedBuildRequest): Promise<unknown> {
    const paths = coordinator.paths;
    assertBuildSettings(paths);
    const tools = selected ? selected.provider.tools : verifiedTools(paths);
    const assertSelected = () => {
        if (selected) {
            assertSelectedBuildIntentCurrent(paths,selected.intent);
            assertBuildProviderCurrent(paths,selected.provider);
            assertBuildSettings(paths);
        }
    };
    assertSelected();
    const env = ownedEnvironment(paths, tools);
    const catalog = new AppCatalog(paths);
    const source = catalog.combined;
    const names = selected?.intent.scope.configurations ?? Object.keys(source.registry.schemas).filter(name => source.registry.schemas[name].targets.dev);
    const extra = solutionInputs(source,names);
    const inputs = paths.inputs(extra);
    coordinator.transition('building');
    const run = async (label: string, executable: string, args: string[], cwd = paths.root, jobEnv = env) => {
        assertSelected();
        await coordinator.startup(async () => {
            const worker = await coordinator.add({label, executable, args, cwd, env:jobEnv, protocol:'exit'});
            const result = await worker.exit(1800000);
            if (result.code !== 0) throw new Error(`build_failed: ${label}; inspect owned local logs`);
        });
    };
    const npm = selected ? selected.provider.tools.node.npmCliPath
        : paths.file('.local/toolchains/' + (tools as ReturnType<typeof verifiedTools>).node.directory + '/node_modules/npm/bin/npm-cli.js');
    await run('npm-ci', tools.node.executablePath, [npm,'ci','--no-audit','--no-fund']);
    const dependencyPaths = paths.dependencyPaths();
    await run('typecheck', tools.node.executablePath, [paths.file('node_modules/typescript/bin/tsc'),'--noEmit']);
    await run('typecheck-tooling', tools.node.executablePath, [paths.file('node_modules/typescript/bin/tsc'),'--project','tsconfig.node.json','--noEmit']);
    const registry = source.registry;
    const javascriptBuilds: string[] = [];
    for (const key of selected ? selected.intent.javascriptApplications : Object.keys(registry.applications).filter(key => registry.applications[key].targets.dev)) {
        const app = resolveApplication(registry,'dev',key);
        const registryFile = paths.file(catalog.applications.get(key)!.file);
        if (!app.app.actions.includes('publish')) continue;
        await run('build-' + key, tools.node.executablePath, [paths.file('node_modules/vite/bin/vite.js'),'build','--config',paths.file('vite.config.ts')],
            paths.file(app.app.sourcePath), {...env,TYPESER_APPS_FILE:registryFile,TYPESER_ENVIRONMENT:'dev',TYPESER_APPLICATION:key,TYPESER_PUBLISH:'0'});
        javascriptBuilds.push(key);
    }
    const javaBuild = mavenBuildJob(coordinator,tools,env,paths.root);
    assertSelected();
    await coordinator.startup(async () => {
        const maven = await coordinator.add(javaBuild.job);
        if ((await maven.exit(1800000)).code !== 0) throw new Error('build_failed: maven-package; inspect owned local logs');
    });
    coordinator.assertStartup();
    assertSelected();
    if (JSON.stringify(paths.inputs(extra)) !== JSON.stringify(inputs)) throw new Error('build_source_drift: no runtime was started');
    const receipt = {format:selected ? 3 : 2, root:paths.root, runId:coordinator.runId, inputs,
        tools:selected ? selected.provider.provenance : Object.fromEntries(Object.entries(tools as ReturnType<typeof verifiedTools>).map(([id,pin]) => [id,{executable:pin.executablePath,version:pin.version}])),
        dependencyPaths, npmUserConfig:env.NPM_CONFIG_USERCONFIG, npmGlobalConfig:env.NPM_CONFIG_GLOBALCONFIG,
        mavenSettings:paths.file('.local/toolchains/.home/maven-settings.xml'),mavenRepository:paths.file('.local/toolchains/.home/repository'),javascriptBuilds,
        outputDirectory:javaBuild.outputDirectory,testClasses:javaBuild.testClasses,artifact:paths.file(javaBuild.artifactRelative),
        artifactSha256:paths.digest(javaBuild.artifactRelative), publication:'not_performed', database:'not_connected',
        ...(selected ? {kind:'selected-build',scope:selected.intent.scope,providerIdentity:selected.provider.identity,
            pinsetSha256:selected.provider.pinsetSha256,quickStartReady:false,
            buildSettings:Object.fromEntries(['npm-user.npmrc','npm-global.npmrc','maven-settings.xml'].map(name => [name,paths.digest('.local/toolchains/.home/' + name)]))} : {})};
    paths.writeNew(coordinator.directory + (selected ? '/selected-build-receipt.json' : '/build-receipt.json'), receipt);
    coordinator.transition('built');
    return receipt;
}

/** This build-only entry never calls the prepared runtime host or reads dev database settings. */
export async function selectedBuildCommand(root: string, input: unknown): Promise<unknown> {
    const paths = new LauncherPaths(root);
    if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).sort().join(',') !== 'capability,format,selection') throw new Error('selected_envelope_invalid');
    const envelope = input as {format: unknown; capability: unknown; selection: unknown};
    if (envelope.format !== 1 || typeof envelope.capability !== 'string' || !/^[a-f0-9]{64}$/.test(envelope.capability)) throw new Error('selected_envelope_invalid');
    const intent = selectedBuildIntent(paths,envelope.selection);
    if (!intent) return {root:paths.root,status:'cancelled',quickStartReady:false};
    const control = paths.file('secrets/launcher-control.key');
    if (!existsSync(control) || !capabilityMatches(readFileSync(control,'ascii'),envelope.capability)) throw new Error('launcher_control_key_invalid');
    if (await activeRun(paths)) throw new Error('checkout_busy');
    assertBuildSettings(paths);
    const provider = await validateBuildProvider(paths,intent,tools => ownedEnvironment(paths,tools));
    const coordinator = new LauncherCoordinator(paths,envelope.capability);
    await coordinator.listen();
    try {return await buildProject(coordinator,{intent,provider});}
    catch (error) {coordinator.fail(error); throw error;}
    finally {await coordinator.finish();}
}

export async function waitForPreparedStart(paths: LauncherPaths, capability: string, progress: (value: {phase: string; elapsedSeconds: number})=>void,
                                          timeoutMs=900000,pollMs=1000): Promise<Record<string,unknown>> {
    const began=Date.now();let previous='';let lastProgress=0;
    while(true) {
        const active=await activeRun(paths);if(!active)throw new Error('start_owner_unconfirmed: inspect retained state; no second start was attempted');
        const state=await controlRun(paths,active,capability,'status');const phase=String(state.phase);
        if(phase!==previous || Date.now()-lastProgress>=10000) {progress({phase,elapsedSeconds:Math.floor((Date.now()-began)/1000)});previous=phase;lastProgress=Date.now();}
        if(['prepared_complete','prepared_attention','failed','incomplete','stop_incomplete','stopping','stopped'].includes(phase))return state;
        if(Date.now()-began>=timeoutMs)return {...state,phase:'start_outcome_unknown',observedPhase:phase,code:'start_wait_limit: inspect owned state; no Save retry or second startup was attempted',quickStartReady:false};
        await new Promise<void>(resolve=>setTimeout(resolve,Math.min(pollMs,timeoutMs-(Date.now()-began))));
    }
}

export async function managedCommand(root: string, action: string, capability: string, prepared = false,
                                     progress: (value: {phase: string;elapsedSeconds: number})=>void = ()=>{}): Promise<unknown> {
    const paths = new LauncherPaths(root);
    if (!/^[a-f0-9]{64}$/.test(capability) || !['start','status','stop','build'].includes(action)) throw new Error('managed_usage');
    const active = await activeRun(paths);
    if (active) {
        if (action === 'build') throw new Error('checkout_busy: a managed run already owns this root');
        const result=await controlRun(paths, active, capability, action as 'start' | 'status' | 'stop');
        return prepared && action==='start' && result.ok!==false ? waitForPreparedStart(paths,capability,progress) : result;
    }
    if (action === 'status' || action === 'stop') return {root:paths.root, phase:'not_running', quickStartReady:false};
    if (action === 'start') {
        if (prepared) {
            progress({phase:'verifying_tools',elapsedSeconds:0});
            const tools = verifiedTools(paths);
            paths.mkdir('.local/launcher');
            const log = openSync(paths.file('.local/launcher/host-' + randomUUID() + '.log'),'wx',0o600);
            try {
                const child = spawn(tools.node.executablePath,[paths.file('src/tooling/quick-start-host.ts'),paths.root],
                    {cwd:paths.root,env:ownedEnvironment(paths,tools),detached:true,windowsHide:true,stdio:['ignore',log,log,'ipc']});
                let acknowledgement: unknown;
                try { acknowledgement=await new Promise<unknown>((resolve,reject) => {
                    const timer = setTimeout(() => reject(new Error('host_start_unconfirmed: inspect owned active state before another command')),60000);
                    child.once('error',() => { clearTimeout(timer); reject(new Error('host_start_failed')); });
                    child.once('exit',() => { clearTimeout(timer); reject(new Error('host_exited_before_ack')); });
                    child.once('message',message => {clearTimeout(timer); resolve(message);});
                    child.send({root:paths.root,capability});
                }); } finally {
                    // An unconfirmed acknowledgement retains the detached owner, not the client.
                    child.unref(); if (child.connected) child.disconnect();
                }
                const accepted=acknowledgement as {ok?: boolean;root?: string};
                if(!accepted || accepted.ok!==true || accepted.root!==paths.root)return acknowledgement;
                return await waitForPreparedStart(paths,capability,progress);
            } finally { closeSync(log); }
        }
        const plan = devPlan(paths);
        await assertPortsFree(paths,plan.ports);
        readLocalDevSettings(paths.root);
        // Do not bootstrap an arbitrary existing server. The next accepted portion supplies an owned PG target.
        return {root:paths.root, phase:'blocked', code:'DB_TARGET_PENDING', quickStartReady:false,
            message:'Runtime start needs an explicitly prepared and verified format-2 owned PostgreSQL target, PostgreSQL 18+ writable primary and a safe runtime role. The launcher does not force WAL settings. No existing database, port owner or cluster was adopted. Clean installation, first publication and complete stop still require live acceptance.'};
    }
    const coordinator = new LauncherCoordinator(paths, capability);
    await coordinator.listen();
    try { return await buildProject(coordinator); }
    catch (error) { coordinator.fail(error); throw error; }
    finally { await coordinator.finish(); }
}

