--<<MD
-- Trigger type: before_delete
DROP PROCEDURE IF EXISTS event_object_before_delete CASCADE;
CREATE PROCEDURE event_object_before_delete(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_delete_ctx
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'before_delete',to_jsonb(write_ctx));
END;
$body$ LANGUAGE plpgsql;
