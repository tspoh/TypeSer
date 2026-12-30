--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_purchase_receipt$post CASCADE;
CREATE PROCEDURE event_demo_purchase_receipt$post(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_on_write_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
DECLARE
    doc demo_purchase_receipt := object_row;
    previous demo_purchase_receipt;
    line demo_purchase_receipt_line;
    stock_row demo_sku_stock;
    stock_moves demo_sku_stock[] := '{}';
    cost_row demo_sku_cost;
    cost_moves demo_sku_cost[] := '{}';
    sett_row demo_settlement;
    sett_moves demo_settlement[] := '{}';
    payable_kind uuid := predefined_value_$('demo_debt_kind.payable$');
    line_skus uuid[];
    err_msg text;
    i integer;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF write_ctx.operation = 'update' THEN
        IF NOT (write_ctx.write_state ? 'stock_period') THEN
            RAISE EXCEPTION 'Missing stock_period state from BeforeWrite';
        END IF;
        previous := jsonb_populate_record(NULL::demo_purchase_receipt, write_ctx.write_state->'stock_period');
    END IF;

    SELECT coalesce(array_agg(l.sku$::uuid), '{}') INTO line_skus FROM unnest(doc.lines$) l;
    CALL demo_stock_acquire_locks(ctx, result, doc.ref$::uuid, doc.posted$, doc.warehouse$::uuid, NULL, line_skus, doc.supplier$::uuid, payable_kind);
    IF result.failed THEN RETURN; END IF;

    IF (previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, NULL))
       OR (doc.posted$ AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, NULL)) THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: a later posted audit has closed this warehouse for that date.', doc.code$));
        RETURN;
    END IF;

    IF doc.posted$ THEN
        FOR i IN 1..cardinality(doc.lines$) LOOP
            line := doc.lines$[i];
            stock_row := NULL;
            stock_row.active$ := true;
            stock_row.is_debit$ := true;
            stock_row.rn$ := i;
            stock_row.period$ := doc.date$;
            stock_row.recorder$ := doc.ref$::uuid;
            stock_row.warehouse$ := doc.warehouse$;
            stock_row.sku$ := line.sku$;
            stock_row.quantity$ := line.quantity$;
            stock_row.line_no$ := i;
            stock_moves := array_append(stock_moves, stock_row);

            cost_row := NULL;
            cost_row.active$ := true;
            cost_row.is_debit$ := true;
            cost_row.rn$ := i;
            cost_row.period$ := doc.date$;
            cost_row.recorder$ := doc.ref$::uuid;
            cost_row.warehouse$ := doc.warehouse$;
            cost_row.sku$ := line.sku$;
            cost_row.cost$ := line.amount$;
            cost_row.line_no$ := i;
            cost_moves := array_append(cost_moves, cost_row);
        END LOOP;

        sett_row := NULL;
        sett_row.active$ := true;
        sett_row.is_debit$ := true;
        sett_row.rn$ := 1;
        sett_row.period$ := doc.date$;
        sett_row.recorder$ := doc.ref$::uuid;
        sett_row.counterparty$ := doc.supplier$;
        sett_row.debt_kind$ := payable_kind;
        sett_row.amount$ := doc.total_amount$;
        sett_moves := ARRAY[sett_row];
    END IF;

    err_msg := demo_stock_validate_history(ctx, doc.ref$::uuid, doc.code$, doc.date$, doc.posted$, stock_moves, cost_moves);
    IF err_msg IS NOT NULL THEN CALL a_log_error(result.msg, result.failed, err_msg); RETURN; END IF;

    err_msg := demo_settlement_validate_history(ctx, doc.ref$::uuid, sett_moves);
    IF err_msg IS NOT NULL THEN CALL a_log_error(result.msg, result.failed, err_msg); RETURN; END IF;

    CALL a_call_save_register_set(ctx, result, doc.ref$::uuid, stock_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL a_call_save_register_set(ctx, result, doc.ref$::uuid, cost_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL a_call_save_register_set(ctx, result, doc.ref$::uuid, sett_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL demo_replace_journal(ctx, result, doc.ref$);
END;
$body$ LANGUAGE plpgsql;
