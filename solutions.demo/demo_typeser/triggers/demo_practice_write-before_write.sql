--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_practice_write CASCADE;
CREATE PROCEDURE event_demo_practice_write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$body$
BEGIN
    IF NOT demo_workspace_member(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'Only demo members may edit practice records.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
