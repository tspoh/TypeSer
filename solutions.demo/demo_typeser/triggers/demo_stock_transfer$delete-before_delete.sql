--<<MD
-- Trigger type: before_delete
DROP PROCEDURE IF EXISTS event_demo_stock_transfer$delete CASCADE;
CREATE PROCEDURE event_demo_stock_transfer$delete(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_delete_ctx
) AS
--MD>>
$body$
DECLARE
    doc demo_stock_transfer;
    writable uuid[];
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse document permission is required.'); RETURN;
    END IF;
    EXECUTE format('SELECT * FROM %s', write_ctx.old_data_rel) INTO STRICT doc;
    writable := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    IF NOT (doc.warehouse$ = ANY(writable)) OR NOT (doc.destination$ = ANY(writable)) THEN
        CALL a_log_error(result.msg, result.failed, 'This stock transfer is unavailable.'); RETURN;
    END IF;
    IF EXISTS (SELECT FROM demo_attachment WHERE owner$ = doc.ref$::uuid) THEN
        CALL a_log_error(result.msg, result.failed, 'Delete the attachments before deleting this document.'); RETURN;
    END IF;
    IF doc.posted$ THEN
        CALL a_log_error(result.msg, result.failed, 'Cancel posting before deleting this stock transfer.'); RETURN;
    END IF;
END;
$body$ LANGUAGE plpgsql;
