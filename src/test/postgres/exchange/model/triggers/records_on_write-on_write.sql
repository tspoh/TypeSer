--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_records_on_write CASCADE;
CREATE PROCEDURE event_records_on_write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_register_on_write_ctx,
    IN old_rows anyarray,
    IN stored_rows anyarray,
    INOUT memory_rows anyarray
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'on_write',to_jsonb(write_ctx)||jsonb_build_object('old_rows',old_rows),stored_rows);
END;
$body$ LANGUAGE plpgsql;
