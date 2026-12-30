import {md_catalog, md_form, type Md_form, md_memory_object, md_metadata, md_persistent, md_root, md_site, type Md_root} from "src/platform/metadata/metadata";
import {md_report} from "src/platform/query/report-metadata";
import {metadataClassSourceName$} from "src/platform/configurator/class-source";
import {persistentGuid$} from "src/platform/runtime/impl-ref";

/** The owning save boundaries validate the reserved code (including authoring draft zero). */
export function isConfigurationApplicationUser$(type$: Md_root | md_root, configuration$: Md_root): boolean {
    return typeof type$ === "function" && configuration$.prototype instanceof md_metadata &&
        type$.parent_$ === configuration$ && Object.getPrototypeOf(type$) === md_catalog &&
        metadataClassSourceName$(type$) === "app_user";
}

/** Definitions belonging to this configuration, never another root's registrations or ports. */
export function configurationSiteValues$(configuration$: Md_root): readonly md_site[] {
    const sites$: md_site[] = [];
    for (const type$ of Object.values(configuration$.children)) {
        if (type$.parent_$ !== configuration$ || Object.getPrototypeOf(type$) !== md_site) continue;
        for (const site$ of Object.values(type$.values_$)) {
            if (!(site$ instanceof md_site) || site$.metadata_$ !== type$) {
                throw new Error(`Invalid configuration-owned site in ${metadataClassSourceName$(type$)}`);
            }
            sites$.push(site$);
        }
    }
    return sites$;
}

/** A form with an empty default scope supplies its roles on every site that includes it. */
export function mainFormSites$(form$: Md_form) {
    return form$.main_form_sites$.firstRow ? form$.main_form_sites$ : form$.sites$;
}

export function includesSiteList$(sites$: Iterable<{readonly value$: object}> | undefined, site$: object) {
    const guid$ = persistentGuid$(site$);
    if (!guid$) throw new Error(`Site ${String(site$)} has no persistent identity`);
    for (const row$ of sites$ ?? []) if (persistentGuid$(row$.value$) === guid$) return true;
    return false;
}

export function validateMainFormSites$(
    classes$: readonly {readonly class$: Md_root, readonly owner$?: Md_root}[],
    sites$: readonly md_site[],
) {
    const sitesByGuid$ = new Map(sites$.map(site$ => [persistentGuid$(site$), site$]));
    const claims$ = new Map<Md_root | undefined, Map<string, Md_form>>();
    for (const snapshot$ of classes$) {
        if (!(snapshot$.class$.prototype instanceof md_form)) continue;
        const form$ = snapshot$.class$ as Md_form;
        const scoped$ = !!form$.main_form_sites$.firstRow;
        const roles$ = Object.entries(md_form.main_form_roles_$)
            .filter(([key$]) => form$[key$ as keyof typeof md_form.main_form_roles_$] === true);
        const owner$ = snapshot$.owner$ ?? form$.owner$;
        const isPersistentOwner$ = !!(owner$?.prototype instanceof md_persistent);
        const isMemoryOwner$ = !!(owner$?.prototype instanceof md_memory_object);
        const isReportOwner$ = !!(owner$?.prototype instanceof md_report);
        if (roles$.some(([name$, role$]) => md_form.isOwnerFormRole_$(name$) &&
            !(isPersistentOwner$ || (isMemoryOwner$ || isReportOwner$) && role$ === "main_object_form$"))) {
            throw new Error(metadataClassSourceName$(form$) + (isMemoryOwner$ || isReportOwner$
                ? ": memory object and report owners support only main_object_form$"
                : ": object, list and choice form roles require a persistent owner"));
        }
        if (!roles$.length) {
            if (scoped$) throw new Error(`${metadataClassSourceName$(form$)}.main_form_sites$ requires at least one default form role`);
            continue;
        }
        for (const {value$: value$} of mainFormSites$(form$)) {
            const guid$ = persistentGuid$(value$), site$ = sitesByGuid$.get(guid$);
            if (scoped$ && (!site$ || site$.metadata_$ !== value$.metadata_$ || !includesSiteList$(form$.sites$, value$)))
                throw new Error(`${metadataClassSourceName$(form$)} cannot be the default on site ${value$.predefined_name$ || guid$ || "<empty>"}: the site must belong to this configuration and appear in the form's sites$`);
            if (!site$) continue;
            for (const [, role$] of roles$) {
                const owner$ = role$ === "main_home_form$" ? undefined : snapshot$.owner$ ?? form$.owner$;
                const key$ = `${guid$}/${role$}`;
                let bySiteRole$ = claims$.get(owner$);
                if (!bySiteRole$) claims$.set(owner$, bySiteRole$ = new Map());
                const other$ = bySiteRole$.get(key$);
                if (other$ && other$ !== form$) {
                    const ownerName$ = owner$ ? metadataClassSourceName$(owner$) : "configuration";
                    throw new Error(`Site ${site$.predefined_name$}, ${ownerName$}.${role$}: conflicting default forms ${metadataClassSourceName$(other$)} and ${metadataClassSourceName$(form$)}`);
                }
                bySiteRole$.set(key$, form$);
            }
        }
    }
}
