import {devSourceLink$} from "src/platform/ui/form/dev-source-link"
import {useEffect, useState} from "react"
import {DEV_JSX_MODULE_LOCATION_$} from "src/platform/core/constants"
import type {DevJsxModuleLocation} from "src/platform/ui/contracts/types-ui"
import styles from "src/platform/ui/form/RuntimeRenderError.module.css"

export function RuntimeRenderError({error$, location$}: {error$: unknown, location$?: DevJsxModuleLocation[]}) {
    const message$ = error$ instanceof Error ? `${error$.name}: ${error$.message}` : String(error$)
    const errorLocation$ = error$ instanceof Error
        ? (error$ as unknown as Record<PropertyKey, unknown>)[DEV_JSX_MODULE_LOCATION_$]
        : undefined
    const errorSource$ = Array.isArray(errorLocation$)
        ? (errorLocation$ as DevJsxModuleLocation[]).find(location$ => location$.name === "src")?.path
        : undefined
    const source$ = location$?.find(location$ => location$.name === "src")?.path
    const [resolvedLocation$, setResolvedLocation$] = useState(errorSource$ ?? source$)

    useEffect(() => {
        if (errorSource$) {
            setResolvedLocation$(errorSource$)
            return
        }
        setResolvedLocation$(source$)
        if (!__IS_DEV__ || !(error$ instanceof Error)) return
        const frame$ = error$.stack?.split("\n").map(line$ =>
            line$.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)\)?$/),
        ).find(Boolean)
        if (!frame$) return
        const moduleUrl$ = new URL(frame$[1])
        const controller$ = new AbortController()
        const parameters$ = new URLSearchParams({
            module: `${moduleUrl$.pathname}${moduleUrl$.search}`,
            line: frame$[2],
            column: frame$[3],
        })
        void fetch(`/__dev/source-location?${parameters$}`, {signal: controller$.signal})
            .then(response$ => response$.ok ? response$.json() : undefined)
            .then(result$ => {
                if (typeof result$?.location$ === "string") setResolvedLocation$(result$.location$)
            })
            .catch(fetchError$ => {
                if (fetchError$ instanceof DOMException && fetchError$.name === "AbortError") return
                console.error(fetchError$)
            })
        return () => controller$.abort()
    }, [error$, errorSource$, source$])

    const href$ = __IS_DEV__ && resolvedLocation$
        ? devSourceLink$(resolvedLocation$)
        : undefined

    return <div className={styles.error} role="alert">
        <strong>Render error</strong>
        <pre>{message$}</pre>
        {href$ && <a href={href$} target="_blank" rel="noreferrer">Open in IntelliJ IDEA</a>}
    </div>
}
