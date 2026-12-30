--<<MD
-- Trigger type: on_configuration_saved
-- Trigger OnConfigurationSaved: initialize
--MD>>

DO $initialize_skd_test$
DECLARE
    v_admin uuid;
    v_user_b uuid;
    v_user_denied uuid;
    -- Suffixes match metadata hex codes: 105=0069, 106=006a, 107=006b, 108=006c, 132=0084
    v_wh_root uuid := '10000000-0000-0000-0000-000000000069';
    v_wh_empty uuid := '00000000-0000-0000-0000-000000000069';
    v_wh_a uuid := '10000000-0000-0000-0000-000000010069';
    v_wh_b uuid := '10000000-0000-0000-0000-000000020069';
    v_wh_z uuid := '10000000-0000-0000-0000-000000030069';
    v_wh_north uuid := '10000000-0000-0000-0000-000000040069';
    v_wh_south uuid := '10000000-0000-0000-0000-000000050069';
    v_wh_west uuid := '10000000-0000-0000-0000-000000060069';
    v_prod_x uuid := '20000000-0000-0000-0000-00000001006a';
    v_prod_y uuid := '20000000-0000-0000-0000-00000002006a';
    v_prod_sku uuid := '20000000-0000-0000-0000-00000003006a';
    v_rec_1 uuid := '30000000-0000-0000-0000-00000001006c';
    v_rec_2 uuid := '30000000-0000-0000-0000-00000002006c';
    v_rec_3 uuid := '30000000-0000-0000-0000-00000003006c';
    v_rec_4 uuid := '30000000-0000-0000-0000-00000004006c';
    v_rec_5 uuid := '30000000-0000-0000-0000-00000005006c';
    v_rec_6 uuid := '30000000-0000-0000-0000-00000006006c';
    v_rec_7 uuid := '30000000-0000-0000-0000-00000007006c';
    v_stock_reg_id text;
BEGIN
    IF a_configuration_is_published() THEN
        RETURN;
    END IF;

    -- Ensure deterministic auth users for RLS and permission checks
    SELECT id::uuid INTO STRICT v_admin FROM a_auth_user WHERE email = '1@localhost' AND dba IS TRUE;
    INSERT INTO app_user (ref$, description$, version$) VALUES (v_admin::app_user$_ref, '1@localhost', 0) ON CONFLICT (ref$) DO NOTHING;

    INSERT INTO a_auth_user (id, email, name_from_vendor, dba, corp, dev, version)
    VALUES ('00000000-0000-0000-0002-000000000001', 'user_b@localhost', 'Warehouse B User', false, true, false, 0)
    ON CONFLICT (email) DO NOTHING;
    SELECT id::uuid INTO STRICT v_user_b FROM a_auth_user WHERE email = 'user_b@localhost';
    INSERT INTO app_user (ref$, description$, version$) VALUES (v_user_b::app_user$_ref, 'user_b@localhost', 0) ON CONFLICT (ref$) DO NOTHING;

    INSERT INTO a_auth_user (id, email, name_from_vendor, dba, corp, dev, version)
    VALUES ('00000000-0000-0000-0003-000000000001', 'user_denied@localhost', 'Denied Report User', false, true, false, 0)
    ON CONFLICT (email) DO NOTHING;
    SELECT id::uuid INTO STRICT v_user_denied FROM a_auth_user WHERE email = 'user_denied@localhost';
    INSERT INTO app_user (ref$, description$, version$) VALUES (v_user_denied::app_user$_ref, 'user_denied@localhost', 0) ON CONFLICT (ref$) DO NOTHING;

    -- Reproducible hierarchical warehouses (A & B -> parent Central Region)
    INSERT INTO skd_warehouse (ref$, description$, code$, parent$, version$) VALUES
        ((v_wh_root::text)::skd_warehouse$_ref, 'Central Region', 'ROOT', (v_wh_empty::text)::skd_warehouse$_ref, 0),
        ((v_wh_a::text)::skd_warehouse$_ref, 'A', 'A', (v_wh_root::text)::skd_warehouse$_ref, 0),
        ((v_wh_b::text)::skd_warehouse$_ref, 'B', 'B', (v_wh_root::text)::skd_warehouse$_ref, 0),
        ((v_wh_z::text)::skd_warehouse$_ref, 'Z', 'Z', (v_wh_empty::text)::skd_warehouse$_ref, 0),
        ((v_wh_north::text)::skd_warehouse$_ref, 'North warehouse', 'NORTH', (v_wh_empty::text)::skd_warehouse$_ref, 0),
        ((v_wh_south::text)::skd_warehouse$_ref, 'South warehouse', 'SOUTH', (v_wh_empty::text)::skd_warehouse$_ref, 0),
        ((v_wh_west::text)::skd_warehouse$_ref, 'West cold storage', 'WEST', (v_wh_empty::text)::skd_warehouse$_ref, 0)
    ON CONFLICT (ref$) DO NOTHING;

    -- Wave 2: Reference entries (wh_a hidden from user_b by RLS; wh_b visible; empty ref preserved by LEFT JOIN!)
    INSERT INTO skd_ref_entry (ref$, code$, date$, warehouse_ref$, subject_union$, amount$, version$) VALUES
        ('50000000-0000-0000-0000-000000010084'::skd_ref_entry$_ref, 'RE-1', '2026-02-01', (v_wh_a::text)::skd_warehouse$_ref, (v_wh_a::text)::skd_any_ref_union, 100, 0),
        ('50000000-0000-0000-0000-000000020084'::skd_ref_entry$_ref, 'RE-2', '2026-02-02', (v_wh_b::text)::skd_warehouse$_ref, (v_prod_x::text)::skd_any_ref_union, 50, 0),
        ('50000000-0000-0000-0000-000000030084'::skd_ref_entry$_ref, 'RE-3', '2026-02-03', (v_wh_empty::text)::skd_warehouse$_ref, NULL, 25, 0)
    ON CONFLICT (ref$) DO NOTHING;

    -- Products
    INSERT INTO skd_product (ref$, description$, code$, version$) VALUES
        ((v_prod_x::text)::skd_product$_ref, 'X', 'X', 0),
        ((v_prod_y::text)::skd_product$_ref, 'Y', 'Y', 0),
        ((v_prod_sku::text)::skd_product$_ref, 'Control SKU', 'SKU-1', 0)
    ON CONFLICT (ref$) DO NOTHING;

    -- 5 canonical SKDR operations (Feb–Mar 2026)
    INSERT INTO skd_operation (ref$, code$, date$, op_no$, warehouse$, product$, quantity$, amount$, version$) VALUES
        ('40000000-0000-0000-0000-00000001006b'::skd_operation$_ref, 'OP-1', '2026-02-01', 1, 'A', 'X', 2, 20, 0),
        ('40000000-0000-0000-0000-00000002006b'::skd_operation$_ref, 'OP-2', '2026-02-02', 2, 'A', 'X', 1, 15, 0),
        ('40000000-0000-0000-0000-00000003006b'::skd_operation$_ref, 'OP-3', '2026-02-02', 3, 'A', 'Y', 3, 30, 0),
        ('40000000-0000-0000-0000-00000004006b'::skd_operation$_ref, 'OP-4', '2026-02-03', 4, 'B', 'X', 4, 40, 0),
        ('40000000-0000-0000-0000-00000005006b'::skd_operation$_ref, 'OP-5', '2026-03-01', 5, 'A', 'X', 5, 50, 0)
    ON CONFLICT (ref$) DO NOTHING;

    -- Real accumulation register: 7 canonical movements (R19–R48)
    INSERT INTO skd_stock_move (ref$, code$, date$, version$) VALUES
        (v_rec_1::skd_stock_move$_ref, 'MV-1', '2025-01-06 09:00:00', 0),
        (v_rec_2::skd_stock_move$_ref, 'MV-2', '2025-01-07 09:00:00', 0),
        (v_rec_3::skd_stock_move$_ref, 'MV-3', '2025-01-08 09:00:00', 0),
        (v_rec_4::skd_stock_move$_ref, 'MV-4', '2025-01-08 09:00:00', 0),
        (v_rec_5::skd_stock_move$_ref, 'MV-5', '2025-01-09 09:00:00', 0),
        (v_rec_6::skd_stock_move$_ref, 'MV-6', '2025-05-17 11:45:00', 0),
        (v_rec_7::skd_stock_move$_ref, 'MV-7', '2025-05-17 12:45:00', 0)
    ON CONFLICT (ref$) DO NOTHING;

    DELETE FROM skd_stock_reg WHERE recorder$ IN (v_rec_1, v_rec_2, v_rec_3, v_rec_4, v_rec_5, v_rec_6, v_rec_7);
    INSERT INTO skd_stock_reg (recorder$, rn$, period$, active$, is_debit$, warehouse$, product$, quantity$) VALUES
        (v_rec_1, 1, '2025-01-06 09:00:00', true, true,  'North warehouse', 'Control SKU', 100),
        (v_rec_2, 1, '2025-01-07 09:00:00', true, false, 'North warehouse', 'Control SKU', 8),
        (v_rec_3, 1, '2025-01-08 09:00:00', true, false, 'North warehouse', 'Control SKU', 20),
        (v_rec_4, 1, '2025-01-08 09:00:00', true, true,  'South warehouse', 'Control SKU', 20),
        (v_rec_5, 1, '2025-01-09 09:00:00', true, false, 'North warehouse', 'Control SKU', 1),
        (v_rec_6, 1, '2025-05-17 11:45:00', true, true,  'West cold storage', 'Control SKU', 24),
        (v_rec_7, 1, '2025-05-17 12:45:00', true, false, 'West cold storage', 'Control SKU', 6);

    SELECT id INTO v_stock_reg_id FROM a_type_map WHERE type_name = 'skd_stock_reg';
    IF v_stock_reg_id IS NOT NULL THEN
        CALL a_call_rebuild_register_auxiliary(v_stock_reg_id, NULL);
    END IF;
END;
$initialize_skd_test$;

-- Also seed an existing stand that already has the stock fixture.
DO $initialize_skd_ledger$
DECLARE
    goods skd_accounts$_ref;
    supplier skd_accounts$_ref;
    ledger_id text;
BEGIN
    IF EXISTS (SELECT FROM skd_ledger) THEN RETURN; END IF;

    SELECT ref$ INTO STRICT goods FROM skd_accounts WHERE code$ = '41';
    SELECT ref$ INTO STRICT supplier FROM skd_accounts WHERE code$ = '60';
    INSERT INTO skd_ledger (recorder$, rn$, period$, active$, account_dr$, account_cr$, amount$)
    SELECT m.ref$, e.line_no, e.posted_at, true,
           CASE WHEN e.receipt THEN goods ELSE supplier END,
           CASE WHEN e.receipt THEN supplier ELSE goods END, e.amount
    FROM (VALUES
        ('MV-1', 1, timestamp '2025-01-06 09:00', true,  480),
        ('MV-2', 1, timestamp '2025-01-07 09:00', true,  300),
        ('MV-2', 2, timestamp '2025-01-07 14:00', false,  60),
        ('MV-5', 1, timestamp '2025-01-09 09:00', true,   25)
    ) e(code, line_no, posted_at, receipt, amount)
    JOIN skd_stock_move m ON m.code$ = e.code;

    SELECT id INTO STRICT ledger_id FROM a_type_map WHERE type_name = 'skd_ledger' AND t_typ = 't';
    CALL a_accounting_refresh_periods(ledger_id, NULL, NULL, 'metadata');
END;
$initialize_skd_ledger$;
