import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {releaseCompose, releaseSettings, verifyRelease} from '../../../scripts/docker-release.mjs';

function candidate() {
    return {
        platform: {name: 'typeser', version: '2.0.10', typeserHost: '2.0.3'},
        initializer: {name: 'create-typeser', version: '2.0.10'},
        namespace: 'typeser', tag: 'v2.0.10',
    };
}

test('a clone uses the same local sites as the standalone Compose file', () => {
    const config = file => JSON.parse(execFileSync('docker', ['compose', '-f', file, 'config', '--format', 'json'],
        {encoding: 'utf8', windowsHide: true}));
    const base = config('docker/dev/compose.yaml');
    const checkout = config('compose.yaml');
    assert.equal(checkout.name, base.name);
    assert.deepEqual(checkout.volumes, base.volumes);
    const {dev} = checkout.services;
    assert.equal(dev.build.context, resolve('docker/dev'));
    assert.equal(dev.command, base.services.dev.command);
    assert.deepEqual(dev.volumes, base.services.dev.volumes);
    assert.deepEqual(dev.healthcheck, base.services.dev.healthcheck);
    assert.deepEqual(dev.environment, base.services.dev.environment);
    assert.deepEqual(dev.ports, base.services.dev.ports);
    const hub = JSON.parse(readFileSync('docker/hub.json', 'utf8'));
    if (hub.verified) {
        assert.equal(dev.image, 'docker.io/' + hub.namespace + '/typeser:latest');
        assert.notEqual(dev.pull_policy, 'build');
    } else {
        assert.equal(dev.pull_policy, 'build');
        assert.equal(dev.image, undefined);
    }
});

test('both Compose entry points and the release forward a single demo package', () => {
    const source = readFileSync('docker/dev/compose.yaml', 'utf8');
    const release = releaseCompose(source, {namespace: 'typeser', version: '2.0.10'});
    for (const spec of ['', '@example/orders@latest']) {
        for (const file of ['compose.yaml', 'docker/dev/compose.yaml', '-']) {
            const config = JSON.parse(execFileSync('docker', ['compose', '-f', file, 'config', '--format', 'json'], {
                input: file === '-' ? release : undefined, encoding: 'utf8', windowsHide: true,
                env: {...process.env, TYPESER_DEMO_PACKAGE: spec},
            }));
            assert.equal(config.services.dev.environment.TYPESER_DEMO_PACKAGE, spec);
        }
    }
});

test('Docker releases require matching stable versions and a single namespace', () => {
    const {platform, initializer, namespace, tag} = candidate();
    assert.deepEqual(releaseSettings(platform, initializer, namespace, tag),
        {version: platform.version, host: platform.typeserHost, namespace});
    assert.throws(() => releaseSettings(platform, initializer, namespace, 'v2.0.9'));
    assert.throws(() => releaseSettings(platform, {...initializer, version: '2.0.9'}, namespace, tag));
    assert.throws(() => releaseSettings({...platform, version: '2.0.10-rc.1'},
        {...initializer, version: '2.0.10-rc.1'}, namespace, tag + '-rc.1'));
    assert.throws(() => releaseSettings({...platform, typeserHost: 'latest'}, initializer, namespace, tag));
    for (const invalid of ['attacker.com/x', 'test\nVERSION=evil', '', undefined])
        assert.throws(() => releaseSettings(platform, initializer, invalid, tag));
});

test('an outdated release, missing npm package or stale latest tag prevents Docker publication', async () => {
    const {platform, initializer, namespace, tag} = candidate();
    const settings = releaseSettings(platform, initializer, namespace, tag);
    const answers = new Map([
        ['https://api.github.com/repos/tspoh/TypeSer/releases/latest', {draft: false, prerelease: false, tag_name: tag}],
        ['https://api.github.com/repos/tspoh/TypeSer/commits/main', {sha: 'published'}],
        ['https://registry.npmjs.org/typeser/latest', platform],
        ['https://registry.npmjs.org/create-typeser/latest', initializer],
        ['https://registry.npmjs.org/@typeser%2fjava-host/2.0.3', {name: '@typeser/java-host', version: '2.0.3'}],
    ]);
    const check = () => verifyRelease(settings, 'published', 'test', async (url, {headers}) => {
        assert.equal(headers.Authorization, url.startsWith('https://api.github.com/') ? 'Bearer test' : undefined);
        assert.ok(answers.has(url), url);
        const value = answers.get(url);
        return value ? Response.json(value) : new Response('', {status: 404});
    });
    await check();
    for (const [url, answer] of answers) {
        answers.set(url, null);
        await assert.rejects(check(), /HTTP 404/);
        answers.set(url, {...answer, version: '2.0.9', sha: 'older', tag_name: 'v2.0.11'});
        await assert.rejects(check(), /latest/);
        answers.set(url, answer);
    }
    const release = answers.get('https://api.github.com/repos/tspoh/TypeSer/releases/latest');
    for (const field of ['draft', 'prerelease']) {
        release[field] = true;
        await assert.rejects(check(), /latest/);
        release[field] = false;
    }
    platform.typeserHost = '2.0.2';
    await assert.rejects(check(), /Java host/);
});

test('the published Compose file replaces only the build and pins the image index', () => {
    const source = readFileSync('docker/dev/compose.yaml', 'utf8');
    const {platform, initializer, namespace, tag} = candidate();
    const settings = releaseSettings(platform, initializer, namespace, tag);
    const digest = 'sha256:' + 'f'.repeat(64);
    const parse = input => JSON.parse(execFileSync('docker', ['compose', '-f', '-',
        'config', '--format', 'json'], {input, encoding: 'utf8', windowsHide: true}));
    const expected = parse(source);
    assert.equal(expected.name, 'typeser-dev');
    assert.equal(expected.volumes.workspace.name, 'typeser-dev_workspace');
    const {dev} = expected.services;
    assert.ok(dev.build);
    delete dev.build;
    assert.equal(dev.ports.length, 18);
    assert.ok(dev.ports.every(port => port.host_ip === '127.0.0.1' && Number(port.published) === port.target));
    assert.deepEqual(dev.ports.map(port => port.target).sort(), [19500,19501,19510,19511,19520,19521,19550,19551,
        19560,19561,19570,19571,19580,19581,19590,19591,19600,19601]);
    assert.equal(dev.volumes[0].source, 'workspace');
    assert.equal(dev.init, true);
    assert.ok(dev.healthcheck.test.includes('node'));
    dev.image = 'docker.io/typeser/typeser:2.0.10';
    assert.deepEqual(parse(releaseCompose(source, settings)), expected);
    dev.image = 'docker.io/typeser/typeser@' + digest;
    assert.deepEqual(parse(releaseCompose(source, settings, digest)), expected);
    assert.throws(() => releaseCompose(source, settings, 'latest'));
    assert.throws(() => releaseCompose('', settings));
});
