-- A publication may replace either default. Reset both after retiring the
-- previous configuration's handlers, including when the runtime is reused.
CREATE OR REPLACE PROCEDURE a_reset_publication_bindings() LANGUAGE plpgsql AS $bindings$
BEGIN
    CREATE OR REPLACE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text
    LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
    REVOKE ALL ON FUNCTION a_runtime_write_refusal(a_ctx) FROM PUBLIC,r1_runtime;
    CREATE OR REPLACE FUNCTION a_characteristic_binding(in_kind text, in_type text) RETURNS jsonb
    LANGUAGE sql IMMUTABLE AS $$ SELECT NULL::jsonb $$;
    REVOKE ALL ON FUNCTION a_characteristic_binding(text,text) FROM PUBLIC,r1_runtime;
END $bindings$;
REVOKE ALL ON PROCEDURE a_reset_publication_bindings() FROM PUBLIC,r1_runtime;
CALL a_reset_publication_bindings();

-- Resolve the requested operation and dispatch it to its configuration procedure.
DROP PROCEDURE IF EXISTS a_prepare_request_dispatch CASCADE;
CREATE PROCEDURE a_prepare_request_dispatch(INOUT ctx a_ctx, INOUT result a_result, IN in_json jsonb) AS
$$
DECLARE
    requested_trigger_id integer;
    sql_cmd text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    ctx.dispatch_target := NULL;
    -- Publish only recognized targets. These names cannot collide with custom procedure names.
    IF ctx.proc = 'info_register' AND in_json->>'operation' IN ('read','read_set','slice_first','slice_last','load','create','update','delete','write_set') THEN
        ctx.dispatch_target := 'info_register.' || (in_json->>'operation');
    ELSIF ctx.proc = 'print_template' AND in_json->>'action' IN ('read','save','restore') THEN
        ctx.dispatch_target := 'print_template.' || (in_json->>'action');
    ELSIF ctx.proc = 'register_totals' AND in_json->>'action' IN ('list','recalculate') THEN
        ctx.dispatch_target := 'register_totals.' || (in_json->>'action');
    ELSIF ctx.proc = 'skd_report' AND in_json->>'action' IN (
        'execute', 'details_read', 'drilldown', 'close_result', 'close_window', 'fields_expand',
        'settings_list', 'settings_read', 'settings_save', 'settings_reset', 'settings_delete',
        'variant_list', 'variant_read', 'variant_save', 'variant_delete'
    ) THEN
        ctx.dispatch_target := 'skd_report.' || (in_json->>'action');
    ELSIF ctx.proc = 'web_socket' AND in_json->>'phase' IN ('open','poll','complete') THEN
        ctx.dispatch_target := 'web_socket.' || (in_json->>'phase');
    END IF;
    IF ctx.proc <> 'custom_trigger' THEN RETURN; END IF;

    IF jsonb_typeof(in_json) IS DISTINCT FROM 'object'
       OR (SELECT count(*) FROM jsonb_object_keys(in_json)) NOT IN (2,3)
       OR in_json - ARRAY['trigger_id','value','operation_id'] <> '{}'::jsonb
       OR NOT in_json ? 'trigger_id'
       OR NOT in_json ? 'value'
       OR jsonb_typeof(in_json -> 'trigger_id') IS DISTINCT FROM 'number'
       OR coalesce(in_json ->> 'trigger_id', '') !~ '^[0-9]+$'
       OR jsonb_typeof(in_json -> 'value') IS DISTINCT FROM 'object'
    THEN
        call a_log_error(result.msg, result.failed,
            'Custom trigger request must contain only integer trigger_id and object value');
        RETURN;
    END IF;

    BEGIN
        requested_trigger_id := (in_json ->> 'trigger_id')::integer;
    EXCEPTION WHEN numeric_value_out_of_range THEN
        call a_log_error(result.msg, result.failed, 'Custom trigger_id is outside the integer range');
        RETURN;
    END;
    IF requested_trigger_id <= 0 THEN
        call a_log_error(result.msg, result.failed, 'Custom trigger_id must be positive');
        RETURN;
    END IF;

    sql_cmd := format('SELECT %I.a_get_custom_trigger_name_by_id($1, $2)', current_schema());
    EXECUTE sql_cmd INTO ctx.dispatch_target USING requested_trigger_id, ctx.site;
    IF ctx.dispatch_target IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Unknown custom trigger_id');
    ELSIF EXISTS(SELECT FROM a_exchange_operation x WHERE (x.trigger_id=requested_trigger_id
            OR x.procedure_name=ctx.dispatch_target) AND (x.trigger_id<>requested_trigger_id
            OR x.procedure_name<>ctx.dispatch_target OR NOT ctx.site=ANY(x.sites))) THEN
        CALL a_log_error(result.msg,result.failed,'Exchange operation is unavailable');
    END IF;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_run_on_user_request_triggers CASCADE;
CREATE PROCEDURE a_run_on_user_request_triggers(IN ctx a_ctx, INOUT result a_result) AS
$$
DECLARE
    trigger_names text[];
    trigger_name text;
    sql_cmd text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    EXECUTE format('SELECT %I.a_get_on_user_request_triggers($1)', current_schema())
        INTO trigger_names USING ctx.site;
    FOREACH trigger_name IN ARRAY coalesce(trigger_names, ARRAY[]::text[])
    LOOP
        IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN
            call a_log_error(result.msg, result.failed,
                'Invalid OnUserRequest trigger procedure name: ' || trigger_name);
            RETURN;
        END IF;
        call a_log_debug(result.msg, ctx.is_debug, 'execute OnUserRequest ' || trigger_name);
        sql_cmd := format(
            'SELECT * FROM %I.a_on_user_request_trigger_dispatch($1, $2, $3)',
            current_schema()
        );
        EXECUTE sql_cmd INTO STRICT result USING trigger_name, ctx, result;
        IF result.failed THEN RETURN; END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_run_on_client_application_start_triggers CASCADE;
CREATE PROCEDURE a_run_on_client_application_start_triggers(IN ctx a_ctx, INOUT result a_result) AS
$$
DECLARE
    trigger_names text[];
    trigger_name text;
    sql_cmd text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    EXECUTE format('SELECT %I.a_get_on_client_application_start_triggers($1)', current_schema())
        INTO trigger_names USING ctx.site;
    FOREACH trigger_name IN ARRAY coalesce(trigger_names, ARRAY[]::text[])
    LOOP
        IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN
            call a_log_error(result.msg, result.failed,
                'Invalid OnClientApplicationStart trigger procedure name: ' || trigger_name);
            RETURN;
        END IF;
        call a_log_debug(result.msg, ctx.is_debug, 'execute OnClientApplicationStart ' || trigger_name);
        sql_cmd := format(
            'SELECT * FROM %I.a_on_client_application_start_trigger_dispatch($1, $2, $3)',
            current_schema()
        );
        EXECUTE sql_cmd INTO STRICT result USING trigger_name, ctx, result;
        IF result.failed THEN RETURN; END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_check_operation_policy cascade;
CREATE PROCEDURE a_check_operation_policy(IN ctx a_ctx, INOUT result a_result) AS
$$
BEGIN
    if result.failed then return; end if;

    IF ctx.proc IN ('view', 'choice', 'get_obj', 'save_obj', 'delete_obj', 'edit_lock', 'info_register', 'characteristics', 'reference_tools', 'capabilities', 'print_template', 'register_totals', 'skd_report') THEN
        RETURN;
    END IF;

    IF ctx.proc = 'custom_trigger' THEN
        RETURN;
    END IF;

    IF ctx.request_mode IN ('www', 'corp') THEN
        call a_log_error(result.msg, result.failed,
            'Operation ' || ctx.proc || ' is not supported in ' || ctx.request_mode || ' mode');
    END IF;
END;
$$ LANGUAGE PLPGSQL;

DROP PROCEDURE if exists a_proc_mapping cascade;
CREATE PROCEDURE a_proc_mapping(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
DECLARE
    real_user a_auth_user%ROWTYPE;
BEGIN
    if result.failed then return; end if;

    IF ctx.proc = 'init' THEN
        call a_run_on_client_application_start_triggers(ctx, result);
        if result.failed then return; end if;
        SELECT * INTO STRICT real_user
        FROM a_auth_user
        WHERE id = ctx.real_user_ref;
        SELECT json_build_object(
            'email', auth_user.email,
            'name', auth_user.name_from_vendor,
            'picture', auth_user.picture_from_vendor,
            'impersonated', ctx.current_user_ref IS DISTINCT FROM ctx.real_user_ref,
            'real_user_ref', ctx.real_user_ref,
            'site_ref', ctx.site,
            'real_email', real_user.email,
            'reference_admin', a_reference_admin(ctx),
            'capabilities', a_www_capabilities(ctx),
            'real_name', real_user.name_from_vendor,
            'real_picture', real_user.picture_from_vendor
            ,'browser_session_kind', a_auth_session_cookie_kind(ctx.session_id)
            ,'web_socket_type', a_web_socket_type(ctx.site)
        )
        INTO STRICT out_json
        FROM a_auth_user auth_user
        WHERE auth_user.id = ctx.current_user_ref;
        return;
    END IF;

    IF ctx.proc = 'capabilities' THEN
        out_json := a_www_capabilities(ctx, in_json->>'epoch');
        RETURN;
    END IF;

    call a_check_operation_policy(ctx, result);
    if result.failed then return; end if;

    IF ctx.request_mode = 'www' then
        call a_call_www(ctx, result, in_json, out_json);
    ELSEIF ctx.request_mode = 'dev' then
        call a_call_www(ctx, result, in_json, out_json);
    ELSEIF ctx.request_mode = 'corp' then
        call a_call_www(ctx, result, in_json, out_json);
    ELSE
        call a_log_error(result.msg, result.failed, 'Unknown call - ' || ctx.proc);
    END IF;
END;
$$ LANGUAGE PLPGSQL;

DROP PROCEDURE IF EXISTS a_proc_mapping_dba CASCADE;
CREATE PROCEDURE a_proc_mapping_dba(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_json jsonb,
    INOUT out_json jsonb
) AS
$$
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.request_mode <> 'dba' THEN
        call a_log_error(result.msg, result.failed,
            'DBA resolver received request mode ' || coalesce(ctx.request_mode, '<NULL>'));
        RETURN;
    END IF;

    IF ctx.proc = 'init' THEN
        out_json := json_build_object('email', ctx.email);
    ELSIF ctx.proc = 'conf-save' THEN
        call a_call_conf(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'skd-describe' THEN
        call a_call_dba_skd_describe(ctx, result, in_json, out_json);
    ELSE
        call a_log_error(result.msg, result.failed, 'Unsupported DBA operation - ' || ctx.proc);
    END IF;
END;
$$ LANGUAGE PLPGSQL;
