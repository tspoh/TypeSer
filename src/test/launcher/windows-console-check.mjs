import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

export function checkPostgresConsole(pid, backend) {
    const script = fileURLToPath(new URL('../fixtures/postgres_console_check.py', import.meta.url));
    return execFileSync('python', [script, String(pid), String(process.pid), backend], {windowsHide: true, encoding: 'utf8'});
}

export async function withWindowsConsoleCheck(action) {
    if (process.platform !== 'win32' || process.argv.length > 2) return action();
    const previousOptions = process.env.NODE_OPTIONS;
    const previousProbe = process.env.TYPESER_TEST_CONSOLE_PROBE;
    try {
        const probe = fileURLToPath(new URL('../fixtures/postgres_console_check.py', import.meta.url));
        const guard = new URL('../fixtures/windows-pgctl-start-denied.mjs', import.meta.url);
        process.env.NODE_OPTIONS = [previousOptions, '--import=' + guard.href].filter(Boolean).join(' ');
        process.env.TYPESER_TEST_CONSOLE_PROBE = probe;
        const monitor = spawn('python', [probe, 'watch'], {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
        let output = '';
        monitor.stdout.on('data', chunk => { output += chunk; });
        monitor.stderr.on('data', chunk => { output += chunk; });
        const done = once(monitor, 'close');
        try {
            await Promise.race([once(monitor.stdout, 'data'), done]);
            assert.match(output, /ready/, output);
            await action();
        } finally {
            monitor.stdin.end('\n');
            const [code] = await done;
            assert.equal(code, 0, output);
            assert.match(output, /New visible PostgreSQL terminal windows: 0/);
            console.log(output.trim().split(/\r?\n/).slice(1).join('\n'));
        }
    } finally {
        if (previousOptions === undefined) delete process.env.NODE_OPTIONS;
        else process.env.NODE_OPTIONS = previousOptions;
        if (previousProbe === undefined) delete process.env.TYPESER_TEST_CONSOLE_PROBE;
        else process.env.TYPESER_TEST_CONSOLE_PROBE = previousProbe;
    }
}
