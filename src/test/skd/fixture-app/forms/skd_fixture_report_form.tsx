/**
 * Fixture Configuration Report Form (`SKB-01`, `SKB-09`, `SKAZ-03`).
 *
 * Demonstrates the platform and configuration boundary:
 * All cross-report navigation (`Summary <-> Operations`, `Join Demo -> Operations`,
 * `Stock B&T -> Stock Register Movements`, `Ledger Balances -> Ledger Entries`,
 * including `SKAZ-03` Receipt/Expense and Debit/Credit side filtering) lives strictly
 * in configuration code via `default_report_form$`, `additional_detail_actions$`,
 * `on_detail_processing$`, `details_read`, and `openReportTab$`.
 */
import {md_form} from "typeser"
import type {MdModelClassSpec, SpecStatic, SpecStaticValues} from "typeser/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {
    sys_ui_skd_report,
    type SkdActionChoice$,
    type SkdAdditionalDetailActionsContext$,
    type SkdDetailProcessingContext$,
} from "src/platform/skd/report-form"
import type {SkdFilterExpr$, SkdTypedValue$} from "src/platform/skd/types"

interface FixtureCrossReportLink$ {
    id: string
    label: string
    targetReport: string
    targetVariant?: string
    /** When true, action is offered only on balance cells with period movements (turnover or closing). */
    requireMovements?: boolean
    fieldMap: Record<string, string>
    paramMap: Record<string, string>
    /** SKAZ-03: optional extra record-level filter based on the clicked resource field. */
    resourceFilters?: Record<string, SkdFilterExpr$[]>
}

const FIXTURE_CROSS_REPORT_LINKS$: Record<string, FixtureCrossReportLink$[]> = {
    skd_summary_report: [{
        id: "open_operations",
        label: "Open Operations",
        targetReport: "skd_operations_report",
        targetVariant: "Default",
        fieldMap: {warehouse$: "warehouse$", product$: "item$", amount$: "amount$", op_no$: "op_no$"},
        paramMap: {StartDate: "StartDate", EndDate: "EndDate"},
    }],
    skd_operations_report: [{
        id: "open_summary",
        label: "Open Summary",
        targetReport: "skd_summary_report",
        targetVariant: "Default",
        fieldMap: {warehouse$: "warehouse$", item$: "product$", amount$: "amount$", op_no$: "op_no$"},
        paramMap: {StartDate: "StartDate", EndDate: "EndDate"},
    }],
    skd_join_demo_report: [{
        id: "open_operations",
        label: "Open Operations",
        targetReport: "skd_operations_report",
        targetVariant: "Default",
        fieldMap: {warehouse$: "warehouse$", product_title$: "item$", amount$: "amount$", op_no$: "op_no$"},
        paramMap: {StartDate: "StartDate", EndDate: "EndDate"},
    }],
    skd_stock_bt_report: [{
        id: "open_movements",
        label: "Open Movements",
        targetReport: "skd_register_balance_report",
        targetVariant: "Default",
        requireMovements: true,
        fieldMap: {period$: "period$", warehouse$: "warehouse$", product$: "product$"},
        paramMap: {begin: "begin", end: "end"},
        resourceFilters: {
            quantity_receipt$: [{kind: "cond", field: "receipt_qty$", op: "gt", value: {kind: "decimal", raw: "0"}}],
            quantity_expense$: [{kind: "cond", field: "expense_qty$", op: "gt", value: {kind: "decimal", raw: "0"}}],
        },
    }],
    skd_require_begin: [{
        id: "open_movements",
        label: "Open Movements",
        targetReport: "skd_register_balance_report",
        targetVariant: "Default",
        requireMovements: true,
        fieldMap: {period$: "period$", warehouse$: "warehouse$", product$: "product$"},
        paramMap: {begin: "begin", end: "end"},
        resourceFilters: {
            quantity_receipt$: [{kind: "cond", field: "receipt_qty$", op: "gt", value: {kind: "decimal", raw: "0"}}],
            quantity_expense$: [{kind: "cond", field: "expense_qty$", op: "gt", value: {kind: "decimal", raw: "0"}}],
        },
    }],
    skd_require_end: [{
        id: "open_movements",
        label: "Open Movements",
        targetReport: "skd_register_balance_report",
        targetVariant: "Default",
        requireMovements: true,
        fieldMap: {period$: "period$", warehouse$: "warehouse$", product$: "product$"},
        paramMap: {begin: "begin", end: "end"},
        resourceFilters: {
            quantity_receipt$: [{kind: "cond", field: "receipt_qty$", op: "gt", value: {kind: "decimal", raw: "0"}}],
            quantity_expense$: [{kind: "cond", field: "expense_qty$", op: "gt", value: {kind: "decimal", raw: "0"}}],
        },
    }],
    skd_ledger_report: [{
        id: "open_movements",
        label: "Open Movements",
        targetReport: "skd_ledger_entries",
        targetVariant: "Default",
        requireMovements: true,
        fieldMap: {period$: "period$", account_code$: "account_code$"},
        paramMap: {begin: "begin", end: "end"},
        resourceFilters: {
            amount_turnover_dt$: [{kind: "cond", field: "signed_amount$", op: "gt", value: {kind: "decimal", raw: "0"}}],
            amount_turnover_ct$: [{kind: "cond", field: "signed_amount$", op: "lt", value: {kind: "decimal", raw: "0"}}],
        },
    }],
}

function remapFilterExpr$(expr: SkdFilterExpr$, fieldMap: Record<string, string>): SkdFilterExpr$ {
    if (expr.kind === "group") {
        return {
            ...expr,
            items: expr.items.map(it => remapFilterExpr$(it, fieldMap)),
        }
    }
    const mapped = fieldMap[expr.field]
    if (!mapped) {
        throw new Error(`Cannot transfer active filter on '${expr.field}' to target report.`)
    }
    return {...expr, field: mapped}
}

function fixtureAdditionalDetailActions$(ctx: SkdAdditionalDetailActionsContext$): SkdActionChoice$[] {
    if (!ctx.action$.skd_action$) return []
    const links = FIXTURE_CROSS_REPORT_LINKS$[ctx.reportCode$] ?? []
    const out: SkdActionChoice$[] = []
    for (const link of links) {
        if (link.requireMovements) {
            const role = ctx.action$.role$
            if (!ctx.action$.hasMovement$ || (role !== "turnover" && role !== "closing")) continue
        }
        out.push({
            id: `fixture_cross:${link.id}`,
            label: link.label,
            kind: "custom",
            customData: link,
        })
    }
    return out
}

async function fixtureOnDetailProcessing$(ctx: SkdDetailProcessingContext$): Promise<void> {
    if (!ctx.choice$ || ctx.choice$.kind !== "custom" || !ctx.action$.skd_action$) return
    const link = ctx.choice$.customData as FixtureCrossReportLink$ | undefined
    if (!link) return
    ctx.standard_processing$ = false

    const details = await ctx.client$.detailsRead({
        actionToken: ctx.action$.skd_action$,
        sourceResultId: ctx.resultId$ ?? undefined,
    })

    const fixedFilters: SkdFilterExpr$[] = []
    for (const f of details.activeFilters ?? []) {
        fixedFilters.push(remapFilterExpr$(f, link.fieldMap))
    }

    const periodField = details.periodBounds?.periodField
    for (const gk of details.groupKeys ?? []) {
        // Period bucket is already transferred via narrowed begin/end bounds + period filter
        if (periodField && gk.field === periodField) continue
        const targetField = link.fieldMap[gk.field]
        if (!targetField) {
            throw new Error(`Cannot transfer cell key '${gk.field}' to ${link.targetReport}.`)
        }
        fixedFilters.push(
            gk.value.kind === "null" || gk.value.raw == null
                ? {kind: "cond", field: targetField, op: "is_null"}
                : {kind: "cond", field: targetField, op: "eq", value: gk.value},
        )
    }

    // SKAZ-03: If the user clicked a directional turnover cell (Receipt/Expense or Debit/Credit),
    // append the exact directional record filter so only matching movements appear in the target report!
    if (details.resourceField && link.resourceFilters?.[details.resourceField]) {
        fixedFilters.push(...link.resourceFilters[details.resourceField])
    }

    const fixedParameters: Record<string, SkdTypedValue$> = {}
    for (const [srcParam, val] of Object.entries(details.activeParameters ?? {})) {
        if (!val) continue
        const tgtParam = link.paramMap[srcParam]
        if (!tgtParam) continue
        fixedParameters[tgtParam] = val
    }

    await ctx.openReportTab$(link.targetReport, {
        variantName$: link.targetVariant ?? "Default",
        fixedFilters$: fixedFilters,
        fixedParameters$: fixedParameters,
        lockedParameters$: Object.keys(fixedParameters),
        autoExecute$: true,
    })
}

/*<<MD*/
export type Form = typeof skd_fixture_report_form
export class skd_fixture_report_form extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    declare static readonly additional_detail_actions$: typeof fixtureAdditionalDetailActions$
    declare static readonly on_detail_processing$: typeof fixtureOnDetailProcessing$
    static spec_$: any = {
        static$: () => ({
            render_form_$: FormJSX,
            additional_detail_actions$: fixtureAdditionalDetailActions$,
            on_detail_processing$: fixtureOnDetailProcessing$,
        } as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({
            sites$: [],
            default_report_form$: true,
            code$: 134,
            description$: "SKD Fixture Report Form",
        } as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

function FormJSX(form: FForm<typeof sys_ui_skd_report>) {
    return sys_ui_skd_report.render_form_$(form)
}
