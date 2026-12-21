-- Manage the execution and continuation of configuration hooks.
CREATE FUNCTION a_hook_authority(in_ctx a_ctx) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('real', in_ctx.real_user_ref, 'effective', in_ctx.current_user_ref,
        'session', in_ctx.session_id, 'site', in_ctx.site, 'mode', in_ctx.request_mode,
        'proc', in_ctx.proc, 'target', in_ctx.dispatch_target);
$$;

CREATE PROCEDURE a_hook_enter(INOUT ctx a_ctx, IN request jsonb) LANGUAGE plpgsql AS $$
DECLARE
    requested_id text; inserted integer;
BEGIN
    IF ctx.proc NOT IN ('view', 'custom_trigger') THEN RETURN; END IF;
    CALL a_exchange_forbid_hook();
    requested_id := request ->> 'operation_id';
    IF ctx.proc = 'view' THEN
        IF NOT a_has_view_subscribers(ctx.site) THEN requested_id := NULL;
        ELSE requested_id := request -> '9' ->> '2'; END IF;
    END IF;
    IF requested_id IS NOT NULL AND requested_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid operation UUID';
    END IF;
    ctx.hook := ROW(coalesce(requested_id::uuid, gen_random_uuid()), request, 0, '{}'::jsonb, NULL)::a_hook_ctx;
    IF (ctx.hook).operation_id = '00000000-0000-0000-0000-000000000000'::uuid THEN RAISE EXCEPTION 'Empty operation UUID'; END IF;
    IF requested_id IS NOT NULL THEN
        INSERT INTO a_hook_operation(operation_id,authority,input_digest,publication,real_version,effective_version)
        SELECT (ctx.hook).operation_id,a_hook_authority(ctx),md5(request::text),p.pg_version,r.version,e.version
        FROM a_runtime_publication p,a_auth_user r,a_auth_user e
        WHERE p.singleton AND r.id=ctx.real_user_ref AND e.id=ctx.current_user_ref ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS inserted = ROW_COUNT;
        ctx.hook := ROW((ctx.hook).operation_id,request,0,jsonb_build_object('new_operation',inserted=1),NULL)::a_hook_ctx;
    END IF;
    UPDATE a_hook_operation SET status='expired' WHERE operation_id IN (
        SELECT operation_id FROM a_hook_operation WHERE status='pending' AND deadline < clock_timestamp()
        ORDER BY deadline LIMIT 100 FOR UPDATE SKIP LOCKED);
    DELETE FROM a_hook_operation WHERE operation_id IN
        (SELECT operation_id FROM a_hook_operation WHERE retain_until < clock_timestamp() ORDER BY retain_until LIMIT 100);
END; $$;

CREATE FUNCTION a_hook_replay(ctx a_ctx) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    operation a_hook_operation%ROWTYPE;
    hook a_hook%ROWTYPE;
BEGIN
    SELECT * INTO operation FROM a_hook_operation WHERE operation_id = (ctx.hook).operation_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF operation.authority IS DISTINCT FROM a_hook_authority(ctx)
        OR operation.input_digest IS DISTINCT FROM md5((ctx.hook).request::text)
        OR operation.publication <> (SELECT pg_version FROM a_runtime_publication WHERE singleton)
        OR NOT EXISTS (SELECT FROM a_auth_user WHERE id = ctx.real_user_ref AND version = operation.real_version)
        OR NOT EXISTS (SELECT FROM a_auth_user WHERE id = ctx.current_user_ref AND version = operation.effective_version) THEN
        RAISE EXCEPTION 'Operation authority or payload changed';
    END IF;
    IF operation.status = 'terminal' THEN RETURN operation.terminal; END IF;
    IF operation.steps=0 AND (ctx.hook).state ->> 'new_operation'='true' THEN RETURN NULL; END IF;
    IF operation.deadline < clock_timestamp() OR operation.status = 'expired' THEN
        UPDATE a_hook_operation SET status = 'expired' WHERE operation_id = operation.operation_id;
        RETURN jsonb_build_object('ok', 0, 'code', 'hook_expired', 'er', 'The operation expired; any uncertain external effect is retained.');
    END IF;
    IF EXISTS (SELECT FROM a_hook h WHERE h.operation_id = operation.operation_id
        AND h.status = 'consumed' AND h.consumed_output IS NULL) THEN
        RETURN jsonb_build_object('ok', 0, 'code', 'hook_uncertain',
            'er', 'This external operation was already claimed. No automatic retry is permitted.');
    END IF;
    SELECT * INTO hook FROM a_hook WHERE operation_id = operation.operation_id ORDER BY created_at DESC LIMIT 1;
    IF hook.status = 'pending' THEN RETURN hook.request; END IF;
    RETURN jsonb_build_object('ok', 0, 'code', 'hook_uncertain', 'er', 'This external operation was already claimed. No automatic retry is permitted.');
END; $$;

CREATE FUNCTION a_hook_yield(ctx a_ctx, in_step integer, in_state jsonb, payload jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    hook_id uuid := gen_random_uuid();
    operation a_hook_operation%ROWTYPE;
    envelope jsonb;
BEGIN
    CALL a_exchange_forbid_hook();
    IF ctx.proc NOT IN ('view', 'custom_trigger') OR (ctx.hook).operation_id IS NULL
        OR in_step < 1 OR jsonb_typeof(in_state) <> 'object' OR octet_length(in_state::text) > 131072
        OR jsonb_typeof(payload) <> 'object' OR octet_length(payload::text) > 131072 THEN
        RAISE EXCEPTION 'This boundary cannot yield an external hook';
    END IF;
    INSERT INTO a_hook_operation(operation_id, authority, input_digest, publication, real_version, effective_version)
    SELECT (ctx.hook).operation_id, a_hook_authority(ctx), md5((ctx.hook).request::text), p.pg_version, r.version, e.version
    FROM a_runtime_publication p, a_auth_user r, a_auth_user e
    WHERE p.singleton AND r.id = ctx.real_user_ref AND e.id = ctx.current_user_ref
    ON CONFLICT (operation_id) DO NOTHING;
    SELECT * INTO STRICT operation FROM a_hook_operation WHERE operation_id = (ctx.hook).operation_id FOR UPDATE;
    IF operation.authority IS DISTINCT FROM a_hook_authority(ctx) OR operation.input_digest <> md5((ctx.hook).request::text)
        OR operation.status <> 'pending' OR operation.deadline < clock_timestamp() OR operation.steps >= 4 THEN
        RAISE EXCEPTION 'Continuation authority, expiry or chain bound violated';
    END IF;
    IF EXISTS (SELECT FROM a_hook WHERE operation_id = operation.operation_id AND status <> 'consumed') THEN
        RAISE EXCEPTION 'The preceding hook was not consumed';
    END IF;
    envelope := jsonb_build_object('$pg_hook', jsonb_build_object('version', 1, 'kind', 'hook',
        'hook_name', 'http_request', 'hook_id', hook_id, 'operation_id', operation.operation_id, 'payload', payload));
    INSERT INTO a_hook(hook_id, operation_id, step, state, request) VALUES(hook_id, operation.operation_id, in_step, in_state, envelope);
    UPDATE a_hook_operation SET steps = steps + 1 WHERE operation_id = operation.operation_id;
    RETURN envelope;
END; $$;

CREATE FUNCTION a_hook_pending(ctx a_ctx) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT request FROM a_hook WHERE operation_id = (ctx.hook).operation_id AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1;
$$;

CREATE PROCEDURE a_hook_finish(ctx a_ctx, output jsonb) LANGUAGE plpgsql AS $$
BEGIN
    IF output ? '$pg_hook' THEN RETURN; END IF;
    UPDATE a_hook_operation SET status = 'terminal', terminal = output
    WHERE operation_id = (ctx.hook).operation_id AND status = 'pending';
END; $$;

-- The only shared completion transition. Called after fresh trusted admission.
CREATE PROCEDURE a_hook_transition(INOUT ctx a_ctx, IN hook_id uuid, IN transport jsonb, IN claim_only boolean, OUT replay jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    saved a_hook%ROWTYPE;
    operation a_hook_operation%ROWTYPE;
    receipt_token uuid;
BEGIN
    SELECT * INTO STRICT operation FROM a_hook_operation WHERE operation_id =
        (SELECT h.operation_id FROM a_hook h WHERE h.hook_id = a_hook_transition.hook_id) FOR UPDATE;
    SELECT * INTO STRICT saved FROM a_hook WHERE a_hook.hook_id = a_hook_transition.hook_id FOR UPDATE;
    IF operation.authority IS DISTINCT FROM a_hook_authority(ctx)
        OR operation.input_digest <> md5((ctx.hook).request::text)
        OR operation.publication <> (SELECT pg_version FROM a_runtime_publication WHERE singleton)
        OR NOT EXISTS (SELECT FROM a_auth_user WHERE id = ctx.real_user_ref AND version = operation.real_version)
        OR NOT EXISTS (SELECT FROM a_auth_user WHERE id = ctx.current_user_ref AND version = operation.effective_version)
        OR operation.deadline < clock_timestamp() OR operation.status = 'expired' THEN
        RAISE EXCEPTION 'Continuation authority, publication or expiry changed';
    END IF;
    IF claim_only THEN
        IF operation.status = 'terminal' THEN replay := operation.terminal; RETURN; END IF;
        IF saved.status <> 'pending' OR operation.status <> 'pending'
            OR EXISTS (SELECT FROM a_hook h WHERE h.operation_id = operation.operation_id
                AND h.status = 'consumed' AND h.consumed_output IS NULL) THEN
            replay := jsonb_build_object('ok', 0, 'claimed', false, 'code', 'hook_uncertain',
                'er', 'This external operation was already claimed. No automatic retry is permitted.'); RETURN;
        END IF;
        receipt_token := gen_random_uuid();
        UPDATE a_hook SET status = 'claimed', receipt_token_hash = sha256(convert_to(receipt_token::text,'UTF8'))
        WHERE a_hook.hook_id = saved.hook_id;
        replay := jsonb_build_object('ok', 1, 'claimed', true, 'receipt_token', receipt_token); RETURN;
    END IF;
    IF saved.status <> 'consumed' THEN RAISE EXCEPTION 'Hook receipt was not recorded'; END IF;
    IF saved.response IS DISTINCT FROM transport THEN RAISE EXCEPTION 'Conflicting hook completion'; END IF;
    PERFORM a_hook_validate_transport(transport);
    IF EXISTS (SELECT FROM a_hook h WHERE h.operation_id = operation.operation_id
        AND h.hook_id <> saved.hook_id AND h.status = 'consumed' AND h.consumed_output IS NULL) THEN
        replay := jsonb_build_object('ok', 0, 'code', 'hook_uncertain',
            'er', 'This external operation was already claimed. No automatic retry is permitted.'); RETURN;
    END IF;
    replay := saved.consumed_output;
    IF replay IS NOT NULL THEN RETURN; END IF;
    IF operation.status <> 'pending' THEN RAISE EXCEPTION 'Hook was not claimed'; END IF;
    ctx.hook := ROW(saved.operation_id, (ctx.hook).request, saved.step, saved.state,
        jsonb_populate_record(NULL::a_http_result, transport))::a_hook_ctx;
    replay := NULL;
END; $$;

-- Recovery returns saved outcomes only; a receipt never authorizes replay.
CREATE PROCEDURE a_hook_recover(INOUT ctx a_ctx, OUT replay jsonb) LANGUAGE plpgsql AS $$
BEGIN
    replay := a_hook_replay(ctx);
END; $$;

CREATE OR REPLACE FUNCTION a_hook_validate_transport(transport jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF jsonb_typeof(transport) <> 'object' OR NOT transport ?& ARRAY['outcome','status','headers','body_base64','elapsed_ms']
        OR (SELECT count(*) FROM jsonb_object_keys(transport)) <> 5 OR transport ->> 'outcome' NOT IN ('response','not_sent','unknown')
        OR octet_length(transport::text) > 110000 OR jsonb_typeof(transport -> 'headers') <> 'array'
        OR jsonb_array_length(transport -> 'headers') > 128
        OR jsonb_typeof(transport -> 'elapsed_ms') <> 'number' OR (transport ->> 'elapsed_ms') !~ '^[0-9]+$'
        OR (transport ->> 'elapsed_ms')::numeric > 120000
        OR (transport ->> 'outcome' = 'response' AND
            (jsonb_typeof(transport -> 'status') <> 'number' OR (transport ->> 'status') !~ '^[0-9]+$'
             OR (transport ->> 'status')::integer NOT BETWEEN 100 AND 599))
        OR (transport ->> 'outcome' <> 'response' AND transport -> 'status' <> 'null'::jsonb)
        OR EXISTS (SELECT FROM jsonb_array_elements(transport -> 'headers') h WHERE jsonb_typeof(h) <> 'object'
             OR NOT h ?& ARRAY['name','value'] OR (SELECT count(*) FROM jsonb_object_keys(h)) <> 2
             OR jsonb_typeof(h -> 'name') <> 'string' OR jsonb_typeof(h -> 'value') <> 'string'
             OR length(h ->> 'name') > 256 OR length(h ->> 'value') > 4096
             OR (h ->> 'name') ~ E'[\\r\\n]' OR (h ->> 'value') ~ E'[\\r\\n]')
        OR jsonb_typeof(transport -> 'body_base64') <> 'string' OR length(decode(transport ->> 'body_base64','base64')) > 65536 THEN
        RAISE EXCEPTION 'Invalid transport result';
    END IF;
END; $$;

-- Separate committed evidence phase: publication/revoke/expiry may deny later dispatch,
-- but cannot erase an already available transport result. Capability comes only from claim.
CREATE OR REPLACE PROCEDURE a_hook_record_receipt(IN hook_id uuid, IN receipt_token uuid, IN transport jsonb, OUT output jsonb)
LANGUAGE plpgsql AS $$
DECLARE saved a_hook%ROWTYPE; first_receipt boolean;
BEGIN
    SELECT * INTO STRICT saved FROM a_hook WHERE a_hook.hook_id = a_hook_record_receipt.hook_id FOR UPDATE;
    IF receipt_token IS NULL OR saved.receipt_token_hash IS NULL
        OR saved.receipt_token_hash IS DISTINCT FROM sha256(convert_to(receipt_token::text,'UTF8'))
        OR saved.status NOT IN ('claimed','consumed') THEN RAISE EXCEPTION 'Invalid receipt capability'; END IF;
    PERFORM a_hook_validate_transport(transport);
    IF saved.status = 'consumed' AND saved.response IS DISTINCT FROM transport THEN RAISE EXCEPTION 'Conflicting hook completion'; END IF;
    first_receipt := saved.status = 'claimed';
    IF first_receipt THEN
        UPDATE a_hook SET status='consumed',response=transport WHERE a_hook.hook_id=saved.hook_id;
    END IF;
    output := jsonb_build_object('ok',1,'first_receipt',first_receipt);
END; $$;
REVOKE ALL ON FUNCTION a_hook_validate_transport(jsonb) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_hook_record_receipt(uuid,uuid,jsonb,jsonb) FROM PUBLIC,r1_runtime;

REVOKE ALL ON FUNCTION a_hook_authority(a_ctx), a_hook_replay(a_ctx), a_hook_yield(a_ctx,integer,jsonb,jsonb), a_hook_pending(a_ctx) FROM PUBLIC, r1_runtime;
REVOKE ALL ON PROCEDURE a_hook_enter(a_ctx,jsonb), a_hook_finish(a_ctx,jsonb), a_hook_transition(a_ctx,uuid,jsonb,boolean,jsonb), a_hook_recover(a_ctx,jsonb) FROM PUBLIC, r1_runtime;

CREATE PROCEDURE a_call_runtime_hook(
    IN mode varchar, IN site smallint, IN entry_point integer, IN origin varchar, IN cookie_hash varchar,
    IN proc varchar, IN request varchar, IN by_user varchar, IN hook_id uuid, IN transport jsonb,
    IN claim_only boolean, OUT output jsonb, IN client_ip inet DEFAULT NULL
) LANGUAGE plpgsql AS $$
DECLARE
    ctx a_ctx;
    result a_result;
    input jsonb;
    initial boolean;
    data jsonb;
BEGIN
    IF proc NOT IN ('view','custom_trigger') THEN RAISE EXCEPTION 'Unsupported continuation dispatcher'; END IF;
    IF proc='custom_trigger' AND a_exchange_marked(request) THEN
        CALL a_exchange_runtime(mode,site,entry_point,origin,cookie_hash,request,by_user,client_ip,true,output);
        RETURN;
    END IF;
    ctx.client_ip := client_ip;
    CALL a_prepare_runtime_request(mode, site, entry_point, origin, cookie_hash, '', '', proc, request, by_user,
        ctx, result, input, initial);
    IF result.failed THEN
        output := jsonb_build_object('ok',0,'msg',a_client_messages(result.msg,ctx.is_debug)); RETURN;
    END IF;
    CALL a_hook_enter(ctx, input);
    CALL a_hook_transition(ctx, hook_id, transport, claim_only, output);
    IF output IS NOT NULL THEN RETURN; END IF;
    BEGIN
        CALL a_proc_mapping(ctx, result, input, data);
    EXCEPTION WHEN others THEN
        -- A failed candidate/query cannot erase the committed external receipt.
        CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
    END;
    output := CASE WHEN result.failed THEN NULL ELSE a_hook_pending(ctx) END;
    IF output IS NULL THEN
        output := jsonb_build_object('ok',CASE WHEN result.failed THEN 0 ELSE 1 END);
        IF NOT result.failed THEN output := output || coalesce(data,'{}'::jsonb); END IF;
        IF cardinality(result.msg) > 0 THEN output := output || jsonb_build_object('msg',a_client_messages(result.msg,ctx.is_debug)); END IF;
        CALL a_hook_finish(ctx, output);
    END IF;
    UPDATE a_hook SET consumed_output = output WHERE a_hook.hook_id = a_call_runtime_hook.hook_id;
END; $$;
REVOKE ALL ON PROCEDURE a_call_runtime_hook(varchar,smallint,integer,varchar,varchar,varchar,varchar,varchar,uuid,jsonb,boolean,jsonb,inet) FROM PUBLIC,r1_runtime;
