import {cloneElement, useId, type CSSProperties, type ReactElement} from "react"
import type {sys_ui_f_item} from "src/platform/ui/model/ui-items"
import {ui_enum_tooltip_representation as mode} from "src/platform/ui/model/ui-enums"
import styles from "src/platform/styles/ui-impl.module.css"

export function useExtendedTooltip$(item$: sys_ui_f_item) {
    const id$ = useId()
    const mode$ = item$.tooltip_representation$
    const text$ = item$.extended_tooltip$
    const visible$ = !!text$ && mode$ !== mode.none$
    const placement$ = mode$ === mode.show_top$ ? "top" : mode$ === mode.show_left$ ? "left" :
        mode$ === mode.show_right$ ? "right" : mode$ === mode.show_bottom$ || mode$ === mode.show_auto$ ? "bottom" : "button"
    return {id$: visible$ ? id$ : undefined, text$, placement$}
}

export function ExtendedTooltipJSX({tip$, children}: {tip$: ReturnType<typeof useExtendedTooltip$>, children: ReactElement<{style?: CSSProperties}>}) {
    if (!tip$.id$) return children
    const button$ = tip$.placement$ === "button"
    // The wrapper is now the group's flex item. Keep the field's authored width and stretch there.
    const inner$ = {...children.props.style}, outer$: CSSProperties = {}
    for (const key$ of ["width", "minWidth", "maxWidth", "flex", "flexBasis", "flexShrink", "flexGrow", "alignSelf"] as const) {
        if (inner$[key$] === undefined) continue
        Object.assign(outer$, {[key$]: inner$[key$]})
        delete inner$[key$]
    }
    return <div className={styles.extendedTooltipLayout} style={outer$} data-extended-tooltip-placement={tip$.placement$}>
        {cloneElement(children, {style: inner$})}
        {button$ && <button type="button" aria-label="Help" aria-describedby={tip$.id$}
            className={styles.extendedTooltipButton} popoverTarget={tip$.id$} onKeyDown={event$ => {
                const popup$ = event$.currentTarget.popoverTargetElement
                if (event$.key === "Escape" && popup$ instanceof HTMLElement && popup$.matches(":popover-open")) {
                    event$.preventDefault()
                    event$.stopPropagation()
                    popup$.hidePopover()
                }
            }}>?</button>}
        <span id={tip$.id$} role={button$ ? "tooltip" : undefined} popover={button$ ? "auto" : undefined}
            className={styles.extendedTooltipText}>{tip$.text$}</span>
    </div>
}
