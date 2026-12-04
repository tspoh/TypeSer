import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkPostgresConsole} from './windows-console-check.mjs';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {dataPath, pgProgram, startDatabase, stopDatabase} from '../../tooling/application/database.mjs';
import {postmasterState, startWindowsPostgres} from '../../tooling/application/windows-postgres.mjs';

test('Windows starts the project postmaster, waits for its own cluster and stops only the instance it started',
    {skip: process.platform !== 'win32'}, async () => {
        const pgBin = detectedBin('postgresql');
        assert.ok(pgBin, 'Install PostgreSQL 18+ to run the Windows project cluster test.');
        const base = realpathSync(tmpdir());
        const root = mkdtempSync(path.join(base, 'TypeSer PG '));
        const local = path.join(root, '.local');
        mkdirSync(local);
        const data = dataPath(root);
        const listener = createServer();
        await new Promise((resolve, reject) => {
            listener.once('error', reject);
            listener.listen(0, '127.0.0.1', resolve);
        });
        const plan = {mode: 'new', pgBin, port: listener.address().port};
        const password = randomBytes(24).toString('hex');
        const pg = (name, args) => execFileSync(pgProgram(root, plan, name), args,
            {windowsHide: true, encoding: 'utf8', env: {...process.env, PGPASSWORD: password}});
        const connection = ['-XAtw', '-h', '127.0.0.1', '-p', String(plan.port), '-U', 'test_owner', '-d', 'postgres'];
        const query = () => pg('psql', [...connection, '-c', 'SHOW data_directory']).trim();
        try {
            const pw = path.join(root, 'init.pw');
            writeFileSync(pw, password + '\n', {mode: 0o600});
            pg('initdb', ['-D', data, '-U', 'test_owner', '--pwfile=' + pw, '--auth=scram-sha-256', '--locale=C',
                '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + plan.port]);
            unlinkSync(pw);
            assert.throws(() => startDatabase(root, plan), /exited during startup.*postgres\.log/);
            assert.equal(postmasterState(data), null);
            assert.ok(listener.listening);
            await new Promise(resolve => listener.close(resolve));

            // A port mismatch after spawn must also unwind the newly started postmaster.
            assert.throws(() => startDatabase(root, {...plan, port: plan.port + 1}), /port differs/);
            assert.equal(postmasterState(data), null);
            const owner = {};
            assert.equal(startDatabase(root, plan, owner), true);
            assert.equal(owner.pid, postmasterState(data).pid);
            assert.equal(path.relative(data, query()), '');
            const client = spawn(pgProgram(root, plan, 'psql'), connection,
                {windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], env: {...process.env, PGPASSWORD: password}});
            const closed = once(client, 'close');
            try {
                const response = once(client.stdout, 'data', {signal: AbortSignal.timeout(10000)});
                client.stdin.write('SELECT pg_backend_pid();\n');
                const [row] = await response;
                const backend = row.toString().trim();
                assert.match(backend, /^\d+$/);
                assert.match(checkPostgresConsole(owner.pid, backend), /Verified shared PostgreSQL console/);
            } finally {
                client.stdin.end('\\q\n');
                assert.equal((await closed)[0], 0);
            }
            const reused = {};
            assert.equal(startDatabase(root, plan, reused), false);
            stopDatabase(root, plan, reused);
            assert.equal(postmasterState(data).pid, owner.pid);
            assert.equal(startDatabase(root, {mode: 'existing'}), false);
            stopDatabase(root, plan, owner);
            assert.equal(postmasterState(data), null);

            const next = {};
            assert.equal(startDatabase(root, plan, next), true);
            stopDatabase(root, plan, owner);
            assert.equal(postmasterState(data).pid, next.pid);
            assert.equal(path.relative(data, query()), '');
            stopDatabase(root, plan, next);
            assert.equal(postmasterState(data), null);
            assert.ok(readFileSync(path.join(local, 'postgres.log')).length > 0);
        } finally {
            if (listener.listening) await new Promise(resolve => listener.close(resolve));
            if (existsSync(path.join(data, 'PG_VERSION'))) stopDatabase(root, plan);
            assert.equal(postmasterState(data), null);
            assert.equal(path.dirname(realpathSync(root)), base);
            rmSync(root, {recursive: true});
        }
    });

function selectWindowsAcpLabel() {
    const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    for (const candidate of ['Café', 'Тест', 'テスト', '测试']) {
        const roundtrip = execFileSync(powershell, [
            '-NoProfile', '-NonInteractive', '-Command',
            '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $s = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:TYPESER_UTF8)); [Console]::Out.Write([Text.Encoding]::Default.GetString([Text.Encoding]::Default.GetBytes($s)))',
        ], {
            windowsHide: true,
            encoding: 'utf8',
            env: {SystemRoot: process.env.SystemRoot, TYPESER_UTF8: Buffer.from(candidate, 'utf8').toString('base64')},
        });
        if (roundtrip === candidate) return candidate;
    }
    throw new Error('No non-ASCII test label round-tripped through the active Windows ANSI code page');
}

test('TSR207-03: Windows starts and reconnects to a project PostgreSQL cluster in a non-ASCII directory',
    {skip: process.platform !== 'win32'}, async () => {
        const pgBin = detectedBin('postgresql');
        assert.ok(pgBin, 'Install PostgreSQL 18+ to run the Windows non-ASCII project cluster test.');
        const label = selectWindowsAcpLabel();
        const base = realpathSync(tmpdir());
        const root = mkdtempSync(path.join(base, `TypeSer ${label} `));
        const otherRoot = mkdtempSync(path.join(base, `TypeSer Other ${label} `));
        const local = path.join(root, '.local');
        mkdirSync(local);
        const data = dataPath(root);
        const listener = createServer();
        await new Promise((resolve, reject) => {
            listener.once('error', reject);
            listener.listen(0, '127.0.0.1', resolve);
        });
        const port = listener.address().port;
        await new Promise(resolve => listener.close(resolve));
        const plan = {mode: 'new', pgBin, port};
        const password = randomBytes(24).toString('hex');
        const pg = (name, args) => execFileSync(pgProgram(root, plan, name), args,
            {windowsHide: true, encoding: 'utf8', env: {...process.env, PGPASSWORD: password}});
        const connection = ['-XAtw', '-h', '127.0.0.1', '-p', String(plan.port), '-U', 'test_owner', '-d', 'postgres'];
        try {
            const pw = path.join(root, 'init.pw');
            writeFileSync(pw, password + '\n', {mode: 0o600});
            pg('initdb', ['-D', data, '-U', 'test_owner', '--pwfile=' + pw, '--auth=scram-sha-256', '--locale=C',
                '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + plan.port]);
            unlinkSync(pw);

            // First start in a non-ASCII directory must decode postmaster.pid and verify physical identity.
            const owner = {};
            assert.equal(startDatabase(root, plan, owner), true);
            const state = postmasterState(data);
            assert.equal(owner.pid, state.pid);
            assert.equal(path.relative(realpathSync.native(data), realpathSync.native(state.directory)), '');
            assert.equal(pg('psql', [...connection, '-c', 'SELECT 1']).trim(), '1');

            // Reconnecting to the already-running cluster must succeed without taking ownership.
            const reused = {};
            assert.equal(startDatabase(root, plan, reused), false);
            assert.throws(() => startDatabase(root, {...plan, port: plan.port + 1}), /port differs/);
            stopDatabase(root, plan, reused);
            assert.equal(postmasterState(data).pid, owner.pid);

            // Clean stop of the owned cluster.
            stopDatabase(root, plan, owner);
            assert.equal(postmasterState(data), null);

            // A synthetic postmaster.pid pointing to a different non-ASCII directory must still be decoded accurately.
            const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
            const encodedOther = Buffer.from(execFileSync(powershell, [
                '-NoProfile', '-NonInteractive', '-Command',
                '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $s = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:TYPESER_UTF8)); [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::Default.GetBytes($s)))',
            ], {
                windowsHide: true,
                encoding: 'utf8',
                env: {SystemRoot: process.env.SystemRoot, TYPESER_UTF8: Buffer.from(otherRoot, 'utf8').toString('base64')},
            }), 'base64');
            writeFileSync(path.join(data, 'postmaster.pid'), Buffer.concat([
                Buffer.from(`${process.pid}\n`, 'ascii'),
                encodedOther,
                Buffer.from(`\n${Math.floor(Date.now() / 1000)}\n${port}\n\n127.0.0.1\n5432001\nready\n`, 'ascii'),
            ]));
            try {
                const decoded = postmasterState(data);
                assert.equal(path.relative(realpathSync.native(otherRoot), realpathSync.native(decoded.directory)), '');
                assert.notEqual(path.relative(realpathSync.native(data), realpathSync.native(decoded.directory)), '');
                assert.throws(() => startWindowsPostgres({
                    postgres: pgProgram(root, plan, 'postgres'),
                    control: pgProgram(root, plan, 'pg_ctl'),
                    data,
                    port,
                }, true), /data directory or port differs/);
            } finally {
                unlinkSync(path.join(data, 'postmaster.pid'));
            }
        } finally {
            if (existsSync(path.join(data, 'PG_VERSION'))) stopDatabase(root, plan);
            assert.equal(postmasterState(data), null);
            assert.equal(path.dirname(realpathSync(root)), base);
            assert.equal(path.dirname(realpathSync(otherRoot)), base);
            rmSync(root, {recursive: true, force: true});
            rmSync(otherRoot, {recursive: true, force: true});
        }
    });
