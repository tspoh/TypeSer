-- Install the database entry point that dispatches application requests and handles their transactions.
DROP PROCEDURE IF EXISTS a_call CASCADE;
DROP PROCEDURE IF EXISTS a_call_auth CASCADE;
DROP PROCEDURE IF EXISTS a_call_dba CASCADE;
DROP PROCEDURE IF EXISTS a_call_dba_conf_save_finalize CASCADE;
DROP PROCEDURE IF EXISTS a_call_runtime CASCADE;
DROP PROCEDURE IF EXISTS a_prepare_runtime_request CASCADE;
DROP PROCEDURE IF EXISTS a_admit_blob_write CASCADE;
DROP PROCEDURE IF EXISTS a_finish_blob_write CASCADE;
DROP PROCEDURE IF EXISTS a_runtime_debug_allowed CASCADE;
DROP PROCEDURE IF EXISTS a_set_blob_user_context CASCADE;
DROP PROCEDURE IF EXISTS a_set_blob_write_context CASCADE;
DROP FUNCTION IF EXISTS a_runtime_site_ref(text) CASCADE;
DROP FUNCTION IF EXISTS a_runtime_site_ref(smallint) CASCADE;

CREATE FUNCTION a_runtime_site_ref(in_site_id smallint)
RETURNS a_site_ref AS
$$
DECLARE
    v_type_suffix text;
BEGIN
    IF in_site_id IS NULL OR in_site_id <= 0 OR in_site_id > 7 THEN RETURN NULL; END IF;

    SELECT right(tm.id, 4)
      INTO v_type_suffix
      FROM a_type_map tm
     WHERE tm.t_typ = 't'
       AND tm.typ = 'md_site';
    IF NOT FOUND THEN RETURN NULL; END IF;

    RETURN (
        '00000000-0000-0000-0000-' ||
        lpad(to_hex(in_site_id::integer), 8, '0') ||
        v_type_suffix
    )::uuid::a_site_ref;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE PROCEDURE a_call_auth(
    in_site_id smallint,
    in_proc_str varchar,
    in_json_str character varying,
    OUT res jsonb
) AS
$$
DECLARE
    in_json jsonb;
    out_json jsonb := '{}'::jsonb;
    ctx a_ctx;
    result a_result;
    oauth_request a_auth_oauth_request;
BEGIN
    ctx.is_debug := false;--DON'T true in prod
    ctx.request_mode := 'auth';
    ctx.proc := in_proc_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY []::text[];
    result.user_substitution_allowed := false;

    BEGIN
        in_json := in_json_str::jsonb;
        IF ctx.proc = 'embedded_auth_begin' THEN
            CALL a_begin_embedded_auth(in_json,out_json);
        ELSIF ctx.proc = 'auth_context' THEN
            CALL a_auth_portal_context(in_json,out_json);
        ELSIF ctx.proc = 'auth_cancel' THEN
            oauth_request := a_auth_portal_request(in_json);
            IF oauth_request.id IS NULL THEN
                CALL a_log_error(result.msg,result.failed,'OAuth login request is invalid or expired.');
            ELSE
                out_json := jsonb_build_object('authorization_redirect',a_auth_callback(
                    oauth_request.redirect_uri,oauth_request.state,NULL,'access_denied'),
                    'cookies',to_jsonb(ARRAY[ROW('auth_intent','clear',oauth_request.id,'',0)::a_http_cookie_command]));
                DELETE FROM a_auth_oauth_request WHERE id=oauth_request.id;
            END IF;
        ELSIF ctx.proc IN ('new_auth', 'mcp_auth') THEN
            call a_log_debug(result.msg, ctx.is_debug, 'request_mode=' || ctx.request_mode);
            IF in_json ->> 'oauth_request_id' IS NOT NULL AND in_json ->> 'oauth_request_id' <> '' THEN
                oauth_request := a_auth_portal_request(in_json);
                IF oauth_request.id IS NULL OR in_json ->> 'provider_intent' IS DISTINCT FROM oauth_request.id::text THEN
                    CALL a_log_error(result.msg,result.failed,'OAuth provider intent is invalid or expired.');
                ELSE
                    in_json := in_json || jsonb_build_object('site_id',oauth_request.site_id,'request_mode',oauth_request.request_mode);
                    CALL a_new_auth_call(in_json,out_json,result.failed,result.msg,ctx.is_debug,true);
                    IF NOT result.failed THEN
                        out_json := jsonb_build_object('authorization_redirect',a_auth_callback(
                            oauth_request.redirect_uri,oauth_request.state,out_json ->> 'code',NULL),
                            'cookies',to_jsonb(ARRAY[ROW('auth_intent','clear',oauth_request.id,'',0)::a_http_cookie_command]));
                    END IF;
                END IF;
            ELSIF in_json ->> 'provider_intent' IS NOT NULL AND in_json ->> 'provider_intent' <> '' THEN
                CALL a_log_error(result.msg,result.failed,'OAuth provider intent requires its login request.');
            ELSE
                call a_new_auth_call(in_json, out_json, result.failed, result.msg, ctx.is_debug, ctx.proc = 'mcp_auth');
            END IF;
        ELSE
            call a_log_error(result.msg, result.failed, 'Unsupported auth operation - ' || ctx.proc);
        END IF;
    EXCEPTION
        WHEN others THEN
            CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
    END;

    IF result.failed THEN
        rollback;
        res := jsonb_build_object('ok', 0);
    ELSEIF out_json IS NULL THEN
        res := jsonb_build_object('ok', 1);
    ELSE
        res := jsonb_build_object('ok', 1) || out_json;
    END IF;
    result.msg := a_client_messages(result.msg, false);
    IF cardinality(result.msg) <> 0 THEN
        res := res || jsonb_build_object('msg', result.msg);
    END IF;
END;
$$ LANGUAGE PLPGSQL;

CREATE PROCEDURE a_call_dba(
    in_site_id smallint,
    in_entry_point_id integer,
    in_browser_origin varchar,
    in_cookie_hash varchar,
    in_bootstrap varchar,
    in_new_cookie_hash varchar,
    in_proc_str varchar,
    in_json_str character varying,
    OUT res jsonb
) AS
$$
DECLARE
    in_json jsonb;
    out_json jsonb := '{}'::jsonb;
    ctx a_ctx;
    authorized_ctx a_ctx;
    result a_result;
    is_initial boolean := false;
BEGIN
    ctx.is_debug := false;--DON'T true in prod
    ctx.request_mode := 'dba';
    ctx.proc := in_proc_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.site := NULL;
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY []::text[];
    result.user_substitution_allowed := false;

    BEGIN
        in_json := in_json_str::jsonb;
        call a_log_debug(result.msg, ctx.is_debug, ctx.proc || '; request_mode=' || ctx.request_mode);
        IF ctx.proc = 'init' THEN
            call a_check_browser_init(ctx, result, in_bootstrap, in_cookie_hash, in_entry_point_id,
                in_browser_origin, in_site_id, in_new_cookie_hash, authorized_ctx, is_initial);
        ELSE
            call a_check_browser_auth(ctx, result, in_cookie_hash, in_entry_point_id,
                in_browser_origin, in_site_id, authorized_ctx);
        END IF;
        IF NOT result.failed THEN
            ctx := authorized_ctx;
            CALL a_set_user_context(ctx);
        END IF;
    EXCEPTION
        WHEN others THEN
            CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
    END;

    IF NOT result.failed THEN
        BEGIN
            call a_proc_mapping_dba(ctx, result, in_json, out_json);
        EXCEPTION
            WHEN others THEN
                CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
        END;
    END IF;

    IF result.failed THEN
        /*
           conf-save is completed by CServicePgDba inside one explicit JDBC transaction:
           PostgreSQL builds the schema/View first, JDBC resolves result-column lineage,
           and the normalized Dynamic View fields are written before the client commits.
           Leave rollback to that caller; other DBA calls retain top-level rollback.
        */
        IF ctx.proc <> 'conf-save' THEN
            rollback;
        END IF;
        res := jsonb_build_object('ok', 0);
    ELSEIF out_json IS NULL THEN
        res := jsonb_build_object('ok', 1);
    ELSE
        res := out_json || jsonb_build_object('ok', 1);
    END IF;
    result.msg := a_client_messages(result.msg, ctx.is_debug);
    IF cardinality(result.msg) <> 0 THEN
        res := res || jsonb_build_object('msg', result.msg);
    END IF;
END;
$$ LANGUAGE PLPGSQL;

/*
   Internal second phase of the Java-owned conf-save transaction. It is not
   reachable through /api/dba/{procedure}; the public DBA resolver never maps
   conf-save-finalize. Context/auth/result construction intentionally mirrors
   a_call_dba so both phases enforce the same boundary independently.
*/
CREATE PROCEDURE a_call_dba_conf_save_finalize(
    in_site_id smallint,
    in_json_str character varying,
    OUT res jsonb
) AS
$$
DECLARE
    in_json jsonb;
    out_json jsonb := '{}'::jsonb;
    ctx a_ctx;
    authorized_ctx a_ctx;
    result a_result;
BEGIN
    ctx.is_debug := false;--DON'T true in prod
    ctx.request_mode := 'dba';
    ctx.proc := 'conf-save-finalize';
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY []::text[];
    result.user_substitution_allowed := false;

    BEGIN
        in_json := in_json_str::jsonb;
        call a_log_debug(result.msg, ctx.is_debug, ctx.proc || '; request_mode=' || ctx.request_mode);
        ctx.site := a_runtime_site_ref(in_site_id);
        ctx.current_user_ref := a_current_user_ref();
        ctx.real_user_ref := a_real_user_ref();
        call a_check_browser_user(ctx, result, ctx.current_user_ref, authorized_ctx);
        IF NOT result.failed THEN
            ctx := authorized_ctx;
            CALL a_set_user_context(ctx);
            call a_call_conf_finalize(ctx, result, in_json, out_json);
        END IF;
    EXCEPTION
        WHEN others THEN
            CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
    END;

    IF result.failed THEN
        /* CServicePgDba owns rollback for both conf-save phases. */
        res := jsonb_build_object('ok', 0);
    ELSEIF out_json IS NULL THEN
        res := jsonb_build_object('ok', 1);
    ELSE
        res := out_json || jsonb_build_object('ok', 1);
    END IF;
    result.msg := a_client_messages(result.msg, ctx.is_debug);
    IF cardinality(result.msg) <> 0 THEN
        res := res || jsonb_build_object('msg', result.msg);
    END IF;
END;
$$ LANGUAGE PLPGSQL;

/*
   Internal Java fallback check. It reuses the ordinary authenticated runtime
   real-session authority after an escaped JDBC error. The original substitution
   decision is unavailable here; never infer it from by_user or rerun handlers.
   It is not exposed by a public procedure resolver.
*/
CREATE PROCEDURE a_runtime_debug_allowed(
    in_request_mode_str varchar,
    in_site_id smallint,
    in_entry_point_id integer,
    in_browser_origin varchar,
    in_cookie_hash varchar,
    in_by_user varchar,
    OUT allowed boolean
) AS
$$
DECLARE
    ctx a_ctx;
    authorized_ctx a_ctx;
    result a_result;
BEGIN
    allowed := false;
    IF in_request_mode_str NOT IN ('www', 'corp', 'dev') THEN
        RETURN;
    END IF;

    ctx.is_debug := false;
    ctx.proc := 'java-error-debug-check';
    ctx.request_mode := in_request_mode_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.site := a_runtime_site_ref(in_site_id);
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY[]::text[];
    result.user_substitution_allowed := false;

    IF ctx.site IS NULL THEN RETURN; END IF;

    BEGIN
        CALL a_check_browser_auth(ctx, result, in_cookie_hash, in_entry_point_id,
            in_browser_origin, in_site_id, authorized_ctx);
    EXCEPTION
        WHEN others THEN
            RETURN;
    END;

    allowed := NOT result.failed AND coalesce(authorized_ctx.is_debug, false);
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_set_blob_user_context(
    in_request_mode_str varchar,
    in_site_id smallint,
    in_real_user_ref a_auth_user_uuid,
    in_by_user varchar,
    OUT authorized boolean
) AS
$$
DECLARE
    ctx a_ctx;
    authorized_ctx a_ctx;
    substituted_ctx a_ctx;
    result a_result;
BEGIN
    authorized := false;
    IF in_request_mode_str NOT IN ('www', 'corp', 'dev') THEN RETURN; END IF;

    ctx.is_debug := false;
    ctx.proc := 'blob-read';
    ctx.request_mode := in_request_mode_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.site := a_runtime_site_ref(in_site_id);
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY[]::text[];
    result.user_substitution_allowed := false;
    IF ctx.site IS NULL THEN RETURN; END IF;

    CALL a_check_browser_user(ctx,result,in_real_user_ref,authorized_ctx);
    IF NOT result.failed THEN
        CALL a_apply_user_substitution(authorized_ctx, result, in_by_user, substituted_ctx);
        IF NOT result.failed THEN authorized_ctx := substituted_ctx; END IF;
    END IF;
    IF result.failed THEN RETURN; END IF;

    CALL a_set_user_context(authorized_ctx);
    CALL a_run_on_user_request_triggers(authorized_ctx, result);
    CALL a_require_user_substitution_authorized(authorized_ctx, result, in_by_user);
    IF result.failed THEN RETURN; END IF;
    authorized := true;
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_set_blob_write_context(
    in_request_mode_str varchar,
    in_site_id smallint,
    in_real_user_ref a_auth_user_uuid,
    OUT authorized boolean
) AS
$$
DECLARE
    ctx a_ctx;
    authorized_ctx a_ctx;
    result a_result;
BEGIN
    authorized := false;
    IF in_request_mode_str NOT IN ('www', 'corp', 'dev') THEN RETURN; END IF;

    ctx.is_debug := false;
    ctx.proc := 'save_obj';
    ctx.request_mode := in_request_mode_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.site := a_runtime_site_ref(in_site_id);
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY[]::text[];
    result.user_substitution_allowed := false;
    IF ctx.site IS NULL THEN RETURN; END IF;

    CALL a_check_browser_user(ctx, result, in_real_user_ref, authorized_ctx);
    IF result.failed THEN RETURN; END IF;
    CALL a_set_user_context(authorized_ctx);
    authorized := true;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_set_blob_visitor_context(
    in_request_mode_str varchar,
    in_site_id smallint,
    OUT authorized boolean
) AS
$$
DECLARE
    ctx a_ctx;
BEGIN
    authorized := false;
    IF in_request_mode_str <> 'www' THEN RETURN; END IF;
    IF NOT a_configuration_is_published() THEN RETURN; END IF;
    ctx.is_debug := false;
    ctx.proc := 'blob-read';
    ctx.request_mode := in_request_mode_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.site := a_runtime_site_ref(in_site_id);
    ctx.dispatch_target := NULL;
    IF ctx.site IS NULL THEN RETURN; END IF;
    CALL a_set_user_context(ctx);
    authorized := true;
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_prepare_runtime_request(
    in_request_mode_str varchar, in_site_id smallint, in_entry_point_id integer,
    in_browser_origin varchar, in_cookie_hash varchar, in_bootstrap varchar,
    in_new_cookie_hash varchar, in_proc_str varchar, in_json_str varchar, in_by_user varchar,
    INOUT ctx a_ctx, INOUT result a_result, OUT in_json jsonb, OUT is_initial boolean
) AS $$
DECLARE
    authorized_ctx a_ctx;
BEGIN
    is_initial := false;
    ctx.request_id := gen_random_uuid();
    ctx.is_debug := false;--DON'T true in prod
    ctx.proc := in_proc_str;
    ctx.email := '';
    ctx.current_user_ref := NULL;
    ctx.real_user_ref := NULL;
    ctx.site := NULL;
    ctx.dispatch_target := NULL;
    result.failed := false;
    result.msg := ARRAY []::text[];
    result.user_substitution_allowed := false;

    BEGIN
        IF in_request_mode_str NOT IN ('www', 'corp', 'dev') THEN
            call a_log_error(result.msg, result.failed,
                'Unsupported runtime request mode - ' || COALESCE(in_request_mode_str, '<NULL>'));
        ELSE
            ctx.request_mode := in_request_mode_str;
        END IF;
        in_json := in_json_str::jsonb;
        IF NOT result.failed THEN
            call a_log_debug(result.msg, ctx.is_debug, ctx.proc || '; request_mode=' || ctx.request_mode);
            IF ctx.proc = 'init' THEN
                call a_check_browser_init(ctx, result, in_bootstrap, in_cookie_hash, in_entry_point_id,
                    in_browser_origin, in_site_id, in_new_cookie_hash, authorized_ctx, is_initial);
            ELSE
                call a_check_browser_auth(ctx, result, in_cookie_hash, in_entry_point_id,
                    in_browser_origin, in_site_id, authorized_ctx);
            END IF;
            IF NOT result.failed THEN
                ctx := authorized_ctx;
                IF is_initial THEN
                    PERFORM a_event_log_emit(ctx, '_$Session$_.Authentication');
                END IF;
                call a_apply_user_substitution(ctx, result, in_by_user, authorized_ctx);
                IF NOT result.failed THEN ctx := authorized_ctx; END IF;
            ELSE
                PERFORM a_event_log_emit(ctx, '_$Session$_.AuthenticationError', NULL,
                    'Browser authentication rejected', '', 2::smallint);
            END IF;
        END IF;
        IF NOT result.failed THEN
            ctx.site := a_runtime_site_ref(in_site_id);
            IF ctx.site IS NULL THEN
                call a_log_error(result.msg, result.failed,
                    CASE WHEN NOT a_configuration_is_published() THEN
                        'DBA1 must initialize the system with Save to PG before other users can sign in.'
                    ELSE 'Runtime site is unavailable - ' || COALESCE(in_site_id::text, '<NULL>') END);
            END IF;
        END IF;
        IF NOT result.failed THEN
            IF NOT a_auth_session_request_allowed(ctx,in_json) THEN
                call a_log_error(result.msg,result.failed,'This embedded session cannot perform the requested operation.');
            END IF;
            CALL a_set_user_context(ctx);
            call a_prepare_request_dispatch(ctx, result, in_json);
            IF ctx.proc='custom_trigger' AND NOT result.failed AND
                EXISTS (SELECT FROM a_exchange_operation WHERE procedure_name=ctx.dispatch_target) THEN
                CALL a_exchange_admission(ctx,result,in_json);
            ELSE
                call a_run_on_user_request_triggers(ctx, result);
            END IF;
            call a_require_user_substitution_authorized(ctx, result, in_by_user);
        END IF;
    EXCEPTION
        WHEN others THEN
            -- Candidate by_user authority is not accepted if admission raises.
            ctx.current_user_ref := ctx.real_user_ref;
            PERFORM a_event_log_emit(ctx, '_$PerformError$_', NULL,
                'Request admission failed: ' || SQLSTATE, '', 1::smallint);
            CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
    END;

    IF coalesce(in_by_user, '') <> '' AND ctx.real_user_ref IS NOT NULL THEN
        IF result.failed THEN ctx.current_user_ref := ctx.real_user_ref; END IF;
        PERFORM a_event_log_emit(ctx,
            CASE WHEN result.failed THEN 'R1.UserSubstitution.Denied' ELSE 'R1.UserSubstitution.Allowed' END);
    END IF;

END;
$$ LANGUAGE plpgsql;

-- Internal connection/transaction-owned admission. No public HTTP procedure maps here.
CREATE PROCEDURE a_admit_blob_write(
    in_request_mode_str varchar, in_site_id smallint, in_entry_point_id integer,
    in_browser_origin varchar, in_cookie_hash varchar, in_json_str varchar, in_by_user varchar,
    OUT res jsonb
) AS $$
DECLARE
    ctx a_ctx;
    result a_result;
    request jsonb;
    is_initial boolean;
BEGIN
    CALL a_prepare_runtime_request(in_request_mode_str, in_site_id, in_entry_point_id,
        in_browser_origin, in_cookie_hash, '', '', 'save_obj', in_json_str, in_by_user,
        ctx, result, request, is_initial);
    IF result.failed THEN
        res := jsonb_build_object('ok', 0, 'msg', a_client_messages(result.msg, ctx.is_debug));
        RETURN;
    END IF;
    CREATE TEMP TABLE a_blob_admission (
        ctx a_ctx NOT NULL, result a_result NOT NULL, request jsonb NOT NULL,
        entry_point_id integer NOT NULL, site_id smallint NOT NULL,
        browser_origin varchar, cookie_hash varchar, by_user varchar
    ) ON COMMIT DROP;
    INSERT INTO pg_temp.a_blob_admission VALUES
        (ctx, result, request, in_entry_point_id, in_site_id, in_browser_origin, in_cookie_hash, in_by_user);
    res := jsonb_build_object('ok', 1);
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_finish_blob_write(in_json_str varchar, OUT res jsonb) AS $$
DECLARE
    admission record;
    ctx a_ctx;
    authenticated_ctx a_ctx;
    effective_ctx a_ctx;
    write_refusal text;
    result a_result;
    out_json jsonb := '{}'::jsonb;
BEGIN
    IF to_regclass('pg_temp.a_blob_admission') IS NULL THEN
        res := jsonb_build_object('ok', 0, 'msg', ARRAY['e:Multipart write admission is missing']);
        RETURN;
    END IF;
    SELECT * INTO STRICT admission FROM pg_temp.a_blob_admission;
    ctx := admission.ctx;
    result := admission.result;
    BEGIN
        IF in_json_str::jsonb IS DISTINCT FROM admission.request OR ctx.proc <> 'save_obj' THEN
            CALL a_log_error(result.msg, result.failed, 'Multipart request changed after admission');
        END IF;
        -- Recheck the session and effective account before consuming staged bytes.
        IF NOT result.failed THEN
            CALL a_check_browser_auth(ctx, result, admission.cookie_hash, admission.entry_point_id,
                admission.browser_origin, admission.site_id, authenticated_ctx);
        END IF;
        IF NOT result.failed THEN
            CALL a_apply_user_substitution(authenticated_ctx, result, admission.by_user, effective_ctx);
            IF NOT result.failed AND coalesce(admission.by_user,'') <> '' THEN
                result.user_substitution_allowed := false;
                CALL a_set_user_context(effective_ctx);
                CALL a_run_on_user_request_triggers(effective_ctx,result);
            END IF;
            CALL a_require_user_substitution_authorized(effective_ctx, result, admission.by_user);
            IF effective_ctx.real_user_ref IS DISTINCT FROM ctx.real_user_ref
                OR effective_ctx.current_user_ref IS DISTINCT FROM ctx.current_user_ref
                OR effective_ctx.session_id IS DISTINCT FROM ctx.session_id
                OR effective_ctx.site IS DISTINCT FROM ctx.site
                OR effective_ctx.request_mode IS DISTINCT FROM ctx.request_mode THEN
                CALL a_log_error(result.msg, result.failed, 'Multipart authority changed after admission');
            END IF;
        END IF;
        IF NOT result.failed THEN
            ctx.is_debug := ctx.is_debug AND coalesce(effective_ctx.is_debug, false);
            CALL a_set_user_context(ctx);
            write_refusal := a_runtime_write_refusal(ctx);
            IF write_refusal IS NULL THEN
                CALL a_proc_mapping(ctx, result, admission.request, out_json);
            ELSE
                CALL a_log_error(result.msg, result.failed, write_refusal);
            END IF;
        END IF;
    EXCEPTION WHEN others THEN
        PERFORM a_event_log_emit(ctx, '_$PerformError$_', NULL,
            'Operation failed: ' || SQLSTATE, '', 1::smallint);
        CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
    END;
    IF result.failed THEN res := jsonb_build_object('ok', 0);
    ELSE res := coalesce(out_json, '{}'::jsonb) || jsonb_build_object('ok', 1);
    END IF;
    result.msg := a_client_messages(result.msg, ctx.is_debug);
    IF cardinality(result.msg) <> 0 THEN res := res || jsonb_build_object('msg', result.msg); END IF;
    DELETE FROM pg_temp.a_blob_admission;
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_call_runtime(
    in_request_mode_str varchar,
    in_site_id smallint,
    in_entry_point_id integer,
    in_browser_origin varchar,
    in_cookie_hash varchar,
    in_bootstrap varchar,
    in_new_cookie_hash varchar,
    in_proc_str varchar,
    in_json_str character varying,
    in_by_user varchar,
    OUT res jsonb,
    in_atomic boolean DEFAULT false,
    in_web_socket boolean DEFAULT false,
    in_client_ip inet DEFAULT NULL
) AS
$$
DECLARE
    in_json jsonb;
    out_json jsonb := '{}'::jsonb;
    ctx a_ctx;
    authorized_ctx a_ctx;
    result a_result;
    is_initial boolean := false;
BEGIN
    IF in_atomic AND in_proc_str <> 'save_obj' THEN
        RAISE EXCEPTION 'Atomic runtime entry is restricted to save_obj';
    END IF;
    IF in_proc_str='custom_trigger' AND a_exchange_marked(in_json_str) THEN
        CALL a_exchange_runtime(in_request_mode_str,in_site_id,in_entry_point_id,in_browser_origin,
            in_cookie_hash,in_json_str,in_by_user,in_client_ip,false,res);
        RETURN;
    END IF;
    ctx.client_ip := in_client_ip;
    CALL a_prepare_runtime_request(in_request_mode_str, in_site_id, in_entry_point_id,
        in_browser_origin, in_cookie_hash, in_bootstrap, in_new_cookie_hash,
        in_proc_str, in_json_str, in_by_user, ctx, result, in_json, is_initial);

    IF NOT result.failed THEN
        CALL a_hook_enter(ctx, in_json);
        CALL a_hook_recover(ctx,res);
        IF res IS NOT NULL THEN RETURN; END IF;
        IF ctx.proc = 'web_socket' THEN
            IF NOT in_web_socket THEN
                CALL a_log_error(result.msg, result.failed, 'WebSocket phases require the server transport');
            ELSE
                CALL a_call_web_socket(ctx, result, in_json, out_json);
            END IF;
        ELSIF ctx.proc = 'custom_trigger' THEN
            -- CustomTrigger is deliberately outside an EXCEPTION block. Its CALL-only
            -- stack may control transaction boundaries; an unhandled error must reach JDBC.
            call a_proc_mapping(ctx, result, in_json, out_json);
        ELSE
            BEGIN
                call a_proc_mapping(ctx, result, in_json, out_json);
            EXCEPTION
                WHEN others THEN
                    PERFORM a_event_log_emit(ctx, '_$PerformError$_', NULL,
                        'Operation failed: ' || SQLSTATE, '', 1::smallint);
                    CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
            END;
        END IF;
    END IF;

    IF NOT result.failed AND ctx.proc = 'init' THEN
        PERFORM a_event_log_emit(ctx, '_$Session$_.Start', NULL,
            jsonb_build_object('message', 'Server init completed', 'ip', host(ctx.client_ip))::text);
    END IF;

    IF NOT result.failed AND a_hook_pending(ctx) IS NOT NULL THEN
        IF in_atomic OR ctx.proc NOT IN ('view','custom_trigger') THEN RAISE EXCEPTION 'Atomic boundary cannot yield'; END IF;
        res := a_hook_pending(ctx);
        CALL a_hook_finish(ctx,res);
        RETURN;
    END IF;
    IF result.failed THEN
        IF NOT in_atomic THEN rollback; END IF;
        res := jsonb_build_object('ok', 0);
    ELSEIF out_json IS NULL THEN
        res := jsonb_build_object('ok', 1);
    ELSE
        res := out_json || jsonb_build_object('ok', 1);
    END IF;
    result.msg := a_client_messages(result.msg, ctx.is_debug);
    IF cardinality(result.msg) <> 0 THEN
        res := res || jsonb_build_object('msg', result.msg);
    END IF;
    CALL a_hook_finish(ctx, res);
END;
$$ LANGUAGE PLPGSQL;
