import type {DynamicViewReport$, DynamicViewTotals$} from "src/platform/query/dynamic-view-ui";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import {formCommand$, withObjectCommandErrors$} from "typeser/commands";
import {formatUnitLabel$} from "../commerce-format";
import {printTabularReport$, type TabularReportColumn$, type TabularReportRow$} from "./report-print";

export function showTotals$(target$: {title$: string}, label$: (count$: number, sums$: readonly number[]) => string) {
    return (result$: DynamicViewTotals$ | "loading" | "failed") => {
        target$.title$ = result$ === "loading" ? "Calculating totals…" : result$ === "failed" ? "Totals unavailable" :
            [label$(result$.count$, result$.sums$), result$.selection$].filter(Boolean).join(" · ")
    }
}

export function rowCount$(count$: number, noun$ = "row") {
    return count$.toLocaleString("en-US") + " " + noun$ + (count$ === 1 ? "" : "s")
}

export function printViewCommand$(form$: RuntimeForm<any>, title$: string, caption$: () => string, read$: () => Promise<DynamicViewReport$>) {
    return formCommand$("Print / XLSX (full report)", () => withObjectCommandErrors$(form$, async () => {
        const subtitle$ = caption$()
        const {columns$, rows$, count$, selection$} = await read$()
        if (form$.lifetime_signal_$.aborted) return
        const quantity$ = columns$.findIndex(col$ => col$.name$ in {quantity$: 1})
        const profit$ = columns$.findIndex(col$ => col$.name$ in {gross_profit$: 1})
        const revenue$ = columns$.findIndex(col$ => col$.name$ in {revenue$: 1})
        const margin$ = (name$: string) => name$ in {margin_pct$: 1}
        const headings$ = columns$.map(({name$, title$, sum$}): TabularReportColumn$ => {
            if (margin$(name$)) return {title$: "Margin (%)", widthMm$: 21, kind$: "pct"}
            if (name$ in {quantity$: 1}) return {title$, widthMm$: 22, kind$: "qty"}
            if (sum$ !== undefined || name$ in {unit_cost$: 1}) return {title$, widthMm$: 29, kind$: "money"}
            if (name$ in {sku_code$: 1, line_no$: 1}) return {title$, widthMm$: 16, kind$: "integer"}
            return {title$, widthMm$: name$ in {uom$: 1} ? 16 : name$ in {sku$: 1, counterparty$: 1} ? 50 : 38}
        })
        const percent$ = (gp$: number, rev$: number) => rev$ ? Number((gp$ * 100 / rev$).toLocaleString("en-US", {useGrouping: false, maximumFractionDigits: 2})) : null
        const output$: TabularReportRow$[] = rows$.map(row$ => ({
            cells$: columns$.map(({name$}, index$) => {
                if (margin$(name$)) return row$[revenue$] === 0 ? null : row$[index$]
                if (name$ in {uom$: 1}) return formatUnitLabel$(String(row$[index$]), Number(row$[quantity$]))
                return row$[index$]
            }),
        }))
        output$.push({style$: "total", cells$: columns$.map(({name$, sum$}, index$) =>
            sum$ ?? (margin$(name$) ? percent$(columns$[profit$].sum$!, columns$[revenue$].sum$!) :
                index$ === 0 ? "Total (" + rowCount$(count$) + ")" : null))})
        await printTabularReport$(form$, title$, [subtitle$, selection$, "USD"].filter(Boolean).join(" · "), headings$, output$)
    }, "Print " + title$.toLowerCase()))
}
