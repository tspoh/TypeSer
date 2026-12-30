--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_sales_invoice$post CASCADE;
CREATE PROCEDURE event_demo_sales_invoice$post(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_on_write_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
DECLARE
    doc demo_sales_invoice := object_row;
    previous demo_sales_invoice;
    line demo_sales_invoice_line;
    stock_row demo_sku_stock;
    stock_moves demo_sku_stock[] := '{}';
    cost_row demo_sku_cost;
    cost_moves demo_sku_cost[] := '{}';
    sett_row demo_settlement;
    sett_moves demo_settlement[] := '{}';
    sales_row demo_sales;
    sales_moves demo_sales[] := '{}';
    receivable_kind uuid := predefined_value_$('demo_debt_kind.receivable$');
    line_skus uuid[];
    line_qtys numeric[];
    line_costs numeric[];
    err_msg text;
    i integer;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF write_ctx.operation = 'update' THEN
        IF NOT (write_ctx.write_state ? 'stock_period') THEN
            RAISE EXCEPTION 'Missing stock_period state from BeforeWrite';
        END IF;
        previous := jsonb_populate_record(NULL::demo_sales_invoice, write_ctx.write_state->'stock_period');
    END IF;

    SELECT coalesce(array_agg(l.sku$::uuid ORDER BY l.ordinality), '{}'),
           coalesce(array_agg(l.quantity$::numeric ORDER BY l.ordinality), '{}')
    INTO line_skus, line_qtys
    FROM unnest(doc.lines$) WITH ORDINALITY AS l;

    CALL demo_stock_acquire_locks(ctx, result, doc.ref$::uuid, doc.posted$, doc.warehouse$::uuid, NULL, line_skus, doc.customer$::uuid, receivable_kind);
    IF result.failed THEN RETURN; END IF;

    IF (previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, NULL))
       OR (doc.posted$ AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, NULL)) THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: a later posted audit has closed this warehouse for that date.', doc.code$));
        RETURN;
    END IF;

    IF doc.posted$ THEN
        SELECT o.line_costs, o.err_msg INTO line_costs, err_msg
        FROM demo_stock_compute_outflow(doc.code$, doc.date$, doc.ref$::uuid, doc.warehouse$::uuid, line_skus, line_qtys) o;
        IF err_msg IS NOT NULL THEN CALL a_log_error(result.msg, result.failed, err_msg); RETURN; END IF;

        FOR i IN 1..cardinality(doc.lines$) LOOP
            line := doc.lines$[i];
            stock_row := NULL;
            stock_row.active$ := true;
            stock_row.is_debit$ := false;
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
            cost_row.is_debit$ := false;
            cost_row.rn$ := i;
            cost_row.period$ := doc.date$;
            cost_row.recorder$ := doc.ref$::uuid;
            cost_row.warehouse$ := doc.warehouse$;
            cost_row.sku$ := line.sku$;
            cost_row.cost$ := line_costs[i];
            cost_row.line_no$ := i;
            cost_moves := array_append(cost_moves, cost_row);

            sales_row := NULL;
            sales_row.active$ := true;
            sales_row.rn$ := i;
            sales_row.period$ := doc.date$;
            sales_row.recorder$ := doc.ref$;
            sales_row.customer$ := doc.customer$;
            sales_row.warehouse$ := doc.warehouse$;
            sales_row.sku$ := line.sku$;
            sales_row.quantity$ := line.quantity$;
            sales_row.revenue$ := line.amount$;
            sales_row.cost$ := line_costs[i];
            sales_row.line_no$ := i;
            sales_moves := array_append(sales_moves, sales_row);
        END LOOP;

        sett_row := NULL;
        sett_row.active$ := true;
        sett_row.is_debit$ := true;
        sett_row.rn$ := 1;
        sett_row.period$ := doc.date$;
        sett_row.recorder$ := doc.ref$::uuid;
        sett_row.counterparty$ := doc.customer$;
        sett_row.debt_kind$ := receivable_kind;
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
    CALL a_call_save_register_set(ctx, result, doc.ref$, sales_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL demo_replace_journal(ctx, result, doc.ref$);
END;
$body$ LANGUAGE plpgsql;
