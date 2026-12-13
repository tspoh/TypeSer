import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/i;
const MAIN_REF = 'refs/heads/main';
const RELEASE_METADATA_FILES = ['package.json', 'packages/create-typeser/package.json', 'CHANGELOG.md'];

function gitOutput(root, args) {
    try {
        return execFileSync('git', args, {cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']}).trim();
    } catch {
        return null;
    }
}

function gitShowFile(root, commit, relativePath) {
    const result = spawnSync('git', ['show', `${commit}:${relativePath}`], {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 16 * 1024 * 1024,
    });
    return result.status === 0 ? result.stdout : null;
}

function checkoutHeadSha(root) {
    const top = gitOutput(root, ['rev-parse', '--show-toplevel']);
    if (!top) return null;
    try {
        if (path.relative(realpathSync.native(top), realpathSync.native(root)) !== '') return null;
    } catch {
        return null;
    }
    const sha = gitOutput(root, ['rev-parse', '--verify', 'HEAD']);
    return sha && COMMIT_SHA_PATTERN.test(sha) ? sha.toLowerCase() : null;
}

export function findDirtyReleaseFiles(root, commit) {
    const dirty = new Set();
    const diff = spawnSync('git', ['diff', '--name-only', commit, '--', ...RELEASE_METADATA_FILES], {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (diff.error || diff.status !== 0) {
        throw new Error('Could not compare release metadata files against commit ' + commit);
    }
    for (const file of diff.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) dirty.add(file);
    const status = spawnSync('git', ['status', '--porcelain=v1', '--untracked-files=all', '--', ...RELEASE_METADATA_FILES], {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (status.error || status.status !== 0) {
        throw new Error('Could not inspect Git status of release metadata files.');
    }
    for (const line of status.stdout.split(/\r?\n/).filter(Boolean)) {
        const file = line.slice(3).trim();
        if (file) dirty.add(file);
    }
    return [...dirty].sort();
}

export function resolveReleaseRef({root, env = process.env}) {
    const configured = env.GITHUB_REF?.trim();
    if (configured) return configured;
    return gitOutput(root, ['symbolic-ref', '-q', 'HEAD']);
}

export function assertMainReleaseRef(ref) {
    if (ref !== MAIN_REF) {
        throw new Error(`Draft GitHub Releases may only be prepared from ${MAIN_REF}, got: ${ref ?? 'detached HEAD'}`);
    }
}

export function resolveTargetCommitish({root, env = process.env, requireGitCommit = false}) {
    const headSha = checkoutHeadSha(root);
    if (requireGitCommit && !headSha) {
        throw new Error('Draft GitHub Releases require a Git checkout with a verified HEAD commit.');
    }
    const candidate = env.TYPESER_RELEASE_TARGET?.trim()
        || env.GITHUB_SHA?.trim()
        || headSha;
    if (!candidate || !COMMIT_SHA_PATTERN.test(candidate)) {
        throw new Error('Expected TYPESER_RELEASE_TARGET (or git HEAD) to be a 40-character commit SHA, got: ' + JSON.stringify(candidate ?? ''));
    }
    const normalized = candidate.toLowerCase();
    if (headSha && normalized !== headSha) {
        throw new Error(`Target commit ${normalized} does not match checkout HEAD ${headSha}. Check out the target commit before preparing a draft release.`);
    }
    return normalized;
}

export function extractChangelogSection(changelogText, version) {
    const lines = changelogText.replaceAll('\r\n', '\n').split('\n');
    let start = -1;
    let end = lines.length;
    let previousVersion = null;
    for (let i = 0; i < lines.length; i++) {
        const heading = /^## \[([^\]]+)\]/.exec(lines[i]);
        if (!heading) continue;
        const label = heading[1].trim();
        if (start === -1) {
            if (label === version) start = i + 1;
            continue;
        }
        if (end === lines.length) end = i;
        if (SEMVER_PATTERN.test(label) && label !== version) {
            previousVersion = label;
            break;
        }
    }
    if (start === -1) return {notes: null, previousVersion: null};
    const notes = lines.slice(start, end).join('\n').trim() || null;
    return {notes, previousVersion};
}

export function buildReleaseDraft({root, repository = 'tspoh/TypeSer', targetCommitish, requireCleanGitCommit = false}) {
    if (!REPO_PATTERN.test(repository)) throw new Error('Invalid GitHub repository slug: ' + repository);
    const headSha = checkoutHeadSha(root);
    if (requireCleanGitCommit && !headSha) {
        throw new Error('Draft GitHub Releases require a Git checkout with a verified HEAD commit.');
    }
    const resolvedTarget = targetCommitish === undefined
        ? resolveTargetCommitish({root, env: {}, requireGitCommit: requireCleanGitCommit})
        : targetCommitish;
    if (typeof resolvedTarget !== 'string' || !COMMIT_SHA_PATTERN.test(resolvedTarget)) {
        throw new Error('Expected targetCommitish to be a 40-character commit SHA, got: ' + JSON.stringify(resolvedTarget));
    }
    const pinnedTarget = resolvedTarget.toLowerCase();
    if (headSha && pinnedTarget !== headSha) {
        throw new Error(`Target commit ${pinnedTarget} does not match checkout HEAD ${headSha}. Check out the target commit before preparing a draft release.`);
    }

    let manifestText;
    let createManifestText;
    let changelog;
    if (requireCleanGitCommit) {
        const dirty = findDirtyReleaseFiles(root, pinnedTarget);
        if (dirty.length) {
            throw new Error(`Release metadata files differ from commit ${pinnedTarget}: ${dirty.join(', ')}. Commit or discard local changes before preparing a draft release.`);
        }
        manifestText = gitShowFile(root, pinnedTarget, 'package.json');
        if (manifestText === null) throw new Error(`Commit ${pinnedTarget} is missing package.json.`);
        createManifestText = gitShowFile(root, pinnedTarget, 'packages/create-typeser/package.json');
        changelog = gitShowFile(root, pinnedTarget, 'CHANGELOG.md') ?? '';
    } else {
        manifestText = readFileSync(path.join(root, 'package.json'), 'utf8');
        const createManifestPath = path.join(root, 'packages/create-typeser/package.json');
        createManifestText = existsSync(createManifestPath) ? readFileSync(createManifestPath, 'utf8') : null;
        const changelogPath = path.join(root, 'CHANGELOG.md');
        changelog = existsSync(changelogPath) ? readFileSync(changelogPath, 'utf8') : '';
    }

    const manifest = JSON.parse(manifestText);
    const version = manifest.version;
    if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
        throw new Error('Expected a semver version in package.json, got: ' + JSON.stringify(version));
    }
    const tagName = 'v' + version;
    const prerelease = version.includes('-');
    const createVersion = createManifestText !== null ? JSON.parse(createManifestText).version : null;
    const {notes, previousVersion} = extractChangelogSection(changelog, version);
    if (requireCleanGitCommit && !prerelease) {
        if (!notes) throw new Error(`CHANGELOG.md needs release notes under ## [${version}] before creating the draft.`);
        if (/^\s*[-*]\s+\[(?:In progress|Pending review|Blocked)\]/im.test(notes))
            throw new Error(`CHANGELOG.md contains unfinished entries under ## [${version}].`);
    }

    const sections = [];
    sections.push(
        "### What's changed\n\n" +
        (notes ?? `See [CHANGELOG.md](https://github.com/${repository}/blob/main/CHANGELOG.md) for details.`),
    );

    const packages = [`- \`${manifest.name}@${version}\``];
    if (createVersion) packages.push(`- \`create-typeser@${createVersion}\``);
    if (manifest.typeserHost) packages.push(`- Uses \`@typeser/java-host@${manifest.typeserHost}\``);
    const createSpec = prerelease ? `typeser@${version}` : 'typeser@latest';
    sections.push(
        '### Packages\n\n' +
        packages.join('\n') +
        `\n\n\`\`\`sh\nnpm create ${createSpec} my-app -- --with-demo\n\`\`\``,
    );

    if (previousVersion) {
        sections.push(`**Full Changelog:** https://github.com/${repository}/compare/v${previousVersion}...${tagName}`);
    }

    return {
        version,
        tagName,
        targetCommitish: pinnedTarget,
        name: `TypeSer ${tagName}`,
        draft: true,
        prerelease,
        body: sections.join('\n\n') + '\n',
    };
}

export async function syncDraftRelease(draft, {
    apiBase = 'https://api.github.com',
    repository,
    token,
    ref = MAIN_REF,
    fetchImpl = fetch,
}) {
    assertMainReleaseRef(ref);
    if (typeof draft?.targetCommitish !== 'string' || !COMMIT_SHA_PATTERN.test(draft.targetCommitish)) {
        throw new Error('Expected draft.targetCommitish to be a 40-character commit SHA.');
    }
    if (!REPO_PATTERN.test(repository ?? '')) throw new Error('Expected GITHUB_REPOSITORY in owner/repo format.');
    if (!token) throw new Error('Expected GITHUB_TOKEN to prepare a draft GitHub Release.');
    const targetCommitish = draft.targetCommitish.toLowerCase();
    const base = apiBase.replace(/\/+$/, '');
    const headers = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'typeser-release-draft',
    };

    async function request(method, endpoint, payload) {
        const response = await fetchImpl(`${base}${endpoint}`, {
            method,
            headers: payload ? {...headers, 'Content-Type': 'application/json'} : headers,
            body: payload ? JSON.stringify(payload) : undefined,
        });
        const text = await response.text();
        let data = null;
        if (text) {
            try { data = JSON.parse(text); } catch { data = {raw: text}; }
        }
        return {status: response.status, ok: response.ok, data};
    }

    const encodedTag = encodeURIComponent(draft.tagName);
    const refCheck = await request('GET', `/repos/${repository}/git/ref/tags/${encodedTag}`);
    if (refCheck.ok) return {action: 'skipped', reason: 'tag_exists', tag: draft.tagName};
    if (refCheck.status !== 404) {
        throw new Error(`GitHub tag lookup failed with HTTP ${refCheck.status}: ${refCheck.data?.message ?? ''}`.trim());
    }

    const releaseCheck = await request('GET', `/repos/${repository}/releases/tags/${encodedTag}`);
    if (releaseCheck.ok) return {action: 'skipped', reason: 'release_exists', tag: draft.tagName};
    if (releaseCheck.status !== 404) {
        throw new Error(`GitHub release lookup failed with HTTP ${releaseCheck.status}: ${releaseCheck.data?.message ?? ''}`.trim());
    }

    const list = await request('GET', `/repos/${repository}/releases?per_page=100`);
    if (!list.ok || !Array.isArray(list.data)) {
        throw new Error(`GitHub releases list failed with HTTP ${list.status}: ${list.data?.message ?? ''}`.trim());
    }
    const existingDraft = list.data.find(item => item?.draft === true && item?.tag_name === draft.tagName);
    const payload = {
        tag_name: draft.tagName,
        target_commitish: targetCommitish,
        name: draft.name,
        body: draft.body,
        draft: true,
        prerelease: draft.prerelease,
    };

    if (existingDraft) {
        const existingTarget = typeof existingDraft.target_commitish === 'string'
            ? existingDraft.target_commitish.trim().toLowerCase()
            : '';
        if (COMMIT_SHA_PATTERN.test(existingTarget) && existingTarget !== targetCommitish) {
            return {
                action: 'skipped',
                reason: 'draft_pinned_to_other_commit',
                id: existingDraft.id,
                tag: draft.tagName,
                targetCommitish: existingTarget,
            };
        }
        const updated = await request('PATCH', `/repos/${repository}/releases/${existingDraft.id}`, payload);
        if (!updated.ok) {
            throw new Error(`Updating draft release failed with HTTP ${updated.status}: ${updated.data?.message ?? ''}`.trim());
        }
        return {
            action: 'updated',
            id: updated.data?.id ?? existingDraft.id,
            htmlUrl: updated.data?.html_url ?? '',
            tag: draft.tagName,
            targetCommitish,
        };
    }

    const created = await request('POST', `/repos/${repository}/releases`, payload);
    if (!created.ok) {
        throw new Error(`Creating draft release failed with HTTP ${created.status}: ${created.data?.message ?? ''}`.trim());
    }
    return {
        action: 'created',
        id: created.data?.id,
        htmlUrl: created.data?.html_url ?? '',
        tag: draft.tagName,
        targetCommitish,
    };
}

async function main() {
    const args = process.argv.slice(2);
    const dryRun = args.includes('--dry-run');
    const apply = args.includes('--apply');
    if ((dryRun === apply) || args.some(arg => !['--dry-run', '--apply'].includes(arg))) {
        throw new Error('Use: node scripts/prepare-github-release.mjs --dry-run | --apply');
    }
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const repository = process.env.GITHUB_REPOSITORY || 'tspoh/TypeSer';
    const ref = resolveReleaseRef({root, env: process.env});
    if (apply) assertMainReleaseRef(ref);
    const targetCommitish = resolveTargetCommitish({root, env: process.env, requireGitCommit: apply});
    const draft = buildReleaseDraft({root, repository, targetCommitish, requireCleanGitCommit: apply});
    if (dryRun) {
        console.log(JSON.stringify({...draft, ref}, null, 2));
        return;
    }
    const result = await syncDraftRelease(draft, {
        apiBase: process.env.GITHUB_API_URL || 'https://api.github.com',
        repository,
        token: process.env.GITHUB_TOKEN,
        ref,
    });
    console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
