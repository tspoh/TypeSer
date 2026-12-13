import assert from 'node:assert/strict';
import {execFile, execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
import {
    buildReleaseDraft,
    extractChangelogSection,
    resolveReleaseRef,
    resolveTargetCommitish,
    syncDraftRelease,
} from '../../../scripts/prepare-github-release.mjs';

const repoRoot = realpathSync.native(fileURLToPath(new URL('../../../', import.meta.url)));
const SHA_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SHA_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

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

test('buildReleaseDraft pins a 40-char commit SHA, rejects mutable branch names, and formats packages', () => {
    const headSha = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: repoRoot, encoding: 'utf8', windowsHide: true}).trim();
    const current = buildReleaseDraft({root: repoRoot, repository: 'tspoh/TypeSer'});
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    assert.equal(current.tagName, 'v' + manifest.version);
    assert.equal(current.targetCommitish, headSha);
    assert.equal(current.draft, true);
    assert.equal(current.prerelease, manifest.version.includes('-'));
    assert.match(current.body, new RegExp(`typeser@${manifest.version.replaceAll('.', '\\.')}`));
    assert.match(current.body, /@typeser\/java-host@/);

    assert.throws(() => buildReleaseDraft({root: repoRoot, repository: 'tspoh/TypeSer', targetCommitish: 'main'}),
        /40-character commit SHA/);

    const temp = realpathSync.native(tmpdir());
    const work = mkdtempSync(path.join(temp, 'typeser-draft-'));
    try {
        writeFileSync(path.join(work, 'package.json'), JSON.stringify({name: 'typeser', version: '2.1.0-rc.1', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(work, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n');
        const rc = buildReleaseDraft({root: work, repository: 'tspoh/TypeSer', targetCommitish: SHA_A});
        assert.equal(rc.tagName, 'v2.1.0-rc.1');
        assert.equal(rc.targetCommitish, SHA_A);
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

test('TSR207-05: syncDraftRelease restricts to refs/heads/main, pins target_commitish to SHA, and survives main advancing', async () => {
    const state = {
        tags: new Set(),
        publishedTags: new Set(),
        releases: [],
        calls: [],
    };
    let nextId = 42;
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
            const created = {id: nextId++, html_url: 'https://github.com/tspoh/TypeSer/releases/tag/' + body.tag_name, ...body};
            state.releases.push(created);
            return send(201, created);
        }
        if (req.method === 'PATCH' && req.url.startsWith('/repos/tspoh/TypeSer/releases/')) {
            assert.equal(body.draft, true);
            const id = Number(req.url.slice('/repos/tspoh/TypeSer/releases/'.length));
            const target = state.releases.find(item => item.id === id);
            Object.assign(target, body);
            return send(200, target);
        }
        send(500, {message: 'Unexpected request: ' + req.method + ' ' + req.url});
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const apiBase = `http://127.0.0.1:${server.address().port}`;
    try {
        const draftA = {
            version: '2.0.7',
            tagName: 'v2.0.7',
            targetCommitish: SHA_A,
            name: 'TypeSer v2.0.7',
            draft: true,
            prerelease: false,
            body: 'Initial notes\n',
        };

        // Release branch runs must be rejected before any API call.
        await assert.rejects(
            syncDraftRelease(draftA, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/release/v2.0.7'}),
            /refs\/heads\/main/,
        );
        assert.equal(state.calls.length, 0);

        // Mutable branch target must also be rejected before any API call.
        await assert.rejects(
            syncDraftRelease({...draftA, targetCommitish: 'main'}, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main'}),
            /40-character commit SHA/,
        );
        assert.equal(state.calls.length, 0);

        // First run on main@SHA_A creates a draft pinned to SHA_A.
        const created = await syncDraftRelease(draftA, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main'});
        assert.equal(created.action, 'created');
        assert.equal(created.id, 42);
        assert.equal(created.targetCommitish, SHA_A);
        assert.equal(state.releases.length, 1);
        assert.equal(state.releases[0].target_commitish, SHA_A);

        // Re-running on the same commit SHA_A updates the draft in place.
        const updated = await syncDraftRelease({...draftA, body: 'Updated notes\n'}, {
            apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main',
        });
        assert.equal(updated.action, 'updated');
        assert.equal(updated.id, 42);
        assert.equal(state.releases[0].body, 'Updated notes\n');
        assert.equal(state.releases[0].target_commitish, SHA_A);

        // Advancing main to SHA_B without bumping package.json must NOT shift the pinned v2.0.7 draft to SHA_B.
        state.calls.length = 0;
        const afterAdvanceSameVersion = await syncDraftRelease({...draftA, targetCommitish: SHA_B}, {
            apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main',
        });
        assert.deepEqual(afterAdvanceSameVersion, {
            action: 'skipped',
            reason: 'draft_pinned_to_other_commit',
            id: 42,
            tag: 'v2.0.7',
            targetCommitish: SHA_A,
        });
        assert.equal(state.calls.some(call => call.method !== 'GET'), false);
        assert.equal(state.releases[0].target_commitish, SHA_A);

        // Advancing main to SHA_B with a bumped version creates a separate draft for v2.0.8 while v2.0.7 stays pinned to SHA_A.
        const draftB = {
            version: '2.0.8',
            tagName: 'v2.0.8',
            targetCommitish: SHA_B,
            name: 'TypeSer v2.0.8',
            draft: true,
            prerelease: false,
            body: 'Next release notes\n',
        };
        const createdNext = await syncDraftRelease(draftB, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main'});
        assert.equal(createdNext.action, 'created');
        assert.equal(createdNext.targetCommitish, SHA_B);
        assert.equal(state.releases.length, 2);
        assert.equal(state.releases[0].target_commitish, SHA_A);
        assert.equal(state.releases[1].target_commitish, SHA_B);

        state.calls.length = 0;
        state.tags.add('v2.0.7');
        const skippedTag = await syncDraftRelease(draftA, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main'});
        assert.deepEqual(skippedTag, {action: 'skipped', reason: 'tag_exists', tag: 'v2.0.7'});
        assert.equal(state.calls.some(call => call.method !== 'GET'), false);

        state.tags.clear();
        state.publishedTags.add('v2.0.7');
        const skippedRelease = await syncDraftRelease(draftA, {apiBase, repository: 'tspoh/TypeSer', token: 'test-token', ref: 'refs/heads/main'});
        assert.deepEqual(skippedRelease, {action: 'skipped', reason: 'release_exists', tag: 'v2.0.7'});
    } finally {
        await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    }
});

test('TSR207-05: workflow restricts to main + passes TYPESER_RELEASE_TARGET, and CLI rejects release branch runs', () => {
    const workflow = readFileSync(path.join(repoRoot, '.github/workflows/release-draft.yml'), 'utf8');
    assert.match(workflow, /if:\s*github\.ref == 'refs\/heads\/main'/);
    assert.match(workflow, /GITHUB_REF:\s*\$\{\{\s*github\.ref\s*\}\}/);
    assert.match(workflow, /TYPESER_RELEASE_TARGET:\s*\$\{\{\s*github\.sha\s*\}\}/);

    const headSha = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: repoRoot, encoding: 'utf8', windowsHide: true}).trim();
    const out = execFileSync(process.execPath, [path.join(repoRoot, 'scripts/prepare-github-release.mjs'), '--dry-run'], {
        cwd: repoRoot,
        encoding: 'utf8',
        windowsHide: true,
        env: {...process.env, TYPESER_RELEASE_TARGET: '', GITHUB_SHA: ''},
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.draft, true);
    assert.match(parsed.tagName, /^v\d+\.\d+\.\d+/);
    assert.equal(parsed.targetCommitish, headSha);
    assert.notEqual(parsed.targetCommitish, 'main');

    // Running --apply with a release branch GITHUB_REF must fail before calling GitHub API.
    const rejected = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/prepare-github-release.mjs'), '--apply'], {
        cwd: repoRoot,
        encoding: 'utf8',
        windowsHide: true,
        env: {
            ...process.env,
            GITHUB_REF: 'refs/heads/release/v2.0.7',
            TYPESER_RELEASE_TARGET: headSha,
            GITHUB_TOKEN: 'unused-token',
            GITHUB_API_URL: 'http://127.0.0.1:1',
        },
    });
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /refs\/heads\/main/);

    // Test real git checkout on a release branch vs main advancing across two commits.
    const temp = realpathSync.native(tmpdir());
    const repo = mkdtempSync(path.join(temp, 'typeser-release-branch-'));
    try {
        mkdirSync(path.join(repo, 'scripts'), {recursive: true});
        copyFileSync(path.join(repoRoot, 'scripts/prepare-github-release.mjs'), path.join(repo, 'scripts/prepare-github-release.mjs'));
        writeFileSync(path.join(repo, 'package.json'), JSON.stringify({name: 'typeser', version: '2.0.7', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(repo, 'CHANGELOG.md'), '# Changelog\n\n## [2.0.7]\n\n- Test fix.\n');
        const git = args => execFileSync('git', args, {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...process.env,
                GIT_AUTHOR_NAME: 'Test',
                GIT_AUTHOR_EMAIL: 'test@example.com',
                GIT_COMMITTER_NAME: 'Test',
                GIT_COMMITTER_EMAIL: 'test@example.com',
            },
        }).trim();
        git(['init', '-b', 'main']);
        git(['add', '.']);
        git(['commit', '-m', 'release 2.0.7']);
        const mainSha1 = git(['rev-parse', 'HEAD']);
        assert.equal(resolveReleaseRef({root: repo, env: {}}), 'refs/heads/main');
        assert.equal(resolveTargetCommitish({root: repo, env: {}}), mainSha1);

        git(['checkout', '-b', 'release/v2.0.7']);
        const cleanEnv = {...process.env};
        delete cleanEnv.GITHUB_REF;
        delete cleanEnv.GITHUB_SHA;
        delete cleanEnv.TYPESER_RELEASE_TARGET;
        const onBranch = spawnSync(process.execPath, [path.join(repo, 'scripts/prepare-github-release.mjs'), '--apply'], {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {...cleanEnv, GITHUB_TOKEN: 'unused-token', GITHUB_API_URL: 'http://127.0.0.1:1'},
        });
        assert.equal(onBranch.status, 1);
        assert.match(onBranch.stderr, /refs\/heads\/release\/v2\.0\.7/);

        // Advance main to a new commit; dry-run on main must reflect exact HEAD SHA, not mutable 'main'.
        git(['checkout', 'main']);
        writeFileSync(path.join(repo, 'README.md'), 'follow-up\n');
        git(['add', 'README.md']);
        git(['commit', '-m', 'docs follow-up']);
        const mainSha2 = git(['rev-parse', 'HEAD']);
        assert.notEqual(mainSha2, mainSha1);
        const dryMain = JSON.parse(execFileSync(process.execPath, [path.join(repo, 'scripts/prepare-github-release.mjs'), '--dry-run'], {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: cleanEnv,
        }));
        assert.equal(dryMain.targetCommitish, mainSha2);
        assert.equal(dryMain.ref, 'refs/heads/main');
    } finally {
        assert.equal(path.dirname(realpathSync.native(repo)), temp);
        rmSync(repo, {recursive: true, force: true});
    }
});

test('TSR207-V03: rejects a valid previous-release SHA that differs from checkout HEAD before reading version or calling GitHub API', async () => {
    const temp = realpathSync.native(tmpdir());
    const repo = mkdtempSync(path.join(temp, 'typeser-release-head-mismatch-'));
    const apiHits = [];
    const apiServer = http.createServer((req, res) => {
        apiHits.push({method: req.method, url: req.url});
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end('[]');
    });
    await new Promise(resolve => apiServer.listen(0, '127.0.0.1', resolve));
    const apiBase = `http://127.0.0.1:${apiServer.address().port}`;
    try {
        mkdirSync(path.join(repo, 'scripts'), {recursive: true});
        copyFileSync(path.join(repoRoot, 'scripts/prepare-github-release.mjs'), path.join(repo, 'scripts/prepare-github-release.mjs'));
        const git = args => execFileSync('git', args, {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...process.env,
                GIT_AUTHOR_NAME: 'Test',
                GIT_AUTHOR_EMAIL: 'test@example.com',
                GIT_COMMITTER_NAME: 'Test',
                GIT_COMMITTER_EMAIL: 'test@example.com',
            },
        }).trim();
        git(['init', '-b', 'main']);
        writeFileSync(path.join(repo, 'package.json'), JSON.stringify({name: 'typeser', version: '2.0.6', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(repo, 'CHANGELOG.md'), '# Changelog\n\n## [2.0.6]\n\n- Previous release.\n');
        git(['add', '.']);
        git(['commit', '-m', 'Release v2.0.6']);
        const prevSha = git(['rev-parse', 'HEAD']);

        writeFileSync(path.join(repo, 'package.json'), JSON.stringify({name: 'typeser', version: '2.0.7', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(repo, 'CHANGELOG.md'), '# Changelog\n\n## [2.0.7]\n\n- Current release.\n\n## [2.0.6]\n\n- Previous release.\n');
        git(['add', '.']);
        git(['commit', '-m', 'Release v2.0.7']);
        const currentSha = git(['rev-parse', 'HEAD']);
        assert.notEqual(prevSha, currentSha);
        const draft = buildReleaseDraft({root: repo, requireCleanGitCommit: true});
        assert.match(draft.body, /- Current release\./);
        assert.ok(draft.body.includes('/compare/v2.0.6...v2.0.7'));

        // Programmatic API refuses a previous-release SHA against the newer checkout before reading version.
        assert.throws(() => resolveTargetCommitish({root: repo, env: {TYPESER_RELEASE_TARGET: prevSha}}), /does not match checkout HEAD/);
        assert.throws(() => buildReleaseDraft({root: repo, targetCommitish: prevSha}), /does not match checkout HEAD/);

        // Both --dry-run and --apply reject the previous-release SHA before the first GitHub API request.
        const envBase = {...process.env};
        delete envBase.GITHUB_SHA;
        const dryMismatch = spawnSync(process.execPath, [path.join(repo, 'scripts/prepare-github-release.mjs'), '--dry-run'], {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {...envBase, GITHUB_REF: 'refs/heads/main', TYPESER_RELEASE_TARGET: prevSha},
        });
        assert.equal(dryMismatch.status, 1);
        assert.match(dryMismatch.stderr, /does not match checkout HEAD/);

        const applyMismatch = spawnSync(process.execPath, [path.join(repo, 'scripts/prepare-github-release.mjs'), '--apply'], {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...envBase,
                GITHUB_REF: 'refs/heads/main',
                TYPESER_RELEASE_TARGET: prevSha,
                GITHUB_REPOSITORY: 'tspoh/TypeSer',
                GITHUB_TOKEN: 'test-token',
                GITHUB_API_URL: apiBase,
            },
        });
        assert.equal(applyMismatch.status, 1);
        assert.match(applyMismatch.stderr, /does not match checkout HEAD/);
        assert.deepEqual(apiHits, [], 'Must fail before making any request to GitHub API');

        // Matching HEAD SHA succeeds.
        const dryOk = JSON.parse(execFileSync(process.execPath, [path.join(repo, 'scripts/prepare-github-release.mjs'), '--dry-run'], {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {...envBase, GITHUB_REF: 'refs/heads/main', TYPESER_RELEASE_TARGET: currentSha},
        }));
        assert.equal(dryOk.tagName, 'v2.0.7');
        assert.equal(dryOk.targetCommitish, currentSha);
    } finally {
        await new Promise(resolve => { apiServer.close(resolve); apiServer.closeAllConnections?.(); });
        assert.equal(path.dirname(realpathSync.native(repo)), temp);
        rmSync(repo, {recursive: true, force: true});
    }
});

test('TSR207-R02: --apply requires a verified Git checkout and rejects locally modified release manifests or changelog before calling GitHub API', async () => {
    const temp = realpathSync.native(tmpdir());
    const exported = mkdtempSync(path.join(temp, 'typeser-release-no-git-'));
    const repo = mkdtempSync(path.join(temp, 'typeser-release-dirty-'));
    const apiHits = [];
    const createdReleases = [];
    const apiServer = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = raw ? JSON.parse(raw) : null;
        apiHits.push({method: req.method, url: req.url, body});
        const send = (status, data) => {
            res.writeHead(status, {'Content-Type': 'application/json'});
            res.end(JSON.stringify(data));
        };
        if (req.method === 'GET' && req.url.startsWith('/repos/tspoh/TypeSer/git/ref/tags/')) return send(404, {message: 'Not Found'});
        if (req.method === 'GET' && req.url.startsWith('/repos/tspoh/TypeSer/releases/tags/')) return send(404, {message: 'Not Found'});
        if (req.method === 'GET' && req.url === '/repos/tspoh/TypeSer/releases?per_page=100') return send(200, createdReleases);
        if (req.method === 'POST' && req.url === '/repos/tspoh/TypeSer/releases') {
            const created = {id: 77, html_url: 'https://github.com/tspoh/TypeSer/releases/tag/' + body.tag_name, ...body};
            createdReleases.push(created);
            return send(201, created);
        }
        send(500, {message: 'Unexpected request'});
    });
    await new Promise(resolve => apiServer.listen(0, '127.0.0.1', resolve));
    const apiBase = `http://127.0.0.1:${apiServer.address().port}`;
    try {
        const cleanEnv = {...process.env};
        delete cleanEnv.GITHUB_SHA;
        delete cleanEnv.GITHUB_REF;
        delete cleanEnv.TYPESER_RELEASE_TARGET;

        // 1. Exported copy without .git: --apply must fail before making any API call.
        mkdirSync(path.join(exported, 'scripts'), {recursive: true});
        mkdirSync(path.join(exported, 'packages/create-typeser'), {recursive: true});
        copyFileSync(path.join(repoRoot, 'scripts/prepare-github-release.mjs'), path.join(exported, 'scripts/prepare-github-release.mjs'));
        writeFileSync(path.join(exported, 'package.json'), JSON.stringify({name: 'typeser', version: '2.0.7', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(exported, 'packages/create-typeser/package.json'), JSON.stringify({name: 'create-typeser', version: '2.0.7'}) + '\n');
        writeFileSync(path.join(exported, 'CHANGELOG.md'), '# Changelog\n\n## [2.0.7]\n\n- Exported notes.\n');

        const noGitApply = spawnSync(process.execPath, [path.join(exported, 'scripts/prepare-github-release.mjs'), '--apply'], {
            cwd: exported,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...cleanEnv,
                GITHUB_REF: 'refs/heads/main',
                TYPESER_RELEASE_TARGET: SHA_A,
                GITHUB_REPOSITORY: 'tspoh/TypeSer',
                GITHUB_TOKEN: 'test-token',
                GITHUB_API_URL: apiBase,
            },
        });
        assert.equal(noGitApply.status, 1);
        assert.match(noGitApply.stderr, /require a Git checkout with a verified HEAD commit/);
        assert.deepEqual(apiHits, [], 'Exported copy without .git must not call GitHub API');

        // 2. Real Git checkout on main with committed 2.0.6, then locally edited package.json / create-typeser / CHANGELOG.md.
        mkdirSync(path.join(repo, 'scripts'), {recursive: true});
        mkdirSync(path.join(repo, 'packages/create-typeser'), {recursive: true});
        copyFileSync(path.join(repoRoot, 'scripts/prepare-github-release.mjs'), path.join(repo, 'scripts/prepare-github-release.mjs'));
        const committedPkg = JSON.stringify({name: 'typeser', version: '2.0.6', typeserHost: '2.0.1'}) + '\n';
        const committedCreatePkg = JSON.stringify({name: 'create-typeser', version: '2.0.6'}) + '\n';
        const committedChangelog = '# Changelog\n\n## [2.0.6]\n\n- Committed 2.0.6 notes.\n';
        writeFileSync(path.join(repo, 'package.json'), committedPkg);
        writeFileSync(path.join(repo, 'packages/create-typeser/package.json'), committedCreatePkg);
        writeFileSync(path.join(repo, 'CHANGELOG.md'), committedChangelog);
        const git = args => execFileSync('git', args, {
            cwd: repo,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...cleanEnv,
                GIT_AUTHOR_NAME: 'Test',
                GIT_AUTHOR_EMAIL: 'test@example.com',
                GIT_COMMITTER_NAME: 'Test',
                GIT_COMMITTER_EMAIL: 'test@example.com',
            },
        }).trim();
        git(['init', '-b', 'main']);
        git(['add', '.']);
        git(['commit', '-m', 'Release v2.0.6']);
        const headSha = git(['rev-parse', 'HEAD']);

        const runApply = async () => {
            try {
                const {stdout, stderr} = await execFileAsync(process.execPath, [path.join(repo, 'scripts/prepare-github-release.mjs'), '--apply'], {
                    cwd: repo,
                    encoding: 'utf8',
                    windowsHide: true,
                    timeout: 15000,
                    env: {
                        ...cleanEnv,
                        GITHUB_REF: 'refs/heads/main',
                        TYPESER_RELEASE_TARGET: headSha,
                        GITHUB_REPOSITORY: 'tspoh/TypeSer',
                        GITHUB_TOKEN: 'test-token',
                        GITHUB_API_URL: apiBase,
                    },
                });
                return {status: 0, stdout, stderr};
            } catch (error) {
                return {status: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? ''};
            }
        };

        // Dirty package.json + CHANGELOG.md -> must refuse before any API call.
        writeFileSync(path.join(repo, 'package.json'), JSON.stringify({name: 'typeser', version: '2.0.7', typeserHost: '2.0.1'}) + '\n');
        writeFileSync(path.join(repo, 'CHANGELOG.md'), '# Changelog\n\n## [2.0.7]\n\n- Uncommitted notes.\n');
        const dirtyMain = await runApply();
        assert.equal(dirtyMain.status, 1);
        assert.match(dirtyMain.stderr, /Release metadata files differ from commit/);
        assert.deepEqual(apiHits, [], 'Locally modified package.json/CHANGELOG.md must not call GitHub API');

        // Restore package.json + CHANGELOG.md, dirty only packages/create-typeser/package.json -> must also refuse.
        writeFileSync(path.join(repo, 'package.json'), committedPkg);
        writeFileSync(path.join(repo, 'CHANGELOG.md'), committedChangelog);
        writeFileSync(path.join(repo, 'packages/create-typeser/package.json'), JSON.stringify({name: 'create-typeser', version: '2.0.7'}) + '\n');
        const dirtyCreate = await runApply();
        assert.equal(dirtyCreate.status, 1);
        assert.match(dirtyCreate.stderr, /packages\/create-typeser\/package\.json/);
        assert.deepEqual(apiHits, [], 'Locally modified create-typeser manifest must not call GitHub API');

        // Restore clean state -> --apply succeeds using verified commit contents.
        writeFileSync(path.join(repo, 'packages/create-typeser/package.json'), committedCreatePkg);
        const cleanOk = await runApply();
        assert.equal(cleanOk.status, 0, cleanOk.stderr);
        const parsed = JSON.parse(cleanOk.stdout);
        assert.equal(parsed.action, 'created');
        assert.equal(parsed.tag, 'v2.0.6');
        assert.equal(parsed.targetCommitish, headSha);
        assert.equal(createdReleases.length, 1);
        assert.match(createdReleases[0].body, /Committed 2\.0\.6 notes/);
        for (const [section, reason] of [
            ['## [Unreleased]\n\n- New feature.', /needs release notes/],
            ['## [2.0.6]\n\n## [2.0.5]\n\n- Older release.', /needs release notes/],
            ['## [2.0.6]\n\n- [Pending review] Unfinished feature.', /unfinished entries/],
        ]) {
            writeFileSync(path.join(repo, 'CHANGELOG.md'), '# Changelog\n\n' + section + '\n');
            git(['commit', '-am', 'Check release notes']);
            assert.throws(() => buildReleaseDraft({root: repo, requireCleanGitCommit: true}), reason);
        }
    } finally {
        await new Promise(resolve => { apiServer.close(resolve); apiServer.closeAllConnections?.(); });
        assert.equal(path.dirname(realpathSync.native(exported)), temp);
        assert.equal(path.dirname(realpathSync.native(repo)), temp);
        rmSync(exported, {recursive: true, force: true});
        rmSync(repo, {recursive: true, force: true});
    }
});
