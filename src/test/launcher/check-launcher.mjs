import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync, unlinkSync, symlinkSync, rmdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';
import {parse} from '../../../node_modules/@babel/parser/lib/index.js';
import {LauncherPaths, verifiedTools} from '../../tooling/launcher-paths.ts';
import {OwnedProcess, processIdentity} from '../../tooling/launcher-process.ts';
import {LauncherCoordinator, activeRun, controlRun, assertPortsFree, ownedEnvironment, assertBuildSettings, viteJobs, javaJob, managedCommand} from '../../tooling/quick-start.ts';
import {readLocalDevSettings} from '../../tooling/local-settings.ts';

/** Run only inside an explicitly prepared, disposable source copy with synthetic settings. */
async function main() {
    const paths = new LauncherPaths(fileURLToPath(new URL('../../../', import.meta.url)));
    const coordinators = [];
    const detachedChildren = [];
    let capability = '';
    try {
    assert.deepEqual(process.argv.slice(2), ['--isolated-fixture']);
    const marker = paths.read('.local/verification/lifecycle-fixture.json');
    assert.equal(marker.purpose, 'autonomous-lifecycle-no-database');
    assert.equal(marker.root, paths.root);
    assert.ok(paths.root.startsWith(path.join(marker.originalRoot,'.local') + path.sep));
    assert.equal(existsSync(paths.file('.local/launcher/active.json')), false, 'An existing run must be inspected, never replaced by tests');
    const settings = readLocalDevSettings(paths.root);
    assert.equal(settings.TYPESER_DATABASE_URL,'jdbc:postgresql://127.0.0.1:1/lifecycle_fixture');
    assert.equal(settings.TYPESER_DATABASE_USER,'fixture_owner');
    assert.ok(settings.TYPESER_DATABASE_PASSWORD.startsWith('fixture-'));
    const tools = verifiedTools(paths);
    javaJob(paths,tools,randomUUID(),marker.buildReceipt);
    const buildReceipt = paths.read(marker.buildReceipt);
    process.env.NODE_OPTIONS = '--require C:/__typeser_forbidden_parent_options.cjs';
    process.env.NODE_PATH = path.join(marker.originalRoot,'node_modules');
    process.env.JAVA_TOOL_OPTIONS = '-javaagent:C:/__typeser_forbidden_parent_agent.jar';
    process.env.MAVEN_OPTS = '-Dtypeser.forbidden.parent.options=true';
    const scrubbed = ownedEnvironment(paths,tools);
    for (const name of ['NODE_OPTIONS','NODE_PATH','JAVA_TOOL_OPTIONS','MAVEN_OPTS']) assert.equal(scrubbed[name],undefined);
    capability = readFileSync(paths.file('secrets/launcher-control.key'),'ascii');
    assert.equal(/^[a-f0-9]{64}$/.test(capability),true);
    const checks = [];
    const evidence = {root:paths.root, node:process.execPath, dependencies:paths.dependencyPaths(), checks};
    const record = (name, detail = {}) => checks.push({name,status:'PASS',...detail});
    record('child_environment_excludes_poisoned_parent_node_java_and_maven_options');
    const freePort = async () => {
        const server = createServer();
        await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
        const port = server.address().port;
        await new Promise(resolve => server.close(resolve));
        return port;
    };
    for (const file of ['src/tooling/launcher-paths.ts','src/tooling/launcher-process.ts','src/tooling/quick-start.ts','src/tooling/vite-worker.ts','src/test/fixtures/launcher-worker.ts']) {
        const ast = parse(readFileSync(paths.file(file),'utf8'),{sourceType:'module',plugins:['typescript']});
        assert.equal(ast.program.body.some(node => node.type === 'VariableDeclaration' || node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'VariableDeclaration'),false,file);
    }
    record('no_new_module_variables');
    assert.throws(() => paths.file('../escape'),/invalid_relative_path/);
    assert.equal(paths.file('.my-projects/entry'), path.join(paths.root, '.my-projects', 'entry'));
    const link = '.local/verification/dangling-' + randomUUID();
    symlinkSync(paths.file('.local/verification/absent-' + randomUUID()),paths.file(link),'junction');
    try { assert.throws(() => paths.file(link + '/state.json'),/linked_path/); }
    finally { unlinkSync(path.join(paths.root,...link.split('/'))); }
    record('physical_paths_and_dangling_junction');
    const nested = '.local/verification/no-own-modules-' + randomUUID(); paths.mkdir(nested + '/common-resources');
    for (const file of ['pom.xml','common-resources/typeser-demo-apps.json','package.json']) writeFileSync(paths.file(nested + '/' + file),readFileSync(paths.file(file)),{flag:'wx'});
    assert.throws(() => new LauncherPaths(paths.file(nested)).dependencyPaths(),/own_dependency_missing/);
    record('parent_node_modules_not_used');
    const nestedPaths = new LauncherPaths(paths.file(nested));
    writeFileSync(nestedPaths.file('.npmrc'),'synthetic-private-fixture',{flag:'wx'});
    const configurationHash = nestedPaths.digest('.npmrc');
    assert.throws(() => assertBuildSettings(nestedPaths),/unexpected_project_settings/);
    assert.equal(nestedPaths.digest('.npmrc'),configurationHash); unlinkSync(nestedPaths.file('.npmrc'));
    nestedPaths.mkdir('.mvn'); assert.throws(() => assertBuildSettings(nestedPaths),/unexpected_project_settings/);
    rmdirSync(nestedPaths.file('.mvn'));
    nestedPaths.mkdir('.local/toolchains/.home');
    for (const [file,value] of [['npm-user.npmrc',''],['npm-global.npmrc',''],['maven-settings.xml','synthetic-obstructed-settings']]) writeFileSync(nestedPaths.file('.local/toolchains/.home/' + file),value,{flag:'wx'});
    assert.throws(() => assertBuildSettings(nestedPaths),/build_settings_obstructed/);
    const privateProfile = 'src/java-resources/application-lifecycle-' + randomUUID() + '.yml';
    writeFileSync(paths.file(privateProfile),'synthetic-private-profile',{flag:'wx'});
    try { assert.equal(Object.hasOwn(paths.inputs(),privateProfile),false); }
    finally { unlinkSync(paths.file(privateProfile)); }
    record('project_overrides_obstructed_settings_and_private_profiles_do_not_enter_managed_build');
    const foreign = createServer((_request,response) => response.end('foreign-retained'));
    await new Promise(resolve => foreign.listen(0,'127.0.0.1',resolve));
    const foreignPort = foreign.address().port;
    try {
        await assert.rejects(assertPortsFree(paths,[foreignPort]),/foreign_port_occupied/);
        assert.equal(await (await fetch(`http://127.0.0.1:${foreignPort}`)).text(),'foreign-retained');
    } finally { await new Promise(resolve => foreign.close(resolve)); }
    record('foreign_port_not_adopted_or_stopped');
    const foreign6 = createServer((_request,response) => response.end('foreign-ipv6-retained'));
    await new Promise((resolve,reject) => { foreign6.once('error',reject); foreign6.listen({port:0,host:'::1',ipv6Only:true},resolve); });
    const foreign6Port = foreign6.address().port;
    try {
        await assert.rejects(assertPortsFree(paths,[foreign6Port]),/foreign_port_occupied/);
        assert.equal(await (await fetch(`http://[::1]:${foreign6Port}`)).text(),'foreign-ipv6-retained');
    } finally { await new Promise(resolve => foreign6.close(resolve)); }
    record('ipv6_only_foreign_port_is_refused_and_listener_retained');
    const identity = await processIdentity(paths,process.pid);
    for (const change of [{root:paths.root + ' other'}, {identity:{...identity,created:String(BigInt(identity.created) + 1n)}},
        {identity:{...identity,executable:identity.executable + '.other'}}, {identity:{...identity,pid:2147483647}}]) {
        paths.mkdir('.local/launcher');
        const fake = {format:1,root:paths.root,runId:randomUUID(),pipe:paths.pipe(),identity,...change};
        paths.writeNew('.local/launcher/active.json',fake); const hash = paths.digest('.local/launcher/active.json');
        try { await assert.rejects(activeRun(paths),/active_owner_mismatch|active_identity_stale/); assert.equal(paths.digest('.local/launcher/active.json'),hash); }
        finally { unlinkSync(paths.file('.local/launcher/active.json')); }
    }
    record('stale_pid_creation_executable_and_root_refused_without_state_replacement');
    const fixtureJob = (coordinator,port,behavior) => ({label:'fixture-http',executable:tools.node.executablePath,
        args:[paths.file('src/test/fixtures/launcher-worker.ts'),'http',coordinator.runId,String(port),behavior],
        cwd:paths.root,env:ownedEnvironment(paths,tools),protocol:'ipc'});
    const coordinator = new LauncherCoordinator(paths,capability); coordinators.push(coordinator); await coordinator.listen();
    const port = await freePort();
    const worker = await coordinator.add(fixtureJob(coordinator,port,'normal'));
    coordinator.phase = 'running'; coordinator.save();
    const active = await activeRun(paths);
    const replies = await Promise.all(['start','start','status'].map(op => controlRun(paths,active,capability,op)));
    assert.ok(replies.every(reply => reply.ok && reply.runId === coordinator.runId && reply.workers.length === 1));
    assert.equal(worker.identity.pid,replies[0].workers[0].identity.pid);
    const denied = await controlRun(paths,active,'0'.repeat(64),'stop'); assert.equal(denied.ok,false);
    assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(),'owned-lifecycle-fixture');
    await assert.rejects(controlRun(paths,{...active,runId:randomUUID()},capability,'stop'),/control_response_invalid/);
    assert.equal(await worker.assertOwned(),'running');
    record('repeated_concurrent_start_and_wrong_capability_do_not_duplicate_or_stop',{pid:worker.identity.pid});
    const runCli = action => new Promise((resolve,reject) => {
        const child = spawn(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
            ['-NoProfile','-NonInteractive','-File',paths.file('scripts/toolchains/checkout.ps1'),action,'-Json'],
            {cwd:paths.root,windowsHide:true,stdio:['ignore','pipe','pipe']});
        let output = '';
        child.stdout.on('data',chunk => { output += chunk.toString('utf8'); });
        child.stderr.on('data',() => { /* No secret input is accepted by these fixture status/start calls. */ });
        const timer = setTimeout(() => reject(new Error('fixture CLI timed out; no force kill')),60000);
        child.once('error',reject); child.once('close',code => {
            clearTimeout(timer);
            try { resolve({code,data:JSON.parse(output)}); } catch { reject(new Error('fixture CLI response invalid')); }
        });
    });
    for (const action of ['status','start']) {
        const cli = await runCli(action);
        const cliEvidence = '.local/verification/launcher-cli-' + action + '-' + randomUUID() + '.json';
        paths.writeNew(cliEvidence,{action,...cli});
        assert.equal(cli.code,0,'Inspect ' + cliEvidence); assert.equal(cli.data.runId,coordinator.runId);
        assert.equal(cli.data.workers.length,1); assert.equal(cli.data.workers[0].identity.pid,worker.identity.pid);
    }
    record('real_powershell_status_and_repeated_start_use_private_key_and_same_owned_worker');
    const busy = new LauncherCoordinator(paths,capability);
    await assert.rejects(busy.listen(),/checkout_busy/);
    record('second_coordinator_cannot_claim_root_lease');
    const stopped = await controlRun(paths,active,capability,'stop'); assert.equal(stopped.phase,'stopped');
    await coordinator.finish();
    assert.equal(await processIdentity(paths,worker.identity.pid),null);
    record('owned_ipc_close_ack_and_real_exit');
    const hanging = new LauncherCoordinator(paths,capability); coordinators.push(hanging); await hanging.listen();
    const hangPort = await freePort(); const hang = await hanging.add(fixtureJob(hanging,hangPort,'hang'));
    await assert.rejects(hang.stop(capability,100),/owned_process_timeout/);
    assert.equal(await hang.assertOwned(),'running');
    assert.equal((await fetch(`http://127.0.0.1:${hangPort}`)).status,200);
    record('missing_close_ack_retains_live_child_without_force_kill');
    hang.child.send({command:'release',root:paths.root,runId:hanging.runId});
    await hang.event('closed',5000); await hang.exit(5000); await hanging.stop(); await hanging.finish();
    const spawnFixture = (port) => new Promise((resolve,reject) => {
        const child = spawn(tools.node.executablePath,[paths.file('src/test/fixtures/launcher-worker.ts'),'coordinator',randomUUID(),String(port)],
            {cwd:paths.root,env:ownedEnvironment(paths,tools),windowsHide:true,detached:true,stdio:['pipe','ignore','ignore','ipc']});
        detachedChildren.push(child);
        const timer = setTimeout(() => reject(new Error('fixture owner startup timeout; retained without kill')),20000);
        child.once('error',reject);
        child.once('message',message => { clearTimeout(timer); child.disconnect(); child.unref(); resolve(message); });
        child.stdin.end(JSON.stringify({capability}));
    });
    const detachedPort = await freePort(); const first = await spawnFixture(detachedPort); assert.equal(first.reused,false);
    const detachedActive = await activeRun(paths); const detachedPid = detachedActive.identity.pid;
    // The launching client has disconnected. The coordinator must remain its own owner.
    const second = await spawnFixture(detachedPort); assert.equal(second.reused,true); assert.equal(second.runId,first.runId);
    assert.equal((await controlRun(paths,detachedActive,capability,'status')).workers.length,1);
    assert.equal((await controlRun(paths,detachedActive,capability,'stop')).phase,'stopped');
    await new Promise(resolve => setTimeout(resolve,300));
    assert.equal(await processIdentity(paths,detachedPid),null);
    record('client_disconnect_and_second_start_reuse_verified_detached_owner');
    const jvm = new LauncherCoordinator(paths,capability); coordinators.push(jvm); await jvm.listen();
    const java = await jvm.add({label:'java-control-fixture',executable:tools.java.executablePath,
        args:['-Duser.home=' + paths.file('.local/toolchains/.home'),'-Dloader.main=p.dev.LauncherLifecycleProbe','-Dloader.path=' + paths.physical(buildReceipt.testClasses),'-cp',paths.physical(buildReceipt.artifact),
            'org.springframework.boot.loader.launch.PropertiesLauncher',jvm.runId],cwd:paths.root,env:ownedEnvironment(paths,tools),protocol:'stdin'});
    const before = Date.now(); await assert.rejects(java.stop(capability,5000),/stop_incomplete: journal_drain_unavailable/);
    assert.ok(Date.now() - before >= 300); assert.equal(await java.assertOwned(),'running');
    assert.ok(java.events.some(event => event.event === 'admission_drained' && event.journalComplete === false));
    assert.ok(!java.events.some(event => event.complete === true));
    record('real_java_stdin_waits_for_admitted_work_and_reports_journal_incomplete',{pid:java.identity.pid});
    // Dispose this no-Spring/no-DB test harness by closing its owned input, not by stopping any runtime JVM.
    await java.assertOwned(); java.child.stdin.end(); await java.exit(10000);
    await jvm.finish();
    const registryBytes = readFileSync(paths.file('common-resources/typeser-demo-apps.json'));
    const registry = JSON.parse(registryBytes);
    let base = 21000;
    for (; base <= 29000; base += 100) {
        const ports = [base+2,...[20,30,40,50,60,70].flatMap(offset => [base+offset,base+offset+1,base+offset+2])];
        try { await assertPortsFree(paths,ports); break; } catch (error) { if (!String(error).includes('foreign_port_occupied')) throw error; }
    }
    assert.ok(base <= 29000);
    registry.environments.dev.authoringPort = base+2;
    let index = 0;
    for (const app of Object.values(registry.applications)) app.targets.dev.entryPointId = base+20+10*index++;
    for (const [schema,item] of Object.entries(registry.schemas)) item.targets.dev.authOrigin = 'http://localhost:' +
        (Object.values(registry.applications).find(app => app.schema === schema && app.requestMode === 'auth').targets.dev.entryPointId + 1);
    const native = new LauncherCoordinator(paths,capability);
    coordinators.push(native);
    try {
        writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),JSON.stringify(registry,null,2));
        await native.listen();
        for (const job of viteJobs(paths,tools,native.runId)) await native.add(job);
        native.phase = 'running'; native.save();
        for (const app of Object.values(registry.applications)) assert.equal((await fetch('http://127.0.0.1:' + app.targets.dev.entryPointId)).status,200);
        await native.stop(); await native.stop(); await native.finish();
        for (const child of native.workers) assert.equal(await processIdentity(paths,child.identity.pid),null);
        record('six_real_vite_create_server_http_close_ack_and_exit',{ports:native.workers.map(w => w.events.find(e => e.event === 'ready').port)});
        assert.equal((await managedCommand(paths.root,'start',capability)).code,'DB_TARGET_PENDING');
        assert.equal((await managedCommand(paths.root,'status',capability)).phase,'not_running');
        record('product_start_refuses_before_database_bootstrap_without_owned_target');
    } finally { writeFileSync(paths.file('common-resources/typeser-demo-apps.json'),registryBytes); }
    assert.equal(await activeRun(paths),null);
    const command = javaJob(paths,tools,randomUUID(),marker.buildReceipt);
    assert.equal(command.protocol,'stdin'); assert.equal(command.cwd,paths.root);
    assert.equal(command.executable,tools.java.executablePath);
    assert.ok(command.args.includes('--spring.profiles.active=dev'));
    assert.ok(!command.args.some(value => value.includes(capability)));
    record('managed_java_command_requires_matching_owned_build_receipt_and_keeps_capability_out_of_argv');
    paths.writeNew('.local/verification/launcher-results-' + randomUUID() + '.json',{status:'PASS',...evidence,database:'not_connected',journalAcceptance:'not_proven'});
    console.log(`PASS: ${checks.length} lifecycle cases; real Vite and Java stdin fixtures; no database or existing process changes.`);
    } catch (failure) {
        // Failure cleanup is restricted to handles created by this no-DB fixture run. Assertions remain failures.
        for (const coordinator of coordinators) {
            if (!existsSync(paths.file('.local/launcher/active.json')) || paths.read('.local/launcher/active.json').runId !== coordinator.runId) continue;
            try {
                for (const worker of coordinator.workers) {
                    if (await worker.assertOwned() === 'exited') continue;
                    if (worker.job.label === 'java-control-fixture') { worker.child.stdin.end(); await worker.exit(10000); }
                    else if (worker.job.label === 'fixture-http') {
                        worker.child.send({command:'release',root:paths.root,runId:coordinator.runId});
                        await worker.event('closed',10000); await worker.exit(10000);
                    } else await worker.stop(coordinator.capability);
                }
                coordinator.phase = 'fixture_failed'; coordinator.detail = 'autonomous check failed; owned fixtures disposed through their native APIs';
                coordinator.save(); await coordinator.finish();
            } catch { console.error('Owned fixture cleanup incomplete; state retained without force kill.'); }
        }
        if (existsSync(paths.file('.local/launcher/active.json'))) {
            try {
                const active = await activeRun(paths);
                if (active && active.identity.parentPid === process.pid && detachedChildren.some(child => child.pid === active.identity.pid)) {
                    await controlRun(paths,active,capability,'stop');
                }
            } catch { console.error('Detached fixture owner retained without adoption or force kill.'); }
        }
        throw failure;
    }
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
