import {execFileSync, spawn} from 'node:child_process';
import {closeSync, lstatSync, openSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';

const decodedAcpCache = new Map();

function splitBufferLines(buffer) {
    const lines = [];
    let start = 0;
    for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] !== 0x0a) continue;
        const end = i > start && buffer[i - 1] === 0x0d ? i - 1 : i;
        lines.push(buffer.subarray(start, end));
        start = i + 1;
    }
    if (start <= buffer.length) {
        const end = buffer.length > start && buffer[buffer.length - 1] === 0x0d ? buffer.length - 1 : buffer.length;
        lines.push(buffer.subarray(start, end));
    }
    return lines;
}

function samePhysicalDirectory(expected, recorded) {
    if (!recorded) return false;
    try {
        return path.relative(realpathSync.native(expected), realpathSync.native(recorded)) === '';
    } catch {
        return false;
    }
}

function decodeWindowsAcp(rawBytes) {
    const key = rawBytes.toString('base64');
    if (decodedAcpCache.has(key)) return decodedAcpCache.get(key);
    const systemRoot = process.env.SystemRoot;
    if (!systemRoot) return null;
    const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const decoded = execFileSync(powershell, [
        '-NoProfile', '-NonInteractive', '-Command',
        '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Out.Write([Text.Encoding]::Default.GetString([Convert]::FromBase64String($env:TYPESER_BYTES)))',
    ], {
        windowsHide: true,
        encoding: 'utf8',
        env: {SystemRoot: systemRoot, TYPESER_BYTES: key},
    });
    decodedAcpCache.set(key, decoded);
    return decoded;
}

function decodePostmasterDirectory(data, rawBytes) {
    if (!rawBytes) return undefined;
    const utf8 = rawBytes.toString('utf8');
    if (process.platform !== 'win32' || !rawBytes.some(byte => byte >= 0x80)) return utf8;
    if (!utf8.includes('\uFFFD') && samePhysicalDirectory(data, utf8)) return utf8;
    try {
        const acp = decodeWindowsAcp(rawBytes);
        if (acp) return acp;
    } catch { /* Fall back to UTF-8 when Windows PowerShell is unavailable. */ }
    return utf8;
}

// PostgreSQL's postmaster.pid records the PID, directory, start time, port and readiness.
export function postmasterState(data) {
    let raw;
    try { raw = readFileSync(path.join(data, 'postmaster.pid')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    const [pid, directory, startedAt, port, , , , status] = splitBufferLines(raw);
    return {
        pid: Number(pid?.toString('ascii')),
        directory: decodePostmasterDirectory(data, directory),
        startedAt: startedAt?.toString('ascii'),
        port: Number(port?.toString('ascii')),
        status: status?.toString('ascii').trim(),
    };
}

// The installed launcher exposes a synchronous start/stop API, also used by earlier initializers.
function waitFor(check, timeout, message) {
    const deadline = Date.now() + timeout;
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (;;) {
        const result = check();
        if (result) return result;
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error(message);
        Atomics.wait(pause, 0, 0, Math.min(100, remaining));
    }
}

function timeoutMs() {
    const seconds = Number(process.env.PGCTLTIMEOUT ?? 60);
    if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error('PGCTLTIMEOUT must be a positive number of seconds.');
    return seconds * 1000;
}

function launch(postgres, data, log) {
    const info = lstatSync(log, {throwIfNoEntry: false});
    if (info && !info.isFile()) throw new Error('Expected a regular project log file: ' + log);
    const fd = openSync(log, 'a', 0o600);
    let child;
    try {
        // Keep a console for PostgreSQL's native children to inherit. A detached postmaster
        // has no console, so Windows opens a separate terminal for each backend it creates.
        child = spawn(postgres, ['-D', data], {windowsHide: true, detached: false, stdio: ['ignore', fd, fd]});
    } finally { closeSync(fd); }
    if (!child.pid) {
        // Node delivers the underlying spawn error on the next turn of the event loop.
        child.once('error', error => console.error(error.message));
        throw new Error('Windows could not launch ' + postgres);
    }
    child.unref();
    return child;
}

function stopChild(control, child, timeout) {
    // Signal 0 queries the original Windows process handle. SIGINT through pg_ctl is a
    // PostgreSQL fast shutdown; ChildProcess.kill('SIGINT') would forcibly terminate it.
    if (!child.kill(0)) return;
    try { execFileSync(control, ['kill', 'INT', String(child.pid)], {windowsHide: true, stdio: 'pipe'}); }
    catch (error) { if (child.kill(0)) throw error; }
    waitFor(() => !child.kill(0), timeout, 'Timed out stopping project PostgreSQL PID ' + child.pid);
}

export function startWindowsPostgres({postgres, control, data, port}, running, owner) {
    const timeout = timeoutMs();
    const log = path.join(path.dirname(data), 'postgres.log');
    const previous = running ? postmasterState(data) : null;
    if (running && !previous?.pid) throw new Error('The project PostgreSQL process stopped during startup.');
    const beforeSpawn = Math.floor(Date.now() / 1000);
    const child = running ? null : launch(postgres, data, log);
    const pid = running ? previous.pid : child.pid;
    try {
        const state = waitFor(() => {
            if (child && !child.kill(0)) throw new Error('PostgreSQL exited during startup. See ' + log);
            const current = postmasterState(data);
            if (running && (current?.pid !== pid || current.startedAt !== previous.startedAt))
                throw new Error('The project PostgreSQL process changed during startup.');
            if (current?.status !== 'ready' || current.pid !== pid || (!running && Number(current.startedAt) < beforeSpawn)) return;
            if (current.port !== port || !samePhysicalDirectory(data, current.directory))
                throw new Error('The running PostgreSQL data directory or port differs from the project settings.');
            return current;
        }, timeout, 'Timed out waiting for the project PostgreSQL server. See ' + log);
        if (child && owner) Object.assign(owner, {child, pid, startedAt: state.startedAt});
        return Boolean(child);
    } catch (error) {
        if (child) {
            try { stopChild(control, child, timeout); }
            catch (stopError) { throw new Error(error.message + ' Could not confirm shutdown of PostgreSQL PID ' + pid + ': ' + stopError.message); }
        }
        throw error;
    }
}

export function stopWindowsPostgres(control, data, owner) {
    if (!owner.child) return;
    const current = postmasterState(data);
    if (current?.pid === owner.pid && current.startedAt === owner.startedAt)
        stopChild(control, owner.child, timeoutMs());
}
