--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_profit_loss_report CASCADE;
CREATE PROCEDURE event_demo_profit_loss_report(
    IN ctx a_ctx,
    IN input_value demo_profit_loss_input,
    INOUT result a_result,
    OUT output_value demo_profit_loss_result
) AS
--MD>>
$body$
DECLARE
    b_ts timestamp := nullif(input_value.begin$, timestamp '0001-01-01');
    e_ts timestamp := nullif(input_value.end$, timestamp '0001-01-01');
    wh uuid := CASE WHEN input_value.warehouse$ IS NULL
                         OR left(replace(input_value.warehouse$::text, '-', ''), 28) = repeat('0', 28)
                    THEN NULL ELSE input_value.warehouse$::uuid END;
BEGIN
    output_value := NULL;
    output_value.revenue$ := 0;
    output_value.cogs$ := 0;
    output_value.gross_profit$ := 0;
    output_value.has_revenue$ := false;
    output_value.margin_pct$ := 0;
    output_value.other_income$ := 0;
    output_value.total_expenses$ := 0;
    output_value.net_profit$ := 0;
    output_value.expenses$ := '{}';
    output_value.documents$ := '{}';

    IF b_ts IS NOT NULL AND e_ts IS NOT NULL AND b_ts > e_ts THEN
        RETURN;
    END IF;

    -- Read every component under the same RLS snapshot, including the drill-down rows.
    output_value := a_execute_rls_register_array_query($report$
        WITH sales_doc AS (
            SELECT recorder$::uuid AS doc_ref, sum(revenue$) AS rev, sum(cost$) AS cogs
            FROM demo_sales
            WHERE active$
              AND ($1::timestamp IS NULL OR period$ >= $1::timestamp)
              AND ($2::timestamp IS NULL OR period$ <= $2::timestamp)
              AND ($3::uuid IS NULL OR warehouse$ = $3::uuid)
            GROUP BY recorder$
        ),
        surplus_doc AS (
            SELECT c.recorder$::uuid AS doc_ref, sum(c.cost$) AS other_inc
            FROM demo_sku_cost c
            JOIN demo_warehouse_audit d ON d.ref$ = c.recorder$::uuid
            WHERE c.active$ AND c.is_debit$
              AND ($1::timestamp IS NULL OR c.period$ >= $1::timestamp)
              AND ($2::timestamp IS NULL OR c.period$ <= $2::timestamp)
              AND ($3::uuid IS NULL OR c.warehouse$ = $3::uuid)
            GROUP BY c.recorder$
        ),
        expenses AS (
            SELECT recorder$::uuid AS doc_ref, category$, amount$
            FROM demo_expenses
            WHERE active$
              AND ($1::timestamp IS NULL OR period$ >= $1::timestamp)
              AND ($2::timestamp IS NULL OR period$ <= $2::timestamp)
              AND ($3::uuid IS NULL OR warehouse$ = $3::uuid)
        ),
        exp_doc AS (
            SELECT doc_ref, sum(amount$) AS exp_amt FROM expenses GROUP BY doc_ref
        ),
        expense_rows AS (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                'category$', ec.ref$, 'category_name$', ec.description$, 'amount$', g.amt
            ) ORDER BY ec.code$, ec.description$), '[]') AS items
            FROM (SELECT category$, sum(amount$) AS amt FROM expenses
                  GROUP BY category$ HAVING sum(amount$) <> 0) g
            JOIN demo_expense_category ec ON ec.ref$ = g.category$
        ),
        all_docs AS (
            SELECT doc_ref FROM sales_doc
            UNION SELECT doc_ref FROM surplus_doc
            UNION SELECT doc_ref FROM exp_doc
        ),
        doc_headers AS (
            SELECT ref$::uuid AS ref$, code$, 'Sales invoice'::text AS kind_name, date$, warehouse$, customer$::uuid AS cp
            FROM demo_sales_invoice
            UNION ALL
            SELECT ref$::uuid, code$, 'Stock write-off'::text, date$, warehouse$, NULL::uuid
            FROM demo_stock_write_off
            UNION ALL
            SELECT ref$::uuid, code$, 'Warehouse audit'::text, date$, warehouse$, NULL::uuid
            FROM demo_warehouse_audit
        ),
        doc_rows AS (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                'document$', d.ref$,
                'number$', d.code$,
                'kind_name$', d.kind_name,
                'date$', d.date$,
                'warehouse_name$', w.description$,
                'counterparty_name$', coalesce(cp.description$, ''),
                'revenue$', coalesce(s.rev, 0),
                'cogs$', coalesce(s.cogs, 0),
                'other_income$', coalesce(u.other_inc, 0),
                'expense$', coalesce(e.exp_amt, 0),
                'net_effect$', coalesce(s.rev, 0) - coalesce(s.cogs, 0) + coalesce(u.other_inc, 0) - coalesce(e.exp_amt, 0)
            ) ORDER BY d.date$, d.code$, d.ref$), '[]') AS items
            FROM all_docs a
            JOIN doc_headers d ON d.ref$ = a.doc_ref
            JOIN demo_warehouse w ON w.ref$ = d.warehouse$
            LEFT JOIN demo_counterparty cp ON cp.ref$ = d.cp
            LEFT JOIN sales_doc s ON s.doc_ref = a.doc_ref
            LEFT JOIN surplus_doc u ON u.doc_ref = a.doc_ref
            LEFT JOIN exp_doc e ON e.doc_ref = a.doc_ref
        )
        SELECT jsonb_populate_record(NULL::demo_profit_loss_result, jsonb_build_object(
            'revenue$', sales.rev, 'cogs$', sales.cogs,
            'other_income$', (SELECT coalesce(sum(other_inc), 0) FROM surplus_doc),
            'total_expenses$', (SELECT coalesce(sum(exp_amt), 0) FROM exp_doc),
            'expenses$', (SELECT items FROM expense_rows),
            'documents$', (SELECT items FROM doc_rows)
        ))
        FROM (SELECT coalesce(sum(rev), 0) AS rev, coalesce(sum(cogs), 0) AS cogs FROM sales_doc) sales
    $report$, current_schema(), ARRAY[b_ts::text, e_ts::text, wh::text])::demo_profit_loss_result;

    output_value.gross_profit$ := output_value.revenue$ - output_value.cogs$;
    output_value.has_revenue$ := output_value.revenue$ <> 0;
    output_value.margin_pct$ := CASE WHEN output_value.has_revenue$
        THEN round(output_value.gross_profit$ * 100 / output_value.revenue$, 2)
        ELSE 0 END;
    output_value.net_profit$ := output_value.gross_profit$ + output_value.other_income$ - output_value.total_expenses$;
END;
$body$ LANGUAGE plpgsql;
