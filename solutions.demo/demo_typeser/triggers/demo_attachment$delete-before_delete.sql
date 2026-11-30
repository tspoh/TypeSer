--<<MD
-- Trigger type: before_delete
DROP PROCEDURE IF EXISTS event_demo_attachment$delete CASCADE;
CREATE PROCEDURE event_demo_attachment$delete(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_delete_ctx
) AS
--MD>>
$body$
DECLARE
    attachment demo_attachment := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_attachment);
    reason text := demo_attachment_owner_write_error(ctx.current_user_ref, attachment.owner$);
BEGIN
    IF reason IS NOT NULL THEN CALL a_log_error(result.msg, result.failed, reason); END IF;
END;
$body$ LANGUAGE plpgsql;
