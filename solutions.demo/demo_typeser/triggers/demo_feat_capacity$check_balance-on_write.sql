--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_feat_capacity$check_balance CASCADE;
CREATE PROCEDURE event_demo_feat_capacity$check_balance(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_register_on_write_ctx,
    IN old_rows anyarray,
    IN stored_rows anyarray,
    INOUT memory_rows anyarray
) AS
--MD>>
$body$
DECLARE
    negative boolean;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT EXISTS (
        SELECT FROM demo_feat_capacity$balance b
        WHERE b.hours$ < 0
          AND (b.warehouse$,b.author$) IN (
              SELECT warehouse$,author$ FROM unnest(old_rows)
              UNION
              SELECT warehouse$,author$ FROM unnest(stored_rows)
          )
    ) INTO negative;
    IF negative THEN
        CALL a_log_error(result.msg, result.failed, 'Not enough allocated capacity. Reduce the hours or post an allocation first.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
