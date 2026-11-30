--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_feat_tariff$write CASCADE;
CREATE PROCEDURE event_demo_feat_tariff$write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_register_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    relation regclass;
    permitted uuid[] := demo_granted_warehouse_nodes(ctx.current_user_ref, true);
    invalid boolean;
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, true) THEN
        CALL a_log_error(result.msg, result.failed, 'Document editing permission is required to set a storage rate.');
        RETURN;
    END IF;
    FOREACH relation IN ARRAY ARRAY[write_ctx.old_data_rel, write_ctx.candidate_data_rel] LOOP
        IF relation IS NULL THEN CONTINUE; END IF;
        EXECUTE format('SELECT EXISTS (SELECT FROM %s r WHERE r.rate$ <= 0 OR NOT EXISTS
            (SELECT FROM demo_warehouse w WHERE w.ref$ = r.warehouse$ AND NOT w.is_group$ AND w.ref$ = ANY($1)))', relation)
            INTO invalid USING permitted;
        IF invalid THEN
            CALL a_log_error(result.msg, result.failed, 'Choose a writable warehouse and a positive storage rate.');
            RETURN;
        END IF;
    END LOOP;
END;
$body$ LANGUAGE plpgsql;
