--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_object_before_write CASCADE;
CREATE PROCEDURE event_object_before_write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'before_write',to_jsonb(write_ctx));
END;
$body$ LANGUAGE plpgsql;
