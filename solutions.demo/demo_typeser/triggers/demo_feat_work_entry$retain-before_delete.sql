--<<MD
-- Trigger type: before_delete
DROP PROCEDURE IF EXISTS event_demo_feat_work_entry$retain CASCADE;
CREATE PROCEDURE event_demo_feat_work_entry$retain(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_delete_ctx
) AS
--MD>>
$body$
BEGIN
    CALL a_log_error(result.msg, result.failed, 'Work entries are retained. Clear Posted and save to withdraw their movements.');
END;
$body$ LANGUAGE plpgsql;
