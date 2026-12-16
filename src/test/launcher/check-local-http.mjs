import assert from 'node:assert/strict';
import {execFile, execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));

async function startServer(handler, port = 0) {
    const server = http.createServer(handler);
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
            server.off('error', reject);
            resolve();
        });
    });
    return {
        server,
        port: server.address().port,
        close: () => new Promise(resolve => {
            server.close(resolve);
            server.closeAllConnections?.();
        }),
    };
}

async function startDecadeProxyServer(handler) {
    for (let attempt = 0; attempt < 60; attempt++) {
        const entryPointId = 34000 + Math.floor(Math.random() * 2400) * 10;
        const port = entryPointId + 1;
        try {
            const started = await startServer(handler, port);
            return {...started, entryPointId};
        } catch (error) {
            if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
        }
    }
    throw new Error('Could not bind an ephemeral local application port');
}

test('TSR207-01: local CLI requests bypass HTTP_PROXY with NO_PROXY=localhost while preserving Origin and headers', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-local-http-proxy-'));
    const targetHits = [];
    const proxyHits = [];
    const appHits = [];

    const spyProxy = await startServer((req, res) => {
        proxyHits.push({method: req.method, url: req.url, headers: req.headers});
        res.writeHead(502, {'Content-Type': 'text/plain', Connection: 'close'});
        res.end('Unexpected proxy hit');
    });
    spyProxy.server.on('connect', (req, socket) => {
        proxyHits.push({method: req.method, url: req.url, headers: req.headers});
        socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    });
    const appServer = await startDecadeProxyServer((req, res) => {
        appHits.push({method: req.method, url: req.url, host: req.headers.host});
        res.writeHead(200, {'Content-Type': 'text/html'});
        res.end('<!doctype html><title>ok</title>');
    });
    let targetPort = 0;
    const targetServer = await startServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks).toString('utf8');
        targetHits.push({method: req.method, url: req.url, headers: req.headers, body});
        if (req.url === '/api/root/environment') {
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({environment: 'dev', database: 'fixture_dev', profile: 'dev', port: targetPort}));
            return;
        }
        if (req.url === '/api/dev/refresh-java') {
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({ok: 1, entry_points: 3}));
            return;
        }
        if (req.url === '/api/auth/init') {
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Set-Cookie': ['R1_SESSION_1=local-cookie; Path=/; HttpOnly', 'OTHER=1; Path=/'],
            });
            res.end(JSON.stringify({ok: 1}));
            return;
        }
        if (req.url === '/api/redirect') {
            res.writeHead(302, {Location: 'http://example.invalid/'});
            res.end();
            return;
        }
        if (req.url.startsWith('/api/root/first-start-status?run_id=')) {
            const runId = new URL(req.url, `http://localhost:${targetPort}`).searchParams.get('run_id');
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({
                ok: 1,
                runId,
                configurations: {
                    demo: {
                        confirmed: true,
                        code: 'confirmed_current',
                        serverOutcome: 'committed',
                        sourceOutcome: 'not_required',
                        observedInRun: true,
                        evidenceId: 'ev-1',
                        database: {
                            systemIdentifier: '1', databaseOid: '1', schema: 'demo',
                            revision: '1', dbaRef: null, appUserRef: null, appUsers: 0,
                        },
                    },
                },
            }));
            return;
        }
        res.writeHead(404);
        res.end();
    });
    targetPort = targetServer.port;

    try {
        mkdirSync(path.join(work, 'common-resources'), {recursive: true});
        mkdirSync(path.join(work, 'secrets'), {recursive: true});
        const dbaEntry = appServer.entryPointId === 34000 ? 34020 : 34000;
        const registry = {
            version: 1,
            environments: {
                dev: {
                    database: 'fixture_dev',
                    authoringProfile: 'dev',
                    authoringPort: targetPort,
                    runtimeProfile: null,
                    runtimePort: null,
                    rootOrigin: null,
                },
            },
            assets: {},
            schemas: {
                demo: {
                    name: 'Demo',
                    sourcePath: 'demo',
                    localNumber: 1,
                    primaryApplication: 'demo.app',
                    targets: {dev: {authOrigin: null}},
                },
            },
            applications: {
                'demo.dba': {
                    name: 'Demo DBA',
                    schema: 'demo',
                    sourcePath: 'demo/dba',
                    siteId: 1,
                    requestMode: 'dba',
                    authoring: {start: true, publish: false},
                    actions: ['start'],
                    groups: [],
                    prepare: [],
                    assets: {publicDir: 'demo/dba', shared: null},
                    targets: {dev: {entryPointId: dbaEntry, origin: null, profiles: ['dev']}},
                },
                'demo.app': {
                    name: 'Demo App',
                    schema: 'demo',
                    sourcePath: 'demo/app',
                    siteId: 2,
                    requestMode: 'www',
                    authoring: {start: false, publish: false},
                    actions: ['start', 'publish'],
                    groups: [],
                    prepare: [],
                    assets: {publicDir: 'demo/app/public', shared: null},
                    targets: {dev: {entryPointId: appServer.entryPointId, origin: null, profiles: ['dev']}},
                },
            },
        };
        writeFileSync(path.join(work, 'pom.xml'), '<project/>\n');
        writeFileSync(path.join(work, 'common-resources/typeser-demo-apps.json'), JSON.stringify(registry));
        writeFileSync(path.join(work, 'secrets/dev-secrets.json'), JSON.stringify({
            TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/fixture_dev',
            TYPESER_DATABASE_USER: 'fixture',
            TYPESER_DATABASE_PASSWORD: 'fixture',
            TYPESER_DEPLOY_TOKEN: 'secret-first-start-token',
        }));

        const probeScript = path.join(work, 'probe.mjs');
        const localHttpUrl = pathToFileURL(path.join(repoRoot, 'src/tooling/application/local-http.mjs')).href;
        const javaRefreshUrl = pathToFileURL(path.join(repoRoot, 'src/tooling/java-refresh.mjs')).href;
        const firstStartUrl = pathToFileURL(path.join(repoRoot, 'src/tooling/launcher-first-start.ts')).href;
        const pathsUrl = pathToFileURL(path.join(repoRoot, 'src/tooling/launcher-paths.ts')).href;
        writeFileSync(probeScript, [
            'import assert from "node:assert/strict";',
            `import {localHttpFetch} from ${JSON.stringify(localHttpUrl)};`,
            `import {javaRefresh} from ${JSON.stringify(javaRefreshUrl)};`,
            `import {observeFirstStart} from ${JSON.stringify(firstStartUrl)};`,
            `import {LauncherPaths} from ${JSON.stringify(pathsUrl)};`,
            `const targetPort = ${targetPort};`,
            `const registry = ${JSON.stringify(registry)};`,
            `const work = ${JSON.stringify(work)};`,
            // A forwarded GET returns the fixture's 502. A refused CONNECT tunnel rejects fetch.
            'await fetch("http://127.0.0.1:65432/baseline-check").then(',
            '    response => assert.equal(response.status, 502),',
            '    error => assert.ok(error instanceof TypeError),',
            ');',
            // 1. javaRefresh must bypass the proxy and send X-Deploy-Token directly to the local IPv4 server.
            'const refreshed = await javaRefresh(["java-refresh", "dev"], registry, () => "secret-refresh-token");',
            'assert.equal(refreshed, `Java refreshed on http://localhost:${targetPort}; entry points: 3`);',
            // 2. localHttpFetch must preserve logical Origin, Host, Cookie, Set-Cookie and reject redirects.
            'const auth = await localHttpFetch(`http://localhost:${targetPort}/api/auth/init`, {',
            '  method: "POST",',
            '  headers: {Origin: `http://localhost:${targetPort}`, Cookie: "R1_SESSION_1=existing", "Content-Type": "application/json"},',
            '  body: JSON.stringify({devUser: "1"}),',
            '  redirect: "error",',
            '});',
            'assert.equal(auth.ok, true);',
            'assert.deepEqual(auth.headers.getSetCookie(), ["R1_SESSION_1=local-cookie; Path=/; HttpOnly", "OTHER=1; Path=/"]);',
            'await assert.rejects(localHttpFetch(`http://localhost:${targetPort}/api/redirect`, {redirect: "error"}), /Redirect/);',
            // 3. observeFirstStart must reach both /api/root/first-start-status and the local application URL directly.
            'const coordinator = {runId: "run-proxy-check", paths: new LauncherPaths(work), firstStartUrls: [], assertStartup() {}, async startup(op) { return await op(); }};',
            'const observed = await observeFirstStart(coordinator, 5000, 50);',
            'assert.equal(observed.status, "complete");',
            'assert.equal(observed.applications[0].runtime.http, true);',
        ].join('\n') + '\n');

        const proxyUrl = `http://127.0.0.1:${spyProxy.port}`;
        await execFileAsync(process.execPath, [probeScript], {
            cwd: repoRoot,
            windowsHide: true,
            timeout: 10000,
            env: {
                ...process.env,
                NODE_USE_ENV_PROXY: '1',
                HTTP_PROXY: proxyUrl,
                http_proxy: proxyUrl,
                NO_PROXY: 'localhost',
                no_proxy: 'localhost',
            },
        });

        assert.ok(proxyHits.length >= 1, 'Baseline global fetch check must prove HTTP_PROXY is active');
        assert.ok(proxyHits.every(hit =>
            (hit.method === 'CONNECT' && hit.url === '127.0.0.1:65432') ||
            (hit.method === 'GET' && hit.url === 'http://127.0.0.1:65432/baseline-check')),
            'Only the baseline request may touch HTTP_PROXY: ' + JSON.stringify(proxyHits));
        assert.equal(proxyHits.some(hit => hit.headers['x-deploy-token'] || hit.headers.cookie), false);

        const envHit = targetHits.find(h => h.url === '/api/root/environment');
        assert.ok(envHit);
        assert.equal(envHit.headers.host, `localhost:${targetPort}`);
        assert.equal(envHit.headers['x-deploy-token'], 'secret-refresh-token');

        const refreshHit = targetHits.find(h => h.url === '/api/dev/refresh-java');
        assert.ok(refreshHit);
        assert.equal(refreshHit.method, 'POST');
        assert.equal(refreshHit.headers['x-deploy-token'], 'secret-refresh-token');

        const authHit = targetHits.find(h => h.url === '/api/auth/init');
        assert.ok(authHit);
        assert.equal(authHit.headers.origin, `http://localhost:${targetPort}`);
        assert.equal(authHit.headers.cookie, 'R1_SESSION_1=existing');

        const firstStartHit = targetHits.find(h => h.url === '/api/root/first-start-status?run_id=run-proxy-check');
        assert.ok(firstStartHit);
        assert.equal(firstStartHit.headers.origin, `http://localhost:${targetPort}`);
        assert.equal(firstStartHit.headers['x-deploy-token'], 'secret-first-start-token');

        assert.equal(appHits.length, 1);
        assert.equal(appHits[0].host, `localhost:${appServer.port}`);
    } finally {
        await Promise.all([targetServer.close(), appServer.close(), spyProxy.close()]);
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true});
    }
});

test('TSR207-02: Vite publication completes both deploy-state GET and deploy-js POST on an IPv4-only server under IPv6-first DNS and HTTP_PROXY', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-vite-publish-'));
    const proxyHits = [];
    const requests = [];
    let uploaded = null;

    const spyProxy = await startServer((req, res) => {
        proxyHits.push({method: req.method, url: req.url, headers: req.headers});
        res.writeHead(502, {'Content-Type': 'text/plain', Connection: 'close'});
        res.end('Unexpected proxy hit');
    });
    spyProxy.server.on('connect', (req, socket) => {
        proxyHits.push({method: req.method, url: req.url, headers: req.headers});
        socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    });

    const deployServer = await startServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        requests.push({method: req.method, url: req.url, headers: req.headers, bodyLength: body.length});
        if (req.method === 'GET' && req.url.startsWith('/api/root/deploy-state?')) {
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({
                environment: 'dev',
                database: 'fixture_dev',
                application: 'fixture.app',
                entry_point_id: 34200,
                schema: 'fixture',
                site_id: 2,
                request_mode: 'www',
                pg_version: '7',
                public_main: true,
            }));
            return;
        }
        if (req.method === 'POST' && req.url.startsWith('/api/root/deploy-js?')) {
            uploaded = body;
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({ok: 1}));
            return;
        }
        res.writeHead(404);
        res.end();
    });

    try {
        const project = path.join(work, 'repo');
        mkdirSync(path.join(project, 'common-resources'), {recursive: true});
        mkdirSync(path.join(project, 'fixture/app/public'), {recursive: true});
        mkdirSync(path.join(project, 'secrets'), {recursive: true});
        const registry = {
            version: 1,
            environments: {
                dev: {
                    database: 'fixture_dev',
                    authoringProfile: 'dev',
                    authoringPort: deployServer.port,
                    runtimeProfile: null,
                    runtimePort: null,
                    rootOrigin: null,
                },
            },
            assets: {},
            schemas: {
                fixture: {
                    name: 'Fixture',
                    sourcePath: 'fixture',
                    localNumber: 1,
                    targets: {dev: {authOrigin: null}},
                },
            },
            applications: {
                'fixture.app': {
                    name: 'Fixture App',
                    schema: 'fixture',
                    sourcePath: 'fixture/app',
                    siteId: 2,
                    requestMode: 'www',
                    authoring: {start: false, publish: false},
                    actions: ['start', 'publish'],
                    groups: [],
                    prepare: [],
                    assets: {publicDir: 'fixture/app/public', shared: null},
                    targets: {dev: {entryPointId: 34200, origin: null, profiles: ['dev']}},
                },
            },
        };
        writeFileSync(path.join(project, 'pom.xml'), '<project/>\n');
        writeFileSync(path.join(project, 'package.json'), JSON.stringify({name: 'fixture-repo', type: 'module'}) + '\n');
        writeFileSync(path.join(project, 'common-resources/typeser-demo-apps.json'), JSON.stringify(registry, null, 2) + '\n');
        writeFileSync(path.join(project, 'fixture/app/index.html'), '<!doctype html><script type="module" src="/main.js"></script>\n');
        writeFileSync(path.join(project, '.gitignore'), 'secrets/\n.local/\n');
        const git = args => execFileSync('git', args, {
            cwd: project,
            windowsHide: true,
            env: {
                ...process.env,
                GIT_AUTHOR_NAME: 'Test',
                GIT_AUTHOR_EMAIL: 'test@example.com',
                GIT_COMMITTER_NAME: 'Test',
                GIT_COMMITTER_EMAIL: 'test@example.com',
            },
        });
        git(['init']);
        git(['add', '.']);
        git(['commit', '-m', 'init']);
        writeFileSync(path.join(project, 'secrets/dev-secrets.json'), JSON.stringify({
            TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/fixture_dev',
            TYPESER_DATABASE_USER: 'fixture',
            TYPESER_DATABASE_PASSWORD: 'fixture',
            TYPESER_DEPLOY_TOKEN: 'publish-secret-token',
        }));

        const viteConfigUrl = pathToFileURL(path.join(repoRoot, 'src/tooling/vite-config.ts')).href;
        const publishScript = path.join(work, 'run-publish.mjs');
        writeFileSync(publishScript, [
            'import assert from "node:assert/strict";',
            'import dns from "node:dns";',
            'import {mkdirSync, writeFileSync} from "node:fs";',
            'import path from "node:path";',
            `import {createTypeSerViteConfig} from ${JSON.stringify(viteConfigUrl)};`,
            'dns.setDefaultResultOrder("ipv6first");',
            `const project = ${JSON.stringify(project)};`,
            'const config = await createTypeSerViteConfig({projectRoot: project, mode: "production", environment: "dev", application: "fixture.app"});',
            'const outDir = config.build.outDir;',
            'mkdirSync(outDir, {recursive: true});',
            'writeFileSync(path.join(outDir, "index.html"), "<!doctype html><h1>ok</h1>");',
            'writeFileSync(path.join(outDir, "main.js"), "console.log(1);");',
            'const deploy = config.plugins.find(plugin => plugin && typeof plugin === "object" && plugin.name === "custom-deploy");',
            'assert.ok(deploy, "Expected custom-deploy plugin when TYPESER_PUBLISH=1");',
            'await deploy.buildStart();',
            'deploy.writeBundle({}, {});',
            'await deploy.closeBundle();',
        ].join('\n') + '\n');

        const proxyUrl = `http://127.0.0.1:${spyProxy.port}`;
        await execFileAsync(process.execPath, ['--no-network-family-autoselection', publishScript], {
            cwd: path.join(project, 'fixture/app'),
            windowsHide: true,
            timeout: 10000,
            env: {
                ...process.env,
                TYPESER_PUBLISH: '1',
                NODE_USE_ENV_PROXY: '1',
                HTTP_PROXY: proxyUrl,
                http_proxy: proxyUrl,
                NO_PROXY: 'localhost',
                no_proxy: 'localhost',
            },
        });

        assert.deepEqual(proxyHits, [], 'Vite publication must never send X-Deploy-Token or bundles to HTTP_PROXY');
        assert.equal(requests.length, 2, 'Expected both deploy-state GET and deploy-js POST');
        assert.equal(requests[0].method, 'GET');
        assert.equal(requests[0].url, '/api/root/deploy-state?id=34200');
        assert.equal(requests[0].headers['x-deploy-token'], 'publish-secret-token');
        assert.equal(requests[0].headers.host, `localhost:${deployServer.port}`);

        assert.equal(requests[1].method, 'POST');
        assert.match(requests[1].url, /^\/api\/root\/deploy-js\?id=34200&uid=/);
        assert.equal(requests[1].headers['x-deploy-token'], 'publish-secret-token');
        assert.equal(requests[1].headers.host, `localhost:${deployServer.port}`);
        assert.ok(uploaded && uploaded.subarray(0, 4).toString('ascii') === 'R1B1');
        const manifestLength = uploaded.readUInt32BE(4);
        const manifest = JSON.parse(uploaded.subarray(8, 8 + manifestLength).toString('utf8'));
        assert.equal(manifest.version, 3);
        assert.equal(manifest.pg_version, '7');
        const names = manifest.files.map(file => file.name);
        assert.ok(names.includes('/index.html'));
        assert.ok(names.includes('/main.js'));
        assert.ok(names.includes('/.well-known/typeser-source-revision'));
        const expectedTotal = 8 + manifestLength + manifest.files.reduce((sum, file) => sum + file.size, 0);
        assert.equal(uploaded.length, expectedTotal);
    } finally {
        await Promise.all([deployServer.close(), spyProxy.close()]);
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true});
    }
});

test('TSR207-V04: first-start status probe resolves on HTTP 200 headers without waiting for a stalled HTML body, while JSON reads keep body timeout', async () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-local-http-headers-'));
    const pendingTimers = new Set();
    let appStreamClosed = false;
    let stalled205Closed = false;

    const appServer = await startDecadeProxyServer((req, res) => {
        res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
        res.write('<!doctype html><html><body>partial');
        // Delay completion past observeFirstStart's 10s AbortSignal timeout to verify header-level completion.
        const timer = setTimeout(() => {
            pendingTimers.delete(timer);
            if (!res.destroyed) res.end('</body></html>');
        }, 12_000);
        timer.unref();
        pendingTimers.add(timer);
        res.on('close', () => {
            appStreamClosed = true;
            clearTimeout(timer);
            pendingTimers.delete(timer);
        });
    });

    const targetServer = await startServer((req, res) => {
        if (req.url.startsWith('/api/root/first-start-status?run_id=')) {
            const runId = new URL(req.url, `http://localhost:${targetServer.port}`).searchParams.get('run_id');
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({
                ok: 1,
                runId,
                configurations: {
                    demo: {
                        confirmed: true,
                        code: 'confirmed_current',
                        serverOutcome: 'committed',
                        sourceOutcome: 'not_required',
                        observedInRun: true,
                        evidenceId: 'ev-v04',
                        database: {
                            systemIdentifier: '1', databaseOid: '1', schema: 'demo',
                            revision: '1', dbaRef: null, appUserRef: null, appUsers: 0,
                        },
                    },
                },
            }));
            return;
        }
        if (req.url === '/api/slow-json') {
            res.writeHead(200, {'Content-Type': 'application/json'});
            res.write('{"partial":');
            const timer = setTimeout(() => {
                pendingTimers.delete(timer);
                if (!res.destroyed) res.end('true}');
            }, 5_000);
            timer.unref();
            pendingTimers.add(timer);
            res.on('close', () => {
                clearTimeout(timer);
                pendingTimers.delete(timer);
            });
            return;
        }
        if (req.url === '/api/null-head') {
            res.writeHead(200, {'Content-Length': '5'});
            res.end();
            return;
        }
        if (req.url === '/api/null-204') { res.writeHead(204); res.end(); return; }
        if (req.url === '/api/null-205') { res.writeHead(205); res.end(); return; }
        if (req.url === '/api/stalled-205') {
            res.writeHead(205, {'Transfer-Encoding': 'chunked'});
            res.flushHeaders();
            const timer = setTimeout(() => {
                pendingTimers.delete(timer);
                if (!res.destroyed) res.end();
            }, 3_000);
            timer.unref();
            pendingTimers.add(timer);
            res.on('close', () => {
                stalled205Closed = true;
                clearTimeout(timer);
                pendingTimers.delete(timer);
            });
            return;
        }
        if (req.url === '/api/null-304') { res.writeHead(304); res.end(); return; }
        if (req.url === '/api/empty-200') {
            res.writeHead(200, {'Content-Length': '0'});
            res.end();
            return;
        }
        res.writeHead(404);
        res.end();
    });

    try {
        mkdirSync(path.join(work, 'common-resources'), {recursive: true});
        mkdirSync(path.join(work, 'secrets'), {recursive: true});
        const dbaEntry = appServer.entryPointId === 34000 ? 34020 : 34000;
        const registry = {
            version: 1,
            environments: {
                dev: {
                    database: 'fixture_dev',
                    authoringProfile: 'dev',
                    authoringPort: targetServer.port,
                    runtimeProfile: null,
                    runtimePort: null,
                    rootOrigin: null,
                },
            },
            assets: {},
            schemas: {
                demo: {
                    name: 'Demo',
                    sourcePath: 'demo',
                    localNumber: 1,
                    primaryApplication: 'demo.app',
                    targets: {dev: {authOrigin: null}},
                },
            },
            applications: {
                'demo.dba': {
                    name: 'Demo DBA',
                    schema: 'demo',
                    sourcePath: 'demo/dba',
                    siteId: 1,
                    requestMode: 'dba',
                    authoring: {start: true, publish: false},
                    actions: ['start'],
                    groups: [],
                    prepare: [],
                    assets: {publicDir: 'demo/dba', shared: null},
                    targets: {dev: {entryPointId: dbaEntry, origin: null, profiles: ['dev']}},
                },
                'demo.app': {
                    name: 'Demo App',
                    schema: 'demo',
                    sourcePath: 'demo/app',
                    siteId: 2,
                    requestMode: 'www',
                    authoring: {start: false, publish: false},
                    actions: ['start', 'publish'],
                    groups: [],
                    prepare: [],
                    assets: {publicDir: 'demo/app/public', shared: null},
                    targets: {dev: {entryPointId: appServer.entryPointId, origin: null, profiles: ['dev']}},
                },
            },
        };
        writeFileSync(path.join(work, 'pom.xml'), '<project/>\n');
        writeFileSync(path.join(work, 'common-resources/typeser-demo-apps.json'), JSON.stringify(registry));
        writeFileSync(path.join(work, 'secrets/dev-secrets.json'), JSON.stringify({
            TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:1/fixture_dev',
            TYPESER_DATABASE_USER: 'fixture',
            TYPESER_DATABASE_PASSWORD: 'fixture',
            TYPESER_DEPLOY_TOKEN: 'v04-test-token',
        }));

        const {observeFirstStart} = await import(pathToFileURL(path.join(repoRoot, 'src/tooling/launcher-first-start.ts')).href);
        const {LauncherPaths} = await import(pathToFileURL(path.join(repoRoot, 'src/tooling/launcher-paths.ts')).href);
        const {localHttpFetch} = await import(pathToFileURL(path.join(repoRoot, 'src/tooling/application/local-http.mjs')).href);

        const startedAt = Date.now();
        const coordinator = {
            runId: 'run-v04-headers',
            paths: new LauncherPaths(work),
            firstStartUrls: [],
            assertStartup() {},
            async startup(op) { return await op(); },
        };
        const observed = await observeFirstStart(coordinator, 5000, 50);
        const elapsedMs = Date.now() - startedAt;
        assert.equal(observed.status, 'complete');
        assert.equal(observed.applications[0].runtime.http, true);
        assert.ok(elapsedMs < 3000, `Expected header-level completion well below the 10s probe timeout, took ${elapsedMs}ms`);
        for (const end = Date.now() + 2000; !appStreamClosed && Date.now() < end;) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.equal(appStreamClosed, true, 'observeFirstStart must cancel the unneeded HTML response stream');

        // JSON reads must still enforce AbortSignal while reading a stalled response body.
        const controller = new AbortController();
        const slowStart = Date.now();
        const slow = await localHttpFetch(`http://localhost:${targetServer.port}/api/slow-json`, {signal: controller.signal});
        assert.equal(slow.status, 200);
        const bodyTimeout = new Error('JSON body timed out');
        const abortTimer = setTimeout(() => controller.abort(bodyTimeout), 200);
        try {
            await assert.rejects(slow.json(), error => error === bodyTimeout);
        } finally {
            clearTimeout(abortTimer);
        }
        assert.ok(Date.now() - slowStart < 2000, 'Stalled JSON body must abort promptly when signal fires');

        // TSR207-F04: localHttpFetch consumes a response body once and does not retain cached body buffers.
        const onceRes = await localHttpFetch(`http://localhost:${targetServer.port}/api/root/first-start-status?run_id=run-v04-headers`);
        assert.equal(onceRes.bodyUsed, false);
        const oncePayload = await onceRes.json();
        assert.equal(oncePayload.ok, 1);
        assert.equal(onceRes.bodyUsed, true);
        await assert.rejects(onceRes.text(), TypeError);
        await assert.rejects(onceRes.json(), TypeError);
        await onceRes.body.cancel();

        // TSR207-N05: explicitly cancelling an unread local HTTP response marks bodyUsed = true, matching native fetch.
        const cancelledRes = await localHttpFetch(`http://localhost:${targetServer.port}/api/root/first-start-status?run_id=run-v04-headers`);
        assert.equal(cancelledRes.status, 200);
        assert.equal(cancelledRes.bodyUsed, false);
        await cancelledRes.body.cancel();
        assert.equal(cancelledRes.bodyUsed, true);
        await assert.rejects(cancelledRes.text(), TypeError);
        await assert.rejects(cancelledRes.json(), TypeError);

        // TSR207-J04: HEAD and null-body statuses (204, 205, 304) return body: null with bodyUsed === false
        // and readable empty content matching native fetch, while empty GET 200 retains a cancellable body stream.
        for (const [method, endpoint, expectedStatus] of [
            ['HEAD', '/api/null-head', 200],
            ['GET', '/api/null-204', 204],
            ['GET', '/api/null-205', 205],
            ['GET', '/api/null-304', 304],
        ]) {
            const nullRes = await localHttpFetch(`http://localhost:${targetServer.port}${endpoint}`, {method, redirect: 'error'});
            assert.equal(nullRes.status, expectedStatus);
            assert.equal(nullRes.body, null, `${method} ${expectedStatus} must have body === null`);
            await nullRes.body?.cancel();
            assert.equal(nullRes.bodyUsed, false, `${method} ${expectedStatus} must keep bodyUsed === false after body?.cancel()`);
            assert.equal(await nullRes.text(), '');
            assert.equal(nullRes.bodyUsed, false);
            assert.equal((await nullRes.arrayBuffer()).byteLength, 0);
            await assert.rejects(nullRes.json(), SyntaxError);
        }
        const empty200 = await localHttpFetch(`http://localhost:${targetServer.port}/api/empty-200`);
        assert.equal(empty200.status, 200);
        assert.notEqual(empty200.body, null, 'Empty GET 200 must keep a non-null body stream');
        assert.equal(empty200.bodyUsed, false);
        await empty200.body.cancel();
        assert.equal(empty200.bodyUsed, true);
        await assert.rejects(empty200.text(), TypeError);

        // TSR207-M03: aborting a chunked HTTP 205 (body === null) while the server holds the terminating chunk
        // must close the underlying socket immediately so a child Node process exits promptly with code 0.
        const localHttpUrl = pathToFileURL(path.join(repoRoot, 'src/tooling/application/local-http.mjs')).href;
        const abort205Script = path.join(work, 'abort-stalled-205.mjs');
        writeFileSync(abort205Script, [
            'import assert from "node:assert/strict";',
            `import {localHttpFetch} from ${JSON.stringify(localHttpUrl)};`,
            'const controller = new AbortController();',
            `const response = await localHttpFetch("http://localhost:${targetServer.port}/api/stalled-205", {signal: controller.signal});`,
            'assert.equal(response.status, 205);',
            'assert.equal(response.body, null);',
            'assert.equal(response.bodyUsed, false);',
            'setTimeout(() => controller.abort(), 80);',
        ].join('\n') + '\n');
        const childStart = Date.now();
        await execFileAsync(process.execPath, [abort205Script], {cwd: repoRoot, windowsHide: true, timeout: 2000});
        const childElapsed = Date.now() - childStart;
        assert.ok(childElapsed < 1500, `Child process stalled on aborted chunked HTTP 205 (${childElapsed}ms)`);
        for (const end = Date.now() + 1000; !stalled205Closed && Date.now() < end;) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.equal(stalled205Closed, true, 'Aborting chunked HTTP 205 must close the server socket immediately');
    } finally {
        for (const timer of pendingTimers) clearTimeout(timer);
        await Promise.all([targetServer.close(), appServer.close()]);
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true});
    }
});
