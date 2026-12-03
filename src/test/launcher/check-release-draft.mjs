import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {buildReleaseDraft, extractChangelogSection, syncDraftRelease} from '../../../scripts/prepare-github-release.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));

test('extractChangelogSection reads release notes and previous version from CHANGELOG.md', () => {
    const changelog = readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');
    const v205 = extractChangelogSection(changelog, '2.0.5');
    assert.match(v205.notes, /Windows desktop account/);
    assert.equal(v205.previousVersion, '2.0.4');

    const v204 = extractChangelogSection(changelog, '2.0.4');
    assert.match(v204.notes, /slice_last/);
    assert.equal(v204.previousVersion, '2.0.3');

    const missing = extractChangelogSection(changelog, '9.9.9');
    assert.deepEqual(missing, {notes: null, previousVersion: null});
});

test('buildReleaseDraft formats packages, prerelease flag, and fallback changelog link', () => {
    const current = buildReleaseDraft({root: repoRoot, repository: 'tspoh/TypeSer'});
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    assert.equal(current.tagName, 'v' + manifest.version);
    assert.equal(current.draft, true);
    assert.equal(current.prerelease, manifest.version.includes('-'));
    assert.match(current.body, new RegExp(`typeser@${manifest.version.replaceAll('.', '\\.')}`));
    assert.match(current.body, /@typeser\/java-host@/);

    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-draft-'));
    try {
        writeFileSync(path.join(work, 'package.json'), JSON.stringify({name: 'typeser', version: '2.1.0-rc.1', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(work, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n');
        const rc = buildReleaseDraft({root: work, repository: 'tspoh/TypeSer'});
        assert.equal(rc.tagName, 'v2.1.0-rc.1');
        assert.equal(rc.name, 'TypeSer v2.1.0-rc.1');
        assert.equal(rc.draft, true);
        assert.equal(rc.prerelease, true);
        assert.match(rc.body, /blob\/main\/CHANGELOG\.md/);
        assert.match(rc.body, /npm create typeser@2\.1\.0-rc\.1/);
    } finally {
        assert.equal(path.dirname(realpathSync.native(work)), temp);
        rmSync(work, {recursive: true, force: true});
    }
});

test('syncDraftRelease skips existing tags/releases, creates a draft once, and updates an existing draft', async () => {
    const state = {
        tags: new Set(),
        publishedTags: new Set(),
        releases: [],
        calls: [],
    };
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = raw ? JSON.parse(raw) : null;
        state.calls.push({method: req.method, url: req.url, body});
        const send = (status, data) => {
            res.writeHead(status, {'Content-Type': 'application/json'});
            res.end(JSON.stringify(data));
        };
        if (req.method === 'GET' && req.url.startsWith('/repos/tspoh/TypeSer/git/ref/tags/')) {
            const tag = decodeURIComponent(req.url.slice('/repos/tspoh/TypeSer/git/ref/tags/'.length));
            return state.tags.has(tag) ? send(200, {ref: 'refs/tags/' + tag}) : send(404, {message: 'Not Found'});
        }
        if (req.method === 'GET' && req.url.startsWith('/repos/tspoh/TypeSer/releases/tags/')) {
            const tag = decodeURIComponent(req.url.slice('/repos/tspoh/TypeSer/releases/tags/'.length));
            return state.publishedTags.has(tag) ? send(200, {id: 1, tag_name: tag, draft: false}) : send(404, {message: 'Not Found'});
        }
        if (req.method === 'GET' && req.url === '/repos/tspoh/TypeSer/releases?per_page=100') {
            return send(200, state.releases);
        }
        if (req.method === 'POST' && req.url === '/repos/tspoh/TypeSer/releases') {
            assert.equal(body.draft, true);
            const created = {id: 42, html_url: 'https://github.com/tspoh/TypeSer/releases/tag/' + body.tag_name, ...body};
            state.releases.push(created);
            return send(201, created);
        }
        if (req.method === 'PATCH' && req.url === '/repos/tspoh/TypeSer/releases/42') {
            assert.equal(body.draft, true);
            Object.assign(state.releases[0], body);
            return send(200, state.releases[0]);
        }
        send(500, {message: 'Unexpected request: ' + req.method + ' ' + req.url});
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const apiBase = `http://127.0.0.1:${server.address().port}`;
    try {
        const draft = {
            version: '2.0.6',
            tagName: 'v2.0.6',
            targetCommitish: 'main',
            name: 'TypeSer v2.0.6',
            draft: true,
            prerelease: false,
            body: 'Initial notes\n',
        };
        const created = await syncDraftRelease(draft, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token'});
        assert.equal(created.action, 'created');
        assert.equal(created.id, 42);
        assert.equal(state.releases.length, 1);

        const updated = await syncDraftRelease({...draft, body: 'Updated notes\n'}, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token'});
        assert.equal(updated.action, 'updated');
        assert.equal(updated.id, 42);
        assert.equal(state.releases.length, 1);
        assert.equal(state.releases[0].body, 'Updated notes\n');

        state.calls.length = 0;
        state.tags.add('v2.0.6');
        const skippedTag = await syncDraftRelease(draft, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token'});
        assert.deepEqual(skippedTag, {action: 'skipped', reason: 'tag_exists', tag: 'v2.0.6'});
        assert.equal(state.calls.some(call => call.method !== 'GET'), false);

        state.tags.clear();
        state.publishedTags.add('v2.0.6');
        const skippedRelease = await syncDraftRelease(draft, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token'});
        assert.deepEqual(skippedRelease, {action: 'skipped', reason: 'release_exists', tag: 'v2.0.6'});
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

test('prepare-github-release.mjs CLI --dry-run outputs valid draft JSON', () => {
    const out = execFileSync(process.execPath, [path.join(repoRoot, 'scripts/prepare-github-release.mjs'), '--dry-run'], {
        cwd: repoRoot,
        encoding: 'utf8',
        windowsHide: true,
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.draft, true);
    assert.match(parsed.tagName, /^v\d+\.\d+\.\d+/);
});
