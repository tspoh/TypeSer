import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {Decoration} from "typeser/ui/decoration";
import {app_site, demo_stock_pack_input, demo_stock_pack_result, demo_stock_pack_size, demo_subsystems, trigger} from "../md";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_group_command_bar} from "src/platform/ui/model/ui-items";
import type {Ref} from "typeser/ref";
import {formCommand$} from "typeser/commands";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {operationResponseError$} from "src/platform/runtime/operation-messages";

// auto code here:
/*<<MD*/
export type Form = typeof demo_stock_setup
export class demo_stock_setup extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "warehouse-setup", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.warehouse$, sites$: [app_site.app$], navigation_text$: "Resumable batch RPC, 3,600 SKUs, counterparties, trading cycles, payments, advisory locks", code$: 3471, description$: "Initial setup"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Guide$, Status$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Access$, Feedback$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Small$, Large$, Rebuild$, Pause$, Refresh$} = createMaterializedItems_$(sys_ui_f_button)
    let busy$ = false
    let loading$ = false
    let pause$ = false
    let progress$: demo_stock_pack_result | undefined

    const complete$ = (large$: boolean) => !!progress$ && (large$
        ? progress$.large_kinds$ === 20 && progress$.counterparties$ >= 66 && progress$.documents$ >= 10000 && progress$.minimum_documents$ >= 6300
        : progress$.small_kinds$ === 20 && progress$.counterparties$ >= 66 && progress$.documents$ >= 40 && progress$.minimum_documents$ >= 105)
    const render$ = () => {
        Small$.enabled$ = !busy$ && !!progress$?.can_load$ && progress$.large_kinds$ === 0 && !complete$(false)
        Large$.enabled$ = !busy$ && !!progress$?.can_load$ && !complete$(true)
        Rebuild$.enabled$ = !busy$ && !!progress$?.can_load$ && complete$(progress$.large_kinds$ > 0)
        Pause$.visible$ = loading$
        Pause$.enabled$ = !pause$
        Refresh$.enabled$ = !busy$
        if (!progress$) return
        const skus$ = 3 * progress$.small_kinds$ + 177 * progress$.large_kinds$
        Status$.title$ = `**Loaded from packs**  \n${skus$.toLocaleString("en-US")} SKUs · ${progress$.counterparties$.toLocaleString("en-US")} counterparties · ${progress$.documents$.toLocaleString("en-US")} trading & stock documents · ${progress$.payments$.toLocaleString("en-US")} payments · ${progress$.minimum_documents$.toLocaleString("en-US")} minimum stock documents`
        const start$ = progress$.start_date$
        if (start$) Status$.title$ += `\n\nPack start date **${start$}** · [Sales and gross profit for ${start$.slice(0, 7)}](/sales-profit?period=${start$.slice(0, 7)})`
        Access$.title$ = progress$.can_load$ ? "" : "Loading requires catalog, document, and finance edit rights for all warehouses."
    }
    const run$ = async (size$?: demo_stock_pack_size, restart$ = false) => {
        if (busy$) return
        busy$ = true
        loading$ = !!size$
        pause$ = false
        render$()
        Feedback$.title$ = size$ ? "Loading…" : "Checking pack status…"
        try {
            const input$ = demo_stock_pack_input.adjust_value$(size$ ? {pack$: demo_stock_pack_size.getRef$(size$.ref_guid_$), restart_minimums$: restart$} : {})
            do {
                const reply$ = await callCustomTrigger$(size$ ? trigger.demo_stock_pack_load$ : trigger.demo_stock_pack_status$, input$)
                if (form$.lifetime_signal_$.aborted) return
                if (!reply$.ok) throw operationResponseError$({msg: reply$.msg}, "Could not read or load the warehouse pack.")
                progress$ = reply$.data
                render$()
                input$.restart_minimums$ = false
                const done$ = complete$(size$ === demo_stock_pack_size.large$)
                if (!size$ || done$) { Feedback$.title$ = size$ ? "Pack loaded." : ""; break }
                Feedback$.title$ = pause$ ? "Paused. Select the pack again to continue." : "Loading…"
            } while (!pause$ && !form$.lifetime_signal_$.aborted)
        } catch (error$) {
            Feedback$.title$ = error$ instanceof Error ? error$.message : String(error$)
        } finally {
            busy$ = false
            loading$ = false
            if (!form$.lifetime_signal_$.aborted) render$()
        }
    }
    void run$()
    return <Form$>
        <Guide$ markdown$ title$={[
            "## Load a warehouse & trading pack",
            "**Small pack** · 20 kinds, 60 SKUs, 66 counterparties (suppliers, customers, and dual-role), 40 posted trading documents (purchase receipts, transfers, sales invoices, write-offs, and audits), matching payments, and 105 minimum stock documents.",
            "**Large pack** · 3,600 SKUs, 66 counterparties, 10,000 trading documents, payments, and 6,300 minimum stock documents.",
            "The first load starts on March 1, 2025 or the day after the latest existing stock document, whichever is later. Further loads use the saved start date.",
            "Generated pack operations never touch the January 2025 control scenario (North/South Rolled oats, Black tea, Meadow Foods, Northside Bakery), so all walkthrough figures stay reproducible.",
            "[Minimum stock levels](/minimum-stock-levels) covers 75% of pack SKUs at each of seven warehouses over three reviews. **Rebuild pack minimums** reposts the generated threshold documents.",
            "[Browse items](/items) · [Open SKU stock](/sku-stock) · [Inventory valuation](/inventory-valuation) · [Profit and loss](/profit-and-loss)",
        ].join("\n\n")}/>
        <Status$ markdown$/>
        <Actions$ auto_fill$={false} hide_all_actions$>
            <Small$ command$={formCommand$("Load small pack", () => run$(demo_stock_pack_size.small$))}/>
            <Large$ command$={formCommand$("Load large pack", () => run$(demo_stock_pack_size.large$))}/>
            <Rebuild$ command$={formCommand$("Rebuild pack minimums", () => run$(progress$?.large_kinds$ ? demo_stock_pack_size.large$ : demo_stock_pack_size.small$, true))}/>
            <Pause$ command$={formCommand$("Pause", () => { pause$ = true; render$() })}/>
            <Refresh$ command$={formCommand$("Refresh status", () => run$())}/>
        </Actions$>
        <Feedback$/><Access$/>
    </Form$>
}
