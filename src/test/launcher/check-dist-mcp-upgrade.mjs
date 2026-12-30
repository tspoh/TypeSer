import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// node src/test/launcher/check-dist-mcp-upgrade.mjs <published-platform.tgz> <candidate.tgz>
const [previous, candidate] = process.argv.slice(2).map(file => realpathSync.native(file));
assert.ok(previous && candidate, 'Pass the previous and candidate platform archives');
const npm = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const base = realpathSync.native(tmpdir());
const root = mkdtempSync(path.join(base, 'typeser upgrade '));
const platform = path.join(root, 'node_modules/typeser');
const cli = path.join(platform, 'bin/typeser.mjs');
const workspace = 'packages/application';
const moduleName = 'dist/extension.jar';
const obsoleteDemoAssets = ['typeser-v2.css', 'warehouse-links.js'];
const distManifest = path.join(root, '.local/typeser-dist-files.json');
const env = {...process.env};
for (const name of Object.keys(env)) {
    if (/^(SPRING[._]|TYPESER[._]MCP[._]|JAVA_TOOL_OPTIONS$|JDK_JAVA_OPTIONS$|_JAVA_OPTIONS$)/i.test(name)) delete env[name];
}
function run(command, args, settings = {}, expected = 0, cwd = root) {
    const result = spawnSync(command, args, {cwd, env: {...env, ...settings}, encoding: 'utf8',
        timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024});
    if (result.error) throw result.error;
    assert.equal(result.status, expected, [path.basename(command), result.stdout, result.stderr].join('\n'));
    return result.stdout + result.stderr;
}
function json(file) { return JSON.parse(readFileSync(file, 'utf8')); }
function put(name, content) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, content);
}
function install(archive) {
    const manifest = JSON.parse(execFileSync('tar', ['-xOf', archive, 'package/package.json'], {encoding: 'utf8'}));
    const host = path.join(path.dirname(archive), 'typeser-java-host-' + manifest.typeserHost + '.tgz');
    run(process.execPath, [npm, 'install', '--offline', '--no-audit', '--no-fund', '--save-exact', archive, host]);
}
function setHost(mode) {
    const manifest = json(path.join(root, 'package.json'));
    manifest.typeser = {mcp: true, javaHost: mode, javaModules: {dev: [moduleName]}};
    put('package.json', JSON.stringify(manifest));
}
const build = [cli, 'build', 'review.site'];
try {
    const template = JSON.parse(execFileSync('tar', ['-xOf', previous, 'package/solutions.demo/empty_template/package.json'], {encoding: 'utf8'}));
    delete template.dependencies.typeser;
    const legacyPackage = JSON.parse(execFileSync('tar', ['-xOf', previous, 'package/package.json'], {encoding: 'utf8'}));
    for (const [name, version] of Object.entries(legacyPackage.peerDependencies)) {
        if (name === 'qrcode' || name.startsWith('@modelcontextprotocol/')) template.dependencies[name] = version.split(' || ')[0];
    }
    put('package.json', JSON.stringify({name: 'typeser-upgrade-fixture', version: '1.0.0', private: true,
        workspaces: [workspace], dependencies: template.dependencies, devDependencies: template.devDependencies}));
    put(workspace + '/package.json', JSON.stringify({name: 'typeser-upgrade-workspace', private: true, typeser: {mcp: false}}));
    put('typeser-apps.json', JSON.stringify({
        environments: {dev: {authoringProfile: 'dev', runtimeProfile: null}},
        schemas: {fixture: {sourcePath: 'schema'}},
        applications: {'review.site': {schema: 'fixture', requestMode: 'www', sourcePath: 'site',
            assets: {publicDir: 'site/public'}, targets: {dev: {entryPointId: 32101}}}},
    }));
    put('schema/md.tsx', 'export const configuration = {};\n');
    put('schema/md-forms.tsx', 'export {};\n');
    put('site/index.html', '<!doctype html><html><body><script type="module" src="./main.ts"></script></body></html>');
    put('site/main.ts', 'console.log("upgrade-v1");\n');
    install(previous);
    const registryFile = path.join(root, 'typeser-apps.json');
    const bundled = json(path.join(platform, 'common-resources/typeser-demo-apps.json'));
    const registry = json(registryFile);
    const installed = name => 'node_modules/typeser/' + name;
    registry.schemas.demo_typeser = {...bundled.schemas.demo_typeser, sourcePath: installed(bundled.schemas.demo_typeser.sourcePath)};
    const sites = ['demo_typeser.app', 'demo_typeser.warehouse', 'demo_typeser.integration'];
    for (const key of sites) {
        const app = bundled.applications[key];
        registry.applications[key] = {...app, sourcePath: installed(app.sourcePath),
            assets: {...app.assets, publicDir: installed(app.assets.publicDir)}};
    }
    put('typeser-apps.json', JSON.stringify(registry));
    for (const key of sites) {
        run(process.execPath, [cli, 'build', key]);
        renameSync(path.join(root, 'dist'), path.join(root, key));
    }
    run(process.execPath, build);
    assert.equal(existsSync(distManifest), false);
    const legacyChunk = readdirSync(path.join(root, 'dist')).find(name => /^index-.*\.mjs$/.test(name));
    assert.ok(legacyChunk);
    const legacyBytes = readFileSync(path.join(root, 'dist', legacyChunk));
    // A valid empty JAR and an external resource share the legacy output directory.
    const emptyJar = Buffer.alloc(22);
    emptyJar.writeUInt32LE(0x06054b50);
    put(moduleName, emptyJar);
    put('dist/external.txt', 'desktop');
    install(candidate);
    setHost('binary');
    assert.doesNotMatch(run(process.execPath, build), /Invalid output options/);
    const adopted = json(distManifest).files;
    assert.ok(adopted.includes('index.html'));
    const entryChunk = adopted.find(name => /^index-.*\.mjs$/.test(name));
    assert.ok(entryChunk && readFileSync(path.join(root, 'dist/index.html'), 'utf8').includes(entryChunk));
    if (entryChunk !== legacyChunk) {
        assert.ok(!adopted.includes(legacyChunk), 'A legacy-only file has no recorded ownership');
    }
    put('site/main.ts', 'console.log("upgrade-v2");\n');
    run(process.execPath, build);
    assert.equal(existsSync(path.join(root, 'dist', entryChunk)), false);
    if (entryChunk !== legacyChunk) {
        assert.deepEqual(readFileSync(path.join(root, 'dist', legacyChunk)), legacyBytes);
    }
    assert.deepEqual(readFileSync(path.join(root, moduleName)), emptyJar);
    assert.equal(readFileSync(path.join(root, 'dist/external.txt'), 'utf8'), 'desktop');
    console.log('PASS MCP-R27: original build, upgrade and rebuild preserve other producers.');

    const liveDist = path.join(root, 'dist');
    renameSync(liveDist, path.join(root, 'user-site'));
    renameSync(distManifest, path.join(root, 'user-manifest'));
    for (const key of sites) {
        renameSync(path.join(root, key), liveDist);
        put(moduleName, emptyJar);
        put('dist/external.txt', 'desktop');
        if (key === 'demo_typeser.app') {
            const landing = path.join(liveDist, 'landing.html');
            const original = readFileSync(landing);
            const index = readFileSync(path.join(liveDist, 'index.html'));
            writeFileSync(landing, 'from another producer');
            assert.match(run(process.execPath, [cli, 'build', key], {}, 1), /dist\/landing\.html/);
            assert.equal(readFileSync(landing, 'utf8'), 'from another producer');
            assert.deepEqual(readFileSync(path.join(liveDist, 'index.html')), index);
            assert.equal(existsSync(distManifest), false);
            writeFileSync(landing, original);
            for (const name of obsoleteDemoAssets) {
                const file = path.join(liveDist, name);
                const originalAsset = readFileSync(file);
                writeFileSync(file, '/* local customization */');
                assert.match(run(process.execPath, [cli, 'build', key], {}, 1), /dist\/landing\.html/);
                assert.equal(readFileSync(file, 'utf8'), '/* local customization */');
                assert.deepEqual(readFileSync(landing), original);
                assert.equal(existsSync(distManifest), false);
                writeFileSync(file, originalAsset);
            }

            const stockScript = path.join(liveDist, 'warehouse-links.js');
            const renamedScript = path.join(liveDist, 'Warehouse-Links.js');
            const scriptBytes = readFileSync(stockScript);
            const customerPage = '<script src="./Warehouse-Links.js"></script>\n';
            renameSync(stockScript, renamedScript);
            put('dist/customer.html', customerPage);
            const entries = readdirSync(liveDist).sort();
            assert.ok(entries.includes('Warehouse-Links.js') && !entries.includes('warehouse-links.js'));
            assert.match(run(process.execPath, [cli, 'build', key], {}, 1), /Refusing to overwrite unmanaged path\(s\) in dist: .*dist\/landing\.html/);
            assert.deepEqual(readdirSync(liveDist).sort(), entries);
            assert.deepEqual(readFileSync(renamedScript), scriptBytes);
            assert.equal(readFileSync(path.join(liveDist, 'customer.html'), 'utf8'), customerPage);
            assert.deepEqual(readFileSync(landing), original);
            assert.deepEqual(readFileSync(path.join(liveDist, 'index.html')), index);
            assert.equal(existsSync(distManifest), false);
            renameSync(renamedScript, stockScript);
            rmSync(path.join(liveDist, 'customer.html'));
        }
        assert.doesNotMatch(run(process.execPath, [cli, 'build', key]), /Invalid output options/);
        const files = json(distManifest).files;
        assert.ok(files.includes('index.html'));
        if (key === 'demo_typeser.app') {
            for (const name of obsoleteDemoAssets) {
                assert.equal(existsSync(path.join(liveDist, name)), false, 'Obsolete public asset remains in dist/' + name);
                assert.ok(!files.includes(name), 'Obsolete public asset remains in the manifest: ' + name);
            }
            const css = readFileSync(path.join(platform, 'solutions.demo/demo_typeser/app/public/typeser-v2.static.css'));
            const stylesheet = 'typeser-v2-' + createHash('sha256').update(css).digest('hex').slice(0, 12) + '.css';
            assert.ok(readFileSync(path.join(liveDist, 'landing.html'), 'utf8').includes('href="./' + stylesheet + '"'));
            assert.deepEqual(readFileSync(path.join(liveDist, stylesheet)), css);
            for (const name of [stylesheet, 'warehouse-links-210.js', 'workflow-copy-v2.js']) {
                assert.ok(files.includes(name) && existsSync(path.join(liveDist, name)), 'Missing replacement public asset: ' + name);
            }
        }
        assert.deepEqual(readFileSync(path.join(root, moduleName)), emptyJar);
        assert.equal(readFileSync(path.join(liveDist, 'external.txt'), 'utf8'), 'desktop');
        rmSync(liveDist, {recursive: true});
        rmSync(distManifest);
        console.log('PASS MCP-R27: previously built ' + key + ' upgraded with its saved registry.');
    }
    renameSync(path.join(root, 'user-site'), liveDist);
    renameSync(path.join(root, 'user-manifest'), distManifest);

    const java = env.JAVA_HOME ? path.join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
    const jsonFlag = value => JSON.stringify({typeser: {mcp: {enabled: value}}});
    const cases = [
        [{TYPESER_MCP_ENABLED: 'false', SPRING_APPLICATION_JSON: jsonFlag(false)}, false],
        [{TYPESER_MCP_ENABLED: 'false', SPRING_APPLICATION_JSON: jsonFlag(true)}, 'conflict'],
        [{TYPESER_MCP_ENABLED: 'false', 'spring.application.json': jsonFlag(true)}, 'conflict'],
        [{TYPESER_MCP_ENABLED: 'false', JAVA_TOOL_OPTIONS: '-Dtypeser.mcp.enabled=true'}, 'conflict'],
        [{SPRING_APPLICATION_JSON: jsonFlag(false)}, 'conflict'],
        [{SPRING_CONFIG_NAME: 'warehouse'}, 'conflict'],
        [{SPRING_CONFIG_NAME: 'matching'}, true],
        [{}, 'conflict'],
    ];
    put('warehouse.properties', 'typeser.mcp.enabled=false\n');
    put('matching.properties', 'typeser.mcp.enabled=true\n');
    const {typeserHost} = json(path.join(platform, 'package.json'));
    const hostJar = path.join(root, 'node_modules/@typeser/java-host/typeser-host.jar');
    const workspaceRoot = path.join(root, workspace);
    const localHost = workspace + '/node_modules/@typeser/java-host';
    put(workspace + '/typeser-apps.json', JSON.stringify({environments: registry.environments}));
    assert.equal(existsSync(path.join(root, localHost)), false);
    // This override requires Spring resolution through the same hoisted host the launcher will use.
    const springSettings = {SPRING_APPLICATION_JSON: jsonFlag(false)};
    const hostDryRun = [cli, 'host', 'dev', '--dry-run'];
    const hoisted = JSON.parse(run(process.execPath, hostDryRun, springSettings, 0, workspaceRoot));
    assert.equal(hoisted.jar, hostJar);
    assert.equal(hoisted.mcpEnabled, false);
    put(localHost + '/package.json', JSON.stringify({name: '@typeser/java-host', version: '0.0.0'}));
    put(localHost + '/typeser-host.jar', emptyJar);
    assert.ok(run(process.execPath, hostDryRun, springSettings, 1, workspaceRoot)
        .includes('npm install --save-exact @typeser/java-host@' + typeserHost));
    console.log('PASS PUB209-05d: workspace launcher and Spring MCP resolver use the hoisted host and reject a wrong local version.');

    const classpathSetting = 'typeser.mcp.enabled=false\n';
    const {binaryHostArgs, sourceHostArgs} = await import(pathToFileURL(path.join(platform, 'src/tooling/application/java-launch.mjs')));
    for (const mode of ['binary', 'source']) {
        let launch;
        if (mode === 'source') {
            run(process.execPath, [npm, 'uninstall', '--offline', '--no-audit', '--no-fund', '@typeser/java-host']);
            assert.equal(existsSync(hostJar), false);
            assert.equal(existsSync(path.join(platform, 'dist/typeser-host.jar')), false);
            setHost(mode);
            const maven = path.join(platform, 'src/maven');
            const pom = readFileSync(path.join(maven, 'source-pom.xml'), 'utf8').replaceAll('HOST_VERSION', typeserHost);
            assert.ok(pom.includes('<directory>src/main/resources</directory>'));
            put('java/pom.xml', pom.replace('<directory>src/main/resources</directory>', '<directory>src/main/config</directory>'));
            put('java/src/main/config/application-dev.properties', classpathSetting);
            for (const name of ['mvnw', 'mvnw.cmd']) copyFileSync(path.join(maven, 'wrapper', name), path.join(root, 'java', name));
            chmodSync(path.join(root, 'java/mvnw'), 0o755);
            put('java/.mvn/wrapper/maven-wrapper.properties', readFileSync(path.join(maven, 'wrapper/maven-wrapper.properties')));
            const manifest = json(path.join(root, 'package.json'));
            delete manifest.typeser.javaModules;
            put('package.json', JSON.stringify(manifest));
            const explicit = {TYPESER_MCP_ENABLED: 'false', JAVA_TOOL_OPTIONS: '-Dfile.encoding=UTF-8 -Dspring.output.ansi.enabled=never'};
            assert.equal(JSON.parse(run(process.execPath, [cli, 'host', 'dev', '--dry-run'], explicit)).mcpEnabled, false);
            assert.equal(existsSync(path.join(root, '.local/java-host')), false);
            // First dry-run must prepare a cold source classpath by itself.
            assert.match(run(process.execPath, [cli, 'host', 'dev', '--dry-run'], {}, 1), /Conflicting MCP setting/);
            assert.match(run(process.execPath, build, {}, 1), /Conflicting MCP setting/);
            setHost(mode);
            launch = await sourceHostArgs(root, platform, typeserHost, [path.join(root, moduleName)]);
        } else {
            put('module-config/application-dev.properties', classpathSetting);
            const jar = env.JAVA_HOME ? path.join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar') : 'jar';
            run(jar, ['--create', '--file', path.join(root, moduleName), '-C', path.join(root, 'module-config'), '.']);
            launch = binaryHostArgs(hostJar, [path.join(root, moduleName)]);
        }
        for (const [settings, expected] of cases) {
            const status = expected === 'conflict' ? 1 : 0;
            const answer = run(java, ['-Dtypeser.mcp.resolve=true', '-Dtypeser.project-root=' + root, '-Dspring.profiles.active=dev',
                '-Dorg.springframework.boot.logging.LoggingSystem=none', ...launch], settings, status);
            const line = answer.split(/\r?\n/).find(row => row.startsWith('TYPESER_MCP_RESOLVE:'));
            assert.ok(line, 'Expected finite Spring resolver output');
            const resolved = JSON.parse(line.slice('TYPESER_MCP_RESOLVE:'.length));
            const dryRun = run(process.execPath, [cli, 'host', 'dev', '--dry-run'], settings, status);
            const built = run(process.execPath, build, settings, status);
            if (status) {
                for (const diagnostic of [resolved.error, dryRun, built]) assert.match(diagnostic, /Conflicting MCP setting/);
            } else {
                assert.equal(resolved.mcpEnabled, expected);
                assert.equal(JSON.parse(dryRun).mcpEnabled, expected);
            }
        }
        console.log('PASS MCP-R29/R30: ' + mode + ' host, CLI dry-run and build agree in all ' + cases.length + ' configurations.');
        if (mode === 'binary') put(moduleName, emptyJar);
    }
} finally {
    assert.equal(path.dirname(realpathSync.native(root)), base);
    rmSync(root, {recursive: true, force: true});
}
