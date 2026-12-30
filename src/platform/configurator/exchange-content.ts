import {errorMessage$} from "src/platform/core/utils"
import {md_exchange_plan, sys_auto_change_record, type Md_root} from "src/platform/metadata/metadata"
import {exchangeDependencyOrder$, validateExchangeContent$, type ExchangePlanContentEntry$} from "src/platform/metadata/exchange-plan"
import {metadataClassSourceName$} from "./class-source"
import {exchangeSourceEditable$, type ExchangeSourceBinding$} from "./source-authoring"

// Match the selection's least(dependency_order, 50) in 4300-exchange-plan.sql.
export function exchangeContentGroup$(type$: Md_root) {
    return Math.min(50, exchangeDependencyOrder$(type$))
}

type Content$ = readonly ExchangePlanContentEntry$[]

function sourceEntries$(entries$: Content$, original$ = false) {
    return entries$.map(entry$ => ({
        name$: original$ ? entry$.type$.name : metadataClassSourceName$(entry$.type$),
        auto$: entry$.auto_record$ === sys_auto_change_record.allow$,
    }))
}

/** Owned by a single metadata row. Class identity survives renames and unallocated codes. */
export class ExchangeContentDraft$ {
    readonly original$: Content$
    entries$: Content$
    private source$?: string
    readonly problem$?: string
    readOnly$?: string

    constructor(readonly plan$: typeof md_exchange_plan, readonly isNew$: boolean) {
        let entries$: Content$ = []
        try {
            if (!isNew$) {
                const binding$ = plan$.exchange_plan_binding_$?.()
                if (!Array.isArray(binding$?.content$)) throw new Error(plan$.name + ".exchange_plan_binding_$: content$ is required")
                entries$ = binding$.content$.map(entry$ => ({type$: entry$?.type$, auto_record$: entry$?.auto_record$}))
            }
        } catch (error$) {
            this.problem$ = errorMessage$(error$)
        }
        this.original$ = this.entries$ = entries$
    }

    get changed$() {
        return this.entries$.length !== this.original$.length || this.entries$.some((item$, index$) =>
            this.original$[index$].type$ !== item$.type$ || this.original$[index$].auto_record$ !== item$.auto_record$)
    }

    get inspected$() {return this.source$ !== undefined || this.isNew$}

    inspect$(source$: string) {
        if (this.problem$ || this.isNew$) return
        if (!exchangeSourceEditable$(source$, this.plan$.name, sourceEntries$(this.original$, true))) {
            this.readOnly$ = "Computed binding. Edit exchange_plan_binding_$ in the source to change content."
        }
        this.source$ = source$
    }

    sourceBinding$(source$: string, live$: ReadonlySet<Md_root>, added$: ReadonlySet<Md_root>): ExchangeSourceBinding$ {
        if (this.problem$) throw new Error(this.problem$)
        if (this.source$ !== undefined && source$ !== this.source$)
            throw new Error(this.plan$.name + ": source changed outside this editor. Reload before saving.")
        validateExchangeContent$(this.plan$, live$, this.entries$, added$)
        return {isNew$: this.isNew$, original$: sourceEntries$(this.original$, true), content$: sourceEntries$(this.entries$)}
    }

    set$(type$: Md_root, mode$: sys_auto_change_record | undefined) {
        const group$ = exchangeContentGroup$(type$)
        const entries$ = [...this.entries$]
        const index$ = entries$.findIndex(entry$ => entry$.type$ === type$)
        if (mode$ === undefined) {
            if (index$ < 0) return
            entries$.splice(index$, 1)
        } else {
            const next$ = {type$, auto_record$: mode$}
            if (index$ >= 0) entries$[index$] = next$
            else {
                const last$ = entries$.findLastIndex(entry$ => exchangeContentGroup$(entry$.type$) === group$)
                const following$ = entries$.findIndex(entry$ => exchangeContentGroup$(entry$.type$) > group$)
                entries$.splice(last$ >= 0 ? last$ + 1 : following$ >= 0 ? following$ : entries$.length, 0, next$)
            }
        }
        this.entries$ = entries$
    }

    move$(type$: Md_root, shift$: -1 | 1) {
        const entries$ = [...this.entries$]
        const pos$ = entries$.findIndex(e$ => e$.type$ === type$)
        if (pos$ < 0) return
        for (let n$ = pos$ + shift$; n$ >= 0 && n$ < entries$.length; n$ += shift$) {
            if (exchangeContentGroup$(entries$[n$].type$) !== exchangeContentGroup$(type$)) continue
            ;[entries$[n$], entries$[pos$]] = [entries$[pos$], entries$[n$]]
            this.entries$ = entries$
            return
        }
    }
}
