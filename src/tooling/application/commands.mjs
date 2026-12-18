import {execFile} from 'node:child_process';
import {existsSync, fstatSync, mkdtempSync, readFileSync, realpathSync, rmSync} from 'node:fs';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {configuratorSourceDefines, staticFrontPage, typeSerSources} from '../package-sources.mjs';
import {devClassSourcePlugin} from '../../../dist/vite-class-source.mjs';
import {settings, startDatabase, stopDatabase} from './database.mjs';
import {buildScratchDirectory, publishStagedDist} from './dist-publication.mjs';
import {startHost} from './host.mjs';
import {isMcpApplication, isProjectMcpEnabled} from './mcp.mjs';
import {startOwnedViteServer} from './vite-exit.mjs';

export {publishStagedDist, startOwnedViteServer};

function isNullStdin() {
    if (process.stdin.isTTY) return false;
    try { return fstatSync(0).isCharacterDevice(); }
    catch { return true; }
}

function isPidAlive(pid) {
    try { process.kill(pid, 0); }
    catch (error) { return error.code !== 'ESRCH'; }
    if (process.platform === 'linux') {
        try {
            const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
            const closeParen = stat.lastIndexOf(') ');
            if (closeParen !== -1) {
                const state = stat.slice(closeParen + 2).split(' ')[0];
                if (state === 'Z' || state === 'X' || state === 'x') return false;
            }
        } catch (error) {
            if (error.code === 'ENOENT') return false;
        }
    }
    return true;
}

function matchesNpmCommand(commandLine, npmExecPath) {
    if (!commandLine) return false;
    const lower = commandLine.toLowerCase();
    const normalizedExec = npmExecPath.toLowerCase();
    return lower.includes(normalizedExec)
        || lower.includes(path.basename(normalizedExec))
        || /(?:^|[\s"'/\\])npm(?:-cli\.js)?(?:$|[\s"'])/.test(lower);
}

const WRAPPER_PROCESS_NAMES = new Set([
    'cmd.exe', 'powershell.exe', 'pwsh.exe', 'sh.exe', 'bash.exe', 'dash.exe', 'zsh.exe', 'node.exe',
    'sh', 'bash', 'dash', 'zsh', 'pwsh', 'node',
]);

function findNpmAncestorPid(npmExecPath, signal) {
    if (process.platform === 'linux') {
        let cur = process.ppid;
        let wrappersOnly = true;
        for (let depth = 0; depth < 6 && cur > 1; depth++) {
            try {
                const cmdline = readFileSync(`/proc/${cur}/cmdline`, 'utf8').replaceAll('\0', ' ');
                if (matchesNpmCommand(cmdline, npmExecPath)) return Promise.resolve({status: 'found', pid: cur});
                const stat = readFileSync(`/proc/${cur}/stat`, 'utf8');
                const openParen = stat.indexOf('(');
                const closeParen = stat.lastIndexOf(') ');
                const comm = openParen !== -1 && closeParen > openParen ? stat.slice(openParen + 1, closeParen).toLowerCase() : '';
                if (!WRAPPER_PROCESS_NAMES.has(comm)) wrappersOnly = false;
                const rest = stat.slice(closeParen + 2).trim().split(/\s+/);
                const next = Number(rest[1]);
                if (next === cur) break;
                cur = next;
            } catch (error) {
                if (error.code === 'ENOENT' && wrappersOnly && !isPidAlive(cur)) return Promise.resolve({status: 'exited'});
                return Promise.resolve({status: 'none'});
            }
        }
        return Promise.resolve({status: 'none'});
    }
    if (process.platform === 'win32') {
        const startPid = Number.isInteger(process.ppid) && process.ppid > 0 ? process.ppid : process.pid;
        if (startPid !== process.pid && !isPidAlive(startPid)) return Promise.resolve({status: 'exited'});
        const systemRoot = process.env.SystemRoot;
        if (!systemRoot) return Promise.resolve({status: 'none'});
        const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        // Single System.Management WMI snapshot avoids loading CimCmdlets and per-hop CIM round-trips,
        // and distinguishes a missing launcher/npm ancestor ("exited:") from an unrelated process tree.
        const script = [
            '$cur = [int]$env:TYPESER_START_PID',
            '$skipFirst = $env:TYPESER_SKIP_FIRST -eq "1"',
            '$target = $env:TYPESER_NPM_EXECPATH.ToLowerInvariant()',
            '$targetBack = $target.Replace("/", "\\")',
            '$name = [IO.Path]::GetFileName($target)',
            '$wrappers = @("cmd.exe","powershell.exe","pwsh.exe","sh.exe","bash.exe","dash.exe","zsh.exe","node.exe")',
            '$searcher = [Management.ManagementObjectSearcher]::new("SELECT ProcessId, ParentProcessId, Name, CommandLine FROM Win32_Process")',
            '$map = @{}',
            'try {',
            '  foreach ($proc in $searcher.Get()) {',
            '    $map[[int]$proc["ProcessId"]] = @([int]$proc["ParentProcessId"], [string]$proc["Name"], [string]$proc["CommandLine"])',
            '    $proc.Dispose()',
            '  }',
            '} finally { $searcher.Dispose() }',
            '$wrappersOnly = $true',
            'for ($i = 0; $i -lt 6 -and $cur -gt 0; $i++) {',
            '  if (-not $map.ContainsKey($cur)) {',
            '    if ($wrappersOnly -and (-not $skipFirst -or $i -gt 0)) { [Console]::Out.Write("exited:" + $cur) }',
            '    exit 0',
            '  }',
            '  $entry = $map[$cur]',
            '  $next = $entry[0]',
            '  $procName = $entry[1].ToLowerInvariant()',
            '  if (-not $skipFirst -or $i -gt 0) {',
            '    $lower = $entry[2].ToLowerInvariant()',
            '    if ($lower.Contains($target) -or $lower.Contains($targetBack) -or $lower.Contains($name) -or $lower.Contains("npm-cli.js")) {',
            '      [Console]::Out.Write("found:" + $cur); exit 0',
            '    }',
            '    if ($wrappers -notcontains $procName) { $wrappersOnly = $false }',
            '  }',
            '  if ($next -eq $cur) { break }',
            '  $cur = $next',
            '}',
        ].join('\n');
        return new Promise(resolve => {
            execFile(powershell, ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-Command', script], {
                windowsHide: true,
                encoding: 'utf8',
                signal,
                env: {
                    SystemRoot: systemRoot,
                    TYPESER_START_PID: String(startPid),
                    TYPESER_SKIP_FIRST: startPid === process.pid ? '1' : '0',
                    TYPESER_NPM_EXECPATH: npmExecPath,
                },
            }, (error, stdout) => {
                if (error) { resolve({status: 'none'}); return; }
                const out = stdout.trim();
                if (out.startsWith('found:')) {
                    const pid = Number(out.slice(6));
                    resolve(Number.isInteger(pid) && pid > 0 && pid !== process.pid ? {status: 'found', pid} : {status: 'none'});
                    return;
                }
                if (out.startsWith('exited:')) {
                    const pid = Number(out.slice(7));
                    resolve(Number.isInteger(pid) && pid > 0 && pid !== process.pid ? {status: 'exited'} : {status: 'none'});
                    return;
                }
                resolve({status: 'none'});
            });
        });
    }
    return new Promise(resolve => {
        const walk = (cur, depth, wrappersOnly) => {
            if (depth >= 6 || !Number.isInteger(cur) || cur <= 1 || signal.aborted) { resolve({status: 'none'}); return; }
            execFile('ps', ['-o', 'ppid=,args=', '-p', String(cur)], {encoding: 'utf8', signal}, (error, stdout) => {
                if (error) {
                    resolve(!signal.aborted && wrappersOnly && !isPidAlive(cur) ? {status: 'exited'} : {status: 'none'});
                    return;
                }
                const line = stdout.trim();
                const match = /^(\d+)\s+([\s\S]+)$/.exec(line);
                if (!match) { resolve({status: 'none'}); return; }
                if (matchesNpmCommand(match[2], npmExecPath)) { resolve({status: 'found', pid: cur}); return; }
                const next = Number(match[1]);
                if (next === cur) { resolve({status: 'none'}); return; }
                const comm = path.basename(match[2].split(/\s+/)[0]).replace(/^-/, '').toLowerCase();
                walk(next, depth + 1, wrappersOnly && WRAPPER_PROCESS_NAMES.has(comm));
            });
        };
        walk(process.ppid, 0, true);
    });
}

function watchNpmSession(onLost) {
    const npmExecPath = process.env.npm_execpath;
    const managedByNpm = Boolean(npmExecPath && (process.env.npm_lifecycle_event || process.env.npm_command));
    if (!managedByNpm) return {ready: Promise.resolve(), dispose() {}};
    let disposed = false;
    let pollTimer;
    let resolved = false;
    let npmPid = null;
    let stdinClosed = false;
    const lookupController = new AbortController();
    const notify = () => { if (!disposed) onLost(); };
    const onStdinClosed = () => {
        stdinClosed = true;
        if (disposed || !resolved) return;
        if (npmPid !== null) {
            if (!isPidAlive(npmPid)) notify();
            return;
        }
        notify();
    };
    const watchStdin = !isNullStdin();
    if (watchStdin) {
        if (process.stdin.readableEnded || process.stdin.destroyed) {
            stdinClosed = true;
        } else {
            process.stdin.once('end', onStdinClosed);
            process.stdin.once('close', onStdinClosed);
            process.stdin.resume();
        }
    }
    const ready = findNpmAncestorPid(npmExecPath, lookupController.signal).then(result => {
        if (disposed) return;
        resolved = true;
        if (!result || result.status === 'none') {
            if (stdinClosed) notify();
            return;
        }
        if (result.status === 'exited' || !isPidAlive(result.pid)) { notify(); return; }
        npmPid = result.pid;
        pollTimer = setInterval(() => {
            if (!isPidAlive(npmPid)) {
                clearInterval(pollTimer);
                pollTimer = undefined;
                notify();
            }
        }, 250);
        pollTimer.unref();
    }).catch(() => {
        if (disposed) return;
        resolved = true;
        if (stdinClosed) notify();
    });
    return {
        ready,
        dispose() {
            disposed = true;
            lookupController.abort();
            if (pollTimer) clearInterval(pollTimer);
            if (watchStdin) {
                process.stdin.off('end', onStdinClosed);
                process.stdin.off('close', onStdinClosed);
                process.stdin.pause();
            }
        },
    };
}

function registryFor(root) {
    return JSON.parse(readFileSync(path.join(root, 'typeser-apps.json'), 'utf8'));
}

function activeBuildProfile(env = process.env) {
    return String(env?.SPRING_PROFILES_ACTIVE ?? '').trim() || 'dev';
}

function siteConfig(root, registry, appKey, app, mcpEnabled = isProjectMcpEnabled(root, process.env, {profile: activeBuildProfile()})) {
    const platformRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
    const profile = activeBuildProfile();
    const sources = typeSerSources({
        configurator: app.requestMode === 'dba',
        projectRoot: root,
        mcpEnabled,
        mcpSite: isMcpApplication(appKey, app, platformRoot),
        profile,
    });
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
    const config = siteConfig(root, registry, apps[0][0], apps[0][1]);
    const localDir = buildScratchDirectory(root);
    const stagingDir = mkdtempSync(path.join(localDir, 'vite-build-'));
    try {
        const result = await build({...config, build: {...config.build, outDir: stagingDir, emptyOutDir: true}});
        const bundles = Array.isArray(result) ? result : [result];
        const generated = new Set(bundles.flatMap(bundle => bundle.output.map(file => file.fileName)));
        publishStagedDist(root, apps[0][0], stagingDir, {generated});
    } finally {
        rmSync(stagingDir, {recursive: true, force: true});
    }
}

function resolveRestartTargets(siteEntries, query) {
    const trimmed = query.trim();
    if (!trimmed) return {entries: [...siteEntries]};
    const lower = trimmed.toLowerCase();
    const stripped = lower.endsWith('$') ? lower.slice(0, -1) : lower;
    const byKey = siteEntries.filter(entry => entry.key.toLowerCase() === lower);
    if (byKey.length === 1) return {entries: byKey};
    const byName = siteEntries.filter(entry => entry.name.toLowerCase() === lower);
    if (byName.length === 1) return {entries: byName};
    const byShort = siteEntries.filter(entry => {
        const suffix = (entry.key.split('.').at(-1) ?? '').toLowerCase();
        const dir = path.basename(entry.app.sourcePath).toLowerCase();
        const suffixStripped = suffix.endsWith('$') ? suffix.slice(0, -1) : suffix;
        const dirStripped = dir.endsWith('$') ? dir.slice(0, -1) : dir;
        return suffix === lower || suffixStripped === stripped || dir === lower || dirStripped === stripped;
    });
    if (byShort.length === 1) return {entries: byShort};
    const available = siteEntries.map(entry => `${entry.key} (${entry.name})`).join(', ');
    if (byShort.length > 1 || byKey.length > 1 || byName.length > 1) {
        return {error: `Ambiguous site "${trimmed}". Specify one of: ${available}`};
    }
    return {error: `Unknown site "${trimmed}". Available sites: ${available}`};
}

export async function developApplication(project) {
    const root = realpathSync.native(project);
    const plan = settings(root);
    if (plan?.ready !== true || (plan.format !== undefined && plan.format !== 1) ||
        !['existing', 'new'].includes(plan.mode) || !plan.schema || !plan.javaHome || (plan.mode === 'new' && !plan.pgBin)) {
        throw new Error('Local setup is incomplete or unsupported. Inspect .local/create-typeser.json before running the development application.');
    }
    const registry = registryFor(root);
    const platformRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
    const siteEntries = [];
    const databaseOwner = {};
    let host;
    let started;
    let input;
    let sessionWatch;
    let finish;
    let stopping = false;
    let restartQueue = Promise.resolve();
    const stopController = new AbortController();
    const stopped = new Promise(resolve => {
        finish = () => {
            if (stopping) return;
            stopping = true;
            stopController.abort(new Error('Development session stopped'));
            resolve();
        };
    });
    const startSite = async (currentRegistry, appKey, app, mcpEnabled = isProjectMcpEnabled(root, process.env, {profile: 'dev'})) => {
        const port = app.targets.dev.entryPointId;
        const config = siteConfig(root, currentRegistry, appKey, app, mcpEnabled);
        const token = app.requestMode === 'dba' ? JSON.parse(readFileSync(path.join(root, 'secrets/dev-secrets.json'), 'utf8')).TYPESER_DEPLOY_TOKEN : '';
        const locations = devClassSourcePlugin({sourceRoot: root, ideaProject: path.basename(root), platformRoot});
        // Host Vite on a TypeSer-owned HTTP server in middlewareMode so Vite never registers
        // its own SIGTERM / stdin-EOF process.exit() handlers while TypeSer owns shutdown.
        const server = await startOwnedViteServer({...config, plugins: [...config.plugins, locations.plugin],
            css: {modules: {generateScopedName: locations.generateScopedName}},
            define: {...config.define, __IS_DEV__: 1, __DEV_TOKEN__: JSON.stringify(token),
                ...(app.requestMode === 'dba' && configuratorSourceDefines(currentRegistry.schemas[app.schema].sourcePath)),
                'import.meta.env.TYPESER_ENVIRONMENT': '"dev"',
                'import.meta.env.TYPESER_PACKAGE_IMPORTS': '"true"'},
            server: {fs: {allow: [root],
                deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/secrets/**',
                    root.split(path.sep).join('/').replace(/([*?()[\]{}!])/g, '\\$1') + '/.local/**']}}},
            {host: '127.0.0.1', port});
        if (stopping) {
            await server.close();
            return null;
        }
        return server;
    };
    const siteUrl = entry => `http://localhost:${entry.port + 1}${entry.requestMode === 'auth' ? '/' : '/?token=1'}`;
    const restartSites = async query => {
        if (stopping) return;
        const resolved = resolveRestartTargets(siteEntries, query);
        if (resolved.error) {
            console.log(resolved.error);
            return;
        }
        let latestRegistry = registry;
        try { latestRegistry = registryFor(root); } catch { /* Keep the active registry if temporarily unreadable. */ }
        const restartMcpEnabled = isProjectMcpEnabled(root, process.env, {profile: 'dev'});
        for (const entry of resolved.entries) {
            if (stopping) return;
            console.log(`Restarting Vite site ${entry.name} (${entry.key})...`);
            const previous = entry.server;
            entry.server = null;
            if (previous) await previous.close();
            if (stopping) return;
            const nextApp = latestRegistry.applications?.[entry.key]?.targets?.dev ? latestRegistry.applications[entry.key] : entry.app;
            const server = await startSite(latestRegistry, entry.key, nextApp, restartMcpEnabled);
            if (!server) return;
            entry.app = nextApp;
            entry.name = nextApp.name;
            entry.port = nextApp.targets.dev.entryPointId;
            entry.requestMode = nextApp.requestMode;
            entry.server = server;
            console.log(`Restarted ${entry.name}  ${siteUrl(entry)}`);
        }
    };
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
    process.once('SIGHUP', finish);
    try {
        sessionWatch = watchNpmSession(finish);
        // Resolve the parent npm PID before starting PostgreSQL, Java, or Vite so a fast npm exit
        // (especially under NUL stdin where there is no stdin EOF) cannot race ahead of ancestor lookup.
        await Promise.race([sessionWatch.ready, stopped]);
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
        const devMcpEnabled = isProjectMcpEnabled(root, process.env, {profile: 'dev'});
        for (const [appKey, app] of Object.entries(registry.applications).filter(([, candidate]) => candidate.targets.dev)) {
            if (stopping) return;
            const server = await startSite(registry, appKey, app, devMcpEnabled);
            if (!server) return;
            const entry = {key: appKey, name: app.name, port: app.targets.dev.entryPointId, requestMode: app.requestMode, app, server};
            siteEntries.push(entry);
            console.log(entry.name + '  ' + siteUrl(entry));
        }
        if (stopping) return;
        console.log('Press q and Enter, or Ctrl+C, to stop. Press r and Enter (or r <site>) to restart Vite sites.');
        if (!isNullStdin() && !process.stdin.readableEnded && !process.stdin.destroyed) {
            input = createInterface({input: process.stdin, terminal: false});
            input.on('line', line => {
                const trimmed = line.trim();
                const lower = trimmed.toLowerCase();
                if (lower === 'q') {
                    finish();
                    return;
                }
                if (lower === 'r' || /^r\s+/.test(lower)) {
                    if (stopping) return;
                    const query = trimmed.slice(1).trim();
                    restartQueue = restartQueue
                        .then(() => restartSites(query))
                        .catch(error => {
                            if (!stopping) console.error('Vite site restart failed:', error instanceof Error ? error.message : String(error));
                        });
                }
            });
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
        await restartQueue.catch(() => {});
        try { await Promise.all(siteEntries.map(entry => entry.server?.close())); }
        finally { try { await host?.stop(); } finally { if (started) stopDatabase(root, plan, databaseOwner); } }
    }
}
