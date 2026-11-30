import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readLocalDevSettings, localDeployToken} from '../../tooling/local-settings.ts';

function check() {
    const base = fileURLToPath(new URL('../../../.local/tmp/', import.meta.url));
    mkdirSync(base, {recursive: true});
    const root = mkdtempSync(path.join(base, 'local-settings-check-'));
    mkdirSync(path.join(root, 'secrets'));
    const file = path.join(root, 'secrets/dev-secrets.json');
    const fixture = {TYPESER_DATABASE_URL: 'jdbc:postgresql://fixture.invalid/test?x=1&y=2',
        TYPESER_DATABASE_USER: 'fixture', TYPESER_DATABASE_PASSWORD: '  pa\\ss"word=#! Ж  ', TYPESER_DEPLOY_TOKEN: 'fixture-token'};
    let checks = 0;
    function rejects(value) {
        writeFileSync(file, JSON.stringify(value));
        assert.throws(() => readLocalDevSettings(root), /Create a valid physical/);
        checks++;
    }
    assert.throws(() => readLocalDevSettings(root), /Create a valid physical/);
    checks++;
    writeFileSync(file, JSON.stringify(fixture));
    assert.deepEqual(readLocalDevSettings(root), fixture);
    checks++;
    for (const value of [null, [], {}, 'private-text']) rejects(value);
    for (const key of Object.keys(fixture)) {
        for (const value of ['', '  ', '<replace-me>', 12, false]) rejects({...fixture, [key]: value});
        const missing = {...fixture};
        delete missing[key];
        rejects(missing);
    }
    rejects({...fixture, unknown: 'private-text'});
    writeFileSync(file, '{"TYPESER_DATABASE_PASSWORD": secret-that-must-not-appear}');
    assert.throws(() => readLocalDevSettings(root), error => !error.toString().includes('secret-that-must-not-appear') && !error.cause);
    checks++;
    writeFileSync(file, JSON.stringify(fixture) + ' {}');
    assert.throws(() => readLocalDevSettings(root), /Create a valid physical/);
    checks++;
    const previous = process.env.TYPESER_DEPLOY_TOKEN;
    try {
        process.env.TYPESER_DEPLOY_TOKEN = 'existing-nondev-token';
        for (const environment of ['prod', 'qa']) {
            assert.equal(localDeployToken(environment), 'existing-nondev-token');
            checks++;
        }
        delete process.env.TYPESER_DEPLOY_TOKEN;
        assert.throws(() => localDeployToken('prod'), /Set TYPESER_DEPLOY_TOKEN/);
        checks++;
    } finally {
        if (previous === undefined) delete process.env.TYPESER_DEPLOY_TOKEN;
        else process.env.TYPESER_DEPLOY_TOKEN = previous;
    }
    console.log(`Local dev settings: ${checks} checks PASS (fixture files only; no network or database)`);
}

check();
