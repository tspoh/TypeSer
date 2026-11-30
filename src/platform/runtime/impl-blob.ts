import type {Guid} from "src/platform/core/constants"
import type {Md_blob} from "src/platform/metadata/metadata"
import type {ConfigurationRequestContext$} from "src/platform/core/helpers"
import {configurationVersionFromHeader$, configurationVersionQuery$, sameConfigurationVersion$} from "src/platform/auth/configuration-version"
import {withRequestedUser$} from "src/platform/auth/requested-user"

/** Immutable field value. Only the browser URL lease is mutable; bytes never enter object JSON. */
export class BlobValue$ {
    #localUrl$: string | undefined
    #urlUsers$ = 0

    constructor(
        readonly version$: number = 0,
        readonly owner$: Guid | undefined = undefined,
        readonly field_id$: number = 0,
        readonly pending_data$: Blob | null | undefined = undefined,
        readonly mime$: Guid | undefined = undefined,
        readonly publication_context$: ConfigurationRequestContext$ | undefined = undefined,
    ) {
        if (!Number.isInteger(version$) || version$ < 0 || version$ > 2147483647) {
            throw new Error("Blob version must be a non-negative sys_integer")
        }
        Object.freeze(this)
    }

    get changed$() { return this.pending_data$ !== undefined }

    get url$(): string {
        if (this.pending_data$ === null) return ""
        if (this.pending_data$) return this.#localUrl$ ??= URL.createObjectURL(this.pending_data$)
        const query$ = configurationVersionQuery$(this.publication_context$?.configuration_version$)
        return this.version$ && this.owner$ && this.field_id$
            ? withRequestedUser$(`/api/blob/${this.owner$}/${this.field_id$}/${this.version$}${query$ ? "?" + query$ : ""}`) : ""
    }

    /** Rendering surfaces release their lease on replacement/unmount. */
    retainUrl$(): () => void {
        this.#urlUsers$++
        let released$ = false
        return () => {
            if (released$) return
            released$ = true
            if (--this.#urlUsers$ === 0 && this.#localUrl$) {
                URL.revokeObjectURL(this.#localUrl$)
                this.#localUrl$ = undefined
            }
        }
    }

    async get(): Promise<Blob | undefined> {
        if (this.pending_data$ !== undefined) return this.pending_data$ ?? undefined
        if (!this.url$) return undefined
        const response$ = await fetch(this.url$)
        if (this.publication_context$?.configuration_version$.enforced) {
            const version$ = configurationVersionFromHeader$(response$.headers.get("X-Configuration-Version"))
            if (version$) this.publication_context$.observe_configuration_version$(version$)
            if (!version$?.enforced || !version$.ready || !sameConfigurationVersion$(version$, this.publication_context$.configuration_version$))
                throw new Error("The configuration was updated. Restart the application to continue.")
        }
        if (response$.status === 404) return undefined
        if (!response$.ok) throw new Error(`Blob read failed: ${response$.status}`)
        return response$.blob()
    }

    async head$(): Promise<{readonly content_type$: string, readonly size$: number} | undefined> {
        if (this.pending_data$ !== undefined) return this.pending_data$
            ? {content_type$: this.pending_data$.type, size$: this.pending_data$.size}
            : undefined
        if (!this.url$) return undefined
        const response$ = await fetch(this.url$, {method: "HEAD"})
        if (this.publication_context$?.configuration_version$.enforced) {
            const version$ = configurationVersionFromHeader$(response$.headers.get("X-Configuration-Version"))
            if (version$) this.publication_context$.observe_configuration_version$(version$)
            if (!version$?.enforced || !version$.ready || !sameConfigurationVersion$(version$, this.publication_context$.configuration_version$))
                throw new Error("The configuration was updated. Restart the application to continue.")
        }
        if (response$.status === 404) return undefined
        if (!response$.ok) throw new Error(`Blob metadata read failed: ${response$.status}`)
        const size$ = Number(response$.headers.get("Content-Length"))
        if (!Number.isSafeInteger(size$) || size$ < 0) throw new Error("Blob metadata has an invalid size")
        return {content_type$: response$.headers.get("Content-Type")?.split(";", 1)[0] ?? "", size$}
    }

    replace$(data$: Blob, mime$?: Guid): BlobValue$ {
        return new BlobValue$(this.version$, this.owner$, this.field_id$, data$, mime$, this.publication_context$)
    }

    clear$(): BlobValue$ {
        // Clearing a never-saved selection returns to the original empty state.
        return new BlobValue$(this.version$, this.owner$, this.field_id$, this.version$ ? null : undefined, undefined, this.publication_context$)
    }

    bind$(owner$: Guid | undefined, field_id$: number, context$: ConfigurationRequestContext$ | undefined): BlobValue$ {
        return this.owner$ === owner$ && this.field_id$ === field_id$ && this.publication_context$ === context$ ? this
            : new BlobValue$(this.version$, owner$, field_id$, this.pending_data$, this.mime$, context$)
    }

    toJSON(): number { return this.version$ }
}

export function mdNewBlob(this: Md_blob, value$?: unknown): BlobValue$ {
    if (value$ instanceof BlobValue$) return value$
    if (value$ instanceof Blob) {
        if (this.max_length$ > 0 && value$.size > this.max_length$) throw new Error("Blob exceeds max_length$")
        return new BlobValue$(0, undefined, 0, value$)
    }
    if (value$ === undefined || value$ === null) return new BlobValue$()
    if (typeof value$ === "number") return new BlobValue$(value$)
    throw new Error("Blob value must be a version, Blob, or materialized blob value")
}
