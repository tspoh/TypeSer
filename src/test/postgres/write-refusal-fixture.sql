UPDATE a_type_map SET on_write=array_append(on_write,'event_refusal')
WHERE type_name IN ('demo_warehouse','demo_attachment');
ALTER FUNCTION a_on_write_trigger_dispatch(text,a_ctx,a_result,a_on_write_ctx,anyelement) RENAME TO original_write_dispatch;
CREATE FUNCTION a_on_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_on_write_ctx, in_object_row anyelement)
RETURNS a_write_outcome LANGUAGE plpgsql AS $$
DECLARE saved uuid := in_write_ctx.ref;
BEGIN
    IF in_trigger_name <> 'event_refusal' THEN
        RETURN original_write_dispatch(in_trigger_name,in_ctx,in_result,in_write_ctx,in_object_row);
    END IF;
    ASSERT in_ctx.proc='save_obj' AND saved IS NOT NULL;
    IF EXISTS (SELECT FROM demo_warehouse WHERE ref$=saved AND description$='RealTop') THEN RETURN ROW(in_result,in_write_ctx.write_state,in_write_ctx.sets)::a_write_outcome; END IF;
    IF EXISTS (SELECT FROM demo_attachment WHERE ref$=saved AND file_name$='refusal.txt') THEN
        ASSERT EXISTS (SELECT FROM a_blob WHERE owner=saved AND data='refusal bytes'::bytea);
    ELSE
        ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$=saved);
    END IF;
    INSERT INTO refusal_events VALUES (saved);
    CALL a_log_error(in_result.msg,in_result.failed,'Write refused by OnWrite');
    RETURN ROW(in_result,in_write_ctx.write_state,in_write_ctx.sets)::a_write_outcome;
END $$;
