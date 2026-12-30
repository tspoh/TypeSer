--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_feat_tariff$write CASCADE;
CREATE PROCEDURE event_demo_feat_tariff$write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_register_before_write_ctx,
    IN old_rows anyarray,
    INOUT new_rows anyarray
) AS
--MD>>
$body$
DECLARE
    permitted uuid[] := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    invalid boolean;
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Document editing permission is required to set a storage rate.');
        RETURN;
    END IF;
    SELECT EXISTS (SELECT FROM unnest(old_rows || new_rows) r WHERE r.rate$ <= 0 OR NOT EXISTS
        (SELECT FROM demo_warehouse w WHERE w.ref$=r.warehouse$ AND NOT w.is_group$ AND w.ref$=ANY(permitted)))
        INTO invalid;
    IF invalid THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a writable warehouse and a positive storage rate.');
        RETURN;
    END IF;
END;
$body$ LANGUAGE plpgsql;
