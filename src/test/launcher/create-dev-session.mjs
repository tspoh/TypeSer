import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

export async function withDev(app, npm, verify) {
    const dev = spawn(process.execPath, [npm, 'run', 'dev'], {cwd: app, detached: process.platform !== 'win32', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
    let log = '';
    for (const stream of [dev.stdout, dev.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-8000); });
    const stopped = new Promise((resolve, reject) => { dev.once('error', reject); dev.once('close', resolve); });
    try {
        for (const deadline = Date.now() + 120000; Date.now() < deadline && !log.includes('Press q') && dev.exitCode === null;) await delay(250);
        assert.match(log, /Press q/, log);
        await verify();
    } finally {
        if (dev.exitCode === null) dev.stdin.end('q\n');
        const result = await Promise.race([stopped, delay(30000, 'timeout', {ref: false})]);
        if (result === 'timeout' && dev.pid && dev.exitCode === null) {
            if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(dev.pid), '/T', '/F'], {windowsHide: true});
            else process.kill(-dev.pid, 'SIGKILL');
            await stopped;
        }
        assert.equal(result, 0, log);
    }
    return log;
}
