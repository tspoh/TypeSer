import {useId, useRef, useState} from "react"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import type {sys_ui_f_field_period} from "src/platform/ui/model/ui-items"
import {ui_enum_form_item_title_location as location} from "src/platform/ui/model/ui-enums"
import {formItemLayout$, itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import {formItemFontStyle$} from "src/platform/ui/form/form-item-font"
import {ExtendedTooltipJSX, useExtendedTooltip$} from "src/platform/ui/common/ExtendedTooltipJSX"
import {formatStandardPeriod$, resolveStandardPeriod$, shiftStandardPeriod$, sys_standard_period, sys_standard_period_variant as variant} from "./standard-period"
import styles from "src/platform/styles/ui-impl.module.css"

function dateText$(date$: Date | null) { return date$?.toISOString().slice(0, 10) ?? "" }

export function MaterializedFieldPeriodJSX({item$}: {item$: unknown}) {
    const item = item$ as sys_ui_f_field_period & RuntimeItem<any>
    const dialog$ = useRef<HTMLDialogElement>(null), titleId$ = useId()
    const [kind$, setKind$] = useState(variant.custom$)
    const [start$, setStart$] = useState(""), [end$, setEnd$] = useState("")
    const [anchor$, setAnchor$] = useState("")
    const tip$ = useExtendedTooltip$(item)
    if (item.visible$ === false) return null
    const field$ = item.attributes$?.data_path$
    const disabled$ = item.enabled$ === false || item.read_only$ === true ||
        item.read_only$ == null && field$?.frozen$ === true || item.form$.item_read_only_$(item)
    const value$ = item.data_path$ instanceof sys_standard_period ? item.data_path$ : sys_standard_period.adjust_value$()
    function save$(period$: sys_standard_period) {
        if (disabled$) return
        const same$ = value$.variant$ === period$.variant$ && dateText$(value$.anchor_date$) === dateText$(period$.anchor_date$) &&
            dateText$(value$.start_date$) === dateText$(period$.start_date$) &&
            dateText$(value$.end_date$) === dateText$(period$.end_date$)
        if (same$) return
        item.data_path$ = period$
        item.form$.notify_interactive_change_$(item, true)
        item.on_change$?.({item$: item})
    }
    function showBounds$(period$: sys_standard_period, now$?: Date) {
        const bounds$ = resolveStandardPeriod$(period$, now$)
        setStart$(dateText$(bounds$.start_date$))
        setEnd$(dateText$(bounds$.end_date$))
    }
    function select$(kind$: variant) {
        setKind$(kind$)
        setAnchor$("")
        if (kind$ !== variant.custom$) showBounds$(sys_standard_period.adjust_value$({variant$: kind$}))
    }
    function open$() {
        setKind$(value$.variant$)
        setAnchor$(dateText$(value$.anchor_date$))
        showBounds$(value$)
        dialog$.current?.showModal()
    }
    const title$ = item.title$ || field$?.description$ || "Period"
    const invalid$ = !!(start$ && end$ && start$ > end$)
    const loc$ = item.title_location$
    return <ExtendedTooltipJSX tip$={tip$}><div className={styles.erpField + " " + (item.class_name$ || "")} ref={item.set_cover_element_$}
        data-caption={loc$ === location.top$ ? "top" : loc$ === location.right$ ? "right" : loc$ === location.bottom$ ? "bottom" : "left"}
        style={{...formItemLayout$(item), ...formItemFontStyle$(item.font$), textAlign: itemTextAlign$(item)}}
        onFocusCapture={() => item.form$.set_active_item_$(item)}>
        {loc$ !== location.none$ && <span>{title$}</span>}
        <span role="group" aria-label={title$} aria-describedby={tip$.id$} className={styles.periodButtons}>
            <button type="button" ref={item.set_element_$} id={item.html_id$ || undefined} onClick={open$} disabled={disabled$}>{formatStandardPeriod$(value$, undefined, item.empty_caption$ || undefined)}</button>
            <button type="button" aria-label="Previous period" disabled={disabled$} onClick={() => save$(shiftStandardPeriod$(value$, -1))}>‹</button>
            <button type="button" aria-label="Next period" disabled={disabled$} onClick={() => save$(shiftStandardPeriod$(value$, 1))}>›</button>
            <button type="button" aria-label="Choose period" disabled={disabled$} onClick={open$}>…</button>
            <button type="button" aria-label="Clear period" disabled={disabled$} onClick={() => save$(sys_standard_period.adjust_value$())}>×</button>
        </span>
        <dialog ref={dialog$} aria-labelledby={titleId$} className={styles.periodDialog} onKeyDown={e$ => e$.stopPropagation()}>
            <strong id={titleId$}>{title$}</strong>
            <label>Period <select value={kind$.id$} onChange={e$ => select$(Object.values(variant.values_$).find(v$ => v$.id$ === Number(e$.target.value))!)}>
                {Object.values(variant.values_$).map(v$ => <option key={v$.id$} value={v$.id$}>{v$.description$}</option>)}
            </select></label>
            {kind$ !== variant.custom$ && <label>Reference date <input type="date" value={anchor$} onChange={e$ => {
                setAnchor$(e$.target.value)
                const base$ = e$.target.valueAsDate ?? undefined
                showBounds$(sys_standard_period.adjust_value$({variant$: kind$}), base$)
            }}/></label>}
            <label>Start date <input type="date" value={start$} onChange={e$ => { setKind$(variant.custom$); setStart$(e$.target.value) }}/></label>
            <label>End date <input type="date" value={end$} onChange={e$ => { setKind$(variant.custom$); setEnd$(e$.target.value) }}/></label>
            {invalid$ && <span role="alert">Start date must be on or before end date.</span>}
            <footer><button type="button" disabled={disabled$ || invalid$} onClick={() => {
                const custom$ = kind$ === variant.custom$
                save$(sys_standard_period.adjust_value$({variant$: kind$, anchor_date$: !custom$ && anchor$ ? new Date(anchor$) : null,
                    start_date$: custom$ && start$ ? new Date(start$) : null, end_date$: custom$ && end$ ? new Date(end$) : null}))
                dialog$.current?.close()
            }}>OK</button><button type="button" onClick={() => dialog$.current?.close()}>Cancel</button></footer>
        </dialog>
    </div></ExtendedTooltipJSX>
}
