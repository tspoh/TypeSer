import {readFileSync, unlinkSync} from 'node:fs';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import * as path from 'node:path';
import {prepareSelectedLaunch, ownedEnvironment} from './quick-start.ts';
import type {LauncherPaths} from './launcher-paths.ts';
import type {SelectedBuildRequest} from './quick-start.ts';
import type {RuntimeActionRequest} from './runtime-scope.ts';
import {readLocalDevSettingsSnapshot} from './local-settings.ts';
import type {TargetProbeDescriptor, WorkerJob,OwnedProcess} from './launcher-process.ts';

export interface SelectedTargetProbeOwner {
    readonly paths:LauncherPaths;readonly runId:string;readonly directory:string;
    assertStartup():void;requireDiagnosticOwner():void;startup<T>(operation:()=>Promise<T>):Promise<T>;add(job:WorkerJob):Promise<OwnedProcess>;
}
export interface SelectedTargetObservation {
    expectedData: {target: {database: string; databaseOid: string; systemIdentifier: string}; settingsSha256: string};
    correlation: {root: string; runId: string; startRequestId: string; probeRequestId: string; frameSha256: string; nonce: string};
    evidence: {path: string; sha256: string};
    quickStartReady: false;
}

/** Internal headless stage only. It owns no user command, host, bootstrap or publication. */
export async function probeSelectedTarget(coordinator: SelectedTargetProbeOwner, selected: SelectedBuildRequest, receiptFile: string,
                                          startRequest: RuntimeActionRequest, probeRequestId=randomUUID(),
                                          nonce=randomBytes(16).toString('hex')): Promise<SelectedTargetObservation> {
    return coordinator.startup(async () => {
        try {
            const paths=coordinator.paths;
            coordinator.requireDiagnosticOwner();
            if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(probeRequestId)
                ||probeRequestId===startRequest.requestId||! /^[a-f0-9]{32}$/.test(nonce))throw new Error();
            const prepared=prepareSelectedLaunch(paths,receiptFile,selected,startRequest,coordinator.runId);
            const snapshot=readLocalDevSettingsSnapshot(paths.root);
            const runtime=prepared.runtime,build=prepared.build;
            if(build.runId===coordinator.runId)throw new Error();
            const framePath=coordinator.directory+'/selected-probe-'+probeRequestId+'.json';
            const artifactPath=path.relative(paths.root,build.artifact).replaceAll('\\','/');
            const receiptSha256=paths.digest(receiptFile);
            const frame={format:1,kind:'selected-target-probe',root:paths.root,runtimeRunId:coordinator.runId,probeRequestId,nonce,
                startRequest:runtime,build:{receiptPath:receiptFile,receiptSha256,buildRunId:build.runId},
                providerIdentity:build.providerIdentity,pinsetSha256:build.pinsetSha256,
                artifact:{path:artifactPath,sha256:build.artifactSha256},fullInputs:build.inputs,settingsSha256:snapshot.sha256};
            const bytes=Buffer.from(JSON.stringify(frame,null,2)+'\n','utf8');
            if(bytes.length>4194304 ||Object.keys(build.inputs).length>4096
                ||Buffer.byteLength(paths.root,'utf8')>4096||Object.keys(build.inputs).some(p=>Buffer.byteLength(p,'utf8')>512))throw new Error();
            coordinator.assertStartup();
            paths.writeNew(framePath,frame);
            const actual=readFileSync(paths.file(framePath));
            if(!actual.equals(bytes))throw new Error();
            const frameSha256=createHash('sha256').update(actual).digest('hex');
            const endpoint=runtime.run.database;
            if(!endpoint)throw new Error();
            const descriptor: TargetProbeDescriptor={root:paths.root,runId:coordinator.runId,startRequestId:runtime.requestId,
                probeRequestId,runScopeId:runtime.run.runScopeId,scopeId:runtime.run.scope.scopeId,
                registrySha256:runtime.run.scope.registrySha256,framePath,frameSha256,nonce,buildRunId:build.runId,
                receiptSha256,artifactSha256:build.artifactSha256,providerIdentity:build.providerIdentity,
                pinsetSha256:build.pinsetSha256,settingsSha256:snapshot.sha256,endpoint:{...endpoint}};
            const job: WorkerJob={label:'target-probe',executable:selected.provider.tools.java.executablePath,
                cwd:paths.root,protocol:'diagnostic',diagnostic:descriptor,env:ownedEnvironment(paths,selected.provider.tools),
                args:['-Dtypeser.launcher.entry=target-check2','-Dtypeser.launcher.managed=true',
                    '-Dtypeser.launcher.run-id='+coordinator.runId,'-Dtypeser.project-root='+paths.root,
                    '-Dspring.devtools.restart.enabled=false','-Djava.io.tmpdir='+paths.file('.local/tmp'),
                    '-Duser.home='+paths.file('.local/toolchains/.home'),'-jar',build.artifact,'--spring.profiles.active=dev']};
            coordinator.assertStartup();
            const worker=await coordinator.add(job);
            coordinator.requireDiagnosticOwner();
            const observed=worker.targetObservation();
            const current=prepareSelectedLaunch(paths,receiptFile,selected,startRequest,coordinator.runId);
            if(JSON.stringify(current)!==JSON.stringify(prepared)
                ||readLocalDevSettingsSnapshot(paths.root).sha256!==snapshot.sha256
                ||paths.digest(receiptFile)!==receiptSha256||paths.digest(framePath)!==frameSha256)throw new Error();
            coordinator.assertStartup();
            if(observed.status!=='observed'||!observed.target)throw new Error();
            const evidencePath=coordinator.directory+'/target-observation-'+probeRequestId+'.json';
            paths.writeNew(evidencePath,observed);
            coordinator.assertStartup();
            if(paths.digest(framePath)!==frameSha256)throw new Error();
            unlinkSync(paths.file(framePath));
            return {expectedData:{target:{...observed.target},settingsSha256:snapshot.sha256},
                correlation:{root:paths.root,runId:coordinator.runId,startRequestId:runtime.requestId,probeRequestId,frameSha256,nonce},
                evidence:{path:evidencePath,sha256:paths.digest(evidencePath)},quickStartReady:false};
        } catch {
            coordinator.assertStartup();
            throw new Error('selected_target_probe_refused');
        }
    });
}
