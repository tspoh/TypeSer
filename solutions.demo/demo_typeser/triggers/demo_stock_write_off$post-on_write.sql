--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_stock_write_off$post CASCADE;
CREATE PROCEDURE event_demo_stock_write_off$post(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_on_write_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
DECLARE
    doc demo_stock_write_off := object_row;
    previous demo_stock_write_off;
    line demo_stock_write_off_line;
    stock_row demo_sku_stock;
    stock_moves demo_sku_stock[] := '{}';
    cost_row demo_sku_cost;
    cost_moves demo_sku_cost[] := '{}';
    exp_row demo_expenses;
    exp_moves demo_expenses[] := '{}';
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
        previous := jsonb_populate_record(NULL::demo_stock_write_off, write_ctx.write_state->'stock_period');
    END IF;

    SELECT coalesce(array_agg(l.sku$::uuid ORDER BY l.ordinality), '{}'),
           coalesce(array_agg(l.quantity$::numeric ORDER BY l.ordinality), '{}')
    INTO line_skus, line_qtys
    FROM unnest(doc.lines$) WITH ORDINALITY AS l;

    CALL demo_stock_acquire_locks(ctx, result, doc.ref$::uuid, doc.posted$, doc.warehouse$::uuid, NULL, line_skus);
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

            exp_row := NULL;
            exp_row.active$ := true;
            exp_row.rn$ := i;
            exp_row.period$ := doc.date$;
            exp_row.recorder$ := doc.ref$::uuid;
            exp_row.category$ := line.expense_category$;
            exp_row.warehouse$ := doc.warehouse$;
            exp_row.sku$ := line.sku$;
            exp_row.quantity$ := line.quantity$;
            exp_row.amount$ := line_costs[i];
            exp_row.line_no$ := i;
            exp_moves := array_append(exp_moves, exp_row);
        END LOOP;
    END IF;

    err_msg := demo_stock_validate_history(ctx, doc.ref$::uuid, doc.code$, doc.date$, doc.posted$, stock_moves, cost_moves);
    IF err_msg IS NOT NULL THEN CALL a_log_error(result.msg, result.failed, err_msg); RETURN; END IF;

    CALL a_call_save_register_set(ctx, result, doc.ref$::uuid, stock_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL a_call_save_register_set(ctx, result, doc.ref$::uuid, cost_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL a_call_save_register_set(ctx, result, doc.ref$::uuid, exp_moves, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL demo_replace_journal(ctx, result, doc.ref$);
END;
$body$ LANGUAGE plpgsql;
