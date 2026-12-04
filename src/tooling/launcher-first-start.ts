import {spawn} from 'node:child_process';
import * as path from 'node:path';
import type {LauncherCoordinator} from './quick-start.ts';
import {AppCatalog} from './app-catalog.ts';
import {resolveApplication} from './app-registry.ts';
import {readLocalDevSettings} from './local-settings.ts';
import {localHttpFetch} from './application/local-http.mjs';

export interface PublicationObservation {
    confirmed: boolean; code: string; serverOutcome: string | null; sourceOutcome: string | null;
    observedInRun: boolean; evidenceId: string | null;
    database: {systemIdentifier: string; databaseOid: string; schema: string; revision: string; dbaRef: string|null; appUserRef: string|null; appUsers: number};
}
export interface FirstStartResult {
    status: 'complete' | 'attention'; code: string; observedAt: string;
    applications: {schema: string; configuratorUrl: string; applicationUrl: string; publication: PublicationObservation | null;
        source: string; runtime: {database: boolean; http: boolean; scenario: 'not_verified'}}[];
}

export async function openFirstStartUrl(coordinator: LauncherCoordinator,url: string): Promise<void> {
    coordinator.assertStartup();
    const parsed=new URL(url);
    if(parsed.protocol!=='http:' || parsed.hostname!=='localhost' || parsed.username || parsed.password
        || !coordinator.firstStartUrls.includes(url)) throw new Error('first_start_url_invalid');
    const system=process.env.SystemRoot;
    if(process.platform!=='win32' || !system) throw new Error('browser_handler_unavailable');
    const executable=path.join(system,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const child=spawn(executable,['-NoProfile','-NonInteractive','-File',coordinator.paths.file('src/tooling/launcher-process.ps1'),'-OpenUrl',url],
        {cwd:coordinator.paths.root,windowsHide:true,stdio:'ignore',env:{SystemRoot:system,WINDIR:system,PATH:path.join(system,'System32')}});
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await new Promise<void>((resolve,reject)=>{
            child.once('error',()=>reject(new Error('browser_handler_unavailable')));
            child.once('exit',code=>code===0?resolve():reject(new Error('browser_handler_unavailable')));
            timer=setTimeout(()=>reject(new Error('browser_handler_outcome_unknown: no force stop or second open was attempted')),15000);
        });
    } finally { clearTimeout(timer);child.unref(); }
    coordinator.assertStartup();
}

/** This observes the existing cookie/Origin/materializer flow; it never sends conf-save itself. */
export async function observeFirstStart(coordinator: LauncherCoordinator, timeoutMs=120000, pollMs=1000): Promise<FirstStartResult> {
    const paths=coordinator.paths;const registry = new AppCatalog(paths).combined.registry;
    const token=readLocalDevSettings(paths.root).TYPESER_DEPLOY_TOKEN;
    const applications=Object.keys(registry.schemas).filter(name=>registry.schemas[name].targets.dev).sort().map(schema=>{
        const dba=resolveApplication(registry,'dev',schema+'.dba');const app=resolveApplication(registry,'dev',registry.schemas[schema].primaryApplication ?? schema+'.app');
        return {schema,configuratorUrl:`http://localhost:${dba.target.entryPointId+1}/?token=1&first_start=${coordinator.runId}`,
            applicationUrl:`http://localhost:${app.target.entryPointId+1}/`,publication:null as PublicationObservation|null,
            source:'unconfirmed',runtime:{database:false,http:false,scenario:'not_verified' as const}};
    });
    coordinator.firstStartUrls=applications.map(app=>app.configuratorUrl);
    const result=(status: FirstStartResult['status'],code: string): FirstStartResult=>({status,code,observedAt:new Date().toISOString(),applications});
    const rootOrigin=`http://localhost:${registry.environments.dev.authoringPort}`;
    const read=async()=>{
        const response=await coordinator.startup(()=>localHttpFetch(rootOrigin+'/api/root/first-start-status?run_id='+coordinator.runId,
            {headers:{Origin:rootOrigin,'X-Deploy-Token':token},signal:AbortSignal.timeout(10000)}));
        if(!response.ok){try{await response.body?.cancel();}catch{}throw new Error('managed_status_unavailable');}
        const body=await response.json() as {ok: number;runId: string;configurations: Record<string,PublicationObservation>};
        coordinator.assertStartup();
        if(body.ok!==1 || body.runId!==coordinator.runId || !body.configurations
            || Object.keys(body.configurations).sort().join(',')!==applications.map(app=>app.schema).join(','))throw new Error('managed_status_invalid');
        for(const app of applications) {
            const observed=body.configurations[app.schema];
            if(!observed || typeof observed.confirmed!=='boolean' || typeof observed.observedInRun!=='boolean' || typeof observed.code!=='string')throw new Error('managed_status_invalid');
            app.publication=observed;app.source=observed.sourceOutcome??'unconfirmed';app.runtime.database=observed.confirmed;
        }
    };
    const complete=()=>applications.every(app=>app.publication?.confirmed && app.publication.observedInRun && ['not_required','synchronized'].includes(app.source));
    const knownFailure=()=>applications.some(app=>app.publication?.serverOutcome && !['pending','committed'].includes(app.publication.serverOutcome)
        || ['committed_ts_sync_failed','source_confirmation_unknown'].includes(app.source)
        || ['database_identity_or_revision_drift','snapshot_or_source_drift'].includes(app.publication?.code??'')
        || app.publication?.code.startsWith('source_') && app.publication.code!=='source_pending');
    try { await read(); }
    catch { coordinator.assertStartup();return result('attention','first_start_status_unknown'); }
    if(knownFailure())return result('attention','first_start_requires_reconciliation');
    if(!complete()) {
        // An old unresolved attempt is never started again by opening its route.
        if(applications.some(app=>app.publication?.code==='attempt_claimed_once'))return result('attention','first_start_outcome_unknown');
        for(const app of applications) {
            if(app.publication?.confirmed && app.publication.observedInRun)continue;
            try { await coordinator.startup(()=>openFirstStartUrl(coordinator,app.configuratorUrl)); }
            catch { coordinator.assertStartup();return result('attention','browser_unavailable_or_open_unconfirmed'); }
        }
        const deadline=Date.now()+timeoutMs;
        while(!complete()) {
            coordinator.assertStartup();
            if(Date.now()>=deadline)return result('attention','first_start_outcome_unknown');
            await new Promise<void>(resolve=>setTimeout(resolve,Math.min(pollMs,deadline-Date.now())));
            coordinator.assertStartup();
            try { await read(); }
            catch { coordinator.assertStartup();return result('attention','first_start_status_unknown'); }
            if(knownFailure())return result('attention','first_start_requires_reconciliation');
        }
    }
    for(const app of applications) {
        try {
            const response=await coordinator.startup(()=>localHttpFetch(app.applicationUrl,{redirect:'error',signal:AbortSignal.timeout(10000)}));
            try { app.runtime.http=response.status===200; }
            finally { try { await response.body?.cancel(); } catch {} }
        }
        catch { coordinator.assertStartup();return result('attention','runtime_http_unconfirmed'); }
    }
    return result(applications.every(app=>app.runtime.http)?'complete':'attention','prepared_observations_complete_journal_pending');
}
