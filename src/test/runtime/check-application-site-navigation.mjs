import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {applicationSiteUrl$} from '../../platform/runtime/application-context.ts';

async function main() {
    assert.equal(process.argv.length, 2, 'No live targets or network operations');
    const root = await fs.realpath(process.cwd());
    assert.equal(root, await fs.realpath(fileURLToPath(new URL('../../../', import.meta.url))));
    const base = path.join(root, '.local/verification');
    await fs.mkdir(base, {recursive: true}); assert.equal(await fs.realpath(base), base);
    const fixture = await fs.mkdtemp(path.join(base, 'site-navigation spaces-'));
    const checks = [], report = {status: 'RUNNING', fixtureRoot: fixture, nodeVersion: process.version, checks, networkExecuted: false};
    let sideEffects = 0;
    function context(sites) {
        return {init$: {configuration_schema: 'fixture_a', site_ref: 'fixture-site', real_user_ref: 'fixture-user', requested_user$: '',
            configuration_version: '1', email: '', name: '', picture: '', real_email: '', real_name: '', impersonated: false,
            debug_auth_allowed: false, source_authoring_allowed: false, application_sites: sites},
            authenticate_$() {sideEffects++; throw new Error('Unexpected authentication');},
            request_$() {sideEffects++; throw new Error('Unexpected HTTP request');}};
    }
    function freeze(value) {
        if (value && typeof value === 'object' && !Object.isFrozen(value)) {
            for (const child of Object.values(value)) freeze(child);
            Object.freeze(value);
        }
        return value;
    }
    function check(name, run) {run(); checks.push({name, status: 'PASS'});}
    function rejects(name, sites, siteId = 2, mode = 'corp') {
        check(name, () => assert.throws(() => applicationSiteUrl$(freeze(context(sites)), siteId, mode)));
    }
    async function writeNew(relative, value) {
        const file = path.resolve(fixture, relative); assert.ok(file.startsWith(fixture + path.sep));
        assert.equal(await fs.realpath(path.dirname(file)), path.dirname(file));
        await fs.writeFile(file, value, {flag: 'wx'});
    }
    try {
        const source = path.join(root, 'src/platform/runtime/application-context.ts'); assert.equal(await fs.realpath(source), source);
        report.sourceSha256 = createHash('sha256').update(await fs.readFile(source)).digest('hex');
        const valid = freeze(context([
            {site_id: 2, request_mode: 'corp', url: 'https://app.example/'},
            {site_id: 2, request_mode: 'www', url: 'http://localhost:5312/'},
            {site_id: 3, request_mode: 'www', url: 'https://portal.example/'},
        ]));
        const before = JSON.stringify(valid);
        check('Exact site and mode select the registered destination', () => {
            assert.equal(applicationSiteUrl$(valid, 2, 'corp'), 'https://app.example/');
            assert.equal(applicationSiteUrl$(valid, 2, 'www'), 'http://localhost:5312/');
            assert.equal(applicationSiteUrl$(valid, 3, 'www'), 'https://portal.example/');
        });
        check('No matching pair and an empty list return undefined', () => {
            assert.equal(applicationSiteUrl$(valid, 3, 'corp'), undefined);
            assert.equal(applicationSiteUrl$(context([]), 2, 'corp'), undefined);
        });
        check('Absolute root URLs normalize without current-page data', () => {
            assert.equal(applicationSiteUrl$(context([{site_id: 2, request_mode: 'corp', url: 'HTTPS://APP.EXAMPLE:443/'}]), 2, 'corp'), 'https://app.example/');
            assert.equal(applicationSiteUrl$(context([{site_id: 2, request_mode: 'corp', url: 'http://localhost:5311'}]), 2, 'corp'), 'http://localhost:5311/');
            assert.equal(applicationSiteUrl$(context([{site_id: 2, request_mode: 'corp', url: 'https://[::1]:8443/'}]), 2, 'corp'), 'https://[::1]:8443/');
        });
        rejects('Duplicate pair with different URLs refuses ambiguity', [
            {site_id: 2, request_mode: 'corp', url: 'https://first.example/'},
            {site_id: 2, request_mode: 'corp', url: 'https://second.example/'},
        ]);
        check('A unique site is reachable through either registered mode', () => {
            for (const mode of ['corp', 'www']) {
                assert.equal(applicationSiteUrl$(context([{site_id: 2, request_mode: mode, url: 'https://demo.example/'}]), 2, 'either'), 'https://demo.example/');
            }
            assert.equal(applicationSiteUrl$(context([]), 2, 'either'), undefined);
        });
        rejects('Either mode refuses two entries for the same site', [
            {site_id: 2, request_mode: 'corp', url: 'https://team.example/'},
            {site_id: 2, request_mode: 'www', url: 'https://demo.example/'},
        ], 2, 'either');
        rejects('Duplicate pair with identical URLs still refuses ambiguity', [
            {site_id: 2, request_mode: 'corp', url: 'https://same.example/'},
            {site_id: 2, request_mode: 'corp', url: 'https://same.example/'},
        ]);
        check('Duplicate other pairs do not invent a match', () => {
            assert.equal(applicationSiteUrl$(context([
                {site_id: 3, request_mode: 'www', url: 'https://first.example/'},
                {site_id: 3, request_mode: 'www', url: 'https://second.example/'},
            ]), 2, 'corp'), undefined);
        });
        for (const [index, list] of [undefined, null, {}, '', '[]', new Map()].entries()) rejects('Malformed collection ' + index, list);
        check('Missing required bootstrap list refuses without a compatibility default', () => {
            const incomplete = context([]); delete incomplete.init$.application_sites;
            assert.throws(() => applicationSiteUrl$(incomplete, 2, 'corp'));
        });
        for (const [index, row] of [null, [], {},
            {site_id: 0, request_mode: 'corp', url: 'https://app.example/'},
            {site_id: 8, request_mode: 'corp', url: 'https://app.example/'},
            {site_id: 2.5, request_mode: 'corp', url: 'https://app.example/'},
            {site_id: '2', request_mode: 'corp', url: 'https://app.example/'},
            {site_id: 2, request_mode: 'auth', url: 'https://app.example/'},
            {site_id: 2, request_mode: 'dev', url: 'https://app.example/'},
            {site_id: 2, request_mode: 'dba', url: 'https://app.example/'},
            {site_id: 2, request_mode: 'corp', url: null},
            {site_id: 2, request_mode: 'corp', url: 'https://app.example/', token: 'must-not-propagate'},
            Object.create({site_id: 2, request_mode: 'corp', url: 'https://app.example/'}),
        ].entries()) rejects('Malformed destination ' + index, [row]);
        for (const [index, url] of ['', ' ', '/relative', '//app.example/', 'javascript:alert(1)', 'data:text/plain,hello',
            'ftp://app.example/', 'https://', 'https:///app.example/', 'https://user:password@app.example/', 'https://@app.example/',
            'https://app.example/path', 'https://app.example/a/../', 'https://app.example/%2e%2e/',
            'https://app.example/?token=must-not-propagate', 'https://app.example/?', 'https://app.example/#fragment', 'https://app.example/#',
            ' https://app.example/', 'https://app.example/ ', 'https://app.\nexample/', 'https:\\app.example/',
            'http://app.example:0/', 'https://app.example:65536/',
        ].entries()) rejects('Unsafe or non-root URL ' + index, [{site_id: 2, request_mode: 'corp', url}]);
        rejects('An invalid nonmatching row cannot hide behind no match', [{site_id: 3, request_mode: 'www', url: '/relative'}]);
        rejects('An invalid later row cannot hide behind an earlier match', [
            {site_id: 2, request_mode: 'corp', url: 'https://app.example/'}, {site_id: 3, request_mode: 'www', url: '/relative'},
        ]);
        rejects('Invalid requested site', valid.init$.application_sites, 0);
        rejects('Invalid requested mode', valid.init$.application_sites, 2, 'auth');
        check('Lookup leaves bootstrap and authentication/request adapters untouched', () => {
            assert.equal(JSON.stringify(valid), before); assert.equal(sideEffects, 0);
        });
        await writeNew('typed-lookup.ts', `
import {applicationSiteUrl$, type ApplicationContext$, type ApplicationSite$} from ${JSON.stringify(source.replaceAll(path.sep, '/'))};
declare const context$: ApplicationContext$;
const url$: string | undefined = applicationSiteUrl$(context$, 2, 'corp');
const uniqueSiteUrl$: string | undefined = applicationSiteUrl$(context$, 2, 'either');
const site$: ApplicationSite$ = {site_id: 3, request_mode: 'www', url: 'https://portal.example/'};
// @ts-expect-error Authentication routes are not application destinations.
applicationSiteUrl$(context$, 2, 'auth');
declare const missing$: Omit<ApplicationContext$['init$'], 'application_sites'>;
// @ts-expect-error Every successful bootstrap requires its topology list.
const invalid$: ApplicationContext$['init$'] = missing$;
void url$; void uniqueSiteUrl$; void site$; void invalid$;
`);
        await writeNew('tsconfig.json', JSON.stringify({extends: path.join(root, 'tsconfig.json'), compilerOptions: {
            noEmit: true, types: ['react', 'node'], typeRoots: [path.join(root, 'node_modules/@types')], paths: {'src/*': [path.join(root, 'src/*')], 'typeser-apps.json': [path.join(root, 'common-resources/typeser-demo-apps.json')]},
        }, files: [path.join(fixture, 'typed-lookup.ts'), path.join(root, 'src/env.d.ts'), path.join(root, 'css-modules.d.ts'), path.join(root, 'node_modules/vite/client.d.ts')], include: [], exclude: []}, null, 2));
        const args = [path.join(root, 'node_modules/typescript/bin/tsc'), '--project', path.join(fixture, 'tsconfig.json'), '--noEmit'];
        const typed = spawnSync(process.execPath, args, {cwd: fixture, encoding: 'utf8', windowsHide: true});
        await writeNew('typecheck.log', (typed.stdout ?? '') + (typed.stderr ?? ''));
        report.typecheck = {command: [process.execPath, ...args], exitCode: typed.status}; assert.equal(typed.status, 0, typed.stdout + typed.stderr);
        report.status = 'PASS'; report.sideEffects = sideEffects;
        report.boundary = 'Actual stateless lookup and required DTO types; synthetic immutable bootstrap only. No HTTP, browser, Java, SQL, services, navigation or authentication performed.';
        await writeNew('result.json', JSON.stringify(report, null, 2) + '\n');
        console.log(JSON.stringify({status: report.status, checks: checks.length, fixtureRoot: fixture, report: path.join(fixture, 'result.json')}));
    } catch (error) {
        report.status = 'FAIL'; report.error = {name: error.name, message: error.message, stack: error.stack};
        await writeNew('checker-at-failure.mjs', await fs.readFile(fileURLToPath(import.meta.url)));
        await writeNew('failed-result.json', JSON.stringify(report, null, 2) + '\n'); throw error;
    }
}
await main();
