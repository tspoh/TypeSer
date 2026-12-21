--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_records_on_write CASCADE;
CREATE PROCEDURE event_records_on_write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_register_on_write_ctx
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'on_write',to_jsonb(write_ctx));
END;
$body$ LANGUAGE plpgsql;
