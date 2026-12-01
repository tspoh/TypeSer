import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Release packaging and a linked developer's Java rebuild use the same Maven lifecycle.
function buildHost() {
    const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
    const {typeserHost: version} = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (typeof version !== 'string' || !/^[0-9][0-9A-Za-z.+-]*$/.test(version)) throw new Error('Invalid package version');
    const pom = readFileSync(path.join(root, 'pom.xml'), 'utf8').replace(/<parent>[\s\S]*?<\/parent>/, '');
    if (pom.match(/<version>([^<]+)<\/version>/)?.[1] !== version) throw new Error('Project POM version must match typeserHost');
    const dist = path.resolve(process.argv[2] ?? path.join(root, 'dist'));
    for (const full of [path.join(root, '.local'), path.join(root, '.local/npm-build'), dist]) {
        if (!existsSync(full)) mkdirSync(full, {recursive: true});
        if (realpathSync(full) !== full) throw new Error('Expected a physical build directory: ' + full);
    }
    const work = mkdtempSync(path.join(root, '.local/npm-build/host-'));
    const temporary = path.join(dist, 'host-' + randomUUID() + '.tmp');
    try {
        const relative = path.relative(root, work).split(path.sep).join('/');
        const args = ['-B', '-DskipTests', '-Dbuild.typeser.directory=' + relative, '-Dtypeser.package.version=' + version, 'package'];
        const windows = process.platform === 'win32';
        const result = spawnSync(windows ? 'cmd.exe' : 'mvn', windows ? ['/d', '/s', '/c', 'mvn.cmd ' + args.join(' ')] : args,
            {cwd: root, stdio: 'inherit', windowsHide: true});
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error('Maven did not produce the TypeSer host');
        const jars = readdirSync(work, {withFileTypes: true}).filter(file => file.isFile() && file.name.endsWith('.jar'));
        if (jars.length !== 1) throw new Error('Expected one executable TypeSer JAR from Maven');
        const archive = path.join(work, jars[0].name);
        const probe = spawnSync('jar', ['xf', archive, 'BOOT-INF/classes/p/App.class'], {cwd: work, windowsHide: true});
        if (probe.error) throw probe.error;
        if (probe.status !== 0 || readFileSync(path.join(work, 'BOOT-INF/classes/p/App.class')).readUInt16BE(6) !== 65)
            throw new Error('Expected Java 21 bytecode in the packaged host');
        copyFileSync(archive, temporary);
        renameSync(temporary, path.join(dist, 'typeser-host.jar'));
    } finally {
        rmSync(temporary, {force: true});
        rmSync(work, {recursive: true, force: true});
    }
}

buildHost();
