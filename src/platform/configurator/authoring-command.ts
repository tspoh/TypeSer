import {initMetadata} from "src/platform/metadata/metadata-init";
import {md_metadata, type Md_root} from "src/platform/metadata/metadata";
import "src/platform/query/query-metadata";
import {createConfigurationSaveState$, dba_root_layout, metadataFieldSaveError$} from "src/platform/configurator/root-layout";
import {ConfigurationSaveError$, saveConfigurationToPg} from "src/platform/configurator/save-to-pg";
import {saveConfigurationToTs, saveSitesToTs} from "src/platform/configurator/save-to-ts";

function dirtyTreeRows$(
    rows$: Iterable<{readonly md$: unknown, readonly changed$?: boolean, readonly children: Iterable<any>}>,
): string[] {
    const names$: string[] = []
    const visit$ = (list$: typeof rows$, isRoot$: boolean) => {
        for (const row$ of list$) {
            if (!row$.changed$) continue
            const children$ = [...row$.children]
            const dirtyChildren$ = children$.filter(child$ => child$.changed$)
            if (!isRoot$ && dirtyChildren$.length === 0) {
                const md$ = row$.md$ as {name$?: string, name?: string, predefined_name$?: string} | undefined
                names$.push(md$?.name$ || md$?.predefined_name$ || md$?.name || String(md$))
            } else {
                visit$(children$, false)
            }
        }
    }
    visit$(rows$, true)
    return names$
}

function dirtyTreeError$(
    operation$: "save-to-ts" | "save-sites" | "save-to-pg",
    tree$: ReturnType<typeof createConfigurationSaveState$>["tree$"],
    addedStandardFields$: ReturnType<typeof createConfigurationSaveState$>["addedStandardFields$"],
) {
    if (addedStandardFields$.length) {
        const fields$ = addedStandardFields$
            .map(item$ => `${item$.ownerName$}.${item$.fieldName$} (${item$.typeName$})`)
            .join(", ")
        return `Expected a clean tree from the configuration sources before ${operation$}. ` +
            `Missing mandatory standard fields added during load: ${fields$}. ` +
            `Run save-to-ts first to normalize them or declare them explicitly in instanceFields$.`
    }
    const dirty$ = dirtyTreeRows$(tree$)
    const details$ = dirty$.length ? `: ${dirty$.join(", ")}` : ""
    return `Expected a clean tree from the configuration sources before ${operation$}${details$}`
}

/** One invocation owns a fresh copy of the configuration and the registered system classes. */
export async function runConfigurationSave$(
    operation$: "save-to-ts" | "save-sites" | "save-to-pg",
    metadataExports$: Readonly<Record<string, unknown>>,
    forms$: readonly Md_root[],
    registeredSchema$: string,
    firstPublicationOnly$ = false,
    installedSources$ = false,
) {
    const roots$ = new Set(Object.values(metadataExports$).filter((value$): value$ is typeof md_metadata =>
        typeof value$ === "function" && value$.prototype instanceof md_metadata))
    if (roots$.size !== 1) throw new Error(`Expected one exported configuration extending md_metadata in md.tsx, found ${roots$.size}`)
    const [configuration$] = roots$
    initMetadata(dba_root_layout, false)
    initMetadata(configuration$, true, forms$)
    const {tree$, addedStandardFields$} = createConfigurationSaveState$(configuration$)
    if (!tree$.firstRow) throw new Error("Expected a clean tree from the configuration sources: metadata tree root is missing")
    if (operation$ !== "save-to-ts" && tree$.firstRow.changed$) {
        throw new Error(dirtyTreeError$(operation$, tree$, addedStandardFields$))
    }
    switch (operation$) {
        case "save-to-ts": {
            if (tree$.firstRow.changed$ && !addedStandardFields$.length) {
                throw new Error(dirtyTreeError$(operation$, tree$, addedStandardFields$))
            }
            const result$ = await saveConfigurationToTs(configuration$, tree$,
                (row$, owner$) => metadataFieldSaveError$(configuration$, row$, owner$))
            await result$.complete$()
            return {
                written: result$.written,
                created: result$.created,
                renamed: result$.renamed,
                ...(addedStandardFields$.length ? {
                    added_standard_fields: addedStandardFields$.map(item$ => `${item$.ownerName$}.${item$.fieldName$}`),
                } : {}),
            }
        }
        case "save-sites":
            return saveSitesToTs(configuration$, tree$)
        case "save-to-pg": {
            const result$ = await saveConfigurationToPg(configuration$, registeredSchema$,
                firstPublicationOnly$ || installedSources$ ? {firstPublicationOnly$, preserveSources$: true} : undefined)
            if (result$.publication_outcome?.startsWith("committed_")) {
                const warnings$ = result$.msg?.filter(message$ => message$.startsWith("w:") || message$.startsWith("e:"))
                throw new ConfigurationSaveError$(warnings$?.join("\n") || "Publication committed. Check the reported outcome before continuing.",
                    result$.publication_outcome)
            }
            if (result$.publication_outcome !== "committed" || result$.msg?.some(message$ => message$.startsWith("e:")))
                throw new ConfigurationSaveError$(result$.msg?.join("\n") || "PostgreSQL publication was not confirmed",
                    result$.publication_outcome ?? "commit_unknown")
            return {publication_outcome: result$.publication_outcome, synchronized_dynamic_views: result$.synchronized_dynamic_views,
                ...(result$.msg?.length ? {msg: result$.msg} : {})}
        }
    }
}
