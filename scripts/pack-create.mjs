import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

async function packCreate() {
    const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
    const source = path.join(root, 'packages/create-typeser');
    const out = path.join(root, '.local/npm-release');
    await mkdir(out, {recursive: true});
    const stage = await mkdtemp(path.join(out, '.create-'));
    try {
        const manifest = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
        delete manifest.private;
        await writeFile(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
        await copyFile(path.join(source, 'README.md'), path.join(stage, 'README.md'));
        await copyFile(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
        await copyFile(path.join(root, 'NOTICE'), path.join(stage, 'NOTICE'));
        for (const name of ['bin', 'lib']) {
            const directory = path.join(source, name);
            if (await realpath(directory) !== directory) throw new Error('Expected a physical initializer source directory');
            await mkdir(path.join(stage, name));
            for (const entry of await readdir(directory, {withFileTypes: true})) {
                if (entry.isFile() && (entry.name.endsWith('.mjs') || name === 'lib' && entry.name === 'provision-server.sql'))
                    await writeFile(path.join(stage, name, entry.name), (await readFile(path.join(directory, entry.name), 'utf8')).replaceAll('\r\n', '\n'));
            }
        }
        await mkdir(path.join(stage, 'scripts/toolchains'), {recursive: true});
        for (const name of ['windows-x64.json', 'checkout.ps1', 'extract-install.ps1']) {
            await copyFile(path.join(root, 'scripts/toolchains', name), path.join(stage, 'scripts/toolchains', name));
        }
        const npm = process.env.npm_execpath;
        if (!npm || !path.isAbsolute(npm) || !(await stat(npm)).isFile()) throw new Error('Run npm run pack:create from the platform checkout');
        const report = execFileSync(process.execPath, [npm, 'pack', '--json', '--ignore-scripts'], {cwd: stage, encoding: 'utf8'});
        const [{name, version, filename, files}] = JSON.parse(report);
        for (const input of ['windows-x64.json', 'checkout.ps1', 'extract-install.ps1'])
            if (!files.some(entry => entry.path === 'scripts/toolchains/' + input)) throw new Error('Missing packed installer input: ' + input);
        if (name !== manifest.name || version !== manifest.version || filename !== name + '-' + version + '.tgz')
            throw new Error('Unexpected initializer package identity');
        const bin = 'package/bin/create-typeser.mjs';
        if (execFileSync('tar', ['-xOf', path.join(stage, filename), bin]).includes(13)) throw new Error('Expected LF in ' + bin);
        await rename(path.join(stage, filename), path.join(out, filename));
        console.log(path.join(out, filename));
    } finally {
        if (path.dirname(await realpath(stage)) !== await realpath(out)) throw new Error('Invalid staging directory');
        await rm(stage, {recursive: true, force: true});
    }
}

await packCreate();
