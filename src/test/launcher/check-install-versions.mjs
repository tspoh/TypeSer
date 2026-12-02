import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chooseArtifact, compare, trustedFetch, validateArtifact, verifiedArtifact} from '../../../packages/create-typeser/lib/install-versions.mjs';
import {verifyArchive} from '../../../packages/create-typeser/lib/windows-install.mjs';

const checksum = 'a'.repeat(64);
const pg = {format: 1, version: '18.7-2', url: 'https://get.enterprisedb.com/postgresql/postgresql-18.7-2-windows-x64-binaries.zip', sha256: checksum};
const jdk = [{release_type: 'ga', vendor: 'eclipse', version_data: {openjdk_version: '26.0.2+9'}, binaries: [{
    architecture: 'x64', os: 'windows', image_type: 'jdk', jvm_impl: 'hotspot',
    package: {link: 'https://github.com/adoptium/example.zip', checksum},
}]}];
const json = data => async () => Response.json(data);
const noPrompt = {ask() { assert.fail('Unexpected channel prompt'); }};

test('each install choice shows exact builds and persists independently', async () => {
    const toolArtifacts = {};
    for (const [tool, metadata, current, next, channel] of [
        ['java', jdk, '26.0.1+8', '26.0.2+9', 'verified'], ['postgresql', pg, '18.6-5', '18.7-2', 'latest'],
    ]) {
        const ui = {ask(label, fallback, {check}) {
            assert.ok(label.includes(tool) && label.includes(current) && label.includes(next));
            assert.equal(fallback, 'verified');
            assert.throws(() => check('preview'));
            return check(channel);
        }};
        toolArtifacts[tool] = await chooseArtifact(ui, tool, 'win32', 'x64', json(metadata));
        assert.equal(toolArtifacts[tool].channel, channel);
    }
    const work = mkdtempSync(path.join(tmpdir(), 'typeser-plan-'));
    try {
        const state = path.join(work, 'create-typeser.json');
        writeFileSync(state, JSON.stringify({toolArtifacts}));
        const saved = JSON.parse(readFileSync(state)).toolArtifacts;
        assert.deepEqual(validateArtifact('postgresql', saved.postgresql, 'win32', 'x64'), {version: pg.version, url: pg.url, sha256: pg.sha256, channel: 'latest'});
        assert.deepEqual(validateArtifact('java', saved.java, 'win32', 'x64'), verifiedArtifact('java', 'win32', 'x64'));
        await assert.rejects(verifyArchive(state, checksum), /SHA-256 mismatch/);
    } finally { rmSync(work, {recursive: true}); }
});

test('failed discovery, invalid metadata and unavailable updates retain the checked pin', async () => {
    for (const request of [async () => { throw new Error('offline'); }, async () => { throw new DOMException('timeout', 'TimeoutError'); },
        json({...pg, sha256: 'bad'}), json({...pg, version: '19.0-1'}), json({...pg, url: 'https://example.org/archive.zip'})]) {
        assert.deepEqual(await chooseArtifact(noPrompt, 'postgresql', 'win32', 'x64', request), verifiedArtifact('postgresql', 'win32', 'x64'));
    }
    const newerMajor = structuredClone(jdk);
    newerMajor[0].version_data.openjdk_version = '27.0.1+1';
    assert.deepEqual(await chooseArtifact(noPrompt, 'java', 'win32', 'x64', json(newerMajor)), verifiedArtifact('java', 'win32', 'x64'));
});

test('redirect target is checked before a second request', async () => {
    let calls = 0;
    await assert.rejects(trustedFetch(pg.url, ['get.enterprisedb.com'], undefined, async () => {
        calls++;
        return new Response(null, {status: 302, headers: {location: 'https://example.org/archive.zip'}});
    }), /origin/);
    assert.equal(calls, 1);
});

test('Linux selects a stable artifact for the requested architecture and stores the exact build', async () => {
    const file = {version: '18.7', attrs: {subdir: 'linux-aarch64', build: 'abc_1', build_number: 1},
        labels: ['main'], basename: 'linux-aarch64/postgresql-18.7-abc_1.conda', sha256: checksum};
    const result = await chooseArtifact({ask: () => 'latest'}, 'postgresql', 'linux', 'arm64',
        json({files: [file, {...file, version: '19.0'}, {...file, labels: ['dev']}]}));
    assert.equal(result.spec, 'postgresql=18.7=abc_1');
    assert.equal(result.sha256, checksum);
});

test('version comparison orders multi-segment JDK and PostgreSQL patches numerically', () => {
    assert.ok(compare('26.0.2.1+1', '26.0.2+9') > 0);
    assert.ok(compare('26.0.2+10', '26.0.2+9') > 0);
    assert.ok(compare('26.0.10+1', '26.0.2+9') > 0);
    assert.ok(compare('26.0.2.1', '26.0.2') > 0);
    assert.ok(compare('18.6-10', '18.6-5') > 0);
    assert.ok(compare('18.7-2', '18.6-5') > 0);
    assert.equal(compare('18.6-5', '18.6-5'), 0);
});
