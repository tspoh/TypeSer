--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_object_on_write CASCADE;
CREATE PROCEDURE event_object_on_write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_on_write_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'on_write',to_jsonb(write_ctx),object_row);
END;
$body$ LANGUAGE plpgsql;
