import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, unlinkSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import * as path from 'node:path';
import {assertPublishSourcesCommitted, comparePublicationSources, publicationRevision, publicationCommit, assertPublicationCommit} from '../../tooling/publish-git-guard.ts';

function check() {
    const root = mkdtempSync(path.join(tmpdir(),'r1-source-status-test-'));
    const registry = {schemas:{one:{sourcePath:'src/one'}}};
    const git = (...args) => execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']});
    const write = (name,text) => {mkdirSync(path.dirname(path.join(root,name)),{recursive:true});writeFileSync(path.join(root,name),text);};
    try {
        git('init','--quiet');
        write('src/platform/base.ts','platform');write('src/one/app.ts','configuration');write('outside.txt','outside');
        git('add','.');
        // Commits belong only to this disposable test repository, never the user's checkout.
        git('-c','user.name=R1 test','-c','user.email=test@localhost','commit','--quiet','-m','Test baseline');
        const sha = publicationCommit(root);
        const compare = () => comparePublicationSources(root,registry,'one',sha);
        assert.equal(compare().changed,false);
        write('outside.txt','unrelated change');git('add','outside.txt');
        git('-c','user.name=R1 test','-c','user.email=test@localhost','commit','--quiet','-m','Unrelated test change');
        assert.equal(compare().changed,false);
        assert.throws(()=>assertPublicationCommit(root,sha),/HEAD changed/);
        write('src/one/app.ts','changed');assert.equal(compare().changed,true);
        git('add','src/one/app.ts');assert.equal(compare().changed,true);
        git('restore','--source',sha,'--staged','--worktree','--','src/one/app.ts');assert.equal(compare().changed,false);
        write('src/platform/base.ts','changed platform');assert.equal(compare().changed,true);
        git('restore','--source',sha,'--worktree','--','src/platform/base.ts');
        write('src/one/new.ts','untracked');assert.equal(compare().changed,true);unlinkSync(path.join(root,'src/one/new.ts'));
        unlinkSync(path.join(root,'src/one/app.ts'));assert.equal(compare().changed,true);
        assert.equal(comparePublicationSources(root,registry,'one',null).changed,null);
        assert.equal(comparePublicationSources(root,registry,'one','f'.repeat(40)).changed,null);
        assert.equal(comparePublicationSources(root,registry,'one','--help').changed,null);
        write('.git/info/exclude', '/solutions/\n');
        write('solutions/sample/md.tsx', 'private baseline');
        git('-C', 'solutions', 'init', '--quiet');
        const solutionGit = (...args) => git('-C', 'solutions', ...args);
        const commitSolution = () => solutionGit('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '--quiet', '-m', 'solution');
        solutionGit('add', 'sample'); commitSolution();
        const privateRegistry = {schemas: {
            sample: {sourcePath: 'solutions/sample'},
            other: {sourcePath: 'solutions/other'},
            third: {sourcePath: 'solutions/another-app'}
        }};
        const revision = () => publicationRevision(root, privateRegistry, 'sample');
        const baseline = revision();
        assert.equal(baseline, publicationCommit(root) + '+' + solutionGit('rev-parse', 'HEAD').trim());
        const privateStatus = () => comparePublicationSources(root, privateRegistry, 'sample', baseline).changed;
        const verify = () => assertPublishSourcesCommitted(root, privateRegistry, ['sample']);
        assert.equal(privateStatus(), false); verify();
        assert.equal(comparePublicationSources(root, privateRegistry, 'sample', sha).changed, null);
        write('solutions/other/md.tsx', 'unrelated'); assert.equal(privateStatus(), false);
        write('solutions/sample/new.ts', 'untracked');
        assert.equal(privateStatus(), true); assert.throws(verify, /sample\/new.ts/);
        solutionGit('add', 'sample/new.ts'); assert.throws(verify, /sample\/new.ts/);
        commitSolution(); verify(); assert.equal(privateStatus(), true); assert.notEqual(revision(), baseline);

        write('solutions/.git/info/exclude', '/other/\n/another-app/\n');
        const standalone = schema => {
            const {sourcePath} = privateRegistry.schemas[schema];
            const localGit = (...args) => git('-C', sourcePath, ...args);
            write(`${sourcePath}/md.tsx`, schema);
            localGit('init', '--quiet');
            localGit('add', 'md.tsx');
            localGit('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '--quiet', '-m', schema);
            const published = publicationRevision(root, privateRegistry, schema);
            assert.equal(published, publicationCommit(root) + '+' + localGit('rev-parse', 'HEAD').trim());
            return {git: localGit, status: () => comparePublicationSources(root, privateRegistry, schema, published)};
        };
        const other = standalone('other');
        const third = standalone('third');
        const verifyGroup = () => assertPublishSourcesCommitted(root, privateRegistry, ['sample', 'other', 'third']);
        verifyGroup();
        assert.deepEqual(other.status(), {changed:false, error:''});
        assert.equal(comparePublicationSources(root, privateRegistry, 'other', baseline).changed, null);
        write('solutions/other/forms/new.ts', 'untracked');
        assertPublishSourcesCommitted(root, privateRegistry, ['sample', 'third']);
        assert.throws(verifyGroup, /forms\/new.ts/);
        assert.equal(other.status().changed, true);
        assert.deepEqual(third.status(), {changed:false, error:''});
        unlinkSync(path.join(root, 'solutions/other/forms/new.ts'));
        write('solutions/another-app/md.tsx', 'changed');
        third.git('add', 'md.tsx');
        assertPublishSourcesCommitted(root, privateRegistry, ['sample', 'other']);
        assert.throws(verifyGroup, /M  "md.tsx"/);
        assert.equal(third.status().changed, true);
        write('src/platform/base.ts', 'platform change'); assert.throws(verify, /src\/platform/);
        console.log('Git publication comparison passed for platform, shared and standalone solution repositories.');
    } finally {
        assert.equal(path.dirname(root),path.resolve(tmpdir()));assert.ok(path.basename(root).startsWith('r1-source-status-test-'));
        rmSync(root,{recursive:true,force:true});
    }
}
check();
