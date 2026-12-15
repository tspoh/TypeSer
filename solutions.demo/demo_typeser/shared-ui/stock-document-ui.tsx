import {useEffect, useState} from "react";
import type {sys_ui_f_field} from "typeser/ui-items";
import type {Ref} from "typeser/ref";
import {isEmptyRef$, sameRef$} from "typeser/ref";
import {errorMessage$} from "typeser/utils";
import {lineAmountCents$} from "./commerce-format";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import type {demo_doc_valuation_input, demo_doc_valuation_line, demo_doc_valuation_result, demo_sku, demo_warehouse, trigger} from "../md";

export type SkuLoader$ = (ref$: Ref<demo_sku>) => Promise<demo_sku | undefined>

export function createSkuLoader$(): SkuLoader$ {
    const cache$ = new Map<Ref<demo_sku>, Promise<demo_sku | undefined>>()
    return (ref$: Ref<demo_sku>) => {
        const existing$ = cache$.get(ref$)
        if (existing$) return existing$
        const loading$ = ref$.get_object_$().catch(error$ => {
            cache$.delete(ref$)
            throw error$
        })
        cache$.set(ref$, loading$)
        return loading$
    }
}

type PricedLine$ = {sku$: Ref<demo_sku>; price$: number; quantity$: number; amount$: number}

export function documentPrices$<Line$ extends PricedLine$>(
    form$: {
        lines$: Iterable<Line$> & {contains_current_row$(row$: Line$): boolean}
        total_amount$: number
        readonly version$: number
        lifetime_signal_$: AbortSignal
        Form$: {read_only$?: boolean | null}
        capability_read_only_$(): boolean
    },
    load$: SkuLoader$,
    priceOf$: (sku$: demo_sku) => number,
    message$: {title$: string; visible$?: boolean | null},
    summary$: () => void,
) {
    type State$ = {sku$: Ref<demo_sku>; price$: number; automatic$?: boolean}
    const seen$ = new WeakMap<Line$, State$>()
    let version$ = form$.version$
    function remember$() {
        version$ = form$.version$
        for (const row$ of form$.lines$) seen$.set(row$, {sku$: row$.sku$, price$: row$.price$})
    }
    remember$()
    const editable$ = () => !form$.lifetime_signal_$.aborted && !form$.Form$.read_only$ && !form$.capability_read_only_$()
    async function fill$(row$: Line$, state$: State$) {
        const requestedVersion$ = version$
        const current$ = () => editable$() && form$.version$ === requestedVersion$ &&
            form$.lines$.contains_current_row$(row$) && seen$.get(row$) === state$ &&
            sameRef$(row$.sku$, state$.sku$) && row$.price$ === 0
        let sku$: demo_sku | undefined
        try {
            sku$ = await load$(state$.sku$)
        } catch (error$) {
            if (!current$()) return
            message$.title$ = errorMessage$(error$) + " Select the SKU again or enter a price."
            message$.visible$ = true
            return
        }
        if (!current$() || !sku$) return
        const price$ = priceOf$(sku$)
        if (price$ <= 0) return
        state$.automatic$ = true
        state$.price$ = price$
        row$.price$ = price$
        recompute$()
    }
    function recompute$() {
        if (form$.version$ !== version$) remember$()
        if (editable$()) {
            let total$ = 0n
            for (const row$ of form$.lines$) {
                const previous$ = seen$.get(row$)
                if (!previous$ || !sameRef$(previous$.sku$, row$.sku$)) {
                    // A stored or manually entered price belongs to the user.
                    const reset$ = previous$?.automatic$ && previous$.price$ === row$.price$
                    const state$ = {sku$: row$.sku$, price$: reset$ ? 0 : row$.price$}
                    seen$.set(row$, state$)
                    if (reset$) row$.price$ = 0
                    if (row$.price$ === 0 && !isEmptyRef$(state$.sku$)) void fill$(row$, state$)
                } else if (row$.price$ !== previous$.price$) {
                    seen$.set(row$, {sku$: row$.sku$, price$: row$.price$})
                }
                const cents$ = lineAmountCents$(row$.quantity$, row$.price$)
                const amount$ = Number(cents$) / 100
                if (row$.amount$ !== amount$) row$.amount$ = amount$
                total$ += cents$
            }
            const amount$ = Number(total$) / 100
            if (form$.total_amount$ !== amount$) form$.total_amount$ = amount$
        }
        summary$()
    }
    return recompute$
}

export function SkuDetail({refValue, load, code}: {refValue: Ref<demo_sku>; load: SkuLoader$; code: boolean}) {
    const [result, setResult] = useState<{ref: Ref<demo_sku>; item?: demo_sku; error?: string}>()
    useEffect(() => {
        let current = true
        if (!isEmptyRef$(refValue)) void load(refValue).then(
            item => {if (current) setResult({ref: refValue, item})},
            error => {if (current) setResult({ref: refValue, error: errorMessage$(error)})})
        return () => {current = false}
    }, [refValue, load])
    if (result?.ref !== refValue) return null
    if (!result.item) return <span title={result.error}>Unavailable</span>
    return <>{code ? result.item.code$ : result.item.uom$.description$}</>
}

export function lineCountCaption$(count$: number): string {
    return count$ + (count$ === 1 ? " line item" : " line items")
}

export async function showWarehouseSeriesPrefix$(
    form$: {code$: string; warehouse$: Ref<demo_warehouse>},
    originalWarehouse$: Ref<demo_warehouse>,
    seriesPrefix$: string,
    prefixItem$: {title$: string; visible$?: boolean | null},
    messageItem$: {title$: string; visible$?: boolean | null},
) {
    const selection$ = form$.warehouse$
    prefixItem$.title$ = ""
    prefixItem$.visible$ = false
    if (form$.code$ && originalWarehouse$ === selection$) return
    if (isEmptyRef$(selection$)) return
    try {
        const warehouse$ = await selection$.get_object_$()
        if (form$.warehouse$ === selection$ && warehouse$ && !warehouse$.is_group$) {
            prefixItem$.title$ = "Number series: " + seriesPrefix$ + warehouse$.code$
            prefixItem$.visible$ = true
        }
    } catch (error$) {
        if (form$.warehouse$ === selection$) {
            messageItem$.title$ = errorMessage$(error$)
            messageItem$.visible$ = true
        }
    }
}

/** Only show posted movements while the open object still matches that version. */
export function showLineValuation$(
    column$: Pick<sys_ui_f_field, "visible$" | "custom_table_cell$" | "footer_text$">,
    lines$: Iterable<object>,
    result$: demo_doc_valuation_result | undefined,
    formatLine$: (line$: demo_doc_valuation_line) => string,
    formatTotal$: (result$: demo_doc_valuation_result) => string,
) {
    const text$ = new Map<object, string>()
    let matched$ = false
    if (result$?.visible$) {
        const rows$ = [...lines$]
        for (const line$ of result$.lines$) {
            const row$ = rows$[line$.line_no$ - 1]
            if (!row$) continue
            matched$ = true
            const label$ = formatLine$(line$)
            if (label$) text$.set(row$, label$)
        }
    }
    const footer$ = matched$ && result$ ? formatTotal$(result$) : ""
    column$.custom_table_cell$ = (use$, row$) => text$.get(use$(row$)[0]) ?? ""
    column$.footer_text$ = footer$
    column$.visible$ = text$.size > 0 || !!footer$
}

export function watchValuation$(
    form$: Parameters<typeof fetchDocumentValuation$>[0] & {
        readonly version$: number
        readonly modified$: boolean
        subscribe_modified_$(listener$: () => void): () => void
    },
    trigger$: typeof trigger.demo_stock_document_valuation$,
    input$: typeof demo_doc_valuation_input,
    show$: (result$: demo_doc_valuation_result | undefined) => void,
) {
    let revision$ = 0
    function refresh$() {
        const current$ = ++revision$
        show$(undefined)
        if (form$.modified$ || !form$.posted$ || form$.lifetime_signal_$.aborted) return
        const version$ = form$.version$
        const ref$ = form$.parameters$.main$.ref$
        void fetchDocumentValuation$(form$, trigger$, input$).then(result$ => {
            if (current$ !== revision$ || form$.lifetime_signal_$.aborted || form$.modified$ || !form$.posted$ ||
                version$ !== form$.version$ || !sameRef$(ref$, form$.parameters$.main$.ref$)) return
            show$(result$)
        })
    }
    const unsubscribe$ = form$.subscribe_modified_$(refresh$)
    form$.lifetime_signal_$.addEventListener("abort", unsubscribe$, {once: true})
    return refresh$
}

export async function fetchDocumentValuation$(
    form$: {lifetime_signal_$: AbortSignal; posted$: boolean; parameters$: {main$: {ref$: Parameters<typeof isEmptyRef$>[0]}}},
    valuationTrigger$: typeof trigger.demo_stock_document_valuation$,
    inputType$: typeof demo_doc_valuation_input,
): Promise<demo_doc_valuation_result | undefined> {
    const docRef$ = form$.parameters$.main$.ref$
    if (isEmptyRef$(docRef$) || !form$.posted$) return undefined
    try {
        const reply$ = await callCustomTrigger$(valuationTrigger$, inputType$.adjust_value$({document$: docRef$ as any}))
        if (form$.lifetime_signal_$.aborted) return undefined
        return reply$.ok ? reply$.data : undefined
    } catch {
        return undefined
    }
}
