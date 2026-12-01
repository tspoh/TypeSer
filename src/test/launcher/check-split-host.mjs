import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {verifiedArtifact} from '../../../packages/create-typeser/lib/install-versions.mjs';
import {inspectArchive, scaffold} from '../../../packages/create-typeser/lib/project.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const {version} = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const archive = path.join(root, '.local/npm-release/typeser-' + version + '.tgz');
const temp = realpathSync(tmpdir());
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
        scaffold(app, inspectArchive(archive), {format: 1, toolArtifacts, name: 'smoke', schema: 'smoke', javaHost: mode, base: 32000,
            mode: 'existing', host: '127.0.0.1', port: 5432, database: 'smoke', user: 'smoke'}, 'fixture');
        assert.deepEqual(JSON.parse(readFileSync(path.join(app, '.local/create-typeser.json'))).toolArtifacts, toolArtifacts);
        const platform = path.join(app, 'node_modules/typeser');
        const cli = path.join(platform, 'bin/typeser.mjs');
        const installed = digest(platform);
        const command = process.platform === 'win32' ? process.execPath : path.join(app, 'node_modules/.bin/typeser');
        const args = process.platform === 'win32' ? [cli] : [];
        const dry = JSON.parse(execFileSync(command, [...args, 'host', 'dev', '--dry-run'], {cwd: app, encoding: 'utf8'}));
        assert.equal(dry.mode, mode);
        if (mode === 'binary') {
            assert.ok(existsSync(dry.jar));
            const host = path.dirname(dry.jar);
            const parent = path.join(work, 'node_modules/@typeser');
            mkdirSync(parent, {recursive: true});
            renameSync(host, path.join(parent, 'java-host'));
            const {startHost} = await import(pathToFileURL(path.join(platform, 'src/tooling/application/host.mjs')).href);
            const registry = {environments: {dev: {authoringPort: 0}}, applications: {}};
            await assert.rejects(startHost(app, {}, registry), /npm install --save-exact @typeser\/java-host@/);
            renameSync(path.join(parent, 'java-host'), host);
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
    console.log('PASS: packed binary and source host dry runs, Maven Wrapper extension test, immutable platform.');
} finally {
    assert.equal(path.dirname(realpathSync(work)), temp);
    rmSync(work, {recursive: true, force: true});
}
