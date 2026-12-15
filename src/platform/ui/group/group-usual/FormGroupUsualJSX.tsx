import {ExtendedTooltipJSX, useExtendedTooltip$} from "src/platform/ui/common/ExtendedTooltipJSX"
import {useCallback, useContext, useEffect, useId, useState} from "react"
import {identifierCaption$} from "src/platform/metadata/metadata-representations"
import type {sys_ui_f_group_usual} from "src/platform/ui/model/ui-items"
import {getItemsJSX$} from "src/platform/ui/form/getItemChildren"
import {ui_enum_usual_group_behavior as behavior, ui_enum_usual_group_representation as representation} from "src/platform/ui/model/ui-enums"
import {groupContentStyle$, groupItemStyle$, useGroupContext$} from "src/platform/ui/group/group-usual/group-layout"
import styles from "src/platform/ui/group/group-usual/group-layout.module.css"

type UsualGroup$ = sys_ui_f_group_usual & {update_$(): void, set_cover_element_$(element$: HTMLElement | null): void}

export function FormGroupUsualJSX({item$}: {item$: sys_ui_f_group_usual}) {
    const group$ = item$ as UsualGroup$
    const tip$ = useExtendedTooltip$(group$)
    if (group$.visible$ === false && !group$.keep_mounted_when_hidden_$) return null
    const Context$ = group$.form$.group_layout_context_$
    if (group$.class_name$) return <ExtendedTooltipJSX tip$={tip$}><div aria-describedby={tip$.id$} role={tip$.id$ ? "group" : undefined} ref={group$.set_cover_element_$} className={group$.class_name$}
        hidden={group$.visible$ === false} style={group$.visible$ === false ? {display: "none"} : undefined}>
        <Context$.Provider value={{axis$: "vertical"}}>{getItemsJSX$(group$)}</Context$.Provider>
    </div></ExtendedTooltipJSX>
    return <ManagedGroup item$={group$} tip$={tip$}/>
}


function ManagedGroup({item$, tip$}: {item$: UsualGroup$, tip$: ReturnType<typeof useExtendedTooltip$>}) {
    const Context$ = item$.form$.group_layout_context_$, parent$ = useContext(Context$)
    const layout$ = useGroupContext$(item$, parent$), contentId$ = useId()
    const collapsed$ = item$.collapsed$ === true
    const [popupOpen$, setPopupOpen$] = useState(false)
    useEffect(() => () => { item$.popup_open_$ = false }, [item$])
    const registerPopover$ = useCallback((element$: HTMLDivElement | null) => {
        if (!element$) return
        const registered$ = item$.form$.native_popovers_$
        registered$.add(element$)
        return () => { registered$.delete(element$) }
    }, [item$])
    const collapsible$ = item$.behavior$ === behavior.collapsible$, popup$ = item$.behavior$ === behavior.pop_up$
    const title$ = collapsible$ && collapsed$ && item$.collapsed_representation_title$ || item$.title$ || identifierCaption$(item$.name$)
    const separator$ = item$.representation$ === representation.strong_separation$ ? "strong" :
        item$.representation$ === representation.normal_separation$ ? "normal" :
        item$.representation$ === representation.weak_separation$ ? "weak" : undefined
    const contents$ = <Context$.Provider value={layout$}>{getItemsJSX$(item$)}</Context$.Provider>
    const style$ = groupContentStyle$(item$, layout$.axis$, "flex-start", item$.form$.Form$.scale$)
    if (item$.vertical_scroll_on_reduce_size$) style$.overflowY = "auto"
    if (item$.padding_enabled$) style$.padding = ".5rem"
    const placement$ = groupItemStyle$(item$, parent$, item$.form$.Form$.scale$)
    if (collapsible$ && collapsed$ && parent$.axis$ === "vertical") placement$.flexGrow = 0
    return <ExtendedTooltipJSX tip$={tip$}><div role={tip$.id$ ? "group" : undefined} aria-describedby={tip$.id$} ref={item$.set_cover_element_$} className={styles.group} hidden={item$.visible$ === false}
        style={placement$} data-separation={separator$} data-indent={item$.show_left_margin$ || undefined}>
        {popup$ ? <button type="button" className={styles.title} popoverTarget={contentId$}
            aria-controls={contentId$} aria-expanded={popupOpen$}>{title$}</button> :
            collapsible$ ? <button type="button" className={styles.title} aria-expanded={!collapsed$} aria-controls={contentId$}
                onClick={() => {
                    item$.collapsed$ = !collapsed$
                    item$.update_$()
                }}>{title$}</button> :
            item$.show_title$ && title$ ? <div className={styles.title}>{title$}</div> : null}
        {popup$ ? <div id={contentId$} ref={registerPopover$} popover="auto" className={styles.popup}
            onToggle={event$ => {
                const open$ = event$.newState === "open"
                item$.popup_open_$ = open$
                setPopupOpen$(open$)
                if (open$) item$.form$.init_focus_$(item$)
            }}><div style={style$}>{contents$}</div></div> :
            <div id={contentId$} className={styles.content} hidden={collapsible$ && collapsed$}
                style={collapsible$ && collapsed$ ? undefined : style$}>{contents$}</div>}
    </div></ExtendedTooltipJSX>
}
