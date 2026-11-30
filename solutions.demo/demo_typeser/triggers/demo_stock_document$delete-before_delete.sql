--<<MD
-- Trigger type: before_delete
DROP PROCEDURE IF EXISTS event_demo_stock_document$delete CASCADE;
CREATE PROCEDURE event_demo_stock_document$delete(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_delete_ctx
) AS
--MD>>
$body$
DECLARE
    writable uuid[] := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    doc demo_stock_document := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_stock_document);
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse document permission is required.');
    ELSIF NOT (doc.warehouse$ = ANY(writable))
       OR (doc.kind$ = predefined_value_$('demo_stock_kind.transfer$') AND NOT (doc.destination$ = ANY(writable))) THEN
        CALL a_log_error(result.msg, result.failed, 'This warehouse document is unavailable.');
    ELSIF EXISTS (SELECT FROM demo_attachment WHERE owner$=doc.ref$::uuid) THEN
        CALL a_log_error(result.msg, result.failed, 'Delete the attachments before deleting this document.');
    ELSIF doc.posted$ THEN
        CALL a_log_error(result.msg, result.failed, 'Cancel posting before deleting this document.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
