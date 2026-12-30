--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_attachment$file CASCADE;
CREATE PROCEDURE event_demo_attachment$file(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_on_write_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
BEGIN
    -- The controlled writer has applied the file change in the same transaction.
    IF NOT result.failed AND NOT EXISTS (SELECT FROM a_blob WHERE owner = write_ctx.ref AND field_id = 1) THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a file before saving this attachment.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
