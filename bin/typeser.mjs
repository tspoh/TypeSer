#!/usr/bin/env node
import {spawn, spawnSync} from 'node:child_process';
import {readFileSync, realpathSync, statSync, writeFileSync, renameSync, rmSync} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import {binaryHost} from '../src/tooling/application/binary-host.mjs';
import {sourceClasspath} from '../src/tooling/application/source-host.mjs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

function javaModules(project, manifest, environment) {
    const groups = manifest.typeser?.javaModules ?? {};
    if (!groups || typeof groups !== 'object' || Array.isArray(groups)) throw new Error('Expected package.json typeser.javaModules keyed by environment');
    const modules = Object.hasOwn(groups, environment) ? groups[environment] : [];
    if (!Array.isArray(modules)) throw new Error('Expected a list of Java module JARs for ' + environment);
    return modules.map(name => {
        if (typeof name !== 'string' || !/\.jar$/i.test(name) || path.isAbsolute(name) || name.includes(':') ||
                name.split(/[/\\]/).some(part => !part || part === '..')) {
            throw new Error('Expected an application-relative Java module JAR');
        }
        const requested = path.resolve(project, name);
        const file = realpathSync(requested);
        const relative = path.relative(project, file);
        if (path.relative(requested, file) || !relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) || !statSync(file).isFile())
            throw new Error('Java module must be a JAR in the application: ' + name);
        return file;
    });
}

function watchParentStdin() {
    let closed = process.stdin.readableEnded || process.stdin.destroyed;
    const listeners = new Set();
    const onClosed = () => {
        if (closed) return;
        closed = true;
        for (const listener of listeners) listener();
    };
    if (!closed) {
        process.stdin.once('end', onClosed);
        process.stdin.once('close', onClosed);
        process.stdin.once('error', onClosed);
        process.stdin.resume();
    }
    return {
        isClosed: () => closed,
        onClose(listener) {
            if (closed) { listener(); return () => {}; }
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        dispose() {
            listeners.clear();
            process.stdin.off('end', onClosed);
            process.stdin.off('close', onClosed);
            process.stdin.off('error', onClosed);
            process.stdin.pause();
        },
    };
}

async function host(platform, profile, dryRun) {
    const parentWatch = !dryRun && process.env.TYPESER_HOST_STOP_ON_STDIN_EOF === '1' ? watchParentStdin() : null;
    try {
        const project = realpathSync(process.cwd());
        const app = JSON.parse(readFileSync(path.join(project, 'package.json'), 'utf8'));
        const registry = JSON.parse(readFileSync(path.join(project, 'typeser-apps.json'), 'utf8'));
        const matching = Object.entries(registry.environments ?? {}).filter(([, env]) =>
            profile === env.authoringProfile || profile === env.runtimeProfile);
        if (matching.length !== 1 || !/^[a-z][a-z0-9_.-]*$/.test(profile)) throw new Error('Expected one registered Spring profile: ' + profile);
        const [environment] = matching[0];
        const modules = javaModules(project, app, environment);
        const {typeserHost, private: checkout} = JSON.parse(readFileSync(path.join(platform, 'package.json'), 'utf8'));
        const mode = app.typeser?.javaHost ?? 'binary';
        if (!['binary', 'source'].includes(mode)) throw new Error('Unknown typeser.javaHost: ' + mode);
        if (mode === 'source' && profile !== 'dev') throw new Error('Java source mode requires the dev profile.');
        let jar;
        if (mode === 'binary') jar = binaryHost(project, platform, typeserHost, checkout);
        if (dryRun) {
            console.log(JSON.stringify({environment, profile, project, platform, mode, typeserHost, jar, sql: path.join(platform, 'src/sql'), modules}, null, 2));
            return;
        }
        if (parentWatch?.isClosed()) return;
        const args = ['-Dtypeser.project-root=' + project, '-Dtypeser.platform-root=' + platform,
            '-Dspring.profiles.active=' + profile];
        if (mode === 'source') {
            const entries = await sourceClasspath(project, platform, typeserHost);
            const classpath = [...entries, ...modules].join(path.delimiter);
            // A Java argfile handles long Windows classpaths and survives termination of the process tree.
            const key = createHash('sha256').update(classpath).digest('hex');
            const classpathFile = path.join(path.dirname(entries[0]), key + '.args');
            if (!statSync(classpathFile, {throwIfNoEntry: false})) {
                const temporary = classpathFile + randomUUID();
                try {
                    writeFileSync(temporary, '-cp "' + classpath.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"\n', {flag: 'wx', mode: 0o600});
                    renameSync(temporary, classpathFile);
                } finally { rmSync(temporary, {force: true}); }
            }
            if (realpathSync(classpathFile) !== classpathFile || !statSync(classpathFile).isFile())
                throw new Error('Expected a physical Java classpath argument file');
            args.push('-Dspring.devtools.restart.enabled=false', '@' + classpathFile, 'p.App');
        } else if (modules.length) {
            const urls = modules.map(file => pathToFileURL(file).href.replaceAll(',', '%2C'));
            args.push('-Dloader.path=' + urls.join(','), '-cp', jar, 'org.springframework.boot.loader.launch.PropertiesLauncher');
        } else {
            args.push('-jar', jar);
        }
        if (parentWatch?.isClosed()) return;
        const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
        await runChild(java, args, project, {parentWatch});
    } finally {
        parentWatch?.dispose();
    }
}

async function runChild(command, args, project, {parentWatch} = {}) {
    const childEnv = {...process.env};
    delete childEnv.TYPESER_HOST_STOP_ON_STDIN_EOF;
    const child = spawn(command, args, {
        cwd: project,
        env: childEnv,
        stdio: parentWatch ? ['ignore', 'inherit', 'inherit'] : 'inherit',
        windowsHide: true,
    });
    let stopping = false;
    let stoppedByParent = false;
    let forceTimer;
    const stop = (fromParent = false) => {
        if (fromParent) stoppedByParent = true;
        if (stopping) return;
        stopping = true;
        if (!child.pid || child.exitCode !== null || child.signalCode) return;
        if (process.platform === 'win32') {
            const systemRoot = process.env.SystemRoot;
            const result = systemRoot
                ? spawnSync(path.join(systemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
                    {windowsHide: true, stdio: 'ignore'})
                : null;
            if (!result || result.error || result.status) {
                try { child.kill(); } catch { /* Already exited. */ }
            }
        } else {
            try { child.kill('SIGTERM'); } catch { /* Already exited. */ }
            forceTimer = setTimeout(() => {
                if (child.exitCode === null && !child.signalCode) {
                    try { child.kill('SIGKILL'); } catch { /* Already exited. */ }
                }
            }, 5000);
            forceTimer.unref();
        }
    };
    const onSignal = () => stop(false);
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    process.once('SIGHUP', onSignal);
    const offParent = parentWatch?.onClose(() => stop(true));
    try {
        process.exitCode = await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('exit', code => resolve(stoppedByParent ? 0 : (code ?? 1)));
        });
    } finally {
        if (forceTimer) clearTimeout(forceTimer);
        offParent?.();
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
        process.off('SIGHUP', onSignal);
    }
}

async function main(args) {
    const platform = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
    if (args.length === 1 && args[0] === '--version') {
        console.log(JSON.parse(readFileSync(path.join(platform, 'package.json'), 'utf8')).version);
        return;
    }
    const usage = 'typeser dev\ntypeser build [application-key]\ntypeser host <registered-spring-profile> [--dry-run]\ntypeser save-to-ts|save-sites|save-to-pg <environment> <schema> [--dry-run]';
    if (!args.length || (args.length === 1 && args[0] === '--help')) {
        console.log(usage);
        return;
    }
    if (args[0] === 'dev' || args[0] === 'build') {
        if (args.length > (args[0] === 'dev' ? 1 : 2)) throw new Error(usage);
        // Vite belongs to the application's development dependencies. A host-only install can run without it.
        const {developApplication, buildApplication} = await import('../src/tooling/application/commands.mjs');
        if (args[0] === 'dev') await developApplication(process.cwd());
        else await buildApplication(process.cwd(), args[1]);
        return;
    }
    if (['save-to-ts', 'save-sites', 'save-to-pg'].includes(args[0])) {
        await runChild(process.execPath, [path.join(platform, 'dist/configuration-authoring.mjs'), '--package', ...args], process.cwd());
        return;
    }
    if (args[0] !== 'host' || !args[1] || args.length > 3 || (args.length === 3 && args[2] !== '--dry-run')) throw new Error(usage);
    await host(platform, args[1], args[2] === '--dry-run');
}

main(process.argv.slice(2)).catch(error => {console.error(error.message); process.exitCode = 1;});
