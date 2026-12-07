import {md_boolean, md_number, md_persistent, md_string, md_temporal, sys_any_scalar_ref_union, sys_number_mode, sys_temporal_kind, type Md_root} from "src/platform/metadata/metadata"
import {formatNumber$, parseNumberFormat$, parseNumberInput$, formatTemporal$, parseTemporalInput$} from "src/platform/core/format"
import {isRef$} from "src/platform/runtime/impl-ref"
import type {q_search_condition} from "src/platform/query/dynamic-view"

export function searchTypeFamily$(type$: Md_root) {
    return type$.prototype instanceof md_number ? "number" : type$.prototype instanceof md_temporal ? "date"
        : type$.prototype instanceof md_boolean ? "boolean" : type$.prototype instanceof md_persistent ? "reference" : "string"
}

export function parseSearchValue$(text$: string, type$: Md_root): q_search_condition["value$"] {
    if (type$.prototype instanceof md_number) {
        const number$ = type$ as typeof md_number
        const qualifiers$ = {digits$: number$.digit_count$ || 10, precision$: number$.digit_count$ ? number$.precision$ : 0, unsigned$: number$.mode$ === sys_number_mode.unsigned$}
        const values$: number[] = []
        let error$: unknown
        for (const source$ of [number$.edit_format$, number$.format$]) {
            try { values$.push(parseNumberInput$(text$, parseNumberFormat$(source$), qualifiers$)) } catch (caught$) { error$ = caught$ }
        }
        if (!values$.length) throw error$
        if (values$.some(value$ => value$ !== values$[0])) throw new Error("Ambiguous number: use an ungrouped value with the configured decimal separator")
        return values$[0]
    }
    if (type$.prototype instanceof md_boolean) {
        if (!/^(true|false|yes|no)$/i.test(text$.trim())) throw new Error("Choose Yes or No")
        return /^(true|yes)$/i.test(text$.trim())
    }
    if (type$.prototype instanceof md_temporal) {
        const temporal$ = type$ as typeof md_temporal
        const source$ = text$.trim()
        if (!source$) throw new Error("Enter a date or time")
        const time$ = temporal$.mode$ === sys_temporal_kind.time$
        const canonical$ = time$ ? /^\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?$/.test(source$)
            : /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(source$)
        if (canonical$) {
            const iso$ = time$ ? `0001-01-01T${source$.length === 5 ? source$ + ":00" : source$}${source$.includes(".") ? "" : ".000"}Z`
                : source$.length === 10 ? `${source$}T00:00:00.000Z` : source$
            const value$ = new Date(iso$)
            if (!Number.isFinite(value$.getTime()) || value$.toISOString() !== iso$ || value$.getUTCFullYear() < 1) throw new Error("Enter a valid calendar date or time")
            return sys_any_scalar_ref_union.adjust_value$(temporal$.adjust_value$(value$))
        }
        const values$: Date[] = []
        for (const format$ of [temporal$.edit_format$, temporal$.format$]) {
            try { values$.push(parseTemporalInput$(source$, temporal$, undefined, format$)) } catch { /* Try the other explicit format. */ }
        }
        if (values$.some(value$ => value$.getTime() !== values$[0].getTime())) throw new Error("Ambiguous date: use YYYY-MM-DD or a UTC timestamp")
        if (values$.length) return sys_any_scalar_ref_union.adjust_value$(values$[0])
        throw new Error(time$ ? "Enter a time as HH:mm:ss or in the configured format" : "Enter a date as YYYY-MM-DD, a UTC timestamp, or the configured format")
    }
    if (type$.prototype instanceof md_string || type$.prototype instanceof md_persistent) return text$
    throw new Error("The search value type is unavailable")
}

export function searchValueText$(value$: q_search_condition["value$"] | undefined, type$?: Md_root): string {
    if (isRef$(value$)) return value$ === value$.metadata_$.empty_value_$ ? "(empty reference)" : String(value$)
    if (value$ instanceof Date) {
        const temporal$ = type$?.prototype instanceof md_temporal ? type$ as typeof md_temporal : undefined
        return temporal$ ? formatTemporal$(value$, temporal$) || (temporal$.mode$ === sys_temporal_kind.time$ ? value$.toISOString().slice(11,19) : value$.toISOString().slice(0,10)) : value$.toISOString().slice(0,10)
    }
    if (typeof value$ === "number" && type$?.prototype instanceof md_number) {
        const number$ = type$ as typeof md_number
        return formatNumber$(value$, number$.digit_count$ ? number$.precision$ : 0, parseNumberFormat$(number$.format$))
    }
    if (typeof value$ === "boolean") return value$ ? "Yes" : "No"
    return String(value$ ?? "")
}
