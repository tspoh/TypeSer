-- Raw HTTP admission and typed CustomTrigger delivery. No protocol-specific parsing.
-- A configuration may replace these typed hooks in its pre-policy installation.
CREATE OR REPLACE FUNCTION a_site_http_route_policy(site smallint, mode text, target text,
    method text, path text, origin text) RETURNS a_site_http_policy LANGUAGE sql STABLE AS $policy$
    SELECT ROW('bearer',false,target,origin || path)::a_site_http_policy;
$policy$;
REVOKE ALL ON FUNCTION a_site_http_route_policy(smallint,text,text,text,text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_site_http_route_refusal(site smallint, mode text, target text,
    method text, path text, origin text) RETURNS a_site_http_refusal LANGUAGE sql STABLE AS $refusal$
    SELECT ROW(NULL::integer,NULL::text)::a_site_http_refusal;
$refusal$;
REVOKE ALL ON FUNCTION a_site_http_route_refusal(smallint,text,text,text,text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_call_site_api(IN site smallint, IN mode text, IN target text, IN request jsonb,
    IN hook_id uuid, IN transport jsonb, IN claim_only boolean, OUT output jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    ctx a_ctx;
    result a_result := ROW(false,ARRAY[]::text[],false)::a_result;
    headers jsonb;
    token text;
    admitted uuid;
    clean_request jsonb;
    data jsonb;
    policy a_site_http_policy;
    refusal a_site_http_refusal;
BEGIN
    IF mode IS NULL OR mode NOT IN ('www','corp','dev','auth') OR site IS NULL OR site NOT BETWEEN 1 AND 7 THEN
        RAISE EXCEPTION 'Invalid site API authority';
    END IF;
    IF NOT a_configuration_is_published() THEN
        output := jsonb_build_object('status',503,'headers',jsonb_build_object('Cache-Control','no-store'),
            'body','DBA1 must initialize the system with Save to PG before other users can sign in.'); RETURN;
    END IF;
    IF jsonb_typeof(request) IS DISTINCT FROM 'object' OR NOT request ?& ARRAY['method','path','query','origin','headers','body']
        OR (SELECT count(*) FROM jsonb_object_keys(request)) <> 6
        OR EXISTS (SELECT FROM jsonb_each(request) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string')
        OR octet_length(request ->> 'body') > 32768 OR octet_length(request ->> 'headers') > 16384
        OR length(request ->> 'method') > 32 OR length(request ->> 'path') > 2048
        OR length(request ->> 'origin') > 2048 OR length(request ->> 'query') > 8192 THEN
        RAISE EXCEPTION 'Invalid bounded HTTP request';
    END IF;
    headers := (request ->> 'headers')::jsonb;
    IF jsonb_typeof(headers) IS DISTINCT FROM 'object' OR
        EXISTS (SELECT FROM jsonb_each(headers) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string') THEN
        RAISE EXCEPTION 'Invalid HTTP request headers';
    END IF;
    -- The Java HTTP boundary lower-cases names; reject aliases that could evade sanitization.
    IF EXISTS (SELECT FROM jsonb_object_keys(headers) AS header(name) WHERE header.name <> lower(header.name)) THEN
        RAISE EXCEPTION 'HTTP header names must be normalized';
    END IF;
    policy := a_site_http_route_policy(site,mode,target,request ->> 'method',request ->> 'path',request ->> 'origin');
    IF policy IS NULL OR policy.credential IS NULL OR policy.protected IS NULL OR policy.target IS NULL
        OR policy.resource IS NULL THEN RAISE EXCEPTION 'Incomplete typed HTTP route policy'; END IF;
    refusal := a_site_http_route_refusal(site,mode,target,request ->> 'method',request ->> 'path',request ->> 'origin');
    IF refusal IS NOT NULL AND (refusal.status IS NOT NULL OR refusal.reason IS NOT NULL) THEN
        IF refusal.status IS NULL OR refusal.status NOT BETWEEN 400 AND 599
            OR refusal.reason IS NULL OR refusal.reason = '' THEN
            RAISE EXCEPTION 'Incomplete typed HTTP route refusal';
        END IF;
        IF hook_id IS NOT NULL OR transport IS NOT NULL OR claim_only THEN
            RAISE EXCEPTION 'Refused HTTP route cannot use a hook continuation';
        END IF;
        ctx.site := a_runtime_site_ref(site);
        IF a_site_api_trigger_name(ctx,policy.target) IS NULL THEN
            output:=jsonb_build_object('status',404,'headers','{}'::jsonb,'body','','cookies','[]'::jsonb); RETURN;
        END IF;
        output := jsonb_build_object(
            'status',refusal.status,
            'headers',jsonb_build_object('Cache-Control','no-store','Content-Type','application/json'),
            'body',jsonb_build_object('error',refusal.reason)::text,
            'cookies','[]'::jsonb
        );
        RETURN;
    END IF;
    IF policy.protected THEN
        IF policy.credential <> 'none' OR hook_id IS NOT NULL OR transport IS NOT NULL OR claim_only THEN
            RAISE EXCEPTION 'Protected local HTTP exchange cannot use a hook continuation';
        END IF;
        -- Bounded auth wire data stays ephemeral. No a_hook_enter/finish,
        -- request correlation, business identity or durable terminal is created.
        ctx.proc := 'protected_http'; ctx.is_debug := false; ctx.request_mode := mode::a_request_mode_enum;
        ctx.site := a_runtime_site_ref(site); ctx.dispatch_target := policy.target;
        CALL a_set_user_context(ctx);
        CALL a_site_api_dispatch(ctx,result,policy.target,request,data);
        IF result.failed OR a_hook_pending(ctx) IS NOT NULL THEN
            RAISE EXCEPTION 'Protected HTTP handler cannot fail or yield through application hooks';
        END IF;
        IF jsonb_typeof(data) IS DISTINCT FROM 'object' OR jsonb_typeof(data -> 'status') IS DISTINCT FROM 'number'
            OR (data ->> 'status') !~ '^[1-5][0-9]{2}$' OR jsonb_typeof(data -> 'headers') IS DISTINCT FROM 'object'
            OR jsonb_typeof(data -> 'body') IS DISTINCT FROM 'string' OR octet_length(data ->> 'body') > 65536 THEN
            RAISE EXCEPTION 'Invalid protected configuration HTTP response';
        END IF;
        PERFORM a_check_http_cookie_commands(data -> 'cookies',mode='auth');
        output := data; RETURN;
    END IF;
    IF mode='auth' THEN
        output:=jsonb_build_object('status',404,'headers','{}'::jsonb,'body','','cookies','[]'::jsonb); RETURN;
    END IF;
    IF policy.credential <> 'bearer' THEN RAISE EXCEPTION 'Unsupported durable HTTP credential policy'; END IF;
    -- Credential ownership is configuration-local and site-bound, exactly as for browser sessions.
    -- Raw credentials never enter durable hook request/state, callbacks or application handlers.
    token := headers ->> 'authorization';
    IF token ~* '^Bearer [!-~]+$' AND length(substr(token,8)) BETWEEN 32 AND 2048 THEN
        admitted := a_auth_session_user(encode(sha256(convert_to(substr(token,8),'UTF8')),'hex')::varchar,
            site,mode::varchar,policy.resource);
    END IF;
    IF token IS NOT NULL AND admitted IS NULL THEN
        -- A supplied invalid credential is a refusal, never a visitor request.
        output := jsonb_build_object('status',401,'headers',jsonb_build_object(
            'Cache-Control','no-store','Content-Type','application/json',
            'WWW-Authenticate','Bearer error="invalid_token"'),
            'body','{"error":"invalid_token"}');
        RETURN;
    END IF;
    ctx.proc := 'custom_trigger'; ctx.is_debug := false; ctx.request_mode := mode::a_request_mode_enum;
    ctx.request_id := gen_random_uuid();
    ctx.site := a_runtime_site_ref(site);
    ctx.dispatch_target := a_site_api_trigger_name(ctx,policy.target);
    IF ctx.dispatch_target IS NULL THEN
        output:=jsonb_build_object('status',404,'headers','{}'::jsonb,'body','','cookies','[]'::jsonb); RETURN;
    END IF;
    IF admitted IS NULL THEN
        SELECT id,email INTO STRICT ctx.real_user_ref,ctx.email FROM a_auth_user WHERE email = '<undefined>';
    ELSE
        SELECT id,email INTO STRICT ctx.real_user_ref,ctx.email FROM a_auth_user WHERE id = admitted;
        SELECT id INTO STRICT ctx.session_id FROM a_auth_session
            WHERE token_hash = sha256(convert_to(substr(token,8),'UTF8')) AND site_id = site AND owner = admitted;
    END IF;
    ctx.current_user_ref := ctx.real_user_ref;
    CALL a_set_user_context(ctx);
    CALL a_run_on_user_request_triggers(ctx,result);
    IF result.failed THEN
        ROLLBACK;
        output:=jsonb_build_object('status',403,'headers',jsonb_build_object('Cache-Control','no-store','Content-Type','application/json'),
            'body',jsonb_build_object('error','access_denied','messages',a_client_messages(result.msg,false))::text,'cookies','[]'::jsonb);
        RETURN;
    END IF;
    clean_request := request || jsonb_build_object('headers',(headers - 'authorization' - 'cookie'
        - 'x-secret' - 'x-r1-origin' - 'proxy-authorization')::text);
    CALL a_hook_enter(ctx,clean_request);
    IF hook_id IS NULL THEN
        CALL a_hook_recover(ctx,output);
    ELSE
        CALL a_hook_transition(ctx,hook_id,transport,claim_only,output);
    END IF;
    IF output IS NOT NULL THEN
        IF output ? 'receipt_token' OR output ? 'status' THEN RETURN; END IF;
        -- Generic continuation refusals have no application protocol interpretation.
        output := jsonb_build_object('status',409,'headers',jsonb_build_object('Cache-Control','no-store',
            'Content-Type','application/json'),'body',(output - 'ok')::text); RETURN;
    END IF;
    CALL a_site_api_dispatch(ctx,result,policy.target,clean_request,data);
    IF result.failed THEN RAISE EXCEPTION 'Configuration HTTP handler failed: %',result.msg; END IF;
    output := a_hook_pending(ctx);
    IF output IS NULL THEN
        IF jsonb_typeof(data) IS DISTINCT FROM 'object' OR jsonb_typeof(data -> 'status') IS DISTINCT FROM 'number'
            OR (data ->> 'status') !~ '^[1-5][0-9]{2}$' OR jsonb_typeof(data -> 'headers') IS DISTINCT FROM 'object'
            OR jsonb_typeof(data -> 'body') IS DISTINCT FROM 'string' OR octet_length(data ->> 'body') > 65536 THEN
            RAISE EXCEPTION 'Invalid bounded configuration HTTP response';
        END IF;
        output := data;
    END IF;
    IF NOT output ? '$pg_hook' THEN PERFORM a_check_http_cookie_commands(output -> 'cookies',false); END IF;
    IF hook_id IS NOT NULL AND NOT claim_only THEN
        UPDATE a_hook SET consumed_output = output WHERE a_hook.hook_id = a_call_site_api.hook_id;
    END IF;
    CALL a_hook_finish(ctx,output);
END; $$;
REVOKE ALL ON PROCEDURE a_call_site_api(smallint,text,text,jsonb,uuid,jsonb,boolean,jsonb) FROM PUBLIC,r1_runtime;
