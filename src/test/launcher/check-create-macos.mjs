import assert from 'node:assert/strict';
import {mock, test} from 'node:test';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {physicalPath, registryPlatform} from '../../../packages/create-typeser/lib/project.mjs';

// Run with node --experimental-test-module-mocks --test. Model the macOS filesystem
// so installer regressions are visible on Windows and Linux CI too.
test('macOS uses a real JDK and can resume an old install selection', async () => {
    const system = Object.getOwnPropertyDescriptor(process, 'platform');
    const variables = {PATH: process.env.PATH, JAVA_HOME: process.env.JAVA_HOME};
    const jdk = '/opt/homebrew/opt/openjdk@21/bin';
    const actual = '/Library/Java/JavaVirtualMachines/jdk-25.jdk/Contents/Home/bin';
    const pg = '/opt/homebrew/opt/postgresql@18/bin';
    const programs = new Set(['/usr/bin/javac', '/usr/bin/java']);
    const probes = [];
    const unexpectedWrite = () => assert.fail('Unexpected tool installation or filesystem write');
    try {
        Object.defineProperty(process, 'platform', {...system, value: 'darwin'});
        process.env.PATH = '/usr/bin';
        process.env.JAVA_HOME = '/usr';
        mock.module('node:path', {exports: {default: path.posix}});
        mock.module('node:fs', {exports: {chmodSync: unexpectedWrite, mkdirSync: unexpectedWrite,
            readFileSync: unexpectedWrite, readdirSync: () => [], renameSync: unexpectedWrite,
            writeFileSync: unexpectedWrite, existsSync: file => programs.has(file),
            realpathSync: file => file.startsWith(jdk + '/') ? actual + '/' + path.posix.basename(file) : file}});
        let major = 21;
        mock.module('node:child_process', {exports: {spawnSync: unexpectedWrite,
            execFileSync(file) {
                probes.push(file);
                if (file === 'brew') return '/opt/homebrew';
                if (!programs.has(file)) return '';
                return file.endsWith('/javac') ? 'javac ' + major + '.0.1' :
                    file.endsWith('/java') ? 'openjdk ' + major + '.0.1' : 'program (PostgreSQL) 18.6';
            }}});
        const {detectedBin, selectedBin, resolveTool} = await import('../../../packages/create-typeser/lib/tools.mjs');
        assert.equal(detectedBin('java'), undefined);
        assert.throws(() => selectedBin('java', '/usr'), /Expected a JDK/);
        assert.throws(() => selectedBin('java', 'install'), /Homebrew/);
        await assert.rejects(resolveTool('/project', 'java', 'install'), /rerun/);
        for (const name of ['java', 'javac']) programs.add(jdk + '/' + name);
        for (const name of ['postgres', 'initdb', 'pg_ctl', 'psql']) programs.add(pg + '/' + name);
        for (major of [20, 27]) assert.throws(() => selectedBin('java', jdk), /Expected a JDK/);
        major = 21;
        assert.equal(detectedBin('java'), actual);
        assert.equal(await resolveTool('/project', 'java', 'install'), actual);
        assert.equal(await resolveTool('/project', 'postgresql', 'install'), pg);
        programs.delete(pg + '/postgres');
        assert.equal(selectedBin('postgresql', pg, true), pg);
        assert.throws(() => selectedBin('postgresql', pg), /PostgreSQL 18/);
        assert.ok(!probes.includes('/usr/bin/javac') && !probes.includes('/usr/bin/java'));
    } finally {
        mock.restoreAll();
        Object.defineProperty(process, 'platform', system);
        for (const [key, value] of Object.entries(variables)) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    }
});

test('registry install accepts a system temp directory reached through /var', t => {
    const sandbox = mkdtempSync(path.join(realpathSync(tmpdir()), 'typeser-macos-'));
    t.after(() => rmSync(sandbox, {recursive: true, force: true}));
    const physical = path.join(sandbox, 'private', 'var');
    mkdirSync(path.join(physical, 'folders'), {recursive: true});
    const alias = path.join(sandbox, 'var');
    symlinkSync(physical, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const linkedTemp = path.join(alias, 'folders');
    const pkg = path.join(sandbox, 'package');
    const template = path.join(pkg, 'solutions.demo', 'empty_template');
    mkdirSync(template, {recursive: true});
    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({name: 'typeser', version: '2.1.0',
        bin: {typeser: 'bin/typeser.mjs'}, exports: {'./local-runtime': './runtime.mjs'}}));
    writeFileSync(path.join(template, 'package.json'), JSON.stringify({dependencies: {typeser: '2.1.0'}, devDependencies: {vite: '*'}}));
    const archive = path.join(sandbox, 'typeser-2.1.0.tgz');
    execFileSync('tar', ['-czf', archive, '-C', sandbox, 'package'], {windowsHide: true});
    const npm = path.join(sandbox, 'npm.cjs');
    writeFileSync(npm, [
        "const assert = require('node:assert/strict');",
        "assert.deepEqual(process.argv.slice(2, 7), ['pack','typeser@latest','--ignore-scripts','--json','--pack-destination']);",
        "require('node:fs').copyFileSync(" + JSON.stringify(archive) + ", require('node:path').join(process.argv[7], 'typeser-2.1.0.tgz'));",
        "console.log(JSON.stringify([{filename:'typeser-2.1.0.tgz'}]));",
    ].join('\n'));
    for (const [key, value] of Object.entries({TMPDIR: linkedTemp, TEMP: linkedTemp, TMP: linkedTemp, npm_execpath: npm})) {
        const previous = process.env[key];
        t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
        process.env[key] = value;
    }
    assert.equal(tmpdir(), linkedTemp);
    assert.throws(() => physicalPath(linkedTemp), /without links or junctions/);
    const release = registryPlatform('latest');
    assert.equal(release.version, '2.1.0');
    assert.equal(release.tgz, null);
    assert.deepEqual(readdirSync(linkedTemp), []);
});
