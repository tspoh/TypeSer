import {useEffect, useReducer, useState} from "react"
import {errorMessage$} from "src/platform/core/utils"
import {sys_auto_change_record, type Md_root} from "src/platform/metadata/metadata"
import {exchangeContentKind$, exchangeTarget$, validateExchangeContent$} from "src/platform/metadata/exchange-plan"
import {metadataClassSourceName$} from "./class-source"
import {exchangeContentGroup$, type ExchangeContentDraft$} from "./exchange-content"
import styles from "./root-layout.module.css"

type Candidate$ = {token$: Md_root, id$: number, new$: boolean}
type EditorProps$ = {
    draft$: ExchangeContentDraft$
    candidates$: Candidate$[]
    readSource$: () => Promise<string>
    readOnly$: boolean
    onChange$: () => void
}

export function ExchangeContentEditor$({draft$, candidates$, readSource$, readOnly$, onChange$}: EditorProps$) {
    const [search$, search] = useState("")
    const [kind$, kind] = useState(0)
    const [byName$, sort] = useState(false)
    const [included$, filter] = useState(false)
    const [failure$, fail] = useState("")
    const [, refresh] = useReducer(n$ => n$ + 1, 0)
    const current$ = draft$.entries$
    const live$ = new Set(candidates$.map(r$ => r$.token$))
    const new$ = new Set(candidates$.filter(r$ => r$.new$).map(r$ => r$.token$))
    let issue$ = draft$.problem$
    if (!issue$) {
        try {
            validateExchangeContent$(draft$.plan$, live$, current$, new$)
        } catch (error$) {
            issue$ = errorMessage$(error$)
        }
    }
    useEffect(() => {
        if (readOnly$ || draft$.inspected$ || issue$) return
        let active$ = true
        void readSource$().then(source$ => {
            if (!active$) return
            draft$.inspect$(source$)
            refresh()
        }).catch(error$ => {if (active$) fail(errorMessage$(error$))})
        return () => {active$ = false}
    }, [draft$, readOnly$, issue$])
    const disabled$ = readOnly$ || !!issue$ || !!failure$ || !draft$.inspected$ || !!draft$.readOnly$
    const groups$ = ["All kinds", "Settings", "Characteristic type plan", "Catalog", "Document",
        "Independent information register", "Information register", "Accumulation register", "Turnover register",
        "Accounting register", "Chart of accounts"]
    const columns$ = candidates$.flatMap(({token$, id$}) => {
        const typeKind$ = exchangeContentKind$(token$)
        const group$ = exchangeContentGroup$(token$)
        if (!group$) return []
        const label$ = metadataClassSourceName$(token$)
        const description$ = String(token$.description$ ?? "")
        const index$ = current$.findIndex(item$ => item$.type$ === token$)
        if (included$ && index$ < 0 || kind$ && kind$ !== typeKind$ ||
            !(label$ + " " + description$).toLowerCase().includes(search$.trim().toLowerCase())) return []
        let key$ = "", reason$ = ""
        try {
            const target$ = exchangeTarget$(draft$.plan$, token$, live$, draft$.plan$.name + ".content$." + label$, new$)
            key$ = target$.key_kind === "ref" ? "Reference" : target$.key_kind === "recorder" ? "Recorder" :
                target$.filter$.length ? "Main filter · " + target$.filter$.map(f$ => f$.name$).join(", ") :
                    "Empty main filter · entire register"
        } catch (error$) {
            reason$ = errorMessage$(error$)
        }
        return [{token$, id$, label$, description$, typeKind$, group$, index$, key$, reason$}]
    }).sort((a$, b$) => byName$ ? a$.label$.localeCompare(b$.label$) :
        Number(a$.index$ < 0) - Number(b$.index$ < 0) || a$.group$ - b$.group$ || a$.index$ - b$.index$ ||
        a$.label$.localeCompare(b$.label$))
    const changed$ = () => {onChange$(); refresh()}
    const removed$ = draft$.original$.filter(old$ => old$.type$ && !current$.some(now$ => now$.type$ === old$.type$))
    return <section className={styles.exchangeContent} aria-label="Content">
        <div className={styles.exchangeHeading}>
            <strong>Content ({current$.length})</strong>
            {draft$.changed$ && <button type="button" onClick={() => {
                draft$.entries$ = draft$.original$
                changed$()
            }}>Cancel content changes</button>}
        </div>
        {(issue$ || failure$) && <div role="alert">{issue$ || failure$}</div>}
        {!issue$ && !failure$ && disabled$ && <div role="status">
            {draft$.readOnly$ || (readOnly$ ? "Read only" : "Checking the source…")}
        </div>}
        {!!removed$.length && <div className={styles.exchangeWarning} role="status">
            Publishing {metadataClassSourceName$(draft$.plan$)} will clear pending and numbered registrations
            for {removed$.map(e$ => metadataClassSourceName$(e$.type$)).join(", ")} at every recipient of this plan.
            Re-adding a type will not restore registrations.
        </div>}
        {!current$.length && !issue$ && <div>No types included.</div>}
        <div className={styles.exchangeTools}>
            <input type="search" aria-label="Search content" placeholder="Find a type or synonym" value={search$}
                onChange={e$ => search(e$.target.value)}/>
            <select aria-label="Metadata kind" value={kind$} onChange={e$ => kind(Number(e$.target.value))}>
                {groups$.map((title$, i$) => <option key={i$} value={i$}>{title$}</option>)}
            </select>
            <label><input type="checkbox" checked={included$} onChange={e$ => filter(e$.target.checked)}/> Included only</label>
            <label><input type="checkbox" checked={byName$} onChange={e$ => sort(e$.target.checked)}/> Sort by name</label>
        </div>
        <div className={styles.exchangeScroll}>
            <table>
                <thead><tr><th>Type and synonym</th><th>Kind and registration key</th><th>Registration</th><th>Order</th></tr></thead>
                <tbody>
                    {columns$.map(({token$, label$, id$, description$, typeKind$, group$, key$, index$, reason$}) => {
                        const mode$ = index$ < 0 ? "off" : current$[index$].auto_record$ === sys_auto_change_record.allow$ ? "auto" : "manual"
                        const siblings$ = current$.filter(e$ => exchangeContentGroup$(e$.type$) === group$)
                        const order$ = siblings$.findIndex(e$ => e$.type$ === token$)
                        const move$ = (shift$: -1 | 1) => {
                            draft$.move$(token$, shift$)
                            changed$()
                        }
                        return <tr key={id$} data-included={index$ >= 0}>
                            <td><b>{label$}</b><small>{description$}</small></td>
                            <td>{groups$[typeKind$]}<small>{reason$ || key$}</small></td>
                            <td><select aria-label={"Registration for " + label$} value={mode$} disabled={disabled$ || !!reason$}
                                onChange={event$ => {
                                    const value$ = event$.target.value
                                    draft$.set$(token$, value$ === "off" ? undefined : value$ === "auto" ?
                                        sys_auto_change_record.allow$ : sys_auto_change_record.deny$)
                                    changed$()
                                }}>
                                <option value="off">Not included</option>
                                <option value="manual">Manual</option>
                                <option value="auto">Automatic</option>
                            </select></td>
                            <td>{order$ >= 0 && <div className={styles.exchangeOrder}>
                                <span>{order$ + 1}</span>
                                <button type="button" disabled={disabled$ || !order$}
                                    aria-label={"Move " + label$ + " up"} onClick={() => move$(-1)}>↑</button>
                                <button type="button" disabled={disabled$ || order$ === siblings$.length - 1}
                                    aria-label={"Move " + label$ + " down"} onClick={() => move$(1)}>↓</button>
                            </div>}</td>
                        </tr>
                    })}
                </tbody>
            </table>
            {!columns$.length && <p>No matching types.</p>}
        </div>
        <small>Arrows move a type within its delivery group. All register kinds share one group.</small>
    </section>
}
