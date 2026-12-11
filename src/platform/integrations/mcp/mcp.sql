-- Optional configuration library. The platform delivers HTTP; this adapter owns MCP.
-- The registered ordinary site and its configuration policy own the MCP route.
CREATE OR REPLACE FUNCTION a_mcp_enabled() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT lower(coalesce(current_setting('typeser.mcp_enabled', true), '')) NOT IN ('false', '0', 'off', 'no');
$$;
REVOKE ALL ON FUNCTION a_mcp_enabled() FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_site_http_route_policy(site smallint, mode text, target text,
    method text, path text, origin text) RETURNS a_site_http_policy LANGUAGE plpgsql STABLE AS $policy$
BEGIN
    IF target = '' AND mode='auth' AND path IN ('/.well-known/oauth-authorization-server','/api/oauth/authorize','/api/oauth/token','/api/oauth/revoke') THEN
        RETURN ROW('none',true,'mcp',origin || '/api/runtime-mcp/open-ai')::a_site_http_policy;
    END IF;
    IF mode='www' AND ((target='open-ai' AND path='/api/runtime-mcp/open-ai')
        OR (target='' AND path='/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai')) THEN
        RETURN ROW('bearer',false,'mcp',origin || '/api/runtime-mcp/open-ai')::a_site_http_policy;
    END IF;
    RETURN ROW('bearer',false,target,origin || path)::a_site_http_policy;
END; $policy$;
REVOKE ALL ON FUNCTION a_site_http_route_policy(smallint,text,text,text,text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_site_http_route_refusal(site smallint, mode text, target text,
    method text, path text, origin text) RETURNS a_site_http_refusal LANGUAGE plpgsql STABLE AS $refusal$
BEGIN
    IF NOT a_mcp_enabled() AND (
        (target = '' AND mode='auth' AND path IN ('/.well-known/oauth-authorization-server','/api/oauth/authorize','/api/oauth/token','/api/oauth/revoke'))
        OR (mode='www' AND ((target='open-ai' AND path='/api/runtime-mcp/open-ai')
            OR (target='' AND path='/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai')))
    ) THEN
        RETURN ROW(503,'MCP is disabled for this project.')::a_site_http_refusal;
    END IF;
    RETURN ROW(NULL::integer,NULL::text)::a_site_http_refusal;
END; $refusal$;
REVOKE ALL ON FUNCTION a_site_http_route_refusal(smallint,text,text,text,text,text) FROM PUBLIC,r1_runtime;

-- Configurations may refuse a tool with a public, user-facing reason before its handler runs.
CREATE OR REPLACE FUNCTION a_mcp_tool_refusal(ctx a_ctx, tool_name text) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
REVOKE ALL ON FUNCTION a_mcp_tool_refusal(a_ctx,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_mcp_error(id jsonb, code integer, message text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('jsonrpc','2.0','id',id,'error',jsonb_build_object('code',code,'message',message));
$$;

-- UI lifecycle ordering only. No chat text, account credentials or business data.
CREATE TABLE IF NOT EXISTS a_mcp_widget_generation (
    scope text PRIMARY KEY CHECK(scope ~ '^[0-9a-f]{64}$'),
    generation bigint NOT NULL CHECK(generation>0), opening_id uuid NOT NULL
);
REVOKE ALL ON a_mcp_widget_generation FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_mcp_next_widget_opening(ctx a_ctx, host_session text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE scope_key text; current_opening a_mcp_widget_generation;
BEGIN
    IF ctx.request_mode IS DISTINCT FROM 'www' OR ctx.session_id IS NULL
        OR ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref
        OR host_session IS NULL OR length(host_session) NOT BETWEEN 1 AND 512 THEN
        RAISE EXCEPTION 'A host conversation is required for widget replacement';
    END IF;
    scope_key:=encode(sha256(convert_to(current_schema()||':'||ctx.site::text||':'||host_session,'UTF8')),'hex');
    INSERT INTO a_mcp_widget_generation AS g VALUES(scope_key,1,gen_random_uuid())
    ON CONFLICT(scope) DO UPDATE SET generation=g.generation+1,opening_id=gen_random_uuid()
    RETURNING * INTO current_opening;
    RETURN jsonb_build_object('scope',current_opening.scope,'generation',current_opening.generation::text,'opening_id',current_opening.opening_id);
END; $$;
REVOKE ALL ON FUNCTION a_mcp_next_widget_opening(a_ctx,text) FROM PUBLIC,r1_runtime;

-- Only the current registered API entry's active, matching public bundle can back a UI.
-- Assets stay in the managed bundle store; no caller supplies an asset URL or actor.
CREATE OR REPLACE FUNCTION a_mcp_ui_resource(ctx a_ctx, origin text, ui jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    entry app.entity_root_entry_point;
    html text;
    frame_origin text;
    frame_url text;
BEGIN
    IF ctx.request_mode IS DISTINCT FROM 'www' THEN RETURN NULL; END IF;
    SELECT e.* INTO entry FROM app.entity_root_entry_point e
    JOIN a_runtime_site_publication p ON p.entry_point_id=e.id AND p.bundle_id=e.secret
    JOIN a_runtime_publication c ON c.singleton AND c.pg_version=p.deployed_pg_version
    WHERE e.schema=current_schema() AND e.request_mode='www' AND e.origin=a_mcp_ui_resource.origin
      AND a_runtime_site_ref(e.site_id)=ctx.site AND p.deploy_version>0 AND c.pg_version>0;
    IF entry.id IS NULL THEN RETURN NULL; END IF;
    SELECT e.origin INTO frame_origin FROM app.entity_root_entry_point e
    JOIN a_runtime_site_publication p ON p.entry_point_id=e.id AND p.bundle_id=e.secret
    JOIN a_runtime_publication c ON c.singleton AND c.pg_version=p.deployed_pg_version
    WHERE e.id=entry.id AND a_runtime_site_ref(e.site_id)::text=ui->>'frameSite'
      AND EXISTS(SELECT FROM app.entity_root_entry_point_file f
        WHERE f.entry_point_id=e.id AND f.bundle_id=e.secret AND f.name='/index.html' AND NOT f.secret);
    IF frame_origin IS NULL OR ui->>'framePath' IS NULL
      OR ui->>'framePath' !~ '^/[a-z0-9][a-z0-9/?.=&_-]*$' OR position('..' in ui->>'framePath')>0
      OR length(ui->>'framePath')>300 THEN RETURN NULL; END IF;
    frame_url:=frame_origin||(ui->>'framePath');
    -- No application code, identity decisions or tool handling in the outer frame.
    -- The exact child origin and WindowProxy delimit this transparent relay.
    html:='<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}iframe{width:100%;height:720px;border:0;display:block}</style></head><body>'
      ||'<iframe id="site" title="'||replace(replace(replace(replace(ui->>'description','&','&amp;'),'"','&quot;'),'<','&lt;'),'>','&gt;')
      ||'" src="'||replace(frame_url,'&','&amp;')||'"></iframe><script>(()=>{'
      ||'const f=document.getElementById("site"),o='||to_json(frame_origin)::text||';let ready=false;const pending=[];'
      ||'addEventListener("message",e=>{if(e.source===f.contentWindow&&e.origin===o){'
      ||'if(e.data?.method==="ui/notifications/size-changed"&&Number.isFinite(e.data.params?.height)&&e.data.params.height>0)f.style.height=Math.ceil(e.data.params.height)+"px";'
      ||'parent.postMessage(e.data,"*",Array.from(e.ports));if(!ready){ready=true;for(const m of pending)f.contentWindow.postMessage(m.data,o,m.ports);pending.length=0;}}'
      ||'else if(e.source===parent){if(ready)f.contentWindow.postMessage(e.data,o,Array.from(e.ports));else if(pending.length<64)pending.push({data:e.data,ports:Array.from(e.ports)});}});'
      ||'})();</script></body></html>';
    RETURN jsonb_build_object('uri',ui->>'uri','mimeType','text/html;profile=mcp-app','text',html,
      '_meta',jsonb_build_object('ui',jsonb_build_object('prefersBorder',true,
        'csp',jsonb_build_object('connectDomains','[]'::jsonb,'resourceDomains','[]'::jsonb,'frameDomains',jsonb_build_array(frame_origin))),
        'openai/widgetCSP',jsonb_build_object('connect_domains','[]'::jsonb,'resource_domains','[]'::jsonb,'frame_domains',jsonb_build_array(frame_origin))));
END; $$;
REVOKE ALL ON FUNCTION a_mcp_ui_resource(a_ctx,text,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_mcp_exchange(IN ctx a_ctx, IN request site_http_request, OUT response site_http_response)
LANGUAGE plpgsql AS $$
DECLARE
    headers jsonb := request.headers$::jsonb;
    resource_path text;
    issuer text;
    definition jsonb;
    raw json;
    message jsonb;
    id jsonb;
    method text;
    refusal text;
    result jsonb;
    data jsonb;
    admission a_result := ROW(false,ARRAY[]::text[],false)::a_result;
    auth_response a_auth_http_response;
    service_entry app.entity_root_entry_point;
    parameters jsonb;
    ui jsonb;
BEGIN
    response.status$ := 200;
    response.headers$ := '{"Cache-Control":"no-store","Content-Type":"application/json"}';
    response.body$ := '';
    response.cookies$ := '[]';
    IF NOT a_mcp_enabled() THEN
        response.status$ := 503;
        response.body$ := '{"error":"MCP is disabled for this project."}';
        RETURN;
    END IF;
    IF ctx.proc = 'protected_http' THEN
        SELECT e.auth_origin INTO STRICT issuer FROM app.entity_schema e WHERE e.id=current_schema();
        IF headers ? 'origin' AND headers ->> 'origin' IS DISTINCT FROM request.origin$ THEN
            response.status$ := 403; response.body$ := '{"error":"invalid_request"}'; RETURN;
        END IF;
        IF ctx.request_mode='auth' THEN
            IF request.origin$ IS DISTINCT FROM issuer THEN response.status$:=404; RETURN; END IF;
            IF request.path$='/.well-known/oauth-authorization-server' THEN
                IF request.method$<>'GET' THEN response.status$:=405; response.headers$:=(response.headers$::jsonb||'{"Allow":"GET"}')::text; RETURN; END IF;
                IF request.query$<>'' THEN response.status$:=400; RETURN; END IF;
                response.body$:=jsonb_build_object('issuer',issuer,'authorization_endpoint',issuer||'/api/oauth/authorize',
                    'token_endpoint',issuer||'/api/oauth/token','revocation_endpoint',issuer||'/api/oauth/revoke',
                    'revocation_endpoint_auth_methods_supported',jsonb_build_array('none'),'response_types_supported',jsonb_build_array('code'),
                    'grant_types_supported',jsonb_build_array('authorization_code'),'code_challenge_methods_supported',jsonb_build_array('S256'),
                    'token_endpoint_auth_methods_supported',jsonb_build_array('none'),'scopes_supported',jsonb_build_array('mcp:call'),
                    'authorization_response_iss_parameter_supported',true)::text; RETURN;
            ELSIF request.path$='/api/oauth/authorize' THEN
                CALL a_begin_auth_http_authorization(issuer,request.method$,request.query$,auth_response);
                response.status$:=auth_response.status; response.headers$:=auth_response.headers::text;
                response.body$:=auth_response.body; response.cookies$:=to_jsonb(auth_response.cookies)::text; RETURN;
            ELSIF request.path$='/api/oauth/token' THEN
                IF request.method$<>'POST' THEN response.status$:=405;
                    response.headers$:=(response.headers$::jsonb||'{"Allow":"POST"}')::text; RETURN; END IF;
                parameters:=a_auth_form_decode(request.body$);
                service_entry:=a_auth_resource_entry(parameters->>'resource');
                IF service_entry.id IS NULL THEN response.status$:=400; response.body$:='{"error":"invalid_target"}'; RETURN; END IF;
                IF request.query$<>'' THEN response.status$:=400; response.body$:='{"error":"invalid_request"}'; RETURN; END IF;
                CALL a_exchange_auth_http_token(service_entry.site_id,service_entry.request_mode::text,parameters->>'resource',
                    request.method$,headers->>'content-type',headers->>'authorization',request.body$,auth_response);
                response.status$:=auth_response.status; response.headers$:=auth_response.headers::text;
                response.body$:=auth_response.body; response.cookies$:=to_jsonb(auth_response.cookies)::text; RETURN;
            ELSIF request.path$='/api/oauth/revoke' THEN
                IF request.method$<>'POST' THEN response.status$:=405;
                    response.headers$:=(response.headers$::jsonb||'{"Allow":"POST"}')::text; RETURN; END IF;
                IF request.query$<>'' THEN response.status$:=400; response.body$:='{"error":"invalid_request"}'; RETURN; END IF;
                parameters:=a_auth_form_decode(request.body$);
                service_entry:=a_auth_resource_entry((SELECT c.resource FROM a_auth_oauth_client c
                    WHERE c.client_id=parameters->>'client_id'));
                IF service_entry.id IS NULL THEN response.status$:=400; response.body$:='{"error":"invalid_client"}'; RETURN; END IF;
                CALL a_revoke_auth_http_token(service_entry.site_id,service_entry.request_mode::text,
                    service_entry.origin||'/api/runtime-mcp/open-ai',request.method$,headers->>'content-type',headers->>'authorization',
                    request.body$,auth_response);
                response.status$:=auth_response.status; response.headers$:=auth_response.headers::text;
                response.body$:=auth_response.body; response.cookies$:=to_jsonb(auth_response.cookies)::text; RETURN;
            END IF;
            response.status$:=404; RETURN;
        END IF;
        response.status$ := 404; RETURN;
    END IF;
    IF request.path$ IN ('/api/runtime-mcp/open-ai','/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai') THEN resource_path := '/api/runtime-mcp/open-ai';
    ELSE response.status$ := 404; RETURN;
    END IF;
    IF request.query$ <> '' THEN response.status$ := 400; response.body$ := '{"error":"Query identity is unsupported"}'; RETURN; END IF;
    IF headers ? 'origin' AND headers ->> 'origin' IS DISTINCT FROM request.origin$ THEN response.status$ := 403; RETURN; END IF;
    definition := a_api_definition(ctx.site);
    IF definition IS NULL THEN response.status$ := 404; RETURN; END IF;
    SELECT rtrim(e.auth_origin,'/') INTO issuer FROM app.entity_schema e WHERE e.id = current_schema();
    IF issuer IS NULL OR issuer = '' THEN
        response.status$ := 503; response.body$ := '{"error":"Authentication origin is not configured"}'; RETURN;
    END IF;
    IF request.path$ LIKE '/.well-known/%' THEN
        IF request.method$ <> 'GET' THEN
            response.status$ := 405; response.headers$ := (response.headers$::jsonb || '{"Allow":"GET"}'::jsonb)::text; RETURN;
        END IF;
        response.body$ := jsonb_build_object('resource',request.origin$ || resource_path,
            'authorization_servers',jsonb_build_array(issuer),'scopes_supported',jsonb_build_array('mcp:call'),
            'bearer_methods_supported',jsonb_build_array('header'))::text; RETURN;
    END IF;
    IF ctx.email IS NULL OR ctx.email = '<undefined>' OR ctx.session_id IS NULL OR ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref THEN
        response.status$ := 401;
        response.headers$ := (response.headers$::jsonb || jsonb_build_object('WWW-Authenticate',
            'Bearer error="invalid_token", resource_metadata="' || request.origin$ || '/.well-known/oauth-protected-resource' || resource_path || '", scope="mcp:call"'))::text;
        IF request.method$ = 'POST' AND pg_input_is_valid(request.body$, 'jsonb') THEN
            message := request.body$::jsonb;
            IF message->>'method' = 'tools/call' AND EXISTS (
                SELECT FROM jsonb_array_elements(definition->'operations') t WHERE t->>'name' = message#>>'{params,name}'
            ) THEN
                refusal := a_mcp_tool_refusal(ctx, message#>>'{params,name}');
            END IF;
        END IF;
        response.body$ := CASE WHEN refusal IS NULL THEN '{"error":"invalid_token"}'
            ELSE jsonb_build_object('error','invalid_token','error_description',refusal)::text END;
        RETURN;
    END IF;
    IF request.method$ <> 'POST' THEN
        response.status$ := 405;
        response.headers$ := (response.headers$::jsonb || '{"Allow":"POST"}'::jsonb)::text; RETURN;
    END IF;
    IF headers ? 'mcp-protocol-version' AND headers ->> 'mcp-protocol-version' NOT IN ('2025-03-26','2025-06-18','2025-11-25') THEN
        response.status$ := 400; response.body$ := '{"error":"Unsupported MCP protocol version"}'; RETURN;
    END IF;
    BEGIN raw := request.body$::json; message := raw::jsonb;
    EXCEPTION WHEN data_exception THEN
        response.status$ := 400; response.body$ := a_mcp_error(NULL,-32700,'Invalid JSON-RPC message')::text; RETURN;
    END;
    IF json_typeof(raw) IS DISTINCT FROM 'object' THEN
        response.status$ := 400; response.body$ := a_mcp_error(NULL,-32600,'Invalid JSON-RPC request')::text; RETURN;
    END IF;
    IF EXISTS (SELECT key FROM json_each(raw) GROUP BY key HAVING count(*) > 1) THEN
        response.status$ := 400; response.body$ := a_mcp_error(NULL,-32600,'Duplicate request fields')::text; RETURN;
    END IF;
    id := message -> 'id'; method := message ->> 'method';
    IF message ->> 'jsonrpc' IS DISTINCT FROM '2.0' OR jsonb_typeof(message -> 'method') IS DISTINCT FROM 'string'
        OR (message ? 'id' AND (jsonb_typeof(id) NOT IN ('string','number') OR length(id::text) > 128)) THEN
        response.status$ := 400; response.body$ := a_mcp_error(NULL,-32600,'Invalid JSON-RPC request')::text; RETURN;
    END IF;
    IF NOT message ? 'id' THEN
        IF method = 'notifications/initialized' THEN response.status$ := 202;
        ELSE response.status$ := 400; response.body$ := a_mcp_error(NULL,-32600,'Unsupported notification')::text; END IF;
        RETURN;
    END IF;
    CASE method
        WHEN 'initialize' THEN
            result := jsonb_build_object('protocolVersion','2025-11-25','capabilities',
                jsonb_build_object('tools',jsonb_build_object('listChanged',false))
                || CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(definition->'operations') tool WHERE tool ? 'ui')
                    THEN jsonb_build_object('resources',jsonb_build_object('subscribe',false,'listChanged',false)) ELSE '{}'::jsonb END,
                'serverInfo',jsonb_build_object('name',current_schema(),'version','1.0'));
        WHEN 'ping' THEN result := '{}';
        WHEN 'tools/list' THEN
            SELECT jsonb_build_object('tools',jsonb_agg(jsonb_build_object('name',tool -> 'name','description',tool -> 'description',
                'inputSchema',tool -> 'input' -> 'schema','outputSchema',tool -> 'output' -> 'schema',
                '_meta',jsonb_build_object('securitySchemes',jsonb_build_array(jsonb_build_object('type','oauth2','scopes',jsonb_build_array('mcp:call'))))
                    || CASE WHEN tool ? 'ui' THEN jsonb_build_object('ui',jsonb_build_object('resourceUri',tool->'ui'->>'uri'))
                        WHEN tool->'appOnly'='true'::jsonb THEN jsonb_build_object('ui',jsonb_build_object('visibility',jsonb_build_array('app')))
                        ELSE '{}'::jsonb END)
                || CASE WHEN tool ? 'annotations' THEN jsonb_build_object('annotations',tool->'annotations') ELSE '{}'::jsonb END))
            INTO result FROM jsonb_array_elements(definition -> 'operations') tool;
        WHEN 'resources/list' THEN
            SELECT jsonb_build_object('resources',ARRAY(SELECT DISTINCT jsonb_build_object('uri',tool->'ui'->>'uri',
                'name',tool->'ui'->>'description','mimeType','text/html;profile=mcp-app')
                FROM jsonb_array_elements(definition->'operations') tool WHERE tool ? 'ui')) INTO result;
        WHEN 'resources/read' THEN
            IF jsonb_typeof(message->'params') IS DISTINCT FROM 'object'
                OR jsonb_typeof(message->'params'->'uri') IS DISTINCT FROM 'string'
                OR EXISTS (SELECT key FROM json_each(raw->'params') GROUP BY key HAVING count(*)>1) THEN
                response.body$:=a_mcp_error(id,-32602,'A resource URI is required')::text; RETURN;
            END IF;
            SELECT tool->'ui' INTO ui FROM jsonb_array_elements(definition->'operations') tool
            WHERE tool->'ui'->>'uri'=message->'params'->>'uri' LIMIT 1;
            IF ui IS NULL THEN response.body$:=a_mcp_error(id,-32001,'Unknown resource')::text; RETURN; END IF;
            data:=a_mcp_ui_resource(ctx,request.origin$,ui);
            IF data IS NULL THEN response.body$:=a_mcp_error(id,-32002,'The API UI bundle is not published for this configuration version')::text; RETURN; END IF;
            result:=jsonb_build_object('contents',jsonb_build_array(data));
        WHEN 'tools/call' THEN
            IF jsonb_typeof(message -> 'params') IS DISTINCT FROM 'object'
                OR jsonb_typeof(message -> 'params' -> 'name') IS DISTINCT FROM 'string'
                OR jsonb_typeof(message -> 'params' -> 'arguments') IS DISTINCT FROM 'object' THEN
                response.body$ := a_mcp_error(id,-32602,'Tool name and object arguments are required')::text; RETURN;
            END IF;
            IF EXISTS (SELECT key FROM json_each(raw -> 'params') GROUP BY key HAVING count(*) > 1)
                OR EXISTS (SELECT key FROM json_each(raw -> 'params' -> 'arguments') GROUP BY key HAVING count(*) > 1) THEN
                response.body$ := a_mcp_error(id,-32602,'Duplicate tool argument fields')::text; RETURN;
            END IF;
            IF EXISTS (SELECT FROM jsonb_array_elements(definition->'operations') t WHERE t->>'name' = message#>>'{params,name}') THEN
                refusal := a_mcp_tool_refusal(ctx, message#>>'{params,name}');
                IF refusal IS NOT NULL THEN
                    response.body$ := jsonb_build_object('jsonrpc','2.0','id',id,'result',jsonb_build_object('isError',true,
                        'content',jsonb_build_array(jsonb_build_object('type','text','text',refusal))))::text;
                    RETURN;
                END IF;
            END IF;
            IF EXISTS(SELECT FROM jsonb_array_elements(definition->'operations') t
                WHERE t->>'name'=message->'params'->>'name' AND t->'ui' ? 'frameView')
                AND (jsonb_typeof(message#>'{params,_meta,openai/session}') IS DISTINCT FROM 'string'
                    OR length(message#>>'{params,_meta,openai/session}') NOT BETWEEN 1 AND 512) THEN
                response.body$:=a_mcp_error(id,-32602,'ChatGPT conversation metadata is required for widget replacement')::text; RETURN;
            END IF;
            BEGIN
                CALL a_api_dispatch(ctx,admission,message -> 'params' ->> 'name',message -> 'params' -> 'arguments',data);
            EXCEPTION WHEN invalid_parameter_value THEN
                response.body$ := a_mcp_error(id,-32602,'Invalid tool name or arguments')::text; RETURN;
            WHEN others THEN
                -- A failed configuration operation is an explicit MCP error result, never a successful acknowledgement.
                response.body$ := jsonb_build_object('jsonrpc','2.0','id',id,'result',jsonb_build_object('isError',true,
                    'content',jsonb_build_array(jsonb_build_object('type','text','text','The configuration operation failed'))))::text; RETURN;
            END;
            IF a_hook_pending(ctx) IS NOT NULL THEN RETURN; END IF;
            IF admission.failed THEN
                result := jsonb_build_object('isError',true,'content',jsonb_build_array(jsonb_build_object('type','text','text','The configuration refused this operation')));
            ELSE
                result := jsonb_build_object('structuredContent',data,'content',jsonb_build_array(jsonb_build_object('type','text','text',data::text)));
                IF EXISTS(SELECT FROM jsonb_array_elements(definition->'operations') t
                    WHERE t->>'name'=message->'params'->>'name' AND t->'ui' ? 'frameView') THEN
                    result:=result||jsonb_build_object('_meta',jsonb_build_object('r1/widgetOpening',
                        a_mcp_next_widget_opening(ctx,message#>>'{params,_meta,openai/session}')));
                END IF;
            END IF;
        ELSE response.body$ := a_mcp_error(id,-32601,'Unknown MCP method')::text; RETURN;
    END CASE;
    response.body$ := jsonb_build_object('jsonrpc','2.0','id',id,'result',result)::text;
END; $$;
REVOKE ALL ON FUNCTION a_mcp_error(jsonb,integer,text) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_mcp_exchange(a_ctx,site_http_request,site_http_response) FROM PUBLIC,r1_runtime;
-- Optional embedded auth: only public request selectors cross MCP; proof stays in the initiating browser.
CREATE TABLE IF NOT EXISTS a_auth_embedded_request (
    id uuid PRIMARY KEY, session_id uuid UNIQUE NOT NULL, proof_hash bytea NOT NULL CHECK(octet_length(proof_hash)=32),
    entry_id integer NOT NULL, origin text NOT NULL, site_id smallint NOT NULL,
    source_entry integer NOT NULL, source_site smallint NOT NULL, view_ref uuid NOT NULL,
    expires_at timestamptz NOT NULL, source_session uuid, owner uuid,
    CHECK((source_session IS NULL)=(owner IS NULL))
);
REVOKE ALL ON a_auth_embedded_request FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_begin_embedded_auth(input jsonb, OUT data jsonb)
LANGUAGE plpgsql AS $$
DECLARE target app.entity_root_entry_point; source_entry integer; source_site smallint; allowed_view uuid;
 request_id uuid:=gen_random_uuid(); browser_session uuid:=a_uuid_v7('0002');
BEGIN
 IF NOT a_mcp_enabled() THEN RAISE EXCEPTION 'MCP is disabled for this project.'; END IF;
 IF NOT a_configuration_is_published() OR input->>'request_mode' IS DISTINCT FROM 'www'
 OR input->>'nonce' IS NULL OR input->>'nonce' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
 RAISE EXCEPTION 'Invalid embedded authentication start'; END IF;
 SELECT e.* INTO STRICT target FROM app.entity_root_entry_point e
 JOIN a_runtime_site_publication p ON p.entry_point_id=e.id AND p.bundle_id=e.secret
 JOIN a_runtime_publication r ON r.singleton AND r.pg_version=p.deployed_pg_version
 WHERE e.id=(input->>'entry_point_id')::integer AND e.schema=current_schema() AND e.request_mode='www'
 AND e.site_id=(input->>'site_id')::smallint AND e.origin=input->>'browser_origin' AND e.origin ~ '^https://[a-z0-9.-]+$';
 SELECT e.id,e.site_id,(t->'ui'->>'frameView')::uuid INTO STRICT source_entry,source_site,allowed_view
 FROM app.entity_root_entry_point e
 JOIN a_runtime_site_publication p ON p.entry_point_id=e.id AND p.bundle_id=e.secret
 JOIN a_runtime_publication r ON r.singleton AND r.pg_version=p.deployed_pg_version
 CROSS JOIN LATERAL jsonb_array_elements(a_api_definition(a_runtime_site_ref(e.site_id))->'operations') t
 WHERE e.schema=current_schema() AND e.request_mode='www' AND t->'ui'->>'frameSite'=a_runtime_site_ref(target.site_id)::text
 AND e.id=target.id AND t->'ui' ? 'frameView';
 INSERT INTO a_auth_embedded_request VALUES(request_id,browser_session,sha256(convert_to(input->>'nonce','UTF8')),
 target.id,target.origin,target.site_id,source_entry,source_site,allowed_view,clock_timestamp()+interval '1 minute',NULL,NULL);
 data:=jsonb_build_object('request_id',request_id,'session_id',browser_session);
END $$;

CREATE OR REPLACE PROCEDURE a_approve_embedded_auth(ctx a_ctx, request_id uuid, INOUT result a_result)
LANGUAGE plpgsql AS $$
DECLARE w a_auth_embedded_request; ticket_version integer;
BEGIN
 IF NOT a_mcp_enabled() THEN RAISE EXCEPTION 'MCP is disabled for this project.'; END IF;
 SELECT * INTO w FROM a_auth_embedded_request WHERE id=request_id FOR UPDATE;
 IF w.id IS NULL OR w.expires_at<clock_timestamp() OR ctx.request_mode IS DISTINCT FROM 'www'
 OR ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref OR ctx.session_id IS NULL
 OR ctx.site IS DISTINCT FROM a_runtime_site_ref(w.source_site)
 OR NOT EXISTS(SELECT FROM a_auth_session s JOIN a_auth_oauth_request q ON q.session_id=s.id
 WHERE s.id=ctx.session_id AND s.owner=ctx.real_user_ref AND s.site_id=w.source_site AND s.expire>clock_timestamp()
 AND q.resource=(SELECT origin||'/api/runtime-mcp/open-ai' FROM app.entity_root_entry_point WHERE id=w.source_entry))
 OR (w.owner IS NOT NULL AND (w.owner IS DISTINCT FROM ctx.real_user_ref OR w.source_session IS DISTINCT FROM ctx.session_id)) THEN
 CALL a_log_error(result.msg,result.failed,'Embedded authentication request is invalid or expired.'); RETURN; END IF;
 SELECT u.version INTO STRICT ticket_version FROM a_auth_user u WHERE u.id=ctx.real_user_ref;
 UPDATE a_auth_embedded_request SET source_session=ctx.session_id,owner=ctx.real_user_ref WHERE id=request_id;
 IF NOT a_auth_session_binding_allowed(w.session_id) THEN RAISE EXCEPTION 'Embedded source binding is invalid'; END IF;
 IF NOT EXISTS(SELECT FROM a_auth_session WHERE id=w.session_id) THEN
 INSERT INTO a_auth_session(id,owner,site_id,bootstrap_hash,bootstrap_expire,expire,version)
 VALUES(w.session_id,ctx.real_user_ref,w.site_id,w.proof_hash,w.expires_at,clock_timestamp()+interval '30 days',ticket_version);
 ELSE
 IF NOT EXISTS(SELECT FROM a_auth_session WHERE id=w.session_id AND owner=ctx.real_user_ref AND site_id=w.site_id AND version=ticket_version) THEN
 RAISE EXCEPTION 'Embedded session identity conflict'; END IF;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION a_auth_bootstrap_target_allowed(bootstrap varchar, entry integer, origin varchar) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM a_auth_embedded_request WHERE session_id::text=split_part(bootstrap,':',1))
 OR EXISTS(SELECT FROM a_auth_embedded_request WHERE session_id::text=split_part(bootstrap,':',1)
 AND entry_id=entry AND a_auth_embedded_request.origin=a_auth_bootstrap_target_allowed.origin);
$$;
CREATE OR REPLACE FUNCTION a_auth_session_cookie_kind(session uuid) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN EXISTS(SELECT FROM a_auth_embedded_request WHERE session_id=session) THEN 'embedded' ELSE 'browser' END;
$$;
CREATE OR REPLACE FUNCTION a_auth_session_request_allowed(ctx a_ctx, request jsonb) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM a_auth_embedded_request w WHERE w.session_id=ctx.session_id)
 OR EXISTS(SELECT FROM a_auth_embedded_request w WHERE w.session_id=ctx.session_id
 AND w.owner=ctx.real_user_ref AND ctx.current_user_ref=ctx.real_user_ref AND ctx.site=a_runtime_site_ref(w.site_id)
 -- The connected Member uses ordinary native form operations; their site/operation/RLS guards still apply.
 AND a_auth_session_binding_allowed(w.session_id));
$$;
REVOKE ALL ON PROCEDURE a_begin_embedded_auth(jsonb,jsonb),a_approve_embedded_auth(a_ctx,uuid,a_result) FROM PUBLIC,r1_runtime;
