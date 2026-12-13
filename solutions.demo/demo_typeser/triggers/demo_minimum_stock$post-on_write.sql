--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_minimum_stock$post CASCADE;
CREATE PROCEDURE event_demo_minimum_stock$post(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_on_write_ctx
) AS
--MD>>
$body$
DECLARE
    doc demo_minimum_stock := a_write_temp_row(write_ctx.stored_data_rel, NULL::demo_minimum_stock);
    line demo_minimum_stock_line;
    threshold demo_sku_minimum;
    thresholds demo_sku_minimum[] := '{}';
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF doc.posted$ THEN
        threshold := NULL;
        threshold.recorder$ := doc.ref$;
        threshold.period$ := date_trunc('day', doc.date$);
        threshold.active$ := true;
        threshold.warehouse$ := doc.warehouse$;
        FOREACH line IN ARRAY doc.lines$ LOOP
            threshold.rn$ := cardinality(thresholds) + 1;
            threshold.sku$ := line.sku$;
            threshold.minimum$ := line.minimum$;
            thresholds := array_append(thresholds, threshold);
        END LOOP;
    END IF;
    CALL a_call_save_register_set(ctx, result, doc.ref$, thresholds, 'replace');
END;
$body$ LANGUAGE plpgsql;
