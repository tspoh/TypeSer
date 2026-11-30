import {md_trigger, sys_sql_library, sys_trigger_type} from "src/platform/metadata/metadata";
import {md_api_operation, md_api_resource} from "src/platform/metadata/api-service";
import {apiUiResourceContract$} from "src/platform/configurator/api-source";
import {mcpSource$, mcpFinalizeSource$} from "src/platform/integrations/mcp/mcp-source";
import {viewAiSource$} from "src/platform/integrations/view-ai/view-ai-source";

/** SQL libraries are assembled only by the configurator publication compiler. */
export function postgresTriggerSource$(value$: md_trigger | md_api_operation): string {
    if (value$ instanceof md_api_operation || value$.sql_library$ === sys_sql_library.none$) return value$.handler$;
    const requiredPhase$ = value$.sql_library$ === sys_sql_library.mcp_finalize$
        ? sys_trigger_type.on_configuration_saved$ : sys_trigger_type.on_configuration_pre_policies$;
    if (value$.trigger_type$ !== requiredPhase$)
        throw new Error(`Trigger ${value$.predefined_name$} SQL library requires ${requiredPhase$.description$}`);
    if (value$.sql_library$ === sys_sql_library.mcp$) return mcpSource$(value$.handler$);
    if (value$.sql_library$ === sys_sql_library.mcp_finalize$) return mcpFinalizeSource$(value$.handler$);
    if (value$.sql_library$ === sys_sql_library.view_ai$) return viewAiSource$(value$.handler$);
    throw new Error(`Trigger ${value$.predefined_name$} has an unsupported SQL library`);
}

export function apiOperationAnnotations$(value$: md_api_operation) {
    if (!value$.annotations_enabled$) return null;
    return {readOnlyHint: value$.read_only$, destructiveHint: value$.destructive$,
        idempotentHint: value$.idempotent$, openWorldHint: value$.open_world$};
}

export function apiOperationUiResource$(value$: md_api_operation) {
    const resource$ = value$.ui_resource$;
    if (resource$ === md_api_resource.empty_value_$) return null;
    const hasSite$ = resource$.embed_site$ !== resource$.embed_site$.metadata_$.empty_value_$;
    const hasView$ = resource$.embed_view$ !== resource$.embed_view$.metadata_$.empty_value_$;
    if (!hasSite$ && (resource$.embed_path$ || hasView$)) throw new Error(`API resource ${resource$.predefined_name$} embedding requires a site`);
    return apiUiResourceContract$({uri: resource$.uri$, description: resource$.description$,
        ...(hasSite$ ? {embed$: {site$: resource$.embed_site$, path$: resource$.embed_path$,
            ...(hasView$ ? {view$: resource$.embed_view$} : {})}} : {})});
}
