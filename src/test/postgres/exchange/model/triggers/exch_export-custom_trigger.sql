--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_exch_export CASCADE;
CREATE PROCEDURE event_exch_export(
    IN ctx a_ctx,
    IN input_value exch_export_in,
    INOUT result a_result,
    OUT output_value exch_export_out
) AS
--MD>>
$body$
DECLARE
    peer uuid;
    message_text text;
    selected jsonb;
    dictionary uuid;
    header jsonb;
    preview jsonb;
BEGIN
    CALL a_exchange_require_entry(ctx, 'export');
    peer := a_exchange_node_by_code('exchange_nodes', input_value.node_code$);
    IF fixture_flag('restart_write')='true' THEN
        CALL a_exchange_begin_write(ctx,'exchange_nodes',peer,input_value.expected_channel_id$,input_value.export_id$,header);
        CALL a_exchange_select_changes('exchange_nodes',peer,(header->>'message_no')::bigint,preview);
        CALL a_exchange_cancel_write('exchange_nodes',peer);
        CALL fixture_step(ctx,result,'after_cancel');
    END IF;
    IF input_value.retry_message_no$=0 THEN
        selected:=fixture_flag('server_filter');
        IF selected IS NOT NULL THEN dictionary:=(a_exchange_plan('exchange_nodes')).dictionary; END IF;
    END IF;
    CALL a_exchange_export_message(ctx, result, 'exchange_nodes', peer,
        input_value.expected_channel_id$, input_value.export_id$, message_text,
        selected, input_value.retry_message_no$::bigint, dictionary, fixture_callback('send'));
    output_value.message_json$ := CASE WHEN fixture_flag('alter_output')='true' THEN message_text||'!' ELSE message_text END;
    CALL fixture_after_call(ctx, result, 'export');
END;
$body$ LANGUAGE plpgsql;
