import type {RuntimeForm} from "src/platform/ui/form/runtime-form";

/** Registered browser destinations for the current configuration and delivery channel. */
export type ApplicationSite$ = {
    readonly site_id: number;
    readonly request_mode: "corp" | "www";
    readonly url: string;
};

/** "either" selects a site only when the current delivery channel has exactly one matching entry. */
export type ApplicationSiteModeSelector$ = ApplicationSite$["request_mode"] | "either" | "prefer-www";

/** Verified bootstrap and capabilities supplied by the owning application entry. */
export type ApplicationContext$ = {
    readonly init$: {
        readonly configuration_schema: string;
        readonly site_ref: string;
        readonly real_user_ref: string;
        readonly requested_user$: string;
        readonly configuration_version: unknown;
        readonly email: unknown;
        readonly name: unknown;
        readonly picture: unknown;
        readonly real_email: unknown;
        readonly real_name: unknown;
        readonly impersonated: boolean;
        readonly reference_admin?: boolean;
        readonly capabilities?: import("./live-capabilities").CapabilitySnapshot$;
        readonly debug_auth_allowed: boolean;
        readonly source_authoring_allowed: boolean;
        readonly application_sites: readonly ApplicationSite$[];
        readonly web_socket_type?: string | null;
        readonly browser_session_kind?: string;
    };
    /** Current principal's server-derived write grant for this command and its entire selection. */
    readonly can_write_command_$?: (command$: import("src/platform/metadata/metadata").Md_command,
        selection$: readonly import("src/platform/runtime/impl-ref").Ref<import("src/platform/metadata/metadata").md_persistent>[]) => boolean;
    readonly authenticate_$: (account$?: unknown) => void;
    readonly request_$: (path$: string, options$: RequestInit) => Promise<Response>;
};

/** Topology only: the destination performs its own ordinary authentication and admission. */
export function applicationSiteUrl$(
    context$: ApplicationContext$,
    siteId$: number,
    requestMode$: ApplicationSiteModeSelector$,
): string | undefined {
    if (!Number.isInteger(siteId$) || siteId$ < 1 || siteId$ > 7 ||
        requestMode$ !== "corp" && requestMode$ !== "www" && requestMode$ !== "either" && requestMode$ !== "prefer-www") {
        throw new Error("Invalid application site lookup");
    }
    const sites$: unknown = context$?.init$?.application_sites;
    if (!Array.isArray(sites$)) throw new Error("Application bootstrap has no valid application_sites list");
    let result$: string | undefined;
    let publicUrl$: string | undefined;
    for (const site$ of sites$) {
        if (!site$ || typeof site$ !== "object" || Array.isArray(site$) || Object.keys(site$).length !== 3 ||
            !Object.hasOwn(site$, "site_id") || !Number.isInteger(site$.site_id) || site$.site_id < 1 || site$.site_id > 7 ||
            !Object.hasOwn(site$, "request_mode") || site$.request_mode !== "corp" && site$.request_mode !== "www" ||
            !Object.hasOwn(site$, "url") || typeof site$.url !== "string" ||
            !/^https?:\/\/[^/?#\\@\s]+\/?$/i.test(site$.url)) {
            throw new Error("Invalid application site destination");
        }
        const url$ = new URL(site$.url);
        if (!(url$.protocol === "http:" || url$.protocol === "https:") || !url$.host || url$.port === "0" ||
            url$.pathname !== "/" || url$.username || url$.password || url$.search || url$.hash) {
            throw new Error("Application site URL must be an absolute HTTP root without credentials, query or fragment");
        }
        if (site$.site_id === siteId$ && requestMode$ === "prefer-www" && site$.request_mode === "www") {
            if (publicUrl$ !== undefined) throw new Error("Ambiguous application site destination");
            publicUrl$ = url$.href;
        } else if (site$.site_id === siteId$ && (requestMode$ === "either" || requestMode$ === "prefer-www" || site$.request_mode === requestMode$)) {
            if (result$ !== undefined) throw new Error("Ambiguous application site destination");
            result$ = url$.href;
        }
    }
    return publicUrl$ ?? result$;
}

export function formApplicationContext$(form$: RuntimeForm<any>): ApplicationContext$ | undefined {
    const manager$ = form$.layout_states_$.manager$;
    if (!manager$) return undefined;
    const context$ = (manager$.parameters$ as {application_context$: ApplicationContext$}).application_context$;
    if (!context$) throw new Error("Application manager has no bootstrap context");
    return context$;
}

export function requestFormAuthentication$(form$: RuntimeForm<any>, account$?: unknown): void {
    const context$ = formApplicationContext$(form$);
    if (!context$) throw new Error("Authentication requires an application manager");
    context$.authenticate_$(account$);
}
