--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_warehouse_audit$post CASCADE;
CREATE PROCEDURE event_demo_warehouse_audit$post(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_on_write_ctx,
    IN object_row anyelement
) AS
--MD>>
$body$
DECLARE
    doc demo_warehouse_audit := object_row;
    previous demo_warehouse_audit;
    line demo_warehouse_audit_line;
    updated_lines demo_warehouse_audit_line[] := '{}';
    lines_changed boolean := false;
    stock_row demo_sku_stock;
    stock_moves demo_sku_stock[] := '{}';
    cost_row demo_sku_cost;
    cost_moves demo_sku_cost[] := '{}';
    exp_row demo_expenses;
    exp_moves demo_expenses[] := '{}';
    shortage_cat uuid := predefined_value_$('demo_expense_category.inventory_shortages$');
    line_skus uuid[];
    prior_q numeric;
    prior_v numeric;
    diff numeric;
    total_q numeric;
    total_c numeric;
    surplus_val numeric;
    sku_name text;
    err_msg text;
    i integer;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF write_ctx.operation = 'update' THEN
        IF NOT (write_ctx.write_state ? 'stock_period') THEN
            RAISE EXCEPTION 'Missing stock_period state from BeforeWrite';
        END IF;
        previous := jsonb_populate_record(NULL::demo_warehouse_audit, write_ctx.write_state->'stock_period');
    END IF;

    IF previous.posted$ OR doc.posted$ THEN
        PERFORM a_invalidate_capabilities();
    END IF;

    SELECT coalesce(array_agg(l.sku$::uuid), '{}') INTO line_skus FROM unnest(doc.lines$) l;
    CALL demo_stock_acquire_locks(ctx, result, doc.ref$::uuid, doc.posted$, doc.warehouse$::uuid, NULL, line_skus);
    IF result.failed THEN RETURN; END IF;

    IF (previous.posted$ AND demo_stock_period_closed(previous.ref$, previous.date$, previous.warehouse$, NULL))
       OR (doc.posted$ AND demo_stock_period_closed(doc.ref$, doc.date$, doc.warehouse$, NULL)) THEN
        CALL a_log_error(result.msg, result.failed, format('Document %s: a later posted audit has closed this warehouse for that date.', doc.code$));
        RETURN;
    END IF;

    IF doc.posted$ THEN
        FOR i IN 1..cardinality(doc.lines$) LOOP
            line := doc.lines$[i];
            SELECT coalesce(sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END), 0)
            INTO prior_q
            FROM demo_sku_stock
            WHERE active$
              AND warehouse$ = doc.warehouse$
              AND sku$ = line.sku$
              AND recorder$::uuid <> doc.ref$::uuid
              AND (period$ < doc.date$ OR (period$ = doc.date$ AND recorder$::uuid < doc.ref$::uuid));

            SELECT coalesce(sum(CASE WHEN is_debit$ THEN cost$ ELSE -cost$ END), 0)
            INTO prior_v
            FROM demo_sku_cost
            WHERE active$
              AND warehouse$ = doc.warehouse$
              AND sku$ = line.sku$
              AND recorder$::uuid <> doc.ref$::uuid
              AND (period$ < doc.date$ OR (period$ = doc.date$ AND recorder$::uuid < doc.ref$::uuid));

            IF line.plan$ IS DISTINCT FROM prior_q THEN
                line.plan$ := prior_q;
                lines_changed := true;
            END IF;
            updated_lines := array_append(updated_lines, line);

            diff := line.actual$ - prior_q;
            IF diff < 0 THEN
                total_q := -diff;
                IF prior_q <= 0 OR total_q > prior_q THEN
                    SELECT description$ INTO sku_name FROM demo_sku WHERE ref$ = line.sku$;
                    CALL a_log_error(result.msg, result.failed, format(
                        'Document %s, line %s: shortage exceeds available book stock for %s.',
                        doc.code$, i, coalesce(sku_name, 'SKU')
                    ));
                    RETURN;
                END IF;
                IF total_q = prior_q THEN
                    total_c := prior_v;
                ELSE
                    total_c := round(prior_v * total_q / prior_q, 2);
                END IF;

                stock_row := NULL;
                stock_row.active$ := true;
                stock_row.is_debit$ := false;
                stock_row.rn$ := cardinality(stock_moves) + 1;
                stock_row.period$ := doc.date$;
                stock_row.recorder$ := doc.ref$::uuid;
                stock_row.warehouse$ := doc.warehouse$;
                stock_row.sku$ := line.sku$;
                stock_row.quantity$ := total_q;
                stock_row.line_no$ := i;
                stock_moves := array_append(stock_moves, stock_row);

                cost_row := NULL;
                cost_row.active$ := true;
                cost_row.is_debit$ := false;
                cost_row.rn$ := cardinality(cost_moves) + 1;
                cost_row.period$ := doc.date$;
                cost_row.recorder$ := doc.ref$::uuid;
                cost_row.warehouse$ := doc.warehouse$;
                cost_row.sku$ := line.sku$;
                cost_row.cost$ := total_c;
                cost_row.line_no$ := i;
                cost_moves := array_append(cost_moves, cost_row);

                exp_row := NULL;
                exp_row.active$ := true;
                exp_row.rn$ := cardinality(exp_moves) + 1;
                exp_row.period$ := doc.date$;
                exp_row.recorder$ := doc.ref$::uuid;
                exp_row.category$ := shortage_cat;
                exp_row.warehouse$ := doc.warehouse$;
                exp_row.sku$ := line.sku$;
                exp_row.quantity$ := total_q;
                exp_row.amount$ := total_c;
                exp_row.line_no$ := i;
                exp_moves := array_append(exp_moves, exp_row);

            ELSIF diff > 0 THEN
                total_q := diff;
                IF prior_q > 0 THEN
                    surplus_val := round(prior_v * total_q / prior_q, 2);
                ELSE
                    IF coalesce(line.surplus_price$, 0) <= 0 THEN
                        SELECT description$ INTO sku_name FROM demo_sku WHERE ref$ = line.sku$;
                        CALL a_log_error(result.msg, result.failed, format(
                            'Document %s, line %s: enter a positive valuation price for surplus %s when book stock is zero.',
                            doc.code$, i, coalesce(sku_name, 'SKU')
                        ));
                        RETURN;
                    END IF;
                    surplus_val := round(total_q * line.surplus_price$, 2);
                END IF;

                stock_row := NULL;
                stock_row.active$ := true;
                stock_row.is_debit$ := true;
                stock_row.rn$ := cardinality(stock_moves) + 1;
                stock_row.period$ := doc.date$;
                stock_row.recorder$ := doc.ref$::uuid;
                stock_row.warehouse$ := doc.warehouse$;
                stock_row.sku$ := line.sku$;
                stock_row.quantity$ := total_q;
                stock_row.line_no$ := i;
                stock_moves := array_append(stock_moves, stock_row);

                cost_row := NULL;
                cost_row.active$ := true;
                cost_row.is_debit$ := true;
                cost_row.rn$ := cardinality(cost_moves) + 1;
                cost_row.period$ := doc.date$;
                cost_row.recorder$ := doc.ref$::uuid;
                cost_row.warehouse$ := doc.warehouse$;
                cost_row.sku$ := line.sku$;
                cost_row.cost$ := surplus_val;
                cost_row.line_no$ := i;
                cost_moves := array_append(cost_moves, cost_row);
            END IF;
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

    IF doc.posted$ AND lines_changed THEN
        UPDATE demo_warehouse_audit SET lines$ = updated_lines WHERE ref$ = doc.ref$;
    END IF;
    IF result.failed THEN RETURN; END IF;
    CALL demo_replace_journal(ctx, result, doc.ref$);
END;
$body$ LANGUAGE plpgsql;
