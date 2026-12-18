import {releaseDirectory} from '../../../scripts/release-directory.mjs';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {
    existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
    realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import {createServer as createHttpServer} from 'node:http';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {inspectExistingProject, portBase, prepareExistingProject, setupState} from '../../../packages/create-typeser/lib/project.mjs';
import {settings, startDatabase, stopDatabase} from '../../tooling/application/database.mjs';
import {withDev} from './create-dev-session.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
const wizardBin = path.join(repoRoot, 'packages/create-typeser/bin/create-typeser.mjs');
const platformVersion = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version;
const initializerVersion = JSON.parse(readFileSync(path.join(repoRoot, 'packages/create-typeser/package.json'), 'utf8')).version;
const releaseDir = releaseDirectory(repoRoot);
const platformArchive = path.join(releaseDir, `typeser-${platformVersion}.tgz`);
const initializerArchive = path.join(releaseDir, `create-typeser-${initializerVersion}.tgz`);

function readJson(file) {
    return JSON.parse(readFileSync(file, 'utf8'));
}

function hashTree(root, exclude = new Set()) {
    const hashes = {};
    function walk(dir, prefix = '') {
        for (const entry of readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (exclude.has(entry.name) || exclude.has(rel)) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full, rel);
            else if (entry.isFile()) hashes[rel] = createHash('sha256').update(readFileSync(full)).digest('hex');
        }
    }
    walk(root);
    return hashes;
}

async function allocateFreePort() {
    const server = createServer();
    return await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const {port} = server.address();
            server.close(() => resolve(port));
        });
    });
}

function runWizard(args, {cwd, input = '', env = {}, expected = 0, secretsToCheck = []} = {}) {
    const result = spawnSync(process.execPath, [wizardBin, ...args], {
        cwd,
        input,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 120000,
        env: {...process.env, ...env},
    });
    if (result.error) throw result.error;
    const output = (result.stdout ?? '') + (result.stderr ?? '');
    for (const secret of secretsToCheck) {
        if (secret) assert.ok(!output.includes(secret), 'A secret leaked into command output');
    }
    assert.equal(result.status, expected, `Expected exit ${expected}, got ${result.status}:\n${output.slice(-3200)}`);
    return {status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', output};
}

function makeMinimalClonedProject(dir, {
    name = 'cloned-app',
    schema = 'cloned_app',
    database = 'cloned_app',
    authoringPort = 24032,
    entryBase = 24000,
    javaHost = 'binary',
    javaModules = undefined,
    withNodeModules = false,
    withLockfile = false,
    typeserDep = '2.0.10',
    hostDep = undefined,
} = {}) {
    mkdirSync(path.join(dir, 'solutions', schema, 'app'), {recursive: true});
    mkdirSync(path.join(dir, 'java'), {recursive: true});
    const manifest = {
        name,
        private: true,
        type: 'module',
        scripts: {dev: 'typeser dev', build: `typeser build ${schema}.app`},
        dependencies: {
            typeser: typeserDep,
            ...(hostDep ? {'@typeser/java-host': hostDep} : {}),
        },
        typeser: {
            javaHost,
            mcp: false,
            ...(javaModules ? {javaModules} : {}),
        },
    };
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    if (withLockfile) {
        writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({name, lockfileVersion: 3, packages: {}}, null, 2) + '\n');
    }
    const registry = {
        version: 1,
        environments: {dev: {database, authoringProfile: 'dev', authoringPort}},
        schemas: {[schema]: {name, sourcePath: `solutions/${schema}`, targets: {dev: {authOrigin: `http://localhost:${entryBase + 11}`}}}},
        assets: {},
        applications: {
            [`${schema}.dba`]: {name: `${name} Configurator`, schema, requestMode: 'dba', targets: {dev: {entryPointId: entryBase}}},
            [`${schema}.auth`]: {name: `${name} Auth`, schema, requestMode: 'auth', targets: {dev: {entryPointId: entryBase + 10}}},
            [`${schema}.app`]: {name, schema, requestMode: 'dev', targets: {dev: {entryPointId: entryBase + 20}}},
        },
    };
    writeFileSync(path.join(dir, 'typeser-apps.json'), JSON.stringify(registry, null, 2) + '\n');
    writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n/secrets/\n/.local/\ndist/\ntarget/\n*.log\n');
    writeFileSync(path.join(dir, 'solutions', schema, 'md.tsx'), '// cloned metadata\n');
    if (withNodeModules) {
        installFakeTypeserNodeModules(dir);
    }
}

function installFakeTypeserNodeModules(dir, {failStartHost = false, failDatabase = false} = {}) {
    const pkgDir = path.join(dir, 'node_modules/typeser');
    mkdirSync(path.join(pkgDir, 'bin'), {recursive: true});
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({
        name: 'typeser',
        version: '2.0.10',
        typeserHost: '2.0.3',
        type: 'module',
        bin: {typeser: './bin/typeser.mjs'},
        exports: {'./local-runtime': './local-runtime.mjs'},
    }, null, 2));
    writeFileSync(path.join(pkgDir, 'bin/typeser.mjs'), '#!/usr/bin/env node\nconsole.log(JSON.stringify({publication_outcome: "committed"}));\n');
    writeFileSync(path.join(pkgDir, 'local-runtime.mjs'), [
        'import path from "node:path";',
        'export function dataPath(root) { return path.join(root, ".local/pgdata"); }',
        'export function pgProgram(root, plan, name) { return path.resolve(root, plan.pgBin, process.platform === "win32" ? name + ".exe" : name); }',
        failDatabase
            ? 'export function startDatabase() { throw new Error("stub-db-failure"); }'
            : 'export function startDatabase() { return false; }',
        'export function stopDatabase() {}',
        failStartHost
            ? 'export async function startHost() { throw new Error("stub-host-failure"); }'
            : 'export async function startHost() { return {pg: 1, pgBySchema: {}, async stop() {}}; }',
    ].join('\n') + '\n');
}

function makeFakeNpmScript(sandbox, {markerFile, fail = false, delayMs = 0, writeLock = true, failStartHost = false} = {}) {
    const file = path.join(sandbox, 'fake-npm-' + randomBytes(4).toString('hex') + '.cjs');
    writeFileSync(file, [
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        markerFile ? `fs.appendFileSync(${JSON.stringify(markerFile)}, process.pid + "\\n");` : '',
        delayMs ? `const end = Date.now() + ${delayMs}; while (Date.now() < end) {}` : '',
        fail ? 'console.error("simulated npm install failure"); process.exit(1);' : '',
        'const cwd = process.cwd();',
        'const pkgDir = path.join(cwd, "node_modules/typeser");',
        'fs.mkdirSync(path.join(pkgDir, "bin"), {recursive: true});',
        'fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({name:"typeser",version:"2.0.10",type:"module",bin:{typeser:"./bin/typeser.mjs"},exports:{"./local-runtime":"./local-runtime.mjs"}}));',
        'fs.writeFileSync(path.join(pkgDir, "bin/typeser.mjs"), "#!/usr/bin/env node\\nconsole.log(JSON.stringify({publication_outcome:\\"committed\\"}));\\n");',
        `fs.writeFileSync(path.join(pkgDir, "local-runtime.mjs"), ${JSON.stringify([
            'import path from "node:path";',
            'export function dataPath(root) { return path.join(root, ".local/pgdata"); }',
            'export function pgProgram(root, plan, name) { return path.resolve(root, plan.pgBin, process.platform === "win32" ? name + ".exe" : name); }',
            'export function startDatabase() { return false; }',
            'export function stopDatabase() {}',
            failStartHost
                ? 'export async function startHost() { throw new Error("simulated-host-failure"); }'
                : 'export async function startHost() { return {pg: 1, pgBySchema: {}, async stop() {}}; }',
        ].join('\n'))});`,
        writeLock ? 'fs.writeFileSync(path.join(cwd, "package-lock.json"), JSON.stringify({lockfileVersion: 3, updatedByFakeNpm: true}, null, 2) + "\\n");' : '',
    ].join('\n'));
    return file;
}

test('an unsupported first publication CLI and unconfirmed results stop before the next schema and ready', async t => {
    const root = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-outcome-'));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    const base = await portBase(root);
    makeMinimalClonedProject(root, {withNodeModules: true, entryBase: base, authoringPort: base + 32});
    const plan = {format: 1, base, name: 'cloned-app', schema: 'cloned_app', schemas: ['cloned_app', 'second'],
        template: {name: 'fixture', version: '1.0.0'}, javaHost: 'binary', mode: 'new',
        java: detectedBin('java'), postgresql: detectedBin('postgresql'), host: '127.0.0.1',
        port: base + 40, database: 'cloned_app', user: 'typeser_owner'};
    const control = randomBytes(24).toString('hex');
    const marker = path.join(root, 'publications');
    const dir = path.join(root, 'node_modules/typeser');
    const db = pathToFileURL(path.join(repoRoot, 'src/tooling/application/database.mjs')).href;
    writeFileSync(path.join(dir, 'local-runtime.mjs'), [
        'export {pgProgram, dataPath, startDatabase, stopDatabase} from ' + JSON.stringify(db) + ';',
        'export async function startHost() { return {pgBySchema: {}, async stop() {}}; }',
    ].join('\n'));
    mkdirSync(path.join(dir, 'src/sql/bootstrap'), {recursive: true});
    writeFileSync(path.join(dir, 'src/sql/bootstrap/0100-app.sql'), 'SELECT 1;\n');
    writeFileSync(path.join(dir, 'bin/typeser.mjs'), [
        'import {appendFileSync} from "node:fs";',
        'if (!process.argv.includes("--first-publication-only")) process.exit(3);',
        'if (process.argv.includes("--dry-run")) process.exit(process.env.OUTCOME === "unsupported" ? 1 : 0);',
        'appendFileSync("publications", process.argv[4] + "\\n");',
        'console.error(process.env.CONTROL);',
        'if (process.env.OUTCOME !== "empty") console.log(JSON.stringify({publication_outcome: process.env.OUTCOME === "nonzero" ? "committed" : process.env.OUTCOME}));',
        'if (process.env.OUTCOME === "nonzero") process.exitCode = 1;',
    ].join('\n'));
    prepareExistingProject(root, inspectExistingProject(root), plan, control);
    const state = path.join(root, '.local/create-typeser.json');
    const original = readFileSync(state, 'utf8');
    assert.ok(!original.includes(control));
    const outcomes = ['unsupported', 'unknown', 'empty', 'nonzero'];
    for (const [index, outcome] of outcomes.entries()) {
        const reply = runWizard([root, '--json'], {cwd: root, expected: 1, secretsToCheck: [control],
            env: {OUTCOME: outcome, CONTROL: control}});
        const status = JSON.parse(reply.stdout);
        assert.equal(status.status, 'failed');
        if (outcome === 'unsupported') {
            assert.match(status.error.reason, /--first-publication-only/);
            assert.ok(!existsSync(path.join(root, '.local/pgdata')));
            assert.ok(!existsSync(marker));
        } else {
            assert.equal(status.error.step, 'publish', status.error.reason);
            assert.equal(readFileSync(marker, 'utf8'), 'cloned_app\n'.repeat(index));
        }
        assert.equal(readFileSync(state, 'utf8'), original);
    }
});

test('--setup accepts a hoisted Java host and respects an incomplete nearer package', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-setup-hoist-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const root = path.join(sandbox, 'packages', 'app');
    makeMinimalClonedProject(root, {withNodeModules: true, hostDep: 'file:missing.tgz'});
    const host = path.join(sandbox, 'node_modules/@typeser/java-host');
    mkdirSync(host, {recursive: true});
    const manifest = path.join(host, 'package.json');
    writeFileSync(manifest, JSON.stringify({name: '@typeser/java-host', version: '2.0.2'}));
    writeFileSync(path.join(host, 'typeser-host.jar'), 'fixture');
    assert.throws(() => inspectExistingProject(root), /missing local path/, 'An incompatible hoisted version still requires installation');
    writeFileSync(manifest, JSON.stringify({name: '@typeser/java-host', version: '2.0.3'}));
    const project = inspectExistingProject(root);
    const steps = [];
    const prepared = prepareExistingProject(root, project, {}, '', {
        reuseSecrets: true, onStep(step) {
            assert.notEqual(step, 'installing project dependencies');
            steps.push(step);
        },
    });
    assert.equal(prepared.skipped, false);
    assert.ok(steps.includes('verifying installed typeser dependency'));
    mkdirSync(path.join(root, 'node_modules/@typeser/java-host'), {recursive: true});
    assert.throws(() => inspectExistingProject(root), /missing local path/);
});

test('CLI flags, --help, mandatory --setup, non-project rejections, and database.mjs diagnostics', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-setup-unit-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));

    // 1. --help documents --setup, .local skip rule, and Windows PowerShell npm.cmd
    const help = runWizard(['--help'], {cwd: sandbox});
    assert.match(help.output, /--setup/);
    assert.match(help.output, /\.local/);
    assert.match(help.output, /npm\.cmd/);

    // 2. --setup cannot be combined with scaffold flags
    for (const badFlags of [
        ['--setup', '--with-demo'],
        ['--setup', '--with=@example/orders@latest'],
        ['--setup', '--no-demo'],
        ['--setup', '--schema=orders'],
        ['--setup', '--db-mode=new'],
        ['--setup', '--dry-run'],
        ['--setup', '--sources-only'],
        ['--setup', '--template=@example/orders'],
        ['--setup', '--platform', 'typeser.tgz'],
        ['--setup', '--platform-version', '2.0.10'],
        ['--setup', '--java-host', 'source'],
        ['--setup', '--with-qr'],
        ['--setup', '--with-mcp'],
    ]) {
        const res = runWizard(['.', ...badFlags], {cwd: sandbox, expected: 1});
        assert.match(res.output, /Cannot combine --setup/);
    }

    // 3. --setup on empty or nonexistent directory fails
    const emptyDir = path.join(sandbox, 'empty');
    mkdirSync(emptyDir);
    assert.match(runWizard([emptyDir, '--setup'], {cwd: sandbox, expected: 1}).output, /not an existing TypeSer application/);
    assert.match(runWizard([path.join(sandbox, 'missing'), '--setup'], {cwd: sandbox, expected: 1}).output, /Directory does not exist/);

    // 4. Non-TypeSer directory (like check-create-typeser.mjs client) and platform-like checkout are rejected
    const nonApp = path.join(sandbox, 'non-app');
    mkdirSync(nonApp);
    writeFileSync(path.join(nonApp, 'package.json'), JSON.stringify({name: 'client', dependencies: {typeser: '2.0.10'}}));
    assert.match(runWizard([nonApp], {cwd: sandbox, expected: 1}).output, /already contains files/);
    assert.match(runWizard([nonApp, '--setup'], {cwd: sandbox, expected: 1}).output, /not an existing TypeSer application/);

    const platformLike = path.join(sandbox, 'platform-like');
    mkdirSync(platformLike);
    writeFileSync(path.join(platformLike, 'package.json'), JSON.stringify({name: 'typeser', private: true, dependencies: {react: '19.3.1'}}));
    writeFileSync(path.join(platformLike, 'typeser-apps.json'), JSON.stringify({version: 1, environments: {dev: {database: 'typeser', authoringPort: 18032}}, schemas: {}, applications: {}}));
    assert.match(runWizard([platformLike], {cwd: sandbox, expected: 1}).output, /already contains files/);
    assert.match(runWizard([platformLike, '--setup'], {cwd: sandbox, expected: 1}).output, /does not declare a typeser dependency/);

    // 5. Existing cloned TypeSer app without .local: without --setup gives explicit --setup hint and writes nothing
    const clone = path.join(sandbox, 'cloned-app');
    makeMinimalClonedProject(clone);
    const before = hashTree(clone);
    const noFlag = runWizard(['.'], {cwd: clone, expected: 1});
    assert.match(noFlag.output, /npm create typeser \. -- --setup/);
    assert.match(noFlag.output, /npm\.cmd/);
    assert.ok(!existsSync(path.join(clone, '.local')));
    assert.deepEqual(hashTree(clone), before);

    // 6. Existing cloned app WITH .local (no plan) without --setup does NOT suggest --setup
    const cloneWithEmptyLocal = path.join(sandbox, 'cloned-empty-local');
    makeMinimalClonedProject(cloneWithEmptyLocal);
    mkdirSync(path.join(cloneWithEmptyLocal, '.local'));
    const noFlagWithLocal = runWizard(['.'], {cwd: cloneWithEmptyLocal, expected: 1});
    assert.match(noFlagWithLocal.output, /already contains files/);
    assert.doesNotMatch(noFlagWithLocal.output, /--setup/);

    // 7. Existing cloned app WITH attached ready:false plan called without --setup does NOT resume
    const cloneAttachedUnfinished = path.join(sandbox, 'cloned-attached-unfinished');
    makeMinimalClonedProject(cloneAttachedUnfinished, {withNodeModules: true});
    mkdirSync(path.join(cloneAttachedUnfinished, '.local'));
    writeFileSync(path.join(cloneAttachedUnfinished, '.local/create-typeser.json'), JSON.stringify({
        format: 1, attached: true, ready: false, mode: 'existing', host: '127.0.0.1', port: 5432, database: 'cloned_app', user: 'u',
    }));
    const noFlagAttached = runWizard(['.'], {cwd: cloneAttachedUnfinished, expected: 1});
    assert.match(noFlagAttached.output, /does not resume --setup automatically/);

    // 8. settings(root) diagnostics in src/tooling/application/database.mjs
    assert.throws(() => settings(clone), err => {
        assert.match(err.message, /npm create typeser \. -- --setup/);
        assert.match(err.message, /npm\.cmd/);
        return true;
    });
    assert.throws(() => settings(cloneWithEmptyLocal), err => {
        assert.match(err.message, /\.local\/create-typeser\.json/);
        assert.match(err.message, /skips setup when \.local already exists/);
        return true;
    });
    const cloneBadJson = path.join(sandbox, 'cloned-bad-json');
    makeMinimalClonedProject(cloneBadJson);
    mkdirSync(path.join(cloneBadJson, '.local'));
    writeFileSync(path.join(cloneBadJson, '.local/create-typeser.json'), '{not-valid-json');
    assert.throws(() => settings(cloneBadJson), SyntaxError);
});

function built(dir, application = 'cloned_app.app', changes = {}) {
    mkdirSync(path.join(dir, '.local'));
    const file = path.join(dir, '.local/typeser-dist-files.json');
    writeFileSync(file, JSON.stringify({version: 2, application, files: ['index.html'], directories: [], ...changes}));
    return file;
}

function automaticSetup(dir, kind, npm, secretsToCheck = []) {
    const before = hashTree(dir);
    const local = path.join(dir, '.local');
    const present = existsSync(local);
    for (const flag of ['--json', '--non-interactive']) {
        const res = runWizard(['.', '--setup', flag], {cwd: dir, expected: kind === 'ready' ? 0 : 1,
            env: {npm_execpath: npm}, secretsToCheck});
        if (flag === '--json') {
            assert.equal(res.stderr, '');
            const result = JSON.parse(res.stdout);
            assert.equal(result.format, 1);
            if (kind === 'ready') {
                assert.equal(result.status, 'skipped');
                assert.match(result.reason, /completed local setup plan/);
                assert.match(result.reason, /Server availability was not checked/);
            } else {
                assert.equal(result.status, 'failed');
                assert.ok(result.error.step && result.error.reason);
                if (kind === 'path') assert.match(result.error.reason, /physical directory/);
                else {
                    assert.equal(result.error.kind, kind);
                    assert.match(result.error.fix, kind === 'SETUP_REQUIRED' ? /npm create typeser \. -- --setup/ : /Inspect \.local/);
                }
            }
        } else {
            assert.doesNotMatch(res.output, /Database mode|Java home|PostgreSQL bin|\?\s*$/im);
            if (kind === 'ready') assert.match(res.output, /completed local setup plan.*Server availability was not checked/);
            else if (kind === 'path') assert.match(res.output, /physical directory/);
            else if (kind === 'SETUP_REQUIRED') assert.match(res.output, /npm\.cmd create typeser \. -- --setup/);
            else assert.match(res.output, /Inspect \.local/);
        }
        assert.equal(existsSync(local), present);
        assert.deepEqual(hashTree(dir), before);
    }
}

test('--setup recognizes only an owned build, rechecks the dialog snapshot and preserves incomplete state', async t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-build-setup-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const marker = path.join(sandbox, 'npm.log');
    const npm = makeFakeNpmScript(sandbox, {markerFile: marker, fail: true});
    const fixture = name => {
        const dir = path.join(sandbox, name);
        makeMinimalClonedProject(dir);
        return dir;
    };
    const dir = fixture('built');
    automaticSetup(dir, 'SETUP_REQUIRED', npm);
    const file = built(dir);
    automaticSetup(dir, 'SETUP_REQUIRED', npm);
    assert.throws(() => settings(dir), /npm\.cmd create typeser \. -- --setup/);
    const before = hashTree(dir);
    const tools = [path.dirname(detectedBin('java')), detectedBin('postgresql')];
    const cancelled = runWizard(['--setup'], {cwd: dir, input: [...tools, ''].join('\n'), expected: 1, env: {npm_execpath: npm}});
    assert.match(cancelled.output, /Database mode/);
    assert.match(cancelled.output, /Setup cancelled/);
    assert.deepEqual(hashTree(dir), before);
    const initial = setupState(dir);
    const project = inspectExistingProject(dir);
    const changed = () => {
        const snapshot = hashTree(dir);
        assert.ok(prepareExistingProject(dir, project, {}, '', {initial}).skipped);
        assert.deepEqual(hashTree(dir), snapshot);
    };
    writeFileSync(file, readFileSync(file, 'utf8') + '\n');
    changed();
    writeFileSync(path.join(dir, '.local/other'), 'keep');
    changed();
    const control = randomBytes(12).toString('hex');
    const cases = [
        dir,
        ...[{version: 1}, {version: 3}, {application: 'unknown'}, {application: 'cloned_app.dba'},
            {files: ['../escape']}, {directories: ['a//b']}, {shared: ['/absolute']}, {shared: null},
            {files: ['C:\\a']}, {directories: {}}, {other: true}].map((change, index) => {
            const root = fixture('manifest-' + index);
            built(root, undefined, change);
            return root;
        }),
    ];
    const corrupt = fixture('corrupt');
    writeFileSync(built(corrupt), '{' + control);
    cases.push(corrupt);
    const folder = fixture('folder');
    mkdirSync(path.join(folder, '.local/typeser-dist-files.json'), {recursive: true});
    cases.push(folder);
    const external = path.join(sandbox, 'outside.json');
    const complete = {format: 1, ready: true, mode: 'existing', schema: 'cloned_app', javaHome: 'tools/java', control};
    writeFileSync(external, JSON.stringify(complete));
    for (const name of ['create-typeser.json', 'typeser-dist-files.json']) {
        const linked = fixture(name);
        mkdirSync(path.join(linked, '.local'));
        const link = path.join(linked, '.local', name);
        if (process.platform === 'win32') linkSync(external, link);
        else symlinkSync(external, link, 'file');
        cases.push(linked);
    }
    for (const root of cases) {
        automaticSetup(root, 'SETUP_PROTECTED', npm, [control]);
        const snapshot = hashTree(root);
        assert.match(runWizard(['--setup'], {cwd: root, env: {npm_execpath: npm}, secretsToCheck: [control]}).output, /Setup skipped/);
        assert.deepEqual(hashTree(root), snapshot);
        assert.throws(() => settings(root), /Inspect \.local/);
    }
    assert.deepEqual(readJson(external), complete);
    for (const name of ['typeser-dist-publish.lock', 'typeser-setup.lock', 'vite-backup-123', 'vite-build-456', 'create-typeser.json.next']) {
        const busy = fixture(name);
        built(busy);
        mkdirSync(path.join(busy, '.local', name));
        automaticSetup(busy, 'SETUP_BUSY', npm);
        writeFileSync(path.join(busy, '.local/create-typeser.json'), JSON.stringify(complete));
        automaticSetup(busy, 'SETUP_BUSY', npm, [control]);
        const snapshot = hashTree(busy);
        assert.match(runWizard(['--setup'], {cwd: busy, env: {npm_execpath: npm}, secretsToCheck: [control]}).output, /Setup skipped/);
        assert.deepEqual(hashTree(busy), snapshot);
        assert.ok(existsSync(path.join(busy, '.local', name)));
    }
    assert.ok(!existsSync(marker));
    const failed = fixture('failed');
    const manifest = built(failed);
    const original = readFileSync(manifest);
    const res = runWizard(['--setup'], {cwd: failed, env: {npm_execpath: npm}, expected: 1, secretsToCheck: [control],
        input: [...tools, 'new', String(await allocateFreePort()), 'typeser_owner', control, ''].join('\n')});
    assert.match(res.output, /Setup failed during installing project dependencies/);
    automaticSetup(failed, 'SETUP_BUSY', npm);
    assert.match(runWizard(['--setup'], {cwd: failed, env: {npm_execpath: npm}}).output, /Setup skipped/);
    assert.equal(readFileSync(marker, 'utf8').trim().split(/\r?\n/).length, 1);
    assert.ok(original.equals(readFileSync(manifest)));
});

test('--setup protects existing local data interactively and distinguishes automatic results', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-setup-skip-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));

    const npmMarker = path.join(sandbox, 'npm-marker.txt');
    const fakeNpm = makeFakeNpmScript(sandbox, {markerFile: npmMarker});

    const control = randomBytes(12).toString('hex');
    const existing = {format: 1, ready: true, mode: 'existing', schema: 'cloned_app', javaHome: 'tools/java', control};
    const fresh = {...existing, mode: 'new', pgBin: './tools/postgres/bin'};
    const cases = [
        {label: 'empty .local', prepare: dir => mkdirSync(path.join(dir, '.local'))},
        {label: 'unknown file', prepare: dir => {
            mkdirSync(path.join(dir, '.local'));
            writeFileSync(path.join(dir, '.local/foreign'), control);
        }},
        {label: '.local/pgdata without plan', prepare: dir => {
            mkdirSync(path.join(dir, '.local/pgdata'), {recursive: true});
            writeFileSync(path.join(dir, '.local/pgdata/PG_VERSION'), '18\n');
        }},
        {label: 'corrupt JSON plan', prepare: dir => {
            mkdirSync(path.join(dir, '.local'));
            writeFileSync(path.join(dir, '.local/create-typeser.json'), '{corrupted');
        }},
        {label: 'plan ready: false (attached)', prepare: dir => {
            mkdirSync(path.join(dir, '.local'));
            writeFileSync(path.join(dir, '.local/create-typeser.json'), JSON.stringify({format: 1, attached: true, ready: false}));
        }},
    ];
    const addPlan = (label, plan, manifest, ready = false) => cases.push({label, ready, prepare: dir => {
        if (manifest) built(dir);
        else mkdirSync(path.join(dir, '.local'));
        writeFileSync(path.join(dir, '.local/create-typeser.json'), JSON.stringify(plan));
    }});
    for (const manifest of [false, true]) for (const attached of [undefined, true]) {
        const context = ' manifest=' + manifest + ' attached=' + Boolean(attached);
        addPlan('incomplete' + context, {format: 1, ready: true, attached}, manifest);
        for (const plan of [existing, fresh]) addPlan(plan.mode + context, {...plan, attached}, manifest, true);
    }
    // Start from a complete plan so no unrelated missing property can mask the defect.
    for (const [key, values] of Object.entries({
        format: [undefined, 2, '1'], ready: [undefined, false, 'true'],
        mode: [undefined, 'unknown', 'server'],
        schema: [undefined, null, 7, '', '  '], javaHome: [undefined, null, 7, '', ' \t'],
        pgBin: [undefined, null, 7, '', '  '],
    })) {
        for (const value of values) addPlan('invalid ' + key + ' ' + String(value),
            {...(key === 'pgBin' ? fresh : existing), [key]: value}, true);
    }

    for (const [index, entry] of cases.entries()) {
        const dir = path.join(sandbox, `case-${index}`);
        makeMinimalClonedProject(dir, {withLockfile: true});
        mkdirSync(path.join(dir, 'dist'));
        writeFileSync(path.join(dir, 'dist/index.html'), 'keep');
        mkdirSync(path.join(dir, 'secrets'));
        writeFileSync(path.join(dir, 'secrets/dev-secrets.json'), JSON.stringify({
            TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:5432/cloned_app',
            TYPESER_DATABASE_USER: 'u',
            TYPESER_DATABASE_PASSWORD: 'secret-password',
            TYPESER_DEPLOY_TOKEN: 'secret-token',
        }));
        entry.prepare(dir);
        const before = hashTree(dir);
        const secretsToCheck = ['secret-password', 'secret-token', control];
        automaticSetup(dir, entry.ready ? 'ready' : 'SETUP_PROTECTED', fakeNpm, secretsToCheck);
        for (const args of [['.', '--setup'], ['--setup']]) {
            const res = runWizard(args, {cwd: dir, env: {npm_execpath: fakeNpm}, secretsToCheck});
            assert.equal(res.output.trim(), 'Setup skipped because .local already exists.', entry.label);
            assert.deepEqual(hashTree(dir), before, 'no files may change on interactive skip: ' + entry.label);
        }
        assert.ok(!existsSync(npmMarker), 'npm must not be called when skipping: ' + entry.label);
    }

    // .local as a regular file -> path error
    const fileLocal = path.join(sandbox, 'local-is-file');
    makeMinimalClonedProject(fileLocal);
    writeFileSync(path.join(fileLocal, '.local'), 'not a directory');
    assert.match(runWizard(['.', '--setup'], {cwd: fileLocal, expected: 1}).output, /Expected \.local to be a physical directory/);

    // .local as a symlink / junction -> path error
    const linkLocal = path.join(sandbox, 'local-is-link');
    const linkTarget = path.join(sandbox, 'external-local');
    makeMinimalClonedProject(linkLocal);
    mkdirSync(linkTarget);
    symlinkSync(linkTarget, path.join(linkLocal, '.local'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.match(runWizard(['.', '--setup'], {cwd: linkLocal, expected: 1}).output, /Expected \.local to be a physical directory/);
    for (const cwd of [fileLocal, linkLocal]) {
        automaticSetup(cwd, 'path', fakeNpm);
        const result = JSON.parse(runWizard(['--setup', '--json'], {cwd, expected: 1}).stdout);
        assert.equal(result.status, 'failed');
        assert.match(result.error.reason, /physical directory/);
    }
    assert.ok(!existsSync(npmMarker));
    assert.equal(realpathSync(path.join(linkLocal, '.local')), linkTarget);
    assert.deepEqual(readdirSync(linkTarget), []);
});

test('secrets validation, missing javaModules before .local, failure keeping .local, and concurrent --setup lock', async t => {
    const javaBin = detectedBin('java');
    const pgBin = detectedBin('postgresql');
    assert.ok(javaBin && pgBin, 'Local JDK 21-26 and PostgreSQL 18+ are required');

    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-setup-guards-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));

    // 1. Existing secrets validation failures happen BEFORE creating .local
    const badSecretCases = [
        {
            name: 'database mismatch',
            secret: {TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:5432/wrong_db', TYPESER_DATABASE_USER: 'owner', TYPESER_DATABASE_PASSWORD: 'pw', TYPESER_DEPLOY_TOKEN: 'tok'},
            pattern: /does not match environments\.dev\.database/,
        },
        {
            name: 'non-loopback host',
            secret: {TYPESER_DATABASE_URL: 'jdbc:postgresql://192.168.1.10:5432/cloned_app', TYPESER_DATABASE_USER: 'owner', TYPESER_DATABASE_PASSWORD: 'pw', TYPESER_DEPLOY_TOKEN: 'tok'},
            pattern: /loopback database host/,
        },
        {
            name: 'placeholder password',
            secret: {TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:5432/cloned_app', TYPESER_DATABASE_USER: 'owner', TYPESER_DATABASE_PASSWORD: '<local-password>', TYPESER_DEPLOY_TOKEN: 'tok'},
            pattern: /TYPESER_DATABASE_PASSWORD/,
        },
        {
            name: 'placeholder token',
            secret: {TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:5432/cloned_app', TYPESER_DATABASE_USER: 'owner', TYPESER_DATABASE_PASSWORD: 'pw', TYPESER_DEPLOY_TOKEN: '<random-token>'},
            pattern: /TYPESER_DEPLOY_TOKEN/,
        },
    ];
    for (const [i, item] of badSecretCases.entries()) {
        const dir = path.join(sandbox, `bad-secret-${i}`);
        makeMinimalClonedProject(dir);
        mkdirSync(path.join(dir, 'secrets'));
        writeFileSync(path.join(dir, 'secrets/dev-secrets.json'), JSON.stringify(item.secret));
        const res = runWizard(['.', '--setup'], {cwd: dir, expected: 1});
        assert.match(res.output, item.pattern, item.name);
        assert.ok(!existsSync(path.join(dir, '.local')), '.local must not be created on secret validation failure: ' + item.name);
        built(dir);
        const before = hashTree(dir);
        assert.match(runWizard(['--setup'], {cwd: dir, expected: 1}).output, item.pattern);
        assert.deepEqual(hashTree(dir), before);
    }

    // 2. Selecting mode "server" or mode "new" with localhost when secrets/dev-secrets.json exists fails BEFORE creating .local
    const existingSecretDir = path.join(sandbox, 'existing-secret-server');
    makeMinimalClonedProject(existingSecretDir);
    mkdirSync(path.join(existingSecretDir, 'secrets'));
    writeFileSync(path.join(existingSecretDir, 'secrets/dev-secrets.json'), JSON.stringify({
        TYPESER_DATABASE_URL: 'jdbc:postgresql://localhost:5432/cloned_app',
        TYPESER_DATABASE_USER: 'owner',
        TYPESER_DATABASE_PASSWORD: 'valid-password',
        TYPESER_DEPLOY_TOKEN: 'valid-token',
    }));
    const serverRefused = runWizard(['.', '--setup'], {
        cwd: existingSecretDir,
        input: [path.dirname(javaBin), pgBin, 'server', ''].join('\n'),
        expected: 1,
        secretsToCheck: ['valid-password', 'valid-token'],
    });
    assert.match(serverRefused.output, /cannot reuse an existing secrets\/dev-secrets\.json/);
    assert.ok(!existsSync(path.join(existingSecretDir, '.local')));

    const newOnLocalhost = runWizard(['.', '--setup'], {
        cwd: existingSecretDir,
        input: [path.dirname(javaBin), pgBin, 'new', ''].join('\n'),
        expected: 1,
        secretsToCheck: ['valid-password', 'valid-token'],
    });
    assert.match(newOnLocalhost.output, /requires host 127\.0\.0\.1/);
    assert.ok(!existsSync(path.join(existingSecretDir, '.local')));
    built(existingSecretDir);
    const secretBefore = hashTree(existingSecretDir);
    for (const mode of ['new', 'server']) {
        const refused = runWizard(['--setup'], {cwd: existingSecretDir, expected: 1,
            input: [path.dirname(javaBin), pgBin, mode, ''].join('\n'), secretsToCheck: ['valid-password', 'valid-token']});
        assert.match(refused.output, mode === 'new' ? /requires host 127\.0\.0\.1/ : /cannot reuse/);
        assert.deepEqual(hashTree(existingSecretDir), secretBefore);
    }

    // 3. Missing javaModules.dev JAR fails BEFORE creating .local
    const missingJarDir = path.join(sandbox, 'missing-jar');
    makeMinimalClonedProject(missingJarDir, {javaModules: {dev: ['java/target/custom-ext.jar']}});
    const jarErr = runWizard(['.', '--setup'], {cwd: missingJarDir, expected: 1});
    assert.match(jarErr.output, /java\/target\/custom-ext\.jar/);
    assert.match(jarErr.output, /mvn package/);
    assert.ok(!existsSync(path.join(missingJarDir, '.local')));

    // 4. Failure after .local creation keeps .local, reports step, does not advise re-running --setup or deleting .local, and subsequent --setup skips
    const failDir = path.join(sandbox, 'fail-after-local');
    makeMinimalClonedProject(failDir);
    const failNpm = makeFakeNpmScript(sandbox, {fail: true});
    const freePgPort = await allocateFreePort();
    const pw = 'fail-pw-' + randomBytes(8).toString('hex');
    const failRes = runWizard(['.', '--setup'], {
        cwd: failDir,
        input: [path.dirname(javaBin), pgBin, 'new', String(freePgPort), 'typeser_owner', pw, ''].join('\n'),
        env: {npm_execpath: failNpm},
        expected: 1,
        secretsToCheck: [pw],
    });
    assert.ok(existsSync(path.join(failDir, '.local')));
    assert.match(failRes.output, /Setup failed during installing project dependencies/);
    assert.doesNotMatch(failRes.output, /run npm create typeser again/i);
    assert.doesNotMatch(failRes.output, /delete .*\.local|remove .*\.local/i);
    // Subsequent --setup skips immediately with exit 0
    const skipAfterFail = runWizard(['.', '--setup'], {cwd: failDir, env: {npm_execpath: failNpm}, expected: 0});
    assert.equal(skipAfterFail.stdout.trim(), 'Setup skipped because .local already exists.');

    // 5. Concurrent --setup calls on the same clone: only the process creating .local invokes npm; the other skips with exit 0
    const spawnSetup = (raceDir, raceNpm, port) => new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [wizardBin, '.', '--setup'], {
            cwd: raceDir,
            windowsHide: true,
            env: {...process.env, npm_execpath: raceNpm},
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stdout = '', stderr = '';
        child.stdout.on('data', chunk => { stdout += chunk; });
        child.stderr.on('data', chunk => { stderr += chunk; });
        child.on('error', reject);
        child.on('close', code => resolve({code, stdout, stderr}));
        child.stdin.end([path.dirname(javaBin), pgBin, 'new', String(port), 'typeser_owner', 'race-pass-123', ''].join('\n'));
    });
    for (const afterBuild of [false, true]) {
        const raceDir = path.join(sandbox, 'race-' + afterBuild);
        makeMinimalClonedProject(raceDir);
        if (afterBuild) built(raceDir);
        const raceMarker = path.join(sandbox, 'npm-' + afterBuild + '.log');
        const raceNpm = makeFakeNpmScript(sandbox, {markerFile: raceMarker, delayMs: 400, failStartHost: true});
        const ports = [await allocateFreePort(), await allocateFreePort()];
        const runs = await Promise.all(ports.map(port => spawnSetup(raceDir, raceNpm, port)));
        assert.equal(runs.filter(r => r.code === 0 && r.stdout.includes('Setup skipped because .local already exists.')).length, 1);
        assert.equal(runs.filter(r => r.code !== 0).length, 1);
        const plan = readJson(path.join(raceDir, '.local/create-typeser.json'));
        assert.ok(ports.includes(plan.port) && !plan.ready);
        const prior = hashTree(raceDir);
        assert.match(runWizard(['--setup'], {cwd: raceDir, env: {npm_execpath: raceNpm}}).output, /Setup skipped/);
        automaticSetup(raceDir, 'SETUP_PROTECTED', raceNpm);
        assert.deepEqual(hashTree(raceDir), prior);
        assert.equal(readFileSync(raceMarker, 'utf8').trim().split(/\r?\n/).length, 1, 'Only the setup owner may invoke npm');
    }
});

test('E2E: clone --setup (new before/after npm install, reusing secrets in existing/new, server conflict & success, javaModules)', async t => {
    const javaBin = detectedBin('java');
    const pgBin = detectedBin('postgresql');
    assert.ok(javaBin && pgBin && existsSync(platformArchive) && existsSync(initializerArchive) && process.env.npm_execpath,
        'Run through npm with both release archives, PostgreSQL 18+ and JDK 21-26 installed');

    const npm = process.env.npm_execpath;
    const work = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-setup-e2e-'));
    let srvStarted = false;
    let srvData = '';
    const pgExe = name => path.join(pgBin, process.platform === 'win32' ? name + '.exe' : name);
    try {

    writeFileSync(path.join(work, 'package.json'), JSON.stringify({name: 'setup-e2e-client', private: true}));

    function runCmd(exe, args, {cwd, input = '', expected = 0, env = {}, secretsToCheck = [], stdio = undefined} = {}) {
        const result = spawnSync(exe, args, {
            cwd,
            ...(stdio ? {stdio} : {input, encoding: 'utf8'}),
            windowsHide: true,
            timeout: 900000,
            env: {...process.env, ...env},
        });
        if (result.error) throw result.error;
        const output = (result.stdout ?? '') + (result.stderr ?? '');
        for (const s of secretsToCheck) {
            if (s) assert.ok(!output.includes(s), 'Secret leaked in output');
        }
        assert.equal(result.status, expected, `Expected exit ${expected}, got ${result.status}:\n${output.slice(-3600)}`);
        return output;
    }

    const runNpm = (args, options) => runCmd(process.execPath, [npm, ...args], options);
    runNpm(['install', '--no-save', '--no-audit', '--no-fund', initializerArchive], {cwd: work});
    // npm create resolves create-typeser@* from the registry when the clone has no initializer installed.
    // Serve the exact fresh tarball under that name. Other packages still resolve from the normal registry.
    const defaultRegistry = runNpm(['config', 'get', 'registry'], {cwd: work}).trim();
    const initializerBytes = readFileSync(initializerArchive);
    const integrity = 'sha512-' + createHash('sha512').update(initializerBytes).digest('base64');
    let initializerDownloads = 0;
    const registryServer = createHttpServer((req, res) => {
        const route = new URL(req.url, registryUrl);
        if (route.pathname === '/create-typeser') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({name: 'create-typeser', 'dist-tags': {latest: initializerVersion}, versions: {
                [initializerVersion]: {name: 'create-typeser', version: initializerVersion,
                    bin: {'create-typeser': 'bin/create-typeser.mjs'}, dist: {tarball: registryUrl + 'initializer.tgz', integrity}},
            }}));
        } else if (route.pathname === '/initializer.tgz') {
            initializerDownloads++;
            res.end(initializerBytes);
        } else {
            res.writeHead(302, {Location: new URL(req.url, defaultRegistry).href});
            res.end();
        }
    });
    await new Promise((resolve, reject) => registryServer.once('error', reject).listen(0, '127.0.0.1', resolve));
    const registryUrl = 'http://127.0.0.1:' + registryServer.address().port + '/';
    t.after(() => { registryServer.close(); registryServer.closeAllConnections(); });

    async function setup(cwd, {input = '', expected = 0, secretsToCheck = []} = {}) {
        const [exe, ...args] = process.platform === 'win32'
            ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', 'npm.cmd create typeser . -- --setup; exit $LASTEXITCODE']
            : [process.execPath, npm, 'create', 'typeser', '.', '--', '--setup'];
        const child = spawn(exe, args, {cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
            timeout: 180000, env: {...process.env, npm_config_registry: registryUrl,
                npm_config_cache: path.join(work, 'npm-cache'), npm_config_yes: 'true'}});
        let output = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk.toString(); });
        child.stdin.on('error', error => { if (error.code !== 'EPIPE') child.emit('error', error); });
        child.stdin.end(input);
        const status = await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('close', resolve);
        });
        for (const secret of secretsToCheck) assert.ok(!output.includes(secret), 'Secret leaked in output');
        assert.equal(status, expected, output.slice(-4500));
        return output;
    }

    async function verifyDev(app, verify) {
        try {
            await withDev(app, npm, verify);
        } catch (error) {
            const hostLog = path.join(app, '.local/host.log');
            if (!existsSync(hostLog)) throw error;
            const secrets = readJson(path.join(app, 'secrets/dev-secrets.json'));
            const log = readFileSync(hostLog, 'utf8')
                .replaceAll(secrets.TYPESER_DATABASE_PASSWORD, '[redacted]')
                .replaceAll(secrets.TYPESER_DEPLOY_TOKEN, '[redacted]');
            throw new Error(error.message + '\n' + log.slice(-6000), {cause: error});
        }
    }

    // 1. Create source application with demo, then make a recognizable user edit in md.tsx
    const sourceApp = path.join(work, 'origin-app');
    const originPassword = randomBytes(16).toString('hex');
    const createOut = runCmd(process.execPath, [npm, 'create', 'typeser', sourceApp, '--', '--platform', platformArchive, '--with-demo'], {
        cwd: work,
        input: ['', path.dirname(javaBin), pgBin, 'new', '', '', '', originPassword, ''].join('\n'),
        secretsToCheck: [originPassword],
    });
    assert.match(createOut, /First Save to PG committed for origin_app\./);
    assert.match(createOut, /First Save to PG committed for demo_typeser\./);

    const editMarker = '// Cloned consumer edit marker ' + randomBytes(6).toString('hex');
    const mdRel = 'solutions/origin_app/md.tsx';
    writeFileSync(path.join(sourceApp, mdRel), readFileSync(path.join(sourceApp, mdRel), 'utf8') + '\n' + editMarker + '\n');

    // The query returns label$, which an ordinary Save to PG adds to the tracked fields$ initializer.
    const formRel = 'solutions/origin_app/forms/empty_home.tsx';
    const formFile = path.join(sourceApp, formRel);
    const form = readFileSync(formFile, 'utf8');
    const dynamicView = [
        'function rows$() {',
        '    return {',
        '        ref$: "00000000-0000-0000-0000-00010068ffec",',
        '        custom_query$: true,',
        '        key_type$: q_dynamic_list_key_type.row_key$,',
        '        key_fields$: [{path$: [1]}],',
        '        fields$: [{field$: {field$: keyNames$.ordinal$ as "ordinal$", value_role$: attr_scalar, value_type$: sys_integer}}],',
        '        data_parameters$: [],',
        '        settings$: [],',
        '        ...__IS_DEV__ ? {query_text$: "SELECT n::sys_integer AS ordinal$, (\'Cloned row \' || n)::sys_string AS label$ FROM generate_series(1, 3) AS series(n)"} : undefined,',
        '    } as const;',
        '}',
    ].join('\n');
    const editedForm = form.replace('import {md_form}', 'import {attr_dynamic_view, attr_scalar, md_form, sys_integer}')
        .replace('// auto code here:', 'import {md_dynamic_view, q_dynamic_list_key_type} from "typeser/query/dynamic-view";\n' +
            'import type {DynamicViewResultRow} from "typeser/query/dynamic-view";\n' +
            'import {keyNames$} from "typeser/key-names";\n\n// auto code here:')
        .replace('/*<<MD*/', '/*<<MD*/\n' + dynamicView + '\n')
        .replace('extends md_form {', 'extends md_form {\n    declare rows$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof rows$>>>;')
        .replace('        static$: ()', '        instanceFields$: () => ({rows$: {role: attr_dynamic_view, type: rows$, code$: 1}}),\n        static$: ()');
    assert.notEqual(form, editedForm);
    writeFileSync(formFile, editedForm + '\n' + editMarker + '\n');

    const database = 'cloned_dev';
    const git = (cwd, ...args) => runCmd('git', ['-c', 'core.autocrlf=false', ...args], {cwd}).trim();
    git(sourceApp, 'init', '-q');
    git(sourceApp, 'add', '.');
    const tree = git(sourceApp, 'write-tree');

    // Clone the staged fixture without committing. Only Git-tracked files are checked out.
    function cloneTracked(targetDir, {includeLockfile = false, includeDemo = true} = {}) {
        git(work, 'clone', '-q', '--shared', sourceApp, targetDir);
        git(targetDir, 'read-tree', '--reset', '-u', tree);
        if (!includeLockfile) git(targetDir, 'rm', '-f', '--', 'package-lock.json');
        const regFile = path.join(targetDir, 'typeser-apps.json');
        const reg = readJson(regFile);
        reg.environments.dev.database = database;
        if (!includeDemo) {
            delete reg.schemas.demo_typeser;
            for (const key of Object.keys(reg.applications)) {
                if (key.startsWith('demo_typeser.')) delete reg.applications[key];
            }
        }
        writeFileSync(regFile, JSON.stringify(reg, null, 2) + '\n');
    }

    function trackedHashes(dir, {includeLockfile = false} = {}) {
        const files = git(dir, 'ls-files', '-z').split('\0').filter(file => file && (includeLockfile || file !== 'package-lock.json'));
        return Object.fromEntries(files.map(file => [file, createHash('sha256').update(readFileSync(path.join(dir, file))).digest('hex')]));
    }

    // 2. Clone A (without package-lock.json, before npm install) -> --setup in mode "new" with demo
    const cloneA = path.join(work, 'clone-a');
    cloneTracked(cloneA, {includeLockfile: false, includeDemo: true});
    const cloneABefore = trackedHashes(cloneA);
    const cloneAPw = randomBytes(16).toString('hex') + ' :$\\*';
    const cloneAOut = await setup(cloneA, {
        input: [path.dirname(javaBin), pgBin, 'new', '', '', cloneAPw, ''].join('\n'),
        secretsToCheck: [cloneAPw],
    });
    assert.ok(initializerDownloads > 0, 'npm create must use the fresh local initializer archive');
    assert.match(cloneAOut, /First Save to PG committed for origin_app\./);
    assert.match(cloneAOut, /First Save to PG committed for demo_typeser\./);
    assert.ok(existsSync(path.join(cloneA, 'package-lock.json')), 'npm install should create package-lock.json when absent');
    assert.equal(readFileSync(path.join(cloneA, formRel), 'utf8'), editedForm + '\n' + editMarker + '\n',
        'First Save to PG from --setup must leave the Dynamic View initializer unchanged');
    assert.deepEqual(trackedHashes(cloneA), cloneABefore, 'All tracked files except package-lock.json must keep identical SHA-256');
    const cloneAPlan = readJson(path.join(cloneA, '.local/create-typeser.json'));
    assert.equal(cloneAPlan.ready, true);
    assert.equal(runCmd(pgExe('postgres'), ['-D', path.join(cloneA, '.local/pgdata'), '-C', 'max_locks_per_transaction']).trim(), '128');
    assert.equal(cloneAPlan.attached, true);
    assert.equal(cloneAPlan.database, database);
    assert.deepEqual(cloneAPlan.schemas, ['origin_app', 'demo_typeser']);

    // Verify cloneA starts with npm run dev and serves the user edit in md.tsx; while cloneA's DB is running, also test existing-secrets attach!
    const cloneBExisting = path.join(work, 'clone-b-existing');
    await verifyDev(cloneA, async () => {
        const reg = readJson(path.join(cloneA, 'typeser-apps.json'));
        const health = await (await fetch(`http://localhost:${reg.environments.dev.authoringPort}/api/health-status`)).json();
        for (const site of Object.values(reg.applications)) {
            const port = site.targets.dev.entryPointId;
            assert.ok(Number(health.apps[port].pg) > 0, `Expected published pg > 0 for ${site.name}`);
            if (site.schema === 'origin_app' && site.requestMode === 'dba') {
                const mainTsx = await (await fetch(`http://localhost:${port + 1}/main.tsx`)).text();
                const mdUrl = [...mainTsx.matchAll(/from\s*["']([^"']+)["']/g)].map(m => m[1]).find(u => u.split('?')[0].endsWith('/md.tsx'));
                assert.ok(mdUrl, 'Expected md.tsx import from dba main.tsx');
                const mdBody = await (await fetch(new URL(mdUrl, `http://localhost:${port + 1}/main.tsx`))).text();
                assert.ok(mdBody.includes(editMarker), 'Expected cloned md.tsx user edit to be served');
            }
        }

        // 3. Clone B: reuse pre-populated secrets/dev-secrets.json in "existing" mode against cloneA's running DB
        cloneTracked(cloneBExisting);
        mkdirSync(path.join(cloneBExisting, 'secrets'));
        const preSecretFile = path.join(cloneBExisting, 'secrets/dev-secrets.json');
        const cloneASecret = readJson(path.join(cloneA, 'secrets/dev-secrets.json'));
        const customToken = 'existing-token-' + randomBytes(16).toString('hex');
        writeFileSync(preSecretFile, JSON.stringify({
            ...cloneASecret,
            TYPESER_DEPLOY_TOKEN: customToken,
        }, null, 2) + '\n');
        const oldTime = new Date(Date.now() - 60000);
        utimesSync(preSecretFile, oldTime, oldTime);
        const secretHashBefore = createHash('sha256').update(readFileSync(preSecretFile)).digest('hex');
        const secretMtimeBefore = statSync(preSecretFile).mtimeMs;

        const existingOut = await setup(cloneBExisting, {
            input: [path.dirname(javaBin), pgBin, 'existing', ''].join('\n'),
            secretsToCheck: [cloneAPw, customToken],
        });
        assert.match(existingOut, /Reusing secrets\/dev-secrets\.json/);
        assert.doesNotMatch(existingOut, /First Save to PG committed/);
        assert.equal(createHash('sha256').update(readFileSync(preSecretFile)).digest('hex'), secretHashBefore);
        assert.equal(statSync(preSecretFile).mtimeMs, secretMtimeBefore);
        assert.equal(readJson(path.join(cloneBExisting, '.local/create-typeser.json')).ready, true);
        const builtExisting = path.join(work, 'existing-after-build');
        cloneTracked(builtExisting);
        built(builtExisting, 'origin_app.app');
        mkdirSync(path.join(builtExisting, 'secrets'));
        const reused = path.join(builtExisting, 'secrets/dev-secrets.json');
        writeFileSync(reused, readFileSync(preSecretFile));
        const attached = await setup(builtExisting, {
            input: [path.dirname(javaBin), pgBin, 'existing', ''].join('\n'), secretsToCheck: [cloneAPw, customToken],
        });
        assert.match(attached, /Reusing secrets\/dev-secrets\.json/);
        assert.doesNotMatch(attached, /First Save to PG committed/);
        assert.equal(createHash('sha256').update(readFileSync(reused)).digest('hex'), secretHashBefore);
        // Verify cloneA's DB pg version was not mutated by existing attach
        const healthAfter = await (await fetch(`http://localhost:${reg.environments.dev.authoringPort}/api/health-status`)).json();
        assert.deepEqual(healthAfter.apps, health.apps);

        const ordinarySave = JSON.parse(runNpm(['run', '--silent', 'save:pg'], {cwd: cloneA}));
        assert.equal(ordinarySave.publication_outcome, 'committed');
        assert.equal(ordinarySave.synchronized_dynamic_views, 1);
        const synchronizedForm = readFileSync(path.join(cloneA, formRel), 'utf8');
        assert.match(synchronizedForm, /fields\$:[^\n]*"label\$"/);
        assert.ok(synchronizedForm.includes(editMarker));
        const protectedForm = trackedHashes(cloneA);
        const repeat = runNpm(['run', '--silent', 'save:pg', '--', '--first-publication-only'], {cwd: cloneA, expected: 1});
        assert.match(repeat, /configuration is already published/i);
        assert.deepEqual(trackedHashes(cloneA), protectedForm);
    });
    t.diagnostic('npm create path, first publications, Dynamic View preservation and ordinary synchronization');

    const owner = {};
    const started = startDatabase(cloneA, cloneAPlan, owner);
    try {
        await verifyDev(cloneBExisting, async () => {
            const registry = readJson(path.join(cloneBExisting, 'typeser-apps.json'));
            const health = await (await fetch('http://localhost:' + registry.environments.dev.authoringPort + '/api/health-status')).json();
            for (const key of ['origin_app.dba', 'demo_typeser.dba']) {
                assert.ok(Number(health.apps[registry.applications[key].targets.dev.entryPointId].pg) > 0);
            }
        });
    } finally {
        if (started) stopDatabase(cloneA, cloneAPlan, owner);
    }
    t.diagnostic('existing reused secrets byte-for-byte, left publication versions unchanged and started npm run dev');

    // 4. Clone C: with package-lock.json and pre-installed node_modules (user ran npm install first, then npm run dev failed)
    const cloneC = path.join(work, 'clone-c-after-install');
    cloneTracked(cloneC, {includeLockfile: true, includeDemo: false});
    runCmd(process.execPath, [npm, 'install', '--include=dev', '--workspaces=false', '--no-fund', '--no-audit'], {cwd: cloneC});
    // Before --setup, npm run dev gives clear --setup hint instead of raw ENOENT
    const devBeforeSetup = runCmd(process.execPath, [npm, 'run', 'dev'], {cwd: cloneC, expected: 1});
    assert.match(devBeforeSetup, /npm create typeser \. -- --setup/);
    runNpm(['run', 'build'], {cwd: cloneC});
    assert.match(runNpm(['run', 'dev'], {cwd: cloneC, expected: 1}), /npm\.cmd create typeser \. -- --setup/);
    const cloneCBefore = trackedHashes(cloneC, {includeLockfile: true});
    const cloneCPw = randomBytes(16).toString('hex');
    const cloneCOut = (await Promise.all([1, 2].map(() => setup(cloneC, {
        input: [path.dirname(javaBin), pgBin, 'new', '', '', cloneCPw, ''].join('\n'),
        secretsToCheck: [cloneCPw],
    })))).join('\n');
    assert.equal(cloneCOut.match(/First Save to PG committed for origin_app\./g)?.length, 1);
    assert.equal(cloneCOut.match(/Setup skipped because \.local already exists\./g)?.length, 1);
    assert.match(cloneCOut, /First Save to PG committed for origin_app\./);
    assert.doesNotMatch(cloneCOut, /Installing project dependencies/);
    assert.deepEqual(trackedHashes(cloneC, {includeLockfile: true}), cloneCBefore);
    await verifyDev(cloneC, async () => {
        const reg = readJson(path.join(cloneC, 'typeser-apps.json'));
        const health = await (await fetch(`http://localhost:${reg.environments.dev.authoringPort}/api/health-status`)).json();
        assert.equal(Number(health.apps[reg.applications['origin_app.dba'].targets.dev.entryPointId].pg), 1);
    });
    t.diagnostic('new started npm run dev with dependencies already installed and preserved the lockfile');

    // 5. Clone D: reuse pre-populated secrets/dev-secrets.json in "new" mode (fresh cluster with credentials from file)
    const cloneD = path.join(work, 'clone-d-new-reuse');
    cloneTracked(cloneD, {includeLockfile: true, includeDemo: false});
    const cloneDLockfile = path.join(cloneD, 'package-lock.json');
    const staleLock = readJson(cloneDLockfile);
    staleLock.name = staleLock.packages[''].name = 'previous-project-name';
    writeFileSync(cloneDLockfile, JSON.stringify(staleLock, null, 2) + '\n');
    const cloneDBefore = trackedHashes(cloneD);
    mkdirSync(path.join(cloneD, 'secrets'));
    const cloneDPort = await allocateFreePort();
    const cloneDPw = randomBytes(16).toString('hex');
    const cloneDToken = 'reuse-new-token-' + randomBytes(12).toString('hex');
    const cloneDSecretFile = path.join(cloneD, 'secrets/dev-secrets.json');
    writeFileSync(cloneDSecretFile, JSON.stringify({
        TYPESER_DATABASE_URL: 'jdbc:postgresql://127.0.0.1:' + cloneDPort + '/' + database,
        TYPESER_DATABASE_USER: 'custom_owner',
        TYPESER_DATABASE_PASSWORD: cloneDPw,
        TYPESER_DEPLOY_TOKEN: cloneDToken,
    }, null, 2) + '\n');
    const past = new Date(Date.now() - 60000);
    utimesSync(cloneDSecretFile, past, past);
    const dHashBefore = createHash('sha256').update(readFileSync(cloneDSecretFile)).digest('hex');
    const dMtimeBefore = statSync(cloneDSecretFile).mtimeMs;
    const cloneDOut = await setup(cloneD, {
        input: [path.dirname(javaBin), pgBin, 'new', ''].join('\n'),
        secretsToCheck: [cloneDPw, cloneDToken],
    });
    assert.match(cloneDOut, /Reusing secrets\/dev-secrets\.json/);
    assert.match(cloneDOut, /Installing project dependencies/);
    assert.match(cloneDOut, /First Save to PG committed for origin_app\./);
    assert.equal(readJson(cloneDLockfile).name, readJson(path.join(cloneD, 'package.json')).name);
    assert.deepEqual(trackedHashes(cloneD), cloneDBefore);
    assert.equal(createHash('sha256').update(readFileSync(cloneDSecretFile)).digest('hex'), dHashBefore);
    assert.equal(statSync(cloneDSecretFile).mtimeMs, dMtimeBefore);
    const cloneDPlan = readJson(path.join(cloneD, '.local/create-typeser.json'));
    assert.equal(cloneDPlan.port, cloneDPort);
    assert.equal(cloneDPlan.user, 'custom_owner');
    assert.equal(cloneDPlan.ready, true);
    const builtNew = path.join(work, 'new-after-build');
    cloneTracked(builtNew, {includeDemo: false});
    built(builtNew, 'origin_app.app');
    mkdirSync(path.join(builtNew, 'secrets'));
    const saved = path.join(builtNew, 'secrets/dev-secrets.json');
    writeFileSync(saved, readFileSync(cloneDSecretFile));
    const reusedNew = await setup(builtNew, {
        input: [path.dirname(javaBin), pgBin, 'new', ''].join('\n'), secretsToCheck: [cloneDPw, cloneDToken],
    });
    assert.match(reusedNew, /First Save to PG committed for origin_app\./);
    assert.equal(createHash('sha256').update(readFileSync(saved)).digest('hex'), dHashBefore);
    t.diagnostic('new reused the existing loopback credentials without rewriting secrets and refreshed a stale lockfile');

    // 6. Clone E & F: server mode conflict (safe refusal) and server mode success against a disposable PostgreSQL server
    srvData = path.join(work, 'disposable-pg');
    const srvPort = await allocateFreePort();
    const srvAdmin = randomBytes(16).toString('hex') + " :'\\$";
    const pwfile = path.join(work, 'srv.pw');
    writeFileSync(pwfile, srvAdmin + '\n', {mode: 0o600});
    runCmd(pgExe('initdb'), ['-D', srvData, '-U', 'local_admin', '--pwfile=' + pwfile, '--auth=scram-sha-256', '--locale=C',
        '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'port=' + srvPort], {cwd: work, secretsToCheck: [srvAdmin]});
    unlinkSync(pwfile);
    // A Windows postmaster can retain pg_ctl's pipe handles after pg_ctl exits.
    runCmd(pgExe('pg_ctl'), ['-D', srvData, '-l', path.join(work, 'srv-pg.log'), '-w', 'start'], {cwd: work, stdio: 'inherit'});
    srvStarted = true;
    const runSql = statement => runCmd(pgExe('psql'), ['-XqwAt', '-h', '127.0.0.1', '-p', String(srvPort),
        '-U', 'local_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', statement], {
        cwd: work, env: {PGPASSWORD: srvAdmin}, secretsToCheck: [srvAdmin],
    }).trim();

    // 6a. Database name conflict on server
    runSql('CREATE DATABASE ' + database);
    const cloneConflict = path.join(work, 'clone-e-server-conflict');
    cloneTracked(cloneConflict, {includeLockfile: false, includeDemo: false});
    const conflictOut = await setup(cloneConflict, {
        input: [path.dirname(javaBin), pgBin, 'server', '127.0.0.1', String(srvPort), 'local_admin', srvAdmin, ''].join('\n'),
        expected: 1,
        secretsToCheck: [srvAdmin],
    });
    assert.match(conflictOut, /Database "cloned_dev" already exists/);
    assert.match(conflictOut, /without \.local/);
    assert.doesNotMatch(conflictOut, /delete .*\.local|remove .*\.local/i);
    // Repeat --setup in the same directory skips
    const conflictSkip = await setup(cloneConflict);
    assert.match(conflictSkip, /Setup skipped because \.local already exists\./);
    const builtConflict = path.join(work, 'conflict-after-build');
    cloneTracked(builtConflict, {includeDemo: false});
    built(builtConflict, 'origin_app.app');
    assert.match(await setup(builtConflict, {
        input: [path.dirname(javaBin), pgBin, 'server', '127.0.0.1', String(srvPort), 'local_admin', srvAdmin, ''].join('\n'),
        expected: 1, secretsToCheck: [srvAdmin],
    }), /Database "cloned_dev" already exists/);
    assert.match(await setup(builtConflict), /Setup skipped/);

    // 6b. Clean server provisioning + javaModules JAR guard before .local and recovery after building JAR
    runSql('DROP DATABASE ' + database);
    const cloneServer = path.join(work, 'clone-f-server-ok');
    cloneTracked(cloneServer);
    const fManifestPath = path.join(cloneServer, 'package.json');
    const fManifest = readJson(fManifestPath);
    fManifest.typeser = {...fManifest.typeser, javaModules: {dev: ['java/target/empty-module.jar']}};
    writeFileSync(fManifestPath, JSON.stringify(fManifest, null, 2) + '\n');
    // Fails before .local because JAR is missing
    const fMissingJar = await setup(cloneServer, {expected: 1});
    assert.match(fMissingJar, /java\/target\/empty-module\.jar/);
    assert.match(fMissingJar, /mvn package/);
    assert.ok(!existsSync(path.join(cloneServer, '.local')));
    // Build a valid minimal JAR with JDK's jar tool, then run --setup in server mode
    const jarDir = path.join(cloneServer, 'java/target');
    const jarStage = path.join(work, 'jar-stage');
    mkdirSync(jarDir, {recursive: true});
    mkdirSync(jarStage, {recursive: true});
    writeFileSync(path.join(jarStage, 'marker.txt'), 'ok\n');
    const jarExe = path.join(javaBin, process.platform === 'win32' ? 'jar.exe' : 'jar');
    runCmd(jarExe, ['cf', path.join(jarDir, 'empty-module.jar'), '-C', jarStage, 'marker.txt'], {cwd: work});
    const serverBefore = trackedHashes(cloneServer);
    const serverOkOut = await setup(cloneServer, {
        input: [path.dirname(javaBin), pgBin, 'server', '127.0.0.1', String(srvPort), 'local_admin', srvAdmin, ''].join('\n'),
        secretsToCheck: [srvAdmin],
    });
    assert.match(serverOkOut, /First Save to PG committed for origin_app\./);
    assert.match(serverOkOut, /First Save to PG committed for demo_typeser\./);
    assert.deepEqual(trackedHashes(cloneServer), serverBefore);
    assert.equal(readJson(path.join(cloneServer, '.local/create-typeser.json')).ready, true);
    await verifyDev(cloneServer, async () => {
        const reg = readJson(path.join(cloneServer, 'typeser-apps.json'));
        const health = await (await fetch(`http://localhost:${reg.environments.dev.authoringPort}/api/health-status`)).json();
        for (const key of ['origin_app.dba', 'demo_typeser.dba']) {
            assert.ok(Number(health.apps[reg.applications[key].targets.dev.entryPointId].pg) > 0);
        }
    });
    t.diagnostic('server rejected the database-name conflict, then published and served both registered schemas');
    } finally {
        if (srvStarted) {
            spawnSync(pgExe('pg_ctl'), ['-D', srvData, '-m', 'fast', '-w', 'stop'], {windowsHide: true, stdio: 'ignore'});
        }
        rmSync(work, {recursive: true, force: true});
    }
});
