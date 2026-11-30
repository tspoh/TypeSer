/*<<MD*/
import {attr_standard, md_catalog, md_metadata, md_site, md_trigger, sys_include_in_interface, sys_string100, sys_trigger_type} from "typeser";
import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecValues} from "typeser/types";
import initialize_handler$ from "./triggers/initialize-on_configuration_saved.sql?raw";
import allow_local_substitution_handler$ from "./triggers/allow_local_substitution-on_user_request.sql?raw";

export type Configuration = typeof configuration;
export class configuration extends md_metadata {
    static spec_$: MdModelClassSpec<Configuration> = {
        staticFieldValues$: () => ({code$: 101, description$: "Blank application"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => [app_site, app_user, trigger],
    } as const satisfies MdModelClassSpec<Configuration>;
}

export type App_site = typeof app_site;
export class app_site extends md_site {
    declare static readonly admin$: app_site;
    declare static readonly app$: app_site;
    static spec_$: MdModelClassSpec<App_site> = {
        staticFieldValues$: () => ({code$: 102, description$: "Sites"} as const satisfies SpecStaticValues<App_site>),
        values$: () => ({admin$: {ref$: 1, description$: "Configurator"}, app$: {ref$: 2, description$: "Blank application"}} as const satisfies SpecValues<App_site>),
    } as const satisfies MdModelClassSpec<App_site>;
}

export type App_user = typeof app_user;
export class app_user extends md_catalog {
    declare description$: string;
    static spec_$: MdModelClassSpec<App_user> = {
        staticFieldValues$: () => ({code$: 1, description$: "Application user", sites$: [], include_in_interface$: sys_include_in_interface.no$} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>;
}

export type Trigger = typeof trigger;
export class trigger extends md_trigger {
    declare static readonly initialize$: trigger;
    declare static readonly allow_local_substitution$: trigger;
    static spec_$: MdModelClassSpec<Trigger> = {
        staticFieldValues$: () => ({code$: 103, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({
            initialize$: {code$: 1, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? initialize_handler$ : ""},
            allow_local_substitution$: {code$: 2, trigger_type$: sys_trigger_type.on_user_request$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? allow_local_substitution_handler$ : ""},
        } as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>;
}
/*MD>>*/
