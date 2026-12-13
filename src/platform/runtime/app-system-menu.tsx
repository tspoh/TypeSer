import {useEffect, useState, useSyncExternalStore, type ReactNode} from "react"
import {matchesShortcut$, parseShortcut$} from "src/platform/ui/common/shortcut"
import {CorpButton} from "src/platform/ui/common/CorpButton"
import {CorpSubMenu} from "src/platform/ui/common/CorpSubMenu"
import cog from "@iconify-icons/mdi/cog"
import {ui_enum_button_representation} from "src/platform/ui/model/ui-enums"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import styles from "src/platform/styles/runtime-form.module.css"
import type {Sys_ui_default_list_parameters} from "src/platform/ui/form/system-forms"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {commandTitle$, serviceCommand$} from "src/platform/metadata/configuration-commands"
import {SystemCapability, typeAllows$} from "./live-capabilities"
import {commandRequirement$, commandAvailable$, formCommandContext$, formCommands$, runConfigurationCommand$} from "./configuration-commands"
import type {Md_form} from "src/platform/metadata/metadata"
import {md_persistent} from "src/platform/metadata/metadata"
import {savedObject$} from "./persistent-standard-commands"
import {isRef$} from "./impl-ref"
import type {app_manager} from "./app-manager"
import {formOpenUrl$, formRowUrl$} from "src/platform/ui/form/form-row-runtime"
import {withNavigationContext$} from "src/platform/auth/requested-user"
import {referenceWindow$} from "src/platform/ui/form/reference-tools"
import {effectiveFormTitle$} from "src/platform/ui/form/form-title-runtime"
import {withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import {resetBrowserListSettingsScope$} from "src/platform/ui/form/form-browser-settings"

type Manager$ = FForm<typeof app_manager>
type OpenForm$ = RuntimeForm<Md_form>
export type AppManagerSystemMenuOptions = {
    links$?: boolean
    all_functions$?: boolean
    service$?: boolean
    windows$?: boolean
    settings$?: boolean
    about$?: boolean
    extra_items$?: readonly {
        title$: string
        action$: (manager$: Manager$) => unknown
        available$?: (manager$: Manager$) => boolean
    }[]
}

export function systemMenuSections$(options$: boolean | AppManagerSystemMenuOptions | undefined,
    admin$: boolean, tabs$: boolean, registered$: {find$: boolean, delete$: boolean, totals$: boolean, explorer$: boolean, about$: boolean}) {
    const enabled$ = !!options$
    const sections$ = typeof options$ === "object" ? options$ : {}
    const service$ = enabled$ && sections$.service$ !== false
    return {links$: enabled$ && sections$.links$ !== false, windows$: enabled$ && tabs$ && sections$.windows$ !== false,
        settings$: enabled$ && sections$.settings$ !== false, about$: enabled$ && registered$.about$ && sections$.about$ !== false,
        explorer$: enabled$ && registered$.explorer$ && sections$.all_functions$ !== false,
        find$: service$ && registered$.find$, delete$: service$ && admin$ && registered$.delete$,
        totals$: service$ && admin$ && registered$.totals$}
}

type MenuContext$ = {
    manager$: Manager$
    user$: string
    forms$: () => OpenForm$[]
    active$: () => OpenForm$ | undefined
    close_tab$: (form$: OpenForm$) => Promise<boolean>
    root$: (form$: OpenForm$) => boolean
    route$: (form$: OpenForm$) => string
}

function selectedReference$(form$: OpenForm$ | undefined) {
    const object$ = form$?.parameters$.main$
    if (object$ instanceof md_persistent) return savedObject$(object$) ? object$.ref$ : undefined
    const current$ = (item$: unknown) => (item$ as {current_data$?: {ref$?: unknown}} | undefined)?.current_data$?.ref$
    let item$: {parent$?: unknown} | undefined = form$?.layout_states_$.active_item$ ?? form$?.layout_states_$.last_active_item$
    while (item$) {
        const ref$ = current$(item$)
        if (isRef$(ref$)) return ref$
        item$ = item$.parent$ as typeof item$
    }
    const ref$ = current$(form$?.main_field_$)
    if (isRef$(ref$)) return ref$
}

export function shareableFormUrl$(route$: string, row$: string | undefined, open$: boolean, new$: boolean) {
    const url$ = new URL(formOpenUrl$(formRowUrl$(withNavigationContext$(route$), row$), open$, new$), window.location.href)
    url$.searchParams.delete("by_user")
    url$.searchParams.delete("token")
    return url$.href
}

function activeUrl$(ctx$: MenuContext$) {
    let form$ = ctx$.active$()
    const manager$ = ctx$.manager$
    while (form$ && form$ !== manager$) {
        const main$ = form$.parameters$.main$
        if (main$ instanceof md_persistent) {
            const saved$ = savedObject$(main$)
            return shareableFormUrl$(manager$.route_for_$!(main$.metadata_$), saved$ ? main$.ref$.ref_guid_$ : undefined, true, !saved$)
        }
        const owner$ = form$.owner_form_$
        if (owner$?.row_state_$.object_form$ === form$)
            return shareableFormUrl$(ctx$.route$(owner$), owner$.row_url_$(), true, !!owner$.row_state_$.new_object$)
        const row$ = form$.row_url_$()
        const selected$ = !row$ && selectedReference$(form$)
        if (selected$) return shareableFormUrl$(manager$.route_for_$!(selected$.metadata_$), selected$.ref_guid_$, false, false)
        if (Object.values(manager$.parameters$.classes$[0].children).includes(form$.form_class_$) || (form$.parameters$ as Partial<Sys_ui_default_list_parameters>).list_class$)
            return shareableFormUrl$(ctx$.route$(form$), row$, false, false)
        form$ = owner$
    }
    const workspace$ = manager$.header_active_form$
    return shareableFormUrl$(workspace$ ? ctx$.route$(workspace$) : window.location.pathname, workspace$?.row_url_$(), false, false)
}

function serviceCommands$(manager$: Manager$) {
    const options$ = manager$.parameters$.system_menu$
    return options$ && (options$ === true || options$.service$ !== false) ? formCommands$(manager$).filter(command$ => serviceCommand$(command$) && command$.visible_for$?.(formCommandContext$(manager$)) !== false && typeAllows$(manager$,commandRequirement$(command$))) : []
}

export function serviceShortcut$(manager$: Manager$, event$: KeyboardEvent) {
    if (!manager$.parameters$?.system_menu$) return
    const command$ = serviceCommands$(manager$).find(c$ => c$.shortcut$ && matchesShortcut$(event$, parseShortcut$(c$.shortcut$)))
    if (command$) return () => runConfigurationCommand$(command$, formCommandContext$(manager$), [])
}

function MenuContents$({ctx$, extras$}: {ctx$: MenuContext$,
    extras$: NonNullable<AppManagerSystemMenuOptions["extra_items$"]>}) {
    const manager$ = ctx$.manager$
    useSyncExternalStore(manager$.capabilities$?.subscribe$ ?? manager$.subscribe_child_forms_$, () => manager$.capabilities$?.epoch$() ?? "")
    const sections$ = liveSections$(manager$)
    useSyncExternalStore(manager$.subscribe_child_forms_$, () => manager$.layout_states_$.child_forms_version$)
    const forms$ = manager$.form_class_$.standard_forms_$
    const tabs$ = ctx$.forms$().filter(form$ => manager$.items$[`OpenForm${form$.open_id_$}$`]).sort((a,b) => a.open_id_$ - b.open_id_$)
    const active$ = tabs$.find(form$ => manager$.items$.FormTabs_$.current_page$?.name$ === `OpenForm${form$.open_id_$}$`)
    const closable$ = tabs$.filter(form$ => !ctx$.root$(form$))
    const close$ = async (forms$: OpenForm$[]) => {
        for (const form$ of forms$) if (!form$.lifetime_signal_$.aborted && !await ctx$.close_tab$(form$)) break
    }
    const action$ = (title$: string, run$: () => unknown, disabled$ = false, checked$?: boolean) =>
        <CorpButton key={title$} label$={title$} intent_form_$={manager$} disabled={disabled$} checked$={checked$}
            onClick$={() => void withObjectCommandErrors$(manager$, async () => run$())}/>
    const service$ = serviceCommands$(manager$), context$ = formCommandContext$(manager$)
    const darkSystem$ = window.matchMedia("(prefers-color-scheme: dark)").matches
    const dark$ = darkSystem$ !== !!manager$.theme_toggle$
    const setDark$ = (dark$: boolean) => {
        manager$.theme_toggle$ = darkSystem$ !== dark$
        if (manager$.parameters$.shell_factory$) document.documentElement.toggleAttribute("data-typeser-inverted-theme", manager$.theme_toggle$)
    }
    return <>
        {sections$.links$ && <CorpButton label$="Copy link" shortcut$={{key$: "F11", ctrl$: true}}
            intent_form_$={manager$} onClick$={() => void withObjectCommandErrors$(manager$, manager$.copy_system_link_$!)}/>}
        {sections$.explorer$ && action$("All functions…", () => typeAllows$(manager$,{system$: SystemCapability.allFunctions}) && forms$.sys_ui_all_functions.open_$(referenceWindow$(manager$)))}
        {(sections$.find$ || sections$.delete$ || sections$.totals$ || service$.length > 0) && <CorpSubMenu label$="Service">
            {service$.map(command$ => <CorpButton key={command$.code$} label$={commandTitle$(command$)} tooltip$={command$.tooltip$}
                shortcut$={command$.shortcut$ ? parseShortcut$(command$.shortcut$) : undefined}
                picture$={command$.picture$} intent_form_$={manager$} disabled={!commandAvailable$(command$, context$, [])}
                onClick$={() => void runConfigurationCommand$(command$, context$, [])}/>)}
            {sections$.delete$ && action$("Delete marked objects…", () => typeAllows$(manager$,{system$: SystemCapability.deleteMarked}) && forms$.sys_ui_delete_marked_objects.open_$(referenceWindow$(manager$)))}
            {sections$.find$ && action$("Find references…", () => {
                if (!typeAllows$(manager$,{system$: SystemCapability.findReferences})) return
                const ref$ = selectedReference$(ctx$.active$())
                return forms$.sys_ui_find_references.open_$({...referenceWindow$(manager$), target$: ref$?.ref_guid_$,
                    target_label$: ref$ ? String(ref$) : undefined})
            })}
            {sections$.totals$ && action$("Recalculate totals…", () => forms$.sys_ui_recalculate_totals.openFor_$(manager$,manager$))}
        </CorpSubMenu>}
        {sections$.windows$ && tabs$.length > 1 && <CorpSubMenu label$="Windows">
            {action$("Close active tab", () => close$(active$ ? [active$] : []), !active$ || ctx$.root$(active$))}
            {action$("Close other tabs", () => close$(closable$.filter(form$ => form$ !== active$)), !closable$.some(form$ => form$ !== active$))}
            {action$("Close all tabs", () => close$(closable$), !closable$.length)}
            {tabs$.map(form$ => <CorpButton key={form$.open_id_$} label$={ctx$.root$(form$) ? "Home" : effectiveFormTitle$(form$)}
                checked$={form$ === active$} intent_form_$={manager$} onClick$={() => manager$.activate_form$(form$)}/>)}
        </CorpSubMenu>}
        {sections$.settings$ && <CorpSubMenu label$="Settings">
            {manager$.parameters$.shell_factory$ && <CorpSubMenu label$="Theme">
                {action$("Light", () => setDark$(false), false, !dark$)}
                {action$("Dark", () => setDark$(true), false, dark$)}
            </CorpSubMenu>}
            {action$(manager$.nav_tree_visible$ ? "Hide navigation panel" : "Show navigation panel", manager$.toggle_navigation_$)}
            {action$("Reset saved list settings", async () => {
                const init$ = manager$.parameters$.application_context$.init$
                resetBrowserListSettingsScope$({configuration$: init$.configuration_schema, site$: init$.site_ref, real_user$: init$.real_user_ref})
                const refreshes$: Promise<void>[] = []
                for (const form$ of [manager$, ...ctx$.forms$()]) for (const item$ of Object.values(form$.items$)) {
                    const list$ = item$ as {reload_reset_browser_settings_$?: () => Promise<void>}
                    if (list$.reload_reset_browser_settings_$) refreshes$.push(list$.reload_reset_browser_settings_$())
                }
                await Promise.all(refreshes$)
            })}
        </CorpSubMenu>}
        {extras$.map(extra$ => action$(extra$.title$, () => extra$.action$(manager$)))}
        {sections$.about$ && action$("About…", () => forms$.sys_ui_about.open_$({...referenceWindow$(manager$), user$: ctx$.user$}))}
    </>
}

function liveSections$(manager$: Manager$) {
    const options$ = manager$.parameters$.system_menu$
    const forms$ = manager$.form_class_$.standard_forms_$
    return systemMenuSections$(options$, !!manager$.capabilities$ || manager$.parameters$.application_context$.init$.reference_admin === true,
        manager$.parameters$.show_form_tabs$ !== false, {find$: !!forms$.sys_ui_find_references && typeAllows$(manager$,{system$: SystemCapability.findReferences}),
            delete$: !!forms$.sys_ui_delete_marked_objects && typeAllows$(manager$,{system$: SystemCapability.deleteMarked}),
            totals$: !!forms$.sys_ui_recalculate_totals?.available_$(manager$),
            explorer$: !!forms$.sys_ui_all_functions && typeAllows$(manager$,{system$: SystemCapability.allFunctions}), about$: !!forms$.sys_ui_about})
}

function AvailableSystemMenu$({manager$, available$, copied$, children}: {manager$: Manager$, available$: () => boolean, copied$: EventTarget, children: ReactNode}) {
    useSyncExternalStore(manager$.capabilities$?.subscribe$ ?? manager$.subscribe_child_forms_$, () => manager$.capabilities$?.epoch$() ?? "")
    const [visible$, setVisible$] = useState(false)
    useEffect(() => {
        let timer$: ReturnType<typeof setTimeout> | undefined
        const show$ = () => {
            clearTimeout(timer$)
            setVisible$(true)
            timer$ = setTimeout(() => setVisible$(false), 2200)
        }
        copied$.addEventListener("copy",show$)
        return () => {copied$.removeEventListener("copy",show$); clearTimeout(timer$)}
    },[copied$])
    return available$() ? <>{children}<span role="status" className={styles.copyStatus}>{visible$ ? "Link copied." : ""}</span></> : null
}

export function prepareSystemMenu$(ctx$: MenuContext$) {
    const manager$ = ctx$.manager$, options$ = manager$.parameters$.system_menu$
    if (!options$) return
    const sections$ = liveSections$(manager$)
    const extras$ = (options$ === true ? [] : options$.extra_items$ ?? []).filter(item$ => !item$.available$ || item$.available$(manager$))
    const available$ = () => Object.values(liveSections$(manager$)).some(Boolean) || extras$.length > 0 || serviceCommands$(manager$).length > 0
    if (!manager$.capabilities$ && !available$()) return
    if (sections$.settings$ && manager$.parameters$.shell_factory$)
        manager$.on_dispose_$(() => document.documentElement.removeAttribute("data-typeser-inverted-theme"))
    const copied$ = new EventTarget()
    if (sections$.links$) manager$.copy_system_link_$ = async () => {
        const url$ = activeUrl$(ctx$)
        try {
            if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable")
            await navigator.clipboard.writeText(url$)
        } catch {
            window.prompt("Copy this link",url$)
            return
        }
        copied$.dispatchEvent(new Event("copy"))
    }
    const contents$ = () => <MenuContents$ ctx$={ctx$} extras$={extras$}/>
    const when_available$ = (children: ReactNode) => <AvailableSystemMenu$ manager$={manager$} available$={available$} copied$={copied$}>{children}</AvailableSystemMenu$>
    return {contents$, when_available$, custom$: () => when_available$(<CorpSubMenu label$="System menu" tabIndex={0}
        picture$={cog} buttonRepresentation$={ui_enum_button_representation.picture$} className={styles.systemMenuButton}>
        {contents$()}
    </CorpSubMenu>)}
}
