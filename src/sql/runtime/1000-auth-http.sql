-- Protected OAuth wire helpers. Their inputs/outputs must never enter the
-- ordinary application dispatcher, hook ledger, debug output or event log.
-- Registered route authority is supplied separately by the protected transport.
CREATE OR REPLACE FUNCTION a_auth_form_decode(input text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $auth_form$
DECLARE
    pair text;
    component text;
    components text[];
    decoded text[];
    bytes bytea;
    character text;
    position integer;
    parsed jsonb := '{}';
BEGIN
    IF input IS NULL OR octet_length(input) > 8192 OR input = '' THEN RETURN NULL; END IF;
    FOREACH pair IN ARRAY string_to_array(input,'&') LOOP
        IF pair = '' THEN RETURN NULL; END IF;
        components := CASE WHEN strpos(pair,'=') = 0 THEN ARRAY[pair,'']
            ELSE ARRAY[substr(pair,1,strpos(pair,'=')-1),substr(pair,strpos(pair,'=')+1)] END;
        decoded := ARRAY[]::text[];
        FOREACH component IN ARRAY components LOOP
            bytes := ''::bytea; position := 1;
            WHILE position <= length(component) LOOP
                character := substr(component,position,1);
                IF character = '%' THEN
                    IF substr(component,position+1,2) !~ '^[0-9A-Fa-f]{2}$' THEN RETURN NULL; END IF;
                    bytes := bytes || decode(substr(component,position+1,2),'hex'); position := position+3;
                ELSE
                    bytes := bytes || convert_to(CASE WHEN character = '+' THEN ' ' ELSE character END,'UTF8');
                    position := position+1;
                END IF;
            END LOOP;
            decoded := array_append(decoded,convert_from(bytes,'UTF8'));
        END LOOP;
        IF decoded[1] = '' OR parsed ? decoded[1] THEN RETURN NULL; END IF;
        parsed := parsed || jsonb_build_object(decoded[1],decoded[2]);
    END LOOP;
    -- RFC 6749: empty values are omitted, but duplicates are rejected first,
    -- including empty and unrecognized parameters. The byte limit bounds work.
    RETURN parsed - ARRAY(SELECT key FROM jsonb_each_text(parsed) WHERE value = '');
EXCEPTION WHEN character_not_in_repertoire OR untranslatable_character THEN RETURN NULL;
END;
$auth_form$;
REVOKE ALL ON FUNCTION a_auth_form_decode(text) FROM PUBLIC,r1_runtime;

-- Decode before projection so ignored extensions cannot hide duplicate keys.
CREATE OR REPLACE FUNCTION a_auth_authorization_parameters(input text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $auth_parameters$
DECLARE parameters jsonb;
BEGIN
    parameters := a_auth_form_decode(input);
    IF parameters IS NULL THEN RETURN NULL; END IF;
    RETURN parameters - ARRAY(SELECT name FROM jsonb_object_keys(parameters) AS p(name)
        WHERE name NOT IN ('response_type','client_id','redirect_uri','resource','state',
            'code_challenge','code_challenge_method','scope'));
END; $auth_parameters$;
REVOKE ALL ON FUNCTION a_auth_authorization_parameters(text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_auth_uri_component(input text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $auth_uri$
DECLARE bytes bytea := convert_to(input,'UTF8'); position integer; octet integer; encoded text := '';
BEGIN
    FOR position IN 0..octet_length(bytes)-1 LOOP
        octet := get_byte(bytes,position);
        IF octet BETWEEN 48 AND 57 OR octet BETWEEN 65 AND 90 OR octet BETWEEN 97 AND 122
            OR octet IN (45,46,95,126) THEN encoded := encoded || chr(octet);
        ELSE encoded := encoded || '%' || upper(lpad(to_hex(octet),2,'0')); END IF;
    END LOOP;
    RETURN encoded;
END; $auth_uri$;
REVOKE ALL ON FUNCTION a_auth_uri_component(text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_auth_resource_entry(resource text)
RETURNS app.entity_root_entry_point LANGUAGE plpgsql STABLE AS $auth_resource$
DECLARE entry app.entity_root_entry_point;
BEGIN
    SELECT e.* INTO entry FROM app.entity_root_entry_point e
    WHERE e.schema = current_schema() AND NOT e.deleted AND e.request_mode::text = 'www'
        AND e.origin || '/api/runtime-mcp/open-ai' = resource AND a_api_definition(a_runtime_site_ref(e.site_id)) IS NOT NULL;
    RETURN entry;
END; $auth_resource$;
REVOKE ALL ON FUNCTION a_auth_resource_entry(text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_auth_portal_request(input jsonb)
RETURNS a_auth_oauth_request LANGUAGE plpgsql STABLE AS $auth_portal_request$
DECLARE pending a_auth_oauth_request; entry app.entity_root_entry_point;
BEGIN
    IF input ->> 'oauth_request_id' IS NULL OR input ->> 'oauth_request_id' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        OR input ->> 'oauth_login_hash' IS NULL OR input ->> 'oauth_login_hash' !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
    SELECT q.* INTO pending FROM a_auth_oauth_request q JOIN a_auth_oauth_client c USING(client_id)
    WHERE q.id = (input ->> 'oauth_request_id')::uuid AND q.login_hash = decode(input ->> 'oauth_login_hash','hex')
        AND q.session_id IS NULL AND q.expires_at >= clock_timestamp()
        AND c.redirect_uri = q.redirect_uri AND c.resource = q.resource AND c.site_id = q.site_id
        AND c.request_mode = q.request_mode AND c.scope = q.scope
        AND EXISTS (SELECT FROM app.entity_root_entry_point e WHERE e.schema=current_schema() AND NOT e.deleted
            AND e.request_mode::text IN ('www','corp') AND e.origin = input ->> 'browser_origin');
    IF NOT FOUND THEN RETURN NULL; END IF;
    entry := a_auth_resource_entry(pending.resource);
    IF entry.id IS NULL OR entry.site_id <> pending.site_id OR entry.request_mode::text <> pending.request_mode::text
        THEN RETURN NULL; END IF;
    RETURN pending;
END; $auth_portal_request$;
REVOKE ALL ON FUNCTION a_auth_portal_request(jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_auth_portal_context(input jsonb, OUT data jsonb)
LANGUAGE plpgsql AS $auth_portal_context$
DECLARE pending a_auth_oauth_request;
BEGIN
    IF input ->> 'oauth_request_id' = '' THEN
        data := jsonb_build_object('ok',1,'delivery','browser'::a_auth_delivery,'provider_intent',''); RETURN;
    END IF;
    pending := a_auth_portal_request(input);
    IF pending.id IS NULL THEN data := '{"ok":0,"msg":["e:OAuth login request is invalid or expired."]}'; RETURN; END IF;
    data := jsonb_build_object('ok',1,'delivery','redirect'::a_auth_delivery,
        'provider_intent',pending.id::text,'client_id',pending.client_id,'resource',pending.resource);
END; $auth_portal_context$;
REVOKE ALL ON PROCEDURE a_auth_portal_context(jsonb,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_auth_callback(redirect_uri text, state text, code text, error text)
RETURNS text LANGUAGE plpgsql STABLE AS $auth_callback$
DECLARE issuer text;
BEGIN
    SELECT e.auth_origin INTO STRICT issuer FROM app.entity_schema e WHERE e.id=current_schema();
    IF strpos(redirect_uri,'#') > 0 OR (code IS NULL) = (error IS NULL) THEN
        RAISE EXCEPTION 'Invalid authorization callback response'; END IF;
    RETURN redirect_uri || CASE WHEN strpos(redirect_uri,'?') > 0 THEN '&' ELSE '?' END
        || CASE WHEN code IS NOT NULL THEN 'code=' || a_auth_uri_component(code) ELSE 'error=' || a_auth_uri_component(error) END
        || '&state=' || a_auth_uri_component(state) || '&iss=' || a_auth_uri_component(issuer);
END; $auth_callback$;
REVOKE ALL ON FUNCTION a_auth_callback(text,text,text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_begin_auth_http_authorization(
    issuer text, method text, query text, OUT response a_auth_http_response
) LANGUAGE plpgsql AS $auth_http_authorize$
DECLARE parameters jsonb; registered a_auth_oauth_client; entry app.entity_root_entry_point;
    pending_id uuid; login_secret text;
BEGIN
    response := ROW(400,'{"Cache-Control":"no-store","Pragma":"no-cache","Content-Type":"application/json","Referrer-Policy":"no-referrer"}',
        '{"error":"invalid_request"}',ARRAY[]::a_http_cookie_command[])::a_auth_http_response;
    IF method <> 'GET' THEN response.status:=405; response.headers:=response.headers||'{"Allow":"GET"}'; RETURN; END IF;
    parameters := a_auth_authorization_parameters(query);
    IF parameters IS NULL OR NOT parameters ?& ARRAY['response_type','client_id','redirect_uri','resource','state','code_challenge','code_challenge_method']
        THEN RETURN; END IF;
    SELECT c.* INTO registered FROM a_auth_oauth_client c
    WHERE c.client_id=parameters->>'client_id' AND c.redirect_uri=parameters->>'redirect_uri';
    IF NOT FOUND OR strpos(registered.redirect_uri,'#') > 0 THEN RETURN; END IF;
    IF parameters->>'response_type' <> 'code' THEN response.body:='{"error":"unsupported_response_type"}'; RETURN; END IF;
    IF parameters->>'code_challenge_method' <> 'S256' THEN RETURN; END IF;
    IF parameters->>'resource' <> registered.resource THEN response.body:='{"error":"invalid_target"}'; RETURN; END IF;
    IF parameters ? 'scope' AND parameters->>'scope' <> registered.scope THEN response.body:='{"error":"invalid_scope"}'; RETURN; END IF;
    entry := a_auth_resource_entry(registered.resource);
    IF entry.id IS NULL OR entry.site_id<>registered.site_id OR entry.request_mode::text<>registered.request_mode::text THEN
        response.body:='{"error":"invalid_target"}'; RETURN; END IF;
    login_secret := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
    CALL a_begin_auth_oauth_request(registered.client_id,registered.redirect_uri,registered.resource,
        registered.site_id,registered.request_mode::text,registered.scope,parameters->>'state',
        parameters->>'code_challenge',encode(sha256(convert_to(login_secret,'UTF8')),'hex'),pending_id);
    IF pending_id IS NULL THEN RETURN; END IF;
    response.status:=302; response.body:='';
    response.headers:=response.headers || jsonb_build_object('Location',issuer || '/' ||
        replace(encode(convert_to(entry.origin,'UTF8'),'base64'),E'\n','') || '?login_request=' || pending_id::text);
    response.cookies:=ARRAY[ROW('auth_intent','set',pending_id,login_secret,600)::a_http_cookie_command];
END; $auth_http_authorize$;
REVOKE ALL ON PROCEDURE a_begin_auth_http_authorization(text,text,text,a_auth_http_response) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_check_http_cookie_commands(commands jsonb, allowed boolean)
RETURNS a_http_cookie_command[] LANGUAGE plpgsql AS $auth_cookie_commands$
DECLARE raw jsonb; command a_http_cookie_command; checked a_http_cookie_command[] := ARRAY[]::a_http_cookie_command[];
BEGIN
    IF jsonb_typeof(commands) IS DISTINCT FROM 'array' OR jsonb_array_length(commands)>8
        OR (NOT allowed AND jsonb_array_length(commands)>0) THEN RAISE EXCEPTION 'Invalid protected cookie commands'; END IF;
    FOR raw IN SELECT * FROM jsonb_array_elements(commands) LOOP
        IF jsonb_typeof(raw) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(raw))<>5
            OR NOT raw ?& ARRAY['purpose','action','binding','value','max_age']
            OR EXISTS (SELECT FROM jsonb_each(raw) WHERE CASE WHEN key='max_age' THEN jsonb_typeof(value)<>'number'
                ELSE jsonb_typeof(value)<>'string' END) THEN RAISE EXCEPTION 'Invalid typed cookie command'; END IF;
        command := jsonb_populate_record(NULL::a_http_cookie_command,raw);
        IF command.purpose <> 'auth_intent' OR command.binding IS NULL
            OR (command.action='set' AND (command.value !~ '^[0-9a-f]{64}$' OR command.max_age NOT BETWEEN 1 AND 600))
            OR (command.action='clear' AND (command.value<>'' OR command.max_age<>0)) THEN
            RAISE EXCEPTION 'Invalid auth cookie command'; END IF;
        checked := array_append(checked,command);
    END LOOP;
    RETURN checked;
END; $auth_cookie_commands$;
REVOKE ALL ON FUNCTION a_check_http_cookie_commands(jsonb,boolean) FROM PUBLIC,r1_runtime;

-- Local exchange is atomic and has no external effect or hook continuation.
-- Call only from the PG-selected protected route, never a_call_site_api's
-- durable request/terminal branch. No client can select its own authority.
CREATE OR REPLACE PROCEDURE a_exchange_auth_http_token(
    IN in_site_id smallint, IN in_request_mode text, IN in_resource text,
    IN in_method text, IN in_content_type text, IN in_authorization text,
    IN in_body text, OUT response a_auth_http_response
) LANGUAGE plpgsql AS $auth_http_token$
DECLARE
    parameters jsonb;
    registered_scope text;
    access_token text;
    expires_in integer;
BEGIN
    IF in_site_id IS NULL OR in_site_id NOT BETWEEN 1 AND 7
        OR in_request_mode IS NULL OR in_request_mode <> 'www'
        OR in_resource IS NULL OR in_resource = '' THEN
        RAISE EXCEPTION 'Invalid protected auth route authority';
    END IF;
    response.status := 400;
    response.cookies := ARRAY[]::a_http_cookie_command[];
    response.headers := '{"Cache-Control":"no-store","Pragma":"no-cache","Content-Type":"application/json"}';
    response.body := '{"error":"invalid_request"}';
    IF NOT a_configuration_is_published() THEN
        response.status := 503; response.body := '{"error":"temporarily_unavailable"}'; RETURN;
    END IF;
    IF in_method IS DISTINCT FROM 'POST' THEN
        response.status := 405; response.headers := response.headers || '{"Allow":"POST"}'; RETURN;
    END IF;
    IF in_content_type IS NULL OR lower(in_content_type) !~
        '^application/x-www-form-urlencoded([[:space:]]*;[[:space:]]*charset=utf-8)?$' THEN
        response.status := 415; RETURN;
    END IF;
    -- This pilot is a registered public client with PKCE, token auth method none.
    IF in_authorization IS NOT NULL THEN
        response.status := 401; response.body := '{"error":"invalid_client"}'; RETURN;
    END IF;
    parameters := a_auth_form_decode(in_body);
    IF parameters IS NULL THEN RETURN; END IF;
    parameters := parameters - ARRAY(SELECT name FROM jsonb_object_keys(parameters) AS p(name)
        WHERE name NOT IN ('grant_type','client_id','redirect_uri','resource','code','code_verifier','scope'));
    IF NOT parameters ?& ARRAY['grant_type','client_id','redirect_uri','resource','code','code_verifier']
        THEN RETURN; END IF;
    IF parameters ->> 'grant_type' <> 'authorization_code' THEN
        response.body := '{"error":"unsupported_grant_type"}'; RETURN;
    END IF;
    SELECT c.scope INTO registered_scope FROM a_auth_oauth_client c
        WHERE c.client_id = parameters ->> 'client_id' AND c.site_id = in_site_id
            AND c.request_mode::text = in_request_mode AND c.resource = in_resource;
    IF NOT FOUND THEN response.body := '{"error":"invalid_client"}'; RETURN; END IF;
    IF parameters ->> 'resource' IS DISTINCT FROM in_resource THEN
        response.body := '{"error":"invalid_target"}'; RETURN;
    END IF;
    IF parameters ? 'scope' AND parameters ->> 'scope' IS DISTINCT FROM registered_scope THEN
        response.body := '{"error":"invalid_scope"}'; RETURN;
    END IF;
    CALL a_exchange_auth_oauth_code(parameters ->> 'code',parameters ->> 'client_id',
        parameters ->> 'redirect_uri',in_resource,in_site_id,in_request_mode,registered_scope,
        parameters ->> 'code_verifier',access_token,expires_in);
    IF access_token IS NULL THEN response.body := '{"error":"invalid_grant"}'; RETURN; END IF;
    response.status := 200;
    response.body := jsonb_build_object('access_token',access_token,'token_type','Bearer',
        'expires_in',expires_in,'scope',registered_scope)::text;
END;
$auth_http_token$;
REVOKE ALL ON PROCEDURE a_exchange_auth_http_token(smallint,text,text,text,text,text,text,a_auth_http_response)
    FROM PUBLIC,r1_runtime;

-- RFC 7009 public-client access-token revocation. Raw credentials remain in
-- protected_http; unknown/already revoked tokens have the same empty success.
CREATE OR REPLACE PROCEDURE a_revoke_auth_http_token(
    IN in_site_id smallint, IN in_request_mode text, IN in_resource text,
    IN in_method text, IN in_content_type text, IN in_authorization text,
    IN in_body text, OUT response a_auth_http_response
) LANGUAGE plpgsql AS $auth_http_revoke$
DECLARE parameters jsonb; registered a_auth_oauth_client; token text;
BEGIN
    IF in_site_id IS NULL OR in_site_id NOT BETWEEN 1 AND 7
        OR in_request_mode IS DISTINCT FROM 'www' OR in_resource IS NULL OR in_resource=''
        THEN RAISE EXCEPTION 'Invalid protected revocation route authority'; END IF;
    response := ROW(400,'{"Cache-Control":"no-store","Pragma":"no-cache","Content-Type":"application/json"}',
        '{"error":"invalid_request"}',ARRAY[]::a_http_cookie_command[])::a_auth_http_response;
    IF NOT a_configuration_is_published() THEN
        response.status:=503; response.body:='{"error":"temporarily_unavailable"}'; RETURN; END IF;
    IF in_method IS DISTINCT FROM 'POST' THEN
        response.status:=405; response.headers:=response.headers||'{"Allow":"POST"}'; RETURN; END IF;
    IF in_content_type IS NULL OR lower(in_content_type) !~
        '^application/x-www-form-urlencoded([[:space:]]*;[[:space:]]*charset=utf-8)?$' THEN
        response.status:=415; RETURN; END IF;
    IF in_authorization IS NOT NULL THEN
        response.status:=401; response.body:='{"error":"invalid_client"}'; RETURN; END IF;
    parameters:=a_auth_form_decode(in_body);
    IF parameters IS NULL OR NOT parameters ?& ARRAY['token','client_id'] THEN RETURN; END IF;
    SELECT c.* INTO registered FROM a_auth_oauth_client c WHERE c.client_id=parameters->>'client_id'
        AND c.site_id=in_site_id AND c.request_mode::text=in_request_mode AND c.resource=in_resource;
    IF NOT FOUND THEN response.body:='{"error":"invalid_client"}'; RETURN; END IF;
    IF parameters ? 'resource' AND parameters->>'resource' IS DISTINCT FROM in_resource THEN
        response.body:='{"error":"invalid_target"}'; RETURN; END IF;
    token:=parameters->>'token';
    -- A hint is advisory; only access tokens are issued by this public client.
    IF length(token) BETWEEN 32 AND 2048 AND token ~ '^[!-~]+$' THEN
        PERFORM a_revoke_auth_api_session(encode(sha256(convert_to(token,'UTF8')),'hex')::varchar,
            registered.client_id,in_site_id,in_request_mode,in_resource);
    END IF;
    response.status:=200; response.body:='';
END; $auth_http_revoke$;
REVOKE ALL ON PROCEDURE a_revoke_auth_http_token(smallint,text,text,text,text,text,text,a_auth_http_response)
    FROM PUBLIC,r1_runtime;
