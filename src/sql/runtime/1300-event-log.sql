-- Ordinary registration events. NOTICE is independent of later business commit/rollback.
CREATE FUNCTION a_event_log_emit(
    in_ctx a_ctx, in_event text, in_object uuid DEFAULT NULL,
    in_comment text DEFAULT '', in_presentation text DEFAULT '', in_level smallint DEFAULT 3,
    in_presentation_before text DEFAULT NULL
) RETURNS uuid AS
$$
DECLARE
    event_id uuid := a_uuid_v7('f830'::a_table_id_domain);
    payload jsonb;
    real_name text;
    effective_name text;
BEGIN
    IF in_event IS NULL OR btrim(in_event) = '' OR in_level IS NULL OR in_level NOT BETWEEN 1 AND 4 THEN
        RAISE EXCEPTION 'Invalid event-log event or level';
    END IF;
    SELECT coalesce(nullif(name_from_vendor, ''), email, '') INTO real_name
        FROM a_auth_user WHERE id = in_ctx.real_user_ref;
    SELECT coalesce(nullif(name_from_vendor, ''), email, '') INTO effective_name
        FROM a_auth_user WHERE id = in_ctx.current_user_ref;
    payload := jsonb_build_object(
        'protocol', 'typeser.event-log', 'version', 1, 'schema', current_schema(),
        'event_id', event_id, 'occurred_at', clock_timestamp(), 'event', in_event, 'level', in_level,
        'real_user_ref', in_ctx.real_user_ref, 'current_user_ref', in_ctx.current_user_ref,
        'real_user_presentation', coalesce(real_name, ''),
        'current_user_presentation', coalesce(effective_name, ''),
        'object_ref', in_object, 'data_presentation', coalesce(in_presentation, ''),
        'data_presentation_before', in_presentation_before,
        'comment', coalesce(in_comment, ''), 'request_id', in_ctx.request_id,
        'session_id', in_ctx.session_id, 'application', coalesce(in_ctx.request_mode::text, ''),
        'site', in_ctx.site, 'operation', coalesce(in_ctx.proc, '')
    );
    RAISE NOTICE USING ERRCODE = 'T2L01', MESSAGE = payload::text;
    RETURN event_id;
END;
$$ LANGUAGE plpgsql VOLATILE SET client_min_messages = NOTICE;
REVOKE ALL ON FUNCTION a_event_log_emit(a_ctx,text,uuid,text,text,smallint,text) FROM PUBLIC, r1_runtime;

CREATE FUNCTION a_event_log_logout(in_cookie_hash text, in_entry_point integer,
    in_origin text, in_site smallint, in_mode text) RETURNS integer AS
$$
DECLARE ctx a_ctx;
BEGIN
    ctx.proc := 'logout';
    ctx.request_mode := in_mode::a_request_mode_enum;
    ctx.request_id := gen_random_uuid();
    ctx.site := a_runtime_site_ref(in_site);
    DELETE FROM a_auth_session s
    WHERE s.token_hash = decode(in_cookie_hash, 'hex') AND s.site_id = in_site
    RETURNING s.id, s.owner INTO ctx.session_id, ctx.real_user_ref;
    IF NOT FOUND THEN RETURN 0; END IF;
    ctx.current_user_ref := ctx.real_user_ref;
    PERFORM a_event_log_emit(ctx, 'R1.Session.Logout', NULL, 'Explicit logout');
    RETURN 1;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_event_log_logout(text,integer,text,smallint,text) FROM PUBLIC, r1_runtime;
