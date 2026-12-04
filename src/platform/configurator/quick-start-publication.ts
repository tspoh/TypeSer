import type {Md_root} from "src/platform/metadata/metadata";
import {buildPostgresConfigurationPayload$,ConfigurationSaveError$,saveConfigurationToPg} from "src/platform/configurator/save-to-pg";
import {saveConfigurationToTs,saveSitesToTs} from "src/platform/configurator/save-to-ts";
import type {MetadataSaveRows,MetadataFieldTypeValidator} from "src/platform/configurator/save-to-ts";

export type FirstPreparationResult$ = {phase$: "reload_required", checkpoint$: string} | {phase$: "complete", code$: string}
type PreparationStatus$ = {ok: 1, runId: string, schema: string,
    preparation: {phase: string, completedSourceStep: string, code: string},
    publication: {confirmed: boolean, observedInRun: boolean}}
type PreparationPending$ = {ok: 1, runId: string, schema: string, code: "observation_changed"}

/** An advisory navigation checkpoint, never authorization or compiled-model evidence. */
export function firstStartNavigation$(url$: URL): {runId$: string, checkpoint$?: string} | undefined {
    const runId$=url$.searchParams.get("first_start")
    if (!runId$ || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId$)) return
    const checkpoint$=url$.searchParams.get("first_start_after"), parts$=checkpoint$?.split("/")
    if (parts$?.length===3 && parts$[0]===runId$ && /^[a-z][a-z0-9_]{0,62}$/.test(parts$[1]) && ["ts","sites"].includes(parts$[2])) return {runId$,checkpoint$:checkpoint$!}
    return {runId$}
}

/** One owned source attempt; reloads resume confirmed successors and never replay a write. */
export async function firstStartPublication$(configuration$: Md_root, schema$: string, runId$: string, tree$: MetadataSaveRows,
        validateFieldType$?: MetadataFieldTypeValidator, loadedAfter$?: string): Promise<FirstPreparationResult$> {
    if (!__IS_DEV__ || firstStartNavigation$(new URL("http://localhost/?first_start="+runId$))?.runId$!==runId$) throw new ConfigurationSaveError$("Invalid managed first-start request","not_started")
    const payload$=buildPostgresConfigurationPayload$(configuration$,schema$,[]).payload$
    let sawSourceRunning$=false
    async function status$(): Promise<PreparationStatus$ | PreparationPending$> {
        const response$=await fetch("/api/dba/first-start/status",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Deploy-Token":__DEV_TOKEN__},body:JSON.stringify({runId:runId$,payload:payload$})})
        if (!response$.ok) {
            try { void response$.body?.cancel()?.catch?.(() => {}) } catch {}
            throw new ConfigurationSaveError$("First preparation status is unconfirmed","reconcile_required")
        }
        const result$=await response$.json() as PreparationStatus$ | PreparationPending$
        if (result$.ok!==1 || result$.runId!==runId$ || result$.schema!==schema$) throw new ConfigurationSaveError$("First preparation status binding changed","reconcile_required")
        if ("code" in result$) {
            if (result$.code!=="observation_changed" || "preparation" in result$ || "publication" in result$) throw new ConfigurationSaveError$("Invalid pending preparation observation","reconcile_required")
            return result$
        }
        if (!result$.preparation || !result$.publication
                || typeof result$.preparation.code!=="string" || !["","ts","sites"].includes(result$.preparation.completedSourceStep)
                || !["not_attempted","confirmed","ts_running","ts_done","sites_running","sites_done","pg_running","pg_done","complete","attention"].includes(result$.preparation.phase)
                || typeof result$.publication.confirmed!=="boolean" || typeof result$.publication.observedInRun!=="boolean") throw new ConfigurationSaveError$("First preparation status binding changed","reconcile_required")
        return result$
    }
    async function settled$(): Promise<PreparationStatus$> {
        const deadline$=Date.now()+120000
        for (;;) {
            const current$=await status$()
            if ("code" in current$) sawSourceRunning$=true
            else {
                if (!["ts_running","sites_running","pg_running"].includes(current$.preparation.phase)) return current$
                if (current$.preparation.phase!=="pg_running") sawSourceRunning$=true
            }
            if (Date.now()>=deadline$) throw new ConfigurationSaveError$("First preparation is still unconfirmed; no write was repeated","reconcile_required")
            await new Promise<void>(resolve$=>setTimeout(resolve$,1000))
        }
    }
    function reload$(current$: PreparationStatus$): FirstPreparationResult$ | undefined {
        const step$=current$.preparation.completedSourceStep
        if (!["ts_done","sites_done"].includes(current$.preparation.phase) || !["ts","sites"].includes(step$)) return
        const checkpoint$=runId$+"/"+schema$+"/"+step$
        if (loadedAfter$!==checkpoint$ || sawSourceRunning$) return {phase$:"reload_required",checkpoint$}
    }
    let current$=await settled$()
    if (current$.preparation.phase==="confirmed") {
        const response$=await fetch("/api/dba/first-start",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Deploy-Token":__DEV_TOKEN__},body:JSON.stringify({runId:runId$,payload:payload$})})
        let reused$
        if (response$.ok) reused$ = await response$.json()
        else { try { void response$.body?.cancel()?.catch?.(() => {}) } catch {} }
        if (reused$?.ok!==1 || reused$.action!=="reuse") throw new ConfigurationSaveError$("Current publication reuse is unconfirmed","reconcile_required")
        return {phase$:"complete",code$:"already_confirmed"}
    }
    const refresh$=reload$(current$)
    if (refresh$) return refresh$
    if (current$.preparation.phase==="not_attempted") {
        let failure$: unknown
        try {await saveConfigurationToTs(configuration$,tree$,validateFieldType$,{runId$})} catch(error$) {failure$=error$}
        current$=await settled$()
        const fresh$=reload$(current$)
        if (fresh$ && current$.preparation.phase==="ts_done") return fresh$
        throw new ConfigurationSaveError$("TS result is not confirmed; no source save was repeated"+(failure$ instanceof Error ? ": "+failure$.message : ""),"reconcile_required")
    }
    if (current$.preparation.phase==="ts_done") {
        let failure$: unknown
        try {await saveSitesToTs(configuration$,tree$,{runId$})} catch(error$) {failure$=error$}
        current$=await settled$()
        const fresh$=reload$(current$)
        if (fresh$ && current$.preparation.phase==="sites_done") return fresh$
        throw new ConfigurationSaveError$("Sites result is not confirmed; no source save was repeated"+(failure$ instanceof Error ? ": "+failure$.message : ""),"reconcile_required")
    }
    if (current$.preparation.phase==="sites_done") {
        let failure$: unknown
        try {await saveConfigurationToPg(configuration$,schema$,{firstPublicationOnly$:true,firstStartRun$:runId$})} catch(error$) {failure$=error$}
        current$=await settled$()
        if (current$.preparation.phase==="complete" && current$.publication.confirmed && current$.publication.observedInRun) return {phase$:"complete",code$:"confirmed_current"}
        if (failure$ instanceof ConfigurationSaveError$) throw failure$
        throw new ConfigurationSaveError$("PG/source outcome is unconfirmed. First publication was not repeated.","reconcile_required")
    }
    if (current$.preparation.phase==="complete" && current$.publication.confirmed && current$.publication.observedInRun) return {phase$:"complete",code$:"confirmed_current"}
    throw new ConfigurationSaveError$("First preparation requires attention: "+current$.preparation.code,"reconcile_required")
}
