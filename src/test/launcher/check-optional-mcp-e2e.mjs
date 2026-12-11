import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer, request as httpRequest} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import zlib from 'node:zlib';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {startDatabase, stopDatabase} from '../../tooling/application/database.mjs';
import {isProjectMcpEnabled} from '../../tooling/application/mcp.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

async function until(check, timeoutMs = 45000, stepMs = 100) {
    const deadline = Date.now() + timeoutMs;
    let lastError;
    while (Date.now() < deadline) {
        try {
            const value = await check();
            if (value) return value;
        } catch (error) {
            lastError = error;
        }
        await delay(stepMs);
    }
    throw lastError ?? new Error('Timed out waiting for condition');
}

function findBrowserExecutable() {
    const executable = [
        process.env.CHROME_BIN,
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        '/usr/bin/chromium',
        '/usr/bin/google-chrome',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].find(file => file && existsSync(file));
    assert.ok(executable, 'Chromium/Chrome/Edge executable is required for MCP-R07 browser verification');
    return executable;
}

function runNpm(cwd, npmExecPath, args, input = '', expected = 0, password = '') {
    const result = spawnSync(process.execPath, [npmExecPath, ...args], {
        cwd,
        input,
        encoding: 'utf8',
        windowsHide: true,
        timeout: args[0] === 'create' ? 900000 : 300000,
        env: {...process.env, npm_execpath: npmExecPath},
    });
    if (result.error) throw result.error;
    const output = (result.stdout ?? '') + (result.stderr ?? '');
    if (password) assert.ok(!output.includes(password), 'Password leaked in output');
    assert.equal(result.status, expected, output.slice(-3200));
    return output;
}

function runPsql(appDir, state, password, sql) {
    const pg = path.resolve(appDir, state.pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql');
    const result = spawnSync(pg, [
        '-X', '-qwAt', '-v', 'ON_ERROR_STOP=1',
        '-h', '127.0.0.1', '-p', String(state.port),
        '-U', state.user, '-d', state.database,
        '-c', sql,
    ], {
        encoding: 'utf8',
        windowsHide: true,
        env: {...process.env, PGPASSWORD: password},
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return (result.stdout ?? '').trim();
}

function rawHttp({url, method = 'GET', headers = {}, body}) {
    return new Promise((resolve, reject) => {
        const target = new URL(url);
        const req = httpRequest({
            hostname: target.hostname,
            port: target.port,
            path: target.pathname + target.search,
            method,
            headers,
        }, res => {
            const chunks = [];
            res.on('error', reject);
            res.on('data', chunk => chunks.push(Buffer.from(chunk)));
            res.on('end', () => {
                const rawHeaders = [];
                for (let i = 0; i < res.rawHeaders.length; i += 2) {
                    rawHeaders.push({name: res.rawHeaders[i], value: res.rawHeaders[i + 1]});
                }
                resolve({
                    status: res.statusCode ?? 0,
                    statusText: res.statusMessage ?? '',
                    headers: res.headers,
                    rawHeaders,
                    body: Buffer.concat(chunks),
                });
            });
        });
        req.on('error', reject);
        if (body !== undefined && body !== null) req.write(body);
        req.end();
    });
}

async function uploadBuiltBundle({distDir, deployOrigin, deployToken, entryPointId, extraHeaders = {}, extraFiles = []}) {
    const stateResp = await rawHttp({
        url: `${deployOrigin}/api/root/deploy-state?id=${entryPointId}`,
        headers: {'X-Deploy-Token': deployToken, ...extraHeaders},
    });
    assert.equal(stateResp.status, 200, `deploy-state failed: ${stateResp.status} ${stateResp.body.toString('utf8')}`);
    const state = JSON.parse(stateResp.body.toString('utf8'));
    assert.equal(state.public_main, true, 'demo_typeser.integration must be public_main');
    const files = readdirSync(distDir, {recursive: true}).map(String).sort();
    const indexEntry = files.map(f => f.replaceAll('\\', '/')).find(f => /^index-[^/]+\.mjs$/.test(f));
    const renamedMain = indexEntry ? 'main-' + indexEntry.slice('index-'.length) : null;
    const prepared = [];
    for (const file of files) {
        if (file.split(path.sep)[0] === '.vite') continue;
        const fullPath = path.join(distDir, file);
        if (!statSync(fullPath).isFile()) continue;
        let rel = file.replaceAll('\\', '/');
        let raw = readFileSync(fullPath);
        if (renamedMain && rel === indexEntry) rel = renamedMain;
        if (renamedMain && rel === 'index.html') {
            raw = Buffer.from(raw.toString('utf8').replaceAll('/' + indexEntry, '/' + renamedMain), 'utf8');
        }
        const doGZip = /\.(?:mjs|js|css|html)$/i.test(rel);
        const data = doGZip ? zlib.gzipSync(raw) : raw;
        prepared.push({
            name: '/' + rel,
            secret: false,
            size: data.length,
            sha256: createHash('sha256').update(data).digest('hex'),
            data,
        });
    }
    for (const extra of extraFiles) {
        const raw = Buffer.isBuffer(extra.data) ? extra.data : Buffer.from(extra.data, 'utf8');
        const doGZip = /\.(?:mjs|js|css|html)$/i.test(extra.name);
        const data = doGZip ? zlib.gzipSync(raw) : raw;
        prepared.push({
            name: extra.name.startsWith('/') ? extra.name : '/' + extra.name,
            secret: false,
            size: data.length,
            sha256: createHash('sha256').update(data).digest('hex'),
            data,
        });
    }
    const revision = '0'.repeat(40);
    const revBytes = Buffer.from(revision, 'ascii');
    prepared.push({
        name: '/.well-known/typeser-source-revision',
        secret: false,
        size: revBytes.length,
        sha256: createHash('sha256').update(revBytes).digest('hex'),
        data: revBytes,
    });
    const manifest = Buffer.from(JSON.stringify({
        version: 3,
        pg_version: String(state.pg_version),
        git_sha: revision,
        files: prepared.map(({name, secret, size, sha256}) => ({name, secret, size, sha256})),
    }), 'utf8');
    const header = Buffer.alloc(8);
    header.write('R1B1', 0, 'ascii');
    header.writeUInt32BE(manifest.length, 4);
    const payload = Buffer.concat([header, manifest, ...prepared.map(f => f.data)]);
    const deployResp = await rawHttp({
        url: `${deployOrigin}/api/root/deploy-js?id=${entryPointId}&uid=${randomUUID()}`,
        method: 'POST',
        headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(payload.length),
            'X-Deploy-Token': deployToken,
            ...extraHeaders,
        },
        body: payload,
    });
    assert.ok(deployResp.status >= 200 && deployResp.status < 300,
        `deploy-js failed: ${deployResp.status} ${deployResp.body.toString('utf8')}`);
    return state;
}

async function startDirectJavaJar(appDir, state, registry, extraArgs = []) {
    const javaExe = path.resolve(appDir, state.javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    const jar = path.join(appDir, 'node_modules/@typeser/java-host/typeser-host.jar');
    const platform = path.join(appDir, 'node_modules/typeser');
    assert.ok(existsSync(jar), 'Host JAR missing: ' + jar);
    const logs = [];
    const child = spawn(javaExe, [
        '-Dtypeser.project-root=' + appDir,
        '-Dtypeser.platform-root=' + platform,
        '-Dspring.profiles.active=dev',
        '-jar', jar,
        ...extraArgs,
    ], {
        cwd: appDir,
        env: {...process.env},
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });
    child.stdout.on('data', chunk => logs.push(chunk.toString('utf8')));
    child.stderr.on('data', chunk => logs.push(chunk.toString('utf8')));
    const exited = new Promise(resolve => child.once('exit', code => resolve(code)));
    const healthUrl = `http://127.0.0.1:${registry.environments.dev.authoringPort}/api/health-status`;
    try {
        await until(async () => {
            if (child.exitCode !== null) throw new Error('Direct Java host exited early:\n' + logs.join('').slice(-3000));
            const resp = await fetch(healthUrl).catch(() => null);
            return resp && resp.ok ? await resp.json() : null;
        }, 60000, 200);
    } catch (error) {
        await stopProcess(child, exited);
        throw new Error(`${error.message}\nJava logs:\n${logs.join('').slice(-4000)}`);
    }
    return {
        child,
        logs,
        async stop() { await stopProcess(child, exited); },
    };
}

async function stopProcess(child, exited) {
    if (!child || child.exitCode !== null) return;
    if (process.platform === 'win32') {
        spawnSync(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
            {windowsHide: true, stdio: 'ignore'});
    } else {
        try { child.kill('SIGTERM'); } catch {}
    }
    await Promise.race([exited, delay(5000)]);
}

async function withCdpBrowser(fn) {
    const executable = findBrowserExecutable();
    const profile = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-cdp-'));
    const proc = spawn(executable, [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--disable-extensions',
        '--disable-background-networking',
        '--remote-debugging-port=0',
        '--user-data-dir=' + profile,
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        'about:blank',
    ], {stdio: 'ignore', windowsHide: true});
    const exited = new Promise(resolve => proc.once('exit', resolve));
    let ws;
    try {
        const port = await until(async () => {
            const p = path.join(profile, 'DevToolsActivePort');
            if (!existsSync(p)) return '';
            return readFileSync(p, 'utf8').split(/\r?\n/)[0]?.trim() || '';
        }, 30000, 100);
        const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const pageTab = tabs.find(t => t.type === 'page');
        assert.ok(pageTab, 'No page tab found in headless browser');
        ws = new WebSocket(pageTab.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

        const pending = new Map();
        const listeners = new Set();
        let seq = 0;
        ws.onmessage = ({data}) => {
            const msg = JSON.parse(data);
            if (msg.id && pending.has(msg.id)) {
                const {resolve, reject} = pending.get(msg.id);
                pending.delete(msg.id);
                if (msg.error) reject(new Error(msg.error.message));
                else resolve(msg.result);
                return;
            }
            for (const listener of listeners) listener(msg);
        };
        const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
            const id = ++seq;
            pending.set(id, {resolve, reject});
            ws.send(JSON.stringify(sessionId ? {id, method, params, sessionId} : {id, method, params}));
        });
        const onEvent = handler => {
            listeners.add(handler);
            return () => listeners.delete(handler);
        };
        const evaluate = async (expression, sessionId) => {
            const {result, exceptionDetails} = await send('Runtime.evaluate', {
                expression,
                awaitPromise: true,
                returnByValue: true,
            }, sessionId);
            if (exceptionDetails) {
                throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
            }
            return result.value;
        };
        return await fn({send, onEvent, evaluate});
    } finally {
        try { ws?.close(); } catch {}
        await stopProcess(proc, exited);
        rmSync(profile, {recursive: true, force: true});
    }
}

async function seedOauthBearer(appDir, state, password, resourceUri) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
    const clientId = 'mcp-e2e-' + randomBytes(6).toString('hex');
    const sql = [
        'SET search_path = demo_typeser, pg_temp;',
        `INSERT INTO a_auth_oauth_client (client_id, redirect_uri, resource, site_id, request_mode, scope) VALUES ('${clientId}', 'http://127.0.0.1/callback', '${resourceUri}', 3, 'www', 'mcp:call');`,
        "WITH actor AS (SELECT id, version FROM a_auth_user WHERE email = '1@localhost'),",
        `sess AS (INSERT INTO a_auth_session (id, owner, site_id, token_hash, expire, version) SELECT a_uuid_v7('0002'), id, 3, decode('${tokenHash}', 'hex'), now() + interval '1 hour', version FROM actor RETURNING id)`,
        "INSERT INTO a_auth_oauth_request (id, client_id, redirect_uri, resource, site_id, request_mode, scope, state, code_challenge, login_hash, expires_at, session_id)",
        `SELECT gen_random_uuid(), '${clientId}', 'http://127.0.0.1/callback', '${resourceUri}', 3, 'www', 'mcp:call', 'e2e', repeat('A', 43), decode(repeat('0', 64), 'hex'), now() + interval '1 hour', id FROM sess;`,
    ].join(' ');
    runPsql(appDir, state, password, sql);
    return token;
}

async function main() {
    const npmExecPath = process.env.npm_execpath
        || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    assert.ok(existsSync(npmExecPath), 'npm-cli.js not found: ' + npmExecPath);
    const detected = {java: detectedBin('java'), pg: detectedBin('postgresql')};
    assert.ok(detected.java && detected.pg, 'Local JDK 21-26 and PostgreSQL 18+ are required');

    const releaseDir = path.join(repoRoot, '.local/npm-release');
    const createTgz = path.join(releaseDir, `create-typeser-${readJson(path.join(repoRoot, 'packages/create-typeser/package.json')).version}.tgz`);
    const platformTgz = path.join(releaseDir, `typeser-${readJson(path.join(repoRoot, 'package.json')).version}.tgz`);
    assert.ok(existsSync(createTgz) && existsSync(platformTgz), 'Pack create-typeser and typeser release archives first');

    const tempBase = realpathSync.native(tmpdir());
    assert.ok(!tempBase.startsWith(repoRoot + path.sep), 'Must run outside platform checkout');
    const work = mkdtempSync(path.join(tempBase, 'typeser-mcp-e2e-'));
    const password = randomBytes(16).toString('hex');

    try {
        const clientDir = path.join(work, 'client');
        mkdirSync(clientDir);
        writeJson(path.join(clientDir, 'package.json'), {name: 'mcp-e2e-client', private: true});
        runNpm(clientDir, npmExecPath, ['install', '--no-save', '--no-audit', '--no-fund', createTgz]);

        // =========================================================================
        // 1. Clean install: demo + No (MCP-R01, MCP-R02, MCP-R05, MCP-R06)
        // =========================================================================
        const appNo = path.join(work, 'demo-no');
        const noOut = runNpm(clientDir, npmExecPath, [
            'create', 'typeser', '../demo-no', '--', '--platform', platformTgz, '--with-demo',
        ], ['', detected.java, detected.pg, '', '', '', '', password, ''].join('\n'), 0, password);
        assert.match(noOut, /First Save to PG committed for demo_typeser\./);
        const stateNo = readJson(path.join(appNo, '.local/create-typeser.json'));
        const regNo = readJson(path.join(appNo, 'typeser-apps.json'));
        const secretsNo = readJson(path.join(appNo, 'secrets/dev-secrets.json'));
        const pkgNo = readJson(path.join(appNo, 'package.json'));
        assert.equal(pkgNo.typeser.mcp, false);
        assert.equal(regNo.applications['demo_typeser.integration'].mcp, true);
        for (const dep of ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps']) {
            assert.equal(pkgNo.dependencies[dep], undefined, dep);
            assert.equal(existsSync(path.join(appNo, 'node_modules', dep)), false, dep);
        }

        // Build demo_typeser.integration in demo-no (SDK physically absent!)
        runNpm(appNo, npmExecPath, ['exec', '--', 'typeser', 'build', 'demo_typeser.integration']);
        const distNo = path.join(appNo, 'dist');
        assert.ok(existsSync(path.join(distNo, 'index.html')));

        // Configure custom application.properties connection-init-sql (MCP-R06)
        writeFileSync(path.join(appNo, 'application.properties'),
            "spring.datasource.hikari.connection-init-sql=SET application_name = 'typeser_r06_no_session'\n");

        const dbOwnerNo = {};
        const startedNo = startDatabase(appNo, stateNo, dbOwnerNo);
        let javaNo;
        try {
            // Install observable wrapper around demo_typeser.event_mcp (MCP-R01)
            runPsql(appNo, stateNo, password, [
                'SET search_path = demo_typeser, pg_catalog;',
                'CREATE TABLE IF NOT EXISTS _mcp_r01_probe(calls integer NOT NULL);',
                'TRUNCATE _mcp_r01_probe; INSERT INTO _mcp_r01_probe VALUES (0);',
                'CREATE OR REPLACE PROCEDURE demo_typeser.event_mcp(IN ctx a_ctx, IN input_value site_http_request, INOUT result a_result, OUT output_value site_http_response) LANGUAGE plpgsql AS $wrap$',
                'BEGIN',
                '    UPDATE demo_typeser._mcp_r01_probe SET calls = calls + 1;',
                '    IF result.failed THEN RETURN; END IF;',
                '    CALL demo_typeser.a_mcp_exchange(ctx, input_value, output_value);',
                'END; $wrap$;',
                'REVOKE ALL ON PROCEDURE demo_typeser.event_mcp(a_ctx, site_http_request, a_result, site_http_response) FROM PUBLIC, r1_runtime;',
            ].join('\n'));

            // Direct PG verification for MCP-R01 (No vs Yes)
            const pgRefusal = runPsql(appNo, stateNo, password, [
                "SET typeser.environment = 'dev';",
                "SET typeser.mcp_enabled = 'false';",
                'SET search_path = demo_typeser, pg_catalog;',
                'DO $$',
                'DECLARE out_json jsonb; c integer;',
                'BEGIN',
                "    CALL a_call_site_api(3::smallint, 'www', 'open-ai', jsonb_build_object('method','POST','path','/api/runtime-mcp/open-ai','query','','origin','http://localhost:18082','headers','{}','body','{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{}}'), NULL::uuid, NULL::jsonb, false, out_json);",
                "    IF (out_json->>'status')::integer <> 503 THEN RAISE EXCEPTION 'Expected 503 on disabled MCP, got %', out_json; END IF;",
                "    IF (out_json->>'body')::jsonb->>'error' <> 'MCP is disabled for this project.' THEN RAISE EXCEPTION 'Unexpected refusal body: %', out_json; END IF;",
                '    SELECT calls INTO c FROM _mcp_r01_probe;',
                "    IF c <> 0 THEN RAISE EXCEPTION 'Expected 0 event_mcp trigger calls on disabled MCP, got %', c; END IF;",
                "    CALL a_call_site_api(1::smallint, 'auth', '', jsonb_build_object('method','GET','path','/.well-known/oauth-authorization-server','query','','origin','http://localhost:18062','headers','{}','body',''), NULL::uuid, NULL::jsonb, false, out_json);",
                "    IF (out_json->>'status')::integer <> 503 THEN RAISE EXCEPTION 'Expected 503 on disabled auth OAuth route, got %', out_json; END IF;",
                '    SELECT calls INTO c FROM _mcp_r01_probe;',
                "    IF c <> 0 THEN RAISE EXCEPTION 'Expected 0 trigger calls after auth OAuth refusal, got %', c; END IF;",
                'END $$;',
                'SELECT calls FROM _mcp_r01_probe;',
            ].join('\n'));
            assert.equal(pgRefusal, '0', 'MCP-R01 PG disabled must invoke event_mcp 0 times');

            // Verify Yes reaches observable event_mcp trigger in PG
            const pgToken = await seedOauthBearer(appNo, stateNo, password, 'http://localhost:18082/api/runtime-mcp/open-ai');
            const pgEnabledCalls = runPsql(appNo, stateNo, password, [
                "SET typeser.environment = 'dev';",
                "SET typeser.mcp_enabled = 'true';",
                'SET search_path = demo_typeser, pg_catalog;',
                'DO $$',
                'DECLARE out_json jsonb; c integer;',
                'BEGIN',
                `    CALL a_call_site_api(3::smallint, 'www', 'open-ai', jsonb_build_object('method','POST','path','/api/runtime-mcp/open-ai','query','','origin','http://localhost:18082','headers',jsonb_build_object('authorization','Bearer ${pgToken}','content-type','application/json')::text,'body','{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}'), NULL::uuid, NULL::jsonb, false, out_json);`,
                "    IF (out_json->>'status')::integer <> 200 THEN RAISE EXCEPTION 'Expected 200 on enabled MCP, got %', out_json; END IF;",
                '    SELECT calls INTO c FROM _mcp_r01_probe;',
                "    IF c <> 1 THEN RAISE EXCEPTION 'Expected 1 event_mcp trigger call on enabled MCP, got %', c; END IF;",
                'END $$;',
                'UPDATE _mcp_r01_probe SET calls = 0;',
                'SELECT calls FROM _mcp_r01_probe;',
            ].join('\n'));
            assert.equal(pgEnabledCalls, '0');
            console.log('PASS [MCP-R01]: PG route policy returns 503 + reason with 0 event_mcp trigger calls on No, and invokes event_mcp (1 call) on Yes.');

            // MCP-R10 regression: legacy 4-column a_site_http_route_policy (v2.0.7 ROW(...)::a_site_http_policy)
            // installs cleanly, allows an ordinary route to invoke its handler under MCP=No, and still refuses MCP with 503 + 0 calls.
            const legacyPolicyCheck = runPsql(appNo, stateNo, password, [
                "SET typeser.environment = 'dev';",
                "SET typeser.mcp_enabled = 'false';",
                'SET search_path = demo_typeser, pg_catalog;',
                'CREATE OR REPLACE FUNCTION a_site_http_route_policy(site smallint, mode text, target text, method text, path text, origin text) RETURNS a_site_http_policy LANGUAGE plpgsql STABLE AS $legacy$',
                'BEGIN',
                "    IF mode='www' AND target='ordinary' AND path='/api/runtime-mcp/ordinary' THEN",
                "        RETURN ROW('none',true,'mcp',origin || path)::a_site_http_policy;",
                '    END IF;',
                "    IF target = '' AND mode='auth' AND path IN ('/.well-known/oauth-authorization-server','/api/oauth/authorize','/api/oauth/token','/api/oauth/revoke') THEN",
                "        RETURN ROW('none',true,'mcp',origin || '/api/runtime-mcp/open-ai')::a_site_http_policy;",
                '    END IF;',
                "    IF mode='www' AND ((target='open-ai' AND path='/api/runtime-mcp/open-ai')",
                "        OR (target='' AND path='/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai')) THEN",
                "        RETURN ROW('bearer',false,'mcp',origin || '/api/runtime-mcp/open-ai')::a_site_http_policy;",
                '    END IF;',
                "    RETURN ROW('bearer',false,target,origin || path)::a_site_http_policy;",
                'END; $legacy$;',
                'CREATE OR REPLACE PROCEDURE demo_typeser.event_mcp(IN ctx a_ctx, IN input_value site_http_request, INOUT result a_result, OUT output_value site_http_response) LANGUAGE plpgsql AS $wrap$',
                'BEGIN',
                '    UPDATE demo_typeser._mcp_r01_probe SET calls = calls + 1;',
                '    IF result.failed THEN RETURN; END IF;',
                "    IF input_value.path$ = '/api/runtime-mcp/ordinary' THEN",
                "        output_value := ROW(200, '{\"Content-Type\":\"application/json\"}', '{\"ok\":true,\"route\":\"ordinary\"}', '[]')::site_http_response;",
                '        RETURN;',
                '    END IF;',
                '    CALL demo_typeser.a_mcp_exchange(ctx, input_value, output_value);',
                'END; $wrap$;',
                'DO $$',
                'DECLARE out_json jsonb; c integer;',
                'BEGIN',
                "    CALL a_call_site_api(3::smallint, 'www', 'ordinary', jsonb_build_object('method','GET','path','/api/runtime-mcp/ordinary','query','','origin','http://localhost:18082','headers','{}','body',''), NULL::uuid, NULL::jsonb, false, out_json);",
                "    IF (out_json->>'status')::integer <> 200 OR (out_json->>'body')::jsonb->>'route' <> 'ordinary' THEN RAISE EXCEPTION 'Legacy 4-column ordinary route failed: %', out_json; END IF;",
                '    SELECT calls INTO c FROM _mcp_r01_probe;',
                "    IF c <> 1 THEN RAISE EXCEPTION 'Expected ordinary route to reach handler once, got %', c; END IF;",
                "    CALL a_call_site_api(3::smallint, 'www', 'open-ai', jsonb_build_object('method','POST','path','/api/runtime-mcp/open-ai','query','','origin','http://localhost:18082','headers','{}','body','{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{}}'), NULL::uuid, NULL::jsonb, false, out_json);",
                "    IF (out_json->>'status')::integer <> 503 OR (out_json->>'body')::jsonb->>'error' <> 'MCP is disabled for this project.' THEN RAISE EXCEPTION 'Expected 503 MCP refusal under legacy 4-column policy, got %', out_json; END IF;",
                '    SELECT calls INTO c FROM _mcp_r01_probe;',
                "    IF c <> 1 THEN RAISE EXCEPTION 'Expected 0 additional handler calls on MCP refusal, got %', c; END IF;",
                'END $$;',
                'UPDATE _mcp_r01_probe SET calls = 0;',
                'SELECT calls FROM _mcp_r01_probe;',
            ].join('\n'));
            assert.equal(legacyPolicyCheck, '0');
            console.log('PASS [MCP-R10]: Legacy 4-column a_site_http_route_policy compiled on PostgreSQL 18, served ordinary route normally (200, 1 call), and refused MCP route (503, 0 calls) under MCP=No.');

            // MCP-R11 verification on a real PostgreSQL 18 connection using exact selected2 JDBC startup options.
            const selected2PgNo = spawnSync(
                path.resolve(appNo, stateNo.pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql'),
                ['-X', '-qwAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(stateNo.port),
                    '-U', stateNo.user, '-d', stateNo.database,
                    '-c', "SELECT current_setting('typeser.environment') || '|' || current_setting('typeser.mcp_enabled') || '|' || demo_typeser.a_mcp_enabled()::text;"],
                {
                    encoding: 'utf8',
                    windowsHide: true,
                    env: {...process.env, PGPASSWORD: password, PGOPTIONS: '-c typeser.environment=dev -c typeser.mcp_enabled=false'},
                },
            );
            assert.equal(selected2PgNo.status, 0, selected2PgNo.stderr);
            assert.equal(selected2PgNo.stdout.trim(), 'dev|false|false');
            const selected2PgYes = spawnSync(
                path.resolve(appNo, stateNo.pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql'),
                ['-X', '-qwAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(stateNo.port),
                    '-U', stateNo.user, '-d', stateNo.database,
                    '-c', "SELECT current_setting('typeser.environment') || '|' || current_setting('typeser.mcp_enabled') || '|' || demo_typeser.a_mcp_enabled()::text;"],
                {
                    encoding: 'utf8',
                    windowsHide: true,
                    env: {...process.env, PGPASSWORD: password, PGOPTIONS: '-c typeser.environment=dev -c typeser.mcp_enabled=true'},
                },
            );
            assert.equal(selected2PgYes.status, 0, selected2PgYes.stderr);
            assert.equal(selected2PgYes.stdout.trim(), 'dev|true|true');
            console.log('PASS [MCP-R11 PG options]: Startup options "-c typeser.environment=dev -c typeser.mcp_enabled=false|true" enforce a_mcp_enabled()=false|true on live PostgreSQL 18 connections.');

            // MCP-R14: conflicting Spring application.properties vs package.json fails fast in BOTH Node and direct Java JAR;
            // shared TYPESER_MCP_ENABLED overrides both cleanly.
            writeFileSync(path.join(appNo, 'application.properties'),
                "spring.datasource.hikari.connection-init-sql=SET application_name = 'typeser_r06_no_session'\ntypeser.mcp.enabled=true\n");
            assert.throws(() => isProjectMcpEnabled(appNo, {}, {profile: 'dev'}), /Conflicting MCP setting/);
            const conflictJava = spawnSync(
                path.resolve(appNo, stateNo.javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'),
                [
                    '-Dtypeser.project-root=' + appNo,
                    '-Dtypeser.platform-root=' + path.join(appNo, 'node_modules/typeser'),
                    '-Dspring.profiles.active=dev',
                    '-jar', path.join(appNo, 'node_modules/@typeser/java-host/typeser-host.jar'),
                ],
                {cwd: appNo, env: {...process.env, TYPESER_MCP_ENABLED: ''}, encoding: 'utf8', windowsHide: true, timeout: 60000},
            );
            assert.notEqual(conflictJava.status, 0, 'Conflicting application.properties typeser.mcp.enabled=true vs package.json false must fail Java startup');
            assert.match((conflictJava.stdout ?? '') + (conflictJava.stderr ?? ''), /Conflicting MCP setting/);
            assert.equal(isProjectMcpEnabled(appNo, {TYPESER_MCP_ENABLED: 'false'}, {profile: 'dev'}), false);
            writeFileSync(path.join(appNo, 'application.properties'),
                "spring.datasource.hikari.connection-init-sql=SET application_name = 'typeser_r06_no_session'\n");
            console.log('PASS [MCP-R14]: Conflicting package.json typeser.mcp=false and application.properties typeser.mcp.enabled=true rejected by both Node and direct Java JAR; shared TYPESER_MCP_ENABLED resolves cleanly.');

            // Launch Java JAR DIRECTLY (NOT via typeser host!) -> MCP-R02 + MCP-R06 + MCP-R13
            javaNo = await startDirectJavaJar(appNo, stateNo, regNo);
            const integrationIdNo = regNo.applications['demo_typeser.integration'].targets.dev.entryPointId;
            const deployOriginNo = `http://127.0.0.1:${regNo.environments.dev.authoringPort}`;
            // Also upload a static /landing.html in the bundle to prove MCP-R13 host protection even if a static landing exists in the bundle!
            await uploadBuiltBundle({
                distDir: distNo,
                deployOrigin: deployOriginNo,
                deployToken: secretsNo.TYPESER_DEPLOY_TOKEN,
                entryPointId: integrationIdNo,
                extraFiles: [{
                    name: '/landing.html',
                    data: '<!doctype html><html><body><h1>Static landing must never appear for disabled MCP site</h1></body></html>',
                }],
            });

            // Verify custom application_name from application.properties on live Java DB connections (MCP-R06)
            const activeAppNamesNo = runPsql(appNo, stateNo, password,
                `SELECT count(*) FROM pg_stat_activity WHERE datname = '${stateNo.database}' AND application_name = 'typeser_r06_no_session';`);
            assert.ok(Number(activeAppNamesNo) >= 1,
                `MCP-R06 failed: expected live Hikari connection with application_name='typeser_r06_no_session', got count=${activeAppNamesNo}`);

            // Verify MCP API on directly launched JAR returns 503 + 0 event_mcp calls (MCP-R01 + MCP-R02 + MCP-R06)
            const bundleOriginNo = `http://localhost:${integrationIdNo + 2}`;
            const apiRespNo = await fetch(`${bundleOriginNo}/api/runtime-mcp/open-ai`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {}}),
            });
            assert.equal(apiRespNo.status, 503);
            assert.equal((await apiRespNo.json()).error, 'MCP is disabled for this project.');
            const callsAfterDirectNo = runPsql(appNo, stateNo, password, 'SELECT calls FROM demo_typeser._mcp_r01_probe;');
            assert.equal(callsAfterDirectNo, '0', 'Direct Java JAR HTTP request with No must invoke event_mcp 0 times');

            // Verify root URL (GET /) and /landing.html of published disabled MCP site return HTTP 503 and NEVER static landing.html (MCP-R13)
            for (const pagePath of ['/', '/landing.html']) {
                const pageResp = await fetch(`${bundleOriginNo}${pagePath}`);
                assert.equal(pageResp.status, 503, `Published disabled MCP site ${pagePath} must return 503`);
                const pageText = await pageResp.text();
                assert.match(pageText, /MCP is disabled for this project\./);
                assert.doesNotMatch(pageText, /Static landing must never appear/);
            }

            // Open root URL of published disabled MCP site (with static /landing.html present in bundle) in real headless browser (MCP-R02 + MCP-R05 + MCP-R13)
            await withCdpBrowser(async ({send, evaluate}) => {
                await send('Runtime.enable');
                await send('Page.enable');
                await send('Page.navigate', {url: `${bundleOriginNo}/`});
                const rendered = await until(() => evaluate(`(() => {
                    const alert = document.querySelector('[role="alert"]');
                    return alert ? {title: document.title, text: alert.textContent, body: document.body.innerText} : null;
                })()`), 15000, 100);
                assert.equal(rendered.title, 'MCP disabled');
                assert.equal(rendered.text, 'MCP is disabled for this project.');
                assert.doesNotMatch(rendered.body, /Static landing must never appear/);
            });
            console.log('PASS [MCP-R02/R05/R06/R13 No]: Directly launched Java JAR preserved application.properties connection-init-sql (application_name=typeser_r06_no_session), enforced typeser.mcp_enabled=false (503 + 0 trigger calls), and returned HTTP 503 disabled page instead of static /landing.html at root URL in headless browser.');
        } finally {
            await javaNo?.stop();
            if (startedNo) stopDatabase(appNo, stateNo, dbOwnerNo);
        }

        // =========================================================================
        // 2. Clean install: demo + Yes (MCP-R02 Yes, MCP-R06 Yes, MCP-R07 real browser widget)
        // =========================================================================
        const appYes = path.join(work, 'demo-yes');
        const yesOut = runNpm(clientDir, npmExecPath, [
            'create', 'typeser', '../demo-yes', '--', '--platform', platformTgz, '--with-demo', '--with-mcp',
        ], ['', detected.java, detected.pg, '', '', '', '', password, ''].join('\n'), 0, password);
        assert.match(yesOut, /First Save to PG committed for demo_typeser\./);
        const stateYes = readJson(path.join(appYes, '.local/create-typeser.json'));
        const regYes = readJson(path.join(appYes, 'typeser-apps.json'));
        const secretsYes = readJson(path.join(appYes, 'secrets/dev-secrets.json'));
        const pkgYes = readJson(path.join(appYes, 'package.json'));
        assert.equal(pkgYes.typeser.mcp, true);

        // Configure HTTPS origin on demo_typeser.integration & rootOrigin for protected-origin embedded auth (MCP-R07)
        const httpsMcpOrigin = 'https://mcp.local.test';
        const httpsRootOrigin = 'https://root.local.test';
        regYes.environments.dev.rootOrigin = httpsRootOrigin;
        regYes.applications['demo_typeser.integration'].targets.dev.origin = httpsMcpOrigin;
        writeJson(path.join(appYes, 'typeser-apps.json'), regYes);

        // Build demo_typeser.integration from clean install with real installed @modelcontextprotocol/*
        runNpm(appYes, npmExecPath, ['exec', '--', 'typeser', 'build', 'demo_typeser.integration']);
        const distYes = path.join(appYes, 'dist');
        assert.ok(existsSync(path.join(distYes, 'index.html')));

        // Custom application.properties connection-init-sql (MCP-R06)
        writeFileSync(path.join(appYes, 'application.properties'),
            "spring.datasource.hikari.connection-init-sql=SET application_name = 'typeser_r06_yes_session'\n");

        const dbOwnerYes = {};
        const startedYes = startDatabase(appYes, stateYes, dbOwnerYes);
        let javaYes;
        let hostServer;
        let mcpClient;
        try {
            const integrationIdYes = regYes.applications['demo_typeser.integration'].targets.dev.entryPointId;
            // Reconcile registered HTTPS origins in app.entity_root_entry_point with updated typeser-apps.json.
            runPsql(appYes, stateYes, password, [
                `UPDATE app.entity_root_entry_point SET origin = '${httpsRootOrigin}' WHERE id = 0;`,
                `UPDATE app.entity_root_entry_point SET origin = '${httpsMcpOrigin}' WHERE id = ${integrationIdYes};`,
            ].join(' '));
            const awsSecret = randomBytes(24).toString('hex');
            javaYes = await startDirectJavaJar(appYes, stateYes, regYes, ['--auth.aws-secret=' + awsSecret]);
            const authoringPortYes = regYes.environments.dev.authoringPort;

            // Verify custom application_name from application.properties on live Java DB connections (MCP-R06)
            const activeAppNamesYes = runPsql(appYes, stateYes, password,
                `SELECT count(*) FROM pg_stat_activity WHERE datname = '${stateYes.database}' AND application_name = 'typeser_r06_yes_session';`);
            assert.ok(Number(activeAppNamesYes) >= 1,
                `MCP-R06 Yes failed: expected application_name='typeser_r06_yes_session', got count=${activeAppNamesYes}`);

            // Upload real published demo_typeser.integration bundle to directly launched Java host
            await uploadBuiltBundle({
                distDir: distYes,
                deployOrigin: `http://127.0.0.1:${authoringPortYes}`,
                deployToken: secretsYes.TYPESER_DEPLOY_TOKEN,
                entryPointId: integrationIdYes,
                extraHeaders: {'X-Secret': awsSecret, 'X-R1-Origin': httpsRootOrigin},
            });

            // Seed authorized OAuth bearer token for https://mcp.local.test/api/runtime-mcp/open-ai
            const resourceUri = `${httpsMcpOrigin}/api/runtime-mcp/open-ai`;
            const bearer = await seedOauthBearer(appYes, stateYes, password, resourceUri);

            // Connect real installed @modelcontextprotocol/client from demo-yes/node_modules to directly launched Java host
            const mcpClientMod = await import(pathToFileURL(path.join(appYes, 'node_modules/@modelcontextprotocol/client/dist/index.mjs')).href);
            const directMcpUrl = new URL(`http://127.0.0.1:${authoringPortYes}/api/runtime-mcp/open-ai`);
            mcpClient = new mcpClientMod.Client({name: 'typeser-e2e-host', version: '1.0.0'});
            const transport = new mcpClientMod.StreamableHTTPClientTransport(directMcpUrl, {
                requestInit: {
                    headers: {
                        'X-Secret': awsSecret,
                        'X-R1-Origin': httpsMcpOrigin,
                        Authorization: 'Bearer ' + bearer,
                    },
                },
            });
            await mcpClient.connect(transport);

            // 2a. Verify authorized create_request + get_request on directly launched JAR (MCP-R02 Yes)
            const created = await mcpClient.callTool({name: 'create_request', arguments: {title: 'Direct JAR Yes Request'}});
            assert.ok(!created.isError && created.structuredContent?.request, JSON.stringify(created));
            const fetched = await mcpClient.callTool({name: 'get_request', arguments: {request: created.structuredContent.request}});
            assert.ok(!fetched.isError && fetched.structuredContent?.title === 'Direct JAR Yes Request', JSON.stringify(fetched));
            console.log('PASS [MCP-R02/R06 Yes]: Directly launched Java JAR preserved application.properties SQL (application_name=typeser_r06_yes_session) and served authorized create_request/get_request.');

            // 2b. Verify open_request_widget tool response AND resources/read UI HTML (MCP-R07 step 1)
            const widgetResult = await mcpClient.callTool({
                name: 'open_request_widget',
                arguments: {action: 'new'},
                _meta: {'openai/session': 'mcp-r07-browser-conversation'},
            });
            assert.ok(!widgetResult.isError, JSON.stringify(widgetResult));
            assert.equal(widgetResult.structuredContent?.action, 'new');
            assert.equal(widgetResult._meta?.['r1/widgetOpening']?.generation, '1');
            const uiResource = await mcpClient.readResource({uri: 'ui://tasks/requests.html'});
            const uiContent = uiResource.contents?.[0];
            assert.equal(uiContent?.mimeType, 'text/html;profile=mcp-app');
            assert.match(String(uiContent?.text ?? ''), /https:\/\/mcp\.local\.test\/requests/);
            console.log('PASS [MCP-R07 tool/resource]: open_request_widget returned receipt (generation=1) and resources/read returned ui://tasks/requests.html iframe relay for published bundle.');

            // 2c. Real headless browser with MCP Apps host opening ui://tasks/requests.html until visible new-request form renders (MCP-R07 step 2)
            const toolCallsObserved = [];
            const hostHtml = [
                '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MCP Apps Host</title>',
                '<style>body{margin:0} #outer{width:100vw;height:820px;border:0;display:block}</style></head><body>',
                '<iframe id="outer"></iframe>',
                '<script>',
                `const toolResult = ${JSON.stringify(widgetResult).replaceAll('<', '\\u003c')};`,
                `const resourceHtml = ${JSON.stringify(uiContent.text).replaceAll('<', '\\u003c')};`,
                'const outer = document.getElementById("outer");',
                'window.__hostEvents = [];',
                'window.addEventListener("message", async event => {',
                '  if (event.source !== outer.contentWindow) return;',
                '  const msg = event.data;',
                '  if (!msg || msg.jsonrpc !== "2.0") return;',
                '  window.__hostEvents.push(msg.method || ("resp:" + msg.id));',
                '  if (msg.method === "ui/initialize") {',
                '    outer.contentWindow.postMessage({jsonrpc: "2.0", id: msg.id, result: {',
                '      protocolVersion: msg.params?.protocolVersion || "2026-01-26",',
                '      hostInfo: {name: "typeser-test-host", version: "1.0.0"},',
                '      hostCapabilities: {serverTools: {}},',
                '      hostContext: {displayMode: "inline"}',
                '    }}, "*");',
                '    return;',
                '  }',
                '  if (msg.method === "ui/notifications/initialized") {',
                '    outer.contentWindow.postMessage({jsonrpc: "2.0", method: "ui/notifications/tool-result", params: toolResult}, "*");',
                '    return;',
                '  }',
                '  if (msg.method === "tools/call") {',
                '    try {',
                '      const resp = await fetch("/host/call-tool", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(msg.params)});',
                '      const data = await resp.json();',
                '      outer.contentWindow.postMessage({jsonrpc: "2.0", id: msg.id, result: data}, "*");',
                '    } catch (err) {',
                '      outer.contentWindow.postMessage({jsonrpc: "2.0", id: msg.id, error: {code: -32000, message: String(err)}}, "*");',
                '    }',
                '    return;',
                '  }',
                '});',
                'outer.srcdoc = resourceHtml;',
                '</script></body></html>',
            ].join('\n');

            hostServer = createServer(async (req, res) => {
                if (req.method === 'POST' && req.url === '/host/call-tool') {
                    const chunks = [];
                    for await (const chunk of req) chunks.push(chunk);
                    const params = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    toolCallsObserved.push(params.name);
                    try {
                        const result = await mcpClient.callTool(params);
                        res.writeHead(200, {'Content-Type': 'application/json'});
                        res.end(JSON.stringify(result));
                    } catch (error) {
                        res.writeHead(500, {'Content-Type': 'application/json'});
                        res.end(JSON.stringify({isError: true, content: [{type: 'text', text: String(error)}]}));
                    }
                    return;
                }
                res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
                res.end(hostHtml);
            });
            await new Promise(resolve => hostServer.listen(0, '127.0.0.1', resolve));
            const hostPort = hostServer.address().port;

            await withCdpBrowser(async ({send, onEvent, evaluate}) => {
                const cookieJar = new Map();
                const pageErrors = [];
                const networkErrors = [];
                const proxiedUrls = [];
                const targetSessions = new Map();
                let widgetSessionId = null;

                const proxyPausedRequest = async (params, sessionId) => {
                    try {
                        const reqUrl = new URL(params.request.url);
                        proxiedUrls.push(`${params.request.method} ${reqUrl.pathname}${reqUrl.search}`);
                        const forwardHeaders = {};
                        for (const [k, v] of Object.entries(params.request.headers ?? {})) {
                            const lower = k.toLowerCase();
                            if (lower === 'host' || lower === 'content-length') continue;
                            forwardHeaders[k] = v;
                        }
                        if (!Object.keys(forwardHeaders).some(k => k.toLowerCase() === 'cookie') && cookieJar.size > 0) {
                            forwardHeaders.Cookie = [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
                        }
                        if (params.request.method === 'POST' && !Object.keys(forwardHeaders).some(k => k.toLowerCase() === 'origin')) {
                            forwardHeaders.Origin = httpsMcpOrigin;
                        }
                        forwardHeaders['X-Secret'] = awsSecret;
                        forwardHeaders['X-R1-Origin'] = httpsMcpOrigin;
                        const bodyBuf = params.request.postData ? Buffer.from(params.request.postData, 'utf8') : undefined;
                        if (bodyBuf) forwardHeaders['Content-Length'] = String(bodyBuf.length);

                        const upstream = await rawHttp({
                            url: `http://127.0.0.1:${authoringPortYes}${reqUrl.pathname}${reqUrl.search}`,
                            method: params.request.method,
                            headers: forwardHeaders,
                            body: bodyBuf,
                        });
                        if (upstream.status >= 400) {
                            networkErrors.push(`${params.request.method} ${reqUrl.pathname} -> ${upstream.status}: ${upstream.body.toString('utf8').slice(0, 200)}`);
                        }
                        const isGzip = String(upstream.headers['content-encoding'] ?? '').toLowerCase() === 'gzip';
                        const decodedBody = isGzip && upstream.body.length > 0 ? zlib.gunzipSync(upstream.body) : upstream.body;
                        const responseHeaders = [];
                        for (const {name, value} of upstream.rawHeaders) {
                            const lower = name.toLowerCase();
                            if (lower === 'transfer-encoding' || lower === 'content-encoding' || lower === 'content-length') continue;
                            if (lower === 'set-cookie') {
                                const pair = value.split(';', 1)[0];
                                const eq = pair.indexOf('=');
                                if (eq > 0) {
                                    const ckName = pair.slice(0, eq).trim();
                                    const ckVal = pair.slice(eq + 1).trim();
                                    if (/max-age\s*=\s*0/i.test(value) || ckVal === '') cookieJar.delete(ckName);
                                    else cookieJar.set(ckName, ckVal);
                                }
                            }
                            responseHeaders.push({name, value});
                        }
                        responseHeaders.push({name: 'Content-Length', value: String(decodedBody.length)});
                        await send('Fetch.fulfillRequest', {
                            requestId: params.requestId,
                            responseCode: upstream.status,
                            responsePhrase: upstream.statusText || 'OK',
                            responseHeaders,
                            body: decodedBody.toString('base64'),
                        }, sessionId);
                    } catch (error) {
                        pageErrors.push('Proxy error: ' + error.message);
                        try { await send('Fetch.failRequest', {requestId: params.requestId, errorReason: 'Failed'}, sessionId); } catch {}
                    }
                };

                onEvent(msg => {
                    if (msg.method === 'Fetch.requestPaused') {
                        void proxyPausedRequest(msg.params, msg.sessionId);
                        return;
                    }
                    if (msg.method === 'Target.attachedToTarget') {
                        const {sessionId, targetInfo} = msg.params;
                        targetSessions.set(targetInfo.targetId, {sessionId, url: targetInfo.url ?? '', type: targetInfo.type});
                        if (targetInfo.url?.startsWith(httpsMcpOrigin)) widgetSessionId = sessionId;
                        void (async () => {
                            try {
                                await send('Runtime.enable', {}, sessionId);
                                await send('Fetch.enable', {patterns: [{urlPattern: httpsMcpOrigin + '/*'}]}, sessionId);
                                await send('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: true, flatten: true}, sessionId);
                            } finally {
                                await send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
                            }
                        })();
                        return;
                    }
                    if (msg.method === 'Target.targetInfoChanged') {
                        const info = msg.params.targetInfo;
                        const entry = targetSessions.get(info?.targetId);
                        if (entry) {
                            entry.url = info.url ?? entry.url;
                            if (entry.url.startsWith(httpsMcpOrigin)) widgetSessionId = entry.sessionId;
                        }
                        return;
                    }
                    if (msg.method === 'Runtime.exceptionThrown') {
                        pageErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
                    }
                });

                await send('Runtime.enable');
                await send('Page.enable');
                await send('Fetch.enable', {patterns: [{urlPattern: httpsMcpOrigin + '/*'}]});
                await send('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: true, flatten: true});
                await send('Page.navigate', {url: `http://127.0.0.1:${hostPort}/`});

                let formState;
                try {
                    formState = await until(async () => {
                        if (!widgetSessionId) {
                            for (const entry of targetSessions.values()) {
                                if (entry.url.startsWith(httpsMcpOrigin)) { widgetSessionId = entry.sessionId; break; }
                            }
                        }
                        if (!widgetSessionId) return null;
                        return await evaluate(`(() => {
                            const text = document.body?.innerText || '';
                            const alert = document.querySelector('[role="alert"]');
                            if (alert) throw new Error('Widget rendered error alert: ' + alert.textContent);
                            const inputs = [...document.querySelectorAll('input, textarea')].filter(el => {
                                const r = el.getBoundingClientRect();
                                return r.width > 0 && r.height > 0;
                            });
                            const buttons = [...document.querySelectorAll('button')].filter(el => {
                                const r = el.getBoundingClientRect();
                                return r.width > 0 && r.height > 0;
                            }).map(el => (el.innerText || el.textContent || '').trim()).filter(Boolean);
                            if (!inputs.length || !text.includes('Title') || !text.includes('Status')) return null;
                            return {
                                href: location.href,
                                visibleInputs: inputs.length,
                                buttons,
                                hasTitleLabel: text.includes('Title'),
                                hasStatusLabel: text.includes('Status'),
                                hasRequestedBy: text.includes('Requested by'),
                                bodySnippet: text.slice(0, 400),
                            };
                        })()`, widgetSessionId);
                    }, 30000, 200);
                } catch (error) {
                    const hostEventsDbg = await evaluate('window.__hostEvents').catch(e => String(e));
                    const widgetDbg = widgetSessionId
                        ? await evaluate('({href: location.href, readyState: document.readyState, html: document.body?.innerHTML?.slice(0, 800)})', widgetSessionId).catch(e => String(e))
                        : null;
                    throw new Error(`${error.message}\nDiagnostics: ${JSON.stringify({
                        widgetSessionId,
                        targets: [...targetSessions.values()],
                        proxiedUrls: proxiedUrls.slice(0, 25),
                        hostEvents: hostEventsDbg,
                        toolCallsObserved,
                        pageErrors,
                        networkErrors,
                        widgetDbg,
                    }, null, 2)}`);
                }

                const hostEvents = await evaluate('window.__hostEvents');
                assert.equal(pageErrors.length, 0, 'Unexpected page errors: ' + JSON.stringify(pageErrors));
                assert.equal(networkErrors.length, 0, 'Unexpected HTTP >=400 in widget: ' + JSON.stringify(networkErrors));
                assert.ok(toolCallsObserved.includes('authorize_request_widget'),
                    'Widget must complete embedded auth via authorize_request_widget: ' + JSON.stringify(toolCallsObserved));
                assert.ok(hostEvents.includes('ui/notifications/size-changed'),
                    'Widget must send ui/notifications/size-changed: ' + JSON.stringify(hostEvents));
                assert.ok(formState.visibleInputs >= 1 && formState.hasTitleLabel && formState.hasStatusLabel,
                    'New-request form must be visible: ' + JSON.stringify(formState));
                assert.ok(formState.buttons.some(b => /save/i.test(b)),
                    'New-request form must render visible Save button: ' + JSON.stringify(formState.buttons));
                console.log('PASS [MCP-R07 browser form]: Visible new-request form rendered inside published widget iframe (' +
                    JSON.stringify({
                        href: formState.href,
                        visibleInputs: formState.visibleInputs,
                        buttons: formState.buttons.slice(0, 6),
                        toolCallsObserved,
                    }) + ').');
            });
        } finally {
            try { await mcpClient?.close(); } catch {}
            if (hostServer) { hostServer.closeAllConnections(); hostServer.close(); }
            await javaYes?.stop();
            if (startedYes) stopDatabase(appYes, stateYes, dbOwnerYes);
        }

        console.log('PASS [check-optional-mcp-e2e]: All MCP-R01, MCP-R02, MCP-R05, MCP-R06, and MCP-R07 clean-install E2E and browser verifications succeeded.');
    } finally {
        rmSync(work, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
});
