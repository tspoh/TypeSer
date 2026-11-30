import {GoogleMapsProvider$, type GoogleMapsApi$} from "src/platform/ui/map/google-maps-provider";
import type {MapProvider$} from "src/platform/ui/map/map-provider";

export interface GoogleMapsConfiguration$ {
    readonly api_key$: string;
    readonly nonce$?: string;
}

/** Owned by one application runtime. No module/global request cache or init callback.
 * Google itself installs window.google. gm_authFailure is the sole application global,
 * explicitly agreed with the user on 2026-10-01 for Google's documented auth-error hook.
 */
export class GoogleMapsSession$ {
    private request_$?: Promise<MapProvider$<string>>;
    private script_$?: HTMLScriptElement;
    private previous_auth_failure_$?: () => void;
    private auth_failure_$?: () => void;
    private reject_load_$?: () => void;
    private configuration_controller_$?: AbortController;
    private readonly failures_$ = new Set<() => void>();
    private failed_$ = false;
    private disposed_$ = false;
    constructor(private readonly configuration_$: (signal$: AbortSignal) => Promise<GoogleMapsConfiguration$>) {}

    /** A failed request is retained; reopening cannot cause uncontrolled configuration/SDK retries. */
    provider_$(): Promise<MapProvider$<string>> {
        if (this.disposed_$) return Promise.reject(new Error("Map runtime is closed"));
        return this.request_$ ??= this.load_$();
    }
    private async load_$(): Promise<MapProvider$<string>> {
        const controller$ = this.configuration_controller_$ = new AbortController();
        const timeout$ = setTimeout(() => controller$.abort(), 15000);
        let configuration$: GoogleMapsConfiguration$;
        try { configuration$ = await this.configuration_$(controller$.signal); }
        catch { throw new Error("Map configuration unavailable"); }
        finally { clearTimeout(timeout$); this.configuration_controller_$ = undefined; }
        if (this.disposed_$ || !configuration$.api_key$) throw new Error("Map configuration unavailable");
        const host$ = window as Window & {google?: {maps?: GoogleMapsApi$}; gm_authFailure?: () => void};
        if (host$.google?.maps) throw new Error("Google Maps already has another runtime owner");
        this.previous_auth_failure_$ = host$.gm_authFailure;
        this.auth_failure_$ = () => {
            this.failed_$ = true;
            this.reject_load_$?.();
            for (const listener$ of this.failures_$) listener$();
        };
        host$.gm_authFailure = this.auth_failure_$;
        await new Promise<void>((resolve$, reject$) => {
            const script$ = document.createElement("script");
            this.script_$ = script$;
            const timer$ = setTimeout(() => fail$(), 15000);
            const finish$ = () => { clearTimeout(timer$); script$.onload = null; script$.onerror = null; this.reject_load_$ = undefined; };
            const fail$ = () => { finish$(); script$.remove(); this.failed_$ = true; reject$(new Error("Map SDK unavailable")); };
            this.reject_load_$ = fail$;
            script$.onerror = fail$;
            script$.onload = () => {
                if (this.disposed_$ || this.failed_$ || !host$.google?.maps?.Map) return fail$();
                finish$(); resolve$();
            };
            const parameters$ = new URLSearchParams({key: configuration$.api_key$, v: "quarterly", language: "en", auth_referrer_policy: "origin"});
            // Direct synchronous API initialization with async script fetch: onload is ready.
            // loading=async would instead require an additional global callback; it is omitted.
            script$.async = true;
            if (configuration$.nonce$) script$.nonce = configuration$.nonce$;
            script$.src = `https://maps.googleapis.com/maps/api/js?${parameters$}`;
            document.head.append(script$);
        });
        const api$ = host$.google?.maps;
        if (!api$ || this.failed_$ || this.disposed_$) throw new Error("Map SDK unavailable");
        const provider$ = new GoogleMapsProvider$(api$);
        return {
            mount_$: (container$, source$, unavailable_$) => {
                if (this.failed_$ || this.disposed_$) throw new Error("Map SDK unavailable");
                const handle$ = provider$.mount_$(container$, source$);
                const failed$ = () => { handle$.dispose_$(); unavailable_$(); };
                this.failures_$.add(failed$);
                return {replacePoints_$: (points$, selected$) => {
                    if (!this.failed_$) handle$.replacePoints_$(points$, selected$);
                }, dispose_$: () => { this.failures_$.delete(failed$); handle$.dispose_$(); }};
            },
        };
    }
    dispose_$(): void {
        if (this.disposed_$) return;
        this.disposed_$ = true;
        this.configuration_controller_$?.abort();
        this.reject_load_$?.();
        for (const listener$ of this.failures_$) listener$();
        this.failures_$.clear();
        this.script_$?.remove();
        const host$ = window as Window & {gm_authFailure?: () => void};
        if (this.auth_failure_$ && host$.gm_authFailure === this.auth_failure_$) {
            if (this.previous_auth_failure_$) host$.gm_authFailure = this.previous_auth_failure_$;
            else delete host$.gm_authFailure;
        }
    }
}
