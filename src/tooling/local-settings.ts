import {readFileSync, realpathSync, lstatSync, existsSync, openSync, closeSync, writeFileSync, fsyncSync, linkSync, unlinkSync, statSync} from 'node:fs';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {LauncherPaths} from './launcher-paths.ts';
import {physicalToolFile} from './toolchain-provider.ts';

export interface LocalDevSettingsSnapshot {
    values: Readonly<Record<'TYPESER_DATABASE_URL' | 'TYPESER_DATABASE_USER' | 'TYPESER_DATABASE_PASSWORD' | 'TYPESER_DEPLOY_TOKEN', string>>;
    sha256: string;
}

export interface LocalDatabaseSettingsInput {
    host: 'localhost' | '127.0.0.1' | '::1'; port: number; name: string; user: string; password: string;
}

async function privateSettingsCommand(name: 'whoami.exe' | 'icacls.exe', args: string[], root: string): Promise<Buffer> {
    try {
        if (process.platform !== 'win32' || !process.env.SystemRoot) throw new Error();
        const executable = physicalToolFile(path.join(process.env.SystemRoot, 'System32', name));
        return await new Promise<Buffer>((resolve, reject) => {
            execFile(executable, args, {cwd: root, windowsHide: true, timeout: 10000, maxBuffer: 131072, encoding: 'buffer',
                env: {SystemRoot: process.env.SystemRoot, WINDIR: process.env.SystemRoot, PATH: path.join(process.env.SystemRoot!, 'System32')}},
            (error, stdout) => error ? reject(new Error('settings_private_acl_required')) : resolve(stdout));
        });
    } catch { throw new Error('settings_private_acl_required'); }
}

/** Explicit setup only. Existing settings are parsed by the unchanged loader and never overwritten. */
export async function setupLocalDevSettings(root: string, input?: LocalDatabaseSettingsInput): Promise<{status: 'created' | 'reused'; file: string}> {
    const paths = new LauncherPaths(root), relative = 'secrets/dev-secrets.json';
    if (existsSync(paths.file(relative))) {
        readLocalDevSettingsSnapshot(paths.root);
        return {status: 'reused', file: paths.file(relative)};
    }
    if (!input || Object.keys(input).sort().join(',') !== 'host,name,password,port,user'
        || !['localhost','127.0.0.1','::1'].includes(input.host) || !Number.isSafeInteger(input.port) || input.port < 1 || input.port > 65535
        || typeof input.name !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(input.name)
        || [input.user,input.password].some(value => typeof value !== 'string' || !value.trim() || /^<[^>]+>$/.test(value))) throw new Error('settings_input_invalid');
    // whoami output may use the console code page; only its final ASCII SID is consumed.
    const user = (await privateSettingsCommand('whoami.exe', ['/user','/fo','csv','/nh'], paths.root)).toString('latin1').trim();
    const sid = /,"(S-[0-9]+(?:-[0-9]+)+)"$/.exec(user)?.[1];
    if (!sid) throw new Error('settings_private_acl_required');
    paths.mkdir('secrets');
    const temporary = 'secrets/.dev-secrets-' + randomUUID() + '.tmp', acl = 'secrets/.dev-secrets-acl-' + randomUUID() + '.tmp';
    const file = paths.file(temporary), exportFile = paths.file(acl);
    let fd: number | undefined, installed = false;
    try {
        fd = openSync(file, 'wx', 0o600); // Empty until the private Windows ACL has been confirmed.
        await privateSettingsCommand('icacls.exe', [file,'/setowner','*'+sid,'/q'], paths.root);
        await privateSettingsCommand('icacls.exe', [file,'/inheritance:r','/grant:r','*'+sid+':(F)','/q'], paths.root);
        await privateSettingsCommand('icacls.exe', [file,'/save',exportFile,'/q'], paths.root);
        const lines = readFileSync(paths.file(acl)).toString('utf16le').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
        if (lines.length !== 2 || lines[0] !== path.basename(file)
            || !['D:P(A;;FA;;;'+sid+')','D:PAI(A;;FA;;;'+sid+')'].includes(lines[1])) throw new Error('settings_private_acl_required');
        const values = {TYPESER_DATABASE_URL:'jdbc:postgresql://'+(input.host === '::1' ? '[::1]' : input.host)+':'+input.port+'/'+input.name,
            TYPESER_DATABASE_USER:input.user, TYPESER_DATABASE_PASSWORD:input.password, TYPESER_DEPLOY_TOKEN:randomBytes(32).toString('hex')};
        const bytes = Buffer.from(JSON.stringify(values, null, 2)+'\n', 'utf8');
        writeFileSync(fd, bytes); fsyncSync(fd); closeSync(fd); fd = undefined;
        const before = statSync(paths.file(temporary));
        // An exclusive same-volume link publishes the complete ACL-protected file. Unlike
        // rename on Windows, it cannot replace a file that appeared after the earlier check.
        linkSync(paths.file(temporary), paths.file(relative));
        installed = true;
        const after = statSync(paths.file(relative));
        if (before.dev !== after.dev || before.ino !== after.ino || after.nlink !== 2
            || readLocalDevSettingsSnapshot(paths.root).sha256 !== createHash('sha256').update(bytes).digest('hex')) throw new Error('settings_install_unconfirmed');
        unlinkSync(paths.file(temporary));
        return {status:'created',file:paths.file(relative)};
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('settings_race');
        if (error instanceof Error && ['settings_private_acl_required','settings_install_unconfirmed'].includes(error.message)) throw error;
        throw new Error(installed ? 'settings_install_unconfirmed' : 'settings_install_failed');
    } finally {
        if (fd !== undefined) closeSync(fd);
        if (existsSync(paths.file(acl))) unlinkSync(paths.file(acl));
        // A failed install retains its private staging file. Never remove another writer's destination.
    }
}

/** Read private dev inputs from this physical checkout, independent of the working directory. */
export function readLocalDevSettings(root = fileURLToPath(new URL('../../', import.meta.url))): Record<
    'TYPESER_DATABASE_URL' | 'TYPESER_DATABASE_USER' | 'TYPESER_DATABASE_PASSWORD' | 'TYPESER_DEPLOY_TOKEN', string> {
    return {...readLocalDevSettingsSnapshot(root).values};
}

/** The parser and identity consume the same single buffer; callers never hash a second read. */
export function readLocalDevSettingsSnapshot(root = fileURLToPath(new URL('../../', import.meta.url))): LocalDevSettingsSnapshot {
    try {
        root = path.resolve(root);
        const directory = path.join(root, 'secrets');
        const file = path.join(directory, 'dev-secrets.json');
        if (realpathSync(root) !== root || realpathSync(directory) !== directory
            || !lstatSync(file).isFile() || realpathSync(file) !== file) throw new Error();
        const bytes = readFileSync(file);
        const json: unknown = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
        const keys = ['TYPESER_DATABASE_URL', 'TYPESER_DATABASE_USER', 'TYPESER_DATABASE_PASSWORD', 'TYPESER_DEPLOY_TOKEN'] as const;
        if (json === null || typeof json !== 'object' || Array.isArray(json)
            || Object.keys(json).length !== keys.length) throw new Error();
        const result = {} as Record<typeof keys[number], string>;
        for (const key of keys) {
            const value: unknown = Object.hasOwn(json, key) ? Reflect.get(json, key) : undefined;
            if (typeof value !== 'string' || !value.trim() || /^<[^>]+>$/.test(value)) throw new Error();
            result[key] = value;
        }
        return {values:Object.freeze(result), sha256:createHash('sha256').update(bytes).digest('hex')};
    } catch {
        // JSON parser errors can contain values; never expose their text or cause.
        throw new Error('Create a valid physical secrets/dev-secrets.json from dev-secrets.example.json (four nonblank string values)');
    }
}

export function localDeployToken(environment: string, root?: string): string {
    if (environment === 'dev') return readLocalDevSettingsSnapshot(root).values.TYPESER_DEPLOY_TOKEN;
    // QA and production retain their existing, explicitly configured environment input.
    const token = process.env.TYPESER_DEPLOY_TOKEN;
    if (!token?.trim()) throw new Error('Set TYPESER_DEPLOY_TOKEN for a protected authoring operation');
    return token;
}
