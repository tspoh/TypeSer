--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_records_before_write CASCADE;
CREATE PROCEDURE event_records_before_write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_register_before_write_ctx,
    IN old_rows anyarray,
    INOUT new_rows anyarray
) AS
--MD>>
$body$
BEGIN
    CALL fixture_event(ctx,result,'before_write',to_jsonb(write_ctx)||jsonb_build_object('old_rows',old_rows),new_rows);
END;
$body$ LANGUAGE plpgsql;
