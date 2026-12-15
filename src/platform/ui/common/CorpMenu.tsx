import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import {ui_enum_current_row_use, ui_enum_form_item_addition_type} from "src/platform/ui/model/ui-enums"
import type {UiMenuInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction"
import {cloneElement, type ComponentType, type ReactElement, type ReactNode, useLayoutEffect, useRef, useState} from "react"
import {CorpSubMenu} from "src/platform/ui/common/CorpSubMenu"
import {CorpButton} from "src/platform/ui/common/CorpButton"
import {registeredPressTarget$} from "src/platform/ui/common/press-interaction"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"
import checkIcon from "@iconify-icons/mdi/check"
import styles from "src/platform/ui/common/buttons.module.css"
import {sys_ui_addon, sys_ui_f_button, sys_ui_f_group_buttons, type Sys_ui_auto_command_group, type sys_ui_f_group_command_bar, sys_ui_f_tree, type sys_ui_form_command} from "src/platform/ui/model/ui-items"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {getItemJSX$} from "src/platform/ui/form/getItemChildren"
import {STORE_PATH} from "src/platform/core/constants"
import type {CorpMenuLayoutItem, CorpMenuLayoutProps} from "src/platform/ui/contracts/types-ui"
import type {UiMenuLayoutInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction"
import type {UiCommandBarInteraction$} from "src/platform/ui/contracts/ui-interaction"
import {showStandardCommand$, typeAllows$} from "src/platform/runtime/live-capabilities"
import {createPagesInteraction$} from "src/platform/ui/common/pages-interaction"

export function notifyAutoCommandSource$(source$: object | undefined) {
    const listeners$ = (source$ as {[STORE_PATH]?: {auto_command_listeners_$?: Set<() => void>}} | undefined)?.[STORE_PATH]?.auto_command_listeners_$
    if (!listeners$?.size) return
    for (const listener$ of [...listeners$]) listener$()
}

export function CorpMenuLayout({
    children,
    all_actions_children$ = children,
    toolbar_children$,
    items$,
    default_item$,
    forced_default_child$,
    forced_default_ref$,
    aria_label$,
    class_name$, style,
    content_role$,
    hide_all_actions$, has_extra_actions_$,
    all_actions_text$,
    interaction_ref_$,
    portal_host$,
}: CorpMenuLayoutProps) {
    const [height$, setHeight$] = useState(0)
    const [showAll$, setShowAll$] = useState(false)
    const [forceDefault$, setForceDefault$] = useState(false)
    const contentRef$ = useRef<HTMLDivElement>(null)
    const coverRef$ = useRef<HTMLDivElement>(null)
    const toolbarRef$ = useRef<HTMLElement>(null)
    const menuInteraction$ = useRef<UiMenuInteraction$ | null>(null)
    useLayoutEffect(() => {
        if (!interaction_ref_$) return
        const handle$ = {get cover$() { return coverRef$.current }, get strip$() { return contentRef$.current }, get menu$() { return menuInteraction$.current }}
        interaction_ref_$.current = handle$
        return () => { if (interaction_ref_$.current === handle$) interaction_ref_$.current = null }
    }, [interaction_ref_$])
    const itemElements$ = useRef(new Map<CorpMenuLayoutItem, HTMLButtonElement>())
    const classes$ = class_name$ ? `${styles.menu} ${class_name$}` : styles.menu
    useLayoutEffect(() => {
        const content$ = contentRef$.current
        const cover$ = coverRef$.current
        if (!content$ || !cover$) return
        const updateOverflow$ = () => {
            const currentItems$ = new Set(items$)
            for (const item$ of itemElements$.current.keys()) if (!currentItems$.has(item$)) itemElements$.current.delete(item$)
            for (const item$ of items$) {
                const element$ = item$.elementRef$?.current
                if (element$ instanceof HTMLButtonElement && content$.contains(element$)) itemElements$.current.set(item$, element$)
            }
            const buttons$ = [...itemElements$.current.values()].filter(button$ => button$.isConnected)
            const defaultButton$ = default_item$ && itemElements$.current.get(default_item$)
            const defaultRect$ = defaultButton$?.getBoundingClientRect()
            const contentRect$ = content$.getBoundingClientRect()
            const strip$ = [...content$.children].filter((el$): el$ is HTMLElement => el$ instanceof HTMLElement && !!el$.getClientRects().length)
            const widths$ = strip$.map(el$ => el$.getBoundingClientRect())
            const firstTop$ = widths$[0]?.top
            const lineHeight$ = Math.max(0, ...widths$.filter(rect$ => firstTop$ !== undefined && Math.abs(rect$.top - firstTop$) < 1).map(rect$ => rect$.height))
            setHeight$(lineHeight$)
            const gap$ = parseFloat(getComputedStyle(content$).columnGap) || 0
            const outerGap$ = parseFloat(getComputedStyle(cover$).columnGap) || 0
            const toolbarWidth$ = toolbarRef$.current?.getBoundingClientRect().width ?? 0
            const fullWidth$ = cover$.clientWidth - (toolbarWidth$ ? toolbarWidth$ + outerGap$ : 0)
            const requiredWidth$ = widths$.reduce((total$, rect$) => total$ + rect$.width, Math.max(0, widths$.length - 1) * gap$)
            const extra$ = has_extra_actions_$?.() ?? items$.some(item$ => item$.only_in_all_actions$ === true && item$.enabled$ !== false)
            setShowAll$(!hide_all_actions$ && (extra$ || requiredWidth$ > fullWidth$ + 1))
            const overflow$ = !!default_item$ && (default_item$.only_in_all_actions$ === true ||
                !!defaultButton$ && !hide_all_actions$ && defaultButton$.getClientRects().length > 0 &&
                !!defaultRect$ && (defaultRect$.bottom > contentRect$.top + height$ + 0.5 ||
                    defaultRect$.right > contentRect$.right + 0.5 || defaultRect$.left < contentRect$.left - 0.5))
            if (forceDefault$ !== overflow$) setForceDefault$(overflow$)
            const effectiveDefault$ = overflow$ ? forced_default_ref$?.current : defaultButton$
            for (const button$ of [...buttons$, forced_default_ref$?.current].filter((button$): button$ is HTMLButtonElement => !!button$)) {
                button$.toggleAttribute("data-default", button$ === effectiveDefault$)
            }
        }
        updateOverflow$()
        const resizeObserver$ = new ResizeObserver(updateOverflow$)
        resizeObserver$.observe(content$)
        resizeObserver$.observe(cover$)
        if (toolbarRef$.current) resizeObserver$.observe(toolbarRef$.current)
        const observer$ = new MutationObserver(updateOverflow$)
        observer$.observe(content$, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "hidden", "class"]})
        return () => { resizeObserver$.disconnect(); observer$.disconnect() }
    }, [all_actions_text$, default_item$, forceDefault$, forced_default_ref$, height$, hide_all_actions$, items$, has_extra_actions_$])
    return <div ref={coverRef$} aria-label={aria_label$} className={classes$} style={style}>
        <div ref={contentRef$} role={content_role$} style={hide_all_actions$ || !height$ ? undefined : {maxHeight: height$}}>{children}</div>
        {forceDefault$ && forced_default_child$ && cloneElement(forced_default_child$, {
            className: `${forced_default_child$.props.className ?? ""} ${styles.forcedDefault}`,
        })}
        {toolbar_children$ && <section ref={toolbarRef$} className={styles.toolbar}>{toolbar_children$}</section>}
        {!hide_all_actions$ && (showAll$ || content_role$ === "tablist" && items$.length > 0) &&
            <CorpSubMenu data-skip-form-auto-focus openOnFocus$ tabIndex={0} tooltip$="Open all actions" portal_host$={portal_host$}
                className={styles.allActionsTrigger}
                aria-label={all_actions_text$ === "" ? "Open all actions" : undefined}
                label$={(all_actions_text$ ?? "All actions") === "" ? undefined :
                    <span className={styles.allActionsCaption}>{all_actions_text$ ?? "All actions"}</span>}
                interaction_ref_$={menuInteraction$}>{all_actions_children$}</CorpSubMenu>}
    </div>
}

/** Each strip/overflow occurrence owns its registration and cannot clear its sibling. */
function AutomaticCommandGroup$({item$,group$,source$,menus$,options$}:{item$:sys_ui_f_group_command_bar;group$:Sys_ui_auto_command_group;source$:NonNullable<sys_ui_f_group_command_bar['command_source$']>;menus$:Set<{current:UiMenuInteraction$|null}>;options$:Map<string,Set<HTMLButtonElement>>}) {
    const menu$=useRef<UiMenuInteraction$|null>(null)
    useLayoutEffect(()=>{menus$.add(menu$);return()=>{menus$.delete(menu$)}},[menus$])
    return <CorpSubMenu interaction_ref_$={menu$} label$={group$.title$}>
        {group$.options$.flatMap(option$=>{
            let ownElement$:HTMLButtonElement|null=null
            let entries$=options$.get(option$.key$);if(!entries$)options$.set(option$.key$,entries$=new Set())
            const registered$=entries$
            const icon$=option$.command$.picture$?.icon$
            return [option$.divider_before_$?<div key={`${option$.key$}_divider$`} role="separator"/>:null,
                <CorpButton key={option$.key$} label$={option$.command$.title$} shortcut$={option$.shortcut$ ?? option$.command$.shortcut$}
                    elementRef$={element$=>{if(ownElement$)registered$.delete(ownElement$);ownElement$=element$;if(element$)registered$.add(element$)}}
                    picture$={option$.checked$ ? checkIcon : icon$ && (typeof icon$ === "string" || "body" in icon$ ? icon$ : icon$[0])}
                    tooltip$={option$.command$.tooltip$} role={option$.checked$ === undefined ? "menuitem" : "menuitemcheckbox"}
                    aria-checked={option$.checked$} disabled={option$.disabled$}
                    onClick$={event$=>item$.form$.execute_command_$(option$.command$,{item$:source$,command_source$:source$,current_source$:undefined,ctrl_key$:event$.ctrlKey})}/>]
        })}
    </CorpSubMenu>
}

export function CorpMenu({item$}: {item$: sys_ui_f_group_command_bar}) {
    const layout$ = useRef<UiMenuLayoutInteraction$ | null>(null)
    const groups$ = useRef(new Map<object,Map<string,Set<{current:UiMenuInteraction$|null}>>>())
    const options$ = useRef(new Map<object,Map<string,Map<string,Set<HTMLButtonElement>>>>())
    const buttons$ = useRef<readonly sys_ui_f_button[]>([])
    const shortcutGroups$ = useRef<ReturnType<UiCommandBarInteraction$["get_shortcut_groups_$"]>>([])
    useLayoutEffect(() => {
        let live$=true
        const allowed$=()=>live$ && item$.visible$!==false && item$.enabled$!==false && !item$.form$.lifetime_signal_$.aborted && !item$.form$.layout_states_$.blocked$ && !(item$.form$.layout_states_$.manager$ as {long_operation_active$?:boolean}|undefined)?.long_operation_active$
        const target$ = (button$: sys_ui_f_button, menu$: boolean) => button$.interaction_$?.get_targets_$().find(target$ =>
            target$.in_menu$ === menu$ && (menu$ ? layout$.current?.menu$?.menu$ : layout$.current?.strip$)?.contains(target$.element$))
        const stripTarget$ = (button$: sys_ui_f_button) => {
            const candidates$ = button$.interaction_$?.get_targets_$().filter(target$ =>
                !target$.in_menu$ && layout$.current?.cover$?.contains(target$.element$)) ?? []
            return candidates$.find(target$ => target$.accessible$) ?? target$(button$, false)
        }
        const occurrence$ = createPagesInteraction$<sys_ui_f_button>({
            layout_$: () => layout$.current,
            strip_$: button$ => stripTarget$(button$)?.element$ ?? null,
            strip_clip_$: button$ => layout$.current?.strip$?.contains(stripTarget$(button$)?.element$ ?? null)
                ? layout$.current.strip$ : layout$.current?.cover$ ?? null,
            entry_$: button$ => target$(button$, true)?.element$ ?? null,
            permits_$: button$ => buttons$.current.includes(button$) && button$.visible$ !== false,
            activate_$: async (button$, signal$, menuEntry$) => {
                const registered$ = menuEntry$ ? target$(button$, true) : stripTarget$(button$)
                return registered$ ? registered$.activate_$(signal$) : false
            },
        })
        const byCommand$ = (command$: sys_ui_form_command, source$?: sys_ui_f_button["command_source$"]) => buttons$.current.find(button$ => {
            const context$ = button$.resolve_activation_$?.()
            return context$?.command$ === command$ && (!source$ || context$.commandSource$ === source$)
        })
        const interaction$: UiCommandBarInteraction$ = {
            get_group_$(source$,key$) { const entries$=groups$.current.get(source$)?.get(key$);const menus$=[...entries$??[]];const menu$=menus$.find(menu$=>menu$.current?.trigger$&&uiElementAccessible$(menu$.current.trigger$))??menus$.find(menu$=>menu$.current?.trigger$?.isConnected);return registeredPressTarget$(menu$?.current?.trigger$,()=>allowed$()&&!!groups$.current.get(source$)?.get(key$)?.has(menu$!),()=>{menu$?.current?.open_$();return true}) },
            get_group_option_$(source$,group$,key$) { const entries$=options$.current.get(source$)?.get(group$)?.get(key$);const elements$=[...entries$??[]];const element$=elements$.find(uiElementAccessible$)??elements$.find(element$=>element$.isConnected);return registeredPressTarget$(element$,()=>allowed$()&&!!options$.current.get(source$)?.get(group$)?.get(key$)?.has(element$!),()=>{element$?.click();return true}) },
            get_shortcut_groups_$: () => shortcutGroups$.current,
            get_buttons_$: () => buttons$.current,
            get_button_$: occurrence$.controller$.get_tab_$,
            get_command_$(command$, source$) { const button$ = byCommand$(command$, source$); return button$ && this.get_button_$(button$) },
            get_all_actions_$: occurrence$.controller$.get_all_tabs_$,
            open_all_actions_$: occurrence$.controller$.open_all_tabs_$,
            reveal_button_$: occurrence$.controller$.reveal_entry_$,
            async reveal_command_$(command$, signal$, source$) { const button$ = byCommand$(command$, source$); return button$ && this.reveal_button_$(button$, signal$) },
            close_all_actions_$: occurrence$.controller$.close_all_tabs_$,
        }
        item$.interaction_$ = interaction$
        return () => { live$=false;groups$.current.clear();options$.current.clear();occurrence$.dispose_$(); if (item$.interaction_$ === interaction$) item$.interaction_$ = undefined }
    }, [item$])
    const children$ = item$.child_items_$
    const automaticCommands$ = new Set<sys_ui_form_command>()
    const commandSources$ = new Map<sys_ui_form_command, typeof item$.command_source$>()
    let defaultObjectCommand$: sys_ui_form_command | undefined
    const commandKeys$ = new Map<sys_ui_form_command, string>()
    const sourceCommands$ = new Map<object, Record<string, sys_ui_form_command>>()
    const automaticGroups$: {group$: Sys_ui_auto_command_group, source$: NonNullable<typeof item$.command_source$>}[] = []
    function addAutomaticCommands$(commands$: Record<string, sys_ui_form_command> | undefined, source$: NonNullable<typeof commandSource$>) {
        if (commands$) sourceCommands$.set(source$, {...sourceCommands$.get(source$), ...commands$})
        for (const name$ in commands$) {
            const command$ = commands$[name$]
            if (name$ in {close_form$: 1} && (item$.form$.embedded_object_$ || item$.form$.parameters$.choice_mode$ || item$.form$.parameters$.owner$)) continue
            if (command$.required_capability$ && !typeAllows$(item$.form$,command$.required_capability$) &&
                !showStandardCommand$(item$.form$, command$.required_capability$)) continue
            if (source$.metadata_$?.prototype instanceof sys_ui_f_tree && (source$ as sys_ui_f_tree).row_actions_enabled_$ &&
                command$.current_row_use$ === ui_enum_current_row_use.use$) continue
            automaticCommands$.add(command$)
            if (!commandSources$.has(command$)) commandSources$.set(command$, source$)
            if (!commandKeys$.has(command$)) commandKeys$.set(command$,
                `${(source$ as {name$?: string}).name$ ?? "Form"}_${name$}`)
        }
    }
    function addSourceAutomaticCommands$(source$: NonNullable<typeof commandSource$>) {
        const dynamicSource$ = source$ as typeof source$ & {
            get_auto_commands_$?: () => Record<string, sys_ui_form_command> | undefined
        }
        if (dynamicSource$.get_auto_commands_$) {
            addAutomaticCommands$(dynamicSource$.get_auto_commands_$(), source$)
        } else {
            addAutomaticCommands$(source$.metadata_$.commands_$, source$)
        }
        const groupedSource$ = source$ as typeof source$ & {
            get_auto_command_groups_$?: () => readonly Sys_ui_auto_command_group[]
        }
        for (const group$ of groupedSource$.get_auto_command_groups_$?.() ?? []) {
            if (group$.options$.some(option$ => !option$.disabled$ && option$.command$.action$)) automaticGroups$.push({group$, source$})
        }
    }

    const parent$ = item$.parent$ as (typeof item$.parent$ & {
        form$?: RuntimeForm<any>
        metadata_$?: {prototype?: unknown}
    }) | undefined
    const commandSource$ = item$.command_source$ || (parent$ &&
        (parent$.form$?.Form$ === parent$ || parent$.metadata_$?.prototype instanceof sys_ui_f_tree)
        ? parent$
        : undefined)
    const sourceForm$ = (commandSource$ as {form$?: RuntimeForm<any>} | undefined)?.form$
    const mainField$ = sourceForm$ && sourceForm$.Form$ === commandSource$ ? sourceForm$.main_field_$ : undefined
    const selectionSource$ = mainField$ ?? commandSource$
    const sourcesToWatch$ = [mainField$, commandSource$].filter(
        (source$): source$ is NonNullable<typeof commandSource$> => !!source$,
    )
    const autoSettingsKey$ = () => sourcesToWatch$.map(source$ => {
        const dynamic$ = source$ as typeof source$ & {get_list_settings_auto_commands_$?: unknown; get_list_settings_auto_command_groups_$?: unknown}
        return Number(!!dynamic$.get_list_settings_auto_commands_$) * 2 + Number(!!dynamic$.get_list_settings_auto_command_groups_$)
    }).join()
    const renderedAutoSettingsVersion$ = autoSettingsKey$()
    useLayoutEffect(() => {
        if (item$.auto_fill$ === false || !sourcesToWatch$.length) return
        const listener$ = () => item$.update_$()
        const stores$: {auto_command_listeners_$?: Set<() => void>}[] = []
        for (const source$ of sourcesToWatch$) {
            const store$ = (source$ as {[STORE_PATH]?: {auto_command_listeners_$?: Set<() => void>}})[STORE_PATH]
            if (!store$) continue
            ;(store$.auto_command_listeners_$ ??= new Set()).add(listener$)
            stores$.push(store$)
        }
        if (autoSettingsKey$() !== renderedAutoSettingsVersion$) item$.update_$()
        return () => { for (const store$ of stores$) store$.auto_command_listeners_$?.delete(listener$) }
    }, [item$, commandSource$, mainField$, renderedAutoSettingsVersion$])
    useLayoutEffect(() => {
        if (item$.auto_fill$ === false || !sourceForm$?.layout_states_$.manager$?.configuration_commands_$?.length ||
            !selectionSource$ || !(selectionSource$.metadata_$.prototype instanceof sys_ui_f_tree)) return
        const list$ = selectionSource$ as sys_ui_f_tree & {path$: {current_row$: unknown}}
        const unsubscribe$ = sourceForm$.use$(list$.path$.current_row$)(() => item$.update_$())
        return () => { unsubscribe$() }
    }, [item$, sourceForm$, selectionSource$])
    if (item$.hidden$ || item$.visible$ === false) return null
    if (item$.auto_fill$ !== false && commandSource$) {
        if (mainField$) addSourceAutomaticCommands$(mainField$)
        addSourceAutomaticCommands$(commandSource$)
        if (sourceForm$?.Form$ === commandSource$) {
            for (const group$ of sourceForm$.get_configuration_command_groups_$())
                automaticGroups$.push({group$, source$: commandSource$})
            const extension$ = sourceForm$.get_form_extension_commands_$()
            defaultObjectCommand$ = extension$?.accept_object$
            addAutomaticCommands$(extension$, commandSource$)
        }
    }

    function removeUsedCommands$(items$: typeof children$) {
        for (const child$ of items$) {
            const button$ = child$ as unknown as sys_ui_f_button
            let command$: sys_ui_form_command | undefined = button$.command$
            if (button$.standard_command_key$) {
                const source$ = button$.command_source$ || commandSource$
                if (!source$) throw new Error(`Standard command ${button$.standard_command_key$} has no source`)
                const commands$: Record<string, sys_ui_form_command> | undefined = sourceCommands$.get(source$) ??
                    ((source$ as typeof source$ & {get_auto_commands_$?: () => Record<string, sys_ui_form_command>})
                        .get_auto_commands_$?.() ?? source$.metadata_$.commands_$)
                command$ = commands$?.[button$.standard_command_key$]
                const buttonStore$ = button$[STORE_PATH] as typeof button$[typeof STORE_PATH] & {
                    resolved_standard_command_$?: sys_ui_form_command
                    resolved_standard_command_source_$?: typeof source$
                }
                buttonStore$.resolved_standard_command_$ = command$
                buttonStore$.resolved_standard_command_source_$ = source$
            }
            if (command$) automaticCommands$.delete(command$)
            if (child$.metadata_$?.prototype instanceof sys_ui_f_group_buttons) removeUsedCommands$(child$.child_items_$)
        }
    }

    removeUsedCommands$(children$)
    const automaticButtons$: ReactNode[] = []
    const menuItems$: CorpMenuLayoutItem[] = []
    const buttonItems$: sys_ui_f_button[] = []
    const collectMenuItems$ = (items$: typeof children$) => {
        for (const child$ of items$) {
            if (child$.visible$ === false) continue
            if (child$.metadata_$ === sys_ui_f_button || child$.metadata_$?.prototype instanceof sys_ui_f_button) {
                const button$ = child$ as unknown as sys_ui_f_button
                if (button$.on_table_action_panel_$?.() || button$.standard_command_key$ && !button$.resolve_activation_$?.()) continue
                menuItems$.push(child$ as CorpMenuLayoutItem)
                buttonItems$.push(child$ as typeof child$ & sys_ui_f_button)
            } else if (child$.metadata_$?.prototype instanceof sys_ui_f_group_buttons) collectMenuItems$(child$.child_items_$)
        }
    }
    collectMenuItems$(children$)
    const {createMaterializedItems_$} = (item$ as unknown as {form$: RuntimeForm<any>}).form$
    type AutomaticButtonItem$ = ComponentType<Partial<sys_ui_f_button>> & sys_ui_f_button & {readonly name$: string}
    const store$ = item$[STORE_PATH] as typeof item$[typeof STORE_PATH] & {
        automatic_button_items_$?: Record<string, AutomaticButtonItem$>
    }
    const automaticButtonItems$ = store$.automatic_button_items_$ ??=
        createMaterializedItems_$(sys_ui_f_button, false) as unknown as Record<string, AutomaticButtonItem$>
    for (const autoCommand$ of automaticCommands$) {
        const AutoButton$ = automaticButtonItems$[`AutoButton${commandKeys$.get(autoCommand$)}$`]
        // Materialized items apply ordinary JSX props on creation. An automatic command is
        // rebuilt for each selection/status, including when a new object gets its first ref.
        AutoButton$[STORE_PATH].command$ = autoCommand$
        AutoButton$[STORE_PATH].default_button$ = autoCommand$ === defaultObjectCommand$
        const source$ = commandSources$.get(autoCommand$)!
        const currentSource$ = source$.metadata_$.prototype instanceof sys_ui_f_tree
            ? (source$ as typeof source$ & {path$: {current_data$: unknown}}).path$.current_data$
            : undefined
        automaticButtons$.push(<AutoButton$
            key={AutoButton$.name$}
            default_button$={autoCommand$ === defaultObjectCommand$}
            command$={autoCommand$}
            command_source$={source$}
            current_source$={currentSource$}
        />)
        menuItems$.push(AutoButton$ as unknown as CorpMenuLayoutItem)
        buttonItems$.push(AutoButton$)
    }

    const automaticGroupButtons$ = automaticGroups$.map(({group$, source$}) => {
        let sourceGroups$=groups$.current.get(source$);if(!sourceGroups$)groups$.current.set(source$,sourceGroups$=new Map())
        let groupRefs$=sourceGroups$.get(group$.key$);if(!groupRefs$)sourceGroups$.set(group$.key$,groupRefs$=new Set())
        let sourceOptions$=options$.current.get(source$);if(!sourceOptions$)options$.current.set(source$,sourceOptions$=new Map())
        let optionRefs$=sourceOptions$.get(group$.key$);if(!optionRefs$)sourceOptions$.set(group$.key$,optionRefs$=new Map())
        return <AutomaticCommandGroup$ key={`${(source$ as {name$?:string}).name$??"Form"}_${group$.key$}`} item$={item$} group$={group$} source$={source$} menus$={groupRefs$} options$={optionRefs$}/>})

    const isAddition$ = (child$: typeof children$[number]) => child$.metadata_$ === sys_ui_addon || child$.metadata_$.prototype instanceof sys_ui_addon
    const additions$ = children$.filter(isAddition$)
    const toolbarChildren$: ReactNode[] = []
    for (let index$ = 0; index$ < additions$.length; index$++) {
        const first$ = additions$[index$], next$ = additions$[index$ + 1]
        const search$ = first$ as unknown as sys_ui_addon, control$ = next$ as unknown as sys_ui_addon | undefined
        if (search$.type$ === ui_enum_form_item_addition_type.search_string_representation$ &&
            control$?.type$ === ui_enum_form_item_addition_type.search_control$ && search$.owner$ === control$.owner$) {
            toolbarChildren$.push(<div key={first$.name$} className={styles.searchTools}>
                {getItemJSX$(first$)}{getItemJSX$(next$)}
            </div>)
            index$++
        } else toolbarChildren$.push(getItemJSX$(first$))
    }
    const menuChildren$ = <>{children$.filter(child$ => !isAddition$(child$)).map(getItemJSX$)}{automaticButtons$}{automaticGroupButtons$}</>
    const defaultItem$ = menuItems$.find(button$ => (button$ as unknown as sys_ui_f_button).default_button$ === true)
    buttons$.current = buttonItems$
    shortcutGroups$.current = automaticGroups$.filter(({group$}) => group$.options$.some(o$ => o$.shortcut$?.key$ || o$.command$.shortcut$?.key$))
    const defaultItemStore$ = defaultItem$?.[STORE_PATH] as {forced_menu_element_ref_$?: {current: HTMLButtonElement | null}} | undefined
    const forcedDefaultRef$ = defaultItemStore$ && (defaultItemStore$.forced_menu_element_ref_$ ??= {current: null})
    if (!children$.some(child$ => child$.visible$ !== false) && !buttonItems$.length && !automaticGroups$.length) return null
    return <CorpMenuLayout style={formItemLayout$(item$)}
        has_extra_actions_$={() => buttonItems$.some(button$ => {
            const activation$ = button$.resolve_activation_$?.()
            return !!activation$ && (!activation$.disabled || activation$.keep_all_actions_$ === true) &&
                (button$.only_in_all_actions$ ?? activation$.command$.only_in_all_actions$) === true &&
                activation$.command$ !== item$.form$.Form$.metadata_$.commands_$?.close_form$
        })}
        interaction_ref_$={layout$}
        items$={menuItems$}
        default_item$={defaultItem$}
        forced_default_child$={defaultItem$ && (defaultItem$ as unknown as sys_ui_f_button)
            .button_jsx_$(forcedDefaultRef$, false) as ReactElement<Record<string, unknown>>}
        forced_default_ref$={forcedDefaultRef$}
        aria_label$={item$.title$ || "Form commands"}
        class_name$={item$.class_name$}
        hide_all_actions$={item$.hide_all_actions$ === true}
        all_actions_text$={item$.all_actions_text$}
        toolbar_children$={toolbarChildren$.length ? toolbarChildren$ : undefined}
    >{menuChildren$}</CorpMenuLayout>
}
