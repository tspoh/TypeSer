import {releaseDirectory} from '../../../scripts/release-directory.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {verifiedArtifact} from '../../../packages/create-typeser/lib/install-versions.mjs';
import {planProject} from '../../../packages/create-typeser/lib/plan.mjs';
import {inspectArchive, scaffold} from '../../../packages/create-typeser/lib/project.mjs';

process.env.npm_config_prefer_offline = 'true';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const {version} = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const archive = path.join(releaseDirectory(root), 'typeser-' + version + '.tgz');
// Expand Windows 8.3 short names (e.g. RUNNER~1) so Vite's fs.allow check accepts the temp path.
const temp = realpathSync.native(tmpdir());
const work = mkdtempSync(path.join(temp, 'typeser host '));

function digest(platform) {
    const hash = createHash('sha256');
    for (const entry of readdirSync(platform, {recursive: true}).sort()) {
        const file = path.join(platform, entry);
        hash.update(entry + '\0');
        if (realpathSync(file) !== file) throw new Error('Unexpected link in installed platform: ' + entry);
        if (!statSync(file).isDirectory()) hash.update(createHash('sha256').update(readFileSync(file)).digest());
    }
    return hash.digest('hex');
}

try {
    for (const mode of ['binary', 'source']) {
        const app = path.join(work, mode);
        const toolArtifacts = process.platform === 'darwin' ? {} : {java: verifiedArtifact('java'), postgresql: verifiedArtifact('postgresql')};
        const platformArchive = inspectArchive(archive);
        const prepared = await planProject(app, platformArchive, null, {schema: 'smoke', 'java-host': mode});
        Object.assign(prepared.plan, {toolArtifacts, mode: 'existing', host: '127.0.0.1', port: 5432, user: 'smoke'});
        await scaffold(app, platformArchive, prepared, 'fixture');
        assert.deepEqual(JSON.parse(readFileSync(path.join(app, '.local/create-typeser.json'))).toolArtifacts, toolArtifacts);
        const platform = path.join(app, 'node_modules/typeser');
        const cli = path.join(platform, 'bin/typeser.mjs');
        const installed = digest(platform);
        const command = process.platform === 'win32' ? process.execPath : path.join(app, 'node_modules/.bin/typeser');
        const args = process.platform === 'win32' ? [cli] : [];
        const dryRun = () => JSON.parse(execFileSync(command, [...args, 'host', 'dev', '--dry-run'], {cwd: app, encoding: 'utf8'}));
        const dry = dryRun();
        assert.equal(dry.mode, mode);
        if (mode === 'binary') {
            assert.ok(existsSync(dry.jar));
            const host = path.join(app, 'node_modules/@typeser/java-host');
            assert.equal(dry.jar, path.join(host, 'typeser-host.jar'));
            const hoisted = path.join(work, 'node_modules/@typeser/java-host');
            mkdirSync(path.dirname(hoisted), {recursive: true});
            renameSync(host, hoisted);
            const parent = dryRun();
            assert.equal(parent.mode, 'binary');
            assert.equal(parent.jar, path.join(hoisted, 'typeser-host.jar'));
            assert.ok(existsSync(parent.jar));

            // A parent node_modules is still on the application's lookup path.
            const parked = path.join(work, 'uninstalled-host');
            renameSync(hoisted, parked);
            const {startHost} = await import(pathToFileURL(path.join(platform, 'src/tooling/application/host.mjs')).href);
            const registry = {environments: {dev: {authoringPort: 0}}, applications: {}};
            await assert.rejects(startHost(app, {}, registry), {message: 'Run npm install --save-exact @typeser/java-host@' + dry.typeserHost});
            renameSync(parked, host);
            // Blank apps, their configurator and auth sites must pre-bundle CommonJS React entries in Vite dev.
            const {typeSerSources, staticFrontPage} = await import(pathToFileURL(path.join(platform, 'src/tooling/package-sources.mjs')).href);
            const appRegistry = JSON.parse(readFileSync(path.join(app, 'typeser-apps.json'), 'utf8'));
            assert.match(readFileSync(path.join(platform, 'src/tooling/application/commands.mjs'), 'utf8'), /TYPESER_ENVIRONMENT['"]:\s*'"dev"'/);
            for (const [id, entry] of Object.entries(appRegistry.applications)) {
                const sources = typeSerSources({configurator: entry.requestMode === 'dba'});
                const configuration = path.resolve(app, appRegistry.schemas[entry.schema].sourcePath);
                const server = await createServer({
                    ...sources, plugins: [...sources.plugins, staticFrontPage(entry.requestMode)], configFile: false, envDir: false,
                    root: path.resolve(app, entry.sourcePath), publicDir: path.resolve(app, entry.assets.publicDir),
                    cacheDir: path.join(app, 'node_modules/.vite', String(entry.targets.dev.entryPointId)),
                    resolve: {...sources.resolve, alias: {...sources.resolve.alias,
                        '#typeser/configuration': path.join(configuration, 'md.tsx'), '#typeser/forms': path.join(configuration, 'md-forms.tsx')}},
                    define: {...sources.define, __IS_DEV__: 1, __DEV_TOKEN__: '""',
                        'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'import.meta.env.TYPESER_PACKAGE_IMPORTS': '"true"'},
                    server: {host: '127.0.0.1', port: 0, fs: {allow: [app]}},
                });
                try {
                    await server.listen();
                    const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/';
                    const html = await (await fetch(base)).text();
                    const mainMatch = html.match(/src="([^"]+main\.tsx)"/);
                    if (mainMatch) await (await fetch(new URL(mainMatch[1], base))).text();
                    const fsUrl = rel => base + '@fs/' + path.join(platform, rel).replaceAll('\\', '/').replace(/^\/+/, '');
                    const temporalJs = await (await fetch(fsUrl('src/platform/ui/field/field-input/temporal-input.tsx'))).text();
                    assert.doesNotMatch(temporalJs, /node_modules\/react\/index\.js/, id + ' served raw CJS react/index.js');
                    assert.match(temporalJs, /\.vite\/.*\/deps\/react\.js/, id + ' must load pre-bundled react');
                    const domJs = await (await fetch(fsUrl('src/platform/auth/pre-helpers.ts'))).text();
                    assert.doesNotMatch(domJs, /node_modules\/react-dom\/client\.js/, id + ' served raw CJS react-dom/client.js');
                    assert.match(domJs, /\.vite\/.*\/deps\/react-dom_client\.js/, id + ' must load pre-bundled react-dom/client');
                } finally { await server.close(); }
            }
        } else {
            const java = path.join(app, 'java');
            const tests = path.join(java, 'src/test/java/example');
            mkdirSync(tests, {recursive: true});
            writeFileSync(path.join(tests, 'ExtensionTest.java'),
                'package example; import org.junit.jupiter.api.Test; class ExtensionTest { @Test void loads() { org.junit.jupiter.api.Assertions.assertNotNull(p.App.class); } }');
            const windows = process.platform === 'win32';
            execFileSync(windows ? 'cmd.exe' : 'sh', windows ? ['/d', '/c', 'mvnw.cmd', '-B', 'test'] : ['mvnw', '-B', 'test'],
                {cwd: java, windowsHide: true, stdio: 'inherit'});
            assert.match(readFileSync(path.join(app, '.local/java-host/build/surefire-reports/TEST-example.ExtensionTest.xml'), 'utf8'), /tests="1"/);
            // Exercise the signal handler while a wrapper descendant is still compiling.
            const marker = path.join(java, 'compiler.pid');
            writeFileSync(path.join(java, 'compiler.cjs'), "require('node:fs').writeFileSync('compiler.pid', String(process.pid)); setTimeout(() => {}, 15000);");
            writeFileSync(path.join(java, windows ? 'mvnw.cmd' : 'mvnw'), windows ? '@node compiler.cjs\r\n' : 'node compiler.cjs\n');
            const {sourceClasspath} = await import(pathToFileURL(path.join(platform, 'src/tooling/application/source-host.mjs')).href);
            const interrupted = assert.rejects(sourceClasspath(app, platform, dry.typeserHost), /interrupted/);
            for (const end = Date.now() + 10000; !existsSync(marker) && Date.now() < end;) await delay(50);
            assert.ok(existsSync(marker), 'Wrapper descendant must be running');
            process.emit('SIGTERM');
            await interrupted;
            const pid = Number(readFileSync(marker, 'utf8'));
            const running = () => {
                try { process.kill(pid, 0); return true; }
                catch (error) { if (error.code !== 'ESRCH') throw error; return false; }
            };
            for (const end = Date.now() + 5000; running() && Date.now() < end;) await delay(50);
            assert.ok(!running(), 'Compilation descendant survived termination');
        }
        assert.equal(digest(platform), installed);
    }
    console.log('PASS: local, hoisted and missing binary host, source host dry run, Maven Wrapper extension test, immutable platform.');
} finally {
    assert.equal(path.dirname(realpathSync.native(work)), temp);
    rmSync(work, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
}
