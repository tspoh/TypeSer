--<<MD
-- Trigger type: before_delete
DROP PROCEDURE IF EXISTS event_demo_payment$delete CASCADE;
CREATE PROCEDURE event_demo_payment$delete(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_delete_ctx
) AS
--MD>>
$body$
DECLARE
    pay demo_payment := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_payment);
BEGIN
    IF NOT demo_can_edit_finance(ctx.current_user_ref)
       OR NOT demo_finance_counterparty_writable(ctx.current_user_ref, pay.counterparty$::uuid) THEN
        CALL a_log_error(result.msg, result.failed, 'Document and finance write permissions are required to delete this payment.');
    ELSIF EXISTS (SELECT FROM demo_attachment WHERE owner$ = pay.ref$::uuid) THEN
        CALL a_log_error(result.msg, result.failed, 'Delete the attachments before deleting this document.');
    ELSIF pay.posted$ THEN
        CALL a_log_error(result.msg, result.failed, 'Cancel posting before deleting this payment.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
