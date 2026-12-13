import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {withDev} from './create-dev-session.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

function readTarPackageJson(tgz) {
    return JSON.parse(execFileSync('tar', ['-xOf', tgz, 'package/package.json'], {encoding: 'utf8', windowsHide: true}));
}

function sha512Integrity(buf) {
    return 'sha512-' + createHash('sha512').update(buf).digest('base64');
}

function sha1Hex(buf) {
    return createHash('sha1').update(buf).digest('hex');
}

/** Local HTTP npm registry serving the previous and candidate releases with their exact hosts. */
async function startLocalNpmRegistry(localTarballs) {
    const packages = new Map();
    const tarballs = new Map();
    for (const file of localTarballs) {
        const bytes = readFileSync(file);
        const manifest = readTarPackageJson(file);
        const tarballPath = '/-/tarballs/' + path.basename(file);
        tarballs.set(tarballPath, bytes);
        if (!packages.has(manifest.name)) {
            packages.set(manifest.name, {name: manifest.name, 'dist-tags': {}, versions: {}});
        }
        const entry = packages.get(manifest.name);
        entry.versions[manifest.version] = {
            ...manifest,
            _id: `${manifest.name}@${manifest.version}`,
            _tarballPath: tarballPath,
            dist: {
                shasum: sha1Hex(bytes),
                integrity: sha512Integrity(bytes),
            },
        };
        entry['dist-tags'].latest = manifest.version;
    }

    const upstream = 'https://registry.npmjs.org';
    const server = createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? '/', 'http://127.0.0.1');
            if (tarballs.has(url.pathname)) {
                const data = tarballs.get(url.pathname);
                res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length)});
                res.end(data);
                return;
            }
            const pkgName = decodeURIComponent(url.pathname.slice(1));
            if (packages.has(pkgName)) {
                const origin = `http://127.0.0.1:${server.address().port}`;
                const doc = structuredClone(packages.get(pkgName));
                for (const versionDoc of Object.values(doc.versions)) {
                    versionDoc.dist.tarball = origin + versionDoc._tarballPath;
                    delete versionDoc._tarballPath;
                }
                const body = Buffer.from(JSON.stringify(doc), 'utf8');
                res.writeHead(200, {'Content-Type': 'application/json', 'Content-Length': String(body.length)});
                res.end(body);
                return;
            }
            const upstreamResp = await fetch(upstream + url.pathname + url.search, {
                headers: {accept: req.headers.accept ?? 'application/json'},
            });
            const body = Buffer.from(await upstreamResp.arrayBuffer());
            const headers = {};
            const ct = upstreamResp.headers.get('content-type');
            if (ct) headers['Content-Type'] = ct;
            headers['Content-Length'] = String(body.length);
            res.writeHead(upstreamResp.status, headers);
            res.end(body);
        } catch (error) {
            res.writeHead(502, {'Content-Type': 'text/plain'});
            res.end(String(error));
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const registryUrl = `http://127.0.0.1:${server.address().port}`;
    return {
        registryUrl,
        async close() {
            server.closeAllConnections();
            await new Promise(resolve => server.close(resolve));
        },
    };
}

async function runNpm(cwd, npmExecPath, args, {input = '', expected = 0, env = {}, password = ''} = {}) {
    const timeoutMs = args[0] === 'create' ? 900000 : 300000;
    const result = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [npmExecPath, ...args], {
            cwd,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: {...process.env, npm_execpath: npmExecPath, ...env},
        });
        const chunks = [];
        child.stdout.on('data', chunk => chunks.push(chunk));
        child.stderr.on('data', chunk => chunks.push(chunk));
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill('SIGTERM'); } catch {}
        }, timeoutMs);
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('exit', code => {
            clearTimeout(timer);
            const output = Buffer.concat(chunks).toString('utf8');
            if (timedOut) reject(new Error(`Timed out running npm ${args.join(' ')}:\n${output.slice(-3200)}`));
            else resolve({status: code ?? 1, output});
        });
        child.stdin.end(input);
    });
    if (password) assert.ok(!result.output.includes(password), 'Password leaked in output');
    assert.equal(result.status, expected, result.output.slice(-3200));
    return result.output;
}

async function main() {
    const npmExecPath = process.env.npm_execpath
        || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    assert.ok(existsSync(npmExecPath), 'npm-cli.js missing');
    const detected = {java: detectedBin('java'), pg: detectedBin('postgresql')};
    assert.ok(detected.java && detected.pg, 'Local JDK 21-26 and PostgreSQL 18+ are required');

    const releaseDir = path.join(repoRoot, '.local/npm-release');
    const currentVersion = readJson(path.join(repoRoot, 'package.json')).version;
    const platformCandidate = realpathSync.native(process.argv[2] ?? path.join(releaseDir, 'typeser-' + currentVersion + '.tgz'));
    const platformPrevious = realpathSync.native(process.argv[3] ?? path.join(releaseDir, 'typeser-2.0.7.tgz'));
    const candidateVersion = readTarPackageJson(platformCandidate).version;
    const previousVersion = readTarPackageJson(platformPrevious).version;
    const createPrevious = path.join(path.dirname(platformPrevious), 'create-typeser-' + previousVersion + '.tgz');
    const createCandidate = path.join(releaseDir, 'create-typeser-' + candidateVersion + '.tgz');
    const previousHost = readTarPackageJson(platformPrevious).typeserHost;
    const candidateHost = readTarPackageJson(platformCandidate).typeserHost;
    assert.equal(candidateHost, readJson(path.join(repoRoot, 'package.json')).typeserHost);
    assert.notEqual(previousHost, candidateHost, 'Use a baseline that exercises a Java host upgrade');
    const hostPrevious = path.join(path.dirname(platformPrevious), 'typeser-java-host-' + previousHost + '.tgz');
    const hostCandidate = path.join(path.dirname(platformCandidate), 'typeser-java-host-' + candidateHost + '.tgz');
    for (const file of [createPrevious, createCandidate, platformPrevious, platformCandidate, hostPrevious, hostCandidate]) {
        assert.ok(existsSync(file), 'Required local archive missing: ' + file);
    }
    assert.equal(readTarPackageJson(hostPrevious).version, previousHost);
    assert.equal(readTarPackageJson(hostCandidate).version, candidateHost);

    const tempBase = realpathSync.native(tmpdir());
    assert.ok(!tempBase.startsWith(repoRoot + path.sep), 'Must run outside platform checkout');
    const work = mkdtempSync(path.join(tempBase, 'typeser-mcp-r09-r12-'));
    const password = randomBytes(16).toString('hex');

    // =========================================================================
    // 1. MCP-R09: Registry install of demo + No and demo + Yes with both hosts available.
    // =========================================================================
    const registry = await startLocalNpmRegistry([createPrevious, createCandidate, platformPrevious, platformCandidate, hostPrevious, hostCandidate]);
    try {
        const regClient = path.join(work, 'registry-client');
        mkdirSync(regClient);
        writeJson(path.join(regClient, 'package.json'), {name: 'registry-client', private: true});
        const regEnv = {npm_config_registry: registry.registryUrl};
        await runNpm(regClient, npmExecPath, ['install', '--no-save', '--no-audit', '--no-fund', 'create-typeser@' + candidateVersion], {env: regEnv});

        // 1a. Demo + No from npm registry (WITHOUT --platform!)
        const regNo = path.join(work, 'reg-demo-no');
        const regNoOut = await runNpm(regClient, npmExecPath, [
            'create', 'typeser', '../reg-demo-no', '--', '--platform-version', candidateVersion, '--with-demo',
        ], {input: ['', detected.java, detected.pg, '', '', '', '', password, ''].join('\n'), env: regEnv, password});
        assert.match(regNoOut, /First Save to PG committed for demo_typeser\./);
        const regNoPkg = readJson(path.join(regNo, 'package.json'));
        assert.equal(regNoPkg.dependencies.typeser, candidateVersion);
        assert.equal(regNoPkg.dependencies['@typeser/java-host'], candidateHost);
        assert.equal(readJson(path.join(regNo, 'node_modules/@typeser/java-host/package.json')).version, candidateHost);
        assert.equal(regNoPkg.typeser.mcp, false);
        for (const id of ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps']) {
            assert.equal(regNoPkg.dependencies[id], undefined, id);
            assert.equal(existsSync(path.join(regNo, 'node_modules', id)), false, id);
        }
        await withDev(regNo, npmExecPath, async () => {
            const apps = readJson(path.join(regNo, 'typeser-apps.json')).applications;
            const appRes = await fetch(`http://localhost:${apps['demo_typeser.app'].targets.dev.entryPointId + 1}/`);
            assert.equal(appRes.status, 200);
            const mcpRes = await fetch(`http://localhost:${apps['demo_typeser.integration'].targets.dev.entryPointId + 1}/`);
            assert.equal(mcpRes.status, 503);
            assert.match(await mcpRes.text(), /MCP is disabled for this project\./);
        });
        console.log('PASS [MCP-R09 No]: Registry install (both Java hosts available) installed @typeser/java-host@' + candidateHost + ', completed Save to PG, opened demo app, and returned 503 on demo_typeser.integration.');

        // 1b. Demo + Yes from npm registry (WITHOUT --platform!)
        const regYes = path.join(work, 'reg-demo-yes');
        const regYesOut = await runNpm(regClient, npmExecPath, [
            'create', 'typeser', '../reg-demo-yes', '--', '--platform-version', candidateVersion, '--with-demo', '--with-mcp',
        ], {input: ['', detected.java, detected.pg, '', '', '', '', password, ''].join('\n'), env: regEnv, password});
        assert.match(regYesOut, /First Save to PG committed for demo_typeser\./);
        const regYesPkg = readJson(path.join(regYes, 'package.json'));
        assert.equal(regYesPkg.dependencies.typeser, candidateVersion);
        assert.equal(regYesPkg.dependencies['@typeser/java-host'], candidateHost);
        assert.equal(readJson(path.join(regYes, 'node_modules/@typeser/java-host/package.json')).version, candidateHost);
        assert.equal(regYesPkg.typeser.mcp, true);
        for (const id of ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps']) {
            assert.ok(regYesPkg.dependencies[id] && existsSync(path.join(regYes, 'node_modules', id)), id);
        }
        await withDev(regYes, npmExecPath, async () => {
            const apps = readJson(path.join(regYes, 'typeser-apps.json')).applications;
            const mcpOrigin = `http://localhost:${apps['demo_typeser.integration'].targets.dev.entryPointId + 1}`;
            const mcpRes = await fetch(mcpOrigin + '/');
            assert.equal(mcpRes.status, 200);
            const disc = await fetch(mcpOrigin + '/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai');
            assert.equal(disc.status, 200);
        });
        console.log('PASS [MCP-R09 Yes]: Registry install (both Java hosts available) installed @typeser/java-host@' + candidateHost + ' + 3 MCP packages, completed Save to PG, and opened demo_typeser.integration + discovery.');

        // =========================================================================
        // 2. MCP-R12: Upgrade a previously published demo with its legacy registry preserving old typeser-apps.json without mcp flag, then disabling MCP
        // =========================================================================
        const legacyClient = path.join(work, 'legacy-client');
        mkdirSync(legacyClient);
        writeJson(path.join(legacyClient, 'package.json'), {name: 'legacy-client', private: true});
        await runNpm(legacyClient, npmExecPath, ['install', '--no-save', '--no-audit', '--no-fund', createPrevious]);

        const upgraded = path.join(work, 'upgraded-demo');
        const legacyOut = await runNpm(legacyClient, npmExecPath, [
            'create', 'typeser', '../upgraded-demo', '--', '--platform', platformPrevious, '--with-demo',
        ], {input: ['', detected.java, detected.pg, '', '', '', '', password, ''].join('\n'), password});
        assert.match(legacyOut, /First Save to PG committed for demo_typeser\./);

        // Confirm the previous demo registry has NO mcp field on demo_typeser.integration, and add a custom user site display name to verify preservation.
        const registryPath = path.join(upgraded, 'typeser-apps.json');
        const legacyRegistry = readJson(registryPath);
        assert.equal(legacyRegistry.applications['demo_typeser.integration'].mcp, undefined);
        legacyRegistry.applications['upgraded_demo.app'].name = 'Custom Upgraded App Name';
        writeJson(registryPath, legacyRegistry);
        const originalRegistryText = readFileSync(registryPath, 'utf8');

        // Build through the saved legacy site path before removing its installed SDK.
        await runNpm(upgraded, npmExecPath, ['install', '--no-audit', '--no-fund', platformCandidate, hostCandidate]);
        await runNpm(upgraded, npmExecPath, ['exec', '--', 'typeser', 'build', 'demo_typeser.integration'],
            {env: {TYPESER_MCP_ENABLED: 'true'}});
        const enabledHtml = readFileSync(path.join(upgraded, 'dist/index.html'), 'utf8');
        assert.match(enabledHtml, /<script\b[^>]*\btype="module"/);
        assert.doesNotMatch(enabledHtml, /MCP is disabled for this project/);
        assert.equal(readFileSync(registryPath, 'utf8'), originalRegistryText);
        // Exercise the same saved registry after switching MCP off.
        await runNpm(upgraded, npmExecPath, [
            'uninstall', '--no-audit', '--no-fund',
            '@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps',
        ]);
        const upgradedPkg = readJson(path.join(upgraded, 'package.json'));
        upgradedPkg.typeser = {...upgradedPkg.typeser, mcp: false};
        writeJson(path.join(upgraded, 'package.json'), upgradedPkg);
        for (const id of ['@modelcontextprotocol/client', '@modelcontextprotocol/core', '@modelcontextprotocol/ext-apps']) {
            assert.equal(existsSync(path.join(upgraded, 'node_modules', id)), false, id + ' must be removed');
        }
        assert.equal(readFileSync(registryPath, 'utf8'), originalRegistryText, 'User typeser-apps.json must stay preserved untouched');

        // Build demo_typeser.integration, demo_typeser.app, and demo_typeser.warehouse with preserved legacy registry (no mcp field) + MCP=No!
        for (const key of ['demo_typeser.integration', 'demo_typeser.app', 'demo_typeser.warehouse']) {
            await runNpm(upgraded, npmExecPath, ['exec', '--', 'typeser', 'build', key]);
        }
        const disabledHtml = readFileSync(path.join(upgraded, 'dist/index.html'), 'utf8');
        assert.ok(disabledHtml.length > 0);
        // Verify demo_typeser.integration specifically built its disabled entry cleanly:
        await runNpm(upgraded, npmExecPath, ['exec', '--', 'typeser', 'build', 'demo_typeser.integration']);
        assert.match(readFileSync(path.join(upgraded, 'dist/index.html'), 'utf8'), /MCP is disabled for this project\./);

        await withDev(upgraded, npmExecPath, async () => {
            // Re-run save:pg for demo_typeser so updated runtime SQL & a_site_http_route_refusal are installed.
            await runNpm(upgraded, npmExecPath, ['exec', '--', 'typeser', 'save-to-pg', 'dev', 'demo_typeser']);
            const apps = readJson(registryPath).applications;
            assert.equal(apps['upgraded_demo.app'].name, 'Custom Upgraded App Name');
            assert.equal(apps['demo_typeser.integration'].mcp, undefined);

            const appRes = await fetch(`http://localhost:${apps['demo_typeser.app'].targets.dev.entryPointId + 1}/`);
            assert.equal(appRes.status, 200);
            const whRes = await fetch(`http://localhost:${apps['demo_typeser.warehouse'].targets.dev.entryPointId + 1}/`);
            assert.equal(whRes.status, 200);

            const mcpOrigin = `http://localhost:${apps['demo_typeser.integration'].targets.dev.entryPointId + 1}`;
            const mcpPage = await fetch(mcpOrigin + '/');
            assert.equal(mcpPage.status, 503);
            assert.match(await mcpPage.text(), /MCP is disabled for this project\./);

            const mcpApi = await fetch(mcpOrigin + '/api/runtime-mcp/open-ai', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {}}),
            });
            assert.equal(mcpApi.status, 503);
            assert.equal((await mcpApi.json()).error, 'MCP is disabled for this project.');
        });
        console.log('PASS [MCP-R12]: Upgraded ' + previousVersion + ' demo project -> ' + candidateVersion + ' + @typeser/java-host@' + candidateHost + ' preserved user typeser-apps.json without mcp field, built demo_typeser.integration/app/warehouse cleanly with MCP=No and no SDK, and returned 503 on demo_typeser.integration and its API.');
    } finally {
        await registry.close();
        rmSync(work, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
});
