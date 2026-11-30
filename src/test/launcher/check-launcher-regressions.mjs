import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, existsSync, renameSync, unlinkSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {LauncherPaths, verifiedTools} from '../../tooling/launcher-paths.ts';
import {LauncherCoordinator, mavenBuildJob, ownedEnvironment, assertBuildSettings} from '../../tooling/quick-start.ts';

/** Exact regressions for reviewed STOP dispatch and repeated Maven source removal. No DB. */
async function main() {
    const paths = new LauncherPaths(fileURLToPath(new URL('../../../',import.meta.url)));
    assert.deepEqual(process.argv.slice(2),['--isolated-fixture']);
    const marker = paths.read('.local/verification/lifecycle-fixture.json');
    assert.equal(marker.purpose,'autonomous-lifecycle-no-database'); assert.equal(marker.root,paths.root);
    assert.ok(paths.root.startsWith(path.join(marker.originalRoot,'.local') + path.sep));
    assert.equal(existsSync(paths.file('.local/launcher/active.json')),false);
    const capability = readFileSync(paths.file('secrets/launcher-control.key'),'ascii'); assert.ok(/^[a-f0-9]{64}$/.test(capability));
    const tools = verifiedTools(paths); assertBuildSettings(paths);
    const env = ownedEnvironment(paths,tools); const cases = [];
    for (const behavior of ['retry','late']) {
        const coordinator = new LauncherCoordinator(paths,capability); await coordinator.listen();
        let worker;
        try {
            worker = await coordinator.add({label:'stdin-' + behavior,executable:tools.node.executablePath,
                args:[paths.file('src/test/fixtures/launcher-worker.ts'),'stdin',coordinator.runId,behavior],cwd:paths.root,env,protocol:'stdin'});
            await assert.rejects(worker.stop(capability,behavior === 'retry' ? 5000 : 50),behavior === 'retry' ? /stop_incomplete: fixture_busy/ : /owned_process_timeout/);
            assert.equal(await worker.assertOwned(),'running');
            const outcome = await worker.stop(capability,5000); assert.equal(outcome.complete,true);
            assert.equal(outcome.journalComplete,true);
            const commands = worker.events.filter(e => e.event === 'attempt_received');
            assert.equal(commands.length,2); assert.notEqual(commands[0].requestId,commands[1].requestId);
            assert.equal(outcome.requestId,commands[1].requestId);
            const replies = worker.events.filter(e => e.event === 'stop_result');
            assert.equal(replies.length,2); assert.equal(replies[0].requestId,commands[0].requestId);
            if (behavior === 'late') {
                assert.ok(worker.events.indexOf(replies[0]) > worker.events.indexOf(commands[1]));
                assert.equal(replies[0].reason,'late_previous_attempt');
            }
            assert.equal((await worker.exit(5000)).code,0);
            cases.push({name:'stop_' + behavior,status:'PASS',commands,replies,exitCode:0});
        } finally {
            if (worker && await worker.assertOwned() === 'running') { worker.child.stdin.end(); await worker.exit(5000); }
            await coordinator.finish();
        }
    }
    const base = '.local/verification/build-removal-' + randomUUID(); const project = base + '/project';
    paths.mkdir(project + '/src/java/p/build'); paths.mkdir(project + '/src/java/p/probe'); paths.mkdir(project + '/src/java-resources');
    const copyPublic = (from,to) => writeFileSync(paths.file(to),readFileSync(paths.file(from)),{flag:'wx'});
    paths.mkdir(project + '/common-resources');
    copyPublic('pom.xml',project + '/pom.xml'); copyPublic('common-resources/typeser-demo-apps.json',project + '/common-resources/typeser-demo-apps.json');
    copyPublic('src/java/p/build/JavaBuildVersion.java',project + '/src/java/p/build/JavaBuildVersion.java');
    writeFileSync(paths.file(project + '/src/java/p/App.java'),'package p; @org.springframework.boot.autoconfigure.SpringBootApplication public class App { public static void main(String[] args) {} }\n',{flag:'wx'});
    writeFileSync(paths.file(project + '/src/java/p/probe/BeforeProbe.java'),'package p.probe; public final class BeforeProbe {}\n',{flag:'wx'});
    writeFileSync(paths.file(project + '/src/java-resources/log4j2-tomcat.xml'),'<Configuration status="OFF"/>\n',{flag:'wx'});
    const pomHash = paths.digest(project + '/pom.xml'); assert.equal(pomHash,paths.digest('pom.xml'));
    const legacy = 'target/typeser-host.jar'; const legacyHash = existsSync(paths.file(legacy)) ? paths.digest(legacy) : null;
    const builds = [];
    for (let iteration = 1; iteration <= 2; iteration++) {
        const coordinator = new LauncherCoordinator(paths,capability); await coordinator.listen();
        try {
            const plan = mavenBuildJob(coordinator,tools,env,paths.file(project));
            assert.equal(existsSync(plan.outputDirectory),false);
            const worker = await coordinator.add(plan.job);
            assert.equal((await worker.exit(300000)).code,0);
            assert.throws(() => mavenBuildJob(coordinator,tools,env,paths.file(project)),/build_output_exists/);
            const listing = await coordinator.add({label:'jar-list',executable:paths.physical(path.join(tools.java.directoryPath,'bin','jar.exe')),
                args:['tf',paths.file(plan.artifactRelative)],cwd:paths.root,env,protocol:'exit'});
            assert.equal((await listing.exit(30000)).code,0);
            const entries = readFileSync(paths.file(coordinator.directory + '/jar-list.stdout.log'),'utf8').split(/\r?\n/);
            assert.equal(entries.includes('BOOT-INF/classes/log4j2-tomcat.xml'),iteration === 1);
            assert.equal(entries.includes('BOOT-INF/classes/p/probe/BeforeProbe.class'),iteration === 1);
            assert.equal(entries.includes('BOOT-INF/classes/p/probe/AfterProbe.class'),iteration === 2);
            builds.push({iteration,runId:coordinator.runId,output:plan.outputDirectory,artifact:plan.artifactRelative,
                artifactSha256:paths.digest(plan.artifactRelative),resourcePresent:entries.includes('BOOT-INF/classes/log4j2-tomcat.xml'),
                beforeClassPresent:entries.includes('BOOT-INF/classes/p/probe/BeforeProbe.class'),afterClassPresent:entries.includes('BOOT-INF/classes/p/probe/AfterProbe.class')});
        } finally { await coordinator.finish(); }
        if (iteration === 1) {
            unlinkSync(paths.file(project + '/src/java-resources/log4j2-tomcat.xml'));
            renameSync(paths.file(project + '/src/java/p/probe/BeforeProbe.java'),paths.file(project + '/src/java/p/probe/AfterProbe.java'));
            writeFileSync(paths.file(project + '/src/java/p/probe/AfterProbe.java'),'package p.probe; public final class AfterProbe {}\n');
        }
    }
    assert.notEqual(builds[0].output,builds[1].output);
    assert.equal(paths.digest(builds[0].artifact),builds[0].artifactSha256);
    assert.equal(paths.digest(project + '/pom.xml'),pomHash);
    assert.equal(existsSync(paths.file(project + '/target')),false);
    assert.equal(existsSync(paths.file(legacy)) ? paths.digest(legacy) : null,legacyHash);
    cases.push({name:'source_resource_removal_and_class_rename',status:'PASS',unchangedPomSha256:pomHash,builds,oldOutputRetainedUnchanged:true,legacyTargetUnchanged:true});
    const result = '.local/verification/launcher-regressions-' + randomUUID() + '.json';
    paths.writeNew(result,{status:'PASS',root:paths.root,cases,database:'not_connected',targetManuallyEdited:false,journalAcceptance:'not_proven'});
    console.log('PASS: STOP busy/retry, late response correlation, fresh Maven outputs after resource removal and class rename. Evidence: ' + paths.file(result));
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
