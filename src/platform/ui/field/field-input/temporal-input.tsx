import {useRef, type InputHTMLAttributes} from "react"
import type {md_temporal} from "src/platform/metadata/metadata"
import {formatTemporal$, parseTemporalInput$, temporalKind$} from "src/platform/core/format"
import styles from "src/platform/styles/ui-impl.module.css"

export type TemporalInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "type" | "value"> & {
    type$: typeof md_temporal
    value$: Date
    edit_text$?: string
    show_picker$: boolean
    before_edit_$?: (resume$: () => void) => boolean
    input_ref$?: (element$: HTMLInputElement | null) => void
    on_change$: (text$: string) => void
}

export function temporalInputValue$(text$: string, type$: typeof md_temporal, previous$?: Date) {
    return parseTemporalInput$(text$, type$, previous$)
}

export function TemporalInput({type$, value$, edit_text$, show_picker$, input_ref$, before_edit_$, on_change$, onKeyDown, ...inputProps$}: TemporalInputProps) {
    const picker$ = useRef<HTMLInputElement>(null)
    const input$ = useRef<HTMLInputElement>(null)
    const kind$ = temporalKind$(type$)
    const kinds$ = kind$?.metadata_$.values_$
    const nativeType$ = kind$ !== undefined && kind$ === kinds$?.time$ ? "time" : kind$ === undefined || kind$ === kinds$?.timestamp$ || kind$ === kinds$?.date_time$ ? "datetime-local" : kind$ === kinds$?.month$ ? "month" : "date"
    const iso$ = value$.getTime() === type$.empty_value_$!.getTime() ? "" : new Date(value$.getTime()).toISOString()
    const nativeValue$ = !iso$ ? "" : nativeType$ === "time" ? iso$.slice(11, 19) : nativeType$ === "datetime-local" ? iso$.slice(0, -1) : nativeType$ === "month" ? iso$.slice(0, 7) : iso$.slice(0, 10)
    function openPicker$() {
        if (show_picker$ && !inputProps$.readOnly && !inputProps$.disabled && before_edit_$?.(openPicker$) !== false)
            picker$.current?.showPicker()
    }
    function applyDate$(selected$: string) {
        const isoText$ = !selected$ ? undefined : nativeType$ === "time" ? `0001-01-01T${selected$}Z`
            : nativeType$ === "datetime-local" ? `${selected$}Z` : nativeType$ === "month" ? `${selected$}-01T00:00:00Z` : `${selected$}T00:00:00Z`
        on_change$(formatTemporal$(type$.adjust_value$(isoText$), type$, true))
        input$.current?.focus({preventScroll: true})
    }
    return <>
        <input {...inputProps$} type="text" autoComplete="off"
            ref={element$ => {input$.current = element$; input_ref$?.(element$)}}
            value={edit_text$ ?? formatTemporal$(value$, type$, true)}
            onChange={event$ => on_change$(event$.currentTarget.value)}
            onKeyDown={event$ => {
                if (event$.key === "F4" && !event$.altKey && !event$.ctrlKey && !event$.metaKey && !event$.shiftKey && show_picker$) {
                    event$.preventDefault()
                    event$.stopPropagation()
                    openPicker$()
                } else onKeyDown?.(event$)
            }}
        />
        {show_picker$ && <>
            <input ref={picker$} type={nativeType$} tabIndex={-1} aria-label="Date and time picker"
                style={{position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none"}}
                value={nativeValue$} step={kind$ !== undefined && kind$ === kinds$?.timestamp$ ? 0.001 : nativeType$ === "time" || nativeType$ === "datetime-local" ? 1 : undefined}
                onChange={event$ => {
                    const selected$ = event$.currentTarget.value
                    if (before_edit_$?.(() => applyDate$(selected$)) === false) event$.currentTarget.value = nativeValue$
                    else applyDate$(selected$)
                }}
            />
            <button type="button" tabIndex={-1} className={styles.fieldButton} title={kind$ !== undefined && kind$ === kinds$?.timestamp$ ? "Choose date and time (UTC)" : "Choose date and time"}
                disabled={inputProps$.readOnly || inputProps$.disabled} onPointerDown={event$ => event$.preventDefault()} onClick={openPicker$}>▦</button>
        </>}
    </>
}
