import type {Ref} from "src/platform/runtime/impl-ref"
import type {md_persistent} from "src/platform/metadata/metadata"
import type {sys_ui_f_item} from "src/platform/ui/model/ui-items"
import type {Q_dynamic_view_api_data_row} from "src/platform/query/dynamic-view"

export type FormRowKey$ = Q_dynamic_view_api_data_row[1]
export type FormRowInput$ = FormRowKey$ | Ref<md_persistent>
export interface FormRowController$ {
    readonly item$: sys_ui_f_item
    read$(): FormRowKey$ | undefined
    resume$(): FormRowKey$ | undefined
    apply$(value$: FormRowInput$ | undefined, url$: string | undefined, current$: () => boolean): Promise<boolean>
    open$?(current$: () => boolean): Promise<void>
    new$?(): void
}

function isRowGuid$(value$: unknown): value$ is string {
    return typeof value$ === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value$)
}

export function encodeFormRow$(key$: FormRowKey$): string {
    if (isRowGuid$(key$)) return key$
    const parts$ = Array.isArray(key$) ? key$ : [key$]
    return parts$.length && parts$.every(isRowGuid$)
        ? parts$.join(",") : JSON.stringify(parts$)
}

export function decodeFormRow$(text$: string, composite$: boolean): FormRowKey$ {
    let parts$: unknown
    if (text$.startsWith("[")) parts$ = JSON.parse(text$)
    else {
        const guids$ = text$.split(",")
        if (!guids$.every(isRowGuid$)) throw new Error("Invalid row parameter: expected a GUID or a JSON key array")
        parts$ = guids$
    }
    if (!Array.isArray(parts$) || !parts$.length || parts$.some(value$ =>
        value$ !== null && typeof value$ !== "string" && typeof value$ !== "boolean" &&
        !(typeof value$ === "number" && Number.isFinite(value$))))
        throw new Error("Invalid row parameter: expected scalar key components")
    if (composite$) return parts$
    if (parts$.length !== 1 || parts$[0] === null) throw new Error("Invalid row parameter: expected one non-null key")
    return parts$[0]
}

/** Row belongs to the target form; authentication and other URL context stay intact. */
export function formRowUrl$(route$: string, row$: string | undefined): string {
    const url$ = new URL(route$, window.location.href)
    url$.searchParams.delete("row")
    if (row$ !== undefined) url$.searchParams.set("row", row$)
    else url$.searchParams.delete("open")
    // Commas separate GUID components only; JSON remains URL encoded.
    const search$ = url$.search.replace(/([?&]row=)([^&]*)/, (_, prefix$: string, value$: string) =>
        prefix$ + (row$?.startsWith("[") ? value$ : value$.replace(/%2C/gi, ",")))
    return `${url$.pathname}${search$.replace(/([?&])open=(?=&|$)/, "$1open")}${url$.hash}`
}

export function formOpenUrl$(route$: string, open$: boolean, new$: boolean = false): string {
    const url$ = new URL(route$, window.location.href)
    url$.searchParams.delete("open")
    url$.searchParams.delete("new")
    if (new$) {url$.searchParams.delete("row"); url$.searchParams.set("new", "")}
    else if (open$) url$.searchParams.set("open", "")
    return formRowUrl$(url$.href, url$.searchParams.get("row") ?? undefined).replace(/([?&])new=(?=&|$)/, "$1new")
}
