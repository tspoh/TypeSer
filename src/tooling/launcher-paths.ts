import {closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {createRequire} from 'node:module';

/** All mutable state belongs to one physical checkout, never a discovered parent. */
export class LauncherPaths {
    readonly root: string;
    constructor(root: string) {
        this.root = path.resolve(root);
        this.physical(this.root);
        if (!existsSync(this.file('pom.xml')) || !existsSync(this.file('common-resources/typeser-demo-apps.json'))) {
            throw new Error('checkout_invalid: expected this physical source checkout');
        }
    }
    physical(file: string): string {
        const full = path.resolve(file);
        if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error('path_outside_checkout');
        let cursor = path.parse(full).root;
        for (const part of full.slice(cursor.length).split(path.sep)) {
            if (!part) continue;
            cursor = path.join(cursor, part);
            try {
                const item = lstatSync(cursor);
                if (item.isSymbolicLink() || realpathSync(cursor).toLowerCase() !== cursor.toLowerCase()) throw new Error('linked_path');
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
        }
        return full;
    }
    file(relative: string): string {
        if (!relative || path.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(p => !p || p === '.' || p === '..' || /[:\x00-\x1f]/.test(p))) {
            throw new Error('invalid_relative_path');
        }
        return this.physical(path.join(this.root, ...relative.split('/')));
    }
    mkdir(relative: string): string {
        const full = this.file(relative);
        let cursor = this.root;
        for (const part of path.relative(this.root, full).split(path.sep)) {
            cursor = this.physical(path.join(cursor, part));
            if (!existsSync(cursor)) mkdirSync(cursor);
            if (!lstatSync(cursor).isDirectory()) throw new Error('directory_obstructed');
        }
        return this.physical(full);
    }
    read<T>(relative: string): T {
        const file = this.file(relative);
        if (!lstatSync(file).isFile()) throw new Error('file_required');
        try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(readFileSync(file))) as T; }
        catch { throw new Error('state_invalid: JSON content was not printed'); }
    }
    writeNew(relative: string, value: unknown): void {
        const file = this.file(relative);
        const fd = openSync(file, 'wx', 0o600);
        try { writeFileSync(fd, JSON.stringify(value, null, 2) + '\n', 'utf8'); fsyncSync(fd); }
        finally { closeSync(fd); }
    }
    updateRun(relative: string, value: {root: string; runId: string}): void {
        if (existsSync(this.file(relative))) {
            const old = this.read<{root: string; runId: string}>(relative);
            if (old.root !== this.root || old.runId !== value.runId) throw new Error('state_owner_mismatch');
        }
        const temporary = relative + '.' + randomUUID() + '.tmp';
        this.writeNew(temporary, value);
        renameSync(this.file(temporary), this.file(relative));
    }
    removeActive(runId: string): void {
        const file = '.local/launcher/active.json';
        const old = this.read<{root: string; runId: string}>(file);
        if (old.root !== this.root || old.runId !== runId) throw new Error('state_owner_mismatch');
        unlinkSync(this.file(file));
    }
    digest(relative: string): string {
        return createHash('sha256').update(readFileSync(this.file(relative))).digest('hex');
    }
    pipe(): string {
        const id = createHash('sha256').update(this.root.toLowerCase()).digest('hex').slice(0, 32);
        return process.platform === 'win32' ? `\\\\.\\pipe\\typeser-${id}` : this.file(`.local/launcher/${id}.sock`);
    }
    inputRoots(extra: readonly string[] = []): string[] {
        const base = ['package.json','package-lock.json','pom.xml','common-resources/typeser-demo-apps.json','vite.config.ts','tsconfig.json','tsconfig.node.json','scripts','src'];
        if (existsSync(this.file('solutions.demo'))) base.push('solutions.demo');
        return [...base, ...extra.filter(file => !base.some(root => file === root || file.startsWith(root + '/')))];
    }
    inputs(extra: readonly string[] = []): Record<string, string> {
        const result: Record<string, string> = {};
        const walk = (relative: string) => {
            const file = this.file(relative);
            const item = lstatSync(file);
            if (item.isDirectory()) {
                for (const name of readdirSync(file).sort()) {
                    // Exclude before inspecting an entry, including nested output/private directories.
                    if (['.local','.git','.planning','secrets','target','node_modules','dist'].includes(name)) continue;
                    // Protected profile files are private inputs, not dev build/source inventory.
                    if (relative === 'src/java-resources' && name.startsWith('application-') && name.endsWith('.yml') && name !== 'application-dev.yml') continue;
                    walk(relative + '/' + name);
                }
            } else if (item.isFile()) result[relative] = this.digest(relative);
            else throw new Error('unsupported_source_entry');
        };
        for (const name of this.inputRoots(extra)) walk(name);
        return result;
    }
    dependencyPaths(): Record<string, string> {
        const modules = this.file('node_modules');
        const require = createRequire(this.file('package.json'));
        const result: Record<string, string> = {};
        for (const name of ['vite','typescript','@babel/parser','react','react-dom','terser']) {
            const own = this.file('node_modules/' + name);
            if (!existsSync(own) || !lstatSync(own).isDirectory()) throw new Error(`own_dependency_missing: ${name}; run the managed build; parent modules are forbidden`);
            const resolved = this.physical(require.resolve(name));
            if (!resolved.startsWith(modules + path.sep)) throw new Error('dependency_outside_checkout');
            result[name] = resolved;
        }
        return result;
    }
}

export interface ToolPin {
    id: 'node' | 'java' | 'maven' | 'postgresql'; version: string; directory: string;
    executable: string; bootstrapJar?: string; checksum: string;
    runtimeVersion: string; npmVersion?: string;
}

export function verifiedManagedTool(paths: LauncherPaths, id: ToolPin['id']): ToolPin & {executablePath: string; directoryPath: string} {
    const pins = paths.read<{format: number; tools: ToolPin[]}>('scripts/toolchains/windows-x64.json');
    const hash = paths.digest('scripts/toolchains/windows-x64.json');
    if (pins.format !== 1 || pins.tools.length !== 4 || new Set(pins.tools.map(pin => pin.id)).size !== 4
        || pins.tools.some(pin => !['node','java','maven','postgresql'].includes(pin.id))) throw new Error('pinset_invalid');
    const pin = pins.tools.find(pin => pin.id === id);
    if (!pin) throw new Error('pinset_invalid');
    const directory = '.local/toolchains/' + pin.directory;
    if (!existsSync(paths.file(directory + '/.installation.json'))) throw new Error('installation_unverified');
    const receipt = paths.read<{pinsetHash: string; archiveChecksum: string; id: string; version: string; files: {path: string; sha256: string}[]}>(directory + '/.installation.json');
    if (receipt.pinsetHash !== hash || receipt.id !== pin.id || receipt.version !== pin.version || receipt.archiveChecksum !== pin.checksum || !receipt.files.length) throw new Error('installation_unverified');
    const expected = new Set<string>();
    for (const item of receipt.files) {
        if (expected.has(item.path.toLowerCase()) || !/^[a-f0-9]{64}$/.test(item.sha256) || paths.digest(directory + '/' + item.path) !== item.sha256) throw new Error('installation_modified');
        expected.add(item.path.toLowerCase());
    }
    const inspect = (relative: string) => {
        for (const name of readdirSync(paths.file(relative))) {
            const file = relative + '/' + name;
            const item = lstatSync(paths.file(file));
            if (item.isDirectory()) inspect(file);
            else if (!item.isFile() || (file !== directory + '/.installation.json' && !expected.has(file.slice(directory.length + 1).toLowerCase()))) throw new Error('installation_modified');
        }
    };
    inspect(directory);
    const result = {...pin, executablePath: paths.file(directory + '/' + pin.executable), directoryPath: paths.file(directory)};
    if (id === 'node' && result.executablePath.toLowerCase() !== process.execPath.toLowerCase()) throw new Error('node_outside_checkout');
    return result;
}

export function verifiedTools(paths: LauncherPaths): Record<ToolPin['id'], ToolPin & {executablePath: string; directoryPath: string}> {
    const result = {} as ReturnType<typeof verifiedTools>;
    for (const id of ['node','java','maven','postgresql'] as const) result[id] = verifiedManagedTool(paths, id);
    return result;
}
