--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_app_user$write CASCADE;
CREATE PROCEDURE event_app_user$write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$$
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_log_error(result.msg, result.failed,
        'Application users and request permissions are managed by the configuration.');
END;
$$ LANGUAGE plpgsql;
