import assert from 'node:assert/strict';
import {copyFileSync, cpSync, readFileSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';
import {readRegistry, validateRegistry, resolveApplication, assertDeploymentTarget} from '../../tooling/app-registry.ts';
import {AppCatalog} from '../../tooling/app-catalog.ts';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {readStartupScope} from '../../tooling/startup-selection.ts';
import {configurationPublicationTargets} from '../../tooling/app-publication-targets.ts';

function fixtureRegistry(registry) {
    // Entirely synthetic topology, independent of the product registry's configurations.
    registry = {version: 1, environments: {}, schemas: {
        fixture_local: {name: 'Local topology fixture', sourcePath: 'src/test/fixtures/topology/local', localNumber: 1,
            targets: {dev: {authOrigin: 'http://localhost:15111'}}},
    }, assets: {}, applications: {}};
    for (const [key, mode, offset, site] of [['dba','dba',0,1],['auth','auth',10,1],['test','corp',20,2],['site2','corp',30,3]]) {
        registry.applications[`fixture_local.${key}`] = {
            name: 'Local topology fixture', schema: 'fixture_local', sourcePath: `src/test/fixtures/topology/local/${key}`, siteId: site,
            requestMode: mode, authoring: {start: true, publish: false}, actions: mode === 'dba' ? ['start'] : ['start','publish'],
            groups: [], prepare: [], assets: {publicDir: `src/test/fixtures/topology/local/${key}`, shared: null},
            targets: {dev: {entryPointId: 15100 + offset, origin: null, profiles: ['dev']}},
        };
    }
    registry.environments = {
        dev: {database: 'fixture_dev', authoringProfile: 'dev', authoringPort: 5002, runtimeProfile: null, runtimePort: null, rootOrigin: null},
        prod: {database: 'fixture_prod', authoringProfile: 'local_prod', authoringPort: 5012, runtimeProfile: 'prod', runtimePort: 5010, rootOrigin: null},
        qa: {database: 'fixture_qa', authoringProfile: 'local_qa', authoringPort: 5022, runtimeProfile: 'qa', runtimePort: 5020, rootOrigin: null},
    };
    for (const [schema, number] of [['fixture_a',2],['fixture_b',3]]) {
        registry.schemas[schema] = {name: 'Synthetic topology fixture', sourcePath: `src/fixture/${schema}`, localNumber: number,
            targets: Object.fromEntries(['dev','prod','qa'].map(env => [env,{authOrigin: null}]))};
        const definitions = schema === 'fixture_a' ? [['dba','dba',0,1],['api','corp',10,2],['public','www',20,1],['auth','auth',90,1]]
            : [['dba','dba',0,1],['operations','corp',10,2],['driver','corp',20,3],['admin','corp',30,4],['assets','www',70,5],['auth','auth',90,1]];
        for (const [key, mode, offset, site] of definitions) registry.applications[`${schema}.${key}`] = {
            name: 'Synthetic topology fixture', schema, sourcePath: `src/fixture/${schema}/${key}`, siteId: site, requestMode: mode,
            authoring: {start: true, publish: false}, actions: mode === 'dba' ? ['start'] : ['start','publish'], groups: [], prepare: [],
            assets: {publicDir: `src/fixture/${schema}/${key}`, shared: schema === 'fixture_b' && key !== 'assets' ? 'fixture' : null},
            targets: Object.fromEntries([['dev',5000],['prod',4000],['qa',6000]].map(([env,base]) => [env,{
                entryPointId: base + (schema === 'fixture_a' ? 400 : 200) + offset,
                origin: mode === 'dba' || env === 'dev' ? null : `https://${env === 'prod' ? '' : 'qa-'}${key === 'public' ? 'www' : key}.${schema.replaceAll('_', '-')}.example.test`,
                profiles: env === 'dev' ? ['dev'] : mode === 'dba' ? [`local_${env}`] : [`local_${env}`,env],
            }]))};
    }
    registry.assets.fixture = {application:'fixture_b.assets',access:{dev:'bundle',prod:'origin',qa:'origin'}};
    registry.applications['fixture_local.auth'].authoring.publish = true;
    return registry;
}

function checkAllSites(root, paths, catalog) {
    paths.mkdir('scripts');
    paths.mkdir('src');
    copyFileSync(path.join(root, 'scripts/typeser.mjs'), paths.file('scripts/typeser.mjs'));
    cpSync(path.join(root, 'src/tooling'), paths.file('src/tooling'), {recursive: true});
    // The CLI imports the model checker, which shares the configurator's source parser.
    const parser = 'src/platform/configurator/source-authoring.ts';
    paths.mkdir('src/platform/configurator');
    copyFileSync(path.join(root, parser), paths.file(parser));
    const env = {...process.env};
    delete env.TYPESER_APPS_FILE;
    const start = (...args) => spawnSync(process.execPath, ['scripts/typeser.mjs', ...args], {cwd: paths.root, encoding: 'utf8', env});
    const plans = start('start', 'dev', '--all', '--dry-run');
    assert.equal(plans.status, 0, plans.stderr);
    const included = catalog.sources.flatMap(({file, registry}) => Object.entries(registry.applications)
        .filter(([, app]) => app.targets.dev && app.actions.includes('start')).map(([key]) => [key, file]));
    assert.deepEqual(JSON.parse(plans.stdout).map(app => [app.application, app.registry]), included);

    const solution = catalog.solution('example');
    const selected = start('--solution', 'example', 'start', 'dev', '--all', '--dry-run');
    assert.equal(selected.status, 0, selected.stderr);
    assert.deepEqual(JSON.parse(selected.stdout).map(app => app.application), included.filter(([, file]) => file === solution.file).map(([key]) => key));
    const missing = start('--solution', 'example', 'start', 'dev', '--all');
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /secrets\/dev-secrets\.json/);

    const changed = structuredClone(solution.registry);
    changed.applications['fixture_a.api'].actions = ['publish'];
    changed.applications['fixture_a.public'].groups.push('empty_template');
    writeFileSync(paths.file(solution.file), JSON.stringify(changed));
    const group = start('start', 'dev', '--group', 'empty_template', '--dry-run');
    assert.equal(group.status, 0, group.stderr);
    const groupPlan = JSON.parse(group.stdout);
    assert(groupPlan.some(app => app.application === 'empty_template.app'));
    assert(groupPlan.some(app => app.application === 'fixture_a.public'));
    assert.deepEqual([...new Set(groupPlan.map(app => app.deployOrigin))], ['http://localhost:15002']);
    const publishOnly = start('start', 'dev', '--all', '--dry-run');
    assert.equal(publishOnly.status, 0, publishOnly.stderr);
    assert.equal(JSON.parse(publishOnly.stdout).some(app => app.application === 'fixture_a.api'), false);

    const other = catalog.sources[0].registry.applications['empty_template.dba'];
    changed.applications['fixture_a.public'].targets.dev.entryPointId = other.targets.dev.entryPointId;
    writeFileSync(paths.file(solution.file), JSON.stringify(changed));
    const conflict = start('start', 'dev', '--all', '--dry-run');
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /Port \d+ conflicts: empty_template\.dba\/dev \/ fixture_a\.public\/dev/);
    writeFileSync(paths.file(solution.file), JSON.stringify(solution.registry));
}

function check() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const localRegistry = readRegistry(path.join(root, 'common-resources/typeser-demo-apps.json'));
    const registry = fixtureRegistry(localRegistry);
    const fixtureFile = path.join(root, '.local/registry-check/typeser-demo-apps.json');
    mkdirSync(path.dirname(fixtureFile), {recursive:true});
    writeFileSync(fixtureFile, JSON.stringify(registry));
    const sandbox=mkdtempSync(path.join(path.dirname(fixtureFile),'catalog-'));
    writeFileSync(path.join(sandbox,'pom.xml'),'<project/>');
    mkdirSync(path.join(sandbox, 'common-resources'));
    writeFileSync(path.join(sandbox,'common-resources/typeser-demo-apps.json'),JSON.stringify(localRegistry));
    const paths=new LauncherPaths(sandbox),publicOnly=new AppCatalog(paths);
    assert.deepEqual([...publicOnly.configurations.keys()],Object.keys(localRegistry.schemas));
    const attached = structuredClone(registry);
    attached.environments.dev = localRegistry.environments.dev;
    for (const schema of Object.values(attached.schemas)) schema.localNumber += 3;
    const index = 'common-resources/typeser-apps.json';
    paths.writeNew(index, attached);
    assert.equal(new AppCatalog(paths).configurations.get('fixture_a').file, index);
    const file='solutions/example/typeser-apps.json';
    paths.mkdir('solutions/example');paths.writeNew(file,attached);
    writeFileSync(paths.file(index),JSON.stringify({include:[file]}));
    const catalog=new AppCatalog(paths);
    assert.equal(catalog.solution('example').file,file);
    const consumer = structuredClone(localRegistry);
    consumer.schemas.empty_template.targets.dev.authOrigin = 'http://localhost:5491';
    consumer.applications['empty_template.app'].assets.shared = 'fixture';
    writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(consumer));
    const linked = new AppCatalog(paths);
    const publicSource = linked.sourceFor('common-resources/typeser-demo-apps.json');
    assert.equal(linked.resolve(publicSource,'dev','empty_template.app').assetsOrigin,'http://localhost:5272');
    assert.throws(() => linked.resolve(publicSource,'dev','fixture_a.public'),/not present/);
    assert.equal(publicSource.registry.schemas.fixture_a, undefined);
    assert.throws(() => validateRegistry(consumer),/declared auth application/);
    consumer.applications['empty_template.app'].assets.shared = 'absent';
    writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(consumer));
    assert.throws(() => new AppCatalog(paths),/Invalid assets binding/);
    writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(localRegistry));
    const shared = catalog.selected(['empty_template','fixture_a']).registry;
    assert.equal(resolveApplication(shared,'dev','empty_template.app').deployOrigin,resolveApplication(shared,'dev','fixture_a.public').deployOrigin);
    assert.equal(shared.environments.dev.database,localRegistry.environments.dev.database);
    assert.equal(shared.environments.qa.database,registry.environments.qa.database);
    const scope=readStartupScope(paths,['empty_template','fixture_a']);
    assert(scope.applications.includes('empty_template.app') && scope.applications.includes('fixture_a.public'));
    const changed = structuredClone(attached);
    changed.applications['fixture_a.public'].name += ' changed';
    writeFileSync(paths.file(file), JSON.stringify(changed));
    assert.notEqual(readStartupScope(paths,['empty_template','fixture_a']).registrySha256,scope.registrySha256);
    for (const [key,value] of [['authoringPort',15402],['database','different_database']]) {
        const conflicting=structuredClone(attached); conflicting.environments.dev[key]=value;
        writeFileSync(paths.file(file), JSON.stringify(conflicting));
        assert.throws(()=>new AppCatalog(paths),/Conflicting environment dev/);
    }
    writeFileSync(paths.file(file), JSON.stringify(attached));
    checkAllSites(root, paths, catalog);
    writeFileSync(paths.file(index),JSON.stringify(localRegistry));
    assert.throws(()=>new AppCatalog(paths),/Duplicate identifier .*common-resources\/typeser-demo-apps\.json and common-resources\/typeser-apps\.json/);
    for(const bad of ['../other.json','solutions/.private-hidden/typeser-apps.json','solutions/missing/typeser-apps.json']){
        writeFileSync(paths.file(index),JSON.stringify({include:[bad]}));assert.throws(()=>new AppCatalog(paths));
    }
    const fixtureEnv = {...process.env, TYPESER_APPS_FILE: fixtureFile};
    for (const [environment, rootPort, showPort, assetOrigin] of [
        ['dev', 5002, 5420, 'http://localhost:5272'],
        ['prod', 5012, 4420, 'https://assets.fixture-b.example.test'],
        ['qa', 5022, 6420, 'https://qa-assets.fixture-b.example.test'],
    ]) {
        const app = resolveApplication(registry, environment, 'fixture_a.public');
        assert.equal(app.deployOrigin, `http://localhost:${rootPort}`);
        assert.equal(app.target.entryPointId, showPort);
        assert.equal(app.proxyOrigin, `http://localhost:${showPort + 1}`);
        assert.equal(app.bundleOrigin, `http://localhost:${showPort + 2}`);
        assert.equal(resolveApplication(registry, environment, 'fixture_b.admin').assetsOrigin, assetOrigin);
        assert.equal(resolveApplication(registry, environment, 'fixture_a.dba').bundleOrigin, null);
        const state = {environment, database: app.env.database, application: 'fixture_a.public', entry_point_id: showPort,
            schema: 'fixture_a', site_id: 1, request_mode: 'www', public_main: true};
        assert.doesNotThrow(() => assertDeploymentTarget(state, app));
        for (const key of Object.keys(state)) assert.throws(() => assertDeploymentTarget({...state, [key]: 'wrong'}, app), /target mismatch/);
    }
    function rejects(change, message) {
        const broken = structuredClone(registry);
        change(broken);
        assert.throws(() => validateRegistry(broken), message);
    }
    for (const input of [null, [], 'registry', 1]) assert.throws(() => validateRegistry(input), /registry: Expected an object/);
    rejects(value => value.extra = true, /registry.extra/);
    rejects(value => value.version = 2, /registry.version/);
    rejects(value => delete value.environments.dev.rootOrigin, /registry.environments.dev.rootOrigin/);
    rejects(value => value.environments.dev.extra = true, /registry.environments.dev.extra/);
    rejects(value => value.schemas.fixture_a.targets.dev.extra = true, /registry.schemas.fixture_a.targets.dev.extra/);
    rejects(value => value.environments['Invalid Key'] = value.environments.dev, /registry key/);
    for (const port of ['5002', 1023, 65536, 5002.5, NaN, Infinity, null]) {
        rejects(value => value.environments.dev.authoringPort = port, /registry.environments.dev.authoringPort/);
    }
    for (const origin of ['not a URL', 'ftp://example.com', 'https://example.com/', 'https://example.com/path',
        'https://user:password@example.com', 'https://example.com?q=1', 'https://example.com#fragment']) {
        rejects(value => value.environments.dev.rootOrigin = origin, /normalized HTTP\(S\) origin/);
    }
    for (const source of ['', '/absolute', 'C:/absolute', 'src\\file', 'src/../file', './src']) {
        rejects(value => value.schemas.fixture_a.sourcePath = source, /registry.schemas.fixture_a.sourcePath/);
    }
    for (const number of [9, 10, 99]) {
        const copy = structuredClone(registry);
        copy.schemas.fixture_a.localNumber = number;
        const validated = validateRegistry(copy);
        assert.equal(validated.schemas.fixture_a.localNumber, number);
        assert.equal(resolveApplication(validated, 'dev', 'fixture_a.public').target.entryPointId, 5420);
    }
    for (const number of [0, 10.5, 100, '10']) {
        rejects(value => value.schemas.fixture_a.localNumber = number, /registry.schemas.fixture_a.localNumber/);
    }
    rejects(value => value.schemas.fixture_a.localNumber = value.schemas.fixture_b.localNumber, /duplicate localNumber/);
    rejects(value => value.assets = [], /registry.assets/);
    rejects(value => value.applications['fixture_a.public'].name = '', /nonempty string/);
    rejects(value => value.applications['fixture_a.public'].siteId = 8, /siteId/);
    rejects(value => value.applications['fixture_a.public'].requestMode = 'invalid', /requestMode/);
    rejects(value => value.applications['fixture_a.public'].authoring.start = 'true', /authoring.start/);
    rejects(value => value.applications['fixture_a.public'].actions = ['delete'], /actions\[0\]/);
    rejects(value => value.applications['fixture_a.public'].groups = 'all', /groups/);
    rejects(value => value.applications['fixture_a.public'].prepare = ['invalid'], /prepare\[0\]/);
    rejects(value => delete value.applications['fixture_a.public'].assets.shared, /assets.shared/);
    rejects(value => value.applications['fixture_a.public'].targets.dev.profiles = [], /profiles/);
    rejects(value => value.applications['fixture_a.public'].targets.dev.entryPointId = 5421, /entryPointId/);
    assert.deepEqual(validateRegistry(registry), registry);
    rejects(value => value.environments.qa.authoringPort = 5012, /conflicts/);
    rejects(value => value.applications['fixture_a.public'].targets.qa.entryPointId = 4420, /conflicts/);
    rejects(value => value.environments.qa.authoringProfile = 'local_prod', /Duplicate Spring profile/);
    rejects(value => value.applications['fixture_a.public'].targets.qa.profiles = ['local_prod'], /invalid Spring profiles/);
    rejects(value => value.applications['fixture_a.dba'].targets.qa.profiles.push('qa'), /authoring-only/);
    rejects(value => value.applications['fixture_a.public'].sourcePath = '../outside', /repository-relative/);
    rejects(value => value.applications['fixture_b.assets'].targets.qa.origin = null, /no external origin/);
    rejects(value => value.schemas.fixture_a.targets = {dev: {authOrigin: null}}, /schema fixture_a is absent/);
    rejects(value => value.applications['fixture_a.api'].targets.qa.origin = value.applications['fixture_a.public'].targets.qa.origin, /duplicate origin/);
    rejects(value => value.schemas.fixture_a.targets.qa.authOrigin = 'https://unknown.example', /declared auth application/);
    assert.throws(() => validateRegistry({version: 1, environments: {}, schemas: {}, assets: {}, applications: {}}), /must declare/);
    assert.throws(() => resolveApplication(registry, 'qa', 'fixture_local.test'), /not present/);
    assert.equal(registry.applications['fixture_local.auth'].authoring.publish, true);
    assert.equal(registry.applications['fixture_a.auth'].authoring.publish, false);
    for (const environment of ['dev', 'qa', 'prod']) {
        const sites = configurationPublicationTargets(registry, environment, 'fixture_b');
        assert.ok(sites.includes('fixture_b.operations'));
        assert.ok(sites.includes('fixture_b.driver'));
        assert.ok(!sites.includes('fixture_b.assets') && !sites.includes('fixture_b.auth') && !sites.includes('fixture_b.dba'));
        assert.ok(sites.every(key => registry.applications[key].schema === 'fixture_b'));
        const dry = spawnSync(process.execPath, ['scripts/typeser.mjs', 'publish', environment, '--configuration', 'fixture_b', '--dry-run'], {cwd:root, encoding:'utf8', env:fixtureEnv});
        assert.equal(dry.status, 0, dry.stderr);
        assert.deepEqual(JSON.parse(dry.stdout).map(app => app.application), sites);
    }
    assert.throws(() => configurationPublicationTargets(registry, 'qa', 'unknown'), /Unknown configuration/);
    const scripts = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;
    let checked = 0;
    for (const [name, command] of Object.entries(scripts)) {
        if (!/^(?:start-|build-|check-apps$|check-source-layout$)/.test(name)) continue;
        assert.ok(command.startsWith('node scripts/typeser.mjs '), `${name} must use the common runner`);
        const args = command.slice('node scripts/typeser.mjs '.length).split(' ');
        if (args[0] === 'tool') continue;
        const result = spawnSync(process.execPath, ['scripts/typeser.mjs', ...args, '--dry-run'], {cwd: root, encoding: 'utf8',
            env: {...process.env, TYPESER_APPS_FILE: path.join(root, 'common-resources/typeser-demo-apps.json')}});
        assert.equal(result.status, 0, `${name}: ${result.stderr}`);
        checked++;
    }
    const refused = spawnSync(process.execPath, ['scripts/typeser.mjs', 'recreate', 'prod', 'fixture_a', '--dry-run'], {cwd: root, encoding: 'utf8', env:fixtureEnv});
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /Production reset is not supported/);
    const inspected = spawnSync(process.execPath, ['scripts/typeser.mjs', 'inspect', 'qa'], {cwd: root, encoding: 'utf8', env:fixtureEnv});
    assert.equal(inspected.status, 0, inspected.stderr);
    const entries = JSON.parse(inspected.stdout);
    assert.equal(entries.length, Object.values(registry.applications).filter(app => app.targets.qa).length);
    assert.ok(entries.some(app => app.application === 'fixture_b.assets'));
    assert.deepEqual(entries.find(app => app.application === 'fixture_a.dba').profiles, ['local_qa']);
    console.log(`Registry validation and deployment isolation passed; ${checked} package commands checked without execution.`);
}

check();
