-- Optional ordinary configuration register; no subscription/audit queue or schema adoption.
CREATE OR REPLACE FUNCTION a_web_socket_type(in_site a_site_ref)
RETURNS text AS $$
DECLARE
    register_type record;
    user_dimension record;
BEGIN
    SELECT * INTO register_type FROM a_type_map WHERE type_name = 'app_web_socket';
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF register_type.typ <> 'md_independent_info_register' OR register_type.t_typ <> 't' THEN
        RAISE EXCEPTION 'app_web_socket must be an independent information register';
    END IF;
    SELECT * INTO user_dimension FROM a_type_field_map
     WHERE owner_id = register_type.id AND field_typ = 'd' ORDER BY attnum LIMIT 1;
    IF NOT FOUND OR user_dimension.field_type_t_typ <> 'f' OR NOT EXISTS (
        SELECT 1 FROM a_type_map reference_type
        JOIN a_type_map target_type ON target_type.id = '1' || right(reference_type.id, 4)
        WHERE reference_type.id = user_dimension.field_type_id AND reference_type.t_typ = 'f'
          AND target_type.t_typ = 't' AND target_type.type_name = 'app_user'
    ) THEN
        RAISE EXCEPTION 'app_web_socket first dimension must reference app_user';
    END IF;
    IF in_site = ANY(register_type.sites) THEN RETURN register_type.id; END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE PROCEDURE a_call_web_socket(
    IN ctx a_ctx, INOUT result a_result, IN input jsonb, INOUT output jsonb
) AS $$
DECLARE
    type_id text;
    register_type record;
    user_dimension record;
    field record;
    output_expr text;
    batch jsonb;
    keys jsonb;
    removed jsonb;
    statement text;
    key_parts text[] := '{}';
BEGIN
    IF result.failed THEN RETURN; END IF;
    type_id := a_web_socket_type(ctx.site);
    IF type_id IS NULL THEN
        CALL a_log_error(result.msg, result.failed, 'WebSocket is unavailable for this site');
        RETURN;
    END IF;
    SELECT * INTO STRICT register_type FROM a_type_map WHERE id = type_id;
    SELECT * INTO STRICT user_dimension FROM a_type_field_map
     WHERE owner_id = type_id AND field_typ = 'd' ORDER BY attnum LIMIT 1;
    IF jsonb_typeof(input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid WebSocket phase'; END IF;

    IF input = '{"phase":"open"}'::jsonb THEN
        output := jsonb_build_object('type_id', type_id, 'poll_ms', 1000);
    ELSIF input = '{"phase":"poll"}'::jsonb THEN
        output_expr := a_conf_full_json_expr(type_id, 'r', false);
        statement := format($query$
            SELECT count(*)::integer, coalesce(jsonb_agg(entry), '[]'::jsonb)
            FROM (
                SELECT jsonb_build_object('record', %s, 'receipt', jsonb_build_object(
                    'tid', r.ctid::text, 'xmin', r.xmin::text)) AS entry
                FROM %I.%I r WHERE r.%I = %L::uuid
                ORDER BY r.ctid LIMIT 64
            ) selected
        $query$, output_expr, current_schema(), register_type.type_name,
            user_dimension.field_name, ctx.current_user_ref);
        -- The final read, including any configuration Select RLS, runs as r1_runtime.
        SELECT rows INTO batch FROM a_execute_rls_list_query(statement, NULL, current_schema());
        IF octet_length(batch::text) > 65536 THEN RAISE EXCEPTION 'WebSocket batch exceeds 64 KiB'; END IF;
        output := jsonb_build_object('type_id', type_id, 'relation', register_type.class_oid::text,
            'batch', batch, 'poll_ms', 1000);
    ELSIF input ->> 'phase' = 'complete' THEN
        IF input - ARRAY['phase','relation','receipts'] <> '{}'::jsonb
           OR jsonb_typeof(input -> 'receipts') IS DISTINCT FROM 'array'
           OR jsonb_array_length(input -> 'receipts') NOT BETWEEN 1 AND 64 THEN
            RAISE EXCEPTION 'Invalid WebSocket completion';
        END IF;
        -- A publication replacing the relation cannot complete an old physical batch.
        IF input ->> 'relation' IS DISTINCT FROM register_type.class_oid::text THEN
            RAISE EXCEPTION 'WebSocket relation changed before completion';
        END IF;
        FOR field IN SELECT * FROM a_type_field_map
            WHERE owner_id = type_id AND field_typ = 'd' ORDER BY attnum LOOP
            key_parts := key_parts || format('%L, (%s) -> %L', field.field_id,
                a_conf_full_json_expr(type_id, 'r', false), field.field_id);
        END LOOP;
        -- Lock only surviving exact tuple versions. A rewrite, including ABA, has a new xmin/ctid.
        statement := format($query$
            SELECT coalesce(jsonb_agg(jsonb_build_object(%s)), '[]'::jsonb)
            FROM (SELECT r.* FROM %I.%I r
                WHERE r.%I = $1::uuid AND EXISTS (
                    SELECT FROM jsonb_to_recordset($2) AS sent(tid text, xmin text)
                    WHERE r.ctid::text = sent.tid AND r.xmin::text = sent.xmin)
                FOR UPDATE OF r) r
        $query$, array_to_string(key_parts, ', '), current_schema(), register_type.type_name,
            user_dimension.field_name);
        EXECUTE statement INTO keys USING ctx.current_user_ref, input -> 'receipts';
        CALL a_call_json_info_register(ctx, result, type_id, 'delete', keys, '{}', removed);
        output := jsonb_build_object('cleared', jsonb_array_length(keys));
    ELSE
        RAISE EXCEPTION 'Unknown WebSocket phase';
    END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_call_web_socket(a_ctx,a_result,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON PROCEDURE a_call_web_socket(a_ctx,a_result,jsonb,jsonb) TO CURRENT_USER;
