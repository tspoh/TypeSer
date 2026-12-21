--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_exch_import CASCADE;
CREATE PROCEDURE event_exch_import(
    IN ctx a_ctx,
    IN input_value exch_import_in,
    INOUT result a_result,
    OUT output_value exch_import_out
) AS
--MD>>
$body$
DECLARE
    summary jsonb;
    partial jsonb;
    state jsonb;
    sender uuid;
BEGIN
    CALL a_exchange_require_entry(ctx, 'import');
    CALL fixture_step(ctx,result,'before_read');
    IF fixture_flag('unfinished')='true' THEN
        partial:=input_value.message_json$::jsonb;
        CALL a_exchange_begin_read(ctx,'exchange_nodes',partial->'header',state);
        sender:=(state->>'sender')::uuid;
        CALL a_exchange_apply_items(ctx,result,'exchange_nodes',sender,partial->'items',summary);
        output_value.result_json$:=summary::text;
        RETURN;
    END IF;
    IF fixture_flag('read_mode') IS NOT NULL THEN
        CALL a_exchange_read_message(ctx,'exchange_nodes',input_value.message_json$,state,
            CASE WHEN fixture_flag('replace_claim') IS NOT NULL THEN fixture_flag('replace_claim')#>>'{}'
                ELSE input_value.allowed_mode$ END,
            fixture_flag('keep_queue') IS DISTINCT FROM 'true',fixture_flag('read_mode')#>>'{}');
        INSERT INTO fixture_events VALUES ('read_mode',jsonb_build_object(
            'claim',input_value.allowed_mode$,'channel',(a_exchange_phase('prepared')).allowed_mode,
            'effective',(a_exchange_phase('prepared')).read_mode,'session',state));
    ELSE
        CALL a_exchange_read_message(ctx, 'exchange_nodes', input_value.message_json$, state,
            input_value.allowed_mode$, fixture_flag('keep_queue') IS DISTINCT FROM 'true');
    END IF;
    sender := (state->>'sender')::uuid;
    IF fixture_flag('restart_read')='true' THEN
        CALL a_exchange_cancel_read('exchange_nodes',sender);
        CALL a_exchange_read_message(ctx,'exchange_nodes',input_value.message_json$,state,
            input_value.allowed_mode$,true);
        sender:=(state->>'sender')::uuid;
    END IF;
    CALL fixture_step(ctx,result,'before_items');
    IF (state->>'ack')::bigint>0 AND fixture_flag('keep_queue') IS DISTINCT FROM 'true' THEN
        CALL a_exchange_delete_change_records(ctx,'exchange_nodes',ARRAY[sender],NULL,NULL,(state->>'ack')::bigint);
    END IF;
    CALL a_exchange_apply_items(ctx,result,'exchange_nodes',sender,input_value.message_json$::jsonb->'items',
        summary,fixture_callback('receive'),coalesce(fixture_flag('source_role')#>>'{}','universal'));
    CALL fixture_step(ctx,result,'after_items');
    CALL a_exchange_end_read('exchange_nodes',sender,(state->>'number')::bigint);
    CALL fixture_step(ctx,result,'after_read');
    output_value.result_json$ := CASE WHEN fixture_flag('alter_output')='true' THEN '{}' ELSE summary::text END;
    CALL fixture_after_call(ctx, result, 'import');
END;
$body$ LANGUAGE plpgsql;
