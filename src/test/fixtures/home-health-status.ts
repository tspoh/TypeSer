export type HealthStatusRead = {
    version$: bigint | null
    error$: string
    apps$?: Record<string, unknown>
}

export type JsSourceStatus = {apps$: Record<string, {changed: boolean | null, error: string}>, error$: string}

export async function readJsSourceStatus$(environment$: string, health$: HealthStatusRead, signal$: AbortSignal): Promise<JsSourceStatus> {
    const url$ = new URL('http://localhost:15002/api/root/js-source-status')
    url$.searchParams.set('environment', environment$)
    for (const [id$, app$] of Object.entries(health$.apps$ ?? {})) {
        if (!record$(app$) || app$.js === null) continue
        url$.searchParams.append('publication', `${id$}:${typeof app$.gitSha === 'string' ? app$.gitSha : ''}`)
    }
    if (!url$.searchParams.has('publication')) return {apps$:{}, error$:'No publication identities are available.'}
    try {
        const response$ = await fetch(url$, {signal:signal$, cache:'no-store', credentials:'omit'})
        if (!response$.ok) throw new Error(`Git source comparison returned HTTP ${response$.status}.`)
        const result$: unknown = await response$.json()
        if (!record$(result$) || !record$(result$.apps)) throw new Error('Invalid Git source comparison response.')
        for (const comparison$ of Object.values(result$.apps)) {
            if (!record$(comparison$) || comparison$.changed !== null && typeof comparison$.changed !== 'boolean' || typeof comparison$.error !== 'string') {
                throw new Error('Invalid Git source comparison state.')
            }
        }
        return {apps$:result$.apps as JsSourceStatus['apps$'], error$:''}
    } catch (error$) {
        return {apps$:{}, error$:error$ instanceof Error ? error$.message : 'Git source comparison is unavailable.'}
    }
}

function record$(value$: unknown): value$ is Record<string, unknown> {
    return typeof value$ === "object" && value$ !== null && !Array.isArray(value$)
}

function counter$(value$: unknown): value$ is string { return typeof value$ === "string" && /^(0|[1-9]\d*)$/.test(value$) }

export function parseHealthStatus$(status$: unknown): HealthStatusRead {
    if (!record$(status$) || typeof status$.java !== "string" || !/^[1-9]\d*$/.test(status$.java)) {
        return {version$: null, error$: "Health status does not contain a Java build version."}
    }
    return {version$: BigInt(status$.java), error$: "", apps$: record$(status$.apps) ? status$.apps : undefined}
}

export async function readHealthStatus$(origin$: string, signal$: AbortSignal): Promise<HealthStatusRead> {
    try {
        const response$ = await fetch(new URL("/api/health-status", origin$), {signal: signal$, cache: "no-store", credentials: "omit"})
        if (!response$.ok) return {version$: null, error$: `Health status returned HTTP ${response$.status}.`}
        return parseHealthStatus$(await response$.json())
    } catch (error$) {
        return {version$: null, error$: error$ instanceof Error && error$.name === "TimeoutError"
            ? "Health status request timed out." : "Health status is unavailable."}
    }
}

export function jsReadinessCaption$(id$: number, health$: HealthStatusRead, sources$?: JsSourceStatus) {
    if (health$.error$) return {label$: "(?)", tooltip$: `JS readiness is unknown. ${health$.error$}`}
    const app$ = health$.apps$?.[id$]
    if (record$(app$) && app$.js === null) return {label$: "", tooltip$: ""}
    if (!record$(app$) || !counter$(app$.js) || !counter$(app$.pg) || !counter$(app$.jsPg) || typeof app$.ready !== "boolean") {
        return {label$: "(?)", tooltip$: `${id$}: JS readiness is unknown. The health API does not report publication readiness.`}
    }
    const versions$ = `JS ${app$.js}; PG ${app$.pg}; JS PG ${app$.jsPg}.`
        + (typeof app$.publishedAt === 'string' ? ` Published: ${app$.publishedAt}.` : '')
        + (typeof app$.gitSha === 'string' ? ` Git: ${app$.gitSha}.` : '')
    if (app$.ready) {
        const source$ = sources$?.apps$[id$]
        if (sources$ && (sources$.error$ || !source$ || source$.changed === null)) return {
            label$:'(?)', tooltip$:`${id$}: JS is compatible with PG. ${versions$}\nSource comparison unavailable. ${sources$.error$ || source$?.error || 'No source comparison result.'}`,
        }
        if (source$?.changed) return {label$:'(js!)', tooltip$:`${id$}: Platform or configuration sources differ from the last publication. ${versions$}`}
        return {label$: "(js)", tooltip$: `${id$}: JS publication is ready. ${versions$}`}
    }
    const reason$ = app$.pg === "0" ? "PG configuration has not been published."
        : app$.js === "0" ? "JS bundle has not been published."
        : app$.jsPg !== app$.pg ? `JS was built for PG ${app$.jsPg}; current PG is ${app$.pg}.`
        : "JS publication is not ready."
    return {label$: "(js!!!)", tooltip$: `${id$}: ${reason$} ${versions$}\nThe configuration is being updated. Please try again later.`}
}

export function configurationJsCaption$(ids$: number[], health$: HealthStatusRead, sources$?: JsSourceStatus) {
    const captions$ = ids$.map(id$ => jsReadinessCaption$(id$, health$, sources$));
    return {
        label$: captions$.some(caption$ => caption$.label$ === '(js!!!)') ? '(js!!!)'
            : captions$.some(caption$ => caption$.label$ === '(js!)') ? '(js!)'
            : captions$.some(caption$ => caption$.label$ !== '(js)') ? '(?)' : '(js)',
        tooltip$: 'Publish all configuration sites sequentially, excluding assets and authentication.\n'
            + captions$.map(caption$ => caption$.tooltip$).join('\n'),
    };
}
