-- Run in an isolated published Warehouse database with its registered integration site.
BEGIN;
SET LOCAL search_path = demo_typeser, app, pg_temp;

UPDATE app.entity_root_entry_point SET origin = 'https://mcp.fixture.test'
WHERE schema = current_schema() AND site_id = 3 AND request_mode = 'www';

INSERT INTO a_auth_oauth_client (client_id, redirect_uri, resource, site_id, request_mode, scope)
VALUES ('fixture-site-three', 'https://client.fixture.test/callback',
        'https://mcp.fixture.test/api/runtime-mcp/open-ai', 3, 'www', 'mcp:call');

DO $test$
DECLARE
    reply a_auth_http_response;
    pending a_auth_oauth_request;
BEGIN
    CALL a_begin_auth_http_authorization('https://auth.fixture.test', 'GET',
        'client_id=fixture-site-three&response_type=code&redirect_uri=https%3A%2F%2Fclient.fixture.test%2Fcallback'
        || '&resource=https%3A%2F%2Fmcp.fixture.test%2Fapi%2Fruntime-mcp%2Fopen-ai&state=warehouse'
        || '&code_challenge_method=S256&code_challenge=' || repeat('A', 43), reply);
    ASSERT reply.status = 302, reply.body;
    SELECT * INTO STRICT pending FROM a_auth_oauth_request WHERE client_id = 'fixture-site-three';
    ASSERT pending.site_id = 3 AND pending.resource = 'https://mcp.fixture.test/api/runtime-mcp/open-ai';
    ASSERT reply.headers->>'Location' = 'https://auth.fixture.test/'
        || encode(convert_to('https://mcp.fixture.test', 'UTF8'), 'base64') || '?login_request=' || pending.id::text;
END;
$test$;
ROLLBACK;
