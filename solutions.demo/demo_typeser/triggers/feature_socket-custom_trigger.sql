--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_feature_socket CASCADE;
CREATE PROCEDURE event_feature_socket(
    IN ctx a_ctx,
    IN input_value demo_link_input,
    INOUT result a_result,
    OUT output_value demo_link_result
) AS
--MD>>
$body$
DECLARE
    notice app_web_socket;
    records app_web_socket[];
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT demo_workspace_member(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'An application account is required.'); RETURN;
    END IF;
    notice.user$ := ctx.current_user_ref;
    notice.message_id$ := gen_random_uuid()::text;
    notice.text$ := 'Review notice';
    records := ARRAY[notice];
    CALL a_call_save_info_register(ctx, result, records);
    IF NOT result.failed THEN output_value.message$ := notice.message_id$; END IF;
END;
$body$ LANGUAGE plpgsql;
