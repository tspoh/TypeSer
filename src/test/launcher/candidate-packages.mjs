import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {arch, platform, release} from 'node:os';
import path from 'node:path';
import {archiveHash, inspectArchive, inspectHost, inspectTemplateArchive, physicalPath} from '../../../packages/create-typeser/lib/project.mjs';
import {configurationFixture} from './configuration-fixture.mjs';

function tar(file, ...args) {
    return execFileSync('tar', [args[0], file, ...args.slice(1)], {encoding: 'utf8', windowsHide: true, stdio: 'pipe'});
}

function probe(program, ...args) {
    try {
        return execFileSync(program, args, {encoding: 'utf8', windowsHide: true, stdio: 'pipe'}).trim().split(/\r?\n/)[0];
    } catch { return 'unavailable'; }
}

function gitSource(cwd) {
    const git = (...args) => execFileSync('git', ['-C', cwd, ...args], {windowsHide: true, encoding: 'utf8'}).trim();
    return {head: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain', '--untracked-files=normal', '--', '.'))};
}

function input(file, source) {
    const archive = physicalPath(file);
    const manifest = JSON.parse(tar(archive, '-xOf', 'package/package.json'));
    const sha512 = archiveHash(archive);
    const integrity = 'sha512-' + Buffer.from(sha512, 'hex').toString('base64');
    const {name, version} = manifest;
    return {file: archive, manifest, integrity, record: {name, version, sha512, archive, source}};
}

function files(pkg, required) {
    const members = new Set(tar(pkg.file, '-tf').split(/\r?\n/));
    for (const entry of required) assert.ok(members.has('package/' + entry), pkg.record.name + ' is missing ' + entry);
}

export function candidateSet(root, work, argv, options, report) {
    const npm = process.env.npm_execpath;
    assert.ok(npm && (argv.length === 3 || argv.length === 4), 'Use npm run check:candidate -- [--database] <initializer.tgz> <platform.tgz> <host.tgz> [configuration.tgz]');
    const git = gitSource(root);
    report.environment = {os: [platform(), release(), arch()].join(' '), node: process.version,
        npm: probe(process.execPath, npm, '--version'), java: probe('java', '--version'), postgresql: probe('psql', '--version'), ...git};
    const source = options['built-here'] ? git : 'supplied archive (build revision not asserted)';
    const [initializer, platformPkg, host, external] = argv.map((arg, i) => input(arg, i !== 3 ? source :
        options['configuration-source'] ? gitSource(physicalPath(options['configuration-source'])) : 'supplied configuration'));
    report.inputs = [initializer, platformPkg, host, external].filter(Boolean).map(item => item.record);
    report.build = !options['built-here'] ? 'supplied' : report.inputs.some(item => item.source.dirty) ? 'working tree' :
        report.inputs.every(item => item.source.head) ? 'clean checkout' : 'unverified source';
    const archive = inspectArchive(platformPkg.file);
    assert.equal(initializer.manifest.name, 'create-typeser');
    assert.equal(initializer.manifest.version, archive.version, 'Initializer and platform versions differ');
    assert.ok(archive.typeserHost, 'Missing platform typeserHost');
    inspectHost(host.file, archive.typeserHost);
    files(initializer, ['bin/create-typeser.mjs', 'lib/plan.mjs', 'lib/project.mjs', 'lib/prepare-database.mjs', 'lib/questions.mjs', 'lib/tools.mjs']);
    files(platformPkg, ['bin/typeser.mjs', 'dist/configuration-packages.mjs', 'src/maven/application-pom.xml', 'src/tooling/application/host.mjs',
        'solutions.demo/empty_template/md.tsx', 'solutions.demo/demo_typeser/md.tsx', 'common-resources/typeser-demo-apps.json']);
    const local = path.join(work, 'archives');
    mkdirSync(local);
    const platformFile = path.join(local, 'typeser-' + archive.version + '.tgz');
    copyFileSync(platformPkg.file, platformFile);
    copyFileSync(host.file, path.join(local, 'typeser-java-host-' + archive.typeserHost + '.tgz'));
    let previous;
    if (options['previous-platform']) {
        const file = path.join(local, 'previous.tgz');
        const supplied = input(options['previous-platform'], 'previous platform for repeat checks');
        copyFileSync(supplied.file, file);
        assert.notEqual(inspectArchive(file).version, archive.version, 'Expected a different previous platform version');
        previous = {...supplied, file};
        report.inputs.push(supplied.record);
    }
    execFileSync('tar', ['-xzf', platformFile, '-C', local, 'package/solutions.demo/empty_template', 'package/LICENSE'], {windowsHide: true});
    const blank = path.join(local, 'package/solutions.demo/empty_template');
    const fixture = (schema, opts) => {
        const pkg = configurationFixture(work, blank, archive.defaults, archive.version, schema, opts);
        const result = input(pkg.file, 'fixture from ' + platformPkg.record.sha512);
        report.inputs.push(result.record);
        return result;
    };
    const example = fixture('orders', {extra: true});
    const second = fixture('catalogs', {legacy: true, change: manifest => { manifest.peerDependencies.typeser = '>=2 <4'; }});
    const config = external ?? example;
    for (const item of new Set([example, second, config])) {
        item.info = inspectTemplateArchive(item.file, archive.version);
        if (item === config) assert.ok(item.info.typeserTemplate?.cleanInitializer,
            item.record.name + ' does not declare a clean initializer for --clean. Use --with for read-only packages.');
        item.spec = item.record.name + '@' + item.record.version;
    }
    return {initializer, platformPkg, platformFile, host, config, second, example, external, previous};
}

// Only the test scopes use this loopback registry. Normal dependencies use the caller's npm registry.
export async function serveCandidates(work, candidates) {
    const packages = new Map(candidates.map(item => [item.manifest.name, item]));
    const files = candidates.flatMap(item => [item, ...(item.alternatives ?? [])]);
    assert.equal(packages.size, candidates.length, 'Configuration package names must be distinct');
    const scopes = new Set(candidates.map(item => item.manifest.name.split('/')[0]));
    const unscoped = [...scopes].some(value => !value.startsWith('@'));
    const upstream = new URL(process.env.npm_config_registry || 'https://registry.npmjs.org/');
    assert.ok(!upstream.username && !upstream.password, 'Use a registry URL without credentials');
    const hits = new Set();
    const server = createServer((request, response) => {
        const name = decodeURIComponent(new URL(request.url, url).pathname.slice(1));
        const item = packages.get(name);
        if (item) {
            hits.add(name);
            const versions = {};
            for (const pkg of [item, ...(item.alternatives ?? [])]) {
                const dist = {integrity: pkg.integrity, tarball: url + pkg.record.sha512 + '.tgz'};
                versions[pkg.manifest.version] = {...pkg.manifest, dist};
            }
            response.setHeader('Content-Type', 'application/json');
            response.end(JSON.stringify({name, 'dist-tags': item.tags ?? {latest: item.manifest.version}, versions}));
        } else {
            const file = files.find(entry => name === entry.record.sha512 + '.tgz');
            if (file) {
                hits.add(file.manifest.name);
                response.end(readFileSync(file.file));
            }
            else if (unscoped && !['create-typeser', 'typeser', '@typeser/java-host'].includes(name)) {
                const location = new URL(request.url, upstream);
                if (location.origin === upstream.origin) response.writeHead(302, {Location: location.href});
                else response.writeHead(404);
                response.end();
            } else { response.writeHead(404); response.end(); }
        }
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const config = path.join(work, 'candidate.npmrc');
    const routes = [...scopes].filter(s => s.startsWith('@')).map(scope => scope + ':registry=' + url);
    if (unscoped) routes.push('registry=' + url);
    writeFileSync(config, routes.join('\n') + '\n', {flag: 'wx'});
    return {url, config, hits, close() { server.closeAllConnections(); server.close(); }};
}

export function compareCopy(project, pkg, clean) {
    const meta = pkg.info.typeserTemplate;
    const read = file => readFileSync(path.join(project, file));
    const original = file => execFileSync('tar', ['-xOf', pkg.file, 'package/' + file],
        {windowsHide: true, stdio: 'pipe', maxBuffer: 16 * 1024 * 1024});
    const formSource = /^forms\/.+\.tsx?$/;
    const expected = new Set(tar(pkg.file, '-tf').split(/\r?\n/).map(name => name.replace(/^package\//, ''))
        .filter(name => formSource.test(name)));
    const forms = path.join(project, 'forms');
    const actual = new Set((existsSync(forms) ? readdirSync(forms, {recursive: true}) : [])
        .map(file => 'forms/' + file.split(path.sep).join('/')).filter(file => formSource.test(file)));
    for (const file of expected) assert.ok(actual.has(file), 'Missing form source in editable copy: ' + file);
    for (const file of actual) assert.ok(expected.has(file), 'Unexpected form source in editable copy: ' + file);
    for (const file of expected) assert.ok(read(file).equals(original(file)), 'Changed form source in editable copy: ' + file);
    for (const file of ['md.tsx', 'md-forms.tsx', ...(pkg.info.hasLicense ? ['LICENSE'] : [])])
        assert.ok(read(file).equals(original(file)), file + ' changed in editable copy');
    assert.ok(read(meta.initializer).equals(original(clean ? meta.cleanInitializer : meta.initializer)), 'Incorrect initializer');
    return expected.size;
}
