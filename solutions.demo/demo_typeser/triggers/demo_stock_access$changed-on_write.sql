--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_stock_access$changed CASCADE;
CREATE PROCEDURE event_demo_stock_access$changed(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_on_write_ctx
) AS
--MD>>
$body$
BEGIN
    PERFORM a_invalidate_capabilities();
END;
$body$ LANGUAGE plpgsql;
