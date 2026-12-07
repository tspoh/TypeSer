-- Regression tests for B1P1-02: a_register_virtual_join_plan composite key joins,
-- NOT NULL vs nullable equality, leading key order, slice_last/slice_first, and RLS.
-- Run on dev_p1 (or any published p1 schema containing bt_compare_stock & register_lab_price_second).
\set ON_ERROR_STOP on
BEGIN;
\if :{?test_schema}
SET LOCAL search_path=:"test_schema",pg_temp;
\else
SET LOCAL search_path=dev_p1,pg_temp;
\endif
SET LOCAL plpgsql.check_asserts=on;

DO $test$
DECLARE
    v_user uuid;
    v_stock_id text;
    v_stock_bal_id text;
    v_price_id text;
    v_price_day_id text;
    v_price_month_id text;
    v_nth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000209f8'::uuid;
    v_sth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000309f8'::uuid;
    v_east "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000509f8'::uuid;
    v_wh_filter jsonb;
    v_east_filter jsonb;
    v_sql text;
    v_bindings jsonb;
    v_exec_sql text;
    v_ref_sql text;
    v_plan jsonb;
    v_diff bigint;
    v_cnt bigint;
    v_null_cnt bigint;
    v_prod1 text := 'PROD-A';
    v_prod2 text := 'PROD-B';
    v_rec uuid;
    v_kind1 text := 'retail';
    v_pos_wh int;
    v_pos_sku int;
    v_pk_name text;
    v_prod_field_id text;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    SELECT id INTO STRICT v_stock_id FROM a_type_map WHERE type_name = 'bt_compare_stock' AND t_typ = 't';
    v_stock_bal_id := '5' || right(v_stock_id, 4);
    SELECT id INTO STRICT v_price_id FROM a_type_map WHERE type_name = 'register_lab_price_second' AND t_typ = 't';
    SELECT id INTO STRICT v_price_day_id FROM a_type_map WHERE type_name = 'register_lab_price_day' AND t_typ = 't';
    SELECT id INTO STRICT v_price_month_id FROM a_type_map WHERE type_name = 'register_lab_price_month' AND t_typ = 't';

    v_wh_filter := jsonb_build_object('1', jsonb_build_object('members', jsonb_build_array(v_nth::text, v_sth::text), 'negated', false));
    v_east_filter := jsonb_build_object('1', v_east::text);

    PERFORM set_config('r1.current_user_ref', v_user::text, true);
    PERFORM set_config('r1.real_user_ref', v_user::text, true);
    PERFORM set_config('r1.site_ref', a_runtime_site_ref(1::smallint)::text, true);

    -- 1. NOT NULL composite key on bt_compare_stock: Balance LEFT/INNER JOIN Balance
    --    Verify plain '=', no IS NOT DISTINCT FROM, no CREATE TEMP TABLE, and leading key order preserved
    --    even when caller passes swapped right fields ['sku$', 'warehouse$'].
    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-06-30T23:59:59.000Z'), 'filter', v_wh_filter),
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-03-31T23:59:59.000Z'), 'filter', v_wh_filter),
        'left',
        ARRAY['sku$', 'warehouse$'],
        ARRAY['sku$', 'warehouse$']
    );
    ASSERT v_sql NOT ILIKE '%IS NOT DISTINCT FROM%', 'NOT NULL composite join must not emit IS NOT DISTINCT FROM: ' || v_sql;
    ASSERT v_sql NOT ILIKE '%CREATE TEMP TABLE%', 'Join plan must not create temp tables: ' || v_sql;
    v_pos_wh := position('(left_source.record_value)."warehouse$" = (right_source.record_value)."warehouse$"' IN v_sql);
    v_pos_sku := position('(left_source.record_value)."sku$" = (right_source.record_value)."sku$"' IN v_sql);
    ASSERT v_pos_wh > 0 AND v_pos_sku > 0 AND v_pos_wh < v_pos_sku,
        format('Leading right dimension order (warehouse$ before sku$) not preserved: %s', v_sql);

    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXPLAIN (FORMAT JSON) ' || v_exec_sql INTO v_plan;
    ASSERT (v_plan #>> '{0,Plan,Node Type}') IN ('Hash Join', 'Merge Join')
       AND v_plan::text NOT LIKE '%"Join Filter"%',
        'Composite NOT NULL LEFT JOIN degraded from Hash/Merge Join: ' || v_plan::text;

    v_ref_sql := replace(replace(v_exec_sql,
        '(left_source.record_value)."warehouse$" = (right_source.record_value)."warehouse$"',
        '(left_source.record_value)."warehouse$" IS NOT DISTINCT FROM (right_source.record_value)."warehouse$"'),
        '(left_source.record_value)."sku$" = (right_source.record_value)."sku$"',
        '(left_source.record_value)."sku$" IS NOT DISTINCT FROM (right_source.record_value)."sku$"');
    EXECUTE format(
        'WITH a AS (%s), b AS (%s) SELECT (SELECT count(*) FROM (TABLE a EXCEPT ALL TABLE b) x) + (SELECT count(*) FROM (TABLE b EXCEPT ALL TABLE a) y)',
        v_exec_sql, v_ref_sql) INTO v_diff;
    ASSERT v_diff = 0, format('NOT NULL LEFT JOIN parity diff=%s', v_diff);
    RESET ROLE;

    -- Same for INNER JOIN
    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-06-30T23:59:59.000Z'), 'filter', v_wh_filter),
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-03-31T23:59:59.000Z'), 'filter', v_wh_filter),
        'inner',
        ARRAY['warehouse$', 'sku$'],
        ARRAY['warehouse$', 'sku$']
    );
    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXPLAIN (FORMAT JSON) ' || v_exec_sql INTO v_plan;
    ASSERT (v_plan #>> '{0,Plan,Node Type}') IN ('Hash Join', 'Merge Join')
       AND v_plan::text NOT LIKE '%"Join Filter"%',
        'Composite NOT NULL INNER JOIN degraded from Hash/Merge Join: ' || v_plan::text;
    RESET ROLE;

    -- 2. Selective left (EAST) LEFT JOIN current totals (bt_compare_stock$balance, empty right filter):
    --    verify the RIGHT (Inner) subtree itself uses an index on bt_compare_stock$balance and reads <= 5 rows (not 17548).
    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-06-30T23:59:59.000Z'), 'filter', v_east_filter),
        v_stock_bal_id, 'balance',
        '{}'::jsonb,
        'left',
        ARRAY['warehouse$', 'sku$'],
        ARRAY['warehouse$', 'sku$']
    );
    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_exec_sql INTO v_plan;
    ASSERT v_plan::text NOT LIKE '%"Join Filter"%',
        'Selective EAST LEFT totals must not use Join Filter: ' || v_plan::text;
    DECLARE
        v_right_subtree jsonb;
        v_right_has_index boolean;
        v_right_has_seq boolean;
        v_right_bal_rows numeric;
        v_east_rows bigint;
        v_east_right_matches bigint;
        v_east_raw_rows bigint;
        v_east_diff bigint;
    BEGIN
        SELECT n INTO STRICT v_right_subtree
          FROM jsonb_path_query(v_plan, 'strict $[0].Plan.Plans[*] ? (@."Parent Relationship" == "Inner")') nodes(n)
         LIMIT 1;
        SELECT coalesce(bool_or((n->>'Node Type') IN ('Index Scan', 'Index Only Scan', 'Bitmap Index Scan')), false),
               coalesce(bool_or((n->>'Node Type') = 'Seq Scan' AND (n->>'Relation Name') = 'bt_compare_stock$balance'), false),
               coalesce(sum(CASE WHEN (n->>'Relation Name') = 'bt_compare_stock$balance' AND (n->>'Node Type') IN ('Seq Scan', 'Index Scan', 'Index Only Scan', 'Bitmap Heap Scan')
                                 THEN (n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric ELSE 0 END), 0)
          INTO v_right_has_index, v_right_has_seq, v_right_bal_rows
          FROM jsonb_path_query(v_right_subtree, 'strict $.**') nodes(n);
        ASSERT v_right_has_index AND NOT v_right_has_seq AND v_right_bal_rows <= 5,
            format('Right subtree of selective EAST LEFT totals scanned too many totals (idx=%s seq=%s rows=%s): %s',
                v_right_has_index, v_right_has_seq, v_right_bal_rows, v_right_subtree::text);
        -- W2R-23: tie output cardinality & right matches directly to independent movement aggregation!
        EXECUTE format(
            $q$
            WITH got AS (
                SELECT (left_value).warehouse$ AS l_wh, (left_value).sku$ AS l_sku, (left_value).quantity$ AS l_qty,
                       (right_value).warehouse$ AS r_wh, (right_value).sku$ AS r_sku, (right_value).quantity$ AS r_qty
                  FROM (%s) j
            ),
            raw_left AS (
                SELECT warehouse$, sku$,
                       sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                  FROM bt_compare_stock
                 WHERE active$ AND period$ < timestamp '2025-06-30 23:59:59' AND warehouse$ = %L
                 GROUP BY warehouse$, sku$
                HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
            ),
            raw_right AS (
                SELECT warehouse$, sku$,
                       sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                  FROM bt_compare_stock
                 WHERE active$
                 GROUP BY warehouse$, sku$
                HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
            ),
            exp AS (
                SELECT l.warehouse$ AS l_wh, l.sku$ AS l_sku, l.quantity$ AS l_qty,
                       r.warehouse$ AS r_wh, r.sku$ AS r_sku, r.quantity$ AS r_qty
                  FROM raw_left l LEFT JOIN raw_right r ON l.warehouse$ = r.warehouse$ AND l.sku$ = r.sku$
            )
            SELECT (SELECT count(*) FROM got),
                   (SELECT count(*) FROM got WHERE r_wh IS NOT NULL),
                   (SELECT count(*) FROM exp),
                   (SELECT count(*) FROM (TABLE got EXCEPT ALL TABLE exp) a)
                 + (SELECT count(*) FROM (TABLE exp EXCEPT ALL TABLE got) b)
            $q$,
            v_exec_sql, v_east
        ) INTO v_east_rows, v_east_right_matches, v_east_raw_rows, v_east_diff;
        ASSERT v_east_diff = 0 AND v_east_rows = v_east_raw_rows AND v_east_rows = 1
           AND v_east_right_matches = 1 AND v_right_bal_rows = 1,
            format('W2R-23 EAST LEFT totals parity/cardinality mismatch: rows=%s raw=%s matches=%s right_bal_rows=%s diff=%s',
                v_east_rows, v_east_raw_rows, v_east_right_matches, v_right_bal_rows, v_east_diff);
    END;
    RESET ROLE;

    -- 3. Nullable composite key (make sku$ nullable in rolled-back TX):
    --    verify ARRAY[...] = ARRAY[...] on nullable column, plain '=' on NOT NULL column,
    --    NULL = NULL match, partial-NULL unmatched row, EXCEPT ALL parity (LEFT & INNER), non-Nested-Loop plan.
    SELECT conname INTO STRICT v_pk_name FROM pg_constraint
    WHERE conrelid = 'bt_compare_stock$balance'::regclass AND contype = 'p';
    EXECUTE format('ALTER TABLE "bt_compare_stock$balance" DROP CONSTRAINT %I', v_pk_name);
    ALTER TABLE "bt_compare_stock$balance" ALTER COLUMN sku$ DROP NOT NULL;
    ALTER TABLE bt_compare_stock ALTER COLUMN sku$ DROP NOT NULL;

    -- Insert consistent movements + $balance rows:
    -- (v_east, NULL): +55 on 2025-03-15, +22 on 2025-05-15 -> historical (2025-04-01) = 55, current = 77.
    -- (v_nth, NULL):  +12 on 2025-03-15, -12 on 2025-05-15 -> historical (2025-04-01) = 12, current = 0 (absent from $balance).
    INSERT INTO bt_compare_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, sku$, quantity$)
    SELECT '2025-03-15 12:00:00', recorder$, 9001, true, true, v_east, NULL, 55 FROM bt_compare_stock LIMIT 1;
    INSERT INTO bt_compare_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, sku$, quantity$)
    SELECT '2025-05-15 12:00:00', recorder$, 9003, true, true, v_east, NULL, 22 FROM bt_compare_stock LIMIT 1;
    INSERT INTO bt_compare_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, sku$, quantity$)
    SELECT '2025-03-15 12:00:00', recorder$, 9002, true, true, v_nth, NULL, 12 FROM bt_compare_stock LIMIT 1;
    INSERT INTO bt_compare_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, sku$, quantity$)
    SELECT '2025-05-15 12:00:00', recorder$, 9004, true, false, v_nth, NULL, 12 FROM bt_compare_stock LIMIT 1;
    INSERT INTO "bt_compare_stock$balance"(period$, warehouse$, sku$, quantity$) VALUES
        ('3999-11-01 00:00:00', v_east, NULL, 77);

    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-04-01T00:00:00.000Z'),
            'filter', jsonb_build_object('1', jsonb_build_object('members', jsonb_build_array(v_east::text, v_nth::text), 'negated', false))),
        v_stock_bal_id, 'balance',
        jsonb_build_object('filter', jsonb_build_object('1', jsonb_build_object('members', jsonb_build_array(v_east::text, v_nth::text), 'negated', false))),
        'left',
        ARRAY['warehouse$', 'sku$'],
        ARRAY['warehouse$', 'sku$']
    );
    ASSERT v_sql LIKE '%(left_source.record_value)."warehouse$" = (right_source.record_value)."warehouse$"%',
        'NOT NULL warehouse$ must stay plain = when sku$ is nullable: ' || v_sql;
    ASSERT v_sql LIKE '%ARRAY[(left_source.record_value)."sku$"] = ARRAY[(right_source.record_value)."sku$"]%',
        'Nullable sku$ must use ARRAY[...] = ARRAY[...]: ' || v_sql;
    ASSERT v_sql NOT ILIKE '%IS NOT DISTINCT FROM%',
        'Nullable join must not fall back to IS NOT DISTINCT FROM: ' || v_sql;

    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXPLAIN (FORMAT JSON) ' || v_exec_sql INTO v_plan;
    ASSERT (v_plan #>> '{0,Plan,Node Type}') IN ('Hash Join', 'Merge Join')
       AND v_plan::text NOT LIKE '%"Join Filter"%',
        'Nullable composite LEFT JOIN degraded from Hash/Merge Join: ' || v_plan::text;

    v_ref_sql := replace(v_exec_sql,
        'ARRAY[(left_source.record_value)."sku$"] = ARRAY[(right_source.record_value)."sku$"]',
        '(left_source.record_value)."sku$" IS NOT DISTINCT FROM (right_source.record_value)."sku$"');
    EXECUTE format(
        'WITH a AS (%s), b AS (%s) SELECT (SELECT count(*) FROM (TABLE a EXCEPT ALL TABLE b) x) + (SELECT count(*) FROM (TABLE b EXCEPT ALL TABLE a) y)',
        v_exec_sql, v_ref_sql) INTO v_diff;
    ASSERT v_diff = 0, format('Nullable LEFT JOIN parity diff=%s', v_diff);

    -- Verify partial-NULL match (EAST, NULL) -> right quantity=77, and missing right (NTH, NULL) -> right IS NULL
    EXECUTE format(
        'SELECT count(*) FILTER (WHERE (left_value).warehouse$ = %L AND (left_value).sku$ IS NULL AND (right_value).quantity$ = 77),
                count(*) FILTER (WHERE (left_value).warehouse$ = %L AND (left_value).sku$ IS NULL AND right_value IS NULL)
         FROM (%s) q',
        v_east, v_nth, v_exec_sql) INTO v_cnt, v_null_cnt;
    ASSERT v_cnt = 1 AND v_null_cnt = 1, format('Nullable LEFT JOIN partial-NULL check failed: matched=%s unmatched=%s', v_cnt, v_null_cnt);
    RESET ROLE;

    -- Same nullable check for INNER JOIN: (EAST, NULL) matches, (NTH, NULL) excluded
    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-04-01T00:00:00.000Z'),
            'filter', jsonb_build_object('1', jsonb_build_object('members', jsonb_build_array(v_east::text, v_nth::text), 'negated', false))),
        v_stock_bal_id, 'balance',
        jsonb_build_object('filter', jsonb_build_object('1', jsonb_build_object('members', jsonb_build_array(v_east::text, v_nth::text), 'negated', false))),
        'inner',
        ARRAY['warehouse$', 'sku$'],
        ARRAY['warehouse$', 'sku$']
    );
    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_ref_sql := replace(v_exec_sql,
        'ARRAY[(left_source.record_value)."sku$"] = ARRAY[(right_source.record_value)."sku$"]',
        '(left_source.record_value)."sku$" IS NOT DISTINCT FROM (right_source.record_value)."sku$"');
    EXECUTE format(
        'WITH a AS (%s), b AS (%s) SELECT (SELECT count(*) FROM (TABLE a EXCEPT ALL TABLE b) x) + (SELECT count(*) FROM (TABLE b EXCEPT ALL TABLE a) y)',
        v_exec_sql, v_ref_sql) INTO v_diff;
    ASSERT v_diff = 0, format('Nullable INNER JOIN parity diff=%s', v_diff);
    EXECUTE format(
        'SELECT count(*) FILTER (WHERE (left_value).warehouse$ = %L AND (left_value).sku$ IS NULL AND (right_value).quantity$ = 77),
                count(*) FILTER (WHERE (left_value).warehouse$ = %L AND (left_value).sku$ IS NULL)
         FROM (%s) q',
        v_east, v_nth, v_exec_sql) INTO v_cnt, v_null_cnt;
    ASSERT v_cnt = 1 AND v_null_cnt = 0, format('Nullable INNER JOIN partial-NULL check failed: matched=%s unmatched=%s', v_cnt, v_null_cnt);
    RESET ROLE;

    -- 4. slice_last and slice_first on right side (periodic info register register_lab_price_second, composite key product$, price_kind$)
    SELECT ('00000000-0000-4000-8000-00000001' || right(id, 4))::uuid
    INTO STRICT v_rec
    FROM a_type_map WHERE type_name = 'app_document_order' AND t_typ = 't';

    ALTER TABLE register_lab_price_second ALTER COLUMN price_kind$ DROP NOT NULL;
    DELETE FROM register_lab_price_second;
    INSERT INTO register_lab_price_second(rn$, period$, recorder$, active$, source$, product$, price_kind$, price$) VALUES
        (1, '2025-01-10 00:00:00', v_rec, true, 's', v_prod1, v_kind1, 100),
        (2, '2025-02-10 00:00:00', v_rec, true, 's', v_prod1, v_kind1, 120),
        (3, '2025-01-15 00:00:00', v_rec, true, 's', v_prod1, NULL, 50),
        (4, '2025-02-15 00:00:00', v_rec, true, 's', v_prod1, NULL, 60),
        (5, '2025-02-20 00:00:00', v_rec, true, 's', v_prod2, NULL, 80);

    SELECT field_id::text INTO STRICT v_prod_field_id
    FROM a_type_field_map WHERE owner_id = v_price_id AND field_name = 'product$';

    -- slice_last LEFT JOIN slice_first (swapped input fields -> leading key order product$ before price_kind$)
    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_price_id, 'slice_last', jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-03-01T00:00:00.000Z')),
        v_price_id, 'slice_first', jsonb_build_object(
            'at', jsonb_build_object('kind', 'time', 'value', '2025-01-01T00:00:00.000Z'),
            'filter', jsonb_build_object(v_prod_field_id, v_prod1)),
        'left',
        ARRAY['price_kind$', 'product$'],
        ARRAY['price_kind$', 'product$']
    );
    ASSERT position('(left_source.record_value)."product$" = (right_source.record_value)."product$"' IN v_sql) > 0
       AND position('ARRAY[(left_source.record_value)."price_kind$"] = ARRAY[(right_source.record_value)."price_kind$"]' IN v_sql)
           > position('(left_source.record_value)."product$" = (right_source.record_value)."product$"' IN v_sql),
        'slice_last/slice_first join did not preserve key order and nullable array equality: ' || v_sql;

    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_ref_sql := replace(v_exec_sql,
        'ARRAY[(left_source.record_value)."price_kind$"] = ARRAY[(right_source.record_value)."price_kind$"]',
        '(left_source.record_value)."price_kind$" IS NOT DISTINCT FROM (right_source.record_value)."price_kind$"');
    EXECUTE format(
        'WITH a AS (%s), b AS (%s) SELECT (SELECT count(*) FROM (TABLE a EXCEPT ALL TABLE b) x) + (SELECT count(*) FROM (TABLE b EXCEPT ALL TABLE a) y)',
        v_exec_sql, v_ref_sql) INTO v_diff;
    ASSERT v_diff = 0, format('slice_last LEFT slice_first parity diff=%s', v_diff);
    EXECUTE format(
        'SELECT count(*) FILTER (WHERE (left_value).product$ = %L AND (left_value).price_kind$ IS NULL AND (left_value).price$ = 60 AND (right_value).price$ = 50),
                count(*) FILTER (WHERE (left_value).product$ = %L AND (left_value).price_kind$ IS NULL AND right_value IS NULL)
         FROM (%s) q',
        v_prod1, v_prod2, v_exec_sql) INTO v_cnt, v_null_cnt;
    ASSERT v_cnt = 1 AND v_null_cnt = 1, format('slice_last/slice_first partial-NULL check failed: matched=%s unmatched=%s', v_cnt, v_null_cnt);
    RESET ROLE;

    -- 5. Restrictive RLS under r1_runtime:
    --    (a) INNER join on bt_compare_stock with STH restricted on both tables
    EXECUTE format(
        'CREATE POLICY b1p1_02_hide_sth_bal ON "bt_compare_stock$balance" AS RESTRICTIVE FOR SELECT TO r1_runtime USING (warehouse$ <> %L)',
        v_sth);
    EXECUTE format(
        'CREATE POLICY b1p1_02_hide_sth_mov ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (warehouse$ <> %L)',
        v_sth);

    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-06-30T23:59:59.000Z'), 'filter', v_wh_filter),
        v_stock_bal_id, 'balance',
        jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-03-31T23:59:59.000Z'), 'filter', v_wh_filter),
        'inner',
        ARRAY['warehouse$', 'sku$'],
        ARRAY['warehouse$', 'sku$']
    );
    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT count(*) FILTER (WHERE (left_value).warehouse$ = %L OR (right_value).warehouse$ = %L), count(*) FROM (%s) q',
        v_sth, v_sth, v_exec_sql) INTO v_null_cnt, v_cnt;
    ASSERT v_null_cnt = 0 AND v_cnt > 0, format('Restrictive RLS failed on INNER join: leaked_sth=%s allowed=%s', v_null_cnt, v_cnt);

    --    (b) Cross-register LEFT JOIN where LEFT (register_lab_price_day) is unrestricted and RIGHT (register_lab_price_month) hides v_prod1
    RESET ROLE;
    DELETE FROM register_lab_price_day;
    DELETE FROM register_lab_price_month;
    INSERT INTO register_lab_price_day(rn$, period$, recorder$, active$, product$, price$) VALUES
        (1, '2025-02-01 00:00:00', v_rec, true, v_prod1, 10),
        (2, '2025-02-01 00:00:00', v_rec, true, v_prod2, 20);
    INSERT INTO register_lab_price_month(rn$, period$, recorder$, active$, product$, price$) VALUES
        (1, '2025-02-01 00:00:00', v_rec, true, v_prod1, 110),
        (2, '2025-02-01 00:00:00', v_rec, true, v_prod2, 220);
    EXECUTE format(
        'CREATE POLICY b1p1_02_hide_prod1_month ON register_lab_price_month AS RESTRICTIVE FOR SELECT TO r1_runtime USING (product$ <> %L)',
        v_prod1);

    SELECT out_sql, out_bindings INTO STRICT v_sql, v_bindings
    FROM a_register_virtual_join_plan(
        v_price_day_id, 'slice_last', jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-03-01T00:00:00.000Z')),
        v_price_month_id, 'slice_last', jsonb_build_object('at', jsonb_build_object('kind', 'time', 'value', '2025-03-01T00:00:00.000Z')),
        'left',
        ARRAY['product$'],
        ARRAY['product$']
    );
    v_exec_sql := replace(v_sql, '$2', quote_literal(v_bindings::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format(
        'SELECT count(*) FILTER (WHERE (left_value).product$ = %L AND right_value IS NULL),
                count(*) FILTER (WHERE (left_value).product$ = %L AND (right_value).price$ = 220)
         FROM (%s) q',
        v_prod1, v_prod2, v_exec_sql) INTO v_null_cnt, v_cnt;
    ASSERT v_null_cnt = 1 AND v_cnt = 1, format('Cross-register LEFT JOIN restrictive RLS failed: hidden_right_null=%s visible_match=%s', v_null_cnt, v_cnt);
    RESET ROLE;

    RAISE NOTICE 'B1P1-02 check-register-virtual-join-plan: ALL PASS';
END $test$;
ROLLBACK;
