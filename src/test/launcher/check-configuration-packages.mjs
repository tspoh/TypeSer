import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {configurationPackages, configurationSitePorts, makeRegistry, portBase, publishSchema} from '../../../packages/create-typeser/lib/project.mjs';
import {addConfigurationPackages, readConfigurationPackage} from '../../tooling/configuration-packages.ts';
import {sitePorts, workspaceReady} from '../../../docker/dev/workspace.mjs';

function project(t, withDemo = false) {
    const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-package-'));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    const make = schema => makeRegistry(path.resolve(import.meta.dirname, '../../..'),
        {base: 19500, schema, name: schema, database: 'app_db', withDemo: schema === 'my_app' && withDemo});
    const registry = make('my_app');
    const dependencies = {};
    const write = (file, data = '') => {
        const target = path.join(root, file);
        mkdirSync(path.dirname(target), {recursive: true});
        writeFileSync(target, typeof data === 'string' ? data : JSON.stringify(data));
    };
    write('node_modules/typeser/src/auth/index.html');
    const install = (name, schema, change = () => {}) => {
        const dir = 'node_modules/' + name + '/';
        dependencies[name] = 'latest';
        write('package.json', {dependencies});
        const manifest = {name, version: '1.0.0', peerDependencies: {typeser: '^2.0.0'}};
        const data = make(schema);
        data.schemas[schema].sourcePath = '.';
        for (const role of ['app', 'dba']) {
            const site = data.applications[schema + '.' + role];
            site.sourcePath = role;
            site.assets.publicDir = role + '/public';
            write(dir + role + '/index.html');
        }
        data.applications = Object.fromEntries(Object.entries(data.applications).reverse());
        change(data, manifest);
        write(dir + 'package.json', manifest);
        write(dir + 'typeser-apps.json', data);
        write(dir + 'md.tsx');
        write(dir + 'md-forms.tsx');
    };
    let port = withDemo ? 19610 : 19550;
    const add = (...names) => addConfigurationPackages(root, registry, names, async () => {
        const current = port;
        port += 10;
        return current;
    });
    return {root, registry, install, add, write};
}

test('repeated configuration options select distinct registry packages', () => {
    assert.deepEqual(configurationPackages(['@example/orders', 'example-shop@1.0.0-rc.1', '@another/orders@next']),
        {'@example/orders': 'latest', 'example-shop': '1.0.0-rc.1', '@another/orders': 'next'});
    assert.throws(() => configurationPackages(['@example/orders@latest', '@example/orders@2.0.0']), /Duplicate/);
    for (const spec of ['', '@example', 'orders@', '-e', 'foo@1.*', 'typeser', '@typeser/java-host', 'foo/bar',
        '../orders', '@example/../x', 'x@file:../p', 'x@npm:y', 'https://example.com/z.tgz', 'x --with-demo']) {
        assert.throws(() => configurationPackages([spec]), /Expected --with/);
    }
});

test('site allocation skips a busy proxy and the chosen PostgreSQL port', async t => {
    const {root, registry} = project(t);
    const base = await portBase(root, true);
    const server = createServer();
    await new Promise((resolve, reject) => server.once('error', reject).listen(base + 51, '127.0.0.1', resolve));
    t.after(() => server.close());
    const next = configurationSitePorts(registry, {base, port: base + 61, withDemo: false});
    assert.equal(await next(), base + 70);
});

test('first publication reads reports over 1 MiB and rejects a failed process even with valid JSON', async t => {
    const {root, write} = project(t);
    write('cli.mjs', [
        'const args = process.argv.slice(2);',
        'console.log(JSON.stringify({publication_outcome: "committed", args, msg: ["x".repeat(2 ** 20)]}));',
        'if (args[2] === "failed") process.exitCode = 1;',
    ].join('\n'));
    const report = await publishSchema(root, 'cli.mjs', 'orders', ['--first-publication-only']);
    assert.deepEqual(report.args, ['save-to-pg', 'dev', 'orders', '--first-publication-only']);
    assert.equal(report.msg[0].length, 2 ** 20);
    await assert.rejects(publishSchema(root, 'cli.mjs', 'failed', []), /First Save to PG failed for failed/);
});

test('Warehouse and two packages share a single registry and non-overlapping site ports', async t => {
    const {root, install, registry, add} = project(t, true);
    install('@example/orders', 'orders');
    install('example-shop', 'store', data => {
        data.schemas.store.primaryApplication = 'store.web';
        data.applications['store.web'] = data.applications['store.app'];
        delete data.applications['store.app'];
    });
    const result = await add('@example/orders', 'example-shop');
    assert.deepEqual(Object.keys(registry.schemas), ['my_app', 'demo_typeser']);
    assert.deepEqual(Object.keys(result.schemas), ['my_app', 'demo_typeser', 'orders', 'store']);
    assert.equal(new Set(Object.values(result.schemas).map(s => s.localNumber)).size, 4);
    assert.equal(Object.keys(result.applications).length, 15);
    assert.equal(result.schemas.orders.sourcePath, 'node_modules/@example/orders');
    assert.equal(result.schemas.store.targets.dev.authOrigin, 'http://localhost:19651');
    assert.equal(result.applications['orders.app'].assets.publicDir, 'node_modules/@example/orders/app/public');
    assert.equal(result.applications['orders.auth'].sourcePath, 'node_modules/typeser/src/auth');
    assert.equal(result.applications['store.web'].targets.dev.entryPointId, 19660);
    assert.equal(result.environments.dev.database, 'app_db');
    assert.equal(readConfigurationPackage(root, result.schemas.orders.sourcePath).schema, 'orders');
    assert.equal(JSON.parse(readFileSync(path.join(root, 'node_modules/@example/orders/typeser-apps.json'))).schemas.orders.sourcePath, '.');
});

test('invalid package roots, duplicate registrations and missing files stop registration', async t => {
    const {root, add, install, write} = project(t);
    install('one', 'orders');
    install('two', 'orders');
    await assert.rejects(add('one', 'two'), /duplicate schema orders/);
    install('collision', 'my_app');
    await assert.rejects(add('collision'), /duplicate schema my_app/);
    install('duplicate', 'other', data => {
        const site = structuredClone(data.applications['other.app']);
        site.targets.dev.entryPointId = 19600;
        data.applications['my_app.app'] = site;
    });
    await assert.rejects(add('duplicate'), /Duplicate application/);
    install('invalid', 'other', data => { data.applications['other.app'].sourcePath = '../outside'; });
    await assert.rejects(add('invalid'), /relative path/);
    install('missing', 'other', data => { data.applications['other.app'].sourcePath = 'missing'; });
    await assert.rejects(add('missing'), /missing\/index.html/);
    install('nested', 'other', (_, manifest) => { manifest.dependencies = {typeser: '*'}; });
    await assert.rejects(add('nested'), /peerDependencies/);
    install('bad-root', 'other', data => { data.schemas.other.sourcePath = 'site'; });
    await assert.rejects(add('bad-root'), /one dev configuration/);
    write('package.json', {dependencies: {}});
    assert.throws(() => readConfigurationPackage(root, 'node_modules/one'), /direct dependency/);
    assert.throws(() => readConfigurationPackage(root, 'node_modules/one/other'), /root of an installed/);
});

test('Docker keeps Warehouse on old volumes and uses the same ports for the selected package', async t => {
    const bundled = project(t, true);
    const old = {ready: true, withDemo: true};
    assert.equal(workspaceReady(old, ''), true);
    assert.equal(sitePorts(old, bundled.registry).length, 9);
    assert.throws(() => workspaceReady(old, 'example-shop'), /new-name/);
    const {install, add} = project(t);
    install('example-shop', 'shop');
    const plan = {configurationPackages: {'example-shop': 'latest'}, withDemo: false, ready: true};
    assert.equal(workspaceReady(plan, 'example-shop'), true);
    assert.equal(workspaceReady(plan, ''), true);
    assert.equal(workspaceReady({...plan, ready: false}, 'example-shop@latest'), false);
    assert.throws(() => workspaceReady(plan, 'example-shop@next'), /new-name/);
    const result = await add('example-shop');
    assert.deepEqual(sitePorts(plan, result), [19500, 19510, 19520, 19550, 19560, 19570]);
    assert.equal(result.schemas.demo_typeser, undefined);
    assert.throws(() => sitePorts(plan, bundled.registry), /selected demo/);
    result.applications['shop.app'].targets.dev.entryPointId = 19580;
    assert.throws(() => sitePorts(plan, result), /published Docker ports/);
    for (let i = 0; i < 4; i++) result.applications['shop.extra' + i] = result.applications['shop.app'];
    assert.throws(() => sitePorts(plan, result), /up to six/);
});
