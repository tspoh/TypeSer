import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {sys_ui_f_item} from "src/platform/ui/model/ui-items"
import type {md_object, Md_root} from "src/platform/metadata/metadata"
import {formApplicationContext$} from "src/platform/runtime/application-context"

export type BrowserSettingsStorage$ = Pick<Storage, "getItem" | "setItem" | "removeItem">

export type BrowserListQueryOverride$ = {
    readonly user_setting_id$: string
    readonly payload$: unknown
}

export type BrowserListGroupingState$ = {
    readonly representation$: "list" | "tree"
    readonly structure$?: BrowserListQueryOverride$
}

export type BrowserListSettingsPayload$ = {
    readonly version$: 1
    readonly column_geometry$?: Readonly<Record<string, number>>
    readonly column_order$?: readonly string[]
    readonly hidden_columns$?: readonly string[]
    readonly shown_columns$?: readonly string[]
    readonly appearance$?: BrowserListQueryOverride$
    readonly filter$?: BrowserListQueryOverride$
    readonly order$?: BrowserListQueryOverride$
    readonly group$?: BrowserListGroupingState$
}

export type BrowserListSettingsAddress$ = {
    readonly configuration$: string
    readonly site$: string
    readonly real_user$: string
    readonly form$: string
    readonly item$: string
}

export type BrowserListSettingsSnapshot$ = {
    readonly generation$: number
    readonly payload$?: BrowserListSettingsPayload$
}

export type BrowserListSettingsReadResult$ = {
    readonly available$: boolean
    readonly snapshot$: BrowserListSettingsSnapshot$
    readonly repaired$: boolean
    readonly error$?: unknown
}

export type BrowserListSettingsWriteResult$ = {
    readonly saved$: boolean
    readonly conflict$: boolean
    readonly generation$: number
    readonly error$?: unknown
}

export function browserListSettingsHaveOverrides$(payload$: BrowserListSettingsPayload$ | undefined) {
    return !!(payload$?.column_geometry$ || payload$?.column_order$ || payload$?.hidden_columns$ || payload$?.shown_columns$ ||
        payload$?.appearance$ || payload$?.filter$ || payload$?.order$ || payload$?.group$)
}

function isRecord$(value$: unknown): value$ is Record<string, unknown> {
    return !!value$ && typeof value$ === "object" && !Array.isArray(value$)
}

function stableIdentity$(value$: unknown): value$ is string {
    return typeof value$ === "string" && value$.length > 0 && value$.length <= 256 && !/[\u0000-\u001f]/.test(value$)
}

function uuidIdentity$(value$: unknown): value$ is string {
    return typeof value$ === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value$)
}

function decodeStringArray$(value$: unknown): string[] | undefined {
    if (!Array.isArray(value$) || value$.length > 512) return
    const result$: string[] = []
    const seen$ = new Set<string>()
    for (const item$ of value$) {
        if (!stableIdentity$(item$) || seen$.has(item$)) return
        seen$.add(item$)
        result$.push(item$)
    }
    return result$
}

function decodeGeometry$(value$: unknown): Record<string, number> | undefined {
    if (!isRecord$(value$) || Object.keys(value$).length > 512) return
    const result$: Record<string, number> = {}
    for (const [identity$, offset$] of Object.entries(value$)) {
        if (!stableIdentity$(identity$) || typeof offset$ !== "number" || !Number.isFinite(offset$) ||
            Math.abs(offset$) > 4096) return
        if (Math.abs(offset$) >= .001) result$[identity$] = offset$
    }
    return result$
}

/** Earlier persisted wire keys stay literal across property mangling. */
function legacyWireValue$(value$: Record<string, unknown>, key$: string): unknown {
    return value$[key$ + "$"]
}

function decodeQueryOverride$(value$: unknown): BrowserListQueryOverride$ | undefined {
    if (!isRecord$(value$)) return
    const stable$ = "user_setting_id" in value$
    const identity$ = stable$ ? value$.user_setting_id : legacyWireValue$(value$, "user_setting_id")
    const payload$ = stable$ ? value$.payload : legacyWireValue$(value$, "payload")
    const payloadKey$ = stable$ ? "payload" : ["payload", ""].join("$")
    if (!uuidIdentity$(identity$) || !(payloadKey$ in value$)) return
    return {user_setting_id$: identity$, payload$}
}

function decodeGroupingState$(value$: unknown): BrowserListGroupingState$ | undefined {
    if (!isRecord$(value$)) return
    const stable$ = "representation" in value$
    const representation$ = stable$ ? value$.representation : legacyWireValue$(value$, "representation")
    const structureValue$ = stable$ ? value$.structure : legacyWireValue$(value$, "structure")
    if (representation$ !== "list" && representation$ !== "tree") return
    const structure$ = structureValue$ === undefined ? undefined : decodeQueryOverride$(structureValue$)
    if (structureValue$ !== undefined && !structure$) return
    return {representation$: representation$, ...(structure$ ? {structure$} : {})}
}

function decodePayload$(value$: unknown): BrowserListSettingsPayload$ | undefined {
    if (!isRecord$(value$)) return
    const stable$ = "version" in value$
    if (stable$ ? value$.version !== 2 : legacyWireValue$(value$, "version") !== 1) return
    const columnGeometryValue$ = stable$ ? value$.column_geometry : legacyWireValue$(value$, "column_geometry")
    const columnOrderValue$ = stable$ ? value$.column_order : legacyWireValue$(value$, "column_order")
    const hiddenColumnsValue$ = stable$ ? value$.hidden_columns : legacyWireValue$(value$, "hidden_columns")
    const shownColumnsValue$ = stable$ ? value$.shown_columns : legacyWireValue$(value$, "shown_columns")
    const appearanceValue$ = stable$ ? value$.appearance : undefined
    const filterValue$ = stable$ ? value$.filter : legacyWireValue$(value$, "filter")
    const orderValue$ = stable$ ? value$.order : legacyWireValue$(value$, "order")
    const groupValue$ = stable$ ? value$.group : legacyWireValue$(value$, "group")
    const columnGeometry$ = columnGeometryValue$ === undefined ? undefined : decodeGeometry$(columnGeometryValue$)
    const columnOrder$ = columnOrderValue$ === undefined ? undefined : decodeStringArray$(columnOrderValue$)
    const hiddenColumns$ = hiddenColumnsValue$ === undefined ? undefined : decodeStringArray$(hiddenColumnsValue$)
    const shownColumns$ = shownColumnsValue$ === undefined ? undefined : decodeStringArray$(shownColumnsValue$)
    const appearance$ = appearanceValue$ === undefined ? undefined : decodeQueryOverride$(appearanceValue$)
    const filter$ = filterValue$ === undefined ? undefined : decodeQueryOverride$(filterValue$)
    const order$ = orderValue$ === undefined ? undefined : decodeQueryOverride$(orderValue$)
    const group$ = groupValue$ === undefined ? undefined : decodeGroupingState$(groupValue$)
    if (columnGeometryValue$ !== undefined && !columnGeometry$ ||
        columnOrderValue$ !== undefined && !columnOrder$ ||
        hiddenColumnsValue$ !== undefined && !hiddenColumns$ ||
        shownColumnsValue$ !== undefined && !shownColumns$ ||
        appearanceValue$ !== undefined && !appearance$ || filterValue$ !== undefined && !filter$ || orderValue$ !== undefined && !order$ ||
        groupValue$ !== undefined && !group$ || hiddenColumns$?.some(identity$ => shownColumns$?.includes(identity$))) return
    return {
        version$: 1,
        ...(columnGeometry$ && Object.keys(columnGeometry$).length ? {column_geometry$: columnGeometry$} : {}),
        ...(columnOrder$?.length ? {column_order$: columnOrder$} : {}),
        ...(hiddenColumns$?.length ? {hidden_columns$: hiddenColumns$} : {}),
        ...(shownColumns$?.length ? {shown_columns$: shownColumns$} : {}),
        ...(appearance$ ? {appearance$} : {}),
        ...(filter$ ? {filter$} : {}),
        ...(order$ ? {order$} : {}),
        ...(group$ ? {group$} : {}),
    }
}

type BrowserListScope$ = Pick<BrowserListSettingsAddress$, "configuration$" | "site$" | "real_user$">

function scopePrefix$(scope$: BrowserListScope$) {
    return "r1.browser-form-settings.v1:" + [scope$.configuration$, scope$.site$, scope$.real_user$].map(encodeURIComponent).join(":") + ":"
}

function storageKey$(address$: BrowserListSettingsAddress$) {
    return scopePrefix$(address$) + [address$.form$, address$.item$].map(encodeURIComponent).join(":")
}

/** Keep the generation tombstone so an older open tab cannot resurrect discarded settings. */
export function resetBrowserListSettingsScope$(scope$: BrowserListScope$, storage$?: BrowserSettingsStorage$ & Pick<Storage, "length" | "key">) {
    if (![scope$.configuration$, scope$.site$, scope$.real_user$].every(stableIdentity$)) return
    const target$ = storage$ ?? window.localStorage
    const prefix$ = scopePrefix$(scope$)
    const keys$ = Array.from({length: target$.length}, (_, index$) => target$.key(index$))
    for (const key$ of keys$) {
        if (!key$?.startsWith(prefix$)) continue
        const parts$ = key$.slice(prefix$.length).split(":")
        if (parts$.length !== 2) continue
        let identities$: string[]
        try { identities$ = parts$.map(decodeURIComponent) } catch { continue }
        const [form$, item$] = identities$
        const address$ = {...scope$, form$, item$}
        if (!identities$.every(stableIdentity$) || storageKey$(address$) !== key$) continue
        const current$ = readBrowserListSettings$(address$, target$)
        const reset$ = resetBrowserListSettings$(address$, current$.snapshot$.generation$, target$)
        if (!reset$.saved$) throw new Error("Could not reset saved list settings. Please try again.")
    }
}

function storageOrUndefined$(storage$?: BrowserSettingsStorage$): BrowserSettingsStorage$ | undefined {
    if (storage$) return storage$
    try { return typeof window === "undefined" ? undefined : window.localStorage } catch { return }
}

function metadataCode$(value$: unknown): number | undefined {
    const directCode$ = Number((value$ as {code$?: unknown} | null | undefined)?.code$)
    if (Number.isSafeInteger(directCode$) && directCode$ !== 0) return directCode$
    const metadata$ = (value$ as {metadata_$?: Md_root} | null | undefined)?.metadata_$ ??
        (typeof value$ === "function" ? value$ as unknown as Md_root : undefined)
    const code$ = Number(metadata$?.code$)
    return Number.isSafeInteger(code$) && code$ !== 0 ? code$ : undefined
}

function itemIdentity$(form$: RuntimeForm<any>, item$: sys_ui_f_item & {readonly settings_identity$?: string}) {
    if (stableIdentity$(item$.settings_identity$)) return item$.settings_identity$
    const dataPathCode$ = metadataCode$((item$ as typeof item$ & {attributes$?: {data_path$?: unknown}}).attributes$?.data_path$)
    if (!dataPathCode$) return
    const matches$: sys_ui_f_item[] = []
    const visit$ = (parent$: {readonly child_items_$?: readonly sys_ui_f_item[]}) => {
        for (const child$ of parent$.child_items_$ ?? []) {
            if (metadataCode$((child$ as typeof child$ & {attributes$?: {data_path$?: unknown}}).attributes$?.data_path$) === dataPathCode$) {
                matches$.push(child$)
            }
            visit$(child$)
        }
    }
    visit$(form$.Form$)
    return matches$.length === 1 ? `data-path:${dataPathCode$}` : undefined
}

export function browserFormSettingsIdentity$(
    formClass$: unknown,
    parameters$: {readonly main$?: md_object; readonly list_class$?: Md_root},
): string | undefined {
    const formCode$ = metadataCode$(formClass$)
    if (!formCode$) return
    const mainCode$ = metadataCode$(parameters$.main$) ?? metadataCode$(parameters$.list_class$)
    return `form:${formCode$}:main:${mainCode$ ?? 0}`
}

export function browserListSettingsAddress$(
    form$: RuntimeForm<any>,
    item$: sys_ui_f_item & {readonly settings_identity$?: string; readonly choice_mode$?: boolean | null},
): BrowserListSettingsAddress$ | undefined {
    if (item$.choice_mode$ || form$.parameters$.choice_mode$) return
    const init$ = formApplicationContext$(form$)?.init$
    const configuration$ = init$?.configuration_schema
    const site$ = init$?.site_ref
    const realUser$ = init$?.real_user_ref
    const parameters$ = form$.parameters$ as {readonly main$?: md_object; readonly list_class$?: Md_root}
    const formIdentity$ = browserFormSettingsIdentity$(form$.form_class_$, parameters$)
    const stableItemIdentity$ = itemIdentity$(form$, item$)
    if (!stableIdentity$(configuration$) || !stableIdentity$(site$) || !stableIdentity$(realUser$) ||
        !formIdentity$ || !stableItemIdentity$) return
    return {
        configuration$,
        site$,
        real_user$: realUser$,
        form$: formIdentity$,
        item$: stableItemIdentity$,
    }
}

export function readBrowserListSettings$(
    address$: BrowserListSettingsAddress$,
    storage$?: BrowserSettingsStorage$,
): BrowserListSettingsReadResult$ {
    const target$ = storageOrUndefined$(storage$)
    if (!target$) return {available$: false, snapshot$: {generation$: 0}, repaired$: false}
    try {
        const text$ = target$.getItem(storageKey$(address$))
        if (text$ == null) return {available$: true, snapshot$: {generation$: 0}, repaired$: false}
        const value$: unknown = JSON.parse(text$)
        if (!isRecord$(value$)) {
            target$.removeItem(storageKey$(address$))
            return {available$: true, snapshot$: {generation$: 0}, repaired$: true}
        }
        const stable$ = "version" in value$
        const version$ = stable$ ? value$.version : legacyWireValue$(value$, "version")
        const generation$ = stable$ ? value$.generation : legacyWireValue$(value$, "generation")
        const payloadValue$ = stable$ ? value$.payload : legacyWireValue$(value$, "payload")
        if ((stable$ ? version$ !== 2 : version$ !== 1) || !Number.isSafeInteger(generation$) || (generation$ as number) < 0) {
            target$.removeItem(storageKey$(address$))
            return {available$: true, snapshot$: {generation$: 0}, repaired$: true}
        }
        const payload$ = payloadValue$ === undefined ? undefined : decodePayload$(payloadValue$)
        if (payloadValue$ !== undefined && !payload$) {
            target$.setItem(storageKey$(address$), JSON.stringify({version: 2, generation: generation$}))
            return {available$: true, snapshot$: {generation$: generation$ as number}, repaired$: true}
        }
        return {available$: true, snapshot$: {generation$: generation$ as number, payload$}, repaired$: false}
    } catch (error$) {
        return {available$: false, snapshot$: {generation$: 0}, repaired$: false, error$}
    }
}

export function writeBrowserListSettings$(
    address$: BrowserListSettingsAddress$,
    expectedGeneration$: number,
    payload$: BrowserListSettingsPayload$,
    storage$?: BrowserSettingsStorage$,
): BrowserListSettingsWriteResult$ {
    const target$ = storageOrUndefined$(storage$)
    if (!target$) return {saved$: false, conflict$: false, generation$: expectedGeneration$}
    const encodePayload$ = (value$: BrowserListSettingsPayload$) => {
        const queryWire$ = (value$: BrowserListQueryOverride$) => isRecord$(value$) ? ({
            user_setting_id: value$.user_setting_id$,
            ...(Object.keys({payload$: 1})[0] in value$ ? {payload: value$.payload$} : {}),
        }) : value$
        return {
            version: 2,
            ...(value$.column_geometry$ !== undefined ? {column_geometry: value$.column_geometry$} : {}),
            ...(value$.column_order$ !== undefined ? {column_order: value$.column_order$} : {}),
            ...(value$.hidden_columns$ !== undefined ? {hidden_columns: value$.hidden_columns$} : {}),
            ...(value$.shown_columns$ !== undefined ? {shown_columns: value$.shown_columns$} : {}),
            ...(value$.appearance$ !== undefined ? {appearance: queryWire$(value$.appearance$)} : {}),
            ...(value$.filter$ !== undefined ? {filter: queryWire$(value$.filter$)} : {}),
            ...(value$.order$ !== undefined ? {order: queryWire$(value$.order$)} : {}),
            ...(value$.group$ !== undefined ? {group: isRecord$(value$.group$) ? {
                representation: value$.group$.representation$,
                ...(value$.group$.structure$ !== undefined ? {structure: queryWire$(value$.group$.structure$)} : {}),
            } : value$.group$} : {}),
        }
    }
    const normalized$ = payload$.version$ === 1 ? decodePayload$(encodePayload$(payload$)) : undefined
    if (!normalized$) return {saved$: false, conflict$: false, generation$: expectedGeneration$, error$: new Error("Invalid browser list settings payload")}
    const current$ = readBrowserListSettings$(address$, target$)
    if (!current$.available$) return {saved$: false, conflict$: false, generation$: expectedGeneration$, error$: current$.error$}
    if (current$.snapshot$.generation$ !== expectedGeneration$) {
        return {saved$: false, conflict$: true, generation$: current$.snapshot$.generation$}
    }
    try {
        const payloadWire$ = encodePayload$(normalized$)
        target$.setItem(storageKey$(address$), JSON.stringify({version: 2, generation: expectedGeneration$, payload: payloadWire$}))
        return {saved$: true, conflict$: false, generation$: expectedGeneration$}
    } catch (error$) {
        return {saved$: false, conflict$: false, generation$: expectedGeneration$, error$}
    }
}

export function resetBrowserListSettings$(
    address$: BrowserListSettingsAddress$,
    expectedGeneration$: number,
    storage$?: BrowserSettingsStorage$,
): BrowserListSettingsWriteResult$ {
    const target$ = storageOrUndefined$(storage$)
    if (!target$) return {saved$: false, conflict$: false, generation$: expectedGeneration$}
    const current$ = readBrowserListSettings$(address$, target$)
    if (!current$.available$) return {saved$: false, conflict$: false, generation$: expectedGeneration$, error$: current$.error$}
    if (current$.snapshot$.generation$ !== expectedGeneration$) {
        return {saved$: false, conflict$: true, generation$: current$.snapshot$.generation$}
    }
    const nextGeneration$ = expectedGeneration$ + 1
    try {
        target$.setItem(storageKey$(address$), JSON.stringify({version: 2, generation: nextGeneration$}))
        return {saved$: true, conflict$: false, generation$: nextGeneration$}
    } catch (error$) {
        return {saved$: false, conflict$: false, generation$: expectedGeneration$, error$}
    }
}
