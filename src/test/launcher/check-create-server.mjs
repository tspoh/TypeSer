import {releaseDirectory} from '../../../scripts/release-directory.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {withDev} from './create-dev-session.mjs';

// Provision through the packed npm initializer against a separate, disposable running server.
async function check() {
    assert.equal(process.argv.length, 2, 'Only check-create-typeser.mjs accepts upgrade archives');
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const json = file => JSON.parse(readFileSync(file, 'utf8'));
    const release = releaseDirectory(root);
    const archive = path.join(release, 'typeser-' + json(path.join(root, 'package.json')).version + '.tgz');
    const initializer = path.join(release, 'create-typeser-' + json(path.join(root, 'packages/create-typeser/package.json')).version + '.tgz');
    const pgBin = detectedBin('postgresql');
    const java = detectedBin('java');
    assert.ok(pgBin && java && existsSync(archive) && existsSync(initializer) && process.env.npm_execpath,
        'Run through npm with both release archives, PostgreSQL 18+ and a JDK installed');
    const admin = randomBytes(24).toString('hex') + " :'\\$";
    const temp = realpathSync(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-server-'));
    const data = path.join(work, 'pgdata'), project = path.join(work, 'shared app');
    const planFile = path.join(project, '.local/create-typeser.json');
    const probe = createServer();
    const port = await new Promise((resolve, reject) => {
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
    function run(exe, args, options = {}, expected = 0) {
        const result = spawnSync(exe, args, {cwd: work, encoding: 'utf8', timeout: 900000, windowsHide: true, ...options});
        if (result.error) throw result.error;
        const output = (result.stdout ?? '') + (result.stderr ?? '');
        assert.ok(!output.includes(admin), 'The server administrator password appeared in output');
        if (result.status !== expected) {
            const hostLog = path.join(project, '.local/host.log');
            const details = existsSync(hostLog) ? readFileSync(hostLog, 'utf8').slice(-4500) : '';
            assert.ok(!details.includes(admin));
            assert.fail(output.slice(-3200) + '\n' + details);
        }
        return output;
    }
    const pg = name => path.join(pgBin, process.platform === 'win32' ? name + '.exe' : name);
    const sql = (statement, database = 'postgres') => run(pg('psql'), ['-XqwAt', '-h', '127.0.0.1', '-p', String(port),
        '-U', 'local_admin', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', statement], {env: {...process.env, PGPASSWORD: admin}}).trim();
    const client = path.join(work, 'client');
    const create = [process.env.npm_execpath, 'create', 'typeser', '../shared app', '--', '--with-demo', '--java-host', 'source', '--platform', archive];
    const startWizard = (input, expected = 0) => run(process.execPath, create, {cwd: client, input}, expected);
    let started = false;
    try {
        mkdirSync(client);
        writeFileSync(path.join(client, 'package.json'), '{"name":"server-test","private":true}');
        run(process.execPath, [process.env.npm_execpath, 'install', '--no-save', '--no-audit', '--no-fund', initializer], {cwd: client});
        const pwfile = path.join(work, 'init.pw');
        writeFileSync(pwfile, admin + '\n', {mode: 0o600});
        run(pg('initdb'), ['-D', data, '-U', 'local_admin', '--pwfile=' + pwfile, '--auth=scram-sha-256', '--locale=C',
            '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + port]);
        unlinkSync(pwfile);
        // A Windows postmaster can retain pg_ctl's pipe handles after pg_ctl exits.
        run(pg('pg_ctl'), ['-D', data, '-l', path.join(work, 'postgres.log'), '-w', 'start'], {stdio: 'inherit'});
        started = true;
        const serverStart = sql('SELECT pg_postmaster_start_time()');
        const answers = ['', path.dirname(java), pgBin, 'server', '127.0.0.1', String(port), 'shared_demo', 'local_admin', 'wrong password', ''].join('\n');
        assert.match(startWizard(answers, 1), /authentication failed|password/i);
        const initial = json(planFile);
        assert.equal(initial.mode, 'existing');
        assert.equal(json(path.join(project, 'package.json')).typeser.javaHost, 'source');
        assert.ok(!existsSync(path.join(project, 'node_modules/@typeser/java-host')));
        const platform = path.join(project, 'node_modules/typeser');
        assert.ok(!existsSync(path.join(platform, 'dist/typeser-host.jar')));
        const extension = path.join(project, 'java/src/main/java/example');
        const wrapper = readFileSync(path.join(project, 'java/.mvn/wrapper/maven-wrapper.properties'), 'utf8');
        assert.match(wrapper, /^distributionSha256Sum=[a-f0-9]{64}$/m);
        mkdirSync(extension, {recursive: true});
        writeFileSync(path.join(extension, 'HostProbe.java'), 'package example; public class HostProbe extends p.App {}');
        assert.equal(sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('r1_runtime','" + initial.user + "')"), '0');

        sql('CREATE DATABASE shared_demo');
        const originalOwner = sql("SELECT datdba FROM pg_database WHERE datname='shared_demo'");
        assert.match(startWizard(admin + '\n', 1), /already exists/);
        assert.equal(sql("SELECT datdba FROM pg_database WHERE datname='shared_demo'"), originalOwner);
        assert.equal(sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('r1_runtime','" + initial.user + "')"), '0');
        sql('ALTER DATABASE shared_demo RENAME TO original_database');
        sql('CREATE ROLE r1_runtime LOGIN');
        assert.match(startWizard(admin + '\n', 1), /incompatible privileges/);
        assert.equal(sql("SELECT rolcanlogin FROM pg_roles WHERE rolname='r1_runtime'"), 't');
        sql('DROP ROLE r1_runtime');
        const output = startWizard(admin + '\n');
        for (const schema of [initial.schema, 'demo_typeser'])
            assert.ok(output.includes('First Save to PG committed for ' + schema + '.'), output.slice(-2400));
        assert.ok(json(planFile).ready);
        const cache = path.join(project, '.local/java-host');
        const builds = () => readdirSync(cache).filter(name => name.startsWith('build-'));
        assert.equal(builds().length, 1);
        assert.ok(existsSync(path.join(cache, builds()[0], 'classes/example/HostProbe.class')));
        assert.ok(!readdirSync(cache, {recursive: true}).some(file => file.endsWith('.jar')));
        for (const file of ['target', '.local']) assert.ok(!existsSync(path.join(platform, file)));
        assert.ok(!existsSync(path.join(project, '.local/pgdata')));
        const privileges = sql("SELECT NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls " +
            "AND pg_has_role(oid,'r1_runtime','SET') AND NOT pg_has_role(oid,'r1_runtime','USAGE') FROM pg_roles WHERE rolname='" + initial.user + "'");
        assert.equal(privileges, 't');
        assert.equal(sql("SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='shared_demo'"), initial.user);
        assert.equal(sql("SELECT count(*) > 0 FROM demo_typeser.demo_sku", 'shared_demo'), 't');
        const secretFile = path.join(project, 'secrets/dev-secrets.json');
        assert.deepEqual(readdirSync(path.dirname(secretFile)), ['dev-secrets.json']);
        assert.equal(json(secretFile).TYPESER_DATABASE_USER, initial.user);
        for (const file of [planFile, secretFile, path.join(project, 'typeser-apps.json')]) {
            assert.ok(!readFileSync(file, 'utf8').includes(JSON.stringify(admin).slice(1, -1)));
        }
        // Re-enter after a crash before the final ready flag, with already committed publications.
        writeFileSync(planFile, JSON.stringify({...json(planFile), ready: false}));
        sql('REVOKE r1_runtime FROM ' + initial.user);
        assert.match(startWizard(admin + '\n', 1), /membership has changed/);
        sql('GRANT r1_runtime TO ' + initial.user + ' WITH INHERIT FALSE, SET TRUE');
        const hba = path.join(data, 'pg_hba.conf');
        writeFileSync(hba, 'host all local_admin 127.0.0.1/32 trust\n' + readFileSync(hba, 'utf8'));
        run(pg('pg_ctl'), ['-D', data, 'reload']);
        assert.equal(initial.adminUser, 'local_admin');
        assert.doesNotMatch(startWizard('\n'), /First Save to PG committed for/);
        assert.equal(builds().length, 1);
        assert.match(startWizard(''), /Application ready/);
        const receipt = readdirSync(cache).find(name => /^[0-9a-f]{64}\.json$/.test(name));
        writeFileSync(path.join(cache, receipt), '{');
        await withDev(project, process.env.npm_execpath, () => {
            assert.ok(builds().includes(JSON.parse(readFileSync(path.join(cache, receipt), 'utf8'))));
        });
        const registry = json(path.join(project, 'typeser-apps.json'));
        writeFileSync(path.join(extension, 'ExtraField.java'), 'package example; public record ExtraField(int value) {}');
        await withDev(project, process.env.npm_execpath, async () => {
            const {authoringPort} = registry.environments.dev;
            const health = await (await fetch('http://127.0.0.1:' + authoringPort + '/api/health-status')).json();
            const dba = registry.applications['demo_typeser.dba'].targets.dev.entryPointId;
            assert.ok(Number(health.apps[dba].pg) > 0);
            const port = registry.applications['demo_typeser.app'].targets.dev.entryPointId + 1;
            assert.equal((await fetch('http://127.0.0.1:' + port + '/home')).status, 200);
            assert.ok(builds().some(build => existsSync(path.join(cache, build, 'classes/example/ExtraField.class'))));
        });
        const windows = process.platform === 'win32';
        run(windows ? 'cmd.exe' : 'sh', windows ? ['/d', '/c', 'mvnw.cmd', '-B', 'clean'] : ['mvnw', '-B', 'clean'], {cwd: path.join(project, 'java')});
        assert.deepEqual(builds(), []);
        assert.ok(!existsSync(path.join(cache, receipt)));
        assert.equal(sql('SELECT pg_postmaster_start_time()'), serverStart);
        console.log('PASS: source-only npm create, external PostgreSQL, both first publications, unchanged build reuse, edited Java compiled on dev start, demo Home and service ownership.');
    } finally {
        if (started) run(pg('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop']);
        assert.equal(path.dirname(realpathSync(work)), temp);
        rmSync(work, {recursive: true});
    }
}

await check();
