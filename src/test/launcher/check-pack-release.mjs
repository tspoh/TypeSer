import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {makeRegistry} from '../../../packages/create-typeser/lib/project.mjs';
import {packConfiguration} from '../../../scripts/pack-configuration.mjs';
import {LauncherPaths} from '../../tooling/launcher-paths.ts';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));

function resolveNpmCli() {
    const candidates = [
        process.env.npm_execpath,
        path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
        path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
    ].filter(Boolean);
    for (const candidate of candidates) {
        if (/\.[cm]?js$/i.test(candidate) && existsSync(candidate)) return candidate;
    }
    throw new Error('Could not locate npm-cli.js');
}

// Parse gzip-compressed tar archives directly in Node so non-ASCII PAX entry names
// are decoded reliably across Windows bsdtar and GNU tar locales.
function readTarEntries(tgzPath) {
    const tar = gunzipSync(readFileSync(tgzPath));
    const entries = new Map();
    let offset = 0;
    let nextPaxPath = null;
    while (offset + 512 <= tar.length) {
        const header = tar.subarray(offset, offset + 512);
        if (header.every(byte => byte === 0)) break;
        const type = String.fromCharCode(header[156]);
        const nameRaw = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
        const prefixRaw = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
        const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
        const size = sizeOctal ? Number.parseInt(sizeOctal, 8) : 0;
        const dataStart = offset + 512;
        const data = tar.subarray(dataStart, dataStart + size);
        offset = dataStart + Math.ceil(size / 512) * 512;
        if (type === 'x') {
            const paxText = data.toString('utf8');
            let pos = 0;
            while (pos < paxText.length) {
                const space = paxText.indexOf(' ', pos);
                if (space === -1) break;
                const recordBytes = Number.parseInt(paxText.slice(pos, space), 10);
                if (!Number.isFinite(recordBytes) || recordBytes <= 0) break;
                const recordBuf = Buffer.from(paxText.slice(pos), 'utf8').subarray(0, recordBytes).toString('utf8');
                const eq = recordBuf.indexOf('=');
                const key = recordBuf.slice(recordBuf.indexOf(' ') + 1, eq);
                const val = recordBuf.slice(eq + 1, -1);
                if (key === 'path') nextPaxPath = val;
                pos += recordBuf.length;
            }
            continue;
        }
        const entryPath = nextPaxPath ?? (prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw);
        nextPaxPath = null;
        if (type === '0' || type === '\0') entries.set(entryPath, Buffer.from(data));
    }
    return entries;
}

test('pack one configuration from a separate registry and keep project settings outside the archive', t => {
    const temp = new LauncherPaths(repoRoot).mkdir('.local/source-checks');
    const work = mkdtempSync(path.join(temp, 'pack-configuration-'));
    t.after(() => {
        assert.equal(path.dirname(realpathSync(work)), temp);
        rmSync(work, {recursive: true, force: true});
    });
    const write = (file, data = '') => {
        const target = path.join(work, file);
        mkdirSync(path.dirname(target), {recursive: true});
        writeFileSync(target, typeof data === 'string' ? data : JSON.stringify(data));
    };
    write('pom.xml');
    write('package.json', {name: 'typeser', version: '2.0.7'});
    const bundled = 'common-resources/typeser-demo-apps.json';
    const defaults = JSON.parse(readFileSync(path.join(repoRoot, bundled), 'utf8'));
    write(bundled, defaults);
    const index = 'solutions/catalog/typeser-apps.json';
    write('common-resources/typeser-apps.json', {include: [index]});
    const source = 'solutions/store';
    const registration = makeRegistry(repoRoot, {base: 23000, schema: 'orders', name: 'Orders', database: 'local_db'});
    registration.environments = defaults.environments;
    Object.assign(registration.schemas.orders, {sourcePath: source, localNumber: 40, primaryApplication: 'orders.web'});
    const apps = registration.applications;
    apps['orders.web'] = apps['orders.app'];
    delete apps['orders.app'];
    apps['orders.assets'] = {...structuredClone(apps['orders.web']), requestMode: 'www', siteId: 3};
    apps['orders.assets'].targets.dev.entryPointId = 23040;
    registration.assets.static = {application: 'orders.assets', access: {dev: 'bundle'}};
    apps['orders.web'].assets.shared = 'static';
    for (const site of ['web', 'dba', 'assets']) {
        const app = apps['orders.' + site];
        app.sourcePath = source + '/' + site;
        app.assets.publicDir = app.sourcePath + '/public';
        write(app.sourcePath + '/index.html');
    }
    write(index, registration);
    const manifest = {name: '@example/shop', version: '1.0.0', private: true, dependencies: {typeser: 'file:../..'},
        description: 'A TypeSer shop with inventory and order tracking', keywords: ['typeser', 'inventory', 'orders'],
        homepage: 'https://example.org/shop', scripts: {dev: 'vite'},
        files: ['md.tsx', 'md-forms.tsx', 'web', 'dba', 'assets']};
    write(source + '/package.json', manifest);
    write(source + '/md.tsx');
    write(source + '/md-forms.tsx');
    write(source + '/web/.local/settings.json');
    write(source + '/notes.txt');
    const pack = () => packConfiguration(work, 'orders', resolveNpmCli());
    const {archive} = pack();
    assert.equal(path.basename(archive), 'example-shop-1.0.0.tgz');
    const entries = readTarEntries(archive);
    const release = JSON.parse(entries.get('package/package.json'));
    assert.equal(release.description, manifest.description);
    assert.deepEqual(release.keywords, manifest.keywords);
    assert.equal(release.homepage, manifest.homepage);
    assert.equal(release.scripts, undefined);
    assert.equal(release.peerDependencies.typeser, '2.0.7');
    assert.equal(release.dependencies.typeser, undefined);
    assert.equal(release.private, undefined);
    assert(!entries.has('package/web/.local/settings.json') && !entries.has('package/notes.txt'));
    const registry = JSON.parse(entries.get('package/typeser-apps.json'));
    assert.deepEqual(Object.keys(registry.schemas), ['orders']);
    assert.equal(registry.environments.dev.database, 'orders');
    assert.equal(registry.schemas.orders.sourcePath, '.');
    assert.equal(registry.schemas.orders.primaryApplication, 'orders.web');
    assert.equal(registry.applications['orders.web'].targets.dev.entryPointId, 18020);
    assert.equal(registry.applications['orders.auth'].sourcePath, 'node_modules/typeser/src/auth');
    assert.equal(registry.applications['orders.assets'].assets.publicDir, 'assets/public');
    assert.deepEqual(registry.assets.static.access, {dev: 'proxy'});
    assert(!existsSync(path.join(work, source, 'typeser-apps.json')));
    assert.deepEqual(JSON.parse(readFileSync(path.join(work, index), 'utf8')), registration);
    apps['orders.web'].sourcePath = 'solutions/other/web';
    write(index, registration);
    assert.throws(pack, /Expected a site path inside/);
});

test('TSR207-M01: pack-release copies tracked, modified and untracked sources and assets byte-for-byte from disk and preserves README line endings', () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-pack-release-'));
    try {
        mkdirSync(path.join(work, 'scripts'), {recursive: true});
        mkdirSync(path.join(work, 'bin'), {recursive: true});
        mkdirSync(path.join(work, 'src/maven/wrapper'), {recursive: true});
        mkdirSync(path.join(work, 'src/java/p/dev'), {recursive: true});
        mkdirSync(path.join(work, 'src/tooling'), {recursive: true});
        mkdirSync(path.join(work, 'solutions.demo/demo_typeser/app/public/assets'), {recursive: true});

        copyFileSync(path.join(repoRoot, 'scripts/release-directory.mjs'), path.join(work, 'scripts/release-directory.mjs'));
        copyFileSync(path.join(repoRoot, 'scripts/pack-release.mjs'), path.join(work, 'scripts/pack-release.mjs'));
        writeFileSync(path.join(work, 'scripts/build-package-tools.mjs'), [
            'import {mkdirSync, writeFileSync} from "node:fs";',
            'import path from "node:path";',
            'const dist = process.argv[2];',
            'mkdirSync(dist, {recursive: true});',
            'writeFileSync(path.join(dist, "package-tools.mjs"), "export const ok = true;\\n");',
        ].join('\n') + '\n');

        writeFileSync(path.join(work, '.gitattributes'), [
            '* text=auto eol=lf',
            '*.mjs text eol=lf',
            '*.java text eol=lf',
            '*.md text eol=lf',
            'src/maven/wrapper/mvnw text eol=lf',
            'src/maven/wrapper/mvnw.cmd text eol=crlf',
            '*.cbor binary',
        ].join('\n') + '\n');

        writeFileSync(path.join(work, 'package.json'), JSON.stringify({
            name: 'typeser',
            version: '2.0.7',
            typeserHost: '2.0.1',
            private: true,
            type: 'module',
            scripts: {'pack:release': 'node scripts/pack-release.mjs'},
            files: [
                'bin/typeser.mjs',
                'dist/package-tools.mjs',
                'src/maven/wrapper/mvnw',
                'src/maven/wrapper/mvnw.cmd',
                'src/java/p/dev/ControllerDevJavaDeployment.java',
                'src/tooling/sample.mjs',
                ...JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).files.filter(p => p.startsWith('solutions.demo/')),
                'README.md',
            ],
        }, null, 2) + '\n');

        // Executable Unix scripts stay LF on disk (enforced by pack-release post-pack guard);
        // text sources with CRLF on disk and LF in the Git index must keep disk CRLF in a local pack.
        const readmeCrlf = '# Fixture\r\n![Logo](docs/logo.png)\r\n[Guide](docs/guide.md)\r\n';
        const javaCrlf = Buffer.from('// Café\r\nclass ControllerDevJavaDeployment {}\r\n', 'utf8');
        const mvnwCmdCrlf = Buffer.from('@echo off\r\necho ok\r\n', 'utf8');
        writeFileSync(path.join(work, 'README.md'), readmeCrlf);
        writeFileSync(path.join(work, 'bin/typeser.mjs'), '#!/usr/bin/env node\nconsole.log("ok");\n');
        writeFileSync(path.join(work, 'src/maven/wrapper/mvnw'), '#!/bin/sh\necho ok\n');
        writeFileSync(path.join(work, 'src/maven/wrapper/mvnw.cmd'), mvnwCmdCrlf);
        writeFileSync(path.join(work, 'src/java/p/dev/ControllerDevJavaDeployment.java'), javaCrlf);
        writeFileSync(path.join(work, 'src/tooling/sample.mjs'), 'export const value = 1;\r\n');

        const report = readFileSync(path.join(repoRoot, 'src/test/skd/fixture-app/reports/skd_ledger_report.skd.json'));
        const demos = ['empty_template', 'demo_typeser'];
        for (const demo of demos) {
            const dir = path.join(work, 'solutions.demo', demo, 'reports');
            mkdirSync(dir, {recursive: true});
            writeFileSync(path.join(dir, 'ledger.skd.json'), report);
            writeFileSync(path.join(dir, 'draft.json'), '{}');
        }
        const cborBytes = Buffer.from([0x82, 0x18, 0xff, 0x61, 0x78]);
        const autoCborSeqBytes = Buffer.from([0x82, 0x18, 0xff, 0x0d, 0x0a, 0x61, 0x78]);
        const smallCborSeqBytes = Buffer.from([0x01, 0x0d, 0x0a, 0x02]);
        const win1252Crlf = Buffer.concat([
            Buffer.from('<meta charset="windows-1252">\r\n<p>Caf', 'ascii'),
            Buffer.from([0xe9]),
            Buffer.from('</p>\r\n', 'ascii'),
        ]);
        const assetsDir = path.join(work, 'solutions.demo/demo_typeser/app/public/assets');
        writeFileSync(path.join(assetsDir, 'example.cbor'), cborBytes);
        writeFileSync(path.join(assetsDir, 'café.cbor'), cborBytes);
        writeFileSync(path.join(assetsDir, 'automatic.cborseq'), autoCborSeqBytes);
        writeFileSync(path.join(assetsDir, 'small.cborseq'), smallCborSeqBytes);
        writeFileSync(path.join(assetsDir, 'notice.html'), win1252Crlf);
        writeFileSync(path.join(assetsDir, 'modified-image.pgm'), Buffer.from('placeholder\n', 'ascii'));

        execFileSync('git', ['init'], {cwd: work, stdio: 'pipe', windowsHide: true});
        execFileSync('git', ['add', '.'], {cwd: work, stdio: 'pipe', windowsHide: true});

        // Confirm that Git stored LF in the index while the working tree still has CRLF on disk.
        const eolCheck = execFileSync('git', [
            'ls-files', '--eol', '--',
            'src/java/p/dev/ControllerDevJavaDeployment.java',
            'src/tooling/sample.mjs',
            'solutions.demo/demo_typeser/app/public/assets/notice.html',
        ], {cwd: work, encoding: 'utf8', windowsHide: true});
        assert.match(eolCheck, /^i\/lf\s+w\/crlf\s+.*ControllerDevJavaDeployment\.java$/m);
        assert.match(eolCheck, /^i\/lf\s+w\/crlf\s+.*sample\.mjs$/m);
        assert.match(eolCheck, /^i\/lf\s+w\/crlf\s+.*notice\.html$/m);

        const indexBefore = readFileSync(path.join(work, '.git/index'));
        const objectsBefore = readdirSync(path.join(work, '.git/objects'), {recursive: true}).sort();

        // TSR207-M01: modified and untracked 128x64 PGM P5 images (8,206 bytes; first NUL and 0x0d 0x0a past byte 8,000)
        // must copy byte-for-byte from disk via copyFile without touching Git state.
        const pgmHeader = Buffer.from('P5\n128 64\n255\n', 'ascii');
        const pgmPixels = Buffer.alloc(128 * 64, 0x41);
        pgmPixels[8180] = 0x00;
        pgmPixels[8185] = 0x0d;
        pgmPixels[8186] = 0x0a;
        const pgmBytes = Buffer.concat([pgmHeader, pgmPixels]);
        assert.equal(pgmBytes.length, 8206);
        writeFileSync(path.join(assetsDir, 'modified-image.pgm'), pgmBytes);
        writeFileSync(path.join(assetsDir, 'untracked-image.pgm'), pgmBytes);
        writeFileSync(path.join(assetsDir, 'untracked-small.cborseq'), smallCborSeqBytes);

        const npmCli = resolveNpmCli();
        execFileSync(process.execPath, [npmCli, 'run', 'pack:release'], {cwd: work, stdio: 'pipe', windowsHide: true, env: {...process.env, TYPESER_RELEASE_SET: ''}});

        const tarball = path.join(work, '.local/npm-release/typeser-2.0.7.tgz');
        assert.ok(existsSync(tarball), 'Expected packed platform archive');
        const entries = readTarEntries(tarball);
        for (const demo of demos) {
            const dir = 'package/solutions.demo/' + demo + '/reports/';
            assert.deepEqual(entries.get(dir + 'ledger.skd.json'), report);
            assert.equal(entries.has(dir + 'draft.json'), false);
        }

        const consumer = path.join(work, '.local/consumer');
        mkdirSync(consumer, {recursive: true});
        writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({private: true}));
        execFileSync(process.execPath, [npmCli, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarball],
            {cwd: consumer, stdio: 'pipe', windowsHide: true});
        for (const demo of demos) {
            const dir = path.join(consumer, 'node_modules/typeser/solutions.demo', demo, 'reports');
            assert.deepEqual(readFileSync(path.join(dir, 'ledger.skd.json')), report);
            assert.equal(existsSync(path.join(dir, 'draft.json')), false);
        }

        const filesToMatchDisk = [
            'bin/typeser.mjs',
            'src/maven/wrapper/mvnw',
            'src/maven/wrapper/mvnw.cmd',
            'src/java/p/dev/ControllerDevJavaDeployment.java',
            'src/tooling/sample.mjs',
            'solutions.demo/demo_typeser/app/public/assets/example.cbor',
            'solutions.demo/demo_typeser/app/public/assets/café.cbor',
            'solutions.demo/demo_typeser/app/public/assets/automatic.cborseq',
            'solutions.demo/demo_typeser/app/public/assets/small.cborseq',
            'solutions.demo/demo_typeser/app/public/assets/notice.html',
            'solutions.demo/demo_typeser/app/public/assets/modified-image.pgm',
            'solutions.demo/demo_typeser/app/public/assets/untracked-image.pgm',
            'solutions.demo/demo_typeser/app/public/assets/untracked-small.cborseq',
        ];
        for (const rel of filesToMatchDisk) {
            const diskBytes = readFileSync(path.join(work, rel));
            assert.deepEqual(entries.get('package/' + rel), diskBytes, `Archive entry ${rel} must match exact bytes on disk`);
        }
        assert.equal(entries.get('package/solutions.demo/demo_typeser/app/public/assets/modified-image.pgm')?.length, 8206);
        assert.equal(entries.get('package/solutions.demo/demo_typeser/app/public/assets/untracked-image.pgm')?.length, 8206);
        assert.equal(entries.get('package/src/java/p/dev/ControllerDevJavaDeployment.java')?.includes(Buffer.from('\r\n')), true,
            'Tracked text file with CRLF on disk and LF in the Git index must preserve CRLF in local pack');
        assert.equal(entries.get('package/solutions.demo/demo_typeser/app/public/assets/notice.html')?.includes(Buffer.from('\r\n')), true,
            'Windows-1252 HTML with CRLF on disk and LF in the Git index must preserve CRLF in local pack');

        assert.deepEqual(
            entries.get('package/README.md'),
            Buffer.from(
                '# Fixture\r\n![Logo](https://raw.githubusercontent.com/tspoh/TypeSer/main/docs/logo.png)\r\n' +
                '[Guide](https://github.com/tspoh/TypeSer/blob/main/docs/guide.md)\r\n',
                'utf8',
            ),
            'README.md link rewriting must preserve original CRLF line endings',
        );
        assert.deepEqual(readFileSync(path.join(work, '.git/index')), indexBefore, 'pack:release must not modify .git/index');
        assert.deepEqual(readdirSync(path.join(work, '.git/objects'), {recursive: true}).sort(), objectsBefore, 'pack:release must not write objects into .git/objects');

        // Clean-checkout LF README.md must keep LF line endings when links are rewritten.
        writeFileSync(path.join(work, 'README.md'), '# Fixture\n![Logo](docs/logo.png)\n[Guide](docs/guide.md)\n');
        execFileSync(process.execPath, [npmCli, 'run', 'pack:release'], {cwd: work, stdio: 'pipe', windowsHide: true, env: {...process.env, TYPESER_RELEASE_SET: ''}});
        const entriesLf = readTarEntries(tarball);
        assert.deepEqual(
            entriesLf.get('package/README.md'),
            Buffer.from(
                '# Fixture\n![Logo](https://raw.githubusercontent.com/tspoh/TypeSer/main/docs/logo.png)\n' +
                '[Guide](https://github.com/tspoh/TypeSer/blob/main/docs/guide.md)\n',
                'utf8',
            ),
            'README.md link rewriting must preserve original LF line endings',
        );
    } finally {
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
    }
});

test('TSR207-P01: pack-create copies initializer sources byte-for-byte from disk and rejects CRLF in bin/create-typeser.mjs', () => {
    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-pack-create-'));
    try {
        mkdirSync(path.join(work, 'scripts/toolchains'), {recursive: true});
        mkdirSync(path.join(work, 'packages/create-typeser/bin'), {recursive: true});
        mkdirSync(path.join(work, 'packages/create-typeser/lib'), {recursive: true});

        copyFileSync(path.join(repoRoot, 'scripts/release-directory.mjs'), path.join(work, 'scripts/release-directory.mjs'));
        copyFileSync(path.join(repoRoot, 'scripts/pack-create.mjs'), path.join(work, 'scripts/pack-create.mjs'));
        writeFileSync(path.join(work, 'package.json'), JSON.stringify({
            name: 'typeser',
            version: '2.0.7',
            private: true,
            type: 'module',
            scripts: {'pack:create': 'node scripts/pack-create.mjs'},
        }, null, 2) + '\n');
        writeFileSync(path.join(work, 'packages/create-typeser/package.json'), JSON.stringify({
            name: 'create-typeser',
            version: '2.0.7',
            private: true,
            type: 'module',
            bin: {'create-typeser': 'bin/create-typeser.mjs'},
        }, null, 2) + '\n');

        writeFileSync(path.join(work, 'LICENSE'), 'Apache-2.0\n');
        writeFileSync(path.join(work, 'NOTICE'), 'TypeSer\n');
        writeFileSync(path.join(work, 'scripts/toolchains/windows-x64.json'), '{"tools":[]}\n');
        writeFileSync(path.join(work, 'scripts/toolchains/checkout.ps1'), 'Write-Output "ok"\n');
        writeFileSync(path.join(work, 'scripts/toolchains/extract-install.ps1'), 'Write-Output "ok"\n');

        const readmeCrlf = Buffer.from('# create-typeser\r\nUsage guide\r\n', 'utf8');
        const toolsCrlf = Buffer.from('export function tools() {\r\n    return true;\r\n}\r\n', 'utf8');
        const sqlCrlf = Buffer.from('SELECT 1;\r\nSELECT 2;\r\n', 'utf8');
        const binLf = Buffer.from('#!/usr/bin/env node\nconsole.log("ok");\n', 'utf8');

        writeFileSync(path.join(work, 'packages/create-typeser/README.md'), readmeCrlf);
        writeFileSync(path.join(work, 'packages/create-typeser/bin/create-typeser.mjs'), binLf);
        writeFileSync(path.join(work, 'packages/create-typeser/lib/tools.mjs'), toolsCrlf);
        writeFileSync(path.join(work, 'packages/create-typeser/lib/provision-server.sql'), sqlCrlf);

        const npmCli = resolveNpmCli();
        execFileSync(process.execPath, [npmCli, 'run', 'pack:create'], {cwd: work, stdio: 'pipe', windowsHide: true, env: {...process.env, TYPESER_RELEASE_SET: ''}});

        const tarball = path.join(work, '.local/npm-release/create-typeser-2.0.7.tgz');
        assert.ok(existsSync(tarball), 'Expected packed initializer archive');
        const validTarBytes = readFileSync(tarball);
        const entries = readTarEntries(tarball);

        for (const [entryPath, diskPath] of [
            ['package/README.md', 'packages/create-typeser/README.md'],
            ['package/LICENSE', 'LICENSE'],
            ['package/NOTICE', 'NOTICE'],
            ['package/bin/create-typeser.mjs', 'packages/create-typeser/bin/create-typeser.mjs'],
            ['package/lib/tools.mjs', 'packages/create-typeser/lib/tools.mjs'],
            ['package/lib/provision-server.sql', 'packages/create-typeser/lib/provision-server.sql'],
            ['package/scripts/toolchains/windows-x64.json', 'scripts/toolchains/windows-x64.json'],
            ['package/scripts/toolchains/checkout.ps1', 'scripts/toolchains/checkout.ps1'],
            ['package/scripts/toolchains/extract-install.ps1', 'scripts/toolchains/extract-install.ps1'],
        ]) {
            assert.deepEqual(entries.get(entryPath), readFileSync(path.join(work, diskPath)), `${entryPath} must match disk bytes`);
        }
        assert.equal(entries.get('package/lib/tools.mjs')?.includes(Buffer.from('\r\n')), true, 'lib/tools.mjs must keep disk CRLF');
        assert.equal(entries.get('package/lib/provision-server.sql')?.includes(Buffer.from('\r\n')), true, 'lib/provision-server.sql must keep disk CRLF');

        // Executable LF guard must still reject CRLF in bin/create-typeser.mjs and preserve the previous archive.
        writeFileSync(path.join(work, 'packages/create-typeser/bin/create-typeser.mjs'), '#!/usr/bin/env node\r\nconsole.log("bad");\r\n');
        assert.throws(
            () => execFileSync(process.execPath, [npmCli, 'run', 'pack:create'], {cwd: work, stdio: 'pipe', windowsHide: true, env: {...process.env, TYPESER_RELEASE_SET: ''}}),
            err => /Expected LF in package\/bin\/create-typeser\.mjs/.test(String(err.stderr ?? err.message)),
            'pack:create must reject CRLF in bin/create-typeser.mjs',
        );
        assert.deepEqual(readFileSync(tarball), validTarBytes, 'Failed pack:create must leave the previous archive untouched');
    } finally {
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
    }
});
