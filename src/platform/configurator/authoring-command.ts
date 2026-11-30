import {initMetadata} from "src/platform/metadata/metadata-init";
import {md_metadata, type Md_root} from "src/platform/metadata/metadata";
import "src/platform/query/query-metadata";
import {createConfigurationSaveTree$, dba_root_layout, metadataFieldSaveError$} from "src/platform/configurator/root-layout";
import {ConfigurationSaveError$, saveConfigurationToPg} from "src/platform/configurator/save-to-pg";
import {saveConfigurationToTs, saveSitesToTs} from "src/platform/configurator/save-to-ts";

/** One invocation owns a fresh copy of the configuration and the registered system classes. */
export async function runConfigurationSave$(
    operation$: "save-to-ts" | "save-sites" | "save-to-pg",
    metadataExports$: Readonly<Record<string, unknown>>,
    forms$: readonly Md_root[],
    registeredSchema$: string,
) {
    const roots$ = new Set(Object.values(metadataExports$).filter((value$): value$ is typeof md_metadata =>
        typeof value$ === "function" && value$.prototype instanceof md_metadata))
    if (roots$.size !== 1) throw new Error(`Expected one exported configuration extending md_metadata in md.tsx, found ${roots$.size}`)
    const [configuration$] = roots$
    initMetadata(dba_root_layout, false)
    initMetadata(configuration$, true, forms$)
    const tree$ = createConfigurationSaveTree$(configuration$)
    if (!tree$.firstRow || tree$.firstRow.changed$) throw new Error("Expected a clean tree from the configuration sources")
    switch (operation$) {
        case "save-to-ts": {
            const result$ = await saveConfigurationToTs(configuration$, tree$,
                (row$, owner$) => metadataFieldSaveError$(configuration$, row$, owner$))
            await result$.complete$()
            return {written: result$.written, created: result$.created, renamed: result$.renamed}
        }
        case "save-sites":
            return saveSitesToTs(configuration$, tree$)
        case "save-to-pg": {
            const result$ = await saveConfigurationToPg(configuration$, registeredSchema$)
            if (result$.publication_outcome !== "committed" || result$.msg?.some(message$ => message$.startsWith("e:")))
                throw new ConfigurationSaveError$(result$.msg?.join("\n") || "PostgreSQL publication was not confirmed",
                    result$.publication_outcome ?? "commit_unknown")
            return {publication_outcome: result$.publication_outcome, synchronized_dynamic_views: result$.synchronized_dynamic_views,
                ...(result$.msg?.length ? {msg: result$.msg} : {})}
        }
    }
}
