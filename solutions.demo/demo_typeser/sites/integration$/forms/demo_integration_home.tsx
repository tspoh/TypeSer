// auto imports here:
/*<<MD*/
import {md_form} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {app_user, configuration, demo_request, demo_request_state, demo_subsystems, demo_widget_input, demo_widget_result, mcp_create_request_input, mcp_get_request_input, mcp_request_result, site_http_request, site_http_response, trigger} from "../md";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {sys_ui_f_button, sys_ui_f_group_command_bar, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:


import {openApplicationSite$} from "src/platform/ui/form/application-site-command";

// auto code here:
/*<<MD*/
export type Form = typeof demo_integration_home
export class demo_integration_home extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "home", main_home_form$: true, navigation_text$: "MCP server, OAuth and request widgets", code$: 2087, description$: "Integration"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form;
    const {Welcome$, Contract$, Setup$, Status$, Discovery$, Navigation$} = createMaterializedItems_$(Decoration);
    const {NavigationBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar);
    const {OpenApplication$, Inspect$} = createMaterializedItems_$(sys_ui_f_button);
    const discover$ = async () => {
        const resource$ = new URL('/api/runtime-mcp/open-ai', window.location.origin);
        const discovery$ = new URL('/.well-known/oauth-protected-resource' + resource$.pathname, resource$);
        Discovery$.title$ = 'Reading the published MCP resource…';
        try {
            const response$ = await fetch(discovery$, {credentials: 'omit', redirect: 'error', cache: 'no-store', signal: form.lifetime_signal_$});
            if (!response$.ok) throw new Error('HTTP ' + response$.status);
            const data$ = await response$.json();
            if (data$?.resource !== resource$.href || !Array.isArray(data$.authorization_servers) || !data$.authorization_servers.length ||
                !data$.authorization_servers.every((issuer$: unknown) => typeof issuer$ === 'string' && issuer$.length > 0) ||
                !Array.isArray(data$.scopes_supported) || !data$.scopes_supported.includes('mcp:call')) {
                throw new Error('The published resource must identify this endpoint, its authorization server and the mcp:call scope.');
            }
            Discovery$.title$ = 'Resource ' + data$.resource + ' · Authorization server ' + data$.authorization_servers.join(', ') + ' · Scope mcp:call';
        } catch (error$) {
            if (!form.lifetime_signal_$.aborted) Discovery$.title$ = 'MCP discovery failed. ' + (error$ instanceof Error ? error$.message : String(error$));
        }
    };
    return <Form$>
        <Welcome$ title$="Demo integration"/>
        <Contract$ title$="Open Integrations → Requests to use the standard list and editor on this site. The team site also offers a guided draft."/>
        <Status$ title$="Inspect MCP discovery to see the published resource and the server a client contacts for authorization."/>
        <Setup$ title$="To use get_request or create_request from a client, register its redirect URI and complete OAuth as described in docs/integrations.md."/>
        <Navigation$ title$="Open application site takes you to the team workspace in a new tab."/>
        <NavigationBar$ auto_fill$={false} hide_all_actions$>
            <Inspect$ command$={sys_ui_form_command.adjust_value$({title$: "Inspect MCP discovery", action$: discover$})}/>
            <OpenApplication$ command$={sys_ui_form_command.adjust_value$({title$: "Open application site", action$: () => openApplicationSite$(form, 2, "prefer-www")})}/>
        </NavigationBar$>
        <Discovery$/>
    </Form$>;
}
