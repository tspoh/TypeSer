import {existsSync, lstatSync, readFileSync, realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import * as path from 'node:path';
import {LauncherPaths, verifiedManagedTool, type ToolPin} from './launcher-paths.ts';
import type {SelectedBuildIntent} from './startup-selection.ts';

export type BuildToolId = 'node' | 'java' | 'maven';
export interface BuildToolPaths {
    node: {executablePath: string; directoryPath: string; npmCliPath?: string};
    java: {executablePath: string; directoryPath: string};
    maven: {directoryPath: string; bootstrapJar?: string};
}
export interface ToolProbeJob {executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv}
export interface ToolProbeResult {code: number | null; stdout: string; stderr: string}
export type ToolProbe = (job: ToolProbeJob) => Promise<ToolProbeResult>;
export interface BuildToolIdentity {
    kind: 'managed' | 'existing'; id: BuildToolId; executablePath: string; directoryPath: string;
    files: Record<string, string>; versions: Record<string, string>; installationReceiptSha256?: string;
}
export interface ValidatedBuildProvider {
    root: string; pinsetSha256: string; identity: string;
    tools: BuildToolPaths & {node: {executablePath: string; directoryPath: string; npmCliPath: string}};
    provenance: {node: BuildToolIdentity; java: BuildToolIdentity; maven: BuildToolIdentity};
}

/** Classification never validates an installation and never turns a managed failure into existing. */
export function classifySelectedTool(root: string, id: BuildToolId, selected: string, pins: readonly ToolPin[]):
    {kind: 'managed' | 'existing'; id: BuildToolId; executablePath: string; directoryPath: string} {
    if (!/^[A-Za-z]:[\\/]/.test(selected) || /[\x00-\x1f]/.test(selected)
        || selected.split(/[\\/]/).some(part => part === '..')) throw new Error('selected_tool_path_invalid');
    const executablePath = path.win32.resolve(selected);
    const namespace = path.win32.join(path.win32.resolve(root), '.local/toolchains');
    const normalized = executablePath.toLowerCase();
    if (normalized === namespace.toLowerCase() || normalized.startsWith(namespace.toLowerCase() + '\\')) {
        const candidates = pins.filter(pin => pin.id === id);
        if (candidates.length !== 1) throw new Error('pinset_invalid');
        const pin = candidates[0], directoryPath = path.win32.join(namespace, pin.directory);
        if (normalized !== path.win32.join(directoryPath, pin.executable).toLowerCase()) throw new Error('managed_tool_path_mismatch');
        return {kind: 'managed', id, executablePath, directoryPath};
    }
    if (normalized.includes('\\.local\\toolchains\\')) throw new Error('foreign_managed_tool_namespace');
    const base = path.win32.basename(executablePath).toLowerCase();
    if (base !== (id === 'node' ? 'node.exe' : id === 'java' ? 'java.exe' : 'mvn.cmd')) throw new Error('selected_tool_layout_invalid');
    const parent = path.win32.dirname(executablePath);
    if (id !== 'node' && path.win32.basename(parent).toLowerCase() !== 'bin') throw new Error('selected_tool_layout_invalid');
    return {kind: 'existing', id, executablePath, directoryPath: id === 'node' ? parent : path.win32.dirname(parent)};
}

/** Explicit external installation paths are checked without another checkout or private-profile discovery. */
export function physicalToolFile(file: string): string {
    const full = path.resolve(file);
    let cursor = path.parse(full).root;
    try {
        for (const part of full.slice(cursor.length).split(path.sep)) {
            if (!part) continue;
            cursor = path.join(cursor, part);
            if (lstatSync(cursor).isSymbolicLink() || realpathSync.native(cursor).toLowerCase() !== cursor.toLowerCase()) throw new Error('selected_tool_linked_path');
        }
        if (!lstatSync(full).isFile()) throw new Error('selected_tool_file_required');
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') throw new Error('selected_tool_missing');
        if (code === 'EACCES' || code === 'EPERM') throw new Error('selected_tool_access_refused');
        throw error;
    }
    return full;
}

export function toolFileDigest(file: string): string {
    try {return createHash('sha256').update(readFileSync(physicalToolFile(file))).digest('hex');}
    catch (error) {if ((error as NodeJS.ErrnoException).code) throw new Error('selected_tool_access_refused'); throw error;}
}

/** Version probes capture bounded output. Unknown completion is retained, never killed or retried. */
export async function probeBuildTool(job: ToolProbeJob): Promise<ToolProbeResult> {
    return new Promise((resolve, reject) => {
        let child: ReturnType<typeof spawn>;
        try {child = spawn(job.executable, job.args, {cwd: job.cwd, env: job.env, windowsHide: true, stdio: ['ignore','pipe','pipe']});}
        catch {reject(new Error('tool_probe_refused')); return;}
        let completed = false, bytes = 0;
        const stdout: Buffer[] = [], stderr: Buffer[] = [];
        const fail = (code: string) => {
            if (completed) return;
            completed = true; clearTimeout(timer);
            child.stdout?.destroy(); child.stderr?.destroy(); child.unref();
            reject(new Error(code));
        };
        const collect = (chunks: Buffer[], value: Buffer) => {bytes += value.length; if (bytes > 65536) fail('tool_probe_output_invalid'); else chunks.push(value);};
        const timer = setTimeout(() => fail('tool_probe_outcome_unknown'), 10000);
        child.stdout?.on('data', chunk => collect(stdout, chunk)); child.stderr?.on('data', chunk => collect(stderr, chunk));
        child.once('error', () => fail('tool_probe_refused'));
        child.once('close', code => {
            if (completed) return; completed = true; clearTimeout(timer);
            resolve({code, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8')});
        });
    });
}

/** The existing Maven job and version probe share these explicit classworlds/settings arguments. */
export function mavenArguments(paths: LauncherPaths, tools: BuildToolPaths, project: string,
                               goal: 'package' | '--version', outputDirectory?: string): string[] {
    if (!tools.maven.bootstrapJar) throw new Error('pinset_invalid');
    const home = paths.file('.local/toolchains/.home');
    const settings = paths.file('.local/toolchains/.home/maven-settings.xml');
    const repository = paths.mkdir('.local/toolchains/.home/repository');
    const result = ['-Duser.home=' + home, '-Dclassworlds.conf=' + path.join(tools.maven.directoryPath,'bin','m2.conf'),
        '-Dmaven.home=' + tools.maven.directoryPath, '-Dmaven.multiModuleProjectDirectory=' + project,
        '-classpath', path.join(tools.maven.directoryPath,tools.maven.bootstrapJar),
        'org.codehaus.plexus.classworlds.launcher.Launcher', '-B', '-ntp', '-s', settings, '-gs', settings,
        '-Dmaven.repo.local=' + repository, '-Duser.home=' + home];
    if (goal === 'package') {
        if (!outputDirectory) throw new Error('build_output_required');
        result.push('-Dbuild.typeser.directory=' + outputDirectory);
    }
    result.push(goal); return result;
}

export function buildProviderIdentity(provider: Pick<ValidatedBuildProvider,'root' | 'pinsetSha256' | 'tools' | 'provenance'>): string {
    return createHash('sha256').update(JSON.stringify({root: provider.root, pinsetSha256: provider.pinsetSha256,
        tools: provider.tools, provenance: provider.provenance})).digest('hex');
}

export function assertBuildProviderCurrent(paths: LauncherPaths, provider: ValidatedBuildProvider): void {
    if (provider.root !== paths.root || provider.pinsetSha256 !== paths.digest('scripts/toolchains/windows-x64.json')
        || provider.identity !== buildProviderIdentity(provider)) throw new Error('build_provider_identity_mismatch');
    const pins = paths.read<{tools: ToolPin[]}>('scripts/toolchains/windows-x64.json').tools;
    for (const id of ['node','java','maven'] as const) {
        const fact = provider.provenance[id], classified = classifySelectedTool(paths.root, id, fact.executablePath, pins);
        if (classified.kind !== fact.kind || classified.directoryPath.toLowerCase() !== fact.directoryPath.toLowerCase()) throw new Error('build_provider_identity_mismatch');
        if (fact.kind === 'managed') {
            const managed = verifiedManagedTool(paths,id);
            if (managed.executablePath.toLowerCase() !== fact.executablePath.toLowerCase()
                || fact.installationReceiptSha256 !== paths.digest('.local/toolchains/' + managed.directory + '/.installation.json')) throw new Error('build_provider_identity_mismatch');
        }
        for (const [file, expected] of Object.entries(fact.files)) if (toolFileDigest(file) !== expected) throw new Error('build_provider_identity_drift');
    }
    if (provider.tools.node.executablePath.toLowerCase() !== process.execPath.toLowerCase()) throw new Error('selected_node_identity_mismatch');
}

/** Separate provenance per tool; no receipt failure is caught to try another provider. */
export async function validateBuildProvider(paths: LauncherPaths, intent: SelectedBuildIntent,
    environment: (tools: BuildToolPaths) => NodeJS.ProcessEnv, probe: ToolProbe = probeBuildTool): Promise<ValidatedBuildProvider> {
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('selected_platform_unsupported');
    const pinset = paths.read<{format: number; tools: ToolPin[]}>('scripts/toolchains/windows-x64.json');
    if (pinset.format !== 1 || pinset.tools.length !== 4 || new Set(pinset.tools.map(pin => pin.id)).size !== 4) throw new Error('pinset_invalid');
    const choices = {} as Record<BuildToolId, ReturnType<typeof classifySelectedTool>>;
    const provenance = {} as ValidatedBuildProvider['provenance'];
    for (const id of ['node','java','maven'] as const) {
        const choice = classifySelectedTool(paths.root,id,intent.tools[id],pinset.tools); choices[id] = choice;
        let installationReceiptSha256: string | undefined;
        if (choice.kind === 'managed') {
            const managed = verifiedManagedTool(paths,id);
            if (managed.executablePath.toLowerCase() !== choice.executablePath.toLowerCase()) throw new Error('managed_tool_path_mismatch');
            installationReceiptSha256 = paths.digest('.local/toolchains/' + managed.directory + '/.installation.json');
        }
        physicalToolFile(choice.executablePath);
        provenance[id] = {...choice, files: {}, versions: {}, ...(installationReceiptSha256 ? {installationReceiptSha256} : {})};
    }
    if (choices.node.executablePath.toLowerCase() !== process.execPath.toLowerCase()) throw new Error('selected_node_identity_mismatch');
    const maven = pinset.tools.find(pin => pin.id === 'maven'), node = pinset.tools.find(pin => pin.id === 'node'), java = pinset.tools.find(pin => pin.id === 'java');
    if (!maven?.bootstrapJar || !node?.npmVersion || !node.runtimeVersion || !java?.runtimeVersion || !maven.runtimeVersion) throw new Error('pinset_invalid');
    const tools: ValidatedBuildProvider['tools'] = {
        node: {executablePath: choices.node.executablePath, directoryPath: choices.node.directoryPath,
            npmCliPath: path.join(choices.node.directoryPath,'node_modules/npm/bin/npm-cli.js')},
        java: {executablePath: choices.java.executablePath, directoryPath: choices.java.directoryPath},
        maven: {directoryPath: choices.maven.directoryPath, bootstrapJar: maven.bootstrapJar},
    };
    if (tools.node.npmCliPath.toLowerCase() !== intent.npmCli.toLowerCase()) throw new Error('selected_npm_layout_invalid');
    for (const [id, files] of [
        ['node',[tools.node.executablePath,tools.node.npmCliPath,path.join(tools.node.directoryPath,'node_modules/npm/package.json')]],
        ['java',[tools.java.executablePath,path.join(tools.java.directoryPath,'bin/javac.exe')]],
        ['maven',[choices.maven.executablePath,path.join(tools.maven.directoryPath,'bin/m2.conf'),path.join(tools.maven.directoryPath,maven.bootstrapJar)]],
    ] as const) for (const file of files) provenance[id].files[file] = toolFileDigest(file);
    const env = environment(tools);
    const quote = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const required = async (id: BuildToolId, label: string, executable: string, args: string[], pattern: RegExp, version: string) => {
        let result: ToolProbeResult;
        try {result = await probe({executable,args,cwd:paths.root,env});}
        catch (error) {
            if (error instanceof Error && ['tool_probe_outcome_unknown','tool_probe_output_invalid'].includes(error.message)) throw error;
            throw new Error('tool_probe_refused');
        }
        if (result.code !== 0) throw new Error('tool_probe_failed');
        if (!pattern.test((result.stdout + '\n' + result.stderr).replace(/\x1b\[[0-9;]*m/g,''))) throw new Error('tool_version_mismatch');
        provenance[id].versions[label] = version;
    };
    await required('node','node',tools.node.executablePath,['--version'],new RegExp('^v'+quote(node.runtimeVersion)+'\\s*$'),node.runtimeVersion);
    await required('node','npm',tools.node.executablePath,[tools.node.npmCliPath,'--version'],new RegExp('^'+quote(node.npmVersion)+'\\s*$'),node.npmVersion);
    await required('java','java',tools.java.executablePath,['-version'],new RegExp('version "'+quote(java.runtimeVersion)+'"[\\s\\S]*64-Bit'),java.runtimeVersion);
    await required('java','javac',path.join(tools.java.directoryPath,'bin/javac.exe'),['--version'],new RegExp('^javac '+quote(java.runtimeVersion)+'\\s*$'),java.runtimeVersion);
    await required('maven','maven',tools.java.executablePath,mavenArguments(paths,tools,paths.root,'--version'),new RegExp('(?:^|\\n)Apache Maven '+quote(maven.runtimeVersion)+'(?:\\s|\\()'),maven.runtimeVersion);
    const provider: ValidatedBuildProvider = {root: paths.root, pinsetSha256: paths.digest('scripts/toolchains/windows-x64.json'),
        tools, provenance, identity: ''};
    provider.identity = buildProviderIdentity(provider);
    assertBuildProviderCurrent(paths,provider); return provider;
}
