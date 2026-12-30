--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_request_permission$write CASCADE;
CREATE PROCEDURE event_demo_request_permission$write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_register_before_write_ctx,
    IN old_rows anyarray,
    INOUT new_rows anyarray
) AS
--MD>>
$$
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_log_error(result.msg, result.failed, 'Request permissions are managed by configuration initialization.');
END;
$$ LANGUAGE plpgsql;
