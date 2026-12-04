/** Source completion is reported separately from the acknowledged database COMMIT. */
export async function publicationSourceResult$(evidence$: {publication_evidence_id?: string; publication_run_id?: string}, outcome$: "not_required" | "synchronized" | "committed_ts_sync_failed"): Promise<void> {
    if (!evidence$.publication_evidence_id || !evidence$.publication_run_id) throw new Error("Committed source evidence is missing")
    const response$=await fetch("/api/dba/first-start/source",{method:"POST",headers:{"Content-Type":"application/json","X-Deploy-Token":__DEV_TOKEN__},
        body:JSON.stringify({runId:evidence$.publication_run_id,evidenceId:evidence$.publication_evidence_id,outcome:outcome$})})
    if (!response$.ok) {
        try { void response$.body?.cancel()?.catch?.(() => {}) } catch {}
        throw new Error("Source confirmation is unconfirmed; do not repeat the database publication")
    }
    if ((await response$.json()).ok!==1) throw new Error("Source confirmation is unconfirmed; do not repeat the database publication")
}
