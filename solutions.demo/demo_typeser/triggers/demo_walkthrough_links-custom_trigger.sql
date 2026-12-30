--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_walkthrough_links CASCADE;
CREATE PROCEDURE event_demo_walkthrough_links(
    IN ctx a_ctx,
    IN input_value demo_walkthrough_input,
    INOUT result a_result,
    OUT output_value demo_walkthrough_result
) AS
--MD>>
$body$
DECLARE
    empty_pr uuid := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_purchase_receipt' AND t_typ = 't');
    empty_si uuid := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_sales_invoice' AND t_typ = 't');
    empty_tr uuid := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_stock_transfer' AND t_typ = 't');
    empty_au uuid := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_warehouse_audit' AND t_typ = 't');
    empty_wo uuid := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_stock_write_off' AND t_typ = 't');
    empty_pay uuid := (SELECT (repeat('0', 28) || right(id, 4))::uuid FROM a_type_map WHERE type_name = 'demo_payment' AND t_typ = 't');
    snapshot jsonb;
BEGIN
    output_value := NULL;
    output_value.receipt1$ := empty_pr;
    output_value.sale1$ := empty_si;
    output_value.transfer1$ := empty_tr;
    output_value.audit1$ := empty_au;
    output_value.receipt2$ := empty_pr;
    output_value.sale2$ := empty_si;
    output_value.writeoff1$ := empty_wo;
    output_value.payment1$ := empty_pay;
    output_value.payment2$ := empty_pay;

    -- The links, summary and drill-down describe the same January snapshot.
    snapshot := a_execute_rls_register_array_query($walk$
        WITH ledger AS (
            SELECT count(*) / 2 AS journal_count,
                   coalesce(sum(net$) FILTER (WHERE number$ = '1000'), 0) AS cash,
                   coalesce(sum(net$) FILTER (WHERE number$ = '1100'), 0) AS receivable,
                   coalesce(sum(net$) FILTER (WHERE number$ = '1200'), 0) AS inventory,
                   coalesce(sum(net$) FILTER (WHERE number$ LIKE '1%'), 0) AS assets,
                   coalesce(-sum(net$) FILTER (WHERE number$ = '2000'), 0) AS payable,
                   coalesce(-sum(net$) FILTER (WHERE number$ = '3000'), 0) AS capital,
                   coalesce(-sum(net$) FILTER (WHERE income_group$ IS NOT NULL), 0) AS earnings,
                   coalesce(-sum(net$) FILTER (WHERE number$ NOT LIKE '1%'), 0) AS claims
            FROM demo_gl_lines WHERE period$ < timestamp '2025-02-01'
        ),
        inv AS (
            SELECT coalesce(sum(CASE WHEN is_debit$ THEN cost$ ELSE -cost$ END), 0) AS val
            FROM demo_sku_cost
            WHERE active$ AND period$ < timestamp '2025-02-01'
              AND warehouse$ IN (predefined_value_$('demo_warehouse.north$'), predefined_value_$('demo_warehouse.south$'))
        ),
        sett AS (
            SELECT
                coalesce(sum(CASE WHEN debt_kind$ = predefined_value_$('demo_debt_kind.receivable$')
                    THEN CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END ELSE 0 END), 0) AS rec,
                coalesce(sum(CASE WHEN debt_kind$ = predefined_value_$('demo_debt_kind.payable$')
                    THEN CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END ELSE 0 END), 0) AS pay
            FROM demo_settlement
            WHERE active$ AND period$ < timestamp '2025-02-01'
              AND counterparty$ IN (predefined_value_$('demo_counterparty.meadow_foods$'), predefined_value_$('demo_counterparty.northside_bakery$'))
        ),
        sales_doc AS (
            SELECT recorder$::uuid AS doc_ref, sum(revenue$) AS rev, sum(cost$) AS cogs
            FROM demo_sales
            WHERE active$
              AND period$ >= timestamp '2025-01-01' AND period$ < timestamp '2025-02-01'
              AND warehouse$ IN (predefined_value_$('demo_warehouse.north$'), predefined_value_$('demo_warehouse.south$'))
            GROUP BY recorder$
        ),
        surplus_doc AS (
            SELECT c.recorder$::uuid AS doc_ref, sum(c.cost$) AS other_inc
            FROM demo_sku_cost c
            JOIN demo_warehouse_audit d ON d.ref$ = c.recorder$::uuid
            WHERE c.active$ AND c.is_debit$
              AND c.period$ >= timestamp '2025-01-01' AND c.period$ < timestamp '2025-02-01'
              AND c.warehouse$ IN (predefined_value_$('demo_warehouse.north$'), predefined_value_$('demo_warehouse.south$'))
            GROUP BY c.recorder$
        ),
        exp_doc AS (
            SELECT recorder$::uuid AS doc_ref, sum(amount$) AS exp_amt
            FROM demo_expenses
            WHERE active$
              AND period$ >= timestamp '2025-01-01' AND period$ < timestamp '2025-02-01'
              AND warehouse$ IN (predefined_value_$('demo_warehouse.north$'), predefined_value_$('demo_warehouse.south$'))
            GROUP BY recorder$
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
        SELECT jsonb_strip_nulls(jsonb_build_object(
            'receipt1$', (SELECT ref$ FROM demo_purchase_receipt WHERE code$ = 'NTH000001' ORDER BY date$, ref$ LIMIT 1),
            'sale1$', (SELECT ref$ FROM demo_sales_invoice WHERE code$ = 'SI-NTH000001' ORDER BY date$, ref$ LIMIT 1),
            'transfer1$', (SELECT ref$ FROM demo_stock_transfer WHERE code$ = 'TBW000001' ORDER BY date$, ref$ LIMIT 1),
            'audit1$', (SELECT ref$ FROM demo_warehouse_audit WHERE code$ = 'AU-NTH000001' ORDER BY date$, ref$ LIMIT 1),
            'receipt2$', (SELECT ref$ FROM demo_purchase_receipt WHERE code$ = 'STH000001' ORDER BY date$, ref$ LIMIT 1),
            'sale2$', (SELECT ref$ FROM demo_sales_invoice WHERE code$ = 'SI-STH000001' ORDER BY date$, ref$ LIMIT 1),
            'writeoff1$', (SELECT ref$ FROM demo_stock_write_off WHERE code$ = 'WO-STH000001' ORDER BY date$, ref$ LIMIT 1),
            'payment1$', (SELECT ref$ FROM demo_payment WHERE code$ = 'PAY000001' ORDER BY date$, ref$ LIMIT 1),
            'payment2$', (SELECT ref$ FROM demo_payment WHERE code$ = 'PAY000002' ORDER BY date$, ref$ LIMIT 1)
        )) || jsonb_build_object(
            'inventory_value$', inv.val,
            'gl_cash$', ledger.cash,
            'gl_receivable$', ledger.receivable,
            'gl_inventory$', ledger.inventory,
            'gl_assets$', ledger.assets,
            'gl_payable$', ledger.payable,
            'gl_capital$', ledger.capital,
            'gl_earnings$', ledger.earnings,
            'gl_claims$', ledger.claims,
            'journal_count$', ledger.journal_count,
            'receivable$', sett.rec,
            'payable$', sett.pay,
            'revenue$', sales.rev,
            'gross_profit$', sales.gp,
            'expenses$', exp.amt,
            'net_profit$', sales.gp + (SELECT coalesce(sum(other_inc), 0) FROM surplus_doc) - exp.amt,
            'pnl_docs$', (SELECT items FROM doc_rows)
        )
        FROM inv CROSS JOIN sett CROSS JOIN ledger
        CROSS JOIN (SELECT coalesce(sum(rev), 0) AS rev, coalesce(sum(rev - cogs), 0) AS gp FROM sales_doc) sales
        CROSS JOIN (SELECT coalesce(sum(exp_amt), 0) AS amt FROM exp_doc) exp
    $walk$, current_schema(), ARRAY[]::text[])::jsonb;
    -- Missing links retain the typed empty references initialized above.
    output_value := jsonb_populate_record(output_value, snapshot);
END;
$body$ LANGUAGE plpgsql;
