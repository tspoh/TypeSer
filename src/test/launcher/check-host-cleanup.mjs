import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {dataPath, pgProgram, stopDatabase} from '../../tooling/application/database.mjs';
import {postmasterState} from '../../tooling/application/windows-postgres.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));

function copyApplicationModules(platform) {
    const relative = 'src/tooling/application';
    for (const entry of readdirSync(path.join(repoRoot, relative), {withFileTypes: true})) {
        if (entry.isFile() && entry.name.endsWith('.mjs')) {
            copyFileSync(path.join(repoRoot, relative, entry.name), path.join(platform, relative, entry.name));
        }
    }
}

async function allocatePort(excluded = new Set()) {
    for (let attempt = 0; attempt < 50; attempt++) {
        const server = createServer();
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        const {port} = server.address();
        await new Promise(resolve => server.close(resolve));
        if (!excluded.has(port)) return port;
    }
    throw new Error('Could not allocate a non-colliding ephemeral port');
}

async function isPortFree(port) {
    return await new Promise(resolve => {
        const server = createServer();
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
}

async function allocatePortPair(excluded = new Set()) {
    for (let attempt = 0; attempt < 60; attempt++) {
        const base = await allocatePort(excluded);
        if (!excluded.has(base + 1) && await isPortFree(base + 1)) return base;
    }
    throw new Error('Could not allocate a free consecutive port pair');
}

const PORT_CONFLICT_PATTERN = /\bEADDRINUSE\b|TypeSer port \d+ is already in use|Port \d+ is already in use|Address already in use/i;

function isPortBindConflict(error) {
    if (!error) return false;
    if (error.code === 'EADDRINUSE') return true;
    return PORT_CONFLICT_PATTERN.test(String(error.message ?? error));
}

function attachCurrentHostLogConflict(error, hostLogPath, logStartOffset) {
    if (isPortBindConflict(error) || !existsSync(hostLogPath)) return error;
    const raw = readFileSync(hostLogPath);
    const start = Math.min(Math.max(0, logStartOffset), raw.length);
    const currentAttemptLog = raw.subarray(start).toString('utf8');
    if (!PORT_CONFLICT_PATTERN.test(currentAttemptLog)) return error;
    const enriched = new Error(`${error.message}\n[host.log current attempt]:\n${currentAttemptLog.trim()}`);
    enriched.cause = error;
    return enriched;
}

async function withPortConflictRetry(runAttempt, {maxAttempts = 4} = {}) {
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await runAttempt(attempt);
        } catch (error) {
            lastError = error;
            if (!isPortBindConflict(error) || attempt === maxAttempts) throw error;
        }
    }
    throw lastError;
}

function isRunning(pid) {
    try { process.kill(pid, 0); }
    catch (error) { if (error.code === 'ESRCH') return false; throw error; }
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

async function waitUntil(predicate, timeoutMs, message) {
    for (const deadline = Date.now() + timeoutMs; Date.now() < deadline;) {
        if (await predicate()) return;
        await delay(50);
    }
    throw new Error(typeof message === 'function' ? message() : message);
}

function prepareJavaHostFixture(work, app, hostVersion) {
    const hostDir = path.join(app, 'node_modules/@typeser/java-host');
    mkdirSync(hostDir, {recursive: true});
    writeFileSync(path.join(hostDir, 'package.json'), JSON.stringify({name: '@typeser/java-host', version: hostVersion}) + '\n');
    const jdkBin = detectedBin('java');
    if (jdkBin) {
        const build = path.join(work, 'fake-host-build');
        mkdirSync(build, {recursive: true});
        const source = [
            'import com.sun.net.httpserver.HttpServer;',
            'import java.net.InetAddress;',
            'import java.net.InetSocketAddress;',
            'import java.net.ServerSocket;',
            'import java.nio.charset.StandardCharsets;',
            'import java.nio.file.Files;',
            'import java.nio.file.Path;',
            'public class FakeHost {',
            '  public static void main(String[] args) throws Exception {',
            '    int port = Integer.parseInt(System.getenv("TYPESER_TEST_HOST_PORT"));',
            '    String dba = System.getenv("TYPESER_TEST_DBA_PORT");',
            '    Path pidFile = Path.of(System.getenv("TYPESER_TEST_PID_FILE"));',
            '    if ("1".equals(System.getenv("TYPESER_TEST_FAIL_START"))) {',
            '      throw new IllegalStateException("Fixture startup failure");',
            '    }',
            '    if ("1".equals(System.getenv("TYPESER_TEST_BAD_BIND_ADDR"))) {',
            '      new ServerSocket(0, 1, InetAddress.getByName("192.0.2.1")).close();',
            '    }',
            '    ServerSocket blocker = "1".equals(System.getenv("TYPESER_TEST_HOLD_PORT_BEFORE_BIND"))',
            '      ? new ServerSocket(port, 1, InetAddress.getByName("127.0.0.1")) : null;',
            '    try {',
            '      byte[] body = ("{\\"apps\\":{\\"" + dba + "\\":{\\"pg\\":\\"1\\"}}}").getBytes(StandardCharsets.UTF_8);',
            '      HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);',
            '      server.createContext("/api/health-status", ex -> {',
            '        ex.getResponseHeaders().add("Content-Type", "application/json");',
            '        ex.sendResponseHeaders(200, body.length);',
            '        ex.getResponseBody().write(body);',
            '        ex.close();',
            '      });',
            '      server.start();',
            '      Files.writeString(pidFile, String.valueOf(ProcessHandle.current().pid()));',
            '      Thread.sleep(600000L);',
            '    } finally {',
            '      if (blocker != null) blocker.close();',
            '    }',
            '  }',
            '}',
        ].join('\n');
        writeFileSync(path.join(build, 'FakeHost.java'), source + '\n');
        const ext = process.platform === 'win32' ? '.exe' : '';
        execFileSync(path.join(jdkBin, 'javac' + ext), [path.join(build, 'FakeHost.java')], {windowsHide: true});
        execFileSync(path.join(jdkBin, 'jar' + ext), ['cfe', path.join(hostDir, 'typeser-host.jar'), 'FakeHost', '-C', build, 'FakeHost.class'],
            {windowsHide: true});
        return {javaHome: path.dirname(jdkBin), extraEnv: {}};
    }
    if (process.platform === 'win32') throw new Error('Install JDK 21+ to run the Windows Java host cleanup test.');
    writeFileSync(path.join(hostDir, 'typeser-host.jar'), 'fixture\n');
    const fakeJdk = path.join(work, 'fake-jdk');
    const bin = path.join(fakeJdk, 'bin');
    mkdirSync(bin, {recursive: true});
    const serverScript = path.join(work, 'fake-host.mjs');
    writeFileSync(serverScript, [
        'import {writeFileSync} from "node:fs";',
        'import http from "node:http";',
        'import net from "node:net";',
        'const port = Number(process.env.TYPESER_TEST_HOST_PORT);',
        'const dba = process.env.TYPESER_TEST_DBA_PORT;',
        'if (process.env.TYPESER_TEST_FAIL_START === "1") throw new Error("Fixture startup failure");',
        'if (process.env.TYPESER_TEST_BAD_BIND_ADDR === "1") {',
        '  const bad = net.createServer();',
        '  await new Promise((resolve, reject) => { bad.once("error", reject); bad.listen(0, "192.0.2.1", resolve); });',
        '}',
        'let blocker;',
        'if (process.env.TYPESER_TEST_HOLD_PORT_BEFORE_BIND === "1") {',
        '  blocker = net.createServer();',
        '  await new Promise((resolve, reject) => { blocker.once("error", reject); blocker.listen(port, "127.0.0.1", resolve); });',
        '}',
        'const body = JSON.stringify({apps: {[dba]: {pg: "1"}}});',
        'const server = http.createServer((req, res) => {',
        '  res.writeHead(200, {"Content-Type": "application/json"});',
        '  res.end(body);',
        '});',
        'server.once("error", error => { blocker?.close(); throw error; });',
        'server.listen(port, "127.0.0.1", () => writeFileSync(process.env.TYPESER_TEST_PID_FILE, String(process.pid)));',
    ].join('\n') + '\n');
    const shim = path.join(bin, 'java');
    writeFileSync(shim, '#!/bin/sh\nexec "$TYPESER_TEST_NODE" "$TYPESER_TEST_FAKE_HOST"\n');
    chmodSync(shim, 0o755);
    return {javaHome: fakeJdk, extraEnv: {TYPESER_TEST_NODE: process.execPath, TYPESER_TEST_FAKE_HOST: serverScript}};
}

test('Java host unloads automatically when the parent dev process dies abruptly and frees its port', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-host-cleanup-'));
    const app = path.join(work, 'app');
    const trackedPids = new Set();
    try {
        const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
        const hostVersion = rootManifest.typeserHost;
        const platform = path.join(app, 'node_modules/typeser');
        mkdirSync(path.join(platform, 'bin'), {recursive: true});
        mkdirSync(path.join(platform, 'src/tooling/application'), {recursive: true});
        mkdirSync(path.join(app, '.local'), {recursive: true});
        writeFileSync(path.join(platform, 'package.json'), JSON.stringify({name: 'typeser', version: rootManifest.version, typeserHost: hostVersion, type: 'module'}) + '\n');
        copyFileSync(path.join(repoRoot, 'bin/typeser.mjs'), path.join(platform, 'bin/typeser.mjs'));
        copyApplicationModules(platform);
        const {javaHome, extraEnv} = prepareJavaHostFixture(work, app, hostVersion);
        writeFileSync(path.join(app, 'package.json'), JSON.stringify({name: 'fixture-app', type: 'module', typeser: {javaHost: 'binary'}}) + '\n');
        const pidFile = path.join(app, '.local/java.pid');
        const hostLog = path.join(app, '.local/host.log');
        const hostModuleUrl = pathToFileURL(path.join(platform, 'src/tooling/application/host.mjs')).href;
        const parentScript = path.join(work, 'parent.mjs');

        // 1. Abruptly kill ONLY the parent process (no stop(), no /T): the stdin EOF watchdog must stop Java and free the port.
        const {authoringPort, registry, env, parent, firstJavaPid} = await withPortConflictRetry(async () => {
            const hostLogOffset = existsSync(hostLog) ? statSync(hostLog).size : 0;
            const dbaEntry = await allocatePortPair();
            const nextAuthoringPort = await allocatePort(new Set([dbaEntry, dbaEntry + 1, dbaEntry + 2]));
            const nextRegistry = {
                version: 1,
                environments: {dev: {authoringProfile: 'dev', authoringPort: nextAuthoringPort}},
                schemas: {},
                assets: {},
                applications: {
                    'app.dba': {name: 'Fixture DBA', schema: 'app', requestMode: 'dba', targets: {dev: {entryPointId: dbaEntry}}},
                },
            };
            writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify(nextRegistry, null, 2) + '\n');
            const nextEnv = {
                ...process.env,
                ...extraEnv,
                TYPESER_TEST_HOST_PORT: String(nextAuthoringPort),
                TYPESER_TEST_DBA_PORT: String(dbaEntry),
                TYPESER_TEST_PID_FILE: pidFile,
            };
            writeFileSync(parentScript, [
                `import {startHost} from ${JSON.stringify(hostModuleUrl)};`,
                `const registry = ${JSON.stringify(nextRegistry)};`,
                `const host = await startHost(${JSON.stringify(app)}, {schema: 'app', javaHome: ${JSON.stringify(javaHome)}}, registry);`,
                'console.log("READY " + host.pg);',
                'setInterval(() => {}, 60000);',
            ].join('\n') + '\n');
            if (existsSync(pidFile)) unlinkSync(pidFile);
            const proc = spawn(process.execPath, [parentScript], {cwd: app, env: nextEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
            trackedPids.add(proc.pid);
            let out = '';
            proc.stdout.on('data', chunk => { out += chunk; });
            proc.stderr.on('data', chunk => { out += chunk; });
            try {
                await waitUntil(() => out.includes('READY 1') || proc.exitCode !== null, 20000, () => 'Parent did not become ready:\n' + out);
                if (!out.includes('READY 1')) throw new Error('Parent exited before ready:\n' + out);
                assert.ok(existsSync(pidFile), 'Expected fake Java host PID file');
                const javaPid = Number(readFileSync(pidFile, 'utf8').trim());
                trackedPids.add(javaPid);
                assert.ok(isRunning(javaPid), 'Java host should be running before parent termination');
                assert.equal(await isPortFree(nextAuthoringPort), false, 'Authoring port should be bound by Java host');
                return {authoringPort: nextAuthoringPort, registry: nextRegistry, env: nextEnv, parent: proc, firstJavaPid: javaPid};
            } catch (error) {
                if (proc.pid && isRunning(proc.pid)) {
                    try { process.kill(proc.pid, 'SIGKILL'); } catch { /* Already exited. */ }
                }
                if (existsSync(pidFile)) {
                    const maybePid = Number(readFileSync(pidFile, 'utf8').trim());
                    if (maybePid && isRunning(maybePid)) {
                        try { process.kill(maybePid, 'SIGKILL'); } catch { /* Already exited. */ }
                    }
                    unlinkSync(pidFile);
                }
                throw attachCurrentHostLogConflict(error, hostLog, hostLogOffset);
            }
        });

        process.kill(parent.pid, 'SIGKILL');
        await waitUntil(() => !isRunning(parent.pid), 5000, 'Parent process did not exit');
        await waitUntil(() => !isRunning(firstJavaPid), 10000, 'Orphan Java host survived abrupt parent termination');
        await waitUntil(() => isPortFree(authoringPort), 5000, 'Authoring port remained busy after abrupt parent termination');
        unlinkSync(pidFile);

        // 2. Restarting on the exact same port immediately succeeds and graceful stop() unloads Java cleanly.
        const prevEnv = {};
        for (const [k, v] of Object.entries(env)) { prevEnv[k] = process.env[k]; process.env[k] = v; }
        let secondHost;
        try {
            const {startHost} = await import(hostModuleUrl);
            secondHost = await startHost(app, {schema: 'app', javaHome}, registry);
            assert.equal(secondHost.pg, 1);
            const secondJavaPid = Number(readFileSync(pidFile, 'utf8').trim());
            trackedPids.add(secondJavaPid);
            assert.ok(isRunning(secondJavaPid));
            await secondHost.stop();
            secondHost = null;
            await waitUntil(() => !isRunning(secondJavaPid), 5000, 'Java host survived graceful stop()');
            assert.equal(await isPortFree(authoringPort), true, 'Authoring port remained busy after stop()');
        } finally {
            if (secondHost) await secondHost.stop();
            for (const [k, v] of Object.entries(prevEnv)) {
                if (v === undefined) delete process.env[k];
                else process.env[k] = v;
            }
        }
        unlinkSync(pidFile);

        // 3. If parent stdin is already closed before Java launches, bin/typeser.mjs exits immediately without spawning Java.
        const early = spawn(process.execPath, [path.join(platform, 'bin/typeser.mjs'), 'host', 'dev'], {
            cwd: app,
            env: {...env, JAVA_HOME: javaHome, TYPESER_HOST_STOP_ON_STDIN_EOF: '1'},
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        early.stdin.end();
        const code = await new Promise((resolve, reject) => {
            early.once('error', reject);
            early.once('exit', value => resolve(value));
        });
        assert.equal(code, 0);
        if (existsSync(pidFile)) {
            const earlyPid = Number(readFileSync(pidFile, 'utf8').trim());
            trackedPids.add(earlyPid);
            assert.equal(isRunning(earlyPid), false, 'Java host must not stay running after parent stdin closes');
        }
        assert.equal(await isPortFree(authoringPort), true);
    } finally {
        for (const pid of trackedPids) {
            if (pid && isRunning(pid)) {
                try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
            }
        }
        for (const pid of trackedPids) {
            for (const end = Date.now() + 3000; pid && isRunning(pid) && Date.now() < end;) await delay(50);
        }
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        try { rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}); }
        catch (cleanupError) { console.error('Cleanup warning:', cleanupError.message); }
    }
});

function resolveNpmCli() {
    const candidates = [
        process.env.npm_execpath,
        path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
        path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
    ].filter(Boolean);
    for (const candidate of candidates) {
        if (/\.[cm]?js$/i.test(candidate) && existsSync(candidate)) return candidate;
    }
    throw new Error('Could not locate npm-cli.js for the npm run dev cleanup test');
}

function cleanNonNpmEnv(baseEnv) {
    const cleaned = {};
    for (const [key, value] of Object.entries(baseEnv)) {
        if (!/^npm_/i.test(key) && key.toUpperCase() !== 'CI') cleaned[key] = value;
    }
    return cleaned;
}

function initManagedCluster(app, pgBin, pgPort) {
    const data = dataPath(app);
    const plan = {mode: 'new', pgBin, port: pgPort};
    const password = randomBytes(24).toString('hex');
    const pw = path.join(app, 'init.pw');
    const pg = (name, args) => execFileSync(pgProgram(app, plan, name), args, {
        windowsHide: true,
        encoding: 'utf8',
        env: {...process.env, PGPASSWORD: password},
    });
    writeFileSync(pw, password + '\n', {mode: 0o600});
    try {
        pg('initdb', ['-D', data, '-U', 'test_owner', '--pwfile=' + pw, '--auth=scram-sha-256', '--locale=C',
            '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + pgPort]);
    } finally {
        if (existsSync(pw)) unlinkSync(pw);
    }
    const selectOne = () => pg('psql', ['-XAtw', '-h', '127.0.0.1', '-p', String(pgPort), '-U', 'test_owner', '-d', 'postgres', '-c', 'SELECT 1']).trim();
    const controlState = () => {
        const out = pg('pg_controldata', ['-D', data]);
        const match = /^Database cluster state:\s*(.+)$/m.exec(out);
        return match ? match[1].trim() : out;
    };
    return {data, plan, selectOne, controlState};
}

function stageNpmDevApp(work, app, hostVersion, {javaHost = 'binary'} = {}) {
    const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const pkgTypeser = path.join(work, 'pkg-typeser');
    const nodeModulesLink = path.join(work, 'node_modules');
    mkdirSync(path.join(pkgTypeser, 'bin'), {recursive: true});
    mkdirSync(path.join(pkgTypeser, 'src/tooling/application'), {recursive: true});
    mkdirSync(path.join(pkgTypeser, 'dist'), {recursive: true});
    writeFileSync(path.join(pkgTypeser, 'package.json'), JSON.stringify({
        name: 'typeser',
        version: rootManifest.version,
        typeserHost: hostVersion,
        type: 'module',
        bin: {typeser: './bin/typeser.mjs'},
    }, null, 2) + '\n');
    copyFileSync(path.join(repoRoot, 'bin/typeser.mjs'), path.join(pkgTypeser, 'bin/typeser.mjs'));
    copyApplicationModules(pkgTypeser);
    copyFileSync(path.join(repoRoot, 'src/tooling/package-sources.mjs'), path.join(pkgTypeser, 'src/tooling/package-sources.mjs'));
    copyFileSync(path.join(repoRoot, 'src/tooling/configuration-sql-boundary.mjs'), path.join(pkgTypeser, 'src/tooling/configuration-sql-boundary.mjs'));
    writeFileSync(path.join(pkgTypeser, 'dist/vite-class-source.mjs'),
        'export const devClassSourcePlugin = () => ({plugin: {name: "fixture-class-source"}, generateScopedName: name => name});\n');
    if (javaHost === 'source') {
        mkdirSync(path.join(pkgTypeser, 'src/java'), {recursive: true});
        mkdirSync(path.join(pkgTypeser, 'src/maven'), {recursive: true});
        mkdirSync(path.join(pkgTypeser, 'src/java-resources'), {recursive: true});
        writeFileSync(path.join(pkgTypeser, 'src/java/App.java'), 'class App {}\n');
        writeFileSync(path.join(pkgTypeser, 'src/maven/parent.xml'), '<project/>\n');
        writeFileSync(path.join(pkgTypeser, 'src/maven/host-parent.xml'), '<project/>\n');
        writeFileSync(path.join(pkgTypeser, 'src/java-resources/application.yml'), 'server:\n');
        writeFileSync(path.join(pkgTypeser, 'src/java-resources/log4j2-tomcat.xml'), '<Configuration/>\n');
    }
    symlinkSync(path.join(repoRoot, 'node_modules'), nodeModulesLink, process.platform === 'win32' ? 'junction' : 'dir');
    mkdirSync(path.join(app, '.local'), {recursive: true});
    mkdirSync(path.join(app, 'secrets'), {recursive: true});
    mkdirSync(path.join(app, 'dba'), {recursive: true});
    writeFileSync(path.join(app, 'dba/index.html'), '<!doctype html><title>Fixture DBA</title>\n');
    writeFileSync(path.join(app, 'md.tsx'), 'export const configuration = {};\n');
    writeFileSync(path.join(app, 'md-forms.tsx'), 'export const forms = {};\n');
    writeFileSync(path.join(app, 'secrets/dev-secrets.json'), JSON.stringify({
        TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/fixture',
        TYPESER_DATABASE_USER: 'fixture',
        TYPESER_DATABASE_PASSWORD: 'fixture',
        TYPESER_DEPLOY_TOKEN: 'npm-dev-fixture-token',
    }) + '\n');
    writeFileSync(path.join(app, 'package.json'), JSON.stringify({
        name: 'fixture-npm-app',
        type: 'module',
        scripts: {dev: 'typeser dev'},
        typeser: {javaHost},
    }, null, 2) + '\n');
    const npmCli = resolveNpmCli();
    execFileSync(process.execPath, [npmCli, 'install', '--offline', '--no-audit', '--no-fund', '--no-package-lock', pkgTypeser], {
        cwd: app,
        windowsHide: true,
        stdio: 'pipe',
    });
    assert.ok(existsSync(path.join(app, 'node_modules/.bin', process.platform === 'win32' ? 'typeser.cmd' : 'typeser')),
        'Expected npm-generated typeser bin shim');
    return {npmCli, nodeModulesLink};
}

test('TSR207-04: killing only npm during npm run dev stops typeser dev and Java, frees the port for restart, and preserves direct CLI control', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-npm-dev-cleanup-'));
    const app = path.join(work, 'app');
    const pkgTypeser = path.join(work, 'pkg-typeser');
    const nodeModulesLink = path.join(work, 'node_modules');
    const trackedPids = new Set();
    try {
        const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
        const hostVersion = rootManifest.typeserHost;
        // Stage a minimal local typeser package so real npm generates node_modules/.bin/typeser(.cmd) offline.
        mkdirSync(path.join(pkgTypeser, 'bin'), {recursive: true});
        mkdirSync(path.join(pkgTypeser, 'src/tooling/application'), {recursive: true});
        mkdirSync(path.join(pkgTypeser, 'dist'), {recursive: true});
        writeFileSync(path.join(pkgTypeser, 'package.json'), JSON.stringify({
            name: 'typeser',
            version: rootManifest.version,
            typeserHost: hostVersion,
            type: 'module',
            bin: {typeser: './bin/typeser.mjs'},
        }, null, 2) + '\n');
        copyFileSync(path.join(repoRoot, 'bin/typeser.mjs'), path.join(pkgTypeser, 'bin/typeser.mjs'));
        copyApplicationModules(pkgTypeser);
        copyFileSync(path.join(repoRoot, 'src/tooling/package-sources.mjs'), path.join(pkgTypeser, 'src/tooling/package-sources.mjs'));
        copyFileSync(path.join(repoRoot, 'src/tooling/configuration-sql-boundary.mjs'), path.join(pkgTypeser, 'src/tooling/configuration-sql-boundary.mjs'));
        writeFileSync(path.join(pkgTypeser, 'dist/vite-class-source.mjs'),
            'export const devClassSourcePlugin = () => ({plugin: {name: "fixture-class-source"}, generateScopedName: name => name});\n');

        // Link repo node_modules above app so Vite resolves without duplicating dependencies.
        symlinkSync(path.join(repoRoot, 'node_modules'), nodeModulesLink, process.platform === 'win32' ? 'junction' : 'dir');

        mkdirSync(path.join(app, '.local'), {recursive: true});
        mkdirSync(path.join(app, 'secrets'), {recursive: true});
        mkdirSync(path.join(app, 'dba'), {recursive: true});
        writeFileSync(path.join(app, 'dba/index.html'), '<!doctype html><title>Fixture DBA</title>\n');
        writeFileSync(path.join(app, 'md.tsx'), 'export const configuration = {};\n');
        writeFileSync(path.join(app, 'md-forms.tsx'), 'export const forms = {};\n');
        writeFileSync(path.join(app, 'secrets/dev-secrets.json'), JSON.stringify({
            TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/fixture',
            TYPESER_DATABASE_USER: 'fixture',
            TYPESER_DATABASE_PASSWORD: 'fixture',
            TYPESER_DEPLOY_TOKEN: 'npm-dev-fixture-token',
        }) + '\n');

        writeFileSync(path.join(app, 'package.json'), JSON.stringify({
            name: 'fixture-npm-app',
            type: 'module',
            scripts: {dev: 'typeser dev'},
            typeser: {javaHost: 'binary'},
        }, null, 2) + '\n');

        const npmCli = resolveNpmCli();
        execFileSync(process.execPath, [npmCli, 'install', '--offline', '--no-audit', '--no-fund', '--no-package-lock', pkgTypeser], {
            cwd: app,
            windowsHide: true,
            stdio: 'pipe',
        });
        assert.ok(existsSync(path.join(app, 'node_modules/.bin', process.platform === 'win32' ? 'typeser.cmd' : 'typeser')),
            'Expected npm-generated typeser bin shim');

        const {javaHome, extraEnv} = prepareJavaHostFixture(work, app, hostVersion);
        writeFileSync(path.join(app, '.local/create-typeser.json'), JSON.stringify({
            mode: 'existing',
            ready: true,
            schema: 'app',
            javaHome,
        }, null, 2) + '\n');

        const pidFile = path.join(app, '.local/java.pid');
        const hostLog = path.join(app, '.local/host.log');
        async function launchNpmDev(env, targetAuthoringPort, targetDbaEntry, {closeStdinImmediately = false} = {}) {
            const hostLogOffset = existsSync(hostLog) ? statSync(hostLog).size : 0;
            if (existsSync(pidFile)) unlinkSync(pidFile);
            const proc = spawn(process.execPath, [npmCli, 'run', 'dev'], {
                cwd: app,
                env,
                windowsHide: true,
                stdio: ['pipe', 'pipe', 'pipe'],
            });
            if (closeStdinImmediately) proc.stdin.end();
            trackedPids.add(proc.pid);
            let out = '';
            proc.stdout.on('data', chunk => { out += chunk; });
            proc.stderr.on('data', chunk => { out += chunk; });
            try {
                await waitUntil(() => out.includes('Press q and Enter') || proc.exitCode !== null, 25000,
                    () => 'npm run dev did not become ready:\n' + out);
                if (!out.includes('Press q and Enter')) throw new Error('npm run dev exited before ready:\n' + out);
                assert.ok(existsSync(pidFile), 'Expected Java host PID file');
                const javaPid = Number(readFileSync(pidFile, 'utf8').trim());
                trackedPids.add(javaPid);
                assert.ok(isRunning(javaPid), 'Java host should be running');
                assert.equal(await isPortFree(targetAuthoringPort), false, 'Authoring port should be bound by Java host');
                assert.equal(await isPortFree(targetDbaEntry), false, 'Vite port should be bound by typeser dev');
                return {proc, javaPid, output: () => out};
            } catch (error) {
                if (proc.pid && isRunning(proc.pid)) {
                    try { process.kill(proc.pid, 'SIGKILL'); } catch { /* Already exited. */ }
                }
                proc.stdin.destroy();
                if (existsSync(pidFile)) {
                    const maybePid = Number(readFileSync(pidFile, 'utf8').trim());
                    if (maybePid && isRunning(maybePid)) {
                        try { process.kill(maybePid, 'SIGKILL'); } catch { /* Already exited. */ }
                    }
                    unlinkSync(pidFile);
                }
                throw attachCurrentHostLogConflict(error, hostLog, hostLogOffset);
            }
        }

        // 1. Reviewer scenario: kill ONLY the npm process and close stdin. Both typeser dev and Java must stop and free both ports.
        const {dbaEntry, authoringPort, baseEnv, first} = await withPortConflictRetry(async () => {
            const nextDbaEntry = await allocatePortPair();
            const nextAuthoringPort = await allocatePort(new Set([nextDbaEntry, nextDbaEntry + 1, nextDbaEntry + 2]));
            const registry = {
                version: 1,
                environments: {dev: {authoringProfile: 'dev', authoringPort: nextAuthoringPort}},
                schemas: {app: {name: 'App', sourcePath: '.', localNumber: 1, targets: {dev: {authOrigin: null}}}},
                assets: {},
                applications: {
                    'app.dba': {
                        name: 'Fixture DBA',
                        schema: 'app',
                        sourcePath: 'dba',
                        siteId: 1,
                        requestMode: 'dba',
                        authoring: {start: true, publish: false},
                        actions: ['start'],
                        groups: [],
                        prepare: [],
                        assets: {publicDir: 'dba', shared: null},
                        targets: {dev: {entryPointId: nextDbaEntry, origin: null, profiles: ['dev']}},
                    },
                },
            };
            writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify(registry, null, 2) + '\n');
            const nextEnv = {
                ...cleanNonNpmEnv(process.env),
                ...extraEnv,
                TYPESER_TEST_HOST_PORT: String(nextAuthoringPort),
                TYPESER_TEST_DBA_PORT: String(nextDbaEntry),
                TYPESER_TEST_PID_FILE: pidFile,
            };
            const started = await launchNpmDev(nextEnv, nextAuthoringPort, nextDbaEntry);
            return {dbaEntry: nextDbaEntry, authoringPort: nextAuthoringPort, baseEnv: nextEnv, first: started};
        });
        process.kill(first.proc.pid, 'SIGKILL');
        first.proc.stdin.end();
        await waitUntil(() => !isRunning(first.proc.pid), 5000, 'npm process did not exit');
        await waitUntil(() => !isRunning(first.javaPid), 10000, () => 'Java host survived npm death + stdin EOF:\n' + first.output());
        await waitUntil(() => isPortFree(authoringPort), 5000, 'Authoring port stayed busy after npm death + stdin EOF');
        await waitUntil(() => isPortFree(dbaEntry), 5000, 'Vite port stayed busy after npm death + stdin EOF');

        // 2. Restart on the EXACT same port via npm run dev, then kill ONLY npm WITHOUT closing stdin.
        const second = await launchNpmDev(baseEnv, authoringPort, dbaEntry);
        process.kill(second.proc.pid, 'SIGKILL');
        await waitUntil(() => !isRunning(second.proc.pid), 5000, 'second npm process did not exit');
        await waitUntil(() => !isRunning(second.javaPid), 10000, () => 'Java host survived npm death with open stdin:\n' + second.output());
        await waitUntil(() => isPortFree(authoringPort), 5000, 'Authoring port stayed busy after npm death with open stdin');
        await waitUntil(() => isPortFree(dbaEntry), 5000, 'Vite port stayed busy after npm death with open stdin');
        second.proc.stdin.destroy();

        // 2b. Closed stdin pipe at startup while npm is still alive (e.g. spawnSync(..., {input: ''}))
        // must NOT cause premature exit; session must start and only stop when npm exits.
        const closedPipe = await launchNpmDev(baseEnv, authoringPort, dbaEntry, {closeStdinImmediately: true});
        process.kill(closedPipe.proc.pid, 'SIGKILL');
        await waitUntil(() => !isRunning(closedPipe.proc.pid), 5000, 'closed-pipe npm process did not exit');
        await waitUntil(() => !isRunning(closedPipe.javaPid), 10000, () => 'Java host survived closed-pipe npm death:\n' + closedPipe.output());
        await waitUntil(() => isPortFree(authoringPort), 5000, 'Authoring port stayed busy after closed-pipe npm death');
        await waitUntil(() => isPortFree(dbaEntry), 5000, 'Vite port stayed busy after closed-pipe npm death');

        // 3. Direct CLI launch (not under npm) preserves q + Enter control and does NOT auto-exit when stdin stays open or is ignored.
        if (existsSync(pidFile)) unlinkSync(pidFile);
        const direct = spawn(process.execPath, [path.join(app, 'node_modules/typeser/bin/typeser.mjs'), 'dev'], {
            cwd: app,
            env: baseEnv,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        trackedPids.add(direct.pid);
        let directOut = '';
        direct.stdout.on('data', chunk => { directOut += chunk; });
        direct.stderr.on('data', chunk => { directOut += chunk; });
        await waitUntil(() => directOut.includes('Press q and Enter') || direct.exitCode !== null, 25000,
            () => 'Direct typeser dev did not become ready:\n' + directOut);
        assert.match(directOut, /Press q and Enter/);
        const directJavaPid = Number(readFileSync(pidFile, 'utf8').trim());
        trackedPids.add(directJavaPid);
        assert.ok(isRunning(directJavaPid));
        direct.stdin.write('q\n');
        await waitUntil(() => !isRunning(direct.pid), 10000, () => 'Direct typeser dev did not stop on q + Enter:\n' + directOut);
        await waitUntil(() => !isRunning(directJavaPid), 10000, 'Java host survived direct q + Enter');
        await waitUntil(() => isPortFree(authoringPort), 5000, 'Authoring port stayed busy after direct q + Enter');
        await waitUntil(() => isPortFree(dbaEntry), 5000, 'Vite port stayed busy after direct q + Enter');
    } finally {
        for (const pid of trackedPids) {
            if (pid && isRunning(pid)) {
                try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
            }
        }
        for (const pid of trackedPids) {
            for (const end = Date.now() + 3000; pid && isRunning(pid) && Date.now() < end;) await delay(50);
        }
        if (existsSync(nodeModulesLink)) {
            try {
                if (process.platform === 'win32') rmdirSync(nodeModulesLink);
                else unlinkSync(nodeModulesLink);
            } catch { /* Already removed. */ }
        }
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        try { rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}); }
        catch (cleanupError) { console.error('Cleanup warning:', cleanupError.message); }
    }
});

test('TSR207-V01: npm run dev without CI=true cleanly shuts down managed PostgreSQL on npm exit with piped stdin and NUL stdin',
    {skip: process.platform !== 'win32'}, async () => {
        const pgBin = detectedBin('postgresql');
        assert.ok(pgBin, 'Install PostgreSQL 18+ to run the managed PostgreSQL npm shutdown test.');
        const temp = realpathSync.native(tmpdir());
        const work = mkdtempSync(path.join(temp, 'typeser-npm-pg-shutdown-'));
        const app = path.join(work, 'app');
        const trackedPids = new Set();
        let nodeModulesLink;
        let cluster;
        try {
            const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
            const hostVersion = rootManifest.typeserHost;
            ({nodeModulesLink} = stageNpmDevApp(work, app, hostVersion, {javaHost: 'binary'}));
            const npmCli = resolveNpmCli();
            const {javaHome, extraEnv} = prepareJavaHostFixture(work, app, hostVersion);
            const pidFile = path.join(app, '.local/java.pid');
            const hostLog = path.join(app, '.local/host.log');

            async function startSession(stdinMode, env, targetCluster) {
                const hostLogOffset = existsSync(hostLog) ? statSync(hostLog).size : 0;
                if (existsSync(pidFile)) unlinkSync(pidFile);
                const proc = spawn(process.execPath, [npmCli, 'run', 'dev'], {
                    cwd: app,
                    env,
                    windowsHide: true,
                    stdio: [stdinMode, 'pipe', 'pipe'],
                });
                trackedPids.add(proc.pid);
                let out = '';
                proc.stdout.on('data', chunk => { out += chunk; });
                proc.stderr.on('data', chunk => { out += chunk; });
                try {
                    await waitUntil(() => out.includes('Press q and Enter') || proc.exitCode !== null, 30000,
                        () => `npm run dev (${stdinMode}) did not become ready:\n` + out);
                    if (!out.includes('Press q and Enter')) throw new Error(`npm run dev (${stdinMode}) exited before ready:\n` + out);
                    const javaPid = Number(readFileSync(pidFile, 'utf8').trim());
                    trackedPids.add(javaPid);
                    const pgState = postmasterState(targetCluster.data);
                    assert.ok(pgState?.pid, 'Expected running managed PostgreSQL postmaster.pid');
                    trackedPids.add(pgState.pid);
                    assert.equal(targetCluster.selectOne(), '1');
                    return {proc, javaPid, pgPid: pgState.pid, output: () => out};
                } catch (error) {
                    if (proc.pid && isRunning(proc.pid)) {
                        try { process.kill(proc.pid, 'SIGKILL'); } catch { /* Already exited. */ }
                    }
                    if (stdinMode === 'pipe') proc.stdin.destroy();
                    if (existsSync(pidFile)) {
                        const maybePid = Number(readFileSync(pidFile, 'utf8').trim());
                        if (maybePid && isRunning(maybePid)) {
                            try { process.kill(maybePid, 'SIGKILL'); } catch { /* Already exited. */ }
                        }
                        unlinkSync(pidFile);
                    }
                    throw attachCurrentHostLogConflict(error, hostLog, hostLogOffset);
                }
            }

            // 1. Piped stdin: kill ONLY npm and close stdin without CI=true.
            // Vite must NOT call process.exit() ahead of TypeSer; PostgreSQL must shut down cleanly.
            const {dbaEntry, authoringPort, pgPort, baseEnv, piped} = await withPortConflictRetry(async () => {
                const nextDbaEntry = await allocatePortPair();
                const usedPorts = new Set([nextDbaEntry, nextDbaEntry + 1, nextDbaEntry + 2]);
                const nextAuthoringPort = await allocatePort(usedPorts);
                usedPorts.add(nextAuthoringPort);
                const nextPgPort = await allocatePort(usedPorts);
                const registry = {
                    version: 1,
                    environments: {dev: {authoringProfile: 'dev', authoringPort: nextAuthoringPort}},
                    schemas: {app: {name: 'App', sourcePath: '.', localNumber: 1, targets: {dev: {authOrigin: null}}}},
                    assets: {},
                    applications: {
                        'app.dba': {
                            name: 'Fixture DBA',
                            schema: 'app',
                            sourcePath: 'dba',
                            siteId: 1,
                            requestMode: 'dba',
                            authoring: {start: true, publish: false},
                            actions: ['start'],
                            groups: [],
                            prepare: [],
                            assets: {publicDir: 'dba', shared: null},
                            targets: {dev: {entryPointId: nextDbaEntry, origin: null, profiles: ['dev']}},
                        },
                    },
                };
                writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify(registry, null, 2) + '\n');
                const pgData = dataPath(app);
                if (existsSync(pgData)) rmSync(pgData, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
                cluster = initManagedCluster(app, pgBin, nextPgPort);
                writeFileSync(path.join(app, '.local/create-typeser.json'), JSON.stringify({
                    mode: 'new',
                    ready: true,
                    schema: 'app',
                    pgBin,
                    port: nextPgPort,
                    javaHome,
                }, null, 2) + '\n');
                const nextEnv = {
                    ...cleanNonNpmEnv(process.env),
                    ...extraEnv,
                    TYPESER_TEST_HOST_PORT: String(nextAuthoringPort),
                    TYPESER_TEST_DBA_PORT: String(nextDbaEntry),
                    TYPESER_TEST_PID_FILE: pidFile,
                };
                assert.equal(nextEnv.CI, undefined, 'Test must run without CI=true so Vite EOF behavior is exercised');
                try {
                    const started = await startSession('pipe', nextEnv, cluster);
                    return {dbaEntry: nextDbaEntry, authoringPort: nextAuthoringPort, pgPort: nextPgPort, baseEnv: nextEnv, piped: started};
                } catch (error) {
                    if (cluster && existsSync(path.join(cluster.data, 'PG_VERSION'))) {
                        try { stopDatabase(app, cluster.plan); } catch { /* Already stopped. */ }
                    }
                    throw error;
                }
            });
            process.kill(piped.proc.pid, 'SIGKILL');
            piped.proc.stdin.end();
            await waitUntil(() => !isRunning(piped.proc.pid), 5000, 'npm process did not exit');
            await waitUntil(() => !isRunning(piped.javaPid), 10000, () => 'Java host survived:\n' + piped.output());
            await waitUntil(() => postmasterState(cluster.data) === null, 15000, 'postmaster.pid remained after npm exit');
            await waitUntil(() => isPortFree(authoringPort) && isPortFree(dbaEntry) && isPortFree(pgPort), 5000,
                'Ports stayed busy after piped npm shutdown');
            assert.equal(cluster.controlState(), 'shut down', 'PostgreSQL must finish a clean shutdown, not crash');

            // 2. Restart on the exact same ports with stdin redirected to NUL (stdio: ignore) without CI=true.
            // The session must stay alive while npm is alive, then shut down PostgreSQL cleanly when npm dies.
            const nulled = await startSession('ignore', baseEnv, cluster);
            await delay(1500);
            assert.equal(nulled.proc.exitCode, null, () => 'NUL stdin caused premature exit:\n' + nulled.output());
            assert.ok(isRunning(nulled.javaPid), 'Java host exited prematurely under NUL stdin');
            assert.equal(cluster.selectOne(), '1', 'PostgreSQL stopped prematurely under NUL stdin');

            process.kill(nulled.proc.pid, 'SIGKILL');
            await waitUntil(() => !isRunning(nulled.proc.pid), 5000, 'NUL npm process did not exit');
            await waitUntil(() => !isRunning(nulled.javaPid), 10000, () => 'Java host survived NUL npm death:\n' + nulled.output());
            await waitUntil(() => postmasterState(cluster.data) === null, 15000, 'postmaster.pid remained after NUL npm death');
            await waitUntil(() => isPortFree(authoringPort) && isPortFree(dbaEntry) && isPortFree(pgPort), 5000,
                'Ports stayed busy after NUL npm shutdown');
            assert.equal(cluster.controlState(), 'shut down', 'PostgreSQL must finish a clean shutdown after NUL npm exit');

            // 3. Immediate npm kill right after readiness with NUL stdin must also shut down cleanly
            // (verifies parent npm PID discovery completes before reporting readiness).
            const immediateNulled = await startSession('ignore', baseEnv, cluster);
            process.kill(immediateNulled.proc.pid, 'SIGKILL');
            await waitUntil(() => !isRunning(immediateNulled.proc.pid), 5000, 'Immediate NUL npm process did not exit');
            await waitUntil(() => !isRunning(immediateNulled.javaPid), 10000, () => 'Java host survived immediate NUL npm death:\n' + immediateNulled.output());
            await waitUntil(() => postmasterState(cluster.data) === null, 15000, 'postmaster.pid remained after immediate NUL npm death');
            await waitUntil(() => isPortFree(authoringPort) && isPortFree(dbaEntry) && isPortFree(pgPort), 5000,
                'Ports stayed busy after immediate NUL npm shutdown');
            assert.equal(cluster.controlState(), 'shut down', 'PostgreSQL must finish a clean shutdown after immediate NUL npm exit');
        } finally {
            for (const pid of trackedPids) {
                if (pid && isRunning(pid)) {
                    try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
                }
            }
            if (cluster && existsSync(path.join(cluster.data, 'PG_VERSION'))) {
                try { stopDatabase(app, cluster.plan); } catch { /* Already stopped. */ }
            }
            for (const pid of trackedPids) {
                for (const end = Date.now() + 3000; pid && isRunning(pid) && Date.now() < end;) await delay(50);
            }
            if (nodeModulesLink && existsSync(nodeModulesLink)) {
                try { rmdirSync(nodeModulesLink); } catch { /* Already removed. */ }
            }
            assert.equal(path.dirname(realpathSync.native(work)), temp);
            try { rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}); }
            catch (cleanupError) { console.error('Cleanup warning:', cleanupError.message); }
        }
    });

test('TSR207-V02: losing the npm session during javaHost source compilation stops Maven Wrapper and releases resources', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-npm-source-cancel-'));
    const app = path.join(work, 'app');
    const trackedPids = new Set();
    let nodeModulesLink;
    let cluster;
    try {
        const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
        const hostVersion = rootManifest.typeserHost;
        ({nodeModulesLink} = stageNpmDevApp(work, app, hostVersion, {javaHost: 'source'}));
        const npmCli = resolveNpmCli();

        const jdkBin = detectedBin('java');
        let javaHome;
        if (jdkBin) {
            javaHome = path.dirname(jdkBin);
        } else {
            assert.notEqual(process.platform, 'win32', 'Install JDK 21+ to run the Windows source-build cancel test.');
            javaHome = path.join(work, 'fake-jdk');
            mkdirSync(path.join(javaHome, 'bin'), {recursive: true});
            const javac = path.join(javaHome, 'bin/javac');
            writeFileSync(javac, '#!/bin/sh\necho "javac 25.0.0"\n');
            chmodSync(javac, 0o755);
        }

        // Stub Maven Wrapper that spawns a long-running child process and writes its PID so we can verify full-tree termination.
        const javaDir = path.join(app, 'java');
        mkdirSync(path.join(javaDir, '.mvn'), {recursive: true});
        writeFileSync(path.join(javaDir, 'pom.xml'), '<project/>\n');
        writeFileSync(path.join(javaDir, '.mvn/wrapper.properties'), 'wrapper=fixture\n');
        const wrapperPidFile = path.join(app, '.local/mvnw-child.pid');
        const sleeperScript = path.join(work, 'mvnw-sleeper.mjs');
        writeFileSync(sleeperScript, [
            'import {writeFileSync} from "node:fs";',
            `writeFileSync(${JSON.stringify(wrapperPidFile)}, String(process.pid));`,
            'setInterval(() => {}, 60000);',
        ].join('\n') + '\n');
        writeFileSync(path.join(javaDir, 'mvnw.cmd'), `@echo off\r\n"${process.execPath}" "${sleeperScript}"\r\n`);
        writeFileSync(path.join(javaDir, 'mvnw'), `#!/bin/sh\n"${process.execPath}" "${sleeperScript}"\n`);
        chmodSync(path.join(javaDir, 'mvnw'), 0o755);

        const pgBin = process.platform === 'win32' ? detectedBin('postgresql') : null;
        const hostLog = path.join(app, '.local/host.log');
        const {pgPort, proc, wrapperPid, output} = await withPortConflictRetry(async () => {
            const hostLogOffset = existsSync(hostLog) ? statSync(hostLog).size : 0;
            const dbaEntry = await allocatePortPair();
            const usedPorts = new Set([dbaEntry, dbaEntry + 1, dbaEntry + 2]);
            const authoringPort = await allocatePort(usedPorts);
            usedPorts.add(authoringPort);
            let nextPgPort = null;
            if (pgBin) {
                nextPgPort = await allocatePort(usedPorts);
                const pgData = dataPath(app);
                if (existsSync(pgData)) rmSync(pgData, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
                cluster = initManagedCluster(app, pgBin, nextPgPort);
            }
            const registry = {
                version: 1,
                environments: {dev: {authoringProfile: 'dev', authoringPort}},
                schemas: {app: {name: 'App', sourcePath: '.', localNumber: 1, targets: {dev: {authOrigin: null}}}},
                assets: {},
                applications: {
                    'app.dba': {
                        name: 'Fixture DBA',
                        schema: 'app',
                        sourcePath: 'dba',
                        siteId: 1,
                        requestMode: 'dba',
                        authoring: {start: true, publish: false},
                        actions: ['start'],
                        groups: [],
                        prepare: [],
                        assets: {publicDir: 'dba', shared: null},
                        targets: {dev: {entryPointId: dbaEntry, origin: null, profiles: ['dev']}},
                    },
                },
            };
            writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify(registry, null, 2) + '\n');
            writeFileSync(path.join(app, '.local/create-typeser.json'), JSON.stringify(
                cluster
                    ? {mode: 'new', ready: true, schema: 'app', pgBin, port: nextPgPort, javaHome}
                    : {mode: 'existing', ready: true, schema: 'app', javaHome},
                null, 2,
            ) + '\n');
            if (existsSync(wrapperPidFile)) unlinkSync(wrapperPidFile);
            const nextProc = spawn(process.execPath, [npmCli, 'run', 'dev'], {
                cwd: app,
                env: cleanNonNpmEnv(process.env),
                windowsHide: true,
                stdio: ['pipe', 'pipe', 'pipe'],
            });
            trackedPids.add(nextProc.pid);
            let out = '';
            nextProc.stdout.on('data', chunk => { out += chunk; });
            nextProc.stderr.on('data', chunk => { out += chunk; });
            try {
                await waitUntil(() => existsSync(wrapperPidFile) || nextProc.exitCode !== null, 20000,
                    () => 'Maven Wrapper fixture did not start:\n' + out);
                if (!existsSync(wrapperPidFile)) throw new Error('Maven Wrapper fixture exited before start:\n' + out);
                const nextWrapperPid = Number(readFileSync(wrapperPidFile, 'utf8').trim());
                trackedPids.add(nextWrapperPid);
                assert.ok(isRunning(nextWrapperPid), 'Maven Wrapper child should be running during compilation');
                if (cluster) {
                    const pgState = postmasterState(cluster.data);
                    assert.ok(pgState?.pid, 'Managed PostgreSQL should be running during source compilation');
                    trackedPids.add(pgState.pid);
                    assert.equal(cluster.selectOne(), '1');
                }
                return {pgPort: nextPgPort, proc: nextProc, wrapperPid: nextWrapperPid, output: () => out};
            } catch (error) {
                if (nextProc.pid && isRunning(nextProc.pid)) {
                    try { process.kill(nextProc.pid, 'SIGKILL'); } catch { /* Already exited. */ }
                }
                nextProc.stdin.destroy();
                if (cluster && existsSync(path.join(cluster.data, 'PG_VERSION'))) {
                    try { stopDatabase(app, cluster.plan); } catch { /* Already stopped. */ }
                }
                throw attachCurrentHostLogConflict(error, hostLog, hostLogOffset);
            }
        });

        // Kill ONLY npm and close stdin while Maven Wrapper is still compiling.
        process.kill(proc.pid, 'SIGKILL');
        proc.stdin.end();
        await waitUntil(() => !isRunning(proc.pid), 5000, 'npm process did not exit');
        await waitUntil(() => !isRunning(wrapperPid), 10000, () => 'Maven Wrapper build survived npm exit:\n' + output());
        if (cluster) {
            await waitUntil(() => postmasterState(cluster.data) === null, 15000, 'postmaster.pid remained after cancelled source build');
            await waitUntil(() => isPortFree(pgPort), 5000, 'PostgreSQL port stayed busy after cancelled source build');
            assert.equal(cluster.controlState(), 'shut down', 'PostgreSQL must finish a clean shutdown after cancelled source build');
        }
        const cacheDir = path.join(app, '.local/java-host');
        if (existsSync(cacheDir)) {
            await waitUntil(() => readdirSync(cacheDir).length === 0, 5000,
                () => 'Partial source build artifacts remained: ' + JSON.stringify(readdirSync(cacheDir)));
        }
    } finally {
        for (const pid of trackedPids) {
            if (pid && isRunning(pid)) {
                try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
            }
        }
        if (cluster && existsSync(path.join(cluster.data, 'PG_VERSION'))) {
            try { stopDatabase(app, cluster.plan); } catch { /* Already stopped. */ }
        }
        for (const pid of trackedPids) {
            for (const end = Date.now() + 3000; pid && isRunning(pid) && Date.now() < end;) await delay(50);
        }
        if (nodeModulesLink && existsSync(nodeModulesLink)) {
            try {
                if (process.platform === 'win32') rmdirSync(nodeModulesLink);
                else unlinkSync(nodeModulesLink);
            } catch { /* Already removed. */ }
        }
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        try { rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}); }
        catch (cleanupError) { console.error('Cleanup warning:', cleanupError.message); }
    }
});

test('TSR207-R04 / TSR207-F05 / TSR207-N03 / TSR207-J02 / TSR207-M02: startOwnedViteServer answers HTTP 503 during startup, never installs Vite exit handlers, preserves async configResolved and early pre-plugin listeners, serves HMR before/after restart, and frees ports on close', async () => {
    const {startOwnedViteServer} = await import('../../tooling/application/vite-exit.mjs');
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-vite-listeners-'));
    const prevCI = process.env.CI;
    delete process.env.CI;
    const closeServerAndExit = () => {};
    function releaseToolResources() { closeServerAndExit(); }
    function ordinaryCleanup() {}
    const pluginSigterm = () => {};
    const pluginStdinEnd = () => {};
    const postStartSigterm = () => {};
    const postStartStdinEnd = () => {};
    const pluginSockets = [];
    let releaseSocketCalls = 0;
    const releaseSocket = () => {
        releaseSocketCalls++;
        for (const sock of pluginSockets) {
            if (sock.listening) {
                sock.close();
                sock.closeAllConnections?.();
            }
        }
    };
    let site;
    try {
        writeFileSync(path.join(work, 'index.html'), '<!doctype html><title>Listener Check</title><script type="module" src="/main.js"></script>\n');
        writeFileSync(path.join(work, 'main.js'), 'export const rev = 1;\nif (import.meta.hot) import.meta.hot.accept();\n');

        let asyncPluginPort = 0;
        let signalConfigEntered;
        let unblockConfig;
        let blockedOnce = false;
        const resetStartupGate = () => {
            const entered = new Promise(resolve => { signalConfigEntered = resolve; });
            const gate = new Promise(resolve => { unblockConfig = resolve; });
            return {entered, gate};
        };
        let startupGate = resetStartupGate();

        const asyncConfigResolvedPlugin = {
            name: 'fixture-async-config-resolved-socket',
            async configResolved() {
                if (!blockedOnce) {
                    blockedOnce = true;
                    signalConfigEntered();
                    await startupGate.gate;
                }
                if (!pluginSockets.length) {
                    const sock = createServer();
                    await new Promise((resolve, reject) => {
                        sock.once('error', reject);
                        sock.listen(0, '127.0.0.1', () => {
                            sock.off('error', reject);
                            resolve();
                        });
                    });
                    asyncPluginPort = sock.address().port;
                    pluginSockets.push(sock);
                }
                if (!process.listeners('SIGTERM').includes(releaseSocket)) process.on('SIGTERM', releaseSocket);
                if (!process.stdin.listeners('end').includes(releaseSocket)) process.stdin.on('end', releaseSocket);
            },
        };
        const earlyPreSharedPlugin = {
            name: 'fixture-early-pre-shared-listener',
            enforce: 'pre',
            configureServer: {
                order: 'pre',
                handler() {
                    if (!process.listeners('SIGTERM').includes(releaseToolResources)) process.on('SIGTERM', releaseToolResources);
                    if (!process.stdin.listeners('end').includes(releaseToolResources)) process.stdin.on('end', releaseToolResources);
                    if (!process.listeners('SIGTERM').includes(ordinaryCleanup)) process.on('SIGTERM', ordinaryCleanup);
                    if (!process.stdin.listeners('end').includes(ordinaryCleanup)) process.stdin.on('end', ordinaryCleanup);
                },
            },
        };
        const externalPlugin = {
            name: 'fixture-external-listeners',
            configureServer() {
                if (!process.listeners('SIGTERM').includes(pluginSigterm)) process.on('SIGTERM', pluginSigterm);
                if (!process.stdin.listeners('end').includes(pluginStdinEnd)) process.stdin.on('end', pluginStdinEnd);
            },
        };
        const isViteHandler = fn => fn.name === 'parentSigtermCallback' || Function.prototype.toString.call(fn).includes('sigtermCallbacks');
        const beforeSigterm = new Set(process.listeners('SIGTERM'));
        const beforeStdinEnd = new Set(process.stdin.listeners('end'));

        // TSR207-M02: send a real HTTP GET while the port is already open and configResolved is blocked;
        // it must receive an immediate HTTP 503 instead of hanging until timeout, then a second GET gets HTTP 200.
        let earlyResponse;
        site = await withPortConflictRetry(async () => {
            blockedOnce = false;
            startupGate = resetStartupGate();
            const port = await allocatePort();
            const starting = startOwnedViteServer({
                root: work,
                configFile: false,
                envDir: false,
                logLevel: 'silent',
                plugins: [asyncConfigResolvedPlugin, earlyPreSharedPlugin, externalPlugin],
            }, {host: '127.0.0.1', port});
            try {
                await Promise.race([
                    startupGate.entered,
                    starting.then(() => { throw new Error('Expected configResolved gate to run'); }),
                ]);
                earlyResponse = await fetch(`http://127.0.0.1:${port}/`, {signal: AbortSignal.timeout(1000)});
                await earlyResponse.text();
            } finally {
                unblockConfig();
            }
            return await starting;
        });
        assert.equal(earlyResponse.status, 503, 'Early HTTP request arriving before Vite middleware is ready must receive HTTP 503 immediately');

        async function verifyHttpAndHmr(expectedRev, nextRev) {
            const indexRes = await fetch(`http://127.0.0.1:${site.port}/`);
            assert.equal(indexRes.status, 200);
            assert.match(await indexRes.text(), /\/@vite\/client/);
            const clientRes = await fetch(`http://127.0.0.1:${site.port}/@vite/client`);
            assert.equal(clientRes.status, 200);
            await clientRes.text();

            const ws = new WebSocket(`ws://127.0.0.1:${site.port}/`, 'vite-hmr');
            const messages = [];
            try {
                await new Promise((resolve, reject) => {
                    ws.addEventListener('open', resolve, {once: true});
                    ws.addEventListener('error', reject, {once: true});
                });
                ws.addEventListener('message', event => messages.push(JSON.parse(event.data)));
                const mainRes = await fetch(`http://127.0.0.1:${site.port}/main.js`);
                assert.equal(mainRes.status, 200);
                assert.match(await mainRes.text(), new RegExp(`rev = ${expectedRev}`));
                await waitUntil(() => messages.some(m => m.type === 'connected'), 5000, 'Expected Vite HMR connected message');
                writeFileSync(path.join(work, 'main.js'), `export const rev = ${nextRev};\nif (import.meta.hot) import.meta.hot.accept();\n`);
                await waitUntil(() => messages.some(m => m.type === 'update'), 5000,
                    () => `Expected live HMR update message, saw: ${JSON.stringify(messages)}`);
            } finally {
                ws.close();
            }
        }

        function assertListenersIntact(phase, includePostStart) {
            assert.equal(process.listeners('SIGTERM').some(fn => !beforeSigterm.has(fn) && isViteHandler(fn)), false,
                `[${phase}] Vite must never install a SIGTERM exit handler`);
            assert.equal(process.stdin.listeners('end').some(fn => !beforeStdinEnd.has(fn) && isViteHandler(fn)), false,
                `[${phase}] Vite must never install a stdin.end exit handler`);
            for (const [label, fn] of [
                ['async configResolved releaseSocket', releaseSocket],
                ['early pre-plugin releaseToolResources', releaseToolResources],
                ['early pre-plugin ordinaryCleanup', ordinaryCleanup],
            ]) {
                assert.equal(process.listeners('SIGTERM').includes(fn), true, `[${phase}] ${label} SIGTERM listener must remain`);
                assert.equal(process.stdin.listeners('end').includes(fn), true, `[${phase}] ${label} stdin.end listener must remain`);
            }
            assert.equal(process.listeners('SIGTERM').includes(pluginSigterm), true, `[${phase}] External SIGTERM listener must remain`);
            assert.equal(process.stdin.listeners('end').includes(pluginStdinEnd), true, `[${phase}] External stdin.end listener must remain`);
            if (includePostStart) {
                assert.equal(process.listeners('SIGTERM').includes(postStartSigterm), true, `[${phase}] Post-start SIGTERM listener must remain`);
                assert.equal(process.stdin.listeners('end').includes(postStartStdinEnd), true, `[${phase}] Post-start stdin.end listener must remain`);
            }
        }

        assertListenersIntact('initial', false);
        await verifyHttpAndHmr(1, 2);

        process.on('SIGTERM', postStartSigterm);
        process.stdin.on('end', postStartStdinEnd);
        await site.restart();

        assertListenersIntact('after-restart', true);
        await verifyHttpAndHmr(2, 3);

        // Emitting SIGTERM must invoke the async configResolved plugin's releaseSocket once and close its loopback socket.
        assert.equal(await isPortFree(asyncPluginPort), false, 'Async plugin loopback socket should be open before SIGTERM');
        process.emit('SIGTERM', 'SIGTERM');
        assert.equal(releaseSocketCalls, 1, 'Async plugin SIGTERM cleanup handler must be called once');
        await waitUntil(() => isPortFree(asyncPluginPort), 5000, 'Async plugin loopback socket must close on SIGTERM');

        const sitePort = site.port;
        assert.equal(await isPortFree(sitePort), false, 'Owned Vite HTTP port should be bound before close()');
        await site.close();
        site = null;
        await waitUntil(() => isPortFree(sitePort), 5000, 'Owned Vite HTTP port must be released after close()');
    } finally {
        if (site) await site.close();
        for (const sock of pluginSockets) {
            if (sock.listening) {
                await new Promise(resolve => { sock.close(resolve); sock.closeAllConnections?.(); });
            }
        }
        process.off('SIGTERM', releaseSocket);
        process.stdin.off('end', releaseSocket);
        process.off('SIGTERM', releaseToolResources);
        process.stdin.off('end', releaseToolResources);
        process.off('SIGTERM', ordinaryCleanup);
        process.stdin.off('end', ordinaryCleanup);
        process.off('SIGTERM', pluginSigterm);
        process.stdin.off('end', pluginStdinEnd);
        process.off('SIGTERM', postStartSigterm);
        process.stdin.off('end', postStartStdinEnd);
        if (prevCI === undefined) delete process.env.CI;
        else process.env.CI = prevCI;
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true});
    }
});

test('TSR207-F06 / TSR207-N04: port-conflict retry recovers from both direct EADDRINUSE and child Java BindException in current host.log without retrying non-port errors', async () => {
    let attempts = 0;
    let cleaned = 0;
    const blockers = [];
    const bound = [];
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-bind-retry-'));
    const app = path.join(work, 'app');
    let runningHost;
    try {
        const result = await withPortConflictRetry(async attempt => {
            attempts = attempt;
            const dbaEntry = await allocatePortPair();
            const targetPort = dbaEntry + 1;
            if (attempt === 1) {
                const blocker = createServer();
                await new Promise((resolve, reject) => {
                    blocker.once('error', reject);
                    blocker.listen(targetPort, '127.0.0.1', () => {
                        blocker.off('error', reject);
                        resolve();
                    });
                });
                blockers.push(blocker);
            }
            const server = createServer();
            try {
                await new Promise((resolve, reject) => {
                    server.once('error', reject);
                    server.listen(targetPort, '127.0.0.1', () => {
                        server.off('error', reject);
                        resolve();
                    });
                });
                bound.push(server);
                return {dbaEntry, targetPort};
            } catch (error) {
                cleaned++;
                throw error;
            }
        });
        assert.equal(attempts, 2);
        assert.equal(cleaned, 1);
        assert.equal(result.targetPort, result.dbaEntry + 1);

        let nonPortAttempts = 0;
        await assert.rejects(withPortConflictRetry(async () => {
            nonPortAttempts++;
            throw new Error('unrelated fixture error');
        }), /unrelated fixture error/);
        assert.equal(nonPortAttempts, 1, 'Non-port errors must fail immediately without retry');

        // TSR207-N04: real child Java host fails with BindException after startHost pre-probe passes;
        // retry reads ONLY the current attempt slice of .local/host.log, recovers on attempt 2,
        // and still fails immediately on a later non-port startup error despite the earlier BindException in host.log.
        const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
        const hostVersion = rootManifest.typeserHost;
        const platform = path.join(app, 'node_modules/typeser');
        mkdirSync(path.join(platform, 'bin'), {recursive: true});
        mkdirSync(path.join(platform, 'src/tooling/application'), {recursive: true});
        mkdirSync(path.join(app, '.local'), {recursive: true});
        writeFileSync(path.join(platform, 'package.json'), JSON.stringify({name: 'typeser', version: rootManifest.version, typeserHost: hostVersion, type: 'module'}) + '\n');
        copyFileSync(path.join(repoRoot, 'bin/typeser.mjs'), path.join(platform, 'bin/typeser.mjs'));
        copyApplicationModules(platform);
        const {javaHome, extraEnv} = prepareJavaHostFixture(work, app, hostVersion);
        writeFileSync(path.join(app, 'package.json'), JSON.stringify({name: 'fixture-bind-retry', type: 'module', typeser: {javaHost: 'binary'}}) + '\n');
        const pidFile = path.join(app, '.local/java.pid');
        const hostLog = path.join(app, '.local/host.log');
        const {startHost} = await import(pathToFileURL(path.join(platform, 'src/tooling/application/host.mjs')).href);

        async function runHostWithEnv(overrides) {
            const hostLogOffset = existsSync(hostLog) ? statSync(hostLog).size : 0;
            const dbaEntry = await allocatePortPair();
            const authoringPort = await allocatePort(new Set([dbaEntry, dbaEntry + 1, dbaEntry + 2]));
            const registry = {
                version: 1,
                environments: {dev: {authoringProfile: 'dev', authoringPort}},
                schemas: {},
                assets: {},
                applications: {
                    'app.dba': {name: 'Fixture DBA', schema: 'app', requestMode: 'dba', targets: {dev: {entryPointId: dbaEntry}}},
                },
            };
            writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify(registry, null, 2) + '\n');
            if (existsSync(pidFile)) unlinkSync(pidFile);
            const envPatch = {
                ...extraEnv,
                TYPESER_TEST_HOST_PORT: String(authoringPort),
                TYPESER_TEST_DBA_PORT: String(dbaEntry),
                TYPESER_TEST_PID_FILE: pidFile,
                ...overrides,
            };
            const previous = {};
            for (const [k, v] of Object.entries(envPatch)) {
                previous[k] = process.env[k];
                if (v === undefined) delete process.env[k];
                else process.env[k] = v;
            }
            try {
                return await startHost(app, {schema: 'app', javaHome}, registry);
            } catch (error) {
                throw attachCurrentHostLogConflict(error, hostLog, hostLogOffset);
            } finally {
                for (const [k, v] of Object.entries(previous)) {
                    if (v === undefined) delete process.env[k];
                    else process.env[k] = v;
                }
            }
        }

        let javaBindAttempts = 0;
        runningHost = await withPortConflictRetry(async attempt => {
            javaBindAttempts = attempt;
            return await runHostWithEnv({
                TYPESER_TEST_HOLD_PORT_BEFORE_BIND: attempt === 1 ? '1' : undefined,
                TYPESER_TEST_FAIL_START: undefined,
            });
        });
        assert.equal(javaBindAttempts, 2, 'Expected real child BindException/EADDRINUSE in host.log to trigger retry and succeed on attempt 2');
        assert.equal(runningHost.pg, 1);
        await runningHost.stop();
        runningHost = null;
        assert.match(readFileSync(hostLog, 'utf8'), /BindException|Address already in use|EADDRINUSE/i);

        // Now host.log ALREADY contains attempt 1's BindException; a fresh non-port startup error must NOT retry.
        let javaNonPortAttempts = 0;
        await assert.rejects(withPortConflictRetry(async () => {
            javaNonPortAttempts++;
            return await runHostWithEnv({
                TYPESER_TEST_HOLD_PORT_BEFORE_BIND: undefined,
                TYPESER_TEST_BAD_BIND_ADDR: undefined,
                TYPESER_TEST_FAIL_START: '1',
            });
        }), /The Java host did not register the application/);
        assert.equal(javaNonPortAttempts, 1, 'Stale BindException from an earlier host.log attempt must not cause non-port startup errors to retry');

        // TSR207-J03: BindException with Cannot assign requested address (EADDRNOTAVAIL) is NOT a port conflict and must not retry.
        let javaBadAddrAttempts = 0;
        await assert.rejects(withPortConflictRetry(async () => {
            javaBadAddrAttempts++;
            return await runHostWithEnv({
                TYPESER_TEST_HOLD_PORT_BEFORE_BIND: undefined,
                TYPESER_TEST_FAIL_START: undefined,
                TYPESER_TEST_BAD_BIND_ADDR: '1',
            });
        }), /The Java host did not register the application/);
        assert.equal(javaBadAddrAttempts, 1, 'BindException: Cannot assign requested address must fail immediately without retry');
        assert.match(readFileSync(hostLog, 'utf8'), /Cannot assign requested address|EADDRNOTAVAIL/i);
    } finally {
        if (runningHost) await runningHost.stop();
        for (const srv of [...bound, ...blockers]) {
            await new Promise(resolve => srv.close(resolve));
        }
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        try { rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}); }
        catch (cleanupError) { console.error('Cleanup warning:', cleanupError.message); }
    }
});

test('TSR207-R01 / TSR207-F02: POSIX sourceClasspath drains live process-group members promptly without stalling on exited/zombie children',
    {skip: process.platform === 'win32'}, async () => {
        const {sourceClasspath} = await import('../../tooling/application/source-host.mjs');
        const temp = realpathSync.native(tmpdir());
        const work = mkdtempSync(path.join(temp, 'typeser-posix-pgid-drain-'));
        const trackedPids = new Set();
        try {
            const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
            const hostVersion = rootManifest.typeserHost;
            const platform = path.join(work, 'platform');
            mkdirSync(path.join(platform, 'src/java'), {recursive: true});
            mkdirSync(path.join(platform, 'src/maven'), {recursive: true});
            mkdirSync(path.join(platform, 'src/java-resources'), {recursive: true});
            writeFileSync(path.join(platform, 'src/java/App.java'), 'class App {}\n');
            writeFileSync(path.join(platform, 'src/maven/parent.xml'), '<project/>\n');
            writeFileSync(path.join(platform, 'src/maven/host-parent.xml'), '<project/>\n');
            writeFileSync(path.join(platform, 'src/java-resources/application.yml'), 'server:\n');
            writeFileSync(path.join(platform, 'src/java-resources/log4j2-tomcat.xml'), '<Configuration/>\n');

            const fakeJdk = path.join(work, 'fake-jdk');
            mkdirSync(path.join(fakeJdk, 'bin'), {recursive: true});
            const javac = path.join(fakeJdk, 'bin/javac');
            writeFileSync(javac, '#!/bin/sh\necho "javac 25.0.0"\n');
            chmodSync(javac, 0o755);

            for (const mode of ['fast', 'slow']) {
                const project = path.join(work, 'project-' + mode);
                const javaDir = path.join(project, 'java');
                mkdirSync(path.join(javaDir, '.mvn'), {recursive: true});
                mkdirSync(path.join(project, '.local'), {recursive: true});
                writeFileSync(path.join(javaDir, 'pom.xml'), '<project/>\n');
                writeFileSync(path.join(javaDir, '.mvn/wrapper.properties'), 'wrapper=fixture\n');
                const workerPidFile = path.join(project, '.local/worker.pid');
                const workerScript = path.join(work, `worker-${mode}.mjs`);
                writeFileSync(workerScript, [
                    'import {writeFileSync} from "node:fs";',
                    mode === 'slow'
                        ? 'process.on("SIGTERM", () => { setTimeout(() => process.exit(0), 12000); });'
                        : 'process.on("SIGTERM", () => process.exit(0));',
                    `writeFileSync(${JSON.stringify(workerPidFile)}, String(process.pid));`,
                    'setInterval(() => {}, 60000);',
                ].join('\n') + '\n');
                // Launch worker in the background and wait; on SIGTERM sh exits immediately while slow worker lingers.
                writeFileSync(path.join(javaDir, 'mvnw'), [
                    '#!/bin/sh',
                    'trap "exit 143" TERM',
                    `"${process.execPath}" "${workerScript}" &`,
                    'wait',
                ].join('\n') + '\n');
                writeFileSync(path.join(javaDir, 'mvnw.cmd'), '@echo off\r\n');
                chmodSync(path.join(javaDir, 'mvnw'), 0o755);

                const controller = new AbortController();
                const posixGraceMs = mode === 'slow' ? 800 : 5000;
                const started = sourceClasspath(project, platform, hostVersion, fakeJdk, {signal: controller.signal, posixGraceMs});
                await waitUntil(() => existsSync(workerPidFile), 10000, `Worker (${mode}) did not start`);
                const workerPid = Number(readFileSync(workerPidFile, 'utf8').trim());
                trackedPids.add(workerPid);
                assert.ok(isRunning(workerPid), `Worker (${mode}) should be alive before abort`);

                const abortAt = Date.now();
                controller.abort(new Error('session lost'));
                await assert.rejects(started, /Java compilation interrupted/);
                const elapsed = Date.now() - abortAt;
                assert.equal(isRunning(workerPid), false, `Worker (${mode}) must already be stopped when sourceClasspath returns`);
                if (mode === 'fast') {
                    assert.ok(elapsed < 2000, `Fast worker must not stall on grace/zombie wait (elapsed=${elapsed}ms)`);
                } else {
                    assert.ok(elapsed >= 700 && elapsed < 3500, `Slow worker must respect grace period then stop promptly after SIGKILL (elapsed=${elapsed}ms)`);
                }
                const cacheDir = path.join(project, '.local/java-host');
                assert.deepEqual(readdirSync(cacheDir), [], `Partial build directory must be cleaned after ${mode} worker exits`);
            }
        } finally {
            for (const pid of trackedPids) {
                if (pid && isRunning(pid)) {
                    try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
                }
            }
            assert.equal(path.dirname(realpathSync.native(work)), temp);
            rmSync(work, {recursive: true, force: true});
        }
    });

test('T-11: typeser dev hot-restarts one or all Vite sites with r / r <site> while keeping Java host PID alive', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-vite-hot-restart-'));
    const app = path.join(work, 'app');
    const nodeModulesLink = path.join(work, 'node_modules');
    const trackedPids = new Set();
    try {
        const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
        const hostVersion = rootManifest.typeserHost;
        const platform = path.join(app, 'node_modules/typeser');
        mkdirSync(path.join(platform, 'bin'), {recursive: true});
        mkdirSync(path.join(platform, 'src/tooling/application'), {recursive: true});
        mkdirSync(path.join(platform, 'dist'), {recursive: true});
        writeFileSync(path.join(platform, 'package.json'), JSON.stringify({
            name: 'typeser', version: rootManifest.version, typeserHost: hostVersion, type: 'module',
        }) + '\n');
        copyFileSync(path.join(repoRoot, 'bin/typeser.mjs'), path.join(platform, 'bin/typeser.mjs'));
        copyApplicationModules(platform);
        copyFileSync(path.join(repoRoot, 'src/tooling/package-sources.mjs'), path.join(platform, 'src/tooling/package-sources.mjs'));
        copyFileSync(path.join(repoRoot, 'src/tooling/configuration-sql-boundary.mjs'), path.join(platform, 'src/tooling/configuration-sql-boundary.mjs'));
        writeFileSync(path.join(platform, 'dist/vite-class-source.mjs'),
            'export const devClassSourcePlugin = () => ({plugin: {name: "fixture-class-source"}, generateScopedName: name => name});\n');
        symlinkSync(path.join(repoRoot, 'node_modules'), nodeModulesLink, process.platform === 'win32' ? 'junction' : 'dir');

        mkdirSync(path.join(app, '.local'), {recursive: true});
        mkdirSync(path.join(app, 'secrets'), {recursive: true});
        mkdirSync(path.join(app, 'dba'), {recursive: true});
        mkdirSync(path.join(app, 'web'), {recursive: true});
        mkdirSync(path.join(app, 'public'), {recursive: true});
        writeFileSync(path.join(app, 'dba/index.html'), '<!doctype html><title>Fixture DBA</title><p>Installed: %TYPESER_CONFIG_IN_NODE_MODULES%</p>\n');
        writeFileSync(path.join(app, 'web/index.html'), '<!doctype html><title>Fixture Web v1</title>\n');
        writeFileSync(path.join(app, 'md.tsx'), 'export const configuration = {};\n');
        writeFileSync(path.join(app, 'md-forms.tsx'), 'export const forms = {};\n');
        writeFileSync(path.join(app, 'secrets/dev-secrets.json'), JSON.stringify({
            TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/fixture',
            TYPESER_DATABASE_USER: 'fixture',
            TYPESER_DATABASE_PASSWORD: 'fixture',
            TYPESER_DEPLOY_TOKEN: 'restart-fixture-token',
        }) + '\n');
        writeFileSync(path.join(app, 'package.json'), JSON.stringify({
            name: 'fixture-restart-app', type: 'module', typeser: {javaHost: 'binary'},
        }) + '\n');

        const {javaHome, extraEnv} = prepareJavaHostFixture(work, app, hostVersion);
        writeFileSync(path.join(app, '.local/create-typeser.json'), JSON.stringify({
            mode: 'existing', ready: true, schema: 'app', javaHome,
        }, null, 2) + '\n');

        const pidFile = path.join(app, '.local/java.pid');
        const {proc, dbaPort, webPort, output} = await withPortConflictRetry(async () => {
            const excluded = new Set();
            const nextDbaPort = await allocatePortPair(excluded);
            excluded.add(nextDbaPort); excluded.add(nextDbaPort + 1);
            let nextWebPort;
            for (let attempt = 0; attempt < 60; attempt++) {
                const base = await allocatePort(excluded);
                if (!excluded.has(base + 1) && !excluded.has(base + 2) &&
                    await isPortFree(base + 1) && await isPortFree(base + 2)) {
                    nextWebPort = base;
                    break;
                }
            }
            assert.ok(nextWebPort, 'Could not allocate consecutive ports for corp site');
            excluded.add(nextWebPort); excluded.add(nextWebPort + 1); excluded.add(nextWebPort + 2);
            const authoringPort = await allocatePort(excluded);
            writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify({
                version: 1,
                environments: {dev: {authoringProfile: 'dev', authoringPort}},
                schemas: {app: {sourcePath: '.'}},
                assets: {},
                applications: {
                    'app.dba': {name: 'Fixture DBA', schema: 'app', requestMode: 'dba', sourcePath: 'dba', assets: {publicDir: 'public'}, targets: {dev: {entryPointId: nextDbaPort}}},
                    'app.web': {name: 'Fixture Web', schema: 'app', requestMode: 'corp', sourcePath: 'web', assets: {publicDir: 'public'}, targets: {dev: {entryPointId: nextWebPort}}},
                },
            }, null, 2) + '\n');

            if (existsSync(pidFile)) unlinkSync(pidFile);
            const env = {
                ...process.env,
                ...extraEnv,
                TYPESER_TEST_HOST_PORT: String(authoringPort),
                TYPESER_TEST_DBA_PORT: String(nextDbaPort),
                TYPESER_TEST_PID_FILE: pidFile,
            };
            const child = spawn(process.execPath, [path.join(platform, 'bin/typeser.mjs'), 'dev'], {
                cwd: app, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
            });
            trackedPids.add(child.pid);
            let out = '';
            child.stdout.on('data', chunk => { out += chunk; });
            child.stderr.on('data', chunk => { out += chunk; });
            await waitUntil(() => out.includes('Press q and Enter') || child.exitCode !== null, 25000,
                () => 'typeser dev did not become ready:\n' + out);
            if (!out.includes('Press q and Enter')) throw new Error(out);
            return {proc: child, dbaPort: nextDbaPort, webPort: nextWebPort, output: () => out};
        });
        assert.ok(output().includes('Press q and Enter'), output());
        assert.ok(output().includes('r <site>'), 'Startup prompt should advertise r / r <site>:\n' + output());
        const initialJavaPid = Number(readFileSync(pidFile, 'utf8').trim());
        trackedPids.add(initialJavaPid);
        assert.ok(isRunning(initialJavaPid), 'Java host should be alive');

        const firstWeb = await fetch(`http://127.0.0.1:${webPort}/`);
        assert.equal(firstWeb.status, 200);
        assert.match(await firstWeb.text(), /Fixture Web v1/);
        const dbaUrl = `http://127.0.0.1:${dbaPort}/`;
        assert.match(await (await fetch(dbaUrl)).text(), /Installed: false/, 'Local configuration with the platform in node_modules');

        // 1. Unknown site reports available sites without touching Java or Vite.
        proc.stdin.write('r nonexistent\n');
        await waitUntil(() => output().includes('Unknown site "nonexistent"'), 10000, () => 'Expected unknown site message:\n' + output());
        assert.equal(Number(readFileSync(pidFile, 'utf8').trim()), initialJavaPid);

        // 2. Restart ONLY app.web via `r web` and verify updated page + unchanged Java PID.
        writeFileSync(path.join(app, 'web/index.html'), '<!doctype html><title>Fixture Web v2</title>\n');
        proc.stdin.write('r web\n');
        await waitUntil(() => output().includes('Restarted Fixture Web'), 15000, () => 'Expected single-site restart output:\n' + output());
        assert.equal(output().includes('Restarted Fixture DBA'), false, 'Single-site restart must not restart DBA site');
        assert.equal(Number(readFileSync(pidFile, 'utf8').trim()), initialJavaPid, 'Java host PID must remain unchanged after r <site>');
        assert.ok(isRunning(initialJavaPid));
        const restartedWeb = await fetch(`http://127.0.0.1:${webPort}/`);
        assert.equal(restartedWeb.status, 200);
        assert.match(await restartedWeb.text(), /Fixture Web v2/);

        // 3. Re-read the configuration source on restart, keeping the same DBA site and Java host.
        const registryFile = path.join(app, 'typeser-apps.json');
        const registry = JSON.parse(readFileSync(registryFile, 'utf8'));
        registry.schemas.app.sourcePath = 'node_modules/example';
        const installed = path.join(app, registry.schemas.app.sourcePath);
        mkdirSync(installed);
        for (const file of ['md.tsx', 'md-forms.tsx']) copyFileSync(path.join(app, file), path.join(installed, file));
        writeFileSync(registryFile, JSON.stringify(registry));
        proc.stdin.write('r\n');
        await waitUntil(() => output().includes('Restarted Fixture DBA') && (output().match(/Restarted Fixture Web/g)?.length ?? 0) >= 2,
            20000, () => 'Expected all-sites restart output:\n' + output());
        assert.equal(Number(readFileSync(pidFile, 'utf8').trim()), initialJavaPid, 'Java host PID must remain unchanged after r');
        assert.ok(isRunning(initialJavaPid));
        const restartedDba = await fetch(dbaUrl);
        assert.equal(restartedDba.status, 200);
        assert.match(await restartedDba.text(), /Installed: true/);
        assert.equal((await fetch(`http://127.0.0.1:${webPort}/`)).status, 200);

        // 4. Clean shutdown via q + Enter stops all Vite sites and Java host cleanly.
        proc.stdin.write('q\n');
        await waitUntil(() => proc.exitCode !== null, 15000, () => 'typeser dev did not exit cleanly on q:\n' + output());
        assert.equal(proc.exitCode, 0, 'typeser dev must exit with code 0 on q:\n' + output());
        await waitUntil(() => !isRunning(initialJavaPid), 10000, 'Java host must stop after q');
        assert.equal(await isPortFree(dbaPort), true, 'DBA Vite port must be freed after q');
        assert.equal(await isPortFree(webPort), true, 'Web Vite port must be freed after q');
    } finally {
        for (const pid of trackedPids) {
            if (pid && isRunning(pid)) {
                try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
            }
        }
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        try { rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}); }
        catch { /* Best-effort temp cleanup on Windows. */ }
    }
});
