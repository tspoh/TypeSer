import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

function isLinuxProcessGroupLive(pgid) {
    let entries;
    try {
        entries = readdirSync('/proc');
    } catch {
        return null;
    }
    for (const entry of entries) {
        if (!/^\d+$/.test(entry)) continue;
        let stat;
        try {
            stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
        } catch {
            continue;
        }
        const closeParen = stat.lastIndexOf(') ');
        if (closeParen === -1) continue;
        const fields = stat.slice(closeParen + 2).split(' ');
        if (Number(fields[2]) !== pgid) continue;
        const state = fields[0];
        if (state !== 'Z' && state !== 'X' && state !== 'x') return true;
    }
    return false;
}

function isProcessGroupAlive(pgid) {
    try {
        process.kill(-pgid, 0);
    } catch (error) {
        return error.code !== 'ESRCH';
    }
    if (process.platform === 'linux') {
        const live = isLinuxProcessGroupLive(pgid);
        if (live !== null) return live;
    }
    return true;
}

async function drainPosixProcessGroup(pgid, remainingGraceMs, killWaitMs = 5000) {
    const graceDeadline = Date.now() + Math.max(0, remainingGraceMs);
    while (isProcessGroupAlive(pgid) && Date.now() < graceDeadline) {
        await delay(50);
    }
    if (!isProcessGroupAlive(pgid)) return;
    try { process.kill(-pgid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    const killDeadline = Date.now() + killWaitMs;
    while (isProcessGroupAlive(pgid) && Date.now() < killDeadline) {
        await delay(50);
    }
}

// Cache compiled classes by their inputs. A failed or concurrent build cannot replace a usable classpath.
export async function sourceClasspath(project, platform, hostVersion, javaHome = process.env.JAVA_HOME, {signal, posixGraceMs = 5000} = {}) {
    if (signal?.aborted) throw signal.reason ?? new Error('Java compilation interrupted');
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(hostVersion)) throw new Error('Expected an exact Java host version');
    if (process.platform === 'win32' && /[')]/.test(project)) throw new Error("Maven Wrapper on Windows requires a project path without apostrophes or closing parentheses.");
    const java = path.join(project, 'java');
    const cache = path.join(project, '.local/java-host');
    for (const directory of [java, path.dirname(cache), cache]) {
        if (directory !== java) mkdirSync(directory, {recursive: true});
        if (realpathSync(directory) !== directory) throw new Error('Expected a physical project directory: ' + directory);
    }
    const env = {...process.env, ...(javaHome && {JAVA_HOME: javaHome})};
    const jdk = javaHome ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac') : 'javac';
    const hash = createHash('sha256').update(JSON.stringify([hostVersion, platform, javaHome, process.platform,
        execFileSync(jdk, ['-version'], {encoding: 'utf8', windowsHide: true}).trim()]));
    function include(base, relative) {
        const file = path.join(base, relative);
        if (realpathSync(file) !== file) throw new Error('Expected a physical Java build input: ' + file);
        if (statSync(file).isDirectory()) {
            for (const name of readdirSync(file).sort()) include(base, path.join(relative, name));
        } else {
            hash.update(relative).update('\0').update(createHash('sha256').update(readFileSync(file)).digest());
        }
    }
    for (const file of ['pom.xml', 'mvnw', 'mvnw.cmd', '.mvn']) include(java, file);
    if (existsSync(path.join(java, 'src/main'))) include(java, 'src/main');
    for (const file of ['src/java', 'src/maven/parent.xml', 'src/maven/host-parent.xml', 'src/java-resources/application.yml',
        'src/java-resources/log4j2-tomcat.xml'])
        include(platform, file);
    const key = hash.digest('hex');
    const receipt = path.join(cache, key + '.json');
    function classpath(directory) {
        const classes = path.join(directory, 'classes');
        const libraries = readFileSync(path.join(directory, 'classpath.txt'), 'utf8').trim().split(path.delimiter);
        if (!existsSync(path.join(classes, 'p/App.class')) || libraries.some(file => !path.isAbsolute(file) || !existsSync(file))) return;
        return [classes, ...libraries];
    }
    if (existsSync(receipt)) {
        if (realpathSync(receipt) !== receipt || !statSync(receipt).isFile()) throw new Error('Expected a physical build receipt');
        let name;
        try { name = JSON.parse(readFileSync(receipt, 'utf8')); } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
        const previous = typeof name === 'string' && /^build-[A-Za-z0-9]+$/.test(name) && path.join(cache, name);
        if (previous && existsSync(path.join(previous, 'classpath.txt'))) {
            if (realpathSync(previous) !== previous) throw new Error('Expected a physical classpath directory: ' + previous);
            const ready = classpath(previous);
            if (ready) return ready;
        }
    }
    const work = mkdtempSync(path.join(cache, 'build-'));
    const args = ['-B', '--no-transfer-progress', '-Dtypeser.output=' + path.basename(work),
        '-Dtypeser.package.version=' + hostVersion, 'compile', 'dependency:build-classpath'];
    const tempReceipt = path.join(cache, randomUUID() + '.tmp');
    try {
        if (signal?.aborted) throw signal.reason ?? new Error('Java compilation interrupted');
        console.log('Compiling the TypeSer Java host with Maven Wrapper...');
        const windows = process.platform === 'win32';
        const child = spawn(windows ? path.join(process.env.SystemRoot, 'System32/cmd.exe') : 'sh',
            windows ? ['/d', '/c', 'mvnw.cmd', ...args] : ['mvnw', ...args],
            {cwd: java, env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true, detached: !windows});
        let interrupted = false;
        let stopRequested = false;
        let stopRequestedAt = 0;
        let forceTimer;
        const stop = sig => {
            interrupted = true;
            if (stopRequested) return;
            stopRequested = true;
            stopRequestedAt = Date.now();
            if (!child.pid) return;
            if (windows) {
                if (child.exitCode !== null || child.signalCode) return;
                spawnSync(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
                    {stdio: 'ignore', windowsHide: true});
            } else {
                try { process.kill(-child.pid, sig); } catch (error) { if (error.code !== 'ESRCH') throw error; }
                forceTimer = setTimeout(() => {
                    if (isProcessGroupAlive(child.pid)) {
                        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already exited. */ }
                    }
                }, posixGraceMs);
                forceTimer.unref();
            }
        };
        const interrupt = () => stop('SIGINT');
        const terminate = () => stop('SIGTERM');
        const abort = () => stop('SIGTERM');
        process.once('SIGINT', interrupt);
        process.once('SIGTERM', terminate);
        signal?.addEventListener('abort', abort, {once: true});
        if (signal?.aborted) abort();
        try {
            const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
            if (interrupted && !windows && child.pid) {
                const remainingGrace = stopRequestedAt ? Math.max(0, stopRequestedAt + posixGraceMs - Date.now()) : posixGraceMs;
                await drainPosixProcessGroup(child.pid, remainingGrace);
            }
            if (interrupted || code !== 0) throw new Error(interrupted ? 'Java compilation interrupted' : 'Maven Wrapper failed: ' + code);
        } finally {
            if (forceTimer) clearTimeout(forceTimer);
            process.off('SIGINT', interrupt);
            process.off('SIGTERM', terminate);
            signal?.removeEventListener('abort', abort);
        }
        const ready = classpath(work);
        if (!ready) throw new Error('Maven did not produce the Java host classpath');
        writeFileSync(tempReceipt, JSON.stringify(path.basename(work)), {flag: 'wx'});
        renameSync(tempReceipt, receipt);
        return ready;
    } catch (error) {
        rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
        throw error;
    } finally { rmSync(tempReceipt, {force: true}); }
}
