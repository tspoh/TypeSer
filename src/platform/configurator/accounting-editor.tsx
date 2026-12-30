import {useState, useSyncExternalStore} from "react"
import {errorMessage$, isSubtype$} from "src/platform/core/utils"
import {
    type attr_field, type Md_root, md_accounting_register, md_characteristic_type_plan, md_chart_of_accounts,
    md_number, md_persistent, md_ref_union, md_scalar_ref_union, md_scalars, type md_string,
    sys_any_number, sys_bool, sys_data_time, sys_number_mode, sys_string100,
} from "src/platform/metadata/metadata"
import {isChartOfAccounts$} from "src/platform/metadata/accounting-register"
import {isValidRecorderType$} from "src/platform/metadata/recorder-type"
import {metadataClassSourceName$ as title$} from "./class-source"
import type {AccountingDesign$, AccountingDesignHost$, RegisterLine$} from "./accounting-design"
import styles from "./root-layout.module.css"

type Editor$ = {
    draft$: AccountingDesign$
    host$: AccountingDesignHost$
    readOnly$: boolean
    onChange$: () => void
}
type Apply$ = (action$: () => void) => void

function TypeChoice$<T extends Md_root>({title, options, value, empty, change}: {
    title: string, options: T[], value: T | null, empty: string, change: (type$: T | null) => void
}) {
    return <label>{title}<select aria-label={title} value={value ? title$(value) : ""} onChange={e$ => {
        change(options.find(t$ => title$(t$) === e$.target.value) ?? null)
    }}>
        <option value="">{empty}</option>
        {options.map(t$ => <option key={title$(t$)} value={title$(t$)}>{title$(t$)}</option>)}
    </select></label>
}

function ChartFields$({draft$, host$, apply$, chart$}: Editor$ & {apply$: Apply$, chart$: typeof md_chart_of_accounts}) {
    const [plan$, plan] = useState(() => chart$.ext_dimension_types_plan$)
    const [references$, references] = useState<Md_root[]>([])
    const [parent$, parent] = useState(!!chart$.fields_$?.parent$ || !chart$.code$)
    const [length$, length] = useState((chart$.fields_$?.code$?.value_type$ as typeof md_string)?.length$ || 8)
    const names$ = (fields$?: readonly attr_field[]) => fields$?.map(f$ => f$.name$.slice(0, -1)).join(", ") ?? ""
    const [flags$, flags] = useState(names$(chart$.accounting_flags_$?.()))
    const [ext$, ext] = useState(names$(chart$.ext_dimension_accounting_flags_$?.()))
    const split$ = (value$: string) => value$.split(",").map(s$ => s$.trim()).filter(Boolean)
    const plans$ = host$.available$.filter((t$): t$ is typeof md_characteristic_type_plan => isSubtype$(t$, md_characteristic_type_plan))
    return <>
        <div className={styles.accountingGrid}>
            <label>Code length<input type="number" min={1} value={length$} onChange={e$ => length(Number(e$.target.value))}/></label>
            <label><input type="checkbox" checked={parent$} onChange={e$ => parent(e$.target.checked)}/> Hierarchical accounts</label>
        </div>
        <TypeChoice$ title="Dimension type plan" value={plan$} options={plans$} change={t$ => plan(() => t$)}
            empty={chart$.max_ext_dimension_count$ ? "Create a plan" : "None"}/>
        {!!chart$.max_ext_dimension_count$ && !plan$ && <>
            <span>A new plan accepts text, numbers (15,2), dates, booleans and the references you select.</span>
            <div className={styles.accountingRefs}>
                {host$.available$.filter(t$ => isSubtype$(t$, md_persistent) && t$ !== chart$).map(t$ =>
                    <label key={title$(t$)}><input type="checkbox" checked={references$.includes(t$)}
                        onChange={e$ => references(e$.target.checked ? [...references$, t$] : references$.filter(v$ => v$ !== t$))}/>
                        {title$(t$)}</label>)}
            </div>
        </>}
        <label>Account flags<input type="text" value={flags$} placeholder="Comma-separated field names" onChange={e$ => flags(e$.target.value)}/></label>
        <label>Dimension flags<input type="text" value={ext$} placeholder="Comma-separated field names" onChange={e$ => ext(e$.target.value)}/></label>
        <button type="button" onClick={() => apply$(() => draft$.setChart$(host$, {
            codeLength$: length$, hierarchy$: parent$, plan$, references$, flags$: split$(flags$), extFlags$: split$(ext$),
        }))}>Apply chart fields</button>
    </>
}

function FlagChoice$({options, value, label, change}: {
    options?: readonly attr_field[], value?: attr_field, label: string, change: (f$?: attr_field) => void
}) {
    if (!options?.length && !value) return null
    return <label>{label}<select aria-label={label} value={value?.name$ ?? ""}
        onChange={e$ => change(options?.find(f$ => f$.name$ === e$.target.value))}>
        <option value="">None</option>
        {options?.map(f$ => <option key={f$.name$} value={f$.name$}>{f$.name$.slice(0, -1)}</option>)}
    </select></label>
}

function RegisterFields$({draft$, host$, apply$, register$}: Editor$ & {apply$: Apply$, register$: typeof md_accounting_register}) {
    const [chart$, chart] = useState<typeof md_chart_of_accounts | null>(() => register$.chart_of_accounts$ || null)
    const current$ = register$.fields_$?.recorder$?.value_type$
    const [recorder$, recorder] = useState<Md_root | null>(() => current$ && isValidRecorderType$(current$) ? current$ : null)
    const choices$ = [...new Set([sys_string100, sys_data_time, sys_bool, sys_any_number, ...host$.available$,
        ...draft$.lines$.map(row$ => row$.valueType$)])]
    const resources$ = choices$.filter(t$ => isSubtype$(t$, md_number) && (t$ as typeof md_number).mode$ !== sys_number_mode.unsigned$)
    const dimensions$ = choices$.filter(t$ => [md_scalars, md_persistent, md_ref_union, md_scalar_ref_union].some(base$ => isSubtype$(t$, base$)))
    const newLine$ = (resource$: boolean, name$: string): RegisterLine$ => ({
        name$, resource$, balance$: true, deny$: false, valueType$: resource$ ? sys_any_number : sys_string100,
    })
    const [lines$, lines] = useState<RegisterLine$[]>(() => draft$.lines$.length ? draft$.lines$ : [newLine$(true, "amount")])
    const patch$ = (index$: number, changes$: Partial<RegisterLine$>) =>
        lines(items$ => items$.map((row$, i$) => index$ === i$ ? {...row$, ...changes$} : row$))
    return <>
        <div className={styles.accountingGrid}>
            <TypeChoice$ title="Account plan" options={host$.available$.filter(isChartOfAccounts$)} value={chart$}
                empty="Select a chart" change={t$ => {
                    chart(() => t$)
                    lines(items$ => items$.map(row$ => ({...row$, flag$: undefined, extFlag$: undefined})))
                }}/>
            <TypeChoice$ title="Recorder" options={host$.available$.filter(t$ => isValidRecorderType$(t$))}
                value={recorder$} change={t$ => recorder(() => t$)} empty="Create a document"/>
        </div>
        {lines$.map((row$, i$) => <fieldset className={styles.accountingLine} key={i$}>
            <legend>{row$.resource$ ? "Resource" : "Dimension"} {i$ + 1}</legend>
            <div className={styles.accountingGrid}>
                <label>Field name<input type="text" value={row$.name$.replace(/\$$/, "")}
                    onChange={e$ => patch$(i$, {name$: e$.target.value})}/></label>
                <TypeChoice$ title="Value type" options={row$.resource$ ? resources$ : dimensions$} value={row$.valueType$}
                    empty="Choose a type" change={type$ => {if (type$) patch$(i$, {valueType$: type$})}}/>
                <label><input type="checkbox" checked={row$.balance$}
                    onChange={e$ => patch$(i$, {balance$: e$.target.checked,
                        flag$: e$.target.checked && register$.correspondence$ ? undefined : row$.flag$})}/> Balance</label>
                {!row$.resource$ && <label><input type="checkbox" checked={row$.deny$}
                    onChange={e$ => patch$(i$, {deny$: e$.target.checked})}/> Deny incomplete values</label>}
                {(!register$.correspondence$ || !row$.balance$) && <FlagChoice$ label="Account flag"
                    options={chart$?.accounting_flags_$?.()} value={row$.flag$} change={flag$ => patch$(i$, {flag$})}/>}
                {row$.resource$ && <FlagChoice$ label="Dimension flag" options={chart$?.ext_dimension_accounting_flags_$?.()}
                    value={row$.extFlag$} change={extFlag$ => patch$(i$, {extFlag$})}/>}
                <button type="button" onClick={() => lines(lines$.filter((_, index$) => i$ !== index$))}>Remove line</button>
            </div>
        </fieldset>)}
        <div className={styles.accountingTools}>
            <button type="button" onClick={() => lines([...lines$, newLine$(false, "")])}>Add dimension</button>
            <button type="button" onClick={() => lines([...lines$, newLine$(true, "")])}>Add resource</button>
        </div>
        <span>Applying replaces the bound fields. Review removals in the metadata tree before saving.</span>
        <button type="button" disabled={!chart$} onClick={() => apply$(() => {
            if (chart$) draft$.setRegister$(host$, {chart$, recorder$, lines$})
        })}>Apply register fields</button>
    </>
}

export function AccountingEditor$(props$: Editor$) {
    const {owner$} = props$.draft$
    useSyncExternalStore(props$.draft$.subscribe$, props$.draft$.snapshot$)
    const [error$, error] = useState("")
    const [revision$, revision] = useState(0)
    const apply$: Apply$ = action$ => {
        try {
            action$()
            props$.onChange$()
            revision(n$ => n$ + 1)
            error("")
        } catch (failure$) {
            error(errorMessage$(failure$))
        }
    }
    const chart$ = isChartOfAccounts$(owner$)
    return <details className={styles.accountingPanel} open={!owner$.code$}>
        <summary>{chart$ ? "Chart fields and flags" : "Dimensions and resources"}</summary>
        <fieldset disabled={props$.readOnly$} key={revision$} className={styles.accountingForm}>
            {chart$ ? <ChartFields$ {...props$} chart$={owner$} apply$={apply$}/> :
                <RegisterFields$ {...props$} register$={owner$ as typeof md_accounting_register} apply$={apply$}/>}
            {error$ ? <span role="alert">{error$}</span> : revision$ > 0 && <span role="status">Fields applied to the configuration draft.</span>}
        </fieldset>
    </details>
}
