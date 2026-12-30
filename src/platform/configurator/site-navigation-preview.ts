import type {IconifyIcon} from "@iconify/types"
import {subsystemPicture$} from "src/platform/metadata/subsystem-pictures"
import {isRegisterClass$, isSubtype$} from "src/platform/core/utils"
import {metadataClassSourceName$} from "src/platform/configurator/class-source"
import {includesSiteList$, isConfigurationApplicationUser$, mainFormSites$} from "src/platform/configurator/site-policy"
import {commandCategory$, commandGroup$, commandTitle$, configurationCommands$, serviceCommand$} from "src/platform/metadata/configuration-commands"
import {
    md_catalog,
    md_exchange_plan,
    md_characteristic_type_plan,
    md_chart_of_accounts,
    md_command_group,
    md_document,
    md_enum,
    md_form,
    md_settings,
    md_site,
    md_subsystem,
    md_trigger,
    sys_command_group_category,
    sys_include_in_interface,
    sys_trigger_type,
    type Md_command,
    type Md_form,
    type Md_root,
    type md_object,
} from "src/platform/metadata/metadata"
import {listPresentation$, metadataPresentation$} from "src/platform/metadata/metadata-representations"
import {compareNavigationOrder$, includeInNavigation$, isEmptySubsystem$} from "src/platform/runtime/navigation-visibility"

export type SiteNavigationPreviewNode$ = {
    readonly key$: string
    readonly kind$: "home" | "subsystem" | "command_group" | "command" | "form" | "list"
    readonly title$: string
    readonly subtitle$?: string
    readonly icon$?: IconifyIcon
    readonly target$?: Md_root | md_subsystem | md_command_group
    readonly missing_select_rls$?: boolean
    readonly rls_target_name$?: string
    readonly children$: SiteNavigationPreviewNode$[]
}

export type SiteNavigationPreview$ = {
    readonly site_name$: string
    readonly home_form$?: Md_form
    readonly missing_select_rls_count$: number
    readonly nodes$: readonly SiteNavigationPreviewNode$[]
}

function requiresSelectRls$(type$: Md_root | null | undefined): type$ is Md_root {
    if (!type$ || type$ === md_enum || type$.prototype instanceof md_enum) return false
    return isRegisterClass$(type$) ||
        type$.prototype instanceof md_catalog ||
        type$.prototype instanceof md_exchange_plan ||
        type$.prototype instanceof md_document ||
        type$.prototype instanceof md_characteristic_type_plan ||
        type$.prototype instanceof md_chart_of_accounts ||
        type$.prototype instanceof md_settings
}

function collectSelectRlsOwners$(configuration$: Md_root): ReadonlySet<Md_root> {
    const owners$ = new Set<Md_root>()
    const configurationTypes$ = Object.values(configuration$.children ?? {})
        .filter(type$ => type$.parent_$ === configuration$)
    for (const child$ of configurationTypes$) {
        if (!(child$.prototype instanceof md_trigger)) continue
        for (const candidate$ of Object.values(child$.values_$ ?? {})) {
            if (!(candidate$ instanceof md_trigger)) continue
            if (candidate$.trigger_type$ !== sys_trigger_type.rls_select_permissive$) continue
            for (const row$ of candidate$.event_source$ ?? []) {
                if (typeof row$.value$ === "function") owners$.add(row$.value$)
            }
        }
    }
    return owners$
}

function classInSite$(class$: Md_root, configuration$: Md_root, site$: md_site) {
    if (isConfigurationApplicationUser$(class$, configuration$)) return true
    const sites$ = (class$ as Md_root & {sites$?: Iterable<{readonly value$: object}>}).sites$
    return !!sites$ && includesSiteList$(sites$, site$)
}

/**
 * Authoring-only static navigation preview for a configuration site.
 * Uses only in-memory configuration metadata and never bypasses runtime RLS.
 */
export function buildSiteNavigationPreview$(configuration$: Md_root, site$: md_site): SiteNavigationPreview$ {
    const siteName$ = site$.predefined_name$ || String(site$)
    const configurationTypes$ = Object.values(configuration$.children ?? {})
    const selectRlsOwners$ = collectSelectRlsOwners$(configuration$)
    const nodes$: SiteNavigationPreviewNode$[] = []
    let missingSelectRlsCount$ = 0

    const homeForm$ = configurationTypes$.find((class$): class$ is Md_form => {
        if (!isSubtype$(class$, md_form)) return false
        const form$ = class$ as Md_form
        return form$.main_home_form$ === true &&
            classInSite$(form$, configuration$, site$) &&
            includesSiteList$(mainFormSites$(form$), site$)
    })

    if (homeForm$) {
        const owner$ = homeForm$.owner$
        const missingRls$ = requiresSelectRls$(owner$) && !selectRlsOwners$.has(owner$)
        if (missingRls$) missingSelectRlsCount$++
        nodes$.push({
            key$: `home:${metadataClassSourceName$(homeForm$)}`,
            kind$: "home",
            title$: homeForm$.description$ || homeForm$.name$ || metadataClassSourceName$(homeForm$),
            subtitle$: homeForm$.navigation_text$ || undefined,
            target$: homeForm$,
            missing_select_rls$: missingRls$ || undefined,
            rls_target_name$: missingRls$ && owner$ ? metadataClassSourceName$(owner$) : undefined,
            children$: [],
        })
    }

    const subsystemNodes$ = new Map<md_subsystem, SiteNavigationPreviewNode$>()
    const addingSubsystems$ = new Set<md_subsystem>()
    const addSubsystem$ = (subsystem$: md_subsystem): SiteNavigationPreviewNode$ => {
        const existing$ = subsystemNodes$.get(subsystem$)
        if (existing$) return existing$
        if (addingSubsystems$.has(subsystem$)) throw new Error(`Cyclic subsystem hierarchy: ${subsystem$.fullName$()}`)
        addingSubsystems$.add(subsystem$)
        const parent$ = subsystem$.parent$
        const targetList$ = isEmptySubsystem$(parent$) ? nodes$ : addSubsystem$(parent$).children$
        const node$: SiteNavigationPreviewNode$ = {
            key$: `subsystem:${subsystem$.predefined_name$ || String(subsystem$)}`,
            kind$: "subsystem",
            title$: String(subsystem$),
            icon$: subsystemPicture$(subsystem$.picture$),
            subtitle$: subsystem$.navigation_text$ || undefined,
            target$: subsystem$,
            children$: [],
        }
        targetList$.push(node$)
        subsystemNodes$.set(subsystem$, node$)
        addingSubsystems$.delete(subsystem$)
        return node$
    }

    const commandGroups$ = new Map<SiteNavigationPreviewNode$[], Map<md_command_group, SiteNavigationPreviewNode$>>()
    for (const command$ of configurationCommands$(configuration$)) {
        if (!classInSite$(command$, configuration$, site$)) continue
        if (commandCategory$(command$) !== sys_command_group_category.navigation$) continue
        const subsystem$ = command$.sub_system$
        const group$ = commandGroup$(command$)
        if (isEmptySubsystem$(subsystem$) && serviceCommand$(command$)) continue
        let targetList$ = isEmptySubsystem$(subsystem$) ? nodes$ : addSubsystem$(subsystem$).children$
        if (group$) {
            let groups$ = commandGroups$.get(targetList$)
            if (!groups$) commandGroups$.set(targetList$, groups$ = new Map())
            let groupNode$ = groups$.get(group$)
            if (!groupNode$) {
                groupNode$ = {
                    key$: `group:${group$.predefined_name$ || group$.description$}`,
                    kind$: "command_group",
                    title$: group$.description$ || group$.predefined_name$,
                    target$: group$,
                    children$: [],
                }
                targetList$.push(groupNode$)
                groups$.set(group$, groupNode$)
            }
            targetList$ = groupNode$.children$
        }
        const rlsTarget$ = (command$ as Md_command).list_target$
        const missingRls$ = requiresSelectRls$(rlsTarget$) && !selectRlsOwners$.has(rlsTarget$)
        if (missingRls$) missingSelectRlsCount$++
        targetList$.push({
            key$: `command:${metadataClassSourceName$(command$)}`,
            kind$: "command",
            title$: commandTitle$(command$),
            subtitle$: command$.navigation_text$ || undefined,
            target$: command$,
            missing_select_rls$: missingRls$ || undefined,
            rls_target_name$: missingRls$ && rlsTarget$ ? metadataClassSourceName$(rlsTarget$) : undefined,
            children$: [],
        })
    }

    const navigationClasses$ = configurationTypes$.filter(class$ => {
        if (class$ === homeForm$) return false
        if (!classInSite$(class$, configuration$, site$)) return false
        const isForm$ = isSubtype$(class$, md_form)
        const isCatalog$ = isSubtype$(class$, md_catalog)
        const isDocument$ = isSubtype$(class$, md_document)
        const isRegister$ = isRegisterClass$(class$)
        const isPlan$ = class$.prototype instanceof md_characteristic_type_plan || class$.prototype instanceof md_chart_of_accounts || class$.prototype instanceof md_exchange_plan
        if (!isForm$ && !isCatalog$ && !isDocument$ && !isRegister$ && !isPlan$) return false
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
    for (const class$ of configurationTypes$) {
        if (class$ !== md_subsystem && !(class$.prototype instanceof md_subsystem)) continue
        for (const subsystem$ of Object.values(class$.values_$ ?? {})) {
            if (subsystem$ instanceof md_subsystem && requiredSubsystems$.has(subsystem$)) addSubsystem$(subsystem$)
        }
    }

    for (const class$ of navigationClasses$) {
        const isForm$ = isSubtype$(class$, md_form)
        const isCatalog$ = isSubtype$(class$, md_catalog)
        const isDocument$ = isSubtype$(class$, md_document)
        const isRegister$ = isRegisterClass$(class$)
        const rlsTarget$ = isForm$ ? (class$ as Md_form).owner$ : class$
        const missingRls$ = requiresSelectRls$(rlsTarget$) && !selectRlsOwners$.has(rlsTarget$)
        if (missingRls$) missingSelectRlsCount$++
        const subsystem$ = (class$ as Md_root & {sub_system$?: md_subsystem}).sub_system$
        const targetList$ = isEmptySubsystem$(subsystem$) ? nodes$ : addSubsystem$(subsystem$!).children$
        targetList$.push({
            key$: `${isForm$ ? "form" : "list"}:${metadataClassSourceName$(class$)}`,
            kind$: isForm$ ? "form" : "list",
            title$: isCatalog$ || isDocument$ || isRegister$ || class$.prototype instanceof md_exchange_plan ? listPresentation$(class$) : metadataPresentation$(class$),
            subtitle$: (class$ as typeof md_object).navigation_text$ || undefined,
            target$: class$,
            missing_select_rls$: missingRls$ || undefined,
            rls_target_name$: missingRls$ && rlsTarget$ ? metadataClassSourceName$(rlsTarget$) : undefined,
            children$: [],
        })
    }

    return {
        site_name$: siteName$,
        home_form$: homeForm$,
        missing_select_rls_count$: missingSelectRlsCount$,
        nodes$,
    }
}
