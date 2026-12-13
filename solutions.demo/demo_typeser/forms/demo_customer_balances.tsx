import {attr_dynamic_view, attr_ref, attr_ref_union, attr_scalar, attr_unknown, md_form, sys_bool, sys_include_in_interface, sys_integer, sys_register_boundary, sys_string100, sys_timestamp} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Ref} from "src/platform/runtime/impl-ref";
import {app_site, demo_counterparty, demo_debt_kind, demo_money, demo_settlement, demo_settlement_recorder, demo_subsystems} from "../md";
import {keyNames$} from "src/platform/core/key-names";
import type {DynamicViewResultRow} from "src/platform/query/dynamic-view";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language} from "src/platform/query/dynamic-view";
import {settlementBalancesForm$} from "../shared-ui/settlement-balances";

// auto code here:
/*<<MD*/
function summary$() {
    return {
        ref$: "00000000-0000-0000-0000-00030dccffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}],
        fields$: [{field$: {field$: keyNames$.counterparty$ as "counterparty$", title$: "Customer", value_role$: attr_ref, value_type$: demo_counterparty}}, {field$: {field$: keyNames$.opening$ as "opening$", title$: "Opening", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.increase$ as "increase$", title$: "Sales billed", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.paid$ as "paid$", title$: "Paid", value_role$: attr_scalar, value_type$: demo_money}}, {field$: {field$: keyNames$.closing$ as "closing$", title$: "Closing balance", value_role$: attr_scalar, value_type$: demo_money}}],
        settings$: [],
        data_parameters$: [{name$: "begin", value_type$: sys_register_boundary}, {name$: "end", value_type$: sys_register_boundary}, {name$: "debt_kind", value_type$: demo_debt_kind}, {name$: "all_cp", value_type$: sys_bool}, {name$: "cp", value_type$: demo_counterparty}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT r.counterparty$,
       r.amount_opening_balance$ AS opening$,
       r.amount_receipt$ AS increase$,
       r.amount_expense$ AS paid$,
       r.amount_closing_balance$ AS closing$
FROM demo_settlement.BalanceAndTurnovers(&begin, &end, None, RecordsAndPeriodBoundaries, debt_kind$ = &debt_kind) AS r
WHERE (&all_cp OR r.counterparty$ = &cp)`
        }:undefined,
    } as const
}

function details$() {
    return {
        ref$: "00000000-0000-0000-0000-00040dccffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.sql$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}, {path$: [2]}],
        fields$: [{field$: {field$: keyNames$.recorder$ as "recorder$", title$: "Document", source_type$: demo_settlement}}, {field$: {field$: keyNames$.rn$ as "rn$", title$: "Row", source_type$: demo_settlement}}, {field$: {field$: keyNames$.period$ as "period$", title$: "Date", source_type$: demo_settlement}}, {field$: {field$: keyNames$.counterparty$ as "counterparty$", title$: "Customer", source_type$: demo_settlement}}, {field$: {field$: keyNames$.direction$ as "direction$", title$: "Operation", value_role$: attr_scalar, value_type$: sys_string100}}, {field$: {field$: keyNames$.amount$ as "amount$", title$: "Amount (USD)", source_type$: demo_settlement}}],
        settings$: [],
        data_parameters$: [{name$: "debt_kind", value_type$: demo_debt_kind}, {name$: "has_begin", value_type$: sys_bool}, {name$: "begin_ts", value_type$: sys_timestamp}, {name$: "has_end", value_type$: sys_bool}, {name$: "end_ts", value_type$: sys_timestamp}, {name$: "all_cp", value_type$: sys_bool}, {name$: "cp", value_type$: demo_counterparty}],
        ...__IS_DEV__?{
            query_text$: /* language=SQL */
            `SELECT r.recorder$, r.rn$, r.period$, r.counterparty$,
       CASE WHEN r.is_debit$ THEN 'Invoice' ELSE 'Payment' END::sys_string100 AS direction$,
       r.amount$
FROM demo_settlement AS r
WHERE r.active$ AND r.debt_kind$ = (($2::jsonb ->> 'debt_kind')::demo_debt_kind$_ref)
  AND (NOT coalesce(($2::jsonb ->> 'has_begin')::boolean, false) OR r.period$ >= (($2::jsonb ->> 'begin_ts')::sys_timestamp))
  AND (NOT coalesce(($2::jsonb ->> 'has_end')::boolean, false) OR r.period$ <= (($2::jsonb ->> 'end_ts')::sys_timestamp))
  AND (coalesce(($2::jsonb ->> 'all_cp')::boolean, true) OR r.counterparty$ = (($2::jsonb ->> 'cp')::demo_counterparty$_ref))`
        }:undefined,
    } as const
}

export type Form = typeof demo_customer_balances
export class demo_customer_balances extends md_form {
    declare period$: unknown
    declare counterparty$: Ref<demo_counterparty>
    declare summary$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof summary$>>>
    declare details$: md_dynamic_view<DynamicViewResultRow<ReturnType<typeof details$>>>
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "customer-balances", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.finance$, sites$: [app_site.app$], navigation_text$: "Customer receivable balances, period turnovers, and invoice/payment drill-down", code$: 3532, description$: "Customer balances"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({period$: {role: attr_unknown, type: null, code$: 1, description$: "Period"}, counterparty$: {role: attr_ref, type: demo_counterparty, code$: 2, description$: "Customer"}, summary$: {role: attr_dynamic_view, type: summary$, main_field$: true, code$: 3, description$: "Summary"}, details$: {role: attr_dynamic_view, type: details$, code$: 4, description$: "By document"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return settlementBalancesForm$(form$, "receivable", demo_counterparty, demo_debt_kind)
}
