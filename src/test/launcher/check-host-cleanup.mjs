import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));

async function allocatePort() {
    const server = createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const {port} = server.address();
    await new Promise(resolve => server.close(resolve));
    return port;
}

async function isPortFree(port) {
    return await new Promise(resolve => {
        const server = createServer();
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
}

function isRunning(pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { if (error.code === 'ESRCH') return false; throw error; }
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
            'import java.net.InetSocketAddress;',
            'import java.nio.charset.StandardCharsets;',
            'import java.nio.file.Files;',
            'import java.nio.file.Path;',
            'public class FakeHost {',
            '  public static void main(String[] args) throws Exception {',
            '    int port = Integer.parseInt(System.getenv("TYPESER_TEST_HOST_PORT"));',
            '    String dba = System.getenv("TYPESER_TEST_DBA_PORT");',
            '    Path pidFile = Path.of(System.getenv("TYPESER_TEST_PID_FILE"));',
            '    byte[] body = ("{\\"apps\\":{\\"" + dba + "\\":{\\"pg\\":\\"1\\"}}}").getBytes(StandardCharsets.UTF_8);',
            '    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);',
            '    server.createContext("/api/health-status", ex -> {',
            '      ex.getResponseHeaders().add("Content-Type", "application/json");',
            '      ex.sendResponseHeaders(200, body.length);',
            '      ex.getResponseBody().write(body);',
            '      ex.close();',
            '    });',
            '    server.start();',
            '    Files.writeString(pidFile, String.valueOf(ProcessHandle.current().pid()));',
            '    Thread.sleep(600000L);',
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
        'const port = Number(process.env.TYPESER_TEST_HOST_PORT);',
        'const dba = process.env.TYPESER_TEST_DBA_PORT;',
        'const body = JSON.stringify({apps: {[dba]: {pg: "1"}}});',
        'const server = http.createServer((req, res) => {',
        '  res.writeHead(200, {"Content-Type": "application/json"});',
        '  res.end(body);',
        '});',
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
        for (const file of ['host.mjs', 'binary-host.mjs', 'source-host.mjs', 'database.mjs', 'windows-postgres.mjs']) {
            copyFileSync(path.join(repoRoot, 'src/tooling/application', file), path.join(platform, 'src/tooling/application', file));
        }
        const {javaHome, extraEnv} = prepareJavaHostFixture(work, app, hostVersion);
        const authoringPort = await allocatePort();
        const dbaEntry = await allocatePort();
        const registry = {
            version: 1,
            environments: {dev: {authoringProfile: 'dev', authoringPort}},
            schemas: {},
            assets: {},
            applications: {
                'app.dba': {name: 'Fixture DBA', schema: 'app', requestMode: 'dba', targets: {dev: {entryPointId: dbaEntry}}},
            },
        };
        writeFileSync(path.join(app, 'package.json'), JSON.stringify({name: 'fixture-app', type: 'module', typeser: {javaHost: 'binary'}}) + '\n');
        writeFileSync(path.join(app, 'typeser-apps.json'), JSON.stringify(registry, null, 2) + '\n');

        const pidFile = path.join(app, '.local/java.pid');
        const env = {
            ...process.env,
            ...extraEnv,
            TYPESER_TEST_HOST_PORT: String(authoringPort),
            TYPESER_TEST_DBA_PORT: String(dbaEntry),
            TYPESER_TEST_PID_FILE: pidFile,
        };
        const hostModuleUrl = pathToFileURL(path.join(platform, 'src/tooling/application/host.mjs')).href;
        const parentScript = path.join(work, 'parent.mjs');
        writeFileSync(parentScript, [
            `import {startHost} from ${JSON.stringify(hostModuleUrl)};`,
            `const registry = ${JSON.stringify(registry)};`,
            `const host = await startHost(${JSON.stringify(app)}, {schema: 'app', javaHome: ${JSON.stringify(javaHome)}}, registry);`,
            'console.log("READY " + host.pg);',
            'setInterval(() => {}, 60000);',
        ].join('\n') + '\n');

        // 1. Abruptly kill ONLY the parent process (no stop(), no /T): the stdin EOF watchdog must stop Java and free the port.
        const parent = spawn(process.execPath, [parentScript], {cwd: app, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
        trackedPids.add(parent.pid);
        let out = '';
        parent.stdout.on('data', chunk => { out += chunk; });
        parent.stderr.on('data', chunk => { out += chunk; });
        await waitUntil(() => out.includes('READY 1') || parent.exitCode !== null, 20000, () => 'Parent did not become ready:\n' + out);
        assert.match(out, /READY 1/);
        assert.ok(existsSync(pidFile), 'Expected fake Java host PID file');
        const firstJavaPid = Number(readFileSync(pidFile, 'utf8').trim());
        trackedPids.add(firstJavaPid);
        assert.ok(isRunning(firstJavaPid), 'Java host should be running before parent termination');
        assert.equal(await isPortFree(authoringPort), false, 'Authoring port should be bound by Java host');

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
