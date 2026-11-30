--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_stock_document$post CASCADE;
CREATE PROCEDURE event_demo_stock_document$post(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_on_write_ctx
) AS
--MD>>
$body$
DECLARE
    doc demo_stock_document := a_write_temp_row(write_ctx.stored_data_rel, NULL::demo_stock_document);
    line demo_stock_line;
    threshold demo_sku_minimum;
    thresholds demo_sku_minimum[] := '{}';
    movement demo_sku_stock;
    movements demo_sku_stock[] := '{}';
    transfer uuid := predefined_value_$('demo_stock_kind.transfer$');
    audit uuid := predefined_value_$('demo_stock_kind.audit$');
    receipt uuid := predefined_value_$('demo_stock_kind.receipt$');
    delta numeric;
    previous_audit boolean := false;
BEGIN
    IF write_ctx.operation='update' THEN
        SELECT old.kind$=audit AND old.posted$ INTO previous_audit
        FROM a_write_temp_row(write_ctx.old_data_rel,NULL::demo_stock_document) old;
    END IF;
    IF previous_audit OR (doc.kind$=audit AND doc.posted$) THEN
        PERFORM a_invalidate_capabilities();
    END IF;
    IF doc.kind$ = predefined_value_$('demo_stock_kind.minimum$') THEN
        IF doc.posted$ THEN
            threshold.recorder$ := doc.ref$;
            threshold.period$ := date_trunc('day', doc.date$);
            threshold.active$ := true;
            threshold.warehouse$ := doc.warehouse$;
            FOREACH line IN ARRAY doc.lines$ LOOP
                threshold.rn$ := cardinality(thresholds) + 1;
                threshold.sku$ := line.sku$;
                threshold.minimum$ := line.quantity$;
                thresholds := array_append(thresholds, threshold);
            END LOOP;
        END IF;
        CALL a_call_save_register_set(ctx, result, doc.ref$, thresholds, 'replace');
        RETURN;
    END IF;
    IF doc.posted$ THEN
        movement.recorder$ := doc.ref$;
        movement.period$ := doc.date$;
        movement.active$ := true;
        FOREACH line IN ARRAY doc.lines$ LOOP
            delta := CASE WHEN doc.kind$ = audit THEN line.actual$ - line.plan$
                          WHEN doc.kind$ = receipt THEN line.quantity$ ELSE -line.quantity$ END;
            IF delta = 0 THEN CONTINUE; END IF;
            movement.rn$ := cardinality(movements) + 1;
            movement.sku$ := line.sku$;
            movement.warehouse$ := doc.warehouse$;
            movement.is_debit$ := delta > 0;
            movement.quantity$ := abs(delta);
            movements := array_append(movements, movement);
            IF doc.kind$ = transfer THEN
                movement.rn$ := movement.rn$ + 1;
                movement.warehouse$ := doc.destination$;
                movement.is_debit$ := true;
                movements := array_append(movements, movement);
            END IF;
        END LOOP;
    END IF;
    CALL a_call_save_register_set(ctx, result, doc.ref$, movements, 'replace');
END;
$body$ LANGUAGE plpgsql;
