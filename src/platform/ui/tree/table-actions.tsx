import {useLayoutEffect, useMemo, useRef} from "react"
import {Icon} from "@iconify/react/offline"
import pencil from "@iconify-icons/mdi/pencil"
import copy from "@iconify-icons/mdi/content-copy"
import mark from "@iconify-icons/mdi/bookmark-minus-outline"
import trash from "@iconify-icons/mdi/delete-outline"
import post from "@iconify-icons/mdi/check"
import undo from "@iconify-icons/mdi/undo"
import search from "@iconify-icons/mdi/magnify"
import actionIcon from "@iconify-icons/mdi/play-outline"
import {DropDownPortal$, closeAllPortals$} from "src/platform/ui/common/DropDownPortal"
import type {MenuLevel$} from "src/platform/ui/common/menu-registration"
import type {Row} from "src/platform/metadata/impl-tree"
import type {TableCommandOption$} from "src/platform/ui/model/ui-items"
import type {TreeTableState} from "src/platform/ui/tree/tree"
import {formatShortcut$, shortcutTooltip$} from "src/platform/ui/common/shortcut"
import menuStyles from "src/platform/ui/common/buttons.module.css"
import styles from "src/platform/styles/table.module.css"

export type TableMenu$ = {anchor$: HTMLElement; point$?: {x: number; y: number}; options$: readonly TableCommandOption$[];
    invoke$(key$: string): void; returnFocus$: HTMLElement | null}

export function TableMenuPopup$({menu$, close$}: {menu$: TableMenu$; close$(): void}) {
    const anchor$ = useMemo(() => ({current: menu$.anchor$}), [menu$])
    const focus$ = useMemo(() => ({current: menu$.returnFocus$}), [menu$])
    const level$ = useRef<MenuLevel$>({buttons$: new Set(), closers$: new Set(), menu$: {current: null}, parent$: null}).current
    useLayoutEffect(() => {
        const trigger$ = menu$.anchor$
        if (trigger$.getAttribute("aria-haspopup") !== "menu") return
        trigger$.setAttribute("aria-expanded", "true")
        return () => trigger$.setAttribute("aria-expanded", "false")
    }, [menu$.anchor$])
    return <DropDownPortal$ point$={menu$.point$} elementRef$={anchor$} returnFocusRef$={focus$}
        setClosed$={close$} level$={level$} registered_menu_ref$={level$.menu$}>
        {menu$.options$.map(({key$, command$, disabled$, shortcut$ = command$.shortcut$}) => <button key={key$} disabled={disabled$} title={command$.tooltip$ || undefined} type="button" role="menuitem" aria-label={command$.title$} aria-keyshortcuts={formatShortcut$(shortcut$, true)}
            ref={element$ => {if (element$) {level$.buttons$.add(element$); return () => {level$.buttons$.delete(element$)}}}}
            onClick={event$ => {event$.stopPropagation(); closeAllPortals$(); menu$.invoke$(key$)}}><span className={menuStyles.menuLabel}>{command$.title$}</span>
            <kbd className={menuStyles.shortcut} aria-hidden="true">{formatShortcut$(shortcut$)}</kbd></button>)}
    </DropDownPortal$>
}

function actionPicture$({command$, key$}: TableCommandOption$) {
    const own$ = command$.picture$?.icon$
    if (own$) return typeof own$ === "string" || "body" in own$ ? own$ : own$[0] ?? actionIcon
    const pictures$ = {edit_row$: pencil, edit_document$: pencil, edit_catalog$: pencil, edit_register_record$: pencil,
        copy_row$: copy, copy_object$: copy, delete_row$: trash, delete_object$: trash, delete_register_record$: trash,
        toggle_deletion_mark$: mark, post_object$: post, cancel_posting$: undo, find_references$: search}
    return Object.hasOwn(pictures$, key$) ? pictures$[key$ as keyof typeof pictures$] : actionIcon
}

function shortcutProps$({command$, shortcut$ = command$.shortcut$}: TableCommandOption$) {
    return {title: shortcutTooltip$(command$.tooltip$ || command$.title$, shortcut$), "aria-keyshortcuts": formatShortcut$(shortcut$, true)}
}

export function RowTools$<R extends object>({table$, row$, active$}: {table$: TreeTableState<R>; row$: Row<R>; active$: boolean}) {
    const options$ = table$.rowOptions$(row$)
    if (!options$.length && !table$.filterColumn$(row$)) return <td {...table$.fixedCellProps$("tools")} role="presentation" className={styles.rowToolsCell}/>
    // A desktop row keeps its less frequent actions in the menu. Touch exposes every action there.
    const quick$ = active$ ? table$.quickActions$(options$) : []
    return <td {...table$.fixedCellProps$("tools")} role="presentation" className={styles.rowToolsCell}>
        <div className={styles.rowTools} onClick={e$ => e$.stopPropagation()} onDoubleClick={e$ => e$.stopPropagation()}>
            {quick$.map(option$ => <button key={option$.key$} type="button" className={styles.quickAction} disabled={option$.disabled$}
                aria-label={option$.command$.title$} {...shortcutProps$(option$)} onClick={() => table$.invokeRow$(row$, option$.key$)}>
                <Icon icon={actionPicture$(option$)} aria-hidden="true"/></button>)}
            <button type="button" tabIndex={active$ ? 0 : -1} aria-label="Row actions" aria-haspopup="menu" aria-expanded={false} title="Row actions" onClick={e$ =>
                table$.openRowMenu$(row$, table$.contextField$, e$.currentTarget)}>⋮</button>
        </div>
    </td>
}

export function SelectRowsHeader$<R extends object>({table$}: {table$: TreeTableState<R>}) {
    const selection$ = table$.selection$, rows$ = selection$.scope$()
    const count$ = rows$.reduce((n$, r$) => {const key$ = selection$.key$(r$); return n$ + Number(key$ !== undefined && selection$.has$(key$))}, 0)
    const label$ = table$.item$.window_controller_$ ? "Select all loaded rows" : "Select all rows"
    return <input type="checkbox" data-row-selection="" aria-label={label$} title={label$ + " (" + rows$.length + ")"}
        ref={el$ => {if (el$) el$.indeterminate = count$ > 0 && count$ < rows$.length}}
        checked={rows$.length > 0 && count$ === rows$.length} disabled={!rows$.length}
        onChange={e$ => selection$.all$(rows$, e$.currentTarget.checked)}/>
}

export function RowCheck$<R extends object>({table$, row$, index$}: {table$: TreeTableState<R>; row$: Row<R>; index$: number}) {
    const selection$ = table$.selection$, key$ = selection$.key$(row$)
    if (key$ === undefined) return null
    return <input type="checkbox" data-row-selection="" aria-label={"Select row " + (index$ - table$.headerRows$)} checked={selection$.has$(key$)}
        onDoubleClick={e$ => e$.stopPropagation()} onClick={e$ => {e$.stopPropagation(); selection$.toggle$(row$, e$.shiftKey)}}
        onChange={() => undefined}/>
}

export function SelectionBar$<R extends object>({table$}: {table$: TreeTableState<R>}) {
    const item$ = table$.item$, selected$ = item$.selected_rows$
    if (!table$.selection$.enabled$ || !selected$.length || item$.choice_mode$ || item$.form$.parameters$.choice_mode$) return null
    const options$ = table$.bulkOptions$()
    const primary$ = options$.filter(o$ => o$.key$ !== "delete").slice(0, 3)
    const extra$ = options$.filter(o$ => !primary$.includes(o$))
    return <div className={styles.selectionBar} role="toolbar" aria-label="Selected rows">
        <button type="button" aria-label={"Clear selection (" + selected$.length + ")"} onClick={() => table$.selection$.clear$()}>{selected$.length} selected ×</button>
        {item$.window_controller_$ && <small title="Select all applies to the currently loaded rows">{table$.selection$.scope$().length} loaded</small>}
        {primary$.map(o$ => <button type="button" key={o$.key$} disabled={o$.disabled$}
            {...shortcutProps$(o$)} onClick={() => table$.invokeBulk$(o$.key$)}>{o$.command$.title$}</button>)}
        {extra$.length > 0 && <button className={styles.bulkMore} type="button" aria-label="More selected row actions" aria-haspopup="menu" aria-expanded={false}
            onClick={e$ => table$.showMenu$({anchor$: e$.currentTarget, returnFocus$: e$.currentTarget, options$: extra$, invoke$: k$ => table$.invokeBulk$(k$)})}>⋮</button>}
    </div>
}
