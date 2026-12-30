-- Real PostgreSQL 18 verification of TypeSer Warehouse trading, moving-average costing,
-- write-offs, audits, settlements, P&L, revision/cancellation, history protection, RLS, and pack isolation
-- across the 7 separate document classes.
\set ON_ERROR_STOP on
SET search_path = demo_typeser, pg_temp;
SET client_min_messages = warning;
SET typeser.environment = 'dev';

DO $check_db$
BEGIN
    IF current_database() NOT IN ('typeser_post208_verification', 'warehouse_verification') THEN
        RAISE EXCEPTION 'Refusing to run warehouse commerce tests on non-disposable database %', current_database();
    END IF;
END $check_db$;

CREATE FUNCTION pg_temp.predef(tbl text, pname text) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE r uuid;
BEGIN
    EXECUTE format('SELECT ref$ FROM %I WHERE predefined_name$ = $1', tbl) INTO STRICT r USING pname;
    RETURN r;
END $$;

BEGIN;

CREATE FUNCTION pg_temp.admin_ctx() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    RETURN ctx;
END $$;

CREATE FUNCTION pg_temp.stock_qty(p_wh uuid, p_sku uuid, p_at timestamp DEFAULT timestamp '2099-12-31 23:59:59')
RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END), 0)
    FROM demo_sku_stock WHERE active$ AND warehouse$ = p_wh AND sku$ = p_sku AND period$ <= p_at;
$$;

CREATE FUNCTION pg_temp.stock_cost(p_wh uuid, p_sku uuid, p_at timestamp DEFAULT timestamp '2099-12-31 23:59:59')
RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(CASE WHEN is_debit$ THEN cost$ ELSE -cost$ END), 0)
    FROM demo_sku_cost WHERE active$ AND warehouse$ = p_wh AND sku$ = p_sku AND period$ <= p_at;
$$;

CREATE FUNCTION pg_temp.debt_bal(p_cp uuid, p_kind uuid, p_at timestamp DEFAULT timestamp '2099-12-31 23:59:59')
RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END), 0)
    FROM demo_settlement WHERE active$ AND counterparty$ = p_cp AND debt_kind$ = p_kind AND period$ <= p_at;
$$;

-- =============================================================================
-- 1. CONTROL SCENARIO (owner deposit and 9 operations, Jan 2025) + REPORTS + PRINT + MIXED UNITS
-- =============================================================================
DO $control$
DECLARE
    ctx a_ctx := pg_temp.admin_ctx();
    res a_result;
    north uuid := pg_temp.predef('demo_warehouse', 'north$');
    south uuid := pg_temp.predef('demo_warehouse', 'south$');
    oats uuid := pg_temp.predef('demo_sku', 'oats$');
    tea uuid := pg_temp.predef('demo_sku', 'tea$');
    meadow uuid := pg_temp.predef('demo_counterparty', 'meadow_foods$');
    northside uuid := pg_temp.predef('demo_counterparty', 'northside_bakery$');
    rec_kind uuid := pg_temp.predef('demo_debt_kind', 'receivable$');
    pay_kind uuid := pg_temp.predef('demo_debt_kind', 'payable$');
    cat_short uuid := pg_temp.predef('demo_expense_category', 'inventory_shortages$');
    cat_samp uuid := pg_temp.predef('demo_expense_category', 'customer_samples$');
    cat_int uuid := pg_temp.predef('demo_expense_category', 'internal_consumption$');
    t_end timestamp := timestamp '2025-01-31 23:59:59';
    pl_in demo_profit_loss_input;
    pl_out demo_profit_loss_result;
    wl_in demo_walkthrough_input;
    wl_out demo_walkthrough_result;
    val_in demo_doc_valuation_input;
    val_out demo_doc_valuation_result;
    pr_in demo_print_request;
    pr_out demo_print_batch;
    bal_in demo_stock_balance_input;
    bal_out demo_stock_balance_result;
    ov_out demo_warehouse_overview;
    r1_ref uuid;
    s1_ref uuid;
    s2_ref uuid;
    w1_ref uuid;
    oats_erp numeric;
    oats_portal numeric;
    oats_min numeric;
BEGIN
    -- Step-by-step verification at each timestamp in January 2025 (Section 8.2)
    -- One selection for the window, aggregate and full export. Code is a
    -- numeric list filter, not a report parameter or an exported measure.
    DECLARE
        req jsonb := jsonb_build_object(
            '1', '00000000-0000-0000-0000-00040dc7ffec', '2', '[[1],[2],[5],[7]]'::jsonb,
            '3', '{"5":[{"1":{"1":"00000000-0000-0000-0000-00000013fb5e","4":true,"8":{"1":[3]},"9":{"1":[2,101]}}}]}'::jsonb,
            '4', '{}'::jsonb, '5', '{}'::jsonb,
            '8', jsonb_build_array('["as_of",{"kind":"boundary","value":{"1":"2025-03-31T23:59:59.999Z","3":true}}]'::jsonb,
                '["all_warehouses",[1,true]]'::jsonb, jsonb_build_array('warehouse',jsonb_build_array(0,north)),
                '["all_skus",[1,true]]'::jsonb, jsonb_build_array('sku',jsonb_build_array(0,oats))));
        answer jsonb;
    BEGIN
        res.failed := false;
        CALL a_call_www_view_query(ctx, res, req || '{"14":[false,false,false,false,true]}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        -- The admin sees another 18 kg at $11 from the February West portal seed.
        ASSERT answer->'14' = '[3,[1148]]'::jsonb AND answer->'1' = '[]'::jsonb, answer::text;
        req := jsonb_set(req, '{8,0,1,value,1}', '"2025-01-31T23:59:59.999Z"');
        CALL a_call_www_view_query(ctx, res, req || '{"14":[false,false,false,false,true]}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[2,[950]]'::jsonb AND answer->'1' = '[]'::jsonb AND answer->'2' = '[]'::jsonb, answer::text;
        -- The page contains one row, but its attached totals cover both warehouses.
        CALL a_call_www_view(ctx, res, req || '{"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":1},
            "14":[false,false,false,true,true]}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[2,[91,950]]'::jsonb AND jsonb_array_length(answer->'1') = 1
            AND answer#>>'{3,2}' = '1', answer::text;
        CALL a_call_www_view(ctx, res, req || '{"6":{"1":"00000000-0000-0000-0000-00000002fa6a","4":1},
            "14":[false,false,false,false,true]}'::jsonb, answer);
        ASSERT NOT res.failed AND answer->'14' = '[2,[950]]'::jsonb AND answer#>>'{3,1}' = '1', res.msg::text;
        -- SKU stock has a published main table and supports ordinary grouping.
        -- A grouped window still reports detail measures, never the group caption.
        CALL a_call_www_view(ctx, res, '{"1":"00000000-0000-0000-0000-00020d89ffec",
            "2":[[4],[7]],"3":{"5":[{"1":{"1":"00000000-0000-0000-0000-00000013fb5e","4":true,"8":{"1":[4]},"9":{"1":[3,"Rolled oats"]}}}]},
            "4":{},"5":{},"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":5},
            "8":[["warehouse",[0,"00000000-0000-0000-0000-000000020d76"]]],
            "7":{"1":2,"2":[[6]],"3":[]},"14":[false,false,true]}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[1,[71]]'::jsonb AND jsonb_array_length(answer#>'{4,3}') = 1, answer::text;
        CALL a_call_www_view_query(ctx, res, req || '{"14":[true,false,false,true,true]}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[2,[91,950]]'::jsonb AND jsonb_array_length(answer->'1') = 2
            AND (SELECT sum((row_data->>5)::numeric) FROM jsonb_array_elements(answer->'1') row_data) = 950, answer::text;
        CALL a_call_www_view(ctx, res, req || '{"14":[true,false,false,false,true],
            "4":{"5":[{"1":{"1":"00000000-0000-0000-0000-00000002fb5c","2":true,"4":{"1":[7]}}}]}}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[2,[950]]'::jsonb AND (answer#>>'{1,0,5}')::numeric = 710, answer::text;
        CALL a_call_www_view(ctx, res, req || '{"14":[false,false,false,false,true],
            "5":{"1":{"1":[1]},"2":"North"}}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[1,[710]]'::jsonb AND answer->'1' = '[]'::jsonb, answer::text;
        req := jsonb_set(req, '{3,5,0,1,9,1,1}', '9999999');
        CALL a_call_www_view_query(ctx, res, req || '{"14":[true,false,false,false,true]}'::jsonb, answer);
        ASSERT NOT res.failed AND answer->'14' = '[0,[0]]'::jsonb AND answer->'1' = '[]'::jsonb, answer::text;
        CALL a_call_www_view_query(ctx, res, req || '{"14":[false,true,false,false,false]}'::jsonb, answer);
        ASSERT res.failed AND res.msg::text LIKE '%numeric scalar%', res.msg::text;
        res := NULL; res.failed := false;
        CALL a_call_www_view_query(ctx, res, req || '{"14":[true,false]}'::jsonb, answer);
        ASSERT res.failed AND res.msg::text LIKE '%SUM flag%', res.msg::text;
        res := NULL; res.failed := false;
    END;

    -- Step 1 (2025-01-06 09:00): Receipt NTH000001
    ASSERT pg_temp.stock_qty(north, oats, timestamp '2025-01-06 09:00') = 100
       AND pg_temp.stock_cost(north, oats, timestamp '2025-01-06 09:00') = 1000
       AND pg_temp.stock_qty(north, tea, timestamp '2025-01-06 09:00') = 24
       AND pg_temp.stock_cost(north, tea, timestamp '2025-01-06 09:00') = 600
       AND pg_temp.debt_bal(meadow, pay_kind, timestamp '2025-01-06 09:00') = 1600,
       'Step 1 balances mismatch';

    -- Step 2 (2025-01-07 09:00): Sales invoice SI-NTH000001
    ASSERT pg_temp.stock_qty(north, oats, timestamp '2025-01-07 09:00') = 92
       AND pg_temp.stock_cost(north, oats, timestamp '2025-01-07 09:00') = 920
       AND pg_temp.debt_bal(northside, rec_kind, timestamp '2025-01-07 09:00') = 160,
       'Step 2 balances mismatch';

    -- Step 3 (2025-01-08 09:00): Stock transfer TBW000001
    ASSERT pg_temp.stock_qty(north, oats, timestamp '2025-01-08 09:00') = 72
       AND pg_temp.stock_cost(north, oats, timestamp '2025-01-08 09:00') = 720
       AND pg_temp.stock_qty(south, oats, timestamp '2025-01-08 09:00') = 20
       AND pg_temp.stock_cost(south, oats, timestamp '2025-01-08 09:00') = 200,
       'Step 3 balances mismatch';

    -- Step 4 (2025-01-09 09:00): Warehouse audit AU-NTH000001
    ASSERT pg_temp.stock_qty(north, oats, timestamp '2025-01-09 09:00') = 71
       AND pg_temp.stock_cost(north, oats, timestamp '2025-01-09 09:00') = 710,
       'Step 4 balances mismatch';

    -- Step 5 (2025-01-10 10:00): Purchase receipt STH000001 (South avg becomes 360/30 = 12.00; North stays 10.00)
    ASSERT pg_temp.stock_qty(south, oats, timestamp '2025-01-10 10:00') = 30
       AND pg_temp.stock_cost(south, oats, timestamp '2025-01-10 10:00') = 360
       AND pg_temp.stock_qty(north, oats, timestamp '2025-01-10 10:00') = 71
       AND pg_temp.stock_cost(north, oats, timestamp '2025-01-10 10:00') = 710
       AND pg_temp.debt_bal(meadow, pay_kind, timestamp '2025-01-10 10:00') = 1760,
       'Step 5 balances mismatch';

    -- Step 6 (2025-01-11 09:00): Sales invoice SI-STH000001 (7 kg @ $12 COGS = $84, Rev $140, GP $56)
    ASSERT pg_temp.stock_qty(south, oats, timestamp '2025-01-11 09:00') = 23
       AND pg_temp.stock_cost(south, oats, timestamp '2025-01-11 09:00') = 276
       AND pg_temp.debt_bal(northside, rec_kind, timestamp '2025-01-11 09:00') = 300,
       'Step 6 balances mismatch';

    -- Step 7 (2025-01-12 09:00): Stock write-off WO-STH000001 (1 kg = $12 samples + 2 kg = $24 internal)
    ASSERT pg_temp.stock_qty(south, oats, timestamp '2025-01-12 09:00') = 20
       AND pg_temp.stock_cost(south, oats, timestamp '2025-01-12 09:00') = 240,
       'Step 7 balances mismatch';

    -- Step 8 & 9 (2025-01-13 / 14): Payments PAY000001 ($1,000) and PAY000002 ($200)
    ASSERT pg_temp.debt_bal(meadow, pay_kind, t_end) = 760
       AND pg_temp.debt_bal(northside, rec_kind, t_end) = 100,
       'Step 8/9 settlement balances mismatch';

    -- Section 8.3 Final Control Totals & Cost Conservation
    ASSERT (pg_temp.stock_cost(north, oats, t_end) + pg_temp.stock_cost(north, tea, t_end) + pg_temp.stock_cost(south, oats, t_end)) = 1550,
       'Total inventory must equal $1,550.00';
    ASSERT (SELECT sum(revenue$) FROM demo_sales WHERE active$ AND period$ <= t_end) = 300
       AND (SELECT sum(cost$) FROM demo_sales WHERE active$ AND period$ <= t_end) = 164,
       'Sales revenue/COGS must equal $300 / $164';
    -- Both January invoices have row 1. Sort and filter the actual margin,
    -- retaining the recorder and row number as independent key fields.
    DECLARE
        req jsonb := jsonb_build_object(
            '1', '00000000-0000-0000-0000-00060dcbffec', '2', '[[1],[2],[13],[12],[10]]'::jsonb,
            '3', '{}'::jsonb,
            '4', '{"5":[{"1":{"1":"00000000-0000-0000-0000-00000002fb5c","2":true,"4":{"1":[13]}}}]}'::jsonb,
            '5', '{}'::jsonb,
            '8', jsonb_build_array('["all_customers",[1,false]]'::jsonb,
                jsonb_build_array('customer',jsonb_build_array(0,northside))),
            '14', '[true,false,false,false,true,true]'::jsonb);
        answer jsonb;
    BEGIN
        CALL a_call_www_view(ctx, res, req, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[2,[136,300]]'::jsonb
           AND answer#>>'{1,0,2}' <> answer#>>'{1,1,2}'
           AND (answer#>>'{1,0,3}')::numeric = 1 AND (answer#>>'{1,1,3}')::numeric = 1
           AND (answer#>>'{1,0,4}')::numeric = 50 AND (answer#>>'{1,1,4}')::numeric = 40, answer::text;
        CALL a_call_www_view(ctx, res, req ||
            '{"3":{"5":[{"1":{"1":"00000000-0000-0000-0000-00000013fb5e","4":true,"8":{"1":[13]},"9":{"1":[2,40]}}}]}}'::jsonb, answer);
        ASSERT NOT res.failed, res.msg::text;
        ASSERT answer->'14' = '[1,[56,140]]'::jsonb AND (answer#>>'{1,0,4}')::numeric = 40, answer::text;
    END;
    ASSERT (SELECT sum(amount$) FROM demo_expenses WHERE active$ AND period$ <= t_end AND category$ = cat_short) = 10
       AND (SELECT sum(amount$) FROM demo_expenses WHERE active$ AND period$ <= t_end AND category$ = cat_samp) = 12
       AND (SELECT sum(amount$) FROM demo_expenses WHERE active$ AND period$ <= t_end AND category$ = cat_int) = 24,
       'Expenses breakdown must equal $10 / $12 / $24';
    ASSERT (1550 + 164 + 46) = 1760, 'Cost conservation invariant';

    -- Verify per-class document codes
    ASSERT EXISTS (SELECT FROM demo_purchase_receipt WHERE code$ = 'NTH000001')
       AND EXISTS (SELECT FROM demo_purchase_receipt WHERE code$ = 'STH000001')
       AND EXISTS (SELECT FROM demo_sales_invoice WHERE code$ = 'SI-NTH000001')
       AND EXISTS (SELECT FROM demo_sales_invoice WHERE code$ = 'SI-STH000001')
       AND EXISTS (SELECT FROM demo_stock_transfer WHERE code$ = 'TBW000001')
       AND EXISTS (SELECT FROM demo_warehouse_audit WHERE code$ = 'AU-NTH000001')
       AND EXISTS (SELECT FROM demo_stock_write_off WHERE code$ = 'WO-STH000001')
       AND EXISTS (SELECT FROM demo_minimum_stock WHERE code$ = 'MN-NTH000001')
       AND EXISTS (SELECT FROM demo_payment WHERE code$ = 'PAY000001')
       AND EXISTS (SELECT FROM demo_payment WHERE code$ = 'PAY000002'),
       'Expected control document codes missing across 7 document classes';

    -- Profit & Loss custom trigger (Jan 2025)
    pl_in := NULL;
    pl_in.begin$ := timestamp '2025-01-01 00:00:00';
    pl_in.end$ := t_end;
    res.failed := false; res.msg := '{}';
    CALL event_demo_profit_loss_report(ctx, pl_in, res, pl_out);
    ASSERT NOT res.failed
       AND pl_out.revenue$ = 300 AND pl_out.cogs$ = 164 AND pl_out.gross_profit$ = 136
       AND pl_out.has_revenue$ AND pl_out.margin_pct$ = 45.33
       AND pl_out.other_income$ = 0 AND pl_out.total_expenses$ = 46 AND pl_out.net_profit$ = 90
       AND cardinality(pl_out.expenses$) = 3 AND cardinality(pl_out.documents$) = 4,
       format('P&L report mismatch: %s', to_jsonb(pl_out));
    ASSERT pl_out.net_profit$ = (SELECT sum(net_effect$) FROM unnest(pl_out.documents$))
       AND pl_out.total_expenses$ = (SELECT sum(amount$) FROM unnest(pl_out.expenses$))
       AND pl_out.total_expenses$ = (SELECT sum(expense$) FROM unnest(pl_out.documents$)),
       'Profit and expense totals must reconcile with both sets of details';

    -- Walkthrough links trigger
    wl_in := NULL; wl_in.anchor$ := 'jan-2025';
    res.failed := false; res.msg := '{}';
    CALL event_demo_walkthrough_links(ctx, wl_in, res, wl_out);
    ASSERT NOT res.failed
       AND wl_out.inventory_value$ = 1550 AND wl_out.receivable$ = 100 AND wl_out.payable$ = 760
       AND wl_out.gross_profit$ = 136 AND wl_out.net_profit$ = 90,
       format('Walkthrough summary mismatch: %s', to_jsonb(wl_out));
    ASSERT wl_out.journal_count$ = 14 AND wl_out.gl_cash$ = 4200
       AND wl_out.gl_receivable$ = wl_out.receivable$ AND wl_out.gl_inventory$ = wl_out.inventory_value$
       AND wl_out.gl_payable$ = wl_out.payable$ AND wl_out.gl_capital$ = 5000
       AND wl_out.gl_earnings$ = pl_out.net_profit$ AND wl_out.gl_assets$ = 5850
       AND wl_out.gl_assets$ = wl_out.gl_claims$, format('Balance sheet mismatch: %s', to_jsonb(wl_out));
    ASSERT (SELECT count(*) = 14 AND count(DISTINCT recorder$) = 10 AND sum(amount$) = 8670
            FROM demo_ledger WHERE active$ AND period$ <= t_end)
       AND (SELECT count(*) = 28 AND sum(debit$) = 8670 AND sum(credit$) = 8670
            FROM demo_gl_lines WHERE period$ <= t_end), 'Journal pairs and general ledger legs differ';
    ASSERT (SELECT sum(greatest(balance, 0)) = 6060 AND sum(greatest(-balance, 0)) = 6060
            FROM (SELECT sum(net$) AS balance FROM demo_gl_lines WHERE period$ <= t_end GROUP BY number$) a),
       'Closing trial balance must be $6,060 on each side';
    ASSERT (SELECT count(DISTINCT control$) = 6 AND bool_and(gl$ = subledger$)
            FROM demo_control_totals WHERE period$ <= t_end), 'Journal does not reconcile by source document';
    ASSERT (SELECT count(*) = 1 AND sum(amount$) = 200 FROM demo_ledger
            WHERE active$ AND recorder$ = wl_out.transfer1$ AND account_dr$ = account_cr$
              AND warehouse_dr$ = south AND warehouse_cr$ = north), 'Warehouse transfer must be one inventory pair';
    ASSERT wl_out.revenue$ = pl_out.revenue$ AND wl_out.expenses$ = pl_out.total_expenses$
       AND wl_out.pnl_docs$ = pl_out.documents$ AND wl_out.net_profit$ = (SELECT sum(net_effect$) FROM unnest(wl_out.pnl_docs$)),
       'Home and the January profit and loss report must agree down to the source documents';
    r1_ref := wl_out.receipt1$::uuid; s1_ref := wl_out.sale1$::uuid; s2_ref := wl_out.sale2$::uuid; w1_ref := wl_out.writeoff1$::uuid;

    -- Document valuation trigger on Sales 1, Sales 2, Write-off 1
    val_in.document$ := s1_ref; res.failed := false; res.msg := '{}';
    CALL event_demo_stock_document_valuation(ctx, val_in, res, val_out);
    ASSERT NOT res.failed AND val_out.visible$ AND val_out.total_revenue$ = 160 AND val_out.total_cost$ = 80 AND val_out.total_profit$ = 80,
       'SI-NTH000001 valuation mismatch';

    val_in.document$ := s2_ref; res.failed := false; res.msg := '{}';
    CALL event_demo_stock_document_valuation(ctx, val_in, res, val_out);
    ASSERT NOT res.failed AND val_out.visible$ AND val_out.total_revenue$ = 140 AND val_out.total_cost$ = 84 AND val_out.total_profit$ = 56,
       'SI-STH000001 valuation mismatch';

    val_in.document$ := w1_ref; res.failed := false; res.msg := '{}';
    CALL event_demo_stock_document_valuation(ctx, val_in, res, val_out);
    ASSERT NOT res.failed AND val_out.visible$ AND val_out.total_cost$ = 36 AND cardinality(val_out.lines$) = 2
       AND (val_out.lines$[1]).cost$ = 12 AND (val_out.lines$[2]).cost$ = 24,
       'WO-STH000001 line valuation mismatch';

    -- Print data for mixed-unit receipt NTH000001
    pr_in.documents$ := ARRAY[r1_ref::demo_warehouse_document_ref]; res.failed := false; res.msg := '{}';
    CALL event_demo_stock_print(ctx, pr_in, res, pr_out);
    ASSERT NOT res.failed AND cardinality(pr_out.documents$) = 1
       AND (pr_out.documents$[1]).total_amount$ = 1600
       AND (pr_out.documents$[1]).counterparty_name$ = 'Meadow Foods'
       AND cardinality((pr_out.documents$[1]).lines$) = 2,
       format('NTH000001 print data mismatch: %s', to_jsonb(pr_out));

    ASSERT demo_stock_first_invalid_sku(array_fill(oats::uuid, ARRAY[100])) IS NULL,
        'Repeated valid items must pass validation';
    ASSERT demo_stock_first_invalid_sku(ARRAY[oats::uuid, NULL, oats::uuid, NULL]) = 2,
        'Batch validation must retain the first invalid line';

    -- ERP vs Warehouse Portal stock parity for North Rolled oats (71 kg / min 80 kg)
    bal_in := NULL; bal_in.warehouse$ := north;
    res.failed := false; res.msg := '{}';
    CALL event_demo_stock_balance(ctx, bal_in, res, bal_out);
    SELECT quantity$, minimum$ INTO STRICT oats_erp, oats_min FROM unnest(bal_out.rows$) WHERE sku$ = oats AND NOT folder_row$;
    ASSERT oats_erp = 71 AND oats_min = 80, format('ERP stock mismatch: %s / %s', oats_erp, oats_min);

    res.failed := false; res.msg := '{}';
    CALL event_demo_warehouse_overview(ctx, bal_in, res, ov_out);
    SELECT quantity$ INTO STRICT oats_portal FROM unnest(ov_out.positions$) WHERE sku$ = oats;
    ASSERT oats_portal = 71, format('Portal stock mismatch: %s', oats_portal);
END $control$;

-- Correct one purchase receipt without counting stock twice. Run in the disposable suite only.
SAVEPOINT before_receipt_correction;

DO $receipt_correction$
DECLARE
    ctx a_ctx := pg_temp.admin_ctx();
    res a_result;
    wh demo_warehouse;
    item demo_sku;
    supplier demo_counterparty;
    customer demo_counterparty;
    payable uuid := pg_temp.predef('demo_debt_kind', 'payable$');
    receivable uuid := pg_temp.predef('demo_debt_kind', 'receivable$');
    receipt demo_purchase_receipt;
    purchase_line demo_purchase_receipt_line;
    invoice demo_sales_invoice;
    sale_line demo_sales_invoice_line;
    receipt_id uuid;
    receipt_no text;
    saved_receipt demo_purchase_receipt;
    saved_sale demo_sales_invoice;
    stock_in demo_sku_stock; stock_out demo_sku_stock;
    cost_in demo_sku_cost; cost_out demo_sku_cost;
    owed demo_settlement; due demo_settlement;
    sale demo_sales;
    report_in demo_stock_balance_input;
    report_out demo_stock_balance_result;
    report_qty numeric;
    step int;
    expected_qty numeric; expected_cost numeric; expected_payable numeric;
    snapshot jsonb; after_sale jsonb;
BEGIN
    IF NOT current_setting('plpgsql.check_asserts')::boolean THEN
        RAISE EXCEPTION 'Receipt correction requires plpgsql.check_asserts';
    END IF;
    wh.code$ := 'COR'; wh.description$ := 'Correction warehouse';
    wh.parent$ := pg_temp.predef('demo_warehouse', 'operations$');
    wh.public$ := true; wh.is_group$ := false; wh.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wh);
    ASSERT NOT res.failed, format('Create warehouse: %s', res.msg);

    item.code$ := 9031; item.description$ := 'Test carton';
    item.parent$ := pg_temp.predef('demo_sku', 'pantry$');
    item.kind$ := pg_temp.predef('demo_sku_kind', 'good$'); item.uom$ := pg_temp.predef('demo_uom', 'piece$');
    item.purchase_price$ := 2; item.sales_price$ := 3; item.is_group$ := false; item.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, item);
    ASSERT NOT res.failed, format('Create SKU: %s', res.msg);

    supplier.description$ := 'Carton supplier'; supplier.is_supplier$ := true; supplier.is_customer$ := false;
    supplier.public$ := true; supplier.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, supplier);
    ASSERT NOT res.failed, format('Create supplier: %s', res.msg);
    customer.description$ := 'Carton buyer'; customer.is_supplier$ := false; customer.is_customer$ := true;
    customer.public$ := true; customer.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, customer);
    ASSERT NOT res.failed AND customer.ref$ <> supplier.ref$, format('Create customer: %s', res.msg);

    ASSERT NOT EXISTS (SELECT FROM demo_sku_stock WHERE sku$ = item.ref$ OR warehouse$ = wh.ref$)
       AND NOT EXISTS (SELECT FROM demo_sku_cost WHERE sku$ = item.ref$ OR warehouse$ = wh.ref$)
       AND NOT EXISTS (SELECT FROM demo_sales WHERE sku$ = item.ref$ OR warehouse$ = wh.ref$)
       AND NOT EXISTS (SELECT FROM demo_settlement WHERE counterparty$ IN (supplier.ref$, customer.ref$)),
       'Receipt correction requires clean opening balances';

    report_in.warehouse$ := wh.ref$;
    -- Independent expectations: step, units on hand, inventory value (USD), payable (USD).
    FOR step, expected_qty, expected_cost, expected_payable IN VALUES
        (0,  0,  0,  0),
        (1, 10, 20, 20),
        (2,  8, 16, 16),
        (3,  8, 16, 16),
        (4,  6, 12, 16),
        (5,  6, 12, 16)
    LOOP
        res.failed := false; res.msg := '{}';
        IF step = 1 THEN
            receipt.date$ := timestamp '2025-08-01 09:00';
            receipt.warehouse$ := wh.ref$; receipt.supplier$ := supplier.ref$;
            receipt.posted$ := true; receipt.is_deleted$ := false;
            purchase_line.sku$ := item.ref$; purchase_line.quantity$ := 10; purchase_line.price$ := 2;
            receipt.lines$ := ARRAY[purchase_line];
            CALL a_call_save_obj(ctx, res, receipt);
            receipt_id := receipt.ref$; receipt_no := receipt.code$;
            ASSERT receipt_id IS NOT NULL AND btrim(receipt_no) <> '', format('T1 receipt identity: %s', res.msg);
        ELSIF step = 2 THEN
            purchase_line.quantity$ := 8;
            receipt.lines$ := ARRAY[purchase_line];
            CALL a_call_save_obj(ctx, res, receipt);
        ELSIF step = 3 THEN
            CALL a_call_save_obj(ctx, res, receipt); -- Unchanged, including reference and number.
        ELSIF step = 4 THEN
            invoice.date$ := timestamp '2025-08-02 09:00';
            invoice.warehouse$ := wh.ref$; invoice.customer$ := customer.ref$;
            invoice.posted$ := true; invoice.is_deleted$ := false;
            sale_line.sku$ := item.ref$; sale_line.quantity$ := 2; sale_line.price$ := 3;
            invoice.lines$ := ARRAY[sale_line];
            CALL a_call_save_obj(ctx, res, invoice);
        ELSIF step = 5 THEN
            purchase_line.price$ := 3;
            receipt.lines$ := ARRAY[purchase_line];
            CALL a_call_save_obj(ctx, res, receipt);
            ASSERT res.failed AND strpos(array_to_string(res.msg, ' '),
                format('Cannot modify %s because later posted document Sales invoice %s (%s) depends on',
                    receipt_no, saved_sale.code$, to_char(saved_sale.date$, 'YYYY-MM-DD HH24:MI'))) > 0,
                format('T5 expected refusal naming dependent sale %s: %s', saved_sale.code$, res.msg);
        END IF;
        ASSERT step = 5 OR NOT res.failed, format('Receipt correction T%s save: %s', step, res.msg);

        res.failed := false; res.msg := '{}';
        CALL event_demo_stock_balance(ctx, report_in, res, report_out);
        ASSERT NOT res.failed, format('Receipt correction T%s report: %s', step, res.msg);
        SELECT quantity$ INTO STRICT report_qty FROM unnest(report_out.rows$) WHERE sku$ = item.ref$ AND NOT folder_row$;
        ASSERT report_qty = expected_qty AND pg_temp.stock_qty(wh.ref$, item.ref$) = expected_qty
           AND pg_temp.stock_cost(wh.ref$, item.ref$) = expected_cost
           AND pg_temp.debt_bal(supplier.ref$, payable) = expected_payable
           AND pg_temp.debt_bal(customer.ref$, receivable) = CASE WHEN step < 4 THEN 0 ELSE 6 END,
           format('Receipt correction T%s: expected qty %s, got report %s, movements %s, cost %s, payable %s', step,
               expected_qty, report_qty, pg_temp.stock_qty(wh.ref$, item.ref$),
               pg_temp.stock_cost(wh.ref$, item.ref$), pg_temp.debt_bal(supplier.ref$, payable));
        CONTINUE WHEN step = 0;

        -- STRICT rejects both missing and duplicate active rows for this recorder.
        SELECT * INTO STRICT saved_receipt FROM demo_purchase_receipt WHERE ref$ = receipt_id;
        SELECT * INTO STRICT stock_in FROM demo_sku_stock WHERE recorder$::uuid = receipt_id AND active$;
        SELECT * INTO STRICT cost_in FROM demo_sku_cost WHERE recorder$::uuid = receipt_id AND active$;
        SELECT * INTO STRICT owed FROM demo_settlement WHERE recorder$::uuid = receipt_id AND active$;
        ASSERT saved_receipt.posted$ AND saved_receipt.code$ = receipt_no AND saved_receipt.warehouse$ = wh.ref$
           AND saved_receipt.supplier$ = supplier.ref$ AND cardinality(saved_receipt.lines$) = 1
           AND (saved_receipt.lines$[1]).sku$ = item.ref$ AND (saved_receipt.lines$[1]).price$ = 2
           AND (saved_receipt.lines$[1]).quantity$ = expected_payable / 2
           AND (saved_receipt.lines$[1]).amount$ = expected_payable AND saved_receipt.total_amount$ = expected_payable
           AND stock_in.is_debit$ AND stock_in.warehouse$ = wh.ref$ AND stock_in.sku$ = item.ref$
           AND stock_in.quantity$ = (saved_receipt.lines$[1]).quantity$
           AND cost_in.is_debit$ AND cost_in.warehouse$ = wh.ref$ AND cost_in.sku$ = item.ref$ AND cost_in.cost$ = expected_payable
           AND owed.is_debit$ AND owed.counterparty$ = supplier.ref$ AND owed.debt_kind$ = payable AND owed.amount$ = expected_payable,
           format('Receipt correction T%s: saved receipt or active movements changed', step);
        IF step < 4 THEN
            ASSERT receipt.ref$ = receipt_id AND receipt.code$ = receipt_no, format('T%s changed receipt identity', step);
            CONTINUE;
        END IF;

        SELECT * INTO STRICT saved_sale FROM demo_sales_invoice WHERE ref$ = invoice.ref$;
        SELECT * INTO STRICT stock_out FROM demo_sku_stock WHERE recorder$::uuid = invoice.ref$ AND active$;
        SELECT * INTO STRICT cost_out FROM demo_sku_cost WHERE recorder$::uuid = invoice.ref$ AND active$;
        SELECT * INTO STRICT due FROM demo_settlement WHERE recorder$::uuid = invoice.ref$ AND active$;
        SELECT * INTO STRICT sale FROM demo_sales WHERE recorder$ = invoice.ref$ AND active$;
        ASSERT saved_sale.posted$ AND saved_sale.code$ = invoice.code$ AND btrim(saved_sale.code$) <> ''
           AND saved_sale.date$ > saved_receipt.date$ AND saved_sale.customer$ = customer.ref$ AND saved_sale.warehouse$ = wh.ref$
           AND cardinality(saved_sale.lines$) = 1 AND (saved_sale.lines$[1]).sku$ = item.ref$
           AND (saved_sale.lines$[1]).quantity$ = 2 AND (saved_sale.lines$[1]).price$ = 3
           AND (saved_sale.lines$[1]).amount$ = 6 AND saved_sale.total_amount$ = 6
           AND NOT stock_out.is_debit$ AND stock_out.quantity$ = 2 AND stock_out.sku$ = item.ref$ AND stock_out.warehouse$ = wh.ref$
           AND NOT cost_out.is_debit$ AND cost_out.cost$ = 4 AND cost_out.sku$ = item.ref$ AND cost_out.warehouse$ = wh.ref$
           AND due.is_debit$ AND due.amount$ = 6 AND due.debt_kind$ = receivable AND due.counterparty$ = customer.ref$
           AND sale.customer$ = customer.ref$ AND sale.warehouse$ = wh.ref$ AND sale.sku$ = item.ref$
           AND sale.quantity$ = 2 AND sale.revenue$ = 6 AND sale.cost$ = 4,
           format('Receipt correction T%s: saved invoice or active movements changed', step);
        snapshot := jsonb_build_array(saved_receipt, saved_sale, stock_in, stock_out, cost_in, cost_out, owed, due, sale, report_qty);
        IF step = 4 THEN
            after_sale := snapshot;
        ELSE
            ASSERT snapshot = after_sale, 'T5 refusal must preserve both documents and all active movements';
        END IF;
    END LOOP;
END $receipt_correction$;

ROLLBACK TO SAVEPOINT before_receipt_correction;
RELEASE SAVEPOINT before_receipt_correction;
\echo PASS receipt correction: 10 -> 8 -> 8, sold 2, dependent price change rejected, balances unchanged

-- =============================================================================
-- 2. MULTI-LINE SAME SKU, TRANSFER RECALCULATION, AUDIT 4 CASES, DUAL-ROLE CP,
--    ROUNDING (SECTION 6.1), REVISION, IDEMPOTENCY, CANCELLATION, HISTORY, ATOMICITY
-- =============================================================================
SAVEPOINT before_scenarios;

DO $scenarios$
DECLARE
    bal_in demo_stock_balance_input;
    bal_out demo_stock_balance_result;
    ctx a_ctx := pg_temp.admin_ctx();
    res a_result;
    north uuid := pg_temp.predef('demo_warehouse', 'north$');
    south uuid := pg_temp.predef('demo_warehouse', 'south$');
    oats uuid := pg_temp.predef('demo_sku', 'oats$');
    rec_kind uuid := pg_temp.predef('demo_debt_kind', 'receivable$');
    pay_kind uuid := pg_temp.predef('demo_debt_kind', 'payable$');
    cust_pay uuid := pg_temp.predef('demo_payment_kind', 'customer_payment$');
    cat_samp uuid := pg_temp.predef('demo_expense_category', 'customer_samples$');
    cat_int uuid := pg_temp.predef('demo_expense_category', 'internal_consumption$');
    wh_a demo_warehouse;
    wh_b demo_warehouse;
    sku_r demo_sku;
    sku_f demo_sku;
    cp_dual demo_counterparty;
    rec demo_purchase_receipt;
    sale demo_sales_invoice;
    sale2 demo_sales_invoice;
    trf demo_stock_transfer;
    wo demo_stock_write_off;
    aud demo_warehouse_audit;
    pay demo_payment;
    rl1 demo_purchase_receipt_line;
    rl2 demo_purchase_receipt_line;
    sl1 demo_sales_invoice_line;
    tl1 demo_stock_transfer_line;
    wl1 demo_stock_write_off_line;
    wl2 demo_stock_write_off_line;
    al1 demo_warehouse_audit_line;
    c1 numeric; c2 numeric; c3 numeric;
    pl_in demo_profit_loss_input;
    pl_out demo_profit_loss_result;
    cnt_before integer;
    view_answer jsonb;
    view_request jsonb;
BEGIN
    -- Create isolated test warehouses, SKUs, and a dual-role counterparty
    wh_a.description$ := 'Test Alpha'; wh_a.code$ := 'TST1'; wh_a.parent$ := pg_temp.predef('demo_warehouse', 'operations$'); wh_a.public$ := true; wh_a.is_group$ := false; wh_a.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wh_a);
    ASSERT NOT res.failed, format('Create wh_a: %s', res.msg);

    wh_b.description$ := 'Test Beta'; wh_b.code$ := 'TST2'; wh_b.parent$ := pg_temp.predef('demo_warehouse', 'operations$'); wh_b.public$ := true; wh_b.is_group$ := false; wh_b.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wh_b);
    ASSERT NOT res.failed, format('Create wh_b: %s', res.msg);

    sku_r.description$ := 'Rounding Widget'; sku_r.code$ := 9001; sku_r.parent$ := pg_temp.predef('demo_sku', 'pantry$'); sku_r.is_group$ := false; sku_r.is_deleted$ := false;
    sku_r.kind$ := pg_temp.predef('demo_sku_kind', 'good$'); sku_r.uom$ := pg_temp.predef('demo_uom', 'piece$');
    sku_r.purchase_price$ := 3.33; sku_r.sales_price$ := 5;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sku_r);
    ASSERT NOT res.failed, format('Create sku_r: %s', res.msg);

    -- The tree keeps parent folders for navigation. Only the filtered SKU belongs to the report.
    view_request := '{"1":"00000000-0000-0000-0000-00000d7bffec","2":[[-2],[3]],
        "3":{"5":[{"1":{"1":"00000000-0000-0000-0000-00000013fb5e","4":true,"8":{"1":[-2]},"9":{"1":[3,"Rounding Widget"]}}}]},
        "4":{},"5":{},"14":[false,false,true]}'::jsonb;
    CALL a_call_www_view(ctx, res, view_request || '{"14":[true,false,true]}'::jsonb, view_answer);
    ASSERT NOT res.failed AND view_answer->'14' = '[1,[3.33]]'::jsonb AND jsonb_array_length(view_answer->'1') = 1,
        format('Flat export %s %s', res.msg, view_answer);
    view_request := view_request || '{"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":20}}'::jsonb;
    CALL a_call_www_view(ctx, res, view_request, view_answer);
    ASSERT NOT res.failed AND view_answer->'14' = '[1,[3.33]]'::jsonb, format('Flat window %s %s', res.msg, view_answer);
    CALL a_call_www_view(ctx, res, view_request || '{"7":{"1":1,"2":[],"3":null}}'::jsonb, view_answer);
    ASSERT NOT res.failed AND view_answer->'14' = '[1,[3.33]]'::jsonb AND EXISTS (
        SELECT FROM jsonb_array_elements(view_answer#>'{4,3}') node
        WHERE (node->>1)::uuid = sku_r.parent$ AND (node->>2)::boolean),
        format('Tree root must retain navigation folders without counting them %s %s', res.msg, view_answer);

    sku_f.description$ := 'Fraction Spice'; sku_f.code$ := 9002; sku_f.parent$ := pg_temp.predef('demo_sku', 'pantry$'); sku_f.is_group$ := false; sku_f.is_deleted$ := false;
    sku_f.kind$ := pg_temp.predef('demo_sku_kind', 'ingredient$'); sku_f.uom$ := pg_temp.predef('demo_uom', 'kg$');
    sku_f.purchase_price$ := 10; sku_f.sales_price$ := 20;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sku_f);
    ASSERT NOT res.failed, format('Create sku_f: %s', res.msg);

    cp_dual.description$ := 'Dual Partner LLC'; cp_dual.is_supplier$ := true; cp_dual.is_customer$ := true;
    cp_dual.public$ := true; cp_dual.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, cp_dual);
    ASSERT NOT res.failed AND cp_dual.code$ ~ '^CP-[0-9]{3}$', format('Create dual counterparty: %s / %s', cp_dual.code$, res.msg);

    -- 2A. Multi-line same SKU exceeding available stock must reject entire document (South oats = 20 kg)
    wo := NULL; wo.date$ := timestamp '2025-01-20 09:00';
    wo.warehouse$ := south; wo.posted$ := true; wo.is_deleted$ := false;
    wl1 := NULL; wl1.sku$ := oats; wl1.quantity$ := 15; wl1.expense_category$ := cat_samp;
    wl2 := NULL; wl2.sku$ := oats; wl2.quantity$ := 10; wl2.expense_category$ := cat_int;
    wo.lines$ := ARRAY[wl1, wl2];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wo);
    ASSERT res.failed AND pg_temp.stock_qty(south, oats, timestamp '2025-01-31 23:59:59') = 20,
       'Combined lines exceeding stock must reject entire document';

    -- 2B. Transfer into existing stock recalculates recipient avg & conserves company-wide cost
    -- North oats: 71 kg / $710 ($10). South oats: 20 kg / $240 ($12). Transfer 10 kg North->South ($100).
    trf := NULL; trf.date$ := timestamp '2025-01-21 09:00';
    trf.warehouse$ := north; trf.destination$ := south; trf.posted$ := true; trf.is_deleted$ := false;
    tl1 := NULL; tl1.sku$ := oats; tl1.quantity$ := 10;
    trf.lines$ := ARRAY[tl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, trf);
    ASSERT NOT res.failed
       AND pg_temp.stock_qty(north, oats, timestamp '2025-01-31 23:59:59') = 61
       AND pg_temp.stock_cost(north, oats, timestamp '2025-01-31 23:59:59') = 610
       AND pg_temp.stock_qty(south, oats, timestamp '2025-01-31 23:59:59') = 30
       AND pg_temp.stock_cost(south, oats, timestamp '2025-01-31 23:59:59') = 340
       AND (pg_temp.stock_cost(north, oats, timestamp '2025-01-31 23:59:59') + pg_temp.stock_cost(south, oats, timestamp '2025-01-31 23:59:59')) = 950,
       format('Transfer avg recalculation / cost invariance failed: %s', res.msg);

    -- 2C. Rounding Section 6.1: 3 units for $10.00 -> 3 outflows of 1 unit => 3.33, 3.34, 3.33 -> final (0, 0.00)
    rec := NULL; rec.date$ := timestamp '2025-06-01 09:00';
    rec.warehouse$ := wh_a.ref$; rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
    rl1 := NULL; rl1.sku$ := sku_r.ref$; rl1.quantity$ := 1; rl1.price$ := 3.34;
    rl2 := NULL; rl2.sku$ := sku_r.ref$; rl2.quantity$ := 2; rl2.price$ := 3.33;
    rec.lines$ := ARRAY[rl1, rl2];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT NOT res.failed AND rec.total_amount$ = 10.00
       AND pg_temp.stock_qty(wh_a.ref$, sku_r.ref$) = 3 AND pg_temp.stock_cost(wh_a.ref$, sku_r.ref$) = 10.00,
       format('Rounding seed 3/$10 failed: %s', res.msg);

    -- Outflow 1
    wo := NULL; wo.date$ := timestamp '2025-06-02 09:00';
    wo.warehouse$ := wh_a.ref$; wo.posted$ := true; wo.is_deleted$ := false;
    wl1 := NULL; wl1.sku$ := sku_r.ref$; wl1.quantity$ := 1; wl1.expense_category$ := cat_samp;
    wo.lines$ := ARRAY[wl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wo);
    SELECT cost$ INTO STRICT c1 FROM demo_sku_cost WHERE recorder$::uuid = wo.ref$::uuid AND active$;
    -- Outflow 2
    wo := NULL; wo.date$ := timestamp '2025-06-03 09:00';
    wo.warehouse$ := wh_a.ref$; wo.posted$ := true; wo.is_deleted$ := false;
    wo.lines$ := ARRAY[wl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wo);
    SELECT cost$ INTO STRICT c2 FROM demo_sku_cost WHERE recorder$::uuid = wo.ref$::uuid AND active$;
    -- Outflow 3 (full depletion)
    wo := NULL; wo.date$ := timestamp '2025-06-04 09:00';
    wo.warehouse$ := wh_a.ref$; wo.posted$ := true; wo.is_deleted$ := false;
    wo.lines$ := ARRAY[wl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wo);
    SELECT cost$ INTO STRICT c3 FROM demo_sku_cost WHERE recorder$::uuid = wo.ref$::uuid AND active$;
    ASSERT c1 = 3.33 AND c2 = 3.34 AND c3 = 3.33
       AND pg_temp.stock_qty(wh_a.ref$, sku_r.ref$) = 0 AND pg_temp.stock_cost(wh_a.ref$, sku_r.ref$) = 0,
       format('Section 6.1 rounding mismatch: got (%s, %s, %s), rem=(%s, %s)', c1, c2, c3,
              pg_temp.stock_qty(wh_a.ref$, sku_r.ref$), pg_temp.stock_cost(wh_a.ref$, sku_r.ref$));

    -- Fractional quantities full depletion: 1.000 kg @ $10 -> 0.333 + 0.333 + 0.334 -> (0, 0.00)
    rec := NULL; rec.date$ := timestamp '2025-06-05 09:00';
    rec.warehouse$ := wh_a.ref$; rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
    rl1 := NULL; rl1.sku$ := sku_f.ref$; rl1.quantity$ := 1; rl1.price$ := 10;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT NOT res.failed, format('Fractional seed failed: %s', res.msg);

    wo := NULL; wo.date$ := timestamp '2025-06-06 09:00';
    wo.warehouse$ := wh_a.ref$; wo.posted$ := true; wo.is_deleted$ := false;
    wl1 := NULL; wl1.sku$ := sku_f.ref$; wl1.quantity$ := 0.333; wl1.expense_category$ := cat_samp;
    wl2 := NULL; wl2.sku$ := sku_f.ref$; wl2.quantity$ := 0.333; wl2.expense_category$ := cat_int;
    wo.lines$ := ARRAY[wl1, wl2];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wo);
    ASSERT NOT res.failed, format('Fractional split 1 failed: %s', res.msg);

    wo := NULL; wo.date$ := timestamp '2025-06-07 09:00';
    wo.warehouse$ := wh_a.ref$; wo.posted$ := true; wo.is_deleted$ := false;
    wl1 := NULL; wl1.sku$ := sku_f.ref$; wl1.quantity$ := 0.334; wl1.expense_category$ := cat_int;
    wo.lines$ := ARRAY[wl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wo);
    ASSERT NOT res.failed AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 0 AND pg_temp.stock_cost(wh_a.ref$, sku_f.ref$) = 0,
       'Fractional full depletion must leave zero quantity and zero cents';

    -- 2D. Audit: exact match, surplus with avg base, surplus with zero base (reject w/o price, accept w/ price)
    rec := NULL; rec.date$ := timestamp '2025-07-01 09:00';
    rec.warehouse$ := wh_b.ref$; rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
    rl1 := NULL; rl1.sku$ := sku_r.ref$; rl1.quantity$ := 10; rl1.price$ := 15;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT NOT res.failed, format('Audit seed failed: %s', res.msg);

    -- Exact match audit (plan=10, actual=10) -> 0 movements
    aud := NULL; aud.date$ := rec.date$;
    aud.warehouse$ := wh_b.ref$; aud.posted$ := true; aud.is_deleted$ := false;
    al1 := NULL; al1.sku$ := sku_r.ref$; al1.plan$ := 10; al1.actual$ := 10; al1.surplus_price$ := 0;
    aud.lines$ := ARRAY[al1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, aud);
    ASSERT NOT res.failed
       AND NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$::uuid = aud.ref$::uuid)
       AND NOT EXISTS (SELECT FROM demo_sku_cost WHERE recorder$::uuid = aud.ref$::uuid)
       AND NOT EXISTS (SELECT FROM demo_expenses WHERE recorder$::uuid = aud.ref$::uuid),
       'Exact match audit must produce zero movements';
    ASSERT rec.ref$::uuid < aud.ref$::uuid, 'Receipt must precede same-time audit';
    rl1.quantity$ := 12;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT res.failed AND pg_temp.stock_qty(wh_b.ref$, sku_r.ref$) = 10,
       'Audit with zero variance must still close earlier documents at the same timestamp';

    -- Surplus with existing stock (plan=10, actual=12) -> +2 units @ $15 = +$30 other income
    aud := NULL; aud.date$ := timestamp '2025-07-03 09:00';
    aud.warehouse$ := wh_b.ref$; aud.posted$ := true; aud.is_deleted$ := false;
    al1 := NULL; al1.sku$ := sku_r.ref$; al1.plan$ := 10; al1.actual$ := 12; al1.surplus_price$ := 0;
    aud.lines$ := ARRAY[al1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, aud);
    ASSERT NOT res.failed AND pg_temp.stock_qty(wh_b.ref$, sku_r.ref$) = 12 AND pg_temp.stock_cost(wh_b.ref$, sku_r.ref$) = 180,
       format('Audit surplus with avg base failed: %s', res.msg);

    -- A later recorder at the same instant must not affect the saved audit's plan.
    -- Roll the additional receipt back before continuing the financial checks.
    BEGIN
        rec := NULL; rec.warehouse$ := wh_b.ref$; rec.date$ := aud.date$;
        rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
        rl1.quantity$ := 3; rec.lines$ := ARRAY[rl1];
        res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
        ASSERT NOT res.failed AND rec.ref$::uuid > aud.ref$::uuid, format('Later receipt failed: %s', res.msg);
        bal_in := NULL; bal_in.warehouse$ := wh_b.ref$; bal_in.audit$ := aud.ref$;
        bal_in.as_of$ := aud.date$;
        CALL event_demo_stock_balance(ctx, bal_in, res, bal_out);
        ASSERT NOT res.failed AND (SELECT quantity$ FROM unnest(bal_out.rows$) WHERE sku$ = sku_r.ref$) = 10,
            'Exclude the audit itself and the later receipt at the same instant';
        bal_in.as_of$ := aud.date$ + interval '1 second';
        CALL event_demo_stock_balance(ctx, bal_in, res, bal_out);
        ASSERT NOT res.failed AND (SELECT quantity$ FROM unnest(bal_out.rows$) WHERE sku$ = sku_r.ref$) = 13,
            'Include the receipt but subtract the old audit adjustment only once';
        bal_in.as_of$ := aud.date$ - interval '1 second';
        CALL event_demo_stock_balance(ctx, bal_in, res, bal_out);
        ASSERT NOT res.failed AND (SELECT quantity$ FROM unnest(bal_out.rows$) WHERE sku$ = sku_r.ref$) = 10,
            'Moving the audit back must not subtract a later adjustment';
        RAISE SQLSTATE 'Z1001';
    EXCEPTION WHEN SQLSTATE 'Z1001' THEN NULL;
    END;

    -- Surplus with zero book stock (sku_f has 0 at wh_b): rejected without price
    aud := NULL; aud.date$ := timestamp '2025-07-04 09:00';
    aud.warehouse$ := wh_b.ref$; aud.posted$ := true; aud.is_deleted$ := false;
    al1 := NULL; al1.sku$ := sku_f.ref$; al1.plan$ := 0; al1.actual$ := 4; al1.surplus_price$ := 0;
    aud.lines$ := ARRAY[al1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, aud);
    ASSERT res.failed, 'Audit surplus on zero book stock without explicit price must fail';

    -- Same audit with explicit surplus_price $7.50 -> +4 kg / +$30.00 other income (total Jul other_income = $60.00)
    al1.surplus_price$ := 7.50; aud.lines$ := ARRAY[al1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, aud);
    ASSERT NOT res.failed AND pg_temp.stock_qty(wh_b.ref$, sku_f.ref$) = 4 AND pg_temp.stock_cost(wh_b.ref$, sku_f.ref$) = 30,
       format('Audit surplus with explicit price failed: %s', res.msg);

    pl_in := NULL; pl_in.begin$ := timestamp '2025-07-01 00:00:00'; pl_in.end$ := timestamp '2025-07-31 23:59:59'; pl_in.warehouse$ := wh_b.ref$;
    res.failed := false; res.msg := '{}'; CALL event_demo_profit_loss_report(ctx, pl_in, res, pl_out);
    ASSERT NOT res.failed AND pl_out.revenue$ = 0 AND NOT pl_out.has_revenue$
       AND pl_out.other_income$ = 60 AND pl_out.net_profit$ = 60,
       format('Audit surplus must appear as Other income ($60) and not sales: %s', to_jsonb(pl_out));

    -- 2E. Settlements & Dual-role counterparty independence (no netting) + overpayment rejection + unpost restores debt
    sale := NULL; sale.date$ := timestamp '2025-07-05 09:00';
    sale.warehouse$ := wh_b.ref$; sale.customer$ := cp_dual.ref$; sale.posted$ := true; sale.is_deleted$ := false;
    sl1 := NULL; sl1.sku$ := sku_r.ref$; sl1.quantity$ := 2; sl1.price$ := 50;
    sale.lines$ := ARRAY[sl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT NOT res.failed
       AND pg_temp.debt_bal(cp_dual.ref$, pay_kind) = 170
       AND pg_temp.debt_bal(cp_dual.ref$, rec_kind) = 100,
       'Dual-role counterparty Receivable ($100) and Payable ($170) must remain independent';

    -- Customer overpayment ($100.01) must fail
    pay := NULL; pay.date$ := timestamp '2025-07-06 09:00'; pay.operation$ := cust_pay;
    pay.counterparty$ := cp_dual.ref$; pay.amount$ := 100.01; pay.posted$ := true; pay.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, pay);
    ASSERT res.failed AND pg_temp.debt_bal(cp_dual.ref$, rec_kind) = 100, 'Overpayment must be rejected';

    -- Full customer payment ($100.00) clears Receivable without touching Payable ($170)
    pay := NULL; pay.date$ := timestamp '2025-07-06 09:00'; pay.operation$ := cust_pay;
    pay.counterparty$ := cp_dual.ref$; pay.amount$ := 100; pay.posted$ := true; pay.is_deleted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, pay);
    ASSERT NOT res.failed AND pg_temp.debt_bal(cp_dual.ref$, rec_kind) = 0 AND pg_temp.debt_bal(cp_dual.ref$, pay_kind) = 170,
       'Full customer payment must clear Receivable while leaving Payable intact';
    ASSERT (SELECT count(*) = 1 AND sum(amount$) = 100 FROM demo_ledger WHERE recorder$ = pay.ref$ AND active$),
       'Payment must produce a single journal entry';

    -- Unposting payment restores debt ($100.00)
    pay.posted$ := false; res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, pay);
    ASSERT NOT res.failed AND pg_temp.debt_bal(cp_dual.ref$, rec_kind) = 100, 'Unposting payment must restore debt';
    ASSERT NOT EXISTS (SELECT FROM demo_ledger WHERE recorder$ = pay.ref$), 'Unposted payment still in the journal';

    -- 2F. Revision (8 -> 6 kg), idempotency, cancellation, backdated history protection, closed period, same timestamp, atomicity
    rec := NULL; rec.date$ := timestamp '2025-08-01 09:00';
    rec.warehouse$ := wh_a.ref$; rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
    rl1 := NULL; rl1.sku$ := sku_f.ref$; rl1.quantity$ := 100; rl1.price$ := 10;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT NOT res.failed, format('Revision receipt failed: %s', res.msg);

    sale := NULL; sale.date$ := timestamp '2025-08-02 09:00';
    sale.warehouse$ := wh_a.ref$; sale.customer$ := cp_dual.ref$; sale.posted$ := true; sale.is_deleted$ := false;
    sl1 := NULL; sl1.sku$ := sku_f.ref$; sl1.quantity$ := 8; sl1.price$ := 20;
    sale.lines$ := ARRAY[sl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT NOT res.failed AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 92, 'Initial 8 kg sale failed';

    -- Backdated history protection: editing earlier receipt (Aug 1) after dependent sale (Aug 2) must be rejected naming blocking sale
    rl1 := NULL; rl1.sku$ := sku_f.ref$; rl1.quantity$ := 100; rl1.price$ := 12;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT res.failed AND array_to_string(res.msg, ' ') ILIKE ('%' || sale.code$ || '%'),
       format('Backdated edit must be rejected naming blocking doc %s; got: %s', sale.code$, res.msg);

    -- Edit sale from 8 kg -> 6 kg: expect 94 kg, $940 inventory, +$120 receivable, $60 COGS, $60 GP
    sl1 := NULL; sl1.sku$ := sku_f.ref$; sl1.quantity$ := 6; sl1.price$ := 20;
    sale.lines$ := ARRAY[sl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT NOT res.failed
       AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 94
       AND pg_temp.stock_cost(wh_a.ref$, sku_f.ref$) = 940
       AND (SELECT revenue$ = 120 AND cost$ = 60 AND (revenue$ - cost$) = 60 FROM demo_sales WHERE recorder$ = sale.ref$ AND active$)
       AND (SELECT amount$ = 120 FROM demo_settlement WHERE recorder$::uuid = sale.ref$::uuid AND active$),
       format('Sale revision 8->6 mismatch: %s', res.msg);

    -- Idempotency: repost unchanged sale does not double movements
    SELECT count(*) INTO cnt_before FROM demo_sales WHERE recorder$ = sale.ref$;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT NOT res.failed
       AND (SELECT count(*) FROM demo_sales WHERE recorder$ = sale.ref$) = cnt_before
       AND (SELECT count(*) = 2 AND sum(amount$) = 180 FROM demo_ledger WHERE recorder$ = sale.ref$ AND active$)
       AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 94,
       'Idempotent repost doubled movements';

    -- Atomicity on failed repost: changing sale to 200 kg (exceeds 100 kg stock) must fail and preserve 94 kg / $120 / $60
    sl1 := NULL; sl1.sku$ := sku_f.ref$; sl1.quantity$ := 200; sl1.price$ := 20;
    sale.lines$ := ARRAY[sl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT res.failed
       AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 94
       AND pg_temp.stock_cost(wh_a.ref$, sku_f.ref$) = 940
       AND (SELECT array_agg(amount$ ORDER BY rn$) = ARRAY[120,60]::demo_money[] FROM demo_ledger WHERE recorder$ = sale.ref$ AND active$)
       AND (SELECT revenue$ = 120 AND cost$ = 60 FROM demo_sales WHERE recorder$ = sale.ref$ AND active$),
       'Failed repost must rollback atomically and preserve prior state';

    -- Cancellation: unpost edited sale restores Step 1 state (100 kg / $1,000, zero sales/settlement for sale)
    SELECT * INTO STRICT sale FROM demo_sales_invoice WHERE ref$ = sale.ref$;
    sale.posted$ := false;
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT NOT res.failed
       AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 100
       AND pg_temp.stock_cost(wh_a.ref$, sku_f.ref$) = 1000
       AND NOT EXISTS (SELECT FROM demo_sales WHERE recorder$ = sale.ref$)
       AND NOT EXISTS (SELECT FROM demo_ledger WHERE recorder$ = sale.ref$)
       AND NOT EXISTS (SELECT FROM demo_settlement WHERE recorder$::uuid = sale.ref$::uuid),
       'Unposting sale must restore Step 1 state';

    -- Same-timestamp deterministic tie-breaking (two sales at identical timestamp)
    sale := NULL; sale.date$ := timestamp '2025-08-10 10:00:00';
    sale.warehouse$ := wh_a.ref$; sale.customer$ := cp_dual.ref$; sale.posted$ := true; sale.is_deleted$ := false;
    sl1 := NULL; sl1.sku$ := sku_f.ref$; sl1.quantity$ := 4; sl1.price$ := 20;
    sale.lines$ := ARRAY[sl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale);
    ASSERT NOT res.failed, 'Same-timestamp doc 1 failed';

    sale2 := NULL; sale2.date$ := timestamp '2025-08-10 10:00:00';
    sale2.warehouse$ := wh_a.ref$; sale2.customer$ := cp_dual.ref$; sale2.posted$ := true; sale2.is_deleted$ := false;
    sl1 := NULL; sl1.sku$ := sku_f.ref$; sl1.quantity$ := 6; sl1.price$ := 20;
    sale2.lines$ := ARRAY[sl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sale2);
    ASSERT NOT res.failed AND pg_temp.stock_qty(wh_a.ref$, sku_f.ref$) = 90 AND pg_temp.stock_cost(wh_a.ref$, sku_f.ref$) = 900,
       'Same-timestamp second document failed';

    -- Closed period protection: posting before an audit (North audit AU-NTH000001 is at 2025-01-09 09:00)
    rec := NULL; rec.date$ := timestamp '2025-01-08 12:00:00';
    rec.warehouse$ := north; rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
    rl1 := NULL; rl1.sku$ := oats; rl1.quantity$ := 1; rl1.price$ := 10;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT res.failed AND array_to_string(res.msg, ' ') ILIKE '%audit%',
       format('Posting before a posted audit must fail; got %s', res.msg);

    -- An inexpensive fractional item can have quantity left after the last cent is expensed.
    rec := NULL; rec.date$ := timestamp '2025-10-31 23:59:59.999';
    rec.warehouse$ := wh_a.ref$; rec.supplier$ := cp_dual.ref$; rec.posted$ := true; rec.is_deleted$ := false;
    rl1 := NULL; rl1.sku$ := sku_r.ref$; rl1.quantity$ := 1; rl1.price$ := 0.01;
    rec.lines$ := ARRAY[rl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
    ASSERT NOT res.failed, res.msg::text;
    view_request := jsonb_build_object(
        '1', '00000000-0000-0000-0000-00040dc7ffec', '2', '[[5],[7]]'::jsonb,
        '3', '{}'::jsonb, '4', '{}'::jsonb, '5', '{}'::jsonb,
        '14', '[true,true,true]'::jsonb,
        '8', jsonb_build_array('["as_of",{"kind":"boundary","value":{"1":"2025-10-31T23:59:59.999Z","3":true}}]'::jsonb,
            '["all_warehouses",[1,false]]'::jsonb, jsonb_build_array('warehouse',jsonb_build_array(0,wh_a.ref$)),
            '["all_skus",[1,false]]'::jsonb, jsonb_build_array('sku',jsonb_build_array(0,sku_r.ref$))));
    CALL a_call_www_view_query(ctx, res, view_request, view_answer);
    ASSERT NOT res.failed AND view_answer->'14' = '[1,[1,0.01]]'::jsonb,
        format('Closing millisecond must be included %s %s', res.msg, view_answer);
    wo := NULL; wo.date$ := timestamp '2025-11-01 00:00';
    wo.warehouse$ := wh_a.ref$; wo.posted$ := true; wo.is_deleted$ := false;
    wl1 := NULL; wl1.sku$ := sku_r.ref$; wl1.quantity$ := 0.600; wl1.expense_category$ := cat_int;
    wo.lines$ := ARRAY[wl1];
    CALL a_call_save_obj(ctx, res, wo);
    ASSERT NOT res.failed, res.msg::text;
    view_request := jsonb_set(view_request, '{8,0,1,value,1}', '"2025-11-01T00:00:00.000Z"');
    CALL a_call_www_view_query(ctx, res, view_request, view_answer);
    ASSERT NOT res.failed AND view_answer->'14' = '[1,[0.4,0]]'::jsonb AND jsonb_array_length(view_answer->'1') = 1
        AND (view_answer#>>'{1,0,2}')::numeric = 0.400 AND (view_answer#>>'{1,0,3}')::numeric = 0,
        format('Zero-valued stock must remain visible in the export %s %s', res.msg, view_answer);
    view_request := view_request || '{"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":20},"14":[false,true,true]}'::jsonb;
    CALL a_call_www_view_query(ctx, res, view_request, view_answer);
    ASSERT NOT res.failed, res.msg::text;
    ASSERT jsonb_array_length(view_answer->'1') = 1
        AND view_answer#>'{1,0,1}' = jsonb_build_array(wh_a.ref$,sku_r.ref$)
        AND view_answer->'14' = '[1,[0.4,0]]'::jsonb
        AND (view_answer#>>'{1,0,2}')::numeric = 0.400
        AND (view_answer#>>'{1,0,3}')::numeric = 0, view_answer::text;
    -- A transfer of the entire remainder creates only zero-valued cost movements at the destination.
    trf := NULL; trf.date$ := timestamp '2025-11-02 09:00';
    trf.warehouse$ := wh_a.ref$; trf.destination$ := south; trf.posted$ := true; trf.is_deleted$ := false;
    tl1 := NULL; tl1.sku$ := sku_r.ref$; tl1.quantity$ := 0.400;
    trf.lines$ := ARRAY[tl1];
    CALL a_call_save_obj(ctx, res, trf);
    ASSERT NOT res.failed, res.msg::text;
    ASSERT pg_temp.stock_qty(wh_a.ref$, sku_r.ref$) = 0, 'Final transfer must clear the origin';
    view_request := jsonb_set(view_request #- '{8,0}', '{8,1,1,1}', to_jsonb(south));
    CALL a_call_www_view_query(ctx, res, view_request, view_answer);
    ASSERT NOT res.failed, res.msg::text;
    ASSERT jsonb_array_length(view_answer->'1') = 1
        AND view_answer#>'{1,0,1}' = jsonb_build_array(south,sku_r.ref$)
        AND (view_answer#>>'{1,0,2}')::numeric = 0.400
        AND (view_answer#>>'{1,0,3}')::numeric = 0, view_answer::text;
END $scenarios$;

ROLLBACK TO SAVEPOINT before_scenarios;

-- =============================================================================
-- 3. ACCESS CONTROL & POSTGRESQL RLS (GUEST, RESTRICTED EMPLOYEE WITHOUT FINANCE, TWO-WAREHOUSE TRANSFER)
-- =============================================================================
SAVEPOINT before_rls;

DO $rls$
DECLARE
    admin_ctx a_ctx := pg_temp.admin_ctx();
    user_ctx a_ctx;
    res a_result;
    west uuid := pg_temp.predef('demo_warehouse', 'west$');
    east uuid := pg_temp.predef('demo_warehouse', 'east$');
    oats uuid := pg_temp.predef('demo_sku', 'oats$');
    clerk_id uuid := a_uuid_v7('0001');
    partner demo_counterparty;
    grant_row demo_stock_access;
    west_sale_ref uuid;
    trf demo_stock_transfer;
    tl1 demo_stock_transfer_line;
    val_in demo_doc_valuation_input;
    val_out demo_doc_valuation_result;
    pr_in demo_print_request;
    pr_out demo_print_batch;
    pl_in demo_profit_loss_input;
    pl_out demo_profit_loss_result;
    visible_cost integer;
    visible_sales integer;
    visible_settlement integer;
    visible_stock integer;
    visible_journal integer;
    visible_legs integer;
    hidden_valuation jsonb;
    hidden_request jsonb;
BEGIN
    -- Create a West warehouse operator with documents$=true but finance$=false
    INSERT INTO a_auth_user(id, email, name_from_vendor, version) VALUES (clerk_id, 'west-ops@example.test', 'West operator', 0);
    grant_row := NULL;
    grant_row.description$ := 'west-ops@example.test';
    grant_row.catalogs$ := false;
    grant_row.documents$ := true;
    grant_row.finance$ := false;
    grant_row.group$ := false;
    grant_row.members$ := '{}';
    grant_row.all_warehouses$ := false;
    grant_row.warehouses$ := ARRAY[west];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(admin_ctx, res, grant_row);
    ASSERT NOT res.failed, format('Create west-ops grant: %s', res.msg);

    -- Find private West sales invoice (portal/2)
    SELECT object_ref INTO STRICT west_sale_ref FROM demo_stock_pack_object WHERE source_key = 'portal/2';

    -- Switch to restricted West operator
    user_ctx.current_user_ref := clerk_id;
    user_ctx.real_user_ref := clerk_id;
    user_ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(user_ctx);

    -- Direct RLS queries as r1_runtime: West stock IS visible, West cost/sales/settlement MUST BE HIDDEN
    visible_stock := a_execute_rls_register_array_query(
        'SELECT count(*) FROM demo_sku_stock WHERE warehouse$ = $1::uuid', current_schema(), ARRAY[west::text])::integer;
    visible_cost := a_execute_rls_register_array_query(
        'SELECT count(*) FROM demo_sku_cost WHERE warehouse$ = $1::uuid', current_schema(), ARRAY[west::text])::integer;
    visible_sales := a_execute_rls_register_array_query(
        'SELECT count(*) FROM demo_sales WHERE warehouse$ = $1::uuid', current_schema(), ARRAY[west::text])::integer;
    visible_settlement := a_execute_rls_register_array_query(
        'SELECT count(*) FROM demo_settlement WHERE counterparty$ IN ((SELECT ref$ FROM demo_counterparty WHERE predefined_name$ = ''west_supplier$''), (SELECT ref$ FROM demo_counterparty WHERE predefined_name$ = ''west_customer$''))',
        current_schema(), ARRAY[]::text[])::integer;
    ASSERT visible_stock > 0 AND visible_cost = 0 AND visible_sales = 0 AND visible_settlement = 0,
       format('RLS violation for non-finance West clerk: stock=%s cost=%s sales=%s sett=%s',
              visible_stock, visible_cost, visible_sales, visible_settlement);

    -- A hidden cost is not a zero cost. The clerk cannot value even a visible stock row.
    res.failed := false; res.msg := '{}';
    hidden_request := jsonb_build_object(
        '1', '00000000-0000-0000-0000-00040dc7ffec', '2', '[[5],[7]]'::jsonb,
        '3', '{}'::jsonb, '4', '{}'::jsonb, '5', '{}'::jsonb,
        '6', '{"1":"00000000-0000-0000-0000-00000001fa6a","4":20}'::jsonb,
        '8', jsonb_build_array('["all_warehouses",[1,false]]'::jsonb, jsonb_build_array('warehouse',jsonb_build_array(0,west)),
            '["all_skus",[1,true]]'::jsonb, jsonb_build_array('sku',jsonb_build_array(0,oats))));
    CALL a_call_www_view_query(user_ctx, res, hidden_request, hidden_valuation);
    ASSERT NOT res.failed, res.msg::text;
    ASSERT hidden_valuation->'1' = '[]'::jsonb, hidden_valuation::text;

    CALL a_call_www_view_query(user_ctx, res, hidden_request || '{"14":[false,false,true]}'::jsonb, hidden_valuation);
    ASSERT NOT res.failed AND hidden_valuation->'1' = '[]'::jsonb AND hidden_valuation->'14' = '[0,[0]]'::jsonb, hidden_valuation::text;
    CALL a_call_www_view_query(user_ctx, res, (hidden_request - '6') || '{"14":[true,false,true]}'::jsonb, hidden_valuation);
    ASSERT NOT res.failed AND hidden_valuation->'1' = '[]'::jsonb AND hidden_valuation->'14' = '[0,[0]]'::jsonb, hidden_valuation::text;

    -- P&L report filtered to West returns 0 (no leakage)
    pl_in := NULL; pl_in.begin$ := timestamp '2025-01-01 00:00:00'; pl_in.end$ := timestamp '2025-12-31 23:59:59'; pl_in.warehouse$ := west;
    res.failed := false; res.msg := '{}'; CALL event_demo_profit_loss_report(user_ctx, pl_in, res, pl_out);
    ASSERT NOT res.failed AND pl_out.revenue$ = 0 AND pl_out.cogs$ = 0 AND pl_out.net_profit$ = 0,
       'P&L leaked private West data to non-finance clerk';

    -- Document valuation hides West sale cost/profit
    val_in.document$ := west_sale_ref; res.failed := false; res.msg := '{}';
    CALL event_demo_stock_document_valuation(user_ctx, val_in, res, val_out);
    ASSERT NOT res.failed AND NOT val_out.visible$ AND val_out.total_cost$ = 0 AND val_out.total_profit$ = 0,
       'Valuation leaked West cost/profit to non-finance clerk';

    -- Print hides West sale cost/profit
    pr_in.documents$ := ARRAY[west_sale_ref::demo_warehouse_document_ref]; res.failed := false; res.msg := '{}';
    CALL event_demo_stock_print(user_ctx, pr_in, res, pr_out);
    ASSERT NOT res.failed AND cardinality(pr_out.documents$) = 1
       AND NOT (pr_out.documents$[1]).show_finance$
       AND (pr_out.documents$[1]).total_cost$ = 0 AND (pr_out.documents$[1]).gross_profit$ = 0,
       'Print leaked West cost/profit to non-finance clerk';

    -- Reuse the same report and user after granting and revoking financial access.
    hidden_request := jsonb_build_object(
        '1', '00000000-0000-0000-0000-00060dcbffec', '2', '[[1],[2],[13],[12],[10]]'::jsonb,
        '3', '{}'::jsonb, '4', '{}'::jsonb, '5', '{}'::jsonb,
        '8', jsonb_build_array('["all_warehouses",[1,false]]'::jsonb,
            jsonb_build_array('warehouse',jsonb_build_array(0,west))),
        '14', '[true,false,false,false,true,true]'::jsonb);
    FOR step IN 1..3 LOOP
        IF step > 1 THEN
            CALL a_set_user_context(admin_ctx);
            grant_row.finance$ := step = 2;
            res := NULL; res.failed := false;
            CALL a_call_save_obj(admin_ctx, res, grant_row);
            ASSERT NOT res.failed, res.msg::text;
            CALL a_set_user_context(user_ctx);
        END IF;
        res := NULL; res.failed := false;
        CALL a_call_www_view(user_ctx, res, hidden_request, hidden_valuation);
        ASSERT NOT res.failed, res.msg::text;
        visible_journal := a_execute_rls_register_array_query(
            'SELECT count(*) FROM demo_ledger WHERE recorder$ = $1::uuid AND active$',
            current_schema(), ARRAY[west_sale_ref::text])::integer;
        visible_legs := a_execute_rls_register_array_query(
            'SELECT count(*) FROM demo_gl_lines WHERE ref$ = $1::uuid',
            current_schema(), ARRAY[west_sale_ref::text])::integer;
        IF step = 2 THEN
            ASSERT visible_journal > 0 AND visible_legs = 2 * visible_journal,
                'A West finance grant must expose both legs of each West sale entry';
            ASSERT (hidden_valuation#>>'{14,0}')::int > 0
                AND EXISTS (SELECT FROM jsonb_array_elements(hidden_valuation->'1') item
                    WHERE (item->>2)::uuid = west_sale_ref AND (item->>4)::numeric = round((item->>5)::numeric * 100 / (item->>6)::numeric, 2)),
                'Financial grant must expose the West invoice and its actual margin';
        ELSE
            ASSERT visible_journal = 0 AND visible_legs = 0,
                'The West journal and ledger must both be hidden without financial access';
            ASSERT hidden_valuation->'1' = '[]'::jsonb AND hidden_valuation->'14' = '[0,[0,0]]'::jsonb,
                'West invoice details and totals must be hidden without financial access';
        END IF;
    END LOOP;

    -- Transfer from West (writable) to East (NOT writable) must fail
    trf := NULL; trf.date$ := timestamp '2025-03-01 09:00';
    trf.warehouse$ := west; trf.destination$ := east; trf.posted$ := true; trf.is_deleted$ := false;
    tl1 := NULL; tl1.sku$ := oats; tl1.quantity$ := 1;
    trf.lines$ := ARRAY[tl1];
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(user_ctx, res, trf);
    ASSERT res.failed, 'Transfer to unauthorized destination warehouse must fail';

    -- A catalog grant for West permits private West edits, never global changes.
    CALL a_set_user_context(admin_ctx);
    grant_row.catalogs$ := true;
    grant_row.documents$ := false;
    res := NULL; res.failed := false;
    CALL a_call_save_obj(admin_ctx, res, grant_row);
    ASSERT NOT res.failed, res.msg::text;
    CALL a_set_user_context(user_ctx);
    SELECT * INTO STRICT partner FROM demo_counterparty WHERE predefined_name$ = 'west_supplier$';
    partner.description$ := 'West local supplier';
    CALL a_call_save_obj(user_ctx, res, partner);
    ASSERT NOT res.failed, res.msg::text;
    partner.scope_warehouse$ := east;
    CALL a_call_save_obj(user_ctx, res, partner);
    ASSERT res.failed, 'A restricted operator cannot move a supplier outside West';
    FOR attempt IN 1..3 LOOP
        SELECT * INTO STRICT partner FROM demo_counterparty WHERE predefined_name$ = 'meadow_foods$';
        IF attempt = 1 THEN partner.description$ := 'Public rename';
        ELSIF attempt = 2 THEN partner.is_deleted$ := true;
        ELSE partner.public$ := false; partner.scope_warehouse$ := west;
        END IF;
        res := NULL; res.failed := false;
        CALL a_call_save_obj(user_ctx, res, partner);
        ASSERT res.failed AND res.msg::text LIKE '%This counterparty or its public visibility cannot be changed%', res.msg::text;
    END LOOP;
    ASSERT EXISTS (SELECT FROM demo_counterparty WHERE predefined_name$ = 'meadow_foods$'
        AND public$ AND NOT is_deleted$ AND description$ = 'Meadow Foods');

    -- Guest cannot post anything
    user_ctx.current_user_ref := a_uuid_v7('0001');
    user_ctx.real_user_ref := user_ctx.current_user_ref;
    CALL a_set_user_context(user_ctx);
    res.failed := false; res.msg := '{}'; CALL a_call_save_obj(user_ctx, res, trf);
    ASSERT res.failed, 'Guest write must be rejected';
END $rls$;

ROLLBACK TO SAVEPOINT before_rls;
ROLLBACK;

-- A report reads through its usual capability and RLS checks. Its settings and
-- saved variants are separate operations, even though they use the same RPC.
BEGIN;
DO $report_access$
DECLARE
    ctx a_ctx;
    res a_result;
    actor record;
    op text;
    input jsonb;
    reply jsonb;
BEGIN
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.request_mode := 'www';
    ctx.proc := 'skd_report';
    ctx.is_debug := false;
    FOR actor IN SELECT * FROM (VALUES
        ('qa', '<undefined>'), ('prod', '<undefined>'),
        ('dev', 'warehouse.west@demo.typeser.com'), ('dev', 'warehouse.east@demo.typeser.com')
    ) AS actors(deployment, email) LOOP
        PERFORM set_config('typeser.environment', actor.deployment, true);
        SELECT id, email INTO STRICT ctx.current_user_ref, ctx.email FROM a_auth_user WHERE email = actor.email;
        ctx.real_user_ref := ctx.current_user_ref;
        CALL a_set_user_context(ctx);
        FOREACH op IN ARRAY ARRAY['settings_read','settings_list','variant_list','variant_read','execute',
                                  'details_read','drilldown','close_result','close_window','fields_expand'] LOOP
            input := jsonb_build_object('action', op, 'reportCode', 'demo_balance_sheet');
            res := ROW(false,ARRAY[]::text[],false)::a_result;
            CALL a_prepare_request_dispatch(ctx, res, input);
            CALL a_run_on_user_request_triggers(ctx, res);
            ASSERT NOT res.failed, format('Read refused for %s in %s: %s %s', actor.email, actor.deployment, op, res.msg);
            IF op = 'execute' THEN
                CALL a_call_skd_report(ctx, res, input, reply);
                ASSERT NOT res.failed AND (reply #>> '{meta,rowCount}')::int = 28,
                    format('Expected the public January journal for %s: %s %s', actor.email, res.msg, reply->'meta');
            END IF;
        END LOOP;
        FOREACH op IN ARRAY ARRAY['settings_save','settings_delete','settings_reset','variant_save','variant_delete','unknown',NULL] LOOP
            input := jsonb_build_object('action', op, 'reportCode', 'demo_balance_sheet');
            res := ROW(false,ARRAY[]::text[],false)::a_result;
            CALL a_prepare_request_dispatch(ctx, res, input);
            CALL a_run_on_user_request_triggers(ctx, res);
            ASSERT res.failed, format('Unexpected report write access for %s: %s', actor.email, op);
        END LOOP;
    END LOOP;
END $report_access$;
ROLLBACK;

-- =============================================================================
-- 4. PACK LOADER RESUMABILITY, ZERO NEGATIVE BALANCES, AND WALKTHROUGH ISOLATION
-- =============================================================================
BEGIN;
DO $pack_test$
DECLARE
    ctx a_ctx;
    req demo_stock_pack_input;
    reply demo_stock_pack_result;
    res a_result;
    north uuid := pg_temp.predef('demo_warehouse', 'north$');
    oats uuid := pg_temp.predef('demo_sku', 'oats$');
    wl_in demo_walkthrough_input;
    wl_out demo_walkthrough_result;
    bal_in demo_stock_balance_input;
    bal_out demo_stock_balance_result;
    oats_qty numeric;
    oats_min numeric;
    docs_before integer;
    docs_after integer;
    pays_before integer;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    req.pack$ := pg_temp.predef('demo_stock_pack_size', 'small$');
    req.restart_minimums$ := false;

    -- Simulate partial batches (interruption + resume) until small pack completes
    FOR i IN 1..60 LOOP
        res.failed := false; res.msg := '{}';
        CALL event_demo_stock_pack_load(ctx, req, res, reply);
        ASSERT NOT res.failed, format('Small pack batch %s failed: %s', i, res.msg);
        EXIT WHEN reply.small_kinds$ = 20 AND reply.counterparties$ >= 66 AND reply.documents$ >= 40 AND reply.minimum_documents$ >= 105;
    END LOOP;
    ASSERT reply.small_kinds$ = 20 AND reply.counterparties$ >= 66 AND reply.documents$ >= 40 AND reply.payments$ > 0 AND reply.minimum_documents$ >= 105,
       format('Small pack did not finish: %s', to_jsonb(reply));

    docs_before := (SELECT count(*) FROM demo_purchase_receipt)
                 + (SELECT count(*) FROM demo_sales_invoice)
                 + (SELECT count(*) FROM demo_stock_transfer)
                 + (SELECT count(*) FROM demo_stock_write_off)
                 + (SELECT count(*) FROM demo_warehouse_audit)
                 + (SELECT count(*) FROM demo_minimum_stock);
    pays_before := (SELECT count(*) FROM demo_payment);

    -- Repeat call must be completely idempotent (zero duplicate docs or payments)
    res.failed := false; res.msg := '{}';
    CALL event_demo_stock_pack_load(ctx, req, res, reply);
    docs_after := (SELECT count(*) FROM demo_purchase_receipt)
                + (SELECT count(*) FROM demo_sales_invoice)
                + (SELECT count(*) FROM demo_stock_transfer)
                + (SELECT count(*) FROM demo_stock_write_off)
                + (SELECT count(*) FROM demo_warehouse_audit)
                + (SELECT count(*) FROM demo_minimum_stock);
    ASSERT NOT res.failed
       AND docs_after = docs_before
       AND (SELECT count(*) FROM demo_payment) = pays_before,
       'Repeat small pack load created duplicate documents or payments';

    -- Zero negative stock, cost, or settlement balances anywhere
    ASSERT NOT EXISTS (SELECT FROM demo_sku_stock$balance WHERE quantity$ < 0), 'Negative stock balance after pack load';
    ASSERT NOT EXISTS (SELECT FROM demo_sku_cost$balance WHERE cost$ < 0), 'Negative cost balance after pack load';
    ASSERT NOT EXISTS (SELECT FROM demo_settlement$balance WHERE amount$ < 0), 'Negative settlement balance after pack load';

    -- January 2025 control scenario and North Rolled oats 71 kg / min 80 kg remain completely untouched
    wl_in.anchor$ := 'jan-2025';
    res.failed := false; res.msg := '{}';
    CALL event_demo_walkthrough_links(ctx, wl_in, res, wl_out);
    ASSERT NOT res.failed
       AND wl_out.inventory_value$ = 1550 AND wl_out.receivable$ = 100 AND wl_out.payable$ = 760
       AND wl_out.gross_profit$ = 136 AND wl_out.net_profit$ = 90,
       format('Pack load altered January 2025 control totals: %s', to_jsonb(wl_out));

    bal_in := NULL; bal_in.warehouse$ := north;
    res.failed := false; res.msg := '{}';
    CALL event_demo_stock_balance(ctx, bal_in, res, bal_out);
    SELECT quantity$, minimum$ INTO STRICT oats_qty, oats_min FROM unnest(bal_out.rows$) WHERE sku$ = oats AND NOT folder_row$;
    ASSERT oats_qty = 71 AND oats_min = 80, format('Pack load altered North Rolled oats: %s / %s', oats_qty, oats_min);
END $pack_test$;
ROLLBACK;

\echo PASS warehouse commerce (7 separate document classes, owner deposit and 9 control ops, journal, trial balance, P&L, mixed units, rounding 6.1, audit 4 cases, dual-role CP, revision/cancellation, RLS, pack resumability)
