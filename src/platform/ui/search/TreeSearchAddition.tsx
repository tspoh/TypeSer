import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import {useLayoutEffect, useRef} from "react"
import type {sys_ui_addon, sys_ui_f_tree_view} from "src/platform/ui/model/ui-items"
import {createScalarInputInteraction$} from "src/platform/ui/common/scalar-input-interaction"
import styles from "./search.module.css"

export function TreeSearchAddition$({item$, tree$}: {item$: sys_ui_addon, tree$: sys_ui_f_tree_view<any>}) {
    const input$ = useRef<HTMLInputElement>(null)
    const allowed$ = () => item$.visible$ !== false && item$.enabled$ !== false &&
        tree$.visible$ !== false && tree$.enabled$ !== false && !tree$.form$.layout_states_$.blocked$ &&
        !(tree$.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$ &&
        !tree$.form$.lifetime_signal_$.aborted
    const setText$ = (text$: string) => {
        tree$.search_query$ = text$
        item$.update_$()
    }
    useLayoutEffect(() => {
        if (!input$.current) return
        const registration$ = createScalarInputInteraction$({
            element_$: () => input$.current, allowed_$: allowed$, enter_$: current$ => current$(),
            edit_$: text$ => { setText$(text$); return true }, commit_$: current$ => current$(),
        })
        item$.search_interaction_$ = registration$.controller$
        return () => {
            registration$.dispose_$()
            if (item$.search_interaction_$ === registration$.controller$) item$.search_interaction_$ = undefined
        }
    }, [item$, tree$, item$.visible$])
    if (item$.visible$ === false) return null
    const title$ = item$.title$ || "Search tree"
    const clear$ = () => { setText$(""); input$.current?.focus() }
    return <div className={[styles.treeSearch, item$.class_name$].filter(Boolean).join(" ")} style={formItemLayout$(item$)}>
        <svg className={styles.treeSearchIcon} viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.75" strokeLinecap="round" aria-hidden="true" focusable="false">
            <circle cx="8.5" cy="8.5" r="5.5"/>
            <line x1="12.5" y1="12.5" x2="17" y2="17"/>
        </svg>
        <input ref={element$ => { input$.current = element$; item$.set_element_$(element$) }}
            type="text" inputMode="search" spellCheck={false} aria-label={title$} placeholder={title$}
            disabled={!allowed$()} value={tree$.search_query$}
            onChange={event$ => setText$(event$.currentTarget.value)}
            onKeyDown={event$ => {
                if (event$.key === "Escape" && !event$.nativeEvent.isComposing && tree$.search_query$) {
                    event$.preventDefault()
                    event$.stopPropagation()
                    clear$()
                }
            }}/>
        {tree$.search_query$ && <button type="button" aria-label="Clear search" disabled={!allowed$()} onClick={clear$}>×</button>}
    </div>
}
