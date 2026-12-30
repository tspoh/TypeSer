--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_object_before_write CASCADE;
CREATE PROCEDURE event_object_before_write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'before_write',to_jsonb(write_ctx),object_row);
END;
$body$ LANGUAGE plpgsql;
