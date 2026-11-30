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

    const checkout = pack(root, ['--dry-run']);
    const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    assert.equal(checkout.name, 'typeser');
    assert.equal(checkout.version, manifest.version);
    const filename = 'typeser-' + checkout.version + '.tgz';
    assert.equal(path.basename(filename), filename);

    const stage = await mkdtemp(path.join(destination, '.stage-'));
    try {
        // A running host or an IDE can hold the checkout JAR open on Windows.
        const dist = path.join(stage, 'dist');
        for (const script of ['build-package-host.mjs', 'build-package-tools.mjs']) {
            execFileSync(process.execPath, [path.join(root, 'scripts', script), dist], {cwd: root, stdio: 'inherit', windowsHide: true});
        }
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
            } else await copyFile(source, target);
        }

        delete manifest.private;
        delete manifest.workspaces;
        delete manifest.scripts;
        delete manifest.devDependencies;
        await writeFile(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
        const release = pack(stage, ['--pack-destination', stage]);
        assert.equal(release.filename, filename);
        const outputs = manifest.files.filter(name => name.startsWith('dist/'));
        assert.deepEqual(release.files.map(file => file.path).sort(), [...sources, ...outputs].sort(),
            'The staged package must contain the selected sources and every declared build artifact');
        await rename(path.join(stage, filename), path.join(destination, filename));
        console.log(path.join(destination, filename) + '\n' + release.integrity);
    } finally {
        if (path.dirname(stage) !== destination || await realpath(stage) !== stage) throw new Error('Invalid release staging directory');
        await rm(stage, {recursive: true, force: true});
    }
}

await packRelease();
