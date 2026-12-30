import {md_form} from "typeser";
import type {MdModelClassSpec, SpecStatic, SpecStaticValues, BL, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {sys_ui_skd_report, type SkdActionChoice$, type SkdAdditionalDetailActionsContext$, type SkdDetailProcessingContext$} from "typeser/skd/report-form";
import type {SkdFilterExpr$, SkdTypedValue$} from "typeser/skd/types";
import {app_site, demo_balance_sheet, demo_general_ledger, demo_income_statement, demo_trial_balance} from "../md";
import type {Ref} from "typeser/ref";

/*<<MD*/
export type Form = typeof demo_report_form
export class demo_report_form extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({additional_detail_actions$: ledgerActions$, on_detail_processing$: openLedger$, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({sites$: [app_site.app$], default_report_form$: true, code$: 3598, description$: "Financial report"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
    declare static readonly additional_detail_actions$: typeof ledgerActions$
    declare static readonly on_detail_processing$: typeof openLedger$
}
/*MD>>*/

function FormJSX(form$: FForm<typeof sys_ui_skd_report>) {
    return sys_ui_skd_report.render_form_$(form$)
}

function ledgerActions$(ctx$: SkdAdditionalDetailActionsContext$): SkdActionChoice$[] {
    if (!ctx$.action$.skd_action$ || ctx$.action$.ref ||
        ![demo_balance_sheet, demo_income_statement, demo_trial_balance].some(report$ => report$.code$ === ctx$.plan$?.reportTypeCode)) return []
    return [{id: "demo_open_ledger", label: "View ledger entries", kind: "custom"}]
}

// Source and target use the same public names. Logical IDs belong to the source schema only.
function ledgerFilter$(filter$: SkdFilterExpr$): SkdFilterExpr$ {
    if (filter$.kind === "group") return {...filter$, items: filter$.items.map(ledgerFilter$)}
    const {fieldIds, rightFieldIds, ...condition$} = filter$
    for (const field$ of [condition$.field, condition$.rightField]) {
        if (field$ && !["account$", "section$", "line$", "income_group$", "date$", "document_no$", "memo$"].includes(field$)) {
            throw new Error("Remove the statement amount filter before opening ledger entries.")
        }
    }
    return condition$
}

async function openLedger$(ctx$: SkdDetailProcessingContext$) {
    if (ctx$.choice$?.id !== "demo_open_ledger" || !ctx$.action$.skd_action$) return
    ctx$.standard_processing$ = false
    const details$ = await ctx$.client$.detailsRead({actionToken: ctx$.action$.skd_action$, sourceResultId: ctx$.resultId$ ?? undefined})
    if (!ctx$.plan$ || details$.sourceReportCode !== ctx$.plan$.reportCode) throw new Error("The source report has changed.")
    const params$: Record<string, SkdTypedValue$> = {...details$.activeParameters}
    const filters$ = details$.activeFilters.map(ledgerFilter$)
    for (const key$ of details$.groupKeys) {
        filters$.push(ledgerFilter$(key$.value.raw == null
            ? {kind: "cond", field: key$.field, op: "is_null"}
            : {kind: "cond", field: key$.field, op: "eq", value: key$.value}))
    }
    const field$ = details$.resourceField
    if (ctx$.plan$.reportTypeCode === demo_income_statement.code$) {
        filters$.push({kind: "cond", field: "income_group$", op: "is_not_null"})
    } else if (ctx$.plan$.reportTypeCode === demo_balance_sheet.code$) {
        params$.begin = {kind: "date", raw: "0001-01-01"}
        if (field$ === "assets$" || field$ === "claims$") {
            filters$.push({kind: "cond", field: "section$", op: field$ === "assets$" ? "eq" : "ne",
                value: {kind: "string", raw: "Current assets"}})
        }
    } else if (field$ === "debit$" || field$ === "credit$") {
        filters$.push({kind: "cond", field: field$, op: "gt", value: {kind: "decimal", raw: "0"}})
    } else if (field$?.startsWith("opening_") || field$?.startsWith("closing_")) {
        if (field$.startsWith("opening_")) {
            const before$ = new Date(String(params$.begin.raw) + "T00:00:00Z")
            before$.setUTCDate(before$.getUTCDate() - 1)
            params$.end = {kind: "date", raw: before$.toISOString().slice(0, 10)}
        }
        params$.begin = {kind: "date", raw: "0001-01-01"}
    }
    await ctx$.openReportTab$(demo_general_ledger, {
        variantName$: "Default", fixedParameters$: params$, lockedParameters$: Object.keys(params$),
        fixedFilters$: filters$, autoExecute$: true,
    })
}
