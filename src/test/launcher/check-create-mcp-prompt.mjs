import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {build} from 'vite';
import {publishStagedDist} from '../../tooling/application/dist-publication.mjs';
import {inspectArchive} from '../../../packages/create-typeser/lib/project.mjs';
import {detectedBin} from '../../../packages/create-typeser/lib/tools.mjs';
import {optionalMcp, typeSerSources} from '../../tooling/package-sources.mjs';
import {MCP_DISABLED_MESSAGE, MCP_PACKAGES, isMcpApplication, isProjectMcpEnabled} from '../../tooling/application/mcp.mjs';
import {createTypeSerViteConfig} from '../../tooling/vite-config.ts';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
const wizardBin = path.join(repoRoot, 'packages/create-typeser/bin/create-typeser.mjs');
const platformPkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

function createFakePlatformArchive(sandbox, {version = '2.9.0', supportsOptionalMcp = true, subdir = 'pkg-' + version} = {}) {
    const stage = path.join(sandbox, subdir);
    const pkgDir = path.join(stage, 'package');
    const emptyTemplate = path.join(pkgDir, 'solutions.demo/empty_template');
    const demoApp = path.join(pkgDir, 'solutions.demo/demo_typeser');
    mkdirSync(path.join(emptyTemplate, 'app/public'), {recursive: true});
    mkdirSync(path.join(emptyTemplate, 'forms'), {recursive: true});
    mkdirSync(path.join(emptyTemplate, 'triggers'), {recursive: true});
    mkdirSync(path.join(demoApp, 'shared-ui/integration'), {recursive: true});
    mkdirSync(path.join(pkgDir, 'common-resources'), {recursive: true});
    mkdirSync(path.join(pkgDir, 'src/maven'), {recursive: true});
    mkdirSync(path.join(pkgDir, 'bin'), {recursive: true});
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({
        name: 'typeser',
        version,
        bin: {typeser: './bin/typeser.mjs'},
        exports: {'./local-runtime': './local-runtime.mjs'},
        peerDependencies: supportsOptionalMcp ? platformPkg.peerDependencies : {
            ...platformPkg.peerDependencies,
            '@modelcontextprotocol/client': '2.3.0',
            '@modelcontextprotocol/core': '2.3.0',
            '@modelcontextprotocol/ext-apps': '2.0.3',
        },
    }, null, 2));
    writeFileSync(path.join(pkgDir, 'bin/typeser.mjs'), '#!/usr/bin/env node\n');
    writeFileSync(path.join(pkgDir, 'local-runtime.mjs'), 'export function startHost() { throw new Error("stub-host-stop"); }\nexport function stopDatabase() {}\n');
    writeFileSync(path.join(emptyTemplate, 'package.json'), JSON.stringify({
        name: 'typeser-empty-template',
        private: true,
        scripts: {dev: 'vite', build: 'vite build', typecheck: 'tsc --noEmit'},
        dependencies: {typeser: version},
        devDependencies: {vite: platformPkg.devDependencies.vite},
    }, null, 2));
    writeFileSync(path.join(emptyTemplate, 'tsconfig.json'), JSON.stringify({include: ['app', 'dba', 'forms']}));
    writeFileSync(path.join(emptyTemplate, 'md.tsx'), '// Blank application\n');
    writeFileSync(path.join(emptyTemplate, 'md-forms.tsx'), 'export const forms = [];\n');
    writeFileSync(path.join(emptyTemplate, 'forms/empty_home.tsx'), '// Blank application\n');
    writeFileSync(path.join(emptyTemplate, 'app/index.html'), '<title>TypeSer blank app</title>\n');
    const demoRegistry = JSON.parse(readFileSync(path.join(repoRoot, 'common-resources/typeser-demo-apps.json'), 'utf8'));
    if (supportsOptionalMcp) {
        mkdirSync(path.join(pkgDir, 'src/tooling/application'), {recursive: true});
        mkdirSync(path.join(pkgDir, 'src/platform/integrations/mcp'), {recursive: true});
        writeFileSync(path.join(pkgDir, 'src/tooling/application/mcp.mjs'), 'export const MCP_DISABLED_MESSAGE = "MCP is disabled for this project.";\n');
        writeFileSync(path.join(pkgDir, 'src/platform/integrations/mcp/mcp-availability.ts'), 'export const mcpEnabled$ = () => true;\n');
        demoRegistry.applications['demo_typeser.integration'].mcp = true;
    } else {
        delete demoRegistry.applications['demo_typeser.integration'].mcp;
    }
    writeFileSync(path.join(pkgDir, 'common-resources/typeser-demo-apps.json'), JSON.stringify(demoRegistry, null, 2));
    writeFileSync(path.join(pkgDir, 'src/maven/application-pom.xml'),
        '<project><groupId>example</groupId><artifactId>application-module</artifactId><version>HOST_VERSION</version></project>\n');

    const archive = path.join(stage, `typeser-${version}.tgz`);
    const packed = spawnSync('tar', ['-czf', archive, '-C', stage, 'package'], {encoding: 'utf8', windowsHide: true});
    assert.equal(packed.status, 0, packed.stderr);

    const npmMarker = path.join(stage, 'npm-called.marker');
    const fakeNpm = path.join(stage, 'fake-npm.cjs');
    writeFileSync(fakeNpm, [
        "const fs = require('node:fs');",
        "const path = require('node:path');",
        "fs.writeFileSync(" + JSON.stringify(npmMarker) + ", 'called');",
        "const stage = process.cwd();",
        "fs.mkdirSync(path.join(stage, 'node_modules'), {recursive: true});",
        "fs.cpSync(" + JSON.stringify(pkgDir) + ", path.join(stage, 'node_modules/typeser'), {recursive: true});",
        "const manifest = JSON.parse(fs.readFileSync(path.join(stage, 'package.json'), 'utf8'));",
        "for (const [dep, version] of Object.entries(manifest.dependencies || {})) {",
        "    if (dep === 'typeser') continue;",
        "    const dir = path.join(stage, 'node_modules', ...dep.split('/'));",
        "    fs.mkdirSync(dir, {recursive: true});",
        "    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({name: dep, version}));",
        "}",
    ].join('\n'));

    return {archive, fakeNpm, npmMarker};
}

function findDetectedTools() {
    return {java: detectedBin('java'), pg: detectedBin('postgresql')};
}

test('create-typeser prompts separately for MCP dependencies after demo selection, persists choice on resume, and respects --with-mcp and non-TTY default', t => {
    const detected = findDetectedTools();
    assert.ok(detected.java && detected.pg, 'Local JDK and PostgreSQL 18+ are required for wizard prompt check');
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-prompt-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const {archive, fakeNpm} = createFakePlatformArchive(sandbox, {version: '2.9.0', supportsOptionalMcp: true});
    const ttyPreload = path.join(sandbox, 'tty-preload.mjs');
    writeFileSync(ttyPreload, "Object.defineProperty(process.stdin, 'isTTY', {value: true, configurable: true});\n");

    const runWizard = (appName, extraArgs, answers, {tty = false, expected = 1, platform = archive, npmScript = fakeNpm} = {}) => {
        const nodeArgs = tty ? ['--import', pathToFileURL(ttyPreload).href, wizardBin, path.join(sandbox, appName), '--platform', platform, ...extraArgs]
            : [wizardBin, path.join(sandbox, appName), '--platform', platform, ...extraArgs];
        const result = spawnSync(process.execPath, nodeArgs, {
            cwd: sandbox,
            input: answers.join('\n') + '\n',
            encoding: 'utf8',
            windowsHide: true,
            env: {...process.env, npm_execpath: npmScript},
        });
        assert.equal(result.status, expected, (result.stdout ?? '') + (result.stderr ?? ''));
        return (result.stdout ?? '') + (result.stderr ?? '');
    };

    // 1. Interactive TTY + --with-demo + answer 'n' to MCP prompt -> prompt shown, MCP absent, saved in plan & preserved on resume.
    const outDemoNo = runWizard('demo-tty-no', ['--with-demo'], [
        'demo_tty_no', // schema
        'n',           // Add MCP dependencies (@modelcontextprotocol)? (y/N)
        detected.java, // JDK
        detected.pg,   // PostgreSQL
        'existing',    // Database mode
        '127.0.0.1',   // host
        '5432',        // port
        'demo_tty_no', // db
        'postgres',    // user
        'secret123',   // password
    ], {tty: true});
    assert.match(outDemoNo, /Add MCP dependencies \(@modelcontextprotocol\)\? \(y\/N\)/);
    const dirNo = path.join(sandbox, 'demo-tty-no');
    const planNo = JSON.parse(readFileSync(path.join(dirNo, '.local/create-typeser.json'), 'utf8'));
    const pkgNo = JSON.parse(readFileSync(path.join(dirNo, 'package.json'), 'utf8'));
    const regNo = JSON.parse(readFileSync(path.join(dirNo, 'typeser-apps.json'), 'utf8'));
    assert.equal(planNo.withDemo, true);
    assert.equal(planNo['with-mcp'], false);
    assert.equal(pkgNo.typeser.mcp, false);
    assert.equal(regNo.applications['demo_typeser.integration'].mcp, true);
    assert.equal(pkgNo.dependencies.qrcode, platformPkg.peerDependencies.qrcode);
    for (const id of MCP_PACKAGES) assert.equal(pkgNo.dependencies[id], undefined, id);
    assert.equal(isProjectMcpEnabled(dirNo, {}), false);

    // Resume interrupted setup: choice is reused without re-prompting for MCP.
    const outResume = runWizard('demo-tty-no', ['--with-demo'], ['secret123'], {tty: true});
    assert.doesNotMatch(outResume, /Add MCP dependencies/);
    assert.equal(JSON.parse(readFileSync(path.join(dirNo, '.local/create-typeser.json'), 'utf8'))['with-mcp'], false);

    // 2. Interactive TTY selecting demo via prompt ('y') STILL asks MCP prompt; answer 'y' installs all 3 packages with exact versions.
    const outDemoYes = runWizard('demo-tty-yes', [], [
        'demo_tty_yes', // schema
        'y',            // Include the TypeSer demo (demo_typeser)?
        'y',            // Add MCP dependencies (@modelcontextprotocol)? (y/N)
        detected.java,
        detected.pg,
        'existing',
        '127.0.0.1',
        '5432',
        'demo_tty_yes',
        'postgres',
        'secret123',
    ], {tty: true});
    assert.match(outDemoYes, /Include the TypeSer demo \(demo_typeser\)\? \(y\/N\)/);
    assert.match(outDemoYes, /Add MCP dependencies \(@modelcontextprotocol\)\? \(y\/N\)/);
    const dirYes = path.join(sandbox, 'demo-tty-yes');
    const planYes = JSON.parse(readFileSync(path.join(dirYes, '.local/create-typeser.json'), 'utf8'));
    const pkgYes = JSON.parse(readFileSync(path.join(dirYes, 'package.json'), 'utf8'));
    assert.equal(planYes.withDemo, true);
    assert.equal(planYes['with-mcp'], true);
    assert.equal(pkgYes.typeser.mcp, true);
    for (const id of MCP_PACKAGES) {
        assert.equal(pkgYes.dependencies[id], platformPkg.devDependencies[id], id);
        assert.ok(platformPkg.peerDependencies[id].split(' || ').includes(pkgYes.dependencies[id]));
    }
    assert.equal(isProjectMcpEnabled(dirYes, {}), true);

    // 3. Interactive TTY with --with-mcp skips MCP prompt and sets Yes.
    const outFlagYes = runWizard('demo-flag-yes', ['--with-demo', '--with-mcp'], [
        'demo_flag_yes',
        detected.java,
        detected.pg,
        'existing',
        '127.0.0.1',
        '5432',
        'demo_flag_yes',
        'postgres',
        'secret123',
    ], {tty: true});
    assert.doesNotMatch(outFlagYes, /Add MCP dependencies/);
    const dirFlag = path.join(sandbox, 'demo-flag-yes');
    assert.equal(JSON.parse(readFileSync(path.join(dirFlag, '.local/create-typeser.json'), 'utf8'))['with-mcp'], true);
    assert.equal(JSON.parse(readFileSync(path.join(dirFlag, 'package.json'), 'utf8')).typeser.mcp, true);

    // 4. Non-TTY with --with-demo and without --with-mcp does not prompt and defaults to No.
    const outNonTty = runWizard('demo-nontty-no', ['--with-demo'], [
        'demo_nontty_no',
        detected.java,
        detected.pg,
        'existing',
        '127.0.0.1',
        '5432',
        'demo_nontty_no',
        'postgres',
        'secret123',
    ], {tty: false});
    assert.doesNotMatch(outNonTty, /Add MCP dependencies/);
    const dirNonTty = path.join(sandbox, 'demo-nontty-no');
    const pkgNonTty = JSON.parse(readFileSync(path.join(dirNonTty, 'package.json'), 'utf8'));
    assert.equal(pkgNonTty.typeser.mcp, false);
    for (const id of MCP_PACKAGES) assert.equal(pkgNonTty.dependencies[id], undefined, id);
    assert.ok(!existsSync(path.join(dirNonTty, 'node_modules/@modelcontextprotocol')));
});

test('MCP-R03: new wizard rejects demo + No on unsupported legacy platform archives before creating project or installing deps, while accepting demo + Yes and supporting archives', t => {
    const detected = findDetectedTools();
    assert.ok(detected.java && detected.pg, 'Local JDK and PostgreSQL 18+ are required');
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r03-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const legacy = createFakePlatformArchive(sandbox, {version: '2.0.7', supportsOptionalMcp: false});
    const modern = createFakePlatformArchive(sandbox, {version: '2.0.8', supportsOptionalMcp: true});
    const ttyPreload = path.join(sandbox, 'tty-preload.mjs');
    writeFileSync(ttyPreload, "Object.defineProperty(process.stdin, 'isTTY', {value: true, configurable: true});\n");

    assert.equal(inspectArchive(legacy.archive).supportsOptionalMcp, false);
    assert.equal(inspectArchive(modern.archive).supportsOptionalMcp, true);

    const runWizard = (appName, platform, npmScript, extraArgs, answers, {tty = false, expected = 1} = {}) => {
        const nodeArgs = tty ? ['--import', pathToFileURL(ttyPreload).href, wizardBin, path.join(sandbox, appName), '--platform', platform, ...extraArgs]
            : [wizardBin, path.join(sandbox, appName), '--platform', platform, ...extraArgs];
        const result = spawnSync(process.execPath, nodeArgs, {
            cwd: sandbox,
            input: answers.join('\n') + '\n',
            encoding: 'utf8',
            windowsHide: true,
            env: {...process.env, npm_execpath: npmScript},
        });
        assert.equal(result.status, expected, (result.stdout ?? '') + (result.stderr ?? ''));
        return (result.stdout ?? '') + (result.stderr ?? '');
    };

    // 1. Legacy archive + demo + No (non-TTY) -> refused immediately before creating project dir or invoking npm.
    const outLegacyNoNonTty = runWizard('legacy-demo-no-nontty', legacy.archive, legacy.fakeNpm, ['--with-demo'], ['legacy_no'], {tty: false});
    assert.match(outLegacyNoNonTty, /2\.0\.7 does not support demo_typeser without MCP dependencies/);
    assert.equal(existsSync(path.join(sandbox, 'legacy-demo-no-nontty')), false);
    assert.equal(existsSync(legacy.npmMarker), false);

    // 2. Legacy archive + demo + No (interactive TTY answering 'n') -> refused immediately before tool prompts or npm install.
    const outLegacyNoTty = runWizard('legacy-demo-no-tty', legacy.archive, legacy.fakeNpm, ['--with-demo'], ['legacy_no_tty', 'n'], {tty: true});
    assert.match(outLegacyNoTty, /Add MCP dependencies \(@modelcontextprotocol\)\? \(y\/N\)/);
    assert.match(outLegacyNoTty, /2\.0\.7 does not support demo_typeser without MCP dependencies/);
    assert.doesNotMatch(outLegacyNoTty, /JDK 21/);
    assert.equal(existsSync(path.join(sandbox, 'legacy-demo-no-tty')), false);
    assert.equal(existsSync(legacy.npmMarker), false);

    // 3. Also test real local legacy archives (typeser-2.0.7.tgz / typeser-2.0.0.tgz) if present in .local/npm-release.
    for (const ver of ['2.0.7', '2.0.0']) {
        const realLegacy = path.join(repoRoot, `.local/npm-release/typeser-${ver}.tgz`);
        if (!existsSync(realLegacy)) continue;
        assert.equal(inspectArchive(realLegacy).supportsOptionalMcp, false, `real typeser-${ver}.tgz`);
        const outReal = runWizard(`real-legacy-${ver}`, realLegacy, legacy.fakeNpm, ['--with-demo'], ['real_legacy'], {tty: false});
        assert.match(outReal, new RegExp(ver.replaceAll('.', '\\.') + ' does not support demo_typeser without MCP dependencies'));
        assert.equal(existsSync(path.join(sandbox, `real-legacy-${ver}`)), false);
        assert.equal(existsSync(legacy.npmMarker), false);
    }

    // 4. Legacy archive + demo + Yes -> accepted and installs all 3 MCP packages.
    const outLegacyYes = runWizard('legacy-demo-yes', legacy.archive, legacy.fakeNpm, ['--with-demo', '--with-mcp'], [
        'legacy_yes', detected.java, detected.pg, 'existing', '127.0.0.1', '5432', 'legacy_yes', 'postgres', 'secret123',
    ], {tty: false});
    assert.doesNotMatch(outLegacyYes, /does not support demo_typeser without MCP/);
    const legacyYesPkg = JSON.parse(readFileSync(path.join(sandbox, 'legacy-demo-yes/package.json'), 'utf8'));
    assert.equal(legacyYesPkg.typeser.mcp, true);
    for (const id of MCP_PACKAGES) assert.equal(legacyYesPkg.dependencies[id], id.endsWith('/ext-apps') ? '2.0.3' : '2.3.0', id);

    // 5. Legacy archive + --no-demo (No MCP) -> accepted.
    runWizard('legacy-nodemo-no', legacy.archive, legacy.fakeNpm, ['--no-demo'], [
        'legacy_nodemo', detected.java, detected.pg, 'existing', '127.0.0.1', '5432', 'legacy_nodemo', 'postgres', 'secret123',
    ], {tty: false});
    assert.equal(existsSync(path.join(sandbox, 'legacy-nodemo-no/package.json')), true);

    // 6. Supporting archive + demo + No -> accepted.
    runWizard('modern-demo-no', modern.archive, modern.fakeNpm, ['--with-demo'], [
        'modern_no', detected.java, detected.pg, 'existing', '127.0.0.1', '5432', 'modern_no', 'postgres', 'secret123',
    ], {tty: false});
    const modernNoPkg = JSON.parse(readFileSync(path.join(sandbox, 'modern-demo-no/package.json'), 'utf8'));
    assert.equal(modernNoPkg.typeser.mcp, false);
    for (const id of MCP_PACKAGES) assert.equal(modernNoPkg.dependencies[id], undefined, id);
});

test('MCP-R04 & MCP-R05: ordinary sites with comments/type imports stay 200; registered MCP sites with external widgets and named SDK imports return 503 in dev and build a standalone disabled entry without SDK', async t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r04-r05-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'mcp-fixture', private: true, typeser: {mcp: false}}));

    // Ordinary site with commented import + import type (MCP-R04)
    const ordinarySite = path.join(sandbox, 'ordinary');
    mkdirSync(ordinarySite, {recursive: true});
    writeFileSync(path.join(ordinarySite, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(ordinarySite, 'main.ts'), [
        '// Example: import {App} from "@modelcontextprotocol/ext-apps";',
        'import type {Client} from "@modelcontextprotocol/client";',
        'export type MaybeClient = Client | null;',
        'document.title = "ordinary-ok";',
    ].join('\n'));

    const ordinaryPlugin = typeSerSources({projectRoot: sandbox, mcpEnabled: false, mcpSite: false}).plugins.find(p => p.name === 'typeser-optional-mcp');
    const ordinaryMiddlewares = [];
    ordinaryPlugin.config({root: ordinarySite});
    ordinaryPlugin.configResolved({root: ordinarySite});
    ordinaryPlugin.configureServer({config: {root: ordinarySite}, middlewares: {use(fn) { ordinaryMiddlewares.push(fn); }}});
    assert.equal(ordinaryMiddlewares.length, 0, 'Ordinary site must not receive MCP 503 middleware');

    const ordinaryBuilt = await build({
        root: ordinarySite,
        configFile: false,
        envFile: false,
        logLevel: 'silent',
        plugins: [optionalMcp({projectRoot: sandbox, mcpEnabled: false, mcpSite: false})],
        build: {write: false, minify: false, target: 'esnext'},
    });
    const ordinaryJs = [ordinaryBuilt].flat().flatMap(r => r.output).find(f => f.type === 'chunk' && f.isEntry).code;
    assert.match(ordinaryJs, /ordinary-ok/);

    // Registered MCP site whose widget lives OUTSIDE its site directory and uses named SDK imports (MCP-R04 + MCP-R05)
    const sharedDir = path.join(sandbox, 'shared-widgets');
    const mcpSiteDir = path.join(sandbox, 'mcp-site');
    mkdirSync(sharedDir, {recursive: true});
    mkdirSync(mcpSiteDir, {recursive: true});
    writeFileSync(path.join(sharedDir, 'widget.ts'), [
        'import {Client} from "@modelcontextprotocol/client";',
        'import {App} from "@modelcontextprotocol/ext-apps";',
        'export function startWidget() { return [Client, App]; }',
    ].join('\n'));
    writeFileSync(path.join(mcpSiteDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(mcpSiteDir, 'main.ts'), 'import {startWidget} from "../shared-widgets/widget";\nconsole.log(startWidget());\n');
    writeFileSync(path.join(mcpSiteDir, 'launcher.ts'), 'import {Client} from "@modelcontextprotocol/client";\nexport const launch = () => Client;\n');

    const disabledMcpPlugin = optionalMcp({projectRoot: sandbox, mcpEnabled: false, mcpSite: true});
    disabledMcpPlugin.config({root: mcpSiteDir});
    disabledMcpPlugin.configResolved({root: mcpSiteDir});
    const mcpMiddlewares = [];
    disabledMcpPlugin.configureServer({config: {root: mcpSiteDir}, middlewares: {use(fn) { mcpMiddlewares.push(fn); }}});
    assert.equal(mcpMiddlewares.length, 1, 'Registered MCP site must receive 503 middleware even when widget is outside its directory');
    let devStatus = 200, devBody = '';
    mcpMiddlewares[0]({method: 'GET', url: '/'}, {
        set statusCode(v) { devStatus = v; },
        setHeader() {},
        end(chunk) { devBody = chunk ?? ''; },
    }, () => assert.fail('Should return 503 for disabled MCP site'));
    assert.equal(devStatus, 503);
    assert.match(devBody, new RegExp(MCP_DISABLED_MESSAGE.replaceAll('.', '\\.')));

    // Build with BOTH HTML entry and launcher entry while @modelcontextprotocol/* is physically absent (MCP-R05)
    const mcpBuilt = await build({
        root: mcpSiteDir,
        configFile: false,
        envFile: false,
        logLevel: 'silent',
        plugins: [optionalMcp({projectRoot: sandbox, mcpEnabled: false, mcpSite: true})],
        build: {
            write: false,
            minify: false,
            modulePreload: false,
            target: 'esnext',
            rolldownOptions: {
                input: {
                    main: path.join(mcpSiteDir, 'index.html'),
                    launcher: path.join(mcpSiteDir, 'launcher.ts'),
                },
            },
        },
    });
    const outputs = [mcpBuilt].flat().flatMap(r => r.output);
    const htmlAsset = outputs.find(f => f.type === 'asset' && f.fileName === 'index.html');
    const mainChunk = outputs.find(f => f.type === 'chunk' && f.isEntry && f.name === 'main');
    const launcherChunk = outputs.find(f => f.type === 'chunk' && f.isEntry && f.name === 'launcher');
    assert.ok(htmlAsset && mainChunk && launcherChunk, 'Both main and launcher entries must build cleanly');
    assert.match(String(htmlAsset.source), /MCP is disabled for this project\./);

    // Execute the built disabled entry chunk and verify visible alert DOM + explicit exception.
    const rootChildren = [];
    const fakeDoc = {
        title: '',
        body: {replaceChildren(...nodes) { rootChildren.splice(0, rootChildren.length, ...nodes); }},
        getElementById(id) { return id === 'root' ? fakeDoc.body : null; },
        createElement(tag) {
            const node = {tag, attrs: {}, textContent: '', children: [],
                setAttribute(k, v) { this.attrs[k] = v; },
                appendChild(child) { this.children.push(child); }};
            return node;
        },
    };
    assert.throws(() => vm.runInNewContext(mainChunk.code, {document: fakeDoc}), /MCP is disabled for this project\./);
    assert.equal(fakeDoc.title, 'MCP disabled');
    assert.equal(rootChildren.length, 1);
    assert.equal(rootChildren[0].children[0].attrs.role, 'alert');
    assert.equal(rootChildren[0].children[0].textContent, MCP_DISABLED_MESSAGE);
});

test('MCP-R08: explicit Yes with missing SDK keeps host and Vite aligned on true and fails build with missing package diagnostic', async t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r08-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const siteDir = path.join(sandbox, 'site');
    mkdirSync(siteDir, {recursive: true});
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'incomplete-mcp', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(siteDir, 'main.ts'), 'import {Client} from "@modelcontextprotocol/client";\nexport const enabled = import.meta.env.TYPESER_MCP_ENABLED;\nconsole.log(Client, enabled);\n');

    // Host and Vite must agree that MCP is enabled (no silent flip to false).
    assert.equal(isProjectMcpEnabled(sandbox, {}), true);
    const plugin = optionalMcp({projectRoot: sandbox, mcpSite: true});
    const cfg = plugin.config({root: siteDir});
    assert.equal(cfg.define['import.meta.env.TYPESER_MCP_ENABLED'], 'true');

    await assert.rejects(
        () => build({
            root: siteDir,
            configFile: false,
            envFile: false,
            logLevel: 'silent',
            plugins: [optionalMcp({projectRoot: sandbox, mcpSite: true})],
            build: {write: false, minify: false, target: 'esnext'},
        }),
        error => {
            assert.match(error.message, /@modelcontextprotocol\/client/);
            assert.match(error.message, /not installed/i);
            return true;
        },
    );

    // Same diagnostic for @modelcontextprotocol/ext-apps.
    writeFileSync(path.join(siteDir, 'main.ts'), 'import {App} from "@modelcontextprotocol/ext-apps";\nconsole.log(App);\n');
    await assert.rejects(
        () => build({
            root: siteDir,
            configFile: false,
            envFile: false,
            logLevel: 'silent',
            plugins: [optionalMcp({projectRoot: sandbox, mcpSite: true})],
            build: {write: false, minify: false, target: 'esnext'},
        }),
        error => {
            assert.match(error.message, /@modelcontextprotocol\/ext-apps/);
            assert.match(error.message, /not installed/i);
            return true;
        },
    );

    // Explicit No on the same directory agrees on false and builds cleanly into the disabled entry.
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'disabled-mcp', private: true, typeser: {mcp: false}}));
    assert.equal(isProjectMcpEnabled(sandbox, {}), false);
    const disabledCfg = optionalMcp({projectRoot: sandbox, mcpSite: true}).config({root: siteDir});
    assert.equal(disabledCfg.define['import.meta.env.TYPESER_MCP_ENABLED'], 'false');
    const disabledBuild = await build({
        root: siteDir,
        configFile: false,
        envFile: false,
        logLevel: 'silent',
        plugins: [optionalMcp({projectRoot: sandbox, mcpSite: true})],
        build: {write: false, minify: false, target: 'esnext'},
    });
    const code = [disabledBuild].flat().flatMap(r => r.output).find(f => f.type === 'chunk' && f.isEntry).code;
    assert.match(code, /MCP is disabled for this project\./);
});

test('MCP-R02: createTypeSerViteConfig (publish/checkout build path) propagates TYPESER_MCP_ENABLED and disables demo_typeser.integration entry when No', async () => {
    const previousCwd = process.cwd();
    const previousEnv = process.env.TYPESER_MCP_ENABLED;
    try {
        process.chdir(path.join(repoRoot, 'solutions.demo/demo_typeser/shared-ui/integration'));
        process.env.TYPESER_MCP_ENABLED = 'false';
        const disabledConfig = await createTypeSerViteConfig({
            projectRoot: repoRoot,
            mode: 'production',
            environment: 'dev',
            application: 'demo_typeser.integration',
        });
        assert.equal(disabledConfig.define['import.meta.env.TYPESER_MCP_ENABLED'], 'false');
        const disabledOut = await build({
            ...disabledConfig,
            configFile: false,
            envFile: false,
            logLevel: 'silent',
            build: {...disabledConfig.build, write: false},
        });
        const disabledChunks = [disabledOut].flat().flatMap(r => r.output).filter(f => f.type === 'chunk');
        const mainChunk = disabledChunks.find(c => c.isEntry && c.name === 'main');
        assert.ok(mainChunk, 'Disabled demo_typeser.integration main chunk must build via vite-config.ts');
        assert.match(mainChunk.code, /MCP is disabled for this project\./);
        assert.doesNotMatch(mainChunk.code, /openRequestWidget|authorize_request_widget/);

        process.env.TYPESER_MCP_ENABLED = 'true';
        const enabledConfig = await createTypeSerViteConfig({
            projectRoot: repoRoot,
            mode: 'production',
            environment: 'dev',
            application: 'demo_typeser.integration',
        });
        assert.equal(enabledConfig.define['import.meta.env.TYPESER_MCP_ENABLED'], 'true');
    } finally {
        if (previousEnv === undefined) delete process.env.TYPESER_MCP_ENABLED;
        else process.env.TYPESER_MCP_ENABLED = previousEnv;
        process.chdir(previousCwd);
    }
});

test('MCP-R12: upgraded 2.0.7 registry without mcp flag recognizes bundled demo_typeser.integration while honoring explicit overrides', () => {
    const defaults = JSON.parse(readFileSync(path.join(repoRoot, 'common-resources/typeser-demo-apps.json'), 'utf8'));
    const legacyIntegration = {...defaults.applications['demo_typeser.integration']};
    delete legacyIntegration.mcp;
    assert.equal(isMcpApplication('demo_typeser.integration', legacyIntegration, repoRoot), true);
    assert.equal(isMcpApplication('demo_typeser.integration', {...legacyIntegration, mcp: false}, repoRoot), false);
    assert.equal(isMcpApplication('demo_typeser.app', defaults.applications['demo_typeser.app'], repoRoot), false);
});

test('MCP-R13: disabled MCP site build omits public/landing.html and replaces static HTML without module scripts', async t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r13-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const siteDir = path.join(sandbox, 'mcp-static');
    const publicDir = path.join(siteDir, 'public');
    const outDir = path.join(sandbox, 'dist-landing');
    mkdirSync(publicDir, {recursive: true});
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'r13', private: true, typeser: {mcp: false}}));
    writeFileSync(path.join(publicDir, 'landing.html'), '<!doctype html><html><body><h1>Public Landing Should Never Ship</h1></body></html>');
    writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><html><body><h1>Static Body Should Be Stripped</h1><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(siteDir, 'main.ts'), 'import {Client} from "@modelcontextprotocol/client"; console.log(Client);\n');

    await build({
        root: siteDir,
        publicDir,
        configFile: false,
        envFile: false,
        logLevel: 'silent',
        plugins: [optionalMcp({projectRoot: sandbox, mcpEnabled: false, mcpSite: true})],
        build: {outDir, emptyOutDir: true, minify: false, modulePreload: false, target: 'esnext'},
    });
    assert.equal(existsSync(path.join(outDir, 'landing.html')), false, 'Disabled MCP site must not publish public/landing.html');
    const builtIndex = readFileSync(path.join(outDir, 'index.html'), 'utf8');
    assert.doesNotMatch(builtIndex, /Static Body Should Be Stripped/);
    assert.match(builtIndex, /MCP is disabled for this project\./);

    // Separate check: static HTML without any module script must also replace visible content.
    const staticNoScriptDir = path.join(sandbox, 'mcp-no-script');
    const outNoScript = path.join(sandbox, 'dist-no-script');
    mkdirSync(staticNoScriptDir, {recursive: true});
    writeFileSync(path.join(staticNoScriptDir, 'index.html'), '<!doctype html><html><body><h1>Visible Static HTML Without Script</h1></body></html>');
    await build({
        root: staticNoScriptDir,
        configFile: false,
        envFile: false,
        logLevel: 'silent',
        plugins: [optionalMcp({projectRoot: sandbox, mcpEnabled: false, mcpSite: true})],
        build: {outDir: outNoScript, emptyOutDir: true, minify: false, target: 'esnext'},
    });
    const noScriptHtml = readFileSync(path.join(outNoScript, 'index.html'), 'utf8');
    assert.doesNotMatch(noScriptHtml, /Visible Static HTML Without Script/);
    assert.match(noScriptHtml, /MCP is disabled for this project\./);
});

test('MCP-R14: Node MCP resolution diagnoses manifest vs Spring conflicts, aligns profile files, and honors shared TYPESER_MCP_ENABLED', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r14-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'r14', private: true, typeser: {mcp: false}}));
    writeFileSync(path.join(sandbox, 'application.properties'), 'typeser.mcp.enabled=true\n');

    // Manifest false + application.properties true without TYPESER_MCP_ENABLED -> explicit conflict.
    assert.throws(() => isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), /Conflicting MCP setting/);

    // Shared TYPESER_MCP_ENABLED overrides both cleanly.
    assert.equal(isProjectMcpEnabled(sandbox, {TYPESER_MCP_ENABLED: 'true'}, {profile: 'dev'}), true);
    assert.equal(isProjectMcpEnabled(sandbox, {TYPESER_MCP_ENABLED: 'false'}, {profile: 'dev'}), false);

    // Profile-specific application-dev.yml takes precedence over application.properties and agrees with manifest false.
    writeFileSync(path.join(sandbox, 'application-dev.yml'), 'typeser:\n  mcp:\n    enabled: false\n');
    assert.equal(isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), false);

    // Profile-specific YAML conflicting with manifest false diagnoses conflict.
    writeFileSync(path.join(sandbox, 'application-dev.yml'), 'typeser:\n  mcp:\n    enabled: true\n');
    assert.throws(() => isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), /Conflicting MCP setting/);

    // Without manifest setting, profile YAML controls Node cleanly (matching Java standalone/checkout behavior).
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'r14', private: true}));
    writeFileSync(path.join(sandbox, 'application-dev.yml'), 'typeser:\n  mcp:\n    enabled: false\n');
    assert.equal(isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), false);
});

test('MCP-R15 & MCP-R16: multi-document YAML profile activation and Spring placeholder resolution match Spring Boot', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r15-r16-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));

    // MCP-R15: Base YAML doc enables MCP; second doc disables MCP only for profile qa.
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'r15', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(sandbox, 'application.yml'), [
        'typeser:',
        '  mcp:',
        '    enabled: true',
        '---',
        'spring:',
        '  config:',
        '    activate:',
        '      on-profile: qa',
        'typeser:',
        '  mcp:',
        '    enabled: false',
        '',
    ].join('\n'));
    assert.equal(isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), true, 'Inactive qa document must not override dev');
    assert.throws(() => isProjectMcpEnabled(sandbox, {}, {profile: 'qa'}), /Conflicting MCP setting/, 'Active qa document must report conflict');

    // Profile expressions (!dev, qa | staging, YAML list) work accurately.
    writeFileSync(path.join(sandbox, 'application.yml'), [
        'typeser:',
        '  mcp:',
        '    enabled: true',
        '---',
        'spring:',
        '  config:',
        '    activate:',
        '      on-profile:',
        '        - qa',
        '        - staging',
        'typeser:',
        '  mcp:',
        '    enabled: false',
        '',
    ].join('\n'));
    assert.equal(isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), true);
    assert.throws(() => isProjectMcpEnabled(sandbox, {}, {profile: 'staging'}), /Conflicting MCP setting/);

    // MCP-R16: Spring placeholder with default, explicit env override, and invalid resolved values.
    rmSync(path.join(sandbox, 'application.yml'));
    writeFileSync(path.join(sandbox, 'application.properties'), 'typeser.mcp.enabled=${REVIEW_OWNED_MCP_FLAG:true}\n');
    assert.equal(isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), true, 'Default value in ${VAR:true} must resolve cleanly');
    assert.throws(
        () => isProjectMcpEnabled(sandbox, {REVIEW_OWNED_MCP_FLAG: 'false'}, {profile: 'dev'}),
        /Conflicting MCP setting/,
        'Explicit env override to false must diagnose conflict with manifest true',
    );
    assert.throws(
        () => isProjectMcpEnabled(sandbox, {REVIEW_OWNED_MCP_FLAG: 'not-a-bool'}, {profile: 'dev'}),
        /Expected boolean typeser\.mcp\.enabled/,
        'Invalid resolved placeholder must diagnose Expected boolean',
    );

    // Nested placeholder and property-to-property placeholder.
    writeFileSync(path.join(sandbox, 'application.properties'), [
        'review.nested.default=true',
        'typeser.mcp.enabled=${REVIEW_OUTER:${review.nested.default}}',
        '',
    ].join('\n'));
    assert.equal(isProjectMcpEnabled(sandbox, {}, {profile: 'dev'}), true);
    assert.throws(
        () => isProjectMcpEnabled(sandbox, {REVIEW_OUTER: 'false'}, {profile: 'dev'}),
        /Conflicting MCP setting/,
    );
});

test('MCP-R17: sequential buildApplication runs empty dist so removed public assets do not persist', async t => {
    const {buildApplication} = await import('../../tooling/application/commands.mjs');
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r17-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const siteDir = path.join(sandbox, 'site');
    const publicDir = path.join(siteDir, 'public');
    const schemaDir = path.join(sandbox, 'schema');
    mkdirSync(publicDir, {recursive: true});
    mkdirSync(schemaDir, {recursive: true});
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'r17', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(schemaDir, 'md.tsx'), 'export const configuration = {};\n');
    writeFileSync(path.join(schemaDir, 'md-forms.tsx'), 'export {};\n');
    writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(siteDir, 'main.ts'), 'console.log("r17-site");\n');
    writeFileSync(path.join(sandbox, 'typeser-apps.json'), JSON.stringify({
        schemas: {demo: {sourcePath: 'schema'}},
        applications: {
            'demo.app': {
                schema: 'demo',
                siteId: 2,
                requestMode: 'www',
                sourcePath: 'site',
                assets: {publicDir: 'site/public'},
                targets: {dev: {entryPointId: 901}},
            },
        },
    }));

    // Build 1 with previous-brand.txt
    writeFileSync(path.join(publicDir, 'previous-brand.txt'), 'old-brand\n');
    await buildApplication(sandbox, 'demo.app');
    assert.equal(existsSync(path.join(sandbox, 'dist', 'previous-brand.txt')), true);

    // Replace previous-brand.txt with current-brand.txt and rebuild WITHOUT manual dist cleanup.
    rmSync(path.join(publicDir, 'previous-brand.txt'));
    writeFileSync(path.join(publicDir, 'current-brand.txt'), 'new-brand\n');
    await buildApplication(sandbox, 'demo.app');
    assert.equal(existsSync(path.join(sandbox, 'dist', 'current-brand.txt')), true, 'Current public asset must be present');
    assert.equal(existsSync(path.join(sandbox, 'dist', 'previous-brand.txt')), false, 'Removed public asset from previous build must not persist in dist');

    // MCP-R15 via buildApplication: multi-document application.yml passes in dev and fails conflict in qa.
    writeFileSync(path.join(sandbox, 'application.yml'), [
        'typeser:',
        '  mcp:',
        '    enabled: true',
        '---',
        'spring:',
        '  config:',
        '    activate:',
        '      on-profile: qa',
        'typeser:',
        '  mcp:',
        '    enabled: false',
        '',
    ].join('\n'));
    const prevProfile = process.env.SPRING_PROFILES_ACTIVE;
    try {
        process.env.SPRING_PROFILES_ACTIVE = 'dev';
        await buildApplication(sandbox, 'demo.app');
        process.env.SPRING_PROFILES_ACTIVE = 'qa';
        await assert.rejects(() => buildApplication(sandbox, 'demo.app'), /Conflicting MCP setting/);
    } finally {
        if (prevProfile === undefined) delete process.env.SPRING_PROFILES_ACTIVE;
        else process.env.SPRING_PROFILES_ACTIVE = prevProfile;
    }

    // MCP-R16 via buildApplication: Spring placeholder with default builds cleanly.
    rmSync(path.join(sandbox, 'application.yml'));
    writeFileSync(path.join(sandbox, 'application.properties'), 'typeser.mcp.enabled=${REVIEW_OWNED_MCP_FLAG:true}\n');
    await buildApplication(sandbox, 'demo.app');
});

test('MCP-R18: buildApplication preserves registered Java module JAR in dist while still pruning stale site assets', async t => {
    const {buildApplication} = await import('../../tooling/application/commands.mjs');
    // This filesystem fixture uses a stub host. Archive tests resolve registered modules with real Spring.
    const previousFlag = process.env.TYPESER_MCP_ENABLED;
    process.env.TYPESER_MCP_ENABLED = 'true';
    t.after(() => {
        if (previousFlag === undefined) delete process.env.TYPESER_MCP_ENABLED;
        else process.env.TYPESER_MCP_ENABLED = previousFlag;
    });
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r18-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const siteDir = path.join(sandbox, 'site');
    const publicDir = path.join(siteDir, 'public');
    const schemaDir = path.join(sandbox, 'schema');
    const distDir = path.join(sandbox, 'dist');
    const hostPkgDir = path.join(sandbox, 'node_modules/@typeser/java-host');
    mkdirSync(publicDir, {recursive: true});
    mkdirSync(schemaDir, {recursive: true});
    mkdirSync(distDir, {recursive: true});
    mkdirSync(hostPkgDir, {recursive: true});
    const jarPath = path.join(distDir, 'review-extension.jar');
    writeFileSync(jarPath, 'PK\x05\x06' + '\0'.repeat(18));
    writeFileSync(path.join(hostPkgDir, 'package.json'), JSON.stringify({name: '@typeser/java-host', version: platformPkg.typeserHost, main: 'typeser-host.jar'}));
    writeFileSync(path.join(hostPkgDir, 'typeser-host.jar'), 'stub');
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({
        name: 'r18',
        private: true,
        typeser: {mcp: true, javaModules: {dev: ['dist/review-extension.jar']}},
    }));
    writeFileSync(path.join(schemaDir, 'md.tsx'), 'export const configuration = {};\n');
    writeFileSync(path.join(schemaDir, 'md-forms.tsx'), 'export {};\n');
    writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(siteDir, 'main.ts'), 'console.log("r18-site");\n');
    writeFileSync(path.join(sandbox, 'typeser-apps.json'), JSON.stringify({
        environments: {dev: {authoringProfile: 'dev', runtimeProfile: 'dev'}},
        schemas: {demo: {sourcePath: 'schema'}},
        applications: {
            'review.site': {
                schema: 'demo',
                siteId: 2,
                requestMode: 'www',
                sourcePath: 'site',
                assets: {publicDir: 'site/public'},
                targets: {dev: {entryPointId: 902}},
            },
        },
    }));

    const cliBin = path.join(repoRoot, 'bin/typeser.mjs');
    const dryRunBefore = spawnSync(process.execPath, [cliBin, 'host', 'dev', '--dry-run'], {cwd: sandbox, encoding: 'utf8', windowsHide: true});
    assert.equal(dryRunBefore.status, 0, dryRunBefore.stderr + dryRunBefore.stdout);
    assert.deepEqual(JSON.parse(dryRunBefore.stdout).modules, [realpathSync(jarPath)]);

    // Build 1 with previous-brand.txt -> must keep dist/review-extension.jar intact.
    writeFileSync(path.join(publicDir, 'previous-brand.txt'), 'old\n');
    await buildApplication(sandbox, 'review.site');
    assert.equal(existsSync(jarPath), true, 'Registered Java module JAR in dist must survive buildApplication');
    assert.equal(existsSync(path.join(distDir, 'previous-brand.txt')), true);

    // Build 2 after renaming public asset -> stale asset removed, JAR still intact and found by host --dry-run.
    rmSync(path.join(publicDir, 'previous-brand.txt'));
    writeFileSync(path.join(publicDir, 'current-brand.txt'), 'new\n');
    await buildApplication(sandbox, 'review.site');
    assert.equal(existsSync(jarPath), true, 'Registered Java module JAR in dist must survive sequential buildApplication');
    assert.equal(existsSync(path.join(distDir, 'previous-brand.txt')), false, 'Stale site asset must be pruned');
    assert.equal(existsSync(path.join(distDir, 'current-brand.txt')), true, 'Current site asset must be written');

    const dryRunAfter = spawnSync(process.execPath, [cliBin, 'host', 'dev', '--dry-run'], {cwd: sandbox, encoding: 'utf8', windowsHide: true});
    assert.equal(dryRunAfter.status, 0, dryRunAfter.stderr + dryRunAfter.stdout);
    assert.deepEqual(JSON.parse(dryRunAfter.stdout).modules, [realpathSync(jarPath)]);
});

test('MCP-R19, MCP-R20, MCP-R21: Spring profile groups, spring.config.import precedence, and nested placeholder keys match Spring Boot', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r19-r21-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));

    // MCP-R19: spring.profiles.group.dev=warehouse activates warehouse document and application-warehouse.* files.
    const r19Dir = path.join(sandbox, 'r19');
    mkdirSync(r19Dir, {recursive: true});
    writeFileSync(path.join(r19Dir, 'package.json'), JSON.stringify({name: 'r19', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r19Dir, 'application.properties'), [
        'spring.profiles.group.dev=warehouse',
        'typeser.mcp.enabled=false',
        '#---',
        'spring.config.activate.on-profile=warehouse',
        'typeser.mcp.enabled=true',
        '#---',
        'spring.config.activate.on-profile=qa',
        'typeser.mcp.enabled=false',
        '',
    ].join('\n'));
    assert.equal(isProjectMcpEnabled(r19Dir, {}, {profile: 'dev'}), true, 'dev must expand group warehouse -> true');
    assert.throws(() => isProjectMcpEnabled(r19Dir, {}, {profile: 'qa'}), /Conflicting MCP setting/, 'qa must still report conflict');

    // Profile group member file application-warehouse.properties overrides application-dev.properties.
    const r19FilesDir = path.join(sandbox, 'r19-files');
    mkdirSync(r19FilesDir, {recursive: true});
    writeFileSync(path.join(r19FilesDir, 'package.json'), JSON.stringify({name: 'r19f', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r19FilesDir, 'application.properties'), 'spring.profiles.group.dev=warehouse\n');
    writeFileSync(path.join(r19FilesDir, 'application-dev.properties'), 'typeser.mcp.enabled=false\n');
    writeFileSync(path.join(r19FilesDir, 'application-warehouse.properties'), 'typeser.mcp.enabled=true\n');
    assert.equal(isProjectMcpEnabled(r19FilesDir, {}, {profile: 'dev'}), true);

    // MCP-R20: spring.config.import loads local files with Spring Boot precedence and feeds placeholder lookup.
    const r20Dir = path.join(sandbox, 'r20');
    mkdirSync(r20Dir, {recursive: true});
    writeFileSync(path.join(r20Dir, 'package.json'), JSON.stringify({name: 'r20', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r20Dir, 'application.properties'), [
        'spring.config.import=shared.properties',
        'typeser.mcp.enabled=${review.feature.mcp}',
        '',
    ].join('\n'));
    writeFileSync(path.join(r20Dir, 'shared.properties'), 'review.feature.mcp=true\n');
    assert.equal(isProjectMcpEnabled(r20Dir, {}, {profile: 'dev'}), true, 'Imported property must resolve placeholder to true');

    writeFileSync(path.join(r20Dir, 'shared.properties'), 'review.feature.mcp=false\n');
    assert.throws(() => isProjectMcpEnabled(r20Dir, {}, {profile: 'dev'}), /Conflicting MCP setting/, 'Imported false must conflict with manifest true');

    // Imported file overrides the declaring document, while a later profile doc or application-dev.* overrides the import.
    const r20PrecDir = path.join(sandbox, 'r20-prec');
    mkdirSync(r20PrecDir, {recursive: true});
    writeFileSync(path.join(r20PrecDir, 'package.json'), JSON.stringify({name: 'r20p', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r20PrecDir, 'application.properties'), [
        'spring.config.import=a.properties,b.properties',
        'typeser.mcp.enabled=false',
        '',
    ].join('\n'));
    writeFileSync(path.join(r20PrecDir, 'a.properties'), 'typeser.mcp.enabled=false\n');
    writeFileSync(path.join(r20PrecDir, 'b.properties'), 'typeser.mcp.enabled=true\n');
    assert.equal(isProjectMcpEnabled(r20PrecDir, {}, {profile: 'dev'}), true, 'Later import overrides earlier import and declaring document');

    // MCP-R21: nested placeholder inside property key name resolves before lookup.
    const r21Dir = path.join(sandbox, 'r21');
    mkdirSync(r21Dir, {recursive: true});
    writeFileSync(path.join(r21Dir, 'package.json'), JSON.stringify({name: 'r21', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r21Dir, 'application.properties'), [
        'review.channel=training',
        'review.feature.training=true',
        'typeser.mcp.enabled=${review.feature.${review.channel}}',
        '',
    ].join('\n'));
    assert.equal(isProjectMcpEnabled(r21Dir, {}, {profile: 'dev'}), true, 'Nested key placeholder must resolve review.feature.training');
    assert.throws(
        () => isProjectMcpEnabled(r21Dir, {REVIEW_CHANNEL: 'missing'}, {profile: 'dev'}),
        /Expected boolean typeser\.mcp\.enabled/,
    );
});

test('MCP-R22 & MCP-R23 (ARCH208-04): dist publication refuses unmanaged file/dir collisions and rolls back mid-commit errors intact', async t => {
    const {buildApplication, publishStagedDist} = await import('../../tooling/application/commands.mjs');
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r22-r23-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const siteDir = path.join(sandbox, 'site');
    const publicDir = path.join(siteDir, 'public');
    const schemaDir = path.join(sandbox, 'schema');
    const distDir = path.join(sandbox, 'dist');
    const manifestPath = path.join(sandbox, '.local/typeser-dist-files.json');
    mkdirSync(publicDir, {recursive: true});
    mkdirSync(schemaDir, {recursive: true});
    mkdirSync(distDir, {recursive: true});
    writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({name: 'r22r23', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(schemaDir, 'md.tsx'), 'export const configuration = {};\n');
    writeFileSync(path.join(schemaDir, 'md-forms.tsx'), 'export {};\n');
    writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="./main.ts"></script></body></html>');
    writeFileSync(path.join(siteDir, 'main.ts'), 'console.log("v1-bundle");\n');
    writeFileSync(path.join(sandbox, 'typeser-apps.json'), JSON.stringify({
        environments: {dev: {authoringProfile: 'dev', runtimeProfile: 'dev'}},
        schemas: {demo: {sourcePath: 'schema'}},
        applications: {
            'review.site': {
                schema: 'demo',
                siteId: 2,
                requestMode: 'www',
                sourcePath: 'site',
                assets: {publicDir: 'site/public'},
                targets: {dev: {entryPointId: 903}},
            },
        },
    }));

    // MCP-R22: unmanaged dist/version.json (no manifest yet) must NOT be overwritten when site/public/version.json collides.
    const externalVersionPath = path.join(distDir, 'version.json');
    writeFileSync(externalVersionPath, '{"producer":"desktop"}\n');
    writeFileSync(path.join(publicDir, 'version.json'), '{"producer":"site"}\n');
    await assert.rejects(() => buildApplication(sandbox, 'review.site'), /dist\/version\.json/);
    assert.equal(readFileSync(externalVersionPath, 'utf8'), '{"producer":"desktop"}\n', 'External version.json must remain untouched');
    assert.equal(existsSync(manifestPath), false, 'Failed first build must not write dist manifest');

    // Clean transition without manifest alongside external version.json after renaming site asset to release.json.
    rmSync(path.join(publicDir, 'version.json'));
    writeFileSync(path.join(publicDir, 'release.json'), '{"release":1}\n');
    await buildApplication(sandbox, 'review.site');
    assert.equal(readFileSync(externalVersionPath, 'utf8'), '{"producer":"desktop"}\n');
    assert.equal(readFileSync(path.join(distDir, 'release.json'), 'utf8'), '{"release":1}\n');
    assert.equal(existsSync(manifestPath), true);
    assert.equal(JSON.parse(readFileSync(manifestPath, 'utf8')).files.includes('version.json'), false);

    // Sequential update removes obsolete site asset release.json, adds release-v2.json, and keeps external version.json.
    rmSync(path.join(publicDir, 'release.json'));
    writeFileSync(path.join(publicDir, 'release-v2.json'), '{"release":2}\n');
    await buildApplication(sandbox, 'review.site');
    assert.equal(existsSync(path.join(distDir, 'release.json')), false);
    assert.equal(readFileSync(path.join(distDir, 'release-v2.json'), 'utf8'), '{"release":2}\n');
    assert.equal(readFileSync(externalVersionPath, 'utf8'), '{"producer":"desktop"}\n');

    // Capture full v1 built site snapshot before MCP-R23 failure scenarios.
    const prevIndexHtml = readFileSync(path.join(distDir, 'index.html'), 'utf8');
    const prevManifestText = readFileSync(manifestPath, 'utf8');
    const scriptMatch = /src="\.?\/([^"]+\.mjs)"/.exec(prevIndexHtml);
    assert.ok(scriptMatch, 'Expected built index.html to reference a module script: ' + prevIndexHtml);
    const prevScriptFile = scriptMatch[1];
    const prevScriptContent = readFileSync(path.join(distDir, prevScriptFile), 'utf8');

    // MCP-R22 with existing manifest: adding colliding site/public/version.json fails without touching dist or manifest.
    writeFileSync(path.join(publicDir, 'version.json'), '{"producer":"site-again"}\n');
    await assert.rejects(() => buildApplication(sandbox, 'review.site'), /dist\/version\.json/);
    assert.equal(readFileSync(externalVersionPath, 'utf8'), '{"producer":"desktop"}\n');
    assert.equal(readFileSync(path.join(distDir, 'index.html'), 'utf8'), prevIndexHtml);
    assert.equal(readFileSync(path.join(distDir, prevScriptFile), 'utf8'), prevScriptContent);
    assert.equal(readFileSync(manifestPath, 'utf8'), prevManifestText);
    rmSync(path.join(publicDir, 'version.json'));

    // MCP-R23: existing dist/a-downloads/ directory collides with site/public/a-downloads after JS hash changes.
    const downloadsDir = path.join(distDir, 'a-downloads');
    mkdirSync(downloadsDir, {recursive: true});
    writeFileSync(path.join(downloadsDir, 'keep.txt'), 'keep-me\n');
    writeFileSync(path.join(siteDir, 'main.ts'), 'console.log("v2-bundle-different-hash");\n');
    writeFileSync(path.join(publicDir, 'a-downloads'), 'site-file-colliding-with-dir\n');
    await assert.rejects(() => buildApplication(sandbox, 'review.site'), /dist\/a-downloads/);
    assert.equal(readFileSync(path.join(distDir, 'index.html'), 'utf8'), prevIndexHtml, 'Previous index.html must survive failed build');
    assert.equal(readFileSync(path.join(distDir, prevScriptFile), 'utf8'), prevScriptContent, 'Previous JS module referenced by index.html must still exist');
    assert.equal(readFileSync(manifestPath, 'utf8'), prevManifestText, 'Previous manifest must remain unchanged');
    assert.equal(readFileSync(path.join(downloadsDir, 'keep.txt'), 'utf8'), 'keep-me\n', 'External directory and contents must remain intact');

    // MCP-R23 mid-commit rollback: simulate I/O error on the 2nd file copy after 1st file was replaced -> full rollback!
    const fakeStage = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-stage-rb-'));
    t.after(() => rmSync(fakeStage, {recursive: true, force: true}));
    writeFileSync(path.join(fakeStage, 'index.html'), '<!doctype html><html><body>BROKEN-V2</body></html>');
    writeFileSync(path.join(fakeStage, 'new-only-chunk.mjs'), 'console.log("partial");\n');
    let copied = 0;
    assert.throws(() => publishStagedDist(sandbox, 'review.site', fakeStage, {
        copyFile(src, dest, opts) {
            copied++;
            if (copied === 2) throw new Error('Simulated EIO mid-commit');
            writeFileSync(dest, readFileSync(src));
        },
    }), /Simulated EIO mid-commit/);
    assert.equal(readFileSync(path.join(distDir, 'index.html'), 'utf8'), prevIndexHtml, 'Mid-commit rollback must restore previous index.html');
    assert.equal(readFileSync(path.join(distDir, prevScriptFile), 'utf8'), prevScriptContent, 'Mid-commit rollback must keep previous JS chunk');
    assert.equal(existsSync(path.join(distDir, 'new-only-chunk.mjs')), false, 'Mid-commit rollback must remove partially created files');
    assert.equal(readFileSync(manifestPath, 'utf8'), prevManifestText, 'Mid-commit rollback must keep previous manifest');

    // Owned file -> nested directory transition rollback when copyFile fails before writing the nested file.
    const fakeStageDir = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-stage-dir-rb-'));
    t.after(() => rmSync(fakeStageDir, {recursive: true, force: true}));
    mkdirSync(path.join(fakeStageDir, 'index.html'), {recursive: true});
    writeFileSync(path.join(fakeStageDir, 'index.html', 'nested.js'), 'console.log("nested");\n');
    assert.throws(() => publishStagedDist(sandbox, 'review.site', fakeStageDir, {
        copyFile() {
            throw new Error('Simulated EIO before nested write');
        },
    }), /Simulated EIO before nested write/);
    assert.equal(readFileSync(path.join(distDir, 'index.html'), 'utf8'), prevIndexHtml, 'Rollback must prune newly created empty dir and restore previous owned file');
});

function publicationFixture(t) {
    const root = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-dist-'));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    const dist = path.join(root, 'dist');
    const local = path.join(root, '.local');
    const manifest = () => readFileSync(path.join(local, 'typeser-dist-files.json'), 'utf8');
    function stage(files) {
        const dir = mkdtempSync(path.join(root, 'stage-'));
        for (const [name, content] of Object.entries(files)) {
            const file = path.join(dir, name);
            mkdirSync(path.dirname(file), {recursive: true});
            writeFileSync(file, content);
        }
        return dir;
    }
    return {root, dist, local, manifest, stage};
}

test('MCP-R22: preflight checks ancestors of obsolete files before replacing any live output', async t => {
    const {publishStagedDist} = await import('../../tooling/application/commands.mjs');
    const {root, dist, manifest, stage} = publicationFixture(t);
    publishStagedDist(root, 'site', stage({'index.html': 'old', 'guide/page.json': '{}'}));
    const before = manifest();
    const guide = path.join(dist, 'guide');
    rmSync(guide, {recursive: true});
    const empty = path.join(dist, 'empty');
    mkdirSync(empty);
    symlinkSync(empty, guide, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => publishStagedDist(root, 'site', stage({'index.html': 'new'})), /dist\/guide/);
    assert.deepEqual(readdirSync(empty), []);
    assert.equal(manifest(), before);
    assert.equal(readFileSync(path.join(dist, 'index.html'), 'utf8'), 'old');
});

test('MCP-R23: failed manifest commit restores the old site and reports any failed recovery with its backup', async t => {
    const {publishStagedDist} = await import('../../tooling/application/commands.mjs');
    const {root, dist, local, manifest, stage} = publicationFixture(t);
    publishStagedDist(root, 'site', stage({'guide/page': 'page', 'index.html': 'old'}));
    const before = manifest();
    const next = stage({guide: 'single file', 'index.html': 'new'});
    function commitManifest() {
        assert.equal(readFileSync(path.join(dist, 'index.html'), 'utf8'), 'new');
        assert.equal(readFileSync(path.join(dist, 'guide'), 'utf8'), 'single file');
        throw new Error('manifest commit failed');
    }
    assert.throws(() => publishStagedDist(root, 'site', next, {commitManifest}), /manifest commit failed/);
    assert.equal(readFileSync(path.join(dist, 'index.html'), 'utf8'), 'old');
    assert.equal(readFileSync(path.join(dist, 'guide/page'), 'utf8'), 'page');
    assert.equal(manifest(), before);
    assert.deepEqual(readdirSync(local).filter(name => name.startsWith('vite-backup-')), []);
    assert.throws(() => publishStagedDist(root, 'site', next, {
        commitManifest,
        restoreFile() { throw new Error('restore write failed'); },
    }), error => {
        assert.ok(error instanceof AggregateError);
        assert.match(error.message, /manifest commit failed/);
        assert.match(error.message, /restore write failed/);
        const backups = readdirSync(local).filter(name => name.startsWith('vite-backup-'));
        assert.equal(backups.length, 1);
        const originals = path.join(local, backups[0], 'files');
        assert.ok(error.message.includes(originals));
        assert.equal(readFileSync(path.join(originals, 'index.html'), 'utf8'), 'old');
        assert.equal(readFileSync(path.join(originals, 'guide/page'), 'utf8'), 'page');
        return true;
    });
    assert.equal(manifest(), before);
});

test('MCP-R22: a shared or unverifiable directory survives both replacement and cleanup', t => {
    const {root, dist, local, manifest, stage} = publicationFixture(t);
    mkdirSync(path.join(dist, 'desktop'), {recursive: true});
    const publish = files => publishStagedDist(root, 'site', stage(files));
    publish({'desktop/site.css': 'old', 'owned/page': 'old'});
    const initial = manifest();
    assert.deepEqual(JSON.parse(initial).directories, ['owned']);
    assert.throws(() => publish({desktop: 'file'}), /dist\/desktop/);
    assert.equal(manifest(), initial);
    assert.equal(readFileSync(path.join(dist, 'desktop/site.css'), 'utf8'), 'old');
    publish({'owned/page': 'updated'});
    assert.deepEqual(readdirSync(path.join(dist, 'desktop')), []);
    // The first manifest format cannot establish who made even an empty parent directory.
    const v1 = {version: 1, application: 'site', files: ['owned/page', 'palette-20261210.css']};
    writeFileSync(path.join(dist, 'palette-20261210.css'), 'external');
    writeFileSync(path.join(local, 'typeser-dist-files.json'), JSON.stringify(v1));
    assert.throws(() => publish({owned: 'file'}), /dist\/owned/);
    publish({'fresh/page': 'new'});
    assert.deepEqual(readdirSync(path.join(dist, 'owned')), []);
    assert.equal(readFileSync(path.join(dist, 'palette-20261210.css'), 'utf8'), 'external');
    assert.deepEqual(JSON.parse(manifest()).directories, ['fresh']);
});

test('MCP-R27: matching legacy HTML can migrate, and ambiguous public files and modified bundles retain their contents', async t => {
    const {publishStagedDist} = await import('../../tooling/application/commands.mjs');
    const {root, dist, manifest, stage} = publicationFixture(t);
    mkdirSync(dist);
    const html = '<script type="module" src="/index-12345678.mjs"></script>';
    writeFileSync(path.join(dist, 'index.html'), html);
    writeFileSync(path.join(dist, 'index-12345678.mjs'), 'external');
    const generated = new Set(['index.html', 'index-12345678.mjs']);
    assert.throws(() => publishStagedDist(root, 'site', stage({'index.html': html, 'index-12345678.mjs': 'site'}), {generated}), /modified legacy/);
    assert.equal(readFileSync(path.join(dist, 'index-12345678.mjs'), 'utf8'), 'external');
    const page = '<h1>Static site</h1>';
    writeFileSync(path.join(dist, 'index.html'), page);
    writeFileSync(path.join(dist, 'version.txt'), 'shared');
    publishStagedDist(root, 'site', stage({'index.html': page, 'version.txt': 'shared'}));
    assert.deepEqual(JSON.parse(manifest()).files, ['index.html']);
    assert.deepEqual(JSON.parse(manifest()).shared, ['version.txt']);
    assert.throws(() => publishStagedDist(root, 'site', stage({'index.html': 'updated', 'version.txt': 'different'})), /dist\/version\.txt/);
    assert.equal(readFileSync(path.join(dist, 'index.html'), 'utf8'), page);
    publishStagedDist(root, 'site', stage({'index.html': 'updated'}));
    assert.equal(readFileSync(path.join(dist, 'version.txt'), 'utf8'), 'shared');
    assert.equal(readFileSync(path.join(dist, 'index-12345678.mjs'), 'utf8'), 'external');
});

test('MCP-R27: only Vite bundle hashes can vary during adoption of the old page', t => {
    const {root, dist, manifest, stage} = publicationFixture(t);
    const page = hash => '<a href="/index-20261210.mjs">Download</a><script type="module" src="/index-' + hash + '.mjs"></script>';
    const old = '12345678', next = 'abcdefgh';
    const site = {'index.html': page(next), 'index-abcdefgh.mjs': 'new'};
    const options = {generated: new Set(Object.keys(site))};
    mkdirSync(dist);
    writeFileSync(path.join(dist, 'index.html'), page(old));
    writeFileSync(path.join(dist, 'index-12345678.mjs'), 'old');
    writeFileSync(path.join(dist, 'index-20261210.mjs'), 'download');
    const changedLink = {...site, 'index.html': page(next).replace('20261210', '20261211')};
    assert.throws(() => publishStagedDist(root, 'site', stage(changedLink), options), /dist\/index.html/);
    publishStagedDist(root, 'site', stage({...site, 'index-20261210.mjs': 'download'}), options);
    assert.deepEqual(JSON.parse(manifest()).shared, ['index-20261210.mjs']);
    publishStagedDist(root, 'site', stage(site), options);
    assert.equal(readFileSync(path.join(dist, 'index-20261210.mjs'), 'utf8'), 'download');
    publishStagedDist(root, 'site', stage({...site, 'index-20261210.mjs': 'download'}), options);
    assert.deepEqual(JSON.parse(manifest()).shared, ['index-20261210.mjs']);
});

test('MCP-R28: directory and file transitions preserve foreign children and case-only renames use the requested spelling', async t => {
    const {publishStagedDist} = await import('../../tooling/application/commands.mjs');
    const {root, dist, manifest, stage} = publicationFixture(t);
    publishStagedDist(root, 'site', stage({'guide/page.json': 'old', 'Images/Brand.txt': 'brand'}));
    const foreign = path.join(dist, 'guide/desktop.txt');
    writeFileSync(foreign, 'desktop');
    const before = manifest();
    const next = stage({guide: 'flat', 'images/brand.txt': 'updated'});
    assert.throws(() => publishStagedDist(root, 'site', next), /dist\/guide\/desktop.txt/);
    assert.equal(readFileSync(foreign, 'utf8'), 'desktop');
    assert.equal(manifest(), before);
    rmSync(foreign);
    publishStagedDist(root, 'site', next);
    assert.equal(readFileSync(path.join(dist, 'guide'), 'utf8'), 'flat');
    assert.deepEqual(readdirSync(dist).sort(), ['guide', 'images']);
    assert.deepEqual(readdirSync(path.join(dist, 'images')), ['brand.txt']);
    publishStagedDist(root, 'site', stage({'guide/next.txt': 'nested'}));
    assert.deepEqual(readdirSync(dist), ['guide']);
    assert.equal(readFileSync(path.join(dist, 'guide/next.txt'), 'utf8'), 'nested');
});

test('MCP-R28: a case-only rename changes exactly one of two distinct Unicode names', t => {
    const {root, dist, stage} = publicationFixture(t);
    const composed = 'Caf\u00e9.txt', decomposed = 'Cafe\u0301.txt', upper = 'CAF\u00c9.txt';
    const first = stage({[composed]: 'first', [decomposed]: 'second'});
    if (readdirSync(first).length !== 2 || !existsSync(path.join(first, upper))) {
        return t.skip('This volume does not distinguish both names while ignoring case');
    }
    publishStagedDist(root, 'site', first);
    publishStagedDist(root, 'site', stage({[upper]: 'updated', [decomposed]: 'second'}));
    assert.deepEqual(readdirSync(dist).sort(), [upper, decomposed].sort());
    assert.equal(readFileSync(path.join(dist, upper), 'utf8'), 'updated');
    assert.equal(readFileSync(path.join(dist, decomposed), 'utf8'), 'second');
});

test('MCP-R29/R30: an explicit flag alone needs no JVM and unresolved source configuration fails clearly', t => {
    const {root} = publicationFixture(t);
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({typeser: {mcp: true, javaHost: 'source'}}));
    assert.equal(isProjectMcpEnabled(root, {TYPESER_MCP_ENABLED: 'false'}), false);
    if (process.platform === 'win32') {
        assert.equal(isProjectMcpEnabled(root, {typeser_mcp_enabled: 'false'}), false);
    }
    assert.equal(isProjectMcpEnabled(root, {TYPESER_MCP_ENABLED: 'false',
        JAVA_TOOL_OPTIONS: '-Xmx128m -Dfile.encoding=UTF-8 -Dspring.output.ansi.enabled=never'}), false);
    assert.throws(() => isProjectMcpEnabled(root, {TYPESER_MCP_ENABLED: 'false', JDK_JAVA_OPTIONS: '"-Dtypeser.mcp.enabled=true"'}), /source Java host/);
    assert.throws(() => isProjectMcpEnabled(root, {TYPESER_MCP_ENABLED: 'false', 'spring.application.json': '{}'}), /source Java host/);
    assert.throws(() => isProjectMcpEnabled(root, {}), /source Java host/);
    assert.throws(() => isProjectMcpEnabled(root, {SPRING_CONFIG_NAME: 'warehouse'}), /source Java host/);
});

test('Java module lookup resolves the default environment and requires an unambiguous active profile', t => {
    const {root} = publicationFixture(t);
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({typeser: {javaModules: {dev: ['extension.jar']}}}));
    assert.throws(() => isProjectMcpEnabled(root, {}), /require typeser-apps.json/);
    const environments = {dev: {authoringProfile: 'dev', runtimeProfile: 'prod'}, qa: {authoringProfile: 'qa', runtimeProfile: 'qa-runtime'}};
    writeFileSync(path.join(root, 'typeser-apps.json'), JSON.stringify({environments}));
    assert.throws(() => isProjectMcpEnabled(root, {}), /extension\.jar/);
    assert.throws(() => isProjectMcpEnabled(root, {}, {profile: 'prod'}), /extension\.jar/);
    for (const profile of ['missing', 'dev,qa']) {
        assert.throws(() => isProjectMcpEnabled(root, {}, {profile}), /one registered Spring environment/);
    }
});

test('MCP-R24, MCP-R25, MCP-R26 (ARCH208-03): spring.profiles.include ordering, imported file profile variants, and env group override match Spring Boot', t => {
    const sandbox = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'typeser-mcp-r24-r26-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));

    // MCP-R24: spring.profiles.include=common loads before active dev so dev overrides common.
    const r24Dir = path.join(sandbox, 'r24');
    mkdirSync(r24Dir, {recursive: true});
    writeFileSync(path.join(r24Dir, 'package.json'), JSON.stringify({name: 'r24', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r24Dir, 'application.properties'), 'spring.profiles.include=common\n');
    writeFileSync(path.join(r24Dir, 'application-common.properties'), 'typeser.mcp.enabled=false\n');
    writeFileSync(path.join(r24Dir, 'application-dev.properties'), 'typeser.mcp.enabled=true\n');
    assert.equal(isProjectMcpEnabled(r24Dir, {}, {profile: 'dev'}), true, 'Active dev must override included common');
    // Flip values: common=true, dev=false -> dev wins and conflicts with manifest true.
    writeFileSync(path.join(r24Dir, 'application-common.properties'), 'typeser.mcp.enabled=true\n');
    writeFileSync(path.join(r24Dir, 'application-dev.properties'), 'typeser.mcp.enabled=false\n');
    assert.throws(() => isProjectMcpEnabled(r24Dir, {}, {profile: 'dev'}), /Conflicting MCP setting/);

    // MCP-R25: explicitly imported shared.properties loads its profile variant shared-dev.properties.
    const r25Dir = path.join(sandbox, 'r25');
    mkdirSync(r25Dir, {recursive: true});
    writeFileSync(path.join(r25Dir, 'package.json'), JSON.stringify({name: 'r25', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r25Dir, 'application.properties'), [
        'spring.config.import=shared.properties',
        'typeser.mcp.enabled=${review.feature.mcp}',
        '',
    ].join('\n'));
    writeFileSync(path.join(r25Dir, 'shared.properties'), 'review.feature.mcp=false\n');
    writeFileSync(path.join(r25Dir, 'shared-dev.properties'), 'review.feature.mcp=true\n');
    assert.equal(isProjectMcpEnabled(r25Dir, {}, {profile: 'dev'}), true, 'shared-dev.properties must override shared.properties');
    assert.throws(() => isProjectMcpEnabled(r25Dir, {}, {profile: 'qa'}), /Conflicting MCP setting/, 'Absent shared-qa.properties must fall back to base shared.properties=false');

    // MCP-R26: SPRING_PROFILES_GROUP_DEV replaces (does not append to) file-defined spring.profiles.group.dev.
    const r26Dir = path.join(sandbox, 'r26');
    mkdirSync(r26Dir, {recursive: true});
    writeFileSync(path.join(r26Dir, 'package.json'), JSON.stringify({name: 'r26', private: true, typeser: {mcp: true}}));
    writeFileSync(path.join(r26Dir, 'application.properties'), [
        'spring.profiles.group.dev=legacy',
        'typeser.mcp.enabled=true',
        '#---',
        'spring.config.activate.on-profile=legacy',
        'typeser.mcp.enabled=false',
        '',
    ].join('\n'));
    assert.throws(() => isProjectMcpEnabled(r26Dir, {}, {profile: 'dev'}), /Conflicting MCP setting/, 'Without env override, legacy group activates false');
    assert.equal(isProjectMcpEnabled(r26Dir, {SPRING_PROFILES_GROUP_DEV: 'current'}, {profile: 'dev'}), true, 'SPRING_PROFILES_GROUP_DEV must replace legacy with current');
});
