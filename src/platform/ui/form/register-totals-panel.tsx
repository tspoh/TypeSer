import {fetchPost} from "src/platform/core/helpers"
import {errorMessage$, isSubtype$} from "src/platform/core/utils"
import {md_accounting_register, md_accumulation_register} from "src/platform/metadata/metadata"
import {metadataPresentation$} from "src/platform/metadata/metadata-representations"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {notifyChanged$} from "src/platform/runtime/data-change-notification"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {Decoration} from "src/platform/ui/field/decoration/Decoration"
import {ui_enum_column_edit_mode, ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums"
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_group_command_bar,
    sys_ui_f_table_view} from "src/platform/ui/model/ui-items"
import styles from "src/platform/styles/ui-forms.module.css"
import {referenceManager$, referenceType$} from "./reference-tools"
import {confirmObjectAction$, formCommand$} from "./standard-object-actions"

import {sys_ui_recalculate_totals} from "./register-totals"

type BalanceRange$ = {id: string, first: string | null, last: string | null, present: boolean}

export function renderRegisterTotals$(form$: FForm<typeof sys_ui_recalculate_totals>) {
    const manager$ = referenceManager$(form$)
    const capabilities$ = manager$.capabilities$
    const permitted$ = () => sys_ui_recalculate_totals.available_$(manager$)
    if (!capabilities$ || !permitted$()) throw new Error("Recalculating totals is unavailable")
    const {Form$, createMaterializedItems_$, path_$} = form$
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Recalculate$, SelectAll$, Clear$, Refresh$, Close$} = createMaterializedItems_$(sys_ui_f_button)
    const {Registers$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.registers$>)
    const {Selected$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const {Register$, Monthly$, Current$} = createMaterializedItems_$(sys_ui_f_field)
    const {Status$} = createMaterializedItems_$(Decoration)
    const context$ = configurationRequestContext$(manager$.parameters$.classes$[0])
    const register$ = (id$: string) => {
        const type$ = referenceType$(form$, id$)
        if (!(isSubtype$(type$, md_accumulation_register) || isSubtype$(type$, md_accounting_register)) || !capabilities$.allows$({type$: type$.code$}))
            throw new Error("The register is unavailable. Refresh the list.")
        return type$
    }
    let busy$: "list" | "confirm" | "recalculate" | undefined
    const selection$ = () => [...form$.registers$].filter(row$ => row$.selected$)
    const update$ = () => {
        const enabled$ = !busy$ && !!permitted$()
        Registers$.enabled$ = Refresh$.enabled$ = enabled$
        Recalculate$.enabled$ = Clear$.enabled$ = enabled$ && selection$().length > 0
        SelectAll$.enabled$ = enabled$ && [...form$.registers$].some(row$ => !row$.selected$)
        Close$.enabled$ = busy$ !== "recalculate"
    }
    const run$ = async (operation$: "list" | "confirm", action$: () => Promise<void>) => {
        if (busy$ || !permitted$()) return
        busy$ = operation$
        update$()
        try {
            await action$()
        } catch (error$) {
            if (!form$.lifetime_signal_$.aborted) Status$.title$ = errorMessage$(error$)
        } finally {
            busy$ = undefined
            if (!form$.lifetime_signal_$.aborted) update$()
        }
    }
    const load$ = () => run$("list", async () => {
        form$.registers$.clear()
        Status$.title$ = "Loading registers…"
        const reply$ = await fetchPost<{data: BalanceRange$[]}>("runtime/register_totals",
            {action: "list"}, context$, form$.lifetime_signal_$)
        if (form$.lifetime_signal_$.aborted || !permitted$()) return
        if (reply$.ok !== 1 || !Array.isArray(reply$.data)) throw operationResponseError$(reply$, "Could not load registers")
        const rows$ = reply$.data.map(range$ => ({
            type_id$: range$.id, caption$: metadataPresentation$(register$(range$.id)), selected$: false,
            monthly$: !range$.last ? "None" : !range$.first ? `Through ${range$.last}`
                : range$.first === range$.last ? range$.first : `${range$.first} – ${range$.last}`,
            current$: range$.present ? "Yes" : "No",
        }))
        rows$.sort((a$, b$) => a$.caption$.localeCompare(b$.caption$))
        for (const row$ of rows$) form$.registers$.addLast(row$)
        Status$.title$ = rows$.length ? "Select registers to rebuild their totals from active movements."
            : "No accumulation registers with totals enabled are available on this site."
    })
    const recalculate$ = () => run$("confirm", async () => {
        if (await form$.finish_input_validation_$() === false) return
        const rows$ = selection$()
        if (!rows$.length || !await confirmObjectAction$(form$,
            `Recalculate totals for ${rows$.map(row$ => row$.caption$).join(", ")}? Posting to these registers waits until recalculation finishes.`,
            "Recalculate totals")) return
        if (form$.lifetime_signal_$.aborted || !permitted$()) return
        const types$ = rows$.map(row$ => register$(row$.type_id$))
        const ids$ = rows$.map(row$ => row$.type_id$).sort()
        busy$ = "recalculate"
        update$()
        Status$.title$ = "Recalculating totals…"
        const reply$ = await fetchPost<{data: string[]}>("runtime/register_totals",
            {action: "recalculate", registers: ids$}, context$)
        if (reply$.ok !== 1) throw operationResponseError$(reply$, "Could not recalculate totals")
        if (!Array.isArray(reply$.data) || reply$.data.length !== ids$.length || ids$.some((id$, i$) => id$ !== reply$.data[i$]))
            throw new Error("The server did not confirm the selected registers.")
        await Promise.all(types$.map(type$ => notifyChanged$(type$)))
        if (!form$.lifetime_signal_$.aborted && permitted$())
            Status$.title$ = `Totals recalculated for ${ids$.length} ${ids$.length === 1 ? "register" : "registers"}.`
    })
    const select$ = (value$: boolean) => {
        for (const row$ of form$.registers$) row$.selected$ = value$
        update$()
    }
    form$.on_dispose_$(capabilities$.subscribe$(() => {
        if (!permitted$() || [...form$.registers$].some(row$ =>
            !capabilities$.allows$({type$: referenceType$(form$, row$.type_id$).code$}))) {
            form$.registers$.clear()
            Status$.title$ = "Access has changed. Refresh the register list."
        }
        update$()
    }))
    void load$()
    return <Form$ on_before_close$={event$ => {if (busy$ === "recalculate" && !event$.exit$) event$.cancel$ = true}}>
        <Actions$ auto_fill$={false} hide_all_actions$>
            <Recalculate$ command$={formCommand$("Recalculate", recalculate$)}/>
            <SelectAll$ command$={formCommand$("Select all", () => select$(true))}/>
            <Clear$ command$={formCommand$("Clear selection", () => select$(false))}/>
            <Refresh$ command$={formCommand$("Refresh", load$)}/>
            <Close$ command$={formCommand$("Close", () => form$.request_close_$(undefined, {discard_changes$: true}))}/>
        </Actions$>
        <Registers$ data_path$={path_$.registers$} title$="Accumulation registers" class_name$={styles.collectionView}
            change_row_set$={false} row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}>
            <Selected$ title$="Select" data_path$={Registers$.rowPath_$.selected$}
                edit_mode$={ui_enum_column_edit_mode.directly$} on_change$={update$}/>
            <Register$ title$="Register" data_path$={Registers$.rowPath_$.caption$} read_only$ horizontal_stretch$/>
            <Monthly$ title$="Monthly openings" data_path$={Registers$.rowPath_$.monthly$} read_only$ width$={21}/>
            <Current$ title$="Current totals" data_path$={Registers$.rowPath_$.current$} read_only$ width$={12}/>
        </Registers$>
        <Status$/>
    </Form$>
}
