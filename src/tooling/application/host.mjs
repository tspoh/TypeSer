import {spawn, spawnSync} from 'node:child_process';
import {closeSync, openSync, readFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {binaryHost} from './binary-host.mjs';
import {sourceClasspath} from './source-host.mjs';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

// The initializer uses the same cluster and host lifecycle as the installed CLI.
export {dataPath, pgProgram, startDatabase, stopDatabase} from './database.mjs';

export async function startHost(root, plan, registry) {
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
    // First-time Maven downloads and compilation precede the Spring readiness deadline.
    const platform = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
    const {typeserHost, private: checkout} = JSON.parse(readFileSync(path.join(platform, 'package.json'), 'utf8'));
    if (JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).typeser?.javaHost === 'source') {
        await sourceClasspath(root, platform, typeserHost, path.resolve(root, plan.javaHome));
    } else binaryHost(root, platform, typeserHost, checkout);
    const logFile = path.join(root, '.local/host.log');
    const log = openSync(logFile, 'a', 0o600);
    const cli = path.join(root, 'node_modules/typeser/bin/typeser.mjs');
    let child;
    try {
        child = spawn(process.execPath, [cli, 'host', 'dev'], {cwd: root, detached: process.platform === 'win32', windowsHide: true, stdio: ['ignore', log, log],
            env: {...process.env, JAVA_HOME: path.resolve(root, plan.javaHome)}});
    } finally { closeSync(log); }
    const done = new Promise(resolve => { child.once('error', resolve); child.once('exit', resolve); });
    async function stop() {
        if (!child.pid || child.exitCode !== null || child.signalCode) return;
        if (process.platform === 'win32') {
            const result = spawnSync(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
                {windowsHide: true, stdio: 'ignore'});
            if (result.error) throw result.error;
            if (result.status && await Promise.race([done.then(() => false), delay(1500, true)])) throw new Error('Could not stop the project Java host');
        } else { child.kill('SIGTERM'); }
        await done;
    }
    const configurators = Object.values(registry.applications).filter(app => app.requestMode === 'dba' && app.targets.dev);
    try {
        for (const deadline = Date.now() + 120000; Date.now() < deadline;) {
            if (child.exitCode !== null || child.signalCode) break;
            let response;
            try { response = await fetch('http://127.0.0.1:' + rootPort + '/api/health-status', {signal: AbortSignal.timeout(2000)}); }
            catch { /* Spring is still starting. */ }
            if (response?.ok) {
                const {apps} = await response.json();
                if (configurators.every(app => /^\d+$/.test(apps?.[app.targets.dev.entryPointId]?.pg))) {
                    const pgBySchema = Object.fromEntries(configurators.map(app => [app.schema, Number(apps[app.targets.dev.entryPointId].pg)]));
                    return {stop, done, pg: pgBySchema[plan.schema], pgBySchema};
                }
            }
            await delay(350);
        }
        throw new Error('The Java host did not register the application. See ' + logFile);
    } catch (error) { await stop(); throw error; }
}
