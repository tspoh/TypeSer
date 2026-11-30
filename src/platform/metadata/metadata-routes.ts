import {STORE_PATH} from "src/platform/core/constants"
import type {Md_root} from "src/platform/metadata/metadata"
import {metadataPresentation$} from "src/platform/metadata/metadata-representations"

type RoutedMetadata$ = Md_root & {readonly route_path$?: string}
type RouteStorage$ = {resolved_route_path$?: string}

function routePathFromPresentation$(metadata$: Md_root): string {
    const presentation$ = metadataPresentation$(metadata$)
    const segment$ = presentation$
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
    if (!segment$ || /^\d+$/.test(segment$)) {
        throw new Error(`Cannot derive route path from metadata presentation: ${presentation$ || "<empty>"}`)
    }
    return `/${segment$}`
}

export function initRoutePath$(metadata$: Md_root) {
    if ((metadata$ as RoutedMetadata$).route_path$?.trim() !== "-") return
    const storage$ = (metadata$ as unknown as {[STORE_PATH]: RouteStorage$})[STORE_PATH]
    storage$.resolved_route_path$ = routePathFromPresentation$(metadata$)
}

export function materializedRoutePath$(metadata$: Md_root): string | undefined {
    const configured$ = (metadata$ as RoutedMetadata$).route_path$?.trim()
    if (!configured$) return undefined
    if (configured$ !== "-") return configured$
    const resolved$ = (metadata$ as unknown as {[STORE_PATH]: RouteStorage$})[STORE_PATH].resolved_route_path$
    if (!resolved$) throw new Error(`Automatic route path is not initialized for ${metadata$.name}`)
    return resolved$
}
