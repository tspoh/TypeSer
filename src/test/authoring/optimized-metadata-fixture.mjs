import "src/test/authoring/accounting-design-fixture"
import {STORE_PATH} from "src/platform/core/constants"
import {sys_accounting_register_record_set} from "src/platform/runtime/accounting-register-runtime"
import {sys_accounting_boundary, sys_field_indexing, attr_scalar, attr_standard, md_accounting_register, md_chart_of_accounts, md_document, sys_timestamp, sys_integer, sys_bool} from "src/platform/metadata/metadata"
import {validateAccountingRegister$} from "src/platform/metadata/accounting-register"
import {q_dynamic_query_language, q_settings_item_state, q_settings_item_view_mode} from "src/platform/query/query-metadata"
import {normalizeReportSchema$} from "src/platform/skd/schema-compiler"
import {qSchemaToReportDto$, stateEnumToString$, viewModeEnumToString$} from "src/platform/skd/settings-composer"

export function exercise() {
    class chart extends md_chart_of_accounts { static fields_$ = {} }
    class recorder extends md_document {}
    class ledger extends md_accounting_register {
        static chart_of_accounts$ = chart
        static correspondence$ = true
        static period_adjustment_length$ = 0
    }
    const fields = Object.entries({period$:sys_timestamp, recorder$:recorder, rn$:sys_integer,
        active$:sys_bool, account_dr$:chart, account_cr$:chart}).map(([name$,value_type$]) =>
        Object.assign(new attr_standard(), {name$,value_type$}))
    const errors = []
    for (const invalid of [{accounting_flag$: undefined}, {ext_dimension_accounting_flag$: null}, {deny_incomplete_values$: false}]) {
        ledger.accounting_binding_$ = () => ({dimensions$: [],resources$: [{name$: "value$",balance$: true,...invalid}]})
        try { validateAccountingRegister$(ledger,fields) } catch (error) { errors.push(error.message) }
    }
    const results = []
    for (const language of [q_dynamic_query_language.sql$.ref$, q_dynamic_query_language.onec$.ref$]) {
        const data = {data_sets$: {iterate: () => [{query$: {query$: "SELECT 7",query_language$: language}}]}}
        for (const schema of [data, {[STORE_PATH]: data}]) {
            const dto = normalizeReportSchema$(schema,"sample")
            results.push([dto.queryText, dto.queryLanguage, qSchemaToReportDto$(schema,"sample").queryLanguage])
        }
    }
    return JSON.stringify({errors,results,field:Object.keys({data_sets$:true})[0],
        state:stateEnumToString$(q_settings_item_state.disabled$.ref$),
        mode:viewModeEnumToString$(q_settings_item_view_mode.inaccessible$.ref$)})
}

export async function exerciseSelection() {
    const keys = {analytic$:true}
    const [name$] = Object.keys(keys)
    class register extends md_accounting_register {
        static code$ = 132
        static period_adjustment_length$ = 2
        static fields_$ = {analytic$:Object.assign(new attr_scalar(), {
            name$, code$: 8, value_type$: sys_integer, indexing$:sys_field_indexing.with_additional_ordering$,
        })}
    }
    const calls = []
    const set = new sys_accounting_register_record_set(register, async request => {calls.push(request); return []})
    const boundary = Object.assign(new sys_accounting_boundary(), {
        period$:new Date("2025-01-01T00:00:00Z"), period_adjustment$:17, recorder$:null, inclusive$:false,
    })
    await set.select_$(undefined, boundary, {analytic$:null}, name$ + " desc")
    const errors = []
    for (const order of [name$ + " descending", name$ + " desc extra", "asc desc"]) {
        try { await set.select_$(undefined,undefined,undefined,order) } catch (error) { errors.push(error.message) }
    }
    boundary.period_adjustment$ = 100
    try { await set.select_$(boundary) } catch (error) { errors.push(error.message) }
    return JSON.stringify({calls, errors})
}
