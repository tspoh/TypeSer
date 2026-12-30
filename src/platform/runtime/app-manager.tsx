import {ui_enum_form_item_title_location as navTitleLocation} from "src/platform/ui/model/ui-enums"
import {subsystemPicture$} from "src/platform/metadata/subsystem-pictures"
import {compareNavigationOrder$, isEmptySubsystem$, includeInNavigation$} from "./navigation-visibility"
import {isRegisterClass$, isSubtype$} from "src/platform/core/utils"
import {configurationCommands$, commandCategory$, commandGroup$, commandTitle$, serviceCommand$} from "src/platform/metadata/configuration-commands"
import {commandAvailable$, commandRequirement$, formCommandContext$, formCommands$, runConfigurationCommand$} from "./configuration-commands"
import {md_command, md_command_group, sys_command_group_category} from "src/platform/metadata/metadata"
import {LiveCapabilities$, TypeCapability, typeAllows$} from "./live-capabilities"
import {fetchPost} from "src/platform/core/helpers"
import {connectPredefinedPresentations$} from "./reference-choice-runtime"
import {configurationRequestContext$} from "./configuration-version"
import {prepareSystemMenu$, serviceShortcut$, type AppManagerSystemMenuOptions} from "./app-system-menu"
import {withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
export type {AppManagerSystemMenuOptions} from "./app-system-menu"
import {Fragment, type ComponentType, type ReactNode, type UIEvent as ReactUIEvent, useCallback, useLayoutEffect, useState, useSyncExternalStore} from "react";
import {createPortal, flushSync} from "react-dom";
import {Icon} from "@iconify/react/offline";
import type {IconifyIcon} from "@iconify/types";
import accountCircle from "@iconify-icons/mdi/account-circle";
import cog from "@iconify-icons/mdi/cog";
import loginIcon from "@iconify-icons/mdi/login";
import type {MdModelClassSpec, SpecFields, SpecStatic} from "src/platform/types/types";
import type {FForm, RuntimeTreeCell, UiFormItemComponent} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_f_group_pages_on_close_page_event, Sys_ui_f_group_pages_on_tab_activated_event} from "src/platform/ui/contracts/types-ui-events";
import type {attr_tree_wrapper as RuntimeAttrTree} from "src/platform/metadata/tree-wrappers";
import type {Row, Rows} from "src/platform/metadata/impl-tree";
import {attr_tree, attr_scalar, attr_scalar_ref_union, attr_unknown, md_catalog, md_exchange_plan, md_characteristic_type_plan, md_chart_of_accounts, md_document, type Md_form, md_form, md_object, md_memory_object, type Md_root, md_persistent, md_subsystem, registerType, sys_bool, sys_bool_null, sys_include_in_interface, sys_integer, sys_string100, sys_string1000} from "src/platform/metadata/metadata";
import {sys_ui_pages_mode, ui_enum_button_representation, ui_enum_form_item_addition_type, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {gAllOpenForms, invalidateUI} from "src/platform/runtime/globals";
import {Link$} from "src/platform/ui/common/Link";
import {FormPortal, visibleBoundaryRect$} from "src/platform/ui/common/form-portal";
import {formJSX, RuntimeForm, type RuntimeFormReinitializeOptions} from "src/platform/ui/form/runtime-form";
import {effectiveFormTitle$, useFormTitle$} from "src/platform/ui/form/form-title-runtime";
import type {StandardForms, Sys_ui_default_list_parameters} from "src/platform/ui/form/system-forms";
import styles from "src/platform/styles/runtime-form.module.css";
import {initSiteMetadata$, initRootMetadata} from "src/platform/metadata/metadata-init";
import {listPresentation$, metadataPresentation$} from "src/platform/metadata/metadata-representations";
import {materializedRoutePath$} from "src/platform/metadata/metadata-routes";
import {FormAddon, FormGroupCommandBar, sys_ui_f_group_command_bar, sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_popup, sys_ui_f_group_usual, sys_ui_f_item, sys_ui_f_tree_view, sys_ui_form_command, sys_ui_picture} from "src/platform/ui/model/ui-items";
import {console_log} from "src/platform/auth/pre-helpers";
import type {ApplicationContext$} from "src/platform/runtime/application-context";
import {avatarPicture$} from "src/platform/auth/auth-intent";
import {md_metadata} from "src/platform/metadata/metadata";
import {md_report} from "src/platform/query/report-metadata";
import {collectReportTemplates$, skdReportCode$} from "src/platform/skd/report-route";
import sys_ui_skd_report, {type SkdReportFormParams$} from "../skd/report-form";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {NavigationResize} from "src/platform/ui/common/NavigationResize";
import {formTabIndex$, requestedUserFromUrl$, withFormTab$, withNavigationContext$, withRequestedUser$, withResultQuery$} from "src/platform/auth/requested-user";
import {formOpenUrl$, formRowUrl$} from "src/platform/ui/form/form-row-runtime";
import type {dba_root_layout} from "src/platform/configurator/root-layout";
import {dispatchFormShortcut$} from "./form-shortcuts"
import {matchesShortcut$} from "src/platform/ui/common/shortcut"
import {nativeUiTarget$, prepareUiIntent$, runUiIntent$, uiIntentState$, withNativeUiOwnership$} from "src/platform/runtime/ui-intent";
import {connectApplicationWebSocket$, type WebSocketMessage$} from "src/platform/runtime/web-socket-runtime";

type AppManager = typeof app_manager
type DbaAppManager = typeof dba_app_manager
type AppManagerForm = FForm<AppManager> | FForm<DbaAppManager>
type ManagedForm = RuntimeForm<Md_form>

function DevelopmentAccountBoundary$({children, manager$}: {children?: ReactNode, manager$: AppManagerForm}) {
    if (!__IS_DEV__) return <span>{children}</span>
    const context$ = manager$.parameters$.application_context$
    return <span onContextMenu={event$ => {
        if (!context$.init$.debug_auth_allowed) return
        event$.preventDefault()
        void manager$.form_class_$.standard_forms_$.sys_ui_development_account?.open_$({owner$: manager$,
            title$: "Development login", view_mode$: ui_enum_form_view_mode.floating$,
            window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
            on_accept$: (account$: string) => context$.authenticate_$(account$)})
    }}>{children}</span>
}
type PrimaryFormTransitionOptions = {
    route$?: string
    push_history$?: boolean
    replace_history$?: boolean
    history_position$?: number
    scroll_top$?: boolean
    reinitialize_form$?: ManagedForm
    reinitialize_options$?: RuntimeFormReinitializeOptions
}
type LongOperationManager = {
    long_operations_count$: number
    long_operation_active$: boolean
}

function withFormNavigationContext$(route$: string, source$?: URL, previous$?: ManagedForm): string {
    const target$ = source$ ?? new URL(route$, window.location.href)
    let context$ = source$
    if (!source$ && previous$?.result_route_$.values$ && target$.pathname !== window.location.pathname) {
        context$ = new URL(window.location.href)
        for (const key$ of Object.keys(previous$.result_route_$.values$)) context$.searchParams.delete(key$)
    }
    return formOpenUrl$(formRowUrl$(withNavigationContext$(route$, context$), target$.searchParams.get("row") ?? undefined),
        target$.searchParams.getAll("open").length === 1 &&
        (target$.searchParams.get("open") === "" || target$.searchParams.get("open") === "1"),
        target$.searchParams.getAll("new").length === 1 && ["", "1"].includes(target$.searchParams.get("new")!))
}

function workspaceRouteClass$(form$: ManagedForm): Md_root {
    // Several reports can share the same form, including a ledger opened from a statement.
    const report$ = (form$.parameters$ as SkdReportFormParams$).reportClass$
    if (isSubtype$(report$, md_report)) return report$
    const class$ = form$.form_class_$, owner$ = class$.owner$
    const listed$ = class$ === app_manager.standard_forms_$.sys_ui_default_list
        ? (form$.parameters$ as Sys_ui_default_list_parameters).list_class$ : undefined
    return listed$ ?? (owner$ && (owner$.prototype instanceof md_persistent || owner$.prototype instanceof md_report) && (
        (owner$ as Md_root & {main_list_form$?: Md_form}).main_list_form$ === class$ ||
        (owner$ as Md_root & {main_object_form$?: Md_form}).main_object_form$ === class$ ||
        (owner$ as Md_root & {main_folder_form$?: Md_form}).main_folder_form$ === class$ ||
        (owner$ as Md_root & {main_folder_choice_form$?: Md_form}).main_folder_choice_form$ === class$ ||
        (owner$ as Md_root & {main_choice_form$?: Md_form}).main_choice_form$ === class$
    ) ? owner$ : class$)
}

export function rowRoute$(manager$: FForm<AppManager>, form$: ManagedForm): string {
    const routeClass$ = workspaceRouteClass$(form$)
    return manager$.route_for_$?.(routeClass$) ?? `/${routeClass$.code$}`
}

function selectNavigationRow$(manager$: FForm<AppManager>, route$: string) {
    const path$ = new URL(route$, window.location.href).pathname.replace(/\/+$/, "") || "/"
    for (const row$ of manager$.nav_tree$.iterate(true)) {
        if (row$.link$ !== path$) continue
        const tree$ = manager$.items$.NavigationTree_$ as sys_ui_f_tree_view<RuntimeAttrTree<app_manager$nav_tree>> | undefined
        if (tree$?.search_query$ && !tree$.interaction_$?.contains_row_$(row$)) tree$.search_query$ = ""
        manager$.nav_tree_current_row$ = row$
        return
    }
    manager$.nav_tree_current_row$ = undefined
}

function syncDocumentTitle$(manager$: FForm<AppManager>, form$?: ManagedForm) {
    const configuration$ = manager$.parameters$.classes$?.[0]
    if (!configuration$) return
    const applicationTitle$ = metadataPresentation$(configuration$)
    const brandTitle$ = applicationTitle$.includes(" — ") ? applicationTitle$.split(" — ")[0] : applicationTitle$
    const formTitle$ = form$ ? effectiveFormTitle$(form$) : ""
    const pageTitle$ = formTitle$ && formTitle$ !== brandTitle$ ? `${formTitle$} — ${brandTitle$}` : applicationTitle$
    document.title = __IS_DEV__ ? `${import.meta.env.TYPESER_ENVIRONMENT}:${pageTitle$}` : pageTitle$
}

function syncWorkspaceForm$(manager$: AppManagerForm, form$: ManagedForm) {
    if (manager$.form_class_$ !== app_manager) return
    const appManager$ = manager$ as FForm<AppManager>
    if (appManager$.header_active_form$ !== form$) selectNavigationRow$(appManager$, rowRoute$(appManager$, form$))
    appManager$.sync_header_for_form_$?.(form$)
    syncDocumentTitle$(appManager$, form$)
}

function pushWorkspaceRoute$(manager$: AppManagerForm, route$: string) {
    if (manager$.row_state_$.push_open_route$) manager$.row_state_$.push_open_route$(route$)
    else window.history.pushState(window.history.state, "", route$)
}

function syncFormUrl$(manager$: AppManagerForm, form$: ManagedForm, tabChanged$ = false) {
    if (manager$.form_class_$ !== app_manager || !form$.layout_states_$.workspace_active$ ||
        form$.layout_states_$.view_mode$ !== ui_enum_form_view_mode.workspace$ || (!tabChanged$ && form$.row_pending_$()) ||
        form$.owner_form_$ && form$.owner_form_$ !== manager$ || !gAllOpenForms.has(form$)) return
    if (window.location.pathname !== rowRoute$(manager$ as FForm<AppManager>, form$)) return
    const current$ = window.location.pathname + window.location.search + window.location.hash
    let route$ = withFormTab$(current$, form$.route_tabs_$?.index$)
    if (!tabChanged$) {
        route$ = form$.row_state_$.new_object$ ? formOpenUrl$(route$, false, true) : formRowUrl$(route$, form$.row_url_$())
        if (form$.row_state_$.open_ignored$) route$ = formOpenUrl$(route$, false)
    }
    route$ = withResultQuery$(route$, form$.result_route_$.values$)
    if (route$ === current$) return
    if (tabChanged$) pushWorkspaceRoute$(manager$, route$)
    else window.history.replaceState(window.history.state, "", route$)
}

function trackRowObject$(manager$: AppManagerForm, child$: ManagedForm) {
    const item$ = (child$.parameters$ as Sys_ui_form_parameters).row_object_item_$
    const owner$ = child$.owner_form_$ as ManagedForm | undefined
    if (manager$.form_class_$ !== app_manager || !owner$ || owner$.owner_form_$ !== manager$ ||
        owner$.main_field_$ !== item$ || !item$ || !owner$.layout_states_$.workspace_active$ ||
        window.location.pathname !== rowRoute$(manager$ as FForm<AppManager>, owner$)) return
    owner$.row_state_$.object_form$ = child$
    const main$ = (child$.parameters$ as Sys_ui_form_parameters).main$
    owner$.row_state_$.new_object$ = main$ instanceof md_persistent && main$.ref$ === main$.metadata_$.empty_value_$
    owner$.row_state_$.open_ignored$ = false
    const route$ = formOpenUrl$(formRowUrl$(window.location.href, owner$.row_url_$()), true, owner$.row_state_$.new_object$)
    if (!new URL(window.location.href).searchParams.has(owner$.row_state_$.new_object$ ? "new" : "open")) {
        pushWorkspaceRoute$(manager$, route$)
    }
}

async function closeRouteObject$(manager$: AppManagerForm, route$: string): Promise<boolean> {
    const target$ = new URL(route$, window.location.href)
    for (const owner$ of managedForms(manager$)) {
        const pending$ = owner$.row_state_$.request$?.parameters$
        if (pending$?.new_row_$ && (target$.pathname !== rowRoute$(manager$ as FForm<AppManager>, owner$) || !["", "1"].includes(target$.searchParams.get("new") ?? "absent")))
            delete owner$.row_state_$.request$
        if (pending$?.open_row_$ && (target$.pathname !== rowRoute$(manager$ as FForm<AppManager>, owner$) ||
            target$.searchParams.get("row") !== pending$.row_url_$ ||
            !["", "1"].includes(target$.searchParams.get("open") ?? "absent")))
            delete owner$.row_state_$.request$
        const child$ = owner$.row_state_$.object_form$
        if (!child$) continue
        const same$ = target$.pathname === rowRoute$(manager$ as FForm<AppManager>, owner$) &&
            (owner$.row_state_$.new_object$ ? ["", "1"].includes(target$.searchParams.get("new") ?? "absent") :
                target$.searchParams.get("row") === owner$.row_url_$() &&
                (target$.searchParams.get("open") === "" || target$.searchParams.get("open") === "1"))
        if (!same$) {
            owner$.row_state_$.navigating_object$ = true
            try {
                if (!await child$.request_close_$(undefined, {confirm_choice_draft$: true})) return false
            } finally {
                owner$.row_state_$.navigating_object$ = false
            }
        }
    }
    return true
}

async function runLongOperation$<Result$>(manager$: LongOperationManager, operation$: () => Promise<Result$>) {
    manager$.long_operations_count$ = (manager$.long_operations_count$ || 0) + 1
    manager$.long_operation_active$ = true
    try {
        return await operation$()
    } finally {
        manager$.long_operations_count$ = Math.max(0, manager$.long_operations_count$ - 1)
        manager$.long_operation_active$ = manager$.long_operations_count$ > 0
    }
}

function interfaceLongOperationActive$() {
    return Array.from(gAllOpenForms as Set<ManagedForm>).some(form$ =>
        form$.layout_states_$?.manager$ === form$ &&
        (form$ as ManagedForm & Partial<LongOperationManager>).long_operation_active$ === true)
}

export type App_manager$nav_tree = typeof app_manager$nav_tree
export class app_manager$nav_tree extends md_memory_object {
    declare navigation_text$: string
    declare presentation$: string
    declare link$: string
    declare command_id$: number
    declare icon$: unknown

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: 0, description$: "Application Navigation Row"} as const satisfies SpecStatic<App_manager$nav_tree>),
        instanceFields$: () => ({
            presentation$: {role: attr_scalar, type: sys_string100, code$: 0},
            navigation_text$: {role: attr_scalar, type: sys_string1000, code$: 0},
            link$: {role: attr_scalar, type: sys_string100, code$: 0},
            command_id$: {role: attr_scalar, type: sys_integer, code$: 0},
            icon$: {role: attr_unknown, type: null, code$: 0},
        } as const satisfies SpecFields<App_manager$nav_tree>),
    } as const satisfies MdModelClassSpec<App_manager$nav_tree>)
}

function navigationCommands$(form$: FForm<AppManager>, commands$: ReturnType<typeof configurationCommands$>) {
    return commands$.filter(command$ => commandCategory$(command$) === sys_command_group_category.navigation$ &&
        typeAllows$(form$, commandRequirement$(command$)) && command$.visible_for$?.(formCommandContext$(form$)) !== false)
}

function fillNavigation$(form$: FForm<AppManager>, configuration$: Md_root, homeForm$: Md_form, routeForClass$: (class$: Md_root) => string,
                         commands$: ReturnType<typeof configurationCommands$>) {
    const navigation$ = form$.nav_tree$
    const navigationIcon$ = (class$: Md_root) => class$.icon$ || (Object.getPrototypeOf(class$) as Md_root).icon$
    navigation$.addLast({
        presentation$: homeForm$.description$ || homeForm$.name$,
        navigation_text$: homeForm$.navigation_text$,
        link$: routeForClass$(homeForm$),
        icon$: navigationIcon$(homeForm$),
    })
    const subsystemRows$ = new Map<md_subsystem, Row<app_manager$nav_tree>>()
    const adding$ = new Set<md_subsystem>()

    const addSubsystem$ = (subsystem$: md_subsystem): Row<app_manager$nav_tree> => {
        const existing$ = subsystemRows$.get(subsystem$)
        if (existing$) return existing$
        if (adding$.has(subsystem$)) throw new Error(`Cyclic subsystem hierarchy: ${subsystem$.fullName$()}`)
        adding$.add(subsystem$)
        const parent$ = subsystem$.parent$
        const rows$: Rows<app_manager$nav_tree> = isEmptySubsystem$(parent$)
            ? navigation$
            : addSubsystem$(parent$).children
        const row$ = rows$.addLast({
            presentation$: String(subsystem$),
            navigation_text$: subsystem$.navigation_text$,
            link$: "",
            icon$: subsystemPicture$(subsystem$.picture$) ?? navigationIcon$(subsystem$.metadata_$ as unknown as Md_root),
        })
        subsystemRows$.set(subsystem$, row$)
        adding$.delete(subsystem$)
        return row$
    }

    const commandGroups$ = new Map<Rows<app_manager$nav_tree>, Map<md_command_group, Row<app_manager$nav_tree>>>()
    for (const command$ of commands$) {
        const subsystem$ = command$.sub_system$, group$ = commandGroup$(command$)
        if (isEmptySubsystem$(subsystem$) && serviceCommand$(command$)) continue
        let rows$: Rows<app_manager$nav_tree> = isEmptySubsystem$(subsystem$) ? navigation$ : addSubsystem$(subsystem$).children
        if (group$) {
            let groups$ = commandGroups$.get(rows$)
            if (!groups$) commandGroups$.set(rows$, groups$ = new Map())
            let groupRow$ = groups$.get(group$)
            if (!groupRow$) {
                groupRow$ = rows$.addLast({presentation$: group$.description$, icon$: navigationIcon$(md_command_group)})
                groups$.set(group$, groupRow$)
            }
            rows$ = groupRow$.children
        }
        rows$.addLast({presentation$: commandTitle$(command$), navigation_text$: command$.navigation_text$, command_id$: command$.code$, icon$: command$.picture$ || navigationIcon$(md_command)})
    }
    const navigationClasses$ = Object.values(configuration$.children).filter(class$ => {
        if (class$ === homeForm$) return false
        const isForm$ = isSubtype$(class$, md_form)
        const isCatalog$ = isSubtype$(class$, md_catalog)
        const isDocument$ = isSubtype$(class$, md_document)
        const isRegister$ = isRegisterClass$(class$)
        const isReport$ = isSubtype$(class$, md_report)
        const isPlan$ = class$.prototype instanceof md_characteristic_type_plan || class$.prototype instanceof md_chart_of_accounts || class$.prototype instanceof md_exchange_plan
        if (!isForm$ && !isCatalog$ && !isDocument$ && !isRegister$ && !isPlan$ && !isReport$) return false
        const type$ = isForm$ ? (class$ as Md_form).owner$ : class$
        if (type$ && (type$.prototype instanceof md_persistent || isRegister$ || isSubtype$(type$, md_report)) && !typeAllows$(form$,{type$: type$.code$,mask$: TypeCapability.view})) return false
        const navigationClass$ = class$ as Md_root & {
            include_in_interface$?: sys_include_in_interface
            sub_system$?: md_subsystem
        }
        return includeInNavigation$(navigationClass$)
    }).sort(compareNavigationOrder$)
    const requiredSubsystems$ = new Set<md_subsystem>()
    for (const class$ of navigationClasses$) {
        let subsystem$ = (class$ as Md_root & {sub_system$?: md_subsystem}).sub_system$
        while (!isEmptySubsystem$(subsystem$) && !requiredSubsystems$.has(subsystem$!)) {
            requiredSubsystems$.add(subsystem$!)
            subsystem$ = subsystem$!.parent$
        }
    }
    for (const class$ of Object.values(configuration$.children)) {
        if (class$ !== md_subsystem && !(class$.prototype instanceof md_subsystem)) continue
        for (const subsystem$ of Object.values(class$.values_$)) {
            if (subsystem$ instanceof md_subsystem && requiredSubsystems$.has(subsystem$)) addSubsystem$(subsystem$)
        }
    }

    for (const class$ of navigationClasses$) {
        const isCatalog$ = isSubtype$(class$, md_catalog)
        const isDocument$ = isSubtype$(class$, md_document)
        const isRegister$ = isRegisterClass$(class$)
        const navigationClass$ = class$ as Md_root & {sub_system$?: md_subsystem}
        const subsystem$ = navigationClass$.sub_system$
        const rows$ = isEmptySubsystem$(subsystem$)
            ? navigation$
            : addSubsystem$(subsystem$!).children
        rows$.addLast({
            presentation$: isCatalog$ || isDocument$ || isRegister$ || class$.prototype instanceof md_exchange_plan ? listPresentation$(class$) : metadataPresentation$(class$),
            link$: routeForClass$(class$),
            navigation_text$: (class$ as typeof md_object).navigation_text$,
            icon$: navigationIcon$(class$),
        })
    }
}

function navigationRowHeight$(form$: FForm<AppManager>, skip$?: ReadonlySet<Row<app_manager$nav_tree>>) {
    for (const root$ of form$.nav_tree$) {
        if (skip$?.has(root$)) continue
        if (root$.navigation_text$) return 42
        for (const row$ of root$.children.iterate(true)) if (row$.navigation_text$) return 42
    }
    return 28
}

function NavigationToggle$({open$, toggle$}: {open$: boolean, toggle$: () => void}) {
    return <button
        type="button"
        className={styles.navigationToggle}
        aria-label="Toggle navigation"
        aria-expanded={!!open$}
        onClick={toggle$}
    ><span aria-hidden="true">☰</span></button>
}

export type AppManagerHeaderContentProps = {
    expanded$: boolean
    home_route$: string
    navigation_path$: readonly string[]
    navigate$?: (route$: string) => Promise<boolean>
}

function ManagerHeaderContent$({content$: Content$, expanded$, home_route$, active_form$, navigation_path_for_form$, navigate$}: {
    content$?: ComponentType<AppManagerHeaderContentProps>
    expanded$: boolean
    home_route$: string
    active_form$?: ManagedForm
    navigation_path_for_form$: (form$: ManagedForm) => readonly string[]
    navigate$?: (route$: string) => Promise<boolean>
}) {
    const navigationPath$ = active_form$ ? navigation_path_for_form$(active_form$) : []
    return <div className={styles.managerHeaderContent}>{Content$ && <Content$
        expanded$={!!expanded$}
        home_route$={home_route$}
        navigation_path$={navigationPath$}
        navigate$={navigate$}
    />}</div>
}

function LongOperationBoundary$({active$, children}: {active$: boolean, children?: ReactNode}) {
    return <>
        <div className={styles.longOperationContent} inert={active$}>{children}</div>
        {active$ && createPortal(
            <div className={styles.longOperationOverlay} role="status" aria-label="Operation in progress" aria-live="polite"/>,
            document.body,
        )}
    </>
}

function clearFormActiveItem$(form$: ManagedForm) {
    form$.set_active_item_$(undefined)
}

function isBlockingMode$(mode$: ui_enum_form_window_open_lock_mode | undefined) {
    return mode$ === ui_enum_form_window_open_lock_mode.lock_owner$ || mode$ === ui_enum_form_window_open_lock_mode.lock_whole_interface$
}

function retainedFormChain$(form$: ManagedForm) {
    const result$ = new Set<ManagedForm>()
    let current$: ManagedForm | undefined = form$
    while (current$ && !result$.has(current$)) {
        result$.add(current$)
        const parameters$ = current$.parameters$ as Sys_ui_form_parameters
        if (!isBlockingMode$(parameters$.window_opening_mode$)) break
        const owner$ = parameters$.owner$ as ManagedForm | undefined
        current$ = owner$?.layout_states_$ ? owner$ : undefined
    }
    return result$
}

function formByElement$(element$: HTMLElement) {
    return Array.from(gAllOpenForms as Set<ManagedForm>).findLast(form$ => form$.layout_states_$?.element$?.contains(element$))
}

type WorkspaceFormProps = {
    manager$: AppManagerForm
    form$: ManagedForm
    visible$: boolean
    children?: ReactNode
}

function WorkspaceForm({manager$, form$, visible$, children}: WorkspaceFormProps) {
    useLayoutEffect(() => {
        if (visible$) form$.init_focus_$()
    }, [form$, visible$])
    return <div
        className={styles.workspaceSurface}
        data-form-content
        hidden={!visible$}
        inert={form$.layout_states_$.blocked$}
        tabIndex={-1}
        ref={form$.set_layout_element_$}
        onMouseDownCapture={() => {
            if (!form$.layout_states_$.active$) manager$.activate_form$(form$)
        }}
    >{form$.jsx_$}{children}</div>
}

type FloatingFormProps = {
    manager$: AppManagerForm
    form$: ManagedForm
    visible$: boolean
    active$: boolean
    z_index$: number
    boundary$?: HTMLElement
    children?: ReactNode
    left$?: number
    top$?: number
    width$?: number
    height$?: number
}

function FloatingForm({manager$, form$, visible$, active$, z_index$, boundary$, children}: FloatingFormProps) {
    const openingMode$ = (form$.parameters$ as Sys_ui_form_parameters).window_opening_mode$
    const blocking$ = isBlockingMode$(openingMode$)
    useLayoutEffect(() => {
        if (visible$ && (active$ || blocking$)) form$.init_focus_$()
    }, [form$, visible$, active$, blocking$])
    return <><FormPortal form$={form$} manager$={manager$} visible$={visible$} zIndex$={z_index$}
        boundary$={openingMode$ === ui_enum_form_window_open_lock_mode.lock_whole_interface$ ? undefined : boundary$}/>{children}</>
}

type ManagedFormChildrenProps = {
    manager$: AppManagerForm
    parent$: ManagedForm
    boundary$?: HTMLElement
}

function FormTabTitle$({manager$, form$}: {manager$: AppManagerForm, form$: ManagedForm}) {
    const title$ = useFormTitle$(form$)
    useLayoutEffect(() => {
        if (!form$.layout_states_$.title_as_tab$) return
        const page$ = manager$.items$[`OpenForm${form$.open_id_$}$`] as (UiFormItemComponent<sys_ui_f_group_page> & {update_$?(): void}) | undefined
        if (!page$ || page$.title$ === title$) return
        page$.title$ = title$
        page$.update_$?.()
        ;(page$.parent$ as UiFormItemComponent<sys_ui_f_group_pages> | undefined)?.update_$?.()
        if (manager$.form_class_$ === app_manager && form$.layout_states_$.workspace_active$) {
            syncDocumentTitle$(manager$ as FForm<AppManager>, form$)
        }
    }, [form$, manager$, title$])
    return null
}

function ManagedFormChildren({manager$, parent$, boundary$}: ManagedFormChildrenProps) {
    useSyncExternalStore(parent$.subscribe_child_forms_$, () => parent$.layout_states_$.child_forms_version$)
    return <>{Array.from(gAllOpenForms as Set<ManagedForm>)
        .filter(form$ => form$.parent_form_$ === parent$)
        .map(form$ => {
            const children$ = <ManagedFormChildren manager$={manager$} parent$={form$} boundary$={boundary$}/>
            return <Fragment key={form$.open_id_$}>
                {form$.layout_states_$.title_as_tab$ && <FormTabTitle$ manager$={manager$} form$={form$}/>}
                {form$.layout_states_$.view_mode$ === ui_enum_form_view_mode.workspace$
                    ? <WorkspaceForm manager$={manager$} form$={form$} visible$={form$.layout_states_$.visible$}>{children$}</WorkspaceForm>
                    : <FloatingForm manager$={manager$} form$={form$}
                        visible$={form$.layout_states_$.visible$} active$={form$.layout_states_$.active$}
                        z_index$={form$.layout_states_$.z_index$} boundary$={boundary$}>{children$}</FloatingForm>}
            </Fragment>
        })}</>
}

function ManagedFormsArea({manager$, className, onScrollCapture$}: {
    manager$: AppManagerForm
    className?: string
    onScrollCapture$?: (event$: ReactUIEvent<HTMLDivElement>) => void
}) {
    const [boundary$, setBoundary$] = useState<HTMLDivElement | null>(null)
    const setBoundaryRef$ = useCallback((element$: HTMLDivElement | null) => {
        setBoundary$(element$)
        manager$.layout_states_$.floating_area$ = element$ ?? undefined
    }, [manager$])
    return <div ref={setBoundaryRef$} className={className} onScrollCapture={onScrollCapture$}>
        <ManagedFormChildren manager$={manager$} parent$={manager$} boundary$={boundary$ ?? undefined}/>
    </div>
}

function managedForms(manager: AppManagerForm) {
    return Array.from(gAllOpenForms).filter((form: any): form is ManagedForm =>
        form !== manager && form.layout_states_$?.manager$ === manager,
    )
}

function isNonBlockingForm(form: ManagedForm) {
    const parameters = form.parameters$ as Sys_ui_form_parameters
    const lockMode = parameters.window_opening_mode$
    return lockMode !== ui_enum_form_window_open_lock_mode.lock_owner$ && lockMode !== ui_enum_form_window_open_lock_mode.lock_whole_interface$
}

function resolveFormViewMode(parameters: Sys_ui_form_parameters) {
    if (parameters.view_mode$ && parameters.view_mode$ !== ui_enum_form_view_mode.auto$) return parameters.view_mode$
    const lockMode = parameters.window_opening_mode$
    return lockMode === ui_enum_form_window_open_lock_mode.lock_owner$ || lockMode === ui_enum_form_window_open_lock_mode.lock_whole_interface$
        ? ui_enum_form_view_mode.floating$
        : ui_enum_form_view_mode.workspace$
}

function CapabilitySchemaNotice$({access$}: {access$: LiveCapabilities$}) {
    const epoch$ = useSyncExternalStore(access$.subscribe$, access$.epoch$)
    return epoch$ ? null : <div role="alert">Application permissions are unavailable. Ask the administrator to run Save to PG for this configuration.</div>
}

function siteHomeForm$(configuration$: Md_root): Md_form {
    const homes$ = Object.values(configuration$.children).filter((class$): class$ is Md_form =>
        (isSubtype$(class$, md_form)) && (class$ as Md_form).main_home_form$ === true)
    if (!homes$.length) throw new Error(`Application home form is unavailable: ${configuration$.name}`)
    if (homes$.length > 1)
        throw new Error(`${configuration$.name}.main_home_form$: conflicting default forms ${homes$.map(form$ => form$.name).join(", ")}`)
    return homes$[0]
}

function isRootForm(manager: AppManagerForm, form: ManagedForm) {
    const parameters = form.parameters$ as Sys_ui_form_parameters
    const rootForm$ = isSubtype$(manager.form_class_$, dba_app_manager)
        ? (manager.parameters$ as DbaAppManagerParameters).root_form$
        : (manager as FForm<AppManager>).site_home_form_$
    return form.form_class_$ === rootForm$ && parameters.owner$ === manager
}

type FormTabsItem = UiFormItemComponent<sys_ui_f_group_pages> & {update_$(): void}

function requestCloseTab$(manager$: FForm<AppManager>, closing$: ManagedForm, next$?: ManagedForm) {
    const tabs$ = (manager$.items$.FormTabs_$ as FormTabsItem).child_items_$
    const forms$ = managedForms(manager$)
    const index$ = tabs$.findIndex(page$ => page$.name$ === `OpenForm${closing$.open_id_$}$`)
    const nextPage$ = tabs$[index$ + 1] ?? tabs$[index$ - 1]
    const fallback$ = next$ ?? forms$.find(candidate$ => nextPage$?.name$ === `OpenForm${candidate$.open_id_$}$`)
    const removeListener$ = closing$.on_dispose_$(() => {
        if (fallback$ && gAllOpenForms.has(fallback$) && (closing$.layout_states_$.workspace_active$ || closing$.layout_states_$.active$))
            manager$.activate_form$(fallback$)
    })
    return closing$.request_close_tree_$().finally(removeListener$)
}

function attachForm(manager: AppManagerForm, form: ManagedForm) {
    const layout = form.layout_states_$
    const key = form.open_id_$
    const root = isRootForm(manager, form)
    const tabs$ = manager.items$.FormTabs_$ as FormTabsItem

    layout.title_as_tab$ = !root
    if (root || isNonBlockingForm(form)) {
        const page$ = manager.createMaterializedItems_$(sys_ui_f_group_page)[`OpenForm${key}$`]
        page$.parent$ = tabs$
        page$.title$ = root ? "Home" : effectiveFormTitle$(form)
        page$.closeable$ = !root
        if (!root) page$.close_owner_$ = form
        tabs$.visible$ = tabs$.show_titles$ !== false && tabs$.child_items_$.length > 1
    }
    form.parent_form_$?.invalidate_child_forms_$()
}

function detachForms(manager: AppManagerForm, closing: ReadonlySet<ManagedForm>) {
    for (const child$ of closing) {
        const owner$ = child$.owner_form_$ as ManagedForm | undefined
        if (owner$?.row_state_$.object_form$ !== child$) continue
        delete owner$.row_state_$.object_form$
        delete owner$.row_state_$.new_object$
        if (!closing.has(owner$) && !owner$.row_state_$.navigating_object$ && owner$.layout_states_$.workspace_active$ && manager.form_class_$ === app_manager &&
            window.location.pathname === rowRoute$(manager as FForm<AppManager>, owner$))
            window.history.replaceState(window.history.state, "", formOpenUrl$(window.location.href, false))
    }
    const tabs$ = manager.items$.FormTabs_$ as FormTabsItem
    const parents$ = new Set(Array.from(closing, form$ => form$.parent_form_$).filter((form$): form$ is ManagedForm => !!form$))
    for (const form of closing) delete manager.items$[`OpenForm${form.open_id_$}$`]
    tabs$.visible$ = tabs$.show_titles$ !== false && tabs$.child_items_$.length > 1
    tabs$.update_$()
    parents$.forEach(parent$ => parent$.invalidate_child_forms_$())
}

function restoreOwnerFocus$(closing$: ReadonlySet<ManagedForm>) {
    let restore$: {form$: ManagedForm, item$?: sys_ui_f_item} | undefined
    for (const form$ of closing$) {
        clearFormActiveItem$(form$)
        const owner$ = form$.owner_form_$ as ManagedForm | undefined
        if (owner$?.layout_states_$ && !closing$.has(owner$)) {
            restore$ = {form$: owner$, item$: form$.owner_item_$}
        }
    }
    if (restore$) restore$.form$.init_focus_$(restore$.item$)
}

// Direct activation derives its URL from the form. A routed activation already has a destination.
type FormHistory = false | {route$?: string}

function activateForm(manager: AppManagerForm, form: ManagedForm, history$: FormHistory = {}) {
    const forms = managedForms(manager)
    const previous$ = forms.find(candidate$ => candidate$.layout_states_$.workspace_active$)
    const workspace$ = form.layout_states_$.view_mode$ === ui_enum_form_view_mode.workspace$
    const wasActive$ = form.layout_states_$.active$
    let activationTarget = form
    const visited = new Set<ManagedForm>()
    while (!visited.has(activationTarget)) {
        visited.add(activationTarget)
        const visibleChild$ = forms.findLast(candidate => candidate.owner_form_$ === activationTarget)
        if (!visibleChild$) break
        activationTarget = visibleChild$
    }

    if (workspace$) {
        if (!form.layout_states_$.workspace_active$) form.resume_row_$()
        for (const candidate of forms) candidate.layout_states_$.workspace_active$ = candidate === form
        syncWorkspaceForm$(manager, form)
    }
    if (isNonBlockingForm(form)) {
        for (const candidate of forms) candidate.layout_states_$.active$ = candidate === form
    }
    const formPage$ = manager.items$[`OpenForm${form.open_id_$}$`] as UiFormItemComponent<sys_ui_f_group_page> | undefined
    const formTabs$ = manager.items$.FormTabs_$ as UiFormItemComponent<sys_ui_f_group_pages> | undefined
    if (formPage$ && formTabs$) formTabs$.current_page$ = formPage$ as unknown as sys_ui_f_group_page
    if (activationTarget.layout_states_$.view_mode$ === ui_enum_form_view_mode.floating$) {
        const topZIndex = Math.max(-1, ...forms
            .filter(candidate => candidate.layout_states_$.view_mode$ === ui_enum_form_view_mode.floating$)
            .map(candidate => candidate.layout_states_$.z_index$))
        if (activationTarget.layout_states_$.z_index$ < topZIndex) activationTarget.layout_states_$.z_index$ = topZIndex + 1
    }
    if (gAllOpenForms.delete(form)) gAllOpenForms.add(form)
    if (activationTarget !== form && gAllOpenForms.delete(activationTarget)) gAllOpenForms.add(activationTarget)
    new Set([form.parent_form_$, activationTarget.parent_form_$]).forEach(parent$ => parent$?.invalidate_child_forms_$())
    if (history$ && manager.form_class_$ === app_manager &&
        !(manager as FForm<AppManager>).parameters$.replace_primary_page$ &&
        isNonBlockingForm(form)) {
        const appManager$ = manager as FForm<AppManager>
        const formClass$ = form.form_class_$
        let routeClass$: Md_root | undefined
        let replaceRoute$ = false
        if (isRootForm(manager, form)) {
            if (Number.isInteger(formClass$.code$) && formClass$.code$ > 0) {
                routeClass$ = formClass$
                replaceRoute$ = true
            }
        } else if (form.layout_states_$.title_as_tab$) {
            routeClass$ = workspaceRouteClass$(form)
        }
        if (routeClass$ && Number.isInteger(routeClass$.code$) && routeClass$.code$ > 0) {
            const route$ = appManager$.route_for_$?.(routeClass$) ?? `/${routeClass$.code$}`
            const tabRoute$ = withFormTab$(history$.route$ ?? withFormNavigationContext$(route$, undefined, previous$), form.route_tabs_$?.index$)
            const request$ = form.row_state_$.request$?.parameters$
            const row$ = form.row_pending_$() ? request$?.row_url_$ ?? form.row_url_$() : form.row_url_$()
            const historyRoute$ = withResultQuery$(formOpenUrl$(formRowUrl$(tabRoute$, row$),
                !!form.row_state_$.object_form$ || request$?.open_row_$ === true,
                form.row_state_$.new_object$ || request$?.new_row_$ === true), form.result_route_$.values$)
            if (replaceRoute$) window.history.replaceState(null, "", historyRoute$)
            else window.history.pushState(null, "", historyRoute$)
            if (!workspace$ && !wasActive$) selectNavigationRow$(appManager$, route$)
        }
    }
    form.publish_row_url_$()
    invalidateUI()
}

function openForm(manager: AppManagerForm, md: Md_form, parameters: object, history$: FormHistory = {}, fresh$ = false) {
    const suppliedParameters$ = parameters as Sys_ui_form_parameters
    const formParameters = {...suppliedParameters$, parent$: suppliedParameters$.parent$ ?? manager}
    const lockMode = formParameters.window_opening_mode$ ?? ui_enum_form_window_open_lock_mode.auto$
    const unique = formParameters.unique$ ?? false
    if (!fresh$ && unique !== true && lockMode !== ui_enum_form_window_open_lock_mode.lock_owner$) {
        const existing = managedForms(manager).find(candidate => {
            const candidateParameters = candidate.parameters$ as Sys_ui_form_parameters
            return candidate.form_class_$ === md &&
                candidateParameters.window_opening_mode$ !== ui_enum_form_window_open_lock_mode.lock_owner$ &&
                Object.is(candidateParameters.unique$ ?? false, unique) &&
                Object.is(candidateParameters.owner$, formParameters.owner$)
        })
        if (existing) {
            if (suppliedParameters$.tab_index_$ !== undefined) existing.route_tabs_$?.select_$(suppliedParameters$.tab_index_$)
            existing.request_row_$(suppliedParameters$)
            existing.apply_route_parameters_$(suppliedParameters$)
            activateForm(manager, existing, history$)
            return existing
        }
    }

    const form = new RuntimeForm(md, formParameters as never, manager)
    form.row_state_$.changed$ = () => syncFormUrl$(manager, form)
    if (form.route_tabs_$) form.route_tabs_$.changed_$ = () => syncFormUrl$(manager, form, true)
    if (isBlockingMode$(lockMode)) form.owner_form_$?.close_fill_check_balloon_$()
    const layout = form.layout_states_$
    layout.reinitialize_$ = (parameters$, options$) => {
        const primary$ = manager.form_class_$ === app_manager &&
            (manager as FForm<AppManager>).parameters$.replace_primary_page$ === true &&
            form.owner_form_$ === manager && form.parent_form_$ === manager && isNonBlockingForm(form)
        return primary$ && (manager as FForm<AppManager>).transition_primary_form_$
            ? (manager as FForm<AppManager>).transition_primary_form_$!(md, parameters$, {
                reinitialize_form$: form, reinitialize_options$: options$,
            })
            : reinitializeForm$(manager, form, parameters$, options$)
    }
    layout.view_mode$ = resolveFormViewMode(formParameters)
    if (layout.view_mode$ === ui_enum_form_view_mode.floating$) {
        const floatingForms = managedForms(manager).filter(candidate => candidate !== form && candidate.layout_states_$.view_mode$ === ui_enum_form_view_mode.floating$)
        const windowIndex = floatingForms.length
        const area$ = lockMode === ui_enum_form_window_open_lock_mode.lock_whole_interface$
            ? undefined
            : visibleBoundaryRect$(manager.layout_states_$.floating_area$)
        layout.z_index$ = Math.max(-1, ...floatingForms.map(candidate => candidate.layout_states_$.z_index$)) + 1
        layout.rect$ = {
            left$: (area$?.left ?? 0) + (area$?.width ?? window.innerWidth) / 2 + windowIndex * 24,
            top$: (area$?.top ?? 48) + (area$?.height ?? window.innerHeight - 48) / 2 + windowIndex * 24,
            width$: 0,
            height$: 0,
        }
    }
    attachForm(manager, form)
    activateForm(manager, form, history$)
    trackRowObject$(manager, form)
    return form
}

async function reinitializeForm$(
    manager$: AppManagerForm,
    previous$: ManagedForm,
    parameters$: object,
    options$: RuntimeFormReinitializeOptions,
    currentIntent$: () => boolean = () => true,
): Promise<ManagedForm | undefined> {
    const current$ = () => currentIntent$() && gAllOpenForms.has(manager$) && gAllOpenForms.has(previous$)
    if (!current$() || manager$.long_operation_active$) return undefined
    const previousParameters$ = previous$.parameters$ as Sys_ui_form_parameters
    const selected$ = parameters$ as Sys_ui_form_parameters
    const normalized$ = {
        ...selected$,
        parent$: previous$.parent_form_$,
        owner$: previous$.owner_form_$,
        window_opening_mode$: selected$.window_opening_mode$ ?? previousParameters$.window_opening_mode$,
        view_mode$: selected$.view_mode$ ?? previousParameters$.view_mode$,
        unique$: selected$.unique$ ?? previousParameters$.unique$,
    }
    // A main$ is a live external draft/prototype. Its defaults cannot be restored by clearing form storage.
    if (previous$.modified$ && previousParameters$.main$ && selected$.main$ === previousParameters$.main$)
        throw new Error("Reinitializing an edited main$ requires a fresh explicitly selected draft.")
    const closing$ = new Set<ManagedForm>()
    const collect$ = (owner$: ManagedForm) => {
        closing$.add(owner$)
        for (const child$ of gAllOpenForms as Set<ManagedForm>) {
            if (!closing$.has(child$) && (child$.parent_form_$ === owner$ || child$.owner_form_$ === owner$ ||
                child$.parameters$?.close_on_owner_close$ === owner$)) collect$(child$)
        }
    }
    collect$(previous$)
    const pending$ = () => [...closing$].some(form$ => form$.fill_check_state_$.accept_request$ ||
        form$.layout_states_$.close_request$ || form$.row_state_$.navigating_object$)
    const stableSubtree$ = () => {
        const count$ = closing$.size
        collect$(previous$)
        return count$ === closing$.size && !pending$()
    }
    if (pending$()) return undefined
    if (options$.ask_save$ === false) {
        for (const form$ of [...closing$].reverse()) if (!form$.before_close_$()) return undefined
        if (!current$() || manager$.long_operation_active$ || !stableSubtree$()) return undefined
        // Commit removal now: React effect cleanups finish before a fresh initializer can run.
        flushSync(() => { previous$.close$(undefined, {skip_before_close$: true}); manager$.doRender_$() })
    } else {
        // Every affected child gets its own existing close/dirty policy, deepest first.
        for (const form$ of [...closing$].reverse()) {
            if (!current$() || manager$.long_operation_active$ || !stableSubtree$()) return undefined
            if (gAllOpenForms.has(form$) && !await form$.request_close_$()) return undefined
        }
        flushSync(() => manager$.doRender_$())
    }
    if (!currentIntent$() || gAllOpenForms.has(previous$) || !gAllOpenForms.has(manager$) ||
        previous$.owner_form_$ && !gAllOpenForms.has(previous$.owner_form_$)) return undefined
    let opened$: ManagedForm | undefined
    flushSync(() => {
        opened$ = openForm(manager$, previous$.form_class_$, normalized$, false, true)
        manager$.doRender_$()
    })
    if (!opened$) return undefined
    if (!await opened$.when_initialized_$()) return undefined
    const activated$ = isNonBlockingForm(opened$) ? opened$.layout_states_$.active$ : opened$.layout_states_$.visible$
    return currentIntent$() && gAllOpenForms.has(opened$) && activated$ && opened$.layout_states_$.element$ ? opened$ : undefined
}

function ensureActiveForms(manager: AppManagerForm) {
    const forms = managedForms(manager)
    if (!forms.some(form => form.layout_states_$.workspace_active$)) {
        const workspaceForms = forms.filter(form => form.layout_states_$.view_mode$ === ui_enum_form_view_mode.workspace$)
        const fallback = workspaceForms.find(form => isRootForm(manager, form)) ?? workspaceForms.at(-1)
        if (fallback) {
            fallback.layout_states_$.workspace_active$ = true
            syncWorkspaceForm$(manager, fallback)
        }
    }
    if (!forms.some(form => form.layout_states_$.active$ && isNonBlockingForm(form))) {
        const activeWorkspace = forms.find(form => form.layout_states_$.workspace_active$ && isNonBlockingForm(form))
        const fallback = activeWorkspace ?? forms.find(form => isRootForm(manager, form)) ?? forms.findLast(isNonBlockingForm)
        if (fallback) fallback.layout_states_$.active$ = true
    }
    const activeForm$ = forms.find(form => form.layout_states_$.active$ && isNonBlockingForm(form))
    const activePage$ = activeForm$ && manager.items$[`OpenForm${activeForm$.open_id_$}$`] as UiFormItemComponent<sys_ui_f_group_page> | undefined
    const formTabs$ = manager.items$.FormTabs_$ as UiFormItemComponent<sys_ui_f_group_pages> | undefined
    if (activePage$ && formTabs$) formTabs$.current_page$ = activePage$ as unknown as sys_ui_f_group_page
}

function registeredUiFocusTarget$(form$: ManagedForm, element$: HTMLElement) {
    type Item$ = {elementRef$?: {current: HTMLElement | null}, child_items_$?: readonly Item$[]}
    const visit$ = (item$: Item$): Item$ | undefined => {
        if (item$.elementRef$?.current === element$) return item$
        for (const child$ of item$.child_items_$ ?? []) {
            const found$ = visit$(child$)
            if (found$) return found$
        }
    }
    for (const item$ of Object.values(form$.items$) as Item$[]) {
        const found$ = visit$(item$)
        if (found$) return found$
    }
}

function nativeUiInteraction$(target$: EventTarget | null) {
    const source$ = target$ instanceof Element ? target$ : target$ instanceof Node ? target$.parentElement : undefined
    if (!source$) return undefined
    let element$: Element | null = source$
    while (element$ && !(element$ instanceof HTMLElement)) element$ = element$.parentElement
    if (!element$) return undefined
    const registration$ = nativeUiTarget$(source$)
    const form$ = registration$?.target$.form$ ?? formByElement$(element$) ??
        Array.from(gAllOpenForms as Set<ManagedForm>).findLast(value$ => value$.layout_states_$.visible$ && !value$.layout_states_$.blocked$)
    const focus_item$ = form$ && registeredUiFocusTarget$(form$, element$)
    // A focusable field owns its gesture even inside a registered row. Command
    // SVG/path descendants still share their nearest registered occurrence.
    return {source$, element$, registration$, form$, focus_item$,
        pointer_target$: focus_item$ ? element$ : registration$?.element$ ?? element$}
}

function allowActiveItemDeactivation$(target$: EventTarget | null, interaction$ = nativeUiInteraction$(target$)) {
    if (!interaction$?.form$) return true
    const {source$, element$, registration$, form$} = interaction$
    const state$ = uiIntentState$(form$)
    if (state$.native_owner$?.contains(element$)) return true
    return prepareUiIntent$(form$, () => source$.isConnected && element$.isConnected && (!registration$ || registration$.target$.current_$()), element$, undefined, registration$?.target$.close_form$)
}

function blockGuardedEvent$(event$: Event) {
    event$.preventDefault()
    event$.stopImmediatePropagation()
}

function completeGuardedInteraction$(
    target$: EventTarget | null,
    result$: Promise<boolean>,
    click$: boolean,
    gesture$?: Pick<MouseEvent, "button" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">,
    interaction$ = nativeUiInteraction$(target$),
) {
    if (!interaction$) return
    const {source$, element$, registration$, form$, focus_item$} = interaction$
    if (!form$) return
    const state$ = uiIntentState$(form$), intent$ = state$.pending$
    const active$ = form$.layout_states_$.active_item$, restore$ = active$?.elementRef$?.current
    // focusin has already moved native focus. Restore the original registered editor
    // while admission is pending; ownership prevents this restoration creating another intent.
    if (!click$ && restore$?.isConnected && !form$.lifetime_signal_$.aborted && !form$.layout_states_$.blocked$)
        withNativeUiOwnership$(form$, restore$, () => restore$.focus({preventScroll: true}))
    void result$.then(async allowed$ => {
        if (!allowed$ || state$.pending$ !== intent$ || !source$.isConnected || !element$.isConnected || form$.lifetime_signal_$.aborted ||
            form$.layout_states_$.blocked$ || form$.render_state_$.failed$) return
        if (click$ && registration$ && (!focus_item$ || registration$.element$ === element$)) {
            if (!registration$?.target$.current_$()) return
            await withNativeUiOwnership$(form$, registration$.element$, () => {
                registration$.element$.focus({preventScroll: true})
                return registration$.target$.activate_$(form$.lifetime_signal_$, gesture$)
            })
        } else {
            // Focus continuation is restricted to the exact registered form-item ref.
            const registered$ = focus_item$ && registeredUiFocusTarget$(form$, element$) === focus_item$
            if (registered$ || !focus_item$ && registration$?.target$.current_$()) withNativeUiOwnership$(form$, element$, () => element$.focus({preventScroll: true}))
        }
    }).catch(error$ => console.log("Registered UI action failed", error$))
}

function guardPointerDown(event: PointerEvent) {
    // A fresh physical gesture supersedes any earlier pending pointer occurrence,
    // including one belonging to another form/manager. No elapsed-time heuristic.
    for (const form$ of gAllOpenForms as Set<ManagedForm>) delete uiIntentState$(form$).pointer$
    if (interfaceLongOperationActive$()) return blockGuardedEvent$(event)
    const interaction$ = nativeUiInteraction$(event.target), form$ = interaction$?.form$
    const result$ = allowActiveItemDeactivation$(event.target, interaction$)
    if (result$ === true) return
    blockGuardedEvent$(event)
    if (!form$ || !interaction$ || event.button !== 0) return
    const state$ = uiIntentState$(form$), intent$ = state$.pending$
    state$.pointer$ = {
        pointer_id$: event.pointerId,
        target$: interaction$.pointer_target$,
        released$: false, cancelled$: false,
        finish_$: click$ => {
            if (result$ instanceof Promise && state$.pending$ === intent$)
                completeGuardedInteraction$(event.target, result$, true, {button: click$.button, ctrlKey: click$.ctrlKey, altKey: click$.altKey, shiftKey: click$.shiftKey, metaKey: click$.metaKey}, interaction$)
        },
    }
}

function guardPointerUp(event: PointerEvent) {
    const interaction$ = nativeUiInteraction$(event.target)
    for (const form$ of gAllOpenForms as Set<ManagedForm>) {
        const pointer$ = uiIntentState$(form$).pointer$
        if (!pointer$ || pointer$.pointer_id$ !== event.pointerId || event.button !== 0) continue
        pointer$.released$ = true
        pointer$.cancelled$ ||= pointer$.target$ !== interaction$?.pointer_target$ || interfaceLongOperationActive$()
    }
}

function guardPointerCancel(event: PointerEvent) {
    for (const form$ of gAllOpenForms as Set<ManagedForm>) {
        const pointer$ = uiIntentState$(form$).pointer$
        if (pointer$?.pointer_id$ === event.pointerId) pointer$.cancelled$ = true
    }
}

function guardClick(event: MouseEvent) {
    if (interfaceLongOperationActive$()) return blockGuardedEvent$(event)
    const interaction$ = nativeUiInteraction$(event.target), form$ = interaction$?.form$
    const state$ = form$ ? uiIntentState$(form$) : undefined
    if (state$?.native_owner$ && event.target instanceof Node && state$.native_owner$.contains(event.target)) return
    const pointerState$ = Array.from(gAllOpenForms as Set<ManagedForm>, uiIntentState$).find(candidate$ =>
        candidate$.pointer$ && ("pointerId" in event ? event.pointerId === candidate$.pointer$.pointer_id$ : event.detail !== 0))
    const pointer$ = pointerState$?.pointer$
    if (pointer$) {
        delete pointerState$!.pointer$
        blockGuardedEvent$(event)
        if (pointer$.released$ && !pointer$.cancelled$ && pointer$.target$ === interaction$?.pointer_target$) pointer$.finish_$(event)
        return
    }
    const result$ = allowActiveItemDeactivation$(event.target, interaction$)
    if (result$ === true) return
    blockGuardedEvent$(event)
    if (result$ instanceof Promise && event.button === 0) completeGuardedInteraction$(event.target, result$, true, {button: event.button, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey}, interaction$)
}

function guardKeyDown(event: KeyboardEvent) {
    for (const form$ of gAllOpenForms as Set<ManagedForm>) delete uiIntentState$(form$).pointer$
    if (interfaceLongOperationActive$()) return blockGuardedEvent$(event)
    // Native button activation may need replay after async validation. Other shortcuts
    // enter through their command's own intent after the focused editor has handled the event.
    if ((event.key !== "Enter" && event.key !== " ") || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.target instanceof HTMLInputElement && !["button", "submit", "reset", "checkbox", "radio"].includes(event.target.type) ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLElement && event.target.isContentEditable) return
    const interaction$ = nativeUiInteraction$(event.target)
    if (!interaction$) return
    const result$ = allowActiveItemDeactivation$(event.target, interaction$)
    if (result$ === true) return
    blockGuardedEvent$(event)
    if (result$ instanceof Promise && (event.key === "Enter" || event.key === " ") && !event.repeat)
        completeGuardedInteraction$(event.target, result$, true, {button: 0, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey}, interaction$)
}

function guardFocusIn(event: FocusEvent) {
    const interaction$ = nativeUiInteraction$(event.target)
    if (!interaction$) return
    const result$ = allowActiveItemDeactivation$(event.target, interaction$)
    if (result$ !== true) {
        blockGuardedEvent$(event)
        completeGuardedInteraction$(event.target, Promise.resolve(result$), false, undefined, interaction$)
        return
    }
    const form$ = formByElement$(interaction$.element$)
    if (!form$) {
        for (const candidateForm$ of gAllOpenForms as Set<ManagedForm>) clearFormActiveItem$(candidateForm$)
        return
    }
    const retainedForms$ = retainedFormChain$(form$)
    for (const candidateForm$ of gAllOpenForms as Set<ManagedForm>) {
        if (retainedForms$.has(candidateForm$)) continue
        clearFormActiveItem$(candidateForm$)
    }
}

/** Shared document boundary; a standalone development fixture can install the
 * same handlers and remove them when its own browser document is disposed. */
export function installUiIntentGuards$() {
    document.addEventListener("pointerdown", guardPointerDown, true)
    document.addEventListener("pointerup", guardPointerUp, true)
    document.addEventListener("pointercancel", guardPointerCancel, true)
    document.addEventListener("click", guardClick, true)
    document.addEventListener("keydown", guardKeyDown, true)
    document.addEventListener("focusin", guardFocusIn, true)
    document.addEventListener("keydown", handleFormShortcut$)
    return () => {
        document.removeEventListener("pointerdown", guardPointerDown, true)
        document.removeEventListener("pointerup", guardPointerUp, true)
        document.removeEventListener("pointercancel", guardPointerCancel, true)
        document.removeEventListener("click", guardClick, true)
        document.removeEventListener("keydown", guardKeyDown, true)
        document.removeEventListener("focusin", guardFocusIn, true)
        document.removeEventListener("keydown", handleFormShortcut$)
    }
}

function handleFormShortcut$(event$: KeyboardEvent) {
    if (event$.defaultPrevented || !(event$.target instanceof HTMLElement)) return
    const owner$ = formByElement$(event$.target) ?? Array.from(gAllOpenForms as Set<ManagedForm>).findLast(candidate$ =>
        candidate$.layout_states_$.visible$ && !candidate$.layout_states_$.blocked$ && candidate$.layout_states_$.active$)
    if (!owner$ || owner$.layout_states_$.blocked$) return
    const manager$ = (owner$.layout_states_$.manager$ ?? owner$) as AppManagerForm
    const managed$ = () => managedForms(manager$)
    const form$ = owner$ === manager$ ? managed$().findLast(candidate$ => candidate$.layout_states_$.visible$ &&
        !candidate$.layout_states_$.blocked$ && (candidate$.layout_states_$.active$ || candidate$.layout_states_$.workspace_active$)) ?? owner$ : owner$
    const wholeLock$ = () => managed$().findLast(candidate$ => candidate$.layout_states_$.visible$ &&
        candidate$.parameters$.window_opening_mode$ === ui_enum_form_window_open_lock_mode.lock_whole_interface$)
    const scopeCurrent$ = () => {
        const modal$ = wholeLock$()
        if (!modal$) return true
        for (let current$: ManagedForm | undefined = form$; current$; current$ = current$.owner_form_$)
            if (current$ === modal$) return true
        return false
    }
    if (!scopeCurrent$()) return
    dispatchFormShortcut$(event$, form$, () => {
        const unlocked$ = () => !wholeLock$()
        if (!unlocked$()) return false
        const app$ = manager$ as FForm<AppManager>
        if (matchesShortcut$(event$, {ctrl$: true, key$: "F11"}) && app$.copy_system_link_$) {
            void runUiIntent$(form$, unlocked$, async () => {await withObjectCommandErrors$(form$, app$.copy_system_link_$!); return true})
            return true
        }
        const step$ = matchesShortcut$(event$, {alt$: true, key$: "PageDown"}) ? 1 :
            matchesShortcut$(event$, {alt$: true, key$: "PageUp"}) ? -1 : 0
        if (!step$) {
            const service$ = serviceShortcut$(app$, event$)
            if (!service$) return false
            void runUiIntent$(form$, unlocked$, async () => {await service$(); return true})
            return true
        }
        const pages$ = (manager$.items$.FormTabs_$ as FormTabsItem | undefined)?.child_items_$.filter(page$ => page$.visible$ !== false) ?? []
        const index$ = pages$.findIndex(page$ => page$.name$ === `OpenForm${form$.open_id_$}$`)
        const next$ = index$ >= 0 && pages$[index$ + step$]
        const nextForm$ = next$ && managed$().find(candidate$ => next$.name$ === `OpenForm${candidate$.open_id_$}$`)
        if (!nextForm$ || nextForm$.layout_states_$.blocked$) return false
        void runUiIntent$(form$, () => unlocked$() && gAllOpenForms.has(nextForm$) && !nextForm$.layout_states_$.blocked$, () => {
            manager$.activate_form$(nextForm$)
            return true
        })
        return true
    }, scopeCurrent$)
}

function beforeBrowserExit$(event$: BeforeUnloadEvent) {
    const preventExit$ = () => {
        event$.preventDefault()
        event$.returnValue = ""
        setTimeout(() => {
            const modifiedForm$ = Array.from(gAllOpenForms as Set<ManagedForm>)
                .find(form$ => form$.layout_states_$?.manager$ !== form$ && form$.modified$)
            const manager$ = modifiedForm$?.layout_states_$?.manager$ as AppManagerForm | undefined
            if (!modifiedForm$ || !manager$ || !gAllOpenForms.has(modifiedForm$) || !gAllOpenForms.has(manager$)) return
            let activationForm$ = modifiedForm$
            const visited$ = new Set<ManagedForm>()
            while (activationForm$.owner_form_$ && activationForm$.owner_form_$ !== manager$ && !visited$.has(activationForm$)) {
                visited$.add(activationForm$)
                activationForm$ = activationForm$.owner_form_$ as ManagedForm
            }
            manager$.activate_form$(activationForm$)
        })
    }
    for (const form$ of gAllOpenForms as Set<ManagedForm>) {
        if (form$.layout_states_$?.manager$ === form$) continue
        const deactivated$ = form$.layout_states_$?.active_item$?.try_deactivate_$?.()
        if (deactivated$ === false || deactivated$ instanceof Promise) {
            return preventExit$()
        }
        if (form$.before_close_$(true)) continue
        return preventExit$()
    }
}

export type DbaAppManagerParameters = Sys_ui_form_parameters & {
    application_context$: ApplicationContext$
    root_form$: Md_form
    root_parameters$: dba_root_layout["parameters$"]
}

export class dba_app_manager extends md_form {
    declare parameters$: DbaAppManagerParameters
    declare theme_toggle$: boolean
    declare dev_navigation_toggle$: boolean
    declare long_operations_count$: number
    declare long_operation_active$: boolean
    static get standard_forms_$(): StandardForms {
        return app_manager.standard_forms_$
    }
    static Launcher$ =()=> formJSX(dba_app_manager)
    activate_form$(form: ManagedForm) {
        activateForm(this as unknown as AppManagerForm, form)
    }

    open_form$(md: Md_form, parameters: object) {
        return openForm(this as unknown as AppManagerForm, md, parameters).close_promise_$
    }

    run_long_operation_$<Result$>(operation$: () => Promise<Result$>) {
        return runLongOperation$(this, operation$)
    }

    forms_removed$(closing: ReadonlySet<ManagedForm>) {
        const manager = this as unknown as AppManagerForm
        detachForms(manager, closing)
        ensureActiveForms(manager)
        restoreOwnerFocus$(closing)
        invalidateUI()
    }

    static render_form_$(form: FForm<DbaAppManager>) {
        const {init$: initResponse$, authenticate_$: openAuth} = form.parameters$.application_context$
        // The application manager is a process-lifetime root and is never unmounted.
        // These document/window listeners intentionally live for the same lifetime and need no cleanup.
        installUiIntentGuards$()
        window.addEventListener("beforeunload", beforeBrowserExit$)
        const {Form$, createItems_$, createMaterializedItems_$} = form
        const {Header$, HeaderActions$} = createMaterializedItems_$(sys_ui_f_group_usual)
        const {FormTabs_$} = createMaterializedItems_$(sys_ui_f_group_pages)
        const {ThemeToggle_$, DevNavigationToggle_$} = createMaterializedItems_$(sys_ui_f_field_check_box)
        const {AuthButton_$} = createMaterializedItems_$(sys_ui_f_button)
        const {AuthContext_$} = createItems_$(DevelopmentAccountBoundary$)
        const {RequestedUserIndicator_$} = createMaterializedItems_$(Decoration)
        const {ManagedFormsArea_$} = createItems_$(ManagedFormsArea)
        const {LongOperationBoundary$: LongOperationBoundaryItem$} = createItems_$(LongOperationBoundary$)
        const authEmail$ = typeof initResponse$.email === "string" && initResponse$.email ? initResponse$.email : ""
        const authName$ = typeof initResponse$.name === "string" && initResponse$.name ? initResponse$.name : ""
        const anonymousUser$ = authEmail$ === "<undefined>" && authName$ === "<undefined>"
        const authTitle$ = anonymousUser$ ? "Log in" : authName$ || authEmail$ || "Unauthorized"
        const authTooltip$ = authName$ && authEmail$ && authName$ !== authEmail$ ? `${authName$}\n${authEmail$}` : authTitle$
        const authPictureUrl$ = typeof initResponse$.picture === "string" && initResponse$.picture ? initResponse$.picture : undefined
        const realEmail$ = typeof initResponse$.real_email === "string" && initResponse$.real_email ? initResponse$.real_email : ""
        const realName$ = typeof initResponse$.real_name === "string" && initResponse$.real_name ? initResponse$.real_name : ""
        const userSubstitutionConfirmed$ = initResponse$.impersonated === true
        const requestedUserTooltip$ = `Requested user: ${authName$ && authName$ !== authEmail$ ? `${authName$} (${authEmail$})` : authEmail$}\nReal user: ${realName$ && realName$ !== realEmail$ ? `${realName$} (${realEmail$})` : realEmail$}`
        const authCommand$ = sys_ui_form_command.adjust_value$({
            title$: authTitle$,
            tooltip$: authTooltip$,
            picture$: sys_ui_picture.adjust_value$({icon$: anonymousUser$ ? loginIcon : avatarPicture$(authName$, authEmail$, authPictureUrl$) ?? accountCircle}),
            representation$: anonymousUser$ ? ui_enum_button_representation.picture_and_text$ : ui_enum_button_representation.picture$,
            action$: openAuth,
        })
        form.layout_states_$.manager$ = form
        FormTabs_$.pages_mode$ = sys_ui_pages_mode.only_tabs$
        FormTabs_$.show_titles$ = true
        FormTabs_$.class_name$ = styles.managerFormTabs
        FormTabs_$.onTabActivated$ = (event$: Parameters<Sys_ui_f_group_pages_on_tab_activated_event>[0]) => {
            const target$ = managedForms(form).find(candidate$ => event$.activePage$.name$ === `OpenForm${candidate$.open_id_$}$`)
            if (target$) form.activate_form$(target$)
        }
        FormTabs_$.on_close_page$ = (event$: Parameters<Sys_ui_f_group_pages_on_close_page_event>[0]) => {
            event$.cancel$ = true
            const forms$ = managedForms(form)
            const closing$ = forms$.find(candidate$ => event$.page$.name$ === `OpenForm${candidate$.open_id_$}$`)
            const next$ = forms$.find(candidate$ => event$.next_page$?.name$ === `OpenForm${candidate$.open_id_$}$`)
            if (closing$) void closing$.request_close_$(undefined, {confirm_choice_draft$: true}).then(closed$ => {
                if (closed$ && next$) form.activate_form$(next$)
            })
        }
        const configuration$ = form.parameters$.root_parameters$.configuration
        const title = `Config: ${configuration$.description$}: ${form.parameters$.root_form$.description$ || form.parameters$.root_form$.name$}`
        document.title = __IS_DEV__ ? `${import.meta.env.TYPESER_ENVIRONMENT}:${title}` : title
        openForm(form, form.parameters$.root_form$, {
            ...form.parameters$.root_parameters$,
            title$: title,
            owner$: form,
            close_on_owner_close$: form,
            view_mode$: ui_enum_form_view_mode.workspace$,
        })

        return <Form$ class_name$={styles.dbaAppManagerForm}>
            <LongOperationBoundaryItem$ active$={form.path_$.long_operation_active$}>
                <Header$ class_name$={styles.managerHeader}>
                    <HeaderActions$ class_name$={styles.managerHeaderActions}>
                        {__IS_DEV__ && <DevNavigationToggle_$ data_path$={form.path_$.dev_navigation_toggle$} class_name$={styles.devNavigationToggle} html_id$="devnavigationtoggle" title$="Source hints"/>}
                        <ThemeToggle_$ data_path$={form.path_$.theme_toggle$} class_name$={styles.themeToggle} html_id$="themetoggle" title$="Theme"/>
                        <RequestedUserIndicator_$ visible$={userSubstitutionConfirmed$} title$={`⇄ ${authEmail$}`} tooltip$={requestedUserTooltip$} class_name$={styles.requestedUserIndicator}/>
                        <AuthContext_$ manager$={form}><AuthButton_$ command$={authCommand$}
                            class_name$={`${styles.authButton}${anonymousUser$ ? ` ${styles.authButtonText}` : ""}`}/></AuthContext_$>
                    </HeaderActions$>
                </Header$>
                <FormTabs_$ />
                <ManagedFormsArea_$ manager$={form} className={styles.managerContent}/>
            </LongOperationBoundaryItem$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Application Manager"} as const satisfies SpecStatic<DbaAppManager>),
        instanceFields$: () => ({
            theme_toggle$: {role: attr_scalar, type: sys_bool, code$: 0},
            dev_navigation_toggle$: {role: attr_scalar, type: sys_bool, code$: 0},
            long_operations_count$: {role: attr_scalar, type: sys_integer, code$: 0},
            long_operation_active$: {role: attr_scalar, type: sys_bool, code$: 0},
        } as const satisfies SpecFields<DbaAppManager>),
    } as const satisfies MdModelClassSpec<DbaAppManager>)
}

/** The manager inserts its single forms host between the supplied frame slots. */
export type AppManagerShell = {
    Frame$: ComponentType<{children?: ReactNode}>
    before_host$?: ReactNode
    after_host$?: ReactNode
    host_class_name$?: string
}

export type AppManagerShellContext = {
    manager$: FForm<typeof app_manager>
    route_for_$: (class$: Md_root) => string
    navigate_$: (route$: string) => Promise<boolean>
    auth_command$: sys_ui_form_command
    effective_user$: string
    user_substitution_confirmed$: boolean
    user_tooltip$: string
    /** Call once in the factory to place the standard menu in a custom header or frame. */
    take_system_menu_$: () => ReactNode
}

export type AppManagerParameters = Sys_ui_form_parameters & {
    application_context$: ApplicationContext$
    classes$: readonly [Md_root, ...Md_root[]]
    on_web_socket$?: (event$: WebSocketMessage$) => void | Promise<void>
    show_unavailable_commands$?: boolean
    system_menu$?: boolean | AppManagerSystemMenuOptions
    show_form_tabs$?: boolean
    replace_primary_page$?: boolean
    /** Present standalone persistent object editor (main$) across the viewport, preserving its normal lifecycle. */
    object_forms_fullscreen$?: boolean
    /** Initial same-origin application route; subsequent navigation uses the ordinary router. */
    initial_route$?: string
    header_content$?: ComponentType<AppManagerHeaderContentProps>
    header_factory$?: (context$: AppManagerShellContext) => ComponentType<AppManagerHeaderContentProps>
    expand_header_on_home$?: boolean
    navigation_class_name$?: string
    /** Application settings to retain on same-tab menu clicks. Menu hrefs stay independent of the current form. */
    navigation_query_keys$?: readonly string[]
    /** Application-owned URL boundary; return typed custom opening parameters only. */
    route_parameters_$?: (class$: Md_form, url$: URL) => Sys_ui_form_parameters
    /** @deprecated Compact navigation closes when a menu link opens a form. */
    preserve_navigation_on_select$?: boolean
    /** Opt-in: show top-level sections initially; the selected route reveals its ancestors. */
    compact_navigation$?: boolean
    /** The standard navigation panel searches menu captions by default. Set false to hide the search field. */
    navigation_search$?: boolean
    shell_factory$?: (context$: AppManagerShellContext) => AppManagerShell
}

export type AppManagerLaunchOptions = Pick<AppManagerParameters,
    "show_unavailable_commands$" | "system_menu$" | "show_form_tabs$" | "replace_primary_page$" | "object_forms_fullscreen$" | "initial_route$" | "header_content$" | "header_factory$" | "expand_header_on_home$" | "navigation_class_name$" | "navigation_query_keys$" | "navigation_search$" | "shell_factory$">

export class app_manager extends md_form {
    static standard_forms_$ = {} as StandardForms
    declare parameters$: AppManagerParameters
    declare site_home_form_$?: Md_form
    declare nav_tree$: RuntimeAttrTree<app_manager$nav_tree>
    declare nav_tree_current_row$: Row<app_manager$nav_tree> | undefined
    declare copy_system_link_$?: () => Promise<void>
    declare nav_tree_open$: boolean | null
    declare nav_tree_visible$: boolean
    declare toggle_navigation_$: () => void
    declare open_navigation_if_docked_$: () => void
    declare header_expanded$: boolean
    declare header_active_form$: ManagedForm | undefined
    declare theme_toggle$: boolean
    declare dev_navigation_toggle$: boolean
    declare long_operations_count$: number
    declare long_operation_active$: boolean
    declare web_socket_connected$: boolean
    declare navigate_$?: (route$: string) => Promise<boolean>
    declare route_for_$?: (class$: Md_root) => string
    declare sync_header_for_form_$?: (form$: ManagedForm) => void
    declare transition_primary_form_$?: (
        md$: Md_form,
        parameters$: object,
        options$?: PrimaryFormTransitionOptions,
    ) => Promise<ManagedForm | undefined>
    static Launcher$ = (options$: AppManagerLaunchOptions = {}) => {
        initRootMetadata()
        const Form$ = formJSX(app_manager)
        return (props$: AppManagerParameters) => <Form$ {...props$} {...options$}/>
    }
    activate_form$(form: ManagedForm) {
        activateForm(this as unknown as AppManagerForm, form)
    }

    open_form$(md: Md_form, parameters: object) {
        const manager$ = this as unknown as FForm<AppManager>
        const suppliedParameters$ = parameters as Sys_ui_form_parameters
        const owner$ = suppliedParameters$.owner$
        const parent$ = suppliedParameters$.parent$ ?? manager$
        const primaryPage$ = manager$.parameters$.replace_primary_page$ === true &&
            owner$ === manager$ && parent$ === manager$ &&
            resolveFormViewMode(suppliedParameters$) === ui_enum_form_view_mode.workspace$ &&
            !isBlockingMode$(suppliedParameters$.window_opening_mode$)
        if (primaryPage$ && manager$.transition_primary_form_$) {
            return manager$.transition_primary_form_$(md, parameters, {push_history$: true})
                .then(form$ => form$?.close_promise_$)
        }
        return openForm(manager$, md, parameters).close_promise_$
    }

    run_long_operation_$<Result$>(operation$: () => Promise<Result$>) {
        return runLongOperation$(this, operation$)
    }

    forms_removed$(closing: ReadonlySet<ManagedForm>) {
        const manager = this as unknown as AppManagerForm
        detachForms(manager, closing)
        ensureActiveForms(manager)
        restoreOwnerFocus$(closing)
        invalidateUI()
    }

    static render_form_$(form: FForm<AppManager>) {
        const {init$: initResponse$, authenticate_$: openAuth} = form.parameters$.application_context$
        if (form.parameters$.header_factory$ && (form.parameters$.header_content$ || form.parameters$.shell_factory$)) {
            throw new Error("Application header factory requires the default shell and no header content component")
        }
        // The application manager is a process-lifetime root and is never unmounted.
        // These document/window listeners intentionally live for the same lifetime and need no cleanup.
        installUiIntentGuards$()
        window.addEventListener("beforeunload", beforeBrowserExit$)
        const {Form$, createItems_$, createMaterializedItems_$} = form
        const {FormTabs_$} = createMaterializedItems_$(sys_ui_f_group_pages)
        const {ManagedFormsArea_$} = createItems_$(ManagedFormsArea)
        const {LongOperationBoundary$: LongOperationBoundaryItem$} = createItems_$(LongOperationBoundary$)
        const compactNavigationMedia$ = window.matchMedia("(max-width: 48rem)")
        // Only a manual docked toggle overrides the per-form default. The compact overlay is independent.
        form.nav_tree_open$ = null
        const syncDockedNavigation$ = (defaultOpen$: boolean) => {
            if (!compactNavigationMedia$.matches) form.nav_tree_visible$ = form.nav_tree_open$ ?? defaultOpen$
        }
        form.toggle_navigation_$ = () => {
            const open$ = !form.nav_tree_visible$
            if (!compactNavigationMedia$.matches) form.nav_tree_open$ = open$
            form.nav_tree_visible$ = open$
        }
        form.open_navigation_if_docked_$ = () => syncDockedNavigation$(true)
        const onNavigationModeChange$ = () => {
            if (compactNavigationMedia$.matches) form.nav_tree_visible$ = false
            else syncDockedNavigation$(!!form.header_active_form$ && !isRootForm(form, form.header_active_form$))
        }
        compactNavigationMedia$.addEventListener("change", onNavigationModeChange$)
        form.on_dispose_$(() => compactNavigationMedia$.removeEventListener("change", onNavigationModeChange$))
        const authEmail$ = typeof initResponse$.email === "string" && initResponse$.email ? initResponse$.email : ""
        const authName$ = typeof initResponse$.name === "string" && initResponse$.name ? initResponse$.name : ""
        const anonymousUser$ = authEmail$ === "<undefined>" && authName$ === "<undefined>"
        const authTitle$ = anonymousUser$ ? "Log in" : authName$ || authEmail$ || "Unauthorized"
        const authTooltip$ = authName$ && authEmail$ && authName$ !== authEmail$ ? `${authName$}\n${authEmail$}` : authTitle$
        const authPictureUrl$ = typeof initResponse$.picture === "string" && initResponse$.picture ? initResponse$.picture : undefined
        const requestedUser$ = initResponse$.requested_user$
        const initialRoute$ = form.parameters$.initial_route$ === undefined
            ? window.location.href : withFormNavigationContext$(form.parameters$.initial_route$)
        if (new URL(initialRoute$, window.location.href).origin !== window.location.origin ||
            requestedUserFromUrl$(initialRoute$) !== requestedUser$) {
            throw new Error("Initial application route must preserve the origin and requested user")
        }
        const realEmail$ = typeof initResponse$.real_email === "string" && initResponse$.real_email ? initResponse$.real_email : ""
        const realName$ = typeof initResponse$.real_name === "string" && initResponse$.real_name ? initResponse$.real_name : ""
        const userSubstitutionConfirmed$ = initResponse$.impersonated === true
        const requestedUserTooltip$ = `Requested user: ${authName$ && authName$ !== authEmail$ ? `${authName$} (${authEmail$})` : authEmail$}\nReal user: ${realName$ && realName$ !== realEmail$ ? `${realName$} (${realEmail$})` : realEmail$}`
        const authCommand$ = sys_ui_form_command.adjust_value$({
            title$: authTitle$,
            tooltip$: authTooltip$,
            picture$: sys_ui_picture.adjust_value$({icon$: anonymousUser$ ? loginIcon : avatarPicture$(authName$, authEmail$, authPictureUrl$) ?? accountCircle}),
            representation$: anonymousUser$ ? ui_enum_button_representation.picture_and_text$ : ui_enum_button_representation.picture$,
            action$: openAuth,
        })
        form.layout_states_$.manager$ = form
        FormTabs_$.pages_mode$ = sys_ui_pages_mode.only_tabs$
        FormTabs_$.show_titles$ = form.parameters$.show_form_tabs$ ?? true
        FormTabs_$.class_name$ = styles.managerFormTabs
        FormTabs_$.onTabActivated$ = (event$: Parameters<Sys_ui_f_group_pages_on_tab_activated_event>[0]) => {
            const target$ = managedForms(form).find(candidate$ => event$.activePage$.name$ === `OpenForm${candidate$.open_id_$}$`)
            if (target$) form.activate_form$(target$)
        }
        FormTabs_$.on_close_page$ = (event$: Parameters<Sys_ui_f_group_pages_on_close_page_event>[0]) => {
            event$.cancel$ = true
            const forms$ = managedForms(form)
            const closing$ = forms$.find(candidate$ => event$.page$.name$ === `OpenForm${candidate$.open_id_$}$`)
            const next$ = forms$.find(candidate$ => event$.next_page$?.name$ === `OpenForm${candidate$.open_id_$}$`)
            if (!closing$) return
            void requestCloseTab$(form, closing$, next$)
        }
        const [configuration$, ...injectedChildren$] = form.parameters$.classes$
        if (!configuration$) throw new Error(`Application configuration is unavailable`)
        if (configuration$.spec_$.children$ !== 1) initSiteMetadata$(configuration$, injectedChildren$)
        const homeForm$ = siteHomeForm$(configuration$)
        form.site_home_form_$ = homeForm$
        if (configuration$.prototype instanceof md_metadata) {
            const root$ = configuration$ as typeof md_metadata
            root$.initialize_configuration_version_$(initResponse$.configuration_version, form.parameters$.application_context$.request_$)
            root$.subscribe_configuration_updated_dynamically_$(event$ => root$.on_configuration_updated_dynamically$?.(event$))
            connectApplicationWebSocket$(form, root$)
        }
        const homeHeaderAtTop$ = new WeakMap<ManagedForm, boolean>()
        const workspaceScrollElements$ = new WeakMap<ManagedForm, HTMLElement>()
        form.sync_header_for_form_$ = activeForm$ => {
            const homeActive$ = isRootForm(form, activeForm$)
            form.header_active_form$ = activeForm$
            syncDockedNavigation$(!homeActive$)
            document.documentElement.classList.toggle("app-manager-document-scroll", homeActive$)
            if (!homeActive$ && compactNavigationMedia$.matches && window.scrollY !== 0) window.scrollTo({top: 0, behavior: "auto"})
            form.header_expanded$ = form.parameters$.expand_header_on_home$ === true &&
                homeActive$ && (homeHeaderAtTop$.get(activeForm$) ?? true)
        }
        const syncHomeHeaderAtScroll$ = (scrolledForm$: ManagedForm, scrollTop$: number) => {
            if (form.parameters$.expand_header_on_home$ !== true) return
            const atTop$ = scrollTop$ <= 0
            homeHeaderAtTop$.set(scrolledForm$, atTop$)
            if (form.header_expanded$ !== atTop$) form.header_expanded$ = atTop$
        }
        const onWorkspaceScroll$ = (event$: ReactUIEvent<HTMLDivElement>) => {
            if (!(event$.target instanceof HTMLElement)) return
            const scrolledForm$ = formByElement$(event$.target)
            if (!scrolledForm$ || !scrolledForm$.layout_states_$.workspace_active$ || !isRootForm(form, scrolledForm$)) return
            workspaceScrollElements$.set(scrolledForm$, event$.target)
            syncHomeHeaderAtScroll$(scrolledForm$, event$.target.scrollTop)
        }
        if (form.parameters$.expand_header_on_home$ === true) document.addEventListener("scroll", () => {
            if (!compactNavigationMedia$.matches || !document.documentElement.classList.contains("app-manager-document-scroll")) return
            const activeHome$ = managedForms(form).find(candidate$ => candidate$.layout_states_$.workspace_active$ && isRootForm(form, candidate$))
            if (!activeHome$) return
            const scrollElement$ = document.scrollingElement instanceof HTMLElement ? document.scrollingElement : document.documentElement
            workspaceScrollElements$.set(activeHome$, scrollElement$)
            syncHomeHeaderAtScroll$(activeHome$, scrollElement$.scrollTop)
        }, true)
        const configurationClasses$ = Object.values(configuration$.children)
        const configuredRoutes$ = new Map<Md_root, string>()
        const namedRouteOwners$ = new Map<string, Md_root>()
        for (const class$ of configurationClasses$) {
            const routable$ = isSubtype$(class$, md_form) ||
                isSubtype$(class$, md_persistent) ||
                isSubtype$(class$, md_report) ||
                isRegisterClass$(class$)
            if (!routable$) continue
            const configured$ = materializedRoutePath$(class$)
            if (!configured$) continue
            const route$ = configured$.startsWith("/") ? configured$ : `/${configured$}`
            if (!/^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(route$) || /^\/\d+$/.test(route$)) {
                throw new Error(`Invalid static route path for ${class$.name}: ${configured$}`)
            }
            configuredRoutes$.set(class$, route$)
            if (!namedRouteOwners$.has(route$)) namedRouteOwners$.set(route$, class$)
        }
        const routeForClass$ = (class$: Md_root) => {
            const configured$ = configuredRoutes$.get(class$)
            return configured$ && namedRouteOwners$.get(configured$) === class$ ? configured$ : `/${class$.code$}`
        }
        form.route_for_$ = routeForClass$
        // The dev login token is consumed at bootstrap. Removing it from a route keeps the admitted session.
        const identity$ = () => JSON.stringify([initResponse$.configuration_schema, initResponse$.site_ref, initResponse$.real_user_ref,
            requestedUserFromUrl$()])
        const access$ = new LiveCapabilities$(initResponse$.capabilities, identity$, epoch$ =>
            fetchPost("runtime/capabilities", {epoch: epoch$}, configurationRequestContext$(configuration$)), form.parameters$.show_unavailable_commands$ === true)
        form.capabilities$ = access$
        form.on_dispose_$(connectPredefinedPresentations$(configuration$ as typeof md_metadata, access$, identity$, invalidateUI,
            error$ => console.error("Could not load predefined reference presentations", error$)))
        const schemaNotice$ = initResponse$.capabilities === undefined ? <CapabilitySchemaNotice$ access$={access$}/> : null
        const commands$ = configurationCommands$(configuration$)
        form.configuration_commands_$ = commands$
        const navigationAccess$ = () => {
            const available$ = navigationCommands$(form, commands$)
            const types$ = configurationClasses$.filter(type$ => typeAllows$(form, {type$: type$.code$}))
            const key$ = types$.map(type$ => type$.code$).join(",") + "|" + available$.map(command$ => command$.code$).join(",")
            return {key$, available$}
        }
        const initial$ = navigationAccess$()
        fillNavigation$(form, configuration$, homeForm$, routeForClass$, initial$.available$)
        let navigationKey$ = initial$.key$
        access$.subscribe$(() => {
            const {key$, available$} = navigationAccess$()
            if (key$ === navigationKey$) return
            // Keep the bound tree and its old roots until all replacement rows are ready.
            const previous$ = new Set(form.nav_tree$)
            try {
                fillNavigation$(form, configuration$, homeForm$, routeForClass$, available$)
                form.items$.NavigationTree_$.fixed_row_height$ = navigationRowHeight$(form, previous$)
            } catch (error$) {
                for (const row$ of [...form.nav_tree$]) if (!previous$.has(row$)) row$.delete()
                throw error$
            }
            for (const row$ of previous$) row$.delete()
            navigationKey$ = key$
        })
        access$.subscribe$(() => {
            for (const open$ of [form, ...managedForms(form)]) {
                open$.invalidate_form_items_$()
                void open$.refresh_object_capabilities_$()
            }
        })
        const refreshAccess$ = () => {
            if (document.hidden) return
            void access$.refresh$()
            for (const open$ of managedForms(form)) void open$.refresh_object_capabilities_$()
        }
        const timer$ = window.setInterval(refreshAccess$, 2000)
        document.addEventListener("visibilitychange", refreshAccess$)
        window.addEventListener("focus", refreshAccess$)
        window.addEventListener("popstate", refreshAccess$)
        form.on_dispose_$(() => {
            window.clearInterval(timer$)
            document.removeEventListener("visibilitychange", refreshAccess$)
            window.removeEventListener("focus", refreshAccess$)
            window.removeEventListener("popstate", refreshAccess$)
            access$.dispose$()
        })
        if (!access$.epoch$()) refreshAccess$()
        const routeClassForForm$ = (openedForm$: ManagedForm) =>
            isRootForm(form, openedForm$) ? openedForm$.form_class_$ : workspaceRouteClass$(openedForm$)
        const navigationPathForForm$ = (openedForm$: ManagedForm) => {
            const routeClass$ = routeClassForForm$(openedForm$)
            const navigationPath$: string[] = []
            const visitedSubsystems$ = new Set<md_subsystem>()
            let subsystem$ = (routeClass$ as Md_root & {sub_system$?: md_subsystem}).sub_system$
            while (!isEmptySubsystem$(subsystem$)) {
                if (visitedSubsystems$.has(subsystem$!)) throw new Error(`Cyclic subsystem hierarchy: ${subsystem$!.fullName$()}`)
                visitedSubsystems$.add(subsystem$!)
                navigationPath$.unshift(String(subsystem$))
                subsystem$ = subsystem$!.parent$
            }
            const isCatalog$ = isSubtype$(routeClass$, md_catalog)
            const isDocument$ = isSubtype$(routeClass$, md_document)
            const isRegister$ = isRegisterClass$(routeClass$)
            navigationPath$.push(isCatalog$ || isDocument$ || isRegister$ || routeClass$.prototype instanceof md_exchange_plan ? listPresentation$(routeClass$) : metadataPresentation$(routeClass$))
            return navigationPath$
        }
        const applicationTitle$ = metadataPresentation$(configuration$)
        document.title = __IS_DEV__ ? `${import.meta.env.TYPESER_ENVIRONMENT}:${applicationTitle$}` : applicationTitle$
        // Classify metadata without running application-owned opening callbacks.
        const selectRoute$ = (route$: string) => {
            const routeUrl$ = new URL(route$, window.location.href)
            const requestedRoute$ = routeUrl$.pathname.length > 1
                ? routeUrl$.pathname.replace(/\/+$/, "")
                : routeUrl$.pathname
            const codeMatch$ = /^\/(\d+)$/.exec(requestedRoute$)
            const routeClass$ = codeMatch$
                ? configurationClasses$.find(class$ => class$.code$ === Number(codeMatch$[1]))
                : namedRouteOwners$.get(requestedRoute$)
            const resolvedClass$ = routeClass$ ?? homeForm$
            return {routeUrl$, requestedRoute$, routeClass$, resolvedClass$}
        }
        const resolveRoute$ = (route$: string) => {
            const {routeUrl$, requestedRoute$, routeClass$, resolvedClass$} = selectRoute$(route$)
            const isForm$ = isSubtype$(resolvedClass$, md_form)
            const isReport$ = !isForm$ && isSubtype$(resolvedClass$, md_report)
            const reportClass$ = isReport$ ? resolvedClass$ as typeof md_report : undefined
            const configMeta$ = configuration$ as typeof md_metadata
            // SKB-09: Resolve report form via report.main_object_form$ -> configuration.default_report_form$ -> sys_ui_skd_report.
            const reportForm$ = reportClass$
                ? (reportClass$.main_object_form$ ?? configMeta$.default_report_form$ ?? sys_ui_skd_report)
                : undefined
            const reportTemplates$ = collectReportTemplates$(reportClass$)
            const mainListForm$ = isForm$ || isReport$ ? undefined : (resolvedClass$ as Md_root & {main_list_form$?: Md_form}).main_list_form$
            const targetForm$ = isForm$ ? resolvedClass$ as Md_form : reportForm$ ?? mainListForm$ ?? app_manager.standard_forms_$.sys_ui_default_list
            const canonicalSourceUrl$ = new URL(routeUrl$)
            if (canonicalSourceUrl$.hash === "#top") canonicalSourceUrl$.hash = ""
            return {
                route$: routeForClass$(resolvedClass$),
                history_route$: withFormNavigationContext$(routeForClass$(resolvedClass$), canonicalSourceUrl$),
                requested_route$: requestedRoute$,
                form$: targetForm$,
                parameters$: {
                    ...form.parameters$.route_parameters_$?.(targetForm$, routeUrl$),
                    ...(routeUrl$.search ? {route_search_$: routeUrl$.search} : {}),
                    tab_index_$: formTabIndex$(routeUrl$),
                    open_row_$: routeUrl$.searchParams.getAll("open").length === 1 &&
                        (routeUrl$.searchParams.get("open") === "" || routeUrl$.searchParams.get("open") === "1"),
                    new_row_$: routeUrl$.searchParams.getAll("new").length === 1 &&
                        (routeUrl$.searchParams.get("new") === "" || routeUrl$.searchParams.get("new") === "1"),
                    ...(routeUrl$.searchParams.has("row") ? {
                        row_url_$: routeUrl$.searchParams.getAll("row").length === 1 ? routeUrl$.searchParams.get("row")! : "",
                    } : {}),
                    owner$: form,
                    close_on_owner_close$: form,
                    view_mode$: ui_enum_form_view_mode.workspace$,
                    ...(reportClass$ ? {
                        title$: metadataPresentation$(reportClass$),
                        reportCode$: skdReportCode$(reportClass$),
                        reportCodeNum$: reportClass$.code$,
                        reportName$: metadataPresentation$(reportClass$),
                        reportClass$: reportClass$,
                        configuration$: configMeta$,
                        composeOptions$: Object.keys(reportTemplates$).length > 0 ? {templates: reportTemplates$} : undefined,
                        unique$: reportClass$,
                        autoExecute$: true,
                    } satisfies Partial<SkdReportFormParams$> : {}),
                    ...(!isForm$ && !isReport$ && !mainListForm$ ? {
                        list_class$: resolvedClass$,
                        unique$: resolvedClass$,
                    } satisfies Partial<Sys_ui_default_list_parameters> : {}),
                },
                fallback$: !routeClass$,
                home$: resolvedClass$ === homeForm$,
                top$: routeUrl$.hash === "#top",
            }
        }
        const scrollFormToTop$ = (openedForm$: ManagedForm) => {
            const documentScroll$ = compactNavigationMedia$.matches && isRootForm(form, openedForm$)
            const scrollElement$ = documentScroll$
                ? document.scrollingElement instanceof HTMLElement ? document.scrollingElement : document.documentElement
                : workspaceScrollElements$.get(openedForm$)
            if (!scrollElement$) return
            scrollElement$.scrollTo({top: 0, behavior: "auto"})
            homeHeaderAtTop$.set(openedForm$, true)
            form.sync_header_for_form_$?.(openedForm$)
        }
        const initializeNavigationVisibility$ = (route$: string) => {
            const target$ = resolveRoute$(route$)
            syncDockedNavigation$(!target$.home$)
        }
        const destinationRoute$ = (route$: string) => withFormNavigationContext$(route$, undefined,
            managedForms(form).find(candidate$ => candidate$.layout_states_$.workspace_active$))
        let navigateResolvedRoute$: (route$: string) => Promise<boolean>
        form.navigate_$ = route$ => navigateResolvedRoute$(destinationRoute$(route$))
        const openRetainedRoute$ = async (route$: string, pushState$: boolean, replaceState$ = false) => {
            const previous$ = managedForms(form).find(candidate$ => candidate$.layout_states_$.workspace_active$)
            if (!await closeRouteObject$(form, route$)) {
                if (previous$) window.history.replaceState(window.history.state, "", formOpenUrl$(
                    formRowUrl$(withFormTab$(withFormNavigationContext$(rowRoute$(form, previous$)), previous$.route_tabs_$?.index$), previous$.row_url_$()),
                    !!previous$.row_state_$.object_form$))
                return false
            }
            const target$ = resolveRoute$(route$)
            const openedForm$ = openForm(form, target$.form$, target$.parameters$,
                pushState$ && !target$.fallback$ && {route$: target$.history_route$})
            if (target$.top$) scrollFormToTop$(openedForm$)
            if (replaceState$ || target$.fallback$ || !pushState$ && target$.requested_route$ !== target$.route$) {
                window.history.replaceState(null, "", withFormTab$(target$.history_route$, openedForm$.route_tabs_$?.index$))
            }
            openedForm$.publish_row_url_$()
            selectNavigationRow$(form, target$.route$)
            return true
        }
        if (form.parameters$.replace_primary_page$ === true) {
            type HistoryState$ = {app_manager_position$?: number}
            const initialHistoryState$ = window.history.state && typeof window.history.state === "object"
                ? window.history.state as HistoryState$
                : {}
            let acceptedHistoryPosition$ = Number.isInteger(initialHistoryState$.app_manager_position$)
                ? initialHistoryState$.app_manager_position$!
                : 0
            let actualHistoryPosition$ = acceptedHistoryPosition$
            let historyIntentRevision$ = 0
            let cancelledHistoryIntentRevision$ = 0
            let historyRestoration$: {
                target_position$: number
                promise$: Promise<void>
                resolve$(): void
            } | undefined
            type HistoryIntent$ = {route$: string, position$: number, revision$: number}
            let pendingHistoryIntent$: HistoryIntent$ | undefined
            let historyTransitionScheduled$ = false
            let transitionQueue$ = Promise.resolve()

            const primaryParameters$ = (parameters$: object) => {
                const suppliedParameters$ = parameters$ as Sys_ui_form_parameters
                return {
                    ...suppliedParameters$,
                    parent$: suppliedParameters$.parent$ ?? form,
                }
            }
            const isPrimaryForm$ = (candidate$: ManagedForm) => candidate$.parent_form_$ === form &&
                candidate$.owner_form_$ === form &&
                candidate$.layout_states_$.view_mode$ === ui_enum_form_view_mode.workspace$ &&
                isNonBlockingForm(candidate$)
            const existingPrimaryForm$ = (md$: Md_form, parameters$: Sys_ui_form_parameters) => {
                const lockMode$ = parameters$.window_opening_mode$ ?? ui_enum_form_window_open_lock_mode.auto$
                const unique$ = parameters$.unique$ ?? false
                if (unique$ === true || lockMode$ === ui_enum_form_window_open_lock_mode.lock_owner$) return
                return managedForms(form).find(candidate$ => {
                    const candidateParameters$ = candidate$.parameters$ as Sys_ui_form_parameters
                    return isPrimaryForm$(candidate$) && candidate$.form_class_$ === md$ &&
                        candidateParameters$.window_opening_mode$ !== ui_enum_form_window_open_lock_mode.lock_owner$ &&
                        Object.is(candidateParameters$.unique$ ?? false, unique$) &&
                        Object.is(candidateParameters$.owner$, parameters$.owner$)
                })
            }
            const recordAcceptedRoute$ = (route$: string, options$: PrimaryFormTransitionOptions) => {
                if (Number.isInteger(options$.history_position$)) {
                    acceptedHistoryPosition$ = options$.history_position$!
                }
                if (options$.push_history$) {
                    acceptedHistoryPosition$++
                    window.history.pushState({app_manager_position$: acceptedHistoryPosition$} satisfies HistoryState$, "", route$)
                } else if (options$.replace_history$) {
                    const currentState$ = window.history.state && typeof window.history.state === "object"
                        ? window.history.state as HistoryState$
                        : {}
                    window.history.replaceState({...currentState$, app_manager_position$: acceptedHistoryPosition$} satisfies HistoryState$, "", route$)
                }
                if (options$.push_history$ || options$.replace_history$) {
                    actualHistoryPosition$ = acceptedHistoryPosition$
                }
            }
            form.row_state_$.push_open_route$ = route$ => recordAcceptedRoute$(route$, {push_history$: true})
            const preparePrimaryTransition$ = (
                md$: Md_form,
                parameters$: object,
            ) => {
                const normalizedParameters$ = primaryParameters$(parameters$)
                const existing$ = existingPrimaryForm$(md$, normalizedParameters$)
                const previousForms$ = managedForms(form).filter(candidate$ => isPrimaryForm$(candidate$) && candidate$ !== existing$)
                return {md$, normalizedParameters$, existing$, previousForms$}
            }
            const primaryReplacementBlocked$ = (primaryForm$: ManagedForm) => {
                let owner$ = primaryForm$
                while (owner$.layout_states_$.visible$) {
                    if (owner$.layout_states_$.blocked$) return true
                    const child$ = owner$.visible_child_$
                    if (!child$ || !child$.layout_states_$.visible$) return false
                    owner$ = child$
                }
                return false
            }
            const requestPrimaryReplacement$ = async (prepared$: ReturnType<typeof preparePrimaryTransition$>, route$?: string) => {
                if (route$ && !await closeRouteObject$(form, route$)) return false
                const {previousForms$} = prepared$
                if (previousForms$.some(primaryReplacementBlocked$) || form.long_operation_active$) {
                    return false
                }
                for (const previousForm$ of previousForms$) {
                    if (!await previousForm$.request_close_$()) return false
                }
                return true
            }
            const activatePrimaryTransition$ = (
                prepared$: ReturnType<typeof preparePrimaryTransition$>,
                options$: PrimaryFormTransitionOptions,
            ) => {
                const {md$, normalizedParameters$, existing$} = prepared$
                const openedForm$ = existing$ ?? openForm(form, md$, normalizedParameters$, false)
                if (existing$) {
                    if (normalizedParameters$.tab_index_$ !== undefined) existing$.route_tabs_$?.select_$(normalizedParameters$.tab_index_$)
                    existing$.request_row_$(normalizedParameters$)
                    existing$.apply_route_parameters_$(normalizedParameters$)
                    activateForm(form, existing$, false)
                }
                if (options$.scroll_top$) scrollFormToTop$(openedForm$)
                const route$ = options$.route$ ?? withFormNavigationContext$(routeForClass$(routeClassForForm$(openedForm$)))
                recordAcceptedRoute$(withFormTab$(route$, openedForm$.route_tabs_$?.index$), options$)
                selectNavigationRow$(form, route$)
                openedForm$.publish_row_url_$()
                return openedForm$
            }
            const enqueueTransition$ = <Result$,>(operation$: () => Promise<Result$>) => {
                const transition$ = transitionQueue$.then(operation$)
                transitionQueue$ = transition$.then(() => undefined, () => undefined)
                return transition$
            }
            const restoreAcceptedHistory$ = () => {
                if (actualHistoryPosition$ === acceptedHistoryPosition$) return Promise.resolve()
                if (historyRestoration$) return historyRestoration$.promise$
                let resolveRestoration$: () => void = () => undefined
                const promise$ = new Promise<void>(resolve$ => resolveRestoration$ = resolve$)
                historyRestoration$ = {
                    target_position$: acceptedHistoryPosition$,
                    promise$,
                    resolve$: resolveRestoration$,
                }
                window.history.go(acceptedHistoryPosition$ - actualHistoryPosition$)
                return promise$
            }
            const performProgrammaticTransition$ = async (
                md$: Md_form,
                parameters$: object,
                options$: PrimaryFormTransitionOptions,
                requestedAtHistoryRevision$: number,
            ) => {
                if (options$.reinitialize_form$) {
                    if (historyIntentRevision$ !== requestedAtHistoryRevision$) return undefined
                    return reinitializeForm$(form, options$.reinitialize_form$, parameters$, options$.reinitialize_options$ ?? {},
                        () => historyIntentRevision$ === requestedAtHistoryRevision$)
                }
                const prepared$ = preparePrimaryTransition$(md$, parameters$)
                if (!await requestPrimaryReplacement$(prepared$, options$.route$)) {
                    if (historyIntentRevision$ !== requestedAtHistoryRevision$) {
                        cancelledHistoryIntentRevision$ = historyIntentRevision$
                        pendingHistoryIntent$ = undefined
                        await restoreAcceptedHistory$()
                    }
                    return undefined
                }
                // A native traversal has already changed the URL while the close gate was pending.
                // Its queued intent is newer and must activate before any programmatic push/replace.
                if (historyIntentRevision$ !== requestedAtHistoryRevision$) return undefined
                return activatePrimaryTransition$(prepared$, options$)
            }
            form.transition_primary_form_$ = (md$, parameters$, options$ = {}) => {
                if (options$.route$) {
                    const route$ = destinationRoute$(options$.route$)
                    if (requestedUserFromUrl$(route$) !== requestedUser$) {
                        window.location.assign(route$)
                        return Promise.resolve(undefined)
                    }
                    options$ = {...options$, route$}
                }
                const requestedAtHistoryRevision$ = historyIntentRevision$
                return enqueueTransition$(() => performProgrammaticTransition$(
                    md$, parameters$, options$, requestedAtHistoryRevision$,
                ))
            }
            const routeTransition$ = (route$: string, options$: PrimaryFormTransitionOptions) => {
                const target$ = resolveRoute$(route$)
                return {target$, options$: {
                    ...options$,
                    route$: target$.history_route$,
                    push_history$: target$.fallback$ ? false : options$.push_history$,
                    replace_history$: options$.replace_history$ || target$.fallback$ ||
                        !options$.push_history$ && target$.requested_route$ !== target$.route$,
                    scroll_top$: target$.top$,
                } satisfies PrimaryFormTransitionOptions}
            }
            const navigateRoute$ = (route$: string, options$: PrimaryFormTransitionOptions) => {
                if (requestedUserFromUrl$(route$) !== requestedUser$) {
                    window.location.assign(route$)
                    return Promise.resolve(true)
                }
                const requestedAtHistoryRevision$ = historyIntentRevision$
                return enqueueTransition$(async () => {
                    const transition$ = routeTransition$(route$, options$)
                    return !!await performProgrammaticTransition$(transition$.target$.form$,
                        transition$.target$.parameters$, transition$.options$, requestedAtHistoryRevision$)
                })
            }
            const takePendingHistoryIntent$ = () => {
                const intent$ = pendingHistoryIntent$
                pendingHistoryIntent$ = undefined
                return intent$
            }
            const scheduleHistoryTransition$ = () => {
                if (historyTransitionScheduled$) return
                historyTransitionScheduled$ = true
                void enqueueTransition$(async () => {
                    try {
                        let intent$ = takePendingHistoryIntent$()
                        if (!intent$ || intent$.revision$ <= cancelledHistoryIntentRevision$) return
                        while (true) {
                            const transition$ = routeTransition$(intent$.route$, {history_position$: intent$.position$})
                            const prepared$ = preparePrimaryTransition$(transition$.target$.form$, transition$.target$.parameters$)
                            if (!await requestPrimaryReplacement$(prepared$, transition$.options$.route$)) {
                                cancelledHistoryIntentRevision$ = historyIntentRevision$
                                pendingHistoryIntent$ = undefined
                                await restoreAcceptedHistory$()
                                return
                            }
                            const nextIntent$ = takePendingHistoryIntent$()
                            if (nextIntent$) {
                                intent$ = nextIntent$
                                if (intent$.revision$ <= cancelledHistoryIntentRevision$) return
                                continue
                            }
                            activatePrimaryTransition$(prepared$, transition$.options$)
                            return
                        }
                    } finally {
                        historyTransitionScheduled$ = false
                        if (pendingHistoryIntent$) scheduleHistoryTransition$()
                    }
                }).catch(error$ => console.error("Primary history transition failed", error$))
            }
            navigateResolvedRoute$ = route$ => navigateRoute$(route$, {push_history$: true})
            window.history.replaceState({...initialHistoryState$, app_manager_position$: acceptedHistoryPosition$} satisfies HistoryState$, "", window.location.href)
            window.addEventListener("popstate", event$ => {
                if (requestedUserFromUrl$() !== requestedUser$) {
                    window.location.reload()
                    return
                }
                const state$ = event$.state && typeof event$.state === "object" ? event$.state as HistoryState$ : undefined
                const position$ = state$?.app_manager_position$
                if (Number.isInteger(position$)) actualHistoryPosition$ = position$!
                if (historyRestoration$) {
                    if (actualHistoryPosition$ === historyRestoration$.target_position$) {
                        const completedRestoration$ = historyRestoration$
                        historyRestoration$ = undefined
                        completedRestoration$.resolve$()
                    } else if (Number.isInteger(position$)) {
                        window.history.go(historyRestoration$.target_position$ - actualHistoryPosition$)
                    }
                    return
                }
                const revision$ = ++historyIntentRevision$
                if (!Number.isInteger(position$)) return
                pendingHistoryIntent$ = {route$: window.location.href, position$: position$!, revision$}
                scheduleHistoryTransition$()
            })
            initializeNavigationVisibility$(initialRoute$)
            void navigateRoute$(destinationRoute$(initialRoute$), {replace_history$: true})
        } else {
            navigateResolvedRoute$ = route$ => {
                if (requestedUserFromUrl$(route$) !== requestedUser$) {
                    window.location.assign(route$)
                    return Promise.resolve(true)
                }
                return openRetainedRoute$(route$, true)
            }
            window.addEventListener("popstate", () => {
                if (requestedUserFromUrl$() !== requestedUser$) {
                    window.location.reload()
                    return
                }
                void openRetainedRoute$(window.location.href, false)
            })
            const initialHomeRoute$ = selectRoute$(initialRoute$)
            const initialHomeUrl$ = initialHomeRoute$.resolvedClass$ === homeForm$
                ? initialHomeRoute$.routeUrl$
                : new URL(withRequestedUser$(routeForClass$(homeForm$), initialHomeRoute$.routeUrl$), initialHomeRoute$.routeUrl$)
            openForm(form, homeForm$, {
                ...form.parameters$.route_parameters_$?.(homeForm$, initialHomeUrl$),
                owner$: form,
                close_on_owner_close$: form,
                view_mode$: ui_enum_form_view_mode.workspace$,
            }, false)
            initializeNavigationVisibility$(initialRoute$)
            openRetainedRoute$(initialRoute$, false, form.parameters$.initial_route$ !== undefined)
        }

        const systemMenu$ = prepareSystemMenu$({manager$: form, user$: anonymousUser$ ? "Guest" : authEmail$ || authName$,
            forms$: () => managedForms(form), root$: current$ => isRootForm(form, current$), close_tab$: current$ => requestCloseTab$(form, current$),
            active$: () => managedForms(form).findLast(current$ => current$.layout_states_$.visible$ && !current$.layout_states_$.blocked$)
                ?? form.header_active_form$, route$: current$ => rowRoute$(form, current$)})
        let menuPlaced$ = false
        const compositionContext$: AppManagerShellContext = {
            manager$: form, route_for_$: routeForClass$, navigate_$: form.navigate_$,
            take_system_menu_$: () => {
                if (menuPlaced$) return null
                menuPlaced$ = true
                return systemMenu$?.custom$() ?? null
            },
            auth_command$: authCommand$, effective_user$: authEmail$,
            user_substitution_confirmed$: userSubstitutionConfirmed$, user_tooltip$: requestedUserTooltip$,
        }
        if (form.parameters$.shell_factory$) {
            const shell$ = form.parameters$.shell_factory$(compositionContext$)
            if (!shell$ || typeof shell$.Frame$ !== "function") throw new Error("Application shell requires one frame")
            const {Frame$} = shell$
            return <Form$ class_name$={styles.appManagerForm}>
                <LongOperationBoundaryItem$ active$={form.path_$.long_operation_active$}>
                    <Frame$>
                        {schemaNotice$}
                        {shell$.before_host$}
                        <ManagedFormsArea_$ manager$={form} className={shell$.host_class_name$} onScrollCapture$={onWorkspaceScroll$}/>
                        {shell$.after_host$}
                    </Frame$>
                </LongOperationBoundaryItem$>
            </Form$>
        }

        const headerContent$ = form.parameters$.header_factory$
            ? form.parameters$.header_factory$(compositionContext$)
            : form.parameters$.header_content$
        if (form.parameters$.header_factory$ && typeof headerContent$ !== "function") {
            throw new Error("Application header factory requires one header component")
        }
        const {Header$, HeaderActions$, Body$, NavigationGroup$, WorkspaceGroup$} = createMaterializedItems_$(sys_ui_f_group_usual)
        NavigationGroup$.keep_mounted_when_hidden_$ = true
        const {NavigationResize_$} = createMaterializedItems_$(NavigationResize)
        NavigationResize_$.panel_$ = () => (NavigationGroup$ as typeof NavigationGroup$ & {coverRef$: {current: HTMLElement | null}}).coverRef$.current
        const {ThemeToggle_$, DevNavigationToggle_$} = createMaterializedItems_$(sys_ui_f_field_check_box)
        let headerMenu$: ReactNode
        if (systemMenu$ && !menuPlaced$) {
            const {SystemMenu$} = createMaterializedItems_$(sys_ui_f_group_popup)
            const {SystemCommands$} = createItems_$(systemMenu$.contents$)
            SystemMenu$.keyboard_focusable_$ = true
            headerMenu$ = systemMenu$.when_available$(<SystemMenu$ title$="System menu" class_name$={styles.systemMenuButton}
                picture$={sys_ui_picture.adjust_value$({icon$: cog})} representation$={ui_enum_button_representation.picture$}>
                <SystemCommands$/>
            </SystemMenu$>)
        }
        const {AuthButton_$} = createMaterializedItems_$(sys_ui_f_button)
        const {AuthContext_$} = createItems_$(DevelopmentAccountBoundary$)
        const {RequestedUserIndicator_$} = createMaterializedItems_$(Decoration)
        const {NavigationToggle_$: NavigationToggleItem$} = createItems_$(NavigationToggle$)
        const {ManagerHeaderContent_$: ManagerHeaderContentItem$} = createItems_$(ManagerHeaderContent$)
        const {NavigationViewportBoundary_$} = createItems_$(() => {
            useLayoutEffect(() => {
                const headerElement$ = (Header$ as typeof Header$ & {coverRef$?: {current: HTMLElement | null}}).coverRef$?.current
                if (!headerElement$) return
                const updateNavigationTop$ = () => document.documentElement.style.setProperty(
                    "--app-manager-navigation-top",
                    `${Math.max(0, headerElement$.getBoundingClientRect().bottom)}px`,
                )
                const observer$ = new ResizeObserver(updateNavigationTop$)
                observer$.observe(headerElement$)
                updateNavigationTop$()
                return () => {
                    observer$.disconnect()
                    document.documentElement.style.removeProperty("--app-manager-navigation-top")
                }
            }, [])
            return null
        })
        const {NavigationTree_$} = createMaterializedItems_$(sys_ui_f_tree_view<RuntimeAttrTree<app_manager$nav_tree>>)
        NavigationTree_$.toggle_current_group_on_click_$ = true
        NavigationTree_$.show_pager$ = false
        const navigationSearchEnabled$ = form.parameters$.navigation_search$ !== false
        if (navigationSearchEnabled$) {
            NavigationTree_$.row_search_text$ = row$ => row$.presentation$ + "\n" + row$.navigation_text$
            NavigationTree_$.select_parent_on_search_collapse_$ = true
        }
        const {NavigationColumn$} = createMaterializedItems_$(sys_ui_f_field)
        // Only a route-owned card will actually be closed when the menu changes pages.
        const closingChoiceForm$ = () => {
            const child$ = managedForms(form).find(owner$ => owner$.layout_states_$.workspace_active$)?.row_state_$.object_form$
            return child$?.layout_states_$.visible$ && !child$.layout_states_$.blocked$ &&
                child$.layout_states_$.active_item$?.choice_draft_$?.() ? child$ : undefined
        }
        const navigateMenu$ = async (route$: string) => {
            const keys$ = form.parameters$.navigation_query_keys$
            if (keys$?.length) {
                const target$ = new URL(route$, window.location.href)
                const current$ = new URLSearchParams(window.location.search)
                for (const key$ of keys$) {
                    if (target$.searchParams.has(key$)) continue
                    for (const value$ of current$.getAll(key$)) target$.searchParams.append(key$, value$)
                }
                route$ = target$.href
            }
            if (await navigateResolvedRoute$(route$) && compactNavigationMedia$.matches) form.nav_tree_visible$ = false
        }
        const navigationCell$: RuntimeTreeCell<app_manager$nav_tree> = (use$, row$) => {
            const [presentation$, link$, icon$, text$] = use$(row$.presentation$, row$.link$, row$.icon$, row$.navigation_text$)
            const content$ = <>{!!icon$ && <Icon className={styles.navigationIcon} icon={icon$ as IconifyIcon}/>}{text$ ? <span className={styles.navigationCopy}>{presentation$}<small className={styles.navigationSubtitle} title={text$}>{text$}</small></span> : presentation$}</>
            const [commandId$] = use$(row$.command_id$)
            const command$ = commandId$ && formCommands$(form).find(candidate$ => candidate$.code$ === commandId$)
            if (command$) {
                const context$ = formCommandContext$(form)
                return <button type="button" className={styles.navigationLink} title={command$.tooltip$}
                    disabled={!commandAvailable$(command$, context$, [])} onClick={event$ => {
                        event$.stopPropagation()
                        if (compactNavigationMedia$.matches) form.nav_tree_visible$ = false
                        void runConfigurationCommand$(command$, context$, [])
                    }}>{content$}</button>
            }
            return link$
                ? <Link$ className={styles.navigationLink} to$={link$} inherit_query$={false} closing_form_$={closingChoiceForm$}
                    onPointerDown={event$ => { if (closingChoiceForm$()) event$.preventDefault() }}
                    onClick={event$ => event$.stopPropagation()} onNavigate$={navigateMenu$}>{content$}</Link$>
                : <span className={styles.navigationGroup}>{content$}</span>
        }
        NavigationTree_$.current_row$ = form.path_$.nav_tree_current_row$
        NavigationTree_$.on_selection$ = (event$: Parameters<NonNullable<typeof NavigationTree_$.on_selection$>>[0]) => {
            event$.standard_processing$ = false
        }

        return <Form$ class_name$={styles.appManagerForm}>
            <LongOperationBoundaryItem$ active$={form.path_$.long_operation_active$}>
                {schemaNotice$}
                <Header$ class_name$={styles.managerHeader}>
                    <NavigationToggleItem$
                        open$={form.path_$.nav_tree_visible$}
                        toggle$={form.toggle_navigation_$}
                    />
                    <ManagerHeaderContentItem$
                        content$={headerContent$}
                        expanded$={form.path_$.header_expanded$}
                        home_route$={routeForClass$(homeForm$)}
                        active_form$={form.path_$.header_active_form$}
                        navigation_path_for_form$={navigationPathForForm$}
                        navigate$={form.navigate_$}
                    />
                    <HeaderActions$ class_name$={styles.managerHeaderActions}>
                        {__IS_DEV__ && <DevNavigationToggle_$ data_path$={form.path_$.dev_navigation_toggle$} class_name$={styles.devNavigationToggle} html_id$="devnavigationtoggle" title$="Source hints"/>}
                        <ThemeToggle_$ data_path$={form.path_$.theme_toggle$} class_name$={styles.themeToggle} html_id$="themetoggle" title$="Theme"/>
                        <RequestedUserIndicator_$ visible$={userSubstitutionConfirmed$} title$={`⇄ ${authEmail$}`} tooltip$={requestedUserTooltip$} class_name$={styles.requestedUserIndicator}/>
                        <AuthContext_$ manager$={form}><AuthButton_$ command$={authCommand$}
                            class_name$={`${styles.authButton}${anonymousUser$ ? ` ${styles.authButtonText}` : ""}`}/></AuthContext_$>
                        {headerMenu$}
                    </HeaderActions$>
                </Header$>
                <Body$ class_name$={styles.managerBody}>
                    <NavigationGroup$
                        class_name$={[styles.navigationPanel, form.parameters$.navigation_class_name$].filter(Boolean).join(" ")}
                        visible$={form.path_$.nav_tree_visible$}
                    >
                        {/* The header ref must be attached before the panel measures its top edge. */}
                        <NavigationViewportBoundary_$ />
                        <NavigationTree_$
                            title$="Application navigation" title_location$={navTitleLocation.none$}
                            data_path$={form.nav_tree$}
                            read_only$
                            row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}
                            header$={false}
                            horizontal_stretch$
                            fixed_row_height$={navigationRowHeight$(form)}
                            initial_tree_view_level$={form.parameters$.compact_navigation$ ? 1 : -1}
                        >
                            {navigationSearchEnabled$ && <FormGroupCommandBar name$="NavigationSearchBar$"
                                class_name$={styles.navigationSearchBar} auto_fill$={false} hide_all_actions$>
                                <FormAddon name$="NavigationSearch$" title$="Search navigation" owner$={NavigationTree_$}
                                    type$={ui_enum_form_item_addition_type.search_string_representation$}/>
                            </FormGroupCommandBar>}
                            <NavigationColumn$ custom_table_cell$={navigationCell$}/>
                        </NavigationTree_$>
                        <NavigationResize_$/>
                    </NavigationGroup$>
                    <WorkspaceGroup$ class_name$={styles.managerWorkspace}>
                        <FormTabs_$ />
                        <ManagedFormsArea_$ manager$={form} className={styles.managerContent} onScrollCapture$={onWorkspaceScroll$}/>
                    </WorkspaceGroup$>
                </Body$>
            </LongOperationBoundaryItem$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Application Manager"} as const satisfies SpecStatic<AppManager>),
        instanceFields$: () => ({
            nav_tree$: {role: attr_tree, type: app_manager$nav_tree, code$: 0},
            nav_tree_current_row$: {role: attr_unknown, type: null, code$: 0},
            nav_tree_open$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 0},
            nav_tree_visible$: {role: attr_scalar, type: sys_bool, code$: 0},
            header_expanded$: {role: attr_scalar, type: sys_bool, code$: 0},
            header_active_form$: {role: attr_unknown, type: null, code$: 0},
            theme_toggle$: {role: attr_scalar, type: sys_bool, code$: 0},
            dev_navigation_toggle$: {role: attr_scalar, type: sys_bool, code$: 0},
            long_operations_count$: {role: attr_scalar, type: sys_integer, code$: 0},
            long_operation_active$: {role: attr_scalar, type: sys_bool, code$: 0},
            web_socket_connected$: {role: attr_scalar, type: sys_bool, code$: 0},
        } as const satisfies SpecFields<AppManager>),
    } as const satisfies MdModelClassSpec<AppManager>)
}
