import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, unlinkSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import * as path from 'node:path';
import {assertPublishSourcesCommitted, comparePublicationSources} from '../../tooling/publish-git-guard.ts';

function check() {
    const temporaryRoot = path.resolve('.local/source-checks');
    mkdirSync(temporaryRoot, {recursive:true});
    const root = mkdtempSync(path.join(temporaryRoot, 'typeser-publish-git-check-'));
    const registry = {schemas: {one: {sourcePath:'src/one'}, two: {sourcePath:'src/two'}}};
    const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8', windowsHide:true});
    const file = (name, value = 'source') => {
        const target = path.join(root, name);
        mkdirSync(path.dirname(target), {recursive:true});
        writeFileSync(target, value);
    };
    try {
        git('init', '--quiet');
        assert.doesNotThrow(() => assertPublishSourcesCommitted(root, registry, ['one']));
        file('src/two/other.ts');
        assert.doesNotThrow(() => assertPublishSourcesCommitted(root, registry, ['one']));
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['one','two']), /src\/two\/other.ts/);
        file('src/platform/new file.ts');
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['one']), /\?\? "src\/platform\/new file.ts"/);
        unlinkSync(path.join(root, 'src/platform/new file.ts'));
        file('src/one/site.ts');
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['one']), /src\/one\/site.ts/);
        git('add', '--', 'src/one/site.ts');
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['one']), /A  "src\/one\/site.ts"/);
        file('src/one/site.ts', 'modified after staging');
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['one']), /AM "src\/one\/site.ts"/);
        unlinkSync(path.join(root, 'src/one/site.ts'));
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['one']), /AD "src\/one\/site.ts"/);
        assert.throws(() => assertPublishSourcesCommitted(root, registry, ['missing']), /Unknown publication configuration/);
        assert.throws(() => assertPublishSourcesCommitted(tmpdir(), registry, ['one']));
        const solution = {schemas: {sample: {sourcePath: 'solutions/sample'}}};
        mkdirSync(path.join(root, 'solutions/sample'), {recursive: true});
        assert.doesNotThrow(() => assertPublishSourcesCommitted(root, solution, ['sample']));
        file('solutions/sample/md.tsx');
        assert.throws(() => assertPublishSourcesCommitted(root, solution, ['sample']), /solutions\/sample\/md.tsx/);
        file('.git/info/exclude', '/solutions/sample/\n');
        assert.throws(() => assertPublishSourcesCommitted(root, solution, ['sample']), /excluded from the recorded Git revision/);
        git('-C', 'solutions/sample', 'init', '--quiet');
        assert.throws(() => assertPublishSourcesCommitted(root, solution, ['sample']), /\?\? "md.tsx"/);
        file('solutions/sample/.git/info/exclude', '/md.tsx\n');
        assert.throws(() => assertPublishSourcesCommitted(root, solution, ['sample']), /excluded from the recorded Git revision/);
        assert.match(comparePublicationSources(root, solution, 'sample', null).error, /excluded from the recorded Git revision/);
        console.log('Publish Git guard: 16 scenarios passed.');
    } finally {
        assert.equal(path.dirname(root), temporaryRoot);
        assert.ok(path.basename(root).startsWith('typeser-publish-git-check-'));
        rmSync(root, {recursive:true, force:true});
    }
}
check();
