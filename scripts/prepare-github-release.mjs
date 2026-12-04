import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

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

export function buildReleaseDraft({root, repository = 'tspoh/TypeSer', targetCommitish = 'main'}) {
    if (!REPO_PATTERN.test(repository)) throw new Error('Invalid GitHub repository slug: ' + repository);
    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const version = manifest.version;
    if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
        throw new Error('Expected a semver version in package.json, got: ' + JSON.stringify(version));
    }
    const tagName = 'v' + version;
    const prerelease = version.includes('-');
    const createManifestPath = path.join(root, 'packages/create-typeser/package.json');
    const createVersion = existsSync(createManifestPath)
        ? JSON.parse(readFileSync(createManifestPath, 'utf8')).version
        : null;
    const changelogPath = path.join(root, 'CHANGELOG.md');
    const changelog = existsSync(changelogPath) ? readFileSync(changelogPath, 'utf8') : '';
    const {notes, previousVersion} = extractChangelogSection(changelog, version);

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
        targetCommitish,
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
    fetchImpl = fetch,
}) {
    if (!REPO_PATTERN.test(repository ?? '')) throw new Error('Expected GITHUB_REPOSITORY in owner/repo format.');
    if (!token) throw new Error('Expected GITHUB_TOKEN to prepare a draft GitHub Release.');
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
        target_commitish: draft.targetCommitish,
        name: draft.name,
        body: draft.body,
        draft: true,
        prerelease: draft.prerelease,
    };

    if (existingDraft) {
        const updated = await request('PATCH', `/repos/${repository}/releases/${existingDraft.id}`, payload);
        if (!updated.ok) {
            throw new Error(`Updating draft release failed with HTTP ${updated.status}: ${updated.data?.message ?? ''}`.trim());
        }
        return {action: 'updated', id: updated.data?.id ?? existingDraft.id, htmlUrl: updated.data?.html_url ?? '', tag: draft.tagName};
    }

    const created = await request('POST', `/repos/${repository}/releases`, payload);
    if (!created.ok) {
        throw new Error(`Creating draft release failed with HTTP ${created.status}: ${created.data?.message ?? ''}`.trim());
    }
    return {action: 'created', id: created.data?.id, htmlUrl: created.data?.html_url ?? '', tag: draft.tagName};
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
    const targetCommitish = process.env.TYPESER_RELEASE_TARGET || 'main';
    const draft = buildReleaseDraft({root, repository, targetCommitish});
    if (dryRun) {
        console.log(JSON.stringify(draft, null, 2));
        return;
    }
    const result = await syncDraftRelease(draft, {
        apiBase: process.env.GITHUB_API_URL || 'https://api.github.com',
        repository,
        token: process.env.GITHUB_TOKEN,
    });
    console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
