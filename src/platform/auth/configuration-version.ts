/** Publication counters are issued by PostgreSQL, never compiled into application metadata. */
export type ConfigurationVersion$ = {
    readonly pg_version: string
    readonly deploy_version: string
    readonly ready: boolean
    readonly enforced: boolean
}

export function readConfigurationVersion$(value$: unknown): ConfigurationVersion$ | undefined {
    if (!value$ || typeof value$ !== "object" || Array.isArray(value$)) return undefined
    const version$ = value$ as Partial<ConfigurationVersion$>
    const counter$ = (value$: unknown): value$ is string => typeof value$ === "string"
        && /^(0|[1-9][0-9]{0,18})$/.test(value$) && BigInt(value$) <= 9223372036854775807n
    if (!counter$(version$.pg_version) || !counter$(version$.deploy_version)
        || typeof version$.ready !== "boolean" || typeof version$.enforced !== "boolean"
        || version$.ready && (version$.pg_version === "0" || version$.deploy_version === "0")) return undefined
    return Object.freeze({pg_version: version$.pg_version, deploy_version: version$.deploy_version, ready: version$.ready, enforced: version$.enforced})
}

export function configurationVersionFromHeader$(header$: string | null): ConfigurationVersion$ | undefined {
    if (!header$) return undefined
    try { return readConfigurationVersion$(JSON.parse(header$)) } catch { return undefined }
}

export function sameConfigurationVersion$(left$: ConfigurationVersion$, right$: ConfigurationVersion$): boolean {
    return left$.pg_version === right$.pg_version && left$.deploy_version === right$.deploy_version
}

export function configurationVersionQuery$(version$: unknown): string {
    const parsed$ = readConfigurationVersion$(version$)
    return parsed$?.enforced ? `pg_version=${parsed$.pg_version}&deploy_version=${parsed$.deploy_version}` : ""
}
