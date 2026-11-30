-- Exercise two application users on a disposable, published task template. All fixture writes roll back.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;

DO $verify$
DECLARE
    owner_id uuid := a_uuid_v7('0001');
    reader_id uuid := a_uuid_v7('0001');
    ctx a_ctx;
    result a_result;
    create_input mcp_create_request_input;
    read_input mcp_get_request_input;
    reply mcp_request_result;
    own_request demo_request;
    peer_request demo_request;
    visible integer;
BEGIN
    IF current_database() NOT IN ('request_access_verification', 'work_ledger_verification') THEN
        RAISE EXCEPTION 'Run in the disposable request or work verification database';
    END IF;
    INSERT INTO a_auth_user (id, email, name_from_vendor, version)
        VALUES (owner_id, 'request-owner@example.test', 'Request owner', 0),
               (reader_id, 'request-peer@example.test', 'Request peer', 0);
    INSERT INTO app_user (ref$, description$, version$)
        VALUES (owner_id, 'Request owner', 0), (reader_id, 'Request peer', 0);
    INSERT INTO demo_request_permission (user$, can_edit_requests$) VALUES (owner_id, true);
    ctx.site := a_runtime_site_ref(3::smallint);
    ctx.current_user_ref := owner_id;
    ctx.real_user_ref := owner_id;
    CALL a_set_user_context(ctx);
    result.failed := false;
    create_input.title$ := 'Practice request from owner';
    CALL event_create_request(ctx, create_input, result, reply);
    IF result.failed OR reply.request$ IS NULL OR reply.requester$ IS DISTINCT FROM owner_id THEN
        RAISE EXCEPTION 'Creation must assign the signed-in requester: %', result.msg;
    END IF;
    read_input.request$ := reply.request$;
    CALL event_get_request(ctx, read_input, result, reply);
    IF result.failed OR reply.title$ IS DISTINCT FROM create_input.title$ THEN
        RAISE EXCEPTION 'An owner must be able to read their request: %', result.msg;
    END IF;
    SELECT * INTO STRICT own_request FROM demo_request WHERE ref$ = read_input.request$;
    own_request.description$ := 'Updated by its requester';
    CALL a_call_save_obj(ctx, result, own_request);
    IF result.failed THEN RAISE EXCEPTION 'A granted owner must be able to edit their request: %', result.msg; END IF;

    ctx.current_user_ref := reader_id;
    ctx.real_user_ref := reader_id;
    CALL a_set_user_context(ctx);
    CALL event_get_request(ctx, read_input, result, reply);
    IF result.failed IS DISTINCT FROM true OR NOT EXISTS (
        SELECT FROM unnest(result.msg) m WHERE m LIKE '%Request is unavailable.%'
    ) THEN RAISE EXCEPTION 'A second requester must not see the first request'; END IF;
    result.failed := false;
    result.msg := ARRAY[]::text[];
    create_input.title$ := 'Practice request from peer';
    CALL event_create_request(ctx, create_input, result, reply);
    IF result.failed IS DISTINCT FROM true OR NOT EXISTS (
        SELECT FROM unnest(result.msg) m WHERE m LIKE '%Permission to edit requests is required.%'
    ) THEN RAISE EXCEPTION 'Creating a request must require the edit grant'; END IF;
    IF EXISTS (SELECT FROM demo_request WHERE requested_by$ = reader_id) THEN
        RAISE EXCEPTION 'A refused creation left a request behind';
    END IF;

    INSERT INTO demo_request_permission (user$, can_edit_requests$) VALUES (reader_id, true);
    result.failed := false;
    result.msg := ARRAY[]::text[];
    CALL event_create_request(ctx, create_input, result, reply);
    IF result.failed OR reply.requester$ IS DISTINCT FROM reader_id THEN
        RAISE EXCEPTION 'The second granted requester must own their new record: %', result.msg;
    END IF;
    SELECT * INTO STRICT peer_request FROM demo_request WHERE ref$ = reply.request$;
    SELECT q.row_count INTO visible FROM a_execute_rls_list_query(
        'SELECT count(*)::integer, NULL::jsonb FROM demo_request WHERE ref$ = $1',
        own_request.ref$, current_schema()) q;
    IF visible IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'A peer edit grant must not expose another request in the list'; END IF;
    own_request.description$ := 'A peer edit';
    CALL a_call_save_obj(ctx, result, own_request);
    IF result.failed IS DISTINCT FROM true OR NOT EXISTS (
        SELECT FROM unnest(result.msg) m WHERE m LIKE '%Only the requester may edit a request%'
    ) OR (SELECT description$ FROM demo_request WHERE ref$ = own_request.ref$) IS DISTINCT FROM 'Updated by its requester' THEN
        RAISE EXCEPTION 'A granted peer must not change the saved request of another requester: %', result.msg;
    END IF;
    result.failed := false;
    result.msg := ARRAY[]::text[];
    DELETE FROM demo_request_permission WHERE user$ = reader_id;
    read_input.request$ := peer_request.ref$;
    CALL event_get_request(ctx, read_input, result, reply);
    IF result.failed OR reply.request$ IS DISTINCT FROM peer_request.ref$ THEN RAISE EXCEPTION 'A requester retains read access to their own request'; END IF;
    peer_request.description$ := 'An edit requiring a grant';
    CALL a_call_save_obj(ctx, result, peer_request);
    IF result.failed IS DISTINCT FROM true OR NOT EXISTS (
        SELECT FROM unnest(result.msg) m WHERE m LIKE '%Permission to edit requests is required.%'
    ) OR (SELECT description$ FROM demo_request WHERE ref$ = read_input.request$) IS DISTINCT FROM create_input.title$ THEN
        RAISE EXCEPTION 'Removing the edit grant must preserve the saved request';
    END IF;
END;
$verify$;
ROLLBACK;
