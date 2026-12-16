import {execFileSync, spawnSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import * as path from 'node:path';
import type {AppRegistry} from './app-registry.ts';

function requireOwnRepository(root: string): void {
    const actual = execFileSync('git', ['rev-parse', '--show-toplevel'],
        {cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']}).trim();
    if (realpathSync(actual) !== realpathSync(root)) throw new Error('The project root must own its Git repository');
}

/** Group sources by the physical repository that supplies them to Vite. */
function publicationRepositories(root: string, registry: AppRegistry, schemas: string[]): Map<string, string[]> {
    requireOwnRepository(root);
    const repositories = new Map<string, string[]>([[root, ['src/platform', 'src/auth', 'src/tooling', 'vite.config.ts', 'package.json', 'package-lock.json']]]);
    const solutionsRoot = path.join(root, 'solutions');
    for (const schema of new Set(schemas)) {
        const definition = registry.schemas[schema];
        if (!definition) throw new Error(`Unknown publication configuration ${schema}`);
        let directory = definition.sourcePath;
        let repository = root;
        if (directory.startsWith('solutions/')) {
            if (!/^solutions\/[a-z0-9][a-z0-9_-]*$/.test(directory)) throw new Error('Invalid solution source directory.');
            const absolute = path.resolve(root, directory);
            if (realpathSync(absolute) !== absolute) throw new Error('The solution requires a physical source directory.');
            const options = {cwd: absolute, encoding: 'utf8' as const, windowsHide: true, timeout: 5000};
            const owner = realpathSync(execFileSync('git', ['rev-parse', '--show-toplevel'], options).trim());
            const ignored = spawnSync('git', ['check-ignore', '--', 'md.tsx', 'typeser-apps.json'], options);
            if (ignored.status === 0) throw new Error('Solution sources are excluded from the recorded Git revision.');
            if (ignored.status !== 1) throw new Error('Git could not verify the solution source paths.');
            if (owner === absolute) {
                // No pathspec after "--" checks the entire configuration repository.
                repositories.set(owner, []);
                continue;
            }
            if (owner === solutionsRoot) {
                repository = solutionsRoot;
                directory = path.basename(directory);
            } else if (owner !== root) {
                throw new Error('Unexpected Git repository for the solution source directory.');
            }
        }
        if (!repositories.has(repository)) repositories.set(repository, []);
        repositories.get(repository)!.push(directory);
    }
    return repositories;
}

function sourcePaths(directories: string[]): string[] {
    return directories.map(directory => `:(top,literal)${directory}`);
}

export function assertPublishSourcesCommitted(root: string, registry: AppRegistry, schemas: string[]): void {
    for (const [repository, directories] of publicationRepositories(root, registry, schemas)) {
        assertClean(repository, sourcePaths(directories));
    }
}

function assertClean(root: string, paths: string[]): void {
    const status = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all',
        '--ignore-submodules=none', '--no-renames', '--', ...paths],
        {cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024});
    const changes = status.split('\0').filter(Boolean);
    if (changes.length) {
        throw new Error('Publish refused: commit changes in the platform and selected configuration directories first.\n'
            + changes.map(change => `${change.slice(0, 2)} ${JSON.stringify(change.slice(3))}`).join('\n'));
    }
}

export function publicationCommit(root: string): string {
    requireOwnRepository(root);
    const sha = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {cwd:root, encoding:'utf8', windowsHide:true, timeout:5000}).trim();
    if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) throw new Error('Invalid publication Git SHA');
    return sha;
}

export function assertPublicationCommit(root: string, expected: string): void {
    if (publicationCommit(root) !== expected) throw new Error('Git HEAD changed during the build; publish again from committed sources');
}

export type PublicationSourceComparison = {changed: boolean | null, error: string};

export function comparePublicationSources(root: string, registry: AppRegistry, schema: string, sha: string | null): PublicationSourceComparison {
    try {
        const repositories = publicationRepositories(root, registry, [schema]);
        if (sha === null) return {changed:null, error:'The last publication has no Git SHA. Publish again to establish a source baseline.'};
        const revisions = sha.split('+');
        if (revisions.length !== repositories.size) return {changed:null, error:'The recorded revisions do not match the current repository layout. Publish again to establish a source baseline.'};
        const comparisons = [...repositories].map(([repository, directories], i) =>
            compareRepository(repository, sourcePaths(directories), revisions[i]));
        return comparisons.find(result => result.changed === true) ?? comparisons.find(result => result.error) ?? {changed:false, error:''};
    } catch (error) {
        return {changed:null, error:error instanceof Error ? error.message : 'Git could not verify publication sources.'};
    }
}

export function publicationRevision(root: string, registry: AppRegistry, schema: string): string {
    return [...publicationRepositories(root, registry, [schema]).keys()].map(publicationCommit).join('+');
}

function compareRepository(root: string, paths: string[], sha: string): PublicationSourceComparison {
    if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) return {changed:null, error:'Invalid publication Git SHA.'};
    const options = {cwd:root, encoding:'utf8' as const, windowsHide:true, timeout:5000, maxBuffer:16 * 1024 * 1024};
    const commit = spawnSync('git', ['cat-file', '-t', sha], options);
    if (commit.error || commit.status !== 0 || commit.stdout.trim() !== 'commit') {
        return {changed:null, error:'The published commit is unavailable in the local Git repository.'};
    }
    const difference = spawnSync('git', ['diff', '--quiet', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', sha, '--', ...paths], options);
    if (difference.error || difference.status !== 0 && difference.status !== 1) return {changed:null, error:'Git could not compare publication sources.'};
    if (difference.status === 1) return {changed:true, error:''};
    try {
        const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', ...paths], {...options, stdio:['ignore','pipe','pipe']});
        return {changed:untracked.length !== 0, error:''};
    } catch { return {changed:null, error:'Git could not inspect untracked publication sources.'}; }
}
