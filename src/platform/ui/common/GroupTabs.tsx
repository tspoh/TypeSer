import {groupContentStyle$, groupItemStyle$, tabBodyStyle$, useGroupContext$} from "src/platform/ui/group/group-usual/group-layout";
import {uiElementExposed$} from "src/platform/ui/contracts/ui-exposure";
import {type KeyboardEvent, useContext, useEffect, useLayoutEffect, useRef} from "react";
import type {UiMenuLayoutInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction";
import {createPagesInteraction$} from "src/platform/ui/common/pages-interaction";
import styles from "src/platform/ui/common/GroupTabs.module.css";
import type {UiFormItemComponent} from "src/platform/ui/contracts/types-ui";
import {sys_ui_f_group_page, type sys_ui_f_group_pages} from "src/platform/ui/model/ui-items";
import {getItemJSX$, getItemsJSX$} from "src/platform/ui/form/getItemChildren";
import {sys_ui_pages_mode, ui_enum_form_pages_state} from "src/platform/ui/model/ui-enums";
import {CorpMenuLayout} from "src/platform/ui/common/CorpMenu";
import {CorpButton} from "src/platform/ui/common/CorpButton";
import type {IconifyIcon} from "@iconify/types";
import {STORE_PATH} from "src/platform/core/constants";
import {runUiIntent$} from "src/platform/runtime/ui-intent";

const keyPageDown$ = "PageDown"
const keyPageUp$ = "PageUp"

export function GroupTab({item$}: {item$: sys_ui_f_group_page}) {
    const Context$ = item$.form$.group_layout_context_$
    const parentLayout$ = useContext(Context$)
    const layout$ = useGroupContext$(item$, parentLayout$)
    const parent$ = item$.parent$ as sys_ui_f_group_pages
    const id$ = `form-${item$.form$.open_id_$}-${item$.name$}`
    const labelledByTab$ = item$.only_in_all_actions$ !== true && parent$.show_titles$ !== false &&
        parent$.pages_mode$ !== sys_ui_pages_mode.pages_only$ &&
        parent$.current_pages_state$ !== ui_enum_form_pages_state.current_page$
    const shown$ = item$ === parent$.effective_visible_page_$()
    useLayoutEffect(() => {
        (item$ as typeof item$ & {readonly form$: {refresh_fill_check_balloon_$(): void}}).form$.refresh_fill_check_balloon_$()
    }, [item$, shown$, item$.visible$])
    if (item$.visible$ === false) return null
    const style$ = item$.class_name$ ? undefined : {
        ...tabBodyStyle$(item$, item$.form$.Form$.scale$), ...groupContentStyle$(item$, layout$.axis$, "stretch", item$.form$.Form$.scale$),
        padding: ".5rem", overflowY: item$.vertical_scroll_on_reduce_size$ ? "auto" as const : undefined}
    return <div
        ref={(item$ as typeof item$ & {set_cover_element_$(element$: HTMLElement | null): void}).set_cover_element_$}
        id={`${id$}-panel`}
        className={styles.tabContent}
        role="tabpanel"
        tabIndex={-1}
        aria-labelledby={labelledByTab$ ? `${id$}-tab` : undefined}
        aria-label={labelledByTab$ ? undefined : item$.title$}
        aria-hidden={!shown$ || undefined} inert={!shown$}
    >
        <div
            className={item$.class_name$ || styles.tabPanelBody}
            style={style$}
        ><Context$.Provider value={item$.class_name$ ? {axis$: "vertical"} : layout$}>{getItemsJSX$(item$)}</Context$.Provider></div>
    </div>
}

export function GroupTabs({item$}: {item$: sys_ui_f_group_pages}) {
    const pages$ = item$.child_items_$.filter((child$): child$ is UiFormItemComponent<sys_ui_f_group_page> =>
        child$.metadata_$ === sys_ui_f_group_page || child$.metadata_$.prototype instanceof sys_ui_f_group_page)
    const parentLayout$ = useContext(item$.form$.group_layout_context_$)
    const visiblePages$ = pages$.filter(page$ => page$.visible$ !== false)
    const activePage$ = visiblePages$.find(page$ => page$ === item$.current_page$ as unknown) ?? visiblePages$[0]
    const showTitles$ = item$.show_titles$ !== false && item$.pages_mode$ !== sys_ui_pages_mode.pages_only$ &&
        item$.current_pages_state$ !== ui_enum_form_pages_state.current_page$
    const showPanels$ = item$.pages_mode$ !== sys_ui_pages_mode.only_tabs$ &&
        item$.current_pages_state$ !== ui_enum_form_pages_state.titles$
    const contentPage$ = item$.effective_visible_page_$() as UiFormItemComponent<sys_ui_f_group_page> | undefined
    if (activePage$ && !pages$.some(page$ => page$.active$ && page$ === activePage$)) activePage$.active$ = true
    const activeTab$ = Math.max(pages$.findIndex(page$ => page$ === activePage$), 0)
    const form$ = (item$ as unknown as {readonly form$: {init_focus_$(parent$?: sys_ui_f_group_page): void}}).form$
    const layoutRef$ = useRef<UiMenuLayoutInteraction$ | null>(null)
    const entries$ = useRef(new Map<sys_ui_f_group_page, HTMLButtonElement>())
    const live$ = useRef({pages$, activateTab$: async (_index$: number, _signal$?: AbortSignal): Promise<boolean> => false})
    const interaction$ = useRef<ReturnType<typeof createPagesInteraction$> | null>(null)
    useLayoutEffect(() => {
        const occurrence$ = createPagesInteraction$({
            layout_$: () => layoutRef$.current,
            strip_$: page$ => {
                const stored$ = page$[STORE_PATH] as {forced_menu_element_ref_$?: {current: HTMLButtonElement | null}}
                const forced$ = stored$.forced_menu_element_ref_$?.current
                return forced$?.isConnected ? forced$ : (page$ as typeof page$ & {elementRef$?: {current: HTMLButtonElement | null}}).elementRef$?.current ?? null
            },
            entry_$: page$ => entries$.current.get(page$) ?? null,
            strip_clip_$: page$ => {
                const stored$ = page$[STORE_PATH] as {forced_menu_element_ref_$?: {current: HTMLButtonElement | null}}
                return stored$.forced_menu_element_ref_$?.current?.isConnected ? null : layoutRef$.current?.strip$ ?? null
            },
            permits_$: page$ => item$.visible$ !== false && item$.show_titles$ !== false &&
                item$.pages_mode$ !== sys_ui_pages_mode.pages_only$ &&
                item$.current_pages_state$ !== ui_enum_form_pages_state.current_page$ &&
                live$.current.pages$.includes(page$ as UiFormItemComponent<sys_ui_f_group_page>) && page$.visible$ !== false,
            activate_$: (page$, signal$) => live$.current.activateTab$(live$.current.pages$.indexOf(page$ as UiFormItemComponent<sys_ui_f_group_page>), signal$),
        })
        interaction$.current = occurrence$
        item$.interaction_$ = occurrence$.controller$
        return () => {
            occurrence$.dispose_$()
            if (interaction$.current === occurrence$) interaction$.current = null
            if (item$.interaction_$ === occurrence$.controller$) item$.interaction_$ = undefined
            entries$.current.clear()
        }
    }, [item$])
    // Initial focus belongs to the form. Only a change of page should
    // move it into this group, even when several groups mount together.
    const previousPage$ = useRef(contentPage$)
    useEffect(() => {
        if (previousPage$.current === contentPage$) return
        previousPage$.current = contentPage$
        if (!contentPage$ || item$.visible$ === false || item$.effective_visible_page_$() !== contentPage$) return
        const cover$ = (contentPage$ as {coverRef$?: {current: HTMLElement | null}}).coverRef$?.current
        if (cover$ && uiElementExposed$(cover$)) form$.init_focus_$(contentPage$)
    }, [contentPage$])
    const activateTab$ = async (index$: number, signal$?: AbortSignal): Promise<boolean> => {
        if (signal$?.aborted || index$ < 0 || pages$[index$]?.visible$ === false || pages$[index$]?.enabled$ === false) return false
        const occurrence$ = interaction$.current
        return runUiIntent$(item$.form$, () => !signal$?.aborted && occurrence$ === interaction$.current && pages$[index$]?.visible$ !== false, async () => {
        const event$ = {item$, activePage$: pages$[index$], standard_processing$: true}
        await item$.onTabActivated$?.(event$)
        if (signal$?.aborted || occurrence$ !== interaction$.current || !event$.standard_processing$ || !live$.current.pages$.includes(event$.activePage$) || event$.activePage$.visible$ === false) return false
        const alreadyActive$ = item$.current_page$ === event$.activePage$
        item$.current_page$ = event$.activePage$
        if (alreadyActive$) form$.init_focus_$(event$.activePage$)
        return true
        }, signal$)
    }
    live$.current = {pages$, activateTab$}
    if (item$.visible$ === false || !showTitles$ && !showPanels$) return null
    const activateSiblingPage$ = (event$: KeyboardEvent<HTMLDivElement>) => {
        const target$ = event$.target
        const activePageElement$ = (activePage$ as typeof activePage$ & {coverRef$?: {current: HTMLElement | null}} | undefined)?.coverRef$?.current
        if (!event$.altKey || event$.ctrlKey || event$.metaKey || event$.shiftKey ||
            event$.key !== keyPageDown$ && event$.key !== keyPageUp$ ||
            !(target$ instanceof Node) || !activePageElement$?.contains(target$)) return
        const currentIndex$ = pages$.indexOf(activePage$!)
        if (currentIndex$ < 0) return
        const step$ = event$.key === keyPageDown$ ? 1 : -1
        let nextIndex$ = currentIndex$ + step$
        while (nextIndex$ >= 0 && nextIndex$ < pages$.length && (pages$[nextIndex$].visible$ === false || pages$[nextIndex$].enabled$ === false)) nextIndex$ += step$
        if (nextIndex$ < 0 || nextIndex$ >= pages$.length) return
        event$.preventDefault()
        event$.stopPropagation()
        void activateTab$(nextIndex$)
    }
    const closePage$ = (page$: UiFormItemComponent<sys_ui_f_group_page>) => {
        const pageIndex$ = pages$.indexOf(page$)
        const siblingPage$ = pages$.slice(pageIndex$ + 1).find(candidate$ => candidate$.visible$ !== false) ??
            pages$.slice(0, pageIndex$).findLast(candidate$ => candidate$.visible$ !== false)
        const nextPage$ = item$.current_page$ === page$ ? siblingPage$ : item$.current_page$ as unknown as UiFormItemComponent<sys_ui_f_group_page>
        const event$ = {item$, page$, next_page$: nextPage$, cancel$: false}
        item$.on_close_page$?.(event$)
        if (event$.cancel$) return
        const form$ = (page$ as typeof page$ & {form$: {items$: Record<string, unknown>}}).form$
        const remove$ = (item$: UiFormItemComponent) => {
            for (const child$ of [...item$.child_items_$]) remove$(child$)
            delete form$.items$[item$.name$]
        }
        if (item$.current_page$ === page$) item$.current_page$ = nextPage$ as unknown as sys_ui_f_group_page
        remove$(page$)
        ;(item$ as typeof item$ & {update_$(): void}).update_$()
    }
    const pageButton$ = (page$: UiFormItemComponent<sys_ui_f_group_page>, index$: number, allActions$: boolean,
        elementRef$?: {current: HTMLButtonElement | null}, forceMain$ = false) => {
        const active$ = index$ === activeTab$
        const itemName$ = page$.name$
        const id$ = `form-${item$.form$.open_id_$}-${itemName$}`
        const hasPanel$ = showPanels$ && (item$.pages_mode$ !== sys_ui_pages_mode.single_page$ || page$ === visiblePages$[0])
        const title$ = page$.title$ || `Tab ${index$ + 1}`
        const modifiedTab$ = !allActions$ && title$.startsWith("*")
        const label$ = modifiedTab$
            ? <span className={styles.tabTitle}><span className={styles.tabModified}>*</span>{title$.slice(1).trimStart()}</span>
            : <span className={styles.tabLabel}>{title$}</span>
        return <CorpButton
            intent_form_$={item$.form$}
            id={allActions$ ? undefined : `${id$}-${forceMain$ ? "overflow-tab" : "tab"}`}
            key={itemName$}
            disabled={page$.enabled$ === false}
            role={allActions$ ? undefined : "tab"}
            aria-controls={allActions$ || !hasPanel$ ? undefined : `${id$}-panel`}
            aria-selected={allActions$ ? undefined : active$}
            label$={label$}
            picture$={page$.picture$?.icon$ as IconifyIcon | string | undefined}
            buttonRepresentation$={page$.representation$}
            showInAllActionOnly$={!forceMain$ && !allActions$ && page$.only_in_all_actions$ === true}
            isDefault$={active$}
            className={allActions$ ? undefined : styles.tab}
            data-active={active$ ? "" : undefined}
            elementRef$={elementRef$ ?? (allActions$ ? element$ => {
                if (element$) entries$.current.set(page$, element$)
                else entries$.current.delete(page$)
            } : (page$ as typeof page$ & {set_element_$(element$: HTMLElement | null): void}).set_element_$)}
            closeAction$={page$.closeable$ ? () => closePage$(page$) : undefined}
            close_owner_$={page$.close_owner_$}
            onClick$={() => void activateTab$(index$)}
        />
    }
    const pageButtons$ = (allActions$: boolean) => pages$.flatMap((page$, index$) =>
        page$.visible$ === false ? [] : [pageButton$(page$, index$, allActions$)])

    const pageButtonsMain$ = pageButtons$(false)
    const activePageStore$ = activePage$?.[STORE_PATH] as {forced_menu_element_ref_$?: {current: HTMLButtonElement | null}} | undefined
    const forcedDefaultRef$ = activePageStore$ && (activePageStore$.forced_menu_element_ref_$ ??= {current: null})

    return <div className={item$.class_name$ ? `${styles.groupTabs} ${item$.class_name$}` : styles.groupTabs} style={item$.class_name$ ? undefined : groupItemStyle$(item$, parentLayout$, item$.form$.Form$.scale$)} data-only-tabs={!showPanels$ ? "" : undefined} onKeyDown={activateSiblingPage$}>
        {showTitles$ && <CorpMenuLayout
            interaction_ref_$={layoutRef$}
            items$={visiblePages$}
            default_item$={activePage$?.visible$ === false ? undefined : activePage$}
            forced_default_child$={activePage$ && activePage$.visible$ !== false && forcedDefaultRef$ ? pageButton$(activePage$, activeTab$, false, forcedDefaultRef$, true) : undefined}
            forced_default_ref$={forcedDefaultRef$}
            aria_label$={item$.title$ || (item$.pages_mode$ === sys_ui_pages_mode.only_tabs$ ? "Application sections" : "Pages")}
            class_name$={styles.tabList}
            content_role$="tablist"
            hide_all_actions$={visiblePages$.length < 2 && !visiblePages$[0]?.only_in_all_actions$}
            all_actions_children$={pageButtons$(true)}
            all_actions_text$={item$.all_actions_text$ ?? `All ${visiblePages$.length} ${visiblePages$.length === 1 ? "tab" : "tabs"}`}
        >{pageButtonsMain$}</CorpMenuLayout>}
        {item$.pages_mode$ !== sys_ui_pages_mode.only_tabs$ && <div className={styles.panels} hidden={!showPanels$}>
            {(item$.pages_mode$ === sys_ui_pages_mode.single_page$ ? visiblePages$.slice(0, 1) : visiblePages$).map(getItemJSX$)}
        </div>}
    </div>
}
