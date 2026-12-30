import {releaseDirectory} from '../../../scripts/release-directory.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {withDev} from './create-dev-session.mjs';
import {withWindowsConsoleCheck} from './windows-console-check.mjs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {freePort} from '../../../packages/create-typeser/lib/project.mjs';
import {dataPath, pgProgram, startDatabase, stopDatabase} from '../../tooling/application/database.mjs';

async function check() {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const json = file => JSON.parse(readFileSync(file, 'utf8'));
    const pins = json(path.join(root, 'package.json')).devDependencies;
    const previous = process.argv.slice(2).map(file => realpathSync(file));
    assert.ok(previous.length === 0 || previous.length === 2, 'For an upgrade pass the previous initializer and platform archives');
    const release = releaseDirectory(root);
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
    if (process.env.TYPESER_TEST_CONSOLE_PROBE) assert.match(output, /Verified shared PostgreSQL console/);
    const manifest = json(path.join(app, 'package.json'));
    assert.equal(realpathSync(path.resolve(app, manifest.dependencies.typeser.slice(5))), realpathSync(archive));
    assert.ok(existsSync(path.join(app, 'java/pom.xml')) && existsSync(path.join(app, 'node_modules/typeser/solutions.demo/demo_typeser/md.tsx')));
    for (const id of ['qrcode','@modelcontextprotocol/client','@modelcontextprotocol/core','@modelcontextprotocol/ext-apps']) assert.ok(!manifest.dependencies[id] && !existsSync(path.join(app,'node_modules',id)), id)
    assert.equal(manifest.scripts.dev, 'typeser dev');
    assert.equal(manifest.scripts.build, 'typeser build sample_app.app');
    const instructions = readFileSync(path.join(app, 'AGENTS.md'), 'utf8');
    assert.ok(instructions.includes('solutions/sample_app/'));
    const examples = 'node_modules/typeser/docs/application-examples.md';
    assert.ok(instructions.includes('](' + examples + ')') && existsSync(path.join(app, examples)));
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
    assert.equal(readFileSync(path.join(app, 'AGENTS.md'), 'utf8'), instructions);
    assert.match(run(client, ['create', 'typeser', '.'], '', 1), /already contains files/);
    run(app, ['run', 'typecheck']);
    run(app, ['run', 'build']);
    assert.match(readFileSync(path.join(app, 'dist/index.html'), 'utf8'), /<title>sample-app<\/title>/);
    assert.ok(!existsSync(path.join(app, 'app/dist')));

    const devOutput = await withDev(app, npm, async () => {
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
        const failedAttach = run(client, attach, answers, 1);
        // The password prompt also appears when setup fails before it reaches PostgreSQL.
        assert.match(failedAttach, /password authentication failed/i);
        const extras = path.join(work, 'Attach app');
        const pending = json(path.join(extras, '.local/create-typeser.json'));
        assert.equal(pending.mode, 'existing');
        assert.ok(!pending.ready);
        assert.match(run(client, attach, password + '\n'), /Application ready/);
        const deps = json(path.join(extras,'package.json')).dependencies
        const versions = json(path.join(extras,'node_modules/typeser/package.json')).peerDependencies
        for (const id of Object.keys(versions)) {
            assert.equal(deps[id], pins[id], id);
            assert.ok(versions[id].split(' || ').includes(deps[id]), id);
        }
        run(extras,['run','build'])
        const after = await (await fetch('http://localhost:' + registry.environments.dev.authoringPort + '/api/health-status')).json();
        assert.deepEqual(after.apps, health.apps);
    });
    if (process.env.TYPESER_TEST_CONSOLE_PROBE) assert.match(devOutput, /Verified shared PostgreSQL console/);
    for (const port of [state.port, state.base, state.base + 1, state.base + 20, state.base + 21, state.base + 32])
        assert.equal(await freePort(port), true, 'A development process still owns port ' + port);
    const mcpPackages = ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps'];
    const training = path.join(work, 'demo-typeser');
    const withDemoNoMcp = ['create', 'typeser', '../demo-typeser', '--', '--platform', archive, '--with-demo'];
    const demoTools = [path.resolve(app, state.javaHome), path.resolve(app, state.pgBin)];
    const trainingOutput = run(client, withDemoNoMcp, ['', ...demoTools, '', '', '', '', password, ''].join('\n'));
    assert.match(trainingOutput, /First Save to PG committed for ts_demo_typeser\./);
    assert.match(trainingOutput, /First Save to PG committed for demo_typeser\./);
    const trainingState = json(path.join(training, '.local/create-typeser.json'));
    assert.equal(trainingState['with-mcp'], false);
    const trainingRegistry = json(path.join(training, 'typeser-apps.json'));
    assert.equal(trainingRegistry.schemas.ts_demo_typeser.sourcePath, 'solutions/ts_demo_typeser');
    assert.equal(trainingRegistry.schemas.demo_typeser.sourcePath, 'node_modules/typeser/solutions.demo/demo_typeser');
    assert.ok(!existsSync(path.join(training, 'solutions/demo_typeser')));
    const trainingManifest = json(path.join(training, 'package.json'));
    const peerVersions = json(path.join(training, 'node_modules/typeser/package.json')).peerDependencies;
    assert.equal(trainingManifest.typeser.mcp, false);
    assert.equal(trainingManifest.dependencies.qrcode, peerVersions.qrcode);
    for (const id of mcpPackages) {
        assert.ok(!trainingManifest.dependencies[id] && !existsSync(path.join(training, 'node_modules', id)), id + ' must stay absent when MCP is disabled');
    }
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
        const warehousePort = trainingRegistry.applications['demo_typeser.warehouse'].targets.dev.entryPointId + 1;
        const warehouse = await fetch('http://localhost:' + warehousePort + '/');
        assert.equal(warehouse.status, 200);
        const integrationOrigin = 'http://localhost:' + (trainingRegistry.applications['demo_typeser.integration'].targets.dev.entryPointId + 1);
        for (const route of ['/', '/?token=1']) {
            const disabledPage = await fetch(integrationOrigin + route);
            assert.equal(disabledPage.status, 503, 'Disabled MCP site ' + route);
            assert.match(await disabledPage.text(), /MCP is disabled for this project\./, route);
        }
        const disabledDiscovery = await fetch(integrationOrigin + '/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai');
        assert.equal(disabledDiscovery.status, 503);
        assert.equal((await disabledDiscovery.json()).error, 'MCP is disabled for this project.');
        const disabledApi = await fetch(integrationOrigin + '/api/runtime-mcp/open-ai', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {}}),
        });
        assert.equal(disabledApi.status, 503);
        assert.equal((await disabledApi.json()).error, 'MCP is disabled for this project.');
    });

    const trainingMcp = path.join(work, 'demo-typeser-mcp');
    const withDemoMcp = ['create', 'typeser', '../demo-typeser-mcp', '--', '--platform', archive, '--with-demo', '--with-mcp'];
    const trainingMcpOutput = run(client, withDemoMcp, ['', ...demoTools, '', '', '', '', password, ''].join('\n'));
    assert.match(trainingMcpOutput, /First Save to PG committed for demo_typeser\./);
    const trainingMcpState = json(path.join(trainingMcp, '.local/create-typeser.json'));
    assert.equal(trainingMcpState['with-mcp'], true);
    const trainingMcpManifest = json(path.join(trainingMcp, 'package.json'));
    assert.equal(trainingMcpManifest.typeser.mcp, true);
    for (const id of Object.keys(peerVersions)) {
        const version = pins[id];
        assert.ok(peerVersions[id].split(' || ').includes(version), id);
        assert.equal(trainingMcpManifest.dependencies[id], version, id);
        assert.equal(json(path.join(trainingMcp, 'node_modules', id, 'package.json')).version, version, id + ' installed version');
    }
    const trainingMcpRegistry = json(path.join(trainingMcp, 'typeser-apps.json'));
    for (const site of ['app', 'warehouse', 'integration']) {
        const key = 'demo_typeser.' + site;
        assert.ok(trainingMcpRegistry.applications[key], key);
        run(trainingMcp, ['exec', '--', 'typeser', 'build', key]);
    }
    await withDev(trainingMcp, npm, async () => {
        const integrationOrigin = 'http://localhost:' + (trainingMcpRegistry.applications['demo_typeser.integration'].targets.dev.entryPointId + 1);
        const authOrigin = 'http://localhost:' + (trainingMcpRegistry.applications['demo_typeser.auth'].targets.dev.entryPointId + 1);
        for (const [route, marker] of [['/', /main\.tsx/], ['/main.tsx', /openRequestWidget\$/]]) {
            const response = await fetch(integrationOrigin + route);
            assert.equal(response.status, 200, 'Enabled MCP site ' + route);
            assert.match(await response.text(), marker, route);
        }
        const discovery = await fetch(integrationOrigin + '/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai');
        assert.equal(discovery.status, 200);
        const resource = await discovery.json();
        assert.equal(resource.resource, integrationOrigin + '/api/runtime-mcp/open-ai');
        assert.deepEqual(resource.authorization_servers, [authOrigin]);
        assert.ok(resource.scopes_supported?.includes('mcp:call'));

        const token = randomBytes(32).toString('hex');
        const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
        const pg = path.resolve(trainingMcp, trainingMcpState.pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql');
        const resourceUri = integrationOrigin + '/api/runtime-mcp/open-ai';
        const seedSql = [
            'SET search_path = demo_typeser, pg_temp;',
            "INSERT INTO a_auth_oauth_client (client_id, redirect_uri, resource, site_id, request_mode, scope) VALUES ('mcp-acceptance-client', 'http://127.0.0.1/callback', '" + resourceUri + "', 3, 'www', 'mcp:call');",
            "WITH actor AS (SELECT id, version FROM a_auth_user WHERE email = '1@localhost'),",
            "sess AS (INSERT INTO a_auth_session (id, owner, site_id, token_hash, expire, version) SELECT a_uuid_v7('0002'), id, 3, decode('" + tokenHash + "', 'hex'), now() + interval '1 hour', version FROM actor RETURNING id)",
            "INSERT INTO a_auth_oauth_request (id, client_id, redirect_uri, resource, site_id, request_mode, scope, state, code_challenge, login_hash, expires_at, session_id)",
            "SELECT gen_random_uuid(), 'mcp-acceptance-client', 'http://127.0.0.1/callback', '" + resourceUri + "', 3, 'www', 'mcp:call', 'acceptance', repeat('A', 43), decode(repeat('0', 64), 'hex'), now() + interval '1 hour', id FROM sess;",
        ].join(' ');
        const seeded = spawnSync(pg, ['-X', '-qwAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(trainingMcpState.port),
            '-U', trainingMcpState.user, '-d', trainingMcpState.database, '-c', seedSql],
            {encoding: 'utf8', windowsHide: true, env: {...process.env, PGPASSWORD: password}});
        assert.equal(seeded.status, 0, seeded.stderr);

        const mcpClientMod = await import(pathToFileURL(path.join(trainingMcp, 'node_modules/@modelcontextprotocol/client/dist/index.mjs')).href);
        const mcpClient = new mcpClientMod.Client({name: 'typeser-acceptance', version: '1.0.0'});
        const transport = new mcpClientMod.StreamableHTTPClientTransport(new URL(resourceUri), {
            requestInit: {headers: {Authorization: 'Bearer ' + token}},
        });
        try {
            await mcpClient.connect(transport);
            const listed = await mcpClient.listTools();
            const toolNames = listed.tools.map(tool => tool.name);
            assert.ok(toolNames.includes('get_request') && toolNames.includes('open_request_widget'), toolNames.join(','));
            const created = await mcpClient.callTool({name: 'create_request', arguments: {title: 'MCP acceptance request'}});
            assert.ok(!created.isError && created.structuredContent?.request, JSON.stringify(created));
            const fetched = await mcpClient.callTool({name: 'get_request', arguments: {request: created.structuredContent.request}});
            assert.ok(!fetched.isError, JSON.stringify(fetched));
            assert.equal(fetched.structuredContent?.request, created.structuredContent.request);
            assert.equal(fetched.structuredContent?.title, 'MCP acceptance request');
            const widget = await mcpClient.callTool({
                name: 'open_request_widget',
                arguments: {action: 'new'},
                _meta: {'openai/session': 'acceptance-conversation'},
            });
            assert.ok(!widget.isError, JSON.stringify(widget));
            assert.equal(widget.structuredContent?.action, 'new');
            assert.match(String(widget.structuredContent?.actor ?? ''), /^[0-9a-f-]{36}$/);
            assert.match(String(widget._meta?.['r1/widgetOpening']?.scope ?? ''), /^[0-9a-f]{64}$/);
            assert.equal(widget._meta?.['r1/widgetOpening']?.generation, '1');
        } finally {
            await mcpClient.close();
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
        const psql = (...args) => {
            const result = spawnSync(pgProgram(legacy, oldState, 'psql'), ['-X', '-qwAt', '-v', 'ON_ERROR_STOP=1',
                '-h', '127.0.0.1', '-p', String(oldState.port), '-U', oldState.user, '-d', oldState.database, ...args],
                {encoding: 'utf8', windowsHide: true, env: {...process.env, PGPASSWORD: password}});
            if (result.error) throw result.error;
            assert.equal(result.status, 0, result.stderr);
            return result.stdout.trim();
        };
        const sql = statement => psql('-c', statement);
        const identify = () => JSON.parse(sql(`SELECT json_build_object(
            'system_id', (SELECT system_identifier::text FROM pg_control_system()),
            'server_ip', inet_server_addr()::text, 'server_port', inet_server_port(),
            'db_name', d.datname, 'db_oid', d.oid, 'db_owner', pg_get_userbyid(d.datdba),
            'schema_name', n.nspname, 'schema_oid', n.oid, 'type_oid', t.oid)
            FROM pg_database d, pg_namespace n JOIN pg_type t ON t.typnamespace=n.oid
            WHERE d.datname=current_database() AND n.nspname='existing_app' AND t.typname='a_type_typ'`));
        let ref, target;
        await withDev(legacy, npm, () => {
            assert.equal(realpathSync(sql('SHOW data_directory')), dataPath(legacy));
            target = identify();
            assert.equal(target.db_owner, oldState.user);
            assert.equal(target.db_name, oldState.database);
            assert.equal(target.server_ip, '127.0.0.1/32');
            assert.equal(target.server_port, Number(oldState.port));
            ref = sql("UPDATE existing_app.app_user SET description$ = 'Before upgrade' WHERE description$ = '1@localhost' RETURNING ref$");
            assert.match(ref, /^[0-9a-f-]{36}$/);
        });
        const sources = [modern ? path.join('solutions', oldState.schema, 'md.tsx') : 'md.tsx', 'java/pom.xml', 'typeser-apps.json'];
        const originals = sources.map(file => readFileSync(path.join(legacy, file), 'utf8'));
        run(legacy, ['install', '--no-audit', '--no-fund', archive]);
        assert.notEqual(version(), from);
        const candidate = json(path.join(root, 'package.json'));
        assert.equal(version(), candidate.version);
        const hostFile = path.join(legacy, 'node_modules/@typeser/java-host/package.json');
        const installed = existsSync(hostFile) ? json(hostFile).version : undefined;
        const probe = ['exec', '--offline', '--', 'typeser', 'host', 'dev', '--dry-run'];
        if (installed !== candidate.typeserHost) {
            const hint = 'Run npm install --save-exact @typeser/java-host@' + candidate.typeserHost;
            assert.ok(run(legacy, probe, '', 1).includes(hint), 'Expected ' + hint);
            const hostArchive = path.join(release, 'typeser-java-host-' + candidate.typeserHost + '.tgz');
            run(legacy, ['install', '--no-audit', '--no-fund', hostArchive]);
        }
        const host = JSON.parse(run(legacy, probe));
        assert.equal(host.mode, 'binary');
        assert.equal(host.typeserHost, candidate.typeserHost);
        assert.ok(existsSync(host.jar));
        console.log('PASS: Java host ' + (installed === host.typeserHost ? 'reused ' : 'installed ') + host.typeserHost);
        // Exercise the packaged DBA script with the application stopped. Each step needs a fresh session.
        const owner = {};
        assert.equal(startDatabase(legacy, oldState, owner), true);
        try {
            assert.deepEqual(identify(), target);
            const args = Object.entries(target).flatMap(([key, value]) => ['-v', key + '=' + value]);
            for (const [name, action, last] of [
                ['add-exchange-plan.sql', 'append_exchange_plan', 'md_exchange_plan'],
                ['add-accounting-register.sql', 'append_accounting_register', 'md_accounting_register'],
            ]) {
                const script = path.join(legacy, 'node_modules/typeser/src/sql/migrations', name);
                const migrate = mode => JSON.parse(psql(...args, '-v', 'mode=' + mode, '-v', 'profile=dev',
                    '-c', "SET typeser.environment='dev'", '-f', script));
                const before = migrate('check');
                assert.equal(before.publication, 1);
                assert.equal(before.target_labels.at(-1), last);
                if (before.action === action) {
                    const applied = migrate('apply');
                    assert.equal(applied.action, 'applied');
                    assert.deepEqual(applied.target_labels, before.target_labels);
                } else {
                    assert.equal(before.action, 'already_updated');
                }
                assert.deepEqual(migrate('check'), {...before, action: 'already_updated'});
                assert.deepEqual(identify(), target);
                console.log('PASS: PostgreSQL ' + name + ' ' + before.action + ', unchanged type and publication.');
            }
        } finally {
            stopDatabase(legacy, oldState, owner);
        }
        await withDev(legacy, npm, () => {
            run(legacy, ['run', 'save:pg']);
            assert.equal(sql('SELECT pg_version FROM existing_app.a_runtime_publication'), '2');
            assert.equal(sql("SELECT description$ FROM existing_app.app_user WHERE ref$ = '" + ref + "'"), 'Before upgrade');
        });
        assert.deepEqual(sources.map(file => readFileSync(path.join(legacy, file), 'utf8')), originals);
        console.log('PASS: npm ' + from + ' -> ' + version() + ', same PostgreSQL application row after restart and Save to PG.');
    }
    assert.equal(realpathSync(path.dirname(work)), realpathSync(base));
    rmSync(work, {recursive: true});
    console.log('PASS: local npm create with and without the bundled demo (MCP disabled and enabled), first PG publication, repeat setup, existing database, Save to TS/Sites, typecheck, demo builds, MCP client tool replies (create_request, get_request, open_request_widget) and shutdown.');
}

withWindowsConsoleCheck(check).catch(error => { console.error(error.message); process.exitCode = 1; });
