import {spawn, spawnSync} from 'node:child_process';
import {closeSync, openSync, readFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {binaryHost} from './binary-host.mjs';
import {localHttpFetch} from './local-http.mjs';
import {sourceClasspath} from './source-host.mjs';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

// The initializer uses the same cluster and host lifecycle as the installed CLI.
export {dataPath, pgProgram, startDatabase, stopDatabase} from './database.mjs';

export async function startHost(root, plan, registry, {signal} = {}) {
    if (signal?.aborted) throw signal.reason ?? new Error('Host startup cancelled');
    // Java owns the proxy and bundle ports. Vite listens on the registered base ports.
    const rootPort = registry.environments.dev.authoringPort;
    const ports = [rootPort];
    for (const app of Object.values(registry.applications).filter(app => app.targets.dev)) {
        const base = app.targets.dev.entryPointId;
        ports.push(base + 1);
        if (app.requestMode !== 'dba') ports.push(base + 2);
    }
    await Promise.all(ports.map(port => new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once('error', () => reject(new Error('TypeSer port ' + port + ' is already in use')));
        probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    })));
    if (signal?.aborted) throw signal.reason ?? new Error('Host startup cancelled');
    // First-time Maven downloads and compilation precede the Spring readiness deadline.
    const platform = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
    const {typeserHost, private: checkout} = JSON.parse(readFileSync(path.join(platform, 'package.json'), 'utf8'));
    if (JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).typeser?.javaHost === 'source') {
        await sourceClasspath(root, platform, typeserHost, path.resolve(root, plan.javaHome), {signal});
    } else binaryHost(root, platform, typeserHost, checkout);
    if (signal?.aborted) throw signal.reason ?? new Error('Host startup cancelled');
    const logFile = path.join(root, '.local/host.log');
    const log = openSync(logFile, 'a', 0o600);
    const cli = path.join(root, 'node_modules/typeser/bin/typeser.mjs');
    let child;
    try {
        // Keep the Java host attached to the dev console on Windows (detached: false) so closing the terminal
        // delivers CTRL_CLOSE_EVENT, and pipe stdin so any abrupt exit of this process closes the pipe and
        // triggers immediate Java shutdown in bin/typeser.mjs.
        child = spawn(process.execPath, [cli, 'host', 'dev'], {cwd: root, detached: false, windowsHide: true, stdio: ['pipe', log, log],
            env: {...process.env, JAVA_HOME: path.resolve(root, plan.javaHome), TYPESER_HOST_STOP_ON_STDIN_EOF: '1'}});
    } finally { closeSync(log); }
    child.stdin?.on('error', () => {});
    const done = new Promise(resolve => { child.once('error', resolve); child.once('exit', resolve); });
    async function stop() {
        if (!child.pid || child.exitCode !== null || child.signalCode) return;
        try { child.stdin?.end(); } catch { /* Pipe already closed. */ }
        if (await Promise.race([done.then(() => true), delay(process.platform === 'win32' ? 3000 : 5000, false, {ref: false})])) return;
        if (process.platform === 'win32') {
            const result = spawnSync(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
                {windowsHide: true, stdio: 'ignore'});
            if (result.error) throw result.error;
            if (result.status && await Promise.race([done.then(() => false), delay(1500, true, {ref: false})])) throw new Error('Could not stop the project Java host');
        } else {
            child.kill('SIGTERM');
            if (!await Promise.race([done.then(() => true), delay(5000, false, {ref: false})])) child.kill('SIGKILL');
        }
        await done;
    }
    const configurators = Object.values(registry.applications).filter(app => app.requestMode === 'dba' && app.targets.dev);
    try {
        for (const deadline = Date.now() + 120000; Date.now() < deadline;) {
            if (signal?.aborted) throw signal.reason ?? new Error('Host startup cancelled');
            if (child.exitCode !== null || child.signalCode) break;
            let response;
            const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(2000)]) : AbortSignal.timeout(2000);
            try { response = await localHttpFetch('http://127.0.0.1:' + rootPort + '/api/health-status', {signal: requestSignal}); }
            catch { /* Spring is still starting. */ }
            if (response?.ok) {
                const {apps} = await response.json();
                if (configurators.every(app => /^\d+$/.test(apps?.[app.targets.dev.entryPointId]?.pg))) {
                    const pgBySchema = Object.fromEntries(configurators.map(app => [app.schema, Number(apps[app.targets.dev.entryPointId].pg)]));
                    return {stop, done, pg: pgBySchema[plan.schema], pgBySchema};
                }
            } else {
                try { await response?.body?.cancel(); } catch { /* Already closed or errored. */ }
            }
            if (signal?.aborted) throw signal.reason ?? new Error('Host startup cancelled');
            await delay(350);
        }
        throw new Error('The Java host did not register the application. See ' + logFile);
    } catch (error) { await stop(); throw error; }
}
