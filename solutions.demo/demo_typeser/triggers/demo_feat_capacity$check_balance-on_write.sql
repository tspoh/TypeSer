--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_feat_capacity$check_balance CASCADE;
CREATE PROCEDURE event_demo_feat_capacity$check_balance(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_register_on_write_ctx
) AS
--MD>>
$body$
DECLARE
    negative boolean;
BEGIN
    IF result.failed THEN RETURN; END IF;
    EXECUTE format(
        'SELECT EXISTS (
            SELECT FROM demo_feat_capacity$balance b
            WHERE b.hours$ < 0
              AND (b.warehouse$, b.author$) IN (
                  SELECT warehouse$, author$ FROM %s
                  UNION
                  SELECT warehouse$, author$ FROM %s
              )
        )',
        write_ctx.old_data_rel,
        write_ctx.stored_data_rel
    ) INTO negative;
    IF negative THEN
        CALL a_log_error(result.msg, result.failed, 'Not enough allocated capacity. Reduce the hours or post an allocation first.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
