import type {md_persistent} from "src/platform/metadata/metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import {isEmptyRef$, refGuid$} from "src/platform/runtime/impl-ref";
import {withRequestedUser$} from "src/platform/auth/requested-user";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import {resolveStandardPeriod$, sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import type {demo_sku, demo_warehouse} from "../md";
import {navigateAppRoute$, openObjectRef$} from "./commerce-format";

export type DemoRouteParameters$ = {
    readonly route_search_$?: string
}

export function readUrlSearchParams$(form$?: RuntimeForm<any>): URLSearchParams | null {
    const fromRoute$ = (form$?.parameters$ as DemoRouteParameters$ | undefined)?.route_search_$
    if (typeof fromRoute$ === "string" && fromRoute$.length > 0) {
        try {
            return new URLSearchParams(fromRoute$)
        } catch {
            return null
        }
    }
    if (typeof window === "undefined") return null
    try {
        return new URLSearchParams(window.location.search)
    } catch {
        return null
    }
}

export function parseRouteSearchParams$(parameters$: unknown): URLSearchParams | null {
    const raw$ = (parameters$ as DemoRouteParameters$ | undefined)?.route_search_$
    if (typeof raw$ !== "string" || !raw$.length) return null
    try {
        return new URLSearchParams(raw$)
    } catch {
        return null
    }
}

export function subscribeRouteSearchParams$(form$: RuntimeForm<any>, apply$: (params$: URLSearchParams) => void) {
    const dispose$ = form$.on_route_parameters_$(parameters$ => {
        const params$ = parseRouteSearchParams$(parameters$)
        if (params$) apply$(params$)
    })
    form$.on_dispose_$(dispose$)
}

export function resolveWarehouseFromParam$(warehouseType$: typeof demo_warehouse, raw$: string | null): Ref<demo_warehouse> | null {
    if (!raw$) return null
    const lower$ = raw$.trim().toLowerCase()
    if (lower$ === "north") return warehouseType$.getRef$(refGuid$(warehouseType$.north$))
    if (lower$ === "south") return warehouseType$.getRef$(refGuid$(warehouseType$.south$))
    if (lower$ === "west") return warehouseType$.getRef$(refGuid$(warehouseType$.west$))
    if (lower$ === "east") return warehouseType$.getRef$(refGuid$(warehouseType$.east$))
    if (/^[0-9a-f-]{36}$/i.test(raw$.trim())) return warehouseType$.getRef$(raw$.trim())
    return null
}

export function resolveWarehouseOrEmpty$(warehouseType$: typeof demo_warehouse, raw$: string | null): Ref<demo_warehouse> {
    return resolveWarehouseFromParam$(warehouseType$, raw$) ?? (warehouseType$.empty_value_$ as unknown as Ref<demo_warehouse>)
}

export function resolveSkuFromParam$(skuType$: typeof demo_sku, raw$: string | null): Ref<demo_sku> | null {
    if (!raw$) return null
    const lower$ = raw$.trim().toLowerCase()
    if (lower$ === "oats") return skuType$.getRef$(refGuid$(skuType$.oats$))
    if (lower$ === "tea") return skuType$.getRef$(refGuid$(skuType$.tea$))
    if (lower$ === "carton") return skuType$.getRef$(refGuid$(skuType$.carton$))
    if (/^[0-9a-f-]{36}$/i.test(raw$.trim())) return skuType$.getRef$(raw$.trim())
    return null
}

export function resolveSkuOrEmpty$(skuType$: typeof demo_sku, raw$: string | null): Ref<demo_sku> {
    return resolveSkuFromParam$(skuType$, raw$) ?? (skuType$.empty_value_$ as unknown as Ref<demo_sku>)
}

export function parseReportPeriodParam$(params$: URLSearchParams | null): sys_standard_period | null {
    if (!params$) return null
    const period$ = params$.get("period")?.trim().toLowerCase()
    if (period$ === "all") {
        return sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
    }
    const qMatch$ = /^q([1-4])-(\d{4})$/.exec(period$ ?? "")
    if (qMatch$) {
        const month$ = String((Number(qMatch$[1]) - 1) * 3 + 1).padStart(2, "0")
        return sys_standard_period.adjust_value$({
            variant$: sys_standard_period_variant.this_quarter$,
            anchor_date$: new Date(`${qMatch$[2]}-${month$}-15T00:00:00.000Z`),
        })
    }
    if (period$ && /^\d{4}-\d{2}$/.test(period$)) {
        return sys_standard_period.adjust_value$({
            variant$: sys_standard_period_variant.this_month$,
            anchor_date$: new Date(period$ + "-15T00:00:00.000Z"),
        })
    }
    if (period$ && /^\d{4}$/.test(period$)) {
        return sys_standard_period.adjust_value$({
            variant$: sys_standard_period_variant.this_year$,
            anchor_date$: new Date(period$ + "-06-15T00:00:00.000Z"),
        })
    }
    const beginRaw$ = params$.get("begin")?.trim()
    const endRaw$ = params$.get("end")?.trim()
    const beginDate$ = beginRaw$ && /^\d{4}-\d{2}-\d{2}$/.test(beginRaw$) ? new Date(beginRaw$ + "T00:00:00.000Z") : null
    const endDate$ = endRaw$ && /^\d{4}-\d{2}-\d{2}$/.test(endRaw$) ? new Date(endRaw$ + "T00:00:00.000Z") : null
    if (beginDate$ || endDate$) {
        return sys_standard_period.adjust_value$({
            variant$: sys_standard_period_variant.custom$,
            start_date$: beginDate$,
            end_date$: endDate$,
        })
    }
    return null
}

export function initialReportPeriod$(defaultControlMonth$ = true, form$?: RuntimeForm<any>): sys_standard_period {
    const parsed$ = parseReportPeriodParam$(readUrlSearchParams$(form$))
    if (parsed$) return parsed$
    return defaultControlMonth$
        ? sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.this_month$, anchor_date$: new Date("2025-01-15T00:00:00.000Z")})
        : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
}

export function encodePeriodQuery$(period$: unknown, warehouse$?: Ref<demo_warehouse> | null): string {
    const params$ = new URLSearchParams()
    const current$ = period$ instanceof sys_standard_period
        ? period$
        : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
    const {start_date$, end_date$} = resolveStandardPeriod$(current$)
    if (!start_date$ && !end_date$) {
        params$.set("period", "all")
    } else if (start_date$ && end_date$) {
        const sIso$ = start_date$.toISOString().slice(0, 10)
        const eIso$ = end_date$.toISOString().slice(0, 10)
        const sy$ = start_date$.getUTCFullYear(), sm$ = start_date$.getUTCMonth() + 1, sd$ = start_date$.getUTCDate()
        const ey$ = end_date$.getUTCFullYear(), em$ = end_date$.getUTCMonth() + 1, ed$ = end_date$.getUTCDate()
        const lastDay$ = new Date(Date.UTC(ey$, em$, 0)).getUTCDate()
        if (sy$ === ey$ && sm$ === em$ && sd$ === 1 && ed$ === lastDay$) {
            params$.set("period", `${sy$}-${String(sm$).padStart(2, "0")}`)
        } else if (sy$ === ey$ && sd$ === 1 && ed$ === lastDay$ && (sm$ === 1 || sm$ === 4 || sm$ === 7 || sm$ === 10) && em$ === sm$ + 2) {
            params$.set("period", `q${Math.floor((sm$ - 1) / 3) + 1}-${sy$}`)
        } else if (sy$ === ey$ && sm$ === 1 && sd$ === 1 && em$ === 12 && ed$ === 31) {
            params$.set("period", String(sy$))
        } else {
            params$.set("begin", sIso$)
            params$.set("end", eIso$)
        }
    } else {
        if (start_date$) params$.set("begin", start_date$.toISOString().slice(0, 10))
        if (end_date$) params$.set("end", end_date$.toISOString().slice(0, 10))
    }
    if (warehouse$ && !isEmptyRef$(warehouse$)) {
        params$.set("warehouse", refGuid$(warehouse$))
    }
    const q$ = params$.toString()
    return q$ ? `?${q$}` : ""
}

export function encodeAsOfQuery$(period$: unknown, warehouse$?: Ref<demo_warehouse> | null): string {
    const params$ = new URLSearchParams()
    const current$ = period$ instanceof sys_standard_period
        ? period$
        : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
    const {end_date$} = resolveStandardPeriod$(current$)
    params$.set("as_of", end_date$ ? end_date$.toISOString().slice(0, 10) : "current")
    if (warehouse$ && !isEmptyRef$(warehouse$)) {
        params$.set("warehouse", refGuid$(warehouse$))
    }
    return `?${params$.toString()}`
}

export function reportFilterLabel$(label$: string, ref$: Ref<md_persistent>): string {
    return isEmptyRef$(ref$) ? "" : " · " + label$ + ": " + (ref$.description$ || refGuid$(ref$))
}

export function directDocumentRoute$(ref$: Ref<md_persistent> | md_persistent | null | undefined, fallbackRoute$?: string): string | null {
    if (!ref$ || isEmptyRef$(ref$)) return fallbackRoute$ ?? null
    const type$ = ref$.metadata_$ as {route_path$?: string}
    if (!type$.route_path$ || type$.route_path$ === "-") return fallbackRoute$ ?? null
    return "/" + type$.route_path$ + "?open&row=" + encodeURIComponent(refGuid$(ref$))
}

export function refHref$(ref$: Ref<md_persistent> | md_persistent | null | undefined): string | null {
    const route$ = directDocumentRoute$(ref$)
    return route$ ? withRequestedUser$(route$) : null
}

export function RefDrillLink$({form$, refValue$, label$}: {form$: RuntimeForm<any>; refValue$: Ref<md_persistent> | null | undefined; label$?: string}) {
    if (!refValue$ || isEmptyRef$(refValue$)) return <>—</>
    const text$ = label$ || refValue$.description$ || String(refValue$)
    const href$ = refHref$(refValue$)
    return <a href={href$ ?? "#"} onClick={event$ => {
        if (event$.metaKey || event$.ctrlKey || event$.shiftKey || event$.altKey || event$.button !== 0) return
        event$.preventDefault()
        openObjectRef$(form$, refValue$)
    }}>{text$}</a>
}

export function RouteDrillLink$({form$, href$, label$}: {form$: RuntimeForm<any>; href$: string; label$: string}) {
    const route$ = withRequestedUser$(href$)
    return <a href={route$} onClick={event$ => {
        if (event$.metaKey || event$.ctrlKey || event$.shiftKey || event$.altKey || event$.button !== 0) return
        event$.preventDefault()
        navigateAppRoute$(form$, href$)
    }}>{label$}</a>
}

export function reportGuid$(params$: URLSearchParams | null, name$: string): string | null {
    const id$ = params$?.get(name$)
    return id$ && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id$) ? id$ : null
}

export function shareReportQuery$(form$: RuntimeForm<any>, query$: string, refs$: Record<string, Ref<md_persistent>> = {}) {
    const values$: Record<string, string | null> = {period: null, begin: null, end: null, as_of: null,
        warehouse: null, sku: null, customer: null, category: null, counterparty: null}
    for (const [name$, value$] of new URLSearchParams(query$)) values$[name$] = value$
    for (const [name$, ref$] of Object.entries(refs$)) if (!isEmptyRef$(ref$)) values$[name$] = refGuid$(ref$)
    form$.set_result_query_$(values$)
}
