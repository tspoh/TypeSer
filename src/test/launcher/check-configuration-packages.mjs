import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {build} from 'vite';
import {createTypeSerViteConfig} from '../../tooling/vite-config.ts';
import {releaseDirectory, releaseFile} from '../../../scripts/release-directory.mjs';
import {allocateTemplateExtraPorts, assertMatchingExistingPlan, assertValidGeneratedRegistry, assignedOffsets, configurationPackages, configurationSitePorts, configurationTemplate, inspectTemplateArchive, makeRegistry, peerVersionMatches, portBase, publishSchema, templateExtraSiteCount, templatePrimaryApplicationKey} from '../../../packages/create-typeser/lib/project.mjs';
import {addConfigurationPackages, readConfigurationPackage, validateRegistry} from '../../tooling/configuration-packages.ts';
import {sitePorts, workspaceReady} from '../../../docker/dev/workspace.mjs';
import {schemaChoice, planProject, planSites} from '../../../packages/create-typeser/lib/plan.mjs';
import {archiveHash, attachedProjectPlan, checkPorts, inspectHost} from '../../../packages/create-typeser/lib/project.mjs';
import {configurationFixture} from './configuration-fixture.mjs';
import {compareCopy} from './candidate-packages.mjs';
import {checkStartCommands} from '../../../scripts/check-start-commands.mjs';

test('a linked application and its platform bundle a single React and React DOM installation', async t => {
    const projectRoot = path.resolve(import.meta.dirname, '../../..');
    const temp = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-linked-react-'));
    t.after(() => rmSync(temp, {recursive: true, force: true}));
    const app = path.join(temp, 'solution/app');
    mkdirSync(app, {recursive: true});
    for (const base of [temp, path.dirname(app)]) {
        for (const name of ['react', 'react-dom', 'scheduler']) {
            const dep = path.join('node_modules', name);
            cpSync(path.join(projectRoot, dep), path.join(base, dep), {recursive: true});
        }
    }
    const probe = "export {useState} from 'react'; export {jsx} from 'react/jsx-runtime'; export {createRoot} from 'react-dom/client';";
    writeFileSync(path.join(temp, 'platform.js'), probe);
    const entry = path.join(app, 'main.js');
    writeFileSync(entry, probe + "\nexport * as platform from '../../platform.js';");
    const cwd = process.cwd();
    const publish = process.env.TYPESER_PUBLISH;
    let resolve;
    try {
        process.env.TYPESER_PUBLISH = '0';
        process.chdir(path.join(projectRoot, 'solutions.demo/demo_typeser/app'));
        ({resolve} = await createTypeSerViteConfig({projectRoot, mode: 'production', environment: 'dev', application: 'demo_typeser.app'}));
    } finally {
        process.chdir(cwd);
        if (publish === undefined) delete process.env.TYPESER_PUBLISH;
        else process.env.TYPESER_PUBLISH = publish;
    }
    const result = await build({root: app, configFile: false, envDir: false, publicDir: false, logLevel: 'error', resolve,
        build: {write: false, minify: false, lib: {entry, formats: ['es']}}});
    const modules = [result].flat().flatMap(r => r.output).filter(c => c.type === 'chunk').flatMap(c => Object.keys(c.modules));
    for (const name of ['react', 'react-dom']) {
        const marker = '/node_modules/' + name + '/';
        const roots = new Set(modules.map(id => id.replaceAll('\\', '/').replace(/^\0/, ''))
            .filter(id => id.includes(marker)).map(id => id.slice(0, id.indexOf(marker))));
        assert.equal(roots.size, 1, name + ' roots: ' + [...roots].join(', '));
    }
});

test('the startup table checks versions, directories and flags without executing Markdown', () => {
    const text = readFileSync(new URL('../../../packages/create-typeser/README.md', import.meta.url), 'utf8');
    assert.equal(checkStartCommands(text), 9);
    assert.throws(() => checkStartCommands(text.replace('--schema=orders_app', '--schmea=orders_app')), /Unknown option/);
    assert.throws(() => checkStartCommands(text.replace(/typeser@[\d.]+ cafe/, 'typeser@2.0.13 cafe')), /initializer version/);
    assert.throws(() => checkStartCommands(text.replace('explore -- --platform-version=2.0.14 ', 'explore -- ')), /Wrong project or options/);
    assert.throws(() => checkStartCommands(text.replace('cafe -- --platform-version=2.0.14', 'cafe -- --platform-version=2.0.15')), /Wrong project or options/);
    assert.throws(() => checkStartCommands(text.replace(/typeser@[\d.]+ shop/, 'typeser shop')), /initializer version/);
    assert.throws(() => checkStartCommands(text.replace(/--template=@typeser\/restaurant@[\d.]+/, '--template=@typeser/restaurant@0.0.2')), /Wrong project or options/);
    assert.throws(() => checkStartCommands(text.replace(' explore --', ' cafe --')), /Wrong project or options/);
    assert.throws(() => checkStartCommands(text.replace(' --clean`', '`')), /Wrong project or options/);
});

test('host identity, expected JAR and archive contents are independent of archive file names', t => {
    const {root, write} = project(t);
    const dir = releaseDirectory(root, 'test');
    const archive = releaseFile(dir, 'typeser-java-host-2.0.4.tgz');
    const pack = () => execFileSync('tar', ['-czf', archive, '-C', root, 'package'], {windowsHide: true});
    write('package/package.json', {name: '@typeser/java-host', version: '2.0.3'});
    pack();
    assert.throws(() => inspectHost(archive, '2.0.4'), /Expected @typeser\/java-host@2.0.4/);
    write('package/package.json', {name: '@typeser/java-host', version: '2.0.4'});
    pack();
    assert.throws(() => inspectHost(archive, '2.0.4'), /Missing typeser-host.jar/);
    write('package/typeser-host.jar', 'fixture');
    pack();
    const verified = inspectHost(archive, '2.0.4');
    assert.equal(verified.sha512, archiveHash(archive));
    assert.throws(() => releaseDirectory(root, '../outside'), /release set/);
    const plan = {format: 1, packages: {platform: {version: '2.0.13', archive, sha512: verified.sha512}, with: []}};
    assert.doesNotThrow(() => assertMatchingExistingPlan(plan, {platform: archive}, root));
    write('package/typeser-host.jar', 'changed fixture');
    pack();
    assert.throws(() => assertMatchingExistingPlan(plan, {platform: archive}, root), /does not match --platform/);
});

test('project schemas account for mapped application keys, reserved names, suffixes and independent packages', async () => {
    const pkg = (name, schema, keys = [schema + '.app']) => ({name, schema, keys, registry: {}});
    const restaurant = pkg('@example/orders', 'restaurant');
    const choose = (dir, ...packages) => schemaChoice(dir, null, packages, false);
    assert.equal(choose('restaurant', restaurant).suggestion, 'restaurant_app');
    assert.equal(choose('my-app', restaurant).suggestion, 'my_app');
    assert.equal(choose('restaurant', restaurant, pkg('second', 'restaurant_app')).suggestion, 'restaurant_app_2');
    assert.equal(choose('demo-typeser').suggestion, 'ts_demo_typeser');
    assert.equal(choose('node-modules').suggestion, 'node_modules_app');
    assert.equal(choose('node-modules', pkg('one', 'node_modules_app')).suggestion, 'node_modules_app_2');
    assert.throws(() => choose('orders').check('node_modules'), /reserved dependency directory.*--schema=node_modules_app/);
    for (const name of ['dist', 'target']) {
        assert.equal(choose(name).suggestion, name);
        assert.equal(choose('orders').check(name), name);
    }
    const long = 'r'.repeat(63);
    assert.equal(choose(long, pkg('one', long), pkg('two', long.slice(0, 59) + '_app')).suggestion, long.slice(0, 57) + '_app_2');
    assert.throws(() => choose('my-app', restaurant).check('restaurant'), /@example\/orders.*--schema=restaurant_app/);
    assert.throws(() => choose('x', restaurant, pkg('two', 'restaurant')), /schema restaurant.*@example\/orders.*two/);
    assert.throws(() => choose('x', restaurant, pkg('two', 'other', ['restaurant.app'])), /application restaurant.app.*@example\/orders.*two/);
    assert.throws(() => schemaChoice('x', null, [pkg('one', 'other', ['demo_typeser.app'])], true), /Warehouse.*one/);
    const template = pkg('copy', 'restaurant', ['restaurant.web', 'reports']);
    assert.equal(schemaChoice('restaurant', template, [], false).suggestion, 'restaurant');
    assert.equal(schemaChoice('my-app', template, [pkg('a', 'b', ['my_app.reports'])], false).suggestion, 'my_app_app');
    assert.equal(peerVersionMatches('>=2 <3', '2.0.13'), true);
    const plan = {base: 20100, schema: 'orders', name: 'orders', database: 'orders'};
    const sites = await planSites(path.resolve(import.meta.dirname, '../../..'), plan, null, []);
    await assert.rejects(checkPorts(sites, plan, async port => port !== 20121), /20121.*busy/);
});

test('both ready and interrupted installs compare every explicit option and preserve old format 1 evidence', t => {
    const {root, write} = project(t);
    const manifest = {typeser: {javaHost: 'binary', mcp: false}, dependencies: {typeser: '2.0.13'}};
    write('package.json', manifest);
    write('node_modules/typeser/package.json', {name: 'typeser', version: '2.0.13'});
    write('node_modules/one/package.json', {name: 'one', version: '1.0.1'});
    const legacy = {format: 1, mode: 'new', schema: 'mine', withDemo: false, configurationPackages: {one: 'latest', two: '1.0.0'}};
    const requested = {with: {two: '1.0.0', one: 'latest'}, schema: 'mine', 'platform-version': '2.0.13', 'java-host': 'binary', 'no-demo': true, 'db-mode': 'new'};
    assert.doesNotThrow(() => assertMatchingExistingPlan(legacy, requested, root));
    assert.doesNotThrow(() => assertMatchingExistingPlan(legacy, {with: {...requested.with, one: '1.0.1'}}, root));
    assert.throws(() => assertMatchingExistingPlan(legacy, {'platform-version': 'latest'}, root), /platform-version/);
    for (const ready of [true, false]) {
        const plan = {...legacy, ready, packages: {platform: {spec: 'next', version: '2.0.13'},
            with: [{name: 'one', spec: 'latest', version: '1.0.1'}, {name: 'two', spec: '1.0.0', version: '1.0.0'}]}};
        for (const values of [{}, requested, {'platform-version': 'next'}]) assert.doesNotThrow(() => assertMatchingExistingPlan(plan, values, root));
        const state = path.join(root, '.local/create-typeser.json');
        write('.local/create-typeser.json', plan);
        const before = readFileSync(state);
        for (const arg of ['--with=one', '--with-mcp', '--with-qr', '--java-host=source', '--schema=other', '--with-demo',
            '--platform-version=2.0.12', '--platform=other.tgz', '--sources-only', '--template=other']) {
            const cli = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../../../packages/create-typeser/bin/create-typeser.mjs'), root, arg],
                {windowsHide: true, encoding: 'utf8', input: '', timeout: 5000});
            assert.equal(cli.status, 1, arg);
            assert.ok(cli.stderr.includes(arg.split('=')[0]), cli.stderr);
            assert.match(cli.stderr, /resume.*new directory/i);
            assert.doesNotMatch(cli.stderr, /password|preparing database|Save to PG/i);
            assert.deepEqual(readFileSync(state), before);
        }
        assert.throws(() => assertMatchingExistingPlan({...plan, provisionId: 'id', mode: 'existing'}, {'db-mode': 'new'}, root), /server.*--db-mode=new/);
    }
});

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

test('an old platform archive needs matching installation and lock evidence, including on already attached projects', t => {
    const {root, registry, write} = project(t);
    const archive = path.join(root, 'platform.tgz');
    const manifest = {name: 'mine', dependencies: {typeser: 'file:platform.tgz'}};
    const version = '2.0.13';
    write('platform.tgz', 'verified release');
    write('package.json', manifest);
    write('typeser-apps.json', registry);
    write('node_modules/typeser/package.json', {name: 'typeser', version});
    const digest = archiveHash(archive);
    const integrity = 'sha512-' + Buffer.from(digest, 'hex').toString('base64');
    const state = {format: 1, attached: true, ready: true, schema: 'my_app'};
    const previous = {...state, packages: {platform: {name: 'typeser', version, archive}, with: []}};
    const verify = (plan = previous) => assertMatchingExistingPlan(plan, {platform: archive}, root);
    const lock = (overrides = {}) => write('package-lock.json', {lockfileVersion: 3, packages: {
        '': {dependencies: manifest.dependencies}, 'node_modules/typeser': {version, resolved: 'file:platform.tgz', integrity, ...overrides},
    }});
    assert.throws(() => verify(), /cannot verify.*SHA-512.*--platform/);
    assert.doesNotThrow(() => assertMatchingExistingPlan(previous, {}, root));
    for (const change of [{version: '2.0.10'}, {resolved: 'file:another.tgz'}, {link: true}, {integrity: 'sha512-bad'}, {name: 'other'}]) {
        lock(change);
        assert.throws(() => verify(), /cannot verify.*--platform/);
    }
    lock();
    const restored = attachedProjectPlan(root, state);
    assert.equal(restored.packages.platform.sha512, digest);
    for (const plan of [previous, state, restored]) assert.doesNotThrow(() => verify(plan));
    write('node_modules/typeser/package.json', {name: 'typeser', version: '2.0.10'});
    assert.throws(() => verify(), /cannot verify/);
    write('node_modules/typeser/package.json', {name: 'typeser', version});
    write('platform.tgz', 'replaced release');
    for (const plan of [previous, state, restored]) assert.throws(() => verify(plan), /different SHA-512/);
    rmSync(archive);
    for (const plan of [previous, state, restored]) {
        assert.throws(() => verify(plan), /cannot verify a missing archive/);
        assert.doesNotThrow(() => assertMatchingExistingPlan(plan, {}, root));
    }
});

test('a platform tag survives setup only for the version pinned and installed for that request', async t => {
    const {root, registry, write} = project(t);
    const checkout = path.resolve(import.meta.dirname, '../../..');
    const version = '2.0.13';
    const platform = {version, defaults: checkout, template: JSON.parse(readFileSync(path.join(checkout, 'solutions.demo/empty_template/package.json')))};
    const state = {format: 1, attached: true, ready: true, schema: 'my_app'};
    write('typeser-apps.json', registry);
    for (const spec of ['latest', 'next']) {
        const {manifest} = await planProject(root, platform, null,
            {schema: state.schema, 'platform-version': spec, 'sources-only': true, 'no-demo': true});
        assert.deepEqual(manifest.typeser.origin.platform, {version, spec});
        assert.equal(manifest.dependencies.typeser, version);
        write('package.json', manifest);
        write('node_modules/typeser/package.json', {name: 'typeser', version});
        const plan = attachedProjectPlan(root, state);
        assert.equal(plan.packages.platform.spec, spec);
        for (const value of [spec, version]) assert.doesNotThrow(() =>
            assertMatchingExistingPlan(plan, {'platform-version': value}, root));
        for (const value of [spec === 'next' ? 'latest' : 'next', '2.0.10']) assert.throws(() =>
            assertMatchingExistingPlan(plan, {'platform-version': value}, root), /does not match --platform-version/);
        write('node_modules/typeser/package.json', {name: 'typeser', version: '2.0.10'});
        assert.throws(() => assertMatchingExistingPlan(attachedProjectPlan(root, state), {'platform-version': spec}, root),
            /does not match --platform-version/);
    }
});

test('attached legacy plans report an unknown origin and recover direct configurations without rewriting files', async t => {
    const {root, install, add, write} = project(t);
    install('@example/stock', 'warehouse');
    write('typeser-apps.json', await add('@example/stock'));
    write('package.json', {name: 'my-app', dependencies: {typeser: '2.0.13', '@example/stock': '1.0.0'}});
    write('node_modules/typeser/package.json', {name: 'typeser', version: '2.0.13'});
    const state = {format: 1, attached: true, ready: true, schema: 'my_app', base: 19500};
    write('.local/create-typeser.json', state);
    const run = (...args) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../../../packages/create-typeser/bin/create-typeser.mjs'),
        root, '--dry-run', '--json', ...args], {windowsHide: true, encoding: 'utf8', input: '', timeout: 10000});
    const same = run('--with=@example/stock@1.0.0');
    assert.equal(same.status, 0, same.stdout);
    const report = JSON.parse(same.stdout);
    assert.equal(report.project.data, 'unknown');
    assert.equal(report.packages.template, null);
    assert.deepEqual(report.packages.with, [{name: '@example/stock', version: '1.0.0', schema: 'warehouse', source: '1.0.0'}]);
    const unknown = run('--template=orders');
    assert.equal(unknown.status, 1);
    assert.match(JSON.parse(unknown.stdout).error.reason, /unknown template origin.*cannot verify/);
    assert.equal(run('--with=@example/stock@latest').status, 1);
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, '.local/create-typeser.json'))), state);
});

test('a portable clean template origin recognizes a relocated archive and rejects changed bytes or a different source', async t => {
    const {root, write} = project(t);
    const checkout = path.resolve(import.meta.dirname, '../../..');
    const blank = path.join(checkout, 'solutions.demo/empty_template');
    const platform = {version: '2.0.13', defaults: checkout, template: JSON.parse(readFileSync(path.join(blank, 'package.json')))};
    const {file} = configurationFixture(root, blank, checkout, platform.version, 'orders');
    const info = inspectTemplateArchive(file, platform.version);
    const {manifest, layout, plan} = await planProject(root, platform, info,
        {schema: 'my_app', 'template-archive': file, 'sources-only': true, clean: true});
    assert.deepEqual(manifest.typeser.origin, {format: 1, schema: 'my_app', platform: {version: '2.0.13', spec: '2.0.13'}, template: {
        name: info.name, version: info.version, schema: 'orders', clean: true, cleanSource: 'flag', sha512: archiveHash(file),
    }});
    write('package.json', manifest);
    write('typeser-apps.json', makeRegistry(checkout, plan, info, {extraPorts: layout.extraPorts}));
    const restored = attachedProjectPlan(root, {attached: true, schema: plan.schema, ready: true});
    assert.equal(restored.clean, true);
    const relocated = path.join(root, 'moved.tgz');
    copyFileSync(file, relocated);
    const repeat = () => assertMatchingExistingPlan(restored, {'template-archive': relocated, clean: true}, root);
    assert.doesNotThrow(repeat);
    assert.throws(() => assertMatchingExistingPlan(restored, {template: {name: info.name, version: info.version}, clean: true}, root),
        /does not match --template=/);
    write('moved.tgz', 'changed');
    assert.throws(repeat, /does not match --template-archive/);
});

test('editable template checks detect changed code$, missing, nested and extra form sources', t => {
    const {root} = project(t);
    const checkout = path.resolve(import.meta.dirname, '../../..');
    const fixture = configurationFixture(root, path.join(checkout, 'solutions.demo/empty_template'), checkout, '2.0.13', 'sample');
    const {file, folder} = fixture;
    const nested = path.join(folder, 'forms/nested');
    mkdirSync(nested);
    const helper = path.join(nested, 'support.ts');
    writeFileSync(helper, 'export const value = 1;\n');
    execFileSync('tar', ['-czf', file, '-C', path.dirname(folder), 'package'], {windowsHide: true});
    const pkg = {file, info: inspectTemplateArchive(file, '2.0.13')};
    const compare = () => compareCopy(folder, pkg, false);
    assert.ok(compare() >= 2);
    const form = path.join(folder, 'forms/empty_home.tsx');
    const original = readFileSync(form, 'utf8');
    assert.match(original, /code\$: 104/);
    writeFileSync(form, original.replace('code$: 104', 'code$: 999'));
    assert.throws(compare, /Changed form source.*forms\/empty_home\.tsx/);
    writeFileSync(form, original);
    writeFileSync(helper, 'export const value = 2;\n');
    assert.throws(compare, /Changed form source.*forms\/nested\/support\.ts/);
    writeFileSync(helper, 'export const value = 1;\n');
    const extra = path.join(nested, 'extra.tsx');
    writeFileSync(extra, 'export {};\n');
    assert.throws(compare, /Unexpected form source.*forms\/nested\/extra\.tsx/);
    rmSync(extra);
    rmSync(form);
    assert.throws(compare, /Missing form source.*forms\/empty_home\.tsx/);
});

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

test('template spec validation and peer version matching', () => {
    assert.deepEqual(configurationTemplate('@typeser/restaurant'), {name: '@typeser/restaurant', version: 'latest'});
    assert.deepEqual(configurationTemplate('@typeser/restaurant@0.0.2'), {name: '@typeser/restaurant', version: '0.0.2'});
    for (const spec of ['', 'typeser', 'create-typeser', '@typeser/java-host', '../restaurant', 'foo@file:../bar']) {
        assert.throws(() => configurationTemplate(spec), /Expected --template/);
    }
    assert.equal(peerVersionMatches('2.0.13', '2.0.13'), true);
    assert.equal(peerVersionMatches('2.0.13', '2.0.14'), false);
    assert.equal(peerVersionMatches('^2.0.13', '2.0.14'), true);
    assert.equal(peerVersionMatches('^2.0.13', '3.0.0'), false);
    assert.equal(peerVersionMatches('~2.0.13', '2.0.19'), true);
    assert.equal(peerVersionMatches('~2.0.13', '2.1.0'), false);
    for (const range of ['>=2 <4', '>= 2.0.13 < 3.0.0', '2.x', '2.x.x', '2.0.*', '1.9 - 2.0', '^1 || 2.0.*', '<=2.0', '>1'])
        assert.equal(peerVersionMatches(range, '2.0.13'), true, range);
    for (const range of ['2.x.1', '2.*.13', 'x.x.0', '>=2.X.0', '2.0.13 || *.2', '1 - 2.x.1'])
        assert.equal(peerVersionMatches(range, '2.0.13'), undefined, range);
    for (const range of ['>=3 <4', '>2.0', '<2', '1.0.0 - 2.0.12', '1.x || >=3'])
        assert.equal(peerVersionMatches(range, '2.0.13'), false, range);
    assert.equal(peerVersionMatches('>=2 <4', '2.1.0-beta.1'), false);
    assert.equal(peerVersionMatches('>=2.1.0-beta.1 <4', '2.1.0-beta.2'), true);
    assert.equal(peerVersionMatches('>=2.1.0-beta.1 <2.1', '2.1.0-beta.2'), false);
    assert.equal(peerVersionMatches('^0.0.3', '0.0.4'), false);
    assert.equal(peerVersionMatches('^0.2', '0.2.3'), true);
    assert.equal(peerVersionMatches('>=2 <invalid', '2.0.13'), undefined);
});

test('an unrestricted peer alternative overrides explicit prerelease comparators in either order', () => {
    const prerelease = '2.1.0-rc.2';
    const lower = '>=2.1.0-rc.1';
    for (const any of ['*', 'x', '^*', '~*', '>=0', '>=0.0.0', '* >=0.0.0']) {
        for (const range of [any + ' || ' + lower, lower + ' || ' + any]) {
            assert.equal(peerVersionMatches(range, prerelease), false, range);
            assert.equal(peerVersionMatches(range, '2.0.13'), true, range);
        }
    }
    for (const range of ['2.x', '* <4', '>=0.0.0 <4', '^0', '<*', '>=0.0.0-0', '>=v0.0.0'])
        assert.equal(peerVersionMatches(range + ' || ' + lower, prerelease), true, range);
    assert.equal(peerVersionMatches('* ' + lower, prerelease), true);
    for (const range of ['* || 2.x.1', 'invalid || *'])
        assert.equal(peerVersionMatches(range, prerelease), undefined, range);
});

test('inspectTemplateArchive and makeRegistry map template sites to an editable schema', t => {
    const tmp = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-tpl-test-'));
    t.after(() => rmSync(tmp, {recursive: true, force: true}));
    const pkgDir = path.join(tmp, 'package');
    const write = (rel, data = '') => {
        const file = path.join(pkgDir, rel);
        mkdirSync(path.dirname(file), {recursive: true});
        writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
    };
    const rootDir = path.resolve(import.meta.dirname, '../../..');
    const reg = makeRegistry(rootDir, {base: 18000, schema: 'restaurant', name: 'Restaurant', database: 'restaurant', withDemo: false});
    reg.schemas.restaurant.sourcePath = '.';
    reg.applications['restaurant.dba'].sourcePath = 'dba';
    reg.applications['restaurant.dba'].assets.publicDir = 'dba/public';
    reg.applications['restaurant.auth'].sourcePath = 'node_modules/typeser/src/auth';
    reg.applications['restaurant.auth'].assets.publicDir = 'node_modules/typeser/src/auth/public';
    reg.applications['restaurant.app'].sourcePath = 'app';
    reg.applications['restaurant.app'].assets.publicDir = 'app/public';
    write('package.json', {
        name: '@typeser/restaurant',
        version: '0.0.2',
        license: 'MIT',
        peerDependencies: {typeser: '2.0.13'},
        dependencies: {'@fontsource/roboto': '5.3.1'},
        typeserTemplate: {
            initializer: 'triggers/init.sql',
            cleanInitializer: 'setup/clean.sql',
            verifyScript: 'setup/verify.mjs',
        },
    });
    write('typeser-apps.json', reg);
    write('LICENSE', 'MIT License\n');
    write('md.tsx', 'export {};\n');
    write('md-forms.tsx', 'export const forms = [];\n');
    write('app/index.html', '<!doctype html>\n');
    write('dba/index.html', '<!doctype html>\n');
    write('triggers/init.sql', '-- sample\n');
    write('setup/clean.sql', '-- clean\n');
    write('setup/verify.mjs', 'console.log("ok");\n');
    const tgz = path.join(tmp, 'restaurant.tgz');
    execFileSync('tar', ['-czf', tgz, '-C', tmp, 'package'], {windowsHide: true});

    assert.throws(() => inspectTemplateArchive(tgz, '2.0.14'), /requires typeser 2\.0\.13/);
    const template = inspectTemplateArchive(tgz, '2.0.13');
    assert.equal(template.name, '@typeser/restaurant');
    assert.equal(template.schema, 'restaurant');
    assert.equal(template.hasLicense, true);
    assert.equal(template.typeserTemplate?.cleanInitializer, 'setup/clean.sql');

    const mapped = makeRegistry(rootDir, {base: 19500, schema: 'my_cafe', name: 'my-cafe', database: 'my_cafe', withDemo: false}, template);
    assert.deepEqual(Object.keys(mapped.schemas), ['my_cafe']);
    assert.equal(mapped.schemas.my_cafe.sourcePath, 'solutions/my_cafe');
    assert.equal(mapped.schemas.my_cafe.targets.dev.authOrigin, 'http://localhost:19511');
    assert.equal(mapped.applications['my_cafe.dba'].sourcePath, 'node_modules/typeser/solutions.demo/empty_template/dba');
    assert.equal(mapped.applications['my_cafe.auth'].sourcePath, 'node_modules/typeser/src/auth');
    assert.equal(mapped.applications['my_cafe.app'].sourcePath, 'solutions/my_cafe/app');
    assert.equal(mapped.applications['my_cafe.app'].assets.publicDir, 'solutions/my_cafe/app/public');
    assert.equal(mapped.applications['my_cafe.app'].targets.dev.entryPointId, 19520);
    assert.ok(validateRegistry(mapped, undefined, false));
});

test('SYN-R04: existing project rerun rejects mismatched --clean, template or archive before finishSetup', t => {
    const tmp = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-r04-test-'));
    t.after(() => rmSync(tmp, {recursive: true, force: true}));
    const wizardBin = path.resolve(import.meta.dirname, '../../../packages/create-typeser/bin/create-typeser.mjs');
    const archiveA = path.join(tmp, 'a.tgz');
    const archiveB = path.join(tmp, 'b.tgz');
    writeFileSync(archiveA, 'stub-a');
    writeFileSync(archiveB, 'stub-b');

    const samplePlan = {
        format: 1, mode: 'new', ready: false, withDemo: false, clean: false,
        template: {name: '@typeser/restaurant', version: '0.0.2', schema: 'restaurant', clean: false, spec: '@typeser/restaurant@latest'},
    };
    assert.doesNotThrow(() => assertMatchingExistingPlan(samplePlan, {}, tmp));
    assert.doesNotThrow(() => assertMatchingExistingPlan(samplePlan, {template: {name: '@typeser/restaurant', version: 'latest'}}, tmp));
    assert.doesNotThrow(() => assertMatchingExistingPlan(samplePlan, {template: {name: '@typeser/restaurant', version: '0.0.2'}}, tmp));
    assert.throws(() => assertMatchingExistingPlan(samplePlan, {template: {name: '@typeser/restaurant', version: 'latest'}, clean: true}, tmp), /sample mode.*new directory/i);
    assert.throws(() => assertMatchingExistingPlan(samplePlan, {template: {name: '@other/restaurant', version: 'latest'}}, tmp), /does not match --template=@other\/restaurant@latest/i);
    assert.throws(() => assertMatchingExistingPlan(samplePlan, {template: {name: '@typeser/restaurant', version: '0.0.1'}}, tmp), /does not match --template=@typeser\/restaurant@0\.0\.1/i);
    assert.throws(() => assertMatchingExistingPlan(samplePlan, {'template-archive': archiveA}, tmp), /does not match --template-archive/i);

    const cleanArchivePlan = {
        format: 1, mode: 'new', ready: true, withDemo: false, clean: true,
        template: {name: '@typeser/restaurant', version: '0.0.2', schema: 'restaurant', clean: true, cleanSource: 'flag', archive: realpathSync(archiveA)},
    };
    assert.doesNotThrow(() => assertMatchingExistingPlan(cleanArchivePlan, {}, tmp));
    assert.doesNotThrow(() => assertMatchingExistingPlan(cleanArchivePlan, {'template-archive': archiveA, clean: true}, tmp));
    assert.throws(() => assertMatchingExistingPlan(cleanArchivePlan, {'template-archive': archiveA}, tmp), /clean mode.*new directory/i);
    assert.throws(() => assertMatchingExistingPlan(cleanArchivePlan, {'template-archive': archiveB, clean: true}, tmp), /does not match --template-archive/i);
    assert.throws(() => assertMatchingExistingPlan(cleanArchivePlan, {template: {name: '@typeser/restaurant', version: 'latest'}, clean: true}, tmp), /does not match --template/i);

    // SYN-V06: interactive clean choice allows rerunning the exact same command (without --clean),
    // while still rejecting a different template or archive and still blocking sample -> --clean.
    const interactiveCleanPlan = {
        format: 1, mode: 'new', ready: false, withDemo: false, clean: true,
        template: {name: '@typeser/restaurant', version: '0.0.2', schema: 'restaurant', clean: true, cleanSource: 'prompt', spec: '@typeser/restaurant@latest'},
    };
    assert.doesNotThrow(() => assertMatchingExistingPlan(interactiveCleanPlan, {}, tmp));
    assert.doesNotThrow(() => assertMatchingExistingPlan(interactiveCleanPlan, {template: {name: '@typeser/restaurant', version: 'latest'}}, tmp));
    assert.doesNotThrow(() => assertMatchingExistingPlan(interactiveCleanPlan, {template: {name: '@typeser/restaurant', version: 'latest'}, clean: true}, tmp));
    assert.throws(() => assertMatchingExistingPlan(interactiveCleanPlan, {template: {name: '@other/restaurant', version: 'latest'}}, tmp), /does not match --template=@other\/restaurant@latest/i);

    const interactiveSamplePlan = {
        format: 1, mode: 'new', ready: false, withDemo: false, clean: false,
        template: {name: '@typeser/restaurant', version: '0.0.2', schema: 'restaurant', clean: false, cleanSource: 'prompt', spec: '@typeser/restaurant@latest'},
    };
    assert.doesNotThrow(() => assertMatchingExistingPlan(interactiveSamplePlan, {template: {name: '@typeser/restaurant', version: 'latest'}}, tmp));
    assert.throws(() => assertMatchingExistingPlan(interactiveSamplePlan, {template: {name: '@typeser/restaurant', version: 'latest'}, clean: true}, tmp), /sample mode.*new directory/i);

    // Unfinished CLI project with interactive clean choice passes plan check and reaches finishSetup (not blocked as mismatch).
    const interactiveDir = path.join(tmp, 'interactive-clean');
    mkdirSync(path.join(interactiveDir, '.local'), {recursive: true});
    writeFileSync(path.join(interactiveDir, '.local/create-typeser.json'), JSON.stringify(interactiveCleanPlan, null, 2));
    const resumeInteractive = spawnSync(process.execPath, [wizardBin, interactiveDir, '--template=@typeser/restaurant'], {encoding: 'utf8', windowsHide: true});
    assert.equal(resumeInteractive.status, 1);
    assert.match(resumeInteractive.stderr, /not an initialized TypeSer application/i);
    assert.doesNotMatch(resumeInteractive.stderr, /does not match/i);

    // End-to-end CLI check on an unfinished project (must stop before password/finishSetup and keep initializer intact).
    const unfinishedDir = path.join(tmp, 'unfinished-cafe');
    mkdirSync(path.join(unfinishedDir, '.local'), {recursive: true});
    mkdirSync(path.join(unfinishedDir, 'solutions/my_cafe/triggers'), {recursive: true});
    const initFile = path.join(unfinishedDir, 'solutions/my_cafe/triggers/init.sql');
    writeFileSync(initFile, '-- original sample initializer\n');
    writeFileSync(path.join(unfinishedDir, '.local/create-typeser.json'), JSON.stringify(samplePlan, null, 2));
    const failClean = spawnSync(process.execPath, [wizardBin, unfinishedDir, '--template=@typeser/restaurant', '--clean'], {encoding: 'utf8', windowsHide: true});
    assert.equal(failClean.status, 1);
    assert.match(failClean.stderr, /sample mode/i);
    assert.match(failClean.stderr, /new directory/i);
    assert.equal(readFileSync(initFile, 'utf8'), '-- original sample initializer\n');

    // End-to-end CLI check on a ready project: matching flags and no flags succeed; mismatched --clean fails.
    const readyDir = path.join(tmp, 'ready-cafe');
    mkdirSync(path.join(readyDir, '.local'), {recursive: true});
    mkdirSync(path.join(readyDir, 'node_modules/typeser/bin'), {recursive: true});
    writeFileSync(path.join(readyDir, 'node_modules/typeser/bin/typeser.mjs'), '');
    writeFileSync(path.join(readyDir, '.local/create-typeser.json'), JSON.stringify({...samplePlan, ready: true}, null, 2));
    const okResume = spawnSync(process.execPath, [wizardBin, readyDir], {encoding: 'utf8', windowsHide: true});
    assert.equal(okResume.status, 0, okResume.stderr);
    const okSame = spawnSync(process.execPath, [wizardBin, readyDir, '--template=@typeser/restaurant'], {encoding: 'utf8', windowsHide: true});
    assert.equal(okSame.status, 0, okSame.stderr);
    const failReadyClean = spawnSync(process.execPath, [wizardBin, readyDir, '--template=@typeser/restaurant', '--clean'], {encoding: 'utf8', windowsHide: true});
    assert.equal(failReadyClean.status, 1);
    assert.match(failReadyClean.stderr, /sample mode/i);
});

test('SYN-R08 & SYN-R09: extra template sites avoid Warehouse/busy ports and primaryApplication matches build script', async t => {
    const tmp = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-r08-r09-'));
    t.after(() => rmSync(tmp, {recursive: true, force: true}));
    const rootDir = path.resolve(import.meta.dirname, '../../..');

    function buildTemplate(label, {extraSite = false, primaryApplication = 'restaurant.app'} = {}) {
        const pkgDir = path.join(tmp, label, 'package');
        const write = (rel, data = '') => {
            const file = path.join(pkgDir, rel);
            mkdirSync(path.dirname(file), {recursive: true});
            writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
        };
        const reg = makeRegistry(rootDir, {base: 18000, schema: 'restaurant', name: 'Restaurant', database: 'restaurant', withDemo: false});
        reg.schemas.restaurant.sourcePath = '.';
        reg.applications['restaurant.dba'].sourcePath = 'dba';
        reg.applications['restaurant.dba'].assets.publicDir = 'dba/public';
        reg.applications['restaurant.auth'].sourcePath = 'node_modules/typeser/src/auth';
        reg.applications['restaurant.auth'].assets.publicDir = 'node_modules/typeser/src/auth/public';
        if (primaryApplication !== 'restaurant.app') {
            const appEntry = reg.applications['restaurant.app'];
            delete reg.applications['restaurant.app'];
            reg.applications[primaryApplication] = {...appEntry, sourcePath: 'app', assets: {...appEntry.assets, publicDir: 'app/public'}};
            reg.schemas.restaurant.primaryApplication = primaryApplication;
        } else {
            reg.applications['restaurant.app'].sourcePath = 'app';
            reg.applications['restaurant.app'].assets.publicDir = 'app/public';
        }
        if (extraSite) {
            reg.applications['restaurant.kiosk'] = {
                ...reg.applications[primaryApplication],
                name: 'Restaurant Kiosk',
                siteId: 3,
                requestMode: 'www',
                sourcePath: 'kiosk',
                assets: {publicDir: 'kiosk/public', shared: null},
                targets: {dev: {entryPointId: 18050, origin: null, profiles: ['dev']}},
            };
            write('kiosk/index.html', '<!doctype html>\n');
        }
        write('package.json', {
            name: '@typeser/restaurant', version: '0.0.2', license: 'MIT',
            peerDependencies: {typeser: '2.0.13'},
        });
        write('typeser-apps.json', reg);
        write('md.tsx', 'export {};\n');
        write('md-forms.tsx', 'export const forms = [];\n');
        write('app/index.html', '<!doctype html>\n');
        write('dba/index.html', '<!doctype html>\n');
        const tgz = path.join(tmp, label + '.tgz');
        execFileSync('tar', ['-czf', tgz, '-C', path.join(tmp, label), 'package'], {windowsHide: true});
        return inspectTemplateArchive(tgz, '2.0.13');
    }

    // SYN-R08: 4th site with Warehouse (withDemo=true) and without Warehouse (withDemo=false), including a busy port.
    const tpl4 = buildTemplate('four-sites', {extraSite: true});
    assert.equal(templateExtraSiteCount(tpl4), 1);
    assert.ok(assignedOffsets(false, 1).includes(50));
    assert.ok(assignedOffsets(true, 1).includes(110));

    const planWithDemo = {base: 19500, port: 19540, schema: 'my_cafe', name: 'my-cafe', database: 'my_cafe', withDemo: true};
    const regWithDemo = makeRegistry(rootDir, planWithDemo, tpl4);
    assert.equal(regWithDemo.applications['demo_typeser.dba'].targets.dev.entryPointId, 19550);
    assert.equal(regWithDemo.applications['my_cafe.kiosk'].targets.dev.entryPointId, 19610);
    assert.ok(validateRegistry(regWithDemo, undefined, false));
    assert.doesNotThrow(() => assertValidGeneratedRegistry(null, regWithDemo, planWithDemo));

    // SYN-V08: deterministic exact-port test using injected isFree (never depends on host port availability).
    const allocatedExact = await allocateTemplateExtraPorts(rootDir, planWithDemo, tpl4, port => Promise.resolve(port !== 19610));
    assert.deepEqual(allocatedExact, [19620]);
    const regWithExact = makeRegistry(rootDir, planWithDemo, tpl4, {extraPorts: allocatedExact});
    assert.equal(regWithExact.applications['my_cafe.kiosk'].targets.dev.entryPointId, 19620);
    assert.ok(validateRegistry(regWithExact, undefined, false));

    // Integration test with a real TCP listener: block the first actually free candidate and verify
    // allocateTemplateExtraPorts picks another non-conflicting valid port regardless of other busy host ports.
    const [firstFree] = await allocateTemplateExtraPorts(rootDir, planWithDemo, tpl4);
    const blocker = createServer();
    await new Promise((resolve, reject) => blocker.once('error', reject).listen(firstFree, '127.0.0.1', resolve));
    t.after(() => blocker.close());
    const allocatedWithBusy = await allocateTemplateExtraPorts(rootDir, planWithDemo, tpl4);
    assert.notEqual(allocatedWithBusy[0], firstFree);
    assert.ok(allocatedWithBusy[0] >= 19610);
    const regWithBusy = makeRegistry(rootDir, planWithDemo, tpl4, {extraPorts: allocatedWithBusy});
    assert.equal(regWithBusy.applications['my_cafe.kiosk'].targets.dev.entryPointId, allocatedWithBusy[0]);
    assert.ok(validateRegistry(regWithBusy, undefined, false));
    assert.doesNotThrow(() => assertValidGeneratedRegistry(null, regWithBusy, planWithDemo));

    // Without Warehouse, and with DB port colliding at 19550 -> kiosk skips to 19560.
    const planNoDemoBusyDb = {base: 19500, port: 19550, schema: 'my_cafe', name: 'my-cafe', database: 'my_cafe', withDemo: false};
    const regNoDemo = makeRegistry(rootDir, planNoDemoBusyDb, tpl4);
    assert.equal(regNoDemo.applications['my_cafe.kiosk'].targets.dev.entryPointId, 19560);
    assert.ok(validateRegistry(regNoDemo, undefined, false));
    assert.doesNotThrow(() => assertValidGeneratedRegistry(null, regNoDemo, planNoDemoBusyDb));

    // SYN-R09: primaryApplication = restaurant.app, restaurant.checkout, and bare checkout all match build script & registry.
    for (const [primary, expectedKey] of [
        ['restaurant.app', 'my_cafe.app'],
        ['restaurant.checkout', 'my_cafe.checkout'],
        ['checkout', 'my_cafe.checkout'],
    ]) {
        const tpl = buildTemplate('primary-' + primary.replace('.', '-'), {primaryApplication: primary});
        const buildKey = templatePrimaryApplicationKey(tpl, 'my_cafe');
        const reg = makeRegistry(rootDir, {base: 19500, port: 19540, schema: 'my_cafe', name: 'my-cafe', database: 'my_cafe', withDemo: false}, tpl);
        assert.equal(buildKey, expectedKey);
        assert.ok(reg.applications[buildKey], `Expected ${buildKey} in generated registry`);
        assert.equal(reg.schemas.my_cafe.primaryApplication ?? 'my_cafe.app', buildKey);
        assert.ok(reg.applications[buildKey].actions.includes('start'));
        assert.ok(validateRegistry(reg, undefined, false));
    }
});

test('real closed-stdin CLI resolves package tags once and stops before any installation on conflicts', t => {
    const {root, write} = project(t);
    const checkout = path.resolve(import.meta.dirname, '../../..');
    const cli = path.join(checkout, 'packages/create-typeser/bin/create-typeser.mjs');
    const blank = path.join(checkout, 'solutions.demo/empty_template');
    const fixture = (schema, options) => configurationFixture(root, blank, checkout, '2.0.13', schema, options);
    const first = fixture('restaurant', {legacy: true});
    const second = fixture('other', {change: (_, r) => {
        r.applications['restaurant.app'] = r.applications['other.app'];
        r.schemas.other.primaryApplication = 'restaurant.app';
        delete r.applications['other.app'];
    }});
    const duplicate = fixture('restaurant', {change: m => { m.name = 'conflicting'; }});
    const incompatible = fixture('incompatible', {change: m => { m.peerDependencies.typeser = '2.0.12'; }});
    const missing = fixture('missing', {change: m => { m.typeserTemplate.initializer = 'missing.sql'; }});
    const unsupported = fixture('range', {change: m => { m.peerDependencies.typeser = '>=2 <invalid'; }});
    const stock = fixture('stock', {legacy: true, change: m => { m.peerDependencies.typeser = '>=2 <4'; }});
    const future = fixture('future', {legacy: true, change: m => { m.peerDependencies.typeser = '>=3 <4'; }});
    const masks = ['2.x.1', '2.*.13', 'x.x.0', '2.x', '2.x.x', '2.0.*', '>=2 <4'].map((range, i) =>
        fixture('mask' + i, {change: m => { m.peerDependencies.typeser = range; }}));
    const risk = fixture('risk', {change: m => { m.peerDependencies.typeser = '* || >=2.1.0-rc.1'; }});
    const compatible = fixture('compatible', {change: m => { m.peerDependencies.typeser = '2.x || >=2.1.0-rc.1'; }});
    const versions = Object.fromEntries([first, second, duplicate, incompatible, missing, unsupported, stock, future, risk, compatible, ...masks]
        .map(p => [p.manifest.name, p.file]));
    cpSync(blank, path.join(root, 'package/solutions.demo/empty_template'), {recursive: true});
    write('package/src/auth/index.html');
    write('package/src/maven/application-pom.xml', readFileSync(path.join(checkout, 'src/maven/application-pom.xml'), 'utf8'));
    write('package/packages.mjs', 'export * from ' + JSON.stringify(new URL('../../tooling/configuration-packages.ts', import.meta.url).href) + ';\n');
    write('package/common-resources/typeser-demo-apps.json', readFileSync(path.join(checkout, 'common-resources/typeser-demo-apps.json'), 'utf8'));
    const platform = version => {
        write('package/package.json', {name: 'typeser', version, bin: {typeser: './bin/typeser.mjs'},
            exports: {'./local-runtime': './runtime.mjs', './configuration-packages': './packages.mjs'}});
        const file = path.join(root, 'platform-' + version + '.tgz');
        execFileSync('tar', ['-czf', file, '-C', root, 'package'], {windowsHide: true});
        return file;
    };
    const prerelease = platform('2.1.0-rc.2');
    const tgz = platform('2.0.13');
    const marker = path.join(root, 'calls');
    write('npm.cjs', [
        "const fs = require('node:fs'), path = require('node:path');",
        "const [cmd, spec] = process.argv.slice(2);",
        "fs.appendFileSync(" + JSON.stringify(marker) + ", cmd + ' ' + spec + '\\n');",
        "const files = " + JSON.stringify(versions) + ";",
        "if (cmd === 'pack') {",
        "  fs.copyFileSync(files[spec.slice(0, spec.lastIndexOf('@'))],path.join(process.argv[7],'archive.tgz'));",
        "  console.log(JSON.stringify([{filename:'archive.tgz'}]));",
        "} else {",
        "  const deps = require(path.resolve('package.json')).dependencies;",
        "  fs.appendFileSync(" + JSON.stringify(marker) + ", JSON.stringify(deps) + '\\n');",
        "  for (const flag of ['--strict-peer-deps', '--no-legacy-peer-deps', '--package-lock'])",
        "    require('node:assert/strict').ok(process.argv.includes(flag), flag);",
        "  console.log(process.env.CONTROL); console.error(process.env.CONTROL);",
        "  const unpack = (file, name) => {",
        "    const dir = path.join('node_modules', name);",
        "    fs.mkdirSync(dir, {recursive:true});",
        "    require('node:child_process').execFileSync('tar', ['-xzf', file, '-C', dir, '--strip-components=1']);",
        "  };",
        "  unpack(deps.typeser.slice(5), 'typeser');",
        "  for (const name of Object.keys(deps)) if (Object.hasOwn(files, name)) unpack(files[name], name);",
        // Simulate a version change only for the existing negative installation check.
        "  const restaurant = '@typeser-example/restaurant-package';",
        "  if (deps[restaurant]) fs.writeFileSync('node_modules/' + restaurant + '/package.json', JSON.stringify({name:restaurant,version:'1.0.2'}));",
        "}",
    ].join('\n'));
    const target = path.join(root, 'restaurant');
    const control = 'synthetic-' + Date.now();
    const tools = path.join(root, 'tool-calls');
    write('probe.cjs', [
        "const cp = require('node:child_process');",
        "for (const key of ['execFileSync','spawnSync','spawn']) {",
        "  const real = cp[key];",
        "  cp[key] = (program, args, ...rest) => {",
        "    const name = require('node:path').basename(program).toLowerCase().replace(/\\.exe$/, '');",
        "    if (['java','javac','initdb','pg_ctl','postgres','psql'].includes(name) || args?.includes('save-to-pg')) {",
        "      require('node:fs').appendFileSync(" + JSON.stringify(tools) + ", name + '\\n');",
        "      throw new Error('Missing tool');",
        "    }",
        "    return real(program, args, ...rest);",
        "  };",
        "}",
        "require('node:module').syncBuiltinESMExports();",
    ].join('\n'));
    const env = {...process.env, npm_execpath: path.join(root, 'npm.cjs'), CONTROL: control, TMPDIR: root, TMP: root, TEMP: root,
        NODE_OPTIONS: '--import=' + pathToFileURL(path.join(root, 'probe.cjs')).href};
    const run = (args, expected = 1, archive = tgz) => {
        const r = spawnSync(process.execPath, [cli, target, '--platform', archive, '--json', ...args],
            {cwd: root, input: '', encoding: 'utf8', windowsHide: true, timeout: 15000, env});
        assert.equal(r.status, expected, r.stderr + r.stdout);
        assert.ok(!(r.stdout + r.stderr).includes(control));
        assert.equal(r.stderr, '');
        const result = JSON.parse(r.stdout);
        const created = !expected && !args.includes('--dry-run');
        assert.equal(result.status, expected ? 'failed' : created ? 'sources-ready' : 'planned');
        assert.equal(existsSync(target), created);
        assert.deepEqual(readdirSync(root).filter(name => /^(typeser-manifest-|\.typeser-create-)/.test(name)), []);
        return result;
    };
    const pkg = '--with=' + first.manifest.name;
    const calls = () => readFileSync(marker, 'utf8').trimEnd().split('\n');
    for (const flags of [['--with=' + risk.manifest.name + '@latest'], ['--template-archive', risk.file]]) {
        for (const mode of [['--dry-run'], []]) {
            const result = run(['--sources-only', ...mode, ...flags], 1, prerelease);
            assert.equal(result.error.code, 'CREATE_RESOLVE');
            assert.match(result.error.reason, /requires typeser \* \|\| >=2\.1\.0-rc\.1.*uses typeser 2\.1\.0-rc\.2/);
        }
    }
    assert.equal(calls().filter(line => line.startsWith('install')).length, 0);
    assert.ok(!existsSync(tools));
    const compatibleArgs = ['--sources-only', '--with=' + compatible.manifest.name + '@latest'];
    const allowed = run([...compatibleArgs, '--dry-run'], 0, prerelease);
    assert.equal(allowed.packages.platform.version, '2.1.0-rc.2');
    assert.equal(allowed.packages.with[0].schema, 'compatible');
    for (const [index, mask] of masks.entries()) {
        for (const flags of [['--with=' + mask.manifest.name], ['--template-archive', mask.file]]) {
            if (index < 3) {
                for (const mode of ['--dry-run', '--sources-only']) {
                    const result = run([mode, ...flags]);
                    assert.equal(result.error.code, 'CREATE_RESOLVE');
                    assert.match(result.error.reason, /Cannot verify/);
                }
            } else assert.equal(run(['--dry-run', '--sources-only', ...flags], 0).status, 'planned');
        }
    }
    for (const [args, pattern] of [
        [[pkg, '--schema=restaurant'], /restaurant_app/],
        [['--schema=node_modules'], /reserved dependency directory.*node_modules_app/],
        [[pkg, '--with=conflicting'], /schema restaurant.*conflicting/],
        [[pkg, '--with=' + second.manifest.name], /application restaurant.app.*other-package/],
        [['--with=' + incompatible.manifest.name], /requires typeser 2.0.12/],
        [['--with=' + future.manifest.name + '@1.0.0'], /requires typeser >=3 <4.*2\.0\.13/],
        [['--template=' + unsupported.manifest.name], /Cannot verify/],
        [['--template=' + missing.manifest.name], /missing.sql/],
        [['--template=' + first.manifest.name, '--clean'], /does not provide/],
        [['--sources-only', '--db-mode=new'], /Cannot combine/],
        [['--unknown'], /Unknown option/],
    ]) {
        assert.match(run(['--dry-run', ...args]).error.reason, pattern);
        assert.match(run(['--db-mode=new', ...args]).error.reason, pattern);
    }
    assert.match(run([]).error.reason, /--db-mode=new/);
    const supported = run(['--with=' + stock.manifest.name + '@1.0.0', '--dry-run', '--sources-only'], 0);
    assert.equal(supported.packages.with[0].schema, 'stock');
    const preview = run([pkg, '--dry-run', '--sources-only'], 0);
    assert.equal(preview.project.schema, 'restaurant_app');
    assert.equal(preview.packages.with[0].version, '1.0.0');
    assert.equal(preview.project.configurations.restaurant, 'node_modules/' + first.manifest.name);
    const dialog = spawnSync(process.execPath, [cli, target, '--platform', tgz, pkg, '--schema=restaurant'],
        {cwd: root, env, input: '', encoding: 'utf8', windowsHide: true, timeout: 15000});
    assert.equal(dialog.status, 1);
    assert.match(dialog.stderr, /restaurant_app/);
    assert.doesNotMatch(dialog.stderr, /password|database mode|JDK/i);
    assert.ok(!existsSync(tools));
    assert.equal(run(['--db-mode=new']).error.step, 'tools');
    assert.match(run(['--db-mode=new']).error.reason, /Missing JDK/);
    assert.equal(calls().filter(line => line.startsWith('install')).length, 0);
    const count = calls().length;
    assert.match(run([pkg, '--sources-only']).error.reason, /differs from the plan/);
    assert.deepEqual(calls().slice(count, -1), ['pack ' + first.manifest.name + '@latest', 'install --include=dev']);
    assert.equal(JSON.parse(calls().at(-1))[first.manifest.name], '1.0.0');
    const beforeControl = calls().length;
    const created = run(compatibleArgs, 0, prerelease);
    assert.deepEqual(created.packages, allowed.packages);
    assert.deepEqual(calls().slice(beforeControl, -1), ['pack ' + compatible.manifest.name + '@latest', 'install --include=dev']);
    assert.equal(JSON.parse(calls().at(-1))[compatible.manifest.name], '1.0.0');
    const installed = name => JSON.parse(readFileSync(path.join(target, 'node_modules', name, 'package.json'), 'utf8'));
    assert.equal(installed('typeser').version, '2.1.0-rc.2');
    assert.equal(installed(compatible.manifest.name).peerDependencies.typeser, '2.x || >=2.1.0-rc.1');
});
