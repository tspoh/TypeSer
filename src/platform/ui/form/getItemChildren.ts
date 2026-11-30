import {devSourceLink$} from "src/platform/ui/form/dev-source-link"
import {createElement, type ComponentType, type ReactElement, useEffect, useState} from "react"
import {DEV_JSX_MODULE_LOCATION_$, STORE_PATH} from "src/platform/core/constants"
import type {DevJsxModuleLocation} from "src/platform/ui/contracts/types-ui"
import styles from "src/platform/ui/form/getItemChildren.module.css"

export type CollectedFormItem$ = ComponentType<any> & {
    parent$?: unknown
    item_order_$?: number
    readonly [STORE_PATH]: object
}

export function getItemChildren$(item$: CollectedFormItem$ & {
    readonly form$: {readonly items$: Record<string, unknown>}
}): CollectedFormItem$[] {
    return (Object.values(item$.form$.items$) as CollectedFormItem$[])
        .filter(child$ => child$.parent$ === item$)
        .sort((left$, right$) => (left$.item_order_$ ?? 0) - (right$.item_order_$ ?? 0))
}

export function getItemJSX$<T extends ComponentType<any> & {readonly [STORE_PATH]: object}>(item$: T) {
    return (item$[STORE_PATH] as {jsx_$: ReactElement}).jsx_$
}

function DevJsxModuleLocations$({item$, class_names$}: {
    readonly item$: {readonly [STORE_PATH]: object, readonly class_name$?: string}
    readonly class_names$?: string
}) {
    const itemStore$ = item$[STORE_PATH] as {[DEV_JSX_MODULE_LOCATION_$]?: DevJsxModuleLocation[]}
    const sourceLocations$ = [...new Map((itemStore$[DEV_JSX_MODULE_LOCATION_$] ?? [])
        .map(location$ => [`${location$.name}:${location$.path}`, location$])).values()]
    itemStore$[DEV_JSX_MODULE_LOCATION_$] = sourceLocations$
    const [locations$, setLocations$] = useState(sourceLocations$)

    useEffect(() => {
        setLocations$(sourceLocations$)
        const classNames$ = [item$.class_name$, class_names$].filter(Boolean).join(" ")
        if (!classNames$) return
        const controller$ = new AbortController()
        const endpoint$ = new URL("/api/dev/css-locations", window.location.href)
        const runtimePort$ = Number(endpoint$.port)
        if (runtimePort$ % 10 === 1) endpoint$.port = String(runtimePort$ - 1)
        endpoint$.search = new URLSearchParams({classes: classNames$}).toString()
        void fetch(endpoint$, {signal: controller$.signal})
            .then(response$ => response$.ok ? response$.json() : undefined)
            .then(result$ => {
                const cssLocations$ = Array.isArray(result$?.locations$)
                    ? result$.locations$.filter((location$: unknown): location$ is DevJsxModuleLocation =>
                        !!location$ && typeof location$ === "object" &&
                        typeof (location$ as DevJsxModuleLocation).name === "string" &&
                        typeof (location$ as DevJsxModuleLocation).path === "string")
                    : []
                const nextLocations$ = [...new Map([...sourceLocations$, ...cssLocations$]
                    .map(location$ => [`${location$.name}:${location$.path}`, location$])).values()]
                itemStore$[DEV_JSX_MODULE_LOCATION_$] = nextLocations$
                setLocations$(nextLocations$)
            })
            .catch(error$ => {
                if (!(error$ instanceof DOMException && error$.name === "AbortError")) console.error(error$)
            })
        return () => controller$.abort()
    }, [item$.class_name$, class_names$])

    return createElement("div", {className: styles.devJsxModuleLocation},
        locations$.map((location$, index$) => createElement("span", {key: `${location$.name}:${location$.path}`},
            index$ ? " · " : "",
            createElement("a", {
                href: devSourceLink$(location$.path),
                target: "_blank",
                rel: "noreferrer",
                tabIndex: -1,
            }, location$.name),
        )),
    )
}

export function getItemsJSX$(item$: {
    readonly child_items_$: readonly CollectedFormItem$[]
    readonly [STORE_PATH]: object
}) {
    const children$ = item$.child_items_$.map(getItemJSX$)
    const devLocation$ = getDevItemLocationJSX$(item$)
    return devLocation$ ? [...children$, devLocation$] : children$
}

export function getDevItemLocationJSX$(item$: {
    readonly [STORE_PATH]: object
    readonly class_name$?: string
}, classNames$?: string) {
    if (!__IS_DEV__) return null
    const locations$ = (item$[STORE_PATH] as {[DEV_JSX_MODULE_LOCATION_$]?: DevJsxModuleLocation[]})[DEV_JSX_MODULE_LOCATION_$]
    if (!locations$?.length) return null
    return createElement(DevJsxModuleLocations$, {
        key: "dev-jsx-module-location",
        item$,
        class_names$: classNames$,
    })
}
