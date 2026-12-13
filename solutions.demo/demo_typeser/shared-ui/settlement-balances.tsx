import {isEmptyRef$, refGuid$} from "src/platform/runtime/impl-ref";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {Decoration, formattedString$} from "src/platform/ui/field/decoration/Decoration";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_period, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual} from "src/platform/ui/model/ui-items";
import {ui_enum_child_form_items_group, ui_enum_fixing_in_table, ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums";
import {formatStandardPeriod$, resolveStandardPeriod$, sys_standard_period, sys_standard_period_variant} from "src/platform/ui/field/field-period/standard-period";
import {path} from "src/platform/metadata/metadata-path";
import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {demo_customer_balances} from "../forms/demo_customer_balances";
import type {demo_supplier_balances} from "../forms/demo_supplier_balances";
import type {demo_counterparty, demo_debt_kind} from "../md";
import {formatUsd$, setRegisterBoundary$, reportDayEnd$} from "./commerce-format";
import {initialReportPeriod$, parseReportPeriodParam$, RefDrillLink$, reportFilterLabel$, shareReportQuery$, encodePeriodQuery$, reportGuid$, readUrlSearchParams$, subscribeRouteSearchParams$} from "./report-helpers";
import {printViewCommand$, rowCount$, showTotals$} from "./printing/view-report";
import styles from "./feature-list.module.css";

type SettlementForm$ = FForm<typeof demo_customer_balances> | FForm<typeof demo_supplier_balances>

export function settlementBalancesForm$(
    form$: SettlementForm$,
    mode$: "receivable" | "payable",
    counterpartyType$: typeof demo_counterparty,
    debtKindType$: typeof demo_debt_kind,
) {
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Controls$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    form$.bind_route_tabs_$(Pages$)
    const {SummaryTab$, DetailsTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Period$} = createMaterializedItems_$(sys_ui_f_field_period)
    const {Counterparty$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Bounds$, Totals$, DetailTotals$} = createMaterializedItems_$(Decoration)
    const {Summary$} = createMaterializedItems_$(sys_ui_f_dynamic_view<any>)
    const {Details$} = createMaterializedItems_$(sys_ui_f_dynamic_view<any>)
    const {Print$, PrintDetails$} = createMaterializedItems_$(sys_ui_f_button)
    const {SumBar$, DetBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {
        CpCol$, OpenCol$, IncCol$, PaidCol$, CloseCol$,
        DetDate$, DetDoc$, DetCp$, DetDir$, DetAmt$,
    } = createMaterializedItems_$(sys_ui_f_field)

    const isRec$ = mode$ === "receivable"
    const title$ = isRec$ ? "Customer balances" : "Supplier balances"
    const roleLabel$ = isRec$ ? "Customer" : "Supplier"
    const increaseLabel$ = isRec$ ? "Sales billed" : "Purchases billed"
    const debtRef$ = isRec$
        ? debtKindType$.getRef$(refGuid$(debtKindType$.receivable$))
        : debtKindType$.getRef$(refGuid$(debtKindType$.payable$))

    form$.period$ = initialReportPeriod$(true, form$)
    const initParams$ = readUrlSearchParams$(form$)
    const initialId$ = reportGuid$(initParams$, "counterparty")
    if (initialId$) form$.counterparty$ = counterpartyType$.getRef$(initialId$)

    const exportSummary$ = Summary$.bind_report_$(() => [
        Summary$.rowPath_$.opening$, Summary$.rowPath_$.increase$, Summary$.rowPath_$.paid$, Summary$.rowPath_$.closing$,
    ], showTotals$(Totals$, (count$, [opening$, increase$, paid$, closing$]) =>
        rowCount$(count$, roleLabel$.toLowerCase()) + " · Opening " + formatUsd$(opening$) + " · " + increaseLabel$ + " " +
        formatUsd$(increase$) + " · Paid " + formatUsd$(paid$) + " · Closing " + (isRec$ ? "receivable " : "payable ") + formatUsd$(closing$)))
    const exportDetails$ = Details$.bind_report_$(() => [Details$.rowPath_$.amount$],
        showTotals$(DetailTotals$, (count$, [amount$]) => rowCount$(count$, "document") + " · Document volume (unsigned) " + formatUsd$(amount$)))
    const caption$ = () => {
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        return formatStandardPeriod$(current$, undefined, "All time") + reportFilterLabel$(roleLabel$, form$.counterparty$)
    }

    const setPreset$ = (variant$: sys_standard_period_variant, anchor$?: string) => {
        form$.period$ = sys_standard_period.adjust_value$({variant$, anchor_date$: anchor$ ? new Date(anchor$) : null})
    }

    const applyParams$ = (refresh$: boolean) => {
        const current$ = form$.period$ instanceof sys_standard_period
            ? form$.period$
            : sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.custom$})
        const {start_date$, end_date$} = resolveStandardPeriod$(current$)
        shareReportQuery$(form$, encodePeriodQuery$(current$), {counterparty: form$.counterparty$})
        const hasCp$ = !isEmptyRef$(form$.counterparty$)

        setRegisterBoundary$(form$.summary$, "begin", start_date$, false)
        setRegisterBoundary$(form$.summary$, "end", end_date$, true)
        form$.summary$.set_parameter$("debt_kind", debtRef$)
        form$.summary$.set_parameter$("all_cp", !hasCp$)
        form$.summary$.set_parameter$("cp", form$.counterparty$)

        form$.details$.set_parameter$("debt_kind", debtRef$)
        form$.details$.set_parameter$("has_begin", !!start_date$)
        form$.details$.set_parameter$("begin_ts", start_date$ ?? new Date("1970-01-01T00:00:00.000Z"))
        form$.details$.set_parameter$("has_end", !!end_date$)
        form$.details$.set_parameter$("end_ts", end_date$ ? reportDayEnd$(end_date$) : new Date("2099-12-31T23:59:59.999Z"))
        form$.details$.set_parameter$("all_cp", !hasCp$)
        form$.details$.set_parameter$("cp", form$.counterparty$)

        Bounds$.formatted_title$ = formattedString$(
            "Period: ",
            {text$: formatStandardPeriod$(current$, undefined, "All time"), font$: {bold$: true}},
            " · Jump to ",
            {text$: "January 2025", link$: "#jan-2025", onClick$: () => setPreset$(sys_standard_period_variant.this_month$, "2025-01-15T00:00:00.000Z")},
            " · ",
            {text$: "Q1 2025", link$: "#q1-2025", onClick$: () => setPreset$(sys_standard_period_variant.this_quarter$, "2025-01-15T00:00:00.000Z")},
            " · ",
            {text$: "All time", link$: "#all", onClick$: () => setPreset$(sys_standard_period_variant.custom$)},
        )
            if (refresh$) {
            if (Summary$.source_$) void Summary$.refresh_$()
            if (Details$.source_$) void Details$.refresh_$()
        }
    }

    applyParams$(false)
    use$(path_$.period$, path_$.counterparty$)(() => applyParams$(true))
    subscribeRouteSearchParams$(form$, params$ => {
        const nextPeriod$ = parseReportPeriodParam$(params$)
        if (nextPeriod$) form$.period$ = nextPeriod$
        const id$ = reportGuid$(params$, "counterparty")
        form$.counterparty$ = id$ ? counterpartyType$.getRef$(id$) : counterpartyType$.empty_value_$ as unknown as typeof form$.counterparty$
    })

    const cpFilter$ = [{
        parameter$: {field$: {root_type$: counterpartyType$, path$: isRec$ ? path<typeof demo_counterparty>().is_customer$ : path<typeof demo_counterparty>().is_supplier$}},
        value$: true,
    }] as const

    return <Form$ title$={title$} auto_title$={false}>
        <Controls$ class_name$={styles.related} group$={ui_enum_child_form_items_group.horizontal_if_possible$}>
            <Period$ empty_caption$="All time" title$="Period" data_path$={path_$.period$}/>
            <Counterparty$ title$={roleLabel$} data_path$={path_$.counterparty$} choice_parameters$={cpFilter$}/>
        </Controls$>
        <Bounds$ class_name$={styles.observation} on_url_processing$={event$ => { event$.standard_processing$ = false }}/>
        <Pages$ vertical_stretch$ horizontal_stretch$>
            <SummaryTab$ title$="Summary" vertical_stretch$ horizontal_stretch$>
                <Totals$ class_name$={styles.observation}/>
                <Summary$ data_path$={path_$.summary$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
                    <SumBar$ auto_fill$ command_source$={Summary$}>
                        <Print$ command$={printViewCommand$(form$, title$, caption$, exportSummary$)}/>
                    </SumBar$>
                    <CpCol$ title$={roleLabel$} data_path$={Summary$.rowPath_$.counterparty$} width$={28} horizontal_stretch$ fixing_in_table$={ui_enum_fixing_in_table.left$}
                        custom_table_cell$={(use$: any, row$: any) => <RefDrillLink$ form$={form$} refValue$={use$(row$.counterparty$)[0]}/>}/>
                    <OpenCol$ title$="Opening" data_path$={Summary$.rowPath_$.opening$} width$={15} custom_table_cell$={(use$: any, row$: any) => formatUsd$(use$(row$.opening$)[0])}/>
                    <IncCol$ title$={increaseLabel$} data_path$={Summary$.rowPath_$.increase$} width$={16} custom_table_cell$={(use$: any, row$: any) => formatUsd$(use$(row$.increase$)[0])}/>
                    <PaidCol$ title$="Paid" data_path$={Summary$.rowPath_$.paid$} width$={15} custom_table_cell$={(use$: any, row$: any) => formatUsd$(use$(row$.paid$)[0])}/>
                    <CloseCol$ title$="Closing balance" data_path$={Summary$.rowPath_$.closing$} width$={17} fixing_in_table$={ui_enum_fixing_in_table.right$}
                        custom_table_cell$={(use$: any, row$: any) => formatUsd$(use$(row$.closing$)[0])}/>
                </Summary$>
            </SummaryTab$>
            <DetailsTab$ title$="By document" vertical_stretch$ horizontal_stretch$>
                <DetailTotals$ class_name$={styles.observation}/>
                <Details$ data_path$={path_$.details$} read_only$ automatic_object_commands$={false}
                    row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} vertical_stretch$ horizontal_stretch$>
                    <DetBar$ auto_fill$ command_source$={Details$}>
                        <PrintDetails$ command$={printViewCommand$(form$, title$ + " by document", caption$, exportDetails$)}/>
                    </DetBar$>
                    <DetDate$ title$="Date" data_path$={Details$.rowPath_$.period$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.left$}/>
                    <DetDoc$ title$="Document" data_path$={Details$.rowPath_$.recorder$} width$={22}
                        custom_table_cell$={(use$: any, row$: any) => <RefDrillLink$ form$={form$} refValue$={use$(row$.recorder$)[0]}/>}/>
                    <DetCp$ title$={roleLabel$} data_path$={Details$.rowPath_$.counterparty$} width$={24} horizontal_stretch$/>
                    <DetDir$ title$="Operation" data_path$={Details$.rowPath_$.direction$} width$={14}/>
                    <DetAmt$ title$="Amount (USD)" data_path$={Details$.rowPath_$.amount$} width$={16} fixing_in_table$={ui_enum_fixing_in_table.right$}
                        custom_table_cell$={(use$: any, row$: any) => formatUsd$(use$(row$.amount$)[0])}/>
                </Details$>
            </DetailsTab$>
        </Pages$>
    </Form$>
}
