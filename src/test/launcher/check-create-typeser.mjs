import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {freePort} from '../../../packages/create-typeser/lib/project.mjs';

async function withDev(app, npm, verify) {
    const dev = spawn(process.execPath, [npm, 'run', 'dev'], {cwd: app, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
    let log = '';
    for (const stream of [dev.stdout, dev.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-8000); });
    const stopped = new Promise((resolve, reject) => { dev.once('error', reject); dev.once('exit', resolve); });
    try {
        for (const deadline = Date.now() + 120000; Date.now() < deadline && !log.includes('Press q') && dev.exitCode === null;) await delay(250);
        assert.match(log, /Press q/, log);
        await verify();
    } finally {
        if (dev.exitCode === null) dev.stdin.end('q\n');
        const result = await Promise.race([stopped, delay(30000, 'timeout', {ref: false})]);
        assert.equal(result, 0, log);
    }
}

async function check() {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const json = file => JSON.parse(readFileSync(file, 'utf8'));
    const previous = process.argv.slice(2).map(file => realpathSync(file));
    assert.ok(previous.length === 0 || previous.length === 2, 'For an upgrade pass the previous initializer and platform archives');
    const release = path.join(root, '.local/npm-release');
    const initializer = path.join(release, 'create-typeser-' + json(path.join(root, 'packages/create-typeser/package.json')).version + '.tgz');
    const archive = path.join(release, 'typeser-' + json(path.join(root, 'package.json')).version + '.tgz');
    assert.ok(existsSync(initializer) && existsSync(archive), 'Prepare both local archives first');
    const base = realpathSync(tmpdir());
    assert.ok(!base.startsWith(realpathSync(root) + path.sep), 'Installer must run outside the checkout');
    const work = mkdtempSync(path.join(base, 'npm-create-'));
    const client = path.join(work, 'npm client'), app = path.join(work, 'Sample app');
    mkdirSync(client);
    const password = randomBytes(20).toString('hex') + ' :$\\*';
    const npm = process.env.npm_execpath;
    function run(cwd, args, input = '', expected = 0) {
        const result = spawnSync(process.execPath, [npm, ...args], {cwd, input, encoding: 'utf8', windowsHide: true,
            timeout: args[0] === 'create' ? 900000 : 300000});
        if (result.error) throw result.error;
        const output = result.stdout + result.stderr;
        assert.ok(!output.includes(password), 'A database password appeared in command output');
        assert.equal(result.status, expected, output.slice(-3200));
        return output;
    }
    // This is the same consumer layout as an npm install of the platform before trying npm create.
    writeFileSync(path.join(client, 'package.json'), JSON.stringify({name: 'installer-test', private: true, dependencies: {typeser: 'file:' + archive.split(path.sep).join('/')}}));
    run(client, ['install', '--no-save', '--no-audit', '--no-fund', initializer]);
    const create = ['create', 'typeser', '../Sample app', '--', '--platform', archive, '--no-demo'];
    const output = run(client, create, ['', '', '', '', '', '', '', password, ''].join('\n'));
    assert.match(output, /First Save to PG committed/);
    const manifest = json(path.join(app, 'package.json'));
    assert.equal(realpathSync(path.resolve(app, manifest.dependencies.typeser.slice(5))), realpathSync(archive));
    assert.ok(existsSync(path.join(app, 'java/pom.xml')) && existsSync(path.join(app, 'node_modules/typeser/solutions.demo/demo_typeser/md.tsx')));
    for (const id of ['qrcode','@modelcontextprotocol/client','@modelcontextprotocol/core','@modelcontextprotocol/ext-apps']) assert.ok(!manifest.dependencies[id] && !existsSync(path.join(app,'node_modules',id)), id)
    assert.equal(manifest.scripts.dev, 'typeser dev');
    assert.equal(manifest.scripts.build, 'typeser build sample_app.app');
    for (const file of ['scripts', 'dba', 'app/launcher.tsx', 'vite.config.mjs', 'java/src']) {
        assert.ok(!existsSync(path.join(app, file)), file + ' should not be scaffolded');
    }
    const tsconfig = JSON.parse(readFileSync(path.join(app, 'tsconfig.json'), 'utf8'));
    assert.ok(tsconfig.include.includes('solutions/sample_app/app') && !tsconfig.include.includes('solutions/sample_app/dba'));
    assert.match(readFileSync(path.join(app, 'java/pom.xml'), 'utf8'), /<groupId>com\.typeser<\/groupId>/);
    assert.match(readFileSync(path.join(app, 'java/pom.xml'), 'utf8'), /<artifactId>sample-app-module<\/artifactId>/);
    for (const file of ['md.tsx', 'forms/empty_home.tsx', 'app/index.html']) {
        assert.match(readFileSync(path.join(app, 'solutions/sample_app', file), 'utf8'), /sample-app/);
    }
    const state = json(path.join(app, '.local/create-typeser.json'));
    assert.ok(state.ready);
    const md = path.join(app, 'solutions/sample_app/md.tsx');
    const source = readFileSync(md, 'utf8') + '\n// Consumer edit\n';
    writeFileSync(md, source);
    assert.match(run(client, create), /Application ready/);
    assert.equal(readFileSync(md, 'utf8'), source);
    assert.match(run(client, ['create', 'typeser', '.'], '', 1), /already contains files/);
    run(app, ['run', 'typecheck']);
    run(app, ['run', 'build']);
    assert.match(readFileSync(path.join(app, 'dist/index.html'), 'utf8'), /<title>sample-app<\/title>/);
    assert.ok(!existsSync(path.join(app, 'app/dist')));

    await withDev(app, npm, async () => {
        const registry = json(path.join(app, 'typeser-apps.json'));
        const health = await (await fetch('http://localhost:' + registry.environments.dev.authoringPort + '/api/health-status')).json();
        for (const site of Object.values(registry.applications)) {
            const port = site.targets.dev.entryPointId;
            assert.ok(Number(health.apps[port].pg) > 0);
            for (const [route, marker] of [['/', /main\.tsx/], ['/main.tsx', /import /], ['/@vite/client', /createHotContext/]]) {
                const response = await fetch('http://localhost:' + (port + 1) + route);
                assert.equal(response.status, 200, site.name + route);
                const body = await response.text();
                assert.match(body, marker);
                if (route === '/main.tsx' && site.requestMode === 'dba') {
                    assert.ok(site.sourcePath.startsWith('node_modules/typeser/'));
                    for (const [file, content] of [['md.tsx', /sample-app/], ['md-forms.tsx', /empty_home/]]) {
                        const url = [...body.matchAll(/from\s*["']([^"']+)["']/g)].map(match => match[1])
                            .find(url => url.split('?')[0].endsWith('/' + file));
                        assert.ok(url && !url.includes('empty_template'), 'Configurator must load application ' + file);
                        const module = await fetch(new URL(url, response.url));
                        assert.equal(module.status, 200);
                        const source = await module.text();
                        assert.match(source, content);
                        if (file === 'md.tsx') assert.match(source, /path=solutions\/sample_app\/md\.tsx:\d+/);
                    }
                }
            }
        }
        const appOrigin = 'http://localhost:' + (state.base + 21);
        const auth = await fetch(appOrigin + '/api/auth/init', {method: 'POST', headers: {Origin: appOrigin, 'Content-Type': 'application/json'},
            body: JSON.stringify({devUser: '1'})});
        assert.equal((await auth.json()).ok, 1);
        run(app, ['run', 'save:ts']);
        assert.match(readFileSync(path.join(app, 'solutions/sample_app/forms/empty_home.tsx'), 'utf8'), /from "\.\.\/md"/);
        run(app, ['run', 'save:sites']);
        for (const file of ['md.tsx', 'forms/empty_home.tsx', 'sites/app$/md.tsx', 'sites/app$/forms/empty_home.tsx']) {
            assert.doesNotMatch(readFileSync(path.join(app, 'solutions/sample_app', file), 'utf8'), /["']src\/platform\//, file);
        }
        run(app, ['run', 'typecheck']);
        // Verify password failure, recovery, and read-only attachment to the dedicated test database.
        const attach = ['create', 'typeser', '../Attach app', '--', '--platform', archive, '--no-demo', '--with-qr', '--with-mcp'];
        const tools = [path.resolve(app, state.javaHome), path.resolve(app, state.pgBin)];
        const answers = ['', ...tools, 'existing', '', String(state.port), state.database, state.user, 'incorrect', ''].join('\n');
        assert.match(run(client, attach, answers, 1), /authentication failed|password|psql/i);
        assert.match(run(client, attach, password + '\n'), /Application ready/);
        const extras = path.join(work,'Attach app'), deps = json(path.join(extras,'package.json')).dependencies
        const versions = json(path.join(extras,'node_modules/typeser/package.json')).peerDependencies
        for (const id of Object.keys(versions)) assert.equal(deps[id],versions[id])
        run(extras,['run','build'])
        const after = await (await fetch('http://localhost:' + registry.environments.dev.authoringPort + '/api/health-status')).json();
        assert.deepEqual(after.apps, health.apps);
    });
    for (const port of [state.port, state.base, state.base + 1, state.base + 20, state.base + 21, state.base + 32])
        assert.equal(await freePort(port), true, 'A development process still owns port ' + port);
    const training = path.join(work, 'demo-typeser');
    const withDemo = ['create', 'typeser', '../demo-typeser', '--', '--platform', archive, '--with-demo'];
    const trainingOutput = run(client, withDemo, ['', '', '', '', '', '', '', password, ''].join('\n'));
    assert.match(trainingOutput, /First Save to PG committed/);
    const trainingRegistry = json(path.join(training, 'typeser-apps.json'));
    assert.equal(trainingRegistry.schemas.ts_demo_typeser.sourcePath, 'solutions/ts_demo_typeser');
    assert.equal(trainingRegistry.schemas.demo_typeser.sourcePath, 'node_modules/typeser/solutions.demo/demo_typeser');
    assert.ok(!existsSync(path.join(training, 'solutions/demo_typeser')));
    const trainingManifest = json(path.join(training, 'package.json'));
    for (const name of Object.keys(json(path.join(training, 'node_modules/typeser/package.json')).peerDependencies))
        assert.ok(trainingManifest.dependencies[name], name);
    for (const site of ['app', 'warehouse', 'integration']) {
        const key = 'demo_typeser.' + site;
        assert.ok(trainingRegistry.applications[key], key);
        run(training, ['exec', '--', 'typeser', 'build', key]);
    }
    await withDev(training, npm, async () => {
        const appPort = trainingRegistry.applications['demo_typeser.app'].targets.dev.entryPointId + 1;
        const origin = 'http://localhost:' + appPort;
        const front = await fetch(origin + '/');
        assert.equal(front.status, 200);
        assert.match(await front.text(), /id="how-changes-ship"/);
        for (const route of ['/home', '/?token=1']) {
            const response = await fetch(origin + route);
            assert.equal(response.status, 200, route);
            assert.match(await response.text(), /main\.tsx/, route);
        }
    });
    if (previous.length) {
        const oldClient = path.join(work, 'previous client'), legacy = path.join(work, 'Existing app');
        mkdirSync(oldClient);
        writeFileSync(path.join(oldClient, 'package.json'), JSON.stringify({name: 'previous-client', private: true}));
        run(oldClient, ['install', '--no-save', '--no-audit', '--no-fund', previous[0]]);
        const oldInit = json(path.join(oldClient, 'node_modules/create-typeser/package.json')).version;
        const modern = Number(oldInit.split('.')[0]) >= 2;
        const answers = [...(modern ? [''] : []), path.resolve(app, state.javaHome), path.resolve(app, state.pgBin), '', '', '', '', password, ''].join('\n');
        const oldCreate = ['create', 'typeser', '../Existing app', '--', '--platform', previous[1], ...(modern ? ['--no-demo'] : [])];
        assert.match(run(oldClient, oldCreate, answers), /First Save to PG committed/);
        const oldState = json(path.join(legacy, '.local/create-typeser.json'));
        const version = () => json(path.join(legacy, 'node_modules/typeser/package.json')).version;
        const from = version();
        // This login and port belong exclusively to the disposable cluster initialized above.
        assert.equal(oldState.mode, 'new');
        assert.equal(oldState.schema, 'existing_app');
        const sql = statement => {
            const pg = path.resolve(legacy, oldState.pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql');
            const result = spawnSync(pg, ['-X', '-qwAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(oldState.port),
                '-U', oldState.user, '-d', oldState.database, '-c', statement],
                {encoding: 'utf8', windowsHide: true, env: {...process.env, PGPASSWORD: password}});
            assert.equal(result.status, 0, result.stderr);
            return result.stdout.trim();
        };
        let ref;
        await withDev(legacy, npm, () => {
            ref = sql("UPDATE existing_app.app_user SET description$ = 'Before upgrade' WHERE description$ = '1@localhost' RETURNING ref$");
            assert.match(ref, /^[0-9a-f-]{36}$/);
        });
        const sources = [modern ? path.join('solutions', oldState.schema, 'md.tsx') : 'md.tsx', 'java/pom.xml', 'typeser-apps.json'];
        const originals = sources.map(file => readFileSync(path.join(legacy, file), 'utf8'));
        run(legacy, ['install', '--no-audit', '--no-fund', archive]);
        assert.notEqual(version(), from);
        assert.equal(version(), json(path.join(root, 'package.json')).version);
        await withDev(legacy, npm, () => {
            run(legacy, ['run', 'save:pg']);
            assert.equal(sql("SELECT description$ FROM existing_app.app_user WHERE ref$ = '" + ref + "'"), 'Before upgrade');
        });
        assert.deepEqual(sources.map(file => readFileSync(path.join(legacy, file), 'utf8')), originals);
        console.log('PASS: npm ' + from + ' -> ' + version() + ', same PostgreSQL application row after restart and Save to PG.');
    }
    assert.equal(realpathSync(path.dirname(work)), realpathSync(base));
    rmSync(work, {recursive: true});
    console.log('PASS: local npm create with and without the bundled demo, first PG publication, repeat setup, existing database, Save to TS/Sites, typecheck, all three demo builds and shutdown.');
}

check().catch(error => { console.error(error.message); process.exitCode = 1; });
