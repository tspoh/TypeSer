-- Verify invalid/stale cookies fall back to visitor (<undefined>) in public www mode
-- while preserving refusals for non-www modes, invalid login bootstraps, by_user substitution,
-- multipart write revalidation and unpublished schemas.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL typeser.environment = 'dev';

DO $test$
DECLARE
    visitor_ref CONSTANT a_auth_user_uuid := '00000000-0000-0000-0001-000000000001'::a_auth_user_uuid;
    dba_ref a_auth_user_uuid;
    member_ref a_auth_user_uuid;
    valid_session_id a_session_uuid;
    dba_session_id a_session_uuid;
    other_site_session_id a_session_uuid;
    expired_session_id a_session_uuid;
    revoked_session_id a_session_uuid;
    valid_hash varchar := repeat('a', 64);
    dba_hash varchar := repeat('b', 64);
    other_site_hash varchar := repeat('c', 64);
    expired_hash varchar := repeat('d', 64);
    revoked_hash varchar := repeat('e', 64);
    unknown_hash varchar := repeat('f', 64);
    ctx a_ctx;
    out_ctx a_ctx;
    res a_result;
    in_json jsonb;
    out_json jsonb;
    is_initial boolean;
    reply jsonb;
    mode_name text;
    cookie_case text;
    sku_type_id text;
    sku_ref uuid;
    upload_payload text;
BEGIN
    -- Disposable SQL harness publishes via a_call_conf/a_call_conf_finalize without CServicePgDba's publication marker.
    INSERT INTO a_runtime_publication(singleton, pg_version) VALUES (true, 1) ON CONFLICT (singleton) DO NOTHING;
    SELECT id INTO STRICT dba_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    INSERT INTO a_auth_user(id, email, name_from_vendor, version)
        VALUES (a_uuid_v7('0001'), 'public-cookie-member@example.test', 'Cookie member', 2)
        RETURNING id INTO member_ref;

    valid_session_id := a_uuid_v7('0002');
    dba_session_id := a_uuid_v7('0002');
    other_site_session_id := a_uuid_v7('0002');
    expired_session_id := a_uuid_v7('0002');
    revoked_session_id := a_uuid_v7('0002');

    INSERT INTO a_auth_session(id, owner, site_id, token_hash, expire, version) VALUES
        (valid_session_id, member_ref, 2, decode(valid_hash, 'hex'), clock_timestamp() + interval '1 hour', 2),
        (dba_session_id, dba_ref, 2, decode(dba_hash, 'hex'), clock_timestamp() + interval '1 hour',
            (SELECT version FROM a_auth_user WHERE id = dba_ref)),
        (other_site_session_id, member_ref, 4, decode(other_site_hash, 'hex'), clock_timestamp() + interval '1 hour', 2),
        (expired_session_id, member_ref, 2, decode(expired_hash, 'hex'), clock_timestamp() - interval '1 minute', 2),
        (revoked_session_id, member_ref, 2, decode(revoked_hash, 'hex'), clock_timestamp() + interval '1 hour', 1);

    -- 1. In published www mode, missing and any invalid/stale cookie fall back to visitor (<undefined>) without a session.
    FOREACH cookie_case IN ARRAY ARRAY['', unknown_hash, 'not-a-hex-hash', other_site_hash, expired_hash, revoked_hash] LOOP
        ctx := NULL; res := NULL; in_json := NULL; out_json := '{}'::jsonb; is_initial := false;
        CALL a_prepare_runtime_request('www', 2::smallint, 15350, 'http://localhost:15351',
            cookie_case, '', '', 'init', '{"permission":"js"}', '', ctx, res, in_json, is_initial);
        ASSERT NOT res.failed, format('www init failed for cookie case %L: %s', cookie_case, res.msg);
        ASSERT NOT is_initial;
        ASSERT ctx.real_user_ref = visitor_ref AND ctx.current_user_ref = visitor_ref,
            format('www init expected visitor for %L, got real=%s current=%s', cookie_case, ctx.real_user_ref, ctx.current_user_ref);
        ASSERT ctx.email = '<undefined>' AND ctx.session_id IS NULL;
        CALL a_proc_mapping(ctx, res, in_json, out_json);
        ASSERT NOT res.failed, format('www init mapping failed for %L: %s', cookie_case, res.msg);
        ASSERT out_json ->> 'email' = '<undefined>'
            AND out_json ->> 'real_user_ref' = visitor_ref::text
            AND out_json ->> 'browser_session_kind' = 'browser';

        ctx := NULL; res := NULL; in_json := NULL; is_initial := false;
        CALL a_prepare_runtime_request('www', 2::smallint, 15350, 'http://localhost:15351',
            cookie_case, '', '', 'capabilities', '{}', '', ctx, res, in_json, is_initial);
        ASSERT NOT res.failed, format('www capabilities failed for %L: %s', cookie_case, res.msg);
        ASSERT ctx.real_user_ref = visitor_ref AND ctx.current_user_ref = visitor_ref AND ctx.session_id IS NULL;
    END LOOP;

    -- 2. In published www mode, a valid cookie still authenticates the real user and attaches session_id.
    ctx := NULL; res := NULL; in_json := NULL; is_initial := false;
    CALL a_prepare_runtime_request('www', 2::smallint, 15350, 'http://localhost:15351',
        valid_hash, '', '', 'init', '{"permission":"js"}', '', ctx, res, in_json, is_initial);
    ASSERT NOT res.failed, format('valid www init failed: %s', res.msg);
    ASSERT ctx.real_user_ref = member_ref AND ctx.current_user_ref = member_ref
        AND ctx.email = 'public-cookie-member@example.test' AND ctx.session_id = valid_session_id;

    -- 3. An invalid one-use login bootstrap in www mode is still rejected and never downgraded to visitor.
    ctx := NULL; res := NULL; in_json := NULL; is_initial := false;
    CALL a_prepare_runtime_request('www', 2::smallint, 15350, 'http://localhost:15351',
        unknown_hash, gen_random_uuid()::text || ':' || gen_random_uuid()::text, repeat('1', 64),
        'init', '{"permission":"js"}', '', ctx, res, in_json, is_initial);
    ASSERT res.failed AND array_to_string(res.msg, '|') LIKE '%Login link is invalid or expired.%',
        format('invalid bootstrap expected refusal, got failed=%s msg=%s', res.failed, res.msg);

    -- 4. An invalid cookie with by_user in www mode falls back to visitor real identity and denies substitution.
    ctx := NULL; res := NULL; in_json := NULL; is_initial := false;
    CALL a_prepare_runtime_request('www', 2::smallint, 15350, 'http://localhost:15351',
        unknown_hash, '', '', 'init', '{"permission":"js"}', '1@localhost', ctx, res, in_json, is_initial);
    ASSERT res.failed AND ctx.real_user_ref = visitor_ref
        AND array_to_string(res.msg, '|') LIKE '%User substitution was not authorized by the application configuration.%',
        format('www by_user with invalid cookie expected substitution denial, got failed=%s msg=%s', res.failed, res.msg);

    -- 5. Protected request modes (corp, dev, dba) still reject missing and invalid cookies with Browser session not found.
    FOREACH mode_name IN ARRAY ARRAY['corp', 'dev', 'dba'] LOOP
        FOREACH cookie_case IN ARRAY ARRAY['', unknown_hash, expired_hash, revoked_hash] LOOP
            ctx := NULL; out_ctx := NULL; res := ROW(false, ARRAY[]::text[], false)::a_result;
            ctx.request_mode := mode_name::a_request_mode_enum;
            ctx.proc := 'init';
            CALL a_check_browser_auth(ctx, res, cookie_case, 15320, 'http://localhost:15321', 2::smallint, out_ctx);
            ASSERT res.failed AND array_to_string(res.msg, '|') LIKE '%Browser session not found.%',
                format('%s mode expected Browser session not found for %L, got failed=%s msg=%s', mode_name, cookie_case, res.failed, res.msg);
        END LOOP;
    END LOOP;

    -- 6. Multipart blob write revalidation rejects a www session revoked after admission.
    SELECT id INTO STRICT sku_type_id FROM a_type_map WHERE type_name = 'demo_sku' AND t_typ = 't';
    SELECT ref$ INTO STRICT sku_ref FROM demo_sku LIMIT 1;
    upload_payload := jsonb_build_object('1', sku_type_id, '2', jsonb_build_object('-1', sku_ref))::text;
    CALL a_admit_blob_write('www', 2::smallint, 15350, 'http://localhost:15351', valid_hash, upload_payload, '', reply);
    ASSERT (reply ->> 'ok')::int = 1, format('a_admit_blob_write expected ok=1, got %s', reply);
    DELETE FROM a_auth_session WHERE id = valid_session_id;
    CALL a_finish_blob_write(upload_payload, reply);
    ASSERT (reply ->> 'ok')::int = 0
        AND reply::text LIKE '%Multipart authority changed after admission%',
        format('revoked multipart write expected authority change refusal, got %s', reply);

    -- 7. Before first publication (empty a_runtime_publication), invalid and missing www cookies remain blocked by DBA1 gate.
    DELETE FROM a_runtime_publication;
    FOREACH cookie_case IN ARRAY ARRAY['', unknown_hash] LOOP
        ctx := NULL; out_ctx := NULL; res := ROW(false, ARRAY[]::text[], false)::a_result;
        ctx.request_mode := 'www';
        ctx.proc := 'init';
        CALL a_check_browser_auth(ctx, res, cookie_case, 15350, 'http://localhost:15351', 2::smallint, out_ctx);
        ASSERT res.failed
            AND array_to_string(res.msg, '|') LIKE '%DBA1 must initialize the system with Save to PG before other users can sign in.%',
            format('unpublished www expected DBA1 gate for %L, got failed=%s msg=%s', cookie_case, res.failed, res.msg);
    END LOOP;
    -- DBA1 valid session still passes before first publication.
    ctx := NULL; out_ctx := NULL; res := ROW(false, ARRAY[]::text[], false)::a_result;
    ctx.request_mode := 'www';
    ctx.proc := 'init';
    CALL a_check_browser_auth(ctx, res, dba_hash, 15350, 'http://localhost:15351', 2::smallint, out_ctx);
    ASSERT NOT res.failed AND out_ctx.real_user_ref = dba_ref AND out_ctx.session_id = dba_session_id,
        format('unpublished www DBA1 session failed: %s', res.msg);

    RAISE NOTICE 'PASS public www invalid cookie fallback and protected boundary checks';
END $test$;
ROLLBACK;
