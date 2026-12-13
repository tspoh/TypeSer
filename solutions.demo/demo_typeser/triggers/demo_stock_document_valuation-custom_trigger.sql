--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_stock_document_valuation CASCADE;
CREATE PROCEDURE event_demo_stock_document_valuation(
    IN ctx a_ctx,
    IN input_value demo_doc_valuation_input,
    INOUT result a_result,
    OUT output_value demo_doc_valuation_result
) AS
--MD>>
$body$
DECLARE
    meta jsonb;
BEGIN
    output_value := NULL;
    output_value.visible$ := false;
    output_value.total_revenue$ := 0;
    output_value.total_cost$ := 0;
    output_value.total_profit$ := 0;
    output_value.total_surplus$ := 0;
    output_value.lines$ := '{}';

    IF input_value.document$ IS NULL OR left(replace(input_value.document$::text, '-', ''), 28) = repeat('0', 28) THEN
        RETURN;
    END IF;

    -- Check document and financial visibility strictly under r1_runtime RLS.
    meta := a_execute_rls_register_array_query($check$
        WITH all_docs AS (
            SELECT ref$::uuid AS ref$, 'receipt$'::text AS kind, posted$,
                   demo_finance_warehouse_visible(warehouse$::uuid) AND demo_finance_counterparty_visible(supplier$::uuid) AS can_view
            FROM demo_purchase_receipt WHERE ref$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, 'expense$'::text, posted$,
                   demo_finance_warehouse_visible(warehouse$::uuid) AND demo_finance_counterparty_visible(customer$::uuid)
            FROM demo_sales_invoice WHERE ref$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, 'transfer$'::text, posted$,
                   demo_finance_warehouse_visible(warehouse$::uuid) AND demo_finance_warehouse_visible(destination$::uuid)
            FROM demo_stock_transfer WHERE ref$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, 'write_off$'::text, posted$,
                   demo_finance_warehouse_visible(warehouse$::uuid)
            FROM demo_stock_write_off WHERE ref$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, 'audit$'::text, posted$,
                   demo_finance_warehouse_visible(warehouse$::uuid)
            FROM demo_warehouse_audit WHERE ref$ = $1::uuid
        )
        SELECT to_jsonb(r) FROM all_docs r LIMIT 1
    $check$, current_schema(), ARRAY[input_value.document$::text])::jsonb;

    IF meta IS NULL OR coalesce((meta ->> 'can_view')::boolean, false) IS NOT TRUE THEN
        RETURN;
    END IF;

    output_value.visible$ := true;
    IF coalesce((meta ->> 'posted$')::boolean, false) IS NOT TRUE THEN
        RETURN;
    END IF;

    output_value.lines$ := a_execute_rls_register_array_query($lines$
        WITH sales_by_line AS (
            SELECT line_no$, sum(revenue$) AS rev, sum(cost$) AS cogs
            FROM demo_sales WHERE recorder$ = $1::uuid AND active$
            GROUP BY line_no$
        ),
        cost_by_line AS (
            SELECT line_no$,
                   sum(CASE WHEN NOT is_debit$ THEN cost$ ELSE 0 END) AS out_cost,
                   sum(CASE WHEN is_debit$ THEN cost$ ELSE 0 END) AS in_cost
            FROM demo_sku_cost WHERE recorder$::uuid = $1::uuid AND active$
            GROUP BY line_no$
        ),
        exp_by_line AS (
            SELECT line_no$, sum(amount$) AS exp_amt
            FROM demo_expenses WHERE recorder$::uuid = $1::uuid AND active$
            GROUP BY line_no$
        ),
        all_lines AS (
            SELECT line_no$ FROM sales_by_line
            UNION SELECT line_no$ FROM cost_by_line
            UNION SELECT line_no$ FROM exp_by_line
        )
        SELECT coalesce(array_agg(
            jsonb_populate_record(NULL::demo_doc_valuation_line, jsonb_build_object(
                'line_no$', a.line_no$,
                'revenue$', coalesce(s.rev, 0),
                'cost$', CASE $2::text
                    WHEN 'expense$' THEN coalesce(s.cogs, 0)
                    WHEN 'write_off$' THEN coalesce(e.exp_amt, 0)
                    WHEN 'transfer$' THEN coalesce(c.out_cost, 0)
                    WHEN 'audit$' THEN coalesce(e.exp_amt, 0)
                    WHEN 'receipt$' THEN coalesce(c.in_cost, 0)
                    ELSE 0 END,
                'profit$', CASE WHEN $2::text = 'expense$' THEN coalesce(s.rev, 0) - coalesce(s.cogs, 0) ELSE 0 END,
                'surplus$', CASE WHEN $2::text = 'audit$' THEN coalesce(c.in_cost, 0) ELSE 0 END
            )) ORDER BY a.line_no$
        ), '{}')
        FROM all_lines a
        LEFT JOIN sales_by_line s ON s.line_no$ = a.line_no$
        LEFT JOIN cost_by_line c ON c.line_no$ = a.line_no$
        LEFT JOIN exp_by_line e ON e.line_no$ = a.line_no$
    $lines$, current_schema(), ARRAY[input_value.document$::text, meta ->> 'kind'])::demo_doc_valuation_line[];

    SELECT coalesce(sum(revenue$), 0), coalesce(sum(cost$), 0), coalesce(sum(profit$), 0), coalesce(sum(surplus$), 0)
    INTO output_value.total_revenue$, output_value.total_cost$, output_value.total_profit$, output_value.total_surplus$
    FROM unnest(output_value.lines$);
END;
$body$ LANGUAGE plpgsql;
