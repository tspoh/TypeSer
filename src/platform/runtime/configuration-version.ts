import type {Ref} from "src/platform/runtime/impl-ref"
import type {Md_metadata, md_persistent, Md_root} from "src/platform/metadata/metadata"
import type {ConfigurationRequestContext$} from "src/platform/core/helpers"
import type {ConfigurationVersion$} from "src/platform/auth/configuration-version"

export type ConfigurationUpdatedEvent$ = {
    readonly configuration$: Md_metadata
    readonly frontend_version$: ConfigurationVersion$
    readonly backend_version$: ConfigurationVersion$
    readonly refresh$: () => void
}

export type ConfigurationRuntimeState$ = {
    request_context_$?: ConfigurationRequestContext$
    predefined_presentations_$?: {observe$(ref$: Ref<md_persistent>): boolean, dispose$(): void}
    readonly listeners_$: Set<(event$: ConfigurationUpdatedEvent$) => void | Promise<void>>
    readonly observed_versions_$: Set<string>
}

export function configurationRequestContext$(type$: Md_root): ConfigurationRequestContext$ | undefined {
    let root$ = type$
    while (root$.parent_$) root$ = root$.parent_$
    const configuration$ = root$ as Md_metadata
    return configuration$.configuration_request_context_$()
}
