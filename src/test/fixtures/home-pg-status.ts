/** Open local API wire shape. IDs are registry identities, never configuration names. */
export type PgComparison = {
    configuratorId: number
    available: boolean
    generatorInvalidated: boolean
    publicationPending: boolean
    platformDiffers: boolean | null
    configurationDiffers: boolean | null
    platformChangedFromFirstDev: boolean | null
}

export type PgStatus = {configurations: Record<string, Record<string, PgComparison>>}

export function parsePgStatus$(value$: unknown): PgStatus {
    if (!record$(value$) || !record$(value$.configurations)) throw new Error("Invalid PG comparison response.")
    for (const [id$, environments$] of Object.entries(value$.configurations)) {
        if (!/^[1-9]\d*$/.test(id$) || !record$(environments$)) throw new Error("Invalid PG configuration identity.")
        for (const [environment$, comparison$] of Object.entries(environments$)) {
            if (!["dev", "qa", "prod"].includes(environment$) || !record$(comparison$)
                || !Number.isInteger(comparison$.configuratorId)
                || typeof comparison$.available !== "boolean" || typeof comparison$.generatorInvalidated !== "boolean"
                || typeof comparison$.publicationPending !== "boolean"
                || !nullableBoolean$(comparison$.platformDiffers) || !nullableBoolean$(comparison$.configurationDiffers)
                || !nullableBoolean$(comparison$.platformChangedFromFirstDev)) throw new Error("Invalid PG comparison state.")
        }
    }
    return value$ as PgStatus
}

function record$(value$: unknown): value$ is Record<string, unknown> {
    return typeof value$ === "object" && value$ !== null && !Array.isArray(value$)
}

function nullableBoolean$(value$: unknown) { return value$ === null || typeof value$ === "boolean" }

export function pgComparisonCaption$(environment$: string, comparison$: PgComparison | undefined, error$: string) {
    const reasons$: string[] = []
    if (error$) reasons$.push(error$)
    else if (!comparison$) reasons$.push("No PG snapshot status for this configurator.")
    else if (comparison$.publicationPending) reasons$.push("Save to PG is unconfirmed or its snapshot index could not be updated. Repeat Save to PG after resolving the error.")
    else if (comparison$.generatorInvalidated) reasons$.push("The PG generator changed. Dev snapshots were deleted; run Save to PG again.")
    else if (!comparison$.available) reasons$.push("No saved PG snapshot. Run Save to PG for this environment.")
    if (reasons$.length) return {label$: environment$ === "dev" ? "p!" : "p! c!", tooltip$: "Comparison unavailable. " + reasons$.join(" ")}

    const flags$: string[] = []
    if (comparison$!.platformDiffers === null) {
        flags$.push("p!")
        reasons$.push("Platform: no valid dev baseline; run Save to PG in dev.")
    } else if (comparison$!.platformDiffers) {
        flags$.push("p!")
        reasons$.push("Platform differs from the latest successfully saved dev platform.")
    } else reasons$.push("Platform matches the latest successfully saved dev platform.")
    if (environment$ === "dev") {
        if (comparison$!.platformChangedFromFirstDev) {
            reasons$.push("Platform changed from the first valid dev snapshot of the current generator.")
        }
    } else if (comparison$!.configurationDiffers === null) {
        flags$.push("c!")
        reasons$.push("Configuration: no valid snapshot of this configuration in dev.")
    } else if (comparison$!.configurationDiffers) {
        flags$.push("c!")
        reasons$.push("Configuration differs from the saved dev configuration.")
    } else reasons$.push("Configuration matches dev.")
    return {label$: flags$.join(" "), tooltip$: reasons$.join("\n")}
}

export async function readPgStatus$(origin$: string, signal$: AbortSignal): Promise<{status$?: PgStatus, error$: string}> {
    try {
        const response$ = await fetch(new URL("/api/pg-status", origin$), {signal: signal$, cache: "no-store", credentials: "omit"})
        if (!response$.ok) return {error$: `PG comparison returned HTTP ${response$.status}.`}
        return {status$: parsePgStatus$(await response$.json()), error$: ""}
    } catch (error$) {
        return {error$: error$ instanceof Error && error$.name === "TimeoutError" ? "PG comparison request timed out." : "PG comparison is unavailable."}
    }
}
