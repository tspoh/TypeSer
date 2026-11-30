--<<MD
-- Trigger type: api
DROP PROCEDURE IF EXISTS event_open_request_widget CASCADE;
CREATE PROCEDURE event_open_request_widget(
    IN ctx a_ctx,
    IN input_value demo_widget_input,
    INOUT result a_result,
    OUT output_value demo_widget_result
) AS
--MD>>
$body$
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.real_user_ref IS NULL OR ctx.session_id IS NULL OR ctx.real_user_ref IS DISTINCT FROM ctx.current_user_ref
        OR NOT demo_workspace_member(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'A signed-in application member is required.'); RETURN;
    END IF;
    IF input_value.action$ NOT IN ('list','new') THEN CALL a_log_error(result.msg, result.failed, 'Choose list or new.'); RETURN; END IF;
    output_value.actor$ := ctx.real_user_ref::text;
    output_value.action$ := input_value.action$;
END;
$body$ LANGUAGE plpgsql;
