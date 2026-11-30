CREATE OR REPLACE FUNCTION a_auth_session_binding_allowed(session uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM a_auth_embedded_request w WHERE w.session_id=session)
 OR EXISTS(SELECT FROM a_auth_embedded_request w
 JOIN a_auth_session p ON p.id=w.source_session AND p.owner=w.owner
 JOIN a_auth_user u ON u.id=p.owner AND u.version=p.version
 JOIN a_auth_oauth_request q ON q.session_id=p.id
 JOIN a_auth_oauth_client c USING(client_id)
 JOIN app.entity_root_entry_point e ON e.id=w.source_entry AND e.schema=current_schema()
 WHERE w.session_id=session AND p.expire>statement_timestamp() AND p.bootstrap_hash IS NULL AND p.token_hash IS NOT NULL
 AND p.site_id=w.source_site AND q.site_id=p.site_id AND q.request_mode::text='www' AND q.scope='mcp:call'
 AND c.site_id=q.site_id AND c.request_mode=q.request_mode AND c.resource=q.resource AND c.redirect_uri=q.redirect_uri AND c.scope=q.scope
 AND e.request_mode='www' AND q.resource=e.origin||'/api/runtime-mcp/open-ai'
 AND EXISTS(SELECT FROM jsonb_array_elements(a_api_definition(a_runtime_site_ref(w.source_site))->'operations') t
 WHERE t->'ui'->>'frameSite'=a_runtime_site_ref(w.site_id)::text AND t->'ui'->>'frameView'=w.view_ref::text));
$$;

