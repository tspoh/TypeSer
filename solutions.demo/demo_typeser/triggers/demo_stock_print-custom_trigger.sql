--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_stock_print CASCADE;
CREATE PROCEDURE event_demo_stock_print(
    IN ctx a_ctx,
    IN input_value demo_print_request,
    INOUT result a_result,
    OUT output_value demo_print_batch
) AS
--MD>>
$body$
BEGIN
    -- Resolve headers, references, lines, and RLS-filtered valuation across all 6 warehouse document classes under r1_runtime.
    output_value.documents$ := a_execute_rls_register_array_query($visible$
    WITH all_headers AS (
        SELECT ref$::uuid AS ref$, 'receipt$'::text AS kind_name, code$, date$, posted$,
               warehouse$::uuid AS warehouse$, NULL::uuid AS destination$, supplier$::uuid AS cp$,
               coalesce(comment$, '') AS comment$, coalesce(total_amount$, 0) AS total_amount$,
               coalesce(cardinality(lines$), 0) AS expected_lines
        FROM demo_purchase_receipt WHERE ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT ref$::uuid, 'expense$'::text, code$, date$, posted$,
               warehouse$::uuid, NULL::uuid, customer$::uuid,
               coalesce(comment$, ''), coalesce(total_amount$, 0),
               coalesce(cardinality(lines$), 0)
        FROM demo_sales_invoice WHERE ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT ref$::uuid, 'transfer$'::text, code$, date$, posted$,
               warehouse$::uuid, destination$::uuid, NULL::uuid,
               coalesce(comment$, ''), 0::numeric,
               coalesce(cardinality(lines$), 0)
        FROM demo_stock_transfer WHERE ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT ref$::uuid, 'write_off$'::text, code$, date$, posted$,
               warehouse$::uuid, NULL::uuid, NULL::uuid,
               coalesce(comment$, ''), 0::numeric,
               coalesce(cardinality(lines$), 0)
        FROM demo_stock_write_off WHERE ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT ref$::uuid, 'audit$'::text, code$, date$, posted$,
               warehouse$::uuid, NULL::uuid, NULL::uuid,
               coalesce(comment$, ''), 0::numeric,
               coalesce(cardinality(lines$), 0)
        FROM demo_warehouse_audit WHERE ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT ref$::uuid, 'minimum$'::text, code$, date$, posted$,
               warehouse$::uuid, NULL::uuid, NULL::uuid,
               coalesce(comment$, ''), 0::numeric,
               coalesce(cardinality(lines$), 0)
        FROM demo_minimum_stock WHERE ref$ = ANY($1::uuid[])
    ),
    raw_lines AS (
        SELECT d.ref$::uuid AS doc_ref, i, (d.lines$[i]).sku$::uuid AS sku_ref,
               (d.lines$[i]).quantity$::numeric AS quantity, 0::numeric AS plan, 0::numeric AS actual,
               coalesce((d.lines$[i]).price$, 0)::numeric AS price, coalesce((d.lines$[i]).amount$, 0)::numeric AS amount,
               NULL::uuid AS exp_cat_ref
        FROM demo_purchase_receipt d, generate_subscripts(d.lines$, 1) i
        WHERE d.ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT d.ref$::uuid, i, (d.lines$[i]).sku$::uuid,
               (d.lines$[i]).quantity$::numeric, 0::numeric, 0::numeric,
               coalesce((d.lines$[i]).price$, 0)::numeric, coalesce((d.lines$[i]).amount$, 0)::numeric,
               NULL::uuid
        FROM demo_sales_invoice d, generate_subscripts(d.lines$, 1) i
        WHERE d.ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT d.ref$::uuid, i, (d.lines$[i]).sku$::uuid,
               (d.lines$[i]).quantity$::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, NULL::uuid
        FROM demo_stock_transfer d, generate_subscripts(d.lines$, 1) i
        WHERE d.ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT d.ref$::uuid, i, (d.lines$[i]).sku$::uuid,
               (d.lines$[i]).quantity$::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric,
               (d.lines$[i]).expense_category$::uuid
        FROM demo_stock_write_off d, generate_subscripts(d.lines$, 1) i
        WHERE d.ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT d.ref$::uuid, i, (d.lines$[i]).sku$::uuid,
               0::numeric, (d.lines$[i]).plan$::numeric, (d.lines$[i]).actual$::numeric,
               coalesce((d.lines$[i]).surplus_price$, 0)::numeric, 0::numeric, NULL::uuid
        FROM demo_warehouse_audit d, generate_subscripts(d.lines$, 1) i
        WHERE d.ref$ = ANY($1::uuid[])
        UNION ALL
        SELECT d.ref$::uuid, i, (d.lines$[i]).sku$::uuid,
               (d.lines$[i]).minimum$::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, NULL::uuid
        FROM demo_minimum_stock d, generate_subscripts(d.lines$, 1) i
        WHERE d.ref$ = ANY($1::uuid[])
    )
    SELECT coalesce(array_agg(
        jsonb_populate_record(NULL::demo_print_document, jsonb_build_object(
            'document_ref$', d.ref$,
            'kind_name$', d.kind_name,
            'number$', d.code$,
            'date$', d.date$,
            'posted$', d.posted$,
            'warehouse_name$', w.description$,
            'destination_name$', coalesce(dest.description$, ''),
            'counterparty_name$', coalesce(cp.description$, ''),
            'comment$', d.comment$,
            'total_amount$', d.total_amount$,
            'total_cost$', CASE WHEN fin.can_view THEN coalesce(items.total_cost, 0) ELSE 0 END,
            'gross_profit$', CASE WHEN fin.can_view THEN coalesce(items.total_profit, 0) ELSE 0 END,
            'total_surplus$', CASE WHEN fin.can_view THEN coalesce(items.total_surplus, 0) ELSE 0 END,
            'show_finance$', fin.can_view,
            'lines$', items.rows_json
        )) ORDER BY picked.position
    ), ARRAY[]::demo_print_document[])
    FROM unnest($1::uuid[]) WITH ORDINALITY picked(ref, position)
    JOIN all_headers d ON d.ref$ = picked.ref
    JOIN demo_warehouse w ON w.ref$ = d.warehouse$
    LEFT JOIN demo_warehouse dest ON dest.ref$ = d.destination$
    LEFT JOIN demo_counterparty cp ON cp.ref$ = d.cp$
    CROSS JOIN LATERAL (
        SELECT demo_finance_warehouse_visible(d.warehouse$)
               AND (d.kind_name <> 'transfer$' OR demo_finance_warehouse_visible(d.destination$))
               AND (d.kind_name NOT IN ('receipt$', 'expense$') OR demo_finance_counterparty_visible(d.cp$)) AS can_view
    ) fin
    CROSS JOIN LATERAL (
        WITH doc_lines AS (
            SELECT rl.i, s.ref$ AS sku_ref, s.code$ AS sku_code, s.description$ AS sku_name,
                   u.ref$ AS uom_ref, u.description$ AS unit_name,
                   rl.quantity, rl.plan, rl.actual, rl.price, rl.amount,
                   coalesce(ec.description$, '') AS expense_category_name
            FROM raw_lines rl
            JOIN demo_sku s ON s.ref$ = rl.sku_ref
            JOIN demo_uom u ON u.ref$ = s.uom$
            LEFT JOIN demo_expense_category ec ON ec.ref$ = rl.exp_cat_ref
            WHERE rl.doc_ref = d.ref$
        ),
        doc_uoms AS (
            SELECT uom_ref, unit_name,
                row_number() OVER (PARTITION BY unit_name ORDER BY uom_ref) AS unit_number,
                count(*) OVER () AS doc_uom_count,
                array_agg(unit_name) OVER () AS all_names
            FROM (SELECT DISTINCT uom_ref, unit_name FROM doc_lines) u
        ),
        unit_labels AS (
            SELECT du.uom_ref,
                CASE WHEN du.unit_number = 1 THEN du.unit_name
                     ELSE (
                         SELECT format('%s (unit %s)', du.unit_name, g)
                         FROM generate_series(2, du.doc_uom_count + 2) AS g
                         WHERE format('%s (unit %s)', du.unit_name, g) <> ALL(du.all_names)
                         ORDER BY g
                         OFFSET du.unit_number - 2 LIMIT 1
                     )
                END AS printed_unit
            FROM doc_uoms du
        ),
        sales_l AS (
            SELECT line_no$, sum(revenue$) AS rev, sum(cost$) AS cogs
            FROM demo_sales WHERE recorder$ = d.ref$ AND active$ GROUP BY line_no$
        ),
        cost_l AS (
            SELECT line_no$,
                   sum(CASE WHEN NOT is_debit$ THEN cost$ ELSE 0 END) AS out_cost,
                   sum(CASE WHEN is_debit$ THEN cost$ ELSE 0 END) AS in_cost
            FROM demo_sku_cost WHERE recorder$::uuid = d.ref$ AND active$ GROUP BY line_no$
        ),
        exp_l AS (
            SELECT line_no$, sum(amount$) AS exp_amt
            FROM demo_expenses WHERE recorder$::uuid = d.ref$ AND active$ GROUP BY line_no$
        ),
        enriched AS (
            SELECT line.i, line.sku_ref, line.sku_code, line.sku_name, ul.printed_unit,
                   line.quantity, line.plan, line.actual, line.price, line.amount, line.expense_category_name,
                   CASE WHEN NOT fin.can_view OR NOT d.posted$ THEN 0
                        WHEN d.kind_name = 'expense$' THEN coalesce(sl.cogs, 0)
                        WHEN d.kind_name IN ('write_off$', 'audit$') THEN coalesce(el.exp_amt, 0)
                        WHEN d.kind_name = 'transfer$' THEN coalesce(cl.out_cost, 0)
                        WHEN d.kind_name = 'receipt$' THEN coalesce(cl.in_cost, 0)
                        ELSE 0 END AS line_cost,
                   CASE WHEN NOT fin.can_view OR NOT d.posted$ OR d.kind_name <> 'expense$' THEN 0
                        ELSE coalesce(sl.rev, 0) - coalesce(sl.cogs, 0) END AS line_profit,
                   CASE WHEN NOT fin.can_view OR NOT d.posted$ OR d.kind_name <> 'audit$' THEN 0
                        ELSE coalesce(cl.in_cost, 0) END AS line_surplus
            FROM doc_lines line
            JOIN unit_labels ul ON ul.uom_ref = line.uom_ref
            LEFT JOIN sales_l sl ON sl.line_no$ = line.i
            LEFT JOIN cost_l cl ON cl.line_no$ = line.i
            LEFT JOIN exp_l el ON el.line_no$ = line.i
        )
        SELECT
            coalesce(jsonb_agg(jsonb_build_object(
                'sku$', e.sku_ref,
                'sku_code$', e.sku_code,
                'sku_name$', e.sku_name,
                'unit$', e.printed_unit,
                'quantity$', e.quantity,
                'plan$', e.plan,
                'actual$', e.actual,
                'price$', e.price,
                'amount$', e.amount,
                'cost$', e.line_cost,
                'profit$', e.line_profit,
                'surplus$', e.line_surplus,
                'expense_category$', e.expense_category_name
            ) ORDER BY e.i), '[]'::jsonb) AS rows_json,
            count(*) AS line_count,
            coalesce(sum(e.line_cost), 0) AS total_cost,
            coalesce(sum(e.line_profit), 0) AS total_profit,
            coalesce(sum(e.line_surplus), 0) AS total_surplus
        FROM enriched e
    ) items
    WHERE items.line_count = d.expected_lines
      AND (d.kind_name <> 'transfer$' OR dest.ref$ IS NOT NULL)
      AND (d.kind_name NOT IN ('receipt$', 'expense$') OR cp.ref$ IS NOT NULL)
    $visible$, current_schema(), ARRAY[input_value.documents$::text])::demo_print_document[];
    IF cardinality(output_value.documents$) <> cardinality(input_value.documents$) THEN
        CALL a_log_error(result.msg, result.failed, 'One or more selected documents are unavailable.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
