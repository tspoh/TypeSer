import {applicationSiteUrl$, formApplicationContext$, type ApplicationSiteModeSelector$} from "src/platform/runtime/application-context";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import {doQueryBox$} from "src/platform/ui/form/system-forms";
import {ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_question_dialog_mode} from "src/platform/ui/model/ui-enums";

/** Resolve only on explicit action; the destination performs its own admission. */
export async function openApplicationSite$(form$: RuntimeForm<any>, siteId$: number, requestMode$: ApplicationSiteModeSelector$): Promise<void> {
    if (!form$.layout_states_$.manager$) throw new Error("Site navigation requires an application manager");
    let message$: string;
    let title$ = "Site unavailable";
    try {
        const context$ = formApplicationContext$(form$);
        if (!context$) throw new Error("Site navigation requires an application manager");
        const url$ = applicationSiteUrl$(context$, siteId$, requestMode$);
        if (url$ !== undefined) {
            window.open(url$, "_blank", "noopener");
            return;
        }
        message$ = "The requested site is not registered for this delivery channel.";
    } catch (error$) {
        console.error(error$);
        message$ = error$ instanceof Error ? error$.message : String(error$);
        title$ = "Cannot open site";
    }
    await doQueryBox$(message$, ui_enum_question_dialog_mode.ok$, 0, undefined, title$, undefined,
        {owner$: form$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$});
}
