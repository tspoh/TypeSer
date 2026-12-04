import {execFile} from 'node:child_process';
import {fstatSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {staticFrontPage, typeSerSources} from '../package-sources.mjs';
import {devClassSourcePlugin} from '../../../dist/vite-class-source.mjs';
import {settings, startDatabase, stopDatabase} from './database.mjs';
import {startHost} from './host.mjs';
import {startOwnedViteServer} from './vite-exit.mjs';

export {startOwnedViteServer};

function isNullStdin() {
    if (process.stdin.isTTY) return false;
    try { return fstatSync(0).isCharacterDevice(); }
    catch { return true; }
}

function isPidAlive(pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code !== 'ESRCH'; }
}

function matchesNpmCommand(commandLine, npmExecPath) {
    if (!commandLine) return false;
    const lower = commandLine.toLowerCase();
    const normalizedExec = npmExecPath.toLowerCase();
    return lower.includes(normalizedExec)
        || lower.includes(path.basename(normalizedExec))
        || /(?:^|[\s"'/\\])npm(?:-cli\.js)?(?:$|[\s"'])/.test(lower);
}

function findNpmAncestorPid(npmExecPath, signal) {
    if (process.platform === 'linux') {
        let cur = process.ppid;
        for (let depth = 0; depth < 6 && cur > 1; depth++) {
            try {
                const cmdline = readFileSync(`/proc/${cur}/cmdline`, 'utf8').replaceAll('\0', ' ');
                if (matchesNpmCommand(cmdline, npmExecPath)) return Promise.resolve(cur);
                const stat = readFileSync(`/proc/${cur}/stat`, 'utf8');
                const rest = stat.slice(stat.lastIndexOf(') ') + 2).trim().split(/\s+/);
                cur = Number(rest[1]);
            } catch {
                return Promise.resolve(null);
            }
        }
        return Promise.resolve(null);
    }
    if (process.platform === 'win32') {
        const systemRoot = process.env.SystemRoot;
        if (!systemRoot) return Promise.resolve(null);
        const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const script = [
            '$cur = [int]$env:TYPESER_CHILD_PID',
            '$target = $env:TYPESER_NPM_EXECPATH.ToLowerInvariant()',
            '$name = [IO.Path]::GetFileName($target)',
            'for ($i = 0; $i -lt 6 -and $cur -gt 0; $i++) {',
            '  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$cur" -ErrorAction SilentlyContinue',
            '  if (-not $p) { break }',
            '  $next = [int]$p.ParentProcessId',
            '  if ($i -gt 0) {',
            '    $cmd = [string]$p.CommandLine',
            '    $lower = $cmd.ToLowerInvariant()',
            '    if ($lower.Contains($target) -or $lower.Contains($name) -or $lower.Contains("npm-cli.js")) {',
            '      [Console]::Out.Write($p.ProcessId); exit 0',
            '    }',
            '  }',
            '  $cur = $next',
            '}',
        ].join('\n');
        return new Promise(resolve => {
            execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
                windowsHide: true,
                encoding: 'utf8',
                signal,
                env: {SystemRoot: systemRoot, TYPESER_CHILD_PID: String(process.pid), TYPESER_NPM_EXECPATH: npmExecPath},
            }, (error, stdout) => {
                if (error) { resolve(null); return; }
                const pid = Number(stdout.trim());
                resolve(Number.isInteger(pid) && pid > 0 && pid !== process.pid ? pid : null);
            });
        });
    }
    return new Promise(resolve => {
        const walk = (cur, depth) => {
            if (depth >= 6 || !Number.isInteger(cur) || cur <= 1 || signal.aborted) { resolve(null); return; }
            execFile('ps', ['-o', 'ppid=,args=', '-p', String(cur)], {encoding: 'utf8', signal}, (error, stdout) => {
                if (error) { resolve(null); return; }
                const line = stdout.trim();
                const match = /^(\d+)\s+([\s\S]+)$/.exec(line);
                if (!match) { resolve(null); return; }
                if (matchesNpmCommand(match[2], npmExecPath)) { resolve(cur); return; }
                walk(Number(match[1]), depth + 1);
            });
        };
        walk(process.ppid, 0);
    });
}

function watchNpmSession(onLost) {
    const npmExecPath = process.env.npm_execpath;
    const managedByNpm = Boolean(npmExecPath && (process.env.npm_lifecycle_event || process.env.npm_command));
    if (!managedByNpm) return {dispose() {}};
    let disposed = false;
    let pollTimer;
    const lookupController = new AbortController();
    const notify = () => { if (!disposed) onLost(); };
    const watchStdin = !isNullStdin();
    if (watchStdin) {
        if (process.stdin.readableEnded || process.stdin.destroyed) {
            queueMicrotask(notify);
        } else {
            process.stdin.once('end', notify);
            process.stdin.once('close', notify);
            process.stdin.resume();
        }
    }
    findNpmAncestorPid(npmExecPath, lookupController.signal).then(npmPid => {
        if (disposed || !npmPid) return;
        if (!isPidAlive(npmPid)) { notify(); return; }
        pollTimer = setInterval(() => {
            if (!isPidAlive(npmPid)) {
                clearInterval(pollTimer);
                pollTimer = undefined;
                notify();
            }
        }, 500);
        pollTimer.unref();
    }).catch(() => {});
    return {
        dispose() {
            disposed = true;
            lookupController.abort();
            if (pollTimer) clearInterval(pollTimer);
            if (watchStdin) {
                process.stdin.off('end', notify);
                process.stdin.off('close', notify);
                process.stdin.pause();
            }
        },
    };
}

function registryFor(root) {
    return JSON.parse(readFileSync(path.join(root, 'typeser-apps.json'), 'utf8'));
}

function siteConfig(root, registry, app) {
    const sources = typeSerSources({configurator: app.requestMode === 'dba'});
    const configuration = path.resolve(root, registry.schemas[app.schema].sourcePath);
    return {...sources, plugins: [...sources.plugins, staticFrontPage(app.requestMode)], configFile: false, envDir: false, root: path.resolve(root, app.sourcePath),
        publicDir: path.resolve(root, app.assets.publicDir),
        cacheDir: path.join(root, 'node_modules/.vite', String(app.targets.dev.entryPointId)),
        resolve: {...sources.resolve, alias: {...sources.resolve.alias,
            '#typeser/configuration': path.join(configuration, 'md.tsx'), '#typeser/forms': path.join(configuration, 'md-forms.tsx')}},
    };
}

export async function buildApplication(project, key) {
    const root = realpathSync.native(project);
    const registry = registryFor(root);
    const apps = Object.entries(registry.applications).filter(([id, app]) =>
        (!key || id === key) && app.targets.dev && !['auth', 'dba'].includes(app.requestMode));
    if (apps.length !== 1) throw new Error('Select a registered application with typeser build <application-key>.');
    const config = siteConfig(root, registry, apps[0][1]);
    await build({...config, build: {...config.build, outDir: path.join(root, 'dist')}});
}

export async function developApplication(project) {
    const root = realpathSync.native(project);
    const plan = settings(root);
    if (!plan.ready) throw new Error('Finish npm create typeser for this directory before running the development application.');
    const registry = registryFor(root);
    const platformRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
    const sites = [];
    const databaseOwner = {};
    let host;
    let started;
    let input;
    let sessionWatch;
    let finish;
    let stopping = false;
    const stopController = new AbortController();
    const stopped = new Promise(resolve => {
        finish = () => {
            if (stopping) return;
            stopping = true;
            stopController.abort(new Error('Development session stopped'));
            resolve();
        };
    });
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
    process.once('SIGHUP', finish);
    try {
        sessionWatch = watchNpmSession(finish);
        if (stopping) return;
        started = startDatabase(root, plan, databaseOwner);
        if (stopping) return;
        try {
            host = await startHost(root, plan, registry, {signal: stopController.signal});
        } catch (error) {
            if (stopping) return;
            throw error;
        }
        if (stopping) return;
        for (const app of Object.values(registry.applications).filter(app => app.targets.dev)) {
            if (stopping) return;
            const port = app.targets.dev.entryPointId;
            const config = siteConfig(root, registry, app);
            const token = app.requestMode === 'dba' ? JSON.parse(readFileSync(path.join(root, 'secrets/dev-secrets.json'), 'utf8')).TYPESER_DEPLOY_TOKEN : '';
            const locations = devClassSourcePlugin({sourceRoot: root, ideaProject: path.basename(root), platformRoot});
            // Host Vite on a TypeSer-owned HTTP server in middlewareMode so Vite never registers
            // its own SIGTERM / stdin-EOF process.exit() handlers while TypeSer owns shutdown.
            const site = await startOwnedViteServer({...config, plugins: [...config.plugins, locations.plugin],
                css: {modules: {generateScopedName: locations.generateScopedName}},
                define: {...config.define, __IS_DEV__: 1, __DEV_TOKEN__: JSON.stringify(token),
                    'import.meta.env.TYPESER_ENVIRONMENT': '"dev"',
                    'import.meta.env.TYPESER_PACKAGE_IMPORTS': '"true"'},
                server: {fs: {allow: [root],
                    deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/secrets/**',
                        root.split(path.sep).join('/').replace(/([*?()[\]{}!])/g, '\\$1') + '/.local/**']}}},
                {host: '127.0.0.1', port});
            sites.push(site);
            console.log(app.name + '  http://localhost:' + (port + 1) + (app.requestMode === 'auth' ? '/' : '/?token=1'));
        }
        if (stopping) return;
        console.log('Press q and Enter, or Ctrl+C, to stop.');
        if (!isNullStdin()) {
            input = createInterface({input: process.stdin, terminal: false});
            input.on('line', line => { if (line.trim().toLowerCase() === 'q') finish(); });
        }
        await Promise.race([
            stopped,
            host.done.then(async () => {
                if (stopping) return;
                // On Windows Ctrl+C, the console signal can reach the shared-console Java child milliseconds before SIGINT runs here.
                await delay(100);
                if (!stopping) throw new Error('The Java host stopped. See .local/host.log');
            }),
        ]);
    } finally {
        sessionWatch?.dispose();
        input?.close();
        process.off('SIGINT', finish);
        process.off('SIGTERM', finish);
        process.off('SIGHUP', finish);
        try { await Promise.all(sites.map(site => site.close())); }
        finally { try { await host?.stop(); } finally { if (started) stopDatabase(root, plan, databaseOwner); } }
    }
}
