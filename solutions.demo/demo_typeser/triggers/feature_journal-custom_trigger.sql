--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_feature_journal CASCADE;
CREATE PROCEDURE event_feature_journal(
    IN ctx a_ctx,
    IN input_value demo_link_input,
    INOUT result a_result,
    OUT output_value demo_link_result
) AS
--MD>>
$body$
DECLARE event_id uuid;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT demo_workspace_member(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'An application account is required.'); RETURN;
    END IF;
    event_id := a_event_log_emit(ctx, 'Demo.WorkEntry.Refused', NULL, 'Zero hours', '', 2::smallint);
    CALL a_log_error(result.msg, result.failed, 'Enter a positive number of hours. Journal event ' || event_id::text);
END;
$body$ LANGUAGE plpgsql;
