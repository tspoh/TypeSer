import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, rmdir, writeFile} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';
import {formMetadataSource$} from '../../platform/configurator/source-authoring.ts';

async function listenOnDecadeProxyPort(server, excludedBases = new Set()) {
    for (let attempt = 0; attempt < 60; attempt++) {
        const entryPointId = 33000 + Math.floor(Math.random() * 2500) * 10;
        if (excludedBases.has(entryPointId)) continue;
        const port = entryPointId + 1;
        try {
            await new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(port, '127.0.0.1', () => {
                    server.off('error', reject);
                    resolve();
                });
            });
            return {entryPointId, port};
        } catch (error) {
            if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
        }
    }
    throw new Error('Could not bind an ephemeral local DBA fixture port');
}

// Start a real IPv4 loopback server and a spy HTTP proxy to test configuration-authoring over the wire.
export async function startAuthoringFixtureServer({root, packaged = false, state, excludedBases = new Set()}) {
    const paths = packaged ? null : new LauncherPaths(root);
    const calls = [];
    const cookie = 'R1_SESSION_cli_fixture=fixture';
    const pendingTimers = new Set();
    let boundPort = 0;

    function owned(name) {
        const prefix = packaged ? '' : (state.prefix ?? 'solutions.demo/' + state.template + '/');
        assert.ok(typeof name === 'string' && !path.isAbsolute(name) && !name.split(/[/\\]/).includes('..'));
        const relative = path.posix.normalize(name);
        assert.ok(relative.startsWith(prefix));
        if (packaged) assert.match(relative, /^(md(?:-forms)?\.tsx$|(?:forms|triggers|sites)\/)/);
        return {relative, prefix};
    }

    const server = http.createServer(async (req, res) => {
        try {
            const request = new URL(req.url, `http://localhost:${boundPort}`);
            const route = request.pathname;
            assert.equal(req.method.toUpperCase(), 'POST');
            assert.equal(req.headers.host, `localhost:${boundPort}`);
            assert.equal(req.headers.origin, `http://localhost:${boundPort}`);
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const delayed = state.delayedError?.[route];
            if (delayed) {
                calls.push({route, status: delayed.status});
                res.writeHead(delayed.status, {'Content-Type': 'text/plain'});
                res.write('partial error body');
                const timer = setTimeout(() => {
                    pendingTimers.delete(timer);
                    if (!res.destroyed) res.end(' completed');
                }, delayed.delayMs);
                timer.unref();
                pendingTimers.add(timer);
                res.on('close', () => {
                    delayed.closed = true;
                    clearTimeout(timer);
                    pendingTimers.delete(timer);
                });
                return;
            }
            const result = {ok: 1};
            const responseHeaders = {'Content-Type': 'application/json'};
            const record = {route};
            if (route === '/api/auth/init') {
                assert.deepEqual(value, {devUser: '1'});
                assert.equal(req.headers.cookie, undefined);
                responseHeaders['Set-Cookie'] = cookie + '; Path=/; HttpOnly';
                Object.assign(result, {configuration_schema: state.schema, originMode: 1,
                    email: '1@localhost', source_authoring_allowed: true, debug_auth_allowed: true});
            } else {
                assert.equal(req.headers.cookie, cookie);
                if (route.startsWith('/api/dev/')) assert.equal(req.headers['x-deploy-token'], state.deployToken);
                switch (route) {
                    case '/api/dev/get-md': {
                        const {relative} = owned(value.filePath);
                        Object.assign(result, {source_protocol: 2,
                            content: await readFile(paths ? paths.file(relative) : path.join(root, relative), 'utf8')});
                        break;
                    }
                    case '/api/dev/save-files': {
                        const md = value.find(item => {
                            const {relative, prefix} = owned(item.filePath);
                            return relative === prefix + 'md.tsx';
                        });
                        if (md) {
                            assert.ok(md.wholeFile && md.expectedContent);
                            assert.match(md.replacement, /class configuration extends md_metadata/);
                        } else {
                            assert.ok(value.length && value.every(item => {
                                const {relative, prefix} = owned(item.filePath);
                                return relative.startsWith(prefix + 'forms/') &&
                                    item.wholeFile && item.expectedContent && item.replacement !== item.expectedContent;
                            }));
                        }
                        for (const item of value) owned(item.filePath);
                        state.savedFiles = value;
                        Object.assign(result, {save_id: 'test-save', written: value.length, created: 0, renamed: 0});
                        break;
                    }
                    case '/api/dev/complete-save-files': assert.deepEqual(value, {saveId: 'test-save'}); break;
                    case '/api/dev/clear-site-forms':
                        assert.ok(value.siteNames.includes('app$'));
                        result.removed_files = 0;
                        break;
                    case '/api/dev/recreate-from-md': {
                        const {relative, prefix} = owned(value.targetFilePath);
                        assert.ok(relative.startsWith(prefix + 'sites/'));
                        if (relative.includes('/forms/')) {
                            assert.equal(value.replacements.length, 1);
                            formMetadataSource$(value.expectedContent, value.sourceFilePath);
                            assert.equal(formMetadataSource$(value.replacementContent, relative), value.replacements[0]);
                        }
                        (state.projections ??= new Map()).set(relative, value);
                        record.file = value.targetFilePath;
                        break;
                    }
                    case '/api/dba/conf-save':
                        assert.equal(req.headers['x-deploy-token'], undefined);
                        assert.equal(value.schema_name, 'cli_fixture');
                        assert.ok(value.types.length && value.configuration_saved.length && value.trigger_dispatch_sql);
                        if (packaged) assert.ok(JSON.stringify(value).includes('package_label$'), 'application field missing from publication');
                        Object.assign(result, {dynamic_views: [], publication_outcome: state.outcome});
                        if (value.dynamic_views.length) Object.assign(result, {publication_evidence_id: 'fixture-evidence', publication_run_id: 'fixture-run'});
                        if (state.views === 'complete') {
                            const scalar = value.types.find(type => type.typ === 'md_string' &&
                                value.dynamic_query_value_roles.some(role => role.value_type_id === type.id && !role.is_array && role.field_typ === 'a'));
                            result.dynamic_views = value.dynamic_views.map(view => ({view_name: view.view_name, ref: view.ref, fields: [
                                {ordinal: 1, name: 'fixture_value$', type_oid: 25, type_id: scalar.id, is_array: false},
                            ]}));
                        }
                        break;
                    case '/api/dba/first-start/source':
                        assert.equal(req.headers['x-deploy-token'], state.deployToken);
                        assert.deepEqual(value, {evidenceId: 'fixture-evidence', runId: 'fixture-run',
                            outcome: state.views === 'complete' ? 'synchronized' : 'committed_ts_sync_failed'});
                        break;
                    case '/api/auth/logout': break;
                    default: throw new Error('Unexpected API ' + route);
                }
            }
            calls.push(record);
            res.writeHead(200, responseHeaders);
            const padding = state.padDevBytes && route === '/api/dev/recreate-from-md' ? ' '.repeat(state.padDevBytes) : '';
            res.end(JSON.stringify(result) + padding);
        } catch (error) {
            res.writeHead(500, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({ok: 0, er: error.message}));
        }
    });
    const {entryPointId, port} = await listenOnDecadeProxyPort(server, excludedBases);
    boundPort = port;

    const proxyHits = [];
    const spyProxy = http.createServer((req, res) => {
        proxyHits.push({method: req.method, url: req.url, headers: req.headers});
        res.writeHead(502, {'Content-Type': 'text/plain', Connection: 'close'});
        res.end('Unexpected proxy hit');
    });
    spyProxy.on('connect', (req, socket) => {
        proxyHits.push({method: req.method, url: req.url, headers: req.headers});
        socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    });
    await new Promise((resolve, reject) => {
        spyProxy.once('error', reject);
        spyProxy.listen(0, '127.0.0.1', resolve);
    });
    const proxyUrl = `http://127.0.0.1:${spyProxy.address().port}`;
    return {
        entryPointId,
        port,
        calls,
        proxyHits,
        proxyEnv: {NODE_USE_ENV_PROXY: '1', HTTP_PROXY: proxyUrl, http_proxy: proxyUrl, NO_PROXY: 'localhost', no_proxy: 'localhost'},
        async close() {
            for (const timer of pendingTimers) clearTimeout(timer);
            pendingTimers.clear();
            await Promise.all([
                new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }),
                new Promise(resolve => { spyProxy.close(resolve); spyProxy.closeAllConnections?.(); }),
            ]);
        },
    };
}

async function main() {
    const paths = new LauncherPaths(process.cwd());
    const directory = await mkdtemp(path.join(paths.mkdir('.local/verification'), 'configuration-authoring-'));
    const manifest = path.join(directory, 'registry.json');
    const hiddenDirectory = await mkdtemp(path.join(directory, '.private-'));
    const hidden = path.join(hiddenDirectory, 'registry.json');
    const wrapperMd = path.join(directory, 'md.tsx'), wrapperForms = path.join(directory, 'md-forms.tsx');
    const fixture = JSON.parse(await readFile(paths.file('common-resources/typeser-demo-apps.json'), 'utf8'));
    const app = fixture.applications['empty_template.dba'];
    const schema = 'cli_fixture';
    const state = {
        schema,
        outcome: 'committed',
        template: 'empty_template',
        views: 'empty',
        deployToken: 'configuration-authoring-test',
    };
    const server = await startAuthoringFixtureServer({root: paths.root, packaged: false, state});
    const registry = {version: 1, environments: {test: {...fixture.environments.dev, database: 'fixture'}}, assets: {},
        schemas: {[schema]: {...fixture.schemas.empty_template, targets: {test: {authOrigin: null}}}},
        applications: {'fixture.dba': {...app, schema, targets: {test: {...app.targets.dev, entryPointId: server.entryPointId}}}}};
    const env = {...process.env, ...server.proxyEnv, TYPESER_APPS_FILE: manifest, TYPESER_DEPLOY_TOKEN: state.deployToken};
    async function run(command, ...args) {
        server.calls.length = 0;
        const {stdout} = await promisify(execFile)(process.execPath, ['scripts/typeser.mjs', command, 'test', schema, ...args],
            {cwd: paths.root, windowsHide: true, env});
        assert.ok(!stdout.includes(env.TYPESER_DEPLOY_TOKEN));
        return JSON.parse(stdout);
    }
    const calls = () => server.calls.map(record => record.route);
    try {
        await writeFile(manifest, JSON.stringify(registry), {flag: 'wx'});
        const check = await run('check-model', '--json');
        assert.equal(check.status, 'ok');
        assert.equal(check.schema, schema);
        assert.equal(check.sourcePath, fixture.schemas.empty_template.sourcePath);
        await writeFile(hidden, JSON.stringify(registry), {flag: 'wx'});
        await assert.rejects(promisify(execFile)(process.execPath, ['scripts/typeser.mjs', 'check-model', 'test', schema, '--json'],
            {cwd: paths.root, windowsHide: true, env: {...env, TYPESER_APPS_FILE: hidden}}), error => {
            const result = JSON.parse(error.stdout);
            return error.code === 1 && result.status === 'failed' && result.diagnostics[0].code === 'TARGET';
        });
        assert.deepEqual(calls(), []);
        assert.equal((await run('save-to-pg', '--dry-run')).origin, `http://localhost:${server.port}`);
        assert.deepEqual(calls(), []);
        const ts = await run('save-to-ts');
        assert.ok(ts.written > 0);
        assert.deepEqual(calls().slice(-3), ['/api/dev/save-files', '/api/dev/complete-save-files', '/api/auth/logout']);
        const sites = await run('save-sites');
        assert.equal(sites.saved_sites, 1);
        const home = 'solutions.demo/empty_template/sites/app$/forms/empty_home.tsx';
        assert.ok(sites.files.includes(home));
        assert.match(state.projections.get(home).replacementContent, /import \{Decoration\} from "typeser\/ui\/decoration"/);
        const sequence = calls();
        assert.ok(sequence.indexOf('/api/dev/clear-site-forms') < sequence.indexOf('/api/dev/recreate-from-md'));
        assert.equal(sequence.filter(route => route === '/api/dev/recreate-from-md').length, sites.files.length);
        const pg = await run('save-to-pg');
        assert.equal(pg.publication_outcome, 'committed');
        assert.deepEqual(calls(), ['/api/auth/init', '/api/dba/conf-save', '/api/auth/logout']);
        state.outcome = 'committed_snapshot_failed';
        await assert.rejects(run('save-to-pg'), error => error.code === 1 && error.stderr.includes('[committed_snapshot_failed]'));
        assert.equal(calls().filter(route => route === '/api/dba/conf-save').length, 1);
        state.schema = 'another_schema';
        await assert.rejects(run('save-sites'), error => error.code === 1 && error.stderr.includes('did not confirm'));
        assert.deepEqual(calls(), ['/api/auth/init', '/api/auth/logout']);

        state.schema = schema;
        state.outcome = 'committed';
        state.template = 'demo_typeser';
        registry.schemas[schema].sourcePath = fixture.schemas.demo_typeser.sourcePath;
        registry.applications['fixture.dba'].sourcePath = fixture.applications['demo_typeser.dba'].sourcePath;
        await writeFile(manifest, JSON.stringify(registry));
        assert.ok((await run('save-to-ts')).written > ts.written);
        const demoSites = await run('save-sites');
        assert.ok(demoSites.saved_sites > sites.saved_sites && demoSites.files.length > sites.files.length);

        // TSR207-F04: consumed responses must be released promptly instead of accumulating buffers until logout.
        const gcPreload = path.join(directory, 'measure-before-logout.mjs');
        const memFile = path.join(directory, 'array-buffers.json');
        await writeFile(gcPreload, [
            'import {writeFileSync} from "node:fs";',
            'import http from "node:http";',
            'const originalRequest = http.request;',
            'http.request = function wrappedRequest(options, ...rest) {',
            '  if (options && typeof options === "object" && options.path === "/api/auth/logout") {',
            '    globalThis.gc();',
            '    globalThis.gc();',
            `    writeFileSync(${JSON.stringify(memFile)}, JSON.stringify(process.memoryUsage()));`,
            '  }',
            '  return originalRequest.call(this, options, ...rest);',
            '};',
        ].join('\n') + '\n');
        state.padDevBytes = 512 * 1024;
        try {
            server.calls.length = 0;
            const {stdout: paddedOut} = await promisify(execFile)(process.execPath, [
                '--expose-gc', '--import', pathToFileURL(gcPreload).href,
                'src/tooling/configuration-authoring.mjs', 'save-sites', 'test', schema,
            ], {cwd: paths.root, windowsHide: true, env});
            const paddedSites = JSON.parse(paddedOut);
            assert.ok(paddedSites.files.length >= 40, `Expected at least 40 padded site responses, got ${paddedSites.files.length}`);
            const beforeLogout = JSON.parse(await readFile(memFile, 'utf8'));
            assert.ok(beforeLogout.arrayBuffers < 12 * 1024 * 1024,
                `Expected consumed response buffers to be released before logout, saw ${(beforeLogout.arrayBuffers / (1024 * 1024)).toFixed(1)} MiB`);
        } finally {
            state.padDevBytes = 0;
            await rm(gcPreload, {force: true});
            await rm(memFile, {force: true});
        }

        // Java committed but returned an incomplete Dynamic View shape set. Never replay the publication.
        await assert.rejects(run('save-to-pg'), error => error.code === 1 && error.stderr.includes('[committed_ts_sync_failed]'));
        assert.deepEqual(calls(), ['/api/auth/init', '/api/dba/conf-save', '/api/dba/first-start/source', '/api/auth/logout']);
        state.views = 'complete';
        const synchronized = await run('save-to-pg');
        assert.equal(synchronized.publication_outcome, 'committed');
        assert.ok(synchronized.synchronized_dynamic_views > 0);
        assert.deepEqual(calls().slice(-4), ['/api/dev/save-files', '/api/dev/complete-save-files', '/api/dba/first-start/source', '/api/auth/logout']);

        // A configuration may export its root under any name, independent of both directory and schema.
        const template = path.relative(directory, paths.file(fixture.schemas.empty_template.sourcePath)).split(path.sep).join('/');
        await writeFile(wrapperMd, `export {configuration as task_model} from '${template}/md';\n`, {flag: 'wx'});
        await writeFile(wrapperForms, `export {forms} from '${template}/md-forms';\n`, {flag: 'wx'});
        registry.schemas[schema].sourcePath = path.relative(paths.root, directory).split(path.sep).join('/');
        registry.applications['fixture.dba'].sourcePath = registry.schemas[schema].sourcePath + '/dba';
        await writeFile(manifest, JSON.stringify(registry));
        state.template = 'empty_template';
        assert.equal((await run('save-to-pg')).publication_outcome, 'committed');
        assert.deepEqual(calls(), ['/api/auth/init', '/api/dba/conf-save', '/api/auth/logout']);

        // TS-DX-001: CLI save-to-ts normalizes missing mandatory standard fields (e.g. md_enum.description$),
        // while save-sites and save-to-pg remain strict and list the missing owner.field$ entries.
        const dirtySourcePath = path.relative(paths.root, directory).split(path.sep).join('/');
        const dirtyPrefix = dirtySourcePath + '/';
        const dirtyEnumMd = `/*<<MD*/
import {md_catalog, md_enum, md_metadata, md_site, attr_standard, sys_string100} from "src/platform/metadata/metadata";
import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecValues} from "src/platform/types/types";

export type Configuration = typeof configuration;
export class configuration extends md_metadata {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 101, description$: "Dirty enum fixture"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => ([app_site, app_user, status_without_description]),
    } as const satisfies MdModelClassSpec<Configuration>;
}
export type App_site = typeof app_site;
export class app_site extends md_site {
    declare static readonly admin$: app_site;
    declare static readonly app$: app_site;
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 102, description$: "Sites"} as const satisfies SpecStaticValues<App_site>),
        values$: () => ({admin$: {ref$: 1, description$: "Admin"}, app$: {ref$: 2, description$: "App"}} as const satisfies SpecValues<App_site>),
    } as const satisfies MdModelClassSpec<App_site>;
}
export type App_user = typeof app_user;
export class app_user extends md_catalog {
    declare description$: string;
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 1, description$: "User", sites$: [app_site.app$]} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>;
}
export type Status_without_description = typeof status_without_description;
export class status_without_description extends md_enum {
    declare static readonly open$: status_without_description;
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 103, description$: "Status", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Status_without_description>),
        values$: () => ({open$: {ref$: 1, description$: "Open"}} as const satisfies SpecValues<Status_without_description>),
    } as const satisfies MdModelClassSpec<Status_without_description>;
}
/*MD>>*/
`;
        await writeFile(wrapperMd, dirtyEnumMd);
        await writeFile(wrapperForms, '/*<<MD*/\nexport const forms = [] as const\n/*MD>>*/\n');
        state.prefix = dirtyPrefix;
        state.savedFiles = null;
        await assert.rejects(run('save-sites'), error =>
            error.code === 1 &&
            error.stderr.includes('Expected a clean tree') &&
            error.stderr.includes('status_without_description.description$ (sys_string100)') &&
            error.stderr.includes('save-to-ts'));
        assert.deepEqual(calls(), ['/api/auth/init', '/api/auth/logout']);
        await assert.rejects(run('save-to-pg'), error =>
            error.code === 1 &&
            error.stderr.includes('Expected a clean tree') &&
            error.stderr.includes('status_without_description.description$ (sys_string100)') &&
            error.stderr.includes('save-to-ts'));
        assert.deepEqual(calls(), ['/api/auth/init', '/api/auth/logout']);
        const normalizedEnum = await run('save-to-ts');
        assert.deepEqual(normalizedEnum.added_standard_fields, ['status_without_description.description$']);
        const savedDirtyMd = state.savedFiles?.find(item => item.filePath === dirtyPrefix + 'md.tsx');
        assert.ok(savedDirtyMd && savedDirtyMd.replacement.includes('description$: {role: attr_standard, type: sys_string100'),
            'CLI save-to-ts must persist the normalized mandatory enum description$ field');

        // A missing catalog description$ defaults to abstract md_string and must still fail full field validation.
        const dirtyCatalogMd = dirtyEnumMd
            .replace('status_without_description]', 'catalog_without_description]')
            .replace(/export type Status_without_description[\s\S]*\/\*MD>>\*\//, `export type Catalog_without_description = typeof catalog_without_description;
export class catalog_without_description extends md_catalog {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 104, description$: "Broken catalog", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Catalog_without_description>),
    } as const satisfies MdModelClassSpec<Catalog_without_description>;
}
/*MD>>*/`);
        await writeFile(wrapperMd, dirtyCatalogMd);
        state.savedFiles = null;
        await assert.rejects(run('save-to-ts'), error =>
            error.code === 1 &&
            error.stderr.includes('catalog_without_description.description$') &&
            error.stderr.includes('md_string'));
        assert.equal(state.savedFiles, null, 'Invalid normalized standard field must fail before writing files');

        // Restore wrapper pointing back to empty_template for the 503 cancellation checks below.
        state.prefix = undefined;
        await writeFile(wrapperMd, `export {configuration as task_model} from '${template}/md';\n`);
        await writeFile(wrapperForms, `export {forms} from '${template}/md-forms';\n`);

        // TSR207-R03: delayed HTTP 503 error bodies on get-md, conf-save, and logout must be cancelled promptly
        // so the CLI exits before the stalled response finishes, preserving exit codes and publication results.
        async function waitSocketClosed(entry) {
            for (const end = Date.now() + 2000; !entry.closed && Date.now() < end;) {
                await new Promise(resolve => setTimeout(resolve, 20));
            }
            assert.equal(entry.closed, true, 'Expected CLI to close the stalled HTTP 503 response socket');
        }
        const delayedGetMd = {status: 503, delayMs: 4200, closed: false};
        state.delayedError = {'/api/dev/get-md': delayedGetMd};
        const getMdStart = Date.now();
        await assert.rejects(run('save-to-ts'), error => error.code === 1 && /get-md: 503/.test(error.stderr));
        const getMdElapsed = Date.now() - getMdStart;
        assert.ok(getMdElapsed < 3500, `save-to-ts waited for stalled 503 get-md body (${getMdElapsed}ms)`);
        await waitSocketClosed(delayedGetMd);

        const delayedLogout = {status: 503, delayMs: 4200, closed: false};
        state.delayedError = {'/api/auth/logout': delayedLogout};
        const logoutStart = Date.now();
        const logoutResult = await run('save-to-pg');
        const logoutElapsed = Date.now() - logoutStart;
        assert.equal(logoutResult.publication_outcome, 'committed');
        assert.ok(logoutElapsed < 3500, `save-to-pg waited for stalled 503 logout body (${logoutElapsed}ms)`);
        await waitSocketClosed(delayedLogout);

        const delayedConfSave = {status: 503, delayMs: 4200, closed: false};
        state.delayedError = {'/api/dba/conf-save': delayedConfSave};
        const confSaveStart = Date.now();
        await assert.rejects(run('save-to-pg'), error => error.code === 1);
        const confSaveElapsed = Date.now() - confSaveStart;
        assert.ok(confSaveElapsed < 3500, `save-to-pg waited for stalled 503 conf-save body (${confSaveElapsed}ms)`);
        await waitSocketClosed(delayedConfSave);
        state.delayedError = null;

        assert.deepEqual(server.proxyHits, [], 'Local authoring requests must bypass HTTP_PROXY even when NO_PROXY=localhost');
        console.log('PASS: all three public CLI saves, both templates, registry binding, DBA session, controlled file completion, stalled 503 cancellation, proxy bypass and publication outcomes');
    } finally {
        await server.close();
        for (const file of [manifest, hidden, wrapperMd, wrapperForms]) await rm(file, {force: true});
        await rmdir(hiddenDirectory);
        await rmdir(directory);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
