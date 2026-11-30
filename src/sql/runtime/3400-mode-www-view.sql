-- View execution owns the ordered subscriber chain and the final query.
-- No suspended PL stack: the current ordinal and typed context are persisted.
-- ID-mode boundary of q_before_view_ctx / q_view_text_command; not PG field names.
CREATE FUNCTION a_view_snapshot(value a_before_view_ctx) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_strip_nulls(jsonb_build_object(
        '1',(value).view_ref,'2',(value).request::text,'3',nullif((value).settings,'{}'::jsonb),'4',(value).command,
        '5',(value).subscriber,'6',CASE (value).outcome WHEN 'applied' THEN 0 WHEN 'clarification' THEN 1 WHEN 'refusal' THEN 2 END,
        '7',(value).summary,'8',(value).question,'9',(value).clarification_id,'10',(value).cache_hit,
        '11',(value).subscriber_state::text,'12',(value).query_context::text));
$$;
CREATE FUNCTION a_view_restore(value jsonb) RETURNS a_before_view_ctx LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE restored a_before_view_ctx;
BEGIN
    PERFORM a_list_object(value, ARRAY['1','2','3','4','5','6','7','8','9','10','11','12']);
    IF NOT value ?& ARRAY['1','2','5','11','12'] OR value ->> '5' !~ '^[0-9]+$'
        OR (value ? '6' AND value ->> '6' NOT IN ('0','1','2')) THEN
        RAISE EXCEPTION 'Invalid typed View continuation';
    END IF;
    restored.view_ref := (value ->> '1')::uuid; restored.request := (value ->> '2')::jsonb;
    restored.settings := coalesce(value -> '3','{}'::jsonb); restored.command := value -> '4'; restored.subscriber := (value ->> '5')::integer;
    restored.outcome := CASE value ->> '6' WHEN '0' THEN 'applied'::a_view_outcome WHEN '1' THEN 'clarification'::a_view_outcome
        WHEN '2' THEN 'refusal'::a_view_outcome ELSE 'continue'::a_view_outcome END;
    restored.summary := value ->> '7'; restored.question := value ->> '8'; restored.clarification_id := (value ->> '9')::uuid;
    restored.cache_hit := (value ->> '10')::boolean; restored.subscriber_state := (value ->> '11')::jsonb;
    restored.query_context := (value ->> '12')::jsonb;
    RETURN restored;
END; $$;
CREATE PROCEDURE a_call_www_view(
    IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb, IN in_target_ref uuid DEFAULT NULL
) LANGUAGE plpgsql AS $$
DECLARE
    view_ctx a_before_view_ctx;
    ignored jsonb;
    pending jsonb;
    wire jsonb;
    query_result a_result;
    text_input jsonb := in_json -> '9';
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF (ctx.hook).state ? 'view_dispatch' THEN
        view_ctx := a_view_restore((ctx.hook).state -> 'view_dispatch');
        IF view_ctx.view_ref IS DISTINCT FROM (in_json ->> '1')::uuid THEN RAISE EXCEPTION 'Continuation View changed'; END IF;
        ctx.hook := ROW((ctx.hook).operation_id,(ctx.hook).request,(ctx.hook).step,(ctx.hook).state - 'view_dispatch',(ctx.hook).response)::a_hook_ctx;
    ELSE
        -- The existing compiler validates publication/site/projection/filter before
        -- subscribers can spend anything; admission does not execute the rows query.
        CALL a_call_www_view_query(ctx, result, in_json - '9', ignored, in_target_ref, true);
        IF result.failed THEN RETURN; END IF;
        view_ctx.view_ref := (in_json ->> '1')::uuid;
        view_ctx.query_context := ignored;
        view_ctx.request := in_json - '9';
        view_ctx.subscriber := 0;
        view_ctx.outcome := 'continue';
        view_ctx.settings := coalesce(text_input -> '8','{}'::jsonb);
        view_ctx.subscriber_state := '{}'::jsonb;
        IF a_has_view_subscribers(ctx.site) AND text_input IS NOT NULL THEN
            PERFORM a_list_object(text_input, ARRAY['1','2','3','4','5','6','7','8']);
            IF NOT text_input ?& ARRAY['2','3'] OR jsonb_typeof(text_input -> '2') <> 'string'
                OR jsonb_typeof(text_input -> '3') <> 'number' OR text_input ->> '3' !~ '^[0-9]+$'
                OR (text_input ->> '3')::numeric > 2147483647 OR (text_input ? '8' AND jsonb_typeof(text_input -> '8') <> 'object')
                OR (text_input ? '1' AND jsonb_typeof(text_input -> '1') <> 'string')
                OR octet_length(text_input::text) > 65536 THEN RAISE EXCEPTION 'Invalid View text command'; END IF;
            view_ctx.command := text_input;
            IF (view_ctx.command ->> '2')::uuid IS DISTINCT FROM (ctx.hook).operation_id THEN RAISE EXCEPTION 'View operation changed'; END IF;
        END IF;
    END IF;
    CALL a_before_view_dispatch(ctx, result, view_ctx);
    pending := a_hook_pending(ctx);
    IF pending IS NOT NULL THEN
        UPDATE a_hook SET state = state || jsonb_build_object('view_dispatch', a_view_snapshot(view_ctx))
        WHERE hook_id = (pending -> '$pg_hook' ->> 'hook_id')::uuid;
        out_json := pending; RETURN;
    END IF;
    IF result.failed THEN RETURN; END IF;
    IF view_ctx.outcome IN ('applied','refusal') AND
       (view_ctx.summary IS NULL OR length(view_ctx.summary) NOT BETWEEN 1 AND 2000 OR view_ctx.summary !~ '[^[:space:]]') THEN
        RAISE EXCEPTION 'A View text result requires a nonblank summary';
    END IF;
    IF view_ctx.outcome = 'clarification' AND
       (view_ctx.question IS NULL OR length(view_ctx.question) NOT BETWEEN 1 AND 2000 OR view_ctx.question !~ '[^[:space:]]') THEN
        RAISE EXCEPTION 'A View clarification requires a nonblank question';
    END IF;
    IF view_ctx.outcome IN ('clarification','refusal') THEN
        wire := jsonb_strip_nulls(jsonb_build_object('1',CASE WHEN view_ctx.outcome = 'clarification' THEN 1 ELSE 2 END,
            '2',(view_ctx.command ->> '2')::uuid,'3',(view_ctx.command ->> '3')::bigint,'4',view_ctx.summary,
            '5',view_ctx.question,'6',view_ctx.clarification_id,'7',coalesce(view_ctx.cache_hit,false)));
        out_json := jsonb_build_object('10',wire); RETURN;
    END IF;
    query_result := result;
    BEGIN
        CALL a_call_www_view_query(ctx, query_result, view_ctx.request, out_json, in_target_ref);
        IF query_result.failed AND view_ctx.outcome = 'applied' THEN
            RAISE EXCEPTION 'Accepted View query was refused';
        END IF;
    EXCEPTION WHEN OTHERS THEN
        IF view_ctx.outcome <> 'applied' THEN RAISE; END IF;
        CALL a_log_debug(result.msg,ctx.is_debug,'View query failure: ' || SQLSTATE || '-' || SQLERRM ||
            CASE WHEN query_result.failed THEN '; ' || array_to_string(query_result.msg,'; ') ELSE '' END);
        view_ctx.outcome := 'refusal'; view_ctx.summary := 'The View query failed; previous settings remain current.';
        out_json := jsonb_build_object('10',jsonb_build_object('1',2,'2',(view_ctx.command ->> '2')::uuid,
            '3',(view_ctx.command ->> '3')::bigint,'4',view_ctx.summary,'7',coalesce(view_ctx.cache_hit,false))); RETURN;
    END;
    result := query_result;
    IF result.failed THEN RETURN; END IF;
    IF view_ctx.outcome = 'applied' THEN
        out_json := out_json || jsonb_build_object('9',view_ctx.settings, '10',jsonb_build_object(
            '1',0,'2',(view_ctx.command ->> '2')::uuid,'3',(view_ctx.command ->> '3')::bigint + 1,
            '4',view_ctx.summary,'7',coalesce(view_ctx.cache_hit,false)));
    END IF;
END; $$;
