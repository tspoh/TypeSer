import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Build a local release candidate. Publishing the resulting tarball is a separate npm operation.
async function packRelease() {
    const npm = process.env.npm_execpath;
    if (!npm) throw new Error('Run npm run pack:release from the platform checkout');
    const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
    const destination = path.join(root, '.local', 'npm-release');
    for (const dir of [path.dirname(destination), destination]) {
        await mkdir(dir, {recursive: true});
        if (await realpath(dir) !== dir) throw new Error('Expected a physical release directory: ' + dir);
    }

    function pack(cwd, options) {
        const args = [npm, 'pack', '--json', '--ignore-scripts', '--workspaces=false', ...options];
        const result = JSON.parse(execFileSync(process.execPath, args, {cwd, encoding: 'utf8', windowsHide: true}));
        assert.equal(result.length, 1, 'Expected one npm package');
        return result[0];
    }

    const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    if (process.argv[2] === '--host') {
        const stage = await mkdtemp(path.join(destination, '.host-'));
        try {
            const host = {name: '@typeser/java-host', version: manifest.typeserHost, description: 'TypeSer Java application host',
                license: manifest.license, author: manifest.author, repository: manifest.repository, homepage: manifest.homepage,
                files: ['typeser-host.jar', 'NOTICE'], publishConfig: {access: 'public'}};
            await writeFile(path.join(stage, 'package.json'), JSON.stringify(host, null, 2) + '\n');
            await writeFile(path.join(stage, 'README.md'), '# TypeSer Java host\n\nInstall the exact version specified by the platform package in typeserHost. Start with npm exec -- typeser host dev.\n');
            for (const name of ['LICENSE', 'NOTICE']) await copyFile(path.join(root, name), path.join(stage, name));
            execFileSync(process.execPath, [path.join(root, 'scripts/build-package-host.mjs'), stage], {cwd: root, stdio: 'inherit', windowsHide: true});
            const release = pack(stage, ['--pack-destination', stage]);
            assert.equal(release.filename, 'typeser-java-host-' + host.version + '.tgz');
            assert.deepEqual(release.files.map(file => file.path).sort(), ['LICENSE', 'NOTICE', 'README.md', 'package.json', 'typeser-host.jar']);
            await rename(path.join(stage, release.filename), path.join(destination, release.filename));
            console.log(path.join(destination, release.filename) + '\n' + release.integrity);
        } finally {
            if (await realpath(stage) !== stage || path.dirname(stage) !== destination) throw new Error('Invalid host staging directory');
            await rm(stage, {recursive: true, force: true});
        }
        return;
    }
    const checkout = pack(root, ['--dry-run']);
    assert.equal(checkout.name, 'typeser');
    assert.equal(checkout.version, manifest.version);
    const filename = 'typeser-' + checkout.version + '.tgz';
    assert.equal(path.basename(filename), filename);

    const stage = await mkdtemp(path.join(destination, '.stage-'));
    try {
        const dist = path.join(stage, 'dist');
        execFileSync(process.execPath, [path.join(root, 'scripts/build-package-tools.mjs'), dist], {cwd: root, stdio: 'inherit', windowsHide: true});
        const sources = checkout.files.map(file => file.path).filter(name => !name.startsWith('dist/'));
        for (const name of sources) {
            if (name === 'package.json') continue;
            const parts = name.split('/');
            if (path.isAbsolute(name) || name.includes('\\') || parts.some(part =>
                !part || part === '.' || part === '..' || part.startsWith('.') ||
                ['solutions', 'node_modules', 'secrets', 'target'].includes(part.toLowerCase()))) {
                throw new Error('Unexpected release path: ' + name);
            }
            const source = path.join(root, ...parts);
            if (await realpath(source) !== source) throw new Error('Expected a physical release input: ' + name);
            const target = path.join(stage, ...parts);
            await mkdir(path.dirname(target), {recursive: true});
            if (name === 'README.md') {
                const content = await readFile(source, 'utf8');
                const github = 'https://github.com/tspoh/TypeSer';
                const absolute = content
                    .replace(/!\[([^\]]*)\]\((?![a-z]+:|#)([^)]+)\)/gi,
                        (_, label, relative) => '![' + label + '](https://raw.githubusercontent.com/tspoh/TypeSer/main/' + relative + ')')
                    .replace(/\]\((?![a-z]+:|#)([^)]+)\)/gi,
                        (_, relative) => '](' + github + '/blob/main/' + relative + ')');
                await writeFile(target, absolute);
            } else {
                await copyFile(source, target);
            }
        }

        // Installed 2.0.7 registries refer to the original integration site directory.
        // Keep its entry points and public URLs usable without forking the site sources.
        const site = 'solutions.demo/demo_typeser/shared-ui/integration/';
        const legacySite = 'solutions.demo/demo_typeser/integration/';
        const compatibility = [];
        for (const name of sources.filter(name => name.startsWith(site))) {
            const rel = name.slice(site.length);
            const target = legacySite + rel;
            if (!(rel === 'index.html' || rel.startsWith('public/') || ['main.tsx', 'launcher.tsx', 'request-widget.tsx'].includes(rel))) continue;
            assert.ok(!sources.includes(target), 'Legacy site entry already exists: ' + target);
            await mkdir(path.dirname(path.join(stage, target)), {recursive: true});
            if (rel.endsWith('.tsx')) {
                const specifier = '../shared-ui/integration/' + path.posix.basename(rel, '.tsx');
                const forward = rel === 'main.tsx' ? 'import ' : 'export * from ';
                await writeFile(path.join(stage, target), forward + JSON.stringify(specifier) + ';\n', {flag: 'wx'});
            } else {
                await copyFile(path.join(stage, name), path.join(stage, target));
            }
            compatibility.push(target);
        }

        delete manifest.private;
        delete manifest.workspaces;
        delete manifest.scripts;
        delete manifest.devDependencies;
        await writeFile(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
        const release = pack(stage, ['--pack-destination', stage]);
        assert.equal(release.filename, filename);
        for (const file of ['bin/typeser.mjs', 'src/maven/wrapper/mvnw'])
            assert.ok(!execFileSync('tar', ['-xOf', path.join(stage, filename), 'package/' + file]).includes(13), 'Expected LF in ' + file);
        assert.ok(!release.files.some(file => file.path.endsWith('.jar')), 'The platform archive must be JAR-free');
        const outputs = manifest.files.filter(name => name.startsWith('dist/'));
        assert.deepEqual(release.files.map(file => file.path).sort(), [...sources, ...outputs, ...compatibility].sort(),
            'The staged package must contain the selected sources and every declared build artifact');
        await rename(path.join(stage, filename), path.join(destination, filename));
        console.log(path.join(destination, filename) + '\n' + release.integrity);
    } finally {
        if (path.dirname(stage) !== destination || await realpath(stage) !== stage) throw new Error('Invalid release staging directory');
        await rm(stage, {recursive: true, force: true});
    }
}

await packRelease();
