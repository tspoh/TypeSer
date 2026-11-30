import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {appendFile, mkdtemp, readFile, rm, rmdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';

// Preloaded only in the CLI test child. Use the real registered template and generators,
// and record the API boundary instead of writing a configuration or contacting a database.
function installFixture() {
    const packaged = process.env.TEST_AUTHORING_TEMPLATE === '.';
    const paths = packaged ? null : new LauncherPaths(process.cwd());
    const prefix = packaged ? '' : 'solutions.demo/' + process.env.TEST_AUTHORING_TEMPLATE + '/';
    function owned(name) {
        assert.ok(typeof name === 'string' && !path.isAbsolute(name) && !name.split(/[/\\]/).includes('..'));
        const relative = path.posix.normalize(name);
        assert.ok(relative.startsWith(prefix));
        if (packaged) assert.match(relative, /^(md(?:-forms)?\.tsx$|(?:forms|triggers|sites)\/)/);
        return relative;
    }
    const cookie = 'R1_SESSION_cli_fixture=fixture';
    globalThis.fetch = async (url, options) => {
        const request = new URL(url);
        const route = request.pathname;
        assert.equal(request.origin, 'http://localhost:32101');
        assert.equal(options.method.toUpperCase(), 'POST');
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.get('Origin'), request.origin);
        const value = JSON.parse(options.body);
        const result = {ok: 1};
        const headers = new Headers();
        const record = {route};
        if (route === '/api/auth/init') {
            assert.deepEqual(value, {devUser: '1'});
            assert.equal(options.headers.has('Cookie'), false);
            headers.set('Set-Cookie', cookie + '; Path=/; HttpOnly');
            Object.assign(result, {configuration_schema: process.env.TEST_AUTHORING_SCHEMA, originMode: 1,
                email: '1@localhost', source_authoring_allowed: true, debug_auth_allowed: true});
        } else {
            assert.equal(options.headers.get('Cookie'), cookie);
            if (route.startsWith('/api/dev/')) assert.equal(options.headers.get('X-Deploy-Token'), process.env.TYPESER_DEPLOY_TOKEN);
            switch (route) {
                case '/api/dev/get-md':
                    Object.assign(result, {source_protocol: 2, content: await readFile(paths ? paths.file(owned(value.filePath)) : owned(value.filePath), 'utf8')});
                    break;
                case '/api/dev/save-files': {
                    const md = value.find(item => owned(item.filePath) === prefix + 'md.tsx');
                    if (md) {
                        assert.ok(md.wholeFile && md.expectedContent);
                        assert.match(md.replacement, /class configuration extends md_metadata/);
                    } else {
                        assert.ok(value.length && value.every(item => owned(item.filePath).startsWith(prefix + 'forms/') &&
                            item.wholeFile && item.expectedContent && item.replacement !== item.expectedContent));
                    }
                    for (const item of value) owned(item.filePath);
                    Object.assign(result, {save_id: 'test-save', written: value.length, created: 0, renamed: 0});
                    break;
                }
                case '/api/dev/complete-save-files': assert.deepEqual(value, {saveId: 'test-save'}); break;
                case '/api/dev/clear-site-forms':
                    assert.ok(value.siteNames.includes('app$'));
                    result.removed_files = 0;
                    break;
                case '/api/dev/recreate-from-md':
                    assert.ok(owned(value.targetFilePath).startsWith(prefix + 'sites/'));
                    record.file = value.targetFilePath;
                    break;
                case '/api/dba/conf-save':
                    assert.equal(options.headers.has('X-Deploy-Token'), false);
                    assert.equal(value.schema_name, 'cli_fixture');
                    assert.ok(value.types.length && value.configuration_saved.length && value.trigger_dispatch_sql);
                    if (packaged) assert.ok(JSON.stringify(value).includes('package_label$'), 'application field missing from publication');
                    Object.assign(result, {dynamic_views: [], publication_outcome: process.env.TEST_AUTHORING_OUTCOME});
                    if (value.dynamic_views.length) Object.assign(result, {publication_evidence_id: 'fixture-evidence', publication_run_id: 'fixture-run'});
                    if (process.env.TEST_AUTHORING_VIEWS === 'complete') {
                        const scalar = value.types.find(type => type.typ === 'md_string' &&
                            value.dynamic_query_value_roles.some(role => role.value_type_id === type.id && !role.is_array && role.field_typ === 'a'));
                        result.dynamic_views = value.dynamic_views.map(view => ({view_name: view.view_name, ref: view.ref, fields: [
                            {ordinal: 1, name: 'fixture_value$', type_oid: 25, type_id: scalar.id, is_array: false},
                        ]}));
                    }
                    break;
                case '/api/dba/first-start/source':
                    assert.equal(options.headers.get('X-Deploy-Token'), process.env.TYPESER_DEPLOY_TOKEN);
                    assert.deepEqual(value, {evidenceId: 'fixture-evidence', runId: 'fixture-run',
                        outcome: process.env.TEST_AUTHORING_VIEWS === 'complete' ? 'synchronized' : 'committed_ts_sync_failed'});
                    break;
                case '/api/auth/logout': break;
                default: throw new Error('Unexpected API ' + route);
            }
        }
        await appendFile(process.env.TEST_AUTHORING_CALLS, JSON.stringify(record) + '\n');
        return Response.json(result, {headers});
    };
}

async function main() {
    const paths = new LauncherPaths(process.cwd());
    const directory = await mkdtemp(path.join(paths.mkdir('.local/verification'), 'configuration-authoring-'));
    const manifest = path.join(directory, 'registry.json');
    const log = path.join(directory, 'calls.jsonl');
    const wrapperMd = path.join(directory, 'md.tsx'), wrapperForms = path.join(directory, 'md-forms.tsx');
    const fixture = JSON.parse(await readFile(paths.file('common-resources/typeser-demo-apps.json'), 'utf8'));
    const app = fixture.applications['empty_template.dba'];
    const schema = 'cli_fixture';
    const registry = {version: 1, environments: {test: {...fixture.environments.dev, database: 'fixture'}}, assets: {},
        schemas: {[schema]: {...fixture.schemas.empty_template, targets: {test: {authOrigin: null}}}},
        applications: {'fixture.dba': {...app, schema, targets: {test: {...app.targets.dev, entryPointId: 32100}}}}};
    const env = {...process.env, TYPESER_APPS_FILE: manifest, TYPESER_DEPLOY_TOKEN: 'configuration-authoring-test',
        TEST_AUTHORING_SCHEMA: schema, TEST_AUTHORING_OUTCOME: 'committed', TEST_AUTHORING_CALLS: log, TEST_AUTHORING_TEMPLATE: 'empty_template',
        TEST_AUTHORING_VIEWS: 'empty',
        NODE_OPTIONS: [process.env.NODE_OPTIONS, '--import=' + import.meta.url].filter(Boolean).join(' ')};
    async function run(command, ...args) {
        await writeFile(log, '');
        const {stdout} = await promisify(execFile)(process.execPath, ['scripts/typeser.mjs', command, 'test', schema, ...args],
            {cwd: paths.root, windowsHide: true, env});
        assert.ok(!stdout.includes(env.TYPESER_DEPLOY_TOKEN));
        return JSON.parse(stdout);
    }
    async function calls() {
        const lines = (await readFile(log, 'utf8')).trim();
        return lines ? lines.split('\n').map(line => JSON.parse(line).route) : [];
    }
    try {
        await writeFile(manifest, JSON.stringify(registry), {flag: 'wx'});
        assert.equal((await run('save-to-pg', '--dry-run')).origin, 'http://localhost:32101');
        assert.deepEqual(await calls(), []);
        const ts = await run('save-to-ts');
        assert.ok(ts.written > 0);
        assert.deepEqual((await calls()).slice(-3), ['/api/dev/save-files', '/api/dev/complete-save-files', '/api/auth/logout']);
        const sites = await run('save-sites');
        assert.equal(sites.saved_sites, 1);
        assert.ok(sites.files.includes('solutions.demo/empty_template/sites/app$/forms/empty_home.tsx'));
        const sequence = await calls();
        assert.ok(sequence.indexOf('/api/dev/clear-site-forms') < sequence.indexOf('/api/dev/recreate-from-md'));
        assert.equal(sequence.filter(route => route === '/api/dev/recreate-from-md').length, sites.files.length);
        const pg = await run('save-to-pg');
        assert.equal(pg.publication_outcome, 'committed');
        assert.deepEqual(await calls(), ['/api/auth/init', '/api/dba/conf-save', '/api/auth/logout']);
        env.TEST_AUTHORING_OUTCOME = 'committed_snapshot_failed';
        await assert.rejects(run('save-to-pg'), error => error.code === 1 && error.stderr.includes('[committed_snapshot_failed]'));
        assert.equal((await calls()).filter(route => route === '/api/dba/conf-save').length, 1);
        env.TEST_AUTHORING_SCHEMA = 'another_schema';
        await assert.rejects(run('save-sites'), error => error.code === 1 && error.stderr.includes('did not confirm'));
        assert.deepEqual(await calls(), ['/api/auth/init', '/api/auth/logout']);

        env.TEST_AUTHORING_SCHEMA = schema;
        env.TEST_AUTHORING_OUTCOME = 'committed';
        env.TEST_AUTHORING_TEMPLATE = 'demo_typeser';
        registry.schemas[schema].sourcePath = fixture.schemas.demo_typeser.sourcePath;
        registry.applications['fixture.dba'].sourcePath = fixture.applications['demo_typeser.dba'].sourcePath;
        await writeFile(manifest, JSON.stringify(registry));
        assert.ok((await run('save-to-ts')).written > ts.written);
        const demoSites = await run('save-sites');
        assert.ok(demoSites.saved_sites > sites.saved_sites && demoSites.files.length > sites.files.length);
        // Java committed but returned an incomplete Dynamic View shape set. Never replay the publication.
        await assert.rejects(run('save-to-pg'), error => error.code === 1 && error.stderr.includes('[committed_ts_sync_failed]'));
        assert.deepEqual(await calls(), ['/api/auth/init', '/api/dba/conf-save', '/api/dba/first-start/source', '/api/auth/logout']);
        env.TEST_AUTHORING_VIEWS = 'complete';
        const synchronized = await run('save-to-pg');
        assert.equal(synchronized.publication_outcome, 'committed');
        assert.ok(synchronized.synchronized_dynamic_views > 0);
        assert.deepEqual((await calls()).slice(-4), ['/api/dev/save-files', '/api/dev/complete-save-files', '/api/dba/first-start/source', '/api/auth/logout']);

        // A configuration may export its root under any name, independent of both directory and schema.
        const template = path.relative(directory, paths.file(fixture.schemas.empty_template.sourcePath)).split(path.sep).join('/');
        await writeFile(wrapperMd, `export {configuration as task_model} from '${template}/md';\n`, {flag: 'wx'});
        await writeFile(wrapperForms, `export {forms} from '${template}/md-forms';\n`, {flag: 'wx'});
        registry.schemas[schema].sourcePath = path.relative(paths.root, directory).split(path.sep).join('/');
        registry.applications['fixture.dba'].sourcePath = registry.schemas[schema].sourcePath + '/dba';
        await writeFile(manifest, JSON.stringify(registry));
        env.TEST_AUTHORING_TEMPLATE = 'empty_template';
        assert.equal((await run('save-to-pg')).publication_outcome, 'committed');
        assert.deepEqual(await calls(), ['/api/auth/init', '/api/dba/conf-save', '/api/auth/logout']);
        console.log('PASS: all three public CLI saves, both templates, registry binding, DBA session, controlled file completion and publication outcomes');
    } finally {
        for (const file of [log, manifest, wrapperMd, wrapperForms]) await rm(file, {force: true});
        await rmdir(directory);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
else if (path.basename(process.argv[1] ?? '') === 'configuration-authoring.mjs') installFixture();
