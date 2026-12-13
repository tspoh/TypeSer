










/*<<MD*/
import {attr_ref, attr_scalar, attr_standard, md_catalog, md_enum, md_memory_object, md_metadata, md_subsystem, md_trigger, sys_any_scalar_ref_union, sys_include_in_interface, sys_integer, sys_string, sys_string100, sys_trigger_type} from "src/platform/metadata/metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {Sys_ui_event} from "src/platform/ui/contracts/types-ui";

export type Configuration = typeof configuration
export class configuration extends md_metadata {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 201, description$: "TypeSer — Integration"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => ([
            demo_subsystems,
            demo_widget_input,
            demo_widget_result,
            mcp_get_request_input,
            mcp_create_request_input,
            mcp_request_result,
            site_http_request,
            site_http_response,
            app_user,
            demo_request,
            demo_request_state,
            trigger,
        ] satisfies SpecChildren<Configuration>),
    } as const satisfies MdModelClassSpec<Configuration>
}

export type Demo_subsystems = typeof demo_subsystems
export class demo_subsystems extends md_subsystem {
    declare static readonly connections$: demo_subsystems
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2121, description$: "Demo sections"} as const satisfies SpecStaticValues<Demo_subsystems>),
        values$: () => ({connections$: {description$: "Integrations", navigation_text$: "Requests, OAuth and MCP Apps"}} as const satisfies SpecValues<Demo_subsystems>),
    } as const satisfies MdModelClassSpec<Demo_subsystems>
}

export type Demo_widget_input = typeof demo_widget_input
export class demo_widget_input extends md_memory_object {
    declare action$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2514, description$: "Requests widget input"} as const satisfies SpecStaticValues<Demo_widget_input>),
        instanceFields$: () => ({action$: {role: attr_scalar, type: sys_string100, code$: 1}} as const satisfies SpecFields<Demo_widget_input>),
    } as const satisfies MdModelClassSpec<Demo_widget_input>
}

export type Demo_widget_result = typeof demo_widget_result
export class demo_widget_result extends md_memory_object {
    declare actor$: string
    declare action$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2515, description$: "Requests widget result"} as const satisfies SpecStaticValues<Demo_widget_result>),
        instanceFields$: () => ({actor$: {role: attr_scalar, type: sys_string100, code$: 1}, action$: {role: attr_scalar, type: sys_string100, code$: 2}} as const satisfies SpecFields<Demo_widget_result>),
    } as const satisfies MdModelClassSpec<Demo_widget_result>
}

export type Mcp_get_request_input = typeof mcp_get_request_input
export class mcp_get_request_input extends md_memory_object {
    declare request$: Ref<demo_request>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2088, description$: "Read one request"} as const satisfies SpecStaticValues<Mcp_get_request_input>),
        instanceFields$: () => ({request$: {role: attr_ref, type: demo_request, code$: 1, description$: "request"}} as const satisfies SpecFields<Mcp_get_request_input>),
    } as const satisfies MdModelClassSpec<Mcp_get_request_input>
}

export type Mcp_create_request_input = typeof mcp_create_request_input
export class mcp_create_request_input extends md_memory_object {
    declare title$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2089, description$: "Create a request"} as const satisfies SpecStaticValues<Mcp_create_request_input>),
        instanceFields$: () => ({title$: {role: attr_scalar, type: sys_string100, code$: 1, description$: "title"}} as const satisfies SpecFields<Mcp_create_request_input>),
    } as const satisfies MdModelClassSpec<Mcp_create_request_input>
}

export type Mcp_request_result = typeof mcp_request_result
export class mcp_request_result extends md_memory_object {
    declare request$: Ref<demo_request>
    declare title$: string
    declare status$: Ref<demo_request_state>
    declare requester$: Ref<app_user>
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2090, description$: "Saved request"} as const satisfies SpecStaticValues<Mcp_request_result>),
        instanceFields$: () => ({request$: {role: attr_ref, type: demo_request, code$: 1, description$: "request"}, title$: {role: attr_scalar, type: sys_string100, code$: 2, description$: "title"}, status$: {role: attr_ref, type: demo_request_state, code$: 3, description$: "status"}, requester$: {role: attr_ref, type: app_user, code$: 4, description$: "requester"}} as const satisfies SpecFields<Mcp_request_result>),
    } as const satisfies MdModelClassSpec<Mcp_request_result>
}

export type Site_http_request = typeof site_http_request
export class site_http_request extends md_memory_object {
    declare method$: string
    declare path$: string
    declare query$: string
    declare origin$: string
    declare headers$: string
    declare body$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2091, description$: "Site HTTP request"} as const satisfies SpecStaticValues<Site_http_request>),
        instanceFields$: () => ({method$: {role: attr_scalar, type: sys_string, code$: 1, description$: "method"}, path$: {role: attr_scalar, type: sys_string, code$: 2, description$: "path"}, query$: {role: attr_scalar, type: sys_string, code$: 3, description$: "query"}, origin$: {role: attr_scalar, type: sys_string, code$: 4, description$: "origin"}, headers$: {role: attr_scalar, type: sys_string, code$: 5, description$: "headers"}, body$: {role: attr_scalar, type: sys_string, code$: 6, description$: "body"}} as const satisfies SpecFields<Site_http_request>),
    } as const satisfies MdModelClassSpec<Site_http_request>
}

export type Site_http_response = typeof site_http_response
export class site_http_response extends md_memory_object {
    declare status$: number
    declare headers$: string
    declare body$: string
    declare cookies$: string
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 2092, description$: "Site HTTP response"} as const satisfies SpecStaticValues<Site_http_response>),
        instanceFields$: () => ({status$: {role: attr_scalar, type: sys_integer, code$: 1, description$: "status"}, headers$: {role: attr_scalar, type: sys_string, code$: 2, description$: "headers"}, body$: {role: attr_scalar, type: sys_string, code$: 3, description$: "body"}, cookies$: {role: attr_scalar, type: sys_string, code$: 4, description$: "cookies"}} as const satisfies SpecFields<Site_http_response>),
    } as const satisfies MdModelClassSpec<Site_http_response>
}

export type App_user = typeof app_user
export class app_user extends md_catalog {
    declare description$: string
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, code$: 1, description$: "Application user"} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>
}

export type Demo_request = typeof demo_request
export class demo_request extends md_catalog {
    declare description$: string
    declare state$: Ref<demo_request_state>
    declare requested_by$: Ref<app_user>
    static spec_$: any = {
        staticFieldValues$: () => ({object_presentation$: "Request", list_presentation$: "Requests", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.connections$, route_path$: "requests", navigation_text$: "Idempotent requests, OAuth and MCP widget", code$: 206, description$: "Requests"} as const satisfies SpecStaticValues<Demo_request>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100, description$: "Title", included_in_representation$: true}, state$: {role: attr_ref, type: demo_request_state, code$: 1, description$: "Status", default_value$: sys_any_scalar_ref_union.adjust_value$(demo_request_state.new$.ref$)}, requested_by$: {role: attr_ref, type: app_user, code$: 2, description$: "Requested by"}} as const satisfies SpecFields<Demo_request>),
        static$: () => ({default_list_guide_$: () => ({title$: "Your personal request journal shows requests for your account. Creating requests requires write access."})} as const satisfies SpecStatic<Demo_request>)
    } as const satisfies MdModelClassSpec<Demo_request>
}

export type Demo_request_state = typeof demo_request_state
export class demo_request_state extends md_enum {
    declare description$: string
    declare static readonly new$: demo_request_state
    declare static readonly in_progress$: demo_request_state
    declare static readonly resolved$: demo_request_state
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 205, description$: "Request status"} as const satisfies SpecStaticValues<Demo_request_state>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Demo_request_state>),
        values$: () => ({new$: {ref$: 1, description$: "New"}, in_progress$: {ref$: 2, description$: "In progress"}, resolved$: {ref$: 3, description$: "Resolved"}} as const satisfies SpecValues<Demo_request_state>),
    } as const satisfies MdModelClassSpec<Demo_request_state>
}

export type Trigger = typeof trigger
export class trigger extends md_trigger {
    declare static readonly mcp$: trigger & {readonly in_type$: typeof site_http_request; readonly out_type$: typeof site_http_response}
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 203, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({mcp$: {code$: 11, trigger_type$: sys_trigger_type.custom_trigger$, event_source$: [], in_type$: site_http_request, out_type$: site_http_response, handler$: ""}} as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>
}
/*MD>>*/
